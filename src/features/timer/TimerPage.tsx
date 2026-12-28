import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  Play,
  Pause,
  Square,
  XCircle,
  Timer as TimerIcon,
  Coffee,
  BookOpen,
  Repeat,
  RotateCcw,
  Volume2,
  VolumeX,
  Plus,
  Loader2,
  CheckCircle2,
  ListChecks,
} from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import {
  useSubjects,
  useStudyTopics,
  useStudyCycles,
  useActiveStudySession,
  useStudySessions,
  calculateSessionNetSeconds,
  startLiveStudySession,
  pauseLiveStudySession,
  resumeLiveStudySession,
  finishLiveStudySession,
  cancelLiveStudySession,
  ACTIVITY_TYPE_LABELS,
} from '@/features/studies/studiesApi';
import {
  formatDateBR,
  formatMinutesHuman,
  formatSecondsClock,
  formatTimeShort,
} from '@/lib/dates';
import { EmptyState, PageLoader, toast } from '@/components/ui/Primitives';
import type { StudyActivityType, StudySessionMode } from '@/types/database';
import { anpdSlugForAtlasName } from '@/features/anpd/anpdData';

function playGentleChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.25);
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.16, ctx.currentTime + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.52);
  } catch {
    // ignore audio block
  }
}

export function TimerPage() {
  const { user, profile, settings } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();

  const { data: subjects = [], isLoading: loadingSubjects } = useSubjects(user?.id);
  const { data: topics = [] } = useStudyTopics(user?.id);
  const { data: cycles = [] } = useStudyCycles(user?.id);
  const { data: activeBundle, isLoading: loadingActive } = useActiveStudySession(user?.id);
  const { data: recentSessions = [] } = useStudySessions(user?.id);

  const [mode, setMode] = useState<StudySessionMode>('stopwatch');
  const [subjectId, setSubjectId] = useState(searchParams.get('subjectId') ?? '');
  const [topicId, setTopicId] = useState('');
  const [cycleId, setCycleId] = useState(searchParams.get('cycleId') ?? '');
  const [cycleSubjectId, setCycleSubjectId] = useState(searchParams.get('cycleSubjectId') ?? '');
  const [activityType, setActivityType] = useState<StudyActivityType>('theory');
  const [plannedMinutes, setPlannedMinutes] = useState('');
  const [notes, setNotes] = useState('');

  // Pomodoro state
  const [pomodoroFocusMin, setPomodoroFocusMin] = useState(settings?.pomodoro_focus_minutes ?? 25);
  const [pomodoroShortMin, setPomodoroShortMin] = useState(
    settings?.pomodoro_short_break_minutes ?? 5,
  );
  const [pomodoroLongMin, setPomodoroLongMin] = useState(
    settings?.pomodoro_long_break_minutes ?? 15,
  );
  const [pomodoroCyclesTarget, setPomodoroCyclesTarget] = useState(
    settings?.pomodoro_cycles_before_long ?? 4,
  );
  const [pomodoroBreakRemaining, setPomodoroBreakRemaining] = useState<number | null>(null);
  const [pomodoroCyclesDone, setPomodoroCyclesDone] = useState(0);
  const [soundEnabled, setSoundEnabled] = useState(true);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [finishedAnpd, setFinishedAnpd] = useState<{ slug: string; nome: string } | null>(null);
  const lastCompletedPomodoroRef = useRef(0);

  // Sincronizar defaults de settings
  useEffect(() => {
    if (!settings) return;
    setPomodoroFocusMin(settings.pomodoro_focus_minutes);
    setPomodoroShortMin(settings.pomodoro_short_break_minutes);
    setPomodoroLongMin(settings.pomodoro_long_break_minutes);
    setPomodoroCyclesTarget(settings.pomodoro_cycles_before_long);
  }, [settings]);

  // Preencher parâmetros da URL ou primeira matéria disponível
  useEffect(() => {
    const qSubj = searchParams.get('subjectId');
    const qCycle = searchParams.get('cycleId');
    const qCycleSubj = searchParams.get('cycleSubjectId');
    if (qSubj) setSubjectId(qSubj);
    if (qCycle) setCycleId(qCycle);
    if (qCycleSubj) setCycleSubjectId(qCycleSubj);
  }, [searchParams]);

  useEffect(() => {
    if (!subjectId && subjects.length > 0) {
      const firstActive = subjects.find((s) => s.status === 'active') ?? subjects[0];
      setSubjectId(firstActive.id);
    }
  }, [subjects, subjectId]);

  // Restaurar campos quando uma sessão ativa for recuperada do banco (F5 / outro aparelho)
  useEffect(() => {
    if (!activeBundle) return;
    const s = activeBundle.session;
    setSubjectId(s.subject_id);
    setTopicId(s.topic_id ?? '');
    setCycleId(s.cycle_id ?? '');
    setCycleSubjectId(s.cycle_subject_id ?? '');
    setActivityType(s.activity_type);
    setMode(s.mode === 'manual' ? 'stopwatch' : s.mode);
    setNotes(s.notes ?? '');
    setPomodoroCyclesDone(s.pomodoro_cycles_completed ?? 0);
  }, [activeBundle?.session.id]);

  // Tick de 1 segundo para atualização visual (verdade sempre baseada nos timestamps do banco)
  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now());
      setPomodoroBreakRemaining((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          if (soundEnabled) playGentleChime();
          toast('Descanso Pomodoro finalizado!', 'info', 'Retome o cronômetro para iniciar o próximo ciclo.');
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [soundEnabled]);

  const elapsed = useMemo(() => {
    if (!activeBundle) return { netSeconds: 0, pausedSeconds: 0 };
    return calculateSessionNetSeconds(activeBundle.session, activeBundle.pauses, nowMs);
  }, [activeBundle, nowMs]);

  // Detectar conclusão de ciclo Pomodoro durante sessão ativa
  const focusDurationSec = Math.max(60, pomodoroFocusMin * 60);
  const completedCyclesFromClock =
    activeBundle && mode === 'pomodoro' ? Math.floor(elapsed.netSeconds / focusDurationSec) : 0;
  const pomodoroCurrentRemainingSec =
    mode === 'pomodoro'
      ? Math.max(0, focusDurationSec - (elapsed.netSeconds % focusDurationSec))
      : 0;

  useEffect(() => {
    if (
      activeBundle &&
      activeBundle.session.status === 'running' &&
      mode === 'pomodoro' &&
      completedCyclesFromClock > lastCompletedPomodoroRef.current
    ) {
      lastCompletedPomodoroRef.current = completedCyclesFromClock;
      setPomodoroCyclesDone(completedCyclesFromClock);
      if (soundEnabled) playGentleChime();
      const isLongBreak = completedCyclesFromClock % pomodoroCyclesTarget === 0;
      const breakMinutes = isLongBreak ? pomodoroLongMin : pomodoroShortMin;
      toast(
        `Ciclo Pomodoro #${completedCyclesFromClock} concluído!`,
        'success',
        `Hora da ${isLongBreak ? 'pausa longa' : 'pausa curta'} de ${breakMinutes} min.`,
      );
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        new Notification('ATLAS • Pomodoro concluído', {
          body: `Ciclo #${completedCyclesFromClock} concluído. Pausa sugerida de ${breakMinutes} minutos.`,
          icon: `${import.meta.env.BASE_URL}icons/atlas-192.png`,
        });
      }
      setPomodoroBreakRemaining(breakMinutes * 60);
      if (user) {
        void pauseLiveStudySession(user.id, activeBundle.session).then(() =>
          queryClient.invalidateQueries({ queryKey: ['active_study_session'] }),
        );
      }
    }
  }, [
    activeBundle,
    mode,
    completedCyclesFromClock,
    pomodoroCyclesTarget,
    pomodoroLongMin,
    pomodoroShortMin,
    soundEnabled,
    user,
    queryClient,
  ]);

  const filteredTopics = useMemo(
    () => topics.filter((t) => t.subject_id === subjectId),
    [topics, subjectId],
  );

  const subjectMap = useMemo(() => {
    const map = new Map(subjects.map((s) => [s.id, s]));
    return map;
  }, [subjects]);

  async function invalidateStudyQueries() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['active_study_session'] }),
      queryClient.invalidateQueries({ queryKey: ['study_sessions'] }),
      queryClient.invalidateQueries({ queryKey: ['study_cycles'] }),
      queryClient.invalidateQueries({ queryKey: ['unified_timeline'] }),
    ]);
  }

  async function handleStart() {
    if (!user || !subjectId) {
      toast('Selecione uma matéria', 'warning');
      return;
    }
    setBusy(true);
    try {
      lastCompletedPomodoroRef.current = 0;
      setPomodoroCyclesDone(0);
      setPomodoroBreakRemaining(null);

      // Vincular automaticamente ao item do ciclo caso um ciclo esteja selecionado
      let resolvedCycleSubjectId = cycleSubjectId || null;
      if (cycleId && !resolvedCycleSubjectId) {
        const cycle = cycles.find((c) => c.id === cycleId);
        const match = cycle?.items.find((i) => i.subject_id === subjectId);
        resolvedCycleSubjectId = match?.id ?? null;
      }

      await startLiveStudySession(user.id, {
        subject_id: subjectId,
        topic_id: topicId || null,
        cycle_id: cycleId || null,
        cycle_subject_id: resolvedCycleSubjectId,
        activity_type: activityType,
        mode,
        planned_minutes: plannedMinutes
          ? Number(plannedMinutes)
          : mode === 'pomodoro'
            ? pomodoroFocusMin
            : null,
        notes,
        timezone: profile?.timezone,
      });
      await invalidateStudyQueries();
      toast('Sessão de estudo iniciada na nuvem', 'success', 'Pode recarregar ou trocar de aparelho com segurança.');
    } catch (err) {
      toast('Não foi possível iniciar', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handlePause() {
    if (!user || !activeBundle) return;
    setBusy(true);
    try {
      await pauseLiveStudySession(user.id, activeBundle.session);
      await invalidateStudyQueries();
    } catch (err) {
      toast('Erro ao pausar', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleResume() {
    if (!activeBundle) return;
    setBusy(true);
    try {
      setPomodoroBreakRemaining(null);
      await resumeLiveStudySession(activeBundle.session, activeBundle.pauses);
      await invalidateStudyQueries();
    } catch (err) {
      toast('Erro ao retomar', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleFinish() {
    if (!activeBundle) return;
    const finishedSubject = subjectMap.get(activeBundle.session.subject_id);
    setBusy(true);
    try {
      const { netSeconds } = await finishLiveStudySession({
        session: activeBundle.session,
        pauses: activeBundle.pauses,
        notes,
        topicId: topicId || null,
        activityType,
        pomodoroCyclesCompleted: Math.max(pomodoroCyclesDone, completedCyclesFromClock),
      });
      setPomodoroBreakRemaining(null);
      setNotes('');
      await invalidateStudyQueries();
      toast(
        'Sessão salva com sucesso!',
        'success',
        `Tempo líquido contabilizado: ${formatSecondsClock(netSeconds)} (pausas descontadas).`,
      );
      // Material ANPD: oferece as questões do conteúdo do dia da matéria.
      const anpdSlug = anpdSlugForAtlasName(finishedSubject?.name);
      setFinishedAnpd(
        anpdSlug && finishedSubject ? { slug: anpdSlug, nome: finishedSubject.name } : null,
      );
    } catch (err) {
      toast('Erro ao finalizar sessão', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel() {
    if (!activeBundle) return;
    setBusy(true);
    try {
      await cancelLiveStudySession(activeBundle.session.id);
      setPomodoroBreakRemaining(null);
      await invalidateStudyQueries();
      toast('Sessão descartada', 'info');
    } finally {
      setBusy(false);
    }
  }

  if (loadingSubjects || loadingActive) {
    return <PageLoader />;
  }

  if (subjects.length === 0) {
    return (
      <EmptyState
        icon={<BookOpen className="h-6 w-6" />}
        title="Cadastre sua primeira matéria para usar o Cronômetro"
        description="O cronômetro do ATLAS vincula cada sessão a uma matéria e atualiza automaticamente o Dashboard de Estudos, Meu Tempo e Ciclos."
        action={
          <Link to="/estudos" className="atlas-btn-primary px-4 py-2.5 text-xs inline-flex items-center gap-2">
            <Plus className="h-4 w-4" />
            Cadastrar matérias em Estudos
          </Link>
        }
      />
    );
  }

  const activeSubject = activeBundle ? subjectMap.get(activeBundle.session.subject_id) : subjectMap.get(subjectId);
  const completedToday = recentSessions.filter((s) => s.status === 'completed').slice(0, 8);

  return (
    <div className="space-y-5">
      {finishedAnpd && (
        <div className="atlas-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 border-[var(--accent)]/40">
          <div className="min-w-0">
            <p className="font-display text-sm font-bold text-[var(--text-primary)]">
              Sessão de {finishedAnpd.nome} finalizada
            </p>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              As questões do conteúdo estudado hoje já estão separadas para você praticar.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              to={`/anpd?materia=${finishedAnpd.slug}&aba=questoes`}
              className="atlas-btn-primary px-4 py-2.5 text-xs inline-flex items-center gap-1.5"
            >
              <ListChecks className="h-4 w-4" />
              Questões do conteúdo de hoje
            </Link>
            <button
              type="button"
              onClick={() => setFinishedAnpd(null)}
              className="atlas-btn-secondary px-3 py-2.5 text-xs"
            >
              Agora não
            </button>
          </div>
        </div>
      )}
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Coluna principal do Cronômetro */}
      <div className="lg:col-span-7 space-y-5">
        <div className="atlas-card p-6 sm:p-8 text-center relative overflow-hidden">
          <div className="flex items-center justify-between gap-2 mb-6">
            <div className="inline-flex p-1 rounded-xl bg-[var(--bg-input)] border border-[var(--border)]">
              <button
                type="button"
                disabled={Boolean(activeBundle)}
                onClick={() => setMode('stopwatch')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 ${
                  mode === 'stopwatch'
                    ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                    : 'text-[var(--text-secondary)]'
                } disabled:opacity-60`}
              >
                <TimerIcon className="h-3.5 w-3.5" />
                Cronômetro Livre
              </button>
              <button
                type="button"
                disabled={Boolean(activeBundle)}
                onClick={() => setMode('pomodoro')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 ${
                  mode === 'pomodoro'
                    ? 'bg-[var(--violet)] text-white'
                    : 'text-[var(--text-secondary)]'
                } disabled:opacity-60`}
              >
                <Coffee className="h-3.5 w-3.5" />
                Modo Pomodoro
              </button>
            </div>

            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              className="p-2 rounded-xl border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              title={soundEnabled ? 'Silenciar alerta sonoro' : 'Ativar alerta sonoro'}
            >
              {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
          </div>

          {/* Status pill */}
          <div className="flex items-center justify-center gap-2 mb-3">
            {activeSubject && (
              <span
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold"
                style={{
                  backgroundColor: `${activeSubject.color}20`,
                  color: activeSubject.color,
                }}
              >
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: activeSubject.color }} />
                {activeSubject.name}
              </span>
            )}
            {activeBundle && (
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                  activeBundle.session.status === 'running'
                    ? 'bg-[var(--emerald-soft)] text-[var(--emerald)]'
                    : 'bg-[var(--amber-soft)] text-[var(--amber)]'
                }`}
              >
                {activeBundle.session.status === 'running' ? 'Em andamento (nuvem)' : 'Pausado'}
              </span>
            )}
          </div>

          {/* Mostrador principal */}
          {pomodoroBreakRemaining !== null ? (
            <div className="my-4">
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--violet)] mb-1">
                Intervalo de Descanso Pomodoro
              </p>
              <div className="font-mono-num text-5xl sm:text-6xl font-bold text-[var(--violet)] tracking-tight">
                {formatSecondsClock(pomodoroBreakRemaining)}
              </div>
              <button
                type="button"
                onClick={() => setPomodoroBreakRemaining(null)}
                className="mt-2 text-xs text-[var(--text-secondary)] hover:underline"
              >
                Pular descanso
              </button>
            </div>
          ) : (
            <div className="my-4">
              <div className="font-mono-num text-5xl sm:text-7xl font-bold text-[var(--text-primary)] tracking-tight">
                {mode === 'pomodoro' && activeBundle
                  ? formatSecondsClock(pomodoroCurrentRemainingSec)
                  : formatSecondsClock(elapsed.netSeconds)}
              </div>
              <div className="flex flex-wrap items-center justify-center gap-4 mt-3 text-xs text-[var(--text-secondary)] font-mono-num">
                <span>Tempo líquido: {formatSecondsClock(elapsed.netSeconds)}</span>
                <span>Pausas descontadas: {formatSecondsClock(elapsed.pausedSeconds)}</span>
                {mode === 'pomodoro' && (
                  <span className="text-[var(--violet)] font-semibold">
                    Ciclos: {Math.max(pomodoroCyclesDone, completedCyclesFromClock)} / {pomodoroCyclesTarget}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Controles */}
          <div className="flex flex-wrap items-center justify-center gap-3 mt-7">
            {!activeBundle ? (
              <button
                type="button"
                disabled={busy || !subjectId}
                onClick={() => void handleStart()}
                className="atlas-btn-primary px-7 py-3 text-sm inline-flex items-center gap-2 shadow-lg disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4 fill-current" />}
                Iniciar sessão de estudo
              </button>
            ) : (
              <>
                {activeBundle.session.status === 'running' ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handlePause()}
                    className="px-5 py-2.5 rounded-xl bg-[var(--amber-soft)] text-[var(--amber)] border border-[var(--amber)]/30 text-sm font-semibold inline-flex items-center gap-2"
                  >
                    <Pause className="h-4 w-4" />
                    Pausar
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleResume()}
                    className="atlas-btn-primary px-5 py-2.5 text-sm inline-flex items-center gap-2"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Retomar
                  </button>
                )}

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleFinish()}
                  className="px-5 py-2.5 rounded-xl bg-[var(--emerald)] text-white text-sm font-semibold inline-flex items-center gap-2 hover:opacity-90"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Square className="h-4 w-4 fill-current" />}
                  Finalizar e salvar
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCancel()}
                  className="px-4 py-2.5 rounded-xl text-xs font-semibold text-[var(--rose)] hover:bg-[var(--rose-soft)] inline-flex items-center gap-1.5"
                >
                  <XCircle className="h-4 w-4" />
                  Descartar
                </button>
              </>
            )}
          </div>

          <p className="text-[11px] text-[var(--text-muted)] mt-5">
            Persistência em banco de dados ativa: o tempo líquido continua exato mesmo se você atualizar a página,
            fechar a aba ou continuar pelo celular.
          </p>
        </div>

        {/* Configuração da sessão */}
        <div className="atlas-card p-5 space-y-4">
          <h3 className="font-display text-sm font-bold">Detalhes da Sessão</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Matéria *
              </label>
              <select
                value={subjectId}
                disabled={Boolean(activeBundle)}
                onChange={(e) => {
                  setSubjectId(e.target.value);
                  setTopicId('');
                }}
                className="atlas-input w-full px-3 py-2 text-sm disabled:opacity-60"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Assunto (opcional)
              </label>
              <select
                value={topicId}
                onChange={(e) => setTopicId(e.target.value)}
                className="atlas-input w-full px-3 py-2 text-sm"
              >
                <option value="">Geral da matéria</option>
                {filteredTopics.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Tipo de atividade
              </label>
              <select
                value={activityType}
                onChange={(e) => setActivityType(e.target.value as StudyActivityType)}
                className="atlas-input w-full px-3 py-2 text-sm"
              >
                {Object.entries(ACTIVITY_TYPE_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Vincular a Ciclo de Estudos
              </label>
              <select
                value={cycleId}
                disabled={Boolean(activeBundle)}
                onChange={(e) => {
                  setCycleId(e.target.value);
                  setCycleSubjectId('');
                }}
                className="atlas-input w-full px-3 py-2 text-sm disabled:opacity-60"
              >
                <option value="">Nenhum ciclo</option>
                {cycles
                  .filter((c) => c.status === 'active')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </div>

            {mode === 'stopwatch' && !activeBundle && (
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Duração planejada (min, opcional)
                </label>
                <input
                  type="number"
                  min={5}
                  max={480}
                  value={plannedMinutes}
                  onChange={(e) => setPlannedMinutes(e.target.value)}
                  placeholder="Ex.: 60"
                  className="atlas-input w-full px-3 py-2 text-sm font-mono-num"
                />
              </div>
            )}
          </div>

          {mode === 'pomodoro' && !activeBundle && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border)]">
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Foco (min)</label>
                <input
                  type="number"
                  min={5}
                  max={180}
                  value={pomodoroFocusMin}
                  onChange={(e) => setPomodoroFocusMin(Number(e.target.value))}
                  className="atlas-input w-full px-2.5 py-1.5 text-xs font-mono-num"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Pausa curta</label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={pomodoroShortMin}
                  onChange={(e) => setPomodoroShortMin(Number(e.target.value))}
                  className="atlas-input w-full px-2.5 py-1.5 text-xs font-mono-num"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Pausa longa</label>
                <input
                  type="number"
                  min={5}
                  max={90}
                  value={pomodoroLongMin}
                  onChange={(e) => setPomodoroLongMin(Number(e.target.value))}
                  className="atlas-input w-full px-2.5 py-1.5 text-xs font-mono-num"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Ciclos</label>
                <input
                  type="number"
                  min={2}
                  max={10}
                  value={pomodoroCyclesTarget}
                  onChange={(e) => setPomodoroCyclesTarget(Number(e.target.value))}
                  className="atlas-input w-full px-2.5 py-1.5 text-xs font-mono-num"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Observações da sessão
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex.: Páginas lidas, questões resolvidas, pontos de revisão..."
              className="atlas-input w-full px-3 py-2 text-sm resize-none"
            />
          </div>
        </div>
      </div>

      {/* Coluna lateral: Sessões recentes e acesso rápido a ciclos */}
      <div className="lg:col-span-5 space-y-5">
        {cycles.filter((c) => c.status === 'active').length > 0 && (
          <div className="atlas-card p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Repeat className="h-4 w-4 text-[var(--emerald)]" />
                <h3 className="font-display text-sm font-bold">Próxima Matéria do Ciclo</h3>
              </div>
              <Link to="/ciclos" className="text-xs text-[var(--accent)] hover:underline">
                Ver ciclos
              </Link>
            </div>
            {cycles
              .filter((c) => c.status === 'active')
              .slice(0, 2)
              .map((cycle) => {
                const nextItem = cycle.items[cycle.current_position] ?? cycle.items[0];
                const subj = nextItem ? subjectMap.get(nextItem.subject_id) : null;
                if (!nextItem || !subj) return null;
                return (
                  <div
                    key={cycle.id}
                    className="p-3 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)]/60 flex items-center justify-between gap-2 mb-2"
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] text-[var(--text-muted)] truncate">{cycle.name}</p>
                      <p className="text-sm font-bold text-[var(--text-primary)] truncate">
                        {subj.name}
                      </p>
                      <p className="text-[11px] font-mono-num text-[var(--text-secondary)]">
                        {formatMinutesHuman(nextItem.completed_minutes)} /{' '}
                        {formatMinutesHuman(nextItem.target_minutes)}
                      </p>
                    </div>
                    {!activeBundle && (
                      <button
                        type="button"
                        onClick={() => {
                          setSubjectId(subj.id);
                          setCycleId(cycle.id);
                          setCycleSubjectId(nextItem.id);
                          setPlannedMinutes(
                            String(Math.max(30, nextItem.target_minutes - nextItem.completed_minutes)),
                          );
                        }}
                        className="atlas-btn-secondary px-3 py-1.5 text-xs shrink-0"
                      >
                        Selecionar
                      </button>
                    )}
                  </div>
                );
              })}
          </div>
        )}

        <div className="atlas-card p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-display text-sm font-bold">Últimas Sessões Registradas</h3>
            <Link to="/estudos" className="text-xs text-[var(--accent)] hover:underline">
              Ver tudo
            </Link>
          </div>

          {completedToday.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-6 text-center">
              Nenhuma sessão concluída ainda. Inicie o cronômetro para registrar seu progresso real.
            </p>
          ) : (
            <div className="space-y-2">
              {completedToday.map((s) => {
                const subj = subjectMap.get(s.subject_id);
                return (
                  <div
                    key={s.id}
                    className="p-3 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)]/40 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: subj?.color ?? '#10B981' }}
                        />
                        <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                          {subj?.name ?? 'Matéria'}
                        </p>
                        <CheckCircle2 className="h-3.5 w-3.5 text-[var(--emerald)] shrink-0" />
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)] font-mono-num mt-0.5">
                        {formatDateBR(s.session_date)} • {ACTIVITY_TYPE_LABELS[s.activity_type]}
                        {s.ended_at
                          ? ` • ${formatTimeShort(new Date(s.started_at).toTimeString())}`
                          : ''}
                      </p>
                    </div>
                    <span className="font-mono-num text-xs font-bold text-[var(--emerald)] shrink-0">
                      {formatMinutesHuman(Math.round(s.net_seconds / 60))}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
    </div>
  );
}
