import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { generateUuidV7 } from '@/lib/uuid';
import { mutateCloudWithOfflineFallback } from '@/lib/syncEngine';
import { readLocalCache, saveLocalCache } from '@/lib/db';
import { getTodayISO } from '@/lib/dates';
import type {
  RebalanceHistoryEntry,
  StudyActivityType,
  StudyCycle,
  StudyCycleSubject,
  StudySession,
  StudySessionMode,
  StudySessionPause,
  StudyTopic,
  Subject,
  SubjectStatus,
  TopicStatus,
} from '@/types/database';

export const ACTIVITY_TYPE_LABELS: Record<StudyActivityType, string> = {
  theory: 'Teoria',
  reading: 'Leitura',
  exercises: 'Exercícios',
  review: 'Revisão',
  mock_exam: 'Simulado',
  video: 'Videoaula',
  other: 'Outros',
};

export const TOPIC_STATUS_LABELS: Record<TopicStatus, { label: string; color: string }> = {
  not_started: { label: 'Não iniciado', color: '#94A3B8' },
  in_progress: { label: 'Em andamento', color: '#38BDF8' },
  completed: { label: 'Concluído', color: '#10B981' },
  review: { label: 'Em revisão', color: '#F59E0B' },
};

export function useSubjects(userId?: string) {
  return useQuery({
    queryKey: ['subjects', userId],
    enabled: Boolean(userId),
    queryFn: async () => {
      if (!userId) return [];
      try {
        const { data, error } = await supabase
          .from('subjects')
          .select('*')
          .is('archived_at', null)
          .order('name', { ascending: true });
        if (error) throw error;
        const rows = (data ?? []) as Subject[];
        await saveLocalCache(userId, 'subjects', rows);
        return rows;
      } catch (err) {
        const cached = await readLocalCache<Subject[]>(userId, 'subjects');
        if (cached) return cached;
        throw err;
      }
    },
  });
}

export function useStudyTopics(userId?: string) {
  return useQuery({
    queryKey: ['study_topics', userId],
    enabled: Boolean(userId),
    queryFn: async () => {
      if (!userId) return [];
      try {
        const { data, error } = await supabase
          .from('study_topics')
          .select('*')
          .is('archived_at', null)
          .order('sort_order', { ascending: true })
          .order('name', { ascending: true });
        if (error) throw error;
        const rows = (data ?? []) as StudyTopic[];
        await saveLocalCache(userId, 'study_topics', rows);
        return rows;
      } catch (err) {
        const cached = await readLocalCache<StudyTopic[]>(userId, 'study_topics');
        if (cached) return cached;
        throw err;
      }
    },
  });
}

export function useStudySessions(userId?: string) {
  return useQuery({
    queryKey: ['study_sessions', userId],
    enabled: Boolean(userId),
    queryFn: async () => {
      if (!userId) return [];
      try {
        const { data, error } = await supabase
          .from('study_sessions')
          .select('*')
          .is('deleted_at', null)
          .neq('status', 'cancelled')
          .order('started_at', { ascending: false });
        if (error) throw error;
        const rows = (data ?? []) as StudySession[];
        await saveLocalCache(userId, 'study_sessions', rows);
        return rows;
      } catch (err) {
        const cached = await readLocalCache<StudySession[]>(userId, 'study_sessions');
        if (cached) return cached;
        throw err;
      }
    },
  });
}

export interface ActiveSessionBundle {
  session: StudySession;
  pauses: StudySessionPause[];
}

export function useActiveStudySession(userId?: string) {
  return useQuery({
    queryKey: ['active_study_session', userId, 'full'],
    enabled: Boolean(userId),
    queryFn: async (): Promise<ActiveSessionBundle | null> => {
      if (!userId) return null;
      const { data: session, error } = await supabase
        .from('study_sessions')
        .select('*')
        .in('status', ['running', 'paused'])
        .is('deleted_at', null)
        .maybeSingle();
      if (error) throw error;
      if (!session) return null;

      const { data: pauses, error: pauseErr } = await supabase
        .from('study_session_pauses')
        .select('*')
        .eq('session_id', session.id)
        .order('paused_at', { ascending: true });
      if (pauseErr) throw pauseErr;

      return {
        session: session as StudySession,
        pauses: (pauses ?? []) as StudySessionPause[],
      };
    },
  });
}

export interface StudyCycleWithSubjects extends StudyCycle {
  items: StudyCycleSubject[];
}

/**
 * Ordena ciclos de estudo em ordem cronológica ascendente (Semana 01 → 02 → ... → última),
 * usando data de início, ordem numérica natural do nome e data de criação como desempate.
 */
export function sortStudyCycles<
  T extends Pick<StudyCycle, 'start_date' | 'name' | 'created_at'>,
>(cycles: T[]): T[] {
  return [...cycles].sort((a, b) => {
    const startCmp = (a.start_date || '').localeCompare(b.start_date || '');
    if (startCmp !== 0) return startCmp;
    const nameCmp = (a.name || '').localeCompare(b.name || '', 'pt-BR', {
      numeric: true,
      sensitivity: 'base',
    });
    if (nameCmp !== 0) return nameCmp;
    return (a.created_at || '').localeCompare(b.created_at || '');
  });
}

/**
 * Seleciona o ciclo padrão na tela de Ciclos de Estudos:
 * 1. Mantém o ciclo explicitamente selecionado pelo usuário.
 * 2. Caso contrário, prioriza o ciclo ativo que cobre a data atual (se houver),
 *    depois o primeiro ciclo ativo na ordem cronológica (ex.: Semana 01), ou o primeiro da lista.
 */
export function pickDefaultStudyCycle<
  T extends Pick<StudyCycle, 'id' | 'status' | 'start_date' | 'end_date'>,
>(sortedCycles: T[], selectedCycleId: string | null, todayISO: string): T | null {
  if (sortedCycles.length === 0) return null;
  if (selectedCycleId) {
    const found = sortedCycles.find((c) => c.id === selectedCycleId);
    if (found) return found;
  }
  const currentActive = sortedCycles.find(
    (c) =>
      c.status === 'active' &&
      c.start_date <= todayISO &&
      (!c.end_date || c.end_date >= todayISO),
  );
  if (currentActive) return currentActive;
  return sortedCycles.find((c) => c.status === 'active') ?? sortedCycles[0] ?? null;
}

export function useStudyCycles(userId?: string) {
  return useQuery({
    queryKey: ['study_cycles', userId],
    enabled: Boolean(userId),
    queryFn: async (): Promise<StudyCycleWithSubjects[]> => {
      if (!userId) return [];
      const [cyclesRes, itemsRes] = await Promise.all([
        supabase
          .from('study_cycles')
          .select('*')
          .neq('status', 'archived')
          .order('start_date', { ascending: true })
          .order('created_at', { ascending: true }),
        supabase
          .from('study_cycle_subjects')
          .select('*')
          .order('sort_order', { ascending: true }),
      ]);
      if (cyclesRes.error) throw cyclesRes.error;
      if (itemsRes.error) throw itemsRes.error;

      const cycles = sortStudyCycles((cyclesRes.data ?? []) as StudyCycle[]);
      const items = (itemsRes.data ?? []) as StudyCycleSubject[];

      return cycles.map((c) => ({
        ...c,
        items: items
          .filter((i) => i.cycle_id === c.id)
          .sort((a, b) => a.sort_order - b.sort_order),
      }));
    },
  });
}

/**
 * Calcula deterministicamente o tempo líquido (segundos) e total pausado (segundos)
 * a partir dos timestamps persistidos no banco.
 */
export function calculateSessionNetSeconds(
  session: Pick<StudySession, 'started_at' | 'ended_at' | 'status'>,
  pauses: Array<Pick<StudySessionPause, 'paused_at' | 'resumed_at'>>,
  referenceNowMs = Date.now(),
): { netSeconds: number; pausedSeconds: number } {
  const startMs = new Date(session.started_at).getTime();
  const openPause = pauses.find((p) => !p.resumed_at);
  const endMs = session.ended_at
    ? new Date(session.ended_at).getTime()
    : session.status === 'paused' && openPause
      ? new Date(openPause.paused_at).getTime()
      : referenceNowMs;

  let pausedMs = 0;
  for (const p of pauses) {
    const ps = new Date(p.paused_at).getTime();
    const pe = p.resumed_at
      ? new Date(p.resumed_at).getTime()
      : session.ended_at
        ? new Date(session.ended_at).getTime()
        : endMs;
    if (pe > ps) pausedMs += pe - ps;
  }

  const grossMs = Math.max(0, endMs - startMs);
  const pausedSeconds = Math.floor(pausedMs / 1000);
  const netSeconds = Math.max(0, Math.floor((grossMs - pausedMs) / 1000));
  return { netSeconds, pausedSeconds };
}

// ============================================================================
// MUTAÇÕES — MATÉRIAS E ASSUNTOS
// ============================================================================

export async function saveSubject(
  userId: string,
  input: {
    id?: string;
    name: string;
    description?: string | null;
    color: string;
    weekly_goal_minutes: number;
    monthly_goal_minutes: number;
    status: SubjectStatus;
  },
) {
  const id = input.id ?? generateUuidV7();
  const res = await mutateCloudWithOfflineFallback({
    table: 'subjects',
    operation: 'upsert',
    recordId: id,
    payload: {
      id,
      user_id: userId,
      name: input.name.trim(),
      description: input.description?.trim() || null,
      color: input.color,
      weekly_goal_minutes: Math.max(0, Math.round(input.weekly_goal_minutes)),
      monthly_goal_minutes: Math.max(0, Math.round(input.monthly_goal_minutes)),
      status: input.status,
    },
  });
  if (res.error) throw res.error;
  return id;
}

export async function archiveSubject(subjectId: string) {
  const res = await mutateCloudWithOfflineFallback({
    table: 'subjects',
    operation: 'update',
    recordId: subjectId,
    payload: { archived_at: new Date().toISOString(), status: 'archived' },
  });
  if (res.error) throw res.error;
}

export async function saveStudyTopic(
  userId: string,
  input: {
    id?: string;
    subject_id: string;
    name: string;
    description?: string | null;
    status: TopicStatus;
    sort_order?: number;
  },
) {
  const id = input.id ?? generateUuidV7();
  const res = await mutateCloudWithOfflineFallback({
    table: 'study_topics',
    operation: 'upsert',
    recordId: id,
    payload: {
      id,
      user_id: userId,
      subject_id: input.subject_id,
      name: input.name.trim(),
      description: input.description?.trim() || null,
      status: input.status,
      sort_order: input.sort_order ?? 0,
    },
  });
  if (res.error) throw res.error;
  return id;
}

export async function archiveStudyTopic(topicId: string) {
  const res = await mutateCloudWithOfflineFallback({
    table: 'study_topics',
    operation: 'update',
    recordId: topicId,
    payload: { archived_at: new Date().toISOString() },
  });
  if (res.error) throw res.error;
}

// ============================================================================
// MUTAÇÕES — CRONÔMETRO PERSISTENTE & SESSÕES DE ESTUDO
// ============================================================================

export interface CycleLink {
  cycleId: string;
  cycleSubjectId: string;
}

/**
 * Resolve o vínculo de uma sessão com o ciclo de estudos.
 *
 * O vínculo é opcional na interface (cronômetro aberto direto e registro
 * manual nascem sem ciclo selecionado), mas o progresso do ciclo só credita
 * sessões vinculadas — sem esta resolução, as horas entram no total de
 * estudo e somem do ciclo. A resolução casa matéria + data da sessão com o
 * ciclo que cobre aquela data e contém a matéria na fila.
 */
export function resolveCycleLinkForSession(
  cycles: StudyCycleWithSubjects[],
  subjectId: string,
  sessionDate: string,
  preferredCycleId?: string | null,
): CycleLink | null {
  const ordered = sortStudyCycles(cycles.filter((c) => c.status !== 'archived'));
  const candidates = preferredCycleId
    ? ordered.filter((c) => c.id === preferredCycleId)
    : ordered;
  const covering = candidates.filter(
    (c) => c.start_date <= sessionDate && (!c.end_date || c.end_date >= sessionDate),
  );
  // Ciclo ativo que cobre a data primeiro; depois qualquer um que cobre;
  // com ciclo preferido explícito, aceita mesmo fora do intervalo.
  const pools = preferredCycleId
    ? [covering, candidates]
    : [covering.filter((c) => c.status === 'active'), covering];
  for (const pool of pools) {
    for (const cycle of pool) {
      const item = cycle.items.find((i) => i.subject_id === subjectId);
      if (item) return { cycleId: cycle.id, cycleSubjectId: item.id };
    }
  }
  return null;
}

export interface OrphanSessionLinkPlan {
  sessionId: string;
  cycleId: string;
  cycleSubjectId: string;
  addedMinutes: number;
}

/**
 * Planeja a reconciliação de sessões concluídas sem vínculo com ciclo
 * (ex.: sessão iniciada pelo cronômetro sem selecionar o ciclo). Só entram
 * sessões sem cycle_subject_id — sessões já vinculadas nunca são
 * recreditadas, então rodar de novo não duplica horas nem desfaz o reset
 * de rodada (que zera completed_minutes mantendo o histórico vinculado).
 */
export function planOrphanStudySessionLinks(
  sessions: Array<
    Pick<
      StudySession,
      'id' | 'subject_id' | 'cycle_id' | 'cycle_subject_id' | 'session_date' | 'net_seconds' | 'status' | 'deleted_at'
    >
  >,
  cycles: StudyCycleWithSubjects[],
): OrphanSessionLinkPlan[] {
  const plans: OrphanSessionLinkPlan[] = [];
  for (const session of sessions) {
    if (session.status !== 'completed' || session.deleted_at) continue;
    if (session.cycle_subject_id) continue;
    const addedMinutes = Math.round((session.net_seconds ?? 0) / 60);
    if (addedMinutes <= 0) continue;
    const link = resolveCycleLinkForSession(
      cycles,
      session.subject_id,
      session.session_date,
      session.cycle_id,
    );
    if (!link) continue;
    plans.push({
      sessionId: session.id,
      cycleId: link.cycleId,
      cycleSubjectId: link.cycleSubjectId,
      addedMinutes,
    });
  }
  return plans;
}

async function fetchCyclesWithItems(): Promise<StudyCycleWithSubjects[]> {
  const [cyclesRes, itemsRes] = await Promise.all([
    supabase.from('study_cycles').select('*').neq('status', 'archived'),
    supabase.from('study_cycle_subjects').select('*').order('sort_order', { ascending: true }),
  ]);
  if (cyclesRes.error) throw cyclesRes.error;
  if (itemsRes.error) throw itemsRes.error;
  const cycles = sortStudyCycles((cyclesRes.data ?? []) as StudyCycle[]);
  const items = (itemsRes.data ?? []) as StudyCycleSubject[];
  return cycles.map((c) => ({
    ...c,
    items: items.filter((i) => i.cycle_id === c.id).sort((a, b) => a.sort_order - b.sort_order),
  }));
}

/**
 * Resolve o vínculo com o ciclo quando a sessão nasceu sem ele. Falha de
 * rede não bloqueia a sessão: ela fica órfã e a reconciliação na tela de
 * Ciclos vincula depois.
 */
async function resolveMissingCycleLink(params: {
  subjectId: string;
  sessionDate: string;
  cycleId?: string | null;
  cycleSubjectId?: string | null;
}): Promise<CycleLink | null> {
  if (params.cycleId && params.cycleSubjectId) {
    return { cycleId: params.cycleId, cycleSubjectId: params.cycleSubjectId };
  }
  try {
    const cycles = await fetchCyclesWithItems();
    return resolveCycleLinkForSession(cycles, params.subjectId, params.sessionDate, params.cycleId);
  } catch {
    return null;
  }
}

/**
 * Vincula e credita sessões concluídas órfãs ao ciclo correspondente.
 * Idempotente: a atualização só acontece enquanto cycle_subject_id estiver
 * nulo, e o crédito só é feito para a sessão efetivamente vinculada nesta
 * passagem. Retorna quantas sessões foram reconciliadas.
 */
export async function reconcileOrphanStudySessions(
  sessions: StudySession[],
  cycles: StudyCycleWithSubjects[],
): Promise<number> {
  const plans = planOrphanStudySessionLinks(sessions, cycles);
  let reconciled = 0;
  for (const plan of plans) {
    const { data, error } = await supabase
      .from('study_sessions')
      .update({ cycle_id: plan.cycleId, cycle_subject_id: plan.cycleSubjectId })
      .eq('id', plan.sessionId)
      .is('cycle_subject_id', null)
      .select('id');
    if (error || !data || data.length === 0) continue;
    await creditStudyMinutesToCycle({
      cycleId: plan.cycleId,
      cycleSubjectId: plan.cycleSubjectId,
      addedMinutes: plan.addedMinutes,
    });
    reconciled += 1;
  }
  return reconciled;
}

async function creditStudyMinutesToCycle(params: {
  cycleId?: string | null;
  cycleSubjectId?: string | null;
  addedMinutes: number;
}) {
  if (!params.cycleSubjectId || params.addedMinutes <= 0) return;

  const { data: cs } = await supabase
    .from('study_cycle_subjects')
    .select('*')
    .eq('id', params.cycleSubjectId)
    .maybeSingle();

  if (!cs) return;
  const nextCompleted = (cs.completed_minutes ?? 0) + params.addedMinutes;
  await supabase
    .from('study_cycle_subjects')
    .update({
      completed_minutes: nextCompleted,
      last_studied_at: new Date().toISOString(),
    })
    .eq('id', params.cycleSubjectId);

  // Se concluiu a meta da matéria atual no ciclo, avançar automaticamente para a próxima
  if (params.cycleId && nextCompleted >= (cs.target_minutes ?? 0)) {
    const { data: cycle } = await supabase
      .from('study_cycles')
      .select('*')
      .eq('id', params.cycleId)
      .maybeSingle();
    const { data: allItems } = await supabase
      .from('study_cycle_subjects')
      .select('id, sort_order, completed_minutes, target_minutes')
      .eq('cycle_id', params.cycleId)
      .order('sort_order', { ascending: true });

    if (cycle && allItems && allItems.length > 0) {
      const currentIdx = allItems.findIndex((i) => i.id === params.cycleSubjectId);
      const nextIdx = (currentIdx + 1) % allItems.length;
      const allCompleted = allItems.every(
        (i) => (i.id === params.cycleSubjectId ? nextCompleted : i.completed_minutes) >= i.target_minutes,
      );
      await supabase
        .from('study_cycles')
        .update({
          current_position: nextIdx,
          cycle_round: allCompleted ? (cycle.cycle_round ?? 1) + 1 : cycle.cycle_round,
        })
        .eq('id', params.cycleId);
    }
  }
}

export async function startLiveStudySession(
  userId: string,
  input: {
    subject_id: string;
    topic_id?: string | null;
    cycle_id?: string | null;
    cycle_subject_id?: string | null;
    activity_type: StudyActivityType;
    mode: StudySessionMode;
    planned_minutes?: number | null;
    notes?: string | null;
    timezone?: string;
  },
) {
  // Impede duas sessões simultâneas antes mesmo de bater na constraint única do Postgres
  const { data: existing } = await supabase
    .from('study_sessions')
    .select('id')
    .in('status', ['running', 'paused'])
    .is('deleted_at', null)
    .maybeSingle();

  if (existing) {
    throw new Error(
      'Já existe uma sessão de estudo ativa. Finalize ou cancele a sessão atual antes de iniciar outra.',
    );
  }

  const sessionDate = getTodayISO(input.timezone);
  const link = await resolveMissingCycleLink({
    subjectId: input.subject_id,
    sessionDate,
    cycleId: input.cycle_id,
    cycleSubjectId: input.cycle_subject_id,
  });
  const id = generateUuidV7();
  const nowIso = new Date().toISOString();
  const payload = {
    id,
    user_id: userId,
    subject_id: input.subject_id,
    topic_id: input.topic_id || null,
    cycle_id: link?.cycleId ?? input.cycle_id ?? null,
    cycle_subject_id: link?.cycleSubjectId ?? input.cycle_subject_id ?? null,
    session_date: sessionDate,
    started_at: nowIso,
    planned_minutes: input.planned_minutes ?? null,
    net_seconds: 0,
    paused_seconds: 0,
    activity_type: input.activity_type,
    mode: input.mode,
    pomodoro_cycles_completed: 0,
    status: 'running',
    notes: input.notes?.trim() || null,
  };

  const { error } = await supabase.from('study_sessions').insert(payload);
  if (error) {
    if (error.code === '23505') {
      throw new Error('Já existe uma sessão de estudo em andamento em outro dispositivo.');
    }
    throw error;
  }
  return id;
}

export async function pauseLiveStudySession(userId: string, session: StudySession) {
  const nowIso = new Date().toISOString();
  const pauseId = generateUuidV7();

  const { error: pauseErr } = await supabase.from('study_session_pauses').insert({
    id: pauseId,
    user_id: userId,
    session_id: session.id,
    paused_at: nowIso,
    duration_seconds: 0,
  });
  if (pauseErr) throw pauseErr;

  const { error: sessErr } = await supabase
    .from('study_sessions')
    .update({ status: 'paused' })
    .eq('id', session.id);
  if (sessErr) throw sessErr;
}

export async function resumeLiveStudySession(
  session: StudySession,
  pauses: StudySessionPause[],
) {
  const nowIso = new Date().toISOString();
  const openPause = pauses.find((p) => !p.resumed_at);

  if (openPause) {
    const duration = Math.max(
      0,
      Math.floor((new Date(nowIso).getTime() - new Date(openPause.paused_at).getTime()) / 1000),
    );
    const { error: pErr } = await supabase
      .from('study_session_pauses')
      .update({ resumed_at: nowIso, duration_seconds: duration })
      .eq('id', openPause.id);
    if (pErr) throw pErr;
  }

  const { error: sErr } = await supabase
    .from('study_sessions')
    .update({ status: 'running' })
    .eq('id', session.id);
  if (sErr) throw sErr;
}

export async function finishLiveStudySession(params: {
  session: StudySession;
  pauses: StudySessionPause[];
  notes?: string | null;
  pomodoroCyclesCompleted?: number;
  topicId?: string | null;
  activityType?: StudyActivityType;
}) {
  const { session, pauses, notes, pomodoroCyclesCompleted, topicId, activityType } = params;
  const nowIso = new Date().toISOString();
  const nowMs = new Date(nowIso).getTime();

  // Fechar pausa aberta, se houver
  const openPause = pauses.find((p) => !p.resumed_at);
  const closedPauses = pauses.map((p) => ({ ...p }));
  if (openPause) {
    const duration = Math.max(0, Math.floor((nowMs - new Date(openPause.paused_at).getTime()) / 1000));
    await supabase
      .from('study_session_pauses')
      .update({ resumed_at: nowIso, duration_seconds: duration })
      .eq('id', openPause.id);
    const idx = closedPauses.findIndex((p) => p.id === openPause.id);
    if (idx >= 0) {
      closedPauses[idx] = { ...closedPauses[idx], resumed_at: nowIso, duration_seconds: duration };
    }
  }

  const { netSeconds, pausedSeconds } = calculateSessionNetSeconds(
    { ...session, ended_at: nowIso, status: 'completed' },
    closedPauses,
    nowMs,
  );

  // Sessão iniciada sem vínculo (cronômetro direto) é vinculada ao ciclo
  // que cobre a data e contém a matéria, para creditar no ciclo também.
  const link = await resolveMissingCycleLink({
    subjectId: session.subject_id,
    sessionDate: session.session_date,
    cycleId: session.cycle_id,
    cycleSubjectId: session.cycle_subject_id,
  });

  const { error } = await supabase
    .from('study_sessions')
    .update({
      status: 'completed',
      ended_at: nowIso,
      net_seconds: netSeconds,
      paused_seconds: pausedSeconds,
      cycle_id: link?.cycleId ?? session.cycle_id,
      cycle_subject_id: link?.cycleSubjectId ?? session.cycle_subject_id,
      notes: notes !== undefined ? notes?.trim() || null : session.notes,
      topic_id: topicId !== undefined ? topicId || null : session.topic_id,
      activity_type: activityType ?? session.activity_type,
      pomodoro_cycles_completed:
        pomodoroCyclesCompleted ?? session.pomodoro_cycles_completed,
    })
    .eq('id', session.id);

  if (error) throw error;

  const addedMinutes = Math.max(1, Math.round(netSeconds / 60));
  if (netSeconds >= 30) {
    await creditStudyMinutesToCycle({
      cycleId: link?.cycleId ?? session.cycle_id,
      cycleSubjectId: link?.cycleSubjectId ?? session.cycle_subject_id,
      addedMinutes,
    });
  }

  return { netSeconds, pausedSeconds };
}

export async function cancelLiveStudySession(sessionId: string) {
  const { error } = await supabase
    .from('study_sessions')
    .update({ status: 'cancelled', ended_at: new Date().toISOString() })
    .eq('id', sessionId);
  if (error) throw error;
}

export async function registerManualStudySession(
  userId: string,
  input: {
    subject_id: string;
    topic_id?: string | null;
    cycle_id?: string | null;
    cycle_subject_id?: string | null;
    session_date: string;
    start_time: string;
    end_time: string;
    effective_minutes: number;
    activity_type: StudyActivityType;
    notes?: string | null;
  },
) {
  const link = await resolveMissingCycleLink({
    subjectId: input.subject_id,
    sessionDate: input.session_date,
    cycleId: input.cycle_id,
    cycleSubjectId: input.cycle_subject_id,
  });
  const id = generateUuidV7();
  const startedAt = new Date(`${input.session_date}T${input.start_time}:00-03:00`).toISOString();
  const endedAt = new Date(`${input.session_date}T${input.end_time}:00-03:00`).toISOString();
  const netSeconds = Math.max(60, Math.round(input.effective_minutes * 60));

  const res = await mutateCloudWithOfflineFallback({
    table: 'study_sessions',
    operation: 'upsert',
    recordId: id,
    payload: {
      id,
      user_id: userId,
      subject_id: input.subject_id,
      topic_id: input.topic_id || null,
      cycle_id: link?.cycleId ?? input.cycle_id ?? null,
      cycle_subject_id: link?.cycleSubjectId ?? input.cycle_subject_id ?? null,
      session_date: input.session_date,
      started_at: startedAt,
      ended_at: endedAt,
      planned_minutes: Math.round(input.effective_minutes),
      net_seconds: netSeconds,
      paused_seconds: 0,
      activity_type: input.activity_type,
      mode: 'manual',
      pomodoro_cycles_completed: 0,
      status: 'completed',
      notes: input.notes?.trim() || null,
    },
  });
  if (res.error) throw res.error;

  await creditStudyMinutesToCycle({
    cycleId: link?.cycleId ?? input.cycle_id,
    cycleSubjectId: link?.cycleSubjectId ?? input.cycle_subject_id,
    addedMinutes: Math.round(input.effective_minutes),
  });

  return id;
}

export async function softDeleteStudySession(sessionId: string) {
  const res = await mutateCloudWithOfflineFallback({
    table: 'study_sessions',
    operation: 'update',
    recordId: sessionId,
    payload: { deleted_at: new Date().toISOString() },
  });
  if (res.error) throw res.error;
}

// ============================================================================
// MUTAÇÕES — CICLOS DE ESTUDOS E REORGANIZAÇÃO INTELIGENTE
// ============================================================================

export function calculateAutoDistribution(
  items: Array<{ subject_id: string; priority: number }>,
  weeklyGoalMinutes: number,
): Record<string, number> {
  const totalWeight = items.reduce((acc, i) => acc + Math.max(1, i.priority), 0);
  if (totalWeight === 0 || items.length === 0) return {};

  const result: Record<string, number> = {};
  let allocated = 0;
  items.forEach((item, idx) => {
    if (idx === items.length - 1) {
      result[item.subject_id] = Math.max(15, weeklyGoalMinutes - allocated);
    } else {
      const share = Math.max(
        15,
        Math.round(((Math.max(1, item.priority) / totalWeight) * weeklyGoalMinutes) / 15) * 15,
      );
      result[item.subject_id] = share;
      allocated += share;
    }
  });
  return result;
}

export async function saveStudyCycle(
  userId: string,
  input: {
    id?: string;
    name: string;
    description?: string | null;
    start_date: string;
    end_date?: string | null;
    weekly_goal_minutes: number;
    monthly_goal_minutes: number;
    status: StudyCycle['status'];
    subjects: Array<{
      id?: string;
      subject_id: string;
      priority: number;
      target_minutes: number;
      completed_minutes?: number;
      carried_over_minutes?: number;
    }>;
  },
) {
  const cycleId = input.id ?? generateUuidV7();
  const { error: cycleErr } = await supabase.from('study_cycles').upsert({
    id: cycleId,
    user_id: userId,
    name: input.name.trim(),
    description: input.description?.trim() || null,
    start_date: input.start_date,
    end_date: input.end_date || null,
    weekly_goal_minutes: Math.max(0, Math.round(input.weekly_goal_minutes)),
    monthly_goal_minutes: Math.max(0, Math.round(input.monthly_goal_minutes)),
    status: input.status,
  });
  if (cycleErr) throw cycleErr;

  // Remover somente itens retirados do ciclo (mantendo o histórico de study_sessions intacto!)
  const keepSubjectIds = input.subjects.map((s) => s.subject_id);
  const { data: existingItems } = await supabase
    .from('study_cycle_subjects')
    .select('id, subject_id')
    .eq('cycle_id', cycleId);

  const toRemove = (existingItems ?? []).filter((e) => !keepSubjectIds.includes(e.subject_id));
  if (toRemove.length > 0) {
    await supabase
      .from('study_cycle_subjects')
      .delete()
      .in(
        'id',
        toRemove.map((r) => r.id),
      );
  }

  for (let i = 0; i < input.subjects.length; i += 1) {
    const item = input.subjects[i];
    const existingMatch = (existingItems ?? []).find((e) => e.subject_id === item.subject_id);
    await supabase.from('study_cycle_subjects').upsert(
      {
        id: existingMatch?.id ?? item.id ?? generateUuidV7(),
        user_id: userId,
        cycle_id: cycleId,
        subject_id: item.subject_id,
        sort_order: i,
        priority: item.priority,
        target_minutes: Math.max(15, Math.round(item.target_minutes)),
        completed_minutes: item.completed_minutes ?? 0,
        carried_over_minutes: item.carried_over_minutes ?? 0,
      },
      { onConflict: 'cycle_id,subject_id' },
    );
  }

  return cycleId;
}

/**
 * Reorganização inteligente do ciclo:
 * Redistribui o tempo restante não cumprido de uma matéria entre as próximas matérias
 * do ciclo proporcionalmente à prioridade, preservando 100% do histórico anterior.
 */
export async function redistributeCycleRemainingTime(params: {
  cycle: StudyCycleWithSubjects;
  sourceItem: StudyCycleSubject;
  subjectNames: Map<string, string>;
  note?: string;
}) {
  const { cycle, sourceItem, subjectNames, note } = params;
  const remaining = Math.max(0, sourceItem.target_minutes - sourceItem.completed_minutes);
  if (remaining <= 0) {
    throw new Error('Esta matéria já cumpriu todo o tempo planejado no ciclo.');
  }

  const otherItems = cycle.items.filter((i) => i.id !== sourceItem.id);
  if (otherItems.length === 0) {
    throw new Error('Adicione ao menos outra matéria no ciclo para redistribuir o tempo.');
  }

  const totalPriority = otherItems.reduce((acc, i) => acc + Math.max(1, i.priority), 0);
  let distributed = 0;
  const targets: RebalanceHistoryEntry['targets'] = [];

  for (let idx = 0; idx < otherItems.length; idx += 1) {
    const target = otherItems[idx];
    const share =
      idx === otherItems.length - 1
        ? remaining - distributed
        : Math.round((Math.max(1, target.priority) / totalPriority) * remaining);
    distributed += share;

    if (share > 0) {
      await supabase
        .from('study_cycle_subjects')
        .update({
          target_minutes: target.target_minutes + share,
          carried_over_minutes: (target.carried_over_minutes ?? 0) + share,
        })
        .eq('id', target.id);

      targets.push({
        subject_id: target.subject_id,
        subject_name: subjectNames.get(target.subject_id) ?? 'Matéria',
        added_minutes: share,
      });
    }
  }

  // Ajusta meta da matéria de origem para o já concluído sem apagar nenhuma sessão histórica
  await supabase
    .from('study_cycle_subjects')
    .update({
      target_minutes: sourceItem.completed_minutes,
      carried_over_minutes: (sourceItem.carried_over_minutes ?? 0) - remaining,
    })
    .eq('id', sourceItem.id);

  const historyEntry: RebalanceHistoryEntry = {
    at: new Date().toISOString(),
    from_subject_id: sourceItem.subject_id,
    from_subject_name: subjectNames.get(sourceItem.subject_id) ?? 'Matéria',
    redistributed_minutes: remaining,
    targets,
    note: note?.trim() || undefined,
  };

  const nextPos = (cycle.items.findIndex((i) => i.id === sourceItem.id) + 1) % cycle.items.length;

  await supabase
    .from('study_cycles')
    .update({
      current_position: nextPos,
      rebalance_history: [...(cycle.rebalance_history ?? []), historyEntry],
    })
    .eq('id', cycle.id);

  return historyEntry;
}
