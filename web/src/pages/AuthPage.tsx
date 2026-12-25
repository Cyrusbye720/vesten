import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { AuthLayout } from '../components/AuthLayout';
import { HearthMark, Icon, InkDivider } from '../components/GimpArt';
import { RecoveryKitDialog } from '../components/RecoveryKitDialog';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ApiError, api, getErrorFields, getErrorMessage } from '../lib/api';
import { normalizeHandleInput, validHandleShape } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { isNative } from '../lib/native';
import { fetchPasskeyConfig, isWebAuthnSupported } from '../lib/passkeys';

type Mode = 'signin' | 'signup';

export function AuthPage() {
  const { status, login, loginWithPasskey, register } = useAuth();
  const { t } = useI18n();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>('signin');
  const [handle, setHandle] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [passkeysOn, setPasskeysOn] = useState(false);
  const [emailOn, setEmailOn] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [registeredHandle, setRegisteredHandle] = useState('');
  const [handleCheck, setHandleCheck] = useState<{ state: 'idle' | 'checking' | 'ok' | 'taken'; note?: string }>({
    state: 'idle',
  });

  useEffect(() => {
    let active = true;
    fetchPasskeyConfig()
      .then((cfg) => {
        if (active) setPasskeysOn(Boolean(cfg.enabled && isWebAuthnSupported() && !isNative));
      })
      .catch(() => undefined);
    api<{ configured: boolean }>('/email/status')
      .then((res) => {
        if (active) setEmailOn(Boolean(res.configured));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (mode !== 'signup') {
      setHandleCheck({ state: 'idle' });
      return;
    }
    const normalized = normalizeHandleInput(handle);
    if (!normalized) {
      setHandleCheck({ state: 'idle' });
      return;
    }
    if (!validHandleShape(normalized)) {
      setHandleCheck({ state: 'taken', note: 'Use 3 to 20 letters, numbers, or single underscores.' });
      return;
    }
    setHandleCheck({ state: 'checking' });
    const timer = window.setTimeout(() => {
      api<{ available: boolean; reason?: string }>(`/auth/handle-available?handle=${encodeURIComponent(normalized)}`)
        .then((res) => {
          setHandleCheck(
            res.available ? { state: 'ok', note: 'Available!' } : { state: 'taken', note: res.reason || 'Unavailable' },
          );
        })
        .catch(() => setHandleCheck({ state: 'idle' }));
    }, 320);
    return () => window.clearTimeout(timer);
  }, [handle, mode]);

  if (status === 'unlocked' && !busy && !recoveryCodes) return <Navigate to="/" replace />;
  if (status === 'locked' && !recoveryCodes) return <Navigate to="/unlock" replace />;

  const switchMode = (next: Mode) => {
    setMode(next);
    setFormError(null);
    setFieldErrors({});
  };

  const validateSignUp = (): boolean => {
    const errors: Record<string, string[]> = {};
    const normalized = normalizeHandleInput(handle);
    if (!validHandleShape(normalized)) {
      errors.handle = ['Use 3 to 20 lowercase letters, numbers, or single underscores.'];
    }
    if (!displayName.trim()) errors.displayName = ['Add a display name your friends will recognize.'];
    if (displayName.trim().length > 40) errors.displayName = ['Display names can be up to 40 characters.'];
    if (password.length < 10) errors.password = ['Use at least 10 characters for your password.'];
    else if (password.length > 200) errors.password = ['Passwords can be up to 200 characters.'];
    if (confirm !== password) errors.confirm = ['Passwords do not match.'];
    if (!agree) errors.agree = ['Please review and accept the Terms, Privacy Policy, and Guidelines.'];
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSignIn = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});
    const normalized = normalizeHandleInput(handle);
    if (!normalized) {
      setFieldErrors({ handle: ['Enter your handle.'] });
      return;
    }
    if (!password) {
      setFieldErrors({ password: ['Enter your password.'] });
      return;
    }
    setBusy(true);
    try {
      await login(normalized, password);
      toast('Welcome back.', 'success');
      navigate('/', { replace: true });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setFormError('That handle and password combination did not work.');
      } else {
        setFormError(getErrorMessage(error));
        setFieldErrors(getErrorFields(error));
      }
    } finally {
      setBusy(false);
    }
  };

  const handlePasskeySignIn = async () => {
    if (busy || passkeyBusy) return;
    setFormError(null);
    setPasskeyBusy(true);
    try {
      const normalized = normalizeHandleInput(handle);
      const outcome = await loginWithPasskey(normalized || undefined);
      if (outcome === 'unlocked') {
        toast('Welcome back.', 'success');
        navigate('/', { replace: true });
      } else {
        toast('Passkey verified. Enter your password to decrypt your keys on this device.', 'info');
        navigate('/unlock', { replace: true });
      }
    } catch (error) {
      setFormError(getErrorMessage(error));
    } finally {
      setPasskeyBusy(false);
    }
  };

  const handleSignUp = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    if (!validateSignUp()) return;
    setBusy(true);
    try {
      const normalized = normalizeHandleInput(handle);
      const result = await register({ handle: normalized, password, displayName });
      setRegisteredHandle(normalized);
      setRecoveryCodes(result.codes);
      setPassword('');
      setConfirm('');
    } catch (error) {
      setFormError(getErrorMessage(error));
      setFieldErrors(getErrorFields(error));
    } finally {
      setBusy(false);
    }
  };

  const finishRecoveryKit = () => {
    setRecoveryCodes(null);
    toast('Welcome to Vesten. Your account is ready.', 'success');
    navigate('/', { replace: true });
  };

  const passwordStrength =
    password.length === 0 ? 0 : password.length < 10 ? 1 : password.length < 14 ? 2 : password.length < 18 ? 3 : 4;
  const strengthLabels = ['', 'Too short', 'Okay', 'Strong', 'Very strong'];

  return (
    <>
      <AuthLayout>
        <div className={`auth-card auth-card-${mode}`}>
          <div className="auth-card-head">
            <span className="auth-card-stamp">
              <HearthMark size={40} animated />
            </span>
            <h2>{mode === 'signin' ? t('auth.welcomeBack') : t('auth.createTitle')}</h2>
            <p>
              {mode === 'signin'
                ? 'Step back inside with your handle and password or passkey.'
                : 'Claim a handle and create a passphrase. Your private keys stay on this device.'}
            </p>
          </div>

          <div className="segmented" role="tablist" aria-label="Account access">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signin'}
              className={mode === 'signin' ? 'is-active' : ''}
              onClick={() => switchMode('signin')}
              disabled={busy || passkeyBusy}
            >
              {t('auth.signIn')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              className={mode === 'signup' ? 'is-active' : ''}
              onClick={() => switchMode('signup')}
              disabled={busy || passkeyBusy}
            >
              {t('auth.createAccount')}
            </button>
          </div>

          {formError ? (
            <div className="form-error-banner" role="alert">
              <Icon name="triangle-alert" size={16} />
              <span>{formError}</span>
            </div>
          ) : null}

          {mode === 'signin' ? (
            <form className="form-stack auth-form-anim" onSubmit={handleSignIn} noValidate key="signin">
              {passkeysOn ? (
                <>
                  <button
                    type="button"
                    className="btn btn-soft btn-full btn-lg"
                    onClick={() => void handlePasskeySignIn()}
                    disabled={busy || passkeyBusy}
                  >
                    {passkeyBusy ? (
                      <Icon name="loader" size={18} className="spin" />
                    ) : (
                      <Icon name="fingerprint" size={19} />
                    )}
                    {passkeyBusy ? 'Waiting for passkey…' : 'Sign in with passkey'}
                  </button>
                  <InkDivider className="ink-divider-compact" />
                </>
              ) : null}
              <label className="field">
                <span className="field-label">Handle</span>
                <div className="input-prefix">
                  <span aria-hidden="true">@</span>
                  <input
                    type="text"
                    name="handle"
                    autoComplete="username webauthn"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="yourhandle"
                    value={handle}
                    onChange={(event) => setHandle(event.target.value)}
                    aria-invalid={Boolean(fieldErrors.handle)}
                    disabled={busy || passkeyBusy}
                  />
                </div>
                {fieldErrors.handle ? <span className="field-error">{fieldErrors.handle[0]}</span> : null}
              </label>
              <label className="field">
                <span className="field-label">Password</span>
                <div className="input-with-action">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    name="password"
                    autoComplete="current-password"
                    placeholder="Your password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    aria-invalid={Boolean(fieldErrors.password)}
                    disabled={busy || passkeyBusy}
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
                {fieldErrors.password ? <span className="field-error">{fieldErrors.password[0]}</span> : null}
              </label>
              <button type="submit" className="btn btn-primary btn-full btn-lg" disabled={busy || passkeyBusy}>
                {busy ? <Icon name="loader" size={18} className="spin" /> : <Icon name="arrow-right" size={18} />}
                {busy ? 'Unlocking your keys…' : 'Sign in'}
              </button>
              <div className="auth-inline-links">
                <Link to="/recover" className="text-link">
                  <Icon name="key" size={15} /> Forgot password? Recover account
                </Link>
                {emailOn ? (
                  <Link to="/reset-password" className="text-link">
                    <Icon name="mail" size={15} /> Reset via optional email
                  </Link>
                ) : null}
              </div>
            </form>
          ) : (
            <form className="form-stack auth-form-anim" onSubmit={handleSignUp} noValidate key="signup">
              <div className="field-row">
                <label className="field">
                  <span className="field-label">Handle</span>
                  <div className="input-prefix">
                    <span aria-hidden="true">@</span>
                    <input
                      type="text"
                      name="handle"
                      autoComplete="username"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="yourhandle"
                      maxLength={20}
                      value={handle}
                      onChange={(event) => setHandle(event.target.value)}
                      aria-invalid={Boolean(fieldErrors.handle)}
                      disabled={busy}
                    />
                  </div>
                  {fieldErrors.handle ? (
                    <span className="field-error">{fieldErrors.handle[0]}</span>
                  ) : handleCheck.state === 'ok' ? (
                    <span className="field-ok">
                      <Icon name="check" size={13} /> {handleCheck.note}
                    </span>
                  ) : handleCheck.state === 'taken' ? (
                    <span className="field-error">{handleCheck.note}</span>
                  ) : handleCheck.state === 'checking' ? (
                    <span className="field-hint">Checking…</span>
                  ) : null}
                </label>
                <label className="field">
                  <span className="field-label">Display name</span>
                  <input
                    type="text"
                    name="displayName"
                    autoComplete="nickname"
                    placeholder="Your name"
                    maxLength={40}
                    value={displayName}
                    onChange={(event) => setDisplayName(event.target.value)}
                    aria-invalid={Boolean(fieldErrors.displayName)}
                    disabled={busy}
                  />
                  {fieldErrors.displayName ? <span className="field-error">{fieldErrors.displayName[0]}</span> : null}
                </label>
              </div>
              <label className="field">
                <span className="field-label">Password</span>
                <div className="input-with-action">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    name="new-password"
                    autoComplete="new-password"
                    placeholder="At least 10 characters"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    aria-invalid={Boolean(fieldErrors.password)}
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
                {password.length > 0 ? (
                  <div className="strength-meter" aria-live="polite">
                    <div className="strength-bars">
                      {[1, 2, 3, 4].map((step) => (
                        <span
                          key={step}
                          className={`strength-bar ${passwordStrength >= step ? `is-level-${passwordStrength}` : ''}`}
                        />
                      ))}
                    </div>
                    <span className="strength-label">{strengthLabels[passwordStrength]}</span>
                  </div>
                ) : null}
                {fieldErrors.password ? (
                  <span className="field-error">{fieldErrors.password[0]}</span>
                ) : (
                  <span className="field-hint">A passphrase of unrelated words works well. Length matters.</span>
                )}
              </label>
              <label className="field">
                <span className="field-label">Confirm password</span>
                <input
                  type={showPassword ? 'text' : 'password'}
                  name="confirm-password"
                  autoComplete="new-password"
                  placeholder="Type it once more"
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  aria-invalid={Boolean(fieldErrors.confirm)}
                  disabled={busy}
                />
                {fieldErrors.confirm ? <span className="field-error">{fieldErrors.confirm[0]}</span> : null}
              </label>
              <label className="check-row check-row-top">
                <input
                  type="checkbox"
                  checked={agree}
                  onChange={(event) => setAgree(event.target.checked)}
                  disabled={busy}
                  aria-invalid={Boolean(fieldErrors.agree)}
                />
                <span>
                  I&apos;m at least 13, and I agree to the{' '}
                  <Link to="/legal/terms" target={isNative ? undefined : '_blank'} rel={isNative ? undefined : 'noreferrer'}>
                    Terms
                  </Link>
                  ,{' '}
                  <Link to="/legal/privacy" target={isNative ? undefined : '_blank'} rel={isNative ? undefined : 'noreferrer'}>
                    Privacy Policy
                  </Link>
                  , and{' '}
                  <Link to="/legal/guidelines" target={isNative ? undefined : '_blank'} rel={isNative ? undefined : 'noreferrer'}>
                    Community Guidelines
                  </Link>
                  .
                </span>
              </label>
              {fieldErrors.agree ? <span className="field-error">{fieldErrors.agree[0]}</span> : null}
              <button type="submit" className="btn btn-primary btn-full btn-lg" disabled={busy}>
                {busy ? <Icon name="loader" size={18} className="spin" /> : <Icon name="flame" size={18} />}
                {busy ? 'Creating your private keys…' : 'Create account'}
              </button>
              <p className="auth-fineprint">
                No email or phone required. You&apos;ll get 10 offline recovery codes on the next screen, and you can
                optionally add an email or passkey later in Settings.
              </p>
            </form>
          )}
        </div>
        <p className="auth-panel-note">
          <Icon name="shield-check" size={15} /> End-to-end encrypted with libsodium.{' '}
          <Link to="/legal/security" target={isNative ? undefined : '_blank'} rel={isNative ? undefined : 'noreferrer'}>
            How Vesten protects you
          </Link>
        </p>
      </AuthLayout>
      <RecoveryKitDialog
        open={Boolean(recoveryCodes)}
        codes={recoveryCodes || []}
        handle={registeredHandle}
        onDone={finishRecoveryKit}
      />
    </>
  );
}
