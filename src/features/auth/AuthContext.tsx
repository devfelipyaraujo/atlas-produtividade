import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { clearUserLocalData } from '@/lib/db';
import { registerCurrentDevice, startRealtimeSync } from '@/lib/syncEngine';
import { detectDeviceInfo } from '@/lib/device';
import {
  ANDROID_OAUTH_REDIRECT_URI,
  consumePendingNativeOAuthUrl,
  isNativeCapacitor,
  openNativeAuthBrowser,
} from '@/lib/nativeBridge';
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
  oauthProcessing: boolean;
  resolvedTheme: 'dark' | 'light';
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => Promise<void>;
  refreshProfile: () => Promise<void>;
  signInWithGoogle: () => Promise<void>;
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
  const [oauthProcessing, setOauthProcessing] = useState(false);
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
  const handledOAuthUrlsRef = useRef<Set<string>>(new Set());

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
      const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
      const metaFullName =
        typeof meta.full_name === 'string' && meta.full_name.trim()
          ? meta.full_name.trim()
          : typeof meta.name === 'string' && meta.name.trim()
            ? meta.name.trim()
            : null;
      const metaAvatar =
        typeof meta.avatar_url === 'string' && meta.avatar_url.trim()
          ? meta.avatar_url.trim()
          : typeof meta.picture === 'string' && meta.picture.trim()
            ? meta.picture.trim()
            : null;

      await supabase.rpc('ensure_user_bootstrap', { p_full_name: metaFullName });

      const [profileRes, settingsRes, notifRes] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', user.id).maybeSingle(),
        supabase.from('productivity_settings').select('*').eq('user_id', user.id).maybeSingle(),
        supabase.from('notification_preferences').select('*').eq('user_id', user.id).maybeSingle(),
      ]);

      if (profileRes.data) {
        let p = profileRes.data as Profile;
        // Se entrou pelo Google (Gmail) e ainda não tem foto salva no perfil, importa automaticamente
        if (!p.avatar_url && metaAvatar) {
          const { data: updated } = await supabase
            .from('profiles')
            .update({ avatar_url: metaAvatar })
            .eq('id', user.id)
            .select('*')
            .maybeSingle();
          if (updated) p = updated as Profile;
        }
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

  const handleNativeOAuthCallback = useCallback(async (callbackUrl: string) => {
    const normalized = callbackUrl.trim();
    if (!normalized || handledOAuthUrlsRef.current.has(normalized)) return;

    let parsed: URL;
    try {
      parsed = new URL(normalized);
    } catch {
      toast('Retorno de login inválido', 'error');
      return;
    }

    const queryParams = parsed.searchParams;
    const hashParams = new URLSearchParams((parsed.hash || '').replace(/^#/, ''));
    const errDesc =
      queryParams.get('error_description') ||
      hashParams.get('error_description') ||
      queryParams.get('error') ||
      hashParams.get('error');

    if (errDesc) {
      toast('Login com Google não concluído', 'error', errDesc);
      return;
    }

    const code = queryParams.get('code');
    if (code) {
      handledOAuthUrlsRef.current.add(normalized);
      setOauthProcessing(true);
      try {
        const { data, error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) {
          handledOAuthUrlsRef.current.delete(normalized);
          toast('Falha ao validar login Google', 'error', error.message);
          return;
        }
        if (data.session) {
          setSession(data.session);
          toast('Conectado com sua conta Google', 'success', 'Seus dados estão sincronizados na nuvem.');
        }
      } finally {
        setOauthProcessing(false);
      }
      return;
    }

    const accessToken = hashParams.get('access_token');
    const refreshToken = hashParams.get('refresh_token');
    if (accessToken && refreshToken) {
      handledOAuthUrlsRef.current.add(normalized);
      setOauthProcessing(true);
      try {
        const { data, error } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        if (error) {
          handledOAuthUrlsRef.current.delete(normalized);
          toast('Falha ao restaurar sessão Google', 'error', error.message);
          return;
        }
        if (data.session) {
          setSession(data.session);
          toast('Conectado com sua conta Google', 'success', 'Seus dados estão sincronizados na nuvem.');
        }
      } finally {
        setOauthProcessing(false);
      }
    }
  }, []);

  const signInWithGoogle = useCallback(async () => {
    const isNative = isNativeCapacitor();
    const redirectTo = isNative
      ? ANDROID_OAUTH_REDIRECT_URI
      : new URL(import.meta.env.BASE_URL, window.location.origin).href;

    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        skipBrowserRedirect: isNative,
        queryParams: {
          prompt: 'select_account',
        },
      },
    });

    if (error) {
      if (/provider is not enabled|unsupported provider/i.test(error.message || '')) {
        throw new Error(
          'Login com Google ainda não está ativado no painel do Supabase. Ative em Authentication → Providers → Google.',
        );
      }
      throw new Error(error.message || 'Não foi possível iniciar o login com Google.');
    }

    if (isNative) {
      if (!data?.url) {
        throw new Error('URL de autenticação Google não retornada pelo Supabase.');
      }
      await openNativeAuthBrowser(data.url);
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

    // Captura erros vindos na URL de retorno OAuth/Magic Link
    const urlSearch = window.location.search || '';
    const urlHash = window.location.hash || '';
    const rawErr = urlHash.includes('error_description=')
      ? urlHash.replace(/^#/, '')
      : urlSearch.includes('error_description=')
        ? urlSearch.replace(/^\?/, '')
        : '';
    if (rawErr) {
      const errParams = new URLSearchParams(rawErr);
      const errDesc = errParams.get('error_description') || 'Falha na autenticação.';
      try {
        window.history.replaceState(null, '', window.location.pathname);
      } catch {
        // ignore
      }
      toast('Não foi possível entrar', 'error', errDesc);
    }

    const onNativeOAuthEvent = (ev: Event) => {
      const customEv = ev as CustomEvent<{ url?: string }>;
      const callbackUrl = customEv?.detail?.url;
      if (callbackUrl) {
        if (window.__atlasPendingOAuthCallbackUrl === callbackUrl) {
          window.__atlasPendingOAuthCallbackUrl = null;
        }
        void handleNativeOAuthCallback(callbackUrl);
      }
    };
    window.addEventListener('atlas-oauth-callback', onNativeOAuthEvent);

    async function init() {
      try {
        // Consome callback OAuth nativo caso o app tenha sido aberto via deep link (cold start)
        const pendingNativeUrl = await consumePendingNativeOAuthUrl();
        if (pendingNativeUrl) {
          await handleNativeOAuthCallback(pendingNativeUrl);
        }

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
        const hasHashTokens = Boolean(
          window.location.hash && /access_token=|refresh_token=/.test(window.location.hash),
        );
        const hasQueryCode = Boolean(
          window.location.search && /[?&]code=/.test(window.location.search),
        );
        if ((event === 'SIGNED_IN' || event === 'INITIAL_SESSION') && (hasHashTokens || hasQueryCode)) {
          try {
            window.history.replaceState(null, '', window.location.pathname);
          } catch {
            // ignore history restriction
          }
        }
        // Defer chamadas DB fora do callback síncrono do Supabase Auth
        setTimeout(() => {
          void loadUserBootstrapData(nextSession.user);
        }, 0);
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
      window.removeEventListener('atlas-oauth-callback', onNativeOAuthEvent);
      subscription.unsubscribe();
    };
  }, [loadUserBootstrapData, handleNativeOAuthCallback]);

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
        oauthProcessing,
        resolvedTheme,
        themeMode,
        setThemeMode,
        refreshProfile,
        signInWithGoogle,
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
