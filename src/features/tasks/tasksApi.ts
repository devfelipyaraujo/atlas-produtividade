import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { generateUuidV7 } from '@/lib/uuid';
import { mutateCloudWithOfflineFallback } from '@/lib/syncEngine';
import { readLocalCache, saveLocalCache } from '@/lib/db';
import { diffMinutesBetweenTimes } from '@/lib/dates';
import type {
  CalendarEvent,
  CalendarEventType,
  RecurrenceRule,
  Task,
  TaskCategory,
  TaskHistoryAction,
  TaskOccurrence,
  TaskPriority,
  TaskStatus,
} from '@/types/database';
import type { ResolvedTaskItem } from '@/lib/recurrence';

export function useTaskCategories(userId?: string) {
  return useQuery({
    queryKey: ['task_categories', userId],
    enabled: Boolean(userId),
    queryFn: async () => {
      if (!userId) return [];
      try {
        const { data, error } = await supabase
          .from('task_categories')
          .select('*')
          .is('archived_at', null)
          .order('sort_order', { ascending: true });
        if (error) throw error;
        const rows = (data ?? []) as TaskCategory[];
        await saveLocalCache(userId, 'task_categories', rows);
        return rows;
      } catch (err) {
        const cached = await readLocalCache<TaskCategory[]>(userId, 'task_categories');
        if (cached) return cached;
        throw err;
      }
    },
  });
}

export function useTasks(userId?: string) {
  return useQuery({
    queryKey: ['tasks', userId],
    enabled: Boolean(userId),
    queryFn: async () => {
      if (!userId) return [];
      try {
        const { data, error } = await supabase
          .from('tasks')
          .select('*')
          .is('deleted_at', null)
          .order('scheduled_date', { ascending: true, nullsFirst: false })
          .order('start_time', { ascending: true, nullsFirst: false });
        if (error) throw error;
        const rows = (data ?? []) as Task[];
        await saveLocalCache(userId, 'tasks', rows);
        return rows;
      } catch (err) {
        const cached = await readLocalCache<Task[]>(userId, 'tasks');
        if (cached) return cached;
        throw err;
      }
    },
  });
}

export function useTaskOccurrences(userId?: string, rangeStart?: string, rangeEnd?: string) {
  return useQuery({
    queryKey: ['task_occurrences', userId, rangeStart, rangeEnd],
    enabled: Boolean(userId),
    queryFn: async () => {
      if (!userId) return [];
      try {
        let query = supabase
          .from('task_occurrences')
          .select('*')
          .is('deleted_at', null);
        if (rangeStart) query = query.gte('occurrence_date', rangeStart);
        if (rangeEnd) query = query.lte('occurrence_date', rangeEnd);
        const { data, error } = await query.order('occurrence_date', { ascending: true });
        if (error) throw error;
        const rows = (data ?? []) as TaskOccurrence[];
        await saveLocalCache(userId, `task_occurrences:${rangeStart ?? 'all'}:${rangeEnd ?? 'all'}`, rows);
        return rows;
      } catch (err) {
        const cached = await readLocalCache<TaskOccurrence[]>(
          userId,
          `task_occurrences:${rangeStart ?? 'all'}:${rangeEnd ?? 'all'}`,
        );
        if (cached) return cached;
        throw err;
      }
    },
  });
}

export function useCalendarEvents(userId?: string, rangeStart?: string, rangeEnd?: string) {
  return useQuery({
    queryKey: ['calendar_events', userId, rangeStart, rangeEnd],
    enabled: Boolean(userId),
    queryFn: async () => {
      if (!userId) return [];
      try {
        let query = supabase
          .from('calendar_events')
          .select('*')
          .is('deleted_at', null);
        if (rangeStart) query = query.gte('event_date', rangeStart);
        if (rangeEnd) query = query.lte('event_date', rangeEnd);
        const { data, error } = await query
          .order('event_date', { ascending: true })
          .order('start_time', { ascending: true });
        if (error) throw error;
        const rows = (data ?? []) as CalendarEvent[];
        await saveLocalCache(userId, `calendar_events:${rangeStart ?? 'all'}:${rangeEnd ?? 'all'}`, rows);
        return rows;
      } catch (err) {
        const cached = await readLocalCache<CalendarEvent[]>(
          userId,
          `calendar_events:${rangeStart ?? 'all'}:${rangeEnd ?? 'all'}`,
        );
        if (cached) return cached;
        throw err;
      }
    },
  });
}

async function logTaskHistory(params: {
  userId: string;
  taskId: string;
  occurrenceId?: string | null;
  taskTitle: string;
  action: TaskHistoryAction;
  previousStatus?: string | null;
  newStatus?: string | null;
  reason?: string | null;
  snapshot?: Record<string, unknown>;
}) {
  const id = generateUuidV7();
  await mutateCloudWithOfflineFallback({
    table: 'task_history',
    operation: 'upsert',
    recordId: id,
    payload: {
      id,
      user_id: params.userId,
      task_id: params.taskId,
      occurrence_id: params.occurrenceId ?? null,
      task_title: params.taskTitle,
      action: params.action,
      previous_status: params.previousStatus ?? null,
      new_status: params.newStatus ?? null,
      reason: params.reason ?? null,
      snapshot: params.snapshot ?? {},
    },
  });
}

function buildRemindAtIso(dateIso: string, startTime: string, minutesBefore: number): string | null {
  const [y, m, d] = dateIso.split('-').map(Number);
  const [hh, mm] = startTime.split(':').map(Number);
  if (!y || !m || !d || Number.isNaN(hh) || Number.isNaN(mm)) return null;
  // Horário em America/Sao_Paulo (UTC-3)
  const dt = new Date(`${dateIso}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00-03:00`);
  if (Number.isNaN(dt.getTime())) return null;
  dt.setMinutes(dt.getMinutes() - minutesBefore);
  return dt.toISOString();
}

export interface TaskFormInput {
  id?: string;
  title: string;
  description?: string | null;
  notes?: string | null;
  category_id?: string | null;
  scheduled_date?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  estimated_minutes?: number | null;
  actual_minutes?: number | null;
  priority: TaskPriority;
  status: TaskStatus;
  postpone_reason?: string | null;
  is_recurring: boolean;
  recurrence_rule?: RecurrenceRule | null;
  recurrence_start_date?: string | null;
  recurrence_end_date?: string | null;
  reminder_minutes_before?: number | null;
}

export async function saveTask(userId: string, input: TaskFormInput, existingTask?: Task | null) {
  const id = existingTask?.id ?? input.id ?? generateUuidV7();
  const autoEstimated =
    input.estimated_minutes ?? diffMinutesBetweenTimes(input.start_time, input.end_time) ?? null;

  const payload: Record<string, unknown> = {
    id,
    user_id: userId,
    category_id: input.category_id || null,
    title: input.title.trim(),
    description: input.description?.trim() || null,
    notes: input.notes?.trim() || null,
    scheduled_date: input.scheduled_date || null,
    start_time: input.start_time || null,
    end_time: input.end_time || null,
    estimated_minutes: autoEstimated,
    actual_minutes: input.actual_minutes ?? existingTask?.actual_minutes ?? null,
    priority: input.priority,
    status: input.status,
    completed_at:
      input.status === 'completed'
        ? existingTask?.completed_at ?? new Date().toISOString()
        : null,
    postpone_reason: input.postpone_reason?.trim() || null,
    is_recurring: input.is_recurring,
    recurrence_rule: input.is_recurring ? input.recurrence_rule ?? null : null,
    recurrence_start_date: input.is_recurring
      ? input.recurrence_start_date || input.scheduled_date || null
      : null,
    recurrence_end_date: input.is_recurring ? input.recurrence_end_date || null : null,
    reminder_minutes_before:
      input.reminder_minutes_before !== undefined ? input.reminder_minutes_before : null,
    version: (existingTask?.version ?? 0) + 1,
  };

  const res = await mutateCloudWithOfflineFallback({
    table: 'tasks',
    operation: 'upsert',
    recordId: id,
    payload,
  });
  if (res.error) throw res.error;

  await logTaskHistory({
    userId,
    taskId: id,
    taskTitle: input.title.trim(),
    action: existingTask ? 'updated' : 'created',
    previousStatus: existingTask?.status ?? null,
    newStatus: input.status,
    snapshot: payload,
  });

  // Criar lembrete agendado caso configurado
  if (
    input.reminder_minutes_before !== null &&
    input.reminder_minutes_before !== undefined &&
    input.scheduled_date &&
    input.start_time
  ) {
    const remindAt = buildRemindAtIso(
      input.scheduled_date,
      input.start_time,
      input.reminder_minutes_before,
    );
    if (remindAt) {
      const remId = generateUuidV7();
      await mutateCloudWithOfflineFallback({
        table: 'task_reminders',
        operation: 'upsert',
        recordId: remId,
        payload: {
          id: remId,
          user_id: userId,
          task_id: id,
          remind_at: remindAt,
          minutes_before: input.reminder_minutes_before,
          channels: ['in_app', 'browser'],
        },
      });
    }
  }

  return id;
}

export async function updateResolvedItemStatus(params: {
  userId: string;
  item: ResolvedTaskItem;
  newStatus: TaskStatus;
  actualMinutes?: number | null;
  reason?: string | null;
}) {
  const { userId, item, newStatus, actualMinutes, reason } = params;
  const action: TaskHistoryAction =
    newStatus === 'completed'
      ? 'completed'
      : newStatus === 'postponed'
        ? 'postponed'
        : newStatus === 'cancelled'
          ? 'cancelled'
          : 'updated';

  if (item.isRecurringInstance && item.date) {
    const occId = item.occurrence?.id ?? generateUuidV7();
    const payload = {
      id: occId,
      user_id: userId,
      task_id: item.task.id,
      occurrence_date: item.date,
      start_time: item.startTime,
      end_time: item.endTime,
      estimated_minutes: item.estimatedMinutes,
      actual_minutes:
        actualMinutes !== undefined
          ? actualMinutes
          : newStatus === 'completed'
            ? item.actualMinutes ?? item.estimatedMinutes ?? 0
            : item.actualMinutes,
      status: newStatus,
      is_exception: item.occurrence?.is_exception ?? false,
      postpone_reason: reason?.trim() || item.postponeReason || null,
      notes: item.notes,
      completed_at: newStatus === 'completed' ? new Date().toISOString() : null,
    };

    const res = await mutateCloudWithOfflineFallback({
      table: 'task_occurrences',
      operation: 'upsert',
      recordId: occId,
      payload,
      onConflict: 'task_id,occurrence_date',
    });
    if (res.error) throw res.error;

    await logTaskHistory({
      userId,
      taskId: item.task.id,
      occurrenceId: occId,
      taskTitle: item.task.title,
      action,
      previousStatus: item.status,
      newStatus,
      reason,
      snapshot: payload,
    });
    return;
  }

  const updatePayload: Record<string, unknown> = {
    status: newStatus,
    completed_at: newStatus === 'completed' ? new Date().toISOString() : null,
    actual_minutes:
      actualMinutes !== undefined
        ? actualMinutes
        : newStatus === 'completed'
          ? item.actualMinutes ?? item.estimatedMinutes ?? 0
          : item.actualMinutes,
    postpone_reason: reason !== undefined ? reason?.trim() || null : item.postponeReason,
    version: item.task.version + 1,
  };

  const res = await mutateCloudWithOfflineFallback({
    table: 'tasks',
    operation: 'update',
    recordId: item.task.id,
    payload: updatePayload,
  });
  if (res.error) throw res.error;

  await logTaskHistory({
    userId,
    taskId: item.task.id,
    taskTitle: item.task.title,
    action,
    previousStatus: item.status,
    newStatus,
    reason,
    snapshot: { ...item.task, ...updatePayload },
  });
}

export async function rescheduleResolvedItem(params: {
  userId: string;
  item: ResolvedTaskItem;
  newDate: string;
  newStartTime?: string | null;
  newEndTime?: string | null;
  reason?: string | null;
}) {
  const { userId, item, newDate, newStartTime, newEndTime, reason } = params;
  const nextStart = newStartTime !== undefined ? newStartTime : item.startTime;
  const nextEnd = newEndTime !== undefined ? newEndTime : item.endTime;
  const nextEstimated = diffMinutesBetweenTimes(nextStart, nextEnd) ?? item.estimatedMinutes;

  if (item.isRecurringInstance && item.date) {
    const occId = item.occurrence?.id ?? generateUuidV7();
    const payload = {
      id: occId,
      user_id: userId,
      task_id: item.task.id,
      occurrence_date: newDate,
      start_time: nextStart,
      end_time: nextEnd,
      estimated_minutes: nextEstimated,
      actual_minutes: item.actualMinutes,
      status: item.status === 'postponed' ? 'pending' : item.status,
      is_exception: true,
      postpone_reason: reason?.trim() || null,
      notes: item.notes,
    };

    const res = await mutateCloudWithOfflineFallback({
      table: 'task_occurrences',
      operation: 'upsert',
      recordId: occId,
      payload,
      onConflict: 'task_id,occurrence_date',
    });
    if (res.error) throw res.error;

    // Se mudou a data, adicionar data original como exceção na regra para não duplicar
    if (newDate !== item.date && item.task.recurrence_rule) {
      const prevExceptions = item.task.recurrence_rule.exceptionDates ?? [];
      if (!prevExceptions.includes(item.date)) {
        await mutateCloudWithOfflineFallback({
          table: 'tasks',
          operation: 'update',
          recordId: item.task.id,
          payload: {
            recurrence_rule: {
              ...item.task.recurrence_rule,
              exceptionDates: [...prevExceptions, item.date],
            },
          },
        });
      }
    }

    await logTaskHistory({
      userId,
      taskId: item.task.id,
      occurrenceId: occId,
      taskTitle: item.task.title,
      action: 'rescheduled',
      previousStatus: item.status,
      newStatus: payload.status,
      reason,
      snapshot: { from_date: item.date, to_date: newDate, start_time: nextStart, end_time: nextEnd },
    });
    return;
  }

  const updatePayload = {
    scheduled_date: newDate,
    start_time: nextStart,
    end_time: nextEnd,
    estimated_minutes: nextEstimated,
    status: item.status === 'postponed' ? 'pending' : item.status,
    postpone_reason: reason?.trim() || item.postponeReason,
    version: item.task.version + 1,
  };

  const res = await mutateCloudWithOfflineFallback({
    table: 'tasks',
    operation: 'update',
    recordId: item.task.id,
    payload: updatePayload,
  });
  if (res.error) throw res.error;

  await logTaskHistory({
    userId,
    taskId: item.task.id,
    taskTitle: item.task.title,
    action: 'rescheduled',
    previousStatus: item.status,
    newStatus: updatePayload.status,
    reason,
    snapshot: { from_date: item.date, to_date: newDate, start_time: nextStart, end_time: nextEnd },
  });
}

export async function softDeleteTask(userId: string, task: Task) {
  const deletedAt = new Date().toISOString();
  const res = await mutateCloudWithOfflineFallback({
    table: 'tasks',
    operation: 'update',
    recordId: task.id,
    payload: { deleted_at: deletedAt, version: task.version + 1 },
  });
  if (res.error) throw res.error;

  await logTaskHistory({
    userId,
    taskId: task.id,
    taskTitle: task.title,
    action: 'deleted',
    previousStatus: task.status,
    newStatus: 'deleted',
    snapshot: task as unknown as Record<string, unknown>,
  });
}

export async function saveCalendarEvent(
  userId: string,
  input: {
    id?: string;
    title: string;
    description?: string | null;
    category_id?: string | null;
    event_type: CalendarEventType;
    event_date: string;
    start_time: string;
    end_time: string;
    status?: TaskStatus;
    actual_minutes?: number | null;
    color?: string;
  },
) {
  const id = input.id ?? generateUuidV7();
  const planned = diffMinutesBetweenTimes(input.start_time, input.end_time) ?? 60;
  const payload = {
    id,
    user_id: userId,
    category_id: input.category_id || null,
    title: input.title.trim(),
    description: input.description?.trim() || null,
    event_type: input.event_type,
    event_date: input.event_date,
    start_time: input.start_time,
    end_time: input.end_time,
    planned_minutes: planned,
    actual_minutes: input.actual_minutes ?? null,
    status: input.status ?? 'pending',
    color: input.color || (input.event_type === 'planned_free' ? '#34D399' : '#06B6D4'),
  };

  const res = await mutateCloudWithOfflineFallback({
    table: 'calendar_events',
    operation: 'upsert',
    recordId: id,
    payload,
  });
  if (res.error) throw res.error;
  return id;
}

export async function softDeleteCalendarEvent(eventId: string) {
  const res = await mutateCloudWithOfflineFallback({
    table: 'calendar_events',
    operation: 'update',
    recordId: eventId,
    payload: { deleted_at: new Date().toISOString() },
  });
  if (res.error) throw res.error;
}
