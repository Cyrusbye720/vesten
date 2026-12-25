import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Avatar } from '../components/Avatar';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Icon, SpotArt } from '../components/GimpArt';
import { SafetyNumberDialog, type SafetyFriend } from '../components/SafetyNumberDialog';
import { useAuth } from '../context/AuthContext';
import { useProfileModal } from '../context/ProfileModalContext';
import { useToast } from '../context/ToastContext';
import { useFriendsData } from '../hooks/queries';
import { api, getErrorMessage } from '../lib/api';
import { openDirectConversation } from '../lib/chat';
import { formatRelativeTime, normalizeHandleInput, validHandleShape } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { publicOrigin } from '../lib/native';
import type { BlockItem, FriendRequestItem, FriendView, LookupResponse } from '../types';

function InviteCard() {
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);

  const copyInvite = async () => {
    const link = `${publicOrigin}/auth`;
    try {
      await navigator.clipboard.writeText(`Come find me on Vesten, a private, encrypted space for friends: ${link}`);
      setCopied(true);
      toast('Invite link copied.', 'success');
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      toast('Clipboard is unavailable on this device.', 'error');
    }
  };

  return (
    <section className="invite-card" aria-label="Invite a friend">
      <span className="invite-icon" aria-hidden="true">
        <Icon name="heart-handshake" size={22} />
      </span>
      <div className="invite-copy">
        <h3>Bring your people in</h3>
        <p>Vesten has no contact upload and no public directory. Share a link or handle, and connect on purpose.</p>
      </div>
      <div className="invite-actions">
        <button type="button" className="btn btn-soft btn-sm" onClick={() => void copyInvite()}>
          <Icon name={copied ? 'check' : 'copy'} size={15} />
          {copied ? 'Copied' : 'Copy invite link'}
        </button>
      </div>
    </section>
  );
}

function FriendCard({
  friend,
  now,
  onOpenProfile,
  onMessage,
  onSafety,
  onInner,
  onUnfriend,
  onBlock,
  busy,
  messaging,
}: {
  friend: FriendView;
  now: number;
  onOpenProfile: () => void;
  onMessage: () => void;
  onSafety: () => void;
  onInner: () => void;
  onUnfriend: () => void;
  onBlock: () => void;
  busy: boolean;
  messaging: boolean;
}) {
  const { t } = useI18n();
  const profile = friend.profileData;
  const presenceLabel = friend.online
    ? t('chat.onlineNow')
    : friend.lastSeenAt
      ? t('chat.lastSeen', { time: formatRelativeTime(friend.lastSeenAt, now) })
      : t('chat.offline');

  return (
    <li className={`friend-card ${friend.innerCircle ? 'is-inner' : ''}`}>
      <div className="friend-card-main">
        <button type="button" className="profile-trigger" onClick={onOpenProfile} aria-label={`View ${friend.displayName}'s profile`}>
          <Avatar
            name={friend.displayName}
            seed={friend.handle}
            size="lg"
            online={friend.online}
            mediaId={friend.avatarMediaId || null}
            keyB64={friend.profileKeyB64}
          />
        </button>
        <div className="friend-copy">
          <div className="friend-name-row">
            <button type="button" className="profile-text-trigger" onClick={onOpenProfile}>
              <h3>{friend.displayName}</h3>
            </button>
            {friend.innerCircle ? (
              <span className="inner-pill">
                <Icon name="star-filled" size={12} /> {t('friends.innerCircle')}
              </span>
            ) : null}
          </div>
          <p className="friend-handle">
            <button type="button" className="profile-text-trigger" onClick={onOpenProfile}>
              @{friend.handle}
            </button>
            <span className="dot-sep" aria-hidden="true">·</span>
            <span className={friend.online ? 'friend-online' : 'friend-offline'}>
              {presenceLabel}
            </span>
          </p>
          {profile?.status ? <p className="friend-status">{profile.status}</p> : null}
          {profile?.bio ? <p className="friend-bio">{profile.bio}</p> : null}
          {!friend.hasProfileKey ? (
            <p className="friend-key-wait">
              <Icon name="shield-check" size={13} /> Profile key hasn&apos;t arrived yet. Ask them to open Vesten
              once so you can see their name and bio.
            </p>
          ) : null}
          <div className="friend-actions">
            <button type="button" className="btn btn-primary btn-sm" onClick={onMessage} disabled={messaging}>
              <Icon name={messaging ? 'loader' : 'message-circle'} size={15} className={messaging ? 'spin' : ''} />
              Message
            </button>
            <button type="button" className="btn btn-soft btn-sm" onClick={onSafety}>
              <Icon name="shield-check" size={15} /> Safety number
            </button>
            <button
              type="button"
              className={`btn btn-soft btn-sm ${friend.innerCircle ? 'is-toggled' : ''}`}
              onClick={onInner}
              disabled={busy}
              aria-pressed={friend.innerCircle}
            >
              <Icon name={friend.innerCircle ? 'star-filled' : 'star'} size={15} />
              {friend.innerCircle ? 'In Inner Circle' : 'Inner Circle'}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onUnfriend} disabled={busy}>
              <Icon name="user-minus" size={15} /> Unfriend
            </button>
            <button type="button" className="btn btn-ghost btn-sm friend-block-btn" onClick={onBlock} disabled={busy}>
              <Icon name="ban" size={15} /> Block
            </button>
          </div>
        </div>
      </div>
    </li>
  );
}

function LookupCard({
  result,
  searchedHandle,
  note,
  onNoteChange,
  onOpenProfile,
  onAccept,
  onDecline,
  onSendRequest,
  onMessage,
  busy,
}: {
  result: LookupResponse;
  searchedHandle: string;
  note: string;
  onNoteChange: (val: string) => void;
  onOpenProfile: (target: { id?: string | null; handle?: string | null }) => void;
  onAccept: (requestId: string) => void;
  onDecline: (requestId: string) => void;
  onSendRequest: (handle: string) => void;
  onMessage: () => void;
  busy: boolean;
}) {
  const user = result.user;
  if (!result.found || !user) {
    return (
      <div className="lookup-card lookup-empty" role="status">
        <span className="lookup-empty-icon" aria-hidden="true">
          <Icon name="search" size={22} />
        </span>
        <div>
          <h3>No one found for @{searchedHandle}</h3>
          <p>
            Check the spelling, or ask them for their exact handle. People who turned off discoverability won&apos;t
            appear in search.
          </p>
        </div>
      </div>
    );
  }
  if (user.isSelf) {
    return (
      <div className="lookup-card lookup-self" role="status">
        <Avatar name={searchedHandle} seed={user.handle} size="md" />
        <div>
          <h3>That&apos;s you, @{user.handle}</h3>
          <p>Share your handle or invite link with a friend so they can add you.</p>
        </div>
      </div>
    );
  }
  return (
    <div className="lookup-card lookup-result">
      <button
        type="button"
        className="profile-trigger"
        onClick={() => onOpenProfile({ id: user.id, handle: user.handle })}
        aria-label={`View @${user.handle}'s profile`}
      >
        <Avatar name={user.handle} seed={user.handle} size="md" />
      </button>
      <div className="lookup-result-copy">
        <button
          type="button"
          className="profile-text-trigger"
          onClick={() => onOpenProfile({ id: user.id, handle: user.handle })}
        >
          <h3>@{user.handle}</h3>
        </button>
        {user.isFriend ? (
          <p><Icon name="user-check" size={14} /> You&apos;re already friends.</p>
        ) : user.blockedByMe ? (
          <p><Icon name="ban" size={14} /> You blocked this person. Unblock them below to reconnect.</p>
        ) : user.incomingRequestId ? (
          <p><Icon name="user-round-plus" size={14} /> They sent you a friend request.</p>
        ) : user.outgoingRequestId ? (
          <p><Icon name="clock" size={14} /> Request sent. Waiting for them to accept.</p>
        ) : (
          <>
            <p>Send a friend request. Once accepted, you can share encrypted messages and Moments.</p>
            <input
              type="text"
              value={note}
              onChange={(event) => onNoteChange(event.target.value)}
              placeholder="Optional note (e.g. Hey, it's me from Saturday!)"
              maxLength={160}
              className="lookup-note-input"
              disabled={busy}
            />
          </>
        )}
      </div>
      <div className="lookup-actions">
        {user.isFriend ? (
          <button type="button" className="btn btn-primary btn-sm" onClick={onMessage} disabled={busy}>
            <Icon name={busy ? 'loader' : 'message-circle'} size={15} className={busy ? 'spin' : ''} />
            Message
          </button>
        ) : user.incomingRequestId ? (
          <>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => onAccept(user.incomingRequestId!)} disabled={busy}>
              <Icon name="check" size={15} /> Accept
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onDecline(user.incomingRequestId!)} disabled={busy}>
              Decline
            </button>
          </>
        ) : user.outgoingRequestId || user.blockedByMe ? (
          <span className="lookup-pill">
            <Icon name="clock" size={14} /> {user.blockedByMe ? 'Blocked' : 'Pending'}
          </span>
        ) : (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => onSendRequest(user.handle)} disabled={busy}>
            <Icon name={busy ? 'loader' : 'user-plus'} size={15} className={busy ? 'spin' : ''} />
            Add friend
          </button>
        )}
      </div>
    </div>
  );
}

export function FriendsPage() {
  const { keyring } = useAuth();
  const { openProfile } = useProfileModal();
  const { t } = useI18n();
  const { toast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const friendsQuery = useFriendsData();
  const blocksQuery = useQuery({
    queryKey: ['blocks'],
    queryFn: () => api<{ blocks: BlockItem[] }>('/blocks'),
  });

  const [searchText, setSearchText] = useState('');
  const [requestNote, setRequestNote] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupResult, setLookupResult] = useState<{ handle: string; result: LookupResponse } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [safetyFriend, setSafetyFriend] = useState<SafetyFriend | null>(null);
  const [confirmAction, setConfirmAction] = useState<{ type: 'unfriend' | 'block'; friend: FriendView } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const friends = useMemo(() => friendsQuery.data?.friends || [], [friendsQuery.data]);
  const incoming = friendsQuery.data?.incoming || [];
  const outgoing = friendsQuery.data?.outgoing || [];
  const blocks = blocksQuery.data?.blocks || [];
  const innerCount = friends.filter((friend) => friend.innerCircle).length;

  const refreshSocial = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['friends'] }),
      queryClient.invalidateQueries({ queryKey: ['blocks'] }),
      queryClient.invalidateQueries({ queryKey: ['conversations'] }),
    ]);
  };

  const runLookup = async (rawHandle: string, quiet = false) => {
    const handle = normalizeHandleInput(rawHandle);
    if (!validHandleShape(handle)) {
      if (!quiet) setLookupError('Handles are 3 to 20 characters: lowercase letters, numbers, or single underscores.');
      return;
    }
    setLookupLoading(true);
    if (!quiet) setLookupError(null);
    try {
      const result = await api<LookupResponse>(`/users/lookup?handle=${encodeURIComponent(handle)}`);
      setLookupResult({ handle, result });
    } catch (caught) {
      if (!quiet) {
        setLookupError(getErrorMessage(caught));
        setLookupResult(null);
      }
    } finally {
      setLookupLoading(false);
    }
  };

  const submitLookup = (event: FormEvent) => {
    event.preventDefault();
    void runLookup(searchText);
  };

  const sendRequest = async (handle: string) => {
    if (busyKey) return;
    setBusyKey(`send:${handle}`);
    try {
      await api('/friends/requests', { method: 'POST', body: { handle, note: requestNote.trim() || undefined } });
      setRequestNote('');
      toast(`Friend request sent to @${handle}.`, 'success');
      await refreshSocial();
      await runLookup(handle, true);
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const acceptRequest = async (requestId: string) => {
    if (busyKey) return;
    setBusyKey(`accept:${requestId}`);
    try {
      await api(`/friends/requests/${requestId}/accept`, { method: 'POST', body: {} });
      toast('You are now friends.', 'success');
      await refreshSocial();
      if (lookupResult) await runLookup(lookupResult.handle, true);
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const declineRequest = async (requestId: string) => {
    if (busyKey) return;
    setBusyKey(`decline:${requestId}`);
    try {
      await api(`/friends/requests/${requestId}/decline`, { method: 'POST', body: {} });
      toast('Request declined.', 'info');
      await refreshSocial();
      if (lookupResult) await runLookup(lookupResult.handle, true);
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const messageFriend = async (friend: { id: string; pubBox: string }) => {
    if (!keyring || busyKey) return;
    setBusyKey(`message:${friend.id}`);
    try {
      const id = await openDirectConversation(friend, keyring);
      await queryClient.invalidateQueries({ queryKey: ['conversations'] });
      navigate(`/chats/${id}`);
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const toggleInner = async (friend: FriendView) => {
    if (busyKey) return;
    setBusyKey(`inner:${friend.id}`);
    try {
      await api(`/friends/${friend.id}/inner`, { method: 'PUT', body: { inner: !friend.innerCircle } });
      toast(
        friend.innerCircle
          ? `${friend.displayName} left your Inner Circle.`
          : `${friend.displayName} is now in your Inner Circle.`,
        'success',
      );
      await queryClient.invalidateQueries({ queryKey: ['friends'] });
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const confirmDestructive = async () => {
    if (!confirmAction || confirmBusy) return;
    const { type, friend } = confirmAction;
    setConfirmBusy(true);
    try {
      if (type === 'block') {
        await api(`/blocks/${friend.id}`, { method: 'POST', body: {} });
        toast(`${friend.displayName} was blocked and unfriended.`, 'success');
      } else {
        await api(`/friends/${friend.id}`, { method: 'DELETE' });
        toast(`${friend.displayName} was removed from your friends.`, 'success');
      }
      setConfirmAction(null);
      await refreshSocial();
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    } finally {
      setConfirmBusy(false);
    }
  };

  const unblock = async (item: BlockItem) => {
    if (busyKey) return;
    setBusyKey(`unblock:${item.id}`);
    try {
      await api(`/blocks/${item.id}`, { method: 'DELETE' });
      toast(`@${item.handle} was unblocked.`, 'success');
      await refreshSocial();
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="page friends-page">
      <section className="page-hero">
        <div>
          <p className="eyebrow">Your people</p>
          <h2 className="page-title">{t('friends.title')}</h2>
          <p className="page-subtitle">
            Friends are the only people who can message you directly or see Moments shared with friends. Nothing is
            imported from your contacts.
          </p>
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

      <InviteCard />

      <section className="lookup-section" aria-label="Find a friend">
        <div className="section-head">
          <h3 className="section-title">
            <Icon name="user-plus" size={17} /> {t('friends.findByHandle')}
          </h3>
        </div>
        <form className="lookup-form" onSubmit={submitLookup} noValidate>
          <div className="input-prefix lookup-input">
            <span aria-hidden="true">@</span>
            <input
              type="text"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              placeholder="theirhandle"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              maxLength={20}
              aria-label="Friend's handle"
              disabled={lookupLoading}
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={lookupLoading || !searchText.trim()}>
            <Icon name={lookupLoading ? 'loader' : 'search'} size={16} className={lookupLoading ? 'spin' : ''} />
            {lookupLoading ? 'Searching…' : t('friends.search')}
          </button>
        </form>
        {lookupError ? (
          <div className="form-error-banner" role="alert">
            <Icon name="triangle-alert" size={16} />
            <span>{lookupError}</span>
          </div>
        ) : null}
        {lookupResult ? (
          <LookupCard
            result={lookupResult.result}
            searchedHandle={lookupResult.handle}
            note={requestNote}
            onNoteChange={setRequestNote}
            onOpenProfile={openProfile}
            busy={Boolean(busyKey)}
            onAccept={(id) => void acceptRequest(id)}
            onDecline={(id) => void declineRequest(id)}
            onSendRequest={(handle) => void sendRequest(handle)}
            onMessage={() => {
              const friend = friends.find((item) => item.handle.toLowerCase() === lookupResult.handle);
              if (friend) void messageFriend(friend);
            }}
          />
        ) : null}
      </section>

      {incoming.length > 0 ? (
        <section className="requests-section" aria-label="Incoming friend requests">
          <div className="section-head">
            <h3 className="section-title">
              <Icon name="user-round-plus" size={17} /> {t('friends.requests')}
              <span className="section-count">{incoming.length}</span>
            </h3>
          </div>
          <ul className="request-list">
            {incoming.map((request: FriendRequestItem) => (
              <li key={request.requestId} className="request-card">
                <button
                  type="button"
                  className="profile-trigger"
                  onClick={() => openProfile({ id: request.id, handle: request.handle })}
                  aria-label={`View @${request.handle}'s profile`}
                >
                  <Avatar name={request.handle} seed={request.handle} size="md" />
                </button>
                <div className="request-copy">
                  <button
                    type="button"
                    className="profile-text-trigger"
                    onClick={() => openProfile({ id: request.id, handle: request.handle })}
                  >
                    <strong>@{request.handle}</strong>
                  </button>
                  <span>Sent {formatRelativeTime(request.createdAt, now)}</span>
                  {request.note ? <p className="request-note">&ldquo;{request.note}&rdquo;</p> : null}
                </div>
                <div className="request-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => void acceptRequest(request.requestId)}
                    disabled={Boolean(busyKey)}
                  >
                    <Icon name={busyKey === `accept:${request.requestId}` ? 'loader' : 'check'} size={15} className={busyKey === `accept:${request.requestId}` ? 'spin' : ''} />
                    Accept
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => void declineRequest(request.requestId)}
                    disabled={Boolean(busyKey)}
                  >
                    <Icon name="x" size={15} /> Decline
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {outgoing.length > 0 ? (
        <section className="requests-section" aria-label="Sent friend requests">
          <div className="section-head">
            <h3 className="section-title">
              <Icon name="clock" size={17} /> {t('friends.sentRequests')}
              <span className="section-count">{outgoing.length}</span>
            </h3>
          </div>
          <ul className="request-list request-list-outgoing">
            {outgoing.map((request: FriendRequestItem) => (
              <li key={request.requestId} className="request-card request-card-outgoing">
                <button
                  type="button"
                  className="profile-trigger"
                  onClick={() => openProfile({ id: request.id, handle: request.handle })}
                  aria-label={`View @${request.handle}'s profile`}
                >
                  <Avatar name={request.handle} seed={request.handle} size="sm" />
                </button>
                <div className="request-copy">
                  <button
                    type="button"
                    className="profile-text-trigger"
                    onClick={() => openProfile({ id: request.id, handle: request.handle })}
                  >
                    <strong>@{request.handle}</strong>
                  </button>
                  <span>Sent {formatRelativeTime(request.createdAt, now)}</span>
                </div>
                <span className="lookup-pill">
                  <Icon name="clock" size={14} /> Waiting
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="friends-section" aria-label="Your friends">
        <div className="section-head">
          <h3 className="section-title">
            <Icon name="users" size={17} /> {t('friends.yourFriends')}
            <span className="section-count">{friends.length}</span>
          </h3>
          <span className="section-hint">
            <Icon name="star" size={13} /> Inner Circle is for closer Moments &amp; Embers
          </span>
        </div>

        {friendsQuery.isLoading ? (
          <div className="panel-state" role="status">
            <Icon name="loader" size={20} className="spin" />
            <p>Gathering your people…</p>
          </div>
        ) : friendsQuery.isError ? (
          <div className="panel-state panel-error" role="alert">
            <p>{getErrorMessage(friendsQuery.error)}</p>
            <button type="button" className="btn btn-soft" onClick={() => void friendsQuery.refetch()}>
              Try again
            </button>
          </div>
        ) : friends.length === 0 ? (
          <div className="panel-state panel-empty">
            <SpotArt name="empty-friends" width={270} />
            <h3>No friends yet</h3>
            <p>
              Ask a friend for their handle and search above. When they accept, you&apos;ll be able to chat, share
              encrypted media, and plan things together.
            </p>
            <Link to="/you" className="btn btn-soft">
              <Icon name="link" size={16} /> Your handle lives in You
            </Link>
          </div>
        ) : (
          <ul className="friend-list">
            {friends.map((friend) => (
              <FriendCard
                key={friend.id}
                friend={friend}
                now={now}
                busy={Boolean(busyKey)}
                messaging={busyKey === `message:${friend.id}`}
                onOpenProfile={() => openProfile({ id: friend.id, handle: friend.handle })}
                onMessage={() => void messageFriend(friend)}
                onSafety={() =>
                  setSafetyFriend({
                    id: friend.id,
                    handle: friend.handle,
                    displayName: friend.displayName,
                    pubBox: friend.pubBox,
                    pubSign: friend.pubSign,
                  })
                }
                onInner={() => void toggleInner(friend)}
                onUnfriend={() => setConfirmAction({ type: 'unfriend', friend })}
                onBlock={() => setConfirmAction({ type: 'block', friend })}
              />
            ))}
          </ul>
        )}
      </section>

      {blocks.length > 0 ? (
        <section className="blocks-section" aria-label="Blocked accounts">
          <div className="section-head">
            <h3 className="section-title">
              <Icon name="ban" size={17} /> Blocked
              <span className="section-count">{blocks.length}</span>
            </h3>
          </div>
          <p className="section-hint section-hint-block">
            Blocked people can&apos;t find you, message you, or see your posts. They aren&apos;t told.
          </p>
          <ul className="block-list">
            {blocks.map((item) => (
              <li key={item.id} className="block-row">
                <button
                  type="button"
                  className="profile-trigger"
                  onClick={() => openProfile({ id: item.id, handle: item.handle })}
                  aria-label={`View @${item.handle}'s profile`}
                >
                  <Avatar name={item.handle} seed={item.handle} size="sm" />
                </button>
                <div className="block-copy">
                  <button
                    type="button"
                    className="profile-text-trigger"
                    onClick={() => openProfile({ id: item.id, handle: item.handle })}
                  >
                    <strong>@{item.handle}</strong>
                  </button>
                  <span>Blocked {formatRelativeTime(item.createdAt, now)}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-soft btn-sm"
                  onClick={() => void unblock(item)}
                  disabled={Boolean(busyKey)}
                >
                  {busyKey === `unblock:${item.id}` ? <Icon name="loader" size={15} className="spin" /> : null}
                  Unblock
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <SafetyNumberDialog open={Boolean(safetyFriend)} friend={safetyFriend} onClose={() => setSafetyFriend(null)} />

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={
          confirmAction?.type === 'block'
            ? `Block @${confirmAction.friend.handle}?`
            : `Unfriend ${confirmAction?.friend.displayName || ''}?`
        }
        message={
          confirmAction?.type === 'block' ? (
            <p>
              They will be removed from your friends and can&apos;t message you, find your profile, or interact with
              your posts.
            </p>
          ) : (
            <p>
              They will be removed from your friends and won&apos;t be able to start new chats with you.
            </p>
          )
        }
        confirmLabel={confirmAction?.type === 'block' ? 'Block' : 'Unfriend'}
        busy={confirmBusy}
        onConfirm={() => void confirmDestructive()}
        onClose={() => {
          if (!confirmBusy) setConfirmAction(null);
        }}
      />
    </div>
  );
}
