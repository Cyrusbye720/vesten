import crypto from 'node:crypto';
import { Algorithm, hash as argonHash, verify as argonVerify } from '@node-rs/argon2';
import { Hono } from 'hono';
import { z } from 'zod';
import { CFG, STEP_UP_MINUTES, isProduction, randomId, sha256Hex } from '../config.js';
import { one, q, tx } from '../db.js';
import { sendSecurityAlert } from '../email.js';
import { hub } from '../ws.js';
import {
  ApiError,
  clearSessionCookie,
  clientIp,
  enforceRateLimit,
  fakeSalt,
  isB64,
  isNativeClient,
  issueSession,
  jsonError,
  normalizeHandle,
  parseJson,
  recordSecurityEvent,
  requireAuth,
  requireStepUp,
  resolveSession,
  stepUpActive,
  validateHandle,
  type AppContext,
  type AppEnv,
} from '../util.js';

const auth = new Hono<AppEnv>();

const ARGON_OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1, algorithm: Algorithm.Argon2id };

const b64 = (min: number, max: number) =>
  z.string().refine((value) => isB64(value, min, max), { message: 'Invalid encrypted field.' });

const codeHashSchema = z.string().regex(/^[0-9a-f]{64}$/, 'Invalid recovery code hash.');

const recoveryCodeSetSchema = z
  .array(z.object({ hash: codeHashSchema, wrappedBackup: b64(60, 12000) }))
  .length(10);

async function verifyPasswordHash(storedHash: string, authKey: string): Promise<boolean> {
  try {
    return await argonVerify(storedHash, authKey, ARGON_OPTIONS);
  } catch {
    return false;
  }
}

auth.get('/handle-available', async (c) => {
  enforceRateLimit(`handle-avail:${clientIp(c)}`, 120, 60_000);
  const handle = normalizeHandle(c.req.query('handle') || '');
  const problem = validateHandle(handle);
  if (problem) return c.json({ available: false, reason: problem });
  const existing = await one('SELECT 1 AS ok FROM users WHERE handle = $1', [handle]);
  if (existing) return c.json({ available: false, reason: 'That handle is already taken.' });
  return c.json({ available: true });
});

auth.get('/prelogin', async (c) => {
  enforceRateLimit(`prelogin:${clientIp(c)}`, 120, 60_000);
  const handle = normalizeHandle(c.req.query('handle') || '');
  if (validateHandle(handle)) throw new ApiError(400, 'VALIDATION', 'Enter a valid handle.');
  const row = await one<{ kdf_salt: string }>('SELECT kdf_salt FROM users WHERE handle = $1 AND deleted_at IS NULL', [handle]);
  return c.json({ salt: row?.kdf_salt ?? fakeSalt(handle) });
});

const registerSchema = z.object({
  handle: z.string().min(3).max(20),
  authKey: b64(32, 32),
  kdfSalt: b64(16, 16),
  pubBox: b64(32, 32),
  pubSign: b64(32, 32),
  keyBackup: b64(60, 12000),
  profile: z.object({ ciphertext: b64(16, 16000), nonce: b64(24, 24) }),
  selfWrappedKey: b64(80, 80),
  recoveryCodes: recoveryCodeSetSchema,
});

auth.post('/register', async (c) => {
  enforceRateLimit(`register:${clientIp(c)}`, 12, 3_600_000);
  const body = await parseJson(c, registerSchema);
  const handle = normalizeHandle(body.handle);
  const problem = validateHandle(handle);
  if (problem) throw new ApiError(400, 'VALIDATION', problem, { handle: [problem] });
  const hashes = new Set(body.recoveryCodes.map((code) => code.hash));
  if (hashes.size !== 10) throw new ApiError(400, 'VALIDATION', 'Recovery codes must be unique.');

  const existing = await one('SELECT 1 AS ok FROM users WHERE handle = $1', [handle]);
  if (existing) throw new ApiError(409, 'HANDLE_TAKEN', 'That handle is already taken.', { handle: ['That handle is already taken.'] });

  const userId = randomId();
  const authHash = await argonHash(body.authKey, ARGON_OPTIONS);
  try {
    await tx(async (client) => {
      await client.query(
        `INSERT INTO users (id, handle, auth_hash, kdf_salt, pub_box, pub_sign, key_backup)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [userId, handle, authHash, body.kdfSalt, body.pubBox, body.pubSign, body.keyBackup],
      );
      await client.query('INSERT INTO profiles (user_id, ciphertext, nonce) VALUES ($1, $2, $3)', [
        userId,
        body.profile.ciphertext,
        body.profile.nonce,
      ]);
      await client.query('INSERT INTO profile_keys (owner_id, viewer_id, wrapped_key) VALUES ($1, $1, $2)', [
        userId,
        body.selfWrappedKey,
      ]);
      for (const code of body.recoveryCodes) {
        await client.query('INSERT INTO recovery_codes (id, user_id, code_hash, wrapped_backup) VALUES ($1, $2, $3, $4)', [
          randomId(),
          userId,
          code.hash,
          code.wrappedBackup,
        ]);
      }
    });
  } catch (error: any) {
    if (error?.code === '23505') throw new ApiError(409, 'HANDLE_TAKEN', 'That handle is already taken.', { handle: ['That handle is already taken.'] });
    throw error;
  }
  const session = await issueSession(c, userId);
  await recordSecurityEvent(userId, 'account_created', c);
  return c.json(
    { user: { id: userId, handle }, ...(isNativeClient(c) ? { token: session.token } : {}) },
    201,
  );
});

const loginSchema = z.object({
  handle: z.string().min(1).max(40),
  authKey: b64(32, 32),
  previousIp: z.string().trim().max(128).optional(),
});

export function shouldSendIpChangeAlert(previousIp: string | null | undefined, currentIp: string): boolean {
  const prev = (previousIp || '').trim().toLowerCase();
  if (!prev) return false;
  return prev !== currentIp.trim().toLowerCase();
}

auth.post('/login', async (c) => {
  const currentIp = clientIp(c);
  enforceRateLimit(`login-ip:${currentIp}`, 80, 900_000);
  const body = await parseJson(c, loginSchema);
  const handle = normalizeHandle(body.handle);
  enforceRateLimit(`login-handle:${handle}`, 12, 900_000);
  const row = await one<{ id: string; handle: string; auth_hash: string; key_backup: string; kdf_salt: string }>(
    'SELECT id, handle, auth_hash, key_backup, kdf_salt FROM users WHERE handle = $1 AND deleted_at IS NULL',
    [handle],
  );
  if (!row) throw new ApiError(401, 'INVALID_CREDENTIALS', 'That handle and password combination did not work.');
  const ok = await verifyPasswordHash(row.auth_hash, body.authKey);
  if (!ok) {
    await recordSecurityEvent(row.id, 'login_failed', c);
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'That handle and password combination did not work.');
  }
  const session = await issueSession(c, row.id);
  await q('UPDATE sessions SET last_seen_at = now() WHERE id = $1', [session.id]);
  await recordSecurityEvent(row.id, 'login', c);
  if (shouldSendIpChangeAlert(body.previousIp, currentIp)) {
    void sendSecurityAlert(row.id, 'New sign-in location detected', 'Your Vesten account was signed in from a different IP address than the previous sign-in on this device.');
  }
  return c.json({
    user: { id: row.id, handle: row.handle },
    keyBackup: row.key_backup,
    kdfSalt: row.kdf_salt,
    clientIp: currentIp,
    ...(isNativeClient(c) ? { token: session.token } : {}),
  });
});

auth.get('/session', async (c) => {
  const session = await resolveSession(c);
  if (!session) return c.json({ authenticated: false });
  return c.json({
    authenticated: true,
    user: { id: session.userId, handle: session.handle },
    stepUp: stepUpActive(session.stepUpUntil),
  });
});

auth.post('/logout', async (c) => {
  const session = await resolveSession(c);
  if (session) {
    await q('UPDATE sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL', [session.sessionId]);
    hub.closeSession(session.userId, session.sessionId);
  }
  clearSessionCookie(c);
  return c.json({ ok: true });
});

const authKeySchema = z.object({ authKey: b64(32, 32) });

auth.post('/step-up', requireAuth, async (c) => {
  enforceRateLimit(`step-up:${c.get('user').id}`, 10, 900_000);
  const body = await parseJson(c, authKeySchema);
  const user = c.get('user');
  const row = await one<{ auth_hash: string }>('SELECT auth_hash FROM users WHERE id = $1', [user.id]);
  if (!row) throw new ApiError(401, 'UNAUTHENTICATED', 'Please sign in again.');
  const ok = await verifyPasswordHash(row.auth_hash, body.authKey);
  if (!ok) throw new ApiError(401, 'INVALID_CREDENTIALS', 'That password did not work.');
  const until = new Date(Date.now() + STEP_UP_MINUTES * 60_000).toISOString();
  await q('UPDATE sessions SET step_up_until = $1 WHERE id = $2', [until, c.get('session').id]);
  await recordSecurityEvent(user.id, 'step_up', c);
  return c.json({ stepUpUntil: until });
});

auth.get('/sessions', requireAuth, async (c) => {
  const user = c.get('user');
  const rows = await q<any>(
    `SELECT id, created_at, last_seen_at, expires_at, user_agent
       FROM sessions
      WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()
      ORDER BY created_at DESC`,
    [user.id],
  );
  return c.json({
    sessions: rows.map((row) => ({
      id: row.id,
      createdAt: row.created_at,
      lastSeenAt: row.last_seen_at,
      expiresAt: row.expires_at,
      ip: null,
      userAgent: row.user_agent,
      current: row.id === c.get('session').id,
    })),
  });
});

auth.delete('/sessions/:id', requireAuth, async (c) => {
  const user = c.get('user');
  const session = c.get('session');
  const targetId = c.req.param('id');
  const row = await one<{ id: string }>(
    'SELECT id FROM sessions WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL',
    [targetId, user.id],
  );
  if (!row) throw new ApiError(404, 'NOT_FOUND', 'Session not found.');
  await q('UPDATE sessions SET revoked_at = now() WHERE id = $1', [targetId]);
  hub.closeSession(user.id, targetId);
  if (targetId === session.id) clearSessionCookie(c);
  await recordSecurityEvent(user.id, 'session_revoked', c, { sessionId: targetId });
  return c.json({ ok: true });
});

auth.delete('/sessions', requireAuth, async (c) => {
  const user = c.get('user');
  const session = c.get('session');
  const rows = await q<{ id: string }>(
    'UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL RETURNING id',
    [user.id, session.id],
  );
  for (const row of rows) hub.closeSession(user.id, row.id);
  await recordSecurityEvent(user.id, 'other_sessions_revoked', c, { count: rows.length });
  return c.json({ ok: true, revoked: rows.length });
});

auth.get('/events', requireAuth, async (c) => {
  const rows = await q<any>(
    'SELECT id, type, user_agent, meta, created_at FROM security_events WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50',
    [c.get('user').id],
  );
  return c.json({
    events: rows.map((row) => ({
      id: String(row.id),
      type: row.type,
      ip: null,
      userAgent: row.user_agent,
      meta: row.meta,
      createdAt: row.created_at,
    })),
  });
});

const passwordSchema = z.object({
  authKey: b64(32, 32),
  kdfSalt: b64(16, 16),
  keyBackup: b64(60, 12000),
});

auth.put('/password', requireAuth, requireStepUp, async (c) => {
  const user = c.get('user');
  const body = await parseJson(c, passwordSchema);
  const authHash = await argonHash(body.authKey, ARGON_OPTIONS);
  await tx(async (client) => {
    await client.query('UPDATE users SET auth_hash = $1, kdf_salt = $2, key_backup = $3 WHERE id = $4', [
      authHash,
      body.kdfSalt,
      body.keyBackup,
      user.id,
    ]);
    const revoked = await client.query<{ id: string }>(
      'UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL RETURNING id',
      [user.id, c.get('session').id],
    );
    for (const row of revoked.rows) hub.closeSession(user.id, row.id);
  });
  await recordSecurityEvent(user.id, 'password_changed', c);
  void sendSecurityAlert(user.id, 'Password changed', 'Your Vesten password was changed and other active sessions were signed out.');
  return c.json({ ok: true });
});

auth.put('/recovery-codes', requireAuth, requireStepUp, async (c) => {
  const user = c.get('user');
  const body = await parseJson(c, z.object({ codes: recoveryCodeSetSchema }));
  const hashes = new Set(body.codes.map((code) => code.hash));
  if (hashes.size !== 10) throw new ApiError(400, 'VALIDATION', 'Recovery codes must be unique.');
  await tx(async (client) => {
    await client.query('DELETE FROM recovery_codes WHERE user_id = $1', [user.id]);
    for (const code of body.codes) {
      await client.query('INSERT INTO recovery_codes (id, user_id, code_hash, wrapped_backup) VALUES ($1, $2, $3, $4)', [
        randomId(),
        user.id,
        code.hash,
        code.wrappedBackup,
      ]);
    }
  });
  await recordSecurityEvent(user.id, 'recovery_codes_regenerated', c);
  void sendSecurityAlert(user.id, 'Recovery codes regenerated', 'A fresh set of ten recovery codes was generated. All previous codes are now invalid.');
  return c.json({ ok: true });
});

const recoveryStartSchema = z.object({
  handle: z.string().min(1).max(40),
  codeHash: codeHashSchema,
});

auth.post('/recovery/start', async (c) => {
  enforceRateLimit(`recovery-ip:${clientIp(c)}`, 25, 900_000);
  const body = await parseJson(c, recoveryStartSchema);
  const handle = normalizeHandle(body.handle);
  enforceRateLimit(`recovery-handle:${handle}`, 6, 900_000);
  const row = await one<{ user_id: string; code_id: string; wrapped_backup: string }>(
    `SELECT rc.user_id, rc.id AS code_id, rc.wrapped_backup
       FROM recovery_codes rc JOIN users u ON u.id = rc.user_id
      WHERE u.handle = $1 AND u.deleted_at IS NULL AND rc.code_hash = $2`,
    [handle, body.codeHash],
  );
  if (!row) throw new ApiError(400, 'INVALID_RECOVERY', 'That handle and recovery code did not match.');
  const resetToken = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
  await q('DELETE FROM recovery_tokens WHERE user_id = $1 AND (expires_at < now() OR used_at IS NOT NULL)', [row.user_id]);
  await q('INSERT INTO recovery_tokens (token_hash, user_id, code_id, expires_at) VALUES ($1, $2, $3, $4)', [
    sha256Hex(resetToken),
    row.user_id,
    row.code_id,
    expiresAt,
  ]);
  await recordSecurityEvent(row.user_id, 'recovery_started', c);
  return c.json({ resetToken, wrappedBackup: row.wrapped_backup, expiresAt });
});

const recoveryCompleteSchema = z.object({
  resetToken: z.string().min(20).max(200),
  authKey: b64(32, 32),
  kdfSalt: b64(16, 32),
  keyBackup: b64(60, 12000),
  recoveryCodes: recoveryCodeSetSchema,
});

auth.post('/recovery/complete', async (c) => {
  enforceRateLimit(`recovery-complete:${clientIp(c)}`, 20, 900_000);
  const body = await parseJson(c, recoveryCompleteSchema);
  const hashes = new Set(body.recoveryCodes.map((code) => code.hash));
  if (hashes.size !== 10) throw new ApiError(400, 'VALIDATION', 'Recovery codes must be unique.');
  const authHash = await argonHash(body.authKey, ARGON_OPTIONS);
  const tokenRow = await one<{ user_id: string; code_id: string }>(
    `SELECT rt.user_id, rt.code_id FROM recovery_tokens rt
      WHERE rt.token_hash = $1 AND rt.used_at IS NULL AND rt.expires_at > now()`,
    [sha256Hex(body.resetToken)],
  );
  if (!tokenRow) throw new ApiError(400, 'INVALID_RECOVERY', 'This recovery session has expired. Start again.');
  const user = await tx(async (client) => {
    await client.query('UPDATE users SET auth_hash = $1, kdf_salt = $2, key_backup = $3 WHERE id = $4', [
      authHash,
      body.kdfSalt,
      body.keyBackup,
      tokenRow.user_id,
    ]);
    await client.query('DELETE FROM recovery_codes WHERE user_id = $1', [tokenRow.user_id]);
    for (const code of body.recoveryCodes) {
      await client.query('INSERT INTO recovery_codes (id, user_id, code_hash, wrapped_backup) VALUES ($1, $2, $3, $4)', [
        randomId(),
        tokenRow.user_id,
        code.hash,
        code.wrappedBackup,
      ]);
    }
    await client.query('UPDATE recovery_tokens SET used_at = now() WHERE token_hash = $1', [sha256Hex(body.resetToken)]);
    const revoked = await client.query<{ id: string }>(
      'UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL RETURNING id',
      [tokenRow.user_id],
    );
    for (const row of revoked.rows) hub.closeSession(tokenRow.user_id, row.id);
    const userRow = await client.query<{ id: string; handle: string }>('SELECT id, handle FROM users WHERE id = $1', [tokenRow.user_id]);
    return userRow.rows[0];
  });
  const session = await issueSession(c, user.id);
  await recordSecurityEvent(user.id, 'recovery_completed', c);
  void sendSecurityAlert(user.id, 'Account recovered', 'A single-use recovery code was used to reset your password and rotate all codes.');
  return c.json({ user: { id: user.id, handle: user.handle }, ...(isNativeClient(c) ? { token: session.token } : {}) });
});

auth.onError((error, c) => jsonError(c, error));

export default auth;
export const authConfig = CFG;
export const authIsProduction = isProduction;
