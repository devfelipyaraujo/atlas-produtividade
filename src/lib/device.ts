import type { DeviceType } from '@/types/database';
import { generateUuidV7 } from './uuid';

const FINGERPRINT_KEY = 'atlas_device_fingerprint_v1';

export function getOrCreateDeviceFingerprint(): string {
  try {
    const existing = localStorage.getItem(FINGERPRINT_KEY);
    if (existing) return existing;
    const next = generateUuidV7();
    localStorage.setItem(FINGERPRINT_KEY, next);
    return next;
  } catch {
    return generateUuidV7();
  }
}

export interface DeviceInfo {
  fingerprint: string;
  deviceName: string;
  browser: string;
  os: string;
  deviceType: DeviceType;
}

export function detectDeviceInfo(): DeviceInfo {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const fingerprint = getOrCreateDeviceFingerprint();

  let os = 'Desconhecido';
  if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Navegador';
  if (/Edg\//i.test(ua)) browser = 'Microsoft Edge';
  else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Google Chrome';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';

  let deviceType: DeviceType = 'desktop';
  if (/iPad|Tablet|PlayBook/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) {
    deviceType = 'tablet';
  } else if (/Mobile|iPhone|iPod|Android/i.test(ua)) {
    deviceType = 'mobile';
  }

  const labelType =
    deviceType === 'mobile' ? 'Celular' : deviceType === 'tablet' ? 'Tablet' : 'Computador';
  const deviceName = `${labelType} • ${browser} (${os})`;

  return {
    fingerprint,
    deviceName,
    browser,
    os,
    deviceType,
  };
}
