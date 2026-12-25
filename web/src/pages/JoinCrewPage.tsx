import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Icon, SpotArt } from '../components/GimpArt';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, getErrorMessage } from '../lib/api';
import { safeDecryptJson, unwrapCrewInviteKey, wrapKeyFor } from '../lib/crypto';

type InvitePreview = {
  id: string;
  conversationId: string;
  wrappedKeyBlob: string;
  meta: { ciphertext: string; nonce: string } | null;
  memberCount: number;
  expiresAt: string;
};

export function JoinCrewPage() {
  const { token } = useParams<{ token: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { keyring } = useAuth();
  const { toast } = useToast();
  const [invite, setInvite] = useState<InvitePreview | null>(null);
  const [crewName, setCrewName] = useState('A Vesten Crew');
  const [crewNote, setCrewNote] = useState('');
  const [crewKey, setCrewKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    if (!token) return;
    const hashParams = new URLSearchParams(location.hash.replace(/^#/, ''));
    const linkSecret = hashParams.get('k') || '';
    if (!linkSecret) {
      setError('This invite link is missing its encryption key fragment.');
      return;
    }
    api<{ invite: InvitePreview }>(`/invites/${encodeURIComponent(token)}`)
      .then((res) => {
        try {
          const decryptedKey = unwrapCrewInviteKey(res.invite.wrappedKeyBlob, linkSecret);
          setCrewKey(decryptedKey);
          if (res.invite.meta) {
            const meta = safeDecryptJson<{ name?: string; note?: string }>(decryptedKey, res.invite.meta);
            if (meta?.name) setCrewName(meta.name);
            if (meta?.note) setCrewNote(meta.note);
          }
          setInvite(res.invite);
        } catch {
          setError('Could not decrypt this Crew invite. Ask a member for a fresh link.');
        }
      })
      .catch((caught) => setError(getErrorMessage(caught)));
  }, [token, location.hash]);

  const join = async () => {
    if (!token || !crewKey || !keyring || joining) return;
    setJoining(true);
    try {
      const wrappedKey = wrapKeyFor(crewKey, keyring.boxPublicKey);
      const res = await api<{ conversationId: string }>(`/invites/${encodeURIComponent(token)}/join`, {
        method: 'POST',
        body: { wrappedKey },
      });
      await queryClient.invalidateQueries({ queryKey: ['conversations'] });
      toast(`Joined ${crewName}.`, 'success');
      navigate(`/chats/${res.conversationId}`, { replace: true });
    } catch (caught) {
      setError(getErrorMessage(caught));
      setJoining(false);
    }
  };

  return (
    <div className="not-found-page">
      <div className="not-found-card">
        <SpotArt name="empty-chats" width={220} />
        <p className="eyebrow">Crew invitation</p>
        {error ? (
          <>
            <h1>Invite unavailable</h1>
            <p className="muted-copy">{error}</p>
            <div className="not-found-actions">
              <Link to="/chats" className="btn btn-primary">
                <Icon name="arrow-left" size={16} /> Back to Chats
              </Link>
            </div>
          </>
        ) : !invite ? (
          <p className="muted-copy">
            <Icon name="loader" size={16} className="spin" /> Unlocking invitation details…
          </p>
        ) : (
          <>
            <h1>Join {crewName}</h1>
            {crewNote ? <p className="muted-copy">{crewNote}</p> : null}
            <p className="muted-copy">
              {invite.memberCount} {invite.memberCount === 1 ? 'member' : 'members'} · Encrypted key stays in this link
            </p>
            <div className="not-found-actions">
              <button type="button" className="btn btn-primary btn-lg" onClick={() => void join()} disabled={joining}>
                {joining ? <Icon name="loader" size={17} className="spin" /> : <Icon name="users-round" size={17} />}
                {joining ? 'Joining…' : 'Join Crew'}
              </button>
              <Link to="/chats" className="btn btn-ghost">
                Not now
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
