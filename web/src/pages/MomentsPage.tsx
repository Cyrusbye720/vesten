import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Avatar } from '../components/Avatar';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EmberCaptureModal, type EmberTtlHours } from '../components/EmberCaptureModal';
import { EmberViewerModal } from '../components/EmberViewerModal';
import { Icon, SpotArt } from '../components/GimpArt';
import { LinkifiedText } from '../components/LinkifiedText';
import { MomentMediaView } from '../components/MediaView';
import { Modal } from '../components/Modal';
import { useAuth } from '../context/AuthContext';
import { useProfileModal } from '../context/ProfileModalContext';
import { useToast } from '../context/ToastContext';
import { useConversations, useDirectory, useFriendsData, useMeProfile, useMoments } from '../hooks/queries';
import { uploadEncryptedMedia } from '../hooks/useMedia';
import { api, getErrorMessage } from '../lib/api';
import { MAX_UPLOAD_BYTES } from '../lib/chat';
import { createConversationKey, encryptJson, generateId, wrapKeyFor } from '../lib/crypto';
import { formatBytes, formatCountdown, formatRelativeTime, greetingForNow } from '../lib/format';
import { useI18n } from '../lib/i18n';
import type { MomentAttachment, MomentAudience, MomentContent, MomentView } from '../types';

type Filter = 'moment' | 'archived';
type TtlHours = 1 | 6 | 24 | 72;

const TTL_OPTIONS: { value: TtlHours; label: string }[] = [
  { value: 1, label: '1 hour' },
  { value: 6, label: '6 hours' },
  { value: 24, label: '24 hours' },
  { value: 72, label: '3 days' },
];

const MAX_ATTACHMENTS = 4;

function attachmentKind(mime: string): 'image' | 'video' | 'file' {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  return 'file';
}

function audienceLabel(audience: MomentAudience): string {
  if (audience === 'inner') return 'Inner Circle';
  if (audience === 'crew') return 'Crew';
  if (audience === 'selected') return 'Selected friends';
  if (audience === 'only_me') return 'Only me';
  return 'Friends';
}

function MomentCard({ post, now }: { post: MomentView; now: number }) {
  const { user, keyring } = useAuth();
  const { openProfile } = useProfileModal();
  const { t } = useI18n();
  const { toast } = useToast();
  const directory = useDirectory();
  const queryClient = useQueryClient();
  const [commentText, setCommentText] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);
  const [warmBusy, setWarmBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [commentToDelete, setCommentToDelete] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editText, setEditText] = useState(post.text);
  const [editBusy, setEditBusy] = useState(false);

  const authorName = directory.displayNameFor(post.authorId, post.authorHandle);
  const authorAvatar = directory.avatarFor(post.authorId, post.authorHandle);
  const expired = post.expiresAt ? new Date(post.expiresAt).getTime() <= now : false;

  const invalidateFeed = () => queryClient.invalidateQueries({ queryKey: ['moments'] });

  const toggleWarm = async () => {
    if (!post.postKeyB64 || warmBusy) return;
    setWarmBusy(true);
    try {
      if (post.warmedByMe) {
        await api(`/moments/${post.id}/warm`, { method: 'DELETE' });
      } else {
        const envelope = encryptJson(post.postKeyB64, { emoji: '♥' });
        await api(`/moments/${post.id}/warm`, {
          method: 'PUT',
          body: { ciphertext: envelope.ciphertext, nonce: envelope.nonce },
        });
      }
      await invalidateFeed();
    } catch (error) {
      toast(getErrorMessage(error), 'error');
    } finally {
      setWarmBusy(false);
    }
  };

  const submitComment = async (event: FormEvent) => {
    event.preventDefault();
    const text = commentText.trim();
    if (!text || !post.postKeyB64 || commentBusy) return;
    setCommentBusy(true);
    try {
      const envelope = encryptJson(post.postKeyB64, { text: text.slice(0, 1000) });
      await api(`/moments/${post.id}/comments`, {
        method: 'POST',
        body: { id: generateId(), ciphertext: envelope.ciphertext, nonce: envelope.nonce },
      });
      setCommentText('');
      await invalidateFeed();
    } catch (error) {
      toast(getErrorMessage(error), 'error');
    } finally {
      setCommentBusy(false);
    }
  };

  const removeComment = async (commentId: string) => {
    setCommentToDelete(null);
    try {
      await api(`/moments/${post.id}/comments/${commentId}`, { method: 'DELETE' });
      await invalidateFeed();
    } catch (error) {
      toast(getErrorMessage(error), 'error');
    }
  };

  const saveEdit = async (event: FormEvent) => {
    event.preventDefault();
    if (!post.postKeyB64 || editBusy) return;
    setEditBusy(true);
    try {
      const next: MomentContent = {
        text: editText.trim().slice(0, 2000),
        attachments: post.attachments,
        audience: post.audience || 'friends',
        crewId: post.crewId || undefined,
      };
      const envelope = encryptJson(post.postKeyB64, next);
      await api(`/moments/${post.id}`, {
        method: 'PUT',
        body: { ciphertext: envelope.ciphertext, nonce: envelope.nonce },
      });
      setEditOpen(false);
      toast('Post updated.', 'success');
      await invalidateFeed();
    } catch (error) {
      toast(getErrorMessage(error), 'error');
    } finally {
      setEditBusy(false);
    }
  };

  const toggleArchive = async () => {
    try {
      const nextArchived = !post.archivedAt;
      await api(`/moments/${post.id}/archive`, { method: 'PUT', body: { archived: nextArchived } });
      toast(nextArchived ? 'Moved to your archive.' : 'Restored to the feed.', 'success');
      await invalidateFeed();
    } catch (error) {
      toast(getErrorMessage(error), 'error');
    }
  };

  const deletePost = async () => {
    setDeleting(true);
    try {
      await api(`/moments/${post.id}`, { method: 'DELETE' });
      setConfirmDelete(false);
      toast(post.kind === 'ember' ? 'Ember put out.' : 'Moment deleted.', 'success');
      await invalidateFeed();
    } catch (error) {
      toast(getErrorMessage(error), 'error');
    } finally {
      setDeleting(false);
    }
  };

  const canSeeWarms = post.mine;

  return (
    <article
      className={`post-card post-${post.kind} ${expired ? 'is-expired' : ''}`}
      aria-label={`${post.kind === 'ember' ? 'Ember' : 'Moment'} from ${authorName}`}
    >
      <header className="post-head">
        <button
          type="button"
          className="profile-trigger"
          onClick={() => openProfile({ id: post.authorId, handle: post.authorHandle })}
          aria-label={`View ${authorName}'s profile`}
        >
          <Avatar
            name={authorName}
            seed={post.authorHandle}
            size="md"
            mediaId={authorAvatar.mediaId || post.authorAvatarMediaId || null}
            keyB64={authorAvatar.keyB64}
          />
        </button>
        <div className="post-byline">
          <div className="post-name-row">
            <button
              type="button"
              className="profile-text-trigger post-author"
              onClick={() => openProfile({ id: post.authorId, handle: post.authorHandle })}
            >
              {authorName}
            </button>
            {post.mine ? <span className="post-you">You</span> : null}
            <button
              type="button"
              className="profile-text-trigger post-handle"
              onClick={() => openProfile({ id: post.authorId, handle: post.authorHandle })}
            >
              @{post.authorHandle}
            </button>
          </div>
          <div className="post-meta">
            <time dateTime={post.createdAt}>{formatRelativeTime(post.createdAt, now)}</time>
            {post.editedAt ? (
              <>
                <span className="dot-sep" aria-hidden="true">·</span>
                <span>edited</span>
              </>
            ) : null}
            <span className="dot-sep" aria-hidden="true">·</span>
            <span className={`post-kind post-kind-${post.kind}`}>
              <Icon name={post.kind === 'ember' ? 'flame' : 'square-pen'} size={13} />
              {post.kind === 'ember' ? 'Ember' : 'Moment'}
            </span>
            {post.mine && post.audience ? (
              <>
                <span className="dot-sep" aria-hidden="true">·</span>
                <span className="post-audience">{audienceLabel(post.audience)}</span>
              </>
            ) : null}
          </div>
        </div>
        {post.mine ? (
          <div className="post-owner-actions">
            <button
              type="button"
              className="icon-btn icon-btn-sm"
              onClick={() => {
                setEditText(post.text);
                setEditOpen(true);
              }}
              aria-label="Edit post"
            >
              <Icon name="pencil" size={16} />
            </button>
            <button
              type="button"
              className="icon-btn icon-btn-sm"
              onClick={() => void toggleArchive()}
              aria-label={post.archivedAt ? 'Unarchive post' : 'Archive post'}
            >
              <Icon name="archive" size={16} />
            </button>
            <button
              type="button"
              className="icon-btn icon-btn-sm post-delete"
              onClick={() => setConfirmDelete(true)}
              aria-label={post.kind === 'ember' ? 'Delete this Ember' : 'Delete this Moment'}
            >
              <Icon name="trash" size={16} />
            </button>
          </div>
        ) : null}
      </header>

      {post.text ? (
        <p className="post-text">
          <LinkifiedText text={post.text} />
        </p>
      ) : null}

      {post.attachments.length > 0 && post.postKeyB64 ? (
        <div className={`post-media-grid post-media-${Math.min(post.attachments.length, 4)}`}>
          {post.attachments.map((attachment) => (
            <MomentMediaView key={attachment.id} attachment={attachment} keyB64={post.postKeyB64!} />
          ))}
        </div>
      ) : null}

      {post.kind === 'ember' && post.expiresAt ? (
        <div className={`ember-timer ${expired ? 'is-expired' : ''}`}>
          <Icon name="flame" size={14} />
          <span>{expired ? 'This Ember has faded.' : `Glowing for ${formatCountdown(post.expiresAt, now)}`}</span>
          <span className="ember-bar" aria-hidden="true">
            <span
              style={{
                width: `${Math.max(
                  0,
                  Math.min(
                    100,
                    ((new Date(post.expiresAt).getTime() - now) /
                      Math.max(1, new Date(post.expiresAt).getTime() - new Date(post.createdAt).getTime())) *
                      100,
                  ),
                )}%`,
              }}
            />
          </span>
        </div>
      ) : null}

      <div className="post-actions">
        <button
          type="button"
          className={`post-action post-warm ${post.warmedByMe ? 'is-warmed' : ''}`}
          onClick={() => void toggleWarm()}
          disabled={warmBusy}
          aria-pressed={post.warmedByMe}
        >
          <Icon
            name={warmBusy ? 'loader' : post.warmedByMe ? 'heart-filled' : 'heart'}
            size={16}
            className={warmBusy ? 'spin' : ''}
          />
          {post.warmedByMe ? t('home.warmed') : t('home.warm')}
        </button>
        <span className="post-action post-comment-count">
          <Icon name="message-circle" size={16} />
          {post.comments.length === 0
            ? 'No replies yet'
            : `${post.comments.length} ${post.comments.length === 1 ? 'reply' : 'replies'}`}
        </span>
      </div>

      {canSeeWarms ? (
        <div className="post-warms">
          <span className="post-warms-icon" aria-hidden="true">
            <Icon name="heart-filled" size={14} />
          </span>
          {post.warms.length === 0 ? (
            <span className="post-warms-empty">Only you can see who warms this. No warms yet.</span>
          ) : (
            <ul className="warm-list" aria-label="People who warmed this post">
              {post.warms.map((warm) => (
                <li key={warm.userId}>
                  <button
                    type="button"
                    className="warm-pill profile-text-trigger"
                    onClick={() => openProfile({ id: warm.userId, handle: warm.handle })}
                  >
                    <Icon name="heart-filled" size={11} />
                    {directory.displayNameFor(warm.userId, warm.handle)}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {post.comments.length > 0 || post.postKeyB64 ? (
        <div className="post-comments">
          {post.comments.length > 0 ? (
            <ul className="comment-list">
              {post.comments.map((comment) => {
                const canRemove = comment.authorId === user?.id || post.mine;
                const cAv = directory.avatarFor(comment.authorId, comment.authorHandle);
                return (
                  <li key={comment.id} className="comment-item">
                    <button
                      type="button"
                      className="profile-trigger"
                      onClick={() => openProfile({ id: comment.authorId, handle: comment.authorHandle })}
                      aria-label={`View ${directory.displayNameFor(comment.authorId, comment.authorHandle)}'s profile`}
                    >
                      <Avatar
                        name={directory.displayNameFor(comment.authorId, comment.authorHandle)}
                        seed={comment.authorHandle}
                        size="xs"
                        mediaId={cAv.mediaId}
                        keyB64={cAv.keyB64}
                      />
                    </button>
                    <div className="comment-bubble">
                      <div className="comment-meta">
                        <button
                          type="button"
                          className="profile-text-trigger"
                          onClick={() => openProfile({ id: comment.authorId, handle: comment.authorHandle })}
                        >
                          <strong>{directory.displayNameFor(comment.authorId, comment.authorHandle)}</strong>
                        </button>
                        <time dateTime={comment.createdAt}>{formatRelativeTime(comment.createdAt, now)}</time>
                      </div>
                      <p className="comment-text">
                        <LinkifiedText text={comment.text} />
                      </p>
                    </div>
                    {canRemove ? (
                      <button
                        type="button"
                        className="icon-btn icon-btn-sm comment-delete"
                        onClick={() => setCommentToDelete(comment.id)}
                        aria-label="Remove comment"
                      >
                        <Icon name="x" size={14} />
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : null}

          {post.postKeyB64 && !expired && keyring ? (
            <form className="comment-form" onSubmit={submitComment}>
              <label className="sr-only" htmlFor={`comment-${post.id}`}>
                Write a reply
              </label>
              <input
                id={`comment-${post.id}`}
                type="text"
                className="comment-input"
                placeholder={post.kind === 'ember' ? 'Reply while it still glows…' : 'Write a reply…'}
                value={commentText}
                onChange={(event) => setCommentText(event.target.value)}
                maxLength={1000}
                disabled={commentBusy}
                autoComplete="off"
              />
              <button
                type="submit"
                className="btn btn-soft btn-sm"
                disabled={commentBusy || !commentText.trim()}
                aria-label="Send reply"
              >
                <Icon name={commentBusy ? 'loader' : 'send'} size={15} className={commentBusy ? 'spin' : ''} />
                Reply
              </button>
            </form>
          ) : null}
        </div>
      ) : null}

      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Edit post"
        size="sm"
        dismissible={!editBusy}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setEditOpen(false)} disabled={editBusy}>
              Cancel
            </button>
            <button type="submit" form={`edit-post-${post.id}`} className="btn btn-primary" disabled={editBusy}>
              <Icon name={editBusy ? 'loader' : 'save'} size={15} className={editBusy ? 'spin' : ''} />
              Save
            </button>
          </>
        }
      >
        <form id={`edit-post-${post.id}`} className="form-stack" onSubmit={saveEdit}>
          <textarea
            rows={4}
            value={editText}
            onChange={(event) => setEditText(event.target.value)}
            maxLength={2000}
            disabled={editBusy}
            autoFocus
          />
        </form>
      </Modal>

      <ConfirmDialog
        open={confirmDelete}
        title={post.kind === 'ember' ? 'Put out this Ember?' : 'Delete this Moment?'}
        message={
          <p>
            {post.kind === 'ember'
              ? 'It will fade from your friends’ feeds right away.'
              : 'It will be removed from your friends’ feeds right away.'}{' '}
            This can&apos;t be undone.
          </p>
        }
        confirmLabel={post.kind === 'ember' ? 'Put out Ember' : 'Delete Moment'}
        busy={deleting}
        onConfirm={() => void deletePost()}
        onClose={() => setConfirmDelete(false)}
      />
      <ConfirmDialog
        open={Boolean(commentToDelete)}
        title="Remove this reply?"
        message={<p>The reply will be removed for everyone.</p>}
        confirmLabel="Remove reply"
        onConfirm={() => {
          if (commentToDelete) void removeComment(commentToDelete);
        }}
        onClose={() => setCommentToDelete(null)}
      />
    </article>
  );
}

export function MomentsPage() {
  const { user, keyring } = useAuth();
  const { openProfile } = useProfileModal();
  const { t } = useI18n();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const profile = useMeProfile();
  const directory = useDirectory();
  const friendsQuery = useFriendsData();
  const conversationsQuery = useConversations();
  const friends = friendsQuery.data?.friends || [];
  const crews = useMemo(
    () => (conversationsQuery.data || []).filter((conv) => conv.type === 'crew'),
    [conversationsQuery.data],
  );

  const [filter, setFilter] = useState<Filter>('moment');
  const [text, setText] = useState('');
  const [audience, setAudience] = useState<MomentAudience>('friends');
  const [selectedCrewId, setSelectedCrewId] = useState('');
  const [selectedFriendIds, setSelectedFriendIds] = useState<Set<string>>(new Set());
  const [files, setFiles] = useState<File[]>([]);
  const [posting, setPosting] = useState(false);
  const [emberModalOpen, setEmberModalOpen] = useState(false);
  const [viewingEmberId, setViewingEmberId] = useState<string | null>(null);
  const [emberBusy, setEmberBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const momentsQuery = useMoments('moment', filter === 'archived');
  const embersQuery = useMoments('ember', false);
  const posts = useMemo(
    () => (momentsQuery.data || []).filter((post) => post.kind === 'moment'),
    [momentsQuery.data],
  );
  const activeEmbers = useMemo(
    () => (embersQuery.data || []).filter((post) => post.kind === 'ember' && (!post.expiresAt || new Date(post.expiresAt).getTime() > now)),
    [embersQuery.data, now],
  );

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!momentsQuery.data) return;
    const hasExpired = momentsQuery.data.some(
      (post) => post.expiresAt && new Date(post.expiresAt).getTime() <= now,
    );
    if (hasExpired) void queryClient.invalidateQueries({ queryKey: ['moments'] });
  }, [now, momentsQuery.data, queryClient]);

  const innerCount = friends.filter((friend) => friend.innerCircle).length;

  const toggleFriendSelect = (friendId: string) => {
    setSelectedFriendIds((current) => {
      const next = new Set(current);
      if (next.has(friendId)) next.delete(friendId);
      else next.add(friendId);
      return next;
    });
  };

  const addFiles = (incoming: FileList | null) => {
    if (!incoming || incoming.length === 0) return;
    setFormError(null);
    const next = [...files];
    for (const file of Array.from(incoming)) {
      if (next.length >= MAX_ATTACHMENTS) {
        toast(`You can attach up to ${MAX_ATTACHMENTS} items to a post.`, 'error');
        break;
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        toast(`${file.name || 'That file'} is larger than ${formatBytes(MAX_UPLOAD_BYTES)}.`, 'error');
        continue;
      }
      if (file.size === 0) {
        toast(`${file.name || 'That file'} is empty.`, 'error');
        continue;
      }
      next.push(file);
    }
    setFiles(next);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const removeFile = (index: number) => {
    setFiles((current) => current.filter((_, itemIndex) => itemIndex !== index));
  };

  const submitPost = async (event: FormEvent) => {
    event.preventDefault();
    if (posting || !keyring || !user) return;
    const trimmed = text.trim();
    if (!trimmed && files.length === 0) {
      setFormError('Write something or attach a photo, video, or file first.');
      return;
    }
    if (audience === 'crew' && !selectedCrewId) {
      setFormError('Pick a Crew to share this with.');
      return;
    }
    if (audience === 'selected' && selectedFriendIds.size === 0) {
      setFormError('Select at least one friend.');
      return;
    }
    setPosting(true);
    setFormError(null);
    try {
      const postKey = createConversationKey();
      const attachments: MomentAttachment[] = [];
      for (const file of files) {
        const uploaded = await uploadEncryptedMedia(postKey, file);
        const mime = file.type || 'application/octet-stream';
        attachments.push({
          id: uploaded.id,
          name: (file.name || 'attachment').slice(0, 120),
          mime,
          size: file.size,
          kind: attachmentKind(mime),
        });
      }

      let recipients: typeof friends = [];
      if (audience === 'friends') recipients = friends;
      else if (audience === 'inner') recipients = friends.filter((friend) => friend.innerCircle);
      else if (audience === 'selected') recipients = friends.filter((friend) => selectedFriendIds.has(friend.id));
      else if (audience === 'crew') {
        const crew = crews.find((item) => item.id === selectedCrewId);
        const memberSet = new Set((crew?.members || []).map((member) => member.id));
        recipients = friends.filter((friend) => memberSet.has(friend.id));
      }

      const content: MomentContent = {
        text: trimmed.slice(0, 2000),
        attachments,
        audience,
        crewId: audience === 'crew' ? selectedCrewId : undefined,
      };
      const envelope = encryptJson(postKey, content);
      const keys = [
        { userId: user.id, wrappedKey: wrapKeyFor(postKey, keyring.boxPublicKey) },
        ...recipients.map((friend) => ({ userId: friend.id, wrappedKey: wrapKeyFor(postKey, friend.pubBox) })),
      ];
      await api<{ id: string }>('/moments', {
        method: 'POST',
        body: {
          id: generateId(),
          kind: 'moment',
          ciphertext: envelope.ciphertext,
          nonce: envelope.nonce,
          audience,
          crewId: audience === 'crew' ? selectedCrewId : undefined,
          keys,
          mediaIds: attachments.map((attachment) => attachment.id),
        },
      });
      setText('');
      setFiles([]);
      setPosting(false);
      if (filter !== 'moment') setFilter('moment');
      toast('Shared with your circle.', 'success');
      await queryClient.invalidateQueries({ queryKey: ['moments'] });
    } catch (error) {
      setPosting(false);
      setFormError(getErrorMessage(error));
    }
  };

  const publishEmber = async (input: {
    text: string;
    file: File | null;
    ttl: EmberTtlHours;
    audience: MomentAudience;
    crewId?: string;
  }) => {
    if (!keyring || !user) throw new Error('Account is locked.');
    setEmberBusy(true);
    try {
      const postKey = createConversationKey();
      const attachments: MomentAttachment[] = [];
      if (input.file) {
        const uploaded = await uploadEncryptedMedia(postKey, input.file);
        const mime = input.file.type || 'application/octet-stream';
        attachments.push({
          id: uploaded.id,
          name: (input.file.name || 'ember').slice(0, 120),
          mime,
          size: input.file.size,
          kind: attachmentKind(mime),
        });
      }
      let recipients: typeof friends = [];
      if (input.audience === 'friends') recipients = friends;
      else if (input.audience === 'inner') recipients = friends.filter((friend) => friend.innerCircle);
      else if (input.audience === 'crew' && input.crewId) {
        const crew = crews.find((item) => item.id === input.crewId);
        const memberSet = new Set((crew?.members || []).map((member) => member.id));
        recipients = friends.filter((friend) => memberSet.has(friend.id));
      }
      const content: MomentContent = {
        text: input.text.slice(0, 2000),
        attachments,
        audience: input.audience,
        crewId: input.audience === 'crew' ? input.crewId : undefined,
      };
      const envelope = encryptJson(postKey, content);
      const keys = [
        { userId: user.id, wrappedKey: wrapKeyFor(postKey, keyring.boxPublicKey) },
        ...recipients.map((friend) => ({ userId: friend.id, wrappedKey: wrapKeyFor(postKey, friend.pubBox) })),
      ];
      await api<{ id: string }>('/moments', {
        method: 'POST',
        body: {
          id: generateId(),
          kind: 'ember',
          ciphertext: envelope.ciphertext,
          nonce: envelope.nonce,
          audience: input.audience,
          crewId: input.audience === 'crew' ? input.crewId : undefined,
          ttlHours: input.ttl,
          keys,
          mediaIds: attachments.map((attachment) => attachment.id),
        },
      });
      toast('Your Ember is glowing.', 'success');
      await queryClient.invalidateQueries({ queryKey: ['moments'] });
    } catch (error) {
      throw new Error(getErrorMessage(error));
    } finally {
      setEmberBusy(false);
    }
  };

  const focusComposer = () => {
    textareaRef.current?.focus();
    textareaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const greeting = greetingForNow(new Date(now));
  const firstName = (profile.displayName || user?.handle || 'friend').split(/\s+/)[0];

  return (
    <div className="page moments-page">
      <section className="page-hero">
        <div>
          <p className="eyebrow">{greeting}</p>
          <h2 className="page-title">
            {firstName ? `Hi ${firstName}. ` : ''}What&apos;s worth sharing?
          </h2>
          <p className="page-subtitle">{t('home.subtitle')}</p>
        </div>
        <div className="hero-stats" aria-label="Your circle">
          <div className="hero-stat">
            <strong>{friends.length}</strong>
            <span>{friends.length === 1 ? 'friend' : 'friends'}</span>
          </div>
          <div className="hero-stat">
            <strong>{innerCount}</strong>
            <span>inner circle</span>
          </div>
        </div>
      </section>

      <section className="ember-tray" aria-label={t('home.embers')}>
        <button
          type="button"
          className="ember-tray-item is-add"
          onClick={() => setEmberModalOpen(true)}
          disabled={!keyring}
        >
          <span className="ember-tray-ring is-add">
            <Icon name="camera" size={20} />
          </span>
          <span className="ember-tray-label">{t('home.addEmber')}</span>
        </button>
        {activeEmbers.map((ember) => {
          const av = directory.avatarFor(ember.authorId, ember.authorHandle);
          const name = directory.displayNameFor(ember.authorId, ember.authorHandle);
          return (
            <button
              key={ember.id}
              type="button"
              className="ember-tray-item"
              onClick={() => setViewingEmberId(ember.id)}
              aria-label={`View ${name}'s Ember`}
            >
              <span className="ember-tray-ring">
                <Avatar
                  name={name}
                  seed={ember.authorHandle}
                  size="md"
                  mediaId={av.mediaId || ember.authorAvatarMediaId || null}
                  keyB64={av.keyB64}
                />
              </span>
              <span className="ember-tray-label">{name}</span>
            </button>
          );
        })}
      </section>

      <section className="composer-card" aria-label="Create a post">
        <div className="composer-head">
          <span className="section-label">
            <Icon name="square-pen" size={15} /> {t('home.moment')}
          </span>
          <span className="composer-kind-hint">Stays until you archive or delete it.</span>
        </div>

        <form className="composer-form" onSubmit={submitPost} noValidate>
          <label className="sr-only" htmlFor="moment-text">
            Write your Moment
          </label>
          <textarea
            id="moment-text"
            ref={textareaRef}
            className="composer-textarea"
            rows={3}
            placeholder="Share something with your friends..."
            value={text}
            onChange={(event) => setText(event.target.value)}
            maxLength={2000}
            disabled={posting}
          />

          {files.length > 0 ? (
            <ul className="composer-files" aria-label="Attachments">
              {files.map((file, index) => (
                <li key={`${file.name}-${index}`} className="composer-file">
                  <span className="composer-file-kind" aria-hidden="true">
                    <Icon
                      name={attachmentKind(file.type) === 'image' ? 'image-plus' : attachmentKind(file.type) === 'video' ? 'play' : 'lock'}
                      size={15}
                    />
                  </span>
                  <span className="composer-file-name">{file.name || 'attachment'}</span>
                  <span className="composer-file-size">{formatBytes(file.size)}</span>
                  <button
                    type="button"
                    className="icon-btn icon-btn-sm"
                    onClick={() => removeFile(index)}
                    aria-label={`Remove ${file.name || 'attachment'}`}
                    disabled={posting}
                  >
                    <Icon name="x" size={14} />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          {formError ? (
            <div className="form-error-banner" role="alert">
              <Icon name="triangle-alert" size={16} />
              <span>{formError}</span>
            </div>
          ) : null}

          <div className="composer-options">
            <label className="composer-option">
              <span className="field-label">Who can see this</span>
              <select
                value={audience}
                onChange={(event) => setAudience(event.target.value as MomentAudience)}
                disabled={posting}
              >
                <option value="friends">All friends ({friends.length})</option>
                <option value="inner">Inner Circle ({innerCount})</option>
                {crews.length > 0 ? <option value="crew">A specific Crew</option> : null}
                {friends.length > 0 ? <option value="selected">Pick specific friends</option> : null}
                <option value="only_me">Only me</option>
              </select>
            </label>
            {audience === 'crew' ? (
              <label className="composer-option">
                <span className="field-label">Crew</span>
                <select
                  value={selectedCrewId}
                  onChange={(event) => setSelectedCrewId(event.target.value)}
                  disabled={posting}
                >
                  <option value="">Choose a Crew…</option>
                  {crews.map((crew) => (
                    <option key={crew.id} value={crew.id}>
                      {crew.title} ({crew.members.length})
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>

          {audience === 'selected' ? (
            <div className="audience-chips" role="group" aria-label="Select friends">
              {friends.map((friend) => (
                <button
                  key={friend.id}
                  type="button"
                  className={`chip-toggle ${selectedFriendIds.has(friend.id) ? 'is-selected' : ''}`}
                  onClick={() => toggleFriendSelect(friend.id)}
                >
                  <Icon name={selectedFriendIds.has(friend.id) ? 'check' : 'plus'} size={13} />
                  {friend.displayName}
                </button>
              ))}
            </div>
          ) : null}

          <div className="composer-foot">
            <div className="composer-tools">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="sr-only"
                id="moment-files"
                onChange={(event) => addFiles(event.target.files)}
                disabled={posting || files.length >= MAX_ATTACHMENTS}
                tabIndex={-1}
              />
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => fileInputRef.current?.click()}
                disabled={posting || files.length >= MAX_ATTACHMENTS}
              >
                <Icon name="image-plus" size={16} /> Photo, video, or file
              </button>
              <span className="composer-encrypted">
                <Icon name="lock" size={13} /> Encrypted on your device
              </span>
            </div>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={posting || !keyring || (!text.trim() && files.length === 0)}
            >
              <Icon name={posting ? 'loader' : 'send'} size={16} className={posting ? 'spin' : ''} />
              {posting ? 'Sealing & sharing...' : t('home.shareMoment')}
            </button>
          </div>
        </form>
      </section>

      <EmberCaptureModal
        open={emberModalOpen}
        onClose={() => setEmberModalOpen(false)}
        friends={friends}
        crews={crews}
        busy={emberBusy}
        onPublish={publishEmber}
      />

      <EmberViewerModal
        embers={activeEmbers}
        initialId={viewingEmberId}
        onClose={() => setViewingEmberId(null)}
      />

      <section className="feed-section" aria-label="Your feed">
        <div className="feed-head">
          <div className="segmented segmented-sm" role="tablist" aria-label="Filter posts">
            {(['moment', 'archived'] as Filter[]).map((value) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={filter === value}
                className={filter === value ? 'is-active' : ''}
                onClick={() => setFilter(value)}
              >
                {value === 'moment' ? t('home.moments') : t('home.archive')}
              </button>
            ))}
          </div>
          <span className="feed-order">
            <Icon name="shield-check" size={13} /> Newest first, no algorithm
          </span>
        </div>

        {momentsQuery.isLoading ? (
          <div className="feed-state" role="status">
            <Icon name="loader" size={20} className="spin" />
            <p>Opening your feed…</p>
          </div>
        ) : momentsQuery.isError ? (
          <div className="feed-state feed-error" role="alert">
            <p>{getErrorMessage(momentsQuery.error)}</p>
            <button type="button" className="btn btn-soft" onClick={() => void momentsQuery.refetch()}>
              Try again
            </button>
          </div>
        ) : posts.length === 0 ? (
          <div className="feed-state feed-empty">
            <SpotArt name="empty-moments" width={270} />
            <h3>
              {filter === 'archived'
                ? 'Nothing archived yet'
                : 'Your table is quiet'}
            </h3>
            <p>
              {filter === 'archived'
                ? 'Moments you archive stay hidden from the main feed and wait for you here.'
                : friends.length === 0
                  ? 'Add a few friends first, then share a Moment or light an Ember for them.'
                  : 'Share a small update, a photo, or a passing thought. Your friends will see it in order.'}
            </p>
            {filter !== 'archived' ? (
              <button type="button" className="btn btn-primary" onClick={focusComposer}>
                <Icon name="square-pen" size={16} /> Share something
              </button>
            ) : null}
          </div>
        ) : (
          <div className="feed-list">
            {posts.map((post) => (
              <MomentCard key={post.id} post={post} now={now} />
            ))}
            {momentsQuery.isFetching && !momentsQuery.isLoading ? (
              <p className="feed-refreshing" role="status">
                <Icon name="loader" size={13} className="spin" /> Checking for new posts…
              </p>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}
