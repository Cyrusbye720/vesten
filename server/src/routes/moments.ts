import crypto from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import { randomId } from '../config.js';
import { one, q, tx } from '../db.js';
import { notifyUser } from '../notify.js';
import { hub } from '../ws.js';
import {
  ApiError,
  decodePageToken,
  encodePageToken,
  isB64,
  isBlockedBetween,
  parseJson,
  rateLimit,
  requireAuth,
  uuidSchemaCheck,
  type AppEnv,
} from '../util.js';

const moments = new Hono<AppEnv>();
moments.use('*', requireAuth);

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'Invalid identifier.');
const b64 = (min: number, max: number) => z.string().refine((value) => isB64(value, min, max), { message: 'Invalid encrypted field.' });
const EMBER_TTL_HOURS = [1, 6, 24, 72] as const;

type Audience = 'friends' | 'inner' | 'crew' | 'selected' | 'only_me';

async function eligibleAudienceIds(authorId: string, audience: Audience, crewId?: string | null): Promise<Set<string>> {
  const ids = new Set<string>([authorId]);
  if (audience === 'only_me') return ids;
  if (audience === 'crew' && crewId) {
    const member = await one('SELECT 1 AS ok FROM conversation_members WHERE conversation_id = $1 AND user_id = $2', [
      crewId,
      authorId,
    ]);
    if (!member) throw new ApiError(403, 'FORBIDDEN', 'You are not a member of that Crew.');
    const rows = await q<{ user_id: string }>('SELECT user_id FROM conversation_members WHERE conversation_id = $1', [crewId]);
    for (const row of rows) ids.add(row.user_id);
    return ids;
  }
  const rows = await q<{ friend_id: string; inner_circle: boolean }>(
    `SELECT f.friend_id, f.inner_circle FROM friendships f JOIN users u ON u.id = f.friend_id
      WHERE f.user_id = $1 AND u.deleted_at IS NULL`,
    [authorId],
  );
  for (const row of rows) {
    if (audience === 'inner' && !row.inner_circle) continue;
    ids.add(row.friend_id);
  }
  return ids;
}

async function momentAudienceIds(momentId: string): Promise<string[]> {
  const rows = await q<{ user_id: string }>('SELECT user_id FROM moment_keys WHERE moment_id = $1', [momentId]);
  return rows.map((row) => row.user_id);
}

async function requireActiveMoment(momentId: string): Promise<{ id: string; author_id: string; kind: string }> {
  if (!uuidSchemaCheck(momentId)) throw new ApiError(404, 'NOT_FOUND', 'Moment not found.');
  const row = await one<{ id: string; author_id: string; kind: string; deleted_at: string | null; expires_at: string | null }>(
    'SELECT id, author_id, kind, deleted_at, expires_at FROM moments WHERE id = $1',
    [momentId],
  );
  if (!row || row.deleted_at || (row.expires_at && new Date(row.expires_at).getTime() <= Date.now())) {
    throw new ApiError(404, 'NOT_FOUND', 'This post is no longer available.');
  }
  return row;
}

async function hasMomentAccess(momentId: string, userId: string): Promise<boolean> {
  const key = await one('SELECT 1 AS ok FROM moment_keys WHERE moment_id = $1 AND user_id = $2', [momentId, userId]);
  return Boolean(key);
}

const createSchema = z.object({
  id: uuid,
  kind: z.enum(['moment', 'ember']),
  ciphertext: b64(16, 200_000),
  nonce: b64(24, 24),
  audience: z.enum(['friends', 'inner', 'crew', 'selected', 'only_me']),
  crewId: uuid.optional().nullable(),
  ttlHours: z.union([z.literal(1), z.literal(6), z.literal(24), z.literal(72)]).optional(),
  keys: z.array(z.object({ userId: uuid, wrappedKey: b64(80, 80) })).min(1).max(1000),
  mediaIds: z.array(uuid).max(4).optional(),
});

moments.post('/', rateLimit('moment-create', 60, 3_600_000, 'user'), async (c) => {
  const me = c.get('user');
  const body = await parseJson(c, createSchema);
  if (body.kind === 'ember' && !body.ttlHours) throw new ApiError(400, 'VALIDATION', 'Choose how long your Ember should glow.', { ttlHours: ['Choose a glow time.'] });
  if (body.kind === 'moment' && body.ttlHours) throw new ApiError(400, 'VALIDATION', 'Moments do not take a glow time.');
  if (body.audience === 'crew' && !body.crewId) throw new ApiError(400, 'VALIDATION', 'Pick a Crew for this post.');
  const existing = await one('SELECT 1 AS ok FROM moments WHERE id = $1', [body.id]);
  if (existing) throw new ApiError(409, 'CONFLICT', 'Post could not be saved. Please try again.');
  const eligible = await eligibleAudienceIds(me.id, body.audience, body.crewId);
  const keyMap = new Map<string, string>();
  for (const entry of body.keys) {
    if (eligible.has(entry.userId)) keyMap.set(entry.userId, entry.wrappedKey);
  }
  if (!keyMap.has(me.id)) throw new ApiError(400, 'VALIDATION', 'Your own key is required to save this post.');
  const expiresAt = body.kind === 'ember' && body.ttlHours ? new Date(Date.now() + body.ttlHours * 3_600_000).toISOString() : null;
  const mediaIds = body.mediaIds || [];
  await tx(async (client) => {
    await client.query(
      'INSERT INTO moments (id, author_id, kind, ciphertext, nonce, crew_id, expires_at) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [body.id, me.id, body.kind, body.ciphertext, body.nonce, body.audience === 'crew' ? body.crewId || null : null, expiresAt],
    );
    for (const [userId, wrappedKey] of keyMap.entries()) {
      await client.query('INSERT INTO moment_keys (moment_id, user_id, wrapped_key) VALUES ($1, $2, $3)', [body.id, userId, wrappedKey]);
    }
    if (mediaIds.length > 0) {
      await client.query('UPDATE media SET moment_id = $1 WHERE id = ANY($2::uuid[]) AND owner_id = $3 AND moment_id IS NULL', [
        body.id,
        mediaIds,
        me.id,
      ]);
    }
  });
  const recipients = [...keyMap.keys()].filter((userId) => userId !== me.id);
  const event = { type: 'moment:new', momentId: body.id, kind: body.kind, authorId: me.id };
  hub.sendToUsers([...keyMap.keys()], event);
  await Promise.all(
    recipients.map((userId) =>
      notifyUser(
        userId,
        body.kind === 'ember' ? 'ember' : 'moment',
        me.id,
        body.id,
        { kind: body.kind },
        {
          title: 'Vesten',
          body: body.kind === 'ember' ? 'A friend shared an Ember.' : 'A friend shared a Moment.',
          url: '/',
          tag: `moment-${body.id}`,
        },
      ),
    ),
  );
  return c.json({ id: body.id, createdAt: new Date().toISOString(), expiresAt }, 201);
});

moments.get('/', async (c) => {
  const me = c.get('user');
  const limitRaw = Number(c.req.query('limit') || '24');
  const limit = Math.min(Math.max(Number.isFinite(limitRaw) ? limitRaw : 24, 1), 50);
  const kindParam = c.req.query('kind');
  const kind = kindParam === 'moment' || kindParam === 'ember' ? kindParam : null;
  const archivedOnly = c.req.query('archived') === '1';
  const pageToken = decodePageToken(c.req.query('pageToken'));
  const rows = await q<any>(
    `SELECT m.id, m.author_id, m.kind, m.ciphertext, m.nonce, m.crew_id, m.created_at, m.edited_at, m.archived_at, m.expires_at,
            mk.wrapped_key AS my_wrapped_key, u.handle AS author_handle, u.pub_box AS author_pub_box, u.avatar_media_id AS author_avatar_media_id,
            EXISTS (SELECT 1 FROM moment_warms mw WHERE mw.moment_id = m.id AND mw.user_id = $1) AS warmed_by_me
       FROM moments m
       JOIN users u ON u.id = m.author_id
       JOIN moment_keys mk ON mk.moment_id = m.id AND mk.user_id = $1
      WHERE m.deleted_at IS NULL
        AND (m.expires_at IS NULL OR m.expires_at > now())
        AND (($5::boolean AND m.author_id = $1 AND m.archived_at IS NOT NULL)
             OR (NOT $5::boolean AND m.archived_at IS NULL))
        AND (m.author_id = $1 OR EXISTS (SELECT 1 FROM friendships f WHERE f.user_id = $1 AND f.friend_id = m.author_id)
             OR (m.crew_id IS NOT NULL AND EXISTS (SELECT 1 FROM conversation_members cm WHERE cm.conversation_id = m.crew_id AND cm.user_id = $1)))
        AND NOT EXISTS (
          SELECT 1 FROM blocks b
           WHERE (b.blocker_id = $1 AND b.blocked_id = m.author_id)
              OR (b.blocker_id = m.author_id AND b.blocked_id = $1)
        )
        AND ($2::timestamptz IS NULL OR (m.created_at, m.id) < ($2::timestamptz, $3::uuid))
        AND ($4::text IS NULL OR m.kind = $4)
      ORDER BY m.created_at DESC, m.id DESC
      LIMIT $6`,
    [me.id, pageToken?.createdAt ?? null, pageToken?.id ?? null, kind, archivedOnly, limit + 1],
  );
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  if (page.length === 0) return c.json({ items: [], nextPageToken: null });
  const ids = page.map((row) => row.id);
  const comments = await q<any>(
    `SELECT c.id, c.moment_id, c.author_id, c.ciphertext, c.nonce, c.created_at, u.handle AS author_handle
       FROM moment_comments c JOIN users u ON u.id = c.author_id
      WHERE c.moment_id = ANY($1::uuid[]) AND c.deleted_at IS NULL
      ORDER BY c.created_at ASC`,
    [ids],
  );
  const media = await q<any>('SELECT id, moment_id FROM media WHERE moment_id = ANY($1::uuid[]) ORDER BY created_at ASC', [ids]);
  const warms = await q<any>(
    `SELECT mw.moment_id, mw.user_id, u.handle, mw.ciphertext, mw.nonce
       FROM moment_warms mw JOIN users u ON u.id = mw.user_id
      WHERE mw.moment_id = ANY($1::uuid[])
      ORDER BY mw.created_at ASC`,
    [ids],
  );
  const commentMap = new Map<string, any[]>();
  for (const row of comments) {
    const list = commentMap.get(row.moment_id) || [];
    list.push({
      id: row.id,
      authorId: row.author_id,
      authorHandle: row.author_handle,
      ciphertext: row.ciphertext,
      nonce: row.nonce,
      createdAt: row.created_at,
    });
    commentMap.set(row.moment_id, list);
  }
  const mediaMap = new Map<string, string[]>();
  for (const row of media) {
    const list = mediaMap.get(row.moment_id) || [];
    list.push(row.id);
    mediaMap.set(row.moment_id, list);
  }
  const warmMap = new Map<string, any[]>();
  for (const row of warms) {
    const list = warmMap.get(row.moment_id) || [];
    list.push({ userId: row.user_id, handle: row.handle, ciphertext: row.ciphertext, nonce: row.nonce });
    warmMap.set(row.moment_id, list);
  }
  const holders = await q<any>('SELECT moment_id, user_id FROM moment_keys WHERE moment_id = ANY($1::uuid[])', [ids]);
  const holderMap = new Map<string, string[]>();
  for (const row of holders) {
    const list = holderMap.get(row.moment_id) || [];
    list.push(row.user_id);
    holderMap.set(row.moment_id, list);
  }
  const views = await q<any>(
    `SELECT mv.moment_id, mv.user_id, u.handle, mv.seen_at
       FROM moment_views mv JOIN users u ON u.id = mv.user_id
      WHERE mv.moment_id = ANY($1::uuid[])
      ORDER BY mv.seen_at ASC`,
    [ids],
  );
  const viewMap = new Map<string, any[]>();
  for (const row of views) {
    const list = viewMap.get(row.moment_id) || [];
    list.push({ userId: row.user_id, handle: row.handle, seenAt: row.seen_at });
    viewMap.set(row.moment_id, list);
  }
  const oldest = page[page.length - 1];
  return c.json({
    items: page.map((row) => ({
      id: row.id,
      authorId: row.author_id,
      authorHandle: row.author_handle,
      authorPubBox: row.author_pub_box,
      authorAvatarMediaId: row.author_avatar_media_id || null,
      kind: row.kind,
      crewId: row.crew_id || null,
      ciphertext: row.ciphertext,
      nonce: row.nonce,
      createdAt: row.created_at,
      editedAt: row.edited_at || null,
      archivedAt: row.archived_at || null,
      expiresAt: row.expires_at,
      wrappedKey: row.my_wrapped_key,
      mediaIds: mediaMap.get(row.id) || [],
      comments: commentMap.get(row.id) || [],
      warmedByMe: Boolean(row.warmed_by_me),
      warms: row.author_id === me.id ? warmMap.get(row.id) || [] : [],
      holderIds: holderMap.get(row.id) || [],
      seenBy: row.author_id === me.id ? viewMap.get(row.id) || [] : [],
    })),
    nextPageToken: hasMore && oldest ? encodePageToken(oldest.created_at, oldest.id) : null,
  });
});

moments.post('/:id/comments', rateLimit('comment-create', 180, 3_600_000, 'user'), async (c) => {
  const me = c.get('user');
  const momentId = c.req.param('id');
  const moment = await requireActiveMoment(momentId);
  if (!(await hasMomentAccess(momentId, me.id))) throw new ApiError(404, 'NOT_FOUND', 'This post is no longer available.');
  if (moment.author_id !== me.id && (await isBlockedBetween(me.id, moment.author_id))) {
    throw new ApiError(404, 'NOT_FOUND', 'This post is no longer available.');
  }
  const body = await parseJson(c, z.object({ id: uuid, ciphertext: b64(16, 16_000), nonce: b64(24, 24) }));
  const existing = await one('SELECT 1 AS ok FROM moment_comments WHERE id = $1', [body.id]);
  if (existing) throw new ApiError(409, 'CONFLICT', 'Comment could not be saved.');
  await q('INSERT INTO moment_comments (id, moment_id, author_id, ciphertext, nonce) VALUES ($1, $2, $3, $4, $5)', [
    body.id,
    momentId,
    me.id,
    body.ciphertext,
    body.nonce,
  ]);
  const audience = await momentAudienceIds(momentId);
  hub.sendToUsers(audience, { type: 'moment:updated', momentId });
  if (moment.author_id !== me.id) {
    await notifyUser(moment.author_id, 'comment', me.id, momentId, { commentId: body.id }, {
      title: 'Vesten',
      body: 'A friend commented on your post.',
      url: '/',
      tag: `comment-${momentId}`,
    });
  }
  return c.json(
    {
      comment: {
        id: body.id,
        authorId: me.id,
        authorHandle: me.handle,
        ciphertext: body.ciphertext,
        nonce: body.nonce,
        createdAt: new Date().toISOString(),
      },
    },
    201,
  );
});

moments.delete('/:id/comments/:commentId', async (c) => {
  const me = c.get('user');
  const momentId = c.req.param('id');
  const commentId = c.req.param('commentId');
  if (!uuidSchemaCheck(momentId) || !uuidSchemaCheck(commentId)) throw new ApiError(404, 'NOT_FOUND', 'Comment not found.');
  const row = await one<{ author_id: string; moment_author_id: string }>(
    `SELECT c.author_id, m.author_id AS moment_author_id
       FROM moment_comments c JOIN moments m ON m.id = c.moment_id
      WHERE c.id = $1 AND c.moment_id = $2 AND c.deleted_at IS NULL`,
    [commentId, momentId],
  );
  if (!row) throw new ApiError(404, 'NOT_FOUND', 'Comment not found.');
  if (row.author_id !== me.id && row.moment_author_id !== me.id) throw new ApiError(403, 'FORBIDDEN', 'You cannot remove this comment.');
  await q('UPDATE moment_comments SET deleted_at = now() WHERE id = $1', [commentId]);
  const audience = await momentAudienceIds(momentId);
  hub.sendToUsers(audience, { type: 'moment:updated', momentId });
  return c.json({ ok: true });
});

moments.put('/:id', async (c) => {
  const me = c.get('user');
  const momentId = c.req.param('id');
  const moment = await requireActiveMoment(momentId);
  if (moment.author_id !== me.id) throw new ApiError(403, 'FORBIDDEN', 'You can only edit your own posts.');
  const body = await parseJson(c, z.object({ ciphertext: b64(16, 200_000), nonce: b64(24, 24) }));
  await q('UPDATE moments SET ciphertext = $1, nonce = $2, edited_at = now() WHERE id = $3', [
    body.ciphertext,
    body.nonce,
    momentId,
  ]);
  const audience = await momentAudienceIds(momentId);
  hub.sendToUsers(audience, { type: 'moment:updated', momentId });
  return c.json({ ok: true });
});

moments.put('/:id/archive', async (c) => {
  const me = c.get('user');
  const momentId = c.req.param('id');
  const moment = await requireActiveMoment(momentId);
  if (moment.author_id !== me.id) throw new ApiError(403, 'FORBIDDEN', 'You can only archive your own posts.');
  const body = await parseJson(c, z.object({ archived: z.boolean() }));
  await q('UPDATE moments SET archived_at = $1 WHERE id = $2', [
    body.archived ? new Date().toISOString() : null,
    momentId,
  ]);
  const audience = await momentAudienceIds(momentId);
  hub.sendToUsers(audience, { type: 'moment:updated', momentId });
  return c.json({ ok: true, archived: body.archived });
});

moments.delete('/:id', async (c) => {
  const me = c.get('user');
  const momentId = c.req.param('id');
  const moment = await requireActiveMoment(momentId);
  if (moment.author_id !== me.id) throw new ApiError(403, 'FORBIDDEN', 'You can only delete your own posts.');
  const audience = await momentAudienceIds(momentId);
  await q('UPDATE moments SET deleted_at = now() WHERE id = $1', [momentId]);
  hub.sendToUsers(audience, { type: 'moment:deleted', momentId });
  return c.json({ ok: true });
});

moments.put('/:id/warm', async (c) => {
  const me = c.get('user');
  const momentId = c.req.param('id');
  const moment = await requireActiveMoment(momentId);
  if (!(await hasMomentAccess(momentId, me.id))) throw new ApiError(404, 'NOT_FOUND', 'This post is no longer available.');
  if (moment.author_id !== me.id && (await isBlockedBetween(me.id, moment.author_id))) {
    throw new ApiError(404, 'NOT_FOUND', 'This post is no longer available.');
  }
  const body = await parseJson(c, z.object({ ciphertext: b64(16, 2000), nonce: b64(24, 24) }));
  const existing = await one('SELECT 1 AS ok FROM moment_warms WHERE moment_id = $1 AND user_id = $2', [momentId, me.id]);
  await q(
    `INSERT INTO moment_warms (moment_id, user_id, ciphertext, nonce) VALUES ($1, $2, $3, $4)
     ON CONFLICT (moment_id, user_id) DO UPDATE SET ciphertext = EXCLUDED.ciphertext, nonce = EXCLUDED.nonce`,
    [momentId, me.id, body.ciphertext, body.nonce],
  );
  hub.sendToUser(moment.author_id, { type: 'moment:updated', momentId });
  if (moment.author_id !== me.id && !existing) {
    await notifyUser(moment.author_id, 'warm', me.id, momentId, {}, {
      title: 'Vesten',
      body: 'A friend warmed your Ember.',
      url: '/',
      tag: `warm-${momentId}`,
    });
  }
  return c.json({ ok: true });
});

moments.delete('/:id/warm', async (c) => {
  const me = c.get('user');
  const momentId = c.req.param('id');
  const moment = await requireActiveMoment(momentId);
  await q('DELETE FROM moment_warms WHERE moment_id = $1 AND user_id = $2', [momentId, me.id]);
  hub.sendToUser(moment.author_id, { type: 'moment:updated', momentId });
  return c.json({ ok: true });
});

moments.put('/:id/rekey', rateLimit('moment-rekey', 30, 3_600_000, 'user'), async (c) => {
  const me = c.get('user');
  const momentId = c.req.param('id');
  const moment = await requireActiveMoment(momentId);
  if (!(await hasMomentAccess(momentId, me.id))) throw new ApiError(404, 'NOT_FOUND', 'This post is no longer available.');
  const body = await parseJson(c, z.object({ targetUserId: uuid, wrappedKey: b64(80, 80) }));
  if (body.targetUserId !== moment.author_id) throw new ApiError(400, 'VALIDATION', 'Posts can only be restored to their author.');
  if (moment.author_id !== me.id && (await isBlockedBetween(me.id, moment.author_id))) {
    throw new ApiError(404, 'NOT_FOUND', 'This post is no longer available.');
  }
  await q(
    `INSERT INTO moment_keys (moment_id, user_id, wrapped_key) VALUES ($1, $2, $3)
     ON CONFLICT (moment_id, user_id) DO UPDATE SET wrapped_key = EXCLUDED.wrapped_key`,
    [momentId, body.targetUserId, body.wrappedKey],
  );
  hub.sendToUser(moment.author_id, { type: 'moment:updated', momentId });
  if (moment.author_id !== me.id) {
    await notifyUser(moment.author_id, 'moment', me.id, momentId, { kind: moment.kind }, {
      title: 'Vesten',
      body: 'A friend restored access to one of your posts.',
      url: '/',
      tag: `moment-rekey-${momentId}`,
    });
  }
  return c.json({ ok: true });
});

moments.post('/:id/view', rateLimit('moment-view', 600, 3_600_000, 'user'), async (c) => {
  const me = c.get('user');
  const momentId = c.req.param('id');
  const moment = await requireActiveMoment(momentId);
  if (!(await hasMomentAccess(momentId, me.id))) throw new ApiError(404, 'NOT_FOUND', 'This post is no longer available.');
  if (moment.author_id !== me.id && (await isBlockedBetween(me.id, moment.author_id))) {
    throw new ApiError(404, 'NOT_FOUND', 'This post is no longer available.');
  }
  if (moment.author_id === me.id) return c.json({ ok: true, recorded: false });
  const inserted = await q(
    `INSERT INTO moment_views (moment_id, user_id) VALUES ($1, $2)
     ON CONFLICT (moment_id, user_id) DO NOTHING RETURNING user_id`,
    [momentId, me.id],
  );
  if (inserted.length > 0) hub.sendToUser(moment.author_id, { type: 'moment:updated', momentId });
  return c.json({ ok: true, recorded: inserted.length > 0 });
});

export function newMomentId(): string {
  return crypto.randomUUID();
}

export default moments;
export const momentTtls = EMBER_TTL_HOURS;
export { randomId };
