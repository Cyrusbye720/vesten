import crypto from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { Hono } from 'hono';
import { z } from 'zod';
import { CFG, randomId, sha256Hex } from '../config.js';
import { one, q, tx } from '../db.js';
import { memberIdsOf, notifyPlanMembers, pushToOfflineMembers } from '../notify.js';
import { hub } from '../ws.js';
import {
  ApiError,
  areFriends,
  decodePageToken,
  encodePageToken,
  isB64,
  isBlockedBetween,
  parseJson,
  rateLimit,
  requireAuth,
  requireConversationMember,
  uuidSchemaCheck,
  type AppContext,
  type AppEnv,
} from '../util.js';

const chat = new Hono<AppEnv>();
chat.use('*', requireAuth);

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'Invalid identifier.');
const b64 = (min: number, max: number) => z.string().refine((value) => isB64(value, min, max), { message: 'Invalid encrypted field.' });

type MessageRow = {
  id: string;
  conversation_id?: string;
  sender_id: string | null;
  reply_to_id?: string | null;
  ciphertext: string | null;
  nonce: string | null;
  forwarded?: boolean;
  expires_at?: string | null;
  delivered_at?: string | null;
  created_at: string;
  edited_at?: string | null;
  deleted_at: string | null;
  reactions?: { userId: string; ciphertext: string; nonce: string }[];
};

function serializeMessage(row: MessageRow) {
  return {
    id: row.id,
    senderId: row.sender_id,
    replyToId: row.reply_to_id || null,
    ciphertext: row.ciphertext,
    nonce: row.nonce,
    forwarded: Boolean(row.forwarded),
    expiresAt: toIsoTimestamp(row.expires_at),
    deliveredAt: toIsoTimestamp(row.delivered_at),
    createdAt: row.created_at,
    editedAt: row.edited_at || null,
    deleted: Boolean(row.deleted_at),
    reactions: row.reactions || [],
  };
}

async function assertDirectMessageAllowed(conversationId: string, meId: string): Promise<void> {
  const other = await one<{ user_id: string }>(
    'SELECT user_id FROM conversation_members WHERE conversation_id = $1 AND user_id <> $2 LIMIT 1',
    [conversationId, meId],
  );
  if (!other) return;
  if (await isBlockedBetween(meId, other.user_id)) {
    throw new ApiError(403, 'BLOCKED', 'This conversation is unavailable.');
  }
}

export function toIsoTimestamp(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export function serializeConversationMember(
  row: {
    user_id: string;
    handle: string;
    role: string;
    wrapped_key: string;
    presence_visible: boolean;
    last_seen_at?: string | Date | null;
    last_read_at?: string | Date | null;
    read_receipts_enabled?: boolean | null;
    avatar_media_id?: string | null;
  },
  isOnlineFn: (userId: string) => boolean = hub.isOnline,
  options?: { includeReadReceipts?: boolean },
) {
  const lastSeenIso = toIsoTimestamp(row.last_seen_at);
  const recent = lastSeenIso ? Date.now() - Date.parse(lastSeenIso) < 90_000 : false;
  const showRead = row.read_receipts_enabled !== false && options?.includeReadReceipts !== false;
  return {
    id: row.user_id,
    handle: row.handle,
    role: row.role,
    wrappedKey: row.wrapped_key,
    online: row.presence_visible ? (isOnlineFn(row.user_id) || recent) : false,
    lastSeenAt: row.presence_visible ? lastSeenIso : null,
    lastReadAt: showRead ? toIsoTimestamp(row.last_read_at) : null,
    avatarMediaId: row.avatar_media_id || null,
  };
}

export function buildConversationReadEvent(conversationId: string, userId: string, readAt: string) {
  return {
    type: 'conversation:read' as const,
    conversationId,
    userId,
    readAt,
  };
}

chat.get('/conversations', async (c) => {
  const me = c.get('user');
  const convRows = await q<any>(
    `SELECT c.id, c.type, c.created_at, c.disappear_seconds, c.pinned_message_id,
            cm.wrapped_key, cm.last_read_at, cm.role,
            cm.read_receipts_enabled, cm.typing_visible, cm.wallpaper_media_id,
            cmeta.ciphertext AS meta_ct, cmeta.nonce AS meta_nonce
       FROM conversation_members cm
       JOIN conversations c ON c.id = cm.conversation_id
       LEFT JOIN crew_meta cmeta ON cmeta.conversation_id = c.id
       LEFT JOIN dm_pairs dp ON dp.conversation_id = c.id
      WHERE cm.user_id = $1 AND (c.type = 'crew' OR dp.conversation_id IS NOT NULL)
      ORDER BY COALESCE((SELECT max(m.created_at) FROM messages m WHERE m.conversation_id = c.id AND m.deleted_at IS NULL AND (m.expires_at IS NULL OR m.expires_at > now())), c.created_at) DESC`,
    [me.id],
  );
  if (convRows.length === 0) return c.json({ conversations: [] });
  const ids = convRows.map((row) => row.id);
  const members = await q<any>(
    `SELECT cm.conversation_id, cm.user_id, cm.role, cm.wrapped_key, cm.last_read_at, cm.read_receipts_enabled,
            u.handle, u.presence_visible, u.avatar_media_id,
            (SELECT max(s.last_seen_at) FROM sessions s WHERE s.user_id = u.id) AS last_seen_at
       FROM conversation_members cm JOIN users u ON u.id = cm.user_id
      WHERE cm.conversation_id = ANY($1::uuid[]) AND u.deleted_at IS NULL
      ORDER BY cm.joined_at`,
    [ids],
  );
  const lastMessages = await q<any>(
    `SELECT DISTINCT ON (m.conversation_id) m.conversation_id, m.id, m.sender_id, m.reply_to_id, m.ciphertext, m.nonce, m.forwarded, m.expires_at, m.created_at, m.edited_at, m.deleted_at
       FROM messages m
      WHERE m.conversation_id = ANY($1::uuid[])
        AND (m.expires_at IS NULL OR m.expires_at > now())
      ORDER BY m.conversation_id, m.created_at DESC, m.id DESC`,
    [ids],
  );
  const unread = await q<any>(
    `SELECT m.conversation_id, count(*)::int AS unread
       FROM messages m
       JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = $1
      WHERE m.conversation_id = ANY($2::uuid[])
        AND m.sender_id IS DISTINCT FROM $1
        AND m.deleted_at IS NULL
        AND (m.expires_at IS NULL OR m.expires_at > now())
        AND (cm.last_read_at IS NULL OR m.created_at > cm.last_read_at)
      GROUP BY m.conversation_id`,
    [me.id, ids],
  );
  const myReceiptsByConv = new Map(convRows.map((row) => [row.id, row.read_receipts_enabled !== false]));
  const memberMap = new Map<string, any[]>();
  for (const row of members) {
    const list = memberMap.get(row.conversation_id) || [];
    list.push(
      serializeConversationMember(row, hub.isOnline, {
        includeReadReceipts: myReceiptsByConv.get(row.conversation_id) !== false,
      }),
    );
    memberMap.set(row.conversation_id, list);
  }
  const lastMap = new Map(lastMessages.map((row) => [row.conversation_id, row]));
  const unreadMap = new Map(unread.map((row) => [row.conversation_id, row.unread]));
  return c.json({
    conversations: convRows.map((row) => {
      const last = lastMap.get(row.id);
      return {
        id: row.id,
        type: row.type,
        createdAt: row.created_at,
        role: row.role,
        wrappedKey: row.wrapped_key,
        lastReadAt: row.last_read_at,
        disappearSeconds: Number(row.disappear_seconds || 0),
        pinnedMessageId: row.pinned_message_id || null,
        myReadReceiptsEnabled: row.read_receipts_enabled !== false,
        myTypingVisible: row.typing_visible !== false,
        myWallpaperMediaId: row.wallpaper_media_id || null,
        meta: row.meta_ct ? { ciphertext: row.meta_ct, nonce: row.meta_nonce } : null,
        members: memberMap.get(row.id) || [],
        lastMessage: last
          ? {
              id: last.id,
              senderId: last.sender_id,
              ciphertext: last.ciphertext,
              nonce: last.nonce,
              createdAt: last.created_at,
              deleted: Boolean(last.deleted_at),
            }
          : null,
        unread: unreadMap.get(row.id) || 0,
      };
    }),
  });
});

chat.post('/conversations/dm', rateLimit('dm-create', 60, 3_600_000, 'user'), async (c) => {
  const me = c.get('user');
  const body = await parseJson(
    c,
    z.object({
      userId: uuid,
      wrappedSelf: b64(80, 80),
      wrappedOther: b64(80, 80),
      forceNew: z.boolean().optional(),
      expectedConversationId: uuid.optional().nullable(),
    }),
  );
  if (body.userId === me.id) throw new ApiError(400, 'VALIDATION', 'You cannot message yourself.');
  const target = await one<{ id: string }>('SELECT id FROM users WHERE id = $1 AND deleted_at IS NULL', [body.userId]);
  if (!target) throw new ApiError(404, 'NOT_FOUND', 'Account not found.');
  if (!(await areFriends(me.id, body.userId))) throw new ApiError(403, 'FORBIDDEN', 'You can only message friends.');
  if (await isBlockedBetween(me.id, body.userId)) throw new ApiError(403, 'BLOCKED', 'You cannot message this account.');
  const low = me.id < body.userId ? me.id : body.userId;
  const high = me.id < body.userId ? body.userId : me.id;
  const conversationId = randomId();
  const outcome = await tx(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`dm:${low}:${high}`]);
    const existing = (
      await client.query<{ conversation_id: string }>('SELECT conversation_id FROM dm_pairs WHERE user_low = $1 AND user_high = $2 FOR UPDATE', [low, high])
    ).rows[0];
    if (existing && !body.forceNew) return { id: existing.conversation_id, existing: true };
    if (existing && body.expectedConversationId && body.expectedConversationId !== existing.conversation_id) {
      throw new ApiError(409, 'CONFLICT', 'This conversation was already replaced. Open it again.');
    }
    await client.query("INSERT INTO conversations (id, type, created_by) VALUES ($1, 'dm', $2)", [conversationId, me.id]);
    await client.query(
      'INSERT INTO conversation_members (conversation_id, user_id, role, wrapped_key) VALUES ($1, $2, $3, $4), ($1, $5, $6, $7)',
      [conversationId, me.id, 'member', body.wrappedSelf, body.userId, 'member', body.wrappedOther],
    );
    if (existing) {
      const expected = body.expectedConversationId || existing.conversation_id;
      const updated = await client.query(
        'UPDATE dm_pairs SET conversation_id = $3 WHERE user_low = $1 AND user_high = $2 AND conversation_id = $4',
        [low, high, conversationId, expected],
      );
      if (updated.rowCount !== 1) throw new ApiError(409, 'CONFLICT', 'This conversation was already replaced. Open it again.');
    } else {
      await client.query('INSERT INTO dm_pairs (user_low, user_high, conversation_id) VALUES ($1, $2, $3)', [low, high, conversationId]);
    }
    return { id: conversationId, existing: false };
  });
  if (outcome.existing) return c.json(outcome);
  hub.sendToUser(body.userId, { type: 'conversation:new', conversationId });
  hub.sendToUser(me.id, { type: 'conversation:new', conversationId });
  return c.json({ id: conversationId, existing: false }, 201);
});

chat.post('/crews', rateLimit('crew-create', 30, 86_400_000, 'user'), async (c) => {
  const me = c.get('user');
  const body = await parseJson(
    c,
    z.object({
      metaCiphertext: b64(16, 5000),
      metaNonce: b64(24, 24),
      members: z.array(z.object({ userId: uuid, wrappedKey: b64(80, 80) })).min(1).max(30),
    }),
  );
  const ids = body.members.map((member) => member.userId);
  if (new Set(ids).size !== ids.length) throw new ApiError(400, 'VALIDATION', 'Duplicate crew members.');
  if (!ids.includes(me.id)) throw new ApiError(400, 'VALIDATION', 'Crew creator must be included.');
  for (const member of body.members) {
    if (member.userId === me.id) continue;
    const exists = await one('SELECT 1 AS ok FROM users WHERE id = $1 AND deleted_at IS NULL', [member.userId]);
    if (!exists) throw new ApiError(404, 'NOT_FOUND', 'One of the selected friends no longer exists.');
    if (!(await areFriends(me.id, member.userId))) throw new ApiError(403, 'FORBIDDEN', 'You can only add friends to a Crew.');
    if (await isBlockedBetween(me.id, member.userId)) throw new ApiError(403, 'BLOCKED', 'One of the selected friends is unavailable.');
  }
  const conversationId = randomId();
  await tx(async (client) => {
    await client.query("INSERT INTO conversations (id, type, created_by) VALUES ($1, 'crew', $2)", [conversationId, me.id]);
    await client.query('INSERT INTO crew_meta (conversation_id, ciphertext, nonce) VALUES ($1, $2, $3)', [
      conversationId,
      body.metaCiphertext,
      body.metaNonce,
    ]);
    for (const member of body.members) {
      await client.query('INSERT INTO conversation_members (conversation_id, user_id, role, wrapped_key) VALUES ($1, $2, $3, $4)', [
        conversationId,
        member.userId,
        member.userId === me.id ? 'owner' : 'member',
        member.wrappedKey,
      ]);
    }
  });
  hub.sendToUsers(ids, { type: 'conversation:new', conversationId });
  return c.json({ id: conversationId }, 201);
});

async function requireCrew(conversationId: string, userId: string): Promise<{ role: string }> {
  const member = await requireConversationMember(conversationId, userId);
  if (member.type !== 'crew') throw new ApiError(404, 'NOT_FOUND', 'Crew not found.');
  return member;
}

chat.put('/crews/:id/meta', async (c) => {
  const me = c.get('user');
  const conversationId = c.req.param('id');
  await requireCrew(conversationId, me.id);
  const body = await parseJson(c, z.object({ metaCiphertext: b64(16, 5000), metaNonce: b64(24, 24) }));
  await q('UPDATE crew_meta SET ciphertext = $1, nonce = $2, updated_at = now() WHERE conversation_id = $3', [
    body.metaCiphertext,
    body.metaNonce,
    conversationId,
  ]);
  hub.sendToUsers(await memberIdsOf(conversationId), { type: 'conversation:updated', conversationId });
  return c.json({ ok: true });
});

chat.post('/crews/:id/members', async (c) => {
  const me = c.get('user');
  const conversationId = c.req.param('id');
  await requireCrew(conversationId, me.id);
  const body = await parseJson(c, z.object({ userId: uuid, wrappedKey: b64(80, 80) }));
  if (body.userId === me.id) throw new ApiError(400, 'VALIDATION', 'You are already in this Crew.');
  const exists = await one('SELECT 1 AS ok FROM users WHERE id = $1 AND deleted_at IS NULL', [body.userId]);
  if (!exists) throw new ApiError(404, 'NOT_FOUND', 'Account not found.');
  if (!(await areFriends(me.id, body.userId))) throw new ApiError(403, 'FORBIDDEN', 'You can only add friends to a Crew.');
  if (await isBlockedBetween(me.id, body.userId)) throw new ApiError(403, 'BLOCKED', 'You cannot add this account.');
  const existing = await one('SELECT 1 AS ok FROM conversation_members WHERE conversation_id = $1 AND user_id = $2', [conversationId, body.userId]);
  if (existing) throw new ApiError(409, 'ALREADY_MEMBER', 'They are already in this Crew.');
  await q('INSERT INTO conversation_members (conversation_id, user_id, role, wrapped_key) VALUES ($1, $2, $3, $4)', [
    conversationId,
    body.userId,
    'member',
    body.wrappedKey,
  ]);
  const ids = await memberIdsOf(conversationId);
  hub.sendToUser(body.userId, { type: 'conversation:new', conversationId });
  hub.sendToUsers(ids, { type: 'conversation:updated', conversationId });
  return c.json({ ok: true });
});

chat.delete('/crews/:id/members/me', async (c) => {
  const me = c.get('user');
  const conversationId = c.req.param('id');
  const myMember = await requireCrew(conversationId, me.id);
  await q('DELETE FROM conversation_members WHERE conversation_id = $1 AND user_id = $2', [conversationId, me.id]);
  const remaining = await memberIdsOf(conversationId);
  if (remaining.length === 0) {
    await q('DELETE FROM conversations WHERE id = $1', [conversationId]);
  } else {
    if (myMember.role === 'owner') {
      await q(
        `UPDATE conversation_members SET role = 'owner'
          WHERE conversation_id = $1 AND user_id = (
            SELECT user_id FROM conversation_members WHERE conversation_id = $1 ORDER BY joined_at ASC LIMIT 1
          )`,
        [conversationId],
      );
    }
    hub.sendToUsers(remaining, { type: 'conversation:updated', conversationId });
  }
  return c.json({ ok: true });
});

chat.delete('/crews/:id/members/:userId', async (c) => {
  const me = c.get('user');
  const conversationId = c.req.param('id');
  const targetId = c.req.param('userId');
  const myMember = await requireCrew(conversationId, me.id);
  if (myMember.role !== 'owner') throw new ApiError(403, 'FORBIDDEN', 'Only the Crew owner can remove members.');
  if (!uuidSchemaCheck(targetId) || targetId === me.id) throw new ApiError(400, 'VALIDATION', 'Invalid member.');
  const removed = await one('DELETE FROM conversation_members WHERE conversation_id = $1 AND user_id = $2 RETURNING user_id', [
    conversationId,
    targetId,
  ]);
  if (!removed) throw new ApiError(404, 'NOT_FOUND', 'Member not found.');
  const remaining = await memberIdsOf(conversationId);
  hub.sendToUser(targetId, { type: 'conversation:removed', conversationId });
  hub.sendToUsers(remaining, { type: 'conversation:updated', conversationId });
  return c.json({ ok: true });
});

chat.put('/crews/:id/members/:userId/role', async (c) => {
  const me = c.get('user');
  const conversationId = c.req.param('id');
  const targetId = c.req.param('userId');
  const myMember = await requireCrew(conversationId, me.id);
  if (myMember.role !== 'owner') throw new ApiError(403, 'FORBIDDEN', 'Only the Crew owner can transfer ownership.');
  if (!uuidSchemaCheck(targetId) || targetId === me.id) throw new ApiError(400, 'VALIDATION', 'Pick another Crew member.');
  const exists = await one('SELECT 1 AS ok FROM conversation_members WHERE conversation_id = $1 AND user_id = $2', [
    conversationId,
    targetId,
  ]);
  if (!exists) throw new ApiError(404, 'NOT_FOUND', 'Member not found.');
  await tx(async (client) => {
    await client.query("UPDATE conversation_members SET role = 'member' WHERE conversation_id = $1 AND user_id = $2", [
      conversationId,
      me.id,
    ]);
    await client.query("UPDATE conversation_members SET role = 'owner' WHERE conversation_id = $1 AND user_id = $2", [
      conversationId,
      targetId,
    ]);
  });
  hub.sendToUsers(await memberIdsOf(conversationId), { type: 'conversation:updated', conversationId });
  return c.json({ ok: true });
});

chat.post('/crews/:id/invites', rateLimit('crew-invite', 20, 3_600_000, 'user'), async (c) => {
  const me = c.get('user');
  const conversationId = c.req.param('id');
  await requireCrew(conversationId, me.id);
  const body = await parseJson(
    c,
    z.object({
      wrappedKeyBlob: b64(48, 2000),
      maxUses: z.number().int().min(1).max(50).optional(),
      expiresHours: z.number().int().min(1).max(720).optional(),
    }),
  );
  const token = crypto.randomBytes(24).toString('base64url');
  const id = randomId();
  const maxUses = body.maxUses ?? 10;
  const expiresAt = new Date(Date.now() + (body.expiresHours ?? 168) * 3_600_000).toISOString();
  await q(
    `INSERT INTO crew_invites (id, conversation_id, created_by, token_hash, wrapped_key_blob, max_uses, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [id, conversationId, me.id, sha256Hex(token), body.wrappedKeyBlob, maxUses, expiresAt],
  );
  return c.json({ id, token, maxUses, expiresAt }, 201);
});

chat.get('/crews/:id/invites', async (c) => {
  const me = c.get('user');
  const conversationId = c.req.param('id');
  await requireCrew(conversationId, me.id);
  const rows = await q<any>(
    `SELECT id, max_uses, uses, expires_at, created_at
       FROM crew_invites
      WHERE conversation_id = $1 AND revoked_at IS NULL AND expires_at > now() AND uses < max_uses
      ORDER BY created_at DESC`,
    [conversationId],
  );
  return c.json({
    invites: rows.map((row) => ({
      id: row.id,
      maxUses: row.max_uses,
      uses: row.uses,
      expiresAt: row.expires_at,
      createdAt: row.created_at,
    })),
  });
});

chat.delete('/crews/:id/invites/:inviteId', async (c) => {
  const me = c.get('user');
  const conversationId = c.req.param('id');
  const inviteId = c.req.param('inviteId');
  await requireCrew(conversationId, me.id);
  if (!uuidSchemaCheck(inviteId)) throw new ApiError(404, 'NOT_FOUND', 'Invite not found.');
  await q('UPDATE crew_invites SET revoked_at = now() WHERE id = $1 AND conversation_id = $2', [inviteId, conversationId]);
  return c.json({ ok: true });
});

chat.get('/invites/:token', async (c) => {
  const token = c.req.param('token');
  const row = await one<any>(
    `SELECT ci.id, ci.conversation_id, ci.wrapped_key_blob, ci.expires_at, ci.max_uses, ci.uses,
            cm.ciphertext AS meta_ct, cm.nonce AS meta_nonce,
            (SELECT count(*)::int FROM conversation_members m WHERE m.conversation_id = ci.conversation_id) AS member_count
       FROM crew_invites ci
       LEFT JOIN crew_meta cm ON cm.conversation_id = ci.conversation_id
      WHERE ci.token_hash = $1 AND ci.revoked_at IS NULL AND ci.expires_at > now() AND ci.uses < ci.max_uses`,
    [sha256Hex(token)],
  );
  if (!row) throw new ApiError(404, 'NOT_FOUND', 'This invite link expired or is no longer valid.');
  return c.json({
    invite: {
      id: row.id,
      conversationId: row.conversation_id,
      wrappedKeyBlob: row.wrapped_key_blob,
      meta: row.meta_ct ? { ciphertext: row.meta_ct, nonce: row.meta_nonce } : null,
      memberCount: row.member_count,
      expiresAt: row.expires_at,
    },
  });
});

chat.post('/invites/:token/join', rateLimit('crew-join', 30, 3_600_000, 'user'), async (c) => {
  const me = c.get('user');
  const token = c.req.param('token');
  const body = await parseJson(c, z.object({ wrappedKey: b64(80, 80) }));
  const conversationId = await tx(async (client) => {
    const res = await client.query<{ id: string; conversation_id: string }>(
      `SELECT id, conversation_id FROM crew_invites
        WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now() AND uses < max_uses
        FOR UPDATE`,
      [sha256Hex(token)],
    );
    if (res.rows.length === 0) throw new ApiError(404, 'NOT_FOUND', 'This invite link expired or is no longer valid.');
    const invite = res.rows[0];
    const already = await client.query(
      'SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2',
      [invite.conversation_id, me.id],
    );
    if (already.rows.length > 0) return invite.conversation_id;
    const countRes = await client.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM conversation_members WHERE conversation_id = $1',
      [invite.conversation_id],
    );
    if (Number(countRes.rows[0]?.count || 0) >= 30) {
      throw new ApiError(409, 'CREW_FULL', 'This Crew has reached its 30-member limit.');
    }
    await client.query(
      "INSERT INTO conversation_members (conversation_id, user_id, role, wrapped_key) VALUES ($1, $2, 'member', $3)",
      [invite.conversation_id, me.id, body.wrappedKey],
    );
    await client.query('UPDATE crew_invites SET uses = uses + 1 WHERE id = $1', [invite.id]);
    return invite.conversation_id;
  });
  const ids = await memberIdsOf(conversationId);
  hub.sendToUsers(ids, { type: 'conversation:updated', conversationId });
  hub.sendToUser(me.id, { type: 'conversation:new', conversationId });
  return c.json({ ok: true, conversationId });
});

chat.get('/conversations/:id/messages', async (c) => {
  const me = c.get('user');
  const conversationId = c.req.param('id');
  await requireConversationMember(conversationId, me.id);
  const limitRaw = Number(c.req.query('limit') || '50');
  const limit = Math.min(Math.max(Number.isFinite(limitRaw) ? limitRaw : 50, 1), 100);
  const pageToken = decodePageToken(c.req.query('pageToken'));
  const rows = await q<any>(
    `SELECT m.id, m.sender_id, m.reply_to_id, m.ciphertext, m.nonce, m.forwarded, m.expires_at, m.delivered_at, m.created_at, m.edited_at, m.deleted_at,
            COALESCE((SELECT json_agg(json_build_object('userId', r.user_id, 'ciphertext', r.ciphertext, 'nonce', r.nonce))
                        FROM message_reactions r WHERE r.message_id = m.id), '[]'::json) AS reactions
       FROM messages m
      WHERE m.conversation_id = $1
        AND (m.expires_at IS NULL OR m.expires_at > now())
        AND ($2::timestamptz IS NULL OR (m.created_at, m.id) < ($2::timestamptz, $3::uuid))
      ORDER BY m.created_at DESC, m.id DESC
      LIMIT $4`,
    [conversationId, pageToken?.createdAt ?? null, pageToken?.id ?? null, limit + 1],
  );
  const undelivered = await q<{ id: string }>(
    `UPDATE messages SET delivered_at = now()
      WHERE conversation_id = $1 AND sender_id IS DISTINCT FROM $2 AND delivered_at IS NULL AND deleted_at IS NULL
      RETURNING id`,
    [conversationId, me.id],
  );
  if (undelivered.length > 0) {
    const deliveredAt = new Date().toISOString();
    const ids = await memberIdsOf(conversationId);
    hub.sendToUsers(ids, { type: 'conversation:delivered', conversationId, userId: me.id, deliveredAt });
  }
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  const oldest = page[page.length - 1];
  return c.json({
    messages: page.reverse().map((row) => serializeMessage(row)),
    nextPageToken: hasMore && oldest ? encodePageToken(oldest.created_at, oldest.id) : null,
  });
});

export const MESSAGE_BROADCAST_LIMIT = 400;

chat.post('/conversations/:id/messages', rateLimit('message-send', 240, 60_000, 'user'), async (c) => {
  const me = c.get('user');
  const conversationId = c.req.param('id');
  const member = await requireConversationMember(conversationId, me.id);
  if (member.type === 'dm') await assertDirectMessageAllowed(conversationId, me.id);
  const body = await parseJson(
    c,
    z.object({
      id: uuid,
      ciphertext: b64(16, 32000),
      nonce: b64(24, 24),
      replyToId: uuid.optional().nullable(),
      forwarded: z.boolean().optional(),
    }),
  );
  let replyToId: string | null = null;
  if (body.replyToId) {
    const parent = await one('SELECT 1 AS ok FROM messages WHERE id = $1 AND conversation_id = $2', [
      body.replyToId,
      conversationId,
    ]);
    if (parent) replyToId = body.replyToId;
  }
  const convRow = await one<{ disappear_seconds: number }>(
    'SELECT disappear_seconds FROM conversations WHERE id = $1',
    [conversationId],
  );
  const disappearSeconds = Number(convRow?.disappear_seconds || 0);
  const expiresAt = disappearSeconds > 0 ? new Date(Date.now() + disappearSeconds * 1000).toISOString() : null;
  const inserted = await one<any>(
    `INSERT INTO messages (id, conversation_id, sender_id, reply_to_id, ciphertext, nonce, forwarded, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (id) DO NOTHING
     RETURNING id, sender_id, reply_to_id, ciphertext, nonce, forwarded, expires_at, delivered_at, created_at, edited_at, deleted_at`,
    [body.id, conversationId, me.id, replyToId, body.ciphertext, body.nonce, Boolean(body.forwarded), expiresAt],
  );
  if (!inserted) {
    const existing = await one<any>(
      'SELECT id, sender_id, reply_to_id, ciphertext, nonce, forwarded, expires_at, delivered_at, created_at, edited_at, deleted_at FROM messages WHERE id = $1 AND conversation_id = $2',
      [body.id, conversationId],
    );
    if (!existing) throw new ApiError(409, 'CONFLICT', 'Message could not be saved.');
    return c.json({ message: serializeMessage({ ...existing, reactions: [] }) });
  }
  await q('UPDATE conversation_members SET last_read_at = now() WHERE conversation_id = $1 AND user_id = $2', [conversationId, me.id]);
  const ids = await memberIdsOf(conversationId);
  const onlineOthers = ids.some((uid) => uid !== me.id && hub.isOnline(uid));
  let finalInserted = inserted;
  if (onlineOthers) {
    const updated = await one<any>(
      'UPDATE messages SET delivered_at = now() WHERE id = $1 RETURNING id, sender_id, reply_to_id, ciphertext, nonce, forwarded, expires_at, delivered_at, created_at, edited_at, deleted_at',
      [inserted.id],
    );
    if (updated) finalInserted = updated;
  }
  const message = serializeMessage({ ...finalInserted, reactions: [] });
  hub.sendToUsers(ids, { type: 'message:new', conversationId, userId: me.id, senderHandle: me.handle, message });
  const label = member.type === 'crew' ? 'New message in your Crew' : 'New message';
  void pushToOfflineMembers(ids, me.id, { title: `@${me.handle}`, body: label, url: `/chats/${conversationId}`, tag: `conv-${conversationId}`, channel: 'messages', conversationId });
  return c.json({ message }, 201);
});

chat.put('/conversations/:id/delivered', async (c) => {
  const me = c.get('user');
  const conversationId = c.req.param('id');
  await requireConversationMember(conversationId, me.id);
  const rows = await q<{ id: string }>(
    `UPDATE messages SET delivered_at = now()
      WHERE conversation_id = $1 AND sender_id IS DISTINCT FROM $2 AND delivered_at IS NULL AND deleted_at IS NULL
      RETURNING id`,
    [conversationId, me.id],
  );
  const deliveredAt = new Date().toISOString();
  if (rows.length > 0) {
    const ids = await memberIdsOf(conversationId);
    hub.sendToUsers(ids, { type: 'conversation:delivered', conversationId, userId: me.id, deliveredAt });
  }
  return c.json({ ok: true, deliveredAt });
});

chat.put('/conversations/:id/read', async (c) => {
  const me = c.get('user');
  const conversationId = c.req.param('id');
  await requireConversationMember(conversationId, me.id);
  const updated = await one<{ last_read_at: string | Date; read_receipts_enabled: boolean }>(
    'UPDATE conversation_members SET last_read_at = now() WHERE conversation_id = $1 AND user_id = $2 RETURNING last_read_at, read_receipts_enabled',
    [conversationId, me.id],
  );
  const readAt = toIsoTimestamp(updated?.last_read_at) || new Date().toISOString();
  if (updated?.read_receipts_enabled !== false) {
    const recipients = await q<{ user_id: string }>(
      'SELECT user_id FROM conversation_members WHERE conversation_id = $1 AND (user_id = $2 OR COALESCE(read_receipts_enabled, true))',
      [conversationId, me.id],
    );
    hub.sendToUsers(
      recipients.map((row) => row.user_id),
      buildConversationReadEvent(conversationId, me.id, readAt),
    );
  }
  return c.json({ ok: true, readAt });
});

chat.put('/conversations/:id/settings', async (c) => {
  const me = c.get('user');
  const conversationId = c.req.param('id');
  await requireConversationMember(conversationId, me.id);
  const body = await parseJson(
    c,
    z.object({
      disappearSeconds: z.union([z.literal(0), z.literal(86400), z.literal(604800)]),
    }),
  );
  await q('UPDATE conversations SET disappear_seconds = $1 WHERE id = $2', [body.disappearSeconds, conversationId]);
  const ids = await memberIdsOf(conversationId);
  hub.sendToUsers(ids, { type: 'conversation:updated', conversationId });
  return c.json({ ok: true, disappearSeconds: body.disappearSeconds });
});

chat.put('/conversations/:id/pin', async (c) => {
  const me = c.get('user');
  const conversationId = c.req.param('id');
  await requireConversationMember(conversationId, me.id);
  const body = await parseJson(c, z.object({ messageId: uuid.nullable() }));
  if (body.messageId) {
    const msg = await one(
      'SELECT 1 AS ok FROM messages WHERE id = $1 AND conversation_id = $2 AND deleted_at IS NULL AND (expires_at IS NULL OR expires_at > now())',
      [body.messageId, conversationId],
    );
    if (!msg) throw new ApiError(404, 'NOT_FOUND', 'Message not found.');
  }
  await q('UPDATE conversations SET pinned_message_id = $1 WHERE id = $2', [body.messageId, conversationId]);
  const ids = await memberIdsOf(conversationId);
  hub.sendToUsers(ids, { type: 'conversation:updated', conversationId });
  return c.json({ ok: true, pinnedMessageId: body.messageId });
});

chat.put('/conversations/:id/privacy', async (c) => {
  const me = c.get('user');
  const conversationId = c.req.param('id');
  await requireConversationMember(conversationId, me.id);
  const body = await parseJson(
    c,
    z.object({
      readReceiptsEnabled: z.boolean().optional(),
      typingVisible: z.boolean().optional(),
      wallpaperMediaId: uuid.nullable().optional(),
    }),
  );
  if (body.wallpaperMediaId) {
    const media = await one<{ id: string }>('SELECT id FROM media WHERE id = $1 AND owner_id = $2', [body.wallpaperMediaId, me.id]);
    if (!media) throw new ApiError(404, 'NOT_FOUND', 'Wallpaper upload not found.');
    await q("UPDATE media SET purpose = 'wallpaper', conversation_id = $1 WHERE id = $2", [conversationId, body.wallpaperMediaId]);
  }
  const updated = await one<any>(
    `UPDATE conversation_members
        SET read_receipts_enabled = COALESCE($1, read_receipts_enabled),
            typing_visible = COALESCE($2, typing_visible),
            wallpaper_media_id = CASE WHEN $3::boolean THEN $4::uuid ELSE wallpaper_media_id END
      WHERE conversation_id = $5 AND user_id = $6
      RETURNING read_receipts_enabled, typing_visible, wallpaper_media_id`,
    [
      body.readReceiptsEnabled ?? null,
      body.typingVisible ?? null,
      body.wallpaperMediaId !== undefined,
      body.wallpaperMediaId ?? null,
      conversationId,
      me.id,
    ],
  );
  return c.json({
    ok: true,
    readReceiptsEnabled: updated.read_receipts_enabled !== false,
    typingVisible: updated.typing_visible !== false,
    wallpaperMediaId: updated.wallpaper_media_id || null,
  });
});

async function requireMessageAccess(messageId: string, userId: string): Promise<{ conversation_id: string; sender_id: string | null; type: string; deleted_at: string | null }> {
  if (!uuidSchemaCheck(messageId)) throw new ApiError(404, 'NOT_FOUND', 'Message not found.');
  const row = await one<{ conversation_id: string; sender_id: string | null; type: string; deleted_at: string | null }>(
    `SELECT m.conversation_id, m.sender_id, m.deleted_at, c.type
       FROM messages m
       JOIN conversations c ON c.id = m.conversation_id
       JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = $2
      WHERE m.id = $1`,
    [messageId, userId],
  );
  if (!row) throw new ApiError(404, 'NOT_FOUND', 'Message not found.');
  if (row.deleted_at) throw new ApiError(404, 'NOT_FOUND', 'Message was deleted.');
  return row;
}

chat.put('/messages/:id/reactions', async (c) => {
  const me = c.get('user');
  const messageId = c.req.param('id');
  const message = await requireMessageAccess(messageId, me.id);
  const body = await parseJson(c, z.object({ ciphertext: b64(16, 2000), nonce: b64(24, 24) }));
  await q(
    `INSERT INTO message_reactions (message_id, user_id, ciphertext, nonce, updated_at) VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (message_id, user_id) DO UPDATE SET ciphertext = EXCLUDED.ciphertext, nonce = EXCLUDED.nonce, updated_at = now()`,
    [messageId, me.id, body.ciphertext, body.nonce],
  );
  const ids = await memberIdsOf(message.conversation_id);
  hub.sendToUsers(ids, {
    type: 'message:reaction',
    conversationId: message.conversation_id,
    messageId,
    reaction: { userId: me.id, ciphertext: body.ciphertext, nonce: body.nonce },
  });
  return c.json({ ok: true });
});

chat.delete('/messages/:id/reactions', async (c) => {
  const me = c.get('user');
  const messageId = c.req.param('id');
  const message = await requireMessageAccess(messageId, me.id);
  await q('DELETE FROM message_reactions WHERE message_id = $1 AND user_id = $2', [messageId, me.id]);
  const ids = await memberIdsOf(message.conversation_id);
  hub.sendToUsers(ids, { type: 'message:reaction:removed', conversationId: message.conversation_id, messageId, userId: me.id });
  return c.json({ ok: true });
});

chat.put('/messages/:id', async (c) => {
  const me = c.get('user');
  const messageId = c.req.param('id');
  const message = await requireMessageAccess(messageId, me.id);
  if (message.sender_id !== me.id) throw new ApiError(403, 'FORBIDDEN', 'You can only edit your own messages.');
  const body = await parseJson(c, z.object({ ciphertext: b64(16, 32000), nonce: b64(24, 24) }));
  const updated = await one<any>(
    `UPDATE messages SET ciphertext = $1, nonce = $2, edited_at = now()
      WHERE id = $3
      RETURNING id, sender_id, reply_to_id, ciphertext, nonce, created_at, edited_at, deleted_at`,
    [body.ciphertext, body.nonce, messageId],
  );
  const ids = await memberIdsOf(message.conversation_id);
  hub.sendToUsers(ids, {
    type: 'message:edited',
    conversationId: message.conversation_id,
    message: serializeMessage({ ...updated, reactions: [] }),
  });
  return c.json({ message: serializeMessage({ ...updated, reactions: [] }) });
});

chat.delete('/messages/:id', async (c) => {
  const me = c.get('user');
  const messageId = c.req.param('id');
  const message = await requireMessageAccess(messageId, me.id);
  if (message.sender_id !== me.id) throw new ApiError(403, 'FORBIDDEN', 'You can only delete your own messages.');
  await q('UPDATE messages SET deleted_at = now(), ciphertext = NULL, nonce = NULL WHERE id = $1', [messageId]);
  await q('UPDATE conversations SET pinned_message_id = NULL WHERE id = $1 AND pinned_message_id = $2', [message.conversation_id, messageId]);
  await q('DELETE FROM message_reactions WHERE message_id = $1', [messageId]);
  const ids = await memberIdsOf(message.conversation_id);
  hub.sendToUsers(ids, { type: 'message:deleted', conversationId: message.conversation_id, messageId });
  return c.json({ ok: true });
});

chat.post('/conversations/:id/typing', rateLimit('typing', 180, 60_000, 'user'), async (c) => {
  const me = c.get('user');
  const conversationId = c.req.param('id');
  await requireConversationMember(conversationId, me.id);
  const flags = await one<{ typing_enabled: boolean; typing_visible: boolean | null }>(
    'SELECT u.typing_enabled, cm.typing_visible FROM conversation_members cm JOIN users u ON u.id = cm.user_id WHERE cm.conversation_id = $1 AND cm.user_id = $2',
    [conversationId, me.id],
  );
  if (!flags || !flags.typing_enabled || flags.typing_visible === false) return c.json({ ok: true, relayed: false });
  const ids = await memberIdsOf(conversationId);
  hub.sendToUsers(
    ids.filter((id) => id !== me.id),
    { type: 'typing', conversationId, userId: me.id },
  );
  return c.json({ ok: true, relayed: true });
});

chat.post('/conversations/:id/plans', rateLimit('plan-create', 60, 3_600_000, 'user'), async (c) => {
  const me = c.get('user');
  const conversationId = c.req.param('id');
  const member = await requireConversationMember(conversationId, me.id);
  if (member.type === 'dm') await assertDirectMessageAllowed(conversationId, me.id);
  const body = await parseJson(
    c,
    z.object({
      planId: uuid,
      messageId: uuid,
      planCiphertext: b64(16, 8000),
      planNonce: b64(24, 24),
      messageCiphertext: b64(16, 16000),
      messageNonce: b64(24, 24),
    }),
  );
  const existingMessage = await one('SELECT 1 AS ok FROM messages WHERE id = $1', [body.messageId]);
  const existingPlan = await one('SELECT 1 AS ok FROM plans WHERE id = $1', [body.planId]);
  if (existingMessage || existingPlan) throw new ApiError(409, 'CONFLICT', 'Plan could not be saved. Please try again.');
  const message = await tx(async (client) => {
    const msg = await client.query<any>(
      `INSERT INTO messages (id, conversation_id, sender_id, ciphertext, nonce) VALUES ($1, $2, $3, $4, $5)
       RETURNING id, sender_id, ciphertext, nonce, created_at, deleted_at`,
      [body.messageId, conversationId, me.id, body.messageCiphertext, body.messageNonce],
    );
    await client.query(
      'INSERT INTO plans (id, conversation_id, created_by, message_id, ciphertext, nonce) VALUES ($1, $2, $3, $4, $5, $6)',
      [body.planId, conversationId, me.id, body.messageId, body.planCiphertext, body.planNonce],
    );
    await client.query('UPDATE conversation_members SET last_read_at = now() WHERE conversation_id = $1 AND user_id = $2', [conversationId, me.id]);
    return msg.rows[0];
  });
  const ids = await memberIdsOf(conversationId);
  hub.sendToUsers(ids, { type: 'message:new', conversationId, userId: me.id, senderHandle: me.handle, message: serializeMessage({ ...message, reactions: [] }) });
  hub.sendToUsers(ids, { type: 'plan:updated', planId: body.planId, conversationId });
  const memberRows = ids.map((user_id) => ({ user_id }));
  void notifyPlanMembers(memberRows, me.id, body.planId);
  return c.json({ planId: body.planId, message: serializeMessage({ ...message, reactions: [] }) }, 201);
});

chat.get('/plans', async (c) => {
  const me = c.get('user');
  const plans = await q<any>(
    `SELECT p.id, p.conversation_id, p.created_by, p.message_id, p.ciphertext, p.nonce, p.created_at, p.updated_at
       FROM plans p
       JOIN conversation_members cm ON cm.conversation_id = p.conversation_id AND cm.user_id = $1
      ORDER BY p.created_at DESC`,
    [me.id],
  );
  if (plans.length === 0) return c.json({ plans: [] });
  const planIds = plans.map((plan) => plan.id);
  const rsvps = await q<any>(
    'SELECT plan_id, user_id, ciphertext, nonce FROM plan_rsvps WHERE plan_id = ANY($1::uuid[])',
    [planIds],
  );
  const rsvpMap = new Map<string, any[]>();
  for (const row of rsvps) {
    const list = rsvpMap.get(row.plan_id) || [];
    list.push({ userId: row.user_id, ciphertext: row.ciphertext, nonce: row.nonce });
    rsvpMap.set(row.plan_id, list);
  }
  return c.json({
    plans: plans.map((plan) => ({
      id: plan.id,
      conversationId: plan.conversation_id,
      createdBy: plan.created_by,
      messageId: plan.message_id,
      ciphertext: plan.ciphertext,
      nonce: plan.nonce,
      createdAt: plan.created_at,
      updatedAt: plan.updated_at,
      rsvps: rsvpMap.get(plan.id) || [],
    })),
  });
});

async function requirePlanAccess(planId: string, userId: string): Promise<{ conversation_id: string }> {
  if (!uuidSchemaCheck(planId)) throw new ApiError(404, 'NOT_FOUND', 'Plan not found.');
  const row = await one<{ conversation_id: string }>(
    `SELECT p.conversation_id FROM plans p
       JOIN conversation_members cm ON cm.conversation_id = p.conversation_id AND cm.user_id = $2
      WHERE p.id = $1`,
    [planId, userId],
  );
  if (!row) throw new ApiError(404, 'NOT_FOUND', 'Plan not found.');
  return row;
}

chat.put('/plans/:id', async (c) => {
  const me = c.get('user');
  const planId = c.req.param('id');
  const plan = await requirePlanAccess(planId, me.id);
  const body = await parseJson(c, z.object({ ciphertext: b64(16, 8000), nonce: b64(24, 24) }));
  await q('UPDATE plans SET ciphertext = $1, nonce = $2, updated_at = now() WHERE id = $3', [body.ciphertext, body.nonce, planId]);
  const ids = await memberIdsOf(plan.conversation_id);
  hub.sendToUsers(ids, { type: 'plan:updated', planId, conversationId: plan.conversation_id });
  return c.json({ ok: true });
});

chat.put('/plans/:id/rsvp', async (c) => {
  const me = c.get('user');
  const planId = c.req.param('id');
  const plan = await requirePlanAccess(planId, me.id);
  const body = await parseJson(c, z.object({ ciphertext: b64(16, 2000), nonce: b64(24, 24) }));
  await q(
    `INSERT INTO plan_rsvps (plan_id, user_id, ciphertext, nonce, updated_at) VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (plan_id, user_id) DO UPDATE SET ciphertext = EXCLUDED.ciphertext, nonce = EXCLUDED.nonce, updated_at = now()`,
    [planId, me.id, body.ciphertext, body.nonce],
  );
  const ids = await memberIdsOf(plan.conversation_id);
  hub.sendToUsers(ids, { type: 'plan:updated', planId, conversationId: plan.conversation_id });
  return c.json({ ok: true });
});

chat.post('/media', rateLimit('media-upload', 120, 3_600_000, 'user'), async (c) => {
  const me = c.get('user');
  const conversationId = c.req.query('conversationId') || null;
  if (conversationId) {
    if (!uuidSchemaCheck(conversationId)) throw new ApiError(400, 'VALIDATION', 'Invalid conversation.');
    await requireConversationMember(conversationId, me.id);
  }
  if ((c.req.header('content-type') || '').split(';')[0].trim().toLowerCase() !== 'application/octet-stream') {
    throw new ApiError(415, 'UNSUPPORTED_MEDIA', 'Uploads must be sent as application/octet-stream.');
  }
  const declared = Number(c.req.header('content-length') || '0');
  if (declared > CFG.maxUploadBytes) throw new ApiError(413, 'TOO_LARGE', `Files can be at most ${Math.round(CFG.maxUploadBytes / 1024 / 1024)} MB.`);
  const buffer = Buffer.from(await c.req.arrayBuffer());
  if (buffer.length === 0) throw new ApiError(400, 'VALIDATION', 'The file was empty.');
  if (buffer.length > CFG.maxUploadBytes) throw new ApiError(413, 'TOO_LARGE', `Files can be at most ${Math.round(CFG.maxUploadBytes / 1024 / 1024)} MB.`);
  const id = randomId();
  const mediaDir = path.join(CFG.dataDir, 'media');
  await fs.mkdir(mediaDir, { recursive: true });
  await fs.writeFile(path.join(mediaDir, id), buffer);
  await q('INSERT INTO media (id, owner_id, conversation_id, size) VALUES ($1, $2, $3, $4)', [id, me.id, conversationId, buffer.length]);
  return c.json({ id, size: buffer.length }, 201);
});

chat.get('/media/:id', async (c) => {
  const me = c.get('user');
  const mediaId = c.req.param('id');
  if (!uuidSchemaCheck(mediaId)) throw new ApiError(404, 'NOT_FOUND', 'File not found.');
  const media = await one<any>(
    `SELECT md.id, md.owner_id, md.conversation_id, md.moment_id, md.purpose, md.size,
            m.author_id, m.deleted_at AS moment_deleted_at, m.expires_at AS moment_expires_at
       FROM media md LEFT JOIN moments m ON m.id = md.moment_id
      WHERE md.id = $1`,
    [mediaId],
  );
  if (!media) throw new ApiError(404, 'NOT_FOUND', 'File not found.');
  let allowed = media.owner_id === me.id;
  if (!allowed && media.purpose === 'avatar') {
    allowed = await areFriends(me.id, media.owner_id);
  }
  if (!allowed && media.conversation_id && media.purpose !== 'wallpaper') {
    const member = await one('SELECT 1 AS ok FROM conversation_members WHERE conversation_id = $1 AND user_id = $2', [media.conversation_id, me.id]);
    allowed = Boolean(member);
  }
  if (!allowed && media.moment_id) {
    const active = !media.moment_deleted_at && (!media.moment_expires_at || new Date(media.moment_expires_at).getTime() > Date.now());
    if (active) {
      const key = await one('SELECT 1 AS ok FROM moment_keys WHERE moment_id = $1 AND user_id = $2', [media.moment_id, me.id]);
      allowed = Boolean(key);
    }
  }
  if (!allowed) throw new ApiError(404, 'NOT_FOUND', 'File not found.');
  const filePath = path.join(CFG.dataDir, 'media', media.id);
  if (!existsSync(filePath)) throw new ApiError(404, 'NOT_FOUND', 'File not found.');
  const stream = Readable.toWeb(createReadStream(filePath)) as unknown as ReadableStream;
  c.header('Content-Type', 'application/octet-stream');
  c.header('Content-Length', String(media.size));
  c.header('Cache-Control', 'private, max-age=3600');
  c.header('X-Content-Type-Options', 'nosniff');
  return c.body(stream);
});

chat.delete('/media/:id', async (c) => {
  const me = c.get('user');
  const mediaId = c.req.param('id');
  if (!uuidSchemaCheck(mediaId)) throw new ApiError(404, 'NOT_FOUND', 'File not found.');
  const media = await one<{ id: string; owner_id: string }>('SELECT id, owner_id FROM media WHERE id = $1', [mediaId]);
  if (!media || media.owner_id !== me.id) throw new ApiError(404, 'NOT_FOUND', 'File not found.');
  await q('DELETE FROM media WHERE id = $1', [mediaId]);
  await fs.unlink(path.join(CFG.dataDir, 'media', mediaId)).catch(() => undefined);
  return c.json({ ok: true });
});

chat.onError((error, c) => {
  if (error instanceof ApiError) {
    const status = error.status as 400;
    return c.json({ error: { code: error.code, message: error.message } }, status);
  }
  console.error('Chat route error:', error);
  return c.json({ error: { code: 'INTERNAL', message: 'Something went wrong.' } }, 500);
});

export default chat;
export type ChatContext = AppContext;
