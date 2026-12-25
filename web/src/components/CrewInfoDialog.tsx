import { useEffect, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Avatar } from './Avatar';
import { ConfirmDialog } from './ConfirmDialog';
import { Icon } from './GimpArt';
import { Modal } from './Modal';
import { useAuth } from '../context/AuthContext';
import { useProfileModal } from '../context/ProfileModalContext';
import { useToast } from '../context/ToastContext';
import { useDirectory, useFriendsData } from '../hooks/queries';
import { api, getErrorMessage } from '../lib/api';
import { addCrewMember, updateCrewMeta } from '../lib/chat';
import { wrapCrewInviteKey } from '../lib/crypto';
import { formatDate } from '../lib/format';
import { publicOrigin } from '../lib/native';
import type { ConversationView, CrewInviteItem } from '../types';

type CrewInfoDialogProps = {
  open: boolean;
  onClose: () => void;
  conversation: ConversationView;
  onLeft: () => void;
};

export function CrewInfoDialog({ open, onClose, conversation, onLeft }: CrewInfoDialogProps) {
  const { user } = useAuth();
  const { openProfile } = useProfileModal();
  const { toast } = useToast();
  const directory = useDirectory();
  const friendsQuery = useFriendsData();
  const queryClient = useQueryClient();
  const [name, setName] = useState(conversation.title);
  const [note, setNote] = useState(conversation.crewNote);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [memberBusyId, setMemberBusyId] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [freshInviteUrl, setFreshInviteUrl] = useState<string | null>(null);

  const isOwner = conversation.role === 'owner';

  const invitesQuery = useQuery({
    queryKey: ['crew-invites', conversation.id],
    enabled: open,
    queryFn: () => api<{ invites: CrewInviteItem[] }>(`/crews/${conversation.id}/invites`),
  });

  useEffect(() => {
    if (open) {
      setName(conversation.title);
      setNote(conversation.crewNote);
      setError(null);
      setSaving(false);
      setAddingId(null);
      setMemberBusyId(null);
      setConfirmLeave(false);
      setLeaving(false);
      setFreshInviteUrl(null);
    }
  }, [open, conversation.id, conversation.title, conversation.crewNote]);

  const memberIds = new Set(conversation.members.map((member) => member.id));
  const candidates = (friendsQuery.data?.friends || []).filter((friend) => !memberIds.has(friend.id));

  const saveMeta = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Give your Crew a name.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await updateCrewMeta(conversation.id, conversation.keyB64, { name: trimmed, note: note.trim() });
      await queryClient.invalidateQueries({ queryKey: ['conversations'] });
      toast('Crew details updated.', 'success');
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const addMember = async (friendId: string) => {
    if (addingId) return;
    const friend = candidates.find((item) => item.id === friendId);
    if (!friend) return;
    setAddingId(friendId);
    try {
      await addCrewMember(conversation.id, friend, conversation.keyB64);
      await queryClient.invalidateQueries({ queryKey: ['conversations'] });
      toast(`${friend.displayName} was added to the Crew.`, 'success');
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    } finally {
      setAddingId(null);
    }
  };

  const removeMember = async (targetId: string, label: string) => {
    if (!isOwner || memberBusyId) return;
    setMemberBusyId(targetId);
    try {
      await api(`/crews/${conversation.id}/members/${targetId}`, { method: 'DELETE' });
      await queryClient.invalidateQueries({ queryKey: ['conversations'] });
      toast(`${label} was removed from the Crew.`, 'success');
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    } finally {
      setMemberBusyId(null);
    }
  };

  const transferOwner = async (targetId: string, label: string) => {
    if (!isOwner || memberBusyId) return;
    setMemberBusyId(targetId);
    try {
      await api(`/crews/${conversation.id}/members/${targetId}/role`, { method: 'PUT', body: {} });
      await queryClient.invalidateQueries({ queryKey: ['conversations'] });
      toast(`${label} is now the Crew owner.`, 'success');
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    } finally {
      setMemberBusyId(null);
    }
  };

  const createInvite = async () => {
    if (inviteBusy) return;
    setInviteBusy(true);
    try {
      const { linkSecret, wrappedKeyBlob } = wrapCrewInviteKey(conversation.keyB64);
      const res = await api<{ id: string; token: string }>(`/crews/${conversation.id}/invites`, {
        method: 'POST',
        body: { wrappedKeyBlob, maxUses: 10, expiresHours: 168 },
      });
      const url = `${publicOrigin}/join/${res.token}#k=${linkSecret}`;
      setFreshInviteUrl(url);
      await navigator.clipboard?.writeText(url).catch(() => undefined);
      await queryClient.invalidateQueries({ queryKey: ['crew-invites', conversation.id] });
      toast('Encrypted invite link created and copied.', 'success');
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    } finally {
      setInviteBusy(false);
    }
  };

  const revokeInvite = async (inviteId: string) => {
    try {
      await api(`/crews/${conversation.id}/invites/${inviteId}`, { method: 'DELETE' });
      await queryClient.invalidateQueries({ queryKey: ['crew-invites', conversation.id] });
      toast('Invite link revoked.', 'info');
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    }
  };

  const leaveCrew = async () => {
    if (leaving) return;
    setLeaving(true);
    try {
      await api(`/crews/${conversation.id}/members/me`, { method: 'DELETE' });
      await queryClient.invalidateQueries({ queryKey: ['conversations'] });
      setConfirmLeave(false);
      onClose();
      toast('You left the Crew.', 'success');
      onLeft();
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
      setLeaving(false);
    }
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={conversation.title || 'Crew'}
        subtitle={`Crew · ${conversation.members.length} ${conversation.members.length === 1 ? 'member' : 'members'}`}
        size="md"
        dismissible={!saving && !leaving}
        footer={
          <>
            <button type="button" className="btn btn-danger" onClick={() => setConfirmLeave(true)} disabled={saving || leaving}>
              <Icon name="log-out" size={16} /> Leave Crew
            </button>
            <button type="button" className="btn btn-soft" onClick={onClose} disabled={saving || leaving}>
              Done
            </button>
          </>
        }
      >
        <div className="crew-info">
          <form className="form-stack crew-meta-form" onSubmit={saveMeta} noValidate>
            <div className="field">
              <label className="field-label" htmlFor="crew-name">
                Crew name
              </label>
              <input
                id="crew-name"
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={40}
                disabled={saving}
                placeholder="Crew name"
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="crew-note">
                Note <span className="field-optional">optional</span>
              </label>
              <input
                id="crew-note"
                type="text"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                maxLength={160}
                disabled={saving}
                placeholder="What's this Crew for?"
              />
            </div>
            {error ? (
              <div className="form-error-banner" role="alert">
                <Icon name="triangle-alert" size={16} />
                <span>{error}</span>
              </div>
            ) : null}
            <div className="crew-meta-actions">
              <button type="submit" className="btn btn-soft btn-sm" disabled={saving}>
                <Icon name={saving ? 'loader' : 'save'} size={15} className={saving ? 'spin' : ''} />
                {saving ? 'Saving…' : 'Save changes'}
              </button>
              <span className="field-hint">Names and notes are encrypted with this Crew&apos;s key.</span>
            </div>
          </form>

          <section className="crew-section" aria-label="Encrypted invite links">
            <div className="crew-section-head">
              <h3 className="section-label">
                <Icon name="link" size={15} /> Invite link
              </h3>
              <button type="button" className="btn btn-soft btn-sm" onClick={() => void createInvite()} disabled={inviteBusy}>
                <Icon name={inviteBusy ? 'loader' : 'plus'} size={14} className={inviteBusy ? 'spin' : ''} />
                New link
              </button>
            </div>
            <p className="muted-copy">
              The Crew key rides in the link&apos;s <code className="inline-code">#k=</code> fragment, so the server never sees it.
            </p>
            {freshInviteUrl ? (
              <div className="invite-link-box">
                <code>{freshInviteUrl}</code>
                <button
                  type="button"
                  className="btn btn-soft btn-sm"
                  onClick={() => {
                    void navigator.clipboard?.writeText(freshInviteUrl);
                    toast('Invite link copied.', 'success');
                  }}
                >
                  <Icon name="copy" size={14} /> Copy
                </button>
              </div>
            ) : null}
            {(invitesQuery.data?.invites || []).length > 0 ? (
              <ul className="crew-invite-list">
                {invitesQuery.data!.invites.map((invite) => (
                  <li key={invite.id} className="crew-invite-row">
                    <span>
                      {invite.uses}/{invite.maxUses} uses · Expires {formatDate(invite.expiresAt)}
                    </span>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => void revokeInvite(invite.id)}>
                      Revoke
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>

          <section className="crew-section" aria-label="Crew members">
            <h3 className="section-label">
              <Icon name="users-round" size={15} /> Members
            </h3>
            <ul className="crew-member-list">
              {conversation.members.map((member) => {
                const isMe = member.id === user?.id;
                const memberName = directory.displayNameFor(member.id, member.handle);
                const av = directory.avatarFor(member.id, member.handle);
                return (
                  <li key={member.id} className="crew-member">
                    <button
                      type="button"
                      className="profile-trigger"
                      onClick={() => openProfile({ id: member.id, handle: member.handle })}
                      aria-label={`View ${memberName}'s profile`}
                    >
                      <Avatar
                        name={memberName}
                        seed={member.handle}
                        size="sm"
                        online={isMe ? undefined : member.online}
                        mediaId={av.mediaId}
                        keyB64={av.keyB64}
                      />
                    </button>
                    <button
                      type="button"
                      className="crew-member-copy profile-text-trigger"
                      onClick={() => openProfile({ id: member.id, handle: member.handle })}
                    >
                      <strong>
                        {memberName} {isMe ? <span className="post-you">You</span> : null}
                      </strong>
                      <span>@{member.handle}</span>
                    </button>
                    {member.role === 'owner' ? <span className="role-pill">Owner</span> : null}
                    {isOwner && !isMe ? (
                      <div className="crew-member-actions">
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => void transferOwner(member.id, memberName)}
                          disabled={Boolean(memberBusyId)}
                          title="Make owner"
                        >
                          Make owner
                        </button>
                        <button
                          type="button"
                          className="icon-btn icon-btn-sm"
                          onClick={() => void removeMember(member.id, memberName)}
                          disabled={Boolean(memberBusyId)}
                          aria-label={`Remove ${memberName}`}
                        >
                          <Icon name="user-x" size={15} />
                        </button>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="crew-section" aria-label="Add friends to this Crew">
            <h3 className="section-label">
              <Icon name="user-plus" size={15} /> Add a friend
            </h3>
            {candidates.length === 0 ? (
              <p className="muted-copy">All of your friends are already in this Crew.</p>
            ) : (
              <ul className="crew-candidate-list">
                {candidates.map((friend) => (
                  <li key={friend.id} className="crew-member">
                    <button
                      type="button"
                      className="profile-trigger"
                      onClick={() => openProfile({ id: friend.id, handle: friend.handle })}
                      aria-label={`View ${friend.displayName}'s profile`}
                    >
                      <Avatar
                        name={friend.displayName}
                        seed={friend.handle}
                        size="sm"
                        online={friend.online}
                        mediaId={friend.avatarMediaId || null}
                        keyB64={friend.profileKeyB64}
                      />
                    </button>
                    <button
                      type="button"
                      className="crew-member-copy profile-text-trigger"
                      onClick={() => openProfile({ id: friend.id, handle: friend.handle })}
                    >
                      <strong>{friend.displayName}</strong>
                      <span>@{friend.handle}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-soft btn-sm"
                      onClick={() => void addMember(friend.id)}
                      disabled={Boolean(addingId)}
                    >
                      <Icon name={addingId === friend.id ? 'loader' : 'plus'} size={15} className={addingId === friend.id ? 'spin' : ''} />
                      Add
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </Modal>
      <ConfirmDialog
        open={confirmLeave}
        title="Leave this Crew?"
        message={
          <p>
            You&apos;ll stop receiving new messages from this Crew, and it will disappear from your chat list. Other
            members can add you back later.
          </p>
        }
        confirmLabel="Leave Crew"
        busy={leaving}
        onConfirm={() => void leaveCrew()}
        onClose={() => setConfirmLeave(false)}
      />
    </>
  );
}
