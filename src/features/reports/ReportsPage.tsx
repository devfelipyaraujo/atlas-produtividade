import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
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
  FileDown,
  FileSpreadsheet,
  BarChart3,
  BookOpen,
  CheckSquare,
  TrendingUp,
} from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';
import { useTasks, useTaskOccurrences, useTaskCategories } from '@/features/tasks/tasksApi';
import { useSubjects, useStudyTopics, useStudySessions } from '@/features/studies/studiesApi';
import { resolveTasksForRange } from '@/lib/recurrence';
import {
  addDaysISO,
  formatDateBR,
  formatMinutesHuman,
  getDayOfWeekISO,
  getMonthBoundsISO,
  getTodayISO,
  getWeekBoundsISO,
  isItemOverdue,
  listDatesBetween,
  WEEKDAY_SHORT_PT,
} from '@/lib/dates';
import { exportReportToPdf, exportToCsv } from '@/lib/export';
import { PageLoader, StatCard, toast } from '@/components/ui/Primitives';
import { lerQuestoesPeriodo } from '@/lib/questoesPeriodo';
import { QuestoesPeriodoCard } from '@/components/ui/QuestoesPeriodoCard';
import type { UnifiedTimelineEntry } from '@/types/database';

type PeriodPreset =
  | 'today'
  | 'last7'
  | 'last30'
  | 'this_week'
  | 'this_month'
  | 'prev_month'
  | 'custom';

export function ReportsPage() {
  const { user, profile } = useAuth();
  const tz = profile?.timezone || 'America/Sao_Paulo';
  const today = getTodayISO(tz);

  const [preset, setPreset] = useState<PeriodPreset>('last30');
  const [customStart, setCustomStart] = useState(addDaysISO(today, -14));
  const [customEnd, setCustomEnd] = useState(today);

  const bounds = useMemo(() => {
    if (preset === 'today') return { start: today, end: today };
    if (preset === 'last7') return { start: addDaysISO(today, -6), end: today };
    if (preset === 'last30') return { start: addDaysISO(today, -29), end: today };
    if (preset === 'this_week') return getWeekBoundsISO(today, 1);
    if (preset === 'this_month') return getMonthBoundsISO(today);
    if (preset === 'prev_month') {
      const thisMonthStart = getMonthBoundsISO(today).start;
      const lastDayPrevMonth = addDaysISO(thisMonthStart, -1);
      return getMonthBoundsISO(lastDayPrevMonth);
    }
    return { start: customStart <= customEnd ? customStart : customEnd, end: customEnd };
  }, [preset, today, customStart, customEnd]);

  // Período anterior de mesma duração para comparativo real
  const prevBounds = useMemo(() => {
    const days = listDatesBetween(bounds.start, bounds.end).length;
    return {
      start: addDaysISO(bounds.start, -days),
      end: addDaysISO(bounds.start, -1),
    };
  }, [bounds]);

  const { data: tasks = [], isLoading: l1 } = useTasks(user?.id);
  const { data: occurrences = [] } = useTaskOccurrences(user?.id, prevBounds.start, bounds.end);
  const { data: categories = [] } = useTaskCategories(user?.id);
  const { data: subjects = [] } = useSubjects(user?.id);
  const { data: topics = [] } = useStudyTopics(user?.id);
  const { data: sessions = [], isLoading: l2 } = useStudySessions(user?.id);

  const { data: timeline = [] } = useQuery({
    queryKey: ['unified_timeline', user?.id, 'reports', prevBounds.start, bounds.end],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const { data } = await supabase
        .from('v_unified_timeline')
        .select('*')
        .gte('entry_date', prevBounds.start)
        .lte('entry_date', bounds.end);
      return (data ?? []) as UnifiedTimelineEntry[];
    },
  });

  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);
  const topicMap = useMemo(() => new Map(topics.map((t) => [t.id, t])), [topics]);

  const report = useMemo(() => {
    const daysCount = Math.max(1, listDatesBetween(bounds.start, bounds.end).length);
    const curTasks = resolveTasksForRange(tasks, occurrences, bounds.start, bounds.end).filter(
      (t) => t.status !== 'cancelled',
    );
    const prevTasks = resolveTasksForRange(tasks, occurrences, prevBounds.start, prevBounds.end).filter(
      (t) => t.status !== 'cancelled',
    );

    const completedTasks = curTasks.filter((t) => t.status === 'completed');
    const pendingTasks = curTasks.filter(
      (t) => t.status === 'pending' || t.status === 'in_progress' || t.status === 'postponed',
    );
    const overdueTasks = curTasks.filter((t) => isItemOverdue(t.status, t.date, t.endTime, tz));
    const completionRate =
      curTasks.length > 0 ? Math.round((completedTasks.length / curTasks.length) * 100) : 0;

    const prevCompleted = prevTasks.filter((t) => t.status === 'completed').length;
    const prevCompletionRate =
      prevTasks.length > 0 ? Math.round((prevCompleted / prevTasks.length) * 100) : 0;

    const curTimeline = timeline.filter(
      (e) => e.entry_date >= bounds.start && e.entry_date <= bounds.end && !e.is_planned_free,
    );
    const plannedMin = curTimeline.reduce((acc, e) => acc + e.planned_minutes, 0);
    const actualMin = curTimeline.reduce((acc, e) => acc + e.actual_minutes, 0);
    const avgTaskMin =
      completedTasks.length > 0
        ? Math.round(
            completedTasks.reduce(
              (acc, t) => acc + (t.actualMinutes ?? t.estimatedMinutes ?? 0),
              0,
            ) / completedTasks.length,
          )
        : 0;

    // Produtividade por dia da semana
    const byWeekday = WEEKDAY_SHORT_PT.map((label, idx) => {
      const items = curTasks.filter((t) => t.date && getDayOfWeekISO(t.date) === idx);
      const done = items.filter((t) => t.status === 'completed').length;
      return {
        dia: label,
        concluidas: done,
        total: items.length,
        taxa: items.length > 0 ? Math.round((done / items.length) * 100) : 0,
      };
    });

    // Produtividade por categoria
    const byCatMap = new Map<string, { total: number; done: number; minutes: number }>();
    curTasks.forEach((t) => {
      const name = t.task.category_id ? categoryMap.get(t.task.category_id)?.name ?? 'Outros' : 'Sem categoria';
      const cur = byCatMap.get(name) ?? { total: 0, done: 0, minutes: 0 };
      cur.total += 1;
      if (t.status === 'completed') cur.done += 1;
      cur.minutes += t.actualMinutes ?? t.estimatedMinutes ?? 0;
      byCatMap.set(name, cur);
    });
    const byCategory = Array.from(byCatMap.entries()).map(([name, v]) => ({
      categoria: name,
      concluidas: v.done,
      pendentes: v.total - v.done,
      horas: Number((v.minutes / 60).toFixed(2)),
    }));

    // Estudos
    const doneSessions = sessions.filter((s) => s.status === 'completed');
    const curSessions = doneSessions.filter(
      (s) => s.session_date >= bounds.start && s.session_date <= bounds.end,
    );
    const prevSessions = doneSessions.filter(
      (s) => s.session_date >= prevBounds.start && s.session_date <= prevBounds.end,
    );
    const curStudyMin = curSessions.reduce((acc, s) => acc + Math.round(s.net_seconds / 60), 0);
    const prevStudyMin = prevSessions.reduce((acc, s) => acc + Math.round(s.net_seconds / 60), 0);

    const bySubjMap = new Map<string, { cur: number; prev: number }>();
    curSessions.forEach((s) => {
      const cur = bySubjMap.get(s.subject_id) ?? { cur: 0, prev: 0 };
      cur.cur += Math.round(s.net_seconds / 60);
      bySubjMap.set(s.subject_id, cur);
    });
    prevSessions.forEach((s) => {
      const cur = bySubjMap.get(s.subject_id) ?? { cur: 0, prev: 0 };
      cur.prev += Math.round(s.net_seconds / 60);
      bySubjMap.set(s.subject_id, cur);
    });

    const subjectEvolution = Array.from(bySubjMap.entries()).map(([sid, v]) => ({
      materia: subjectMap.get(sid)?.name ?? 'Matéria',
      atualHoras: Number((v.cur / 60).toFixed(2)),
      anteriorHoras: Number((v.prev / 60).toFixed(2)),
      atualMin: v.cur,
    }));

    const byTopicMap = new Map<string, number>();
    curSessions.forEach((s) => {
      if (!s.topic_id) return;
      byTopicMap.set(s.topic_id, (byTopicMap.get(s.topic_id) ?? 0) + Math.round(s.net_seconds / 60));
    });
    const byTopic = Array.from(byTopicMap.entries())
      .map(([tid, mins]) => ({
        assunto: topicMap.get(tid)?.name ?? 'Assunto',
        minutes: mins,
      }))
      .sort((a, b) => b.minutes - a.minutes);

    return {
      daysCount,
      totalTasks: curTasks.length,
      completedTasks: completedTasks.length,
      pendingTasks: pendingTasks.length,
      overdueTasks: overdueTasks.length,
      completionRate,
      prevCompletionRate,
      plannedMin,
      actualMin,
      avgTaskMin,
      byWeekday,
      byCategory,
      curStudyMin,
      prevStudyMin,
      studyAvgDailyMin: Math.round(curStudyMin / daysCount),
      studyAvgWeeklyMin: Math.round((curStudyMin / daysCount) * 7),
      studySessionsCount: curSessions.length,
      subjectEvolution,
      byTopic,
    };
  }, [bounds, prevBounds, tasks, occurrences, tz, timeline, categoryMap, sessions, subjectMap, topicMap]);

  const questoesPeriodo = useMemo(
    () => lerQuestoesPeriodo(bounds.start, bounds.end, tz),
    [bounds, tz],
  );

  function handleExportCsv() {
    exportToCsv(
      `atlas-relatorio-${bounds.start}-a-${bounds.end}.csv`,
      ['Seção', 'Item', 'Métrica 1', 'Métrica 2'],
      [
        ['Produtividade', 'Total de tarefas', report.totalTasks, `Concluídas: ${report.completedTasks}`],
        ['Produtividade', 'Taxa de conclusão', `${report.completionRate}%`, `Período anterior: ${report.prevCompletionRate}%`],
        ['Tempo', 'Planejado vs Realizado', formatMinutesHuman(report.plannedMin), formatMinutesHuman(report.actualMin)],
        ['Estudos', 'Total estudado', formatMinutesHuman(report.curStudyMin), `Sessões: ${report.studySessionsCount}`],
        ['Questões', 'Total no período', questoesPeriodo.total, `Certas: ${questoesPeriodo.certas} • Erradas: ${questoesPeriodo.erradas} • Em branco: ${questoesPeriodo.emBranco} • Líquida: ${questoesPeriodo.liquida}`],
        ['Questões', 'Questões ANPD', questoesPeriodo.porArea.anpd.total, `Certas: ${questoesPeriodo.porArea.anpd.certas} • Erradas: ${questoesPeriodo.porArea.anpd.erradas} • Em branco: ${questoesPeriodo.porArea.anpd.emBranco}`],
        ['Questões', 'Banco comentado', questoesPeriodo.porArea.banco.total, `Certas: ${questoesPeriodo.porArea.banco.certas} • Erradas: ${questoesPeriodo.porArea.banco.erradas} • Em branco: ${questoesPeriodo.porArea.banco.emBranco}`],
        ['Questões', 'Resumos', questoesPeriodo.porArea.resumos.total, `Certas: ${questoesPeriodo.porArea.resumos.certas} • Erradas: ${questoesPeriodo.porArea.resumos.erradas} • Em branco: ${questoesPeriodo.porArea.resumos.emBranco}`],
        ['Questões', 'Simulados finalizados', questoesPeriodo.porArea.simulados.total, `Certas: ${questoesPeriodo.porArea.simulados.certas} • Erradas: ${questoesPeriodo.porArea.simulados.erradas} • Em branco: ${questoesPeriodo.porArea.simulados.emBranco}`],
        ...report.subjectEvolution.map((s) => [
          'Matéria',
          s.materia,
          `${s.atualHoras}h (atual)`,
          `${s.anteriorHoras}h (anterior)`,
        ]),
        ...report.byCategory.map((c) => [
          'Categoria',
          c.categoria,
          `${c.concluidas} concluídas`,
          `${c.horas}h`,
        ]),
      ],
    );
    toast('Relatório CSV exportado', 'success');
  }

  function handleExportPdf() {
    exportReportToPdf({
      title: 'Relatório de Produtividade e Estudos',
      periodStart: bounds.start,
      periodEnd: bounds.end,
      userName: profile?.full_name || user?.email || 'Usuário ATLAS',
      filename: `atlas-relatorio-${bounds.start}-a-${bounds.end}.pdf`,
      kpis: [
        { label: 'Total de tarefas', value: `${report.totalTasks} (${report.completedTasks} concluídas, ${report.overdueTasks} atrasadas)` },
        { label: 'Taxa de conclusão', value: `${report.completionRate}% (período anterior: ${report.prevCompletionRate}%)` },
        { label: 'Tempo planejado vs. realizado', value: `${formatMinutesHuman(report.plannedMin)} vs. ${formatMinutesHuman(report.actualMin)}` },
        { label: 'Horas de estudo no período', value: `${formatMinutesHuman(report.curStudyMin)} (${report.studySessionsCount} sessões)` },
        { label: 'Média diária / semanal de estudo', value: `${formatMinutesHuman(report.studyAvgDailyMin)}/dia • ${formatMinutesHuman(report.studyAvgWeeklyMin)}/sem` },
        { label: 'Questões no período', value: `${questoesPeriodo.total} (${questoesPeriodo.certas} certas, ${questoesPeriodo.erradas} erradas, ${questoesPeriodo.emBranco} em branco, líquida ${questoesPeriodo.liquida})` },
      ],
      tables: [
        {
          title: 'Questões por Área',
          headers: ['Área', 'Total', 'Certas', 'Erradas', 'Em branco', 'Líquida'],
          rows: [
            ['Questões ANPD', questoesPeriodo.porArea.anpd.total, questoesPeriodo.porArea.anpd.certas, questoesPeriodo.porArea.anpd.erradas, questoesPeriodo.porArea.anpd.emBranco, questoesPeriodo.porArea.anpd.liquida],
            ['Banco comentado', questoesPeriodo.porArea.banco.total, questoesPeriodo.porArea.banco.certas, questoesPeriodo.porArea.banco.erradas, questoesPeriodo.porArea.banco.emBranco, questoesPeriodo.porArea.banco.liquida],
            ['Resumos', questoesPeriodo.porArea.resumos.total, questoesPeriodo.porArea.resumos.certas, questoesPeriodo.porArea.resumos.erradas, questoesPeriodo.porArea.resumos.emBranco, questoesPeriodo.porArea.resumos.liquida],
            ['Simulados finalizados', questoesPeriodo.porArea.simulados.total, questoesPeriodo.porArea.simulados.certas, questoesPeriodo.porArea.simulados.erradas, questoesPeriodo.porArea.simulados.emBranco, questoesPeriodo.porArea.simulados.liquida],
          ],
        },
        {
          title: 'Evolução de Estudos por Matéria',
          headers: ['Matéria', 'Período Atual (h)', 'Período Anterior (h)'],
          rows: report.subjectEvolution.map((s) => [s.materia, s.atualHoras, s.anteriorHoras]),
        },
        {
          title: 'Produtividade por Categoria',
          headers: ['Categoria', 'Concluídas', 'Pendentes', 'Horas'],
          rows: report.byCategory.map((c) => [c.categoria, c.concluidas, c.pendentes, c.horas]),
        },
        {
          title: 'Desempenho por Dia da Semana',
          headers: ['Dia', 'Concluídas', 'Total', 'Taxa (%)'],
          rows: report.byWeekday.map((w) => [w.dia, w.concluidas, w.total, `${w.taxa}%`]),
        },
      ],
    });
    toast('Relatório PDF gerado', 'success');
  }

  if (l1 || l2) return <PageLoader />;

  const studyDelta = report.curStudyMin - report.prevStudyMin;
  const rateDelta = report.completionRate - report.prevCompletionRate;

  return (
    <div className="space-y-5">
      {/* Filtros de período + Exportação */}
      <div className="atlas-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'today', label: 'Hoje' },
              { id: 'last7', label: 'Últimos 7 dias' },
              { id: 'last30', label: 'Últimos 30 dias' },
              { id: 'this_week', label: 'Esta semana' },
              { id: 'this_month', label: 'Este mês' },
              { id: 'prev_month', label: 'Mês anterior' },
              { id: 'custom', label: 'Personalizado' },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPreset(p.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                preset === p.id
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border)] text-[var(--text-secondary)]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="atlas-btn-secondary px-3 py-2 text-xs inline-flex items-center gap-1.5"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-[var(--emerald)]" />
            Exportar CSV
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            className="atlas-btn-primary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
          >
            <FileDown className="h-3.5 w-3.5" />
            Exportar PDF
          </button>
        </div>

        {preset === 'custom' && (
          <div className="w-full flex flex-wrap items-center gap-3 pt-2 border-t border-[var(--border)] text-xs">
            <label className="flex items-center gap-2">
              <span className="text-[var(--text-secondary)]">De:</span>
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="atlas-input px-2.5 py-1.5 font-mono-num"
              />
            </label>
            <label className="flex items-center gap-2">
              <span className="text-[var(--text-secondary)]">Até:</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="atlas-input px-2.5 py-1.5 font-mono-num"
              />
            </label>
          </div>
        )}
      </div>

      <p className="text-xs text-[var(--text-muted)] font-mono-num">
        Período analisado: {formatDateBR(bounds.start)} a {formatDateBR(bounds.end)} ({report.daysCount}{' '}
        dia(s)) • Comparativo com {formatDateBR(prevBounds.start)} a {formatDateBR(prevBounds.end)}
      </p>

      {/* KPIs de Produtividade e Estudos */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <StatCard
          label="Taxa de conclusão"
          value={`${report.completionRate}%`}
          sublabel={`${report.completedTasks}/${report.totalTasks} tarefas (${rateDelta >= 0 ? '+' : ''}${rateDelta} p.p. vs anterior)`}
          icon={<CheckSquare className="h-5 w-5" />}
          accentColor="var(--accent)"
        />
        <StatCard
          label="Horas estudadas"
          value={formatMinutesHuman(report.curStudyMin)}
          sublabel={`${studyDelta >= 0 ? '+' : '-'}${formatMinutesHuman(Math.abs(studyDelta))} vs período anterior`}
          icon={<BookOpen className="h-5 w-5" />}
          accentColor="var(--emerald)"
        />
        <StatCard
          label="Planejado vs. Realizado"
          value={formatMinutesHuman(report.actualMin)}
          sublabel={`Planejado: ${formatMinutesHuman(report.plannedMin)} • Média/tarefa: ${formatMinutesHuman(report.avgTaskMin)}`}
          icon={<TrendingUp className="h-5 w-5" />}
          accentColor="var(--violet)"
        />
        <StatCard
          label="Média de estudo"
          value={`${formatMinutesHuman(report.studyAvgDailyMin)}/dia`}
          sublabel={`${formatMinutesHuman(report.studyAvgWeeklyMin)}/sem • ${report.studySessionsCount} sessões`}
          icon={<BarChart3 className="h-5 w-5" />}
          accentColor="var(--amber)"
        />
      </div>

      <QuestoesPeriodoCard titulo="Questões no período" questoes={questoesPeriodo} />

      {/* Gráficos comparativos */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="atlas-card p-5">
          <h3 className="font-display text-sm font-bold mb-4">
            Comparativo por Matéria — Atual vs. Período Anterior (horas)
          </h3>
          {report.subjectEvolution.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-16 text-center">
              Nenhuma sessão registrada neste intervalo.
            </p>
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report.subjectEvolution}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="materia" tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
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
                  <Bar dataKey="anteriorHoras" name="Período anterior (h)" fill="#475569" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="atualHoras" name="Período atual (h)" fill="#10B981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="atlas-card p-5">
          <h3 className="font-display text-sm font-bold mb-4">Produtividade por Dia da Semana</h3>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={report.byWeekday}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="dia" tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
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
                <Bar dataKey="concluidas" name="Concluídas" fill="#38BDF8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="total" name="Planejadas" fill="#334155" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="atlas-card p-5">
          <h3 className="font-display text-sm font-bold mb-4">Produtividade por Categoria</h3>
          {report.byCategory.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-16 text-center">
              Nenhuma tarefa registrada no período.
            </p>
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report.byCategory}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="categoria" tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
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
                  <Bar dataKey="concluidas" name="Concluídas" fill="#10B981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="pendentes" name="Pendentes" fill="#F59E0B" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="atlas-card p-5">
          <h3 className="font-display text-sm font-bold mb-4">Tempo por Assunto Estudado</h3>
          {report.byTopic.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-16 text-center">
              Sem sessões vinculadas a assuntos específicos neste período.
            </p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {report.byTopic.map((item) => (
                <div
                  key={item.assunto}
                  className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border)] text-xs"
                >
                  <span className="font-medium truncate">{item.assunto}</span>
                  <span className="font-mono-num font-bold text-[var(--emerald)] shrink-0">
                    {formatMinutesHuman(item.minutes)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
