import React, { useState, useEffect } from 'react';
import { Loader2, Repeat, Bell, Trash2 } from 'lucide-react';
import { Modal } from '@/components/ui/Primitives';
import { diffMinutesBetweenTimes, getTodayISO, WEEKDAY_SHORT_PT } from '@/lib/dates';
import type {
  RecurrenceFrequency,
  RecurrenceRule,
  Task,
  TaskCategory,
  TaskPriority,
  TaskStatus,
} from '@/types/database';
import type { TaskFormInput } from './tasksApi';

export const PRIORITY_META: Record<TaskPriority, { label: string; color: string; bg: string }> = {
  low: { label: 'Baixa', color: '#94A3B8', bg: 'rgba(148,163,184,0.14)' },
  medium: { label: 'Média', color: '#38BDF8', bg: 'rgba(56,189,248,0.14)' },
  high: { label: 'Alta', color: '#F59E0B', bg: 'rgba(245,158,11,0.16)' },
  urgent: { label: 'Urgente', color: '#FB7185', bg: 'rgba(251,113,133,0.16)' },
};

export const STATUS_META: Record<TaskStatus, { label: string; color: string; bg: string }> = {
  pending: { label: 'Pendente', color: '#94A3B8', bg: 'rgba(148,163,184,0.14)' },
  in_progress: { label: 'Em andamento', color: '#38BDF8', bg: 'rgba(56,189,248,0.14)' },
  completed: { label: 'Concluída', color: '#10B981', bg: 'rgba(16,185,129,0.14)' },
  postponed: { label: 'Adiada', color: '#F59E0B', bg: 'rgba(245,158,11,0.15)' },
  cancelled: { label: 'Cancelada', color: '#FB7185', bg: 'rgba(251,113,133,0.14)' },
};

interface TaskFormModalProps {
  open: boolean;
  onClose: () => void;
  categories: TaskCategory[];
  initialTask?: Task | null;
  defaultDate?: string;
  defaultStartTime?: string;
  defaultEndTime?: string;
  onSubmit: (input: TaskFormInput) => Promise<void>;
  onDelete?: (task: Task) => Promise<void>;
}

export function TaskFormModal({
  open,
  onClose,
  categories,
  initialTask,
  defaultDate,
  defaultStartTime,
  defaultEndTime,
  onSubmit,
  onDelete,
}: TaskFormModalProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [notes, setNotes] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [scheduledDate, setScheduledDate] = useState(defaultDate || getTodayISO());
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [estimatedMinutes, setEstimatedMinutes] = useState('');
  const [actualMinutes, setActualMinutes] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [status, setStatus] = useState<TaskStatus>('pending');
  const [reminderBefore, setReminderBefore] = useState('15');

  // Recorrência
  const [isRecurring, setIsRecurring] = useState(false);
  const [frequency, setFrequency] = useState<RecurrenceFrequency>('daily');
  const [interval, setIntervalVal] = useState(1);
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([1, 2, 3, 4, 5]);
  const [recurrenceEndDate, setRecurrenceEndDate] = useState('');
  const [exceptionDatesText, setExceptionDatesText] = useState('');

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    if (initialTask) {
      setTitle(initialTask.title);
      setDescription(initialTask.description ?? '');
      setNotes(initialTask.notes ?? '');
      setCategoryId(initialTask.category_id ?? '');
      setScheduledDate(initialTask.scheduled_date ?? initialTask.recurrence_start_date ?? getTodayISO());
      setStartTime(initialTask.start_time?.slice(0, 5) ?? '');
      setEndTime(initialTask.end_time?.slice(0, 5) ?? '');
      setEstimatedMinutes(
        initialTask.estimated_minutes !== null ? String(initialTask.estimated_minutes) : '',
      );
      setActualMinutes(initialTask.actual_minutes !== null ? String(initialTask.actual_minutes) : '');
      setPriority(initialTask.priority);
      setStatus(initialTask.status);
      setReminderBefore(
        initialTask.reminder_minutes_before !== null
          ? String(initialTask.reminder_minutes_before)
          : '',
      );
      setIsRecurring(initialTask.is_recurring);
      if (initialTask.recurrence_rule) {
        setFrequency(initialTask.recurrence_rule.frequency);
        setIntervalVal(initialTask.recurrence_rule.interval || 1);
        setDaysOfWeek(initialTask.recurrence_rule.daysOfWeek ?? [1, 2, 3, 4, 5]);
        setExceptionDatesText((initialTask.recurrence_rule.exceptionDates ?? []).join(', '));
      } else {
        setFrequency('daily');
        setIntervalVal(1);
        setDaysOfWeek([1, 2, 3, 4, 5]);
        setExceptionDatesText('');
      }
      setRecurrenceEndDate(initialTask.recurrence_end_date ?? '');
    } else {
      setTitle('');
      setDescription('');
      setNotes('');
      setCategoryId(categories[0]?.id ?? '');
      setScheduledDate(defaultDate || getTodayISO());
      setStartTime(defaultStartTime || '');
      setEndTime(defaultEndTime || '');
      const autoMin = diffMinutesBetweenTimes(defaultStartTime, defaultEndTime);
      setEstimatedMinutes(autoMin ? String(autoMin) : '');
      setActualMinutes('');
      setPriority('medium');
      setStatus('pending');
      setReminderBefore('15');
      setIsRecurring(false);
      setFrequency('daily');
      setIntervalVal(1);
      setDaysOfWeek([1, 2, 3, 4, 5]);
      setRecurrenceEndDate('');
      setExceptionDatesText('');
    }
  }, [open, initialTask, categories, defaultDate, defaultStartTime, defaultEndTime]);

  function handleTimeChange(nextStart: string, nextEnd: string) {
    setStartTime(nextStart);
    setEndTime(nextEnd);
    const diff = diffMinutesBetweenTimes(nextStart, nextEnd);
    if (diff !== null) {
      setEstimatedMinutes(String(diff));
    }
  }

  function toggleWeekday(day: number) {
    setDaysOfWeek((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort(),
    );
  }

  async function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    if (!title.trim()) {
      setErrorMsg('O título da tarefa é obrigatório.');
      return;
    }
    if (startTime && endTime && endTime <= startTime) {
      setErrorMsg('O horário final deve ser posterior ao horário inicial.');
      return;
    }

    let recurrenceRule: RecurrenceRule | null = null;
    if (isRecurring) {
      const exceptionDates = exceptionDatesText
        .split(',')
        .map((s) => s.trim())
        .filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s));
      recurrenceRule = {
        frequency,
        interval: Math.max(1, interval),
        daysOfWeek:
          frequency === 'weekdays' || frequency === 'weekly' || frequency === 'custom'
            ? daysOfWeek
            : undefined,
        exceptionDates: exceptionDates.length > 0 ? exceptionDates : undefined,
      };
    }

    setSaving(true);
    try {
      await onSubmit({
        id: initialTask?.id,
        title: title.trim(),
        description: description.trim() || null,
        notes: notes.trim() || null,
        category_id: categoryId || null,
        scheduled_date: scheduledDate || null,
        start_time: startTime || null,
        end_time: endTime || null,
        estimated_minutes: estimatedMinutes ? Number(estimatedMinutes) : null,
        actual_minutes: actualMinutes ? Number(actualMinutes) : null,
        priority,
        status,
        is_recurring: isRecurring,
        recurrence_rule: recurrenceRule,
        recurrence_start_date: isRecurring ? scheduledDate || getTodayISO() : null,
        recurrence_end_date: isRecurring ? recurrenceEndDate || null : null,
        reminder_minutes_before: reminderBefore !== '' ? Number(reminderBefore) : null,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao salvar tarefa.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initialTask ? 'Editar Tarefa' : 'Nova Tarefa'}
      subtitle="Integrada automaticamente à Agenda, Meu Tempo, Dashboard e Histórico."
      maxWidthClass="max-w-2xl"
    >
      <form onSubmit={handleFormSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
            Título *
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ex.: Revisar Direito Constitucional, Treino de musculação..."
            required
            className="atlas-input w-full px-3.5 py-2.5 text-sm"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Categoria
            </label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="atlas-input w-full px-3 py-2 text-sm"
            >
              <option value="">Sem categoria</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Prioridade
            </label>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as TaskPriority)}
              className="atlas-input w-full px-3 py-2 text-sm"
            >
              {Object.entries(PRIORITY_META).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Status
            </label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as TaskStatus)}
              className="atlas-input w-full px-3 py-2 text-sm"
            >
              {Object.entries(STATUS_META).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="col-span-2 sm:col-span-1">
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              {isRecurring ? 'Início' : 'Data'}
            </label>
            <input
              type="date"
              value={scheduledDate}
              onChange={(e) => setScheduledDate(e.target.value)}
              className="atlas-input w-full px-3 py-2 text-sm font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Início (24h)
            </label>
            <input
              type="time"
              value={startTime}
              onChange={(e) => handleTimeChange(e.target.value, endTime)}
              className="atlas-input w-full px-3 py-2 text-sm font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Fim (24h)
            </label>
            <input
              type="time"
              value={endTime}
              onChange={(e) => handleTimeChange(startTime, e.target.value)}
              className="atlas-input w-full px-3 py-2 text-sm font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Estimado (min)
            </label>
            <input
              type="number"
              min={0}
              max={1440}
              value={estimatedMinutes}
              onChange={(e) => setEstimatedMinutes(e.target.value)}
              placeholder="60"
              className="atlas-input w-full px-3 py-2 text-sm font-mono-num"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Tempo efetivamente realizado (min)
            </label>
            <input
              type="number"
              min={0}
              max={1440}
              value={actualMinutes}
              onChange={(e) => setActualMinutes(e.target.value)}
              placeholder="Opcional (comparado no Meu Tempo)"
              className="atlas-input w-full px-3 py-2 text-sm font-mono-num"
            />
          </div>

          <div>
            <label className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] mb-1">
              <Bell className="h-3.5 w-3.5 text-[var(--accent)]" />
              Lembrete (minutos antes)
            </label>
            <select
              value={reminderBefore}
              onChange={(e) => setReminderBefore(e.target.value)}
              className="atlas-input w-full px-3 py-2 text-sm"
            >
              <option value="">Sem lembrete</option>
              <option value="0">Na hora exata</option>
              <option value="5">5 minutos antes</option>
              <option value="15">15 minutos antes</option>
              <option value="30">30 minutos antes</option>
              <option value="60">1 hora antes</option>
            </select>
          </div>
        </div>

        {/* Recorrência */}
        <div className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)]/60 space-y-3">
          <label className="flex items-center justify-between cursor-pointer">
            <span className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
              <Repeat className="h-4 w-4 text-[var(--accent)]" />
              Tarefa recorrente (gera ocorrências individuais)
            </span>
            <input
              type="checkbox"
              checked={isRecurring}
              onChange={(e) => setIsRecurring(e.target.checked)}
              className="h-4 w-4 accent-[var(--accent)]"
            />
          </label>

          {isRecurring && (
            <div className="space-y-3 pt-2 border-t border-[var(--border)]">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    Frequência
                  </label>
                  <select
                    value={frequency}
                    onChange={(e) => setFrequency(e.target.value as RecurrenceFrequency)}
                    className="atlas-input w-full px-2.5 py-2 text-xs"
                  >
                    <option value="daily">Diariamente</option>
                    <option value="weekdays">Dias específicos da semana</option>
                    <option value="weekly">Semanalmente</option>
                    <option value="biweekly">Quinzenalmente</option>
                    <option value="monthly">Mensalmente</option>
                    <option value="yearly">Anualmente</option>
                    <option value="custom">Personalizado</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    Intervalo (a cada N)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={interval}
                    onChange={(e) => setIntervalVal(Math.max(1, Number(e.target.value)))}
                    className="atlas-input w-full px-2.5 py-2 text-xs font-mono-num"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    Data de término (opcional)
                  </label>
                  <input
                    type="date"
                    value={recurrenceEndDate}
                    onChange={(e) => setRecurrenceEndDate(e.target.value)}
                    className="atlas-input w-full px-2.5 py-2 text-xs font-mono-num"
                  />
                </div>
              </div>

              {(frequency === 'weekdays' || frequency === 'weekly' || frequency === 'custom') && (
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1.5">
                    Dias da semana
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {WEEKDAY_SHORT_PT.map((label, dayIdx) => {
                      const active = daysOfWeek.includes(dayIdx);
                      return (
                        <button
                          key={label}
                          type="button"
                          onClick={() => toggleWeekday(dayIdx)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                            active
                              ? 'bg-[var(--accent)] text-[var(--on-accent)] border-[var(--accent)]'
                              : 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border)]'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                  Datas de exceção (opcional, formato AAAA-MM-DD separadas por vírgula)
                </label>
                <input
                  type="text"
                  value={exceptionDatesText}
                  onChange={(e) => setExceptionDatesText(e.target.value)}
                  placeholder="Ex.: 2026-12-25, 2027-01-01"
                  className="atlas-input w-full px-2.5 py-1.5 text-xs font-mono-num"
                />
              </div>
            </div>
          )}
        </div>

        <div>
          <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
            Descrição
          </label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Detalhes da tarefa..."
            className="atlas-input w-full px-3.5 py-2 text-sm resize-none"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
            Observações
          </label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Anotações adicionais ou critérios de conclusão..."
            className="atlas-input w-full px-3.5 py-2 text-sm resize-none"
          />
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-[var(--rose-soft)] text-xs text-[var(--rose)]">
            {errorMsg}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--border)]">
          <div>
            {initialTask && onDelete && (
              <button
                type="button"
                onClick={async () => {
                  await onDelete(initialTask);
                  onClose();
                }}
                className="px-3 py-2 rounded-xl text-xs font-semibold text-[var(--rose)] bg-[var(--rose-soft)] inline-flex items-center gap-1.5"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Excluir (preserva histórico)
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="atlas-btn-secondary px-4 py-2 text-xs"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="atlas-btn-primary px-4 py-2 text-xs inline-flex items-center gap-2"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {initialTask ? 'Salvar alterações' : 'Criar tarefa'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
