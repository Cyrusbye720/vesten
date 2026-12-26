import crypto from 'node:crypto';
import { Algorithm, hash as argonHash } from '@node-rs/argon2';
import { Hono } from 'hono';
import { z } from 'zod';
import { CFG, isEmailConfigured, randomId, sha256Hex } from '../config.js';
import { one, q, tx } from '../db.js';
import {
  decryptEmail,
  encryptEmail,
  hashEmail,
  maskEmail,
  normalizeEmail,
  sendAddressRemovedEmail,
  sendPasswordResetEmail,
  sendSecurityAlert,
  sendVerificationEmail,
} from '../email.js';
import { hub } from '../ws.js';
import {
  ApiError,
  clientIp,
  enforceRateLimit,
  isB64,
  isNativeClient,
  issueSession,
  jsonError,
  parseJson,
  recordSecurityEvent,
  requireAuth,
  requireStepUp,
  type AppEnv,
} from '../util.js';

const email = new Hono<AppEnv>();
const ARGON_OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1, algorithm: Algorithm.Argon2id };

const b64 = (min: number, max: number) =>
  z.string().refine((value) => isB64(value, min, max), { message: 'Invalid encrypted field.' });

const codeHashSchema = z.string().regex(/^[0-9a-f]{64}$/, 'Invalid recovery code hash.');
const recoveryCodeSetSchema = z
  .array(z.object({ hash: codeHashSchema, wrappedBackup: b64(60, 12000) }))
  .length(10);

email.get('/status', (c) => {
  return c.json({
    configured: isEmailConfigured(),
    provider: isEmailConfigured() ? CFG.emailProvider : 'none',
  });
});

email.get('/me', requireAuth, async (c) => {
  const user = c.get('user');
  const verified = await one<{ email_encrypted: string; verified_at: string; cooldown_until: string | null }>(
    'SELECT email_encrypted, verified_at, cooldown_until FROM emails WHERE user_id = $1 AND verified_at IS NOT NULL',
    [user.id],
  );
  const pending = await one<{ email_encrypted: string; expires_at: string }>(
    `SELECT email_encrypted, expires_at FROM email_codes
      WHERE user_id = $1 AND purpose = 'verify' AND used_at IS NULL AND expires_at > now()
      ORDER BY created_at DESC LIMIT 1`,
    [user.id],
  );
  let maskedVerified: string | null = null;
  let maskedPending: string | null = null;
  if (verified) {
    try {
      maskedVerified = maskEmail(decryptEmail(verified.email_encrypted));
    } catch {
      maskedVerified = null;
    }
  }
  if (pending) {
    try {
      maskedPending = maskEmail(decryptEmail(pending.email_encrypted));
    } catch {
      maskedPending = null;
    }
  }
  return c.json({
    configured: isEmailConfigured(),
    provider: isEmailConfigured() ? CFG.emailProvider : 'none',
    verifiedEmail: maskedVerified,
    verifiedAt: verified?.verified_at || null,
    resetCooldownUntil:
      verified?.cooldown_until && new Date(verified.cooldown_until).getTime() > Date.now()
        ? verified.cooldown_until
        : null,
    pendingEmail: maskedPending,
    pendingExpiresAt: pending?.expires_at || null,
  });
});

email.post('/me', requireAuth, requireStepUp, async (c) => {
  if (!isEmailConfigured()) {
    throw new ApiError(503, 'EMAIL_NOT_CONFIGURED', 'Email delivery is not configured on this server yet.');
  }
  const user = c.get('user');
  enforceRateLimit(`email-add:${user.id}`, 6, 3_600_000);
  const body = await parseJson(c, z.object({ address: z.string().email().max(200) }));
  const normalized = normalizeEmail(body.address);
  const eHash = hashEmail(normalized);
  const owner = await one<{ user_id: string }>('SELECT user_id FROM emails WHERE email_hash = $1 AND user_id <> $2', [
    eHash,
    user.id,
  ]);
  if (owner) {
    throw new ApiError(409, 'EMAIL_TAKEN', 'That email address cannot be attached to this account.');
  }
  const encrypted = encryptEmail(normalized);
  const code = String(crypto.randomInt(100000, 1000000));
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
  await q("DELETE FROM email_codes WHERE user_id = $1 AND purpose = 'verify' AND used_at IS NULL", [user.id]);
  await q(
    `INSERT INTO email_codes (id, user_id, purpose, email_hash, email_encrypted, code_hash, token_hash, expires_at)
     VALUES ($1, $2, 'verify', $3, $4, $5, $6, $7)`,
    [randomId(), user.id, eHash, encrypted, sha256Hex(code), sha256Hex(token), expiresAt],
  );
  const sent = await sendVerificationEmail(normalized, user.handle, code, token);
  if (!sent.sent) {
    throw new ApiError(502, 'EMAIL_SEND_FAILED', 'Could not send the confirmation email right now. Please try again later.');
  }
  return c.json({ ok: true, maskedEmail: maskEmail(normalized), expiresAt });
});

email.post('/me/verify', requireAuth, async (c) => {
  const user = c.get('user');
  enforceRateLimit(`email-verify:${user.id}`, 15, 900_000);
  const body = await parseJson(c, z.object({ code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code.') }));
  const row = await one<{ id: string; email_hash: string; email_encrypted: string; code_hash: string; attempts: number }>(
    `SELECT id, email_hash, email_encrypted, code_hash, attempts
       FROM email_codes
      WHERE user_id = $1 AND purpose = 'verify' AND used_at IS NULL AND expires_at > now()
      ORDER BY created_at DESC LIMIT 1`,
    [user.id],
  );
  if (!row) throw new ApiError(400, 'INVALID_CODE', 'That verification code expired. Request a new one.');
  if (row.attempts >= 5) {
    await q('UPDATE email_codes SET used_at = now() WHERE id = $1', [row.id]);
    throw new ApiError(429, 'TOO_MANY_ATTEMPTS', 'Too many wrong codes. Request a fresh email code.');
  }
  const actual = Buffer.from(sha256Hex(body.code), 'hex');
  const expected = Buffer.from(row.code_hash, 'hex');
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) {
    await q('UPDATE email_codes SET attempts = attempts + 1 WHERE id = $1', [row.id]);
    throw new ApiError(400, 'INVALID_CODE', 'That code did not match.');
  }
  const cooldownUntil = new Date(Date.now() + 24 * 3_600_000).toISOString();
  await tx(async (client) => {
    await client.query('DELETE FROM emails WHERE user_id = $1', [user.id]);
    await client.query(
      'INSERT INTO emails (id, user_id, email_hash, email_encrypted, verified_at, cooldown_until) VALUES ($1, $2, $3, $4, now(), $5)',
      [randomId(), user.id, row.email_hash, row.email_encrypted, cooldownUntil],
    );
    await client.query('UPDATE email_codes SET used_at = now() WHERE id = $1', [row.id]);
  });
  await recordSecurityEvent(user.id, 'email_verified', c);
  void sendSecurityAlert(user.id, 'Recovery email verified', 'This address is now linked to your Vesten account for alerts and password resets (after a 24-hour cooldown).');
  return c.json({ ok: true, maskedEmail: maskEmail(decryptEmail(row.email_encrypted)), cooldownUntil });
});

email.post('/verify-link', async (c) => {
  enforceRateLimit(`email-vlink:${clientIp(c)}`, 20, 900_000);
  const body = await parseJson(c, z.object({ token: z.string().min(20).max(200) }));
  const row = await one<{ id: string; user_id: string; email_hash: string; email_encrypted: string }>(
    `SELECT id, user_id, email_hash, email_encrypted
       FROM email_codes
      WHERE token_hash = $1 AND purpose = 'verify' AND used_at IS NULL AND expires_at > now()`,
    [sha256Hex(body.token)],
  );
  if (!row) throw new ApiError(400, 'INVALID_TOKEN', 'This verification link is invalid or expired.');
  const conflict = await one('SELECT 1 AS ok FROM emails WHERE email_hash = $1 AND user_id <> $2', [row.email_hash, row.user_id]);
  if (conflict) throw new ApiError(409, 'EMAIL_TAKEN', 'That email address is already linked to another account.');
  const cooldownUntil = new Date(Date.now() + 24 * 3_600_000).toISOString();
  await tx(async (client) => {
    await client.query('DELETE FROM emails WHERE user_id = $1', [row.user_id]);
    await client.query(
      'INSERT INTO emails (id, user_id, email_hash, email_encrypted, verified_at, cooldown_until) VALUES ($1, $2, $3, $4, now(), $5)',
      [randomId(), row.user_id, row.email_hash, row.email_encrypted, cooldownUntil],
    );
    await client.query('UPDATE email_codes SET used_at = now() WHERE id = $1', [row.id]);
  });
  await recordSecurityEvent(row.user_id, 'email_verified', c);
  return c.json({ ok: true, maskedEmail: maskEmail(decryptEmail(row.email_encrypted)) });
});

email.delete('/me', requireAuth, requireStepUp, async (c) => {
  const user = c.get('user');
  const existing = await one<{ email_encrypted: string }>('SELECT email_encrypted FROM emails WHERE user_id = $1', [user.id]);
  await q('DELETE FROM emails WHERE user_id = $1', [user.id]);
  await q("DELETE FROM email_codes WHERE user_id = $1 AND purpose = 'verify'", [user.id]);
  if (existing) {
    try {
      void sendAddressRemovedEmail(decryptEmail(existing.email_encrypted), user.handle);
    } catch {
      void 0;
    }
    await recordSecurityEvent(user.id, 'email_removed', c);
  }
  return c.json({ ok: true });
});

email.post('/reset/request', async (c) => {
  enforceRateLimit(`email-reset-ip:${clientIp(c)}`, 12, 900_000);
  const body = await parseJson(c, z.object({ address: z.string().email().max(200) }));
  if (isEmailConfigured()) {
    const normalized = normalizeEmail(body.address);
    const eHash = hashEmail(normalized);
    const row = await one<{ user_id: string; handle: string; cooldown_until: string | null }>(
      `SELECT e.user_id, u.handle, e.cooldown_until
         FROM emails e JOIN users u ON u.id = e.user_id
        WHERE e.email_hash = $1 AND e.verified_at IS NOT NULL AND u.deleted_at IS NULL`,
      [eHash],
    );
    if (row && (!row.cooldown_until || new Date(row.cooldown_until).getTime() <= Date.now())) {
      const token = crypto.randomBytes(32).toString('base64url');
      const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
      await q("DELETE FROM email_codes WHERE user_id = $1 AND purpose = 'reset' AND used_at IS NULL", [row.user_id]);
      await q(
        `INSERT INTO email_codes (id, user_id, purpose, email_hash, email_encrypted, code_hash, token_hash, expires_at)
         VALUES ($1, $2, 'reset', $3, $4, $5, $6, $7)`,
        [randomId(), row.user_id, eHash, encryptEmail(normalized), sha256Hex(token), sha256Hex(token), expiresAt],
      );
      void sendPasswordResetEmail(normalized, row.handle, token);
      await recordSecurityEvent(row.user_id, 'email_reset_requested', c);
    }
  }
  return c.json({ ok: true, message: 'If that verified email is on an active account past its cooldown, a reset link was sent.' });
});

email.post('/reset/complete', async (c) => {
  enforceRateLimit(`email-reset-complete:${clientIp(c)}`, 15, 900_000);
  const body = await parseJson(
    c,
    z.object({
      token: z.string().min(20).max(200),
      authKey: b64(32, 32),
      kdfSalt: b64(16, 16),
      pubBox: b64(32, 32).optional(),
      pubSign: b64(32, 32).optional(),
      keyBackup: b64(60, 12000),
      profile: z.object({ ciphertext: b64(16, 16000), nonce: b64(24, 24) }).optional(),
      selfWrappedKey: b64(80, 80).optional(),
      recoveryCodes: recoveryCodeSetSchema,
      confirmKeyReset: z.boolean().optional(),
    }),
  );
  const tokenRow = await one<{ id: string; user_id: string }>(
    `SELECT id, user_id FROM email_codes
      WHERE token_hash = $1 AND purpose = 'reset' AND used_at IS NULL AND expires_at > now()`,
    [sha256Hex(body.token)],
  );
  if (!tokenRow) throw new ApiError(400, 'INVALID_TOKEN', 'This reset link is invalid or expired.');
  if (!body.confirmKeyReset || !body.pubBox || !body.pubSign || !body.profile || !body.selfWrappedKey) {
    throw new ApiError(
      400,
      'KEY_RESET_REQUIRED',
      'Resetting via email without a recovery code requires confirming a fresh encryption key ring.',
    );
  }
  const hashes = new Set(body.recoveryCodes.map((entry) => entry.hash));
  if (hashes.size !== 10) throw new ApiError(400, 'VALIDATION', 'Recovery codes must be unique.');
  const authHash = await argonHash(body.authKey, ARGON_OPTIONS);
  const user = await tx(async (client) => {
    await client.query(
      'UPDATE users SET auth_hash = $1, kdf_salt = $2, pub_box = $3, pub_sign = $4, key_backup = $5, avatar_media_id = NULL WHERE id = $6',
      [authHash, body.kdfSalt, body.pubBox, body.pubSign, body.keyBackup, tokenRow.user_id],
    );
    await client.query(
      `INSERT INTO profiles (user_id, ciphertext, nonce, updated_at) VALUES ($1, $2, $3, now())
       ON CONFLICT (user_id) DO UPDATE SET ciphertext = EXCLUDED.ciphertext, nonce = EXCLUDED.nonce, updated_at = now()`,
      [tokenRow.user_id, body.profile!.ciphertext, body.profile!.nonce],
    );
    await client.query('DELETE FROM profile_keys WHERE owner_id = $1 OR viewer_id = $1', [tokenRow.user_id]);
    await client.query('INSERT INTO profile_keys (owner_id, viewer_id, wrapped_key) VALUES ($1, $1, $2)', [
      tokenRow.user_id,
      body.selfWrappedKey,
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
    await client.query('UPDATE email_codes SET used_at = now() WHERE id = $1', [tokenRow.id]);
    const revoked = await client.query<{ id: string }>(
      'UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL RETURNING id',
      [tokenRow.user_id],
    );
    for (const row of revoked.rows) hub.closeSession(tokenRow.user_id, row.id);
    const friendsRes = await client.query<{ friend_id: string }>(
      'SELECT friend_id FROM friendships WHERE user_id = $1',
      [tokenRow.user_id],
    );
    const u = await client.query<{ id: string; handle: string }>('SELECT id, handle FROM users WHERE id = $1', [tokenRow.user_id]);
    return { ...u.rows[0], friendIds: friendsRes.rows.map((r) => r.friend_id) };
  });
  for (const friendId of user.friendIds) {
    hub.sendToUser(friendId, { type: 'friend:changed' });
  }
  const session = await issueSession(c, user.id);
  await recordSecurityEvent(user.id, 'password_reset_email', c);
  void sendSecurityAlert(user.id, 'Password reset completed', 'Your Vesten password was reset via your verified email and a new key ring was generated. All prior sessions were signed out.');
  return c.json({ user: { id: user.id, handle: user.handle }, ...(isNativeClient(c) ? { token: session.token } : {}) });
});

email.onError((error, c) => jsonError(c, error));

export default email;
