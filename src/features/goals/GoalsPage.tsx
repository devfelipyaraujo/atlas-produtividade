import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Target,
  Plus,
  BookOpen,
  CheckSquare,
  Award,
  Edit3,
  History,
  CheckCircle2,
  Info,
} from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';
import { generateUuidV7 } from '@/lib/uuid';
import { useTasks, useTaskOccurrences, useTaskCategories } from '@/features/tasks/tasksApi';
import { useSubjects, useStudySessions } from '@/features/studies/studiesApi';
import { resolveTasksForRange } from '@/lib/recurrence';
import {
  addDaysISO,
  formatDateBR,
  getMonthBoundsISO,
  getTodayISO,
  getWeekBoundsISO,
} from '@/lib/dates';
import { calculateProductivityScore } from '@/lib/productivity';
import { EmptyState, Modal, PageLoader, toast } from '@/components/ui/Primitives';
import type {
  ProductivityGoal,
  ProductivityGoalType,
  StudyGoal,
  StudyGoalType,
} from '@/types/database';

const STUDY_GOAL_LABELS: Record<StudyGoalType, { label: string; unit: string }> = {
  daily_hours: { label: 'Horas de estudo por dia', unit: 'h' },
  weekly_hours: { label: 'Horas de estudo por semana', unit: 'h' },
  monthly_hours: { label: 'Horas de estudo por mês', unit: 'h' },
  subject_hours: { label: 'Horas por matéria (no período)', unit: 'h' },
  study_days: { label: 'Dias estudados no mês', unit: 'dias' },
  streak_days: { label: 'Sequência de dias consecutivos', unit: 'dias' },
};

const PROD_GOAL_LABELS: Record<ProductivityGoalType, { label: string; unit: string }> = {
  daily_tasks: { label: 'Tarefas concluídas por dia', unit: 'tarefas' },
  weekly_tasks: { label: 'Tarefas concluídas por semana', unit: 'tarefas' },
  monthly_tasks: { label: 'Tarefas concluídas por mês', unit: 'tarefas' },
  completion_rate: { label: 'Taxa mínima de conclusão semanal', unit: '%' },
};

export function GoalsPage() {
  const { user, profile, settings } = useAuth();
  const queryClient = useQueryClient();
  const tz = profile?.timezone || 'America/Sao_Paulo';
  const today = getTodayISO(tz);
  const weekBounds = getWeekBoundsISO(today, 1);
  const monthBounds = getMonthBoundsISO(today);

  const [showSuperseded, setShowSuperseded] = useState(false);
  const [modalKind, setModalKind] = useState<'study' | 'productivity' | null>(null);
  const [editingStudyGoal, setEditingStudyGoal] = useState<StudyGoal | null>(null);
  const [editingProdGoal, setEditingProdGoal] = useState<ProductivityGoal | null>(null);

  // Campos do modal
  const [title, setTitle] = useState('');
  const [studyType, setStudyType] = useState<StudyGoalType>('weekly_hours');
  const [prodType, setProdType] = useState<ProductivityGoalType>('weekly_tasks');
  const [targetValue, setTargetValue] = useState('14');
  const [subjectId, setSubjectId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [periodStart, setPeriodStart] = useState(weekBounds.start);
  const [periodEnd, setPeriodEnd] = useState(weekBounds.end);

  const { data: subjects = [] } = useSubjects(user?.id);
  const { data: categories = [] } = useTaskCategories(user?.id);
  const { data: tasks = [] } = useTasks(user?.id);
  const { data: occurrences = [] } = useTaskOccurrences(user?.id, monthBounds.start, monthBounds.end);
  const { data: sessions = [] } = useStudySessions(user?.id);

  const { data: studyGoals = [], isLoading: l1 } = useQuery({
    queryKey: ['study_goals', user?.id],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('study_goals')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as StudyGoal[];
    },
  });

  const { data: prodGoals = [], isLoading: l2 } = useQuery({
    queryKey: ['productivity_goals', user?.id],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('productivity_goals')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as ProductivityGoal[];
    },
  });

  const completedSessions = useMemo(
    () => sessions.filter((s) => s.status === 'completed'),
    [sessions],
  );
  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  // Calcula progresso real de cada meta de estudo
  function evaluateStudyGoal(goal: StudyGoal) {
    let current = 0;
    if (goal.goal_type === 'daily_hours') {
      current =
        completedSessions
          .filter((s) => s.session_date === today)
          .reduce((acc, s) => acc + s.net_seconds, 0) / 3600;
    } else if (goal.goal_type === 'weekly_hours') {
      current =
        completedSessions
          .filter((s) => s.session_date >= weekBounds.start && s.session_date <= weekBounds.end)
          .reduce((acc, s) => acc + s.net_seconds, 0) / 3600;
    } else if (goal.goal_type === 'monthly_hours') {
      current =
        completedSessions
          .filter((s) => s.session_date >= monthBounds.start && s.session_date <= monthBounds.end)
          .reduce((acc, s) => acc + s.net_seconds, 0) / 3600;
    } else if (goal.goal_type === 'subject_hours') {
      current =
        completedSessions
          .filter(
            (s) =>
              (!goal.subject_id || s.subject_id === goal.subject_id) &&
              s.session_date >= goal.period_start &&
              (!goal.period_end || s.session_date <= goal.period_end),
          )
          .reduce((acc, s) => acc + s.net_seconds, 0) / 3600;
    } else if (goal.goal_type === 'study_days') {
      const days = new Set(
        completedSessions
          .filter((s) => s.session_date >= monthBounds.start && s.session_date <= monthBounds.end)
          .map((s) => s.session_date),
      );
      current = days.size;
    } else if (goal.goal_type === 'streak_days') {
      const datesSet = new Set(completedSessions.map((s) => s.session_date));
      let cursor = datesSet.has(today) ? today : addDaysISO(today, -1);
      let streak = 0;
      while (datesSet.has(cursor)) {
        streak += 1;
        cursor = addDaysISO(cursor, -1);
      }
      current = streak;
    }

    const rounded = Number(current.toFixed(1));
    const pct = Math.min(100, Math.round((rounded / Number(goal.target_value)) * 100));
    const remaining = Math.max(0, Number((Number(goal.target_value) - rounded).toFixed(1)));
    return { current: rounded, pct, remaining, reached: rounded >= Number(goal.target_value) };
  }

  // Calcula progresso real de cada meta de tarefas
  function evaluateProdGoal(goal: ProductivityGoal) {
    const start =
      goal.goal_type === 'daily_tasks'
        ? today
        : goal.goal_type === 'weekly_tasks' || goal.goal_type === 'completion_rate'
          ? weekBounds.start
          : monthBounds.start;
    const end =
      goal.goal_type === 'daily_tasks'
        ? today
        : goal.goal_type === 'weekly_tasks' || goal.goal_type === 'completion_rate'
          ? weekBounds.end
          : monthBounds.end;

    const resolved = resolveTasksForRange(tasks, occurrences, start, end).filter(
      (i) =>
        i.status !== 'cancelled' && (!goal.category_id || i.task.category_id === goal.category_id),
    );
    const done = resolved.filter((i) => i.status === 'completed').length;

    const current =
      goal.goal_type === 'completion_rate'
        ? resolved.length > 0
          ? Math.round((done / resolved.length) * 100)
          : 0
        : done;

    const pct = Math.min(100, Math.round((current / Number(goal.target_value)) * 100));
    const remaining = Math.max(0, Number((Number(goal.target_value) - current).toFixed(1)));
    return { current, pct, remaining, reached: current >= Number(goal.target_value) };
  }

  // Pontuação semanal transparente (Seção 14)
  const weeklyScore = useMemo(() => {
    const resolvedWeek = resolveTasksForRange(tasks, occurrences, weekBounds.start, weekBounds.end);
    return calculateProductivityScore({
      tasks: resolvedWeek,
      sessions: completedSessions,
      studyGoals,
      productivityGoals: prodGoals,
      rangeStart: weekBounds.start,
      rangeEnd: weekBounds.end,
      dailyStudyTargetMinutes: settings?.default_daily_study_minutes ?? 120,
      timeZone: tz,
    });
  }, [tasks, occurrences, weekBounds, completedSessions, studyGoals, prodGoals, settings, tz]);

  async function invalidateGoals() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['study_goals'] }),
      queryClient.invalidateQueries({ queryKey: ['productivity_goals'] }),
    ]);
  }

  function openNewGoal(kind: 'study' | 'productivity') {
    setModalKind(kind);
    setEditingStudyGoal(null);
    setEditingProdGoal(null);
    setTitle('');
    setTargetValue(kind === 'study' ? '14' : '15');
    setSubjectId('');
    setCategoryId('');
    setPeriodStart(weekBounds.start);
    setPeriodEnd(weekBounds.end);
  }

  function openEditStudyGoal(g: StudyGoal) {
    setModalKind('study');
    setEditingStudyGoal(g);
    setEditingProdGoal(null);
    setTitle(g.title);
    setStudyType(g.goal_type);
    setTargetValue(String(g.target_value));
    setSubjectId(g.subject_id ?? '');
    setPeriodStart(g.period_start);
    setPeriodEnd(g.period_end ?? '');
  }

  function openEditProdGoal(g: ProductivityGoal) {
    setModalKind('productivity');
    setEditingProdGoal(g);
    setEditingStudyGoal(null);
    setTitle(g.title);
    setProdType(g.goal_type);
    setTargetValue(String(g.target_value));
    setCategoryId(g.category_id ?? '');
    setPeriodStart(g.period_start);
    setPeriodEnd(g.period_end ?? '');
  }

  /**
   * Salvar meta preservando histórico:
   * Ao alterar uma meta existente, arquiva a versão antiga como 'superseded'
   * e cria a nova versão apontando para `previous_goal_id`.
   */
  async function handleSaveGoal(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !title.trim() || Number(targetValue) <= 0) return;

    if (modalKind === 'study') {
      if (editingStudyGoal) {
        await supabase
          .from('study_goals')
          .update({ status: 'superseded' })
          .eq('id', editingStudyGoal.id);
      }
      const { error } = await supabase.from('study_goals').insert({
        id: generateUuidV7(),
        user_id: user.id,
        subject_id: studyType === 'subject_hours' && subjectId ? subjectId : null,
        title: title.trim(),
        goal_type: studyType,
        target_value: Number(targetValue),
        period_start: periodStart,
        period_end: periodEnd || null,
        status: 'active',
        previous_goal_id: editingStudyGoal?.id ?? null,
      });
      if (error) {
        toast('Erro ao salvar meta', 'error', error.message);
        return;
      }
    } else if (modalKind === 'productivity') {
      if (editingProdGoal) {
        await supabase
          .from('productivity_goals')
          .update({ status: 'superseded' })
          .eq('id', editingProdGoal.id);
      }
      const { error } = await supabase.from('productivity_goals').insert({
        id: generateUuidV7(),
        user_id: user.id,
        category_id: categoryId || null,
        title: title.trim(),
        goal_type: prodType,
        target_value: Number(targetValue),
        period_start: periodStart,
        period_end: periodEnd || null,
        status: 'active',
        previous_goal_id: editingProdGoal?.id ?? null,
      });
      if (error) {
        toast('Erro ao salvar meta', 'error', error.message);
        return;
      }
    }

    await invalidateGoals();
    setModalKind(null);
    toast(
      editingStudyGoal || editingProdGoal
        ? 'Meta atualizada (versão anterior preservada no histórico)'
        : 'Meta criada com sucesso',
      'success',
    );
  }

  if (l1 || l2) return <PageLoader />;

  const visibleStudyGoals = studyGoals.filter((g) => showSuperseded || g.status !== 'superseded');
  const visibleProdGoals = prodGoals.filter((g) => showSuperseded || g.status !== 'superseded');

  return (
    <div className="space-y-6">
      {/* Sistema Transparente de Pontuação de Produtividade (Seção 14) */}
      <section className="atlas-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-12 w-12 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
              <Award className="h-6 w-6" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold">
                Pontuação de Produtividade Semanal (Critérios Transparentes)
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Avalia organização, cumprimento de prazos, alcance de metas e constância — sem
                premiar excesso de horas.
              </p>
            </div>
          </div>

          <div className="flex items-baseline gap-1 font-mono-num">
            <span className="text-4xl font-extrabold text-[var(--accent)]">
              {weeklyScore.hasData ? weeklyScore.totalScore : '—'}
            </span>
            <span className="text-sm text-[var(--text-muted)]">/ 100</span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          {weeklyScore.components.map((c) => (
            <div
              key={c.key}
              className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)]/60 space-y-2"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--text-primary)]">{c.label}</span>
                <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
                  Peso {c.weight}%
                </span>
              </div>
              <div className="flex items-baseline justify-between font-mono-num">
                <span className="text-lg font-bold text-[var(--accent)]">{c.score}%</span>
                <span className="text-[11px] text-[var(--emerald)]">+{c.weightedPoints} pts</span>
              </div>
              <div className="h-1.5 rounded-full bg-[var(--bg-card)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--accent)]"
                  style={{ width: `${c.score}%` }}
                />
              </div>
              <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
                {c.explanation}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Ações de metas */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setShowSuperseded((v) => !v)}
          className="atlas-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
        >
          <History className="h-3.5 w-3.5" />
          {showSuperseded ? 'Ocultar histórico de metas alteradas' : 'Mostrar histórico de metas'}
        </button>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => openNewGoal('productivity')}
            className="atlas-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
          >
            <Plus className="h-3.5 w-3.5 text-[var(--accent)]" />
            Nova meta de tarefas
          </button>
          <button
            type="button"
            onClick={() => openNewGoal('study')}
            className="atlas-btn-primary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
          >
            <Plus className="h-3.5 w-3.5" />
            Nova meta de estudos
          </button>
        </div>
      </div>

      {/* Grid Metas de Estudos e Tarefas */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Metas de Estudos */}
        <section className="space-y-3">
          <h3 className="font-display text-sm font-bold flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-[var(--emerald)]" />
            Metas de Estudos ({visibleStudyGoals.length})
          </h3>
          {visibleStudyGoals.length === 0 ? (
            <EmptyState
              icon={<Target className="h-5 w-5" />}
              title="Nenhuma meta de estudos"
              description="Defina metas de horas por dia, semana, mês, matéria ou sequência de dias consecutivos."
            />
          ) : (
            visibleStudyGoals.map((goal) => {
              const ev = evaluateStudyGoal(goal);
              const meta = STUDY_GOAL_LABELS[goal.goal_type];
              const subj = goal.subject_id ? subjectMap.get(goal.subject_id) : null;
              return (
                <div
                  key={goal.id}
                  className={`atlas-card p-4 space-y-2.5 ${
                    goal.status === 'superseded' ? 'opacity-60' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="text-sm font-bold">{goal.title}</h4>
                        {ev.reached && goal.status === 'active' && (
                          <span className="px-2 py-0.5 rounded-full bg-[var(--emerald-soft)] text-[var(--emerald)] text-[10px] font-bold inline-flex items-center gap-1">
                            <CheckCircle2 className="h-3 w-3" /> Alcançada
                          </span>
                        )}
                        {goal.status === 'superseded' && (
                          <span className="px-2 py-0.5 rounded-full bg-[var(--bg-elevated)] text-[var(--text-muted)] text-[10px]">
                            Histórico (substituída)
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {meta.label}
                        {subj ? ` • ${subj.name}` : ''} • Início: {formatDateBR(goal.period_start)}
                      </p>
                    </div>
                    {goal.status !== 'superseded' && (
                      <button
                        type="button"
                        onClick={() => openEditStudyGoal(goal)}
                        className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                        title="Alterar meta preservando histórico"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-mono-num">
                      <span>
                        <strong>{ev.current}</strong> / {goal.target_value} {meta.unit}
                      </span>
                      <span className="font-bold text-[var(--emerald)]">{ev.pct}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--emerald)] transition-all"
                        style={{ width: `${ev.pct}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {ev.reached
                        ? 'Objetivo concluído neste período!'
                        : `Faltam ${ev.remaining} ${meta.unit} para atingir a meta.`}
                    </p>
                  </div>
                </div>
              );
            })
          )}
        </section>

        {/* Metas de Tarefas */}
        <section className="space-y-3">
          <h3 className="font-display text-sm font-bold flex items-center gap-2">
            <CheckSquare className="h-4 w-4 text-[var(--accent)]" />
            Metas de Tarefas e Produtividade ({visibleProdGoals.length})
          </h3>
          {visibleProdGoals.length === 0 ? (
            <EmptyState
              icon={<Target className="h-5 w-5" />}
              title="Nenhuma meta de tarefas"
              description="Defina metas diárias, semanais, mensais ou taxa mínima de conclusão."
            />
          ) : (
            visibleProdGoals.map((goal) => {
              const ev = evaluateProdGoal(goal);
              const meta = PROD_GOAL_LABELS[goal.goal_type];
              return (
                <div
                  key={goal.id}
                  className={`atlas-card p-4 space-y-2.5 ${
                    goal.status === 'superseded' ? 'opacity-60' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="text-sm font-bold">{goal.title}</h4>
                        {ev.reached && goal.status === 'active' && (
                          <span className="px-2 py-0.5 rounded-full bg-[var(--emerald-soft)] text-[var(--emerald)] text-[10px] font-bold inline-flex items-center gap-1">
                            <CheckCircle2 className="h-3 w-3" /> Alcançada
                          </span>
                        )}
                        {goal.status === 'superseded' && (
                          <span className="px-2 py-0.5 rounded-full bg-[var(--bg-elevated)] text-[var(--text-muted)] text-[10px]">
                            Histórico (substituída)
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {meta.label} • Início: {formatDateBR(goal.period_start)}
                      </p>
                    </div>
                    {goal.status !== 'superseded' && (
                      <button
                        type="button"
                        onClick={() => openEditProdGoal(goal)}
                        className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                        title="Alterar meta preservando histórico"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-mono-num">
                      <span>
                        <strong>{ev.current}</strong> / {goal.target_value} {meta.unit}
                      </span>
                      <span className="font-bold text-[var(--accent)]">{ev.pct}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--accent)] transition-all"
                        style={{ width: `${ev.pct}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {ev.reached
                        ? 'Meta atingida!'
                        : `Faltam ${ev.remaining} ${meta.unit} para concluir.`}
                    </p>
                  </div>
                </div>
              );
            })
          )}
        </section>
      </div>

      {/* Modal Criar / Versionar Meta */}
      <Modal
        open={Boolean(modalKind)}
        onClose={() => setModalKind(null)}
        title={
          editingStudyGoal || editingProdGoal
            ? 'Alterar Meta (Preserva Histórico)'
            : modalKind === 'study'
              ? 'Nova Meta de Estudos'
              : 'Nova Meta de Tarefas'
        }
        subtitle="Ao alterar uma meta, a versão anterior fica salva no histórico para consultas futuras."
      >
        <form onSubmit={handleSaveGoal} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Nome da meta *
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                modalKind === 'study'
                  ? 'Ex.: Estudar 20 horas por semana'
                  : 'Ex.: Concluir pelo menos 80% das tarefas semanais'
              }
              required
              className="atlas-input w-full px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Tipo de objetivo
              </label>
              {modalKind === 'study' ? (
                <select
                  value={studyType}
                  onChange={(e) => setStudyType(e.target.value as StudyGoalType)}
                  className="atlas-input w-full px-3 py-2 text-sm"
                >
                  {Object.entries(STUDY_GOAL_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  value={prodType}
                  onChange={(e) => setProdType(e.target.value as ProductivityGoalType)}
                  className="atlas-input w-full px-3 py-2 text-sm"
                >
                  {Object.entries(PROD_GOAL_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Valor alvo ({modalKind === 'study' ? STUDY_GOAL_LABELS[studyType].unit : PROD_GOAL_LABELS[prodType].unit}) *
              </label>
              <input
                type="number"
                step="0.5"
                min={0.5}
                value={targetValue}
                onChange={(e) => setTargetValue(e.target.value)}
                required
                className="atlas-input w-full px-3 py-2 text-sm font-mono-num"
              />
            </div>
          </div>

          {modalKind === 'study' && studyType === 'subject_hours' && (
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Matéria vinculada
              </label>
              <select
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                className="atlas-input w-full px-3 py-2 text-sm"
              >
                <option value="">Todas</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {modalKind === 'productivity' && (
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Categoria (opcional)
              </label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="atlas-input w-full px-3 py-2 text-sm"
              >
                <option value="">Todas as categorias</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Início
              </label>
              <input
                type="date"
                value={periodStart}
                onChange={(e) => setPeriodStart(e.target.value)}
                required
                className="atlas-input w-full px-3 py-2 text-xs font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Fim (opcional)
              </label>
              <input
                type="date"
                value={periodEnd}
                onChange={(e) => setPeriodEnd(e.target.value)}
                className="atlas-input w-full px-3 py-2 text-xs font-mono-num"
              />
            </div>
          </div>

          {(editingStudyGoal || editingProdGoal) && (
            <div className="p-2.5 rounded-lg bg-[var(--accent-soft)] text-[11px] text-[var(--accent)] flex items-center gap-2">
              <Info className="h-4 w-4 shrink-0" />
              A meta anterior será preservada como histórico sem perda de dados.
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalKind(null)}
              className="atlas-btn-secondary px-4 py-2 text-xs"
            >
              Cancelar
            </button>
            <button type="submit" className="atlas-btn-primary px-4 py-2 text-xs">
              Salvar meta
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
