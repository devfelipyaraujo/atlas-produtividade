import type { RecurrenceRule, Task, TaskOccurrence } from '@/types/database';
import { addDaysISO, getDayOfWeekISO } from './dates';

/**
 * Calcula se uma data YYYY-MM-DD corresponde à regra de recorrência de uma tarefa.
 */
export function matchesRecurrenceDate(
  dateIso: string,
  startDateIso: string,
  endDateIso: string | null | undefined,
  rule: RecurrenceRule,
): boolean {
  if (dateIso < startDateIso) return false;
  if (endDateIso && dateIso > endDateIso) return false;
  if (rule.exceptionDates?.includes(dateIso)) return false;

  const [sy, sm, sd] = startDateIso.split('-').map(Number);
  const [dy, dm, dd] = dateIso.split('-').map(Number);

  const startMs = Date.UTC(sy, sm - 1, sd, 12, 0, 0);
  const currMs = Date.UTC(dy, dm - 1, dd, 12, 0, 0);
  const diffDays = Math.round((currMs - startMs) / 86_400_000);
  if (diffDays < 0) return false;

  const interval = Math.max(1, rule.interval || 1);

  switch (rule.frequency) {
    case 'daily':
      return diffDays % interval === 0;
    case 'weekdays': {
      const dow = getDayOfWeekISO(dateIso);
      const allowed = rule.daysOfWeek?.length ? rule.daysOfWeek : [1, 2, 3, 4, 5];
      return allowed.includes(dow);
    }
    case 'weekly': {
      const dow = getDayOfWeekISO(dateIso);
      const targetDays = rule.daysOfWeek?.length ? rule.daysOfWeek : [getDayOfWeekISO(startDateIso)];
      const weeksDiff = Math.floor(diffDays / 7);
      return weeksDiff % interval === 0 && targetDays.includes(dow);
    }
    case 'biweekly': {
      const dow = getDayOfWeekISO(dateIso);
      const targetDays = rule.daysOfWeek?.length ? rule.daysOfWeek : [getDayOfWeekISO(startDateIso)];
      const weeksDiff = Math.floor(diffDays / 7);
      return weeksDiff % 2 === 0 && targetDays.includes(dow);
    }
    case 'monthly': {
      const monthsDiff = (dy - sy) * 12 + (dm - sm);
      if (monthsDiff < 0 || monthsDiff % interval !== 0) return false;
      const desiredDay = rule.dayOfMonth ?? sd;
      const lastDayOfMonth = new Date(Date.UTC(dy, dm, 0, 12, 0, 0)).getUTCDate();
      return dd === Math.min(desiredDay, lastDayOfMonth);
    }
    case 'yearly': {
      const yearsDiff = dy - sy;
      if (yearsDiff < 0 || yearsDiff % interval !== 0) return false;
      if (dm !== sm) return false;
      const lastDayOfMonth = new Date(Date.UTC(dy, dm, 0, 12, 0, 0)).getUTCDate();
      return dd === Math.min(sd, lastDayOfMonth);
    }
    case 'custom': {
      if (rule.daysOfWeek?.length) {
        const dow = getDayOfWeekISO(dateIso);
        const weeksDiff = Math.floor(diffDays / 7);
        return weeksDiff % interval === 0 && rule.daysOfWeek.includes(dow);
      }
      return diffDays % interval === 0;
    }
    default:
      return false;
  }
}

/**
 * Expande todas as datas YYYY-MM-DD em [rangeStart, rangeEnd] para uma tarefa recorrente.
 */
export function expandRecurrenceDates(
  task: Pick<Task, 'is_recurring' | 'recurrence_rule' | 'recurrence_start_date' | 'recurrence_end_date' | 'scheduled_date'>,
  rangeStart: string,
  rangeEnd: string,
): string[] {
  if (!task.is_recurring || !task.recurrence_rule) {
    if (task.scheduled_date && task.scheduled_date >= rangeStart && task.scheduled_date <= rangeEnd) {
      return [task.scheduled_date];
    }
    return [];
  }

  const startDate = task.recurrence_start_date || task.scheduled_date;
  if (!startDate) return [];

  const effectiveStart = rangeStart > startDate ? rangeStart : startDate;
  const effectiveEnd =
    task.recurrence_end_date && task.recurrence_end_date < rangeEnd
      ? task.recurrence_end_date
      : rangeEnd;

  if (effectiveStart > effectiveEnd) return [];

  const dates: string[] = [];
  let cursor = effectiveStart;
  let guard = 0;

  while (cursor <= effectiveEnd && guard < 400) {
    if (matchesRecurrenceDate(cursor, startDate, task.recurrence_end_date, task.recurrence_rule)) {
      dates.push(cursor);
    }
    cursor = addDaysISO(cursor, 1);
    guard += 1;
  }

  return dates;
}

export interface ResolvedTaskItem {
  key: string;
  task: Task;
  occurrence: TaskOccurrence | null;
  date: string | null;
  startTime: string | null;
  endTime: string | null;
  estimatedMinutes: number | null;
  actualMinutes: number | null;
  status: Task['status'];
  postponeReason: string | null;
  notes: string | null;
  isRecurringInstance: boolean;
}

/**
 * Resolve tarefas simples + instâncias recorrentes (mesclando com task_occurrences salvos no banco).
 */
export function resolveTasksForRange(
  tasks: Task[],
  occurrences: TaskOccurrence[],
  rangeStart: string,
  rangeEnd: string,
): ResolvedTaskItem[] {
  const occByTaskAndDate = new Map<string, TaskOccurrence>();
  for (const occ of occurrences) {
    if (occ.deleted_at) continue;
    occByTaskAndDate.set(`${occ.task_id}:${occ.occurrence_date}`, occ);
  }

  const result: ResolvedTaskItem[] = [];

  for (const task of tasks) {
    if (task.deleted_at) continue;

    if (!task.is_recurring) {
      if (
        !task.scheduled_date ||
        (task.scheduled_date >= rangeStart && task.scheduled_date <= rangeEnd)
      ) {
        result.push({
          key: task.id,
          task,
          occurrence: null,
          date: task.scheduled_date,
          startTime: task.start_time,
          endTime: task.end_time,
          estimatedMinutes: task.estimated_minutes,
          actualMinutes: task.actual_minutes,
          status: task.status,
          postponeReason: task.postpone_reason,
          notes: task.notes,
          isRecurringInstance: false,
        });
      }
      continue;
    }

    const dates = expandRecurrenceDates(task, rangeStart, rangeEnd);
    const seenDates = new Set<string>(dates);

    // Incluir ocorrências já persistidas na janela mesmo se tiverem sido reagendadas/exceções
    for (const occ of occurrences) {
      if (
        occ.task_id === task.id &&
        !occ.deleted_at &&
        occ.occurrence_date >= rangeStart &&
        occ.occurrence_date <= rangeEnd
      ) {
        seenDates.add(occ.occurrence_date);
      }
    }

    for (const d of Array.from(seenDates).sort()) {
      const occ = occByTaskAndDate.get(`${task.id}:${d}`) ?? null;
      result.push({
        key: occ ? occ.id : `${task.id}:${d}`,
        task,
        occurrence: occ,
        date: d,
        startTime: occ?.start_time ?? task.start_time,
        endTime: occ?.end_time ?? task.end_time,
        estimatedMinutes: occ?.estimated_minutes ?? task.estimated_minutes,
        actualMinutes: occ?.actual_minutes ?? null,
        status: occ?.status ?? 'pending',
        postponeReason: occ?.postpone_reason ?? null,
        notes: occ?.notes ?? task.notes,
        isRecurringInstance: true,
      });
    }
  }

  return result;
}
