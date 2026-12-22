import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import {
  CheckSquare,
  Clock,
  BookOpen,
  Target,
  AlertTriangle,
  CheckCircle2,
  Circle,
  Timer,
  Calendar,
  Award,
  ArrowRight,
  Bell,
} from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';
import {
  useTasks,
  useTaskOccurrences,
  useCalendarEvents,
  useTaskCategories,
  updateResolvedItemStatus,
} from '@/features/tasks/tasksApi';
import { useSubjects, useStudySessions } from '@/features/studies/studiesApi';
import { resolveTasksForRange } from '@/lib/recurrence';
import {
  addDaysISO,
  formatDateBR,
  formatMinutesHuman,
  formatTimeShort,
  getMonthBoundsISO,
  getTodayISO,
  isItemOverdue,
  listDatesBetween,
} from '@/lib/dates';
import {
  analyzeTimeDistribution,
  calculateProductivityScore,
  CATEGORY_GROUP_COLORS,
  CATEGORY_GROUP_LABELS,
} from '@/lib/productivity';
import { PageLoader, StatCard, toast } from '@/components/ui/Primitives';
import type {
  CategoryGroupType,
  ProductivityGoal,
  StudyGoal,
  TaskReminder,
  UnifiedTimelineEntry,
} from '@/types/database';

export function DashboardPage() {
  const { user, profile, settings } = useAuth();
  const queryClient = useQueryClient();
  const tz = profile?.timezone || 'America/Sao_Paulo';
  const today = getTodayISO(tz);
  const last7Start = addDaysISO(today, -6);
  const monthBounds = getMonthBoundsISO(today);

  const { data: tasks = [], isLoading: l1 } = useTasks(user?.id);
  const { data: occurrences = [] } = useTaskOccurrences(user?.id, monthBounds.start, today);
  const { data: events = [] } = useCalendarEvents(user?.id, today, addDaysISO(today, 3));
  const { data: categories = [] } = useTaskCategories(user?.id);
  const { data: subjects = [] } = useSubjects(user?.id);
  const { data: sessions = [], isLoading: l2 } = useStudySessions(user?.id);

  const { data: studyGoals = [] } = useQuery({
    queryKey: ['study_goals', user?.id],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const { data } = await supabase.from('study_goals').select('*').neq('status', 'superseded');
      return (data ?? []) as StudyGoal[];
    },
  });

  const { data: productivityGoals = [] } = useQuery({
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

  const { data: upcomingReminders = [] } = useQuery({
    queryKey: ['task_reminders', user?.id, 'upcoming'],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const { data } = await supabase
        .from('task_reminders')
        .select('*')
        .is('dismissed_at', null)
        .gte('remind_at', new Date().toISOString())
        .order('remind_at', { ascending: true })
        .limit(5);
      return (data ?? []) as TaskReminder[];
    },
  });

  const { data: timelineLast30 = [] } = useQuery({
    queryKey: ['unified_timeline', user?.id, monthBounds.start, today],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const { data } = await supabase
        .from('v_unified_timeline')
        .select('*')
        .gte('entry_date', monthBounds.start)
        .lte('entry_date', today);
      return (data ?? []) as UnifiedTimelineEntry[];
    },
  });

  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);
  const taskMap = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);

  const metrics = useMemo(() => {
    const todayTasks = resolveTasksForRange(tasks, occurrences, today, today).filter(
      (t) => t.status !== 'cancelled',
    );
    const todayCompleted = todayTasks.filter((t) => t.status === 'completed');
    const todayPending = todayTasks.filter(
      (t) => t.status === 'pending' || t.status === 'in_progress',
    );

    // Atrasadas (incluindo tarefas de dias anteriores)
    const allOverdueCount = tasks.filter(
      (t) => !t.deleted_at && !t.is_recurring && isItemOverdue(t.status, t.scheduled_date, t.end_time, tz),
    ).length;

    const todayCompletionPct =
      todayTasks.length > 0 ? Math.round((todayCompleted.length / todayTasks.length) * 100) : 0;

    const completedSessions = sessions.filter((s) => s.status === 'completed');
    const todayStudyMin = completedSessions
      .filter((s) => s.session_date === today)
      .reduce((acc, s) => acc + Math.round(s.net_seconds / 60), 0);

    const dailyStudyTarget = settings?.default_daily_study_minutes ?? 120;
    const todayTimeline = timelineLast30.filter((e) => e.entry_date === today);
    const todayTimeAnalysis = analyzeTimeDistribution({
      entries: todayTimeline,
      daysCount: 1,
      dayStartHour: settings?.day_start_hour ?? 6,
      dayEndHour: settings?.day_end_hour ?? 23,
    });

    // Pontuação dos últimos 7 dias
    const last7Tasks = resolveTasksForRange(tasks, occurrences, last7Start, today);
    const score7 = calculateProductivityScore({
      tasks: last7Tasks,
      sessions: completedSessions,
      studyGoals,
      productivityGoals,
      rangeStart: last7Start,
      rangeEnd: today,
      dailyStudyTargetMinutes: dailyStudyTarget,
      timeZone: tz,
    });

    // Gráfico últimos 7 dias (produtividade + horas de estudo + planejado vs real)
    const last7Series = listDatesBetween(last7Start, today).map((d) => {
      const dTasks = last7Tasks.filter((t) => t.date === d && t.status !== 'cancelled');
      const dDone = dTasks.filter((t) => t.status === 'completed').length;
      const dStudyMin = completedSessions
        .filter((s) => s.session_date === d)
        .reduce((acc, s) => acc + Math.round(s.net_seconds / 60), 0);
      const dScore = calculateProductivityScore({
        tasks: dTasks,
        sessions: completedSessions.filter((s) => s.session_date === d),
        studyGoals,
        productivityGoals,
        rangeStart: d,
        rangeEnd: d,
        dailyStudyTargetMinutes: dailyStudyTarget,
        timeZone: tz,
      });
      const dTimeline = timelineLast30.filter((e) => e.entry_date === d && !e.is_planned_free);
      const planejado = dTimeline.reduce((acc, e) => acc + e.planned_minutes, 0);
      const realizado = dTimeline.reduce((acc, e) => acc + e.actual_minutes, 0);

      return {
        date: d,
        label: `${d.slice(8, 10)}/${d.slice(5, 7)}`,
        concluidas: dDone,
        pendentes: Math.max(0, dTasks.length - dDone),
        pontuacao: dScore.hasData ? dScore.totalScore : 0,
        estudoHoras: Number((dStudyMin / 60).toFixed(2)),
        planejadoHoras: Number((planejado / 60).toFixed(2)),
        realizadoHoras: Number((realizado / 60).toFixed(2)),
      };
    });

    // Tempo por matéria no mês
    const bySubjMap = new Map<string, number>();
    completedSessions
      .filter((s) => s.session_date >= monthBounds.start && s.session_date <= today)
      .forEach((s) => {
        bySubjMap.set(
          s.subject_id,
          (bySubjMap.get(s.subject_id) ?? 0) + Math.round(s.net_seconds / 60),
        );
      });
    const subjectChart = Array.from(bySubjMap.entries())
      .map(([sid, mins]) => {
        const s = subjectMap.get(sid);
        return {
          name: s?.name ?? 'Matéria',
          horas: Number((mins / 60).toFixed(2)),
          color: s?.color ?? '#10B981',
        };
      })
      .sort((a, b) => b.horas - a.horas);

    // Tempo por categoria no mês
    const monthTimeAnalysis = analyzeTimeDistribution({
      entries: timelineLast30,
      daysCount: listDatesBetween(monthBounds.start, today).length,
      dayStartHour: settings?.day_start_hour ?? 6,
      dayEndHour: settings?.day_end_hour ?? 23,
    });
    const categoryChart = (Object.keys(CATEGORY_GROUP_LABELS) as CategoryGroupType[])
      .map((g) => ({
        name: CATEGORY_GROUP_LABELS[g],
        horas: Number(((monthTimeAnalysis.groupMinutes[g] ?? 0) / 60).toFixed(2)),
        color: CATEGORY_GROUP_COLORS[g],
      }))
      .filter((c) => c.horas > 0);

    // Melhor desempenho recente (últimos 7 dias)
    const bestRecent = [...last7Series].sort((a, b) => b.pontuacao - a.pontuacao)[0];

    const totalGoals = studyGoals.length + productivityGoals.length;
    const achievedGoals =
      studyGoals.filter((g) => g.status === 'achieved').length +
      productivityGoals.filter((g) => g.status === 'achieved').length;

    return {
      todayTasks,
      todayCompletedCount: todayCompleted.length,
      todayPendingCount: todayPending.length,
      allOverdueCount,
      todayCompletionPct,
      todayStudyMin,
      dailyStudyTarget,
      todayPlannedMin: todayTimeAnalysis.totalPlannedMinutes,
      todayActualMin: todayTimeAnalysis.totalActualMinutes,
      score7,
      last7Series,
      subjectChart,
      categoryChart,
      bestRecent,
      totalGoals,
      achievedGoals,
    };
  }, [
    tasks,
    occurrences,
    today,
    tz,
    sessions,
    settings,
    timelineLast30,
    last7Start,
    studyGoals,
    productivityGoals,
    monthBounds.start,
    subjectMap,
  ]);

  if (l1 || l2) return <PageLoader />;

  const studyGoalPct =
    metrics.dailyStudyTarget > 0
      ? Math.min(100, Math.round((metrics.todayStudyMin / metrics.dailyStudyTarget) * 100))
      : 0;

  return (
    <div className="space-y-5">
      {/* Boas-vindas + Ações rápidas */}
      <div className="atlas-card p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-extrabold text-[var(--text-primary)]">
            Olá, {(profile?.full_name || 'Usuário').split(' ')[0]}
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Todos os indicadores abaixo refletem 100% seus registros reais sincronizados na nuvem.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/tarefas" className="atlas-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5">
            <CheckSquare className="h-3.5 w-3.5 text-[var(--accent)]" />
            Gerenciar tarefas
          </Link>
          <Link to="/meu-tempo" className="atlas-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-[var(--violet)]" />
            Meu Tempo
          </Link>
          <Link to="/cronometro" className="atlas-btn-primary px-4 py-2 text-xs inline-flex items-center gap-1.5">
            <Timer className="h-3.5 w-3.5" />
            Iniciar estudo
          </Link>
        </div>
      </div>

      {/* KPIs Principais do Dia */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <StatCard
          label="Tarefas de hoje"
          value={`${metrics.todayCompletedCount}/${metrics.todayTasks.length}`}
          sublabel={`${metrics.todayCompletionPct}% concluídas • ${metrics.todayPendingCount} pendente(s)`}
          icon={<CheckSquare className="h-5 w-5" />}
          accentColor="var(--accent)"
        />
        <StatCard
          label="Estudo hoje"
          value={formatMinutesHuman(metrics.todayStudyMin)}
          sublabel={`${studyGoalPct}% da meta (${formatMinutesHuman(metrics.dailyStudyTarget)})`}
          icon={<BookOpen className="h-5 w-5" />}
          accentColor="var(--emerald)"
        />
        <StatCard
          label="Tempo planejado vs. real"
          value={formatMinutesHuman(metrics.todayActualMin)}
          sublabel={`Planejado hoje: ${formatMinutesHuman(metrics.todayPlannedMin)}`}
          icon={<Clock className="h-5 w-5" />}
          accentColor="var(--violet)"
        />
        <StatCard
          label="Produtividade (7 dias)"
          value={metrics.score7.hasData ? `${metrics.score7.totalScore}/100` : '—'}
          sublabel={
            metrics.allOverdueCount > 0
              ? `${metrics.allOverdueCount} tarefa(s) em atraso`
              : `${metrics.achievedGoals}/${metrics.totalGoals} metas atingidas`
          }
          icon={
            metrics.allOverdueCount > 0 ? (
              <AlertTriangle className="h-5 w-5" />
            ) : (
              <Target className="h-5 w-5" />
            )
          }
          accentColor={metrics.allOverdueCount > 0 ? 'var(--rose)' : 'var(--amber)'}
        />
      </div>

      {/* Próximas tarefas, compromissos, lembretes e resumo diário */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 atlas-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold">Tarefas de Hoje ({formatDateBR(today)})</h3>
            <Link to="/tarefas" className="text-xs text-[var(--accent)] hover:underline inline-flex items-center gap-1">
              Ver todas <ArrowRight className="h-3 w-3" />
            </Link>
          </div>

          {metrics.todayTasks.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--text-muted)]">
              Nenhuma tarefa agendada para hoje.{' '}
              <Link to="/tarefas" className="text-[var(--accent)] hover:underline font-semibold">
                Criar tarefa agora
              </Link>
            </div>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {metrics.todayTasks.map((item) => {
                const cat = item.task.category_id ? categoryMap.get(item.task.category_id) : null;
                return (
                  <div
                    key={item.key}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)]/50"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={async () => {
                          if (!user) return;
                          await updateResolvedItemStatus({
                            userId: user.id,
                            item,
                            newStatus: item.status === 'completed' ? 'pending' : 'completed',
                          });
                          await Promise.all([
                            queryClient.invalidateQueries({ queryKey: ['tasks'] }),
                            queryClient.invalidateQueries({ queryKey: ['task_occurrences'] }),
                            queryClient.invalidateQueries({ queryKey: ['unified_timeline'] }),
                          ]);
                          toast('Status atualizado', 'success');
                        }}
                        className="text-[var(--text-muted)] hover:text-[var(--emerald)] shrink-0"
                      >
                        {item.status === 'completed' ? (
                          <CheckCircle2 className="h-4 w-4 text-[var(--emerald)]" />
                        ) : (
                          <Circle className="h-4 w-4" />
                        )}
                      </button>
                      <div className="min-w-0">
                        <p
                          className={`text-xs font-semibold truncate ${
                            item.status === 'completed'
                              ? 'line-through text-[var(--text-muted)]'
                              : 'text-[var(--text-primary)]'
                          }`}
                        >
                          {item.task.title}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)] font-mono-num">
                          {item.startTime ? formatTimeShort(item.startTime) : 'Horário livre'}
                          {cat ? ` • ${cat.name}` : ''}
                        </p>
                      </div>
                    </div>
                    {cat && (
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: cat.color }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Compromissos, Lembretes e Resumo Diário */}
        <div className="lg:col-span-5 space-y-4">
          <div className="atlas-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold flex items-center gap-1.5">
                <Calendar className="h-4 w-4 text-[var(--accent)]" />
                Próximos Compromissos & Lembretes
              </h3>
              <Link to="/agenda" className="text-xs text-[var(--accent)] hover:underline">
                Agenda
              </Link>
            </div>

            {events.length === 0 && upcomingReminders.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-4 text-center">
                Sem compromissos ou lembretes próximos.
              </p>
            ) : (
              <div className="space-y-2">
                {events.slice(0, 3).map((ev) => (
                  <div
                    key={ev.id}
                    className="p-2.5 rounded-xl bg-[var(--bg-elevated)]/60 border border-[var(--border)] flex items-center justify-between text-xs"
                  >
                    <span className="font-medium truncate">{ev.title}</span>
                    <span className="font-mono-num text-[11px] text-[var(--text-muted)] shrink-0 ml-2">
                      {formatDateBR(ev.event_date)} {formatTimeShort(ev.start_time)}
                    </span>
                  </div>
                ))}
                {upcomingReminders.slice(0, 2).map((rem) => (
                  <div
                    key={rem.id}
                    className="p-2.5 rounded-xl bg-[var(--amber-soft)]/35 border border-[var(--amber)]/30 flex items-center gap-2 text-xs"
                  >
                    <Bell className="h-3.5 w-3.5 text-[var(--amber)] shrink-0" />
                    <span className="truncate">
                      {taskMap.get(rem.task_id)?.title ?? 'Lembrete de tarefa'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="atlas-card p-5 space-y-2.5">
            <h3 className="font-display text-sm font-bold flex items-center gap-1.5">
              <Award className="h-4 w-4 text-[var(--emerald)]" />
              Resumo Diário Real
            </h3>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)]">
                <span className="text-[var(--text-muted)] block">Concluídas hoje</span>
                <strong className="font-mono-num text-sm text-[var(--emerald)]">
                  {metrics.todayCompletedCount}
                </strong>
              </div>
              <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)]">
                <span className="text-[var(--text-muted)] block">Atrasadas</span>
                <strong className="font-mono-num text-sm text-[var(--rose)]">
                  {metrics.allOverdueCount}
                </strong>
              </div>
              <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)]">
                <span className="text-[var(--text-muted)] block">Meta de estudo hoje</span>
                <strong className="font-mono-num text-sm text-[var(--accent)]">{studyGoalPct}%</strong>
              </div>
              <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)]">
                <span className="text-[var(--text-muted)] block">Melhor dia (7d)</span>
                <strong className="font-mono-num text-sm">
                  {metrics.bestRecent && metrics.bestRecent.pontuacao > 0
                    ? `${metrics.bestRecent.label} (${metrics.bestRecent.pontuacao})`
                    : '—'}
                </strong>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Gráficos reais do Dashboard */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="atlas-card p-5">
          <h3 className="font-display text-sm font-bold mb-4">
            Evolução da Produtividade (Últimos 7 dias)
          </h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={metrics.last7Series}>
                <defs>
                  <linearGradient id="scoreGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#38BDF8" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#38BDF8" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="label" tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
                <YAxis domain={[0, 100]} tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--bg-card)',
                    borderColor: 'var(--border)',
                    borderRadius: 10,
                    fontSize: 12,
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="pontuacao"
                  name="Pontuação"
                  stroke="#38BDF8"
                  strokeWidth={2}
                  fill="url(#scoreGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="atlas-card p-5">
          <h3 className="font-display text-sm font-bold mb-4">
            Tarefas Concluídas vs. Pendentes (7 dias)
          </h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics.last7Series}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="label" tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--bg-card)',
                    borderColor: 'var(--border)',
                    borderRadius: 10,
                    fontSize: 12,
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="concluidas" name="Concluídas" stackId="a" fill="#10B981" radius={[0, 0, 0, 0]} />
                <Bar dataKey="pendentes" name="Pendentes" stackId="a" fill="#475569" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="atlas-card p-5">
          <h3 className="font-display text-sm font-bold mb-4">
            Planejamento vs. Realização & Estudo (7 dias — horas)
          </h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics.last7Series}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="label" tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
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
                <Bar dataKey="planejadoHoras" name="Planejado (h)" fill="#475569" radius={[4, 4, 0, 0]} />
                <Bar dataKey="realizadoHoras" name="Realizado (h)" fill="#38BDF8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="estudoHoras" name="Estudos (h)" fill="#10B981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="atlas-card p-5">
          <h3 className="font-display text-sm font-bold mb-4">
            Tempo por Categoria e Matéria (Mês Atual)
          </h3>
          {metrics.categoryChart.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-16 text-center">
              Sem registros neste mês ainda.
            </p>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={metrics.categoryChart}
                    dataKey="horas"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={45}
                    outerRadius={76}
                    paddingAngle={2}
                  >
                    {metrics.categoryChart.map((d, idx) => (
                      <Cell key={idx} fill={d.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--bg-card)',
                      borderColor: 'var(--border)',
                      borderRadius: 10,
                      fontSize: 12,
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
