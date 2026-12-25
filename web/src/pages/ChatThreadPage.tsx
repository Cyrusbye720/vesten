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
import { useAuth } from '../context/AuthContext';
import { useProfileModal } from '../context/ProfileModalContext';
import { useRealtime } from '../context/RealtimeContext';
import { useToast } from '../context/ToastContext';
import { useCurrentConversation, useDirectory, useFriendsData } from '../hooks/queries';
import { uploadEncryptedMedia } from '../hooks/useMedia';
import { useVoiceRecorder } from '../hooks/useVoiceRecorder';
import { api, getErrorMessage } from '../lib/api';
import { conversationDisplayTitle, MAX_UPLOAD_BYTES } from '../lib/chat';
import { loadCachedMessages, saveCachedMessages } from '../lib/chatCache';
import { encryptJson, generateId, safeDecryptJson } from '../lib/crypto';
import { isMobileUserAgent } from '../lib/device';
import { formatBytes, formatClock, formatDayLabel, formatDuration, formatRelativeTime } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { dequeueMessage, enqueueMessage, listQueuedMessages } from '../lib/outbox';
import type { ChatPayload, ConversationView, MediaMeta, MessageView, RawMessage } from '../types';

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
  seenLabel?: string | null;
  pickerOpen: boolean;
  reactionBusy: boolean;
  onOpenProfile: (target: { id?: string | null; handle?: string | null }) => void;
  onTogglePicker: () => void;
  onClosePicker: () => void;
  onPickEmoji: (emoji: string) => void;
  onOpenImage: (url: string, name: string) => void;
  onReply: () => void;
  onEdit: () => void;
  onRequestDelete: () => void;
};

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
  seenLabel,
  pickerOpen,
  reactionBusy,
  onOpenProfile,
  onTogglePicker,
  onClosePicker,
  onPickEmoji,
  onOpenImage,
  onReply,
  onEdit,
  onRequestDelete,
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
          {message.pending ? <span className="msg-edited">queued offline</span> : null}
          {canReact ? (
            <div className="msg-tools">
              <button type="button" className="msg-tool" onClick={onReply} aria-label="Reply to this message">
                <Icon name="reply" size={14} />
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
          <span className="msg-seen">
            <Icon name="check-check" size={12} /> {seenLabel}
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
  const [replyTarget, setReplyTarget] = useState<MessageView | null>(null);
  const [editTarget, setEditTarget] = useState<MessageView | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MessageView | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [lightbox, setLightbox] = useState<{ url: string; name: string } | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const [crewOpen, setCrewOpen] = useState(false);
  const [safetyOpen, setSafetyOpen] = useState(false);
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
    if (uploading || sending || voiceSending || recording || !keyring) return;
    for (const file of picked) {
      if (file.size === 0) {
        toast(`${file.name || 'That file'} is empty.`, 'error');
        continue;
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        toast(`${file.name || 'That file'} is larger than ${formatBytes(MAX_UPLOAD_BYTES)}.`, 'error');
        continue;
      }
      setUploading(file.name || 'attachment');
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
        await sendPayload({ kind: 'media', text: '', media }, replyTarget?.id || null);
        setReplyTarget(null);
      } catch (error) {
        toast(getErrorMessage(error), 'error');
        break;
      }
    }
    setUploading(null);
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
    let seenLabel: string | null = null;
    if (mine && message.id === lastOutgoingMessageId && !message.deleted && !message.pending) {
      const sentMs = new Date(message.createdAt).getTime();
      const readers = conversation.members
        .filter((member) => member.id !== user?.id && member.lastReadAt)
        .filter((member) => new Date(member.lastReadAt!).getTime() >= sentMs)
        .sort((a, b) => new Date(b.lastReadAt!).getTime() - new Date(a.lastReadAt!).getTime());
      if (readers.length > 0 && readers[0].lastReadAt) {
        seenLabel =
          !isCrew || readers.length === 1
            ? t('chat.seenAt', { time: formatClock(readers[0].lastReadAt) })
            : t('chat.seenBy', { count: readers.length, time: formatClock(readers[0].lastReadAt) });
      }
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
        seenLabel={seenLabel}
        pickerOpen={pickerFor === message.id}
        reactionBusy={reactionBusy === message.id}
        onOpenProfile={openProfile}
        onTogglePicker={() => setPickerFor((current) => (current === message.id ? null : message.id))}
        onClosePicker={() => setPickerFor(null)}
        onPickEmoji={(emoji) => void toggleReaction(message.id, emoji)}
        onOpenImage={(url, name) => setLightbox({ url, name })}
        onReply={() => {
          setEditTarget(null);
          setReplyTarget(message);
          textareaRef.current?.focus();
        }}
        onEdit={() => {
          setReplyTarget(null);
          setEditTarget(message);
          setText(message.payload?.text || '');
          textareaRef.current?.focus();
        }}
        onRequestDelete={() => setDeleteTarget(message)}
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
      </div>

      <div className="thread-messages" aria-label="Messages">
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
        {uploading ? (
          <p className="composer-status" role="status">
            <Icon name="loader" size={13} className="spin" /> Encrypting and uploading {uploading}…
          </p>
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
      <Modal open={Boolean(lightbox)} onClose={() => setLightbox(null)} title={lightbox?.name || 'Photo'} size="lg">
        {lightbox ? <img className="lightbox-image" src={lightbox.url} alt={lightbox.name || 'Shared photo'} /> : null}
      </Modal>
    </div>
  );
}
