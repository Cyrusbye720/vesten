import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticatorTransport,
} from '@simplewebauthn/server';
import { Hono } from 'hono';
import { z } from 'zod';
import { CFG, allowedOrigins, randomId } from '../config.js';
import { one, q } from '../db.js';
import { sendSecurityAlert } from '../email.js';
import {
  ApiError,
  clientIp,
  enforceRateLimit,
  isB64,
  isNativeClient,
  issueSession,
  jsonError,
  normalizeHandle,
  parseJson,
  recordSecurityEvent,
  requireAuth,
  requireStepUp,
  type AppEnv,
} from '../util.js';

const passkeys = new Hono<AppEnv>();

const b64Opt = z
  .string()
  .refine((value) => isB64(value, 60, 12000), { message: 'Invalid encrypted backup.' })
  .optional();

function expectedOrigins(): string[] {
  return allowedOrigins().filter((origin) => origin.startsWith('https://') || origin.startsWith('http://localhost'));
}

passkeys.get('/config', (c) => {
  return c.json({
    enabled: CFG.passkeysEnabled,
    rpId: CFG.rpId,
    rpName: CFG.rpName,
  });
});

passkeys.get('/', requireAuth, async (c) => {
  const user = c.get('user');
  const rows = await q<any>(
    `SELECT id, credential_id, aaguid, backed_up, (prf_wrapped_backup IS NOT NULL) AS has_prf, label, created_at, last_used_at
       FROM passkeys WHERE user_id = $1 ORDER BY created_at DESC`,
    [user.id],
  );
  return c.json({
    enabled: CFG.passkeysEnabled,
    rpId: CFG.rpId,
    passkeys: rows.map((row) => ({
      id: row.id,
      credentialId: row.credential_id,
      aaguid: row.aaguid,
      backedUp: row.backed_up,
      hasPrf: Boolean(row.has_prf),
      label: row.label,
      createdAt: row.created_at,
      lastUsedAt: row.last_used_at,
    })),
  });
});

passkeys.post('/register/options', requireAuth, requireStepUp, async (c) => {
  if (!CFG.passkeysEnabled) throw new ApiError(503, 'PASSKEYS_DISABLED', 'Passkeys are not enabled on this server.');
  const user = c.get('user');
  const existing = await q<{ credential_id: string; transports: string[] }>(
    'SELECT credential_id, transports FROM passkeys WHERE user_id = $1',
    [user.id],
  );
  if (existing.length >= 10) throw new ApiError(400, 'LIMIT_REACHED', 'You can save up to 10 passkeys on one account.');
  const options = await generateRegistrationOptions({
    rpName: CFG.rpName,
    rpID: CFG.rpId,
    userName: user.handle,
    userID: Buffer.from(user.id, 'utf8'),
    attestationType: 'none',
    excludeCredentials: existing.map((item) => ({
      id: item.credential_id,
      transports: Array.isArray(item.transports) ? (item.transports as AuthenticatorTransport[]) : undefined,
    })),
    authenticatorSelection: {
      residentKey: 'required',
      userVerification: 'required',
    },
  });
  await q(
    'INSERT INTO auth_challenges (id, purpose, user_id, challenge, expires_at) VALUES ($1, $2, $3, $4, $5)',
    [randomId(), 'register', user.id, options.challenge, new Date(Date.now() + 5 * 60_000).toISOString()],
  );
  return c.json(options);
});

passkeys.post('/register/verify', requireAuth, requireStepUp, async (c) => {
  if (!CFG.passkeysEnabled) throw new ApiError(503, 'PASSKEYS_DISABLED', 'Passkeys are not enabled on this server.');
  const user = c.get('user');
  const body = await parseJson(
    c,
    z.object({
      response: z.any(),
      label: z.string().trim().min(1).max(60).optional(),
      prfWrappedBackup: b64Opt,
    }),
  );
  const clientDataRaw = typeof body.response?.response?.clientDataJSON === 'string' ? body.response.response.clientDataJSON : '';
  if (!clientDataRaw) throw new ApiError(400, 'INVALID_PASSKEY', 'Missing passkey response data.');
  let challenge = '';
  try {
    const parsed = JSON.parse(Buffer.from(clientDataRaw, 'base64url').toString('utf8'));
    challenge = String(parsed.challenge || '');
  } catch {
    throw new ApiError(400, 'INVALID_PASSKEY', 'Malformed passkey response.');
  }
  const chRow = await one<{ id: string }>(
    `SELECT id FROM auth_challenges
      WHERE challenge = $1 AND purpose = 'register' AND user_id = $2 AND used_at IS NULL AND expires_at > now()`,
    [challenge, user.id],
  );
  if (!chRow) throw new ApiError(400, 'CHALLENGE_EXPIRED', 'Passkey registration timed out. Please try again.');
  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response: body.response,
      expectedChallenge: challenge,
      expectedOrigin: expectedOrigins(),
      expectedRPID: CFG.rpId,
      requireUserVerification: true,
    });
  } catch (error) {
    throw new ApiError(400, 'PASSKEY_VERIFY_FAILED', error instanceof Error ? error.message : 'Could not verify passkey.');
  }
  if (!verification.verified || !verification.registrationInfo) {
    throw new ApiError(400, 'PASSKEY_VERIFY_FAILED', 'Passkey verification failed.');
  }
  const info = verification.registrationInfo;
  const transports = Array.isArray(body.response?.response?.transports) ? body.response.response.transports : [];
  const label = body.label || 'Passkey';
  await q('UPDATE auth_challenges SET used_at = now() WHERE id = $1', [chRow.id]);
  const id = randomId();
  await q(
    `INSERT INTO passkeys (id, user_id, credential_id, public_key, counter, transports, aaguid, backed_up, prf_wrapped_backup, label)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10)`,
    [
      id,
      user.id,
      info.credential.id,
      Buffer.from(info.credential.publicKey).toString('base64url'),
      info.credential.counter,
      JSON.stringify(transports),
      info.aaguid || '',
      Boolean(info.credentialBackedUp),
      body.prfWrappedBackup || null,
      label,
    ],
  );
  await recordSecurityEvent(user.id, 'passkey_added', c, { label });
  void sendSecurityAlert(user.id, 'Passkey added', `A passkey named "${label}" was added to your Vesten account.`);
  return c.json({ ok: true, id, label }, 201);
});

passkeys.patch('/:id', requireAuth, requireStepUp, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const body = await parseJson(c, z.object({ label: z.string().trim().min(1).max(60) }));
  const row = await one<{ id: string }>('UPDATE passkeys SET label = $1 WHERE id = $2 AND user_id = $3 RETURNING id', [
    body.label,
    id,
    user.id,
  ]);
  if (!row) throw new ApiError(404, 'NOT_FOUND', 'Passkey not found.');
  return c.json({ ok: true, label: body.label });
});

passkeys.delete('/:id', requireAuth, requireStepUp, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const row = await one<{ label: string }>('DELETE FROM passkeys WHERE id = $1 AND user_id = $2 RETURNING label', [
    id,
    user.id,
  ]);
  if (!row) throw new ApiError(404, 'NOT_FOUND', 'Passkey not found.');
  await recordSecurityEvent(user.id, 'passkey_removed', c, { label: row.label });
  void sendSecurityAlert(user.id, 'Passkey removed', `Passkey "${row.label}" was removed from your Vesten account.`);
  return c.json({ ok: true });
});

passkeys.post('/auth/options', async (c) => {
  if (!CFG.passkeysEnabled) throw new ApiError(503, 'PASSKEYS_DISABLED', 'Passkeys are not enabled on this server.');
  enforceRateLimit(`pk-opt:${clientIp(c)}`, 60, 900_000);
  const body = await parseJson(c, z.object({ handle: z.string().max(40).optional() }).catch({} as any));
  let allowCredentials: { id: string; transports?: AuthenticatorTransport[] }[] = [];
  if (body?.handle) {
    const handle = normalizeHandle(body.handle);
    const rows = await q<{ credential_id: string; transports: string[] }>(
      `SELECT p.credential_id, p.transports
         FROM passkeys p JOIN users u ON u.id = p.user_id
        WHERE u.handle = $1 AND u.deleted_at IS NULL`,
      [handle],
    );
    allowCredentials = rows.map((row) => ({
      id: row.credential_id,
      transports: Array.isArray(row.transports) ? (row.transports as AuthenticatorTransport[]) : undefined,
    }));
  }
  const options = await generateAuthenticationOptions({
    rpID: CFG.rpId,
    userVerification: 'required',
    allowCredentials: allowCredentials.length > 0 ? allowCredentials : undefined,
  });
  await q(
    'INSERT INTO auth_challenges (id, purpose, user_id, challenge, expires_at) VALUES ($1, $2, NULL, $3, $4)',
    [randomId(), 'auth', options.challenge, new Date(Date.now() + 5 * 60_000).toISOString()],
  );
  return c.json(options);
});

passkeys.post('/auth/verify', async (c) => {
  if (!CFG.passkeysEnabled) throw new ApiError(503, 'PASSKEYS_DISABLED', 'Passkeys are not enabled on this server.');
  enforceRateLimit(`pk-ver:${clientIp(c)}`, 40, 900_000);
  const body = await parseJson(c, z.object({ response: z.any() }));
  const credentialId = typeof body.response?.id === 'string' ? body.response.id : '';
  const clientDataRaw = typeof body.response?.response?.clientDataJSON === 'string' ? body.response.response.clientDataJSON : '';
  if (!credentialId || !clientDataRaw) throw new ApiError(400, 'INVALID_PASSKEY', 'Missing passkey sign-in data.');
  let challenge = '';
  try {
    const parsed = JSON.parse(Buffer.from(clientDataRaw, 'base64url').toString('utf8'));
    challenge = String(parsed.challenge || '');
  } catch {
    throw new ApiError(400, 'INVALID_PASSKEY', 'Malformed passkey response.');
  }
  const chRow = await one<{ id: string }>(
    `SELECT id FROM auth_challenges
      WHERE challenge = $1 AND purpose = 'auth' AND used_at IS NULL AND expires_at > now()`,
    [challenge],
  );
  if (!chRow) throw new ApiError(400, 'CHALLENGE_EXPIRED', 'Passkey sign-in timed out. Please try again.');
  const row = await one<any>(
    `SELECT p.id, p.user_id, p.credential_id, p.public_key, p.counter, p.transports, p.prf_wrapped_backup,
            u.handle, u.key_backup, u.kdf_salt
       FROM passkeys p JOIN users u ON u.id = p.user_id
      WHERE p.credential_id = $1 AND u.deleted_at IS NULL`,
    [credentialId],
  );
  if (!row) throw new ApiError(401, 'INVALID_PASSKEY', 'That passkey is not registered on Vesten.');
  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response: body.response,
      expectedChallenge: challenge,
      expectedOrigin: expectedOrigins(),
      expectedRPID: CFG.rpId,
      credential: {
        id: row.credential_id,
        publicKey: new Uint8Array(Buffer.from(row.public_key, 'base64url')),
        counter: Number(row.counter || 0),
        transports: Array.isArray(row.transports) ? (row.transports as AuthenticatorTransport[]) : undefined,
      },
      requireUserVerification: true,
    });
  } catch (error) {
    throw new ApiError(401, 'PASSKEY_VERIFY_FAILED', error instanceof Error ? error.message : 'Passkey verification failed.');
  }
  if (!verification.verified) throw new ApiError(401, 'PASSKEY_VERIFY_FAILED', 'Passkey verification failed.');
  await q('UPDATE auth_challenges SET used_at = now() WHERE id = $1', [chRow.id]);
  await q('UPDATE passkeys SET counter = $1, last_used_at = now() WHERE id = $2', [
    verification.authenticationInfo.newCounter,
    row.id,
  ]);
  const session = await issueSession(c, row.user_id);
  await recordSecurityEvent(row.user_id, 'login_passkey', c);
  return c.json({
    user: { id: row.user_id, handle: row.handle },
    keyBackup: row.key_backup,
    kdfSalt: row.kdf_salt,
    prfWrappedBackup: row.prf_wrapped_backup || null,
    ...(isNativeClient(c) ? { token: session.token } : {}),
  });
});

passkeys.onError((error, c) => jsonError(c, error));

export default passkeys;
