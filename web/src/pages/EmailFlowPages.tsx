import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AuthLayout } from '../components/AuthLayout';
import { Icon } from '../components/GimpArt';
import { RecoveryKitDialog } from '../components/RecoveryKitDialog';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, getErrorMessage } from '../lib/api';
import {
  createKeyRing,
  deriveMaster,
  encryptProfile,
  generateRecoveryKit,
  initCrypto,
  newSalt,
  wrapKeyFor,
  wrapKeyRing,
} from '../lib/crypto';
import { persistUnlockedKeyRing } from '../lib/storage';
import { isNative, setNativeToken } from '../lib/native';

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [state, setState] = useState<'working' | 'ok' | 'error'>(token ? 'working' : 'error');
  const [message, setMessage] = useState(token ? 'Confirming your email…' : 'Missing confirmation token.');

  useEffect(() => {
    if (!token) return;
    api<{ ok: boolean; maskedEmail: string }>('/email/verify-link', { method: 'POST', body: { token } })
      .then((res) => {
        setState('ok');
        setMessage(`Your recovery email (${res.maskedEmail}) is verified. Password resets activate after a 24-hour cooldown.`);
      })
      .catch((error) => {
        setState('error');
        setMessage(getErrorMessage(error));
      });
  }, [token]);

  return (
    <AuthLayout>
      <div className="auth-card">
        <div className="auth-card-head">
          <span className="auth-card-stamp">
            <Icon name={state === 'ok' ? 'mail-check' : state === 'error' ? 'triangle-alert' : 'loader'} size={28} className={state === 'working' ? 'spin' : ''} />
          </span>
          <h2>{state === 'ok' ? 'Email confirmed' : state === 'error' ? 'Could not confirm email' : 'Confirming email'}</h2>
          <p>{message}</p>
        </div>
        <Link to="/" className="btn btn-primary btn-full">
          <Icon name="arrow-right" size={17} /> Return to Vesten
        </Link>
      </div>
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const navigate = useNavigate();
  const { refreshMe } = useAuth();
  const { toast } = useToast();
  const [address, setAddress] = useState('');
  const [sentNote, setSentNote] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [ackKeyReset, setAckKeyReset] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [resetHandle, setResetHandle] = useState('');

  const requestReset = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!address.trim()) {
      setError('Enter the verified email linked to your account.');
      return;
    }
    setBusy(true);
    try {
      const res = await api<{ message: string }>('/email/reset/request', {
        method: 'POST',
        body: { address: address.trim() },
      });
      setSentNote(res.message);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const completeReset = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (password.length < 10) {
      setError('Choose a new password with at least 10 characters.');
      return;
    }
    if (password !== confirm) {
      setError('The new passwords do not match.');
      return;
    }
    if (!ackKeyReset) {
      setError('Confirm that you understand older encrypted messages cannot be recovered without a recovery code.');
      return;
    }
    setBusy(true);
    try {
      await initCrypto();
      const salt = newSalt();
      const { authKey, wrapKey } = await deriveMaster(password, salt);
      const ring = createKeyRing();
      const profileEnv = encryptProfile(ring.profileKey, { displayName: '', bio: '', status: '' });
      const selfWrappedKey = wrapKeyFor(ring.profileKey, ring.boxPublicKey);
      const keyBackup = wrapKeyRing(ring, wrapKey);
      const kit = generateRecoveryKit(ring);
      const res = await api<{ user: { id: string; handle: string }; token?: string }>('/email/reset/complete', {
        method: 'POST',
        body: {
          token,
          authKey,
          kdfSalt: salt,
          pubBox: ring.boxPublicKey,
          pubSign: ring.signPublicKey,
          keyBackup,
          profile: { ciphertext: profileEnv.ciphertext, nonce: profileEnv.nonce },
          selfWrappedKey,
          recoveryCodes: kit.entries,
          confirmKeyReset: true,
        },
      });
      if (isNative && res.token) await setNativeToken(res.token);
      await persistUnlockedKeyRing(ring, wrapKey);
      setResetHandle(res.user.handle);
      setCodes(kit.codes);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const finish = async () => {
    setCodes(null);
    await refreshMe();
    toast('Password reset with fresh encryption keys.', 'success');
    navigate('/', { replace: true });
  };

  return (
    <>
      <AuthLayout>
        <div className="auth-card">
          <Link to="/auth" className="text-link back-link">
            <Icon name="arrow-left" size={15} /> Back to sign in
          </Link>
          <div className="auth-card-head">
            <span className="auth-card-stamp">
              <Icon name="mail" size={26} />
            </span>
            <h2>{token ? 'Set a new password' : 'Reset via optional email'}</h2>
            <p>
              {token
                ? 'Because Vesten is end-to-end encrypted, resetting without a recovery code starts a fresh key ring.'
                : 'If you have a recovery code, use that instead to keep your existing encrypted history intact.'}
            </p>
          </div>
          {error ? (
            <div className="form-error-banner" role="alert">
              <Icon name="triangle-alert" size={16} />
              <span>{error}</span>
            </div>
          ) : null}
          <div className="form-error-banner" role="note">
            <Icon name="triangle-alert" size={16} />
            <span>
              Warning: email reset creates new encryption keys. Old chats, Moments, your avatar, and unshared friend details become unreadable. If you know your password, change it in Settings instead. If you have a recovery code, use that to keep everything.
            </span>
          </div>
          {!token ? (
            sentNote ? (
              <div className="settings-note" role="status">
                <Icon name="mail-check" size={18} />
                <p>{sentNote}</p>
              </div>
            ) : (
              <form className="form-stack" onSubmit={requestReset} noValidate>
                <label className="field">
                  <span className="field-label">Verified email</span>
                  <input
                    type="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={address}
                    onChange={(event) => setAddress(event.target.value)}
                    disabled={busy}
                  />
                </label>
                <button type="submit" className="btn btn-primary btn-full btn-lg" disabled={busy}>
                  {busy ? <Icon name="loader" size={18} className="spin" /> : <Icon name="mail" size={18} />}
                  {busy ? 'Sending…' : 'Send reset link'}
                </button>
                <Link to="/recover" className="btn btn-soft btn-full">
                  <Icon name="key" size={16} /> Use a recovery code instead
                </Link>
              </form>
            )
          ) : (
            <form className="form-stack" onSubmit={completeReset} noValidate>
              <label className="field">
                <span className="field-label">New password</span>
                <input
                  type="password"
                  autoComplete="new-password"
                  placeholder="At least 10 characters"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  disabled={busy}
                />
              </label>
              <label className="field">
                <span className="field-label">Confirm new password</span>
                <input
                  type="password"
                  autoComplete="new-password"
                  placeholder="Repeat your new password"
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  disabled={busy}
                />
              </label>
              <label className="check-row check-row-top">
                <input
                  type="checkbox"
                  checked={ackKeyReset}
                  onChange={(event) => setAckKeyReset(event.target.checked)}
                  disabled={busy}
                />
                <span>I understand resetting via email creates new encryption keys and older encrypted messages remain locked.</span>
              </label>
              <button type="submit" className="btn btn-primary btn-full btn-lg" disabled={busy}>
                {busy ? <Icon name="loader" size={18} className="spin" /> : <Icon name="shield-check" size={18} />}
                {busy ? 'Resetting…' : 'Reset password & keys'}
              </button>
            </form>
          )}
        </div>
      </AuthLayout>
      <RecoveryKitDialog open={Boolean(codes)} codes={codes || []} handle={resetHandle} onDone={() => void finish()} />
    </>
  );
}
