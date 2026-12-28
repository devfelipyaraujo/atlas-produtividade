import { describe, it, expect } from 'vitest';
import { ANDROID_OAUTH_REDIRECT_URI, isNativeCapacitor } from '../nativeBridge';

describe('Ponte Nativa Capacitor (Android + Google OAuth)', () => {
  it('define o deep link oficial do aplicativo Android ATLAS', () => {
    expect(ANDROID_OAUTH_REDIRECT_URI).toBe('com.atlas.produtividade://auth-callback');
  });

  it('retorna false fora do runtime Capacitor nativo', () => {
    expect(isNativeCapacitor()).toBe(false);
  });
});
