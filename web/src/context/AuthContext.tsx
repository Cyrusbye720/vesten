import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api, getErrorMessage } from '../lib/api';
import {
  KeyRing,
  ProfileData,
  createKeyRing,
  deriveMaster,
  encryptProfile,
  generateRecoveryKit,
  hashRecoveryCode,
  initCrypto,
  newSalt,
  normalizeRecoveryCode,
  recoverKeyRing,
  wrapKeyFor,
  wrapKeyRing,
  unwrapKeyRing,
} from '../lib/crypto';
import { clearChatCache } from '../lib/chatCache';
import { clearMediaCache } from '../lib/mediaCache';
import {
  clearPersistedKeyRing,
  listSavedAccounts,
  loadUnlockedKeyRing,
  persistUnlockedKeyRing,
  removeAccountSlot,
  saveAccountSlot,
  type StoredAccount,
} from '../lib/storage';
import { clearNativeToken, initNative, isNative, setNativeToken } from '../lib/native';
import { authenticateWithPasskey } from '../lib/passkeys';
import type { MeUser, SessionUser } from '../types';

export type AuthStatus = 'loading' | 'anonymous' | 'locked' | 'unlocked';

type AuthContextValue = {
  status: AuthStatus;
  user: SessionUser | null;
  me: MeUser | null;
  keyring: KeyRing | null;
  authKey: string | null;
  savedAccounts: StoredAccount[];
  sessionEndedNotice: string | null;
  dismissSessionEnded: () => void;
  removeSavedAccount: (idOrHandle: string) => void;
  register: (input: { handle: string; password: string; displayName: string }) => Promise<{ codes: string[] }>;
  login: (handle: string, password: string) => Promise<void>;
  loginWithPasskey: (handle?: string) => Promise<'unlocked' | 'locked'>;
  unlock: (password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<MeUser | null>;
  verifyPassword: (password: string) => Promise<string>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  regenerateRecoveryCodes: (currentPassword: string) => Promise<string[]>;
  recoverAccount: (handle: string, code: string, newPassword: string) => Promise<{ codes: string[] }>;
  deleteAccount: (currentPassword: string, confirmHandle: string) => Promise<void>;
  updateProfile: (profile: ProfileData) => Promise<void>;
  updateSettings: (settings: Partial<MeUser['settings']>) => Promise<void>;
  changeHandle: (handle: string) => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

type LoginResponse = {
  user: SessionUser;
  keyBackup: string;
  kdfSalt: string;
  clientIp?: string;
  token?: string;
};

const LAST_IP_PREFIX = 'vesten.lastIp.';

function readLastLoginIp(handle: string): string | undefined {
  try {
    const value = window.localStorage.getItem(`${LAST_IP_PREFIX}${handle.trim().toLowerCase()}`);
    return value && value.trim() ? value.trim() : undefined;
  } catch {
    return undefined;
  }
}

function storeLastLoginIp(handle: string, ip: string | undefined): void {
  if (!ip || !ip.trim()) return;
  try {
    window.localStorage.setItem(`${LAST_IP_PREFIX}${handle.trim().toLowerCase()}`, ip.trim());
  } catch {
    void 0;
  }
}

type SessionTokenResponse = {
  user: SessionUser;
  token?: string;
};

function cleanDisplayName(value: string, fallback: string): string {
  const trimmed = value.trim();
  return (trimmed || fallback).slice(0, 40);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<SessionUser | null>(null);
  const [me, setMe] = useState<MeUser | null>(null);
  const [keyring, setKeyring] = useState<KeyRing | null>(null);
  const [authKey, setAuthKey] = useState<string | null>(null);
  const [savedAccounts, setSavedAccounts] = useState<StoredAccount[]>(() => listSavedAccounts());
  const [sessionEndedNotice, setSessionEndedNotice] = useState<string | null>(null);

  const dismissSessionEnded = useCallback(() => setSessionEndedNotice(null), []);

  const removeSavedAccount = useCallback((idOrHandle: string) => {
    setSavedAccounts(removeAccountSlot(idOrHandle));
  }, []);

  useEffect(() => {
    if (!user) return;
    setSavedAccounts(
      saveAccountSlot({
        id: user.id,
        handle: user.handle,
        displayName: user.handle,
      }),
    );
  }, [user]);

  const resetLocalState = useCallback(() => {
    setUser(null);
    setMe(null);
    setKeyring(null);
    setAuthKey(null);
    setStatus('anonymous');
    void clearPersistedKeyRing();
    void clearChatCache();
    void clearMediaCache();
    void clearNativeToken();
  }, []);

  const storeNativeSession = useCallback(async (response: { token?: string }) => {
    if (!isNative) return;
    if (!response.token) throw new Error('This device session could not be started. Please try again.');
    await setNativeToken(response.token);
  }, []);

  const refreshMe = useCallback(async (): Promise<MeUser | null> => {
    try {
      const response = await api<{ user: MeUser }>('/me');
      setMe(response.user);
      setUser({ id: response.user.id, handle: response.user.handle });
      return response.user;
    } catch (error) {
      if ((error as { status?: number })?.status === 401) resetLocalState();
      return null;
    }
  }, [resetLocalState]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await initNative();
        await initCrypto();
        const session = await api<{ authenticated: boolean; user?: SessionUser }>('/auth/session');
        if (cancelled) return;
        if (!session.authenticated || !session.user) {
          void clearNativeToken();
          setStatus('anonymous');
          return;
        }
        const savedRing = await loadUnlockedKeyRing();
        if (cancelled) return;
        setUser(session.user);
        if (!savedRing) {
          setStatus('locked');
          return;
        }
        setKeyring(savedRing);
        setStatus('unlocked');
        const meResponse = await api<{ user: MeUser }>('/me');
        if (cancelled) return;
        setMe(meResponse.user);
        setUser({ id: meResponse.user.id, handle: meResponse.user.handle });
      } catch (err) {
        const statusCode = (err as { status?: number })?.status;
        if (cancelled) return;
        if (statusCode === 401) {
          setStatus('anonymous');
        } else {
          const fallbackRing = await loadUnlockedKeyRing();
          if (cancelled) return;
          if (fallbackRing) {
            setKeyring(fallbackRing);
            setStatus('unlocked');
          } else {
            setStatus('locked');
          }
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onUnauthorized = () => {
      if (user || status === 'unlocked' || status === 'locked') {
        setSessionEndedNotice(
          'Your session ended because your password was changed or this device was signed out. Sign in again to continue.',
        );
      }
      resetLocalState();
    };
    window.addEventListener('hearth:unauthorized', onUnauthorized);
    window.addEventListener('hearth:session-revoked', onUnauthorized);
    return () => {
      window.removeEventListener('hearth:unauthorized', onUnauthorized);
      window.removeEventListener('hearth:session-revoked', onUnauthorized);
    };
  }, [resetLocalState, user, status]);

  const finishLogin = useCallback(
    async (response: LoginResponse, wrapKey: string) => {
      const ring = unwrapKeyRing(response.keyBackup, wrapKey);
      await storeNativeSession(response);
      await persistUnlockedKeyRing(ring, wrapKey);
      setKeyring(ring);
      setUser(response.user);
      setStatus('unlocked');
      setAuthKey(null);
      await refreshMe();
    },
    [refreshMe, storeNativeSession],
  );

  const register = useCallback(
    async (input: { handle: string; password: string; displayName: string }) => {
      await initCrypto();
      const handle = input.handle.trim().toLowerCase();
      const salt = newSalt();
      const { authKey: newAuthKey, wrapKey } = await deriveMaster(input.password, salt);
      const ring = createKeyRing();
      const displayName = cleanDisplayName(input.displayName, handle);
      const profileEnvelope = encryptProfile(ring.profileKey, { displayName, bio: '', status: '' });
      const selfWrappedKey = wrapKeyFor(ring.profileKey, ring.boxPublicKey);
      const keyBackup = wrapKeyRing(ring, wrapKey);
      const kit = generateRecoveryKit(ring);
      const response = await api<SessionTokenResponse>('/auth/register', {
        method: 'POST',
        body: {
          handle,
          authKey: newAuthKey,
          kdfSalt: salt,
          pubBox: ring.boxPublicKey,
          pubSign: ring.signPublicKey,
          keyBackup,
          profile: { ciphertext: profileEnvelope.ciphertext, nonce: profileEnvelope.nonce },
          selfWrappedKey,
          recoveryCodes: kit.entries,
        },
      });
      await storeNativeSession(response);
      await persistUnlockedKeyRing(ring, wrapKey);
      setKeyring(ring);
      setAuthKey(newAuthKey);
      setUser(response.user);
      setStatus('unlocked');
      await refreshMe();
      return { codes: kit.codes };
    },
    [refreshMe, storeNativeSession],
  );

  const login = useCallback(
    async (rawHandle: string, password: string) => {
      await initCrypto();
      const handle = rawHandle.trim().toLowerCase();
      const prelogin = await api<{ salt: string }>(`/auth/prelogin?handle=${encodeURIComponent(handle)}`);
      const { authKey: derivedAuthKey, wrapKey } = await deriveMaster(password, prelogin.salt);
      const previousIp = readLastLoginIp(handle);
      const response = await api<LoginResponse>('/auth/login', {
        method: 'POST',
        body: { handle, authKey: derivedAuthKey, ...(previousIp ? { previousIp } : {}) },
      });
      storeLastLoginIp(handle, response.clientIp);
      await finishLogin(response, wrapKey);
      setAuthKey(derivedAuthKey);
    },
    [finishLogin],
  );

  const loginWithPasskey = useCallback(
    async (rawHandle?: string): Promise<'unlocked' | 'locked'> => {
      const handle = rawHandle?.trim().toLowerCase() || undefined;
      const result = await authenticateWithPasskey(handle);
      await storeNativeSession(result);
      setUser(result.user);
      setAuthKey(null);
      if (result.keyring && result.wrapKey) {
        await persistUnlockedKeyRing(result.keyring, result.wrapKey);
        setKeyring(result.keyring);
        setStatus('unlocked');
        await refreshMe();
        return 'unlocked';
      }
      setKeyring(null);
      setStatus('locked');
      return 'locked';
    },
    [refreshMe, storeNativeSession],
  );

  const unlock = useCallback(
    async (password: string) => {
      if (!user) throw new Error('No account is waiting to be unlocked.');
      await initCrypto();
      const prelogin = await api<{ salt: string }>(`/auth/prelogin?handle=${encodeURIComponent(user.handle)}`);
      const { authKey: derivedAuthKey, wrapKey } = await deriveMaster(password, prelogin.salt);
      const previousIp = readLastLoginIp(user.handle);
      const response = await api<LoginResponse>('/auth/login', {
        method: 'POST',
        body: { handle: user.handle, authKey: derivedAuthKey, ...(previousIp ? { previousIp } : {}) },
      });
      storeLastLoginIp(user.handle, response.clientIp);
      await finishLogin(response, wrapKey);
      setAuthKey(derivedAuthKey);
    },
    [finishLogin, user],
  );

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST', body: {} });
    } catch {
      void 0;
    }
    resetLocalState();
  }, [resetLocalState]);

  const verifyPassword = useCallback(
    async (password: string): Promise<string> => {
      if (!user) throw new Error('Please sign in again.');
      await initCrypto();
      const prelogin = await api<{ salt: string }>(`/auth/prelogin?handle=${encodeURIComponent(user.handle)}`);
      const { authKey: derivedAuthKey } = await deriveMaster(password, prelogin.salt);
      await api('/auth/step-up', { method: 'POST', body: { authKey: derivedAuthKey } });
      setAuthKey(derivedAuthKey);
      setMe((current) => (current ? { ...current, stepUp: true } : current));
      return derivedAuthKey;
    },
    [user],
  );

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      if (!keyring) throw new Error('Your keys are locked.');
      await verifyPassword(currentPassword);
      const salt = newSalt();
      const { authKey: newAuthKey, wrapKey: newWrapKey } = await deriveMaster(newPassword, salt);
      const keyBackup = wrapKeyRing(keyring, newWrapKey);
      await api('/auth/password', {
        method: 'PUT',
        body: { authKey: newAuthKey, kdfSalt: salt, keyBackup },
      });
      await persistUnlockedKeyRing(keyring, newWrapKey);
      setAuthKey(newAuthKey);
      await refreshMe();
    },
    [keyring, refreshMe, verifyPassword],
  );

  const regenerateRecoveryCodes = useCallback(
    async (currentPassword: string): Promise<string[]> => {
      if (!keyring) throw new Error('Your keys are locked.');
      await verifyPassword(currentPassword);
      const kit = generateRecoveryKit(keyring);
      await api('/auth/recovery-codes', { method: 'PUT', body: { codes: kit.entries } });
      return kit.codes;
    },
    [keyring, verifyPassword],
  );

  const recoverAccount = useCallback(
    async (rawHandle: string, rawCode: string, newPassword: string): Promise<{ codes: string[] }> => {
      await initCrypto();
      const handle = rawHandle.trim().toLowerCase();
      const code = normalizeRecoveryCode(rawCode);
      if (code.length !== 16) throw new Error('Recovery codes are 16 characters long.');
      const started = await api<{ resetToken: string; wrappedBackup: string }>('/auth/recovery/start', {
        method: 'POST',
        body: { handle, codeHash: hashRecoveryCode(code) },
      });
      const recoveredRing = recoverKeyRing(started.wrappedBackup, code);
      const salt = newSalt();
      const { authKey: newAuthKey, wrapKey } = await deriveMaster(newPassword, salt);
      const keyBackup = wrapKeyRing(recoveredRing, wrapKey);
      const kit = generateRecoveryKit(recoveredRing);
      const response = await api<SessionTokenResponse>('/auth/recovery/complete', {
        method: 'POST',
        body: {
          resetToken: started.resetToken,
          authKey: newAuthKey,
          kdfSalt: salt,
          keyBackup,
          recoveryCodes: kit.entries,
        },
      });
      await storeNativeSession(response);
      await persistUnlockedKeyRing(recoveredRing, wrapKey);
      setKeyring(recoveredRing);
      setAuthKey(newAuthKey);
      setUser(response.user);
      setStatus('unlocked');
      await refreshMe();
      return { codes: kit.codes };
    },
    [refreshMe, storeNativeSession],
  );

  const deleteAccount = useCallback(
    async (currentPassword: string, confirmHandle: string) => {
      await verifyPassword(currentPassword);
      await api('/me', { method: 'DELETE', body: { confirmHandle } });
      resetLocalState();
    },
    [resetLocalState, verifyPassword],
  );

  const updateProfile = useCallback(
    async (profile: ProfileData) => {
      if (!keyring) throw new Error('Your keys are locked.');
      const envelope = encryptProfile(keyring.profileKey, {
        displayName: profile.displayName.trim().slice(0, 40),
        bio: profile.bio.trim().slice(0, 160),
        status: profile.status.trim().slice(0, 60),
      });
      await api('/me/profile', {
        method: 'PUT',
        body: { ciphertext: envelope.ciphertext, nonce: envelope.nonce },
      });
      await refreshMe();
    },
    [keyring, refreshMe],
  );

  const updateSettings = useCallback(
    async (settings: Partial<MeUser['settings']>) => {
      await api('/me/settings', { method: 'PUT', body: settings });
      await refreshMe();
    },
    [refreshMe],
  );

  const changeHandle = useCallback(
    async (handle: string) => {
      const response = await api<{ handle: string }>('/me/handle', {
        method: 'PUT',
        body: { handle: handle.trim().toLowerCase() },
      });
      setUser((current) => (current ? { ...current, handle: response.handle } : current));
      await refreshMe();
    },
    [refreshMe],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      me,
      keyring,
      authKey,
      savedAccounts,
      sessionEndedNotice,
      dismissSessionEnded,
      removeSavedAccount,
      register,
      login,
      loginWithPasskey,
      unlock,
      logout,
      refreshMe,
      verifyPassword,
      changePassword,
      regenerateRecoveryCodes,
      recoverAccount,
      deleteAccount,
      updateProfile,
      updateSettings,
      changeHandle,
    }),
    [
      status,
      user,
      me,
      keyring,
      authKey,
      savedAccounts,
      sessionEndedNotice,
      dismissSessionEnded,
      removeSavedAccount,
      register,
      login,
      loginWithPasskey,
      unlock,
      logout,
      refreshMe,
      verifyPassword,
      changePassword,
      regenerateRecoveryCodes,
      recoverAccount,
      deleteAccount,
      updateProfile,
      updateSettings,
      changeHandle,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}

export function errorMessage(error: unknown): string {
  return getErrorMessage(error);
}
