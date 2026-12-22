import React, { useEffect } from 'react';
import { create } from 'zustand';
import { X, CheckCircle2, AlertTriangle, Info, Loader2 } from 'lucide-react';

// ============================================================================
// TOAST SYSTEM
// ============================================================================

export type ToastVariant = 'success' | 'error' | 'info' | 'warning';

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant: ToastVariant;
}

interface ToastStore {
  items: ToastItem[];
  push: (toast: Omit<ToastItem, 'id'>) => void;
  dismiss: (id: string) => void;
}

export const useToastStore = create<ToastStore>((set) => ({
  items: [],
  push: (toast) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ items: [...s.items.slice(-4), { ...toast, id }] }));
    setTimeout(() => {
      set((s) => ({ items: s.items.filter((t) => t.id !== id) }));
    }, 4500);
  },
  dismiss: (id) => set((s) => ({ items: s.items.filter((t) => t.id !== id) })),
}));

export function toast(title: string, variant: ToastVariant = 'info', description?: string) {
  useToastStore.getState().push({ title, variant, description });
}

export function ToastViewport() {
  const { items, dismiss } = useToastStore();

  if (items.length === 0) return null;

  return (
    <div className="fixed bottom-20 right-4 z-[90] flex flex-col gap-2 sm:bottom-5 max-w-sm w-[calc(100vw-2rem)]">
      {items.map((item) => {
        const icon =
          item.variant === 'success' ? (
            <CheckCircle2 className="h-4 w-4 text-[var(--emerald)] shrink-0 mt-0.5" />
          ) : item.variant === 'error' ? (
            <AlertTriangle className="h-4 w-4 text-[var(--rose)] shrink-0 mt-0.5" />
          ) : item.variant === 'warning' ? (
            <AlertTriangle className="h-4 w-4 text-[var(--amber)] shrink-0 mt-0.5" />
          ) : (
            <Info className="h-4 w-4 text-[var(--accent)] shrink-0 mt-0.5" />
          );

        return (
          <div
            key={item.id}
            className="atlas-card flex items-start gap-2.5 px-3.5 py-3 shadow-lg"
            role="status"
          >
            {icon}
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-[var(--text-primary)]">{item.title}</p>
              {item.description && (
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">{item.description}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-0.5"
              aria-label="Fechar aviso"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

// ============================================================================
// MODAL
// ============================================================================

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidthClass = 'max-w-lg',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidthClass?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-[2px] p-4 overflow-y-auto"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`atlas-card w-full ${maxWidthClass} max-h-[90vh] flex flex-col overflow-hidden my-auto`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-[var(--border)]">
          <div>
            <h2 className="font-display text-base font-bold text-[var(--text-primary)]">{title}</h2>
            {subtitle && (
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            aria-label="Fechar modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

// ============================================================================
// EMPTY STATE & LOADING
// ============================================================================

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="atlas-card flex flex-col items-center justify-center text-center px-6 py-12">
      <div className="h-12 w-12 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center mb-3.5">
        {icon}
      </div>
      <h3 className="font-display text-base font-bold text-[var(--text-primary)]">{title}</h3>
      <p className="text-sm text-[var(--text-secondary)] max-w-md mt-1.5">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function PageLoader({ label = 'Carregando dados sincronizados...' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-20 gap-3 text-[var(--text-secondary)]">
      <Loader2 className="h-6 w-6 animate-spin text-[var(--accent)]" />
      <p className="text-sm">{label}</p>
    </div>
  );
}

export function StatCard({
  label,
  value,
  sublabel,
  icon,
  accentColor = 'var(--accent)',
}: {
  label: string;
  value: string | number;
  sublabel?: string;
  icon: React.ReactNode;
  accentColor?: string;
}) {
  return (
    <div className="atlas-card p-4 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs font-medium text-[var(--text-secondary)] truncate">{label}</p>
        <p className="font-mono-num text-2xl font-bold text-[var(--text-primary)] mt-1 truncate">
          {value}
        </p>
        {sublabel && (
          <p className="text-xs text-[var(--text-muted)] mt-1 truncate">{sublabel}</p>
        )}
      </div>
      <div
        className="h-10 w-10 rounded-xl flex items-center justify-center shrink-0"
        style={{
          backgroundColor: `color-mix(in srgb, ${accentColor} 16%, transparent)`,
          color: accentColor,
        }}
      >
        {icon}
      </div>
    </div>
  );
}
