import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { loadCachedConversations, saveCachedConversations } from '../lib/chatCache';
import {
  KeyRing,
  decryptProfile,
  safeDecryptJson,
  tryUnwrapKeyFor,
  unwrapKeyFor,
  wrapKeyFor,
} from '../lib/crypto';
import type {
  ChatPayload,
  ConversationView,
  DecryptedProfile,
  FriendView,
  FriendsResponse,
  MeUser,
  MomentAttachment,
  MomentsPageResponse,
  MomentView,
  NotificationItem,
  PlanData,
  PlanView,
  RawConversation,
  RawFriend,
  RawMoment,
  RawPlan,
  RsvpStatus,
} from '../types';

const sharedProfileKeys = new Set<string>();

export function useMeProfile(): DecryptedProfile {
  const { me, keyring } = useAuth();
  const handle = me?.handle || 'you';
  if (!me || !keyring) return { displayName: handle, bio: '', status: '' };
  const profile = decryptProfile(keyring.profileKey, me.profile);
  return {
    displayName: profile?.displayName?.trim() || handle,
    bio: profile?.bio || '',
    status: profile?.status || '',
  };
}

export function hydrateFriend(raw: RawFriend, keyring: KeyRing): FriendView {
  let profileKey: string | null = null;
  if (raw.wrappedKey) {
    profileKey = tryUnwrapKeyFor(raw.wrappedKey, keyring.boxPublicKey, keyring.boxPrivateKey);
  }
  const profileData = profileKey && raw.profile ? decryptProfile(profileKey, raw.profile) : null;
  return {
    ...raw,
    profileData,
    displayName: profileData?.displayName?.trim() || raw.handle,
    hasProfileKey: Boolean(profileData),
    profileKeyB64: profileKey,
  };
}

export function useFriendsData() {
  const { keyring } = useAuth();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['friends'],
    enabled: Boolean(keyring),
    queryFn: async () => {
      if (!keyring) throw new Error('Locked');
      const response = await api<FriendsResponse>('/friends');
      return {
        friends: response.friends.map((friend) => hydrateFriend(friend, keyring)),
        incoming: response.incoming,
        outgoing: response.outgoing,
      };
    },
  });

  useEffect(() => {
    if (!keyring || !query.data) return;
    const pending = query.data.friends.filter((friend) => friend.needsMyKey && friend.pubBox);
    const toShare = pending.filter((friend) => !sharedProfileKeys.has(`${friend.id}:${friend.pubBox}`));
    if (toShare.length === 0) return;
    let cancelled = false;
    (async () => {
      let sharedAny = false;
      await Promise.all(
        toShare.map(async (friend) => {
          const cacheKey = `${friend.id}:${friend.pubBox}`;
          sharedProfileKeys.add(cacheKey);
          try {
            const wrappedKey = wrapKeyFor(keyring.profileKey, friend.pubBox);
            await api(`/friends/${friend.id}/profile-key`, {
              method: 'PUT',
              body: { wrappedKey },
            });
            sharedAny = true;
          } catch {
            sharedProfileKeys.delete(cacheKey);
          }
        }),
      );
      if (sharedAny && !cancelled) {
        await queryClient.invalidateQueries({ queryKey: ['friends'] });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [keyring, query.data, queryClient]);

  return query;
}

export type Directory = {
  displayNameFor: (userId: string | null | undefined, handle?: string | null) => string;
  profileFor: (userId: string | null | undefined, handle?: string | null) => DecryptedProfile | null;
  handleFor: (userId: string | null | undefined, handle?: string | null) => string;
  avatarFor: (userId: string | null | undefined, handle?: string | null) => { mediaId: string | null; keyB64: string | null };
  friends: FriendView[];
};

export function useDirectory(): Directory {
  const { me, keyring } = useAuth();
  const meProfile = useMeProfile();
  const friendsQuery = useFriendsData();
  const friends = friendsQuery.data?.friends || [];

  const byId = new Map<string, { displayName: string; handle: string; profile: DecryptedProfile | null; avatarMediaId: string | null; profileKeyB64: string | null }>();
  const byHandle = new Map<string, { displayName: string; handle: string; profile: DecryptedProfile | null; avatarMediaId: string | null; profileKeyB64: string | null }>();
  if (me) {
    const entry = {
      displayName: meProfile.displayName,
      handle: me.handle,
      profile: meProfile,
      avatarMediaId: me.avatarMediaId || null,
      profileKeyB64: keyring?.profileKey || null,
    };
    byId.set(me.id, entry);
    byHandle.set(me.handle.toLowerCase(), entry);
  }
  for (const friend of friends) {
    const entry = {
      displayName: friend.displayName,
      handle: friend.handle,
      profile: friend.profileData,
      avatarMediaId: friend.avatarMediaId || null,
      profileKeyB64: friend.profileKeyB64,
    };
    byId.set(friend.id, entry);
    byHandle.set(friend.handle.toLowerCase(), entry);
  }

  return {
    friends,
    displayNameFor: (userId, handle) => {
      const entry = (userId ? byId.get(userId) : null) || (handle ? byHandle.get(handle.toLowerCase()) : null);
      return entry?.displayName || handle || 'Someone';
    },
    profileFor: (userId, handle) => {
      const entry = (userId ? byId.get(userId) : null) || (handle ? byHandle.get(handle.toLowerCase()) : null);
      return entry?.profile || null;
    },
    handleFor: (userId, handle) => {
      const entry = (userId ? byId.get(userId) : null) || (handle ? byHandle.get(handle.toLowerCase()) : null);
      return entry?.handle || handle || 'unknown';
    },
    avatarFor: (userId, handle) => {
      const entry = (userId ? byId.get(userId) : null) || (handle ? byHandle.get(handle.toLowerCase()) : null);
      return { mediaId: entry?.avatarMediaId || null, keyB64: entry?.profileKeyB64 || null };
    },
  };
}

function previewForPayload(payload: ChatPayload | null, mine: boolean): string {
  if (!payload) return 'Encrypted message';
  if (payload.kind === 'media') {
    if (payload.media.kind === 'image') return payload.text ? payload.text : 'Photo';
    if (payload.media.kind === 'video') return payload.text ? payload.text : 'Video';
    if (payload.media.kind === 'voice') return 'Voice note';
    return payload.text ? payload.text : payload.media.name || 'File';
  }
  const text = payload.text.replace(/\s+/g, ' ').trim();
  return text.length > 80 ? `${text.slice(0, 80)}…` : text || 'Empty message';
}

export function hydrateConversation(raw: RawConversation, keyring: KeyRing, myId: string): ConversationView | null {
  const keyB64 = tryUnwrapKeyFor(raw.wrappedKey, keyring.boxPublicKey, keyring.boxPrivateKey);
  if (!keyB64) return null;
  const crewData = raw.meta ? safeDecryptJson<{ name?: string; note?: string }>(keyB64, raw.meta) : null;
  const otherMember = raw.type === 'dm' ? raw.members.find((member) => member.id !== myId) || null : null;
  let lastPreview = '';
  if (raw.lastMessage) {
    if (raw.lastMessage.deleted) {
      lastPreview = 'Message deleted';
    } else if (raw.lastMessage.ciphertext && raw.lastMessage.nonce) {
      const payload = safeDecryptJson<ChatPayload>(keyB64, {
        ciphertext: raw.lastMessage.ciphertext,
        nonce: raw.lastMessage.nonce,
      });
      const prefix = raw.type === 'crew' && raw.lastMessage.senderId === myId ? 'You: ' : '';
      lastPreview = `${prefix}${previewForPayload(payload, raw.lastMessage.senderId === myId)}`;
    }
  }
  return {
    ...raw,
    keyB64,
    title: raw.type === 'crew' ? crewData?.name?.trim() || 'Crew' : otherMember?.handle || 'Direct message',
    crewNote: crewData?.note || '',
    otherMember,
    lastPreview,
  };
}

export function useConversations() {
  const { keyring, user } = useAuth();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!keyring || !user) return;
    if (queryClient.getQueryData<ConversationView[]>(['conversations'])) return;
    let cancelled = false;
    void loadCachedConversations(user.id).then((cached) => {
      if (cancelled || !cached || queryClient.getQueryData<ConversationView[]>(['conversations'])) return;
      const hydrated: ConversationView[] = [];
      for (const raw of cached) {
        const view = hydrateConversation(raw, keyring, user.id);
        if (view) hydrated.push(view);
      }
      if (hydrated.length > 0) {
        queryClient.setQueryData<ConversationView[]>(['conversations'], hydrated);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [keyring, user, queryClient]);

  return useQuery({
    queryKey: ['conversations'],
    enabled: Boolean(keyring && user),
    queryFn: async () => {
      if (!keyring || !user) throw new Error('Locked');
      const response = await api<{ conversations: RawConversation[] }>('/conversations');
      void saveCachedConversations(user.id, response.conversations);
      const hydrated: ConversationView[] = [];
      for (const raw of response.conversations) {
        const view = hydrateConversation(raw, keyring, user.id);
        if (view) hydrated.push(view);
      }
      return hydrated;
    },
  });
}

export function useNotifications() {
  const { status } = useAuth();
  return useQuery({
    queryKey: ['notifications'],
    enabled: status === 'unlocked',
    queryFn: () => api<{ notifications: NotificationItem[]; unread: number }>('/notifications'),
  });
}

export function useCurrentConversation(conversationId: string | undefined) {
  const query = useConversations();
  const conversation = conversationId ? query.data?.find((item) => item.id === conversationId) || null : null;
  return { ...query, conversation };
}

function hydrateMoment(raw: RawMoment, keyring: KeyRing, myId: string): MomentView {
  const postKey = tryUnwrapKeyFor(raw.wrappedKey, keyring.boxPublicKey, keyring.boxPrivateKey);
  const content = postKey
    ? safeDecryptJson<{ text?: string; attachments?: MomentAttachment[]; audience?: string }>(postKey, {
        ciphertext: raw.ciphertext,
        nonce: raw.nonce,
      })
    : null;
  const comments = postKey
    ? raw.comments
        .map((comment) => {
          const decrypted = safeDecryptJson<{ text?: string }>(postKey, {
            ciphertext: comment.ciphertext,
            nonce: comment.nonce,
          });
          return {
            id: comment.id,
            authorId: comment.authorId,
            authorHandle: comment.authorHandle,
            text: decrypted?.text || '',
            createdAt: comment.createdAt,
          };
        })
        .filter((comment) => comment.text)
    : [];
  const warms =
    raw.authorId === myId && postKey
      ? raw.warms
          .map((warm) => {
            const decrypted = safeDecryptJson<{ emoji?: string }>(postKey, {
              ciphertext: warm.ciphertext,
              nonce: warm.nonce,
            });
            return { userId: warm.userId, handle: warm.handle, emoji: decrypted?.emoji || '🧡' };
          })
          .filter(Boolean)
      : [];
  return {
    id: raw.id,
    authorId: raw.authorId,
    authorHandle: raw.authorHandle,
    authorAvatarMediaId: raw.authorAvatarMediaId || null,
    kind: raw.kind,
    crewId: raw.crewId || null,
    text: content?.text || '',
    attachments: Array.isArray(content?.attachments) ? content!.attachments! : [],
    createdAt: raw.createdAt,
    editedAt: raw.editedAt || null,
    archivedAt: raw.archivedAt || null,
    expiresAt: raw.expiresAt,
    comments,
    warmedByMe: raw.warmedByMe,
    warms,
    mine: raw.authorId === myId,
    postKeyB64: postKey,
    authorPubBox: raw.authorPubBox,
    holderIds: raw.holderIds || [],
    seenBy: raw.seenBy || [],
    audience:
      content?.audience === 'friends' ||
      content?.audience === 'inner' ||
      content?.audience === 'crew' ||
      content?.audience === 'selected' ||
      content?.audience === 'only_me'
        ? content.audience
        : null,
  };
}

const rekeyAttempted = new Set<string>();

export function useMoments(kind: 'all' | 'moment' | 'ember', archived = false) {
  const { keyring, user } = useAuth();
  return useQuery({
    queryKey: ['moments', kind, archived ? 'archived' : 'active'],
    enabled: Boolean(keyring && user),
    refetchInterval: 60_000,
    queryFn: async () => {
      if (!keyring || !user) throw new Error('Locked');
      const kindQuery = kind === 'all' ? '' : `&kind=${kind}`;
      const archQuery = archived ? '&archived=1' : '';
      const response = await api<MomentsPageResponse>(`/moments?limit=40${kindQuery}${archQuery}`);
      const hydrated = response.items.map((raw) => hydrateMoment(raw, keyring, user.id));
      for (const raw of response.items) {
        const view = hydrated.find((item) => item.id === raw.id);
        if (
          view?.postKeyB64 &&
          raw.authorId !== user.id &&
          raw.authorPubBox &&
          (raw.holderIds || []).includes(raw.authorId) &&
          !rekeyAttempted.has(raw.id)
        ) {
          rekeyAttempted.add(raw.id);
          void api(`/moments/${raw.id}/rekey`, {
            method: 'PUT',
            body: { targetUserId: raw.authorId, wrappedKey: wrapKeyFor(view.postKeyB64, raw.authorPubBox) },
          }).catch(() => {
            rekeyAttempted.delete(raw.id);
          });
        }
      }
      return hydrated;
    },
  });
}

export function usePlansData() {
  const { keyring } = useAuth();
  const conversationsQuery = useConversations();
  const directory = useDirectory();

  const plansQuery = useQuery({
    queryKey: ['plans'],
    enabled: Boolean(keyring && conversationsQuery.data),
    queryFn: async () => {
      if (!keyring) throw new Error('Locked');
      const response = await api<{ plans: RawPlan[] }>('/plans');
      const conversationMap = new Map((conversationsQuery.data || []).map((conv) => [conv.id, conv]));
      const plans: PlanView[] = response.plans.map((plan) => {
        const conversation = conversationMap.get(plan.conversationId);
        const data = conversation
          ? safeDecryptJson<PlanData>(conversation.keyB64, { ciphertext: plan.ciphertext, nonce: plan.nonce })
          : null;
        const rsvpMap: Record<string, RsvpStatus> = {};
        if (conversation) {
          for (const rsvp of plan.rsvps) {
            const decoded = safeDecryptJson<{ status?: RsvpStatus }>(conversation.keyB64, {
              ciphertext: rsvp.ciphertext,
              nonce: rsvp.nonce,
            });
            if (decoded?.status === 'going' || decoded?.status === 'maybe' || decoded?.status === 'cant') {
              rsvpMap[rsvp.userId] = decoded.status;
            }
          }
        }
        return {
          ...plan,
          data,
          conversationTitle: conversation?.title || 'Chat',
          rsvpMap,
        };
      });
      return plans;
    },
  });

  return { plansQuery, conversationsQuery, directory };
}

export type MeResponse = { user: MeUser };
