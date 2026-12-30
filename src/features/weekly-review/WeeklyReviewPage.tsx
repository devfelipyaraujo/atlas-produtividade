import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  FileSpreadsheet,
  ChevronLeft,
  ChevronRight,
  Save,
  Mail,
  Sparkles,
  TrendingUp,
  TrendingDown,
  CheckSquare,
  BookOpen,
  Clock,
  Target,
  CalendarClock,
  Loader2,
  ArrowRight,
} from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';
import { generateUuidV7 } from '@/lib/uuid';
import { useTasks, useTaskOccurrences, rescheduleResolvedItem } from '@/features/tasks/tasksApi';
import { useSubjects, useStudySessions } from '@/features/studies/studiesApi';
import { resolveTasksForRange } from '@/lib/recurrence';
import {
  addDaysISO,
  formatDateBR,
  formatDateTimeBR,
  formatMinutesHuman,
  getTodayISO,
  getWeekBoundsISO,
} from '@/lib/dates';
import { computeWeeklyReviewData, getPreviousWeekBounds } from '@/lib/productivity';
import { PageLoader, StatCard, toast } from '@/components/ui/Primitives';
import { lerQuestoesPeriodo } from '@/lib/questoesPeriodo';
import { QuestoesPeriodoCard } from '@/components/ui/QuestoesPeriodoCard';
import type {
  ProductivityGoal,
  StudyGoal,
  UnifiedTimelineEntry,
  WeeklyReport,
} from '@/types/database';

export function WeeklyReviewPage() {
  const { user, profile, settings } = useAuth();
  const queryClient = useQueryClient();
  const tz = profile?.timezone || 'America/Sao_Paulo';
  const today = getTodayISO(tz);
  const currentWeekBounds = getWeekBoundsISO(today, 1);

  const [weekStart, setWeekStart] = useState(currentWeekBounds.start);
  const weekEnd = addDaysISO(weekStart, 6);
  const prevBounds = getPreviousWeekBounds(weekStart);

  // Planejamento da próxima semana
  const [nextStudyHours, setNextStudyHours] = useState(
    String(Math.round((settings?.default_weekly_study_minutes ?? 840) / 60)),
  );
  const [nextPriorityNotes, setNextPriorityNotes] = useState('');
  const [savingReport, setSavingReport] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);

  const { data: tasks = [], isLoading: l1 } = useTasks(user?.id);
  const { data: occurrences = [] } = useTaskOccurrences(user?.id, prevBounds.start, weekEnd);
  const { data: subjects = [] } = useSubjects(user?.id);
  const { data: sessions = [], isLoading: l2 } = useStudySessions(user?.id);

  const { data: timeline = [] } = useQuery({
    queryKey: ['unified_timeline', user?.id, 'weekly-review', prevBounds.start, weekEnd],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const { data } = await supabase
        .from('v_unified_timeline')
        .select('*')
        .gte('entry_date', prevBounds.start)
        .lte('entry_date', weekEnd);
      return (data ?? []) as UnifiedTimelineEntry[];
    },
  });

  const { data: studyGoals = [] } = useQuery({
    queryKey: ['study_goals', user?.id],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const { data } = await supabase.from('study_goals').select('*').neq('status', 'superseded');
      return (data ?? []) as StudyGoal[];
    },
  });

  const { data: prodGoals = [] } = useQuery({
    queryKey: ['productivity_goals', user?.id],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const { data } = await supabase
        .from('productivity_goals')
        .select('*')
        .neq('status', 'superseded');
      return (data ?? []) as ProductivityGoal[];
    },
  });

  const { data: savedReports = [] } = useQuery({
    queryKey: ['weekly_reports', user?.id],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const { data } = await supabase
        .from('weekly_reports')
        .select('*')
        .order('week_start_date', { ascending: false });
      return (data ?? []) as WeeklyReport[];
    },
  });

  const currentTasks = useMemo(
    () => resolveTasksForRange(tasks, occurrences, weekStart, weekEnd),
    [tasks, occurrences, weekStart, weekEnd],
  );
  const previousTasks = useMemo(
    () => resolveTasksForRange(tasks, occurrences, prevBounds.start, prevBounds.end),
    [tasks, occurrences, prevBounds.start, prevBounds.end],
  );

  const review = useMemo(() => {
    const curSessions = sessions.filter(
      (s) => s.session_date >= weekStart && s.session_date <= weekEnd,
    );
    const prevSessions = sessions.filter(
      (s) => s.session_date >= prevBounds.start && s.session_date <= prevBounds.end,
    );
    const curTimeline = timeline.filter(
      (e) => e.entry_date >= weekStart && e.entry_date <= weekEnd,
    );
    const prevTimeline = timeline.filter(
      (e) => e.entry_date >= prevBounds.start && e.entry_date <= prevBounds.end,
    );

    return computeWeeklyReviewData({
      weekStart,
      weekEnd,
      currentTasks,
      previousTasks,
      currentSessions: curSessions,
      previousSessions: prevSessions,
      currentTimeline: curTimeline,
      previousTimeline: prevTimeline,
      subjects,
      studyGoals,
      productivityGoals: prodGoals,
      weeklyStudyTargetMinutes: settings?.default_weekly_study_minutes ?? 840,
      timeZone: tz,
    });
  }, [
    weekStart,
    weekEnd,
    prevBounds,
    currentTasks,
    previousTasks,
    sessions,
    timeline,
    subjects,
    studyGoals,
    prodGoals,
    settings,
    tz,
  ]);

  const questoesSemana = useMemo(
    () => lerQuestoesPeriodo(weekStart, weekEnd, tz),
    [weekStart, weekEnd, tz],
  );

  const pendingOrPostponed = useMemo(
    () =>
      currentTasks.filter(
        (t) => t.status === 'pending' || t.status === 'postponed' || t.status === 'in_progress',
      ),
    [currentTasks],
  );

  const existingSaved = savedReports.find((r) => r.week_start_date === weekStart);

  async function handleSaveWeeklyReport() {
    if (!user) return;
    setSavingReport(true);
    try {
      const targetHours = Number(nextStudyHours || 0);
      const { error } = await supabase.from('weekly_reports').upsert(
        {
          id: existingSaved?.id ?? generateUuidV7(),
          user_id: user.id,
          week_start_date: weekStart,
          week_end_date: weekEnd,
          metrics: { ...review.metrics, questoes: questoesSemana },
          comparison: review.comparison,
          insights: review.insights,
          next_week_plan: {
            weeklyStudyTargetHours: targetHours,
            priorityNotes: nextPriorityNotes.trim() || undefined,
          },
          generated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,week_start_date' },
      );
      if (error) throw error;

      // Se o usuário ajustou a meta semanal de estudo no planejamento, sincroniza também em productivity_settings
      if (targetHours > 0) {
        await supabase
          .from('productivity_settings')
          .update({ default_weekly_study_minutes: Math.round(targetHours * 60) })
          .eq('user_id', user.id);
      }

      await queryClient.invalidateQueries({ queryKey: ['weekly_reports'] });
      toast('Resumo da Semana salvo no histórico!', 'success');
    } catch (err) {
      toast('Erro ao salvar resumo', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingReport(false);
    }
  }

  async function handleSendWeeklyEmail() {
    if (!user) return;
    setSendingEmail(true);
    try {
      await handleSaveWeeklyReport();
      const { data, error } = await supabase.functions.invoke('send-weekly-summary', {
        body: { weekStartDate: weekStart },
      });
      if (error) throw error;
      if (data?.sent) {
        await queryClient.invalidateQueries({ queryKey: ['weekly_reports'] });
        toast('Resumo enviado para seu e-mail!', 'success', `Enviado para ${user.email}.`);
      } else {
        toast(
          'Relatório pronto — configure o provedor de e-mail',
          'info',
          data?.message || 'Configure RESEND_API_KEY nos secrets da Edge Function para envio real.',
        );
      }
    } catch (err) {
      toast(
        'Envio por e-mail requer configuração da Edge Function',
        'warning',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setSendingEmail(false);
    }
  }

  async function handleMovePendingToNextMonday() {
    if (!user || pendingOrPostponed.length === 0) return;
    const nextMonday = addDaysISO(weekStart, 7);
    for (const item of pendingOrPostponed) {
      await rescheduleResolvedItem({
        userId: user.id,
        item,
        newDate: nextMonday,
        reason: 'Reorganizado pelo Resumo da Semana',
      });
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['tasks'] }),
      queryClient.invalidateQueries({ queryKey: ['task_occurrences'] }),
      queryClient.invalidateQueries({ queryKey: ['unified_timeline'] }),
    ]);
    toast(
      `${pendingOrPostponed.length} tarefa(s) reagendada(s)`,
      'success',
      `Movidas para segunda-feira (${formatDateBR(nextMonday)}).`,
    );
  }

  if (l1 || l2) return <PageLoader />;

  const { metrics, comparison, insights } = review;

  return (
    <div className="space-y-5">
      {/* Cabeçalho e navegação semanal */}
      <div className="atlas-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setWeekStart(addDaysISO(weekStart, -7))}
            className="atlas-btn-secondary p-2"
            aria-label="Semana anterior"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setWeekStart(currentWeekBounds.start)}
            className="atlas-btn-secondary px-3 py-1.5 text-xs"
          >
            Semana atual
          </button>
          <button
            type="button"
            onClick={() => setWeekStart(addDaysISO(weekStart, 7))}
            className="atlas-btn-secondary p-2"
            aria-label="Próxima semana"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <div className="ml-2">
            <h2 className="font-display text-sm font-bold">
              Semana de {formatDateBR(weekStart)} a {formatDateBR(weekEnd)}
            </h2>
            {existingSaved && (
              <p className="text-[11px] text-[var(--emerald)]">
                Salvo no histórico em {formatDateTimeBR(existingSaved.generated_at, tz)}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={savingReport}
            onClick={() => void handleSaveWeeklyReport()}
            className="atlas-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
          >
            {savingReport ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Salvar no histórico
          </button>
          <button
            type="button"
            disabled={sendingEmail}
            onClick={() => void handleSendWeeklyEmail()}
            className="atlas-btn-primary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
          >
            {sendingEmail ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}
            Enviar por e-mail
          </button>
        </div>
      </div>

      {/* Indicadores Semanais */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <StatCard
          label="Conclusão de tarefas"
          value={`${metrics.completionRate}%`}
          sublabel={`${metrics.completedTasks}/${metrics.totalTasks} (${metrics.overdueTasks} atrasadas, ${metrics.pendingTasks} pendentes)`}
          icon={<CheckSquare className="h-5 w-5" />}
          accentColor="var(--accent)"
        />
        <StatCard
          label="Horas de estudo"
          value={formatMinutesHuman(metrics.studyMinutes)}
          sublabel={
            comparison.studyMinutesDelta === 0
              ? 'Igual à semana anterior'
              : `${comparison.studyMinutesDelta > 0 ? '+' : '-'}${formatMinutesHuman(Math.abs(comparison.studyMinutesDelta))} vs anterior`
          }
          icon={<BookOpen className="h-5 w-5" />}
          accentColor="var(--emerald)"
        />
        <StatCard
          label="Planejado vs. Realizado"
          value={formatMinutesHuman(metrics.actualMinutes)}
          sublabel={`Planejado na semana: ${formatMinutesHuman(metrics.plannedMinutes)}`}
          icon={<Clock className="h-5 w-5" />}
          accentColor="var(--violet)"
        />
        <StatCard
          label="Média diária & Metas"
          value={`${metrics.dailyAverageScore}/100`}
          sublabel={`${metrics.goalsAchieved} meta(s) alcançadas • ${metrics.goalsMissed} não alcançadas`}
          icon={<Target className="h-5 w-5" />}
          accentColor="var(--amber)"
        />
      </div>

      <QuestoesPeriodoCard titulo="Questões da semana" questoes={questoesSemana} />

      {/* Análise Automática de Desempenho + Comparativo Semana Anterior */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 atlas-card p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[var(--accent)]" />
            <h3 className="font-display text-sm font-bold">
              Observações Automáticas Baseadas em Dados Reais
            </h3>
          </div>
          <div className="space-y-2">
            {insights.map((line, i) => (
              <div
                key={i}
                className="p-3 rounded-xl bg-[var(--bg-elevated)]/70 border border-[var(--border)] text-xs text-[var(--text-primary)] leading-relaxed"
              >
                {line}
              </div>
            ))}
          </div>

          {/* Tempo por matéria nesta semana */}
          <div className="pt-3 border-t border-[var(--border)]">
            <h4 className="text-xs font-bold text-[var(--text-secondary)] mb-2">
              Tempo dedicado por matéria nesta semana
            </h4>
            {metrics.studyBySubject.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">Nenhuma sessão de estudo registrada.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {metrics.studyBySubject.map((s) => (
                  <div
                    key={s.subjectId}
                    className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border)] text-xs"
                  >
                    <span className="flex items-center gap-2 truncate">
                      <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: s.color }} />
                      <span className="truncate font-medium">{s.subjectName}</span>
                    </span>
                    <span className="font-mono-num font-bold text-[var(--emerald)] shrink-0">
                      {formatMinutesHuman(s.minutes)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Comparação com a semana anterior */}
        <section className="lg:col-span-5 atlas-card p-5 space-y-3">
          <h3 className="font-display text-sm font-bold">Comparação com a Semana Anterior</h3>
          <p className="text-[11px] text-[var(--text-muted)] font-mono-num">
            Base: {formatDateBR(prevBounds.start)} a {formatDateBR(prevBounds.end)}
          </p>

          <div className="space-y-2.5 text-xs">
            {[
              {
                label: 'Horas estudadas',
                delta: comparison.studyMinutesDelta,
                formatted: `${comparison.studyMinutesDelta >= 0 ? '+' : '-'}${formatMinutesHuman(Math.abs(comparison.studyMinutesDelta))}`,
              },
              {
                label: 'Tarefas concluídas',
                delta: comparison.completedTasksDelta,
                formatted: `${comparison.completedTasksDelta >= 0 ? '+' : ''}${comparison.completedTasksDelta} tarefa(s)`,
              },
              {
                label: 'Taxa de conclusão',
                delta: comparison.completionRateDelta,
                formatted: `${comparison.completionRateDelta >= 0 ? '+' : ''}${comparison.completionRateDelta} p.p.`,
              },
            ].map((row) => (
              <div
                key={row.label}
                className="flex items-center justify-between p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border)]"
              >
                <span className="text-[var(--text-secondary)]">{row.label}</span>
                <span
                  className={`font-mono-num font-bold inline-flex items-center gap-1 ${
                    row.delta > 0
                      ? 'text-[var(--emerald)]'
                      : row.delta < 0
                        ? 'text-[var(--rose)]'
                        : 'text-[var(--text-muted)]'
                  }`}
                >
                  {row.delta > 0 ? (
                    <TrendingUp className="h-3.5 w-3.5" />
                  ) : row.delta < 0 ? (
                    <TrendingDown className="h-3.5 w-3.5" />
                  ) : null}
                  {row.formatted}
                </span>
              </div>
            ))}
          </div>

          {comparison.categoryDeltas.length > 0 && (
            <div className="pt-2 border-t border-[var(--border)]">
              <p className="text-[11px] font-semibold text-[var(--text-secondary)] mb-2">
                Mudança por categoria
              </p>
              <div className="space-y-1.5 text-xs">
                {comparison.categoryDeltas.map((d) => (
                  <div key={d.group} className="flex items-center justify-between">
                    <span className="text-[var(--text-secondary)]">{d.label}</span>
                    <span
                      className={`font-mono-num font-semibold ${
                        d.deltaMinutes >= 0 ? 'text-[var(--emerald)]' : 'text-[var(--amber)]'
                      }`}
                    >
                      {d.deltaMinutes >= 0 ? '+' : '-'}
                      {formatMinutesHuman(Math.abs(d.deltaMinutes))}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Planejamento da Próxima Semana */}
      <section className="atlas-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold">Planejamento da Próxima Semana</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Reorganize tarefas pendentes, ajuste sua meta de estudos e reequilibre suas matérias.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/metas" className="atlas-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1">
              Definir novas metas <ArrowRight className="h-3 w-3" />
            </Link>
            <Link to="/ciclos" className="atlas-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1">
              Redistribuir matérias <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Ajustar meta semanal de estudos (horas)
              </label>
              <input
                type="number"
                min={0}
                step="0.5"
                value={nextStudyHours}
                onChange={(e) => setNextStudyHours(e.target.value)}
                className="atlas-input w-full px-3 py-2 text-sm font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Objetivos e prioridades da próxima semana
              </label>
              <textarea
                rows={3}
                value={nextPriorityNotes}
                onChange={(e) => setNextPriorityNotes(e.target.value)}
                placeholder="Ex.: Finalizar módulo de Direito Administrativo, manter academia seg/qua/sex..."
                className="atlas-input w-full px-3 py-2 text-sm resize-none"
              />
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border)] flex flex-col justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-[var(--text-primary)] mb-1">
                Tarefas pendentes/adiadas desta semana ({pendingOrPostponed.length})
              </p>
              {pendingOrPostponed.length === 0 ? (
                <p className="text-xs text-[var(--emerald)]">
                  Excelente! Nenhuma tarefa pendente acumulada nesta semana.
                </p>
              ) : (
                <ul className="space-y-1 text-xs text-[var(--text-secondary)] max-h-28 overflow-y-auto">
                  {pendingOrPostponed.slice(0, 6).map((t) => (
                    <li key={t.key} className="truncate">
                      • {t.task.title} ({t.date ? formatDateBR(t.date) : 'Sem data'})
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {pendingOrPostponed.length > 0 && (
              <button
                type="button"
                onClick={() => void handleMovePendingToNextMonday()}
                className="atlas-btn-secondary w-full py-2 px-3 text-xs inline-flex items-center justify-center gap-1.5 text-[var(--accent)]"
              >
                <CalendarClock className="h-3.5 w-3.5" />
                Mover pendentes para segunda ({formatDateBR(addDaysISO(weekStart, 7))})
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Histórico rápido de resumos salvos */}
      {savedReports.length > 0 && (
        <section className="atlas-card p-5 space-y-3">
          <h3 className="font-display text-sm font-bold flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-[var(--accent)]" />
            Relatórios Semanais Arquivados ({savedReports.length})
          </h3>
          <div className="flex flex-wrap gap-2">
            {savedReports.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setWeekStart(r.week_start_date)}
                className={`px-3 py-1.5 rounded-xl border text-xs font-mono-num ${
                  r.week_start_date === weekStart
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                }`}
              >
                {formatDateBR(r.week_start_date)} – {formatDateBR(r.week_end_date)}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
