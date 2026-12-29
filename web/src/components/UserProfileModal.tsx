import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Avatar } from './Avatar';
import { ConfirmDialog } from './ConfirmDialog';
import { EmberViewerModal } from './EmberViewerModal';
import { Icon } from './GimpArt';
import { Modal } from './Modal';
import { SafetyNumberDialog, type SafetyFriend } from './SafetyNumberDialog';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import type { ProfileTarget } from '../context/ProfileModalContext';
import { useConversations, useDirectory, useFriendsData, useMeProfile } from '../hooks/queries';
import { api, getErrorMessage } from '../lib/api';
import { openDirectConversation } from '../lib/chat';
import { formatRelativeTime } from '../lib/format';
import { useI18n } from '../lib/i18n';
import type { MomentView } from '../types';

export function UserProfileModal({
  target,
  onClose,
}: {
  target: ProfileTarget | null;
  onClose: () => void;
}) {
  const { me, keyring, user } = useAuth();
  const meProfile = useMeProfile();
  const friendsQuery = useFriendsData();
  const conversationsQuery = useConversations();
  const directory = useDirectory();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { t } = useI18n();

  const [busy, setBusy] = useState<string | null>(null);
  const [safetyFriend, setSafetyFriend] = useState<SafetyFriend | null>(null);
  const [confirmKind, setConfirmKind] = useState<'unfriend' | 'block' | null>(null);
  const [showReport, setShowReport] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [reportDetails, setReportDetails] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [storyOpenId, setStoryOpenId] = useState<string | null>(null);

  const resolved = useMemo(() => {
    if (!target) return null;
    const targetId = target.id || null;
    const targetHandle = target.handle ? target.handle.toLowerCase() : null;
    const isSelf = Boolean(
      (targetId && me && targetId === me.id) ||
        (targetHandle && me && targetHandle === me.handle.toLowerCase()),
    );
    if (isSelf && me) {
      return {
        id: me.id,
        handle: me.handle,
        displayName: meProfile.displayName,
        bio: meProfile.bio,
        status: meProfile.status,
        online: true as boolean | undefined,
        lastSeenAt: null as string | null,
        avatarMediaId: me.avatarMediaId || null,
        profileKeyB64: keyring?.profileKey || null,
        isSelf: true,
        friend: null,
      };
    }

    const friends = friendsQuery.data?.friends || [];
    const friend =
      friends.find(
        (item) =>
          (targetId && item.id === targetId) ||
          (targetHandle && item.handle.toLowerCase() === targetHandle),
      ) || null;
    if (friend) {
      return {
        id: friend.id,
        handle: friend.handle,
        displayName: friend.displayName,
        bio: friend.profileData?.bio || '',
        status: friend.profileData?.status || '',
        online: friend.online as boolean | undefined,
        lastSeenAt: friend.lastSeenAt || null,
        avatarMediaId: friend.avatarMediaId || null,
        profileKeyB64: friend.profileKeyB64,
        isSelf: false,
        friend,
      };
    }

    let memberMatch: { id: string; handle: string; online: boolean; lastSeenAt?: string | null; avatarMediaId?: string | null } | null = null;
    for (const conv of conversationsQuery.data || []) {
      const hit = conv.members.find(
        (member) =>
          (targetId && member.id === targetId) ||
          (targetHandle && member.handle.toLowerCase() === targetHandle),
      );
      if (hit) {
        memberMatch = hit;
        break;
      }
    }
    const id = memberMatch?.id || targetId || '';
    const handle = memberMatch?.handle || target.handle || directory.handleFor(targetId, target.handle);
    const av = directory.avatarFor(id || null, handle);
    return {
      id,
      handle,
      displayName: directory.displayNameFor(id || null, handle),
      bio: '',
      status: '',
      online: memberMatch ? memberMatch.online : undefined,
      lastSeenAt: memberMatch?.lastSeenAt || null,
      avatarMediaId: av.mediaId || memberMatch?.avatarMediaId || null,
      profileKeyB64: av.keyB64,
      isSelf: false,
      friend: null,
    };
  }, [target, me, meProfile, keyring, friendsQuery.data, conversationsQuery.data, directory]);

  const visiblePosts = useMemo<MomentView[]>(() => {
    if (!resolved) return [];
    const queries = queryClient.getQueriesData<MomentView[]>({ queryKey: ['moments'] });
    const byId = new Map<string, MomentView>();
    for (const [, list] of queries) {
      if (!Array.isArray(list)) continue;
      for (const post of list) {
        if (post.kind !== 'moment') continue;
        const matchesId = Boolean(resolved.id && post.authorId === resolved.id);
        const matchesHandle = Boolean(resolved.handle && post.authorHandle.toLowerCase() === resolved.handle.toLowerCase());
        if (matchesId || matchesHandle) {
          byId.set(post.id, post);
        }
      }
    }
    return [...byId.values()]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 6);
  }, [resolved, queryClient]);

  const activeEmbers = useMemo<MomentView[]>(() => {
    if (!resolved) return [];
    const now = Date.now();
    const queries = queryClient.getQueriesData<MomentView[]>({ queryKey: ['moments'] });
    const byId = new Map<string, MomentView>();
    for (const [, list] of queries) {
      if (!Array.isArray(list)) continue;
      for (const post of list) {
        if (post.kind !== 'ember') continue;
        if (post.expiresAt && new Date(post.expiresAt).getTime() <= now) continue;
        const matchesId = Boolean(resolved.id && post.authorId === resolved.id);
        const matchesHandle = Boolean(resolved.handle && post.authorHandle.toLowerCase() === resolved.handle.toLowerCase());
        if (matchesId || matchesHandle) {
          byId.set(post.id, post);
        }
      }
    }
    return [...byId.values()].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [resolved, queryClient]);

  const openChat = async () => {
    if (!resolved?.friend || !keyring || busy) return;
    setBusy('message');
    try {
      const id = await openDirectConversation(resolved.friend, keyring);
      await queryClient.invalidateQueries({ queryKey: ['conversations'] });
      onClose();
      navigate(`/chats/${id}`);
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    } finally {
      setBusy(null);
    }
  };

  const toggleInner = async () => {
    if (!resolved?.friend || busy) return;
    const friend = resolved.friend;
    setBusy('inner');
    try {
      await api(`/friends/${friend.id}/inner`, { method: 'PUT', body: { inner: !friend.innerCircle } });
      await queryClient.invalidateQueries({ queryKey: ['friends'] });
      toast(
        friend.innerCircle
          ? `${friend.displayName} left your Inner Circle.`
          : `${friend.displayName} is now in your Inner Circle.`,
        'success',
      );
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    } finally {
      setBusy(null);
    }
  };

  const sendFriendRequest = async () => {
    if (!resolved?.handle || resolved.handle === 'unknown' || busy) return;
    setBusy('add');
    try {
      await api('/friends/requests', { method: 'POST', body: { handle: resolved.handle } });
      toast(t('profile.requestSent'), 'success');
      await queryClient.invalidateQueries({ queryKey: ['friends'] });
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    } finally {
      setBusy(null);
    }
  };

  const submitReport = async () => {
    if (!resolved?.friend || reportBusy || reportReason.trim().length < 2) return;
    setReportBusy(true);
    try {
      await api('/reports', {
        method: 'POST',
        body: {
          targetUserId: resolved.friend.id,
          reason: reportReason.trim().slice(0, 120),
          details: reportDetails.trim().slice(0, 500),
        },
      });
      toast('Thanks — your report was sent to the Vesten team.', 'success');
      setShowReport(false);
      setReportReason('');
      setReportDetails('');
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    } finally {
      setReportBusy(false);
    }
  };

  const confirmDestructive = async () => {
    if (!resolved?.friend || !confirmKind || busy) return;
    const friend = resolved.friend;
    setBusy(confirmKind);
    try {
      if (confirmKind === 'block') {
        await api(`/blocks/${friend.id}`, { method: 'POST', body: {} });
        toast(`${friend.displayName} was blocked.`, 'success');
      } else {
        await api(`/friends/${friend.id}`, { method: 'DELETE' });
        toast(`${friend.displayName} was removed from your friends.`, 'success');
      }
      setConfirmKind(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['friends'] }),
        queryClient.invalidateQueries({ queryKey: ['blocks'] }),
        queryClient.invalidateQueries({ queryKey: ['conversations'] }),
      ]);
      onClose();
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    } finally {
      setBusy(null);
    }
  };

  const presenceText =
    resolved && !resolved.isSelf
      ? resolved.online
        ? t('chat.onlineNow')
        : resolved.lastSeenAt
          ? t('chat.lastSeen', { time: formatRelativeTime(resolved.lastSeenAt) })
          : resolved.online === false
            ? t('chat.offline')
            : ''
      : '';

  return (
    <>
      <Modal
        open={Boolean(target && resolved)}
        onClose={onClose}
        title={resolved?.displayName || 'Profile'}
        subtitle={resolved ? `@${resolved.handle}` : undefined}
        size="md"
        footer={
          <button type="button" className="btn btn-soft" onClick={onClose}>
            {t('common.close')}
          </button>
        }
      >
        {resolved ? (
          <div className="user-profile-modal">
            <div className="user-profile-head">
              {activeEmbers.length > 0 ? (
                <button
                  type="button"
                  className="ember-tray-ring user-profile-story-ring"
                  onClick={() => setStoryOpenId(activeEmbers[0].id)}
                  aria-label={`View ${resolved.displayName}'s active Ember`}
                >
                  <Avatar
                    name={resolved.displayName}
                    seed={resolved.handle || resolved.id || 'vesten'}
                    size="xl"
                    online={resolved.isSelf ? undefined : resolved.online}
                    mediaId={resolved.avatarMediaId}
                    keyB64={resolved.profileKeyB64}
                  />
                </button>
              ) : (
                <Avatar
                  name={resolved.displayName}
                  seed={resolved.handle || resolved.id || 'vesten'}
                  size="xl"
                  online={resolved.isSelf ? undefined : resolved.online}
                  mediaId={resolved.avatarMediaId}
                  keyB64={resolved.profileKeyB64}
                />
              )}
              <div className="user-profile-meta">
                <div className="friend-name-row">
                  <h3>{resolved.displayName}</h3>
                  {resolved.friend?.innerCircle ? (
                    <span className="inner-pill">
                      <Icon name="star-filled" size={12} /> {t('friends.innerCircle')}
                    </span>
                  ) : null}
                </div>
                <p className="friend-handle">
                  @{resolved.handle}
                  {presenceText ? (
                    <>
                      <span className="dot-sep" aria-hidden="true">·</span>
                      <span className={resolved.online ? 'friend-online' : 'friend-offline'}>{presenceText}</span>
                    </>
                  ) : null}
                </p>
                {resolved.status ? <p className="friend-status">{resolved.status}</p> : null}
                {resolved.bio ? <p className="friend-bio">{resolved.bio}</p> : null}
              </div>
            </div>

            <div className="friend-actions user-profile-actions">
              {resolved.isSelf ? (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    onClose();
                    navigate('/you');
                  }}
                >
                  <Icon name="pencil" size={15} /> {t('profile.editMine')}
                </button>
              ) : resolved.friend ? (
                <>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => void openChat()} disabled={Boolean(busy)}>
                    <Icon name={busy === 'message' ? 'loader' : 'message-circle'} size={15} className={busy === 'message' ? 'spin' : ''} />
                    {t('friends.message')}
                  </button>
                  <button
                    type="button"
                    className={`btn btn-soft btn-sm ${resolved.friend.innerCircle ? 'is-toggled' : ''}`}
                    onClick={() => void toggleInner()}
                    disabled={Boolean(busy)}
                  >
                    <Icon name={resolved.friend.innerCircle ? 'star-filled' : 'star'} size={15} />
                    {resolved.friend.innerCircle ? t('friends.inInnerCircle') : t('friends.innerCircle')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-soft btn-sm"
                    onClick={() =>
                      setSafetyFriend({
                        id: resolved.friend!.id,
                        handle: resolved.friend!.handle,
                        displayName: resolved.friend!.displayName,
                        pubBox: resolved.friend!.pubBox,
                        pubSign: resolved.friend!.pubSign,
                      })
                    }
                  >
                    <Icon name="shield-check" size={15} /> {t('friends.safetyNumber')}
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmKind('unfriend')} disabled={Boolean(busy)}>
                    <Icon name="user-minus" size={15} /> {t('friends.unfriend')}
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm friend-block-btn" onClick={() => setConfirmKind('block')} disabled={Boolean(busy)}>
                    <Icon name="ban" size={15} /> {t('friends.block')}
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowReport((value) => !value)} disabled={Boolean(busy)}>
                    <Icon name="shield-alert" size={15} /> Report
                  </button>
                </>
              ) : resolved.handle && resolved.handle !== 'unknown' && user ? (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => void sendFriendRequest()} disabled={Boolean(busy)}>
                  <Icon name={busy === 'add' ? 'loader' : 'user-plus'} size={15} className={busy === 'add' ? 'spin' : ''} />
                  {t('friends.addFriend')}
                </button>
              ) : null}
            </div>
            {showReport && resolved.friend ? (
              <form
                className="report-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void submitReport();
                }}
              >
                <label className="field">
                  <span className="field-label">Why are you reporting @{resolved.handle}?</span>
                  <input
                    type="text"
                    value={reportReason}
                    onChange={(event) => setReportReason(event.target.value)}
                    placeholder="Harassment, spam, impersonation…"
                    minLength={2}
                    maxLength={120}
                    required
                    disabled={reportBusy}
                  />
                </label>
                <label className="field">
                  <span className="field-label">
                    Details <span className="field-optional">optional</span>
                  </span>
                  <textarea
                    value={reportDetails}
                    onChange={(event) => setReportDetails(event.target.value)}
                    maxLength={500}
                    rows={3}
                    disabled={reportBusy}
                  />
                </label>
                <div className="report-form-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowReport(false)} disabled={reportBusy}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={reportBusy || reportReason.trim().length < 2}>
                    <Icon name={reportBusy ? 'loader' : 'shield-alert'} size={14} className={reportBusy ? 'spin' : ''} />
                    Send report
                  </button>
                </div>
              </form>
            ) : null}

            <section className="user-profile-posts" aria-label={t('profile.posts')}>
              <h4 className="section-label">
                <Icon name="square-pen" size={14} /> {t('profile.posts')}
              </h4>
              {visiblePosts.length === 0 ? (
                <p className="muted-copy">{t('profile.noPosts')}</p>
              ) : (
                <ul className="user-profile-post-list">
                  {visiblePosts.map((post) => (
                    <li key={post.id} className="user-profile-post-item">
                      <div className="user-profile-post-meta">
                        <span className={`post-kind post-kind-${post.kind}`}>
                          <Icon name={post.kind === 'ember' ? 'flame' : 'square-pen'} size={12} />
                          {post.kind === 'ember' ? t('home.ember') : t('home.moment')}
                        </span>
                        <time dateTime={post.createdAt}>{formatRelativeTime(post.createdAt)}</time>
                      </div>
                      <p>{post.text || `${post.attachments.length} attachment${post.attachments.length === 1 ? '' : 's'}`}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        ) : null}
      </Modal>

      <SafetyNumberDialog open={Boolean(safetyFriend)} friend={safetyFriend} onClose={() => setSafetyFriend(null)} />

      <EmberViewerModal embers={activeEmbers} initialId={storyOpenId} onClose={() => setStoryOpenId(null)} />

      <ConfirmDialog
        open={Boolean(confirmKind && resolved?.friend)}
        title={
          confirmKind === 'block'
            ? `Block @${resolved?.handle || ''}?`
            : `Unfriend ${resolved?.displayName || ''}?`
        }
        message={
          confirmKind === 'block' ? (
            <p>They will be removed from your friends and cannot message you or see your posts.</p>
          ) : (
            <p>They will be removed from your friends and cannot start new chats with you.</p>
          )
        }
        confirmLabel={confirmKind === 'block' ? t('friends.block') : t('friends.unfriend')}
        busy={Boolean(busy)}
        onConfirm={() => void confirmDestructive()}
        onClose={() => {
          if (!busy) setConfirmKind(null);
        }}
      />
    </>
  );
}
