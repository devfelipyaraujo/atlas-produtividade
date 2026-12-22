import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  CheckCheck,
  Mail,
  Smartphone,
  Globe,
  RefreshCw,
  Trash2,
  Check,
  AlertTriangle,
  Award,
  Clock,
  Info,
  Loader2,
} from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';
import { useSyncStore } from '@/lib/syncEngine';
import { useTasks } from '@/features/tasks/tasksApi';
import { useStudySessions } from '@/features/studies/studiesApi';
import { evaluateAndDispatchAlerts, subscribeToWebPush } from './notificationEngine';
import { formatDateTimeBR, WEEKDAY_SHORT_PT } from '@/lib/dates';
import { EmptyState, PageLoader, toast } from '@/components/ui/Primitives';
import type { AppNotification, NotificationPreferences } from '@/types/database';

export function NotificationsPage() {
  const { user, profile, settings, notificationPrefs, refreshProfile } = useAuth();
  const currentDeviceId = useSyncStore((s) => s.currentDeviceId);
  const queryClient = useQueryClient();
  const tz = profile?.timezone || 'America/Sao_Paulo';

  const { data: tasks = [] } = useTasks(user?.id);
  const { data: sessions = [] } = useStudySessions(user?.id);

  const { data: notifications = [], isLoading } = useQuery({
    queryKey: ['notifications', user?.id],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(60);
      if (error) throw error;
      return (data ?? []) as AppNotification[];
    },
  });

  const [prefs, setPrefs] = useState<Partial<NotificationPreferences>>({});
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [checkingAlerts, setCheckingAlerts] = useState(false);
  const [browserPerm, setBrowserPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
  );

  useEffect(() => {
    if (notificationPrefs) {
      setPrefs(notificationPrefs);
    }
  }, [notificationPrefs]);

  async function handleSavePrefs(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    setSavingPrefs(true);
    try {
      const { error } = await supabase
        .from('notification_preferences')
        .update({
          in_app_enabled: prefs.in_app_enabled ?? true,
          browser_enabled: prefs.browser_enabled ?? false,
          email_enabled: prefs.email_enabled ?? false,
          push_enabled: prefs.push_enabled ?? false,
          daily_summary_email: prefs.daily_summary_email ?? false,
          weekly_summary_email: prefs.weekly_summary_email ?? false,
          daily_summary_time: prefs.daily_summary_time ?? '08:00',
          weekly_summary_day: prefs.weekly_summary_day ?? 0,
          default_reminder_minutes: prefs.default_reminder_minutes ?? 15,
          active_weekdays: prefs.active_weekdays ?? [0, 1, 2, 3, 4, 5, 6],
          alert_task_overdue: prefs.alert_task_overdue ?? true,
          alert_task_pending: prefs.alert_task_pending ?? true,
          alert_study_goal: prefs.alert_study_goal ?? true,
          alert_goal_achieved: prefs.alert_goal_achieved ?? true,
        })
        .eq('user_id', user.id);
      if (error) throw error;
      await refreshProfile();
      toast('Preferências de notificações salvas na nuvem', 'success');
    } catch (err) {
      toast('Erro ao salvar preferências', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingPrefs(false);
    }
  }

  async function handleEnableBrowserNotifications() {
    if (typeof Notification === 'undefined') {
      toast('Navegador sem suporte à Notification API', 'warning');
      return;
    }
    const perm = await Notification.requestPermission();
    setBrowserPerm(perm);
    if (perm === 'granted') {
      setPrefs((p) => ({ ...p, browser_enabled: true }));
      new Notification('ATLAS • Notificações ativadas', {
        body: 'Você receberá alertas das suas tarefas e metas de estudo.',
        icon: `${import.meta.env.BASE_URL}icons/atlas-192.png`,
      });
      toast('Notificações do navegador ativadas', 'success');
    } else {
      toast('Permissão negada no navegador', 'warning');
    }
  }

  async function handleEnablePush() {
    if (!user) return;
    try {
      await subscribeToWebPush(user.id, currentDeviceId);
      setPrefs((p) => ({ ...p, push_enabled: true }));
      toast('Notificações Push PWA registradas!', 'success');
    } catch (err) {
      toast('Web Push PWA', 'info', err instanceof Error ? err.message : undefined);
    }
  }

  async function handleRunAlertCheck() {
    if (!user || !notificationPrefs) return;
    setCheckingAlerts(true);
    try {
      const created = await evaluateAndDispatchAlerts({
        userId: user.id,
        prefs: { ...notificationPrefs, ...prefs } as NotificationPreferences,
        tasks,
        sessions,
        dailyStudyTargetMinutes: settings?.default_daily_study_minutes ?? 120,
        timeZone: tz,
      });
      await queryClient.invalidateQueries({ queryKey: ['notifications'] });
      toast(
        created > 0 ? `${created} novo(s) alerta(s) gerado(s)` : 'Tudo verificado — nenhum novo alerta',
        created > 0 ? 'info' : 'success',
      );
    } finally {
      setCheckingAlerts(false);
    }
  }

  async function handleMarkAllRead() {
    if (!user) return;
    await supabase
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('user_id', user.id)
      .is('read_at', null);
    await queryClient.invalidateQueries({ queryKey: ['notifications'] });
    toast('Todas as notificações marcadas como lidas', 'success');
  }

  async function handleMarkRead(id: string) {
    await supabase
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('id', id);
    await queryClient.invalidateQueries({ queryKey: ['notifications'] });
  }

  async function handleDeleteNotification(id: string) {
    await supabase.from('notifications').delete().eq('id', id);
    await queryClient.invalidateQueries({ queryKey: ['notifications'] });
  }

  function toggleWeekday(day: number) {
    const current = prefs.active_weekdays ?? [0, 1, 2, 3, 4, 5, 6];
    const next = current.includes(day)
      ? current.filter((d) => d !== day)
      : [...current, day].sort();
    setPrefs((p) => ({ ...p, active_weekdays: next }));
  }

  if (isLoading) return <PageLoader />;

  const unreadCount = notifications.filter((n) => !n.read_at).length;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Central Interna de Notificações */}
      <section className="lg:col-span-7 space-y-4">
        <div className="atlas-card p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold">
              Central de Notificações ({unreadCount} não lida{unreadCount !== 1 ? 's' : ''})
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Alertas deduplicados automaticamente para tarefas, metas e revisões.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={checkingAlerts}
              onClick={() => void handleRunAlertCheck()}
              className="atlas-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checkingAlerts ? 'animate-spin' : ''}`} />
              Verificar agora
            </button>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void handleMarkAllRead()}
                className="atlas-btn-primary px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Marcar todas como lidas
              </button>
            )}
          </div>
        </div>

        {notifications.length === 0 ? (
          <EmptyState
            icon={<Bell className="h-6 w-6" />}
            title="Nenhuma notificação no momento"
            description="Quando houver tarefas próximas, atrasos, metas concluídas ou resumos semanais, eles aparecerão aqui."
          />
        ) : (
          <div className="space-y-2">
            {notifications.map((n) => {
              const Icon =
                n.type === 'task_overdue'
                  ? AlertTriangle
                  : n.type === 'goal_achieved'
                    ? Award
                    : n.type === 'task_upcoming'
                      ? Clock
                      : Info;
              const iconColor =
                n.type === 'task_overdue'
                  ? 'var(--rose)'
                  : n.type === 'goal_achieved'
                    ? 'var(--emerald)'
                    : n.type === 'study_goal_warning'
                      ? 'var(--amber)'
                      : 'var(--accent)';

              return (
                <div
                  key={n.id}
                  className={`atlas-card p-4 flex items-start justify-between gap-3 ${
                    !n.read_at ? 'border-[var(--accent)]/50' : 'opacity-75'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className="h-8 w-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
                      style={{
                        backgroundColor: `color-mix(in srgb, ${iconColor} 16%, transparent)`,
                        color: iconColor,
                      }}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[var(--text-primary)]">{n.title}</p>
                      <p className="text-xs text-[var(--text-secondary)] mt-0.5">{n.body}</p>
                      <p className="text-[11px] font-mono-num text-[var(--text-muted)] mt-1">
                        {formatDateTimeBR(n.created_at, tz)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {!n.read_at && (
                      <button
                        type="button"
                        onClick={() => void handleMarkRead(n.id)}
                        className="p-1.5 rounded-lg text-[var(--emerald)] hover:bg-[var(--emerald-soft)]"
                        title="Marcar como lida"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDeleteNotification(n.id)}
                      className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--rose)]"
                      title="Excluir"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Configurações dos 4 Canais */}
      <section className="lg:col-span-5">
        <form onSubmit={handleSavePrefs} className="atlas-card p-5 space-y-5">
          <div>
            <h3 className="font-display text-base font-bold">Canais e Preferências de Alerta</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Configure os 4 canais de notificação, horários, antecedência e dias ativos.
            </p>
          </div>

          <div className="space-y-2.5 text-xs">
            {/* Canal 1: Internas */}
            <label className="flex items-center justify-between p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border)] cursor-pointer">
              <span className="flex items-center gap-2 font-semibold">
                <Bell className="h-4 w-4 text-[var(--accent)]" />
                1. Notificações internas (Central)
              </span>
              <input
                type="checkbox"
                checked={prefs.in_app_enabled ?? true}
                onChange={(e) => setPrefs((p) => ({ ...p, in_app_enabled: e.target.checked }))}
                className="h-4 w-4 accent-[var(--accent)]"
              />
            </label>

            {/* Canal 2: Navegador */}
            <div className="p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border)] space-y-2">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 font-semibold">
                  <Globe className="h-4 w-4 text-[var(--emerald)]" />
                  2. Notificações do navegador
                </span>
                <input
                  type="checkbox"
                  checked={prefs.browser_enabled ?? false}
                  onChange={(e) => setPrefs((p) => ({ ...p, browser_enabled: e.target.checked }))}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                <span>Permissão atual: {browserPerm}</span>
                {browserPerm !== 'granted' && browserPerm !== 'unsupported' && (
                  <button
                    type="button"
                    onClick={() => void handleEnableBrowserNotifications()}
                    className="font-semibold text-[var(--accent)] hover:underline"
                  >
                    Autorizar navegador
                  </button>
                )}
              </div>
            </div>

            {/* Canal 3: E-mail */}
            <div className="p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border)] space-y-2">
              <label className="flex items-center justify-between cursor-pointer">
                <span className="flex items-center gap-2 font-semibold">
                  <Mail className="h-4 w-4 text-[var(--violet)]" />
                  3. Notificações por e-mail
                </span>
                <input
                  type="checkbox"
                  checked={prefs.email_enabled ?? false}
                  onChange={(e) => setPrefs((p) => ({ ...p, email_enabled: e.target.checked }))}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
              </label>
              {prefs.email_enabled && (
                <div className="pl-6 space-y-1.5 text-[11px] text-[var(--text-secondary)]">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={prefs.daily_summary_email ?? false}
                      onChange={(e) =>
                        setPrefs((p) => ({ ...p, daily_summary_email: e.target.checked }))
                      }
                    />
                    Receber resumo diário por e-mail
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={prefs.weekly_summary_email ?? false}
                      onChange={(e) =>
                        setPrefs((p) => ({ ...p, weekly_summary_email: e.target.checked }))
                      }
                    />
                    Receber resumo semanal automático por e-mail
                  </label>
                </div>
              )}
            </div>

            {/* Canal 4: Push PWA */}
            <div className="p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border)] space-y-2">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 font-semibold">
                  <Smartphone className="h-4 w-4 text-[var(--amber)]" />
                  4. Push no celular (PWA)
                </span>
                <button
                  type="button"
                  onClick={() => void handleEnablePush()}
                  className="text-[11px] font-semibold text-[var(--accent)] hover:underline"
                >
                  Ativar neste aparelho
                </button>
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                Service Worker PWA configurado para receber push notifications em Android/Desktop e
                iOS (quando instalado na Tela de Início).
              </p>
            </div>
          </div>

          {/* Horários, antecedência e tipos de alerta */}
          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[var(--border)]">
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                Horário do resumo diário
              </label>
              <input
                type="time"
                value={(prefs.daily_summary_time ?? '08:00').slice(0, 5)}
                onChange={(e) => setPrefs((p) => ({ ...p, daily_summary_time: e.target.value }))}
                className="atlas-input w-full px-2.5 py-1.5 text-xs font-mono-num"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                Antecedência padrão (min)
              </label>
              <input
                type="number"
                min={0}
                max={240}
                value={prefs.default_reminder_minutes ?? 15}
                onChange={(e) =>
                  setPrefs((p) => ({ ...p, default_reminder_minutes: Number(e.target.value) }))
                }
                className="atlas-input w-full px-2.5 py-1.5 text-xs font-mono-num"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1.5">
              Dias ativos para alertas
            </label>
            <div className="flex flex-wrap gap-1.5">
              {WEEKDAY_SHORT_PT.map((label, idx) => {
                const active = (prefs.active_weekdays ?? [0, 1, 2, 3, 4, 5, 6]).includes(idx);
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => toggleWeekday(idx)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                      active
                        ? 'bg-[var(--accent)] text-[var(--on-accent)] border-[var(--accent)]'
                        : 'border-[var(--border)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5 text-xs pt-2 border-t border-[var(--border)]">
            <p className="text-[11px] font-semibold text-[var(--text-secondary)]">Tipos de alerta</p>
            {(
              [
                ['alert_task_overdue', 'Alertar sobre tarefas atrasadas'],
                ['alert_task_pending', 'Alertar sobre tarefas pendentes'],
                ['alert_study_goal', 'Alertar quando meta de estudos estiver pendente'],
                ['alert_goal_achieved', 'Notificar quando uma meta for concluída'],
              ] as const
            ).map(([field, label]) => (
              <label key={field} className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(prefs[field])}
                  onChange={(e) => setPrefs((p) => ({ ...p, [field]: e.target.checked }))}
                  className="accent-[var(--accent)]"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>

          <button
            type="submit"
            disabled={savingPrefs}
            className="atlas-btn-primary w-full py-2.5 text-xs inline-flex items-center justify-center gap-2"
          >
            {savingPrefs ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            Salvar preferências de notificações
          </button>
        </form>
      </section>
    </div>
  );
}
