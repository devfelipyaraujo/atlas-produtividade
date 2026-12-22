import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DndContext,
  useDraggable,
  useDroppable,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  AlertTriangle,
  Coffee,
  Clock,
  CheckCircle2,
  GripVertical,
  Calendar as CalendarIcon,
} from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';
import {
  useTaskCategories,
  useTasks,
  useTaskOccurrences,
  useCalendarEvents,
  saveTask,
  rescheduleResolvedItem,
  saveCalendarEvent,
  softDeleteCalendarEvent,
  softDeleteTask,
  type TaskFormInput,
} from '@/features/tasks/tasksApi';
import { TaskFormModal } from '@/features/tasks/TaskFormModal';
import { resolveTasksForRange, type ResolvedTaskItem } from '@/lib/recurrence';
import {
  addDaysISO,
  formatDateBR,
  formatMinutesHuman,
  formatTimeShort,
  getMonthBoundsISO,
  getTodayISO,
  getWeekBoundsISO,
  listDatesBetween,
  minutesToTimeHHMM,
  MONTH_NAMES_PT,
  parseTimeToMinutes,
  WEEKDAY_NAMES_PT,
  WEEKDAY_SHORT_PT,
} from '@/lib/dates';
import { Modal, PageLoader, toast } from '@/components/ui/Primitives';
import type { CalendarEvent, CalendarEventType, StudySession, Task, TaskCategory } from '@/types/database';

type AgendaView = 'daily' | 'weekly' | 'monthly';

interface AgendaBlock {
  id: string;
  kind: 'task' | 'calendar_event' | 'study_session';
  title: string;
  date: string;
  startMin: number;
  endMin: number;
  color: string;
  categoryName: string;
  status: string;
  isPlannedFree: boolean;
  draggable: boolean;
  resolvedTask?: ResolvedTaskItem;
  calendarEvent?: CalendarEvent;
}

function detectConflicts(blocks: AgendaBlock[]): Set<string> {
  const conflictingIds = new Set<string>();
  const sorted = [...blocks].sort((a, b) => a.startMin - b.startMin);
  for (let i = 0; i < sorted.length; i += 1) {
    for (let j = i + 1; j < sorted.length; j += 1) {
      if (sorted[j].startMin < sorted[i].endMin) {
        conflictingIds.add(sorted[i].id);
        conflictingIds.add(sorted[j].id);
      } else {
        break;
      }
    }
  }
  return conflictingIds;
}

function computeFreeGaps(
  blocks: AgendaBlock[],
  dayStartHour: number,
  dayEndHour: number,
): Array<{ startMin: number; endMin: number }> {
  const dayStart = dayStartHour * 60;
  const dayEnd = dayEndHour * 60;
  const busy = blocks
    .filter((b) => b.endMin > dayStart && b.startMin < dayEnd)
    .map((b) => ({ start: Math.max(dayStart, b.startMin), end: Math.min(dayEnd, b.endMin) }))
    .sort((a, b) => a.start - b.start);

  const merged: Array<{ start: number; end: number }> = [];
  for (const seg of busy) {
    const last = merged[merged.length - 1];
    if (!last || seg.start > last.end) merged.push({ ...seg });
    else last.end = Math.max(last.end, seg.end);
  }

  const gaps: Array<{ startMin: number; endMin: number }> = [];
  let cursor = dayStart;
  for (const seg of merged) {
    if (seg.start - cursor >= 30) {
      gaps.push({ startMin: cursor, endMin: seg.start });
    }
    cursor = Math.max(cursor, seg.end);
  }
  if (dayEnd - cursor >= 30) {
    gaps.push({ startMin: cursor, endMin: dayEnd });
  }
  return gaps;
}

function DraggableAgendaBlock({
  block,
  hasConflict,
  onClick,
}: {
  block: AgendaBlock;
  hasConflict: boolean;
  onClick: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: block.id,
    disabled: !block.draggable,
    data: { block },
  });

  const style = transform
    ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`, zIndex: 45 }
    : undefined;

  return (
    <div
      ref={setNodeRef}
      style={{
        ...style,
        borderLeftWidth: 4,
        borderLeftColor: hasConflict ? 'var(--rose)' : block.color,
        backgroundColor: hasConflict ? 'var(--rose-soft)' : `${block.color}1C`,
      }}
      className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 transition-shadow ${
        isDragging ? 'shadow-xl opacity-90' : ''
      } ${hasConflict ? 'border-[var(--rose)]/60' : 'border-[var(--border)]'}`}
    >
      <div className="flex items-center gap-2 min-w-0 flex-1">
        {block.draggable && (
          <button
            type="button"
            {...listeners}
            {...attributes}
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-grab active:cursor-grabbing shrink-0"
            title="Arrastar para outro horário ou dia"
          >
            <GripVertical className="h-3.5 w-3.5" />
          </button>
        )}
        <button type="button" onClick={onClick} className="text-left min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            {block.status === 'completed' && (
              <CheckCircle2 className="h-3.5 w-3.5 text-[var(--emerald)] shrink-0" />
            )}
            {block.isPlannedFree && <Coffee className="h-3.5 w-3.5 text-[var(--emerald)] shrink-0" />}
            <span
              className={`text-xs font-semibold truncate ${
                block.status === 'completed' ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'
              }`}
            >
              {block.title}
            </span>
          </div>
          <p className="text-[10px] text-[var(--text-secondary)] font-mono-num mt-0.5">
            {minutesToTimeHHMM(block.startMin)}–{minutesToTimeHHMM(block.endMin)} • {block.categoryName}
            {hasConflict ? ' • CONFLITO' : ''}
          </p>
        </button>
      </div>
    </div>
  );
}

function HourDropSlot({
  slotId,
  hour,
  onQuickAdd,
  children,
}: {
  slotId: string;
  hour: number;
  onQuickAdd: () => void;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: slotId });
  const label = `${String(hour).padStart(2, '0')}:00`;

  return (
    <div
      ref={setNodeRef}
      className={`grid grid-cols-[56px_1fr] gap-2 min-h-[60px] border-b border-[var(--border)]/70 py-1.5 px-2 transition-colors ${
        isOver ? 'bg-[var(--accent-soft)]/50' : ''
      }`}
    >
      <div className="flex flex-col items-end pr-2 pt-1">
        <span className="font-mono-num text-[11px] font-semibold text-[var(--text-muted)]">
          {label}
        </span>
      </div>
      <div className="space-y-1.5 min-w-0 relative group">
        {children}
        <button
          type="button"
          onClick={onQuickAdd}
          className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-[10px] font-medium text-[var(--accent)] hover:underline inline-flex items-center gap-1 transition-opacity"
        >
          <Plus className="h-3 w-3" /> Agendar às {label}
        </button>
      </div>
    </div>
  );
}

export function AgendaPage() {
  const { user, profile, settings } = useAuth();
  const queryClient = useQueryClient();
  const tz = profile?.timezone || 'America/Sao_Paulo';
  const today = getTodayISO(tz);
  const dayStartHour = settings?.day_start_hour ?? 6;
  const dayEndHour = settings?.day_end_hour ?? 23;

  const [view, setView] = useState<AgendaView>('daily');
  const [anchorDate, setAnchorDate] = useState(today);

  // Modais de criação
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [prefillDate, setPrefillDate] = useState(today);
  const [prefillStart, setPrefillStart] = useState('09:00');
  const [prefillEnd, setPrefillEnd] = useState('10:00');

  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [eventTitle, setEventTitle] = useState('');
  const [eventType, setEventType] = useState<CalendarEventType>('appointment');
  const [eventDate, setEventDate] = useState(today);
  const [eventStart, setEventStart] = useState('09:00');
  const [eventEnd, setEventEnd] = useState('10:00');
  const [eventColor, setEventColor] = useState('#06B6D4');

  const rangeBounds = useMemo(() => {
    if (view === 'daily') return { start: anchorDate, end: anchorDate };
    if (view === 'weekly') return getWeekBoundsISO(anchorDate, 1);
    return getMonthBoundsISO(anchorDate);
  }, [view, anchorDate]);

  const { data: categories = [], isLoading: loadingCats } = useTaskCategories(user?.id);
  const { data: tasks = [], isLoading: loadingTasks } = useTasks(user?.id);
  const { data: occurrences = [] } = useTaskOccurrences(user?.id, rangeBounds.start, rangeBounds.end);
  const { data: events = [] } = useCalendarEvents(user?.id, rangeBounds.start, rangeBounds.end);
  const { data: studySessions = [] } = useQuery({
    queryKey: ['study_sessions', user?.id, rangeBounds.start, rangeBounds.end],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('study_sessions')
        .select('*, subjects(name, color)')
        .is('deleted_at', null)
        .neq('status', 'cancelled')
        .gte('session_date', rangeBounds.start)
        .lte('session_date', rangeBounds.end);
      if (error) throw error;
      return (data ?? []) as Array<
        StudySession & { subjects?: { name: string; color: string } | null }
      >;
    },
  });

  const categoryMap = useMemo(() => {
    const map = new Map<string, TaskCategory>();
    categories.forEach((c) => map.set(c.id, c));
    return map;
  }, [categories]);

  // Monta blocos unificados sem duplicar dados
  const blocksByDate = useMemo(() => {
    const map = new Map<string, AgendaBlock[]>();
    const push = (date: string, block: AgendaBlock) => {
      const list = map.get(date) ?? [];
      list.push(block);
      map.set(date, list);
    };

    const resolvedTasks = resolveTasksForRange(tasks, occurrences, rangeBounds.start, rangeBounds.end);
    for (const item of resolvedTasks) {
      if (!item.date || item.status === 'cancelled') continue;
      const startMin = parseTimeToMinutes(item.startTime);
      if (startMin === null) continue;
      const endMin =
        parseTimeToMinutes(item.endTime) ?? startMin + Math.max(30, item.estimatedMinutes ?? 60);
      const cat = item.task.category_id ? categoryMap.get(item.task.category_id) : undefined;
      push(item.date, {
        id: `task:${item.key}`,
        kind: 'task',
        title: item.task.title,
        date: item.date,
        startMin,
        endMin: Math.max(startMin + 15, endMin),
        color: cat?.color ?? '#38BDF8',
        categoryName: cat?.name ?? 'Tarefa',
        status: item.status,
        isPlannedFree: cat?.group_type === 'free_time',
        draggable: true,
        resolvedTask: item,
      });
    }

    for (const ev of events) {
      if (ev.status === 'cancelled') continue;
      const startMin = parseTimeToMinutes(ev.start_time) ?? 9 * 60;
      const endMin = parseTimeToMinutes(ev.end_time) ?? startMin + Math.max(30, ev.planned_minutes);
      push(ev.event_date, {
        id: `event:${ev.id}`,
        kind: 'calendar_event',
        title: ev.title,
        date: ev.event_date,
        startMin,
        endMin: Math.max(startMin + 15, endMin),
        color: ev.color,
        categoryName: ev.event_type === 'planned_free' ? 'Tempo Livre Planejado' : 'Compromisso',
        status: ev.status,
        isPlannedFree: ev.event_type === 'planned_free',
        draggable: true,
        calendarEvent: ev,
      });
    }

    for (const ss of studySessions) {
      const startDate = new Date(ss.started_at);
      const startParts = new Intl.DateTimeFormat('pt-BR', {
        timeZone: tz,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(startDate);
      const startMin = parseTimeToMinutes(startParts) ?? 8 * 60;
      const durMin = Math.max(15, Math.round((ss.net_seconds || 1800) / 60));
      push(ss.session_date, {
        id: `study:${ss.id}`,
        kind: 'study_session',
        title: `Estudo: ${ss.subjects?.name ?? 'Matéria'}`,
        date: ss.session_date,
        startMin,
        endMin: Math.min(24 * 60 - 1, startMin + durMin),
        color: ss.subjects?.color ?? '#10B981',
        categoryName: 'Estudos',
        status: ss.status === 'completed' ? 'completed' : 'in_progress',
        isPlannedFree: false,
        draggable: false,
      });
    }

    map.forEach((list) => list.sort((a, b) => a.startMin - b.startMin));
    return map;
  }, [tasks, occurrences, events, studySessions, rangeBounds, categoryMap, tz]);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  async function invalidateAll() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['tasks'] }),
      queryClient.invalidateQueries({ queryKey: ['task_occurrences'] }),
      queryClient.invalidateQueries({ queryKey: ['calendar_events'] }),
      queryClient.invalidateQueries({ queryKey: ['unified_timeline'] }),
    ]);
  }

  async function handleDragEnd(event: DragEndEvent) {
    if (!user || !event.over) return;
    const block = event.active.data.current?.block as AgendaBlock | undefined;
    if (!block) return;

    const overId = String(event.over.id); // format: `slot:YYYY-MM-DD:HH`
    const [, targetDate, targetHourStr] = overId.split(':');
    const targetHour = Number(targetHourStr);
    if (!targetDate || Number.isNaN(targetHour)) return;

    const duration = Math.max(15, block.endMin - block.startMin);
    const nextStartMin = targetHour * 60;
    const nextEndMin = Math.min(23 * 60 + 59, nextStartMin + duration);
    const nextStart = minutesToTimeHHMM(nextStartMin);
    const nextEnd = minutesToTimeHHMM(nextEndMin);

    if (block.kind === 'task' && block.resolvedTask) {
      await rescheduleResolvedItem({
        userId: user.id,
        item: block.resolvedTask,
        newDate: targetDate,
        newStartTime: nextStart,
        newEndTime: nextEnd,
        reason: 'Reagendado via arrastar e soltar na Agenda',
      });
      await invalidateAll();
      toast('Tarefa reagendada na Agenda', 'success', `${formatDateBR(targetDate)} às ${nextStart}`);
    } else if (block.kind === 'calendar_event' && block.calendarEvent) {
      const ev = block.calendarEvent;
      await saveCalendarEvent(user.id, {
        id: ev.id,
        title: ev.title,
        description: ev.description,
        category_id: ev.category_id,
        event_type: ev.event_type,
        event_date: targetDate,
        start_time: nextStart,
        end_time: nextEnd,
        status: ev.status,
        actual_minutes: ev.actual_minutes,
        color: ev.color,
      });
      await invalidateAll();
      toast('Compromisso movido', 'success', `${formatDateBR(targetDate)} às ${nextStart}`);
    }
  }

  function openQuickTask(date: string, hour: number) {
    setEditingTask(null);
    setPrefillDate(date);
    setPrefillStart(`${String(hour).padStart(2, '0')}:00`);
    setPrefillEnd(`${String(Math.min(23, hour + 1)).padStart(2, '0')}:00`);
    setTaskModalOpen(true);
  }

  function openQuickEvent(date: string, type: CalendarEventType, start = '09:00', end = '10:00') {
    setEditingEvent(null);
    setEventTitle(type === 'planned_free' ? 'Tempo Livre Planejado' : '');
    setEventType(type);
    setEventDate(date);
    setEventStart(start);
    setEventEnd(end);
    setEventColor(type === 'planned_free' ? '#34D399' : '#06B6D4');
    setEventModalOpen(true);
  }

  function handleBlockClick(block: AgendaBlock) {
    if (block.kind === 'task' && block.resolvedTask) {
      setEditingTask(block.resolvedTask.task);
      setTaskModalOpen(true);
    } else if (block.kind === 'calendar_event' && block.calendarEvent) {
      const ev = block.calendarEvent;
      setEditingEvent(ev);
      setEventTitle(ev.title);
      setEventType(ev.event_type);
      setEventDate(ev.event_date);
      setEventStart(formatTimeShort(ev.start_time));
      setEventEnd(formatTimeShort(ev.end_time));
      setEventColor(ev.color);
      setEventModalOpen(true);
    }
  }

  async function handleSaveEvent(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !eventTitle.trim()) return;
    if (eventEnd <= eventStart) {
      toast('Horário inválido', 'warning', 'O horário final deve ser maior que o inicial.');
      return;
    }
    await saveCalendarEvent(user.id, {
      id: editingEvent?.id,
      title: eventTitle.trim(),
      event_type: eventType,
      event_date: eventDate,
      start_time: eventStart,
      end_time: eventEnd,
      color: eventColor,
      status: editingEvent?.status ?? 'pending',
    });
    await invalidateAll();
    setEventModalOpen(false);
    toast(editingEvent ? 'Compromisso atualizado' : 'Adicionado à Agenda', 'success');
  }

  if (loadingCats || loadingTasks) {
    return <PageLoader />;
  }

  const hours = Array.from({ length: Math.max(1, dayEndHour - dayStartHour + 1) }, (_, i) => dayStartHour + i);
  const dailyBlocks = blocksByDate.get(anchorDate) ?? [];
  const dailyConflicts = detectConflicts(dailyBlocks);
  const dailyFreeGaps = computeFreeGaps(dailyBlocks, dayStartHour, dayEndHour);
  const rangeDates = listDatesBetween(rangeBounds.start, rangeBounds.end);

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="atlas-card p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-input)] border border-[var(--border)]">
          {(
            [
              { id: 'daily', label: 'Diária' },
              { id: 'weekly', label: 'Semanal' },
              { id: 'monthly', label: 'Mensal' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setView(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                view === tab.id
                  ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              setAnchorDate(
                addDaysISO(anchorDate, view === 'daily' ? -1 : view === 'weekly' ? -7 : -30),
              )
            }
            className="atlas-btn-secondary p-2"
            aria-label="Período anterior"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setAnchorDate(today)}
            className="atlas-btn-secondary px-3 py-1.5 text-xs"
          >
            Hoje
          </button>
          <button
            type="button"
            onClick={() =>
              setAnchorDate(
                addDaysISO(anchorDate, view === 'daily' ? 1 : view === 'weekly' ? 7 : 30),
              )
            }
            className="atlas-btn-secondary p-2"
            aria-label="Próximo período"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <input
            type="date"
            value={anchorDate}
            onChange={(e) => e.target.value && setAnchorDate(e.target.value)}
            className="atlas-input px-2.5 py-1.5 text-xs font-mono-num"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openQuickEvent(anchorDate, 'planned_free')}
            className="atlas-btn-secondary px-3 py-2 text-xs inline-flex items-center gap-1.5 text-[var(--emerald)]"
          >
            <Coffee className="h-3.5 w-3.5" />
            Bloco livre
          </button>
          <button
            type="button"
            onClick={() => openQuickEvent(anchorDate, 'appointment')}
            className="atlas-btn-secondary px-3 py-2 text-xs inline-flex items-center gap-1.5"
          >
            <CalendarIcon className="h-3.5 w-3.5 text-[var(--accent)]" />
            Compromisso
          </button>
          <button
            type="button"
            onClick={() => openQuickTask(anchorDate, 9)}
            className="atlas-btn-primary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
          >
            <Plus className="h-3.5 w-3.5" />
            Nova tarefa
          </button>
        </div>
      </div>

      {/* VISÃO DIÁRIA */}
      {view === 'daily' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 atlas-card overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between">
              <div>
                <h2 className="font-display text-sm font-bold">
                  {WEEKDAY_NAMES_PT[new Date(`${anchorDate}T12:00:00Z`).getUTCDay()]},{' '}
                  {formatDateBR(anchorDate)}
                </h2>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Arraste atividades pelo ícone lateral para reagendar o horário instantaneamente.
                </p>
              </div>
              <span className="font-mono-num text-xs text-[var(--text-secondary)]">
                {dailyBlocks.length} bloco(s)
              </span>
            </div>

            {dailyConflicts.size > 0 && (
              <div className="mx-4 mt-3 p-3 rounded-xl bg-[var(--rose-soft)] border border-[var(--rose)]/40 flex items-center gap-2 text-xs text-[var(--rose)]">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  Detectamos <strong>{dailyConflicts.size}</strong> atividade(s) com conflito de
                  horário neste dia. Arraste uma delas para outro horário.
                </span>
              </div>
            )}

            <DndContext sensors={sensors} onDragEnd={(e) => void handleDragEnd(e)}>
              <div className="divide-y divide-[var(--border)]/40">
                {hours.map((hour) => {
                  const hourBlocks = dailyBlocks.filter(
                    (b) => Math.floor(b.startMin / 60) === hour,
                  );
                  return (
                    <HourDropSlot
                      key={hour}
                      slotId={`slot:${anchorDate}:${hour}`}
                      hour={hour}
                      onQuickAdd={() => openQuickTask(anchorDate, hour)}
                    >
                      {hourBlocks.map((block) => (
                        <DraggableAgendaBlock
                          key={block.id}
                          block={block}
                          hasConflict={dailyConflicts.has(block.id)}
                          onClick={() => handleBlockClick(block)}
                        />
                      ))}
                    </HourDropSlot>
                  );
                })}
              </div>
            </DndContext>
          </div>

          {/* Painel lateral de Horários Livres e Sem Horário */}
          <div className="lg:col-span-4 space-y-4">
            <div className="atlas-card p-4">
              <div className="flex items-center gap-2 mb-3">
                <Clock className="h-4 w-4 text-[var(--emerald)]" />
                <h3 className="font-display text-sm font-bold">Janelas Livres Detectadas</h3>
              </div>
              <p className="text-[11px] text-[var(--text-muted)] mb-3">
                Intervalos de 30+ min sem compromissos entre {String(dayStartHour).padStart(2, '0')}h
                e {String(dayEndHour).padStart(2, '0')}h.
              </p>
              <div className="space-y-2">
                {dailyFreeGaps.length === 0 ? (
                  <p className="text-xs text-[var(--text-secondary)]">
                    Agenda totalmente preenchida neste intervalo.
                  </p>
                ) : (
                  dailyFreeGaps.map((gap, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-elevated)]/50"
                    >
                      <div>
                        <p className="font-mono-num text-xs font-semibold text-[var(--text-primary)]">
                          {minutesToTimeHHMM(gap.startMin)} – {minutesToTimeHHMM(gap.endMin)}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {formatMinutesHuman(gap.endMin - gap.startMin)} disponíveis
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          openQuickEvent(
                            anchorDate,
                            'planned_free',
                            minutesToTimeHHMM(gap.startMin),
                            minutesToTimeHHMM(gap.endMin),
                          )
                        }
                        className="text-[11px] font-semibold text-[var(--emerald)] hover:underline shrink-0"
                      >
                        Marcar livre
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VISÃO SEMANAL COM DRAG-AND-DROP */}
      {view === 'weekly' && (
        <DndContext sensors={sensors} onDragEnd={(e) => void handleDragEnd(e)}>
          <div className="grid grid-cols-1 md:grid-cols-7 gap-2.5">
            {rangeDates.slice(0, 7).map((dateIso) => {
              const dayBlocks = blocksByDate.get(dateIso) ?? [];
              const conflicts = detectConflicts(dayBlocks);
              const dow = new Date(`${dateIso}T12:00:00Z`).getUTCDay();
              const isToday = dateIso === today;

              return (
                <div
                  key={dateIso}
                  className={`atlas-card p-2.5 flex flex-col min-h-[420px] ${
                    isToday ? 'border-[var(--accent)]' : ''
                  }`}
                >
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-[var(--border)]">
                    <button
                      type="button"
                      onClick={() => {
                        setAnchorDate(dateIso);
                        setView('daily');
                      }}
                      className="text-left hover:text-[var(--accent)]"
                    >
                      <span className="text-[11px] font-bold uppercase text-[var(--text-muted)] block">
                        {WEEKDAY_SHORT_PT[dow]}
                      </span>
                      <span className="font-mono-num text-sm font-bold">
                        {dateIso.slice(8, 10)}/{dateIso.slice(5, 7)}
                      </span>
                    </button>
                    {conflicts.size > 0 && (
                      <span
                        className="h-5 w-5 rounded-full bg-[var(--rose-soft)] text-[var(--rose)] flex items-center justify-center"
                        title="Conflito de horário neste dia"
                      >
                        <AlertTriangle className="h-3 w-3" />
                      </span>
                    )}
                  </div>

                  <div className="space-y-1.5 flex-1">
                    {dayBlocks.length === 0 ? (
                      <p className="text-[11px] text-[var(--text-muted)] text-center py-6">
                        Sem atividades com horário
                      </p>
                    ) : (
                      dayBlocks.map((b) => (
                        <DraggableAgendaBlock
                          key={b.id}
                          block={b}
                          hasConflict={conflicts.has(b.id)}
                          onClick={() => handleBlockClick(b)}
                        />
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </DndContext>
      )}

      {/* VISÃO MENSAL */}
      {view === 'monthly' && (() => {
        const firstDow = new Date(`${rangeBounds.start}T12:00:00Z`).getUTCDay();
        const leadingBlanks = Array.from({ length: firstDow });
        return (
          <div className="atlas-card p-4">
            <h2 className="font-display text-sm font-bold mb-3">
              {MONTH_NAMES_PT[Number(anchorDate.slice(5, 7)) - 1]} de {anchorDate.slice(0, 4)}
            </h2>
            <div className="grid grid-cols-7 gap-1 mb-2 text-center text-[11px] font-bold text-[var(--text-muted)]">
              {WEEKDAY_SHORT_PT.map((d) => (
                <div key={d}>{d}</div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {leadingBlanks.map((_, i) => (
                <div key={`b-${i}`} className="min-h-[86px] rounded-xl bg-[var(--bg-input)]/40" />
              ))}
              {rangeDates.map((dateIso) => {
                const dayBlocks = blocksByDate.get(dateIso) ?? [];
                const conflicts = detectConflicts(dayBlocks);
                const isToday = dateIso === today;
                return (
                  <button
                    key={dateIso}
                    type="button"
                    onClick={() => {
                      setAnchorDate(dateIso);
                      setView('daily');
                    }}
                    className={`min-h-[86px] p-1.5 rounded-xl border text-left flex flex-col hover:border-[var(--accent)] transition-colors ${
                      isToday
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]/30'
                        : 'border-[var(--border)] bg-[var(--bg-elevated)]/40'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className="font-mono-num text-[11px] font-bold">
                        {dateIso.slice(8, 10)}
                      </span>
                      {conflicts.size > 0 && (
                        <AlertTriangle className="h-3 w-3 text-[var(--rose)]" />
                      )}
                    </div>
                    <div className="mt-1 space-y-0.5 w-full overflow-hidden">
                      {dayBlocks.slice(0, 3).map((b) => (
                        <div
                          key={b.id}
                          className="truncate text-[10px] px-1.5 py-0.5 rounded font-medium"
                          style={{ backgroundColor: `${b.color}25`, color: b.color }}
                        >
                          {minutesToTimeHHMM(b.startMin)} {b.title}
                        </div>
                      ))}
                      {dayBlocks.length > 3 && (
                        <p className="text-[10px] text-[var(--text-muted)] px-1">
                          +{dayBlocks.length - 3}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* Modal de Tarefa */}
      <TaskFormModal
        open={taskModalOpen}
        onClose={() => setTaskModalOpen(false)}
        categories={categories}
        initialTask={editingTask}
        defaultDate={prefillDate}
        defaultStartTime={prefillStart}
        defaultEndTime={prefillEnd}
        onSubmit={async (input: TaskFormInput) => {
          if (!user) return;
          await saveTask(user.id, input, editingTask);
          await invalidateAll();
          toast(editingTask ? 'Tarefa atualizada' : 'Tarefa agendada', 'success');
        }}
        onDelete={async (task) => {
          if (!user) return;
          await softDeleteTask(user.id, task);
          await invalidateAll();
          toast('Tarefa arquivada preservando histórico', 'info');
        }}
      />

      {/* Modal de Compromisso / Bloco Livre Planejado */}
      <Modal
        open={eventModalOpen}
        onClose={() => setEventModalOpen(false)}
        title={
          editingEvent
            ? 'Editar Compromisso / Bloco'
            : eventType === 'planned_free'
              ? 'Registrar Horário Livre Planejado'
              : 'Novo Compromisso na Agenda'
        }
        subtitle="Diferencia horários livres planejados de períodos não registrados no Meu Tempo."
      >
        <form onSubmit={handleSaveEvent} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Tipo
            </label>
            <select
              value={eventType}
              onChange={(e) => {
                const next = e.target.value as CalendarEventType;
                setEventType(next);
                setEventColor(next === 'planned_free' ? '#34D399' : '#06B6D4');
              }}
              className="atlas-input w-full px-3 py-2 text-sm"
            >
              <option value="appointment">Compromisso</option>
              <option value="planned_free">Horário Livre Planejado (descanso / lazer)</option>
              <option value="reminder">Lembrete pontual</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Título *
            </label>
            <input
              type="text"
              value={eventTitle}
              onChange={(e) => setEventTitle(e.target.value)}
              placeholder="Ex.: Consulta médica, Almoço, Descanso planejado..."
              required
              className="atlas-input w-full px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Data
              </label>
              <input
                type="date"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                required
                className="atlas-input w-full px-2.5 py-2 text-xs font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Início
              </label>
              <input
                type="time"
                value={eventStart}
                onChange={(e) => setEventStart(e.target.value)}
                required
                className="atlas-input w-full px-2.5 py-2 text-xs font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Fim
              </label>
              <input
                type="time"
                value={eventEnd}
                onChange={(e) => setEventEnd(e.target.value)}
                required
                className="atlas-input w-full px-2.5 py-2 text-xs font-mono-num"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-[var(--border)]">
            <div>
              {editingEvent && (
                <button
                  type="button"
                  onClick={async () => {
                    await softDeleteCalendarEvent(editingEvent.id);
                    await invalidateAll();
                    setEventModalOpen(false);
                    toast('Item removido da Agenda', 'info');
                  }}
                  className="text-xs font-semibold text-[var(--rose)] hover:underline"
                >
                  Remover da agenda
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setEventModalOpen(false)}
                className="atlas-btn-secondary px-4 py-2 text-xs"
              >
                Cancelar
              </button>
              <button type="submit" className="atlas-btn-primary px-4 py-2 text-xs">
                Salvar
              </button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
}
