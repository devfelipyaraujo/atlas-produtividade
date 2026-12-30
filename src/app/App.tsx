import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { AuthProvider, useAuth } from '@/features/auth/AuthContext';
import { AuthPage } from '@/features/auth/AuthPage';
import { AppShell } from '@/components/layout/AppShell';
import { PageLoader, ToastViewport } from '@/components/ui/Primitives';
import { useTasks } from '@/features/tasks/tasksApi';
import { useStudySessions } from '@/features/studies/studiesApi';
import { evaluateAndDispatchAlerts } from '@/features/notifications/notificationEngine';

// Carregamento sob demanda (code-splitting por módulo para conexões rápidas e lentas)
const DashboardPage = lazy(() =>
  import('@/features/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);
const TasksPage = lazy(() =>
  import('@/features/tasks/TasksPage').then((m) => ({ default: m.TasksPage })),
);
const AgendaPage = lazy(() =>
  import('@/features/agenda/AgendaPage').then((m) => ({ default: m.AgendaPage })),
);
const MyTimePage = lazy(() =>
  import('@/features/my-time/MyTimePage').then((m) => ({ default: m.MyTimePage })),
);
const StudiesPage = lazy(() =>
  import('@/features/studies/StudiesPage').then((m) => ({ default: m.StudiesPage })),
);
const CyclesPage = lazy(() =>
  import('@/features/cycles/CyclesPage').then((m) => ({ default: m.CyclesPage })),
);
const TimerPage = lazy(() =>
  import('@/features/timer/TimerPage').then((m) => ({ default: m.TimerPage })),
);
const AnpdPage = lazy(() =>
  import('@/features/anpd/AnpdPage').then((m) => ({ default: m.AnpdPage })),
);
const SimuladosPage = lazy(() =>
  import('@/features/simulados/SimuladosPage').then((m) => ({ default: m.SimuladosPage })),
);
const ResumosPage = lazy(() =>
  import('@/features/resumos/ResumosPage').then((m) => ({ default: m.ResumosPage })),
);
const GoalsPage = lazy(() =>
  import('@/features/goals/GoalsPage').then((m) => ({ default: m.GoalsPage })),
);
const ReportsPage = lazy(() =>
  import('@/features/reports/ReportsPage').then((m) => ({ default: m.ReportsPage })),
);
const HistoryPage = lazy(() =>
  import('@/features/history/HistoryPage').then((m) => ({ default: m.HistoryPage })),
);
const WeeklyReviewPage = lazy(() =>
  import('@/features/weekly-review/WeeklyReviewPage').then((m) => ({ default: m.WeeklyReviewPage })),
);
const NotificationsPage = lazy(() =>
  import('@/features/notifications/NotificationsPage').then((m) => ({
    default: m.NotificationsPage,
  })),
);
const SettingsPage = lazy(() =>
  import('@/features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30 * 1000,
      gcTime: 10 * 60 * 1000,
      retry: 1,
      refetchOnWindowFocus: true,
    },
  },
});

function BackgroundAlertMonitor() {
  const { user, profile, settings, notificationPrefs } = useAuth();
  const qc = useQueryClient();
  const { data: tasks = [] } = useTasks(user?.id);
  const { data: sessions = [] } = useStudySessions(user?.id);

  useEffect(() => {
    if (!user?.id || !notificationPrefs || !navigator.onLine) return;

    const runCheck = () => {
      if (!navigator.onLine) return;
      void evaluateAndDispatchAlerts({
        userId: user.id,
        prefs: notificationPrefs,
        tasks,
        sessions,
        dailyStudyTargetMinutes: settings?.default_daily_study_minutes ?? 120,
        timeZone: profile?.timezone,
      }).then((created) => {
        if (created > 0) {
          void qc.invalidateQueries({ queryKey: ['notifications'] });
        }
      });
    };

    const initialTimer = window.setTimeout(runCheck, 4000);
    const interval = window.setInterval(runCheck, 3 * 60 * 1000);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
    };
  }, [user?.id, notificationPrefs, tasks, sessions, settings?.default_daily_study_minutes, profile?.timezone, qc]);

  return null;
}

function AndroidBackButtonHandler() {
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    window.__atlasHandleBackButton = () => {
      if (location.pathname !== '/') {
        navigate(-1);
        return 'HANDLED';
      }
      return 'ALLOW_EXIT';
    };
    return () => {
      window.__atlasHandleBackButton = undefined;
    };
  }, [location.pathname, navigate]);

  return null;
}

function AuthenticatedApp() {
  const { session, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-app)]">
        <PageLoader label="Conectando ao ATLAS na nuvem..." />
      </div>
    );
  }

  if (!session) {
    return <AuthPage />;
  }

  return (
    <AppShell>
      <AndroidBackButtonHandler />
      <BackgroundAlertMonitor />
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/tarefas" element={<TasksPage />} />
          <Route path="/agenda" element={<AgendaPage />} />
          <Route path="/meu-tempo" element={<MyTimePage />} />
          <Route path="/estudos" element={<StudiesPage />} />
          <Route path="/ciclos" element={<CyclesPage />} />
          <Route path="/cronometro" element={<TimerPage />} />
          <Route path="/anpd" element={<AnpdPage />} />
          <Route path="/simulados" element={<SimuladosPage />} />
          <Route path="/resumos" element={<ResumosPage />} />
          <Route path="/metas" element={<GoalsPage />} />
          <Route path="/relatorios" element={<ReportsPage />} />
          <Route path="/historico" element={<HistoryPage />} />
          <Route path="/revisao-semanal" element={<WeeklyReviewPage />} />
          <Route path="/notificacoes" element={<NotificationsPage />} />
          <Route path="/configuracoes" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </AppShell>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <AuthProvider>
          <AuthenticatedApp />
          <ToastViewport />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;
