import { Hono } from 'hono';
import { z } from 'zod';
import { randomId } from '../config.js';
import { one, q, tx } from '../db.js';
import { notifyUser } from '../notify.js';
import { hub } from '../ws.js';
import {
  ApiError,
  areFriends,
  isB64,
  isBlockedBetween,
  normalizeHandle,
  parseJson,
  rateLimit,
  requireAuth,
  uuidSchemaCheck,
  validateHandle,
  type AppEnv,
} from '../util.js';

const social = new Hono<AppEnv>();
social.use('*', requireAuth);

const handleLookupSchema = z.string().min(1).max(40);

social.get('/users/lookup', async (c) => {
  const raw = c.req.query('handle') || '';
  const parsed = handleLookupSchema.safeParse(raw);
  if (!parsed.success) throw new ApiError(400, 'VALIDATION', 'Enter a handle to search.');
  const me = c.get('user');
  const handle = normalizeHandle(raw);
  if (validateHandle(handle)) return c.json({ found: false });
  const target = await one<{ id: string; handle: string; discoverable: boolean }>(
    'SELECT id, handle, discoverable FROM users WHERE handle = $1 AND deleted_at IS NULL',
    [handle],
  );
  if (!target) return c.json({ found: false });
  if (target.id === me.id) {
    return c.json({ found: true, user: { id: target.id, handle: target.handle, isSelf: true, isFriend: false } });
  }
  const friend = await areFriends(me.id, target.id);
  const blockedByMe = await one('SELECT 1 AS ok FROM blocks WHERE blocker_id = $1 AND blocked_id = $2', [me.id, target.id]);
  const blockedByThem = await one('SELECT 1 AS ok FROM blocks WHERE blocker_id = $1 AND blocked_id = $2', [target.id, me.id]);
  if (!friend && (!target.discoverable || blockedByMe || blockedByThem)) return c.json({ found: false });
  const outgoing = await one<{ id: string }>(
    "SELECT id FROM friend_requests WHERE from_id = $1 AND to_id = $2 AND status = 'pending'",
    [me.id, target.id],
  );
  const incoming = await one<{ id: string }>(
    "SELECT id FROM friend_requests WHERE from_id = $1 AND to_id = $2 AND status = 'pending'",
    [target.id, me.id],
  );
  return c.json({
    found: true,
    user: {
      id: target.id,
      handle: target.handle,
      isSelf: false,
      isFriend: friend,
      blockedByMe: Boolean(blockedByMe),
      outgoingRequestId: outgoing?.id || null,
      incomingRequestId: incoming?.id || null,
    },
  });
});

function toIsoOrNull(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export function serializeFriendRow(
  row: {
    id: string;
    handle: string;
    pub_box: string;
    pub_sign: string;
    inner_circle: boolean;
    presence_visible: boolean;
    last_seen_at?: string | Date | null;
    avatar_media_id?: string | null;
    wrapped_key?: string | null;
    profile_ciphertext?: string | null;
    profile_nonce?: string | null;
    has_my_key?: boolean;
  },
  isOnlineFn: (userId: string) => boolean = hub.isOnline,
) {
  const lastSeenIso = toIsoOrNull(row.last_seen_at);
  const recent = lastSeenIso ? Date.now() - Date.parse(lastSeenIso) < 90_000 : false;
  return {
    id: row.id,
    handle: row.handle,
    pubBox: row.pub_box,
    pubSign: row.pub_sign,
    innerCircle: row.inner_circle,
    online: row.presence_visible ? (isOnlineFn(row.id) || recent) : false,
    lastSeenAt: row.presence_visible ? lastSeenIso : null,
    avatarMediaId: row.avatar_media_id || null,
    wrappedKey: row.wrapped_key || null,
    profile: row.profile_ciphertext ? { ciphertext: row.profile_ciphertext, nonce: row.profile_nonce } : null,
    needsMyKey: !row.has_my_key,
  };
}

social.get('/friends', async (c) => {
  const me = c.get('user');
  const friendRows = await q<any>(
    `SELECT f.friend_id AS id, u.handle, u.pub_box, u.pub_sign, u.presence_visible, u.avatar_media_id, f.inner_circle,
            (SELECT max(s.last_seen_at) FROM sessions s WHERE s.user_id = u.id) AS last_seen_at,
            pk.wrapped_key, p.ciphertext AS profile_ciphertext, p.nonce AS profile_nonce,
            EXISTS (SELECT 1 FROM profile_keys mine WHERE mine.owner_id = $1 AND mine.viewer_id = f.friend_id) AS has_my_key
       FROM friendships f
       JOIN users u ON u.id = f.friend_id
       LEFT JOIN profile_keys pk ON pk.owner_id = f.friend_id AND pk.viewer_id = $1
       LEFT JOIN profiles p ON p.user_id = f.friend_id
      WHERE f.user_id = $1 AND u.deleted_at IS NULL
      ORDER BY lower(u.handle::text)`,
    [me.id],
  );
  const incoming = await q<any>(
    `SELECT fr.id AS request_id, u.id, u.handle, fr.note, fr.created_at
       FROM friend_requests fr JOIN users u ON u.id = fr.from_id
      WHERE fr.to_id = $1 AND fr.status = 'pending' AND u.deleted_at IS NULL
      ORDER BY fr.created_at DESC`,
    [me.id],
  );
  const outgoing = await q<any>(
    `SELECT fr.id AS request_id, u.id, u.handle, fr.note, fr.created_at
       FROM friend_requests fr JOIN users u ON u.id = fr.to_id
      WHERE fr.from_id = $1 AND fr.status = 'pending' AND u.deleted_at IS NULL
      ORDER BY fr.created_at DESC`,
    [me.id],
  );
  return c.json({
    friends: friendRows.map((row) => serializeFriendRow(row)),
    incoming: incoming.map((row) => ({ requestId: row.request_id, id: row.id, handle: row.handle, note: row.note || '', createdAt: row.created_at })),
    outgoing: outgoing.map((row) => ({ requestId: row.request_id, id: row.id, handle: row.handle, note: row.note || '', createdAt: row.created_at })),
  });
});

const requestSchema = z.object({ handle: z.string().min(1).max(40), note: z.string().max(160).optional() });

social.post('/friends/requests', rateLimit('friend-request', 40, 3_600_000, 'user'), async (c) => {
  const me = c.get('user');
  const body = await parseJson(c, requestSchema);
  const handle = normalizeHandle(body.handle);
  if (handle === me.handle.toLowerCase()) throw new ApiError(400, 'VALIDATION', 'You cannot add yourself.');
  const target = await one<{ id: string; handle: string; discoverable: boolean }>(
    'SELECT id, handle, discoverable FROM users WHERE handle = $1 AND deleted_at IS NULL',
    [handle],
  );
  if (!target || !target.discoverable || (await isBlockedBetween(me.id, target.id))) {
    throw new ApiError(404, 'NOT_FOUND', 'No account found with that handle.');
  }
  if (await areFriends(me.id, target.id)) throw new ApiError(409, 'ALREADY_FRIENDS', 'You are already friends.');
  const incoming = await one<{ id: string }>(
    "SELECT id FROM friend_requests WHERE from_id = $1 AND to_id = $2 AND status = 'pending'",
    [target.id, me.id],
  );
  if (incoming) throw new ApiError(409, 'REQUEST_INCOMING', 'They already sent you a request. Accept it from Friends.');
  const existing = await one<{ id: string }>(
    "SELECT id FROM friend_requests WHERE from_id = $1 AND to_id = $2 AND status = 'pending'",
    [me.id, target.id],
  );
  if (existing) throw new ApiError(409, 'ALREADY_SENT', 'You already sent them a request.');
  const requestId = randomId();
  const note = (body.note || '').trim().slice(0, 160);
  await q("INSERT INTO friend_requests (id, from_id, to_id, note, status) VALUES ($1, $2, $3, $4, 'pending')", [requestId, me.id, target.id, note]);
  await notifyUser(target.id, 'friend_request', me.id, requestId, {}, {
    title: 'Vesten',
    body: 'Someone sent you a friend request.',
    url: '/friends',
    tag: `friend-request-${requestId}`,
  });
  hub.sendToUser(target.id, { type: 'friend:changed' });
  hub.sendToUser(me.id, { type: 'friend:changed' });
  return c.json({ requestId }, 201);
});

social.post('/friends/requests/:id/accept', async (c) => {
  const me = c.get('user');
  const requestId = c.req.param('id');
  if (!uuidSchemaCheck(requestId)) throw new ApiError(404, 'NOT_FOUND', 'Request not found.');
  const fromId = await tx(async (client) => {
    const updated = await client.query<{ from_id: string }>(
      "UPDATE friend_requests SET status = 'accepted', responded_at = now() WHERE id = $1 AND to_id = $2 AND status = 'pending' RETURNING from_id",
      [requestId, me.id],
    );
    if (updated.rows.length === 0) throw new ApiError(404, 'NOT_FOUND', 'Request not found.');
    const from = updated.rows[0].from_id;
    await client.query(
      'INSERT INTO friendships (user_id, friend_id) VALUES ($1, $2), ($2, $1) ON CONFLICT DO NOTHING',
      [me.id, from],
    );
    return from;
  });
  await notifyUser(fromId, 'friend_accept', me.id, requestId, {}, {
    title: 'Vesten',
    body: 'Your friend request was accepted.',
    url: '/friends',
    tag: `friend-accept-${requestId}`,
  });
  hub.sendToUser(fromId, { type: 'friend:changed' });
  hub.sendToUser(me.id, { type: 'friend:changed' });
  return c.json({ ok: true, friendId: fromId });
});

social.post('/friends/requests/:id/decline', async (c) => {
  const me = c.get('user');
  const requestId = c.req.param('id');
  if (!uuidSchemaCheck(requestId)) throw new ApiError(404, 'NOT_FOUND', 'Request not found.');
  const row = await one<{ from_id: string }>(
    "UPDATE friend_requests SET status = 'declined', responded_at = now() WHERE id = $1 AND to_id = $2 AND status = 'pending' RETURNING from_id",
    [requestId, me.id],
  );
  if (!row) throw new ApiError(404, 'NOT_FOUND', 'Request not found.');
  hub.sendToUser(row.from_id, { type: 'friend:changed' });
  return c.json({ ok: true });
});

social.delete('/friends/:id', async (c) => {
  const me = c.get('user');
  const friendId = c.req.param('id');
  if (!uuidSchemaCheck(friendId)) throw new ApiError(404, 'NOT_FOUND', 'Friend not found.');
  const friend = await one<{ id: string }>('SELECT friend_id AS id FROM friendships WHERE user_id = $1 AND friend_id = $2', [me.id, friendId]);
  if (!friend) throw new ApiError(404, 'NOT_FOUND', 'Friend not found.');
  await tx(async (client) => {
    await client.query('DELETE FROM friendships WHERE (user_id = $1 AND friend_id = $2) OR (user_id = $2 AND friend_id = $1)', [me.id, friendId]);
    await client.query('DELETE FROM profile_keys WHERE (owner_id = $1 AND viewer_id = $2) OR (owner_id = $2 AND viewer_id = $1)', [me.id, friendId]);
  });
  hub.sendToUser(friendId, { type: 'friend:changed' });
  hub.sendToUser(me.id, { type: 'friend:changed' });
  return c.json({ ok: true });
});

social.put('/friends/:id/profile-key', async (c) => {
  const me = c.get('user');
  const friendId = c.req.param('id');
  if (!uuidSchemaCheck(friendId)) throw new ApiError(404, 'NOT_FOUND', 'Friend not found.');
  if (!(await areFriends(me.id, friendId))) throw new ApiError(403, 'FORBIDDEN', 'You can only share profile keys with friends.');
  const body = await parseJson(c, z.object({ wrappedKey: z.string().refine((value) => isB64(value, 80, 80), { message: 'Invalid wrapped key.' }) }));
  await q(
    `INSERT INTO profile_keys (owner_id, viewer_id, wrapped_key) VALUES ($1, $2, $3)
     ON CONFLICT (owner_id, viewer_id) DO UPDATE SET wrapped_key = EXCLUDED.wrapped_key, updated_at = now()`,
    [me.id, friendId, body.wrappedKey],
  );
  hub.sendToUser(friendId, { type: 'friend:changed' });
  return c.json({ ok: true });
});

social.put('/friends/:id/inner', async (c) => {
  const me = c.get('user');
  const friendId = c.req.param('id');
  if (!uuidSchemaCheck(friendId)) throw new ApiError(404, 'NOT_FOUND', 'Friend not found.');
  const body = await parseJson(c, z.object({ inner: z.boolean() }));
  const row = await one<{ friend_id: string }>(
    'UPDATE friendships SET inner_circle = $1 WHERE user_id = $2 AND friend_id = $3 RETURNING friend_id',
    [body.inner, me.id, friendId],
  );
  if (!row) throw new ApiError(404, 'NOT_FOUND', 'Friend not found.');
  return c.json({ ok: true, innerCircle: body.inner });
});

social.get('/blocks', async (c) => {
  const me = c.get('user');
  const rows = await q<any>(
    `SELECT b.blocked_id AS id, u.handle, b.created_at
       FROM blocks b JOIN users u ON u.id = b.blocked_id
      WHERE b.blocker_id = $1 ORDER BY b.created_at DESC`,
    [me.id],
  );
  return c.json({ blocks: rows.map((row) => ({ id: row.id, handle: row.handle, createdAt: row.created_at })) });
});

social.post('/blocks/:id', async (c) => {
  const me = c.get('user');
  const targetId = c.req.param('id');
  if (!uuidSchemaCheck(targetId) || targetId === me.id) throw new ApiError(400, 'VALIDATION', 'Invalid account.');
  const target = await one('SELECT 1 AS ok FROM users WHERE id = $1 AND deleted_at IS NULL', [targetId]);
  if (!target) throw new ApiError(404, 'NOT_FOUND', 'Account not found.');
  await tx(async (client) => {
    await client.query('INSERT INTO blocks (blocker_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [me.id, targetId]);
    await client.query('DELETE FROM friendships WHERE (user_id = $1 AND friend_id = $2) OR (user_id = $2 AND friend_id = $1)', [me.id, targetId]);
    await client.query('DELETE FROM profile_keys WHERE (owner_id = $1 AND viewer_id = $2) OR (owner_id = $2 AND viewer_id = $1)', [me.id, targetId]);
    await client.query(
      "UPDATE friend_requests SET status = 'declined', responded_at = now() WHERE status = 'pending' AND ((from_id = $1 AND to_id = $2) OR (from_id = $2 AND to_id = $1))",
      [me.id, targetId],
    );
  });
  hub.sendToUser(targetId, { type: 'friend:changed' });
  hub.sendToUser(me.id, { type: 'friend:changed' });
  return c.json({ ok: true });
});

social.delete('/blocks/:id', async (c) => {
  const me = c.get('user');
  const targetId = c.req.param('id');
  if (!uuidSchemaCheck(targetId)) throw new ApiError(400, 'VALIDATION', 'Invalid account.');
  await q('DELETE FROM blocks WHERE blocker_id = $1 AND blocked_id = $2', [me.id, targetId]);
  hub.sendToUser(me.id, { type: 'friend:changed' });
  return c.json({ ok: true });
});

social.post('/reports', rateLimit('report-user', 10, 3600_000, 'user'), async (c) => {
  const me = c.get('user');
  const body = await parseJson(
    c,
    z.object({
      targetUserId: z.string().uuid(),
      reason: z.string().trim().min(2).max(120),
      details: z.string().trim().max(500).optional(),
    }),
  );
  if (body.targetUserId === me.id) throw new ApiError(400, 'VALIDATION', 'Invalid account.');
  await q(
    'INSERT INTO reports (id, reporter_id, target_user_id, reason, details) VALUES ($1, $2, $3, $4, $5)',
    [randomId(), me.id, body.targetUserId, body.reason, body.details || ''],
  );
  return c.json({ ok: true }, 201);
});

export default social;
