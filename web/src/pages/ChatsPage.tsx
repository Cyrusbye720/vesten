import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Avatar } from '../components/Avatar';
import { Icon, SpotArt } from '../components/GimpArt';
import { Modal } from '../components/Modal';
import { useAuth } from '../context/AuthContext';
import { useProfileModal } from '../context/ProfileModalContext';
import { useToast } from '../context/ToastContext';
import { useConversations, useDirectory, useFriendsData } from '../hooks/queries';
import { getErrorMessage } from '../lib/api';
import { conversationDisplayTitle, createCrewConversation, openDirectConversation } from '../lib/chat';
import { formatRelativeTime } from '../lib/format';
import { useI18n } from '../lib/i18n';
import type { ConversationView, FriendView } from '../types';

type KeyRing = NonNullable<ReturnType<typeof useAuth>['keyring']>;

function NewCrewDialog({
  open,
  onClose,
  friends,
  myId,
  keyring,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  friends: FriendView[];
  myId: string;
  keyring: KeyRing;
  onCreated: (id: string) => void;
}) {
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const formId = useId();

  useEffect(() => {
    if (open) {
      setName('');
      setNote('');
      setSelected(new Set());
      setBusy(false);
      setError(null);
    }
  }, [open]);

  const toggle = (id: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Give your Crew a name.');
      return;
    }
    if (selected.size === 0) {
      setError('Pick at least one friend to invite.');
      return;
    }
    const chosen = friends.filter((friend) => selected.has(friend.id));
    setBusy(true);
    setError(null);
    try {
      const id = await createCrewConversation(
        { name: trimmed, note: note.trim(), myId, friends: chosen },
        keyring,
      );
      onCreated(id);
    } catch (caught) {
      setError(getErrorMessage(caught));
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Start a Crew"
      subtitle="A small encrypted group chat for up to 30 people."
      size="md"
      dismissible={!busy}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" form={formId} className="btn btn-primary" disabled={busy}>
            <Icon name={busy ? 'loader' : 'users-round'} size={16} className={busy ? 'spin' : ''} />
            {busy ? 'Sealing Crew…' : 'Create Crew'}
          </button>
        </>
      }
    >
      <form id={formId} className="form-stack" onSubmit={submit} noValidate>
        {error ? (
          <div className="form-error-banner" role="alert">
            <Icon name="triangle-alert" size={16} />
            <span>{error}</span>
          </div>
        ) : null}
        <label className="field">
          <span className="field-label">Crew name</span>
          <input
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Weekend wanderers"
            maxLength={40}
            disabled={busy}
            autoFocus
          />
        </label>
        <label className="field">
          <span className="field-label">
            Note <span className="field-optional">optional</span>
          </span>
          <input
            type="text"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="What's this Crew for?"
            maxLength={160}
            disabled={busy}
          />
        </label>
        <fieldset className="member-picker" disabled={busy}>
          <legend className="field-label">Invite friends</legend>
          {friends.length === 0 ? (
            <p className="muted-copy">
              You need at least one friend before starting a Crew.{' '}
              <Link to="/friends" className="text-link" onClick={onClose}>
                Find friends
              </Link>
            </p>
          ) : (
            <ul className="member-list">
              {friends.map((friend) => (
                <li key={friend.id}>
                  <label className={`member-option ${selected.has(friend.id) ? 'is-selected' : ''}`}>
                    <input
                      type="checkbox"
                      checked={selected.has(friend.id)}
                      onChange={() => toggle(friend.id)}
                      disabled={busy}
                    />
                    <Avatar
                      name={friend.displayName}
                      seed={friend.handle}
                      size="sm"
                      online={friend.online}
                      mediaId={friend.avatarMediaId || null}
                      keyB64={friend.profileKeyB64}
                    />
                    <span className="member-option-copy">
                      <strong>{friend.displayName}</strong>
                      <span>@{friend.handle}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </fieldset>
      </form>
    </Modal>
  );
}

function ConversationRow({
  conversation,
  displayNameFor,
  avatarFor,
  onOpenProfile,
}: {
  conversation: ConversationView;
  displayNameFor: (userId: string | null | undefined, handle?: string | null) => string;
  avatarFor: (userId: string | null | undefined, handle?: string | null) => { mediaId: string | null; keyB64: string | null };
  onOpenProfile: (target: { id?: string | null; handle?: string | null }) => void;
}) {
  const { t } = useI18n();
  const isCrew = conversation.type === 'crew';
  const other = conversation.otherMember;
  const title = conversationDisplayTitle(conversation, displayNameFor);
  const av = !isCrew && other ? avatarFor(other.id, other.handle) : { mediaId: null, keyB64: null };
  const presenceLabel =
    !isCrew && other
      ? other.online
        ? t('chat.online')
        : other.lastSeenAt
          ? t('chat.lastSeen', { time: formatRelativeTime(other.lastSeenAt) })
          : t('chat.offline')
      : '';
  const subtitle = isCrew
    ? `Crew · ${conversation.members.length} ${conversation.members.length === 1 ? 'member' : 'members'}`
    : other
      ? `@${other.handle} · ${presenceLabel}`
      : 'Direct message';
  const preview = conversation.lastPreview || (isCrew ? 'No messages yet' : 'Say hello, no messages yet');
  const timestamp = conversation.lastMessage?.createdAt;

  return (
    <li>
      <Link
        to={`/chats/${conversation.id}`}
        className={`conversation-row ${conversation.unread > 0 ? 'has-unread' : ''}`}
      >
        {!isCrew && other ? (
          <button
            type="button"
            className="profile-trigger"
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onOpenProfile({ id: other.id, handle: other.handle });
            }}
            aria-label={`View ${title}'s profile`}
          >
            <Avatar
              name={title}
              seed={other.handle || conversation.id}
              size="md"
              online={other.online}
              mediaId={av.mediaId}
              keyB64={av.keyB64}
            />
          </button>
        ) : (
          <Avatar
            name={title}
            seed={isCrew ? conversation.id : other?.handle || conversation.id}
            size="md"
            kind={isCrew ? 'crew' : 'user'}
            mediaId={av.mediaId}
            keyB64={av.keyB64}
          />
        )}
        <span className="conversation-copy">
          <span className="conversation-top">
            <strong className="conversation-title">{title}</strong>
            {timestamp ? (
              <time className="conversation-time" dateTime={timestamp}>
                {formatRelativeTime(timestamp)}
              </time>
            ) : null}
          </span>
          <span className="conversation-bottom">
            <span className="conversation-preview">{preview}</span>
            {conversation.unread > 0 ? (
              <span className="unread-badge" aria-label={`${conversation.unread} unread`}>
                {conversation.unread > 99 ? '99+' : conversation.unread}
              </span>
            ) : null}
          </span>
          <span className="conversation-sub">{subtitle}</span>
        </span>
      </Link>
    </li>
  );
}

export function ChatsPage() {
  const { keyring, user } = useAuth();
  const { openProfile } = useProfileModal();
  const { t } = useI18n();
  const conversationsQuery = useConversations();
  const friendsQuery = useFriendsData();
  const directory = useDirectory();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [newMessageOpen, setNewMessageOpen] = useState(false);
  const [newCrewOpen, setNewCrewOpen] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [filterText, setFilterText] = useState('');

  const conversations = useMemo(() => {
    const all = conversationsQuery.data || [];
    const term = filterText.trim().toLowerCase();
    if (!term) return all;
    return all.filter((conv) => {
      const title = conversationDisplayTitle(conv, directory.displayNameFor).toLowerCase();
      const preview = (conv.lastPreview || '').toLowerCase();
      return title.includes(term) || preview.includes(term);
    });
  }, [conversationsQuery.data, filterText, directory]);

  const friends = useMemo(() => friendsQuery.data?.friends || [], [friendsQuery.data]);
  const totalUnread = (conversationsQuery.data || []).reduce((sum, item) => sum + (item.unread || 0), 0);

  const messageFriend = async (friend: FriendView) => {
    if (!keyring || openingId) return;
    setOpeningId(friend.id);
    try {
      const id = await openDirectConversation(friend, keyring);
      await queryClient.invalidateQueries({ queryKey: ['conversations'] });
      setNewMessageOpen(false);
      navigate(`/chats/${id}`);
    } catch (error) {
      toast(getErrorMessage(error), 'error');
    } finally {
      setOpeningId(null);
    }
  };

  const crewCreated = (id: string) => {
    setNewCrewOpen(false);
    toast('Crew created. Say hello!', 'success');
    void queryClient.invalidateQueries({ queryKey: ['conversations'] });
    navigate(`/chats/${id}`);
  };

  return (
    <div className="page chats-page">
      <section className="page-hero">
        <div>
          <p className="eyebrow">Private conversations</p>
          <h2 className="page-title">{t('nav.chats')}</h2>
          <p className="page-subtitle">
            One-to-one letters and small Crews, sealed on your device. Only the people inside can read them.
          </p>
        </div>
        <div className="hero-actions">
          <button type="button" className="btn btn-soft" onClick={() => setNewCrewOpen(true)}>
            <Icon name="users-round" size={17} /> {t('chat.newCrew')}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setNewMessageOpen(true)}>
            <Icon name="square-pen" size={17} /> {t('chat.newMessage')}
          </button>
        </div>
      </section>

      {(conversationsQuery.data || []).length > 0 ? (
        <div className="inline-search-bar">
          <Icon name="search" size={16} />
          <input
            type="search"
            value={filterText}
            onChange={(event) => setFilterText(event.target.value)}
            placeholder={t('chat.filterPlaceholder')}
            aria-label="Filter chats"
          />
          {filterText ? (
            <button type="button" className="icon-btn icon-btn-sm" onClick={() => setFilterText('')} aria-label="Clear search">
              <Icon name="x" size={14} />
            </button>
          ) : null}
        </div>
      ) : null}

      {totalUnread > 0 ? (
        <p className="chats-unread-note">
          <span className="unread-dot" aria-hidden="true" /> {totalUnread} unread {totalUnread === 1 ? 'message' : 'messages'} waiting
        </p>
      ) : null}

      {conversationsQuery.isLoading ? (
        <div className="panel-state" role="status">
          <Icon name="loader" size={20} className="spin" />
          <p>Unlocking your conversations…</p>
        </div>
      ) : conversationsQuery.isError ? (
        <div className="panel-state panel-error" role="alert">
          <p>{getErrorMessage(conversationsQuery.error)}</p>
          <button type="button" className="btn btn-soft" onClick={() => void conversationsQuery.refetch()}>
            Try again
          </button>
        </div>
      ) : conversations.length === 0 ? (
        <div className="panel-state panel-empty">
          <SpotArt name="empty-chats" width={260} />
          <h3>{filterText ? 'No matching chats' : 'No chats yet'}</h3>
          <p>
            {filterText
              ? 'Try a different name or message preview.'
              : 'Start a private conversation with a friend, or gather a few people into a Crew. Every message and file is encrypted before it leaves your device.'}
          </p>
          {!filterText ? (
            <div className="panel-empty-actions">
              <button type="button" className="btn btn-primary" onClick={() => setNewMessageOpen(true)}>
                <Icon name="square-pen" size={16} /> Message a friend
              </button>
              <Link to="/friends" className="btn btn-soft">
                <Icon name="user-plus" size={16} /> Add friends
              </Link>
            </div>
          ) : null}
        </div>
      ) : (
        <ul className="conversation-list" aria-label="Conversations">
          {conversations.map((conversation) => (
            <ConversationRow
              key={conversation.id}
              conversation={conversation}
              displayNameFor={directory.displayNameFor}
              avatarFor={directory.avatarFor}
              onOpenProfile={openProfile}
            />
          ))}
        </ul>
      )}

      <p className="encryption-footnote">
        <Icon name="lock" size={14} /> Messages, photos, videos, files, and voice notes are end-to-end encrypted.
      </p>

      <Modal
        open={newMessageOpen}
        onClose={() => setNewMessageOpen(false)}
        title="New message"
        subtitle="Pick a friend to open a private, encrypted chat."
        size="sm"
      >
        {friends.length === 0 ? (
          <div className="empty-inline">
            <span className="empty-inline-icon">
              <Icon name="user-plus" size={20} />
            </span>
            <div>
              <strong>No friends yet</strong>
              <p>
                You can only message friends on Vesten.{' '}
                <Link to="/friends" className="text-link" onClick={() => setNewMessageOpen(false)}>
                  Find your people
                </Link>
                .
              </p>
            </div>
          </div>
        ) : (
          <ul className="picker-list">
            {friends.map((friend) => (
              <li key={friend.id}>
                <button
                  type="button"
                  className="picker-row"
                  onClick={() => void messageFriend(friend)}
                  disabled={Boolean(openingId)}
                >
                  <Avatar
                    name={friend.displayName}
                    seed={friend.handle}
                    size="sm"
                    online={friend.online}
                    mediaId={friend.avatarMediaId || null}
                    keyB64={friend.profileKeyB64}
                  />
                  <span className="picker-copy">
                    <strong>{friend.displayName}</strong>
                    <span>@{friend.handle}</span>
                  </span>
                  <Icon name={openingId === friend.id ? 'loader' : 'arrow-right'} size={17} className={openingId === friend.id ? 'spin' : ''} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Modal>

      {keyring && user ? (
        <NewCrewDialog
          open={newCrewOpen}
          onClose={() => setNewCrewOpen(false)}
          friends={friends}
          myId={user.id}
          keyring={keyring}
          onCreated={crewCreated}
        />
      ) : null}
    </div>
  );
}
