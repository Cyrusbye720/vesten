import { api } from './api';
import { RELEASES_URL } from './links';
import type { UpdateInfo } from '../types';

export function detectPlatform(): 'windows' | 'macos' | 'linux' | 'android' | 'ios' | 'web' {
  if (typeof navigator === 'undefined') return 'web';
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (/Windows/i.test(ua)) return 'windows';
  if (/Macintosh|Mac OS/i.test(ua)) return 'macos';
  if (/Linux/i.test(ua)) return 'linux';
  return 'web';
}

export function isDesktopNative(): boolean {
  return false;
}

export function bestDownloadUrl(latest: UpdateInfo): string {
  const assets = latest.assets;
  if (!assets) return latest.url || RELEASES_URL;
  const platform = detectPlatform();
  if (platform === 'android' && assets.android?.url) return assets.android.url;
  if (platform === 'ios' && assets.ios?.url) return assets.ios.url;
  if (platform === 'windows' && assets.windows?.url) return assets.windows.url;
  if (platform === 'macos' && assets.macos?.url) return assets.macos.url;
  if (platform === 'linux') {
    return assets.linuxDeb?.url || assets.linuxAppImage?.url || assets.linuxRpm?.url || latest.url || RELEASES_URL;
  }
  return latest.url || RELEASES_URL;
}

export async function runDesktopUpdateCheck(): Promise<{ kind: 'fallback'; latest: UpdateInfo | null }> {
  try {
    const latest = await api<UpdateInfo>('/updates/latest');
    return { kind: 'fallback', latest };
  } catch {
    return { kind: 'fallback', latest: null };
  }
}
