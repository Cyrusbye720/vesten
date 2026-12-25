import fs from 'node:fs/promises';
import path from 'node:path';
import { Hono } from 'hono';
import { z } from 'zod';
import { CFG, randomId } from '../config.js';
import { one, q, pool } from '../db.js';
import { sendSecurityAlert } from '../email.js';
import { hub } from '../ws.js';
import {
  ApiError,
  clearSessionCookie,
  isB64,
  normalizeHandle,
  parseJson,
  rateLimit,
  recordSecurityEvent,
  requireAuth,
  requireStepUp,
  stepUpActive,
  uuidSchemaCheck,
  validateHandle,
  type AppEnv,
} from '../util.js';

const account = new Hono<AppEnv>();
account.use('*', requireAuth);

account.post('/ws/ticket', (c) => {
  const me = c.get('user');
  const session = c.get('session');
  return c.json({ ticket: hub.createTicket(me.id, session.id) });
});

function handleChangeAllowedAt(row: { created_at: string | Date; handle_changed_at: string | Date | null }): Date {
  const created = new Date(row.created_at).getTime() + 7 * 86_400_000;
  const changed = row.handle_changed_at ? new Date(row.handle_changed_at).getTime() + 30 * 86_400_000 : 0;
  return new Date(Math.max(created, changed));
}

account.get('/me', async (c) => {
  const me = c.get('user');
  const row = await one<any>(
    `SELECT u.id, u.handle, u.created_at, u.discoverable, u.presence_visible, u.typing_enabled, u.handle_changed_at, u.avatar_media_id,
            p.ciphertext AS profile_ct, p.nonce AS profile_nonce
       FROM users u LEFT JOIN profiles p ON p.user_id = u.id
      WHERE u.id = $1`,
    [me.id],
  );
  if (!row) throw new ApiError(401, 'UNAUTHENTICATED', 'Please sign in again.');
  const allowedAt = handleChangeAllowedAt(row);
  return c.json({
    user: {
      id: row.id,
      handle: row.handle,
      createdAt: row.created_at,
      avatarMediaId: row.avatar_media_id || null,
      settings: {
        discoverable: row.discoverable,
        presenceVisible: row.presence_visible,
        typingEnabled: row.typing_enabled,
      },
      profile: row.profile_ct ? { ciphertext: row.profile_ct, nonce: row.profile_nonce } : null,
      handleChangeAllowedAt: allowedAt.getTime() > Date.now() ? allowedAt.toISOString() : null,
      stepUp: stepUpActive(c.get('session').stepUpUntil),
    },
  });
});

account.put('/me/avatar', async (c) => {
  const me = c.get('user');
  const body = await parseJson(c, z.object({ mediaId: z.string().refine(uuidSchemaCheck, 'Invalid media identifier.') }));
  const media = await one<{ id: string }>('SELECT id FROM media WHERE id = $1 AND owner_id = $2', [body.mediaId, me.id]);
  if (!media) throw new ApiError(404, 'NOT_FOUND', 'Avatar upload not found.');
  const previous = await one<{ avatar_media_id: string | null }>('SELECT avatar_media_id FROM users WHERE id = $1', [me.id]);
  await q("UPDATE media SET purpose = 'avatar' WHERE id = $1", [body.mediaId]);
  await q('UPDATE users SET avatar_media_id = $1 WHERE id = $2', [body.mediaId, me.id]);
  if (previous?.avatar_media_id && previous.avatar_media_id !== body.mediaId) {
    await q('DELETE FROM media WHERE id = $1 AND owner_id = $2', [previous.avatar_media_id, me.id]);
    await fs.unlink(path.join(CFG.dataDir, 'media', previous.avatar_media_id)).catch(() => undefined);
  }
  const friends = await q<{ friend_id: string }>('SELECT friend_id FROM friendships WHERE user_id = $1', [me.id]);
  hub.sendToUsers(friends.map((row) => row.friend_id), { type: 'friend:changed' });
  hub.sendToUser(me.id, { type: 'me:changed' });
  return c.json({ ok: true, avatarMediaId: body.mediaId });
});

account.delete('/me/avatar', async (c) => {
  const me = c.get('user');
  const previous = await one<{ avatar_media_id: string | null }>('SELECT avatar_media_id FROM users WHERE id = $1', [me.id]);
  await q('UPDATE users SET avatar_media_id = NULL WHERE id = $1', [me.id]);
  if (previous?.avatar_media_id) {
    await q('DELETE FROM media WHERE id = $1 AND owner_id = $2', [previous.avatar_media_id, me.id]);
    await fs.unlink(path.join(CFG.dataDir, 'media', previous.avatar_media_id)).catch(() => undefined);
  }
  const friends = await q<{ friend_id: string }>('SELECT friend_id FROM friendships WHERE user_id = $1', [me.id]);
  hub.sendToUsers(friends.map((row) => row.friend_id), { type: 'friend:changed' });
  hub.sendToUser(me.id, { type: 'me:changed' });
  return c.json({ ok: true });
});

account.put('/me/profile', async (c) => {
  const me = c.get('user');
  const body = await parseJson(
    c,
    z.object({
      ciphertext: z.string().refine((value) => isB64(value, 16, 16000), { message: 'Profile is too large.' }),
      nonce: z.string().refine((value) => isB64(value, 24, 24), { message: 'Invalid nonce.' }),
    }),
  );
  await q(
    `INSERT INTO profiles (user_id, ciphertext, nonce, updated_at) VALUES ($1, $2, $3, now())
     ON CONFLICT (user_id) DO UPDATE SET ciphertext = EXCLUDED.ciphertext, nonce = EXCLUDED.nonce, updated_at = now()`,
    [me.id, body.ciphertext, body.nonce],
  );
  const friends = await q<{ friend_id: string }>('SELECT friend_id FROM friendships WHERE user_id = $1', [me.id]);
  hub.sendToUsers(friends.map((row) => row.friend_id), { type: 'friend:changed' });
  return c.json({ ok: true });
});

account.put('/me/settings', async (c) => {
  const me = c.get('user');
  const body = await parseJson(
    c,
    z.object({
      discoverable: z.boolean().optional(),
      presenceVisible: z.boolean().optional(),
      typingEnabled: z.boolean().optional(),
    }),
  );
  const row = await one<any>(
    `UPDATE users
        SET discoverable = COALESCE($1, discoverable),
            presence_visible = COALESCE($2, presence_visible),
            typing_enabled = COALESCE($3, typing_enabled)
      WHERE id = $4
      RETURNING discoverable, presence_visible, typing_enabled`,
    [body.discoverable ?? null, body.presenceVisible ?? null, body.typingEnabled ?? null, me.id],
  );
  if (body.presenceVisible !== undefined) void hub.broadcastPresence(me.id);
  return c.json({
    settings: {
      discoverable: row.discoverable,
      presenceVisible: row.presence_visible,
      typingEnabled: row.typing_enabled,
    },
  });
});

account.put('/me/handle', rateLimit('handle-change', 6, 86_400_000, 'user'), async (c) => {
  const me = c.get('user');
  const body = await parseJson(c, z.object({ handle: z.string().min(3).max(20) }));
  const handle = normalizeHandle(body.handle);
  const problem = validateHandle(handle);
  if (problem) throw new ApiError(400, 'VALIDATION', problem, { handle: [problem] });
  if (handle === me.handle.toLowerCase()) return c.json({ handle });
  const row = await one<any>('SELECT handle, created_at, handle_changed_at FROM users WHERE id = $1', [me.id]);
  const allowedAt = handleChangeAllowedAt(row);
  if (allowedAt.getTime() > Date.now()) {
    throw new ApiError(403, 'HANDLE_COOLDOWN', `You can change your handle on ${allowedAt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}.`);
  }
  try {
    await q('UPDATE users SET handle = $1, handle_changed_at = now() WHERE id = $2', [handle, me.id]);
  } catch (error: any) {
    if (error?.code === '23505') throw new ApiError(409, 'HANDLE_TAKEN', 'That handle is already taken.', { handle: ['That handle is already taken.'] });
    throw error;
  }
  await recordSecurityEvent(me.id, 'handle_changed', c, { from: me.handle, to: handle });
  void sendSecurityAlert(me.id, 'Handle changed', `Your Vesten handle changed from @${me.handle} to @${handle}.`);
  const friends = await q<{ friend_id: string }>('SELECT friend_id FROM friendships WHERE user_id = $1', [me.id]);
  hub.sendToUsers(friends.map((r) => r.friend_id), { type: 'friend:changed' });
  hub.sendToUser(me.id, { type: 'me:changed' });
  return c.json({ handle });
});

account.get('/me/export', requireStepUp, async (c) => {
  const me = c.get('user');
  const userRow = await one<any>(
    'SELECT id, handle, created_at, discoverable, presence_visible, typing_enabled, pub_box, pub_sign, kdf_salt, key_backup FROM users WHERE id = $1',
    [me.id],
  );
  const profile = await one<any>('SELECT ciphertext, nonce, updated_at FROM profiles WHERE user_id = $1', [me.id]);
  const sessions = (
    await q<any>(
      'SELECT id, created_at, last_seen_at, expires_at, user_agent, revoked_at FROM sessions WHERE user_id = $1 ORDER BY created_at DESC',
      [me.id],
    )
  ).map((row) => ({ ...row, ip: null }));
  const friends = await q<any>(
    `SELECT f.friend_id AS id, u.handle, f.inner_circle, f.created_at
       FROM friendships f JOIN users u ON u.id = f.friend_id WHERE f.user_id = $1 ORDER BY f.created_at`,
    [me.id],
  );
  const blocks = await q<any>('SELECT blocked_id AS id, created_at FROM blocks WHERE blocker_id = $1', [me.id]);
  const conversations = await q<any>(
    `SELECT c.id, c.type, c.created_at, cm.wrapped_key, cm.joined_at, cm.last_read_at
       FROM conversation_members cm JOIN conversations c ON c.id = cm.conversation_id
      WHERE cm.user_id = $1 ORDER BY c.created_at`,
    [me.id],
  );
  const conversationIds = conversations.map((row) => row.id);
  const members = conversationIds.length
    ? await q<any>(
        `SELECT cm.conversation_id, cm.user_id, cm.role, u.handle, cm.wrapped_key, cm.joined_at
           FROM conversation_members cm JOIN users u ON u.id = cm.user_id
          WHERE cm.conversation_id = ANY($1::uuid[])`,
        [conversationIds],
      )
    : [];
  const crewMeta = conversationIds.length
    ? await q<any>('SELECT conversation_id, ciphertext, nonce, updated_at FROM crew_meta WHERE conversation_id = ANY($1::uuid[])', [conversationIds])
    : [];
  const messages = conversationIds.length
    ? await q<any>(
        `SELECT id, conversation_id, sender_id, ciphertext, nonce, created_at, edited_at, deleted_at
           FROM messages WHERE conversation_id = ANY($1::uuid[]) ORDER BY created_at`,
        [conversationIds],
      )
    : [];
  const plans = conversationIds.length
    ? await q<any>(
        `SELECT id, conversation_id, created_by, message_id, ciphertext, nonce, created_at, updated_at
           FROM plans WHERE conversation_id = ANY($1::uuid[]) ORDER BY created_at`,
        [conversationIds],
      )
    : [];
  const planIds = plans.map((row) => row.id);
  const rsvps = planIds.length
    ? await q<any>('SELECT plan_id, user_id, ciphertext, nonce, updated_at FROM plan_rsvps WHERE plan_id = ANY($1::uuid[])', [planIds])
    : [];
  const moments = await q<any>(
    `SELECT m.id, m.kind, m.ciphertext, m.nonce, m.created_at, m.expires_at, m.deleted_at, mk.wrapped_key,
            (SELECT json_agg(json_build_object('id', md.id, 'size', md.size)) FROM media md WHERE md.moment_id = m.id) AS media
       FROM moments m LEFT JOIN moment_keys mk ON mk.moment_id = m.id AND mk.user_id = $1
      WHERE m.author_id = $1 ORDER BY m.created_at`,
    [me.id],
  );
  const momentComments = await q<any>(
    'SELECT id, moment_id, ciphertext, nonce, created_at, deleted_at FROM moment_comments WHERE author_id = $1 ORDER BY created_at',
    [me.id],
  );
  const momentWarms = await q<any>(
    'SELECT moment_id, ciphertext, nonce, created_at FROM moment_warms WHERE user_id = $1 ORDER BY created_at',
    [me.id],
  );
  const notifications = await q<any>(
    'SELECT id, type, actor_id, entity_id, data, created_at, read_at FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 500',
    [me.id],
  );
  const securityEvents = (
    await q<any>(
      'SELECT type, user_agent, meta, created_at FROM security_events WHERE user_id = $1 ORDER BY created_at DESC LIMIT 200',
      [me.id],
    )
  ).map((row) => ({ ...row, ip: null }));
  return c.json({
    exportedAt: new Date().toISOString(),
    format: 'hearth-export-v1',
    encryptionNote:
      'All user content in this export is stored exactly as the server holds it: end-to-end encrypted ciphertext. Your private keys are not included. Decrypt with your password-derived key or recovery code.',
    user: userRow,
    profile,
    sessions,
    friends,
    blocks,
    conversations: { list: conversations, members, crewMeta, messages, plans, rsvps },
    moments: { authored: moments, comments: momentComments, warms: momentWarms },
    notifications,
    securityEvents,
  });
});

account.delete('/me', requireStepUp, async (c) => {
  const me = c.get('user');
  const body = await parseJson(c, z.object({ confirmHandle: z.string().min(1).max(40) }));
  const confirmation = normalizeHandle(body.confirmHandle);
  const row = await one<{ handle: string }>('SELECT handle FROM users WHERE id = $1', [me.id]);
  if (!row || confirmation !== row.handle.toLowerCase()) {
    throw new ApiError(400, 'VALIDATION', 'Type your handle exactly to confirm.', { confirmHandle: ['Type your handle exactly to confirm.'] });
  }
  const mediaRows = await q<{ id: string }>(
    'SELECT id FROM media WHERE owner_id = $1 OR moment_id IN (SELECT id FROM moments WHERE author_id = $1)',
    [me.id],
  );
  await pool.query('DELETE FROM users WHERE id = $1', [me.id]);
  hub.closeUser(me.id);
  hub.sendToUser(me.id, { type: 'account:deleted' });
  clearSessionCookie(c);
  await Promise.all(
    mediaRows.map((media) => fs.unlink(path.join(CFG.dataDir, 'media', media.id)).catch(() => undefined)),
  );
  return c.json({ ok: true });
});

account.get('/notifications', async (c) => {
  const me = c.get('user');
  const rows = await q<any>(
    `SELECT n.id, n.type, n.actor_id, n.entity_id, n.data, n.created_at, n.read_at, u.handle AS actor_handle
       FROM notifications n LEFT JOIN users u ON u.id = n.actor_id
      WHERE n.user_id = $1 ORDER BY n.created_at DESC LIMIT 60`,
    [me.id],
  );
  const unread = rows.filter((row) => !row.read_at).length;
  return c.json({
    notifications: rows.map((row) => ({
      id: row.id,
      type: row.type,
      actorId: row.actor_id,
      actorHandle: row.actor_handle,
      entityId: row.entity_id,
      data: row.data,
      createdAt: row.created_at,
      readAt: row.read_at,
    })),
    unread,
  });
});

account.post('/notifications/read', async (c) => {
  const me = c.get('user');
  const body = await parseJson(c, z.object({ ids: z.array(z.string()).max(200).optional() }));
  if (body.ids && body.ids.length) {
    const valid = body.ids.filter(uuidSchemaCheck);
    if (valid.length) {
      await q('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND id = ANY($2::uuid[]) AND read_at IS NULL', [me.id, valid]);
    }
  } else {
    await q('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [me.id]);
  }
  return c.json({ ok: true });
});

account.get('/push/key', async (c) => {
  return c.json({ publicKey: CFG.vapidPublicKey || null });
});

account.post('/push/subscribe', async (c) => {
  const me = c.get('user');
  const body = await parseJson(
    c,
    z.object({
      endpoint: z.string().url().max(2000),
      keys: z.object({ p256dh: z.string().min(10).max(400), auth: z.string().min(8).max(200) }),
    }),
  );
  await q(
    `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth`,
    [randomId(), me.id, body.endpoint, body.keys.p256dh, body.keys.auth],
  );
  return c.json({ ok: true });
});

account.delete('/push/subscribe', async (c) => {
  const me = c.get('user');
  const body = await parseJson(c, z.object({ endpoint: z.string().url().max(2000) }));
  await q('DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2', [me.id, body.endpoint]);
  return c.json({ ok: true });
});

account.post('/push/fcm', async (c) => {
  const me = c.get('user');
  const body = await parseJson(
    c,
    z.object({
      token: z.string().min(20).max(4096),
      platform: z.enum(['android', 'ios']).default('android'),
    }),
  );
  await q(
    `INSERT INTO fcm_tokens (id, user_id, token, platform, updated_at) VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id, platform = EXCLUDED.platform, updated_at = now()`,
    [randomId(), me.id, body.token, body.platform],
  );
  return c.json({ ok: true });
});

account.delete('/push/fcm', async (c) => {
  const me = c.get('user');
  const body = await parseJson(c, z.object({ token: z.string().min(10).max(4096) }));
  await q('DELETE FROM fcm_tokens WHERE user_id = $1 AND token = $2', [me.id, body.token]);
  return c.json({ ok: true });
});

export default account;
