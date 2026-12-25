import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Avatar } from '../components/Avatar';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Icon, type IconName } from '../components/GimpArt';
import { Modal } from '../components/Modal';
import { PasswordPromptDialog } from '../components/PasswordPromptDialog';
import { QrApproveDialog } from '../components/QrApproveDialog';
import { RecoveryKitDialog } from '../components/RecoveryKitDialog';
import { ThemeStudio } from '../components/ThemeStudio';
import { useAuth } from '../context/AuthContext';
import { usePwa } from '../context/PwaContext';
import { useToast } from '../context/ToastContext';
import { useMeProfile } from '../hooks/queries';
import { uploadEncryptedMedia } from '../hooks/useMedia';
import { api, getErrorMessage } from '../lib/api';
import { describeUserAgent } from '../lib/device';
import {
  compareVersions,
  downloadBlob,
  formatBytes,
  formatDate,
  formatDateTime,
  formatRelativeTime,
  normalizeHandleInput,
  validHandleShape,
} from '../lib/format';
import { ISSUES_URL, RELEASES_URL } from '../lib/links';
import { LOCALE_OPTIONS, useI18n, type Locale } from '../lib/i18n';
import { isNative } from '../lib/native';
import { fetchPasskeyConfig, isWebAuthnSupported, listPasskeys, registerPasskey } from '../lib/passkeys';
import {
  disablePush,
  enableNotifications,
  readNotificationState,
  showTestNotification,
  type NotificationState,
} from '../lib/push';
import type { EmailState, SecurityEventItem, SessionItem, UpdateInfo } from '../types';

const EVENT_LABELS: Record<string, string> = {
  account_created: 'Account created',
  login: 'Signed in',
  login_passkey: 'Signed in with passkey',
  login_failed: 'Failed sign-in attempt',
  step_up: 'Password re-confirmed',
  session_revoked: 'Session revoked',
  other_sessions_revoked: 'Other sessions signed out',
  password_changed: 'Password changed',
  password_reset_email: 'Password reset via email',
  email_verified: 'Recovery email verified',
  email_removed: 'Recovery email removed',
  email_reset_requested: 'Password reset requested',
  passkey_added: 'Passkey added',
  passkey_removed: 'Passkey removed',
  recovery_codes_regenerated: 'Recovery codes regenerated',
  recovery_started: 'Account recovery started',
  recovery_completed: 'Account recovered with a recovery code',
  handle_changed: 'Handle changed',
};

const YOU_TABS = [
  { id: 'profile', labelKey: 'settings.tabProfile' },
  { id: 'privacy', labelKey: 'settings.tabPrivacy' },
  { id: 'security', labelKey: 'settings.tabSecurity' },
  { id: 'account', labelKey: 'settings.tabAccount' },
];

function scrollToSection(id: string): void {
  const element = document.getElementById(id);
  if (element) element.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export function YouPage() {
  const {
    user,
    me,
    keyring,
    savedAccounts,
    removeSavedAccount,
    logout,
    refreshMe,
    verifyPassword,
    changePassword,
    regenerateRecoveryCodes,
    updateProfile,
    updateSettings,
    changeHandle,
    deleteAccount,
  } = useAuth();
  const profile = useMeProfile();
  const { locale, setLocale, t } = useI18n();
  const { installAvailable, promptInstall, isStandalone, isIos, updateReady, applyUpdate, online } = usePwa();
  const { toast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const [displayName, setDisplayName] = useState(profile.displayName);
  const [bio, setBio] = useState(profile.bio);
  const [status, setStatus] = useState(profile.status);
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const [handleInput, setHandleInput] = useState(user?.handle || '');
  const [handleBusy, setHandleBusy] = useState(false);
  const [handleError, setHandleError] = useState<string | null>(null);

  const [settingBusy, setSettingBusy] = useState<string | null>(null);

  const [notificationState, setNotificationState] = useState<NotificationState | null>(null);
  const [notificationBusy, setNotificationBusy] = useState<string | null>(null);

  const [emailInput, setEmailInput] = useState('');
  const [emailCode, setEmailCode] = useState('');
  const [emailStepUpOpen, setEmailStepUpOpen] = useState<'add' | 'remove' | null>(null);
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);

  const [pkLabel, setPkLabel] = useState('');
  const [pkStepUpOpen, setPkStepUpOpen] = useState(false);
  const [pkBusy, setPkBusy] = useState(false);
  const [pkError, setPkError] = useState<string | null>(null);
  const [pkSupported, setPkSupported] = useState(false);
  const [pkConfigRpId, setPkConfigRpId] = useState('');
  const [pkEnabled, setPkEnabled] = useState(false);

  const [changePwOpen, setChangePwOpen] = useState(false);
  const [pwCurrent, setPwCurrent] = useState('');
  const [pwNew, setPwNew] = useState('');
  const [pwConfirm, setPwConfirm] = useState('');
  const [pwShow, setPwShow] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);

  const [regenOpen, setRegenOpen] = useState(false);
  const [regenBusy, setRegenBusy] = useState(false);
  const [regenError, setRegenError] = useState<string | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  const [exportOpen, setExportOpen] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const [revokeTarget, setRevokeTarget] = useState<SessionItem | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [revokeOthersOpen, setRevokeOthersOpen] = useState(false);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const scrolledForQuery = useRef<string | null>(null);

  useEffect(() => {
    setDisplayName(profile.displayName);
    setBio(profile.bio);
    setStatus(profile.status);
  }, [profile.displayName, profile.bio, profile.status]);

  useEffect(() => {
    setHandleInput(user?.handle || '');
  }, [user?.handle]);

  useEffect(() => {
    if (!me) void refreshMe();
  }, [me, refreshMe]);

  useEffect(() => {
    let cancelled = false;
    readNotificationState().then((state) => {
      if (!cancelled) setNotificationState(state);
    });
    fetchPasskeyConfig()
      .then((cfg) => {
        if (!cancelled) {
          setPkEnabled(cfg.enabled);
          setPkConfigRpId(cfg.rpId);
          setPkSupported(Boolean(cfg.enabled && isWebAuthnSupported() && !isNative));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (location.hash) {
      const id = location.hash.slice(1);
      window.setTimeout(() => scrollToSection(id), 80);
    }
  }, [location.hash]);

  useEffect(() => {
    const tab = searchParams.get('tab');
    if (tab !== 'privacy' || scrolledForQuery.current === 'privacy') return;
    scrolledForQuery.current = 'privacy';
    window.setTimeout(() => scrollToSection('privacy'), 120);
  }, [searchParams]);

  const sessionsQuery = useQuery({
    queryKey: ['sessions'],
    queryFn: () => api<{ sessions: SessionItem[] }>('/auth/sessions'),
  });
  const eventsQuery = useQuery({
    queryKey: ['security-events'],
    queryFn: () => api<{ events: SecurityEventItem[] }>('/auth/events'),
  });
  const emailQuery = useQuery({
    queryKey: ['email-me'],
    queryFn: () => api<EmailState>('/email/me'),
  });
  const passkeysQuery = useQuery({
    queryKey: ['passkeys'],
    queryFn: listPasskeys,
  });
  const updateQuery = useQuery({
    queryKey: ['update-info'],
    queryFn: () => api<UpdateInfo>('/updates/latest'),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const checkAllUpdates = async () => {
    await updateQuery.refetch();
  };

  const sessions = useMemo(() => sessionsQuery.data?.sessions || [], [sessionsQuery.data]);
  const events = useMemo(() => eventsQuery.data?.events || [], [eventsQuery.data]);
  const emailState = emailQuery.data;
  const passkeys = passkeysQuery.data?.passkeys || [];
  const otherSessionCount = sessions.filter((session) => !session.current).length;
  const latest = updateQuery.data;
  const updateAvailable = Boolean(latest?.version && compareVersions(latest.version, __APP_VERSION__) > 0);
  const handleNormalized = normalizeHandleInput(handleInput);
  const handleChanged = handleNormalized !== (user?.handle || '');
  const handleLocked = Boolean(me?.handleChangeAllowedAt);

  const onAvatarPicked = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !keyring) return;
    if (!file.type.startsWith('image/')) {
      toast('Choose an image file for your avatar.', 'error');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      toast('Avatar images can be up to 4 MB.', 'error');
      return;
    }
    setAvatarBusy(true);
    try {
      const uploaded = await uploadEncryptedMedia(keyring.profileKey, file);
      await api('/me/avatar', { method: 'PUT', body: { mediaId: uploaded.id } });
      await refreshMe();
      toast('Encrypted avatar updated.', 'success');
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    } finally {
      setAvatarBusy(false);
    }
  };

  const removeAvatar = async () => {
    if (avatarBusy) return;
    setAvatarBusy(true);
    try {
      await api('/me/avatar', { method: 'DELETE' });
      await refreshMe();
      toast('Avatar removed.', 'info');
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    } finally {
      setAvatarBusy(false);
    }
  };

  const saveProfile = async (event: FormEvent) => {
    event.preventDefault();
    if (profileBusy) return;
    const trimmedName = displayName.trim();
    if (!trimmedName) {
      setProfileError('Add a display name your friends will recognize.');
      return;
    }
    setProfileBusy(true);
    setProfileError(null);
    try {
      await updateProfile({
        displayName: trimmedName.slice(0, 40),
        bio: bio.trim().slice(0, 160),
        status: status.trim().slice(0, 60),
      });
      toast('Profile updated for your friends.', 'success');
    } catch (caught) {
      setProfileError(getErrorMessage(caught));
    } finally {
      setProfileBusy(false);
    }
  };

  const saveHandle = async (event: FormEvent) => {
    event.preventDefault();
    if (handleBusy) return;
    if (!validHandleShape(handleNormalized)) {
      setHandleError('Handles are 3 to 20 characters: lowercase letters, numbers, or single underscores.');
      return;
    }
    if (!handleChanged) {
      setHandleError('That is already your handle.');
      return;
    }
    setHandleBusy(true);
    setHandleError(null);
    try {
      await changeHandle(handleNormalized);
      toast(`Your handle is now @${handleNormalized}.`, 'success');
      void queryClient.invalidateQueries({ queryKey: ['security-events'] });
    } catch (caught) {
      setHandleError(getErrorMessage(caught));
    } finally {
      setHandleBusy(false);
    }
  };

  const toggleSetting = async (key: 'discoverable' | 'presenceVisible' | 'typingEnabled', label: string) => {
    if (!me || settingBusy) return;
    const next = !me.settings[key];
    setSettingBusy(key);
    try {
      await updateSettings({ [key]: next });
      toast(`${label} turned ${next ? 'on' : 'off'}.`, 'success');
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    } finally {
      setSettingBusy(null);
    }
  };

  const refreshNotificationState = async () => {
    const state = await readNotificationState();
    setNotificationState(state);
    return state;
  };

  const turnOnNotifications = async () => {
    if (notificationBusy) return;
    setNotificationBusy('enable');
    try {
      const result = await enableNotifications();
      await refreshNotificationState();
      if (result.permission === 'unsupported') {
        toast('Notifications are not supported on this device.', 'error');
      } else if (result.permission === 'denied') {
        toast('Notifications are blocked in your settings for Vesten.', 'error');
      } else if (isNative) {
        toast('Notifications are on while Vesten is open.', 'success');
      } else if (result.push === 'enabled') {
        toast('Notifications and background push are on.', 'success');
      } else {
        toast('Alerts are on while Vesten is open.', 'success');
      }
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    } finally {
      setNotificationBusy(null);
    }
  };

  const turnOffPush = async () => {
    if (notificationBusy) return;
    setNotificationBusy('disable');
    try {
      await disablePush();
      await refreshNotificationState();
      toast('Background push was turned off on this device.', 'success');
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    } finally {
      setNotificationBusy(null);
    }
  };

  const sendTest = async () => {
    if (notificationBusy) return;
    setNotificationBusy('test');
    try {
      const shown = await showTestNotification();
      toast(shown ? 'Test notification sent.' : 'Allow notifications first to send a test.', shown ? 'success' : 'error');
    } finally {
      setNotificationBusy(null);
    }
  };

  const startEmailAction = async (kind: 'add' | 'remove') => {
    if (kind === 'add' && !emailInput.trim()) {
      setEmailError('Enter an email address first.');
      return;
    }
    setEmailError(null);
    if (me?.stepUp) {
      await runEmailAction(kind);
    } else {
      setEmailStepUpOpen(kind);
    }
  };

  const runEmailAction = async (kind: 'add' | 'remove', password?: string) => {
    setEmailBusy(true);
    setEmailError(null);
    try {
      if (password) await verifyPassword(password);
      if (kind === 'add') {
        await api('/email/me', { method: 'POST', body: { address: emailInput.trim() } });
        setEmailInput('');
        toast('Confirmation code sent. Check your inbox.', 'success');
      } else {
        await api('/email/me', { method: 'DELETE' });
        toast('Recovery email removed.', 'info');
      }
      setEmailStepUpOpen(null);
      await queryClient.invalidateQueries({ queryKey: ['email-me'] });
      await queryClient.invalidateQueries({ queryKey: ['security-events'] });
    } catch (caught) {
      setEmailError(getErrorMessage(caught));
    } finally {
      setEmailBusy(false);
    }
  };

  const verifyEmailCode = async (event: FormEvent) => {
    event.preventDefault();
    if (!/^\d{6}$/.test(emailCode.trim())) {
      setEmailError('Enter the 6-digit code from your email.');
      return;
    }
    setEmailBusy(true);
    setEmailError(null);
    try {
      await api('/email/me/verify', { method: 'POST', body: { code: emailCode.trim() } });
      setEmailCode('');
      toast('Recovery email verified. Password resets activate after 24 hours.', 'success');
      await queryClient.invalidateQueries({ queryKey: ['email-me'] });
      await queryClient.invalidateQueries({ queryKey: ['security-events'] });
    } catch (caught) {
      setEmailError(getErrorMessage(caught));
    } finally {
      setEmailBusy(false);
    }
  };

  const enrollPasskey = async (password?: string) => {
    if (!keyring) return;
    setPkBusy(true);
    setPkError(null);
    try {
      if (password) await verifyPassword(password);
      const res = await registerPasskey(pkLabel || describeUserAgent(navigator.userAgent), keyring);
      setPkLabel('');
      setPkStepUpOpen(false);
      toast(
        res.hasPrf
          ? 'Passkey added with direct key unlock (PRF).'
          : 'Passkey added for sign-in.',
        'success',
      );
      await queryClient.invalidateQueries({ queryKey: ['passkeys'] });
      await queryClient.invalidateQueries({ queryKey: ['security-events'] });
    } catch (caught) {
      setPkError(getErrorMessage(caught));
    } finally {
      setPkBusy(false);
    }
  };

  const deletePasskey = async (id: string) => {
    if (!me?.stepUp) {
      toast('Confirm your password first (use Change Password or Export, or add a passkey).', 'info');
      return;
    }
    try {
      await api(`/passkeys/${id}`, { method: 'DELETE' });
      toast('Passkey removed.', 'info');
      await queryClient.invalidateQueries({ queryKey: ['passkeys'] });
      await queryClient.invalidateQueries({ queryKey: ['security-events'] });
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    }
  };

  const installApp = async () => {
    const outcome = await promptInstall();
    if (outcome === 'accepted') toast('Vesten was installed on this device.', 'success');
    else if (outcome === 'dismissed') toast('Install dismissed.', 'info');
    else toast('Use your browser menu to install Vesten on this device.', 'info');
  };

  const openChangePassword = () => {
    setPwCurrent('');
    setPwNew('');
    setPwConfirm('');
    setPwShow(false);
    setPwError(null);
    setChangePwOpen(true);
  };

  const submitPassword = async (event: FormEvent) => {
    event.preventDefault();
    if (pwBusy) return;
    if (!pwCurrent) {
      setPwError('Enter your current password.');
      return;
    }
    if (pwNew.length < 10) {
      setPwError('Choose a new password with at least 10 characters.');
      return;
    }
    if (pwNew.length > 200) {
      setPwError('Passwords can be up to 200 characters.');
      return;
    }
    if (pwNew !== pwConfirm) {
      setPwError('The new passwords do not match.');
      return;
    }
    if (pwNew === pwCurrent) {
      setPwError('Choose a password different from your current one.');
      return;
    }
    setPwBusy(true);
    setPwError(null);
    try {
      await changePassword(pwCurrent, pwNew);
      setChangePwOpen(false);
      toast('Password changed. Other sessions were signed out.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
      void queryClient.invalidateQueries({ queryKey: ['security-events'] });
    } catch (caught) {
      setPwError(getErrorMessage(caught));
    } finally {
      setPwBusy(false);
    }
  };

  const confirmRegenerate = async (password: string) => {
    if (regenBusy) return;
    setRegenBusy(true);
    setRegenError(null);
    try {
      const codes = await regenerateRecoveryCodes(password);
      setRecoveryCodes(codes);
      setRegenOpen(false);
      toast('New recovery codes created. Old codes no longer work.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['security-events'] });
    } catch (caught) {
      setRegenError(getErrorMessage(caught));
    } finally {
      setRegenBusy(false);
    }
  };

  const performExport = async () => {
    const data = await api<Record<string, unknown>>('/me/export');
    const fileName = `vesten-export-${user?.handle || 'account'}-${new Date().toISOString().slice(0, 10)}.json`;
    downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' }), fileName);
  };

  const startExport = async () => {
    if (me?.stepUp) {
      setExportBusy(true);
      try {
        await performExport();
        toast('Encrypted data export downloaded.', 'success');
      } catch (caught) {
        toast(getErrorMessage(caught), 'error');
        if ((caught as { code?: string })?.code === 'STEP_UP_REQUIRED') {
          setExportError(null);
          setExportOpen(true);
        }
      } finally {
        setExportBusy(false);
      }
    } else {
      setExportError(null);
      setExportOpen(true);
    }
  };

  const confirmExport = async (password: string) => {
    if (exportBusy) return;
    setExportBusy(true);
    setExportError(null);
    try {
      await verifyPassword(password);
      await performExport();
      setExportOpen(false);
      toast('Encrypted data export downloaded.', 'success');
    } catch (caught) {
      setExportError(getErrorMessage(caught));
    } finally {
      setExportBusy(false);
    }
  };

  const revokeSession = async () => {
    if (!revokeTarget || revoking) return;
    const target = revokeTarget;
    setRevoking(true);
    try {
      await api(`/auth/sessions/${target.id}`, { method: 'DELETE' });
      setRevokeTarget(null);
      if (target.current) {
        await logout();
        queryClient.clear();
        navigate('/auth', { replace: true });
        return;
      }
      toast('Session signed out.', 'success');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['sessions'] }),
        queryClient.invalidateQueries({ queryKey: ['security-events'] }),
      ]);
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    } finally {
      setRevoking(false);
    }
  };

  const revokeOtherSessions = async () => {
    if (revoking) return;
    setRevoking(true);
    try {
      const response = await api<{ ok: boolean; revoked: number }>('/auth/sessions', { method: 'DELETE' });
      setRevokeOthersOpen(false);
      toast(
        response.revoked > 0
          ? `${response.revoked} other ${response.revoked === 1 ? 'session' : 'sessions'} signed out.`
          : 'There were no other sessions to sign out.',
        'success',
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['sessions'] }),
        queryClient.invalidateQueries({ queryKey: ['security-events'] }),
      ]);
    } catch (caught) {
      toast(getErrorMessage(caught), 'error');
    } finally {
      setRevoking(false);
    }
  };

  const openDelete = () => {
    setDeletePassword('');
    setDeleteConfirm('');
    setDeleteError(null);
    setDeleteOpen(true);
  };

  const submitDelete = async (event: FormEvent) => {
    event.preventDefault();
    if (deleteBusy) return;
    if (!deletePassword) {
      setDeleteError('Enter your password to confirm.');
      return;
    }
    if (normalizeHandleInput(deleteConfirm) !== (user?.handle || '').toLowerCase()) {
      setDeleteError('Type your handle exactly to confirm.');
      return;
    }
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await deleteAccount(deletePassword, normalizeHandleInput(deleteConfirm));
      queryClient.clear();
      toast('Your account and encrypted data were deleted.', 'info');
      navigate('/auth', { replace: true });
    } catch (caught) {
      setDeleteError(getErrorMessage(caught));
    } finally {
      setDeleteBusy(false);
    }
  };

  const signOut = async () => {
    await logout();
    queryClient.clear();
    navigate('/auth', { replace: true });
  };

  const notificationPermission = notificationState?.permission || 'default';
  const notificationsGranted = notificationPermission === 'granted';

  const platformAssets = latest?.assets
    ? [
        { label: 'Windows', asset: latest.assets.windows },
        { label: 'macOS', asset: latest.assets.macos },
        { label: 'Linux (.AppImage)', asset: latest.assets.linuxAppImage },
        { label: 'Linux (.deb)', asset: latest.assets.linuxDeb },
        { label: 'Linux (.rpm)', asset: latest.assets.linuxRpm },
        { label: 'Android (.apk)', asset: latest.assets.android },
        { label: 'iOS (.ipa)', asset: latest.assets.ios },
      ].filter((item) => item.asset && item.asset.url)
    : [];

  return (
    <div className="page you-page">
      <section className="page-hero">
        <div className="you-identity">
          <Avatar
            name={profile.displayName || user?.handle || 'You'}
            seed={user?.handle || 'you'}
            size="lg"
            mediaId={me?.avatarMediaId || null}
            keyB64={keyring?.profileKey || null}
          />
          <div>
            <p className="eyebrow">Your space</p>
            <h2 className="page-title">{profile.displayName || user?.handle || 'You'}</h2>
            <p className="page-subtitle">
              @{user?.handle || '…'} · Joined {formatDate(me?.createdAt)}
            </p>
          </div>
        </div>
        <nav className="you-nav" aria-label="Settings sections">
          {YOU_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className="you-nav-btn"
              onClick={() => {
                if (searchParams.has('tab')) {
                  searchParams.delete('tab');
                  setSearchParams(searchParams, { replace: true });
                }
                scrollToSection(tab.id);
              }}
            >
              {tab.id ? t(tab.labelKey) : ''}
            </button>
          ))}
        </nav>
      </section>

      <section className="settings-card" id="profile" aria-labelledby="profile-heading">
        <header className="settings-head">
          <span className="settings-icon" aria-hidden="true">
            <Icon name="user-round" size={19} />
          </span>
          <div>
            <h3 id="profile-heading">{t('settings.profile')}</h3>
            <p>Encrypted on your device. Only friends you share a profile key with can see it.</p>
          </div>
        </header>
        <div className="settings-body">
          <div className="avatar-upload-row">
            <Avatar
              name={profile.displayName || user?.handle || 'You'}
              seed={user?.handle || 'you'}
              size="xl"
              mediaId={me?.avatarMediaId || null}
              keyB64={keyring?.profileKey || null}
            />
            <div className="avatar-upload-copy">
              <strong>Profile photo</strong>
              <p className="muted-copy">Encrypted with your profile key before upload. Max 4 MB.</p>
              <div className="settings-button-row">
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(event) => void onAvatarPicked(event)}
                />
                <button
                  type="button"
                  className="btn btn-soft btn-sm"
                  onClick={() => avatarInputRef.current?.click()}
                  disabled={avatarBusy}
                >
                  <Icon name={avatarBusy ? 'loader' : 'camera'} size={15} className={avatarBusy ? 'spin' : ''} />
                  {me?.avatarMediaId ? 'Replace photo' : 'Upload photo'}
                </button>
                {me?.avatarMediaId ? (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void removeAvatar()} disabled={avatarBusy}>
                    Remove
                  </button>
                ) : null}
              </div>
            </div>
          </div>

          <form className="form-stack settings-subsection" onSubmit={saveProfile} noValidate>
            {profileError ? (
              <div className="form-error-banner" role="alert">
                <Icon name="triangle-alert" size={16} />
                <span>{profileError}</span>
              </div>
            ) : null}
            <label className="field">
              <span className="field-label">Display name</span>
              <input
                type="text"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                placeholder="How friends see you"
                maxLength={40}
                disabled={profileBusy}
              />
            </label>
            <label className="field">
              <span className="field-label">
                Status <span className="field-optional">optional</span>
              </span>
              <input
                type="text"
                value={status}
                onChange={(event) => setStatus(event.target.value)}
                placeholder="What are you up to?"
                maxLength={60}
                disabled={profileBusy}
              />
            </label>
            <label className="field">
              <span className="field-label">
                Bio <span className="field-optional">optional</span>
              </span>
              <textarea
                rows={3}
                value={bio}
                onChange={(event) => setBio(event.target.value)}
                placeholder="A line or two about you"
                maxLength={160}
                disabled={profileBusy}
              />
              <span className="field-hint">{160 - bio.length} characters left</span>
            </label>
            <div className="settings-actions">
              <button type="submit" className="btn btn-primary" disabled={profileBusy}>
                <Icon name={profileBusy ? 'loader' : 'save'} size={16} className={profileBusy ? 'spin' : ''} />
                {profileBusy ? 'Saving…' : t('settings.saveProfile')}
              </button>
            </div>
          </form>

          <form className="form-stack settings-subsection" onSubmit={saveHandle} noValidate>
            <h4 className="settings-subtitle">Handle</h4>
            {handleError ? (
              <div className="form-error-banner" role="alert">
                <Icon name="triangle-alert" size={16} />
                <span>{handleError}</span>
              </div>
            ) : null}
            <label className="field">
              <span className="field-label">Your handle</span>
              <div className="input-prefix">
                <span aria-hidden="true">@</span>
                <input
                  type="text"
                  value={handleInput}
                  onChange={(event) => setHandleInput(event.target.value)}
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={20}
                  disabled={handleBusy || handleLocked}
                />
              </div>
              <span className="field-hint">
                {handleLocked && me?.handleChangeAllowedAt
                  ? `You can change your handle again on ${formatDate(me.handleChangeAllowedAt)}.`
                  : '3 to 20 lowercase letters, numbers, or single underscores.'}
              </span>
            </label>
            <div className="settings-actions">
              <button type="submit" className="btn btn-soft" disabled={handleBusy || handleLocked || !handleChanged}>
                <Icon name={handleBusy ? 'loader' : 'check'} size={16} className={handleBusy ? 'spin' : ''} />
                {handleBusy ? 'Checking…' : t('settings.changeHandle')}
              </button>
            </div>
          </form>
        </div>
      </section>

      <section className="settings-card" id="appearance" aria-labelledby="appearance-heading">
        <header className="settings-head">
          <span className="settings-icon" aria-hidden="true">
            <Icon name="sun" size={19} />
          </span>
          <div>
            <h3 id="appearance-heading">{t('settings.appearance')}</h3>
            <p>{t('settings.appearanceSub')}</p>
          </div>
        </header>
        <div className="settings-body">
          <ThemeStudio />
          <div className="settings-subsection lang-select-row">
            <label className="field">
              <span className="field-label">
                <Icon name="globe" size={15} /> {t('settings.language')}
              </span>
              <select
                value={locale}
                onChange={(event) => {
                  const next = event.target.value as Locale;
                  setLocale(next);
                  toast(`Language updated to ${LOCALE_OPTIONS.find((item) => item.code === next)?.nativeLabel || next}.`, 'success');
                }}
                aria-label={t('settings.language')}
              >
                {LOCALE_OPTIONS.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.nativeLabel} ({item.label})
                  </option>
                ))}
              </select>
              <span className="field-hint">{t('settings.languageHint')}</span>
            </label>
          </div>
        </div>
      </section>

      <section className="settings-card" id="privacy" aria-labelledby="privacy-heading">
        <header className="settings-head">
          <span className="settings-icon" aria-hidden="true">
            <Icon name="shield-check" size={19} />
          </span>
          <div>
            <h3 id="privacy-heading">{t('settings.privacy')}</h3>
            <p>Control who can find you and what friends can see while you are online.</p>
          </div>
        </header>
        <div className="settings-body">
          <div className="toggle-list">
            <div className="toggle-row">
              <div className="toggle-copy">
                <strong>Discoverable by handle</strong>
                <p>When off, new friends cannot search for your handle.</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(me?.settings.discoverable)}
                aria-label="Discoverable by handle"
                className={`switch ${me?.settings.discoverable ? 'is-on' : ''}`}
                onClick={() => void toggleSetting('discoverable', 'Discoverability')}
                disabled={!me || Boolean(settingBusy)}
              >
                <span className="switch-thumb" aria-hidden="true" />
              </button>
            </div>
            <div className="toggle-row">
              <div className="toggle-copy">
                <strong>Show when you&apos;re online</strong>
                <p>Friends see a presence dot on your avatar. Never public.</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(me?.settings.presenceVisible)}
                aria-label="Show when you are online"
                className={`switch ${me?.settings.presenceVisible ? 'is-on' : ''}`}
                onClick={() => void toggleSetting('presenceVisible', 'Presence')}
                disabled={!me || Boolean(settingBusy)}
              >
                <span className="switch-thumb" aria-hidden="true" />
              </button>
            </div>
            <div className="toggle-row">
              <div className="toggle-copy">
                <strong>Send typing indicators</strong>
                <p>Let chat members see &ldquo;typing…&rdquo; while you compose.</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(me?.settings.typingEnabled)}
                aria-label="Send typing indicators"
                className={`switch ${me?.settings.typingEnabled ? 'is-on' : ''}`}
                onClick={() => void toggleSetting('typingEnabled', 'Typing indicators')}
                disabled={!me || Boolean(settingBusy)}
              >
                <span className="switch-thumb" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="settings-card" id="notifications" aria-labelledby="notifications-heading">
        <header className="settings-head">
          <span className="settings-icon" aria-hidden="true">
            <Icon name="bell" size={19} />
          </span>
          <div>
            <h3 id="notifications-heading">{t('settings.notifications')}</h3>
            <p>Gentle alerts without message content or media previews.</p>
          </div>
        </header>
        <div className="settings-body">
          <div className="notification-status">
            <div className="status-pills" aria-label="Notification status">
              <span className={`status-pill status-${notificationPermission}`}>
                Permission: {notificationPermission === 'default' ? 'not asked' : notificationPermission}
              </span>
              {!isNative ? (
                <span className={`status-pill ${notificationState?.subscribed ? 'status-granted' : ''}`}>
                  Background push:{' '}
                  {!notificationState?.pushKeyConfigured
                    ? 'not configured'
                    : notificationState.subscribed
                      ? 'on'
                      : 'off'}
                </span>
              ) : null}
              <span className="status-pill">
                {isNative ? 'Device alerts' : 'Browser alerts'}: {notificationsGranted ? 'on' : 'off'}
              </span>
            </div>
          </div>
          <div className="settings-button-row">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void turnOnNotifications()}
              disabled={Boolean(notificationBusy) || (isNative && notificationsGranted)}
            >
              <Icon name={notificationBusy === 'enable' ? 'loader' : 'bell-ring'} size={16} className={notificationBusy === 'enable' ? 'spin' : ''} />
              {notificationsGranted
                ? isNative
                  ? 'Notifications enabled'
                  : 'Refresh push'
                : 'Enable notifications'}
            </button>
            <button type="button" className="btn btn-soft" onClick={() => void sendTest()} disabled={!notificationsGranted || Boolean(notificationBusy)}>
              <Icon name="bell" size={16} /> Send a test
            </button>
            {!isNative && notificationState?.subscribed ? (
              <button type="button" className="btn btn-ghost" onClick={() => void turnOffPush()} disabled={Boolean(notificationBusy)}>
                <Icon name="x" size={16} /> Turn off push
              </button>
            ) : null}
          </div>
        </div>
      </section>

      <section className="settings-card" id="app" aria-labelledby="app-heading">
        <header className="settings-head">
          <span className="settings-icon" aria-hidden="true">
            <Icon name="download" size={19} />
          </span>
          <div>
            <h3 id="app-heading">{t('settings.app')}</h3>
            <p>Install Vesten and check GitHub Releases for newer builds.</p>
          </div>
        </header>
        <div className="settings-body">
          <div className="install-row">
            <div>
              <strong>{isNative ? 'Vesten native app' : isStandalone ? 'Vesten is installed' : 'Install Vesten'}</strong>
              <p className="muted-copy">
                {isIos && !isStandalone
                  ? 'On iPhone or iPad, tap Share → Add to Home Screen.'
                  : 'Runs in its own window with offline shell support.'}
              </p>
            </div>
            {!isNative && !isStandalone ? (
              <button type="button" className="btn btn-soft" onClick={() => void installApp()} disabled={!installAvailable}>
                <Icon name="download" size={16} /> {installAvailable ? 'Install app' : 'Browser menu'}
              </button>
            ) : (
              <span className="status-pill status-granted">{isNative ? 'Native' : 'Installed'}</span>
            )}
          </div>
          <div className="update-box">
            <div className="update-row">
              <div>
                <strong>Vesten v{__APP_VERSION__}</strong>
                <p className="muted-copy">
                  {!online
                    ? 'Offline. Update checks resume when online.'
                    : updateQuery.isLoading
                      ? 'Checking GitHub Releases...'
                      : updateAvailable
                        ? `Release v${latest?.version} is available.`
                        : latest?.version
                          ? `Up to date (latest v${latest.version}).`
                          : latest?.error || 'No release data available yet.'}
                </p>
              </div>
              <button type="button" className="btn btn-soft btn-sm" onClick={() => void checkAllUpdates()} disabled={updateQuery.isFetching || !online}>
                <Icon name={updateQuery.isFetching ? 'loader' : 'history'} size={15} className={updateQuery.isFetching ? 'spin' : ''} />
                Check now
              </button>
            </div>
            {updateReady ? (
              <div className="settings-note settings-note-update" role="status">
                <Icon name="refresh" size={17} />
                <p>A new app shell was downloaded and is ready.</p>
                <button type="button" className="btn btn-primary btn-sm" onClick={applyUpdate}>
                  Refresh now
                </button>
              </div>
            ) : null}
            {platformAssets.length > 0 ? (
              <div className="platform-download-grid">
                {platformAssets.map((item) => (
                  <a key={item.label} href={item.asset!.url} target="_blank" rel="noreferrer" className="btn btn-soft btn-sm">
                    <Icon name="download" size={14} /> {item.label}
                    <span className="muted-inline">({formatBytes(item.asset!.size)})</span>
                  </a>
                ))}
              </div>
            ) : null}
            <p className="update-foot">
              <a href={RELEASES_URL} target="_blank" rel="noreferrer" className="inline-link">Browse all releases</a>
            </p>
          </div>
        </div>
      </section>

      <section className="settings-card" id="security" aria-labelledby="security-heading">
        <header className="settings-head">
          <span className="settings-icon" aria-hidden="true">
            <Icon name="lock" size={19} />
          </span>
          <div>
            <h3 id="security-heading">{t('settings.security')}</h3>
            <p>Password, optional email, passkeys, recovery codes, sessions, and security log.</p>
          </div>
        </header>
        <div className="settings-body">
          <div className="security-block">
            <div className="security-block-head">
              <div>
                <h4 className="settings-subtitle">Password</h4>
                <p className="muted-copy">Re-wraps your keys on this device and signs out other sessions.</p>
              </div>
              <button type="button" className="btn btn-soft" onClick={openChangePassword}>
                <Icon name="key" size={16} /> Change password
              </button>
            </div>
          </div>

          <div className="security-block">
            <div className="security-block-head">
              <div>
                <h4 className="settings-subtitle">Optional recovery email</h4>
                <p className="muted-copy">
                  {emailState?.verifiedEmail
                    ? `Verified: ${emailState.verifiedEmail}. Used for security alerts and password resets.`
                    : emailState?.configured === false
                      ? 'Email relay is ready in Vesten and will activate once your domain & API key (Resend or SMTP port 587) are configured on the server.'
                      : 'Add an optional address for security alerts and password reset links.'}
                </p>
              </div>
              {emailState?.verifiedEmail ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void startEmailAction('remove')} disabled={emailBusy}>
                  Remove email
                </button>
              ) : null}
            </div>
            {emailError ? (
              <div className="form-error-banner" role="alert">
                <Icon name="triangle-alert" size={16} />
                <span>{emailError}</span>
              </div>
            ) : null}
            {emailState?.configured && !emailState.verifiedEmail && !emailState.pendingEmail ? (
              <div className="inline-action-row">
                <input
                  type="email"
                  value={emailInput}
                  onChange={(event) => setEmailInput(event.target.value)}
                  placeholder="you@example.com"
                  disabled={emailBusy}
                />
                <button type="button" className="btn btn-soft" onClick={() => void startEmailAction('add')} disabled={emailBusy}>
                  <Icon name="mail" size={15} /> Send code
                </button>
              </div>
            ) : null}
            {emailState?.pendingEmail ? (
              <form className="inline-action-row" onSubmit={verifyEmailCode}>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={emailCode}
                  onChange={(event) => setEmailCode(event.target.value.replace(/\D/g, ''))}
                  placeholder={`6-digit code sent to ${emailState.pendingEmail}`}
                  className="mono-input"
                  disabled={emailBusy}
                />
                <button type="submit" className="btn btn-primary" disabled={emailBusy}>
                  <Icon name="mail-check" size={15} /> Verify
                </button>
              </form>
            ) : null}
          </div>

          <div className="security-block">
            <div className="security-block-head">
              <div>
                <h4 className="settings-subtitle">Passkeys</h4>
                <p className="muted-copy">
                  {pkEnabled
                    ? `Bound to ${pkConfigRpId}. Authenticators with PRF can also unlock your encrypted keys directly.`
                    : 'Passkeys are disabled until you finalize your domain.'}
                </p>
              </div>
            </div>
            {pkError ? (
              <div className="form-error-banner" role="alert">
                <Icon name="triangle-alert" size={16} />
                <span>{pkError}</span>
              </div>
            ) : null}
            {pkSupported ? (
              <div className="inline-action-row">
                <input
                  type="text"
                  value={pkLabel}
                  onChange={(event) => setPkLabel(event.target.value)}
                  placeholder="Label (e.g. Laptop or YubiKey)"
                  maxLength={60}
                  disabled={pkBusy}
                />
                <button
                  type="button"
                  className="btn btn-soft"
                  onClick={() => (me?.stepUp ? void enrollPasskey() : setPkStepUpOpen(true))}
                  disabled={pkBusy}
                >
                  <Icon name={pkBusy ? 'loader' : 'fingerprint'} size={15} className={pkBusy ? 'spin' : ''} />
                  Add passkey
                </button>
              </div>
            ) : null}
            {passkeys.length > 0 ? (
              <ul className="session-list">
                {passkeys.map((pk) => (
                  <li key={pk.id} className="session-row">
                    <span className="session-icon" aria-hidden="true">
                      <Icon name="fingerprint" size={18} />
                    </span>
                    <div className="session-copy">
                      <div className="session-title-row">
                        <strong>{pk.label}</strong>
                        {pk.hasPrf ? <span className="current-pill">Key unlock</span> : null}
                      </div>
                      <span className="session-meta">
                        Added {formatDate(pk.createdAt)}
                        {pk.lastUsedAt ? ` · Last used ${formatRelativeTime(pk.lastUsedAt)}` : ''}
                      </span>
                    </div>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => void deletePasskey(pk.id)}>
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          <div className="security-block">
            <div className="security-block-head">
              <div>
                <h4 className="settings-subtitle">Recovery codes</h4>
                <p className="muted-copy">Ten single-use codes. Regenerating immediately invalidates the previous set.</p>
              </div>
              <button
                type="button"
                className="btn btn-soft"
                onClick={() => {
                  setRegenError(null);
                  setRegenOpen(true);
                }}
                disabled={regenBusy}
              >
                <Icon name="fingerprint" size={16} /> Regenerate codes
              </button>
            </div>
          </div>

          <div className="security-block">
            <div className="security-block-head">
              <div>
                <h4 className="settings-subtitle">Active sessions</h4>
                <p className="muted-copy">Sign-in IP addresses are not stored in the server database.</p>
              </div>
              <button
                type="button"
                className="btn btn-soft btn-sm"
                onClick={() => setRevokeOthersOpen(true)}
                disabled={otherSessionCount === 0 || revoking}
              >
                <Icon name="log-out" size={15} /> Sign out others
                {otherSessionCount > 0 ? ` (${otherSessionCount})` : ''}
              </button>
            </div>
            {sessionsQuery.isLoading ? (
              <p className="muted-copy">Loading sessions…</p>
            ) : (
              <ul className="session-list">
                {sessions.map((session) => {
                  const mobile = /iPhone|iPad|iPod|Android|Mobile/i.test(session.userAgent || '');
                  return (
                    <li key={session.id} className={`session-row ${session.current ? 'is-current' : ''}`}>
                      <span className="session-icon" aria-hidden="true">
                        <Icon name={mobile ? 'smartphone' : 'laptop'} size={18} />
                      </span>
                      <div className="session-copy">
                        <div className="session-title-row">
                          <strong>{describeUserAgent(session.userAgent)}</strong>
                          {session.current ? <span className="current-pill">This device</span> : null}
                        </div>
                        <span className="session-meta">
                          {session.ip ? `${session.ip} · ` : ''}Last active {formatRelativeTime(session.lastSeenAt)} · Expires {formatDate(session.expiresAt)}
                        </span>
                      </div>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRevokeTarget(session)} disabled={revoking}>
                        {session.current ? 'Sign out' : 'Revoke'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="security-block">
            <div className="security-block-head">
              <div>
                <h4 className="settings-subtitle">Recent security activity</h4>
                <p className="muted-copy">Last 50 sign-ins and sensitive actions.</p>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void eventsQuery.refetch()} disabled={eventsQuery.isFetching}>
                <Icon name={eventsQuery.isFetching ? 'loader' : 'history'} size={15} className={eventsQuery.isFetching ? 'spin' : ''} />
                Refresh
              </button>
            </div>
            {events.length === 0 ? (
              <p className="muted-copy">No security activity recorded yet.</p>
            ) : (
              <ul className="event-list">
                {events.map((event) => {
                  const meta = event.meta || {};
                  const detail =
                    event.type === 'handle_changed' && meta.from && meta.to
                      ? `@${String(meta.from)} → @${String(meta.to)}`
                      : event.type === 'other_sessions_revoked' && typeof meta.count === 'number'
                        ? `${meta.count} ${meta.count === 1 ? 'session' : 'sessions'}`
                        : '';
                  return (
                    <li key={event.id} className="event-row">
                      <span className="event-dot" aria-hidden="true" />
                      <div className="event-copy">
                        <strong>{EVENT_LABELS[event.type] || event.type.replace(/_/g, ' ')}</strong>
                        <span>
                          {formatDateTime(event.createdAt)}
                          {event.ip ? ` · ${event.ip}` : ''}
                          {event.userAgent ? ` · ${describeUserAgent(event.userAgent)}` : ''}
                        </span>
                        {detail ? <span className="event-detail">{detail}</span> : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </section>

      <section className="settings-card" id="account" aria-labelledby="account-heading">
        <header className="settings-head">
          <span className="settings-icon" aria-hidden="true">
            <Icon name="file-down" size={19} />
          </span>
          <div>
            <h3 id="account-heading">{t('settings.account')}</h3>
            <p>Download your encrypted archive or permanently delete your account.</p>
          </div>
        </header>
        <div className="settings-body">
          <div className="security-block">
            <div className="security-block-head">
              <div>
                <h4 className="settings-subtitle">Export your data</h4>
                <p className="muted-copy">Encrypted JSON snapshot of everything Vesten holds for your account.</p>
              </div>
              <button type="button" className="btn btn-soft" onClick={() => void startExport()} disabled={exportBusy}>
                <Icon name={exportBusy ? 'loader' : 'download'} size={16} className={exportBusy ? 'spin' : ''} />
                Export data
              </button>
            </div>
          </div>

          <div className="danger-zone">
            <div className="danger-copy">
              <h4 className="settings-subtitle">
                <Icon name="triangle-alert" size={16} /> Delete account
              </h4>
              <p>Permanently erases your profile, friendships, chats, Moments, Plans, media, and sessions.</p>
            </div>
            <button type="button" className="btn btn-danger" onClick={openDelete}>
              <Icon name="trash" size={16} /> Delete my account
            </button>
          </div>

          <div className="you-signout-row">
            <button type="button" className="btn btn-ghost" onClick={() => void signOut()}>
              <Icon name="log-out" size={16} /> {t('settings.signOutDevice')}
            </button>
          </div>
        </div>
      </section>

      <section className="settings-card" aria-labelledby="accounts-heading">
        <header className="settings-head">
          <span className="settings-icon" aria-hidden="true">
            <Icon name="users" size={19} />
          </span>
          <div>
            <h3 id="accounts-heading">Accounts &amp; linked devices</h3>
            <p>Switch between saved accounts or pair a desktop app with a QR pairing code.</p>
          </div>
        </header>
        <div className="settings-body">
          <div className="chip-row" style={{ marginBottom: '0.75rem' }}>
            <button type="button" className="btn btn-soft btn-sm" onClick={() => setQrOpen(true)}>
              <Icon name="laptop" size={15} /> Link desktop device
            </button>
            <button
              type="button"
              className="btn btn-soft btn-sm"
              onClick={async () => {
                await logout();
                navigate('/auth');
              }}
            >
              <Icon name="user-plus" size={15} /> Add account
            </button>
          </div>
          {savedAccounts.length > 0 ? (
            <ul className="legal-link-list">
              {savedAccounts.map((entry) => {
                const isCurrent = entry.id === user?.id;
                return (
                  <li key={entry.id} className="legal-link-row" style={{ justifyContent: 'space-between' }}>
                    <span>
                      <strong>@{entry.handle}</strong>
                      <span>{isCurrent ? 'Active on this device' : 'Saved account'}</span>
                    </span>
                    <div className="chip-row">
                      {!isCurrent ? (
                        <button
                          type="button"
                          className="btn btn-soft btn-sm"
                          onClick={async () => {
                            await logout();
                            navigate(`/auth?handle=${encodeURIComponent(entry.handle)}`);
                          }}
                        >
                          Switch
                        </button>
                      ) : null}
                      {!isCurrent ? (
                        <button
                          type="button"
                          className="icon-btn icon-btn-sm"
                          aria-label={`Remove @${entry.handle}`}
                          onClick={() => removeSavedAccount(entry.id)}
                        >
                          <Icon name="x" size={14} />
                        </button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      </section>

      <section className="settings-card settings-card-about" aria-labelledby="about-heading">
        <header className="settings-head">
          <span className="settings-icon" aria-hidden="true">
            <Icon name="shield-check" size={19} />
          </span>
          <div>
            <h3 id="about-heading">{t('settings.about')}</h3>
            <p>How Vesten protects your conversations and the rules of this space.</p>
          </div>
        </header>
        <div className="settings-body">
          <ul className="legal-link-list">
            <li>
              <Link to="/legal/privacy" className="legal-link-row">
                <span><strong>Privacy Policy</strong><span>What Vesten can and cannot see</span></span>
                <Icon name="chevron-right" size={17} />
              </Link>
            </li>
            <li>
              <Link to="/legal/terms" className="legal-link-row">
                <span><strong>Terms of Use</strong><span>The agreement for using Vesten</span></span>
                <Icon name="chevron-right" size={17} />
              </Link>
            </li>
            <li>
              <Link to="/legal/guidelines" className="legal-link-row">
                <span><strong>Community Guidelines</strong><span>Keeping Vesten calm and private</span></span>
                <Icon name="chevron-right" size={17} />
              </Link>
            </li>
            <li>
              <Link to="/legal/security" className="legal-link-row">
                <span><strong>Security &amp; Encryption</strong><span>How end-to-end encryption works</span></span>
                <Icon name="chevron-right" size={17} />
              </Link>
            </li>
            <li>
              <a href={ISSUES_URL} target="_blank" rel="noreferrer" className="legal-link-row">
                <span><strong>Help &amp; reports</strong><span>Reach the operator through GitHub Issues</span></span>
                <Icon name="ban" size={17} />
              </a>
            </li>
          </ul>
        </div>
      </section>

      <QrApproveDialog open={qrOpen} onClose={() => setQrOpen(false)} />
      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title={revokeTarget?.current ? 'Sign out this device?' : 'Revoke this session?'}
        message={<p>This device will need your handle and password to reconnect.</p>}
        confirmLabel={revokeTarget?.current ? 'Sign out' : 'Revoke session'}
        busy={revoking}
        onConfirm={() => void revokeSession()}
        onClose={() => { if (!revoking) setRevokeTarget(null); }}
      />
      <QrApproveDialog open={qrOpen} onClose={() => setQrOpen(false)} />
      <ConfirmDialog
        open={revokeOthersOpen}
        title="Sign out other devices?"
        message={<p>Signs out {otherSessionCount} other active sessions immediately.</p>}
        confirmLabel="Sign out others"
        busy={revoking}
        onConfirm={() => void revokeOtherSessions()}
        onClose={() => { if (!revoking) setRevokeOthersOpen(false); }}
      />
      <PasswordPromptDialog
        open={Boolean(emailStepUpOpen)}
        title="Confirm it's you"
        message={emailStepUpOpen === 'add' ? 'Confirm your password to link an optional recovery email.' : 'Confirm your password to remove your recovery email.'}
        confirmLabel="Continue"
        busy={emailBusy}
        error={emailError}
        onConfirm={(pw) => emailStepUpOpen && void runEmailAction(emailStepUpOpen, pw)}
        onClose={() => { if (!emailBusy) setEmailStepUpOpen(null); }}
      />
      <PasswordPromptDialog
        open={pkStepUpOpen}
        title="Confirm it's you"
        message="Confirm your password before adding a passkey."
        confirmLabel="Add passkey"
        busy={pkBusy}
        error={pkError}
        onConfirm={(pw) => void enrollPasskey(pw)}
        onClose={() => { if (!pkBusy) setPkStepUpOpen(false); }}
      />
      <PasswordPromptDialog
        open={regenOpen}
        title="Regenerate recovery codes"
        message="Confirm your password to create ten new single-use recovery codes."
        confirmLabel="Create new codes"
        busy={regenBusy}
        error={regenError}
        onConfirm={(password) => void confirmRegenerate(password)}
        onClose={() => { if (!regenBusy) { setRegenOpen(false); setRegenError(null); } }}
      />
      <PasswordPromptDialog
        open={exportOpen}
        title="Confirm it's you"
        message="Re-enter your password to export your encrypted account data."
        confirmLabel="Verify & export"
        busy={exportBusy}
        error={exportError}
        onConfirm={(password) => void confirmExport(password)}
        onClose={() => { if (!exportBusy) { setExportOpen(false); setExportError(null); } }}
      />
      {recoveryCodes ? (
        <RecoveryKitDialog open={Boolean(recoveryCodes)} codes={recoveryCodes} handle={user?.handle} onDone={() => setRecoveryCodes(null)} />
      ) : null}

      <Modal
        open={changePwOpen}
        onClose={() => (pwBusy ? undefined : setChangePwOpen(false))}
        title="Change password"
        size="sm"
        dismissible={!pwBusy}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setChangePwOpen(false)} disabled={pwBusy}>Cancel</button>
            <button type="submit" form="change-password-form" className="btn btn-primary" disabled={pwBusy || !pwCurrent || !pwNew || !pwConfirm}>
              <Icon name={pwBusy ? 'loader' : 'key'} size={16} className={pwBusy ? 'spin' : ''} />
              {pwBusy ? 'Re-wrapping…' : 'Change password'}
            </button>
          </>
        }
      >
        <form id="change-password-form" className="form-stack" onSubmit={submitPassword} noValidate>
          {pwError ? <div className="form-error-banner" role="alert"><Icon name="triangle-alert" size={16} /><span>{pwError}</span></div> : null}
          <label className="field">
            <span className="field-label">Current password</span>
            <input type="password" autoComplete="current-password" value={pwCurrent} onChange={(e) => setPwCurrent(e.target.value)} disabled={pwBusy} autoFocus />
          </label>
          <label className="field">
            <span className="field-label">New password</span>
            <div className="input-with-action">
              <input type={pwShow ? 'text' : 'password'} autoComplete="new-password" value={pwNew} onChange={(e) => setPwNew(e.target.value)} disabled={pwBusy} />
              <button type="button" className="input-action" onClick={() => setPwShow((c) => !c)} aria-label="Toggle password visibility">
                <Icon name={pwShow ? 'eye-off' : 'eye'} size={18} />
              </button>
            </div>
          </label>
          <label className="field">
            <span className="field-label">Confirm new password</span>
            <input type={pwShow ? 'text' : 'password'} autoComplete="new-password" value={pwConfirm} onChange={(e) => setPwConfirm(e.target.value)} disabled={pwBusy} />
          </label>
        </form>
      </Modal>

      <Modal
        open={deleteOpen}
        onClose={() => (deleteBusy ? undefined : setDeleteOpen(false))}
        title="Delete your Vesten account?"
        size="md"
        dismissible={!deleteBusy}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setDeleteOpen(false)} disabled={deleteBusy}>Keep my account</button>
            <button type="submit" form="delete-account-form" className="btn btn-danger" disabled={deleteBusy || !deletePassword || !deleteConfirm.trim()}>
              <Icon name={deleteBusy ? 'loader' : 'trash'} size={16} className={deleteBusy ? 'spin' : ''} />
              {deleteBusy ? 'Deleting…' : 'Permanently delete'}
            </button>
          </>
        }
      >
        <form id="delete-account-form" className="form-stack" onSubmit={submitDelete} noValidate>
          {deleteError ? <div className="form-error-banner" role="alert"><Icon name="triangle-alert" size={16} /><span>{deleteError}</span></div> : null}
          <div className="delete-warning">
            <Icon name="shield-alert" size={19} />
            <div>
              <strong>Everything tied to @{user?.handle} will be erased.</strong>
              <p>This cannot be undone by you or by Vesten.</p>
            </div>
          </div>
          <label className="field">
            <span className="field-label">Your password</span>
            <input type="password" autoComplete="current-password" value={deletePassword} onChange={(e) => setDeletePassword(e.target.value)} disabled={deleteBusy} autoFocus />
          </label>
          <label className="field">
            <span className="field-label">Type <code className="inline-code">@{user?.handle}</code> to confirm</span>
            <input type="text" autoCapitalize="none" autoComplete="off" spellCheck={false} value={deleteConfirm} onChange={(e) => setDeleteConfirm(e.target.value)} disabled={deleteBusy} />
          </label>
        </form>
      </Modal>
    </div>
  );
}
