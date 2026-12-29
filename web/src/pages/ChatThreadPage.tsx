import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Avatar } from '../components/Avatar';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { CrewInfoDialog } from '../components/CrewInfoDialog';
import { Icon, SpotArt } from '../components/GimpArt';
import { LinkifiedText } from '../components/LinkifiedText';
import { ChatMediaView } from '../components/MediaView';
import { Modal } from '../components/Modal';
import { PlanDialog } from '../components/PlanDialog';
import { SafetyNumberDialog } from '../components/SafetyNumberDialog';
import { StickerStudioModal } from '../components/StickerStudioModal';
import { useAuth } from '../context/AuthContext';
import { useProfileModal } from '../context/ProfileModalContext';
import { useRealtime } from '../context/RealtimeContext';
import { useToast } from '../context/ToastContext';
import { useCurrentConversation, useDirectory, useFriendsData, usePlansData } from '../hooks/queries';
import { fetchDecryptedMediaBlob, uploadEncryptedMedia, useDecryptedMedia } from '../hooks/useMedia';
import { useVoiceRecorder } from '../hooks/useVoiceRecorder';
import { api, getErrorMessage } from '../lib/api';
import { conversationDisplayTitle, MAX_UPLOAD_BYTES } from '../lib/chat';
import { loadCachedMessages, saveCachedMessages } from '../lib/chatCache';
import { encryptJson, generateId, safeDecryptJson } from '../lib/crypto';
import { isMobileUserAgent } from '../lib/device';
import { formatBytes, formatClock, formatDayLabel, formatDuration, formatRelativeTime } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { dequeueMessage, enqueueMessage, listQueuedMessages } from '../lib/outbox';
import type {
  ChatPayload,
  ConversationView,
  MediaMeta,
  MessageView,
  PlanView,
  RawMessage,
  RsvpStatus,
  StickerItem,
} from '../types';

type MessagesCache = {
  messages: RawMessage[];
  nextPageToken: string | null;
};

const QUICK_EMOJIS = ['👍', '❤️', '😂', '🔥', '🥹', '🙌'];

function decryptMessage(raw: RawMessage, keyB64: string): MessageView {
  const payload =
    !raw.deleted && raw.ciphertext && raw.nonce
      ? safeDecryptJson<ChatPayload>(keyB64, { ciphertext: raw.ciphertext, nonce: raw.nonce })
      : null;
  const reactionsDecrypted = raw.reactions.map((reaction) => {
    const decoded = safeDecryptJson<{ emoji?: string }>(keyB64, {
      ciphertext: reaction.ciphertext,
      nonce: reaction.nonce,
    });
    return { userId: reaction.userId, emoji: decoded?.emoji || '👍' };
  });
  return { ...raw, payload, reactionsDecrypted };
}

function guessMedia(file: File): { kind: MediaMeta['kind']; mime: string } {
  const type = (file.type || '').toLowerCase();
  if (type.startsWith('image/')) return { kind: 'image', mime: type };
  if (type.startsWith('video/')) return { kind: 'video', mime: type };
  const ext = file.name.toLowerCase().split('.').pop() || '';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp'].includes(ext)) {
    return { kind: 'image', mime: `image/${ext === 'jpg' ? 'jpeg' : ext}` };
  }
  if (['mp4', 'webm', 'mov', 'm4v', 'ogv'].includes(ext)) {
    const mime =
      ext === 'mov' ? 'video/quicktime' : ext === 'm4v' ? 'video/mp4' : ext === 'ogv' ? 'video/ogg' : `video/${ext}`;
    return { kind: 'video', mime };
  }
  return { kind: 'file', mime: type || 'application/octet-stream' };
}

function messageSnippet(message: MessageView | undefined): string {
  if (!message) return 'Original message';
  if (message.deleted) return 'Deleted message';
  if (!message.payload) return 'Encrypted message';
  if (message.payload.kind === 'media') {
    if (message.payload.text) return message.payload.text.slice(0, 80);
    return message.payload.media.kind === 'image'
      ? 'Photo'
      : message.payload.media.kind === 'video'
        ? 'Video'
        : message.payload.media.kind === 'voice'
          ? 'Voice note'
          : message.payload.media.kind === 'sticker'
            ? 'Sticker'
            : message.payload.media.name || 'File';
  }
  return message.payload.text.slice(0, 80);
}

type MessageItemProps = {
  message: MessageView;
  repliedMessage?: MessageView;
  repliedAuthor?: string;
  myId: string;
  mine: boolean;
  isCrew: boolean;
  authorName: string;
  authorSeed: string;
  authorHandle?: string;
  avatarMediaId: string | null;
  avatarKeyB64: string | null;
  keyB64: string;
  isDelivered: boolean;
  isSeen: boolean;
  seenLabel?: string | null;
  plan?: PlanView | null;
  onPlanRsvp?: (status: RsvpStatus) => void;
  planRsvpBusy?: boolean;
  pickerOpen: boolean;
  reactionBusy: boolean;
  onOpenProfile: (target: { id?: string | null; handle?: string | null }) => void;
  onTogglePicker: () => void;
  onClosePicker: () => void;
  onPickEmoji: (emoji: string) => void;
  onOpenImage: (url: string, name: string, kind?: 'image' | 'video') => void;
  onReply: () => void;
  onCopy: () => void;
  onForward: () => void;
  onPin: () => void;
  isPinned: boolean;
  onEdit: () => void;
  onRequestDelete: () => void;
};

function StagedThumb({ file }: { file: File }) {
  const url = useMemo(() => (file.type.startsWith('image/') ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => {
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [url]);
  if (!url) return null;
  return <img src={url} alt="" className="media-stage-thumb" />;
}

function MessageItem({
  message,
  repliedMessage,
  repliedAuthor,
  myId,
  mine,
  isCrew,
  authorName,
  authorSeed,
  authorHandle,
  avatarMediaId,
  avatarKeyB64,
  keyB64,
  isDelivered,
  isSeen,
  seenLabel,
  pickerOpen,
  reactionBusy,
  onOpenProfile,
  onTogglePicker,
  onClosePicker,
  onPickEmoji,
  onOpenImage,
  onReply,
  onCopy,
  onForward,
  onPin,
  isPinned,
  onEdit,
  onRequestDelete,
  plan,
  onPlanRsvp,
  planRsvpBusy,
}: MessageItemProps) {
  const reactionGroups = useMemo(() => {
    const map = new Map<string, { count: number; mine: boolean }>();
    for (const reaction of message.reactionsDecrypted) {
      const current = map.get(reaction.emoji) || { count: 0, mine: false };
      current.count += 1;
      if (reaction.userId === myId) current.mine = true;
      map.set(reaction.emoji, current);
    }
    return [...map.entries()].map(([emoji, info]) => ({ emoji, ...info }));
  }, [message.reactionsDecrypted, myId]);

  const myEmoji = message.reactionsDecrypted.find((reaction) => reaction.userId === myId)?.emoji || null;
  const canReact = !message.deleted && !message.pending && Boolean(message.ciphertext);
  const canEdit = mine && !message.deleted && !message.pending && message.payload?.kind === 'text';
  const payload = message.payload;

  return (
    <div className={`msg-row ${mine ? 'is-mine' : ''} ${message.pending ? 'is-pending' : ''}`}>
      {!mine ? (
        <button
          type="button"
          className="profile-trigger"
          onClick={() => onOpenProfile({ id: message.senderId, handle: authorHandle })}
          aria-label={`View ${authorName}'s profile`}
        >
          <Avatar name={authorName} seed={authorSeed} size="xs" mediaId={avatarMediaId} keyB64={avatarKeyB64} />
        </button>
      ) : null}
      <div className="msg-body">
        {!mine && isCrew ? (
          <button
            type="button"
            className="profile-text-trigger msg-sender"
            onClick={() => onOpenProfile({ id: message.senderId, handle: authorHandle })}
          >
            {authorName}
          </button>
        ) : null}
        <div
          className={`msg-bubble ${message.deleted ? 'is-deleted' : ''} ${payload?.kind === 'media' ? 'has-media' : ''}`}
        >
          {message.forwarded && !message.deleted ? (
            <div className="msg-forwarded-tag">
              <Icon name="arrow-right" size={11} /> Forwarded
            </div>
          ) : null}
          {message.replyToId && !message.deleted ? (
            <div className="msg-reply-quote">
              <strong>{repliedAuthor || 'Message'}</strong>
              <span>{messageSnippet(repliedMessage)}</span>
            </div>
          ) : null}
          {message.deleted ? (
            <em className="msg-deleted">This message was deleted.</em>
          ) : payload ? (
            <>
              {payload.kind === 'media' ? (
                <ChatMediaView media={payload.media} keyB64={keyB64} onOpenImage={onOpenImage} />
              ) : null}
              {payload.text ? (
                <p className="msg-text">
                  <LinkifiedText text={payload.text} />
                </p>
              ) : payload.kind === 'text' ? (
                <em className="msg-deleted">Empty message</em>
              ) : null}
              {plan?.data ? (
                <div className="msg-plan-card">
                  <div className="msg-plan-head">
                    <Icon name="calendar-plus" size={16} />
                    <strong>{plan.data.title}</strong>
                  </div>
                  <p className="msg-plan-when">
                    {new Date(plan.data.startsAt).toLocaleString(undefined, {
                      weekday: 'short',
                      month: 'short',
                      day: 'numeric',
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </p>
                  {plan.data.location ? <p className="msg-plan-loc">{plan.data.location}</p> : null}
                  {plan.data.notes ? <p className="msg-plan-notes">{plan.data.notes}</p> : null}
                  <div className="msg-plan-rsvps" role="group" aria-label="Your RSVP">
                    {(
                      [
                        ['going', `Going${Object.values(plan.rsvpMap).filter((s) => s === 'going').length ? ` (${Object.values(plan.rsvpMap).filter((s) => s === 'going').length})` : ''}`],
                        ['maybe', `Maybe${Object.values(plan.rsvpMap).filter((s) => s === 'maybe').length ? ` (${Object.values(plan.rsvpMap).filter((s) => s === 'maybe').length})` : ''}`],
                        ['cant', `Can't${Object.values(plan.rsvpMap).filter((s) => s === 'cant').length ? ` (${Object.values(plan.rsvpMap).filter((s) => s === 'cant').length})` : ''}`],
                      ] as [RsvpStatus, string][]
                    ).map(([status, label]) => (
                      <button
                        key={status}
                        type="button"
                        className={`msg-plan-rsvp ${plan.rsvpMap[myId] === status ? 'is-active' : ''}`}
                        disabled={planRsvpBusy || new Date(plan.data!.startsAt).getTime() < Date.now()}
                        onClick={() => onPlanRsvp?.(status)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </>
          ) : (
            <em className="msg-deleted">Could not decrypt this message on this device.</em>
          )}
        </div>

        {reactionGroups.length > 0 && !message.deleted ? (
          <div className="msg-reactions" aria-label="Reactions">
            {reactionGroups.map((group) => (
              <button
                key={group.emoji}
                type="button"
                className={`reaction-chip ${group.mine ? 'is-mine' : ''}`}
                onClick={() => onPickEmoji(group.emoji)}
                disabled={reactionBusy}
                aria-pressed={group.mine}
                aria-label={`${group.emoji} ${group.count}${group.mine ? ', including you' : ''}`}
              >
                <span aria-hidden="true">{group.emoji}</span>
                <span className="reaction-count">{group.count}</span>
              </button>
            ))}
          </div>
        ) : null}

        <div className="msg-meta">
          <time dateTime={message.createdAt}>{formatClock(message.createdAt)}</time>
          {message.editedAt ? <span className="msg-edited">edited</span> : null}
          {mine && !message.deleted ? (
            <span
              className={`msg-stars ${
                message.pending
                  ? 'msg-stars-pending'
                  : isSeen
                    ? 'msg-stars-seen'
                    : isDelivered
                      ? 'msg-stars-delivered'
                      : 'msg-stars-sent'
              }`}
              aria-label={
                message.pending
                  ? 'Sending'
                  : isSeen
                    ? 'Seen'
                    : isDelivered
                      ? 'Delivered'
                      : 'Sent'
              }
            >
              {message.pending ? (
                <Icon name="star" size={11} />
              ) : isSeen || isDelivered ? (
                <>
                  <Icon name="star-filled" size={11} />
                  <Icon name="star-filled" size={11} />
                </>
              ) : (
                <Icon name="star-filled" size={11} />
              )}
            </span>
          ) : null}
          {message.pending ? <span className="msg-edited">queued offline</span> : null}
          {canReact ? (
            <div className="msg-tools">
              <button type="button" className="msg-tool" onClick={onReply} aria-label="Reply to this message">
                <Icon name="reply" size={14} />
              </button>
              <button type="button" className="msg-tool" onClick={onCopy} aria-label="Copy message" title="Copy">
                <Icon name="copy" size={13} />
              </button>
              <button type="button" className="msg-tool" onClick={onForward} aria-label="Forward this message" title="Forward">
                <Icon name="arrow-right" size={13} />
              </button>
              <button type="button" className="msg-tool" onClick={onPin} aria-label={isPinned ? 'Unpin message' : 'Pin message'} title={isPinned ? 'Unpin' : 'Pin'}>
                <Icon name="map-pin" size={13} />
              </button>
              <button
                type="button"
                className="msg-tool"
                onClick={onTogglePicker}
                aria-label="React to this message"
                aria-expanded={pickerOpen}
              >
                <Icon name="smile-plus" size={14} />
              </button>
              {canEdit ? (
                <button type="button" className="msg-tool" onClick={onEdit} aria-label="Edit this message">
                  <Icon name="pencil" size={13} />
                </button>
              ) : null}
              {mine ? (
                <button
                  type="button"
                  className="msg-tool msg-tool-danger"
                  onClick={onRequestDelete}
                  aria-label="Delete this message"
                >
                  <Icon name="trash" size={13} />
                </button>
              ) : null}
              {pickerOpen ? (
                <>
                  <button
                    type="button"
                    className="picker-backdrop"
                    aria-label="Close reaction picker"
                    onClick={onClosePicker}
                  />
                  <div className="emoji-picker" role="menu" aria-label="Pick a reaction">
                    {QUICK_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        role="menuitem"
                        className={`emoji-choice ${myEmoji === emoji ? 'is-mine' : ''}`}
                        onClick={() => onPickEmoji(emoji)}
                        disabled={reactionBusy}
                        aria-label={`React with ${emoji}`}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                </>
              ) : null}
            </div>
          ) : null}
        </div>
        {seenLabel ? (
          <span className="msg-seen msg-seen-blue">
            {seenLabel}
          </span>
        ) : null}
      </div>
    </div>
  );
}

export function ChatThreadPage() {
  const { conversationId } = useParams<{ conversationId: string }>();
  const navigate = useNavigate();
  const { keyring, user, me } = useAuth();
  const { openProfile } = useProfileModal();
  const { t } = useI18n();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { lastTyping, sendTyping } = useRealtime();
  const {
    conversation,
    isLoading: conversationsLoading,
    isError: conversationsError,
    error: conversationsErrorValue,
    refetch: refetchConversations,
  } = useCurrentConversation(conversationId);
  const friendsQuery = useFriendsData();
  const plansQuery = usePlansData();
  const directory = useDirectory();
  const {
    recording,
    seconds,
    start: startRecording,
    stop: stopRecording,
    cancel: cancelRecording,
  } = useVoiceRecorder();

  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [voiceSending, setVoiceSending] = useState(false);
  const [pickerFor, setPickerFor] = useState<string | null>(null);
  const [reactionBusy, setReactionBusy] = useState<string | null>(null);
  const [planRsvpBusy, setPlanRsvpBusy] = useState<string | null>(null);
  const [replyTarget, setReplyTarget] = useState<MessageView | null>(null);
  const [editTarget, setEditTarget] = useState<MessageView | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MessageView | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [lightbox, setLightbox] = useState<{ url: string; name: string; kind: 'image' | 'video'; messageId?: string } | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const [crewOpen, setCrewOpen] = useState(false);
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [forwardTarget, setForwardTarget] = useState<MessageView | null>(null);
  const [forwarding, setForwarding] = useState(false);
  const [stickersOpen, setStickersOpen] = useState(false);
  const [stickerStudioOpen, setStickerStudioOpen] = useState(false);
  const [stagedFiles, setStagedFiles] = useState<File[]>([]);
  const [stagedCaption, setStagedCaption] = useState('');
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [wallpaperBusy, setWallpaperBusy] = useState(false);
  const wallpaperInputRef = useRef<HTMLInputElement>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [clock, setClock] = useState(() => Date.now());
  const [readTick, setReadTick] = useState(0);
  const [enterSends] = useState(() => !isMobileUserAgent(typeof navigator === 'undefined' ? '' : navigator.userAgent));

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const skipScrollRef = useRef(false);
  const markReadRef = useRef<string | null>(null);

  const keyB64 = conversation?.keyB64 || null;
  const isCrew = conversation?.type === 'crew';
  const wallpaperMedia = useDecryptedMedia(conversation?.myWallpaperMediaId || null, keyB64, 'image/*');
  const allConversationsQuery = useQuery({
    queryKey: ['conversations'],
    enabled: Boolean(forwardTarget),
    queryFn: async () => queryClient.getQueryData<ConversationView[]>(['conversations']) || [],
  });
  const stickersQuery = useQuery({
    queryKey: ['stickers'],
    enabled: stickersOpen,
    queryFn: () => api<{ stickers: StickerItem[] }>('/stickers'),
  });

  useEffect(() => {
    if (!conversationId || !user) return;
    if (queryClient.getQueryData<MessagesCache>(['messages', conversationId])) return;
    let cancelled = false;
    void loadCachedMessages(user.id, conversationId).then((cached) => {
      if (cancelled || !cached || queryClient.getQueryData<MessagesCache>(['messages', conversationId])) return;
      queryClient.setQueryData<MessagesCache>(['messages', conversationId], cached);
    });
    return () => {
      cancelled = true;
    };
  }, [conversationId, user, queryClient]);

  const messagesQuery = useQuery({
    queryKey: ['messages', conversationId],
    enabled: Boolean(conversationId && keyring && conversation),
    queryFn: async () => {
      const response = await api<{ messages: RawMessage[]; nextPageToken: string | null }>(
        `/conversations/${conversationId}/messages?limit=50`,
      );
      if (user && conversationId) {
        void saveCachedMessages(user.id, conversationId, response);
      }
      const queued = await listQueuedMessages(conversationId);
      const existing = new Set(response.messages.map((item) => item.id));
      const pendingRows: RawMessage[] = queued
        .filter((item) => !existing.has(item.id))
        .map((item) => ({
          id: item.id,
          senderId: user?.id || null,
          replyToId: item.replyToId || null,
          ciphertext: item.ciphertext,
          nonce: item.nonce,
          createdAt: item.createdAt,
          deleted: false,
          reactions: [],
          pending: true,
        }));
      return {
        messages: [...response.messages, ...pendingRows],
        nextPageToken: response.nextPageToken,
      } satisfies MessagesCache;
    },
  });

  const views = useMemo<MessageView[]>(() => {
    if (!keyB64 || !messagesQuery.data) return [];
    return messagesQuery.data.messages.map((raw) => decryptMessage(raw, keyB64));
  }, [keyB64, messagesQuery.data]);

  const viewMap = useMemo(() => new Map(views.map((item) => [item.id, item])), [views]);

  const filteredViews = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) return views;
    return views.filter((item) => {
      if (item.deleted || !item.payload) return false;
      const body = item.payload.text || '';
      const mediaName = item.payload.kind === 'media' ? item.payload.media.name || '' : '';
      return body.toLowerCase().includes(term) || mediaName.toLowerCase().includes(term);
    });
  }, [views, searchQuery]);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') setReadTick((value) => value + 1);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    setText('');
    setPickerFor(null);
    setReplyTarget(null);
    setEditTarget(null);
    setDeleteTarget(null);
    setLightbox(null);
    setPlanOpen(false);
    setCrewOpen(false);
    setSafetyOpen(false);
    setSettingsOpen(false);
    setForwardTarget(null);
    setStickersOpen(false);
    setStagedFiles([]);
    setStagedCaption('');
    setSearchOpen(false);
    setSearchQuery('');
    setUploading(null);
    markReadRef.current = null;
    skipScrollRef.current = false;
    cancelRecording();
  }, [conversationId, cancelRecording]);

  const lastMessageId = messagesQuery.data?.messages.length
    ? messagesQuery.data.messages[messagesQuery.data.messages.length - 1].id
    : null;

  useEffect(() => {
    if (!conversationId || !conversation || !lastMessageId) return;
    if (document.visibilityState === 'hidden') return;
    const readKey = `${conversationId}:${lastMessageId}`;
    if (markReadRef.current === readKey) return;
    markReadRef.current = readKey;
    api<{ ok: boolean; readAt?: string }>(`/conversations/${conversationId}/read`, { method: 'PUT', body: {} })
      .then((res) => {
        const readAt = res.readAt || new Date().toISOString();
        queryClient.setQueryData<ConversationView[]>(['conversations'], (current) => {
          if (!current) return current;
          return current.map((conv) =>
            conv.id === conversationId
              ? {
                  ...conv,
                  unread: 0,
                  lastReadAt: readAt,
                  members: conv.members.map((member) =>
                    member.id === user?.id ? { ...member, lastReadAt: readAt } : member,
                  ),
                }
              : conv,
          );
        });
      })
      .catch(() => {
        markReadRef.current = null;
      });
  }, [conversationId, conversation, lastMessageId, readTick, queryClient, user?.id]);

  useEffect(() => {
    if (messagesQuery.isLoading || searchQuery) return;
    if (skipScrollRef.current) {
      skipScrollRef.current = false;
      return;
    }
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [views.length, messagesQuery.isLoading, searchQuery]);

  const sendPayload = useCallback(
    async (payload: ChatPayload, replyToId?: string | null): Promise<void> => {
      if (!conversationId || !conversation || !user) throw new Error('This chat is not ready yet.');
      const id = generateId();
      const envelope = encryptJson(conversation.keyB64, payload);
      const createdAt = new Date().toISOString();
      const optimistic: RawMessage = {
        id,
        senderId: user.id,
        replyToId: replyToId || null,
        ciphertext: envelope.ciphertext,
        nonce: envelope.nonce,
        createdAt,
        deleted: false,
        reactions: [],
        pending: !navigator.onLine,
      };
      queryClient.setQueryData<MessagesCache>(['messages', conversationId], (current) => {
        if (!current) return { messages: [optimistic], nextPageToken: null };
        if (current.messages.some((item) => item.id === id)) return current;
        return { ...current, messages: [...current.messages, optimistic] };
      });
      if (!navigator.onLine) {
        await enqueueMessage({
          id,
          conversationId,
          ciphertext: envelope.ciphertext,
          nonce: envelope.nonce,
          replyToId: replyToId || null,
          createdAt,
        });
        toast('Queued offline. Will send when you reconnect.', 'info');
        return;
      }
      try {
        const response = await api<{ message: RawMessage }>(`/conversations/${conversationId}/messages`, {
          method: 'POST',
          body: { id, ciphertext: envelope.ciphertext, nonce: envelope.nonce, replyToId: replyToId || undefined },
        });
        await dequeueMessage(id);
        queryClient.setQueryData<MessagesCache>(['messages', conversationId], (current) => {
          const next = !current
            ? { messages: [response.message], nextPageToken: null }
            : {
                ...current,
                messages: current.messages.some((item) => item.id === response.message.id)
                  ? current.messages.map((item) =>
                      item.id === response.message.id ? { ...response.message, pending: false } : item,
                    )
                  : [...current.messages, response.message],
              };
          void saveCachedMessages(user.id, conversationId, next);
          return next;
        });
        const preview =
          payload.kind === 'text'
            ? payload.text.replace(/\s+/g, ' ').slice(0, 80)
            : payload.media.kind === 'image'
              ? 'Photo'
              : payload.media.kind === 'video'
                ? 'Video'
                : payload.media.kind === 'voice'
                  ? 'Voice note'
                  : payload.media.name || 'File';
        queryClient.setQueryData<ConversationView[]>(['conversations'], (current) => {
          if (!current) return current;
          const updated = current.map((conv) =>
            conv.id === conversationId
              ? {
                  ...conv,
                  lastMessage: {
                    id: response.message.id,
                    senderId: response.message.senderId,
                    replyToId: response.message.replyToId || null,
                    ciphertext: response.message.ciphertext,
                    nonce: response.message.nonce,
                    createdAt: response.message.createdAt,
                    editedAt: response.message.editedAt || null,
                    deleted: response.message.deleted,
                  },
                  lastPreview: conv.type === 'crew' ? `You: ${preview}` : preview,
                  unread: 0,
                  lastReadAt: response.message.createdAt,
                }
              : conv,
          );
          return updated.sort((a, b) => {
            const aTime = new Date(a.lastMessage?.createdAt || a.createdAt).getTime();
            const bTime = new Date(b.lastMessage?.createdAt || b.createdAt).getTime();
            return bTime - aTime;
          });
        });
      } catch (error) {
        if (!navigator.onLine) {
          await enqueueMessage({
            id,
            conversationId,
            ciphertext: envelope.ciphertext,
            nonce: envelope.nonce,
            replyToId: replyToId || null,
            createdAt,
          });
          queryClient.setQueryData<MessagesCache>(['messages', conversationId], (current) => {
            if (!current) return current;
            return {
              ...current,
              messages: current.messages.map((item) => (item.id === id ? { ...item, pending: true } : item)),
            };
          });
          toast('Queued offline. Will send when you reconnect.', 'info');
          return;
        }
        queryClient.setQueryData<MessagesCache>(['messages', conversationId], (current) => {
          if (!current) return current;
          return { ...current, messages: current.messages.filter((item) => item.id !== id) };
        });
        void queryClient.invalidateQueries({ queryKey: ['messages', conversationId] });
        throw error;
      }
    },
    [conversation, conversationId, queryClient, toast, user],
  );

  const submitText = async () => {
    const trimmed = text.trim();
    if (!trimmed || sending || uploading || voiceSending || recording || !conversation) return;
    setSending(true);
    const editing = editTarget;
    const replying = replyTarget;
    setText('');
    setEditTarget(null);
    setReplyTarget(null);
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    try {
      if (editing) {
        const envelope = encryptJson(conversation.keyB64, { kind: 'text', text: trimmed } satisfies ChatPayload);
        const res = await api<{ message: RawMessage }>(`/messages/${editing.id}`, {
          method: 'PUT',
          body: { ciphertext: envelope.ciphertext, nonce: envelope.nonce },
        });
        queryClient.setQueryData<MessagesCache>(['messages', conversation.id], (current) => {
          if (!current) return current;
          return {
            ...current,
            messages: current.messages.map((item) =>
              item.id === editing.id
                ? { ...item, ciphertext: res.message.ciphertext, nonce: res.message.nonce, editedAt: res.message.editedAt }
                : item,
            ),
          };
        });
        toast('Message updated.', 'success');
      } else {
        await sendPayload({ kind: 'text', text: trimmed }, replying?.id || null);
      }
    } catch (error) {
      toast(getErrorMessage(error), 'error');
      setText((current) => (current ? current : trimmed));
      if (editing) setEditTarget(editing);
      if (replying) setReplyTarget(replying);
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void submitText();
  };

  const onComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && enterSends) {
      event.preventDefault();
      void submitText();
    }
    if (event.key === 'Escape' && (editTarget || replyTarget)) {
      setEditTarget(null);
      setReplyTarget(null);
      setText('');
    }
  };

  const onTextChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    const value = event.target.value;
    setText(value);
    const element = event.target;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 160)}px`;
    if (value.trim() && me?.settings.typingEnabled && conversationId) sendTyping(conversationId);
  };

  const handleFiles = async (fileList: FileList | null, input: HTMLInputElement | null) => {
    const picked = fileList ? Array.from(fileList) : [];
    if (input) input.value = '';
    if (picked.length === 0 || !conversation) return;
    const valid: File[] = [];
    for (const file of picked) {
      if (file.size === 0) {
        toast(`${file.name || 'That file'} is empty.`, 'error');
        continue;
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        toast(`${file.name || 'That file'} is larger than ${formatBytes(MAX_UPLOAD_BYTES)}.`, 'error');
        continue;
      }
      valid.push(file);
    }
    if (valid.length > 0) {
      setStagedFiles((current) => [...current, ...valid].slice(0, 8));
    }
  };

  const sendStagedMedia = async () => {
    if (stagedFiles.length === 0 || !conversation || !keyring || uploading || sending || voiceSending) return;
    const files = [...stagedFiles];
    const caption = stagedCaption.trim();
    setStagedFiles([]);
    setStagedCaption('');
    setUploadProgress(0);
    for (let i = 0; i < files.length; i += 1) {
      const file = files[i];
      setUploading(`${file.name || 'attachment'} (${i + 1}/${files.length})`);
      setUploadProgress(Math.round(((i + 0.2) / files.length) * 100));
      try {
        const { kind, mime } = guessMedia(file);
        const uploaded = await uploadEncryptedMedia(conversation.keyB64, file, conversation.id);
        const fallbackName = kind === 'image' ? 'Photo' : kind === 'video' ? 'Video' : 'File';
        const media: MediaMeta = {
          id: uploaded.id,
          name: (file.name || fallbackName).slice(0, 120),
          mime,
          size: file.size,
          kind,
        };
        await sendPayload({ kind: 'media', text: i === 0 ? caption : '', media }, i === 0 ? replyTarget?.id || null : null);
        setUploadProgress(Math.round(((i + 1) / files.length) * 100));
        if (i === 0) setReplyTarget(null);
      } catch (error) {
        toast(getErrorMessage(error), 'error');
        break;
      }
    }
    setUploading(null);
    setUploadProgress(0);
  };

  const sendSticker = async (sticker: StickerItem) => {
    if (!conversation || !keyring || uploading) return;
    setStickersOpen(false);
    setUploading(sticker.label || 'sticker');
    try {
      const blob = await fetchDecryptedMediaBlob(sticker.mediaId, keyring.profileKey, 'image/png');
      const uploaded = await uploadEncryptedMedia(conversation.keyB64, blob, conversation.id);
      const media: MediaMeta = {
        id: uploaded.id,
        name: sticker.label || 'Sticker',
        mime: 'image/png',
        size: blob.size,
        kind: 'sticker',
      };
      await sendPayload({ kind: 'media', text: '', media }, replyTarget?.id || null);
      setReplyTarget(null);
    } catch (error) {
      toast(getErrorMessage(error), 'error');
    } finally {
      setUploading(null);
    }
  };

  const togglePin = async (messageId: string) => {
    if (!conversation) return;
    const nextPin = conversation.pinnedMessageId === messageId ? null : messageId;
    try {
      await api(`/conversations/${conversation.id}/pin`, { method: 'PUT', body: { messageId: nextPin } });
      queryClient.setQueryData<ConversationView[]>(['conversations'], (current) =>
        current ? current.map((c) => (c.id === conversation.id ? { ...c, pinnedMessageId: nextPin } : c)) : current,
      );
      toast(nextPin ? 'Message pinned.' : 'Message unpinned.', 'success');
    } catch (error) {
      toast(getErrorMessage(error), 'error');
    }
  };

  const forwardToConversation = async (target: ConversationView) => {
    if (!forwardTarget || !forwardTarget.payload || forwarding) return;
    setForwarding(true);
    try {
      let outgoingPayload: ChatPayload = forwardTarget.payload;
      if (forwardTarget.payload.kind === 'media' && conversation) {
        const blob = await fetchDecryptedMediaBlob(
          forwardTarget.payload.media.id,
          conversation.keyB64,
          forwardTarget.payload.media.mime,
        );
        const uploaded = await uploadEncryptedMedia(target.keyB64, blob, target.id);
        outgoingPayload = {
          kind: 'media',
          text: forwardTarget.payload.text,
          media: { ...forwardTarget.payload.media, id: uploaded.id },
        };
      }
      const id = generateId();
      const envelope = encryptJson(target.keyB64, outgoingPayload);
      await api(`/conversations/${target.id}/messages`, {
        method: 'POST',
        body: { id, ciphertext: envelope.ciphertext, nonce: envelope.nonce, forwarded: true },
      });
      toast('Message forwarded.', 'success');
      setForwardTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['conversations'] });
    } catch (error) {
      toast(getErrorMessage(error), 'error');
    } finally {
      setForwarding(false);
    }
  };

  const updateDisappearTimer = async (disappearSeconds: 0 | 86400 | 604800) => {
    if (!conversation) return;
    try {
      await api(`/conversations/${conversation.id}/settings`, { method: 'PUT', body: { disappearSeconds } });
      queryClient.setQueryData<ConversationView[]>(['conversations'], (current) =>
        current ? current.map((c) => (c.id === conversation.id ? { ...c, disappearSeconds } : c)) : current,
      );
      toast(disappearSeconds === 0 ? 'Disappearing messages turned off.' : 'Disappearing timer updated.', 'success');
    } catch (error) {
      toast(getErrorMessage(error), 'error');
    }
  };

  const updateChatPrivacy = async (patch: {
    readReceiptsEnabled?: boolean;
    typingVisible?: boolean;
    wallpaperMediaId?: string | null;
  }) => {
    if (!conversation) return;
    try {
      const res = await api<{
        readReceiptsEnabled: boolean;
        typingVisible: boolean;
        wallpaperMediaId: string | null;
      }>(`/conversations/${conversation.id}/privacy`, { method: 'PUT', body: patch });
      queryClient.setQueryData<ConversationView[]>(['conversations'], (current) =>
        current
          ? current.map((c) =>
              c.id === conversation.id
                ? {
                    ...c,
                    myReadReceiptsEnabled: res.readReceiptsEnabled,
                    myTypingVisible: res.typingVisible,
                    myWallpaperMediaId: res.wallpaperMediaId,
                  }
                : c,
            )
          : current,
      );
    } catch (error) {
      toast(getErrorMessage(error), 'error');
    }
  };

  const onPickWallpaper = async (file: File | undefined) => {
    if (!file || !conversation) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      toast(`Wallpaper is larger than ${formatBytes(MAX_UPLOAD_BYTES)}.`, 'error');
      return;
    }
    setWallpaperBusy(true);
    try {
      const uploaded = await uploadEncryptedMedia(conversation.keyB64, file, conversation.id);
      await updateChatPrivacy({ wallpaperMediaId: uploaded.id });
      toast('Chat wallpaper updated.', 'success');
    } catch (error) {
      toast(getErrorMessage(error), 'error');
    } finally {
      setWallpaperBusy(false);
    }
  };

  const startVoice = async () => {
    if (recording || sending || uploading || voiceSending) return;
    try {
      await startRecording();
    } catch (error) {
      const name = (error as { name?: string })?.name;
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        toast('Microphone permission was blocked. Allow it in your settings to record voice notes.', 'error');
      } else if (name === 'NotFoundError') {
        toast('No microphone was found on this device.', 'error');
      } else {
        toast(getErrorMessage(error), 'error');
      }
    }
  };

  const submitVoice = async () => {
    if (!conversation || !keyring || voiceSending) return;
    setVoiceSending(true);
    try {
      const clip = await stopRecording();
      if (!clip) {
        toast('That voice note could not be recorded. Please try again.', 'error');
        return;
      }
      const uploaded = await uploadEncryptedMedia(conversation.keyB64, clip.blob, conversation.id);
      const media: MediaMeta = {
        id: uploaded.id,
        name: 'Voice note',
        mime: clip.mime || 'audio/webm',
        size: clip.blob.size,
        kind: 'voice',
        duration: clip.duration,
      };
      await sendPayload({ kind: 'media', text: '', media }, replyTarget?.id || null);
      setReplyTarget(null);
    } catch (error) {
      toast(getErrorMessage(error), 'error');
    } finally {
      setVoiceSending(false);
    }
  };

  const toggleReaction = async (messageId: string, emoji: string) => {
    if (!conversation || !user || reactionBusy) return;
    const target = views.find((item) => item.id === messageId);
    const current = target?.reactionsDecrypted.find((reaction) => reaction.userId === user.id)?.emoji || null;
    const removing = current === emoji;
    let nextReaction: RawMessage['reactions'][number] | null = null;
    setReactionBusy(messageId);
    try {
      if (removing) {
        await api(`/messages/${messageId}/reactions`, { method: 'DELETE' });
      } else {
        const envelope = encryptJson(conversation.keyB64, { emoji });
        await api(`/messages/${messageId}/reactions`, {
          method: 'PUT',
          body: { ciphertext: envelope.ciphertext, nonce: envelope.nonce },
        });
        nextReaction = { userId: user.id, ciphertext: envelope.ciphertext, nonce: envelope.nonce };
      }
      queryClient.setQueryData<MessagesCache>(['messages', conversation.id], (cache) => {
        if (!cache) return cache;
        return {
          ...cache,
          messages: cache.messages.map((item) => {
            if (item.id !== messageId) return item;
            const others = item.reactions.filter((reaction) => reaction.userId !== user.id);
            return { ...item, reactions: nextReaction ? [...others, nextReaction] : others };
          }),
        };
      });
    } catch (error) {
      toast(getErrorMessage(error), 'error');
    } finally {
      setReactionBusy(null);
      setPickerFor(null);
    }
  };

  const deleteMessage = async () => {
    if (!conversation || !deleteTarget || deleting) return;
    const messageId = deleteTarget.id;
    setDeleting(true);
    try {
      const view = views.find((item) => item.id === messageId);
      const mediaId = view?.payload?.kind === 'media' ? view.payload.media.id : null;
      if (mediaId) {
        await api(`/media/${mediaId}`, { method: 'DELETE' }).catch(() => undefined);
      }
      await api(`/messages/${messageId}`, { method: 'DELETE' });
      queryClient.setQueryData<MessagesCache>(['messages', conversation.id], (cache) => {
        if (!cache) return cache;
        return {
          ...cache,
          messages: cache.messages.map((item) =>
            item.id === messageId ? { ...item, deleted: true, ciphertext: null, nonce: null, reactions: [] } : item,
          ),
        };
      });
      setDeleteTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['conversations'] });
    } catch (error) {
      toast(getErrorMessage(error), 'error');
    } finally {
      setDeleting(false);
    }
  };

  const planByMessageId = useMemo(() => {
    const map = new Map<string, PlanView>();
    for (const plan of plansQuery.plansQuery.data || []) {
      if (plan.conversationId === conversationId && plan.messageId) map.set(plan.messageId, plan);
    }
    return map;
  }, [plansQuery.plansQuery.data, conversationId]);

  const submitPlanRsvp = async (plan: PlanView, status: RsvpStatus) => {
    if (!conversation || planRsvpBusy || !user) return;
    const next = plan.rsvpMap[user.id] === status ? null : status;
    setPlanRsvpBusy(plan.id);
    try {
      const envelope = encryptJson(conversation.keyB64, { status: next || 'cleared' });
      await api(`/plans/${plan.id}/rsvp`, {
        method: 'PUT',
        body: { ciphertext: envelope.ciphertext, nonce: envelope.nonce },
      });
      await queryClient.invalidateQueries({ queryKey: ['plans'] });
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    } finally {
      setPlanRsvpBusy(null);
    }
  };

  const loadOlder = async () => {
    const pageToken = messagesQuery.data?.nextPageToken;
    if (!pageToken || loadingOlder || !conversationId) return;
    setLoadingOlder(true);
    try {
      const response = await api<{ messages: RawMessage[]; nextPageToken: string | null }>(
        `/conversations/${conversationId}/messages?limit=50&pageToken=${encodeURIComponent(pageToken)}`,
      );
      const existingIds = new Set((messagesQuery.data?.messages || []).map((item) => item.id));
      const older = response.messages.filter((item) => !existingIds.has(item.id));
      if (older.length > 0) skipScrollRef.current = true;
      queryClient.setQueryData<MessagesCache>(['messages', conversationId], (current) => {
        if (!current) return current;
        const ids = new Set(current.messages.map((item) => item.id));
        return {
          ...current,
          messages: [...older.filter((item) => !ids.has(item.id)), ...current.messages],
          nextPageToken: response.nextPageToken,
        };
      });
    } catch (error) {
      toast(getErrorMessage(error), 'error');
    } finally {
      setLoadingOlder(false);
    }
  };

  const other = conversation?.otherMember || null;
  const friendRecord = other ? (friendsQuery.data?.friends || []).find((friend) => friend.id === other.id) || null : null;
  const otherName = other ? directory.displayNameFor(other.id, other.handle) : 'Direct message';
  const otherProfile = other ? directory.profileFor(other.id, other.handle) : null;
  const otherAvatar = other ? directory.avatarFor(other.id, other.handle) : { mediaId: null, keyB64: null };
  const headerTitle = conversation ? conversationDisplayTitle(conversation, directory.displayNameFor) : '';
  const safetyFriend = friendRecord
    ? {
        id: friendRecord.id,
        handle: friendRecord.handle,
        displayName: friendRecord.displayName,
        pubBox: friendRecord.pubBox,
        pubSign: friendRecord.pubSign,
      }
    : null;

  let headerSubtitle = '';
  if (conversation) {
    if (isCrew) {
      headerSubtitle =
        conversation.crewNote || `${conversation.members.length} ${conversation.members.length === 1 ? 'member' : 'members'}`;
    } else {
      const presence = other?.online
        ? t('chat.onlineNow')
        : other?.lastSeenAt
          ? t('chat.lastSeen', { time: formatRelativeTime(other.lastSeenAt, clock) })
          : t('chat.offline');
      const status = otherProfile?.status?.trim();
      headerSubtitle = status ? `${status} · ${presence}` : `${presence} · @${other?.handle || 'unknown'}`;
    }
  }

  const lastOutgoingMessageId = useMemo(() => {
    for (let i = filteredViews.length - 1; i >= 0; i -= 1) {
      const candidate = filteredViews[i];
      if (candidate.senderId === user?.id && !candidate.deleted && !candidate.pending) {
        return candidate.id;
      }
    }
    return null;
  }, [filteredViews, user?.id]);

  const typingVisible = Boolean(
    lastTyping &&
      lastTyping.conversationId === conversationId &&
      lastTyping.userId !== user?.id &&
      clock - lastTyping.at < 4000,
  );
  const typingName = typingVisible && lastTyping ? directory.displayNameFor(lastTyping.userId) : '';
  const composerBusy = sending || Boolean(uploading) || voiceSending;
  const canSend = Boolean(text.trim()) && !composerBusy && !recording;

  if (conversationsLoading) {
    return (
      <div className="thread-page">
        <div className="panel-state" role="status">
          <Icon name="loader" size={20} className="spin" />
          <p>Opening this conversation…</p>
        </div>
      </div>
    );
  }

  if (!conversation) {
    if (conversationsError) {
      return (
        <div className="thread-page">
          <div className="panel-state panel-error" role="alert">
            <p>{getErrorMessage(conversationsErrorValue)}</p>
            <button type="button" className="btn btn-soft" onClick={() => void refetchConversations()}>
              Try again
            </button>
          </div>
        </div>
      );
    }
    return (
      <div className="thread-page">
        <div className="panel-state panel-empty">
          <SpotArt name="empty-chats" width={240} />
          <h3>This conversation isn&apos;t available</h3>
          <p>It may have been removed or encrypted for a different account.</p>
          <Link to="/chats" className="btn btn-primary">
            <Icon name="arrow-left" size={16} /> Back to Chats
          </Link>
        </div>
      </div>
    );
  }

  const renderedMessages: ReactNode[] = [];
  let lastDayKey = '';
  for (const message of filteredViews) {
    const dayKey = new Date(message.createdAt).toDateString();
    if (dayKey !== lastDayKey) {
      lastDayKey = dayKey;
      renderedMessages.push(
        <div className="day-sep" key={`day-${dayKey}`}>
          <span>{formatDayLabel(message.createdAt)}</span>
        </div>,
      );
    }
    const mine = Boolean(user && message.senderId === user.id);
    const authorName = directory.displayNameFor(message.senderId);
    const authorHandle = directory.handleFor(message.senderId);
    const av = directory.avatarFor(message.senderId);
    const repliedMessage = message.replyToId ? viewMap.get(message.replyToId) : undefined;
    const sentMs = new Date(message.createdAt).getTime();
    const readers = mine && !message.deleted && !message.pending
      ? conversation.members
          .filter((member) => member.id !== user?.id && member.lastReadAt)
          .filter((member) => new Date(member.lastReadAt!).getTime() >= sentMs)
          .sort((a, b) => new Date(b.lastReadAt!).getTime() - new Date(a.lastReadAt!).getTime())
      : [];
    const isSeen = readers.length > 0;
    const isDelivered = mine && !message.deleted && !message.pending && !isSeen && Boolean(message.deliveredAt);
    let seenLabel: string | null = null;
    if (mine && message.id === lastOutgoingMessageId && isSeen && readers[0].lastReadAt) {
      seenLabel =
        !isCrew || readers.length === 1
          ? t('chat.seenAt', { time: formatClock(readers[0].lastReadAt) })
          : t('chat.seenBy', { count: readers.length, time: formatClock(readers[0].lastReadAt) });
    }
    renderedMessages.push(
      <MessageItem
        key={message.id}
        message={message}
        repliedMessage={repliedMessage}
        repliedAuthor={repliedMessage ? directory.displayNameFor(repliedMessage.senderId) : undefined}
        myId={user?.id || ''}
        mine={mine}
        isCrew={Boolean(isCrew)}
        authorName={authorName}
        authorSeed={message.senderId || 'hearth'}
        authorHandle={authorHandle}
        avatarMediaId={av.mediaId}
        avatarKeyB64={av.keyB64}
        keyB64={conversation.keyB64}
        isDelivered={isDelivered}
        isSeen={isSeen}
        seenLabel={seenLabel}
        pickerOpen={pickerFor === message.id}
        reactionBusy={reactionBusy === message.id}
        onOpenProfile={openProfile}
        onTogglePicker={() => setPickerFor((current) => (current === message.id ? null : message.id))}
        onClosePicker={() => setPickerFor(null)}
        onPickEmoji={(emoji) => void toggleReaction(message.id, emoji)}
        onOpenImage={(url, name, kind) => setLightbox({ url, name, kind: kind || 'image', messageId: message.id })}
        onReply={() => {
          setEditTarget(null);
          setReplyTarget(message);
          textareaRef.current?.focus();
        }}
        onCopy={() => {
          const content =
            message.payload?.text?.trim() ||
            (message.payload?.kind === 'media' ? message.payload.media.name || '' : '');
          if (!content) return;
          void navigator.clipboard
            ?.writeText(content)
            .then(() => toast('Copied.', 'success'))
            .catch(() => toast('Could not copy message.', 'error'));
        }}
        onForward={() => setForwardTarget(message)}
        onPin={() => void togglePin(message.id)}
        isPinned={conversation.pinnedMessageId === message.id}
        onEdit={() => {
          setReplyTarget(null);
          setEditTarget(message);
          setText(message.payload?.text || '');
          textareaRef.current?.focus();
        }}
        onRequestDelete={() => setDeleteTarget(message)}
        plan={planByMessageId.get(message.id) || null}
        planRsvpBusy={planRsvpBusy !== null}
        onPlanRsvp={(status) => {
          const plan = planByMessageId.get(message.id);
          if (plan) void submitPlanRsvp(plan, status);
        }}
      />,
    );
  }

  return (
    <div className="thread-page">
      <div className="thread-top">
        <Link to="/chats" className="text-link back-link thread-back">
          <Icon name="arrow-left" size={16} /> {t('chat.allChats')}
        </Link>
        <div className="thread-head">
          <div className="thread-identity">
            <Link to="/chats" className="icon-btn icon-btn-sm thread-back-inline" aria-label="Back to chats">
              <Icon name="arrow-left" size={18} />
            </Link>
            {isCrew ? (
              <Avatar name={headerTitle} seed={conversation.id} kind="crew" size="md" />
            ) : (
              <button
                type="button"
                className="profile-trigger"
                onClick={() => other && openProfile({ id: other.id, handle: other.handle })}
                aria-label={`View ${otherName}'s profile`}
              >
                <Avatar
                  name={otherName}
                  seed={other?.handle || conversation.id}
                  size="md"
                  online={other?.online}
                  mediaId={otherAvatar.mediaId}
                  keyB64={otherAvatar.keyB64}
                />
              </button>
            )}
            <div className="thread-head-copy">
              {isCrew ? (
                <h2>{headerTitle}</h2>
              ) : (
                <button
                  type="button"
                  className="profile-text-trigger thread-title-btn"
                  onClick={() => other && openProfile({ id: other.id, handle: other.handle })}
                >
                  <h2>{headerTitle}</h2>
                </button>
              )}
              <p className="thread-sub">{headerSubtitle}</p>
            </div>
          </div>
          <div className="thread-actions">
            {messagesQuery.isFetching ? (
              <span className="icon-btn icon-btn-sm is-spinning" aria-label="Syncing messages" title="Syncing...">
                <Icon name="refresh" size={14} />
              </span>
            ) : null}
            <span className="lock-chip">
              <Icon name="lock" size={13} /> {t('chat.encrypted')}
            </span>
            <button
              type="button"
              className="icon-btn icon-btn-sm"
              onClick={() => {
                setSearchOpen((v) => !v);
                if (searchOpen) setSearchQuery('');
              }}
              aria-label="Search decrypted messages"
              title="Search messages"
            >
              <Icon name="search" size={16} />
            </button>
            <button type="button" className="btn btn-soft btn-sm" onClick={() => setPlanOpen(true)} aria-label="Create plan">
              <Icon name="calendar-plus" size={16} /> <span className="thread-action-label">{t('chat.plan')}</span>
            </button>
            <button type="button" className="icon-btn icon-btn-sm" onClick={() => setSettingsOpen(true)} aria-label="Chat settings" title="Chat settings">
              <Icon name="info" size={16} />
            </button>
            {isCrew ? (
              <button type="button" className="btn btn-soft btn-sm" onClick={() => setCrewOpen(true)} aria-label="Crew info">
                <Icon name="users-round" size={16} /> <span className="thread-action-label">{t('chat.crewInfo')}</span>
              </button>
            ) : safetyFriend ? (
              <button type="button" className="btn btn-soft btn-sm" onClick={() => setSafetyOpen(true)} aria-label="Safety number">
                <Icon name="shield-check" size={16} /> <span className="thread-action-label">{t('chat.safety')}</span>
              </button>
            ) : null}
          </div>
        </div>
        {searchOpen ? (
          <div className="inline-search-bar thread-search-bar">
            <Icon name="search" size={15} />
            <input
              type="search"
              autoFocus
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={t('chat.searchPlaceholder')}
              aria-label="Search messages in this conversation"
            />
            {searchQuery ? (
              <span className="muted-inline">{filteredViews.length} match{filteredViews.length === 1 ? '' : 'es'}</span>
            ) : null}
            <button
              type="button"
              className="icon-btn icon-btn-sm"
              onClick={() => {
                setSearchOpen(false);
                setSearchQuery('');
              }}
              aria-label="Close search"
            >
              <Icon name="x" size={14} />
            </button>
          </div>
        ) : null}
        {conversation.pinnedMessageId && viewMap.get(conversation.pinnedMessageId) ? (
          <div className="pinned-banner" role="status">
            <Icon name="map-pin" size={14} />
            <span className="pinned-copy">
              <strong>Pinned:</strong> {messageSnippet(viewMap.get(conversation.pinnedMessageId))}
            </span>
            <button
              type="button"
              className="icon-btn icon-btn-sm"
              onClick={() => void togglePin(conversation.pinnedMessageId!)}
              aria-label="Unpin message"
            >
              <Icon name="x" size={14} />
            </button>
          </div>
        ) : null}
      </div>

      <div
        className="thread-messages"
        aria-label="Messages"
        style={
          wallpaperMedia.url
            ? {
                backgroundImage: `linear-gradient(rgba(18,14,15,0.48), rgba(18,14,15,0.48)), url(${wallpaperMedia.url})`,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
              }
            : undefined
        }
      >
        {messagesQuery.isLoading && !messagesQuery.data ? (
          <div className="panel-state" role="status">
            <Icon name="loader" size={20} className="spin" />
            <p>Decrypting messages…</p>
          </div>
        ) : messagesQuery.isError && !messagesQuery.data ? (
          <div className="panel-state panel-error" role="alert">
            <p>{getErrorMessage(messagesQuery.error)}</p>
            <button type="button" className="btn btn-soft" onClick={() => void messagesQuery.refetch()}>
              Try again
            </button>
          </div>
        ) : filteredViews.length === 0 ? (
          <div className="thread-empty">
            <SpotArt name="empty-chats" width={230} />
            <h3>
              {searchQuery
                ? 'No matching messages'
                : isCrew
                  ? `Welcome to ${headerTitle}`
                  : `Say hello to ${otherName}`}
            </h3>
            <p>
              {searchQuery
                ? 'Search scans decrypted messages currently loaded on this device.'
                : 'Messages, photos, videos, files, and voice notes are encrypted on your device before they are sent.'}
            </p>
            {!searchQuery ? (
              <button type="button" className="btn btn-soft" onClick={() => setPlanOpen(true)}>
                <Icon name="calendar-plus" size={16} /> Make a Plan instead
              </button>
            ) : null}
          </div>
        ) : (
          <>
            {messagesQuery.data?.nextPageToken && !searchQuery ? (
              <div className="thread-older">
                <button
                  type="button"
                  className="btn btn-soft btn-sm"
                  onClick={() => void loadOlder()}
                  disabled={loadingOlder}
                >
                  {loadingOlder ? <Icon name="loader" size={14} className="spin" /> : null}
                  {loadingOlder ? 'Loading earlier messages…' : 'Load earlier messages'}
                </button>
              </div>
            ) : null}
            <div className="msg-list">{renderedMessages}</div>
            <div ref={endRef} className="thread-end" />
          </>
        )}
      </div>

      <div className="thread-composer-wrap">
        {replyTarget || editTarget ? (
          <div className="composer-context-bar" role="status">
            <Icon name={editTarget ? 'pencil' : 'reply'} size={15} />
            <span>
              <strong>{editTarget ? 'Editing message' : `Replying to ${directory.displayNameFor(replyTarget?.senderId)}`}</strong>
              : {messageSnippet(editTarget || replyTarget || undefined)}
            </span>
            <button
              type="button"
              className="icon-btn icon-btn-sm"
              onClick={() => {
                setEditTarget(null);
                setReplyTarget(null);
                setText('');
              }}
              aria-label="Cancel"
            >
              <Icon name="x" size={14} />
            </button>
          </div>
        ) : null}
        {typingVisible ? (
          <div className="typing-indicator" role="status">
            <span className="typing-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            {typingName} is typing…
          </div>
        ) : null}
        {recording ? (
          <div className="composer recorder-bar" role="status">
            <button
              type="button"
              className="icon-btn"
              onClick={cancelRecording}
              disabled={voiceSending}
              aria-label="Cancel voice recording"
            >
              <Icon name="x" size={18} />
            </button>
            <span className="rec-dot" aria-hidden="true" />
            <span className="rec-label">Recording voice note</span>
            <span className="rec-time">{formatDuration(seconds)}</span>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void submitVoice()}
              disabled={voiceSending || seconds < 1}
            >
              <Icon name={voiceSending ? 'loader' : 'send'} size={15} className={voiceSending ? 'spin' : ''} />
              {voiceSending ? 'Sending…' : 'Send'}
            </button>
          </div>
        ) : (
          <form className="composer" onSubmit={handleSubmit}>
            <div className="composer-side">
              <button
                type="button"
                className="icon-btn"
                onClick={() => setStickersOpen((v) => !v)}
                disabled={composerBusy || Boolean(editTarget)}
                aria-label="Open stickers"
                title="Stickers"
              >
                <Icon name="smile-plus" size={19} />
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => mediaInputRef.current?.click()}
                disabled={composerBusy || Boolean(editTarget)}
                aria-label="Attach photos or videos"
                title="Photo or video"
              >
                <Icon name="image-plus" size={19} />
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => fileInputRef.current?.click()}
                disabled={composerBusy || Boolean(editTarget)}
                aria-label="Attach a file"
                title="File"
              >
                <Icon name="paperclip" size={19} />
              </button>
              <input
                ref={mediaInputRef}
                className="sr-only"
                type="file"
                accept="image/*,video/*"
                multiple
                tabIndex={-1}
                onChange={(event) => {
                  const input = event.currentTarget;
                  void handleFiles(event.target.files, input);
                }}
              />
              <input
                ref={fileInputRef}
                className="sr-only"
                type="file"
                multiple
                tabIndex={-1}
                onChange={(event) => {
                  const input = event.currentTarget;
                  void handleFiles(event.target.files, input);
                }}
              />
            </div>
            <label className="sr-only" htmlFor="message-input">
              Message
            </label>
            <textarea
              id="message-input"
              ref={textareaRef}
              className="composer-input"
              rows={1}
              placeholder={
                editTarget ? 'Edit your message…' : isCrew ? `Message ${headerTitle}…` : `Message ${otherName}…`
              }
              value={text}
              onChange={onTextChange}
              onPaste={(event) => {
                const files = event.clipboardData?.files;
                if (files && files.length > 0 && !editTarget) {
                  event.preventDefault();
                  void handleFiles(files, null);
                }
              }}
              onKeyDown={onComposerKeyDown}
              maxLength={4000}
              disabled={voiceSending}
              enterKeyHint={enterSends ? 'send' : 'enter'}
            />
            <button
              type="button"
              className="icon-btn composer-mic"
              onClick={() => void startVoice()}
              disabled={composerBusy || Boolean(editTarget)}
              aria-label="Record a voice note"
              title="Voice note"
            >
              <Icon name="mic" size={19} />
            </button>
            <button
              type="submit"
              className="btn btn-primary composer-send"
              disabled={!canSend}
              aria-label={editTarget ? 'Save edited message' : 'Send message'}
            >
              <Icon name={sending ? 'loader' : editTarget ? 'check' : 'send'} size={17} className={sending ? 'spin' : ''} />
            </button>
          </form>
        )}
        {stickersOpen ? (
          <div className="sticker-tray" role="dialog" aria-label="Stickers">
            <div className="sticker-tray-head">
              <strong>Stickers</strong>
              <button
                type="button"
                className="btn btn-soft btn-sm"
                onClick={() => {
                  setStickersOpen(false);
                  setStickerStudioOpen(true);
                }}
              >
                <Icon name="plus" size={14} /> Create sticker
              </button>
            </div>
            <div className="sticker-tray-grid">
              {(stickersQuery.data?.stickers || []).length === 0 ? (
                <p className="muted-copy">No stickers yet. Create one from any photo.</p>
              ) : (
                (stickersQuery.data?.stickers || []).map((st) => (
                  <StickerThumb
                    key={st.id}
                    sticker={st}
                    keyB64={keyring?.profileKey || ''}
                    onSelect={() => void sendSticker(st)}
                    onDelete={async () => {
                      await api(`/stickers/${st.id}`, { method: 'DELETE' });
                      void queryClient.invalidateQueries({ queryKey: ['stickers'] });
                    }}
                  />
                ))
              )}
            </div>
          </div>
        ) : null}
        {stagedFiles.length > 0 ? (
          <div className="media-stage-bar">
            <div className="media-stage-list">
              {stagedFiles.map((file, idx) => (
                <span key={`${file.name}-${idx}`} className="media-stage-chip">
                  <StagedThumb file={file} />
                  <span className="media-stage-name">{file.name || 'File'}</span>
                  <button
                    type="button"
                    aria-label="Remove"
                    onClick={() => setStagedFiles((cur) => cur.filter((_, i) => i !== idx))}
                  >
                    <Icon name="x" size={12} />
                  </button>
                </span>
              ))}
            </div>
            <div className="media-stage-actions">
              <input
                type="text"
                className="input"
                placeholder="Add caption (optional)"
                value={stagedCaption}
                onChange={(e) => setStagedCaption(e.target.value)}
              />
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void sendStagedMedia()} disabled={composerBusy}>
                <Icon name="send" size={14} /> Send {stagedFiles.length}
              </button>
            </div>
          </div>
        ) : null}
        {uploading ? (
          <div className="composer-status-wrap" role="status">
            <p className="composer-status">
              <Icon name="loader" size={13} className="spin" /> Encrypting and uploading {uploading}...
            </p>
            <div className="upload-progress-track">
              <div className="upload-progress-fill" style={{ width: `${Math.max(10, uploadProgress)}%` }} />
            </div>
          </div>
        ) : null}
      </div>

      <PlanDialog open={planOpen} onClose={() => setPlanOpen(false)} conversation={conversation} />
      {isCrew ? (
        <CrewInfoDialog
          open={crewOpen}
          onClose={() => setCrewOpen(false)}
          conversation={conversation}
          onLeft={() => navigate('/chats')}
        />
      ) : (
        <SafetyNumberDialog open={safetyOpen} friend={safetyFriend} onClose={() => setSafetyOpen(false)} />
      )}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete this message?"
        message={<p>It will be replaced with &ldquo;This message was deleted&rdquo; for everyone in the chat.</p>}
        confirmLabel="Delete message"
        busy={deleting}
        onConfirm={() => void deleteMessage()}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      />
      <Modal open={settingsOpen} onClose={() => setSettingsOpen(false)} title="Chat settings" size="sm">
        <div className="chat-settings-body">
          <div className="chat-setting-block">
            <label className="field-label">Disappearing messages</label>
            <div className="chip-row">
              {([
                [0, 'Off'],
                [86400, '24 hours'],
                [604800, '7 days'],
              ] as const).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className={`chip-btn ${(conversation.disappearSeconds || 0) === val ? 'is-active' : ''}`}
                  onClick={() => void updateDisappearTimer(val)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <label className="sticker-toggle">
            <input
              type="checkbox"
              checked={conversation.myReadReceiptsEnabled !== false}
              onChange={(e) => void updateChatPrivacy({ readReceiptsEnabled: e.target.checked })}
            />
            Send read receipts in this chat
          </label>
          <label className="sticker-toggle">
            <input
              type="checkbox"
              checked={conversation.myTypingVisible !== false}
              onChange={(e) => void updateChatPrivacy({ typingVisible: e.target.checked })}
            />
            Show typing indicator in this chat
          </label>
          <div className="chat-setting-block">
            <label className="field-label">Custom wallpaper (only visible to you)</label>
            <div className="chip-row">
              <button
                type="button"
                className="btn btn-soft btn-sm"
                disabled={wallpaperBusy}
                onClick={() => wallpaperInputRef.current?.click()}
              >
                <Icon name="image-plus" size={14} /> {wallpaperBusy ? 'Uploading...' : 'Choose image'}
              </button>
              {conversation.myWallpaperMediaId ? (
                <button
                  type="button"
                  className="btn btn-soft btn-sm"
                  onClick={() => void updateChatPrivacy({ wallpaperMediaId: null })}
                >
                  Clear wallpaper
                </button>
              ) : null}
            </div>
            <input
              ref={wallpaperInputRef}
              className="sr-only"
              type="file"
              accept="image/*"
              onChange={(e) => {
                void onPickWallpaper(e.currentTarget.files?.[0]);
                e.currentTarget.value = '';
              }}
            />
          </div>
        </div>
      </Modal>
      <Modal open={Boolean(forwardTarget)} onClose={() => setForwardTarget(null)} title="Forward message" size="sm">
        <div className="forward-list">
          {(allConversationsQuery.data || [])
            .filter((item) => item.id !== conversation.id)
            .map((target) => (
              <button
                key={target.id}
                type="button"
                className="forward-row"
                disabled={forwarding}
                onClick={() => void forwardToConversation(target)}
              >
                <span>{conversationDisplayTitle(target, directory.displayNameFor)}</span>
                <Icon name="send" size={14} />
              </button>
            ))}
        </div>
      </Modal>
      <StickerStudioModal
        open={stickerStudioOpen}
        onClose={() => setStickerStudioOpen(false)}
        onCreated={() => void queryClient.invalidateQueries({ queryKey: ['stickers'] })}
      />
      <Modal open={Boolean(lightbox)} onClose={() => setLightbox(null)} title={lightbox?.name || 'Media'} size="lg">
        {lightbox ? (
          <div className="lightbox-stage">
            {lightbox.kind === 'video' ? (
              <video className="lightbox-video" src={lightbox.url} controls autoPlay playsInline />
            ) : (
              <img className="lightbox-image" src={lightbox.url} alt={lightbox.name || 'Shared photo'} />
            )}
            <div className="lightbox-actions">
              <a className="btn btn-soft btn-sm" href={lightbox.url} download={lightbox.name || 'media'}>
                <Icon name="download" size={14} /> Save
              </a>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

function StickerThumb({
  sticker,
  keyB64,
  onSelect,
  onDelete,
}: {
  sticker: StickerItem;
  keyB64: string;
  onSelect: () => void;
  onDelete: () => Promise<void>;
}) {
  const { url } = useDecryptedMedia(sticker.mediaId, keyB64, 'image/png');
  return (
    <div className="sticker-thumb-wrap">
      <button type="button" className="sticker-thumb-btn" onClick={onSelect} title={sticker.label}>
        {url ? <img src={url} alt={sticker.label} className="sticker-thumb-img" /> : <Icon name="loader" size={14} className="spin" />}
      </button>
      <button type="button" className="sticker-thumb-del" onClick={() => void onDelete()} aria-label="Delete sticker">
        <Icon name="x" size={10} />
      </button>
    </div>
  );
}
