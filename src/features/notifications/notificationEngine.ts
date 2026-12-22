import { supabase } from '@/lib/supabase';
import { generateUuidV7 } from '@/lib/uuid';
import {
  formatMinutesHuman,
  getCurrentTimeHHMM,
  getDayOfWeekISO,
  getTodayISO,
  isItemOverdue,
  parseTimeToMinutes,
} from '@/lib/dates';
import type {
  NotificationPreferences,
  NotificationType,
  StudySession,
  Task,
} from '@/types/database';

interface CandidateAlert {
  type: NotificationType;
  title: string;
  body: string;
  entity_type?: string;
  entity_id?: string;
  dedupe_key: string;
}

/**
 * Avalia regras reais de alerta (próxima tarefa, atrasadas, pendentes, meta de estudo)
 * e grava somente notificações inéditas usando unique(user_id, dedupe_key) — zero duplicidade.
 */
export async function evaluateAndDispatchAlerts(params: {
  userId: string;
  prefs: NotificationPreferences;
  tasks: Task[];
  sessions: StudySession[];
  dailyStudyTargetMinutes: number;
  timeZone?: string;
}): Promise<number> {
  const { userId, prefs, tasks, sessions, dailyStudyTargetMinutes, timeZone } = params;

  if (!prefs.in_app_enabled && !prefs.browser_enabled) return 0;

  const today = getTodayISO(timeZone);
  const todayDow = getDayOfWeekISO(today);
  if (prefs.active_weekdays?.length && !prefs.active_weekdays.includes(todayDow)) {
    return 0;
  }

  const nowMin = parseTimeToMinutes(getCurrentTimeHHMM(timeZone)) ?? 0;
  const reminderWindow = prefs.default_reminder_minutes ?? 15;
  const candidates: CandidateAlert[] = [];

  const activeTasks = tasks.filter((t) => !t.deleted_at && t.status !== 'cancelled');

  // 1. Próxima tarefa dentro da janela de antecedência
  for (const t of activeTasks) {
    if (
      t.status !== 'completed' &&
      t.scheduled_date === today &&
      t.start_time
    ) {
      const startMin = parseTimeToMinutes(t.start_time);
      if (startMin !== null) {
        const diff = startMin - nowMin;
        const threshold = t.reminder_minutes_before ?? reminderWindow;
        if (diff >= 0 && diff <= threshold) {
          candidates.push({
            type: 'task_upcoming',
            title: `Próxima tarefa em ${diff === 0 ? 'agora' : `${diff} min`}`,
            body: `${t.title} começa às ${t.start_time.slice(0, 5)}.`,
            entity_type: 'task',
            entity_id: t.id,
            dedupe_key: `upcoming:${t.id}:${today}`,
          });
        }
      }
    }
  }

  // 2. Tarefas atrasadas
  if (prefs.alert_task_overdue) {
    const overdue = activeTasks.filter(
      (t) => !t.is_recurring && isItemOverdue(t.status, t.scheduled_date, t.end_time, timeZone),
    );
    if (overdue.length > 0) {
      candidates.push({
        type: 'task_overdue',
        title: `${overdue.length} tarefa(s) em atraso`,
        body:
          overdue.length === 1
            ? `A tarefa "${overdue[0].title}" passou do prazo. Reagende ou conclua.`
            : `Ex.: "${overdue[0].title}" e mais ${overdue.length - 1} atividade(s) precisam de reorganização.`,
        entity_type: 'task',
        entity_id: overdue[0].id,
        dedupe_key: `overdue-summary:${today}:${overdue.length}`,
      });
    }
  }

  // 3. Meta diária de estudos alcançada ou pendente no fim do dia
  const todayStudyMin = sessions
    .filter((s) => s.status === 'completed' && s.session_date === today)
    .reduce((acc, s) => acc + Math.round(s.net_seconds / 60), 0);

  if (dailyStudyTargetMinutes > 0) {
    if (prefs.alert_goal_achieved && todayStudyMin >= dailyStudyTargetMinutes) {
      candidates.push({
        type: 'goal_achieved',
        title: 'Meta diária de estudos concluída!',
        body: `Você estudou ${formatMinutesHuman(todayStudyMin)} hoje (meta: ${formatMinutesHuman(dailyStudyTargetMinutes)}).`,
        dedupe_key: `study-goal-achieved:${today}`,
      });
    } else if (prefs.alert_study_goal && nowMin >= 19 * 60 && todayStudyMin < dailyStudyTargetMinutes) {
      const missing = dailyStudyTargetMinutes - todayStudyMin;
      candidates.push({
        type: 'study_goal_warning',
        title: 'Meta diária de estudos pendente',
        body: `Ainda faltam ${formatMinutesHuman(missing)} para completar sua meta de estudos de hoje.`,
        dedupe_key: `study-goal-warning:${today}`,
      });
    }
  }

  if (candidates.length === 0) return 0;

  let insertedCount = 0;
  for (const alert of candidates) {
    const { data, error } = await supabase
      .from('notifications')
      .upsert(
        {
          id: generateUuidV7(),
          user_id: userId,
          type: alert.type,
          title: alert.title,
          body: alert.body,
          entity_type: alert.entity_type ?? null,
          entity_id: alert.entity_id ?? null,
          dedupe_key: alert.dedupe_key,
        },
        { onConflict: 'user_id,dedupe_key', ignoreDuplicates: true },
      )
      .select('id');

    if (!error && data && data.length > 0) {
      insertedCount += 1;
      if (
        prefs.browser_enabled &&
        typeof Notification !== 'undefined' &&
        Notification.permission === 'granted'
      ) {
        try {
          new Notification(`ATLAS • ${alert.title}`, {
            body: alert.body,
            icon: `${import.meta.env.BASE_URL}icons/atlas-192.png`,
            tag: alert.dedupe_key,
          });
        } catch {
          // ignore browser notification restriction
        }
      }
    }
  }

  return insertedCount;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

/**
 * Registra inscrição real de Web Push via Service Worker PWA na tabela `push_subscriptions`.
 */
export async function subscribeToWebPush(userId: string, deviceId?: string | null) {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    throw new Error('Este navegador não oferece suporte a Web Push Notifications.');
  }

  const vapidPublicKey = import.meta.env.VITE_VAPID_PUBLIC_KEY;
  if (!vapidPublicKey) {
    throw new Error(
      'Chave pública VAPID (VITE_VAPID_PUBLIC_KEY) ainda não configurada. O Service Worker PWA já está pronto para ativá-la em produção.',
    );
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('Permissão de notificações negada pelo navegador.');
  }

  const registration = await navigator.serviceWorker.ready;
  const applicationServerKey = urlBase64ToUint8Array(vapidPublicKey);
  const sub = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: applicationServerKey.buffer as ArrayBuffer,
  });

  const json = sub.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    throw new Error('Inscrição push retornou credenciais incompletas.');
  }

  const { error } = await supabase.from('push_subscriptions').upsert(
    {
      id: generateUuidV7(),
      user_id: userId,
      device_id: deviceId ?? null,
      endpoint: json.endpoint,
      p256dh: json.keys.p256dh,
      auth: json.keys.auth,
      user_agent: navigator.userAgent,
    },
    { onConflict: 'endpoint' },
  );
  if (error) throw error;
  return json.endpoint;
}
