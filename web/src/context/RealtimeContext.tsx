import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { api } from '../lib/api';
import { buildWsUrl, isNative, nativeNotify } from '../lib/native';
import { dequeueMessage, listQueuedMessages } from '../lib/outbox';
import { safeDecryptJson } from '../lib/crypto';
import type { ChatPayload, ConversationView, FriendView, RawMessage } from '../types';

type TypingEvent = {
  conversationId: string;
  userId: string;
  at: number;
};

type MessagesCache = {
  messages: RawMessage[];
  nextPageToken: string | null;
};

type RealtimeContextValue = {
  connected: boolean;
  lastTyping: TypingEvent | null;
  sendTyping: (conversationId: string) => void;
};

const RealtimeContext = createContext<RealtimeContextValue>({
  connected: false,
  lastTyping: null,
  sendTyping: () => undefined,
});

function notificationCopy(notification: any, actorName: string): string {
  switch (notification.type) {
    case 'friend_request':
      return `${actorName} sent you a friend request.`;
    case 'friend_accept':
      return `${actorName} accepted your friend request.`;
    case 'moment':
      return `${actorName} shared a Moment.`;
    case 'ember':
      return `${actorName} shared an Ember.`;
    case 'comment':
      return `${actorName} commented on your post.`;
    case 'warm':
      return `${actorName} warmed your post.`;
    case 'plan':
      return 'A new Plan was added to a chat.';
    default:
      return 'Something new is waiting on Vesten.';
  }
}

function isBackgrounded(): boolean {
  if (typeof document === 'undefined') return false;
  if (document.hidden) return true;
  if (typeof document.hasFocus === 'function' && !document.hasFocus()) return true;
  return false;
}

function browserNotify(body: string, tag: string, path?: string): void {
  if (!isBackgrounded()) return;
  if (isNative) {
    void nativeNotify('Vesten', body);
    return;
  }
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    const notification = new Notification('Vesten', {
      body,
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      tag,
    });
    notification.onclick = () => {
      window.focus();
      if (path) {
        window.dispatchEvent(new CustomEvent('vesten:navigate', { detail: { path } }));
      }
      notification.close();
    };
  } catch {
    void 0;
  }
}

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { status, user } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [connected, setConnected] = useState(false);
  const [lastTyping, setLastTyping] = useState<TypingEvent | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const retryRef = useRef(0);
  const closedByUsRef = useRef(false);
  const pingTimerRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const typingSentRef = useRef<Map<string, number>>(new Map());
  const userIdRef = useRef<string | null>(null);
  userIdRef.current = user?.id || null;
  const knownConversationsRef = useRef<ConversationView[]>([]);
  knownConversationsRef.current = queryClient.getQueryData<ConversationView[]>(['conversations']) || [];

  const handleEvent = useCallback(
    (event: any) => {
      if (!event || typeof event.type !== 'string') return;
      switch (event.type) {
        case 'message:new': {
          const conversationId = event.conversationId as string;
          const message = event.message as RawMessage;
          const cached = queryClient.getQueryData<MessagesCache>(['messages', conversationId]);
          if (cached) {
            queryClient.setQueryData<MessagesCache>(['messages', conversationId], (current) => {
              if (!current) return current;
              const existingIndex = current.messages.findIndex((item) => item.id === message.id);
              if (existingIndex >= 0) {
                const next = [...current.messages];
                next[existingIndex] = { ...next[existingIndex], ...message, pending: false };
                return { ...current, messages: next };
              }
              return { ...current, messages: [...current.messages, message] };
            });
          } else {
            void queryClient.invalidateQueries({ queryKey: ['messages', conversationId] });
          }
          const conversation = knownConversationsRef.current.find((item) => item.id === conversationId);
          const onThread = window.location.pathname === `/chats/${conversationId}`;
          const backgrounded = isBackgrounded();
          const fromOther = Boolean(message.senderId && message.senderId !== userIdRef.current);
          const shouldIncrement = fromOther && (!onThread || backgrounded);
          let preview = 'New message';
          if (conversation && message.ciphertext && message.nonce) {
            const payload = safeDecryptJson<ChatPayload>(conversation.keyB64, {
              ciphertext: message.ciphertext,
              nonce: message.nonce,
            });
            if (payload?.kind === 'text') preview = payload.text.replace(/\s+/g, ' ').slice(0, 90);
            else if (payload?.kind === 'media') {
              preview =
                payload.media.kind === 'image'
                  ? 'Sent a photo'
                  : payload.media.kind === 'video'
                    ? 'Sent a video'
                    : payload.media.kind === 'voice'
                      ? 'Sent a voice note'
                      : 'Sent a file';
            }
          }
          queryClient.setQueryData<ConversationView[]>(['conversations'], (current) => {
            if (!current || !current.some((item) => item.id === conversationId)) return current;
            const updated = current.map((conv) => {
              if (conv.id !== conversationId) return conv;
              const prefix = conv.type === 'crew' && !fromOther ? 'You: ' : '';
              return {
                ...conv,
                lastMessage: {
                  id: message.id,
                  senderId: message.senderId,
                  replyToId: message.replyToId || null,
                  ciphertext: message.ciphertext,
                  nonce: message.nonce,
                  createdAt: message.createdAt,
                  editedAt: message.editedAt || null,
                  deleted: message.deleted,
                },
                lastPreview: `${prefix}${preview}`,
                unread: shouldIncrement ? (conv.unread || 0) + 1 : conv.unread,
              };
            });
            return updated.sort((a, b) => {
              const aTime = new Date(a.lastMessage?.createdAt || a.createdAt).getTime();
              const bTime = new Date(b.lastMessage?.createdAt || b.createdAt).getTime();
              return bTime - aTime;
            });
          });
          void queryClient.invalidateQueries({ queryKey: ['conversations'] });
          if (fromOther) {
            void api(`/conversations/${conversationId}/delivered`, { method: 'PUT', body: {} }).catch(() => undefined);
            const title = conversation?.title || 'your chat';
            if (!onThread && !backgrounded) {
              toast(`${title}: ${preview}`, 'info');
            }
            if (backgrounded) {
              browserNotify(`${title}: ${preview}`, `conv-${conversationId}`, `/chats/${conversationId}`);
            }
          }
          break;
        }
        case 'conversation:delivered': {
          const conversationId = event.conversationId as string;
          const recipientId = event.userId as string;
          const deliveredAt = typeof event.deliveredAt === 'string' ? event.deliveredAt : new Date().toISOString();
          if (recipientId !== userIdRef.current) {
            const deliveredMs = new Date(deliveredAt).getTime();
            queryClient.setQueryData<MessagesCache>(['messages', conversationId], (current) => {
              if (!current) return current;
              return {
                ...current,
                messages: current.messages.map((item) => {
                  if (item.senderId !== userIdRef.current || item.deleted || item.deliveredAt) return item;
                  const createdMs = new Date(item.createdAt).getTime();
                  if (Number.isFinite(createdMs) && Number.isFinite(deliveredMs) && createdMs <= deliveredMs) {
                    return { ...item, deliveredAt };
                  }
                  return item;
                }),
              };
            });
          }
          break;
        }
        case 'conversation:read': {
          const conversationId = event.conversationId as string;
          const readerId = event.userId as string;
          const readAt = typeof event.readAt === 'string' ? event.readAt : new Date().toISOString();
          queryClient.setQueryData<ConversationView[]>(['conversations'], (current) => {
            if (!current) return current;
            return current.map((conv) => {
              if (conv.id !== conversationId) return conv;
              const members = conv.members.map((member) =>
                member.id === readerId ? { ...member, lastReadAt: readAt } : member,
              );
              const otherMember =
                conv.otherMember && conv.otherMember.id === readerId
                  ? { ...conv.otherMember, lastReadAt: readAt }
                  : conv.otherMember;
              return {
                ...conv,
                members,
                otherMember,
                lastReadAt: readerId === userIdRef.current ? readAt : conv.lastReadAt,
                unread: readerId === userIdRef.current ? 0 : conv.unread,
              };
            });
          });
          break;
        }
        case 'message:edited': {
          const conversationId = event.conversationId as string;
          const updated = event.message as RawMessage;
          queryClient.setQueryData<MessagesCache>(['messages', conversationId], (current) => {
            if (!current) return current;
            return {
              ...current,
              messages: current.messages.map((item) =>
                item.id === updated.id
                  ? { ...item, ciphertext: updated.ciphertext, nonce: updated.nonce, editedAt: updated.editedAt || new Date().toISOString() }
                  : item,
              ),
            };
          });
          void queryClient.invalidateQueries({ queryKey: ['conversations'] });
          break;
        }
        case 'conversation:removed': {
          const conversationId = event.conversationId as string;
          queryClient.removeQueries({ queryKey: ['messages', conversationId] });
          void queryClient.invalidateQueries({ queryKey: ['conversations'] });
          if (window.location.pathname === `/chats/${conversationId}`) {
            toast('You were removed from that Crew.', 'info');
          }
          break;
        }
        case 'message:deleted': {
          const conversationId = event.conversationId as string;
          const messageId = event.messageId as string;
          queryClient.setQueryData<MessagesCache>(['messages', conversationId], (current) => {
            if (!current) return current;
            return {
              ...current,
              messages: current.messages.map((item) =>
                item.id === messageId
                  ? { ...item, deleted: true, ciphertext: null, nonce: null, reactions: [] }
                  : item,
              ),
            };
          });
          void queryClient.invalidateQueries({ queryKey: ['conversations'] });
          break;
        }
        case 'message:reaction': {
          const conversationId = event.conversationId as string;
          const messageId = event.messageId as string;
          const reaction = event.reaction as { userId: string; ciphertext: string; nonce: string };
          queryClient.setQueryData<MessagesCache>(['messages', conversationId], (current) => {
            if (!current) return current;
            return {
              ...current,
              messages: current.messages.map((item) =>
                item.id === messageId
                  ? {
                      ...item,
                      reactions: [
                        ...item.reactions.filter((entry) => entry.userId !== reaction.userId),
                        reaction,
                      ],
                    }
                  : item,
              ),
            };
          });
          break;
        }
        case 'message:reaction:removed': {
          const conversationId = event.conversationId as string;
          const messageId = event.messageId as string;
          const reactedBy = event.userId as string;
          queryClient.setQueryData<MessagesCache>(['messages', conversationId], (current) => {
            if (!current) return current;
            return {
              ...current,
              messages: current.messages.map((item) =>
                item.id === messageId
                  ? { ...item, reactions: item.reactions.filter((entry) => entry.userId !== reactedBy) }
                  : item,
              ),
            };
          });
          break;
        }
        case 'conversation:new':
        case 'conversation:updated': {
          void queryClient.invalidateQueries({ queryKey: ['conversations'] });
          break;
        }
        case 'plan:updated': {
          void queryClient.invalidateQueries({ queryKey: ['plans'] });
          void queryClient.invalidateQueries({ queryKey: ['conversations'] });
          break;
        }
        case 'moment:new':
        case 'moment:updated':
        case 'moment:deleted': {
          void queryClient.invalidateQueries({ queryKey: ['moments'] });
          break;
        }
        case 'friend:changed': {
          void queryClient.invalidateQueries({ queryKey: ['friends'] });
          void queryClient.invalidateQueries({ queryKey: ['conversations'] });
          break;
        }
        case 'presence': {
          const targetId = typeof event.userId === 'string' ? event.userId : null;
          const online = Boolean(event.online);
          const stamp = online ? undefined : new Date().toISOString();
          if (targetId) {
            queryClient.setQueryData<{ friends: FriendView[]; incoming: unknown[]; outgoing: unknown[] }>(
              ['friends'],
              (current) => {
                if (!current) return current;
                return {
                  ...current,
                  friends: current.friends.map((friend) =>
                    friend.id === targetId
                      ? { ...friend, online, lastSeenAt: online ? friend.lastSeenAt : stamp || friend.lastSeenAt }
                      : friend,
                  ),
                };
              },
            );
            queryClient.setQueryData<ConversationView[]>(['conversations'], (current) => {
              if (!current) return current;
              return current.map((conv) => {
                const members = conv.members.map((member) =>
                  member.id === targetId
                    ? { ...member, online, lastSeenAt: online ? member.lastSeenAt : stamp || member.lastSeenAt }
                    : member,
                );
                const otherMember =
                  conv.otherMember && conv.otherMember.id === targetId
                    ? { ...conv.otherMember, online, lastSeenAt: online ? conv.otherMember.lastSeenAt : stamp || conv.otherMember.lastSeenAt }
                    : conv.otherMember;
                return { ...conv, members, otherMember };
              });
            });
          }
          void queryClient.invalidateQueries({ queryKey: ['friends'] });
          void queryClient.invalidateQueries({ queryKey: ['conversations'] });
          break;
        }
        case 'me:changed': {
          void queryClient.invalidateQueries({ queryKey: ['me'] });
          void queryClient.invalidateQueries({ queryKey: ['friends'] });
          break;
        }
        case 'typing': {
          if (event.conversationId && event.userId) {
            setLastTyping({ conversationId: event.conversationId, userId: event.userId, at: Date.now() });
          }
          break;
        }
        case 'notification': {
          void queryClient.invalidateQueries({ queryKey: ['notifications'] });
          const notification = event.notification || {};
          const friends = queryClient.getQueryData<{ friends: FriendView[] }>(['friends'])?.friends || [];
          const actor = friends.find((friend) => friend.id === notification.actorId)?.displayName;
          const copy = notificationCopy(notification, actor || 'A friend');
          if (notification.type === 'friend_request') {
            void queryClient.invalidateQueries({ queryKey: ['friends'] });
          }
          toast(copy, 'info');
          const dest =
            notification.type === 'friend_request' || notification.type === 'friend_accept'
              ? '/friends'
              : notification.type === 'plan'
                ? '/plans'
                : '/';
          browserNotify(copy, `notification-${notification.entityId || 'hearth'}`, dest);
          break;
        }
        case 'ready': {
          setConnected(true);
          retryRef.current = 0;
          void listQueuedMessages().then(async (queued) => {
            for (const item of queued) {
              try {
                await api(`/conversations/${item.conversationId}/messages`, {
                  method: 'POST',
                  body: {
                    id: item.id,
                    ciphertext: item.ciphertext,
                    nonce: item.nonce,
                    replyToId: item.replyToId || undefined,
                  },
                });
                await dequeueMessage(item.id);
                void queryClient.invalidateQueries({ queryKey: ['messages', item.conversationId] });
              } catch {
                break;
              }
            }
          });
          void queryClient.invalidateQueries({ queryKey: ['conversations'] });
          void queryClient.invalidateQueries({ queryKey: ['friends'] });
          void queryClient.invalidateQueries({ queryKey: ['moments'] });
          void queryClient.invalidateQueries({ queryKey: ['plans'] });
          void queryClient.invalidateQueries({ queryKey: ['notifications'] });
          break;
        }
        case 'account:deleted': {
          window.dispatchEvent(new CustomEvent('hearth:session-revoked'));
          break;
        }
        default:
          break;
      }
    },
    [queryClient, toast],
  );

  useEffect(() => {
    if (status !== 'unlocked' || !user) {
      closedByUsRef.current = true;
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          void 0;
        }
        wsRef.current = null;
      }
      if (pingTimerRef.current) window.clearInterval(pingTimerRef.current);
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      setConnected(false);
      setLastTyping(null);
      typingSentRef.current.clear();
      return;
    }

    let disposed = false;
    closedByUsRef.current = false;

    const clearTimers = () => {
      if (pingTimerRef.current) {
        window.clearInterval(pingTimerRef.current);
        pingTimerRef.current = null;
      }
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    };

    const scheduleReconnect = () => {
      if (disposed || closedByUsRef.current) return;
      const attempt = retryRef.current;
      retryRef.current = Math.min(attempt + 1, 6);
      const delay = Math.min(1000 * 2 ** attempt, 15000);
      reconnectTimerRef.current = window.setTimeout(() => {
        void connect();
      }, delay);
    };

    const connect = async () => {
      if (disposed) return;
      try {
        const { ticket } = await api<{ ticket: string }>('/ws/ticket', { method: 'POST', body: {} });
        if (disposed) return;
        const socket = new WebSocket(buildWsUrl(ticket));
        wsRef.current = socket;
        socket.onmessage = (messageEvent) => {
          try {
            handleEvent(JSON.parse(messageEvent.data));
          } catch {
            void 0;
          }
        };
        socket.onopen = () => {
          if (pingTimerRef.current) window.clearInterval(pingTimerRef.current);
          pingTimerRef.current = window.setInterval(() => {
            if (socket.readyState === WebSocket.OPEN) {
              socket.send(JSON.stringify({ type: 'ping' }));
            }
          }, 15_000);
        };
        socket.onclose = (closeEvent) => {
          setConnected(false);
          if (pingTimerRef.current) {
            window.clearInterval(pingTimerRef.current);
            pingTimerRef.current = null;
          }
          if (wsRef.current === socket) wsRef.current = null;
          if (closeEvent.code === 4002) {
            window.dispatchEvent(new CustomEvent('hearth:session-revoked'));
            return;
          }
          if (closeEvent.code === 4001) {
            window.dispatchEvent(new CustomEvent('hearth:unauthorized'));
            return;
          }
          scheduleReconnect();
        };
        socket.onerror = () => {
          try {
            socket.close();
          } catch {
            void 0;
          }
        };
      } catch {
        scheduleReconnect();
      }
    };

    void connect();

    return () => {
      disposed = true;
      closedByUsRef.current = true;
      clearTimers();
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          void 0;
        }
        wsRef.current = null;
      }
    };
  }, [status, user, handleEvent]);

  const sendTyping = useCallback((conversationId: string) => {
    const socket = wsRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    const now = Date.now();
    const previous = typingSentRef.current.get(conversationId) || 0;
    if (now - previous < 1200) return;
    typingSentRef.current.set(conversationId, now);
    try {
      socket.send(JSON.stringify({ type: 'typing', conversationId }));
    } catch {
      void 0;
    }
  }, []);

  const value = useMemo(() => ({ connected, lastTyping, sendTyping }), [connected, lastTyping, sendTyping]);

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export function useRealtime(): RealtimeContextValue {
  return useContext(RealtimeContext);
}
