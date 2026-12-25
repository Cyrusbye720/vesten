import { api } from './api';
import { deriveKeyFromBytes, initCrypto, unwrapKeyRing, wrapKeyRing, type KeyRing } from './crypto';
import type { PasskeyConfig, PasskeyItem, SessionUser } from '../types';

function bytesToBase64Url(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  for (let i = 0; i < arr.length; i += 1) binary += String.fromCharCode(arr[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  const raw = atob(padded);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

export function isWebAuthnSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.PublicKeyCredential !== 'undefined' && Boolean(navigator.credentials);
}

const PRF_SALT_BYTES = new TextEncoder().encode('hearth-passkey-prf-v1');

export async function fetchPasskeyConfig(): Promise<PasskeyConfig> {
  return api<PasskeyConfig>('/passkeys/config');
}

export async function listPasskeys(): Promise<{ enabled: boolean; rpId: string; passkeys: PasskeyItem[] }> {
  return api<{ enabled: boolean; rpId: string; passkeys: PasskeyItem[] }>('/passkeys');
}

function serializeRegistration(credential: PublicKeyCredential): Record<string, unknown> {
  const response = credential.response as AuthenticatorAttestationResponse;
  return {
    id: credential.id,
    rawId: bytesToBase64Url(credential.rawId),
    type: credential.type,
    authenticatorAttachment: (credential as { authenticatorAttachment?: string | null }).authenticatorAttachment || undefined,
    clientExtensionResults: credential.getClientExtensionResults(),
    response: {
      clientDataJSON: bytesToBase64Url(response.clientDataJSON),
      attestationObject: bytesToBase64Url(response.attestationObject),
      transports: typeof response.getTransports === 'function' ? response.getTransports() : [],
    },
  };
}

function serializeAuthentication(credential: PublicKeyCredential): Record<string, unknown> {
  const response = credential.response as AuthenticatorAssertionResponse;
  return {
    id: credential.id,
    rawId: bytesToBase64Url(credential.rawId),
    type: credential.type,
    authenticatorAttachment: (credential as { authenticatorAttachment?: string | null }).authenticatorAttachment || undefined,
    clientExtensionResults: credential.getClientExtensionResults(),
    response: {
      clientDataJSON: bytesToBase64Url(response.clientDataJSON),
      authenticatorData: bytesToBase64Url(response.authenticatorData),
      signature: bytesToBase64Url(response.signature),
      userHandle: response.userHandle ? bytesToBase64Url(response.userHandle) : null,
    },
  };
}

function parseCreation(optionsJson: Record<string, unknown>): PublicKeyCredentialCreationOptions {
  const pkClass = PublicKeyCredential as unknown as {
    parseCreationOptionsFromJSON?: (value: Record<string, unknown>) => PublicKeyCredentialCreationOptions;
  };
  if (typeof pkClass.parseCreationOptionsFromJSON === 'function') {
    return pkClass.parseCreationOptionsFromJSON(optionsJson);
  }
  const user = optionsJson.user as { id: string; name: string; displayName: string };
  const exclude = (optionsJson.excludeCredentials as { id: string; type: PublicKeyCredentialType; transports?: AuthenticatorTransport[] }[] | undefined) || [];
  return {
    ...(optionsJson as unknown as PublicKeyCredentialCreationOptions),
    challenge: base64UrlToBytes(String(optionsJson.challenge)) as BufferSource,
    user: { ...user, id: base64UrlToBytes(user.id) as BufferSource },
    excludeCredentials: exclude.map((item) => ({ ...item, id: base64UrlToBytes(item.id) as BufferSource })),
  };
}

function parseRequest(optionsJson: Record<string, unknown>): PublicKeyCredentialRequestOptions {
  const pkClass = PublicKeyCredential as unknown as {
    parseRequestOptionsFromJSON?: (value: Record<string, unknown>) => PublicKeyCredentialRequestOptions;
  };
  if (typeof pkClass.parseRequestOptionsFromJSON === 'function') {
    return pkClass.parseRequestOptionsFromJSON(optionsJson);
  }
  const allow = (optionsJson.allowCredentials as { id: string; type: PublicKeyCredentialType; transports?: AuthenticatorTransport[] }[] | undefined) || [];
  return {
    ...(optionsJson as unknown as PublicKeyCredentialRequestOptions),
    challenge: base64UrlToBytes(String(optionsJson.challenge)) as BufferSource,
    allowCredentials: allow.length
      ? allow.map((item) => ({ ...item, id: base64UrlToBytes(item.id) as BufferSource }))
      : undefined,
  };
}

export async function registerPasskey(label: string, keyring: KeyRing): Promise<{ id: string; label: string; hasPrf: boolean }> {
  if (!isWebAuthnSupported()) throw new Error('This browser does not support passkeys.');
  await initCrypto();
  const optionsJson = await api<Record<string, unknown>>('/passkeys/register/options', {
    method: 'POST',
    body: {},
  });
  const publicKey = parseCreation(optionsJson);
  const withPrf: PublicKeyCredentialCreationOptions = {
    ...publicKey,
    extensions: {
      ...(publicKey.extensions || {}),
      prf: { eval: { first: PRF_SALT_BYTES } },
    } as AuthenticationExtensionsClientInputs,
  };
  const credential = (await navigator.credentials.create({ publicKey: withPrf })) as PublicKeyCredential | null;
  if (!credential) throw new Error('Passkey creation was cancelled.');
  const ext = credential.getClientExtensionResults() as { prf?: { results?: { first?: ArrayBuffer } } };
  let prfWrappedBackup: string | undefined;
  const prfSecret = ext?.prf?.results?.first;
  if (prfSecret && prfSecret.byteLength >= 16) {
    const wrapKey = deriveKeyFromBytes(new Uint8Array(prfSecret), 'hearth-prf-wrap-v1');
    prfWrappedBackup = wrapKeyRing(keyring, wrapKey);
  }
  const result = await api<{ id: string; label: string }>('/passkeys/register/verify', {
    method: 'POST',
    body: {
      label: label.trim() || 'Passkey',
      response: serializeRegistration(credential),
      prfWrappedBackup,
    },
  });
  return { ...result, hasPrf: Boolean(prfWrappedBackup) };
}

export async function authenticateWithPasskey(handle?: string): Promise<{
  user: SessionUser;
  keyBackup: string;
  kdfSalt: string;
  keyring: KeyRing | null;
  wrapKey: string | null;
  token?: string;
}> {
  if (!isWebAuthnSupported()) throw new Error('This browser does not support passkeys.');
  await initCrypto();
  const optionsJson = await api<Record<string, unknown>>('/passkeys/auth/options', {
    method: 'POST',
    body: handle ? { handle } : {},
  });
  const publicKey = parseRequest(optionsJson);
  const withPrf: PublicKeyCredentialRequestOptions = {
    ...publicKey,
    extensions: {
      ...(publicKey.extensions || {}),
      prf: { eval: { first: PRF_SALT_BYTES } },
    } as AuthenticationExtensionsClientInputs,
  };
  const credential = (await navigator.credentials.get({ publicKey: withPrf })) as PublicKeyCredential | null;
  if (!credential) throw new Error('Passkey sign-in was cancelled.');
  const response = await api<{
    user: SessionUser;
    keyBackup: string;
    kdfSalt: string;
    prfWrappedBackup: string | null;
    token?: string;
  }>('/passkeys/auth/verify', {
    method: 'POST',
    body: { response: serializeAuthentication(credential) },
  });
  const ext = credential.getClientExtensionResults() as { prf?: { results?: { first?: ArrayBuffer } } };
  const prfSecret = ext?.prf?.results?.first;
  if (prfSecret && prfSecret.byteLength >= 16 && response.prfWrappedBackup) {
    try {
      const wrapKey = deriveKeyFromBytes(new Uint8Array(prfSecret), 'hearth-prf-wrap-v1');
      const keyring = unwrapKeyRing(response.prfWrappedBackup, wrapKey);
      return { ...response, keyring, wrapKey };
    } catch {
      return { ...response, keyring: null, wrapKey: null };
    }
  }
  return { ...response, keyring: null, wrapKey: null };
}
