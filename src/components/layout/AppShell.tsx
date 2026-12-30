import React, { useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  LayoutDashboard,
  CheckSquare,
  Calendar,
  Clock,
  BookOpen,
  Repeat,
  GraduationCap,
  ClipboardList,
  NotebookText,
  Timer,
  Target,
  BarChart3,
  History,
  FileSpreadsheet,
  Bell,
  Settings,
  Sun,
  Moon,
  Menu,
  X,
  Cloud,
  CloudOff,
  RefreshCw,
  AlertTriangle,
  LogOut,
  Play,
  Pause,
} from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { useSyncStore, flushOfflineSyncQueue } from '@/lib/syncEngine';
import { supabase } from '@/lib/supabase';
import { formatDateBR, formatSecondsClock, getTodayISO } from '@/lib/dates';
import { APP_VERSION_LABEL, APP_VERSION_TITLE } from '@/lib/appVersion';
import {
  pauseLiveStudySession,
  resumeLiveStudySession,
} from '@/features/studies/studiesApi';
import { toast } from '@/components/ui/Primitives';
import type { StudySession } from '@/types/database';

export interface NavItem {
  to: string;
  label: string;
  shortLabel: string;
  icon: React.ReactNode;
  section: 'overview' | 'organization' | 'studies' | 'analytics' | 'system';
}

export const NAV_ITEMS: NavItem[] = [
  {
    to: '/',
    label: 'Dashboard',
    shortLabel: 'Início',
    icon: <LayoutDashboard className="h-4 w-4" />,
    section: 'overview',
  },
  {
    to: '/meu-tempo',
    label: 'Meu Tempo',
    shortLabel: 'Tempo',
    icon: <Clock className="h-4 w-4" />,
    section: 'overview',
  },
  {
    to: '/revisao-semanal',
    label: 'Resumo da Semana',
    shortLabel: 'Semana',
    icon: <FileSpreadsheet className="h-4 w-4" />,
    section: 'overview',
  },
  {
    to: '/tarefas',
    label: 'Tarefas',
    shortLabel: 'Tarefas',
    icon: <CheckSquare className="h-4 w-4" />,
    section: 'organization',
  },
  {
    to: '/agenda',
    label: 'Agenda',
    shortLabel: 'Agenda',
    icon: <Calendar className="h-4 w-4" />,
    section: 'organization',
  },
  {
    to: '/estudos',
    label: 'Estudos',
    shortLabel: 'Estudos',
    icon: <BookOpen className="h-4 w-4" />,
    section: 'studies',
  },
  {
    to: '/ciclos',
    label: 'Ciclos de Estudos',
    shortLabel: 'Ciclos',
    icon: <Repeat className="h-4 w-4" />,
    section: 'studies',
  },
  {
    to: '/anpd',
    label: 'Questões ANPD',
    shortLabel: 'ANPD',
    icon: <GraduationCap className="h-4 w-4" />,
    section: 'studies',
  },
  {
    to: '/simulados',
    label: 'Simulados',
    shortLabel: 'Simulados',
    icon: <ClipboardList className="h-4 w-4" />,
    section: 'studies',
  },
  {
    to: '/resumos',
    label: 'Resumos',
    shortLabel: 'Resumos',
    icon: <NotebookText className="h-4 w-4" />,
    section: 'studies',
  },
  {
    to: '/cronometro',
    label: 'Cronômetro',
    shortLabel: 'Timer',
    icon: <Timer className="h-4 w-4" />,
    section: 'studies',
  },
  {
    to: '/metas',
    label: 'Metas',
    shortLabel: 'Metas',
    icon: <Target className="h-4 w-4" />,
    section: 'analytics',
  },
  {
    to: '/relatorios',
    label: 'Relatórios',
    shortLabel: 'Relatórios',
    icon: <BarChart3 className="h-4 w-4" />,
    section: 'analytics',
  },
  {
    to: '/historico',
    label: 'Histórico',
    shortLabel: 'Histórico',
    icon: <History className="h-4 w-4" />,
    section: 'analytics',
  },
  {
    to: '/notificacoes',
    label: 'Notificações',
    shortLabel: 'Alertas',
    icon: <Bell className="h-4 w-4" />,
    section: 'system',
  },
  {
    to: '/configuracoes',
    label: 'Configurações',
    shortLabel: 'Ajustes',
    icon: <Settings className="h-4 w-4" />,
    section: 'system',
  },
];

const SECTION_LABELS: Record<NavItem['section'], string> = {
  overview: 'Visão Geral',
  organization: 'Organização',
  studies: 'Estudos',
  analytics: 'Desempenho',
  system: 'Sistema',
};

const MOBILE_PRIMARY_ROUTES = ['/', '/tarefas', '/meu-tempo', '/cronometro', '/estudos'];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, profile, resolvedTheme, setThemeMode, signOutLocal } = useAuth();
  const { status, pendingCount, isOnline } = useSyncStore();
  const queryClient = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [tickNow, setTickNow] = useState(() => Date.now());
  const [timerToggleBusy, setTimerToggleBusy] = useState(false);

  const currentNav = NAV_ITEMS.find((n) => n.to === location.pathname) ?? NAV_ITEMS[0];

  // Contagem de notificações não lidas
  const { data: unreadCount = 0 } = useQuery({
    queryKey: ['notifications', 'unread-count', user?.id],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const { count } = await supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .is('read_at', null);
      return count ?? 0;
    },
  });

  // Sessão ativa do cronômetro para exibir barra flutuante em qualquer tela
  const { data: activeTimerData } = useQuery({
    queryKey: ['active_study_session', user?.id],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const { data: session } = await supabase
        .from('study_sessions')
        .select('*, subjects(name, color)')
        .in('status', ['running', 'paused'])
        .is('deleted_at', null)
        .maybeSingle();
      if (!session) return null;
      const { data: pauses } = await supabase
        .from('study_session_pauses')
        .select('*')
        .eq('session_id', session.id);
      return {
        session: session as StudySession & { subjects?: { name: string; color: string } | null },
        pauses: pauses ?? [],
      };
    },
  });

  React.useEffect(() => {
    if (!activeTimerData || activeTimerData.session.status !== 'running') return;
    const id = window.setInterval(() => setTickNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [activeTimerData]);

  const activeElapsedSeconds = React.useMemo(() => {
    if (!activeTimerData) return 0;
    const { session, pauses } = activeTimerData;
    const startMs = new Date(session.started_at).getTime();
    const openPause = pauses.find((p) => !p.resumed_at);
    const refMs =
      session.status === 'paused' && openPause
        ? new Date(openPause.paused_at).getTime()
        : tickNow;
    const closedPausesSec = pauses.reduce((acc, p) => {
      if (!p.resumed_at) return acc;
      const d = Math.max(
        0,
        Math.floor((new Date(p.resumed_at).getTime() - new Date(p.paused_at).getTime()) / 1000),
      );
      return acc + d;
    }, 0);
    return Math.max(0, Math.floor((refMs - startMs) / 1000) - closedPausesSec);
  }, [activeTimerData, tickNow]);

  // Pausar/retomar direto pela pílula flutuante, com a mesma lógica da página do cronômetro
  async function handleToggleActiveTimer() {
    if (!user || !activeTimerData || timerToggleBusy) return;
    setTimerToggleBusy(true);
    try {
      if (activeTimerData.session.status === 'running') {
        await pauseLiveStudySession(user.id, activeTimerData.session);
      } else {
        await resumeLiveStudySession(activeTimerData.session, activeTimerData.pauses);
      }
      await queryClient.invalidateQueries({ queryKey: ['active_study_session'] });
    } catch (err) {
      toast(
        activeTimerData.session.status === 'running' ? 'Erro ao pausar' : 'Erro ao retomar',
        'error',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setTimerToggleBusy(false);
    }
  }

  const syncBadge = (() => {
    if (!isOnline || status === 'offline') {
      return {
        icon: <CloudOff className="h-3.5 w-3.5" />,
        label: pendingCount > 0 ? `Offline (${pendingCount} pendente${pendingCount > 1 ? 's' : ''})` : 'Offline',
        cls: 'bg-[var(--amber-soft)] text-[var(--amber)]',
      };
    }
    if (status === 'syncing') {
      return {
        icon: <RefreshCw className="h-3.5 w-3.5 animate-spin" />,
        label: 'Sincronizando',
        cls: 'bg-[var(--accent-soft)] text-[var(--accent)]',
      };
    }
    if (status === 'error') {
      return {
        icon: <AlertTriangle className="h-3.5 w-3.5" />,
        label: 'Erro de sync',
        cls: 'bg-[var(--rose-soft)] text-[var(--rose)]',
      };
    }
    return {
      icon: <Cloud className="h-3.5 w-3.5" />,
      label: pendingCount > 0 ? `${pendingCount} pendente` : 'Nuvem ativa',
      cls: 'bg-[var(--emerald-soft)] text-[var(--emerald)]',
    };
  })();

  const groupedSections: Array<NavItem['section']> = [
    'overview',
    'organization',
    'studies',
    'analytics',
    'system',
  ];

  const initials = (profile?.full_name || user?.email || 'AT')
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() ?? '')
    .join('');

  const renderSidebarLinks = (onNavigate?: () => void) => (
    <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
      {groupedSections.map((section) => {
        const items = NAV_ITEMS.filter((i) => i.section === section);
        return (
          <div key={section}>
            <p className="px-3 mb-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              {SECTION_LABELS[section]}
            </p>
            <div className="space-y-0.5">
              {items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    `flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-[13px] font-medium transition-colors ${
                      isActive
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                    }`
                  }
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.to === '/notificacoes' && unreadCount > 0 && (
                    <span className="font-mono-num text-[11px] font-bold px-1.5 py-0.5 rounded-full bg-[var(--rose)] text-white">
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                  {item.to === '/cronometro' && activeTimerData && (
                    <span className="h-2 w-2 rounded-full bg-[var(--emerald)] animate-pulse-soft shrink-0" />
                  )}
                </NavLink>
              ))}
            </div>
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen flex bg-[var(--bg-app)] text-[var(--text-primary)]">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:flex lg:flex-col w-[var(--sidebar-w)] shrink-0 border-r border-[var(--border)] bg-[var(--bg-surface)] sticky top-0 h-screen">
        <div className="h-[var(--topbar-h)] px-4 flex items-center gap-2.5 border-b border-[var(--border)]">
          <img src={`${import.meta.env.BASE_URL}icons/atlas-icon.svg`} alt="ATLAS" className="h-8 w-8 rounded-lg" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-display text-lg font-extrabold tracking-tight leading-none">
                ATLAS
              </span>
              <span
                title={APP_VERSION_TITLE}
                className="font-mono-num text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-[var(--accent-soft)] text-[var(--accent)] leading-none shrink-0"
              >
                {APP_VERSION_LABEL}
              </span>
            </div>
            <span className="text-[11px] text-[var(--text-muted)] block mt-0.5">Rotina & Estudos</span>
          </div>
        </div>

        {renderSidebarLinks()}

        <div className="p-3 border-t border-[var(--border)]">
          <div className="flex items-center gap-2.5 p-2 rounded-xl bg-[var(--bg-elevated)]/70">
            {profile?.avatar_url ? (
              <img
                src={profile.avatar_url}
                alt={profile.full_name}
                className="h-9 w-9 rounded-full object-cover border border-[var(--border)] shrink-0"
              />
            ) : (
              <div className="h-9 w-9 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] font-display font-bold text-xs flex items-center justify-center shrink-0">
                {initials}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                {profile?.full_name || 'Usuário ATLAS'}
              </p>
              <p className="text-[11px] text-[var(--text-muted)] truncate">{user?.email}</p>
            </div>
            <button
              type="button"
              onClick={() => void signOutLocal()}
              title="Sair deste dispositivo"
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--rose)] hover:bg-[var(--rose-soft)] transition-colors"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex bg-black/60 backdrop-blur-[2px]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setDrawerOpen(false);
          }}
        >
          <div className="w-72 max-w-[85vw] h-full bg-[var(--bg-surface)] border-r border-[var(--border)] flex flex-col">
            <div className="h-[var(--topbar-h)] px-4 flex items-center justify-between border-b border-[var(--border)]">
              <div className="flex items-center gap-2.5">
                <img src={`${import.meta.env.BASE_URL}icons/atlas-icon.svg`} alt="ATLAS" className="h-8 w-8 rounded-lg" />
                <div className="flex items-center gap-1.5">
                  <span className="font-display text-lg font-extrabold leading-none">ATLAS</span>
                  <span
                    title={APP_VERSION_TITLE}
                    className="font-mono-num text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-[var(--accent-soft)] text-[var(--accent)] leading-none shrink-0"
                  >
                    {APP_VERSION_LABEL}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="p-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                aria-label="Fechar menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderSidebarLinks(() => setDrawerOpen(false))}
            <div className="p-3 border-t border-[var(--border)]">
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  void signOutLocal();
                }}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-semibold text-[var(--rose)] bg-[var(--rose-soft)]"
              >
                <LogOut className="h-4 w-4" />
                Encerrar sessão neste aparelho
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Área Principal */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-[var(--topbar-h)] px-4 sm:px-6 flex items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--bg-surface)]/90 backdrop-blur-md">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              aria-label="Abrir navegação"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-base sm:text-lg font-bold text-[var(--text-primary)] truncate">
                {currentNav.label}
              </h1>
              <p className="text-[11px] text-[var(--text-muted)] font-mono-num hidden sm:block">
                {formatDateBR(getTodayISO(profile?.timezone))} • {profile?.timezone || 'America/Sao_Paulo'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5">
            {/* Pílula do Cronômetro Ativo em qualquer módulo */}
            {activeTimerData && (
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[var(--emerald-soft)] border border-[var(--emerald)]/30 text-[var(--emerald)] text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => void handleToggleActiveTimer()}
                  disabled={timerToggleBusy}
                  className="flex items-center justify-center hover:opacity-80 transition-opacity disabled:opacity-50"
                  title={
                    activeTimerData.session.status === 'running'
                      ? 'Pausar cronômetro'
                      : 'Retomar cronômetro'
                  }
                  aria-label={
                    activeTimerData.session.status === 'running'
                      ? 'Pausar cronômetro'
                      : 'Retomar cronômetro'
                  }
                >
                  {activeTimerData.session.status === 'running' ? (
                    <Pause className="h-3 w-3" />
                  ) : (
                    <Play className="h-3 w-3 fill-current" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/cronometro')}
                  className="flex items-center gap-2 hover:opacity-90 transition-opacity"
                  title="Abrir cronômetro ativo"
                >
                  <span className="hidden md:inline max-w-[110px] truncate">
                    {activeTimerData.session.subjects?.name ?? 'Estudo'}
                  </span>
                  <span className="font-mono-num">{formatSecondsClock(activeElapsedSeconds)}</span>
                </button>
              </div>
            )}

            {/* Status de Sincronização */}
            <button
              type="button"
              onClick={() => {
                void flushOfflineSyncQueue(queryClient);
                void queryClient.invalidateQueries();
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-medium ${syncBadge.cls}`}
              title="Clique para forçar sincronização com a nuvem"
            >
              {syncBadge.icon}
              <span className="hidden sm:inline">{syncBadge.label}</span>
            </button>

            {/* Alternador Claro/Escuro */}
            <button
              type="button"
              onClick={() => void setThemeMode(resolvedTheme === 'dark' ? 'light' : 'dark')}
              className="p-2 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
              title={resolvedTheme === 'dark' ? 'Alternar para tema claro' : 'Alternar para tema escuro'}
              aria-label="Alternar tema"
            >
              {resolvedTheme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {/* Central de Notificações */}
            <button
              type="button"
              onClick={() => navigate('/notificacoes')}
              className="relative p-2 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
              aria-label="Notificações"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 h-4 min-w-[16px] px-1 rounded-full bg-[var(--rose)] text-[10px] font-bold text-white flex items-center justify-center">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 py-5 pb-24 lg:pb-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Navegação Inferior Mobile */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[var(--border)] bg-[var(--bg-surface)]/95 backdrop-blur-md px-1 py-1.5 grid grid-cols-5">
        {MOBILE_PRIMARY_ROUTES.map((route) => {
          const item = NAV_ITEMS.find((n) => n.to === route)!;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-0.5 py-1 rounded-lg text-[10px] font-medium ${
                  isActive ? 'text-[var(--accent)] font-semibold' : 'text-[var(--text-secondary)]'
                }`
              }
            >
              {item.icon}
              <span>{item.shortLabel}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
