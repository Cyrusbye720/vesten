import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { AuthLayout } from '../components/AuthLayout';
import { Icon } from '../components/GimpArt';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ApiError, getErrorMessage } from '../lib/api';
import { normalizeHandleInput } from '../lib/format';
import { useI18n } from '../lib/i18n';

export function UnlockScreen() {
  const { status, user, unlock, logout } = useAuth();
  const { t } = useI18n();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (status === 'anonymous') return <Navigate to="/auth" replace />;
  if (status === 'unlocked') return <Navigate to="/" replace />;
  if (status === 'loading' || !user) return null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!password) {
      setError('Enter your password to unlock your keys.');
      return;
    }
    setBusy(true);
    try {
      await unlock(password);
      toast('Vault unlocked. Welcome back.', 'success');
      navigate('/', { replace: true });
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        setError('That password did not unlock your keys. Try again or use a recovery code.');
      } else {
        setError(getErrorMessage(caught));
      }
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    await logout();
    navigate('/auth', { replace: true });
  };

  return (
    <AuthLayout>
      <div className="auth-card unlock-card">
        <span className="auth-card-stamp">
          <Icon name="lock" size={26} />
        </span>
        <h2>Welcome back, @{normalizeHandleInput(user.handle)}</h2>
        <p className="unlock-copy">{t('auth.lockedSubtitle')}</p>
        {error ? (
          <div className="form-error-banner" role="alert">
            <Icon name="triangle-alert" size={16} />
            <span>{error}</span>
          </div>
        ) : null}
        <form className="form-stack" onSubmit={submit} noValidate>
          <label className="field">
            <span className="field-label">Password</span>
            <div className="input-with-action">
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                autoFocus
                placeholder="Your password"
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
          <button type="submit" className="btn btn-primary btn-full btn-lg" disabled={busy}>
            <Icon name={busy ? 'loader' : 'lock'} size={18} className={busy ? 'spin' : ''} />
            {busy ? 'Unlocking your keys…' : t('auth.unlockBtn')}
          </button>
        </form>
        <div className="unlock-options">
          <Link to="/recover" className="btn btn-soft btn-full">
            <Icon name="key" size={17} /> Use a recovery code
          </Link>
          <button type="button" className="btn btn-ghost btn-full" onClick={signOut} disabled={busy}>
            <Icon name="log-out" size={16} /> Sign out of this account
          </button>
        </div>
      </div>
    </AuthLayout>
  );
}
