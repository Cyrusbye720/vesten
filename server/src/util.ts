import crypto from 'node:crypto';
import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { ZodType } from 'zod';
import { CFG, COOKIE_NAME, SESSION_DAYS, allowedOrigins, isProduction, sha256Hex } from './config.js';
import { one, q } from './db.js';

export type AppEnv = {
  Variables: {
    user: { id: string; handle: string };
    session: { id: string; stepUpUntil: string | null };
    requestId: string;
  };
};

export type AppContext = Context<AppEnv>;

export class ApiError extends Error {
  status: number;
  code: string;
  fields?: Record<string, string[]>;
  constructor(status: number, code: string, message: string, fields?: Record<string, string[]>) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export function clientIp(c: Context): string {
  return (
    c.req.header('cf-connecting-ip') ||
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
    c.req.header('x-real-ip') ||
    'local'
  );
}

export function maskIp(ip: string): string {
  const cleaned = ip.trim();
  if (!cleaned || cleaned === 'local') return 'local';
  if (cleaned.includes('.')) {
    const parts = cleaned.split('.');
    if (parts.length === 4) return `${parts[0]}.${parts[1]}.${parts[2]}.x`;
  }
  if (cleaned.includes(':')) {
    const parts = cleaned.split(':').filter(Boolean);
    if (parts.length >= 2) return `${parts.slice(0, 3).join(':')}::`;
  }
  return `h:${crypto.createHmac('sha256', CFG.appSecret).update(cleaned).digest('hex').slice(0, 10)}`;
}

export function userAgent(c: Context): string {
  return (c.req.header('user-agent') || '').slice(0, 300);
}

const rateBuckets = new Map<string, { count: number; resetAt: number }>();

setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of rateBuckets) {
    if (bucket.resetAt <= now) rateBuckets.delete(key);
  }
}, 60_000).unref();

export function enforceRateLimit(key: string, max: number, windowMs: number): void {
  const now = Date.now();
  const existing = rateBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  existing.count += 1;
  if (existing.count > max) {
    const retryAfter = Math.ceil((existing.resetAt - now) / 1000);
    throw new ApiError(429, 'RATE_LIMITED', `Too many attempts. Try again in ${retryAfter} seconds.`);
  }
}

export function rateLimit(bucket: string, max: number, windowMs: number, by: 'ip' | 'user' = 'ip'): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const subject = by === 'user' ? c.get('user').id : clientIp(c);
    enforceRateLimit(`${bucket}:${subject}`, max, windowMs);
    await next();
  };
}

export const RESERVED_HANDLES = new Set([
  'admin', 'administrator', 'support', 'help', 'api', 'www', 'official', 'hearth', 'vesten', 'system', 'root',
  'mod', 'moderator', 'staff', 'security', 'legal', 'privacy', 'terms', 'about', 'login', 'signin', 'signup',
  'settings', 'friends', 'moments', 'chats', 'plans', 'null', 'undefined', 'me', 'you',
]);

export const HANDLE_REGEX = /^[a-z0-9](?:[a-z0-9_]{1,18})[a-z0-9]$/;

export function normalizeHandle(value: string): string {
  return value.trim().toLowerCase();
}

export function validateHandle(value: string): string | null {
  const handle = normalizeHandle(value);
  if (!HANDLE_REGEX.test(handle)) return 'Handles are 3-20 characters using lowercase letters, numbers, and underscores.';
  if (handle.includes('__')) return 'Handles cannot contain consecutive underscores.';
  if (RESERVED_HANDLES.has(handle)) return 'That handle is reserved. Please choose another.';
  return null;
}

export function decodeB64(value: string): Buffer {
  const normalized = value.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(normalized) || normalized.length % 4 !== 0) {
    throw new ApiError(400, 'VALIDATION', 'Malformed encrypted field.');
  }
  return Buffer.from(normalized, 'base64');
}

export function isB64(value: unknown, minBytes = 1, maxBytes = 1_000_000): value is string {
  if (typeof value !== 'string') return false;
  try {
    const bytes = decodeB64(value);
    return bytes.length >= minBytes && bytes.length <= maxBytes;
  } catch {
    return false;
  }
}

export function decodedLength(value: string): number {
  try {
    return decodeB64(value).length;
  } catch {
    return -1;
  }
}

export function b64Field(minBytes: number, maxBytes: number) {
  return {
    min: minBytes,
    max: maxBytes,
  };
}

export async function parseJson<T>(c: AppContext, schema: ZodType<T>): Promise<T> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw new ApiError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
  }
  const result = schema.safeParse(body);
  if (!result.success) {
    const fields: Record<string, string[]> = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join('.') || 'body';
      fields[key] = [...(fields[key] || []), issue.message];
    }
    throw new ApiError(400, 'VALIDATION', 'Please check the highlighted fields.', fields);
  }
  return result.data;
}

export function uuidSchemaCheck(value: unknown): boolean {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function encodePageToken(createdAt: Date | string, id: string): string {
  const iso = typeof createdAt === 'string' ? new Date(createdAt).toISOString() : createdAt.toISOString();
  return Buffer.from(`${iso}|${id}`).toString('base64url');
}

export function decodePageToken(pageToken: string | undefined): { createdAt: string; id: string } | null {
  if (!pageToken) return null;
  try {
    const raw = Buffer.from(pageToken, 'base64url').toString('utf8');
    const [createdAt, id] = raw.split('|');
    if (!createdAt || !id || Number.isNaN(Date.parse(createdAt)) || !uuidSchemaCheck(id)) return null;
    return { createdAt, id };
  } catch {
    return null;
  }
}

export function fakeSalt(handle: string): string {
  return crypto.createHmac('sha256', CFG.appSecret).update(`salt:${handle}`).digest().subarray(0, 16).toString('base64');
}

export async function recordSecurityEvent(
  userId: string,
  type: string,
  c: Context,
  meta: Record<string, unknown> = {},
): Promise<void> {
  await q(
    'INSERT INTO security_events (user_id, type, ip, user_agent, meta) VALUES ($1, $2, $3, $4, $5::jsonb)',
    [userId, type, null, userAgent(c), JSON.stringify(meta)],
  );
}

export function isNativeClient(c: Context): boolean {
  const client = c.req.header('x-vesten-client') || c.req.header('x-hearth-client');
  return client === 'native';
}

export function bearerToken(c: Context): string | null {
  const header = c.req.header('authorization');
  if (!header) return null;
  const match = /^Bearer\s+([A-Za-z0-9_-]{20,200})$/i.exec(header.trim());
  return match ? match[1] : null;
}

export async function issueSession(c: Context, userId: string): Promise<{ id: string; token: string }> {
  const id = crypto.randomUUID();
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString();
  await q(
    'INSERT INTO sessions (id, user_id, token_hash, expires_at, ip, user_agent) VALUES ($1, $2, $3, $4, $5, $6)',
    [id, userId, sha256Hex(token), expiresAt, null, userAgent(c)],
  );
  if (!isNativeClient(c)) {
    setCookie(c, COOKIE_NAME, token, {
      httpOnly: true,
      secure: CFG.cookieSecure,
      sameSite: 'Lax',
      path: '/',
      maxAge: SESSION_DAYS * 86_400,
    });
  }
  return { id, token };
}

export function clearSessionCookie(c: Context): void {
  deleteCookie(c, COOKIE_NAME, { path: '/', secure: CFG.cookieSecure, httpOnly: true, sameSite: 'Lax' });
}

export async function resolveSession(c: Context): Promise<{ userId: string; handle: string; sessionId: string; stepUpUntil: string | null } | null> {
  const token = bearerToken(c) || getCookie(c, COOKIE_NAME);
  if (!token) return null;
  const row = await one<{ session_id: string; user_id: string; handle: string; step_up_until: string | null }>(
    `SELECT s.id AS session_id, s.user_id, u.handle, s.step_up_until
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now() AND u.deleted_at IS NULL`,
    [sha256Hex(token)],
  );
  if (!row) return null;
  return { userId: row.user_id, handle: row.handle, sessionId: row.session_id, stepUpUntil: row.step_up_until };
}

const lastSeenTouches = new Map<string, number>();

function touchLastSeen(sessionId: string): void {
  const now = Date.now();
  const prev = lastSeenTouches.get(sessionId) || 0;
  if (now - prev < 30_000) return;
  lastSeenTouches.set(sessionId, now);
  if (lastSeenTouches.size > 5000) {
    for (const [k, t] of lastSeenTouches) {
      if (now - t > 300_000) lastSeenTouches.delete(k);
    }
  }
  void q('UPDATE sessions SET last_seen_at = now() WHERE id = $1', [sessionId]).catch(() => undefined);
}

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const session = await resolveSession(c);
  if (!session) throw new ApiError(401, 'UNAUTHENTICATED', 'Please sign in to continue.');
  c.set('user', { id: session.userId, handle: session.handle });
  c.set('session', { id: session.sessionId, stepUpUntil: session.stepUpUntil });
  touchLastSeen(session.sessionId);
  await next();
};

export const requireStepUp: MiddlewareHandler<AppEnv> = async (c, next) => {
  const session = c.get('session');
  const valid = session.stepUpUntil ? new Date(session.stepUpUntil).getTime() > Date.now() : false;
  if (!valid) throw new ApiError(403, 'STEP_UP_REQUIRED', 'Confirm your password to continue.');
  await next();
};

export function stepUpActive(stepUpUntil: string | null): boolean {
  return stepUpUntil ? new Date(stepUpUntil).getTime() > Date.now() : false;
}

export async function areFriends(a: string, b: string): Promise<boolean> {
  const row = await one('SELECT 1 AS ok FROM friendships WHERE user_id = $1 AND friend_id = $2', [a, b]);
  return Boolean(row);
}

export async function isBlockedBetween(a: string, b: string): Promise<boolean> {
  const row = await one(
    'SELECT 1 AS ok FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)',
    [a, b],
  );
  return Boolean(row);
}

export async function conversationMemberIds(conversationId: string): Promise<string[]> {
  const rows = await q<{ user_id: string }>('SELECT user_id FROM conversation_members WHERE conversation_id = $1', [conversationId]);
  return rows.map((row) => row.user_id);
}

export async function requireConversationMember(conversationId: string, userId: string): Promise<{ type: string; wrapped_key: string; role: string }> {
  if (!uuidSchemaCheck(conversationId)) throw new ApiError(404, 'NOT_FOUND', 'Conversation not found.');
  const row = await one<{ type: string; wrapped_key: string; role: string }>(
    `SELECT c.type, cm.wrapped_key, cm.role
       FROM conversation_members cm JOIN conversations c ON c.id = cm.conversation_id
      WHERE cm.conversation_id = $1 AND cm.user_id = $2`,
    [conversationId, userId],
  );
  if (!row) throw new ApiError(404, 'NOT_FOUND', 'Conversation not found.');
  return row;
}

export function jsonError(c: Context, error: unknown): Response {
  const requestId = c.get('requestId') || crypto.randomUUID();
  if (error instanceof ApiError) {
    return c.json(
      { error: { code: error.code, message: error.message, fields: error.fields }, requestId },
      error.status as any,
    );
  }
  console.error(`[${requestId}] Unhandled error:`, error instanceof Error ? error.stack || error.message : error);
  return c.json(
    { error: { code: 'INTERNAL', message: 'Something went wrong on our side. Please try again.' }, requestId },
    500,
  );
}

export function securityHeaders(c: Context): void {
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'no-referrer');
  c.header('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self), payment=(), usb=()');
  c.header('Cross-Origin-Opener-Policy', 'same-origin');
  c.header('Cross-Origin-Resource-Policy', 'same-origin');
  if (isProduction()) {
    c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  }
}

export function contentSecurityPolicy(nonce?: string): string {
  const scriptSrc = nonce ? `'self' 'wasm-unsafe-eval' 'nonce-${nonce}'` : "'self' 'wasm-unsafe-eval'";
  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "media-src 'self' blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export function assertAllowedOrigin(c: Context): void {
  const origin = c.req.header('origin');
  if (!origin) {
    if (isProduction()) throw new ApiError(403, 'BAD_ORIGIN', 'Origin not allowed.');
    return;
  }
  if (!allowedOrigins().includes(origin)) throw new ApiError(403, 'BAD_ORIGIN', 'Origin not allowed.');
}
