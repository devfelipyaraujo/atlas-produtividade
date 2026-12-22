import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  History,
  CheckSquare,
  BookOpen,
  Target,
  FileSpreadsheet,
  Search,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';
import { formatDateBR, formatDateTimeBR, formatMinutesHuman } from '@/lib/dates';
import { ACTIVITY_TYPE_LABELS } from '@/features/studies/studiesApi';
import { EmptyState, PageLoader } from '@/components/ui/Primitives';
import type {
  StudyGoal,
  StudySession,
  Subject,
  TaskHistory,
  WeeklyReport,
} from '@/types/database';

type HistoryTab = 'tasks' | 'studies' | 'goals' | 'weekly';
const PAGE_SIZE = 20;

const ACTION_LABELS: Record<string, { label: string; color: string }> = {
  created: { label: 'Criada', color: '#38BDF8' },
  updated: { label: 'Atualizada', color: '#94A3B8' },
  completed: { label: 'Concluída', color: '#10B981' },
  postponed: { label: 'Adiada', color: '#F59E0B' },
  rescheduled: { label: 'Reagendada', color: '#A78BFA' },
  cancelled: { label: 'Cancelada', color: '#FB7185' },
  deleted: { label: 'Arquivada', color: '#FB7185' },
  restored: { label: 'Restaurada', color: '#10B981' },
};

export function HistoryPage() {
  const { user, profile } = useAuth();
  const tz = profile?.timezone || 'America/Sao_Paulo';

  const [tab, setTab] = useState<HistoryTab>('tasks');
  const [dateFilter, setDateFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);

  const { data: taskHistoryRes, isLoading: l1 } = useQuery({
    queryKey: ['task_history', user?.id, dateFilter, search, page],
    enabled: Boolean(user?.id) && tab === 'tasks',
    queryFn: async () => {
      let query = supabase
        .from('task_history')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);

      if (search.trim()) {
        query = query.ilike('task_title', `%${search.trim()}%`);
      }
      if (dateFilter) {
        query = query
          .gte('created_at', `${dateFilter}T00:00:00-03:00`)
          .lte('created_at', `${dateFilter}T23:59:59-03:00`);
      }
      const { data, count, error } = await query;
      if (error) throw error;
      return { rows: (data ?? []) as TaskHistory[], total: count ?? 0 };
    },
  });

  const { data: subjects = [] } = useQuery({
    queryKey: ['subjects', user?.id, 'all-including-archived'],
    enabled: Boolean(user?.id) && tab === 'studies',
    queryFn: async () => {
      const { data } = await supabase.from('subjects').select('*');
      return (data ?? []) as Subject[];
    },
  });

  const { data: studyHistoryRes, isLoading: l2 } = useQuery({
    queryKey: ['study_sessions_history', user?.id, dateFilter, page],
    enabled: Boolean(user?.id) && tab === 'studies',
    queryFn: async () => {
      let query = supabase
        .from('study_sessions')
        .select('*', { count: 'exact' })
        .order('started_at', { ascending: false })
        .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);

      if (dateFilter) {
        query = query.eq('session_date', dateFilter);
      }
      const { data, count, error } = await query;
      if (error) throw error;
      return { rows: (data ?? []) as StudySession[], total: count ?? 0 };
    },
  });

  const { data: goalHistory = [], isLoading: l3 } = useQuery({
    queryKey: ['goals_history_all', user?.id],
    enabled: Boolean(user?.id) && tab === 'goals',
    queryFn: async () => {
      const [sg, pg] = await Promise.all([
        supabase.from('study_goals').select('*').order('created_at', { ascending: false }),
        supabase.from('productivity_goals').select('*').order('created_at', { ascending: false }),
      ]);
      return [
        ...((sg.data ?? []) as StudyGoal[]).map((g) => ({ ...g, kind: 'Estudo' })),
        ...((pg.data ?? []) as Array<{ id: string; title: string; status: string; target_value: number; period_start: string; created_at: string }>).map(
          (g) => ({ ...g, kind: 'Produtividade' }),
        ),
      ].sort((a, b) => b.created_at.localeCompare(a.created_at));
    },
  });

  const { data: weeklyReports = [], isLoading: l4 } = useQuery({
    queryKey: ['weekly_reports', user?.id],
    enabled: Boolean(user?.id) && tab === 'weekly',
    queryFn: async () => {
      const { data, error } = await supabase
        .from('weekly_reports')
        .select('*')
        .order('week_start_date', { ascending: false });
      if (error) throw error;
      return (data ?? []) as WeeklyReport[];
    },
  });

  const subjectMap = new Map(subjects.map((s) => [s.id, s]));

  const currentTotal =
    tab === 'tasks' ? taskHistoryRes?.total ?? 0 : tab === 'studies' ? studyHistoryRes?.total ?? 0 : 0;
  const totalPages = Math.max(1, Math.ceil(currentTotal / PAGE_SIZE));

  return (
    <div className="space-y-5">
      {/* Navegação de abas + filtros */}
      <div className="atlas-card p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap p-1 rounded-xl bg-[var(--bg-input)] border border-[var(--border)]">
          {(
            [
              { id: 'tasks', label: 'Tarefas e Alterações', icon: <CheckSquare className="h-3.5 w-3.5" /> },
              { id: 'studies', label: 'Sessões de Estudo', icon: <BookOpen className="h-3.5 w-3.5" /> },
              { id: 'goals', label: 'Metas Anteriores', icon: <Target className="h-3.5 w-3.5" /> },
              { id: 'weekly', label: 'Relatórios Semanais', icon: <FileSpreadsheet className="h-3.5 w-3.5" /> },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setPage(0);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 ${
                tab === t.id
                  ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>

        {(tab === 'tasks' || tab === 'studies') && (
          <div className="flex flex-wrap items-center gap-2">
            {tab === 'tasks' && (
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(0);
                  }}
                  placeholder="Filtrar por tarefa..."
                  className="atlas-input pl-8 pr-3 py-1.5 text-xs"
                />
              </div>
            )}
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => {
                setDateFilter(e.target.value);
                setPage(0);
              }}
              className="atlas-input px-2.5 py-1.5 text-xs font-mono-num"
            />
            {dateFilter && (
              <button
                type="button"
                onClick={() => setDateFilter('')}
                className="text-xs text-[var(--accent)] hover:underline"
              >
                Limpar data
              </button>
            )}
          </div>
        )}
      </div>

      {/* Histórico de Tarefas (Audit Log Imutável) */}
      {tab === 'tasks' &&
        (l1 ? (
          <PageLoader />
        ) : !taskHistoryRes?.rows.length ? (
          <EmptyState
            icon={<History className="h-6 w-6" />}
            title="Nenhum registro encontrado no histórico de tarefas"
            description="Todas as tarefas criadas, concluídas, reagendadas, adiadas, canceladas ou excluídas ficam registradas aqui permanentemente."
          />
        ) : (
          <div className="space-y-3">
            <div className="atlas-card divide-y divide-[var(--border)]">
              {taskHistoryRes.rows.map((h) => {
                const act = ACTION_LABELS[h.action] ?? { label: h.action, color: '#94A3B8' };
                return (
                  <div
                    key={h.id}
                    className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="px-2 py-0.5 rounded font-bold text-[10px]"
                          style={{ backgroundColor: `${act.color}20`, color: act.color }}
                        >
                          {act.label}
                        </span>
                        <span className="font-semibold text-[var(--text-primary)] truncate">
                          {h.task_title}
                        </span>
                      </div>
                      {h.reason && (
                        <p className="text-[11px] text-[var(--amber)] mt-1">Motivo: {h.reason}</p>
                      )}
                    </div>
                    <span className="font-mono-num text-[11px] text-[var(--text-muted)] shrink-0">
                      {formatDateTimeBR(h.created_at, tz)}
                    </span>
                  </div>
                );
              })}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--text-muted)] font-mono-num">
                  Página {page + 1} de {totalPages} ({currentTotal} registros)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={page === 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    className="atlas-btn-secondary px-3 py-1.5 inline-flex items-center gap-1 disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" /> Anterior
                  </button>
                  <button
                    type="button"
                    disabled={page + 1 >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                    className="atlas-btn-secondary px-3 py-1.5 inline-flex items-center gap-1 disabled:opacity-40"
                  >
                    Próxima <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}

      {/* Histórico de Sessões de Estudo */}
      {tab === 'studies' &&
        (l2 ? (
          <PageLoader />
        ) : !studyHistoryRes?.rows.length ? (
          <EmptyState
            icon={<BookOpen className="h-6 w-6" />}
            title="Nenhuma sessão encontrada nesta data"
            description="Todas as sessões de estudo (inclusive arquivadas ou de matérias pausadas) permanecem preservadas aqui."
          />
        ) : (
          <div className="space-y-3">
            <div className="atlas-card divide-y divide-[var(--border)]">
              {studyHistoryRes.rows.map((s) => {
                const subj = subjectMap.get(s.subject_id);
                return (
                  <div
                    key={s.id}
                    className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: subj?.color ?? '#10B981' }}
                        />
                        <span className="font-semibold text-[var(--text-primary)]">
                          {subj?.name ?? 'Matéria'}
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)]">
                          • {ACTIVITY_TYPE_LABELS[s.activity_type]}
                        </span>
                        {s.deleted_at && (
                          <span className="px-1.5 py-0.5 rounded bg-[var(--rose-soft)] text-[var(--rose)] text-[10px]">
                            Arquivada
                          </span>
                        )}
                      </div>
                      {s.notes && (
                        <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">{s.notes}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-3 font-mono-num shrink-0">
                      <span className="font-bold text-[var(--emerald)]">
                        {formatMinutesHuman(Math.round(s.net_seconds / 60))}
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        {formatDateBR(s.session_date)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--text-muted)] font-mono-num">
                  Página {page + 1} de {totalPages} ({currentTotal} sessões)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={page === 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    className="atlas-btn-secondary px-3 py-1.5 disabled:opacity-40"
                  >
                    Anterior
                  </button>
                  <button
                    type="button"
                    disabled={page + 1 >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                    className="atlas-btn-secondary px-3 py-1.5 disabled:opacity-40"
                  >
                    Próxima
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}

      {/* Histórico de Metas */}
      {tab === 'goals' &&
        (l3 ? (
          <PageLoader />
        ) : goalHistory.length === 0 ? (
          <EmptyState
            icon={<Target className="h-6 w-6" />}
            title="Nenhuma meta registrada ainda"
            description="Quando você criar ou alterar metas, todas as versões ficam arquivadas aqui."
          />
        ) : (
          <div className="atlas-card divide-y divide-[var(--border)]">
            {goalHistory.map((g) => (
              <div
                key={g.id}
                className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[10px] font-semibold mr-2">
                    {g.kind}
                  </span>
                  <span className="font-semibold text-[var(--text-primary)]">{g.title}</span>
                  <span className="text-[var(--text-muted)] ml-2 font-mono-num">
                    Alvo: {g.target_value} • Status: {g.status}
                  </span>
                </div>
                <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
                  Início {formatDateBR(g.period_start)}
                </span>
              </div>
            ))}
          </div>
        ))}

      {/* Histórico de Relatórios Semanais */}
      {tab === 'weekly' &&
        (l4 ? (
          <PageLoader />
        ) : weeklyReports.length === 0 ? (
          <EmptyState
            icon={<FileSpreadsheet className="h-6 w-6" />}
            title="Nenhum Resumo da Semana salvo ainda"
            description="Acesse o módulo Resumo da Semana para gerar e salvar seus relatórios semanais no histórico."
          />
        ) : (
          <div className="space-y-3">
            {weeklyReports.map((rep) => (
              <div key={rep.id} className="atlas-card p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-bold">
                    Semana {formatDateBR(rep.week_start_date)} a {formatDateBR(rep.week_end_date)}
                  </h3>
                  <span className="font-mono-num text-xs text-[var(--text-muted)]">
                    Gerado em {formatDateTimeBR(rep.generated_at, tz)}
                  </span>
                </div>
                <div className="flex flex-wrap gap-3 text-xs font-mono-num">
                  <span>Conclusão: {rep.metrics?.completionRate ?? 0}%</span>
                  <span className="text-[var(--emerald)]">
                    Estudo: {formatMinutesHuman(rep.metrics?.studyMinutes ?? 0)}
                  </span>
                  <span>
                    Tarefas: {rep.metrics?.completedTasks ?? 0}/{rep.metrics?.totalTasks ?? 0}
                  </span>
                </div>
              </div>
            ))}
          </div>
        ))}
    </div>
  );
}
