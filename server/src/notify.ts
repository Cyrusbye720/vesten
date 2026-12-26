import { one, q } from './db.js';
import { PushPayload, sendFcmToUser, sendPushToUser } from './push.js';
import { hub } from './ws.js';

export type NotificationType = 'friend_request' | 'friend_accept' | 'moment' | 'ember' | 'comment' | 'warm' | 'plan';

export async function notifyUser(
  userId: string,
  type: NotificationType,
  actorId: string | null,
  entityId: string | null,
  data: Record<string, unknown>,
  push?: { title: string; body: string; url: string; tag: string },
): Promise<void> {
  const row = await one<{ id: string; created_at: string }>(
    `INSERT INTO notifications (id, user_id, type, actor_id, entity_id, data)
     VALUES (gen_random_uuid(), $1, $2, $3, $4, $5::jsonb)
     RETURNING id, created_at`,
    [userId, type, actorId, entityId, JSON.stringify(data)],
  );
  if (!row) return;
  const actor = actorId
    ? await one<{ handle: string }>('SELECT handle FROM users WHERE id = $1', [actorId])
    : null;
  hub.sendToUser(userId, {
    type: 'notification',
    notifType: type,
    actorHandle: actor?.handle || null,
    notification: {
      id: row.id,
      type,
      actorId,
      actorHandle: actor?.handle || null,
      entityId,
      data,
      createdAt: row.created_at,
      readAt: null,
    },
  });
  if (push) {
    void sendPushToUser(userId, push);
    void sendFcmToUser(userId, { ...push, channel: 'activity' });
  }
}

export async function unreadNotificationCount(userId: string): Promise<number> {
  const row = await one<{ count: string }>('SELECT count(*)::text AS count FROM notifications WHERE user_id = $1 AND read_at IS NULL', [userId]);
  return Number(row?.count || 0);
}

export async function pushToOfflineMembers(memberIds: string[], excludeUserId: string, payload: PushPayload): Promise<void> {
  await Promise.all(
    memberIds
      .filter((memberId) => memberId !== excludeUserId)
      .map((memberId) =>
        Promise.allSettled([
          sendPushToUser(memberId, payload),
          sendFcmToUser(memberId, payload),
        ]),
      ),
  );
}

export async function conversationNameForPush(conversationId: string): Promise<string> {
  const row = await one<{ type: string }>('SELECT type FROM conversations WHERE id = $1', [conversationId]);
  return row?.type === 'crew' ? 'New message in your Crew' : 'New message on Vesten';
}

export async function notifyPlanMembers(memberRows: { user_id: string }[], actorId: string, planId: string): Promise<void> {
  await Promise.all(
    memberRows
      .filter((member) => member.user_id !== actorId)
      .map((member) =>
        notifyUser(member.user_id, 'plan', actorId, planId, {}, {
          title: 'Vesten',
          body: 'A new Plan was added to a chat.',
          url: '/plans',
          tag: `plan-${planId}`,
        }),
      ),
  );
}

export async function memberIdsOf(conversationId: string): Promise<string[]> {
  const rows = await q<{ user_id: string }>('SELECT user_id FROM conversation_members WHERE conversation_id = $1', [conversationId]);
  return rows.map((row) => row.user_id);
}
