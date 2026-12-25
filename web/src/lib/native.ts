export type NativeNotificationPermission = 'granted' | 'denied' | 'default' | 'unsupported';

const env = (import.meta as { env?: Record<string, string | boolean | undefined> }).env ?? {};

export const isNative = false;

const configuredOrigin = String(env.VITE_API_ORIGIN || 'https://vesten.tech').replace(/\/+$/, '');

export const apiOrigin = '';

export const apiBase = '/api';

export const publicOrigin =
  typeof window !== 'undefined' ? window.location.origin : configuredOrigin;

export async function nativeSecretSet(_value: string): Promise<void> {}

export async function nativeSecretGet(): Promise<string | null> {
  return null;
}

export async function nativeSecretDelete(): Promise<void> {}

export function buildWsUrl(ticket: string): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws?ticket=${encodeURIComponent(ticket)}`;
}

export async function initNative(): Promise<void> {}

export function getNativeToken(): string | null {
  return null;
}

export async function setNativeToken(_token: string): Promise<void> {}

export async function clearNativeToken(): Promise<void> {}

export async function nativeKeyringGet(): Promise<string | null> {
  return null;
}

export async function nativeKeyringSet(_value: string): Promise<void> {}

export async function nativeKeyringDelete(): Promise<void> {}

export async function nativeNotificationPermission(): Promise<NativeNotificationPermission> {
  return 'unsupported';
}

export async function nativeNotificationPermissionRead(): Promise<NativeNotificationPermission> {
  return 'unsupported';
}

export async function nativeSaveFile(_blob: Blob, _name: string): Promise<string> {
  throw new Error('Native file save is unavailable in the browser.');
}

export async function nativeNotify(_title: string, _body: string): Promise<boolean> {
  return false;
}
