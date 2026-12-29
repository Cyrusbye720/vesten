import { api } from './api';
import { KeyRing, createConversationKey, encryptJson, unwrapKeyFor, wrapKeyFor } from './crypto';
import type { ConversationView, FriendView, RawConversation } from '../types';

type KeyPeer = Pick<FriendView, 'id' | 'pubBox'>;

const directInFlight = new Map<string, Promise<string>>();

export function openDirectConversation(friend: KeyPeer, keyring: KeyRing): Promise<string> {
  const pending = directInFlight.get(friend.id);
  if (pending) return pending;
  const task = openDirectConversationInner(friend, keyring).finally(() => {
    directInFlight.delete(friend.id);
  });
  directInFlight.set(friend.id, task);
  return task;
}

async function openDirectConversationInner(friend: KeyPeer, keyring: KeyRing): Promise<string> {
  const conversationKey = createConversationKey();
  const wrappedSelf = wrapKeyFor(conversationKey, keyring.boxPublicKey);
  const wrappedOther = wrapKeyFor(conversationKey, friend.pubBox);
  const response = await api<{ id: string; existing: boolean }>('/conversations/dm', {
    method: 'POST',
    body: { userId: friend.id, wrappedSelf, wrappedOther },
  });
  if (!response.existing) return response.id;
  let needsRekey = false;
  try {
    const convs = await api<{ conversations: RawConversation[] }>('/conversations');
    const matched = convs.conversations.find((item) => item.id === response.id);
    if (!matched) {
      needsRekey = true;
    } else {
      try {
        unwrapKeyFor(matched.wrappedKey, keyring.boxPublicKey, keyring.boxPrivateKey);
        return response.id;
      } catch {
        needsRekey = true;
      }
    }
  } catch {
    return response.id;
  }
  if (!needsRekey) return response.id;
  const freshKey = createConversationKey();
  const freshSelf = wrapKeyFor(freshKey, keyring.boxPublicKey);
  const freshOther = wrapKeyFor(freshKey, friend.pubBox);
  const fresh = await api<{ id: string; existing: boolean }>('/conversations/dm', {
    method: 'POST',
    body: {
      userId: friend.id,
      wrappedSelf: freshSelf,
      wrappedOther: freshOther,
      forceNew: true,
      expectedConversationId: response.id,
    },
  });
  return fresh.id;
}

export async function createCrewConversation(
  input: { name: string; note: string; myId: string; friends: KeyPeer[] },
  keyring: KeyRing,
): Promise<string> {
  const crewKey = createConversationKey();
  const meta = encryptJson(crewKey, {
    name: input.name.trim().slice(0, 40),
    note: input.note.trim().slice(0, 160),
  });
  const members = [
    { userId: input.myId, wrappedKey: wrapKeyFor(crewKey, keyring.boxPublicKey) },
    ...input.friends.map((friend) => ({
      userId: friend.id,
      wrappedKey: wrapKeyFor(crewKey, friend.pubBox),
    })),
  ];
  const response = await api<{ id: string }>('/crews', {
    method: 'POST',
    body: { metaCiphertext: meta.ciphertext, metaNonce: meta.nonce, members },
  });
  return response.id;
}

export async function addCrewMember(
  conversationId: string,
  friend: KeyPeer,
  crewKeyB64: string,
): Promise<void> {
  const wrappedKey = wrapKeyFor(crewKeyB64, friend.pubBox);
  await api(`/crews/${conversationId}/members`, {
    method: 'POST',
    body: { userId: friend.id, wrappedKey },
  });
}

export async function updateCrewMeta(
  conversationId: string,
  crewKeyB64: string,
  meta: { name: string; note: string },
): Promise<void> {
  const envelope = encryptJson(crewKeyB64, {
    name: meta.name.trim().slice(0, 40),
    note: meta.note.trim().slice(0, 160),
  });
  await api(`/crews/${conversationId}/meta`, {
    method: 'PUT',
    body: { metaCiphertext: envelope.ciphertext, metaNonce: envelope.nonce },
  });
}

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export function conversationDisplayTitle(
  conversation: ConversationView,
  displayNameFor: (userId: string | null | undefined, handle?: string | null) => string,
): string {
  if (conversation.type === 'crew') return conversation.title || 'Crew';
  const other = conversation.otherMember;
  if (!other) return 'Direct message';
  return displayNameFor(other.id, other.handle);
}
