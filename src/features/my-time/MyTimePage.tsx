import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import {
  Clock,
  Coffee,
  AlertTriangle,
  Plus,
  ChevronLeft,
  ChevronRight,
  TrendingUp,
  TrendingDown,
  CircleDashed,
  HelpCircle,
} from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';
import { useTaskCategories } from '@/features/tasks/tasksApi';
import { generateUuidV7 } from '@/lib/uuid';
import { mutateCloudWithOfflineFallback } from '@/lib/syncEngine';
import {
  addDaysISO,
  diffMinutesBetweenTimes,
  formatDateBR,
  formatMinutesHuman,
  formatTimeShort,
  getMonthBoundsISO,
  getTodayISO,
  getWeekBoundsISO,
  listDatesBetween,
  WEEKDAY_NAMES_PT,
} from '@/lib/dates';
import {
  analyzeTimeDistribution,
  CATEGORY_GROUP_COLORS,
  CATEGORY_GROUP_LABELS,
} from '@/lib/productivity';
import { STATUS_META } from '@/features/tasks/TaskFormModal';
import { EmptyState, Modal, PageLoader, StatCard, toast } from '@/components/ui/Primitives';
import type { CategoryGroupType, UnifiedTimelineEntry } from '@/types/database';

type MyTimePeriod = 'daily' | 'weekly' | 'monthly';

export function MyTimePage() {
  const { user, profile, settings } = useAuth();
  const queryClient = useQueryClient();
  const tz = profile?.timezone || 'America/Sao_Paulo';
  const today = getTodayISO(tz);
  const dayStartHour = settings?.day_start_hour ?? 6;
  const dayEndHour = settings?.day_end_hour ?? 23;

  const [period, setPeriod] = useState<MyTimePeriod>('daily');
  const [anchorDate, setAnchorDate] = useState(today);
  const [entryModalOpen, setEntryModalOpen] = useState(false);

  // Modal de apontamento de tempo / bloco livre planejado
  const [entryType, setEntryType] = useState<'activity' | 'planned_free'>('planned_free');
  const [entryTitle, setEntryTitle] = useState('');
  const [entryCategoryId, setEntryCategoryId] = useState('');
  const [entryDate, setEntryDate] = useState(today);
  const [entryStart, setEntryStart] = useState('12:00');
  const [entryEnd, setEntryEnd] = useState('13:00');
  const [entryPlanned, setEntryPlanned] = useState('60');
  const [entryActual, setEntryActual] = useState('60');

  const bounds = useMemo(() => {
    if (period === 'daily') return { start: anchorDate, end: anchorDate, days: 1 };
    if (period === 'weekly') {
      const b = getWeekBoundsISO(anchorDate, 1);
      return { ...b, days: 7 };
    }
    const b = getMonthBoundsISO(anchorDate);
    return { ...b, days: listDatesBetween(b.start, b.end).length };
  }, [period, anchorDate]);

  const { data: categories = [] } = useTaskCategories(user?.id);
  const { data: timeline = [], isLoading } = useQuery({
    queryKey: ['unified_timeline', user?.id, bounds.start, bounds.end],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('v_unified_timeline')
        .select('*')
        .gte('entry_date', bounds.start)
        .lte('entry_date', bounds.end)
        .order('entry_date', { ascending: true })
        .order('start_time', { ascending: true, nullsFirst: false });
      if (error) throw error;
      return (data ?? []) as UnifiedTimelineEntry[];
    },
  });

  const analysis = useMemo(
    () =>
      analyzeTimeDistribution({
        entries: timeline,
        daysCount: bounds.days,
        dayStartHour,
        dayEndHour,
      }),
    [timeline, bounds.days, dayStartHour, dayEndHour],
  );

  // Dados para gráfico de distribuição por categoria + livre planejado + não registrado
  const distributionPieData = useMemo(() => {
    const items: Array<{ name: string; horas: number; color: string }> = [];
    (Object.keys(CATEGORY_GROUP_LABELS) as CategoryGroupType[]).forEach((g) => {
      const mins = analysis.groupMinutes[g] ?? 0;
      if (mins > 0) {
        items.push({
          name: CATEGORY_GROUP_LABELS[g],
          horas: Number((mins / 60).toFixed(2)),
          color: CATEGORY_GROUP_COLORS[g],
        });
      }
    });
    if (analysis.unregisteredMinutes > 0) {
      items.push({
        name: 'Não registrado',
        horas: Number((analysis.unregisteredMinutes / 60).toFixed(2)),
        color: '#475569',
      });
    }
    return items;
  }, [analysis]);

  // Gráfico Planejado vs. Realizado por categoria
  const plannedVsActualData = useMemo(() => {
    const map = new Map<CategoryGroupType, { planned: number; actual: number }>();
    for (const e of analysis.entries) {
      if (e.is_planned_free) continue;
      const cur = map.get(e.category_group) ?? { planned: 0, actual: 0 };
      cur.planned += e.planned_minutes;
      cur.actual += e.actual_minutes;
      map.set(e.category_group, cur);
    }
    return Array.from(map.entries()).map(([g, v]) => ({
      name: CATEGORY_GROUP_LABELS[g],
      planejado: Number((v.planned / 60).toFixed(2)),
      realizado: Number((v.actual / 60).toFixed(2)),
    }));
  }, [analysis.entries]);

  // Evolução diária no período (semanal/mensal)
  const dailyEvolutionData = useMemo(() => {
    const dates = listDatesBetween(bounds.start, bounds.end);
    return dates.map((d) => {
      const dayItems = analysis.entries.filter((e) => e.entry_date === d && !e.is_planned_free);
      const planejado = dayItems.reduce((acc, i) => acc + i.planned_minutes, 0);
      const realizado = dayItems.reduce((acc, i) => acc + i.actual_minutes, 0);
      return {
        label: `${d.slice(8, 10)}/${d.slice(5, 7)}`,
        planejado: Number((planejado / 60).toFixed(2)),
        realizado: Number((realizado / 60).toFixed(2)),
      };
    });
  }, [analysis.entries, bounds.start, bounds.end]);

  async function handleSaveTimeEntry(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !entryTitle.trim()) return;
    const id = generateUuidV7();
    const res = await mutateCloudWithOfflineFallback({
      table: 'time_entries',
      operation: 'upsert',
      recordId: id,
      payload: {
        id,
        user_id: user.id,
        category_id: entryCategoryId || null,
        title: entryTitle.trim(),
        entry_date: entryDate,
        start_time: entryStart,
        end_time: entryEnd,
        planned_minutes: Math.max(0, Number(entryPlanned || 0)),
        actual_minutes: Math.max(0, Number(entryActual || 0)),
        entry_type: entryType,
      },
    });
    if (res.error) {
      toast('Erro ao registrar tempo', 'error', res.error.message);
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ['unified_timeline'] });
    await queryClient.invalidateQueries({ queryKey: ['time_entries'] });
    setEntryModalOpen(false);
    setEntryTitle('');
    toast('Registro adicionado ao Meu Tempo', 'success');
  }

  if (isLoading) return <PageLoader />;

  const sourceLabels: Record<UnifiedTimelineEntry['source_type'], string> = {
    task: 'Tarefa',
    task_occurrence: 'Recorrente',
    calendar_event: 'Agenda',
    study_session: 'Estudo',
    time_entry: 'Apontamento',
  };

  return (
    <div className="space-y-5">
      {/* Toolbar de período */}
      <div className="atlas-card p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-xl bg-[var(--bg-input)] border border-[var(--border)]">
          {(
            [
              { id: 'daily', label: 'Diário' },
              { id: 'weekly', label: 'Semanal' },
              { id: 'monthly', label: 'Mensal' },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPeriod(p.id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold ${
                period === p.id
                  ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              setAnchorDate(
                addDaysISO(anchorDate, period === 'daily' ? -1 : period === 'weekly' ? -7 : -30),
              )
            }
            className="atlas-btn-secondary p-2"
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
                addDaysISO(anchorDate, period === 'daily' ? 1 : period === 'weekly' ? 7 : 30),
              )
            }
            className="atlas-btn-secondary p-2"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <span className="font-mono-num text-xs font-semibold">
            {period === 'daily'
              ? `${WEEKDAY_NAMES_PT[new Date(`${anchorDate}T12:00:00Z`).getUTCDay()]}, ${formatDateBR(anchorDate)}`
              : `${formatDateBR(bounds.start)} — ${formatDateBR(bounds.end)}`}
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            setEntryDate(anchorDate);
            setEntryType('planned_free');
            setEntryTitle('Tempo Livre Planejado');
            setEntryModalOpen(true);
          }}
          className="atlas-btn-primary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
        >
          <Plus className="h-3.5 w-3.5" />
          Registrar bloco / tempo livre
        </button>
      </div>

      {/* KPIs Automáticos de Utilização do Tempo (diferenciando Livre Planejado vs Não Registrado) */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
        <StatCard
          label="Trabalho + Projetos"
          value={formatMinutesHuman(analysis.groupMinutes.work + analysis.groupMinutes.project)}
          sublabel="Tarefas profissionais e projetos"
          icon={<Clock className="h-5 w-5" />}
          accentColor="#38BDF8"
        />
        <StatCard
          label="Estudos"
          value={formatMinutesHuman(analysis.groupMinutes.study)}
          sublabel="Sessões e tarefas de estudo"
          icon={<Clock className="h-5 w-5" />}
          accentColor="#10B981"
        />
        <StatCard
          label="Saúde + Pessoal + Comprom."
          value={formatMinutesHuman(
            analysis.groupMinutes.health +
              analysis.groupMinutes.personal +
              analysis.groupMinutes.appointment,
          )}
          sublabel={`Saúde: ${formatMinutesHuman(analysis.groupMinutes.health)} • Pessoal: ${formatMinutesHuman(analysis.groupMinutes.personal)}`}
          icon={<Clock className="h-5 w-5" />}
          accentColor="#A78BFA"
        />
        <StatCard
          label="Livre Planejado vs. Sem Registro"
          value={formatMinutesHuman(analysis.plannedFreeMinutes)}
          sublabel={`Não registrado: ${formatMinutesHuman(analysis.unregisteredMinutes)}`}
          icon={<Coffee className="h-5 w-5" />}
          accentColor="#34D399"
        />
      </div>

      {/* Alerta didático sobre diferenciação de tempo livre vs não registrado */}
      <div className="atlas-card px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-[var(--text-secondary)]">
          <HelpCircle className="h-4 w-4 text-[var(--accent)] shrink-0" />
          <span>
            Janela diária configurada:{' '}
            <strong className="font-mono-num text-[var(--text-primary)]">
              {String(dayStartHour).padStart(2, '0')}:00–{String(dayEndHour).padStart(2, '0')}:00
            </strong>
            . Períodos sem atividade cadastrada aparecem como{' '}
            <strong className="text-[var(--text-primary)]">Tempo não registrado</strong>, separados
            de <strong className="text-[var(--emerald)]">Horários livres planejados</strong>.
          </span>
        </div>
        <div className="font-mono-num font-semibold flex items-center gap-3">
          <span>Planejado: {formatMinutesHuman(analysis.totalPlannedMinutes)}</span>
          <span className="text-[var(--emerald)]">
            Realizado: {formatMinutesHuman(analysis.totalActualMinutes)}
          </span>
        </div>
      </div>

      {/* Linha do Tempo Unificada + Comparativos */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 atlas-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold">
              Linha do Tempo Unificada ({analysis.entries.length} atividade(s))
            </h2>
            {analysis.conflictIds.size > 0 && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--rose-soft)] text-[var(--rose)] text-[11px] font-bold">
                <AlertTriangle className="h-3.5 w-3.5" />
                {analysis.conflictIds.size} conflito(s) de horário
              </span>
            )}
          </div>

          {analysis.entries.length === 0 ? (
            <EmptyState
              icon={<Clock className="h-6 w-6" />}
              title="Nenhuma atividade registrada neste período"
              description="Cadastre tarefas, compromissos na Agenda ou sessões de estudo — tudo aparece automaticamente aqui sem precisar recadastrar."
            />
          ) : (
            <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
              {analysis.entries.map((entry) => {
                const conflict = analysis.conflictIds.has(entry.source_id);
                const statusInfo = STATUS_META[entry.status] ?? STATUS_META.pending;
                const diffMin =
                  entry.actual_minutes > 0 && entry.planned_minutes > 0
                    ? entry.actual_minutes - entry.planned_minutes
                    : null;

                return (
                  <div
                    key={`${entry.source_type}-${entry.source_id}`}
                    className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                      conflict
                        ? 'border-[var(--rose)]/60 bg-[var(--rose-soft)]/40'
                        : 'border-[var(--border)] bg-[var(--bg-elevated)]/50'
                    }`}
                    style={{ borderLeftWidth: 4, borderLeftColor: entry.color }}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono-num text-xs font-bold text-[var(--accent)]">
                          {period !== 'daily' ? `${formatDateBR(entry.entry_date)} • ` : ''}
                          {entry.start_time
                            ? `${formatTimeShort(entry.start_time)}${
                                entry.end_time ? `–${formatTimeShort(entry.end_time)}` : ''
                              }`
                            : 'Sem horário fixo'}
                        </span>
                        <span
                          className="px-2 py-0.5 rounded text-[10px] font-semibold"
                          style={{ backgroundColor: `${entry.color}22`, color: entry.color }}
                        >
                          {entry.category_name}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-[var(--bg-card)] text-[10px] text-[var(--text-muted)]">
                          {sourceLabels[entry.source_type]}
                        </span>
                        {conflict && (
                          <span className="text-[10px] font-bold text-[var(--rose)]">CONFLITO</span>
                        )}
                      </div>
                      <p className="text-sm font-semibold text-[var(--text-primary)] mt-1 truncate">
                        {entry.title}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono-num shrink-0">
                      <span className="text-[var(--text-secondary)]">
                        Plan: {formatMinutesHuman(entry.planned_minutes)}
                      </span>
                      <span className="font-bold text-[var(--emerald)]">
                        Real: {formatMinutesHuman(entry.actual_minutes)}
                      </span>
                      {diffMin !== null && diffMin !== 0 && (
                        <span
                          className={`text-[11px] font-bold ${
                            diffMin > 0 ? 'text-[var(--amber)]' : 'text-[var(--accent)]'
                          }`}
                        >
                          ({diffMin > 0 ? '+' : ''}
                          {diffMin}m)
                        </span>
                      )}
                      <span
                        className="px-2 py-0.5 rounded text-[10px] font-sans font-semibold"
                        style={{ backgroundColor: statusInfo.bg, color: statusInfo.color }}
                      >
                        {statusInfo.label}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Comparação Planejamento vs Realidade */}
        <div className="lg:col-span-5 space-y-4">
          <div className="atlas-card p-5 space-y-3">
            <h3 className="font-display text-sm font-bold">Planejamento vs. Realidade</h3>

            <div className="space-y-3 text-xs">
              <div className="p-3 rounded-xl bg-[var(--rose-soft)]/40 border border-[var(--rose)]/30">
                <div className="flex items-center justify-between font-semibold text-[var(--rose)]">
                  <span className="inline-flex items-center gap-1.5">
                    <CircleDashed className="h-3.5 w-3.5" />
                    Não realizadas
                  </span>
                  <span className="font-mono-num">{analysis.notDoneEntries.length}</span>
                </div>
                {analysis.notDoneEntries.slice(0, 3).map((e) => (
                  <p key={e.source_id} className="text-[11px] text-[var(--text-secondary)] mt-1 truncate">
                    • {e.title} ({formatMinutesHuman(e.planned_minutes)})
                  </p>
                ))}
              </div>

              <div className="p-3 rounded-xl bg-[var(--amber-soft)]/40 border border-[var(--amber)]/30">
                <div className="flex items-center justify-between font-semibold text-[var(--amber)]">
                  <span className="inline-flex items-center gap-1.5">
                    <TrendingUp className="h-3.5 w-3.5" />
                    Consumiram MAIS tempo que o previsto
                  </span>
                  <span className="font-mono-num">{analysis.overPlannedEntries.length}</span>
                </div>
                {analysis.overPlannedEntries.slice(0, 3).map((e) => (
                  <p key={e.source_id} className="text-[11px] text-[var(--text-secondary)] mt-1 truncate">
                    • {e.title} (+{formatMinutesHuman(e.actual_minutes - e.planned_minutes)})
                  </p>
                ))}
              </div>

              <div className="p-3 rounded-xl bg-[var(--emerald-soft)]/40 border border-[var(--emerald)]/30">
                <div className="flex items-center justify-between font-semibold text-[var(--emerald)]">
                  <span className="inline-flex items-center gap-1.5">
                    <TrendingDown className="h-3.5 w-3.5" />
                    Consumiram MENOS tempo que o previsto
                  </span>
                  <span className="font-mono-num">{analysis.underPlannedEntries.length}</span>
                </div>
                {analysis.underPlannedEntries.slice(0, 3).map((e) => (
                  <p key={e.source_id} className="text-[11px] text-[var(--text-secondary)] mt-1 truncate">
                    • {e.title} (-{formatMinutesHuman(e.planned_minutes - e.actual_minutes)})
                  </p>
                ))}
              </div>
            </div>
          </div>

          <div className="atlas-card p-5">
            <h3 className="font-display text-sm font-bold mb-3">Distribuição do Tempo (horas)</h3>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={distributionPieData}
                    dataKey="horas"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={78}
                    paddingAngle={2}
                  >
                    {distributionPieData.map((d, i) => (
                      <Cell key={i} fill={d.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--bg-card)',
                      borderColor: 'var(--border)',
                      borderRadius: 10,
                      fontSize: 12,
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>

      {/* Gráficos Planejado vs Realizado */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="atlas-card p-5">
          <h3 className="font-display text-sm font-bold mb-4">
            Planejado vs. Realizado por Categoria (horas)
          </h3>
          {plannedVsActualData.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-16 text-center">
              Sem atividades planejadas ou realizadas no período selecionado.
            </p>
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={plannedVsActualData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="name" tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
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
                  <Bar dataKey="planejado" name="Planejado (h)" fill="#475569" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="realizado" name="Realizado (h)" fill="#38BDF8" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="atlas-card p-5">
          <h3 className="font-display text-sm font-bold mb-4">
            Evolução {period === 'daily' ? 'do Dia' : period === 'weekly' ? 'Semanal' : 'Mensal'} (horas)
          </h3>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dailyEvolutionData}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="label" tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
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
                <Bar dataKey="planejado" name="Planejado (h)" fill="#475569" radius={[4, 4, 0, 0]} />
                <Bar dataKey="realizado" name="Realizado (h)" fill="#10B981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Modal de Apontamento Direto / Tempo Livre Planejado */}
      <Modal
        open={entryModalOpen}
        onClose={() => setEntryModalOpen(false)}
        title="Registrar Bloco no Meu Tempo"
        subtitle="Use para marcar horários livres planejados ou apontar tempo real de atividades avulsas."
      >
        <form onSubmit={handleSaveTimeEntry} className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setEntryType('planned_free');
                setEntryTitle('Tempo Livre Planejado');
              }}
              className={`p-2.5 rounded-xl border text-xs font-semibold ${
                entryType === 'planned_free'
                  ? 'border-[var(--emerald)] bg-[var(--emerald-soft)] text-[var(--emerald)]'
                  : 'border-[var(--border)] text-[var(--text-secondary)]'
              }`}
            >
              Horário Livre Planejado
            </button>
            <button
              type="button"
              onClick={() => {
                setEntryType('activity');
                setEntryTitle('');
              }}
              className={`p-2.5 rounded-xl border text-xs font-semibold ${
                entryType === 'activity'
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border)] text-[var(--text-secondary)]'
              }`}
            >
              Atividade Avulsa
            </button>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Descrição *
            </label>
            <input
              type="text"
              value={entryTitle}
              onChange={(e) => setEntryTitle(e.target.value)}
              placeholder="Ex.: Descanso pós-almoço, Leitura livre, Reunião extra..."
              required
              className="atlas-input w-full px-3 py-2 text-sm"
            />
          </div>

          {entryType === 'activity' && (
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Categoria
              </label>
              <select
                value={entryCategoryId}
                onChange={(e) => setEntryCategoryId(e.target.value)}
                className="atlas-input w-full px-3 py-2 text-sm"
              >
                <option value="">Outros</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Data</label>
              <input
                type="date"
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                required
                className="atlas-input w-full px-2.5 py-2 text-xs font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Início</label>
              <input
                type="time"
                value={entryStart}
                onChange={(e) => {
                  setEntryStart(e.target.value);
                  const diff = diffMinutesBetweenTimes(e.target.value, entryEnd);
                  if (diff) {
                    setEntryPlanned(String(diff));
                    setEntryActual(String(diff));
                  }
                }}
                required
                className="atlas-input w-full px-2.5 py-2 text-xs font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Fim</label>
              <input
                type="time"
                value={entryEnd}
                onChange={(e) => {
                  setEntryEnd(e.target.value);
                  const diff = diffMinutesBetweenTimes(entryStart, e.target.value);
                  if (diff) {
                    setEntryPlanned(String(diff));
                    setEntryActual(String(diff));
                  }
                }}
                required
                className="atlas-input w-full px-2.5 py-2 text-xs font-mono-num"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Planejado (min)
              </label>
              <input
                type="number"
                min={0}
                value={entryPlanned}
                onChange={(e) => setEntryPlanned(e.target.value)}
                className="atlas-input w-full px-3 py-2 text-sm font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Efetivamente realizado (min)
              </label>
              <input
                type="number"
                min={0}
                value={entryActual}
                onChange={(e) => setEntryActual(e.target.value)}
                className="atlas-input w-full px-3 py-2 text-sm font-mono-num"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEntryModalOpen(false)}
              className="atlas-btn-secondary px-4 py-2 text-xs"
            >
              Cancelar
            </button>
            <button type="submit" className="atlas-btn-primary px-4 py-2 text-xs">
              Salvar no Meu Tempo
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
