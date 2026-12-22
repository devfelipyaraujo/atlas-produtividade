import React, { useState, useEffect } from 'react';
import { CalendarClock, Loader2 } from 'lucide-react';
import { Modal } from '@/components/ui/Primitives';
import { addDaysISO, getTodayISO } from '@/lib/dates';
import type { ResolvedTaskItem } from '@/lib/recurrence';
import type { TaskStatus } from '@/types/database';

type RescheduleAction = 'reschedule' | 'postpone' | 'keep_pending' | 'cancel';

interface RescheduleModalProps {
  item: ResolvedTaskItem | null;
  onClose: () => void;
  onReschedule: (params: {
    item: ResolvedTaskItem;
    newDate: string;
    newStartTime: string | null;
    newEndTime: string | null;
    reason: string;
  }) => Promise<void>;
  onChangeStatus: (params: {
    item: ResolvedTaskItem;
    status: TaskStatus;
    reason: string;
  }) => Promise<void>;
}

export function RescheduleModal({
  item,
  onClose,
  onReschedule,
  onChangeStatus,
}: RescheduleModalProps) {
  const [action, setAction] = useState<RescheduleAction>('reschedule');
  const [newDate, setNewDate] = useState(addDaysISO(getTodayISO(), 1));
  const [newStart, setNewStart] = useState('');
  const [newEnd, setNewEnd] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!item) return;
    setAction('reschedule');
    setNewDate(addDaysISO(item.date || getTodayISO(), 1));
    setNewStart(item.startTime?.slice(0, 5) ?? '');
    setNewEnd(item.endTime?.slice(0, 5) ?? '');
    setReason('');
  }, [item]);

  if (!item) return null;

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    if (!item) return;
    setSaving(true);
    try {
      if (action === 'reschedule') {
        await onReschedule({
          item,
          newDate,
          newStartTime: newStart || null,
          newEndTime: newEnd || null,
          reason,
        });
      } else if (action === 'postpone') {
        await onChangeStatus({ item, status: 'postponed', reason });
      } else if (action === 'keep_pending') {
        await onChangeStatus({ item, status: 'pending', reason });
      } else {
        await onChangeStatus({ item, status: 'cancelled', reason });
      }
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={Boolean(item)}
      onClose={onClose}
      title="Reorganizar Tarefa Não Concluída"
      subtitle={item.task.title}
    >
      <form onSubmit={handleConfirm} className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              { id: 'reschedule', label: 'Reagendar data/horário' },
              { id: 'postpone', label: 'Marcar como adiada' },
              { id: 'keep_pending', label: 'Manter pendente' },
              { id: 'cancel', label: 'Cancelar tarefa' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setAction(opt.id)}
              className={`p-2.5 rounded-xl border text-xs font-semibold text-left transition-colors ${
                action === opt.id
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {action === 'reschedule' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border)]">
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                Nova data
              </label>
              <input
                type="date"
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                required
                className="atlas-input w-full px-2.5 py-2 text-xs font-mono-num"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                Início
              </label>
              <input
                type="time"
                value={newStart}
                onChange={(e) => setNewStart(e.target.value)}
                className="atlas-input w-full px-2.5 py-2 text-xs font-mono-num"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                Fim
              </label>
              <input
                type="time"
                value={newEnd}
                onChange={(e) => setNewEnd(e.target.value)}
                className="atlas-input w-full px-2.5 py-2 text-xs font-mono-num"
              />
            </div>
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
            Motivo (registrado no histórico)
          </label>
          <textarea
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Ex.: Reunião imprevista, prioridade redefinida, falta de tempo..."
            className="atlas-input w-full px-3 py-2 text-sm resize-none"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="atlas-btn-secondary px-4 py-2 text-xs">
            Voltar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="atlas-btn-primary px-4 py-2 text-xs inline-flex items-center gap-1.5"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <CalendarClock className="h-3.5 w-3.5" />
            )}
            Confirmar ação
          </button>
        </div>
      </form>
    </Modal>
  );
}
