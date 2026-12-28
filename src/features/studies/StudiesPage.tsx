import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import {
  BookOpen,
  Plus,
  Timer,
  Flame,
  Clock,
  Award,
  Layers,
  Trash2,
  Edit3,
  CheckCircle2,
  Calendar,
  ListChecks,
} from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import {
  useSubjects,
  useStudyTopics,
  useStudySessions,
  useStudyCycles,
  saveSubject,
  archiveSubject,
  saveStudyTopic,
  archiveStudyTopic,
  registerManualStudySession,
  softDeleteStudySession,
  ACTIVITY_TYPE_LABELS,
  TOPIC_STATUS_LABELS,
} from './studiesApi';
import {
  addDaysISO,
  diffMinutesBetweenTimes,
  formatDateBR,
  formatMinutesHuman,
  getMonthBoundsISO,
  getTodayISO,
  getWeekBoundsISO,
  listDatesBetween,
} from '@/lib/dates';
import { EmptyState, Modal, PageLoader, StatCard, toast } from '@/components/ui/Primitives';
import { anpdSlugForAtlasName } from '@/features/anpd/anpdData';
import type {
  StudyActivityType,
  Subject,
  SubjectStatus,
  TopicStatus,
} from '@/types/database';

type StudiesTab = 'dashboard' | 'subjects' | 'sessions';

const SUBJECT_COLORS = [
  '#10B981',
  '#38BDF8',
  '#A78BFA',
  '#F59E0B',
  '#FB7185',
  '#06B6D4',
  '#818CF8',
  '#34D399',
  '#F97316',
  '#EC4899',
];

function computeStreaks(datesWithStudy: string[], today: string): { current: number; longest: number } {
  const uniqueSorted = Array.from(new Set(datesWithStudy)).sort();
  if (uniqueSorted.length === 0) return { current: 0, longest: 0 };

  let longest = 1;
  let run = 1;
  for (let i = 1; i < uniqueSorted.length; i += 1) {
    if (addDaysISO(uniqueSorted[i - 1], 1) === uniqueSorted[i]) {
      run += 1;
      longest = Math.max(longest, run);
    } else {
      run = 1;
    }
  }

  let current = 0;
  const set = new Set(uniqueSorted);
  let cursor = set.has(today) ? today : addDaysISO(today, -1);
  while (set.has(cursor)) {
    current += 1;
    cursor = addDaysISO(cursor, -1);
  }
  return { current, longest };
}

export function StudiesPage() {
  const { user, profile, settings } = useAuth();
  const queryClient = useQueryClient();
  const tz = profile?.timezone || 'America/Sao_Paulo';
  const today = getTodayISO(tz);
  const weekBounds = getWeekBoundsISO(today, 1);
  const monthBounds = getMonthBoundsISO(today);

  const [tab, setTab] = useState<StudiesTab>('dashboard');
  const [selectedHeatmapDate, setSelectedHeatmapDate] = useState<string>(today);

  // Modal Matéria
  const [subjectModalOpen, setSubjectModalOpen] = useState(false);
  const [editingSubject, setEditingSubject] = useState<Subject | null>(null);
  const [subjName, setSubjName] = useState('');
  const [subjDesc, setSubjDesc] = useState('');
  const [subjColor, setSubjColor] = useState('#10B981');
  const [subjWeeklyHours, setSubjWeeklyHours] = useState('4');
  const [subjMonthlyHours, setSubjMonthlyHours] = useState('16');
  const [subjStatus, setSubjStatus] = useState<SubjectStatus>('active');

  // Novo assunto inline
  const [topicSubjectId, setTopicSubjectId] = useState<string | null>(null);
  const [newTopicName, setNewTopicName] = useState('');

  // Modal Registro Manual de Sessão
  const [manualOpen, setManualOpen] = useState(false);
  const [manualAnpd, setManualAnpd] = useState<{ slug: string; nome: string } | null>(null);
  const [mSubjectId, setMSubjectId] = useState('');
  const [mTopicId, setMTopicId] = useState('');
  const [mCycleId, setMCycleId] = useState('');
  const [mDate, setMDate] = useState(today);
  const [mStart, setMStart] = useState('18:00');
  const [mEnd, setMEnd] = useState('19:30');
  const [mEffective, setMEffective] = useState('90');
  const [mType, setMType] = useState<StudyActivityType>('theory');
  const [mNotes, setMNotes] = useState('');

  const { data: subjects = [], isLoading: loadingSubjects } = useSubjects(user?.id);
  const { data: topics = [] } = useStudyTopics(user?.id);
  const { data: sessions = [], isLoading: loadingSessions } = useStudySessions(user?.id);
  const { data: cycles = [] } = useStudyCycles(user?.id);

  const completedSessions = useMemo(
    () => sessions.filter((s) => s.status === 'completed'),
    [sessions],
  );

  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);
  const topicMap = useMemo(() => new Map(topics.map((t) => [t.id, t])), [topics]);

  // Indicadores reais do Dashboard de Estudos
  const metrics = useMemo(() => {
    let todayMin = 0;
    let weekMin = 0;
    let monthMin = 0;
    let totalMin = 0;

    const byDate = new Map<string, number>();
    const bySubject = new Map<string, number>();
    const bySubjectWeek = new Map<string, number>();
    const byTopic = new Map<string, number>();
    const byType = new Map<string, number>();

    for (const s of completedSessions) {
      const mins = Math.round(s.net_seconds / 60);
      totalMin += mins;
      if (s.session_date === today) todayMin += mins;
      if (s.session_date >= weekBounds.start && s.session_date <= weekBounds.end) {
        weekMin += mins;
        bySubjectWeek.set(s.subject_id, (bySubjectWeek.get(s.subject_id) ?? 0) + mins);
      }
      if (s.session_date >= monthBounds.start && s.session_date <= monthBounds.end) {
        monthMin += mins;
      }

      byDate.set(s.session_date, (byDate.get(s.session_date) ?? 0) + mins);
      bySubject.set(s.subject_id, (bySubject.get(s.subject_id) ?? 0) + mins);
      if (s.topic_id) byTopic.set(s.topic_id, (byTopic.get(s.topic_id) ?? 0) + mins);
      byType.set(s.activity_type, (byType.get(s.activity_type) ?? 0) + mins);
    }

    const studiedDates = Array.from(byDate.keys()).filter((d) => (byDate.get(d) ?? 0) > 0);
    const streaks = computeStreaks(studiedDates, today);
    const avgDailyMin = studiedDates.length > 0 ? Math.round(totalMin / studiedDates.length) : 0;

    let topSubject: { name: string; minutes: number; color: string } | null = null;
    bySubject.forEach((mins, sid) => {
      if (!topSubject || mins > topSubject.minutes) {
        const s = subjectMap.get(sid);
        topSubject = { name: s?.name ?? 'Matéria', minutes: mins, color: s?.color ?? '#10B981' };
      }
    });

    // Últimos 14 dias
    const last14Days = listDatesBetween(addDaysISO(today, -13), today).map((d) => ({
      date: d,
      label: `${d.slice(8, 10)}/${d.slice(5, 7)}`,
      horas: Number(((byDate.get(d) ?? 0) / 60).toFixed(2)),
    }));

    // Tempo por matéria + comparativo semanal
    const subjectChart = subjects.map((s) => ({
      name: s.name,
      color: s.color,
      totalHoras: Number(((bySubject.get(s.id) ?? 0) / 60).toFixed(2)),
      semanaHoras: Number(((bySubjectWeek.get(s.id) ?? 0) / 60).toFixed(2)),
      metaSemanaHoras: Number((s.weekly_goal_minutes / 60).toFixed(2)),
    }));

    // Tempo por tipo de atividade
    const typeChart = Object.entries(ACTIVITY_TYPE_LABELS)
      .map(([key, label]) => ({
        name: label,
        horas: Number(((byType.get(key) ?? 0) / 60).toFixed(2)),
      }))
      .filter((i) => i.horas > 0);

    // Top assuntos estudados
    const topicChart = Array.from(byTopic.entries())
      .map(([tid, mins]) => ({
        name: topicMap.get(tid)?.name ?? 'Assunto',
        horas: Number((mins / 60).toFixed(2)),
      }))
      .sort((a, b) => b.horas - a.horas)
      .slice(0, 8);

    // Heatmap 182 dias (26 semanas)
    const heatmapStart = addDaysISO(today, -181);
    const heatmapDays = listDatesBetween(heatmapStart, today).map((d) => {
      const mins = byDate.get(d) ?? 0;
      const level = mins === 0 ? 0 : mins < 45 ? 1 : mins < 90 ? 2 : mins < 180 ? 3 : 4;
      return { date: d, mins, level };
    });

    const weeklyGoalMin = settings?.default_weekly_study_minutes ?? 840;
    const weeklyGoalPct = weeklyGoalMin > 0 ? Math.min(100, Math.round((weekMin / weeklyGoalMin) * 100)) : 0;

    return {
      todayMin,
      weekMin,
      monthMin,
      totalMin,
      avgDailyMin,
      studiedDaysCount: studiedDates.length,
      streaks,
      topSubject: topSubject as { name: string; minutes: number; color: string } | null,
      last14Days,
      subjectChart,
      typeChart,
      topicChart,
      heatmapDays,
      weeklyGoalPct,
    };
  }, [completedSessions, today, weekBounds, monthBounds, subjects, subjectMap, topicMap, settings]);

  const selectedDaySessions = useMemo(
    () => completedSessions.filter((s) => s.session_date === selectedHeatmapDate),
    [completedSessions, selectedHeatmapDate],
  );

  async function invalidateAll() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['subjects'] }),
      queryClient.invalidateQueries({ queryKey: ['study_topics'] }),
      queryClient.invalidateQueries({ queryKey: ['study_sessions'] }),
      queryClient.invalidateQueries({ queryKey: ['study_cycles'] }),
      queryClient.invalidateQueries({ queryKey: ['unified_timeline'] }),
    ]);
  }

  function openNewSubject() {
    setEditingSubject(null);
    setSubjName('');
    setSubjDesc('');
    setSubjColor(SUBJECT_COLORS[subjects.length % SUBJECT_COLORS.length]);
    setSubjWeeklyHours('4');
    setSubjMonthlyHours('16');
    setSubjStatus('active');
    setSubjectModalOpen(true);
  }

  function openEditSubject(subj: Subject) {
    setEditingSubject(subj);
    setSubjName(subj.name);
    setSubjDesc(subj.description ?? '');
    setSubjColor(subj.color);
    setSubjWeeklyHours(String(Number((subj.weekly_goal_minutes / 60).toFixed(1))));
    setSubjMonthlyHours(String(Number((subj.monthly_goal_minutes / 60).toFixed(1))));
    setSubjStatus(subj.status);
    setSubjectModalOpen(true);
  }

  async function handleSaveSubject(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !subjName.trim()) return;
    await saveSubject(user.id, {
      id: editingSubject?.id,
      name: subjName.trim(),
      description: subjDesc.trim() || null,
      color: subjColor,
      weekly_goal_minutes: Math.round(Number(subjWeeklyHours || 0) * 60),
      monthly_goal_minutes: Math.round(Number(subjMonthlyHours || 0) * 60),
      status: subjStatus,
    });
    await invalidateAll();
    setSubjectModalOpen(false);
    toast(editingSubject ? 'Matéria atualizada' : 'Matéria cadastrada', 'success');
  }

  async function handleAddTopic(subjectIdVal: string) {
    if (!user || !newTopicName.trim()) return;
    await saveStudyTopic(user.id, {
      subject_id: subjectIdVal,
      name: newTopicName.trim(),
      status: 'not_started',
      sort_order: topics.filter((t) => t.subject_id === subjectIdVal).length,
    });
    setNewTopicName('');
    setTopicSubjectId(null);
    await invalidateAll();
    toast('Assunto adicionado', 'success');
  }

  async function handleManualSessionSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !mSubjectId) return;
    const mins = Number(mEffective);
    if (!mins || mins <= 0) {
      toast('Informe um tempo efetivo válido em minutos', 'warning');
      return;
    }

    let cycleSubjId: string | null = null;
    if (mCycleId) {
      const cyc = cycles.find((c) => c.id === mCycleId);
      cycleSubjId = cyc?.items.find((i) => i.subject_id === mSubjectId)?.id ?? null;
    }

    await registerManualStudySession(user.id, {
      subject_id: mSubjectId,
      topic_id: mTopicId || null,
      cycle_id: mCycleId || null,
      cycle_subject_id: cycleSubjId,
      session_date: mDate,
      start_time: mStart,
      end_time: mEnd,
      effective_minutes: mins,
      activity_type: mType,
      notes: mNotes,
    });
    await invalidateAll();
    setManualOpen(false);
    setMNotes('');
    toast('Sessão manual registrada', 'success', 'Dashboard, Meu Tempo e Ciclos atualizados.');
    // Material ANPD: oferece as questões do conteúdo do dia da matéria.
    const manualSubject = subjects.find((sub) => sub.id === mSubjectId);
    const anpdSlug = anpdSlugForAtlasName(manualSubject?.name);
    setManualAnpd(
      anpdSlug && manualSubject ? { slug: anpdSlug, nome: manualSubject.name } : null,
    );
  }

  if (loadingSubjects || loadingSessions) {
    return <PageLoader />;
  }

  const heatmapPalette = [
    'var(--bg-elevated)',
    'rgba(16, 185, 129, 0.25)',
    'rgba(16, 185, 129, 0.48)',
    'rgba(16, 185, 129, 0.74)',
    '#10B981',
  ];

  return (
    <div className="space-y-5">
      {/* Barra superior */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-xl bg-[var(--bg-surface)] border border-[var(--border)]">
          {(
            [
              { id: 'dashboard', label: 'Dashboard de Estudos' },
              { id: 'subjects', label: `Matérias & Assuntos (${subjects.length})` },
              { id: 'sessions', label: `Sessões (${completedSessions.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                tab === t.id
                  ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openNewSubject}
            className="atlas-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
          >
            <Plus className="h-3.5 w-3.5" />
            Nova matéria
          </button>
          <button
            type="button"
            disabled={subjects.length === 0}
            onClick={() => {
              setMSubjectId(subjects[0]?.id ?? '');
              setMTopicId('');
              setMCycleId('');
              setMDate(today);
              setManualOpen(true);
            }}
            className="atlas-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <BookOpen className="h-3.5 w-3.5 text-[var(--emerald)]" />
            Registrar sessão manual
          </button>
          <Link
            to="/anpd"
            className="atlas-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
          >
            <ListChecks className="h-3.5 w-3.5 text-[var(--accent)]" />
            Questões ANPD
          </Link>
          <Link
            to="/cronometro"
            className="atlas-btn-primary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
          >
            <Timer className="h-3.5 w-3.5" />
            Abrir cronômetro
          </Link>
        </div>
      </div>

      {manualAnpd && (
        <div className="atlas-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 border-[var(--accent)]/40">
          <div className="min-w-0">
            <p className="font-display text-sm font-bold text-[var(--text-primary)]">
              Sessão de {manualAnpd.nome} registrada
            </p>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              As questões do conteúdo estudado hoje já estão separadas para você praticar.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              to={`/anpd?materia=${manualAnpd.slug}&aba=questoes`}
              className="atlas-btn-primary px-4 py-2.5 text-xs inline-flex items-center gap-1.5"
            >
              <ListChecks className="h-4 w-4" />
              Questões do conteúdo de hoje
            </Link>
            <button
              type="button"
              onClick={() => setManualAnpd(null)}
              className="atlas-btn-secondary px-3 py-2.5 text-xs"
            >
              Agora não
            </button>
          </div>
        </div>
      )}

      {/* ABA 1: DASHBOARD DE ESTUDOS + HEATMAP */}
      {tab === 'dashboard' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <StatCard
              label="Estudado hoje"
              value={formatMinutesHuman(metrics.todayMin)}
              sublabel={`Meta diária: ${formatMinutesHuman(settings?.default_daily_study_minutes ?? 120)}`}
              icon={<Clock className="h-5 w-5" />}
              accentColor="var(--emerald)"
            />
            <StatCard
              label="Na semana"
              value={formatMinutesHuman(metrics.weekMin)}
              sublabel={`${metrics.weeklyGoalPct}% da meta semanal`}
              icon={<Calendar className="h-5 w-5" />}
              accentColor="var(--accent)"
            />
            <StatCard
              label="No mês / Acumulado"
              value={formatMinutesHuman(metrics.monthMin)}
              sublabel={`Total histórico: ${formatMinutesHuman(metrics.totalMin)}`}
              icon={<Layers className="h-5 w-5" />}
              accentColor="var(--violet)"
            />
            <StatCard
              label="Sequência (Streak)"
              value={`${metrics.streaks.current} dia(s)`}
              sublabel={`Recorde: ${metrics.streaks.longest} dia(s) • ${metrics.studiedDaysCount} dias estudados`}
              icon={<Flame className="h-5 w-5" />}
              accentColor="var(--amber)"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            <div className="atlas-card p-4">
              <p className="text-xs text-[var(--text-secondary)]">Média por dia estudado</p>
              <p className="font-mono-num text-xl font-bold mt-1">
                {formatMinutesHuman(metrics.avgDailyMin)}
              </p>
            </div>
            <div className="atlas-card p-4">
              <p className="text-xs text-[var(--text-secondary)]">Total de sessões</p>
              <p className="font-mono-num text-xl font-bold mt-1">{completedSessions.length}</p>
            </div>
            <div className="atlas-card p-4">
              <p className="text-xs text-[var(--text-secondary)]">Matéria com maior dedicação</p>
              <p className="text-base font-bold mt-1 flex items-center gap-2 truncate">
                {metrics.topSubject ? (
                  <>
                    <Award className="h-4 w-4 shrink-0" style={{ color: metrics.topSubject.color }} />
                    <span className="truncate">{metrics.topSubject.name}</span>
                    <span className="font-mono-num text-xs text-[var(--text-muted)]">
                      ({formatMinutesHuman(metrics.topSubject.minutes)})
                    </span>
                  </>
                ) : (
                  <span className="text-[var(--text-muted)] font-normal text-sm">Sem sessões ainda</span>
                )}
              </p>
            </div>
          </div>

          {/* Calendário Heatmap estilo GitHub */}
          <div className="atlas-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold">
                  Calendário de Consistência nos Estudos (últimos 6 meses)
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Clique em qualquer dia para inspecionar as sessões, matérias e assuntos estudados.
                </p>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                <span>Menos</span>
                {heatmapPalette.map((bg, i) => (
                  <span
                    key={i}
                    className="h-3 w-3 rounded-[3px] border border-[var(--border)]"
                    style={{ backgroundColor: bg }}
                  />
                ))}
                <span>Mais</span>
              </div>
            </div>

            <div className="overflow-x-auto pb-2">
              <div className="grid grid-flow-col grid-rows-7 gap-1 w-max">
                {metrics.heatmapDays.map((day) => {
                  const selected = day.date === selectedHeatmapDate;
                  return (
                    <button
                      key={day.date}
                      type="button"
                      onClick={() => setSelectedHeatmapDate(day.date)}
                      title={`${formatDateBR(day.date)}: ${formatMinutesHuman(day.mins)}`}
                      className={`h-3.5 w-3.5 rounded-[3px] transition-transform ${
                        selected ? 'ring-2 ring-[var(--accent)] scale-125' : 'hover:scale-110'
                      }`}
                      style={{ backgroundColor: heatmapPalette[day.level] }}
                    />
                  );
                })}
              </div>
            </div>

            {/* Detalhe do dia selecionado */}
            <div className="p-3.5 rounded-xl bg-[var(--bg-elevated)]/70 border border-[var(--border)]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-[var(--text-primary)]">
                  Registros de {formatDateBR(selectedHeatmapDate)}
                </span>
                <span className="font-mono-num text-xs font-bold text-[var(--emerald)]">
                  Total:{' '}
                  {formatMinutesHuman(
                    selectedDaySessions.reduce((acc, s) => acc + Math.round(s.net_seconds / 60), 0),
                  )}
                </span>
              </div>
              {selectedDaySessions.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">
                  Nenhuma sessão registrada nesta data.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {selectedDaySessions.map((s) => {
                    const subj = subjectMap.get(s.subject_id);
                    const top = s.topic_id ? topicMap.get(s.topic_id) : null;
                    return (
                      <div
                        key={s.id}
                        className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border)] text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold truncate" style={{ color: subj?.color }}>
                            {subj?.name ?? 'Matéria'}
                          </p>
                          <p className="text-[11px] text-[var(--text-muted)] truncate">
                            {top ? top.name : ACTIVITY_TYPE_LABELS[s.activity_type]}
                          </p>
                        </div>
                        <span className="font-mono-num font-bold shrink-0">
                          {formatMinutesHuman(Math.round(s.net_seconds / 60))}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Gráficos Reais */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="atlas-card p-5">
              <h3 className="font-display text-sm font-bold mb-4">Horas de Estudo por Dia (14 dias)</h3>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={metrics.last14Days}>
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
                    <Bar dataKey="horas" name="Horas" fill="#10B981" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="atlas-card p-5">
              <h3 className="font-display text-sm font-bold mb-4">
                Semana Atual vs. Meta Semanal por Matéria
              </h3>
              {metrics.subjectChart.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-16 text-center">
                  Cadastre matérias para acompanhar o comparativo de metas.
                </p>
              ) : (
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={metrics.subjectChart}>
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
                      <Bar dataKey="metaSemanaHoras" name="Meta semanal (h)" fill="#334155" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="semanaHoras" name="Estudado na semana (h)" fill="#38BDF8" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="atlas-card p-5">
              <h3 className="font-display text-sm font-bold mb-4">Distribuição por Tipo de Atividade</h3>
              {metrics.typeChart.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-16 text-center">
                  Nenhuma sessão registrada para exibir distribuição por tipo.
                </p>
              ) : (
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={metrics.typeChart}
                        dataKey="horas"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={52}
                        outerRadius={84}
                        paddingAngle={3}
                      >
                        {metrics.typeChart.map((_, idx) => (
                          <Cell key={idx} fill={SUBJECT_COLORS[idx % SUBJECT_COLORS.length]} />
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
              )}
            </div>

            <div className="atlas-card p-5">
              <h3 className="font-display text-sm font-bold mb-4">Assuntos Mais Estudados</h3>
              {metrics.topicChart.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-16 text-center">
                  Vincule assuntos às suas sessões para visualizar o tempo detalhado por assunto.
                </p>
              ) : (
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={metrics.topicChart} layout="vertical">
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis type="number" tick={{ fill: 'var(--text-muted)', fontSize: 11 }} unit="h" />
                      <YAxis
                        type="category"
                        dataKey="name"
                        width={115}
                        tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: 'var(--bg-card)',
                          borderColor: 'var(--border)',
                          borderRadius: 10,
                          fontSize: 12,
                        }}
                      />
                      <Bar dataKey="horas" name="Horas" fill="#A78BFA" radius={[0, 6, 6, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ABA 2: MATÉRIAS E ASSUNTOS */}
      {tab === 'subjects' && (
        subjects.length === 0 ? (
          <EmptyState
            icon={<BookOpen className="h-6 w-6" />}
            title="Nenhuma matéria cadastrada"
            description="Cadastre suas disciplinas (ex.: Português, Direito Constitucional, Programação) com metas semanais e mensais."
            action={
              <button type="button" onClick={openNewSubject} className="atlas-btn-primary px-4 py-2 text-xs">
                Cadastrar primeira matéria
              </button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {subjects.map((subj) => {
              const subjTopics = topics.filter((t) => t.subject_id === subj.id);
              const totalSubjMin = completedSessions
                .filter((s) => s.subject_id === subj.id)
                .reduce((acc, s) => acc + Math.round(s.net_seconds / 60), 0);
              const weekSubjMin = completedSessions
                .filter(
                  (s) =>
                    s.subject_id === subj.id &&
                    s.session_date >= weekBounds.start &&
                    s.session_date <= weekBounds.end,
                )
                .reduce((acc, s) => acc + Math.round(s.net_seconds / 60), 0);
              const weekPct =
                subj.weekly_goal_minutes > 0
                  ? Math.min(100, Math.round((weekSubjMin / subj.weekly_goal_minutes) * 100))
                  : 0;

              return (
                <div key={subj.id} className="atlas-card p-5 space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span
                        className="h-3.5 w-3.5 rounded-full mt-1 shrink-0"
                        style={{ backgroundColor: subj.color }}
                      />
                      <div className="min-w-0">
                        <h3 className="font-display text-base font-bold truncate">{subj.name}</h3>
                        {subj.description && (
                          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                            {subj.description}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Link
                        to={`/cronometro?subjectId=${subj.id}`}
                        className="p-1.5 rounded-lg text-[var(--emerald)] hover:bg-[var(--emerald-soft)]"
                        title="Iniciar cronômetro desta matéria"
                      >
                        <Timer className="h-4 w-4" />
                      </Link>
                      <button
                        type="button"
                        onClick={() => openEditSubject(subj)}
                        className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                        title="Editar matéria"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await archiveSubject(subj.id);
                          await invalidateAll();
                          toast('Matéria arquivada', 'info', 'Histórico de sessões preservado.');
                        }}
                        className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--rose)]"
                        title="Arquivar matéria"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Progresso da meta semanal */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-mono-num">
                      <span className="text-[var(--text-secondary)]">
                        Semana: {formatMinutesHuman(weekSubjMin)} /{' '}
                        {formatMinutesHuman(subj.weekly_goal_minutes)}
                      </span>
                      <span className="font-bold" style={{ color: subj.color }}>
                        {weekPct}%
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${weekPct}%`, backgroundColor: subj.color }}
                      />
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)] font-mono-num">
                      Total acumulado: {formatMinutesHuman(totalSubjMin)} • Meta mensal:{' '}
                      {formatMinutesHuman(subj.monthly_goal_minutes)}
                    </p>
                  </div>

                  {/* Assuntos da matéria */}
                  <div className="pt-3 border-t border-[var(--border)] space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[var(--text-secondary)]">
                        Assuntos ({subjTopics.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setTopicSubjectId(topicSubjectId === subj.id ? null : subj.id);
                          setNewTopicName('');
                        }}
                        className="text-xs font-semibold text-[var(--accent)] hover:underline inline-flex items-center gap-1"
                      >
                        <Plus className="h-3 w-3" />
                        Assunto
                      </button>
                    </div>

                    {topicSubjectId === subj.id && (
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={newTopicName}
                          onChange={(e) => setNewTopicName(e.target.value)}
                          placeholder="Nome do assunto..."
                          onKeyDown={(e) => e.key === 'Enter' && void handleAddTopic(subj.id)}
                          className="atlas-input flex-1 px-2.5 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => void handleAddTopic(subj.id)}
                          className="atlas-btn-primary px-3 py-1.5 text-xs"
                        >
                          Salvar
                        </button>
                      </div>
                    )}

                    {subjTopics.length === 0 ? (
                      <p className="text-xs text-[var(--text-muted)]">
                        Nenhum assunto cadastrado ainda.
                      </p>
                    ) : (
                      <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                        {subjTopics.map((topic) => (
                          <div
                            key={topic.id}
                            className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)]/60 border border-[var(--border)] text-xs"
                          >
                            <span className="truncate text-[var(--text-primary)]">{topic.name}</span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <select
                                value={topic.status}
                                onChange={async (e) => {
                                  if (!user) return;
                                  await saveStudyTopic(user.id, {
                                    id: topic.id,
                                    subject_id: subj.id,
                                    name: topic.name,
                                    status: e.target.value as TopicStatus,
                                    sort_order: topic.sort_order,
                                  });
                                  await invalidateAll();
                                }}
                                className="atlas-input px-1.5 py-0.5 text-[11px]"
                                style={{ color: TOPIC_STATUS_LABELS[topic.status].color }}
                              >
                                {Object.entries(TOPIC_STATUS_LABELS).map(([k, v]) => (
                                  <option key={k} value={k}>
                                    {v.label}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={async () => {
                                  await archiveStudyTopic(topic.id);
                                  await invalidateAll();
                                }}
                                className="text-[var(--text-muted)] hover:text-[var(--rose)]"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {/* ABA 3: HISTÓRICO DE SESSÕES */}
      {tab === 'sessions' && (
        completedSessions.length === 0 ? (
          <EmptyState
            icon={<Clock className="h-6 w-6" />}
            title="Nenhuma sessão de estudo registrada"
            description="Use o cronômetro ou registre uma sessão manualmente para construir seu histórico real."
          />
        ) : (
          <div className="atlas-card overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border)] text-[var(--text-muted)] uppercase text-[10px]">
                <tr>
                  <th className="py-3 px-4">Data</th>
                  <th className="py-3 px-4">Matéria / Assunto</th>
                  <th className="py-3 px-4">Atividade</th>
                  <th className="py-3 px-4">Modo</th>
                  <th className="py-3 px-4">Tempo Líquido</th>
                  <th className="py-3 px-4">Observações</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {completedSessions.map((s) => {
                  const subj = subjectMap.get(s.subject_id);
                  const top = s.topic_id ? topicMap.get(s.topic_id) : null;
                  return (
                    <tr key={s.id} className="hover:bg-[var(--bg-hover)]">
                      <td className="py-3 px-4 font-mono-num whitespace-nowrap">
                        {formatDateBR(s.session_date)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: subj?.color ?? '#10B981' }}
                          />
                          <div>
                            <p className="font-semibold text-[var(--text-primary)]">
                              {subj?.name ?? 'Matéria'}
                            </p>
                            {top && <p className="text-[11px] text-[var(--text-muted)]">{top.name}</p>}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">{ACTIVITY_TYPE_LABELS[s.activity_type]}</td>
                      <td className="py-3 px-4 capitalize">
                        {s.mode === 'stopwatch'
                          ? 'Cronômetro'
                          : s.mode === 'pomodoro'
                            ? `Pomodoro (${s.pomodoro_cycles_completed})`
                            : 'Manual'}
                      </td>
                      <td className="py-3 px-4 font-mono-num font-bold text-[var(--emerald)]">
                        {formatMinutesHuman(Math.round(s.net_seconds / 60))}
                      </td>
                      <td className="py-3 px-4 text-[var(--text-secondary)] max-w-xs truncate">
                        {s.notes || '—'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={async () => {
                            await softDeleteStudySession(s.id);
                            await invalidateAll();
                            toast('Sessão arquivada', 'info');
                          }}
                          className="text-[var(--text-muted)] hover:text-[var(--rose)] p-1"
                          title="Remover sessão"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      )}

      {/* Modal Matéria */}
      <Modal
        open={subjectModalOpen}
        onClose={() => setSubjectModalOpen(false)}
        title={editingSubject ? 'Editar Matéria' : 'Nova Matéria de Estudo'}
      >
        <form onSubmit={handleSaveSubject} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Nome da matéria *
            </label>
            <input
              type="text"
              value={subjName}
              onChange={(e) => setSubjName(e.target.value)}
              placeholder="Ex.: Direito Constitucional, Português, Programação..."
              required
              className="atlas-input w-full px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Descrição (opcional)
            </label>
            <textarea
              rows={2}
              value={subjDesc}
              onChange={(e) => setSubjDesc(e.target.value)}
              className="atlas-input w-full px-3 py-2 text-sm resize-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Meta semanal (horas)
              </label>
              <input
                type="number"
                step="0.5"
                min={0}
                value={subjWeeklyHours}
                onChange={(e) => setSubjWeeklyHours(e.target.value)}
                className="atlas-input w-full px-3 py-2 text-sm font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Meta mensal (horas)
              </label>
              <input
                type="number"
                step="1"
                min={0}
                value={subjMonthlyHours}
                onChange={(e) => setSubjMonthlyHours(e.target.value)}
                className="atlas-input w-full px-3 py-2 text-sm font-mono-num"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Cor
              </label>
              <div className="flex flex-wrap gap-1.5">
                {SUBJECT_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setSubjColor(c)}
                    className={`h-6 w-6 rounded-full border-2 ${
                      subjColor === c ? 'border-white scale-110' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Status
              </label>
              <select
                value={subjStatus}
                onChange={(e) => setSubjStatus(e.target.value as SubjectStatus)}
                className="atlas-input w-full px-3 py-2 text-sm"
              >
                <option value="active">Ativa</option>
                <option value="paused">Pausada</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSubjectModalOpen(false)}
              className="atlas-btn-secondary px-4 py-2 text-xs"
            >
              Cancelar
            </button>
            <button type="submit" className="atlas-btn-primary px-4 py-2 text-xs">
              Salvar matéria
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Sessão Manual */}
      <Modal
        open={manualOpen}
        onClose={() => setManualOpen(false)}
        title="Registrar Sessão de Estudo Manual"
        subtitle="Atualiza automaticamente o histórico da matéria, o ciclo vinculado, Meu Tempo e Dashboard."
      >
        <form onSubmit={handleManualSessionSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Matéria *
              </label>
              <select
                value={mSubjectId}
                onChange={(e) => {
                  setMSubjectId(e.target.value);
                  setMTopicId('');
                }}
                required
                className="atlas-input w-full px-3 py-2 text-sm"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Assunto
              </label>
              <select
                value={mTopicId}
                onChange={(e) => setMTopicId(e.target.value)}
                className="atlas-input w-full px-3 py-2 text-sm"
              >
                <option value="">Geral</option>
                {topics
                  .filter((t) => t.subject_id === mSubjectId)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="col-span-2 sm:col-span-1">
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Data
              </label>
              <input
                type="date"
                value={mDate}
                onChange={(e) => setMDate(e.target.value)}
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
                value={mStart}
                onChange={(e) => {
                  setMStart(e.target.value);
                  const diff = diffMinutesBetweenTimes(e.target.value, mEnd);
                  if (diff) setMEffective(String(diff));
                }}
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
                value={mEnd}
                onChange={(e) => {
                  setMEnd(e.target.value);
                  const diff = diffMinutesBetweenTimes(mStart, e.target.value);
                  if (diff) setMEffective(String(diff));
                }}
                required
                className="atlas-input w-full px-2.5 py-2 text-xs font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Efetivo (min)
              </label>
              <input
                type="number"
                min={1}
                max={960}
                value={mEffective}
                onChange={(e) => setMEffective(e.target.value)}
                required
                className="atlas-input w-full px-2.5 py-2 text-xs font-mono-num"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Tipo de atividade
              </label>
              <select
                value={mType}
                onChange={(e) => setMType(e.target.value as StudyActivityType)}
                className="atlas-input w-full px-3 py-2 text-sm"
              >
                {Object.entries(ACTIVITY_TYPE_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Ciclo de Estudos (opcional)
              </label>
              <select
                value={mCycleId}
                onChange={(e) => setMCycleId(e.target.value)}
                className="atlas-input w-full px-3 py-2 text-sm"
              >
                <option value="">Nenhum</option>
                {cycles
                  .filter((c) => c.status === 'active')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Observações
            </label>
            <textarea
              rows={2}
              value={mNotes}
              onChange={(e) => setMNotes(e.target.value)}
              className="atlas-input w-full px-3 py-2 text-sm resize-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setManualOpen(false)}
              className="atlas-btn-secondary px-4 py-2 text-xs"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="atlas-btn-primary px-4 py-2 text-xs inline-flex items-center gap-1.5"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Registrar sessão
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
