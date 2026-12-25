import crypto from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import { randomId, sha256Hex } from '../config.js';
import { one, q } from '../db.js';
import {
  ApiError,
  clientIp,
  enforceRateLimit,
  isB64,
  issueSession,
  jsonError,
  parseJson,
  recordSecurityEvent,
  requireAuth,
  uuidSchemaCheck,
  type AppEnv,
} from '../util.js';

const qr = new Hono<AppEnv>();

const b64 = (min: number, max: number) =>
  z.string().refine((value) => isB64(value, min, max), { message: 'Invalid encrypted field.' });

function randomCode(): string {
  const num = crypto.randomInt(100000, 999999);
  return String(num);
}

qr.post('/start', async (c) => {
  enforceRateLimit(`qr-start:${clientIp(c)}`, 30, 600_000);
  const body = await parseJson(
    c,
    z.object({
      pubBox: b64(32, 32),
      deviceLabel: z.string().trim().min(1).max(60).optional(),
    }),
  );
  const id = randomId();
  const code = randomCode();
  const pollToken = crypto.randomBytes(24).toString('base64url');
  const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString();
  await q(
    `INSERT INTO qr_login_requests (id, code, token_hash, pub_box, device_label, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [id, code, sha256Hex(pollToken), body.pubBox, body.deviceLabel || 'Vesten Desktop', expiresAt],
  );
  return c.json({ requestId: id, code, pollToken, pubBox: body.pubBox, expiresAt }, 201);
});

qr.get('/status/:pollToken', async (c) => {
  const pollToken = c.req.param('pollToken');
  if (!pollToken || pollToken.length < 20 || pollToken.length > 100) {
    throw new ApiError(404, 'NOT_FOUND', 'Login request not found.');
  }
  const row = await one<{
    id: string;
    status: string;
    approved_by: string | null;
    sealed_payload: string | null;
    expires_at: string;
  }>(
    `SELECT id, status, approved_by, sealed_payload, expires_at
       FROM qr_login_requests
      WHERE token_hash = $1`,
    [sha256Hex(pollToken)],
  );
  if (!row) throw new ApiError(404, 'NOT_FOUND', 'Login request not found.');
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    return c.json({ status: 'expired' });
  }
  if (row.status === 'pending') {
    return c.json({ status: 'pending' });
  }
  if (row.status === 'consumed' || !row.approved_by || !row.sealed_payload) {
    return c.json({ status: 'consumed' });
  }
  const claimed = await one<{ id: string }>(
    `UPDATE qr_login_requests
        SET status = 'consumed', sealed_payload = NULL
      WHERE id = $1 AND status = 'approved'
      RETURNING id`,
    [row.id],
  );
  if (!claimed) return c.json({ status: 'consumed' });
  const userRow = await one<{ id: string; handle: string }>(
    'SELECT id, handle FROM users WHERE id = $1 AND deleted_at IS NULL',
    [row.approved_by],
  );
  if (!userRow) return c.json({ status: 'expired' });
  const session = await issueSession(c, userRow.id);
  await recordSecurityEvent(userRow.id, 'qr_login', c);
  return c.json({
    status: 'approved',
    token: session.token,
    user: { id: userRow.id, handle: userRow.handle },
    sealedKeyring: row.sealed_payload,
  });
});

qr.get('/lookup', requireAuth, async (c) => {
  const id = c.req.query('id');
  const code = (c.req.query('code') || '').trim();
  let row: { id: string; pub_box: string; device_label: string; expires_at: string } | null = null;
  if (id && uuidSchemaCheck(id)) {
    row = await one(
      `SELECT id, pub_box, device_label, expires_at
         FROM qr_login_requests
        WHERE id = $1 AND status = 'pending' AND expires_at > now()`,
      [id],
    );
  } else if (/^\d{6}$/.test(code)) {
    row = await one(
      `SELECT id, pub_box, device_label, expires_at
         FROM qr_login_requests
        WHERE code = $1 AND status = 'pending' AND expires_at > now()
        ORDER BY created_at DESC LIMIT 1`,
      [code],
    );
  }
  if (!row) throw new ApiError(404, 'NOT_FOUND', 'That pairing code expired or was not found.');
  return c.json({
    requestId: row.id,
    pubBox: row.pub_box,
    deviceLabel: row.device_label,
    expiresAt: row.expires_at,
  });
});

qr.post('/approve', requireAuth, async (c) => {
  const me = c.get('user');
  const body = await parseJson(
    c,
    z.object({
      requestId: z.string().refine(uuidSchemaCheck, 'Invalid request identifier.'),
      sealedKeyring: z.string().min(40).max(16000),
    }),
  );
  const updated = await one<{ id: string }>(
    `UPDATE qr_login_requests
        SET status = 'approved', approved_by = $1, sealed_payload = $2
      WHERE id = $3 AND status = 'pending' AND expires_at > now()
      RETURNING id`,
    [me.id, body.sealedKeyring, body.requestId],
  );
  if (!updated) throw new ApiError(404, 'NOT_FOUND', 'That pairing code expired or was already used.');
  return c.json({ ok: true });
});

qr.onError((error, c) => jsonError(c, error));

export default qr;
