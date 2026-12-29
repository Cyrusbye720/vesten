import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildConversationReadEvent,
  serializeConversationMember,
  toIsoTimestamp,
} from '../src/routes/chat.js';
import { serializeFriendRow } from '../src/routes/social.js';
import { hub } from '../src/ws.js';

test('conversation member serializer exposes lastSeenAt gated by presence and lastReadAt', () => {
  const seenDate = new Date('2026-12-25T07:30:00.000Z');
  const readDate = new Date('2026-12-25T07:45:00.000Z');
  const visible = serializeConversationMember(
    {
      user_id: 'user-1',
      handle: 'mira',
      role: 'member',
      wrapped_key: 'wrapped',
      presence_visible: true,
      last_seen_at: seenDate,
      last_read_at: readDate,
      avatar_media_id: 'media-1',
    },
    () => true,
  );
  assert.equal(visible.online, true);
  assert.equal(visible.lastSeenAt, '2026-12-25T07:30:00.000Z');
  assert.equal(visible.lastReadAt, '2026-12-25T07:45:00.000Z');
  assert.equal(visible.avatarMediaId, 'media-1');

  const hidden = serializeConversationMember(
    {
      user_id: 'user-2',
      handle: 'sol',
      role: 'owner',
      wrapped_key: 'wrapped',
      presence_visible: false,
      last_seen_at: seenDate,
      last_read_at: readDate,
    },
    () => true,
  );
  assert.equal(hidden.online, false);
  assert.equal(hidden.lastSeenAt, null);
  assert.equal(hidden.lastReadAt, '2026-12-25T07:45:00.000Z');

  const receiptsOff = serializeConversationMember(
    {
      user_id: 'user-3',
      handle: 'ren',
      role: 'member',
      wrapped_key: 'wrapped',
      presence_visible: true,
      last_seen_at: seenDate,
      last_read_at: readDate,
      read_receipts_enabled: false,
    },
    () => true,
  );
  assert.equal(receiptsOff.lastReadAt, null);

  const viewerOff = serializeConversationMember(
    {
      user_id: 'user-4',
      handle: 'ivy',
      role: 'member',
      wrapped_key: 'wrapped',
      presence_visible: true,
      last_seen_at: seenDate,
      last_read_at: readDate,
      read_receipts_enabled: true,
    },
    () => true,
    { includeReadReceipts: false },
  );
  assert.equal(viewerOff.lastReadAt, null);
  assert.equal(toIsoTimestamp('invalid-date'), null);
});

test('friend serializer gates online and lastSeenAt by presence_visible', () => {
  const iso = '2026-12-25T06:00:00.000Z';
  const visible = serializeFriendRow(
    {
      id: 'friend-1',
      handle: 'mira',
      pub_box: 'box',
      pub_sign: 'sign',
      inner_circle: true,
      presence_visible: true,
      last_seen_at: iso,
      has_my_key: true,
    },
    () => false,
  );
  assert.equal(visible.lastSeenAt, iso);
  assert.equal(visible.online, false);
  assert.equal(visible.needsMyKey, false);

  const hidden = serializeFriendRow(
    {
      id: 'friend-2',
      handle: 'ren',
      pub_box: 'box',
      pub_sign: 'sign',
      inner_circle: false,
      presence_visible: false,
      last_seen_at: iso,
      has_my_key: false,
    },
    () => true,
  );
  assert.equal(hidden.lastSeenAt, null);
  assert.equal(hidden.online, false);
  assert.equal(hidden.needsMyKey, true);
});

test('conversation:read event shape and websocket broadcast', () => {
  const event = buildConversationReadEvent('conv-1', 'user-1', '2026-12-25T08:00:00.000Z');
  assert.deepEqual(event, {
    type: 'conversation:read',
    conversationId: 'conv-1',
    userId: 'user-1',
    readAt: '2026-12-25T08:00:00.000Z',
  });
  const sent: string[] = [];
  const originalSend = hub.sendToUser;
  hub.sendToUser = (_userId: string, payload: unknown) => {
    sent.push(JSON.stringify(payload));
  };
  try {
    hub.sendToUsers(['user-1', 'user-2', 'user-1'], event);
  } finally {
    hub.sendToUser = originalSend;
  }
  assert.equal(sent.length, 2);
  assert.deepEqual(JSON.parse(sent[0]), event);
});
