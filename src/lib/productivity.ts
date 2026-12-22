import {
  addDaysISO,
  formatMinutesHuman,
  getDayOfWeekISO,
  isItemOverdue,
  listDatesBetween,
  parseTimeToMinutes,
  WEEKDAY_NAMES_PT,
} from './dates';
import type {
  CategoryGroupType,
  StudyGoal,
  StudySession,
  Subject,
  ProductivityGoal,
  UnifiedTimelineEntry,
  WeeklyReportComparison,
  WeeklyReportMetrics,
} from '@/types/database';
import type { ResolvedTaskItem } from './recurrence';

export const CATEGORY_GROUP_LABELS: Record<CategoryGroupType, string> = {
  work: 'Trabalho',
  study: 'Estudos',
  health: 'Saúde / Academia',
  personal: 'Pessoal',
  appointment: 'Compromissos',
  project: 'Projetos',
  free_time: 'Livre Planejado',
  other: 'Outros',
};

export const CATEGORY_GROUP_COLORS: Record<CategoryGroupType, string> = {
  work: '#38BDF8',
  study: '#10B981',
  health: '#F43F5E',
  personal: '#A78BFA',
  appointment: '#06B6D4',
  project: '#818CF8',
  free_time: '#34D399',
  other: '#94A3B8',
};

export interface ProductivityScoreBreakdown {
  totalScore: number;
  hasData: boolean;
  components: Array<{
    key: string;
    label: string;
    weight: number;
    score: number; // 0..100
    weightedPoints: number;
    explanation: string;
  }>;
}

/**
 * Pontuação de produtividade transparente (0 a 100):
 * Recompensa organização, conclusão, aderência ao planejado e constância equilibrada,
 * sem incentivar excesso de horas trabalhadas ou estudadas.
 */
export function calculateProductivityScore(params: {
  tasks: ResolvedTaskItem[];
  sessions: StudySession[];
  studyGoals: StudyGoal[];
  productivityGoals: ProductivityGoal[];
  rangeStart: string;
  rangeEnd: string;
  dailyStudyTargetMinutes: number;
  timeZone?: string;
}): ProductivityScoreBreakdown {
  const { tasks, sessions, studyGoals, productivityGoals, rangeStart, rangeEnd, dailyStudyTargetMinutes, timeZone } =
    params;

  const activeTasks = tasks.filter((t) => t.status !== 'cancelled');
  const completedTasks = activeTasks.filter((t) => t.status === 'completed');
  const overdueTasks = activeTasks.filter((t) =>
    isItemOverdue(t.status, t.date, t.endTime, timeZone),
  );
  const completedSessions = sessions.filter(
    (s) => s.status === 'completed' && s.session_date >= rangeStart && s.session_date <= rangeEnd,
  );

  const hasData = activeTasks.length > 0 || completedSessions.length > 0;
  if (!hasData) {
    return {
      totalScore: 0,
      hasData: false,
      components: [
        {
          key: 'completion',
          label: 'Conclusão de tarefas',
          weight: 35,
          score: 0,
          weightedPoints: 0,
          explanation: 'Nenhuma tarefa planejada no período.',
        },
        {
          key: 'schedule',
          label: 'Cumprimento de horários e prazos',
          weight: 20,
          score: 0,
          weightedPoints: 0,
          explanation: 'Sem atividades com prazo registradas.',
        },
        {
          key: 'goals',
          label: 'Cumprimento das metas',
          weight: 25,
          score: 0,
          weightedPoints: 0,
          explanation: 'Cadastre metas ou sessões para avaliar o alcance.',
        },
        {
          key: 'consistency',
          label: 'Regularidade e consistência',
          weight: 20,
          score: 0,
          weightedPoints: 0,
          explanation: 'Sem dias ativos registrados no período.',
        },
      ],
    };
  }

  // 1. Conclusão de tarefas (35%)
  const completionScore =
    activeTasks.length > 0 ? Math.round((completedTasks.length / activeTasks.length) * 100) : 100;

  // 2. Cumprimento de horários e ausência de atrasos (20%)
  const onTimeRatio =
    activeTasks.length > 0 ? Math.max(0, 1 - overdueTasks.length / activeTasks.length) : 1;
  const scheduleScore = Math.round(onTimeRatio * 100);

  // 3. Cumprimento de metas (25%) — usa metas cadastradas ou meta padrão de estudo
  const totalDays = Math.max(1, listDatesBetween(rangeStart, rangeEnd).length);
  const totalStudyMin = completedSessions.reduce((acc, s) => acc + Math.round(s.net_seconds / 60), 0);
  const activeGoalsCount =
    studyGoals.filter((g) => g.status !== 'superseded').length +
    productivityGoals.filter((g) => g.status !== 'superseded').length;
  const achievedGoalsCount =
    studyGoals.filter((g) => g.status === 'achieved').length +
    productivityGoals.filter((g) => g.status === 'achieved').length;

  let goalsScore: number;
  let goalsExplanation: string;
  if (activeGoalsCount > 0) {
    // Combina metas formalmente marcadas + progresso médio da meta de estudo
    const expectedStudy = dailyStudyTargetMinutes * totalDays;
    const studyRatio = expectedStudy > 0 ? Math.min(1, totalStudyMin / expectedStudy) : 1;
    const formalRatio = achievedGoalsCount / activeGoalsCount;
    goalsScore = Math.round(((formalRatio * 0.5 + studyRatio * 0.5) * 100));
    goalsExplanation = `${achievedGoalsCount}/${activeGoalsCount} metas atingidas e ${Math.round(studyRatio * 100)}% da meta de estudo.`;
  } else {
    const expectedStudy = dailyStudyTargetMinutes * totalDays;
    goalsScore =
      expectedStudy > 0 ? Math.min(100, Math.round((totalStudyMin / expectedStudy) * 100)) : completionScore;
    goalsExplanation = `Baseado na meta padrão de estudo (${formatMinutesHuman(totalStudyMin)} de ${formatMinutesHuman(expectedStudy)}).`;
  }

  // 4. Regularidade e consistência (20%) — dias com conclusão ou estudo (teto justo de 5 dias em 7)
  const activeDatesSet = new Set<string>();
  completedTasks.forEach((t) => {
    if (t.date) activeDatesSet.add(t.date);
  });
  completedSessions.forEach((s) => activeDatesSet.add(s.session_date));
  const targetConsistentDays = totalDays >= 7 ? Math.round((totalDays / 7) * 5) : totalDays;
  const consistencyScore = Math.min(
    100,
    Math.round((activeDatesSet.size / Math.max(1, targetConsistentDays)) * 100),
  );

  const components = [
    {
      key: 'completion',
      label: 'Conclusão de tarefas',
      weight: 35,
      score: completionScore,
      weightedPoints: Number(((completionScore * 35) / 100).toFixed(1)),
      explanation: `${completedTasks.length} de ${activeTasks.length} tarefas concluídas no período.`,
    },
    {
      key: 'schedule',
      label: 'Cumprimento de horários e prazos',
      weight: 20,
      score: scheduleScore,
      weightedPoints: Number(((scheduleScore * 20) / 100).toFixed(1)),
      explanation:
        overdueTasks.length === 0
          ? 'Nenhuma tarefa em atraso.'
          : `${overdueTasks.length} tarefa(s) fora do prazo planejado.`,
    },
    {
      key: 'goals',
      label: 'Cumprimento das metas',
      weight: 25,
      score: goalsScore,
      weightedPoints: Number(((goalsScore * 25) / 100).toFixed(1)),
      explanation: goalsExplanation,
    },
    {
      key: 'consistency',
      label: 'Regularidade e consistência',
      weight: 20,
      score: consistencyScore,
      weightedPoints: Number(((consistencyScore * 20) / 100).toFixed(1)),
      explanation: `${activeDatesSet.size} dia(s) com consistência registrada (meta equilibrada: ${targetConsistentDays} dia(s)).`,
    },
  ];

  const totalScore = Math.min(
    100,
    Math.round(components.reduce((acc, c) => acc + c.weightedPoints, 0)),
  );

  return { totalScore, hasData: true, components };
}

export interface MyTimeDayAnalysis {
  entries: UnifiedTimelineEntry[];
  groupMinutes: Record<CategoryGroupType, number>;
  plannedFreeMinutes: number;
  unregisteredMinutes: number;
  totalPlannedMinutes: number;
  totalActualMinutes: number;
  notDoneEntries: UnifiedTimelineEntry[];
  overPlannedEntries: UnifiedTimelineEntry[];
  underPlannedEntries: UnifiedTimelineEntry[];
  conflictIds: Set<string>;
}

/**
 * Analisa um conjunto de entradas da View `v_unified_timeline` para um período (1 ou N dias),
 * diferenciando explicitamente TEMPO LIVRE PLANEJADO de TEMPO NÃO REGISTRADO.
 */
export function analyzeTimeDistribution(params: {
  entries: UnifiedTimelineEntry[];
  daysCount: number;
  dayStartHour: number;
  dayEndHour: number;
}): MyTimeDayAnalysis {
  const { entries, daysCount, dayStartHour, dayEndHour } = params;
  const activeEntries = entries.filter((e) => e.status !== 'cancelled');

  const groupMinutes: Record<CategoryGroupType, number> = {
    work: 0,
    study: 0,
    health: 0,
    personal: 0,
    appointment: 0,
    project: 0,
    free_time: 0,
    other: 0,
  };

  let plannedFreeMinutes = 0;
  let totalPlannedMinutes = 0;
  let totalActualMinutes = 0;
  let totalAccountedMinutes = 0;

  const notDoneEntries: UnifiedTimelineEntry[] = [];
  const overPlannedEntries: UnifiedTimelineEntry[] = [];
  const underPlannedEntries: UnifiedTimelineEntry[] = [];

  for (const e of activeEntries) {
    const effective = e.actual_minutes > 0 ? e.actual_minutes : e.planned_minutes;
    if (e.is_planned_free || e.category_group === 'free_time') {
      plannedFreeMinutes += effective;
      groupMinutes.free_time += effective;
      totalAccountedMinutes += effective;
    } else {
      groupMinutes[e.category_group] = (groupMinutes[e.category_group] ?? 0) + effective;
      totalPlannedMinutes += e.planned_minutes;
      totalActualMinutes += e.actual_minutes;
      totalAccountedMinutes += effective;

      if (e.status !== 'completed' && e.actual_minutes === 0 && e.planned_minutes > 0) {
        notDoneEntries.push(e);
      } else if (e.planned_minutes > 0 && e.actual_minutes > e.planned_minutes) {
        overPlannedEntries.push(e);
      } else if (
        e.status === 'completed' &&
        e.planned_minutes > 0 &&
        e.actual_minutes > 0 &&
        e.actual_minutes < e.planned_minutes
      ) {
        underPlannedEntries.push(e);
      }
    }
  }

  // Detectar conflitos de horário por data
  const conflictIds = new Set<string>();
  const byDate = new Map<string, UnifiedTimelineEntry[]>();
  activeEntries.forEach((e) => {
    const arr = byDate.get(e.entry_date) ?? [];
    arr.push(e);
    byDate.set(e.entry_date, arr);
  });

  byDate.forEach((list) => {
    const timed = list
      .map((e) => {
        const s = parseTimeToMinutes(e.start_time);
        const end = parseTimeToMinutes(e.end_time);
        return s !== null && end !== null && end > s ? { id: e.source_id, s, end } : null;
      })
      .filter((x): x is { id: string; s: number; end: number } => Boolean(x))
      .sort((a, b) => a.s - b.s);

    for (let i = 0; i < timed.length; i += 1) {
      for (let j = i + 1; j < timed.length; j += 1) {
        if (timed[j].s < timed[i].end) {
          conflictIds.add(timed[i].id);
          conflictIds.add(timed[j].id);
        } else {
          break;
        }
      }
    }
  });

  const dayWindowMinutes = Math.max(60, (dayEndHour - dayStartHour) * 60) * Math.max(1, daysCount);
  const unregisteredMinutes = Math.max(0, dayWindowMinutes - totalAccountedMinutes);

  return {
    entries: activeEntries,
    groupMinutes,
    plannedFreeMinutes,
    unregisteredMinutes,
    totalPlannedMinutes,
    totalActualMinutes,
    notDoneEntries,
    overPlannedEntries,
    underPlannedEntries,
    conflictIds,
  };
}

/**
 * Calcula o relatório semanal completo ("Resumo da Semana") e observações reais
 * sem inventar nenhum dado.
 */
export function computeWeeklyReviewData(params: {
  weekStart: string;
  weekEnd: string;
  currentTasks: ResolvedTaskItem[];
  previousTasks: ResolvedTaskItem[];
  currentSessions: StudySession[];
  previousSessions: StudySession[];
  currentTimeline: UnifiedTimelineEntry[];
  previousTimeline: UnifiedTimelineEntry[];
  subjects: Subject[];
  studyGoals: StudyGoal[];
  productivityGoals: ProductivityGoal[];
  weeklyStudyTargetMinutes: number;
  timeZone?: string;
}): {
  metrics: WeeklyReportMetrics;
  comparison: WeeklyReportComparison;
  insights: string[];
} {
  const {
    weekStart,
    weekEnd,
    currentTasks,
    previousTasks,
    currentSessions,
    previousSessions,
    currentTimeline,
    previousTimeline,
    subjects,
    studyGoals,
    productivityGoals,
    weeklyStudyTargetMinutes,
    timeZone,
  } = params;

  const subjectMap = new Map(subjects.map((s) => [s.id, s]));

  const curActiveTasks = currentTasks.filter((t) => t.status !== 'cancelled');
  const curCompleted = curActiveTasks.filter((t) => t.status === 'completed');
  const curPending = curActiveTasks.filter(
    (t) => t.status === 'pending' || t.status === 'in_progress',
  );
  const curPostponed = curActiveTasks.filter((t) => t.status === 'postponed');
  const curOverdue = curActiveTasks.filter((t) =>
    isItemOverdue(t.status, t.date, t.endTime, timeZone),
  );

  const completionRate =
    curActiveTasks.length > 0
      ? Math.round((curCompleted.length / curActiveTasks.length) * 100)
      : 0;

  const prevActiveTasks = previousTasks.filter((t) => t.status !== 'cancelled');
  const prevCompleted = prevActiveTasks.filter((t) => t.status === 'completed');
  const prevCompletionRate =
    prevActiveTasks.length > 0
      ? Math.round((prevCompleted.length / prevActiveTasks.length) * 100)
      : 0;

  const curDoneSessions = currentSessions.filter((s) => s.status === 'completed');
  const prevDoneSessions = previousSessions.filter((s) => s.status === 'completed');

  const curStudyMin = curDoneSessions.reduce((acc, s) => acc + Math.round(s.net_seconds / 60), 0);
  const prevStudyMin = prevDoneSessions.reduce((acc, s) => acc + Math.round(s.net_seconds / 60), 0);

  const bySubjMap = new Map<string, number>();
  curDoneSessions.forEach((s) => {
    bySubjMap.set(s.subject_id, (bySubjMap.get(s.subject_id) ?? 0) + Math.round(s.net_seconds / 60));
  });
  const studyBySubject = Array.from(bySubjMap.entries())
    .map(([sid, mins]) => {
      const subj = subjectMap.get(sid);
      return {
        subjectId: sid,
        subjectName: subj?.name ?? 'Matéria',
        color: subj?.color ?? '#10B981',
        minutes: mins,
      };
    })
    .sort((a, b) => b.minutes - a.minutes);

  const curTime = analyzeTimeDistribution({
    entries: currentTimeline,
    daysCount: 7,
    dayStartHour: 6,
    dayEndHour: 23,
  });
  const prevTime = analyzeTimeDistribution({
    entries: previousTimeline,
    daysCount: 7,
    dayStartHour: 6,
    dayEndHour: 23,
  });

  const timeByCategory = (Object.keys(CATEGORY_GROUP_LABELS) as CategoryGroupType[])
    .map((g) => ({
      group: g,
      label: CATEGORY_GROUP_LABELS[g],
      minutes: curTime.groupMinutes[g] ?? 0,
    }))
    .filter((i) => i.minutes > 0);

  const categoryDeltas = (Object.keys(CATEGORY_GROUP_LABELS) as CategoryGroupType[])
    .map((g) => ({
      group: g,
      label: CATEGORY_GROUP_LABELS[g],
      deltaMinutes: (curTime.groupMinutes[g] ?? 0) - (prevTime.groupMinutes[g] ?? 0),
    }))
    .filter((d) => d.deltaMinutes !== 0);

  // Melhor dia produtivo real da semana
  const weekDates = listDatesBetween(weekStart, weekEnd);
  let bestDay: WeeklyReportMetrics['bestDay'] = null;
  let dailyScoreSum = 0;
  let scoredDays = 0;

  for (const dateIso of weekDates) {
    const dayTasks = curActiveTasks.filter((t) => t.date === dateIso);
    const daySessions = curDoneSessions.filter((s) => s.session_date === dateIso);
    if (dayTasks.length === 0 && daySessions.length === 0) continue;

    const scoreRes = calculateProductivityScore({
      tasks: dayTasks,
      sessions: daySessions,
      studyGoals,
      productivityGoals,
      rangeStart: dateIso,
      rangeEnd: dateIso,
      dailyStudyTargetMinutes: Math.round(weeklyStudyTargetMinutes / 7),
      timeZone,
    });
    dailyScoreSum += scoreRes.totalScore;
    scoredDays += 1;

    if (!bestDay || scoreRes.totalScore > bestDay.score) {
      bestDay = {
        date: dateIso,
        weekday: WEEKDAY_NAMES_PT[getDayOfWeekISO(dateIso)],
        score: scoreRes.totalScore,
      };
    }
  }

  const goalsAchieved =
    studyGoals.filter((g) => g.status === 'achieved').length +
    productivityGoals.filter((g) => g.status === 'achieved').length;
  const goalsMissed =
    studyGoals.filter((g) => g.status === 'missed').length +
    productivityGoals.filter((g) => g.status === 'missed').length;

  const studyDelta = curStudyMin - prevStudyMin;
  const studyPct = prevStudyMin > 0 ? Math.round((studyDelta / prevStudyMin) * 100) : null;

  const metrics: WeeklyReportMetrics = {
    totalTasks: curActiveTasks.length,
    completedTasks: curCompleted.length,
    pendingTasks: curPending.length,
    overdueTasks: curOverdue.length,
    postponedTasks: curPostponed.length,
    completionRate,
    plannedMinutes: curTime.totalPlannedMinutes,
    actualMinutes: curTime.totalActualMinutes,
    studyMinutes: curStudyMin,
    studyBySubject,
    timeByCategory,
    goalsAchieved,
    goalsMissed,
    dailyAverageScore: scoredDays > 0 ? Math.round(dailyScoreSum / scoredDays) : 0,
    bestDay,
  };

  const comparison: WeeklyReportComparison = {
    studyMinutesDelta: studyDelta,
    studyMinutesPct: studyPct,
    completedTasksDelta: curCompleted.length - prevCompleted.length,
    completionRateDelta: completionRate - prevCompletionRate,
    goalsAchievedDelta: 0,
    categoryDeltas,
  };

  // Observações automáticas 100% calculadas a partir dos dados reais
  const insights: string[] = [];

  if (curStudyMin > 0) {
    if (prevStudyMin > 0 && studyDelta !== 0) {
      const dir = studyDelta > 0 ? 'a mais' : 'a menos';
      const pctStr = studyPct !== null ? ` (${studyDelta > 0 ? '+' : ''}${studyPct}%)` : '';
      insights.push(
        `Você estudou ${formatMinutesHuman(curStudyMin)} nesta semana, ${formatMinutesHuman(Math.abs(studyDelta))} ${dir} que na semana anterior${pctStr}.`,
      );
    } else {
      insights.push(`Você acumulou ${formatMinutesHuman(curStudyMin)} de estudo líquido nesta semana.`);
    }
  } else {
    insights.push('Nenhuma sessão de estudo foi registrada nesta semana.');
  }

  if (studyBySubject.length > 0) {
    insights.push(
      `Sua matéria com maior dedicação foi ${studyBySubject[0].subjectName} (${formatMinutesHuman(studyBySubject[0].minutes)}).`,
    );
  }

  if (curActiveTasks.length > 0) {
    insights.push(
      `Você concluiu ${completionRate}% das tarefas planejadas (${curCompleted.length} de ${curActiveTasks.length}).`,
    );
  } else {
    insights.push('Nenhuma tarefa foi planejada para esta semana.');
  }

  if (bestDay) {
    insights.push(
      `${bestDay.weekday} foi seu dia mais produtivo da semana (pontuação ${bestDay.score}/100).`,
    );
  }

  if (weeklyStudyTargetMinutes > 0 && curStudyMin > 0) {
    if (curStudyMin >= weeklyStudyTargetMinutes) {
      insights.push(
        `Sua meta semanal de estudos (${formatMinutesHuman(weeklyStudyTargetMinutes)}) foi alcançada!`,
      );
    } else {
      const faltou = weeklyStudyTargetMinutes - curStudyMin;
      insights.push(
        `Faltaram ${formatMinutesHuman(faltou)} para atingir sua meta semanal de estudos (${formatMinutesHuman(weeklyStudyTargetMinutes)}).`,
      );
    }
  }

  if (curPostponed.length > 0 || curOverdue.length > 0) {
    insights.push(
      `Você possui ${curPostponed.length} tarefa(s) adiada(s) e ${curOverdue.length} atrasada(s) que podem ser reorganizadas para a próxima semana.`,
    );
  }

  return { metrics, comparison, insights };
}

export function getPreviousWeekBounds(weekStart: string): { start: string; end: string } {
  return {
    start: addDaysISO(weekStart, -7),
    end: addDaysISO(weekStart, -1),
  };
}
