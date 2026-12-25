import { apiBase, getNativeToken, isNative } from './native';

export class ApiError extends Error {
  status: number;
  code: string;
  fields?: Record<string, string[]>;

  constructor(status: number, code: string, message: string, fields?: Record<string, string[]>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

function notifyUnauthorized(path: string): void {
  if (path.startsWith('/auth/')) return;
  window.dispatchEvent(new CustomEvent('hearth:unauthorized'));
}

function baseHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = { 'X-Vesten-Client': isNative ? 'native' : 'web', ...extra };
  if (isNative) {
    const token = getNativeToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function requestCredentials(): RequestCredentials {
  return isNative ? 'omit' : 'same-origin';
}

function sanitizeErrorText(raw: string | undefined | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return 'Something went wrong. Please try again.';
  const lower = trimmed.toLowerCase();
  if (
    lower.includes('http://') ||
    lower.includes('https://') ||
    lower.includes('/api/') ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('sqlstate') ||
    lower.includes('postgres') ||
    lower.includes('syntax error') ||
    trimmed.length > 180 ||
    trimmed.includes('\n') ||
    trimmed.includes('{')
  ) {
    if (lower.includes('fetch') || lower.includes('network') || lower.includes('offline')) {
      return 'Could not reach Vesten. Check your internet connection and try again.';
    }
    return 'Something went wrong. Please try again.';
  }
  return trimmed;
}

async function parseError(response: Response): Promise<ApiError> {
  let payload: any = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  const code = payload?.error?.code || 'REQUEST_FAILED';
  const message =
    response.status >= 500
      ? 'Something went wrong on our side. Please try again.'
      : sanitizeErrorText(payload?.error?.message);
  const fields = payload?.error?.fields as Record<string, string[]> | undefined;
  return new ApiError(response.status, code, message, fields);
}

export async function api<T>(path: string, options: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const method = options.method || (options.body !== undefined ? 'POST' : 'GET');
  const headers = baseHeaders(options.body !== undefined ? { 'Content-Type': 'application/json' } : {});
  let response: Response;
  try {
    response = await fetch(`${apiBase}${path}`, {
      method,
      credentials: requestCredentials(),
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    });
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') throw error;
    throw new ApiError(0, 'NETWORK', 'Could not reach Vesten. Check your connection and try again.');
  }
  if (!response.ok) {
    if (response.status === 401) notifyUnauthorized(path);
    throw await parseError(response);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export async function apiUpload<T>(path: string, data: Blob): Promise<T> {
  const headers = baseHeaders({ 'Content-Type': 'application/octet-stream' });
  let response: Response;
  try {
    response = await fetch(`${apiBase}${path}`, {
      method: 'POST',
      credentials: requestCredentials(),
      headers,
      body: data,
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Upload failed. Check your connection and try again.');
  }
  if (!response.ok) {
    if (response.status === 401) notifyUnauthorized(path);
    throw await parseError(response);
  }
  return (await response.json()) as T;
}

export async function apiBlob(path: string, signal?: AbortSignal): Promise<Blob> {
  let response: Response;
  try {
    response = await fetch(`${apiBase}${path}`, {
      credentials: requestCredentials(),
      headers: baseHeaders(),
      signal,
    });
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') throw error;
    throw new ApiError(0, 'NETWORK', 'Could not download that file.');
  }
  if (!response.ok) {
    if (response.status === 401) notifyUnauthorized(path);
    throw await parseError(response);
  }
  return await response.blob();
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return sanitizeErrorText(error.message);
  if (error instanceof Error) return sanitizeErrorText(error.message);
  return 'Something went wrong. Please try again.';
}

export function getErrorFields(error: unknown): Record<string, string[]> {
  if (error instanceof ApiError && error.fields) return error.fields;
  return {};
}
