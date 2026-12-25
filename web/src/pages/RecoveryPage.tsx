import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { AuthLayout } from '../components/AuthLayout';
import { Icon } from '../components/GimpArt';
import { RecoveryKitDialog } from '../components/RecoveryKitDialog';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { getErrorMessage } from '../lib/api';
import { normalizeHandleInput } from '../lib/format';

export function RecoveryPage() {
  const { status, recoverAccount } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [handle, setHandle] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newCodes, setNewCodes] = useState<string[] | null>(null);
  const [recoveredHandle, setRecoveredHandle] = useState('');

  if (status === 'unlocked' && !busy && !newCodes) return <Navigate to="/" replace />;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const normalizedHandle = normalizeHandleInput(handle);
    if (!normalizedHandle) {
      setError('Enter your handle.');
      return;
    }
    if (code.replace(/[^a-zA-Z0-9]/g, '').length !== 16) {
      setError('Recovery codes have 16 characters, like ABCD-EFGH-JKLM-NPQR.');
      return;
    }
    if (password.length < 10) {
      setError('Choose a new password with at least 10 characters.');
      return;
    }
    if (password !== confirm) {
      setError('The new passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const result = await recoverAccount(normalizedHandle, code, password);
      setRecoveredHandle(normalizedHandle);
      setNewCodes(result.codes);
      setPassword('');
      setConfirm('');
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const finish = () => {
    setNewCodes(null);
    toast('Account recovered. Your old codes no longer work.', 'success');
    navigate('/', { replace: true });
  };

  return (
    <>
      <AuthLayout>
        <div className="auth-card">
          <Link to={status === 'locked' ? '/unlock' : '/auth'} className="text-link back-link">
            <Icon name="arrow-left" size={15} /> Back to sign in
          </Link>
          <div className="auth-card-head">
            <span className="auth-card-stamp">
              <Icon name="key" size={26} />
            </span>
            <h2>Recover your account</h2>
            <p>
              Use one of your saved recovery codes to unlock your encrypted key backup, then choose a new password.
            </p>
          </div>
          {error ? (
            <div className="form-error-banner" role="alert">
              <Icon name="triangle-alert" size={16} />
              <span>{error}</span>
            </div>
          ) : null}
          <form className="form-stack" onSubmit={submit} noValidate>
            <label className="field">
              <span className="field-label">Handle</span>
              <div className="input-prefix">
                <span aria-hidden="true">@</span>
                <input
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="yourhandle"
                  value={handle}
                  onChange={(event) => setHandle(event.target.value)}
                  disabled={busy}
                />
              </div>
            </label>
            <label className="field">
              <span className="field-label">Recovery code</span>
              <input
                type="text"
                autoComplete="one-time-code"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="XXXX-XXXX-XXXX-XXXX"
                value={code}
                onChange={(event) => setCode(event.target.value.toUpperCase())}
                maxLength={24}
                disabled={busy}
                className="mono-input"
              />
              <span className="field-hint">Each code works once. Dashes and spaces are optional.</span>
            </label>
            <label className="field">
              <span className="field-label">New password</span>
              <div className="input-with-action">
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="At least 10 characters"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  disabled={busy}
                />
                <button
                  type="button"
                  className="input-action"
                  onClick={() => setShowPassword((current) => !current)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  <Icon name={showPassword ? 'eye-off' : 'eye'} size={18} />
                </button>
              </div>
            </label>
            <label className="field">
              <span className="field-label">Confirm new password</span>
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="Type it once more"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                disabled={busy}
              />
            </label>
            <button type="submit" className="btn btn-primary btn-full btn-lg" disabled={busy}>
              <Icon name={busy ? 'loader' : 'shield-check'} size={18} className={busy ? 'spin' : ''} />
              {busy ? 'Recovering your keys…' : 'Recover account'}
            </button>
            <p className="auth-fineprint">
              Recovery signs out every other device and replaces all ten codes.
            </p>
          </form>
        </div>
      </AuthLayout>
      <RecoveryKitDialog open={Boolean(newCodes)} codes={newCodes || []} handle={recoveredHandle} onDone={finish} />
    </>
  );
}
