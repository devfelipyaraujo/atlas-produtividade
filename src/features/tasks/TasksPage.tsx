import React, { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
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
  Plus,
  Search,
  List,
  Columns3,
  CalendarDays,
  CalendarRange,
  Calendar as CalendarIcon,
  CheckCircle2,
  Circle,
  Clock,
  AlertTriangle,
  Repeat,
  CalendarClock,
  Edit3,
  Filter,
} from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import {
  useTaskCategories,
  useTasks,
  useTaskOccurrences,
  saveTask,
  updateResolvedItemStatus,
  rescheduleResolvedItem,
  softDeleteTask,
  type TaskFormInput,
} from './tasksApi';
import { resolveTasksForRange, type ResolvedTaskItem } from '@/lib/recurrence';
import {
  addDaysISO,
  formatDateBR,
  formatMinutesHuman,
  formatTimeShort,
  getMonthBoundsISO,
  getTodayISO,
  getWeekBoundsISO,
  isItemOverdue,
  listDatesBetween,
  MONTH_NAMES_PT,
  WEEKDAY_SHORT_PT,
} from '@/lib/dates';
import { EmptyState, PageLoader, toast } from '@/components/ui/Primitives';
import { TaskFormModal, PRIORITY_META, STATUS_META } from './TaskFormModal';
import { RescheduleModal } from './RescheduleModal';
import type { Task, TaskCategory, TaskPriority, TaskStatus } from '@/types/database';

type ViewMode = 'list' | 'kanban' | 'daily' | 'weekly' | 'monthly';

function KanbanCard({
  item,
  category,
  overdue,
  onEdit,
  onReschedule,
  onToggleDone,
}: {
  item: ResolvedTaskItem;
  category?: TaskCategory;
  overdue: boolean;
  onEdit: () => void;
  onReschedule: () => void;
  onToggleDone: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: item.key,
    data: { item },
  });

  const style = transform
    ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`, zIndex: 40 }
    : undefined;

  const prio = PRIORITY_META[item.task.priority];

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...listeners}
      {...attributes}
      className={`p-3 rounded-xl border bg-[var(--bg-card)] cursor-grab active:cursor-grabbing transition-shadow ${
        isDragging ? 'shadow-xl opacity-90 border-[var(--accent)]' : 'border-[var(--border)]'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onToggleDone}
            className="mt-0.5 text-[var(--text-muted)] hover:text-[var(--emerald)] shrink-0"
          >
            {item.status === 'completed' ? (
              <CheckCircle2 className="h-4 w-4 text-[var(--emerald)]" />
            ) : (
              <Circle className="h-4 w-4" />
            )}
          </button>
          <p
            className={`text-xs font-semibold leading-snug ${
              item.status === 'completed'
                ? 'line-through text-[var(--text-muted)]'
                : 'text-[var(--text-primary)]'
            }`}
          >
            {item.task.title}
          </p>
        </div>
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onEdit}
          className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-0.5 shrink-0"
          title="Editar"
        >
          <Edit3 className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
        {category && (
          <span
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold"
            style={{ backgroundColor: `${category.color}20`, color: category.color }}
          >
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: category.color }} />
            {category.name}
          </span>
        )}
        <span
          className="px-2 py-0.5 rounded-md text-[10px] font-semibold"
          style={{ backgroundColor: prio.bg, color: prio.color }}
        >
          {prio.label}
        </span>
        {overdue && (
          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[var(--rose-soft)] text-[var(--rose)]">
            Atrasada
          </span>
        )}
        {item.isRecurringInstance && (
          <Repeat className="h-3 w-3 text-[var(--text-muted)]" />
        )}
      </div>

      <div className="flex items-center justify-between gap-2 mt-2.5 pt-2 border-t border-[var(--border)] text-[11px] text-[var(--text-muted)] font-mono-num">
        <span>
          {item.date ? formatDateBR(item.date) : 'Sem data'}
          {item.startTime ? ` • ${formatTimeShort(item.startTime)}` : ''}
        </span>
        {item.status !== 'completed' && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onReschedule}
            className="text-[var(--accent)] hover:underline font-sans font-medium"
          >
            Reagendar
          </button>
        )}
      </div>
    </div>
  );
}

function KanbanColumn({
  status,
  title,
  count,
  children,
}: {
  status: TaskStatus;
  title: string;
  count: number;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const meta = STATUS_META[status];

  return (
    <div
      ref={setNodeRef}
      className={`rounded-2xl border p-3 flex flex-col min-h-[380px] transition-colors ${
        isOver
          ? 'border-[var(--accent)] bg-[var(--accent-soft)]/40'
          : 'border-[var(--border)] bg-[var(--bg-surface)]'
      }`}
    >
      <div className="flex items-center justify-between mb-3 px-1">
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: meta.color }} />
          <h3 className="font-display text-xs font-bold uppercase tracking-wide text-[var(--text-primary)]">
            {title}
          </h3>
        </div>
        <span className="font-mono-num text-xs font-bold px-2 py-0.5 rounded-full bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
          {count}
        </span>
      </div>
      <div className="space-y-2.5 flex-1">{children}</div>
    </div>
  );
}

export function TasksPage() {
  const { user, profile } = useAuth();
  const queryClient = useQueryClient();
  const tz = profile?.timezone || 'America/Sao_Paulo';
  const today = getTodayISO(tz);

  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [anchorDate, setAnchorDate] = useState(today);
  const [search, setSearch] = useState('');
  const [filterCategory, setFilterCategory] = useState('all');
  const [filterPriority, setFilterPriority] = useState<'all' | TaskPriority>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'overdue' | TaskStatus>('all');
  const [filterPeriod, setFilterPeriod] = useState<'today' | 'week' | 'month' | 'all'>('week');

  const [formOpen, setFormOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<ResolvedTaskItem | null>(null);

  const rangeBounds = useMemo(() => {
    if (viewMode === 'daily') return { start: anchorDate, end: anchorDate };
    if (viewMode === 'weekly') return getWeekBoundsISO(anchorDate, 1);
    if (viewMode === 'monthly') return getMonthBoundsISO(anchorDate);
    if (filterPeriod === 'today') return { start: today, end: today };
    if (filterPeriod === 'week') return getWeekBoundsISO(today, 1);
    if (filterPeriod === 'month') return getMonthBoundsISO(today);
    return { start: addDaysISO(today, -30), end: addDaysISO(today, 60) };
  }, [viewMode, anchorDate, filterPeriod, today]);

  const { data: categories = [], isLoading: loadingCats } = useTaskCategories(user?.id);
  const { data: tasks = [], isLoading: loadingTasks } = useTasks(user?.id);
  const { data: occurrences = [], isLoading: loadingOcc } = useTaskOccurrences(
    user?.id,
    addDaysISO(rangeBounds.start, -15),
    addDaysISO(rangeBounds.end, 15),
  );

  const categoryMap = useMemo(() => {
    const map = new Map<string, TaskCategory>();
    categories.forEach((c) => map.set(c.id, c));
    return map;
  }, [categories]);

  const resolvedItems = useMemo(() => {
    const base = resolveTasksForRange(tasks, occurrences, rangeBounds.start, rangeBounds.end);
    // Incluir tarefas atrasadas de dias anteriores quando em Lista ou Kanban
    if (viewMode === 'list' || viewMode === 'kanban') {
      const seenKeys = new Set(base.map((i) => i.key));
      for (const t of tasks) {
        if (
          !t.deleted_at &&
          !t.is_recurring &&
          t.scheduled_date &&
          t.scheduled_date < rangeBounds.start &&
          isItemOverdue(t.status, t.scheduled_date, t.end_time, tz) &&
          !seenKeys.has(t.id)
        ) {
          base.push({
            key: t.id,
            task: t,
            occurrence: null,
            date: t.scheduled_date,
            startTime: t.start_time,
            endTime: t.end_time,
            estimatedMinutes: t.estimated_minutes,
            actualMinutes: t.actual_minutes,
            status: t.status,
            postponeReason: t.postpone_reason,
            notes: t.notes,
            isRecurringInstance: false,
          });
        }
      }
    }
    return base.sort((a, b) => {
      const da = a.date ?? '9999-99-99';
      const db = b.date ?? '9999-99-99';
      if (da !== db) return da.localeCompare(db);
      return (a.startTime ?? '99:99').localeCompare(b.startTime ?? '99:99');
    });
  }, [tasks, occurrences, rangeBounds, viewMode, tz]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return resolvedItems.filter((item) => {
      if (q) {
        const match =
          item.task.title.toLowerCase().includes(q) ||
          (item.task.description ?? '').toLowerCase().includes(q);
        if (!match) return false;
      }
      if (filterCategory !== 'all' && item.task.category_id !== filterCategory) return false;
      if (filterPriority !== 'all' && item.task.priority !== filterPriority) return false;
      if (filterStatus === 'overdue') {
        if (!isItemOverdue(item.status, item.date, item.endTime, tz)) return false;
      } else if (filterStatus !== 'all' && item.status !== filterStatus) {
        return false;
      }
      return true;
    });
  }, [resolvedItems, search, filterCategory, filterPriority, filterStatus, tz]);

  const summary = useMemo(() => {
    let completed = 0;
    let pending = 0;
    let overdue = 0;
    for (const item of filteredItems) {
      if (item.status === 'completed') completed += 1;
      else if (item.status !== 'cancelled') pending += 1;
      if (isItemOverdue(item.status, item.date, item.endTime, tz)) overdue += 1;
    }
    return { total: filteredItems.length, completed, pending, overdue };
  }, [filteredItems, tz]);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  async function invalidateTaskQueries() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['tasks'] }),
      queryClient.invalidateQueries({ queryKey: ['task_occurrences'] }),
      queryClient.invalidateQueries({ queryKey: ['task_history'] }),
      queryClient.invalidateQueries({ queryKey: ['unified_timeline'] }),
    ]);
  }

  async function handleSaveTask(input: TaskFormInput) {
    if (!user) return;
    await saveTask(user.id, input, editingTask);
    await invalidateTaskQueries();
    toast(editingTask ? 'Tarefa atualizada' : 'Tarefa criada', 'success');
  }

  async function handleDeleteTask(task: Task) {
    if (!user) return;
    await softDeleteTask(user.id, task);
    await invalidateTaskQueries();
    toast('Tarefa removida', 'info', 'O registro foi arquivado preservando seu histórico.');
  }

  async function handleToggleComplete(item: ResolvedTaskItem) {
    if (!user) return;
    const nextStatus: TaskStatus = item.status === 'completed' ? 'pending' : 'completed';
    await updateResolvedItemStatus({ userId: user.id, item, newStatus: nextStatus });
    await invalidateTaskQueries();
    toast(nextStatus === 'completed' ? 'Tarefa concluída!' : 'Tarefa reaberta', 'success');
  }

  async function handleKanbanDragEnd(event: DragEndEvent) {
    if (!user || !event.over) return;
    const targetStatus = event.over.id as TaskStatus;
    const item = event.active.data.current?.item as ResolvedTaskItem | undefined;
    if (!item || item.status === targetStatus) return;

    await updateResolvedItemStatus({ userId: user.id, item, newStatus: targetStatus });
    await invalidateTaskQueries();
    toast(`Status alterado para ${STATUS_META[targetStatus].label}`, 'success');
  }

  if (loadingCats || loadingTasks || loadingOcc) {
    return <PageLoader />;
  }

  const weekDates = listDatesBetween(rangeBounds.start, rangeBounds.end);

  return (
    <div className="space-y-5">
      {/* Cabeçalho e KPIs rápidos */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="px-3 py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border)] font-medium">
            Total: <strong className="font-mono-num">{summary.total}</strong>
          </span>
          <span className="px-3 py-1.5 rounded-xl bg-[var(--emerald-soft)] text-[var(--emerald)] font-semibold">
            Concluídas: <strong className="font-mono-num">{summary.completed}</strong>
          </span>
          <span className="px-3 py-1.5 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] font-semibold">
            Pendentes: <strong className="font-mono-num">{summary.pending}</strong>
          </span>
          {summary.overdue > 0 && (
            <button
              type="button"
              onClick={() => setFilterStatus(filterStatus === 'overdue' ? 'all' : 'overdue')}
              className="px-3 py-1.5 rounded-xl bg-[var(--rose-soft)] text-[var(--rose)] font-semibold inline-flex items-center gap-1.5"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              Atrasadas: <strong className="font-mono-num">{summary.overdue}</strong>
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            setEditingTask(null);
            setFormOpen(true);
          }}
          className="atlas-btn-primary px-4 py-2.5 text-xs inline-flex items-center justify-center gap-2 shrink-0"
        >
          <Plus className="h-4 w-4" />
          Nova tarefa
        </button>
      </div>

      {/* Barra de visualizações + filtros */}
      <div className="atlas-card p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Seletor das 5 visualizações */}
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[var(--bg-input)] border border-[var(--border)]">
            {(
              [
                { id: 'list', label: 'Lista', icon: <List className="h-3.5 w-3.5" /> },
                { id: 'kanban', label: 'Kanban', icon: <Columns3 className="h-3.5 w-3.5" /> },
                { id: 'daily', label: 'Diária', icon: <CalendarDays className="h-3.5 w-3.5" /> },
                { id: 'weekly', label: 'Semanal', icon: <CalendarRange className="h-3.5 w-3.5" /> },
                { id: 'monthly', label: 'Mensal', icon: <CalendarIcon className="h-3.5 w-3.5" /> },
              ] as const
            ).map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setViewMode(v.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  viewMode === v.id
                    ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {v.icon}
                {v.label}
              </button>
            ))}
          </div>

          {/* Navegação de período */}
          {(viewMode === 'list' || viewMode === 'kanban') ? (
            <div className="flex items-center gap-1 text-xs">
              {(
                [
                  { id: 'today', label: 'Hoje' },
                  { id: 'week', label: 'Esta semana' },
                  { id: 'month', label: 'Este mês' },
                  { id: 'all', label: 'Todos' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setFilterPeriod(p.id)}
                  className={`px-2.5 py-1.5 rounded-lg font-medium border ${
                    filterPeriod === p.id
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border)] text-[var(--text-secondary)]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() =>
                  setAnchorDate(
                    addDaysISO(
                      anchorDate,
                      viewMode === 'daily' ? -1 : viewMode === 'weekly' ? -7 : -30,
                    ),
                  )
                }
                className="atlas-btn-secondary px-2.5 py-1.5"
              >
                Anterior
              </button>
              <button
                type="button"
                onClick={() => setAnchorDate(today)}
                className="atlas-btn-secondary px-2.5 py-1.5"
              >
                Hoje
              </button>
              <button
                type="button"
                onClick={() =>
                  setAnchorDate(
                    addDaysISO(
                      anchorDate,
                      viewMode === 'daily' ? 1 : viewMode === 'weekly' ? 7 : 30,
                    ),
                  )
                }
                className="atlas-btn-secondary px-2.5 py-1.5"
              >
                Próximo
              </button>
              <span className="font-mono-num font-semibold text-[var(--text-primary)] ml-1">
                {viewMode === 'monthly'
                  ? `${MONTH_NAMES_PT[Number(anchorDate.slice(5, 7)) - 1]} ${anchorDate.slice(0, 4)}`
                  : `${formatDateBR(rangeBounds.start)} — ${formatDateBR(rangeBounds.end)}`}
              </span>
            </div>
          )}
        </div>

        {/* Filtros combinados */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2 border-t border-[var(--border)]">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar tarefa..."
              className="atlas-input w-full pl-9 pr-3 py-1.5 text-xs"
            />
          </div>

          <select
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            className="atlas-input px-3 py-1.5 text-xs"
          >
            <option value="all">Todas as categorias</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={filterPriority}
            onChange={(e) => setFilterPriority(e.target.value as 'all' | TaskPriority)}
            className="atlas-input px-3 py-1.5 text-xs"
          >
            <option value="all">Todas as prioridades</option>
            {Object.entries(PRIORITY_META).map(([k, v]) => (
              <option key={k} value={k}>
                Prioridade: {v.label}
              </option>
            ))}
          </select>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value as 'all' | 'overdue' | TaskStatus)}
            className="atlas-input px-3 py-1.5 text-xs"
          >
            <option value="all">Todos os status</option>
            <option value="overdue">Somente atrasadas</option>
            {Object.entries(STATUS_META).map(([k, v]) => (
              <option key={k} value={k}>
                Status: {v.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* VISUALIZAÇÃO 1: LISTA */}
      {viewMode === 'list' && (
        filteredItems.length === 0 ? (
          <EmptyState
            icon={<Filter className="h-6 w-6" />}
            title="Nenhuma tarefa encontrada neste filtro"
            description="Cadastre uma nova tarefa ou ajuste os filtros de período, categoria, prioridade e status."
            action={
              <button
                type="button"
                onClick={() => {
                  setEditingTask(null);
                  setFormOpen(true);
                }}
                className="atlas-btn-primary px-4 py-2 text-xs inline-flex items-center gap-1.5"
              >
                <Plus className="h-4 w-4" />
                Criar primeira tarefa
              </button>
            }
          />
        ) : (
          <div className="space-y-2">
            {filteredItems.map((item) => {
              const cat = item.task.category_id ? categoryMap.get(item.task.category_id) : undefined;
              const prio = PRIORITY_META[item.task.priority];
              const st = STATUS_META[item.status];
              const overdue = isItemOverdue(item.status, item.date, item.endTime, tz);

              return (
                <div
                  key={item.key}
                  className={`atlas-card p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                    overdue ? 'border-[var(--rose)]/50' : ''
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => void handleToggleComplete(item)}
                      className="mt-0.5 text-[var(--text-muted)] hover:text-[var(--emerald)] shrink-0"
                      aria-label="Alternar conclusão"
                    >
                      {item.status === 'completed' ? (
                        <CheckCircle2 className="h-5 w-5 text-[var(--emerald)]" />
                      ) : (
                        <Circle className="h-5 w-5" />
                      )}
                    </button>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p
                          className={`text-sm font-semibold ${
                            item.status === 'completed'
                              ? 'line-through text-[var(--text-muted)]'
                              : 'text-[var(--text-primary)]'
                          }`}
                        >
                          {item.task.title}
                        </p>
                        {item.isRecurringInstance && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] text-[10px] text-[var(--text-secondary)]">
                            <Repeat className="h-3 w-3" />
                            Recorrente
                          </span>
                        )}
                        {overdue && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--rose-soft)] text-[var(--rose)] text-[10px] font-bold">
                            <AlertTriangle className="h-3 w-3" />
                            Atrasada
                          </span>
                        )}
                      </div>

                      {item.task.description && (
                        <p className="text-xs text-[var(--text-secondary)] mt-0.5 line-clamp-1">
                          {item.task.description}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 mt-2 text-[11px]">
                        {cat && (
                          <span
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md font-semibold"
                            style={{ backgroundColor: `${cat.color}1F`, color: cat.color }}
                          >
                            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: cat.color }} />
                            {cat.name}
                          </span>
                        )}
                        <span
                          className="px-2 py-0.5 rounded-md font-semibold"
                          style={{ backgroundColor: prio.bg, color: prio.color }}
                        >
                          {prio.label}
                        </span>
                        <span
                          className="px-2 py-0.5 rounded-md font-semibold"
                          style={{ backgroundColor: st.bg, color: st.color }}
                        >
                          {st.label}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[var(--text-muted)] font-mono-num">
                          <Clock className="h-3 w-3" />
                          {item.date ? formatDateBR(item.date) : 'Sem data'}
                          {item.startTime
                            ? ` • ${formatTimeShort(item.startTime)}${
                                item.endTime ? `–${formatTimeShort(item.endTime)}` : ''
                              }`
                            : ''}
                          {item.estimatedMinutes ? ` (${formatMinutesHuman(item.estimatedMinutes)})` : ''}
                        </span>
                      </div>

                      {item.postponeReason && (
                        <p className="text-[11px] text-[var(--amber)] mt-1">
                          Motivo registrado: {item.postponeReason}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                    {item.status !== 'completed' && item.status !== 'cancelled' && (
                      <button
                        type="button"
                        onClick={() => setRescheduleTarget(item)}
                        className="atlas-btn-secondary px-2.5 py-1.5 text-xs inline-flex items-center gap-1.5"
                      >
                        <CalendarClock className="h-3.5 w-3.5 text-[var(--amber)]" />
                        Reagendar
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTask(item.task);
                        setFormOpen(true);
                      }}
                      className="atlas-btn-secondary px-2.5 py-1.5 text-xs inline-flex items-center gap-1.5"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Editar
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {/* VISUALIZAÇÃO 2: KANBAN (DRAG & DROP) */}
      {viewMode === 'kanban' && (
        <DndContext sensors={sensors} onDragEnd={(e) => void handleKanbanDragEnd(e)}>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {(
              [
                { status: 'pending', title: 'Pendente' },
                { status: 'in_progress', title: 'Em andamento' },
                { status: 'postponed', title: 'Adiada' },
                { status: 'completed', title: 'Concluída' },
              ] as Array<{ status: TaskStatus; title: string }>
            ).map((col) => {
              const colItems = filteredItems.filter((i) => i.status === col.status);
              return (
                <KanbanColumn
                  key={col.status}
                  status={col.status}
                  title={col.title}
                  count={colItems.length}
                >
                  {colItems.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)] text-center py-8 border border-dashed border-[var(--border)] rounded-xl">
                      Arraste tarefas aqui
                    </p>
                  ) : (
                    colItems.map((item) => (
                      <KanbanCard
                        key={item.key}
                        item={item}
                        category={
                          item.task.category_id ? categoryMap.get(item.task.category_id) : undefined
                        }
                        overdue={isItemOverdue(item.status, item.date, item.endTime, tz)}
                        onEdit={() => {
                          setEditingTask(item.task);
                          setFormOpen(true);
                        }}
                        onReschedule={() => setRescheduleTarget(item)}
                        onToggleDone={() => void handleToggleComplete(item)}
                      />
                    ))
                  )}
                </KanbanColumn>
              );
            })}
          </div>
        </DndContext>
      )}

      {/* VISUALIZAÇÃO 3: DIÁRIA */}
      {viewMode === 'daily' && (
        <div className="atlas-card p-4 space-y-2.5">
          <div className="flex items-center justify-between pb-2 border-b border-[var(--border)]">
            <h3 className="font-display text-sm font-bold">
              Agenda de Tarefas — {formatDateBR(anchorDate)}
            </h3>
            <span className="text-xs font-mono-num text-[var(--text-muted)]">
              {filteredItems.length} tarefa(s)
            </span>
          </div>
          {filteredItems.length === 0 ? (
            <p className="text-sm text-[var(--text-secondary)] py-8 text-center">
              Nenhuma tarefa agendada para {formatDateBR(anchorDate)}.
            </p>
          ) : (
            filteredItems.map((item) => {
              const cat = item.task.category_id ? categoryMap.get(item.task.category_id) : undefined;
              return (
                <div
                  key={item.key}
                  className="flex items-center justify-between gap-3 p-3 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)]/60"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-mono-num text-xs font-semibold text-[var(--accent)] w-24 shrink-0">
                      {item.startTime
                        ? `${formatTimeShort(item.startTime)}${item.endTime ? `–${formatTimeShort(item.endTime)}` : ''}`
                        : 'Dia todo'}
                    </span>
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: cat?.color ?? '#94A3B8' }}
                    />
                    <span
                      className={`text-sm font-medium truncate ${
                        item.status === 'completed' ? 'line-through text-[var(--text-muted)]' : ''
                      }`}
                    >
                      {item.task.title}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleToggleComplete(item)}
                      className="text-xs font-semibold text-[var(--emerald)] hover:underline"
                    >
                      {item.status === 'completed' ? 'Reabrir' : 'Concluir'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTask(item.task);
                        setFormOpen(true);
                      }}
                      className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      Editar
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* VISUALIZAÇÃO 4: SEMANAL */}
      {viewMode === 'weekly' && (
        <div className="grid grid-cols-1 md:grid-cols-7 gap-2.5">
          {weekDates.slice(0, 7).map((dateIso) => {
            const dayItems = filteredItems.filter((i) => i.date === dateIso);
            const isToday = dateIso === today;
            const dow = new Date(`${dateIso}T12:00:00Z`).getUTCDay();
            return (
              <div
                key={dateIso}
                className={`atlas-card p-3 flex flex-col min-h-[260px] ${
                  isToday ? 'border-[var(--accent)]' : ''
                }`}
              >
                <div className="flex items-center justify-between pb-2 mb-2 border-b border-[var(--border)]">
                  <span className="text-xs font-bold text-[var(--text-secondary)]">
                    {WEEKDAY_SHORT_PT[dow]}
                  </span>
                  <span
                    className={`font-mono-num text-xs font-bold px-1.5 py-0.5 rounded ${
                      isToday ? 'bg-[var(--accent)] text-[var(--on-accent)]' : 'text-[var(--text-primary)]'
                    }`}
                  >
                    {dateIso.slice(8, 10)}/{dateIso.slice(5, 7)}
                  </span>
                </div>
                <div className="space-y-1.5 flex-1">
                  {dayItems.length === 0 ? (
                    <p className="text-[11px] text-[var(--text-muted)] text-center py-4">Livre</p>
                  ) : (
                    dayItems.map((item) => {
                      const cat = item.task.category_id
                        ? categoryMap.get(item.task.category_id)
                        : undefined;
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => {
                            setEditingTask(item.task);
                            setFormOpen(true);
                          }}
                          className="w-full text-left p-2 rounded-lg border border-[var(--border)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] transition-colors"
                          style={{ borderLeftWidth: 3, borderLeftColor: cat?.color ?? '#38BDF8' }}
                        >
                          {item.startTime && (
                            <p className="font-mono-num text-[10px] text-[var(--text-muted)]">
                              {formatTimeShort(item.startTime)}
                            </p>
                          )}
                          <p
                            className={`text-xs font-medium truncate ${
                              item.status === 'completed' ? 'line-through text-[var(--text-muted)]' : ''
                            }`}
                          >
                            {item.task.title}
                          </p>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* VISUALIZAÇÃO 5: CALENDÁRIO MENSAL */}
      {viewMode === 'monthly' && (() => {
        const firstDow = new Date(`${rangeBounds.start}T12:00:00Z`).getUTCDay();
        const leadingBlanks = Array.from({ length: firstDow });
        return (
          <div className="atlas-card p-4">
            <div className="grid grid-cols-7 gap-1 mb-2 text-center text-[11px] font-bold text-[var(--text-muted)]">
              {WEEKDAY_SHORT_PT.map((d) => (
                <div key={d} className="py-1">
                  {d}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {leadingBlanks.map((_, i) => (
                <div key={`blank-${i}`} className="min-h-[82px] rounded-xl bg-[var(--bg-input)]/40" />
              ))}
              {weekDates.map((dateIso) => {
                const dayItems = filteredItems.filter((i) => i.date === dateIso);
                const isToday = dateIso === today;
                return (
                  <div
                    key={dateIso}
                    className={`min-h-[82px] p-1.5 rounded-xl border flex flex-col ${
                      isToday
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]/30'
                        : 'border-[var(--border)] bg-[var(--bg-elevated)]/40'
                    }`}
                  >
                    <span className="font-mono-num text-[11px] font-bold text-[var(--text-secondary)]">
                      {dateIso.slice(8, 10)}
                    </span>
                    <div className="mt-1 space-y-0.5 overflow-hidden">
                      {dayItems.slice(0, 3).map((item) => {
                        const cat = item.task.category_id
                          ? categoryMap.get(item.task.category_id)
                          : undefined;
                        return (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() => {
                              setEditingTask(item.task);
                              setFormOpen(true);
                            }}
                            className="w-full text-left truncate text-[10px] px-1.5 py-0.5 rounded font-medium"
                            style={{
                              backgroundColor: `${cat?.color ?? '#38BDF8'}25`,
                              color: cat?.color ?? '#38BDF8',
                            }}
                          >
                            {item.task.title}
                          </button>
                        );
                      })}
                      {dayItems.length > 3 && (
                        <p className="text-[10px] text-[var(--text-muted)] px-1">
                          +{dayItems.length - 3} mais
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      <TaskFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        categories={categories}
        initialTask={editingTask}
        defaultDate={anchorDate}
        onSubmit={handleSaveTask}
        onDelete={handleDeleteTask}
      />

      <RescheduleModal
        item={rescheduleTarget}
        onClose={() => setRescheduleTarget(null)}
        onReschedule={async ({ item, newDate, newStartTime, newEndTime, reason }) => {
          if (!user) return;
          await rescheduleResolvedItem({
            userId: user.id,
            item,
            newDate,
            newStartTime,
            newEndTime,
            reason,
          });
          await invalidateTaskQueries();
          toast('Tarefa reagendada', 'success', `Nova data: ${formatDateBR(newDate)}.`);
        }}
        onChangeStatus={async ({ item, status, reason }) => {
          if (!user) return;
          await updateResolvedItemStatus({ userId: user.id, item, newStatus: status, reason });
          await invalidateTaskQueries();
          toast(`Tarefa atualizada: ${STATUS_META[status].label}`, 'success');
        }}
      />
    </div>
  );
}
