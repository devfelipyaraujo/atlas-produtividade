export const ANDROID_OAUTH_REDIRECT_URI = 'com.atlas.produtividade://auth-callback';

interface AtlasAuthBrowserPlugin {
  open: (options: { url: string }) => Promise<{ opened: boolean; fallback?: boolean }>;
  consumePendingCallback: () => Promise<{ url?: string }>;
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: {
    AtlasAuthBrowser?: AtlasAuthBrowserPlugin;
  };
}

declare global {
  interface Window {
    Capacitor?: CapacitorGlobal;
    __atlasPendingOAuthCallbackUrl?: string | null;
    __atlasHandleBackButton?: () => 'HANDLED' | 'ALLOW_EXIT';
  }
}

export function isNativeCapacitor(): boolean {
  return Boolean(
    typeof window !== 'undefined' &&
      window.Capacitor &&
      typeof window.Capacitor.isNativePlatform === 'function' &&
      window.Capacitor.isNativePlatform(),
  );
}

export async function openNativeAuthBrowser(url: string): Promise<void> {
  const plugin = window.Capacitor?.Plugins?.AtlasAuthBrowser;
  if (plugin && typeof plugin.open === 'function') {
    await plugin.open({ url });
    return;
  }
  window.location.href = url;
}

export async function consumePendingNativeOAuthUrl(): Promise<string | null> {
  if (typeof window === 'undefined') return null;

  if (window.__atlasPendingOAuthCallbackUrl) {
    const pending = window.__atlasPendingOAuthCallbackUrl;
    window.__atlasPendingOAuthCallbackUrl = null;
    return pending;
  }

  const plugin = window.Capacitor?.Plugins?.AtlasAuthBrowser;
  if (isNativeCapacitor() && plugin && typeof plugin.consumePendingCallback === 'function') {
    try {
      const res = await plugin.consumePendingCallback();
      if (res?.url) return res.url;
    } catch {
      return null;
    }
  }

  return null;
}
