import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { clearUserLocalData } from '@/lib/db';
import { registerCurrentDevice, startRealtimeSync } from '@/lib/syncEngine';
import { detectDeviceInfo } from '@/lib/device';
import { toast } from '@/components/ui/Primitives';
import type {
  Profile,
  ProductivitySettings,
  NotificationPreferences,
  ThemeMode,
} from '@/types/database';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  settings: ProductivitySettings | null;
  notificationPrefs: NotificationPreferences | null;
  loading: boolean;
  resolvedTheme: 'dark' | 'light';
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => Promise<void>;
  refreshProfile: () => Promise<void>;
  signOutLocal: () => Promise<void>;
  signOutOthers: () => Promise<void>;
  signOutGlobal: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const LOCAL_THEME_KEY = 'atlas_theme_cache_v1';

function resolveEffectiveTheme(mode: ThemeMode): 'dark' | 'light' {
  if (mode === 'system') {
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: light)').matches) {
      return 'light';
    }
    return 'dark';
  }
  return mode;
}

function applyThemeToDom(mode: ThemeMode): 'dark' | 'light' {
  const resolved = resolveEffectiveTheme(mode);
  document.documentElement.setAttribute('data-theme', resolved);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', resolved === 'dark' ? '#090D16' : '#F1F5F9');
  }
  try {
    localStorage.setItem(LOCAL_THEME_KEY, mode);
  } catch {
    // ignore storage quota errors
  }
  return resolved;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [settings, setSettings] = useState<ProductivitySettings | null>(null);
  const [notificationPrefs, setNotificationPrefs] = useState<NotificationPreferences | null>(null);
  const [loading, setLoading] = useState(true);
  const [themeMode, setThemeModeState] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_THEME_KEY) as ThemeMode | null;
      return saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'dark';
    } catch {
      return 'dark';
    }
  });
  const [resolvedTheme, setResolvedTheme] = useState<'dark' | 'light'>(() =>
    applyThemeToDom(themeMode),
  );

  const realtimeCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    setResolvedTheme(applyThemeToDom(themeMode));
    if (themeMode !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const listener = () => setResolvedTheme(applyThemeToDom('system'));
    mq.addEventListener('change', listener);
    return () => mq.removeEventListener('change', listener);
  }, [themeMode]);

  const loadUserBootstrapData = useCallback(async (user: User) => {
    try {
      const fullName =
        typeof user.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : null;

      await supabase.rpc('ensure_user_bootstrap', { p_full_name: fullName });

      const [profileRes, settingsRes, notifRes] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', user.id).maybeSingle(),
        supabase.from('productivity_settings').select('*').eq('user_id', user.id).maybeSingle(),
        supabase.from('notification_preferences').select('*').eq('user_id', user.id).maybeSingle(),
      ]);

      if (profileRes.data) {
        const p = profileRes.data as Profile;
        setProfile(p);
        setThemeModeState(p.theme);
      }
      if (settingsRes.data) {
        setSettings(settingsRes.data as ProductivitySettings);
      }
      if (notifRes.data) {
        setNotificationPrefs(notifRes.data as NotificationPreferences);
      }
    } catch (err) {
      console.error('[ATLAS] Falha ao carregar perfil/configurações:', err);
    }
  }, []);

  const signOutLocal = useCallback(async () => {
    const uid = session?.user?.id;
    realtimeCleanupRef.current?.();
    realtimeCleanupRef.current = null;
    await supabase.auth.signOut({ scope: 'local' });
    setSession(null);
    setProfile(null);
    setSettings(null);
    setNotificationPrefs(null);
    queryClient.clear();
    if (uid) {
      await clearUserLocalData(uid);
    }
  }, [session?.user?.id, queryClient]);

  const signOutOthers = useCallback(async () => {
    const uid = session?.user?.id;
    if (!uid) return;
    const { error } = await supabase.auth.signOut({ scope: 'others' });
    if (error) {
      toast('Não foi possível encerrar outras sessões', 'error', error.message);
      return;
    }
    const currentFp = detectDeviceInfo().fingerprint;
    await supabase
      .from('user_devices')
      .update({ is_revoked: true, revoked_at: new Date().toISOString() })
      .eq('user_id', uid)
      .neq('device_fingerprint', currentFp)
      .eq('is_revoked', false);

    await queryClient.invalidateQueries({ queryKey: ['user_devices'] });
    toast('Outras sessões encerradas', 'success', 'Todos os outros dispositivos foram desconectados.');
  }, [session?.user?.id, queryClient]);

  const signOutGlobal = useCallback(async () => {
    const uid = session?.user?.id;
    if (uid) {
      await supabase
        .from('user_devices')
        .update({ is_revoked: true, revoked_at: new Date().toISOString() })
        .eq('user_id', uid)
        .eq('is_revoked', false);
    }
    realtimeCleanupRef.current?.();
    realtimeCleanupRef.current = null;
    await supabase.auth.signOut({ scope: 'global' });
    setSession(null);
    setProfile(null);
    setSettings(null);
    setNotificationPrefs(null);
    queryClient.clear();
    if (uid) {
      await clearUserLocalData(uid);
    }
  }, [session?.user?.id, queryClient]);

  useEffect(() => {
    let mounted = true;

    async function init() {
      try {
        const {
          data: { session: initialSession },
        } = await supabase.auth.getSession();
        if (!mounted) return;
        setSession(initialSession);
        if (initialSession?.user) {
          await loadUserBootstrapData(initialSession.user);
        }
      } finally {
        if (mounted) setLoading(false);
      }
    }

    void init();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      if (nextSession?.user) {
        if (
          (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') &&
          window.location.hash &&
          /access_token=|refresh_token=/.test(window.location.hash)
        ) {
          try {
            window.history.replaceState(
              null,
              '',
              `${window.location.pathname}${window.location.search}`,
            );
          } catch {
            // ignore history restriction
          }
        }
        void loadUserBootstrapData(nextSession.user);
      } else {
        setProfile(null);
        setSettings(null);
        setNotificationPrefs(null);
        realtimeCleanupRef.current?.();
        realtimeCleanupRef.current = null;
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [loadUserBootstrapData]);

  // Ativar Realtime + registro de dispositivo quando autenticado
  useEffect(() => {
    const userId = session?.user?.id;
    if (!userId) return;

    void registerCurrentDevice(userId);
    const cleanup = startRealtimeSync(userId, queryClient, () => {
      toast(
        'Sessão encerrada remotamente',
        'warning',
        'Este dispositivo foi desconectado a partir de outro aparelho.',
      );
      void signOutLocal();
    });
    realtimeCleanupRef.current = cleanup;

    const heartbeat = window.setInterval(() => {
      if (navigator.onLine) {
        void registerCurrentDevice(userId);
      }
    }, 5 * 60 * 1000);

    return () => {
      window.clearInterval(heartbeat);
      cleanup();
      realtimeCleanupRef.current = null;
    };
  }, [session?.user?.id, queryClient, signOutLocal]);

  const setThemeMode = useCallback(
    async (mode: ThemeMode) => {
      setThemeModeState(mode);
      if (!session?.user?.id) return;
      const { error } = await supabase
        .from('profiles')
        .update({ theme: mode })
        .eq('id', session.user.id);
      if (!error) {
        setProfile((prev) => (prev ? { ...prev, theme: mode } : prev));
      }
    },
    [session?.user?.id],
  );

  const refreshProfile = useCallback(async () => {
    if (!session?.user) return;
    await loadUserBootstrapData(session.user);
  }, [session?.user, loadUserBootstrapData]);

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        profile,
        settings,
        notificationPrefs,
        loading,
        resolvedTheme,
        themeMode,
        setThemeMode,
        refreshProfile,
        signOutLocal,
        signOutOthers,
        signOutGlobal,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth deve ser utilizado dentro de AuthProvider');
  }
  return ctx;
}
