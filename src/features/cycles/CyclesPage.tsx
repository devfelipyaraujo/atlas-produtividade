import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from 'recharts';
import {
  Repeat,
  Plus,
  Play,
  SkipForward,
  Pause,
  Shuffle,
  Sparkles,
  RotateCcw,
  Edit3,
  BookOpen,
  TrendingUp,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Check,
} from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';
import {
  useSubjects,
  useStudyCycles,
  useStudySessions,
  calculateAutoDistribution,
  saveStudyCycle,
  redistributeCycleRemainingTime,
  sortStudyCycles,
  pickDefaultStudyCycle,
  reconcileOrphanStudySessions,
  type StudyCycleWithSubjects,
} from '@/features/studies/studiesApi';
import { formatDateBR, formatDateTimeBR, formatMinutesHuman, getTodayISO } from '@/lib/dates';
import { EmptyState, Modal, PageLoader, toast } from '@/components/ui/Primitives';
import type { StudyCycleSubject } from '@/types/database';

interface DraftCycleSubject {
  subject_id: string;
  priority: number;
  target_minutes: number;
  completed_minutes: number;
  carried_over_minutes: number;
}

export function CyclesPage() {
  const { user, profile } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const today = getTodayISO(profile?.timezone);

  const { data: subjects = [], isLoading: loadingSubjects } = useSubjects(user?.id);
  const { data: cycles = [], isLoading: loadingCycles } = useStudyCycles(user?.id);
  const { data: sessions = [] } = useStudySessions(user?.id);

  const [selectedCycleId, setSelectedCycleId] = useState<string | null>(null);
  const [cycleMenuOpen, setCycleMenuOpen] = useState(false);
  const cycleMenuRef = useRef<HTMLDivElement | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCycle, setEditingCycle] = useState<StudyCycleWithSubjects | null>(null);

  // Formulário do ciclo
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState('');
  const [weeklyHours, setWeeklyHours] = useState('20');
  const [monthlyHours, setMonthlyHours] = useState('80');
  const [draftItems, setDraftItems] = useState<DraftCycleSubject[]>([]);

  // Modal de Reorganização Inteligente
  const [rebalanceTarget, setRebalanceTarget] = useState<{
    cycle: StudyCycleWithSubjects;
    item: StudyCycleSubject;
  } | null>(null);
  const [rebalanceNote, setRebalanceNote] = useState('');

  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);
  const subjectNameMap = useMemo(() => new Map(subjects.map((s) => [s.id, s.name])), [subjects]);

  const orderedCycles = useMemo(() => sortStudyCycles(cycles), [cycles]);

  const activeCycle = useMemo(
    () => pickDefaultStudyCycle(orderedCycles, selectedCycleId, today),
    [orderedCycles, selectedCycleId, today],
  );

  const activeCycleIndex = useMemo(
    () => (activeCycle ? orderedCycles.findIndex((c) => c.id === activeCycle.id) : -1),
    [orderedCycles, activeCycle],
  );

  useEffect(() => {
    if (!cycleMenuOpen) return;
    function handleOutsideClick(event: MouseEvent) {
      if (cycleMenuRef.current && !cycleMenuRef.current.contains(event.target as Node)) {
        setCycleMenuOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setCycleMenuOpen(false);
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [cycleMenuOpen]);

  function handleSelectRelativeCycle(delta: -1 | 1) {
    if (activeCycleIndex < 0) return;
    const next = orderedCycles[activeCycleIndex + delta];
    if (next) {
      setSelectedCycleId(next.id);
      setCycleMenuOpen(false);
    }
  }

  // Reconcilia sessões concluídas sem vínculo com ciclo (ex.: cronômetro
  // iniciado sem selecionar o ciclo): vincula à matéria/data e credita as
  // horas no ciclo, uma única vez por sessão. Sem isso, as horas entram no
  // total de estudo mas não aparecem no ciclo.
  const reconciledRef = useRef(false);
  useEffect(() => {
    if (reconciledRef.current) return;
    if (loadingCycles || cycles.length === 0 || sessions.length === 0) return;
    reconciledRef.current = true;
    void reconcileOrphanStudySessions(sessions, cycles)
      .then(async (count) => {
        if (count > 0) {
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: ['study_cycles'] }),
            queryClient.invalidateQueries({ queryKey: ['study_sessions'] }),
          ]);
        }
      })
      .catch(() => {
        reconciledRef.current = false;
      });
  }, [loadingCycles, cycles, sessions, queryClient]);

  async function invalidateAll() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['study_cycles'] }),
      queryClient.invalidateQueries({ queryKey: ['study_sessions'] }),
    ]);
  }

  function openNewCycleModal() {
    setEditingCycle(null);
    setName('');
    setDescription('');
    setStartDate(today);
    setEndDate('');
    setWeeklyHours('20');
    setMonthlyHours('80');
    const initialSubjects = subjects.filter((s) => s.status === 'active').slice(0, 5);
    const dist = calculateAutoDistribution(
      initialSubjects.map((s) => ({ subject_id: s.id, priority: 3 })),
      20 * 60,
    );
    setDraftItems(
      initialSubjects.map((s) => ({
        subject_id: s.id,
        priority: 3,
        target_minutes: dist[s.id] ?? 240,
        completed_minutes: 0,
        carried_over_minutes: 0,
      })),
    );
    setModalOpen(true);
  }

  function openEditCycleModal(cycle: StudyCycleWithSubjects) {
    setEditingCycle(cycle);
    setName(cycle.name);
    setDescription(cycle.description ?? '');
    setStartDate(cycle.start_date);
    setEndDate(cycle.end_date ?? '');
    setWeeklyHours(String(Number((cycle.weekly_goal_minutes / 60).toFixed(1))));
    setMonthlyHours(String(Number((cycle.monthly_goal_minutes / 60).toFixed(1))));
    setDraftItems(
      cycle.items.map((i) => ({
        subject_id: i.subject_id,
        priority: i.priority,
        target_minutes: i.target_minutes,
        completed_minutes: i.completed_minutes,
        carried_over_minutes: i.carried_over_minutes,
      })),
    );
    setModalOpen(true);
  }

  function toggleSubjectInDraft(subjId: string) {
    setDraftItems((prev) => {
      if (prev.some((i) => i.subject_id === subjId)) {
        return prev.filter((i) => i.subject_id !== subjId);
      }
      return [
        ...prev,
        {
          subject_id: subjId,
          priority: 3,
          target_minutes: 180,
          completed_minutes: 0,
          carried_over_minutes: 0,
        },
      ];
    });
  }

  function applyAutoDistribute() {
    const goalMin = Math.max(60, Math.round(Number(weeklyHours || 0) * 60));
    const dist = calculateAutoDistribution(draftItems, goalMin);
    setDraftItems((prev) =>
      prev.map((item) => ({
        ...item,
        target_minutes: dist[item.subject_id] ?? item.target_minutes,
      })),
    );
    toast('Distribuição recalculada proporcionalmente às prioridades', 'info');
  }

  async function handleSaveCycle(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !name.trim() || draftItems.length === 0) {
      toast('Informe nome e selecione ao menos uma matéria', 'warning');
      return;
    }
    const id = await saveStudyCycle(user.id, {
      id: editingCycle?.id,
      name: name.trim(),
      description: description.trim() || null,
      start_date: startDate,
      end_date: endDate || null,
      weekly_goal_minutes: Math.round(Number(weeklyHours || 0) * 60),
      monthly_goal_minutes: Math.round(Number(monthlyHours || 0) * 60),
      status: editingCycle?.status ?? 'active',
      subjects: draftItems,
    });
    setSelectedCycleId(id);
    await invalidateAll();
    setModalOpen(false);
    toast(editingCycle ? 'Ciclo atualizado' : 'Ciclo de estudos criado', 'success');
  }

  async function handleAdvanceNext(cycle: StudyCycleWithSubjects) {
    if (cycle.items.length === 0) return;
    const nextPos = (cycle.current_position + 1) % cycle.items.length;
    await supabase.from('study_cycles').update({ current_position: nextPos }).eq('id', cycle.id);
    await invalidateAll();
    toast('Avançado para a próxima matéria do ciclo', 'info');
  }

  async function handleTogglePauseCycle(cycle: StudyCycleWithSubjects) {
    const nextStatus = cycle.status === 'paused' ? 'active' : 'paused';
    await supabase.from('study_cycles').update({ status: nextStatus }).eq('id', cycle.id);
    await invalidateAll();
    toast(nextStatus === 'paused' ? 'Ciclo interrompido temporariamente' : 'Ciclo retomado', 'info');
  }

  async function handleStartNewRound(cycle: StudyCycleWithSubjects) {
    // Inicia nova rodada zerando progresso da rodada atual, preservando 100% das sessões históricas
    await Promise.all(
      cycle.items.map((item) =>
        supabase
          .from('study_cycle_subjects')
          .update({ completed_minutes: 0, carried_over_minutes: 0 })
          .eq('id', item.id),
      ),
    );
    await supabase
      .from('study_cycles')
      .update({
        current_position: 0,
        cycle_round: (cycle.cycle_round ?? 1) + 1,
        status: 'active',
      })
      .eq('id', cycle.id);
    await invalidateAll();
    toast(`Rodada #${(cycle.cycle_round ?? 1) + 1} iniciada!`, 'success', 'Todo o histórico anterior permanece intacto.');
  }

  if (loadingSubjects || loadingCycles) {
    return <PageLoader />;
  }

  if (subjects.length === 0) {
    return (
      <EmptyState
        icon={<BookOpen className="h-6 w-6" />}
        title="Cadastre matérias antes de criar um Ciclo de Estudos"
        description="Crie suas matérias no módulo de Estudos para montar ciclos equilibrados no padrão de preparação para concursos."
        action={
          <Link to="/estudos" className="atlas-btn-primary px-4 py-2 text-xs">
            Ir para Estudos
          </Link>
        }
      />
    );
  }

  // Estatísticas do ciclo selecionado
  const cycleStats = (() => {
    if (!activeCycle) return null;
    const totalPlanned = activeCycle.items.reduce((acc, i) => acc + i.target_minutes, 0);
    const totalCompleted = activeCycle.items.reduce((acc, i) => acc + i.completed_minutes, 0);
    const completionPct =
      totalPlanned > 0 ? Math.min(100, Math.round((totalCompleted / totalPlanned) * 100)) : 0;

    // Horas históricas acumuladas de todas as rodadas neste ciclo
    const historicalMinutes = sessions
      .filter((s) => s.cycle_id === activeCycle.id && s.status === 'completed')
      .reduce((acc, s) => acc + Math.round(s.net_seconds / 60), 0);

    const sortedByCompletion = [...activeCycle.items].sort(
      (a, b) => b.completed_minutes - a.completed_minutes,
    );
    const mostDedicated = sortedByCompletion[0];
    const leastDedicated = sortedByCompletion[sortedByCompletion.length - 1];

    const chartData = activeCycle.items.map((item) => {
      const subj = subjectMap.get(item.subject_id);
      return {
        name: subj?.name ?? 'Matéria',
        planejado: Number((item.target_minutes / 60).toFixed(2)),
        realizado: Number((item.completed_minutes / 60).toFixed(2)),
        pct: item.target_minutes > 0 ? Math.round((item.completed_minutes / item.target_minutes) * 100) : 0,
      };
    });

    const currentItem =
      activeCycle.items[activeCycle.current_position] ?? activeCycle.items[0] ?? null;

    return {
      totalPlanned,
      totalCompleted,
      completionPct,
      historicalMinutes,
      mostDedicated,
      leastDedicated,
      chartData,
      currentItem,
    };
  })();

  return (
    <div className="space-y-5">
      {/* Cabeçalho e seletor compacto de ciclos */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {orderedCycles.length > 0 && activeCycle ? (
          <div
            ref={cycleMenuRef}
            className="relative flex items-center gap-2 min-w-0 flex-1 sm:flex-initial max-w-full"
          >
            {/* Navegação rápida entre semanas/ciclos */}
            <div className="inline-flex items-center h-10 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] shadow-[var(--shadow-sm)] shrink-0 overflow-hidden">
              <button
                type="button"
                onClick={() => handleSelectRelativeCycle(-1)}
                disabled={activeCycleIndex <= 0}
                title="Ciclo anterior"
                aria-label="Ciclo anterior"
                className="h-full px-2.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="w-px h-5 bg-[var(--border)]" aria-hidden="true" />
              <button
                type="button"
                onClick={() => handleSelectRelativeCycle(1)}
                disabled={activeCycleIndex < 0 || activeCycleIndex >= orderedCycles.length - 1}
                title="Próximo ciclo"
                aria-label="Próximo ciclo"
                className="h-full px-2.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {/* Botão seletor dropdown */}
            <div className="min-w-0 flex-1 sm:flex-initial">
              <button
                type="button"
                onClick={() => setCycleMenuOpen((open) => !open)}
                aria-haspopup="listbox"
                aria-expanded={cycleMenuOpen}
                aria-label="Selecionar ciclo de estudos"
                className={`inline-flex items-center justify-between gap-2.5 h-10 px-3.5 rounded-xl border text-xs sm:text-[13px] font-semibold transition-all w-full sm:w-auto max-w-full bg-[var(--bg-card)] text-[var(--text-primary)] shadow-[var(--shadow-sm)] ${
                  cycleMenuOpen
                    ? 'border-[var(--accent)] ring-2 ring-[var(--accent-soft)]'
                    : 'border-[var(--accent)]/60 hover:border-[var(--accent)]'
                }`}
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Calendar className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                  <span className="truncate">
                    {activeCycle.name}
                    {activeCycle.status === 'paused' ? ' (Pausado)' : ''}
                  </span>
                </span>
                <span className="inline-flex items-center gap-2 shrink-0">
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-mono-num font-semibold bg-[var(--accent-soft)] text-[var(--accent)]">
                    {orderedCycles.length} {orderedCycles.length === 1 ? 'ciclo' : 'ciclos'}
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 text-[var(--text-secondary)] transition-transform duration-150 ${
                      cycleMenuOpen ? 'rotate-180 text-[var(--accent)]' : ''
                    }`}
                  />
                </span>
              </button>

              {cycleMenuOpen && (
                <div
                  role="listbox"
                  aria-label="Lista de ciclos de estudos"
                  className="absolute left-0 top-full mt-2 w-[min(calc(100vw-2rem),480px)] max-h-[60vh] overflow-y-auto rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-md)] z-40 p-1.5 space-y-0.5"
                >
                  {orderedCycles.map((c, idx) => {
                    const isSelected = c.id === activeCycle.id;
                    const isCurrentWeek =
                      c.status === 'active' &&
                      c.start_date <= today &&
                      (!c.end_date || c.end_date >= today);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => {
                          setSelectedCycleId(c.id);
                          setCycleMenuOpen(false);
                        }}
                        className={`w-full text-left px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 transition-colors ${
                          isSelected
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <div className="min-w-0 flex items-start gap-2.5">
                          <span
                            className={`mt-0.5 text-[10px] font-mono-num font-bold px-1.5 py-0.5 rounded-md shrink-0 ${
                              isSelected
                                ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                                : 'bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                            }`}
                          >
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <div className="min-w-0">
                            <p
                              className={`text-xs font-semibold truncate ${
                                isSelected ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]'
                              }`}
                            >
                              {c.name}
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] text-[var(--text-muted)] font-mono-num">
                              <span>
                                {formatDateBR(c.start_date)}
                                {c.end_date ? ` – ${formatDateBR(c.end_date)}` : ''}
                              </span>
                              {isCurrentWeek && (
                                <span className="px-1.5 py-0 rounded-full text-[10px] font-sans font-semibold bg-[var(--emerald-soft)] text-[var(--emerald)]">
                                  Atual
                                </span>
                              )}
                              {c.status === 'paused' && (
                                <span className="px-1.5 py-0 rounded-full text-[10px] font-sans font-semibold bg-[var(--amber-soft)] text-[var(--amber)]">
                                  Pausado
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        {isSelected && <Check className="h-4 w-4 shrink-0 text-[var(--accent)]" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div />
        )}

        <button
          type="button"
          onClick={openNewCycleModal}
          className="atlas-btn-primary px-4 h-10 text-xs inline-flex items-center gap-1.5 shrink-0"
        >
          <Plus className="h-4 w-4" />
          Novo ciclo de estudos
        </button>
      </div>

      {!activeCycle || !cycleStats ? (
        <EmptyState
          icon={<Repeat className="h-6 w-6" />}
          title="Nenhum ciclo de estudos criado ainda"
          description="Organize suas matérias com metas semanais proporcionais, acompanhe a próxima disciplina do ciclo e redistribua saldos sem perder o histórico."
          action={
            <button type="button" onClick={openNewCycleModal} className="atlas-btn-primary px-4 py-2 text-xs">
              Criar primeiro ciclo
            </button>
          }
        />
      ) : (
        <>
          {/* Card Principal — Execução do Ciclo */}
          <div className="atlas-card p-5 sm:p-6 space-y-5">
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-lg font-extrabold text-[var(--text-primary)]">
                    {activeCycle.name}
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[var(--accent-soft)] text-[var(--accent)] font-mono-num">
                    Rodada #{activeCycle.cycle_round}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                      activeCycle.status === 'active'
                        ? 'bg-[var(--emerald-soft)] text-[var(--emerald)]'
                        : 'bg-[var(--amber-soft)] text-[var(--amber)]'
                    }`}
                  >
                    {activeCycle.status === 'active' ? 'Ativo' : 'Pausado'}
                  </span>
                </div>
                {activeCycle.description && (
                  <p className="text-xs text-[var(--text-secondary)] mt-1">
                    {activeCycle.description}
                  </p>
                )}
                <p className="text-[11px] text-[var(--text-muted)] font-mono-num mt-1">
                  Início: {formatDateBR(activeCycle.start_date)}
                  {activeCycle.end_date ? ` • Fim: ${formatDateBR(activeCycle.end_date)}` : ''} •
                  Meta semanal: {formatMinutesHuman(activeCycle.weekly_goal_minutes)} • Acumulado no
                  ciclo: {formatMinutesHuman(cycleStats.historicalMinutes)}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => openEditCycleModal(activeCycle)}
                  className="atlas-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  Editar
                </button>
                <button
                  type="button"
                  onClick={() => void handleTogglePauseCycle(activeCycle)}
                  className="atlas-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
                >
                  <Pause className="h-3.5 w-3.5" />
                  {activeCycle.status === 'paused' ? 'Retomar ciclo' : 'Interromper'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleStartNewRound(activeCycle)}
                  className="atlas-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5 text-[var(--emerald)]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Nova rodada
                </button>
              </div>
            </div>

            {/* Próxima Matéria em Destaque */}
            {cycleStats.currentItem && (() => {
              const cur = cycleStats.currentItem;
              const subj = subjectMap.get(cur.subject_id);
              const remaining = Math.max(0, cur.target_minutes - cur.completed_minutes);
              const pct =
                cur.target_minutes > 0
                  ? Math.min(100, Math.round((cur.completed_minutes / cur.target_minutes) * 100))
                  : 0;
              return (
                <div
                  className="p-4 sm:p-5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  style={{
                    borderColor: `${subj?.color ?? '#10B981'}66`,
                    backgroundColor: `${subj?.color ?? '#10B981'}12`,
                  }}
                >
                  <div className="space-y-1">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                      Próxima Matéria da Fila
                    </span>
                    <h3 className="font-display text-xl font-extrabold text-[var(--text-primary)]">
                      {subj?.name ?? 'Matéria'}
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)] font-mono-num">
                      Realizado: <strong>{formatMinutesHuman(cur.completed_minutes)}</strong> de{' '}
                      <strong>{formatMinutesHuman(cur.target_minutes)}</strong> ({pct}%) • Restam{' '}
                      <strong>{formatMinutesHuman(remaining)}</strong>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={activeCycle.status === 'paused'}
                      onClick={() =>
                        navigate(
                          `/cronometro?subjectId=${cur.subject_id}&cycleId=${activeCycle.id}&cycleSubjectId=${cur.id}`,
                        )
                      }
                      className="atlas-btn-primary px-4 py-2.5 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      Iniciar estudo agora
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleAdvanceNext(activeCycle)}
                      className="atlas-btn-secondary px-3 py-2.5 text-xs inline-flex items-center gap-1.5"
                    >
                      <SkipForward className="h-3.5 w-3.5" />
                      Avançar fila
                    </button>
                  </div>
                </div>
              );
            })()}

            {/* Progresso geral do ciclo */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-mono-num">
                <span className="text-[var(--text-secondary)]">
                  Progresso da rodada: {formatMinutesHuman(cycleStats.totalCompleted)} /{' '}
                  {formatMinutesHuman(cycleStats.totalPlanned)}
                </span>
                <span className="font-bold text-[var(--emerald)]">{cycleStats.completionPct}%</span>
              </div>
              <div className="h-2.5 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--emerald)] transition-all"
                  style={{ width: `${cycleStats.completionPct}%` }}
                />
              </div>
            </div>

            {/* Lista de Disciplinas do Ciclo */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {activeCycle.items.map((item, idx) => {
                const subj = subjectMap.get(item.subject_id);
                const isCurrent = idx === activeCycle.current_position;
                const remaining = Math.max(0, item.target_minutes - item.completed_minutes);
                const pct =
                  item.target_minutes > 0
                    ? Math.min(100, Math.round((item.completed_minutes / item.target_minutes) * 100))
                    : 100;

                return (
                  <div
                    key={item.id}
                    className={`p-4 rounded-xl border space-y-2.5 ${
                      isCurrent
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]/25'
                        : 'border-[var(--border)] bg-[var(--bg-elevated)]/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono-num text-[11px] font-bold text-[var(--text-muted)]">
                          #{idx + 1}
                        </span>
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: subj?.color ?? '#10B981' }}
                        />
                        <p className="text-sm font-bold truncate">{subj?.name ?? 'Matéria'}</p>
                      </div>
                      <span className="text-[11px] px-2 py-0.5 rounded-md bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text-secondary)] shrink-0">
                        Prioridade {item.priority}/5
                      </span>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs font-mono-num">
                        <span className="text-[var(--text-secondary)]">
                          {formatMinutesHuman(item.completed_minutes)} /{' '}
                          {formatMinutesHuman(item.target_minutes)}
                        </span>
                        <span className="font-bold">{pct}%</span>
                      </div>
                      <div className="h-2 rounded-full bg-[var(--bg-card)] overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${pct}%`,
                            backgroundColor: subj?.color ?? '#10B981',
                          }}
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          navigate(
                            `/cronometro?subjectId=${item.subject_id}&cycleId=${activeCycle.id}&cycleSubjectId=${item.id}`,
                          )
                        }
                        className="text-xs font-semibold text-[var(--accent)] hover:underline inline-flex items-center gap-1"
                      >
                        <Play className="h-3 w-3" />
                        Estudar
                      </button>

                      {remaining > 0 && activeCycle.items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            setRebalanceTarget({ cycle: activeCycle, item });
                            setRebalanceNote('');
                          }}
                          className="text-xs font-medium text-[var(--amber)] hover:underline inline-flex items-center gap-1"
                        >
                          <Shuffle className="h-3 w-3" />
                          Redistribuir {formatMinutesHuman(remaining)}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Relatório do Ciclo */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-8 atlas-card p-5">
              <div className="flex items-center gap-2 mb-4">
                <TrendingUp className="h-4 w-4 text-[var(--accent)]" />
                <h3 className="font-display text-sm font-bold">
                  Relatório do Ciclo — Planejado vs. Estudado (horas)
                </h3>
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={cycleStats.chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="name" tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
                    <YAxis tick={{ fill: 'var(--text-muted)', fontSize: 11 }} unit="h" />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--bg-card)',
                        borderColor: 'var(--border)',
                        borderRadius: 10,
                        fontSize: 12,
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="planejado" name="Planejado (h)" fill="#475569" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="realizado" name="Realizado (h)" fill="#10B981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-4 atlas-card p-5 space-y-4">
              <h3 className="font-display text-sm font-bold">Destaques & Reorganizações</h3>

              <div className="space-y-2.5 text-xs">
                <div className="p-3 rounded-xl bg-[var(--emerald-soft)]/50 border border-[var(--emerald)]/30">
                  <p className="text-[11px] text-[var(--text-secondary)]">Maior dedicação</p>
                  <p className="font-bold text-[var(--text-primary)] mt-0.5">
                    {cycleStats.mostDedicated
                      ? `${subjectNameMap.get(cycleStats.mostDedicated.subject_id) ?? 'Matéria'} (${formatMinutesHuman(
                          cycleStats.mostDedicated.completed_minutes,
                        )})`
                      : '—'}
                  </p>
                </div>

                <div className="p-3 rounded-xl bg-[var(--amber-soft)]/50 border border-[var(--amber)]/30">
                  <p className="text-[11px] text-[var(--text-secondary)]">Menor dedicação</p>
                  <p className="font-bold text-[var(--text-primary)] mt-0.5">
                    {cycleStats.leastDedicated
                      ? `${subjectNameMap.get(cycleStats.leastDedicated.subject_id) ?? 'Matéria'} (${formatMinutesHuman(
                          cycleStats.leastDedicated.completed_minutes,
                        )})`
                      : '—'}
                  </p>
                </div>
              </div>

              <div className="pt-2 border-t border-[var(--border)]">
                <p className="text-xs font-semibold text-[var(--text-secondary)] mb-2">
                  Histórico de redistribuições ({activeCycle.rebalance_history?.length ?? 0})
                </p>
                {!activeCycle.rebalance_history?.length ? (
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Nenhuma redistribuição realizada neste ciclo.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-40 overflow-y-auto">
                    {[...activeCycle.rebalance_history].reverse().map((h, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border)] text-[11px]"
                      >
                        <p className="font-semibold text-[var(--text-primary)]">
                          {formatMinutesHuman(h.redistributed_minutes)} de {h.from_subject_name}
                        </p>
                        <p className="text-[var(--text-muted)]">
                          {formatDateTimeBR(h.at, profile?.timezone)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* Modal Criar / Editar Ciclo */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingCycle ? 'Editar Ciclo de Estudos' : 'Novo Ciclo de Estudos'}
        subtitle="Configure as matérias, prioridades e metas. O sistema calcula a distribuição proporcional automaticamente."
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSaveCycle} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Nome do ciclo *
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: Ciclo Concurso Auditor Fiscal 2026"
                required
                className="atlas-input w-full px-3 py-2 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Descrição
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Objetivo ou foco deste ciclo..."
                className="atlas-input w-full px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Data de início
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                required
                className="atlas-input w-full px-3 py-2 text-xs font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Data de encerramento (opcional)
              </label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="atlas-input w-full px-3 py-2 text-xs font-mono-num"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Meta semanal (horas)
              </label>
              <input
                type="number"
                min={1}
                step="0.5"
                value={weeklyHours}
                onChange={(e) => setWeeklyHours(e.target.value)}
                className="atlas-input w-full px-3 py-2 text-sm font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Meta mensal (horas)
              </label>
              <input
                type="number"
                min={1}
                step="1"
                value={monthlyHours}
                onChange={(e) => setMonthlyHours(e.target.value)}
                className="atlas-input w-full px-3 py-2 text-sm font-mono-num"
              />
            </div>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-[var(--border)]">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-[var(--text-primary)]">
                Matérias participantes ({draftItems.length})
              </label>
              <button
                type="button"
                disabled={draftItems.length === 0}
                onClick={applyAutoDistribute}
                className="text-xs font-semibold text-[var(--accent)] hover:underline inline-flex items-center gap-1 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Distribuir automaticamente pela meta semanal
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {subjects.map((s) => {
                const selected = draftItems.some((d) => d.subject_id === s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => toggleSubjectInDraft(s.id)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                      selected
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {selected ? '✓ ' : '+ '}
                    {s.name}
                  </button>
                );
              })}
            </div>

            {draftItems.length > 0 && (
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {draftItems.map((item, idx) => {
                  const subj = subjectMap.get(item.subject_id);
                  return (
                    <div
                      key={item.subject_id}
                      className="grid grid-cols-12 gap-2 items-center p-2.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border)]"
                    >
                      <div className="col-span-5 flex items-center gap-2 min-w-0">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: subj?.color }}
                        />
                        <span className="text-xs font-semibold truncate">{subj?.name}</span>
                      </div>
                      <div className="col-span-3">
                        <label className="block text-[10px] text-[var(--text-muted)]">Prioridade</label>
                        <select
                          value={item.priority}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setDraftItems((prev) =>
                              prev.map((d, i) => (i === idx ? { ...d, priority: val } : d)),
                            );
                          }}
                          className="atlas-input w-full px-2 py-1 text-xs"
                        >
                          <option value={1}>1 (Baixa)</option>
                          <option value={2}>2</option>
                          <option value={3}>3 (Média)</option>
                          <option value={4}>4 (Alta)</option>
                          <option value={5}>5 (Máxima)</option>
                        </select>
                      </div>
                      <div className="col-span-4">
                        <label className="block text-[10px] text-[var(--text-muted)]">
                          Tempo (horas)
                        </label>
                        <input
                          type="number"
                          step="0.25"
                          min={0.25}
                          value={Number((item.target_minutes / 60).toFixed(2))}
                          onChange={(e) => {
                            const mins = Math.max(15, Math.round(Number(e.target.value || 0) * 60));
                            setDraftItems((prev) =>
                              prev.map((d, i) => (i === idx ? { ...d, target_minutes: mins } : d)),
                            );
                          }}
                          className="atlas-input w-full px-2 py-1 text-xs font-mono-num"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border)]">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="atlas-btn-secondary px-4 py-2 text-xs"
            >
              Cancelar
            </button>
            <button type="submit" className="atlas-btn-primary px-4 py-2 text-xs">
              Salvar ciclo
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal de Reorganização Inteligente */}
      <Modal
        open={Boolean(rebalanceTarget)}
        onClose={() => setRebalanceTarget(null)}
        title="Reorganização Inteligente do Ciclo"
        subtitle="Redistribui o tempo não estudado proporcionalmente às prioridades das demais matérias sem apagar o histórico."
      >
        {rebalanceTarget && (
          <div className="space-y-4">
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              A matéria{' '}
              <strong className="text-[var(--text-primary)]">
                {subjectNameMap.get(rebalanceTarget.item.subject_id)}
              </strong>{' '}
              ainda possui{' '}
              <strong className="text-[var(--amber)]">
                {formatMinutesHuman(
                  Math.max(
                    0,
                    rebalanceTarget.item.target_minutes - rebalanceTarget.item.completed_minutes,
                  ),
                )}
              </strong>{' '}
              restantes nesta rodada. Ao confirmar, esse saldo será redistribuído entre as próximas
              disciplinas do ciclo e o histórico já estudado permanecerá 100% preservado.
            </p>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Motivo / observação (opcional)
              </label>
              <input
                type="text"
                value={rebalanceNote}
                onChange={(e) => setRebalanceNote(e.target.value)}
                placeholder="Ex.: Semana corrida, priorizando Direito Constitucional..."
                className="atlas-input w-full px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRebalanceTarget(null)}
                className="atlas-btn-secondary px-4 py-2 text-xs"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await redistributeCycleRemainingTime({
                      cycle: rebalanceTarget.cycle,
                      sourceItem: rebalanceTarget.item,
                      subjectNames: subjectNameMap,
                      note: rebalanceNote,
                    });
                    await invalidateAll();
                    setRebalanceTarget(null);
                    toast('Tempo redistribuído com sucesso!', 'success', 'Histórico preservado.');
                  } catch (err) {
                    toast(
                      'Não foi possível redistribuir',
                      'error',
                      err instanceof Error ? err.message : undefined,
                    );
                  }
                }}
                className="atlas-btn-primary px-4 py-2 text-xs inline-flex items-center gap-1.5"
              >
                <Shuffle className="h-3.5 w-3.5" />
                Confirmar redistribuição
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
