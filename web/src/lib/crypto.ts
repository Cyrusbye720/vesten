import sodium from 'libsodium-wrappers-sumo';

export type KeyRing = {
  boxPublicKey: string;
  boxPrivateKey: string;
  signPublicKey: string;
  signPrivateKey: string;
  profileKey: string;
};

export type CipherEnvelope = {
  ciphertext: string;
  nonce: string;
};

export type ProfileData = {
  displayName: string;
  bio: string;
  status: string;
};

export type RecoveryCodeEntry = {
  hash: string;
  wrappedBackup: string;
};

export type RecoveryKit = {
  codes: string[];
  entries: RecoveryCodeEntry[];
};

const SALT_BYTES = 16;
const KEY_BYTES = 32;
const NONCE_BYTES = 24;
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const RECOVERY_CODE_LENGTH = 16;

let readyPromise: Promise<void> | null = null;

export async function initCrypto(): Promise<void> {
  if (!readyPromise) {
    readyPromise = sodium.ready.then(() => undefined);
  }
  await readyPromise;
}

function b64(bytes: Uint8Array): string {
  return sodium.to_base64(bytes, sodium.base64_variants.ORIGINAL);
}

function unb64(value: string): Uint8Array {
  return sodium.from_base64(value, sodium.base64_variants.ORIGINAL);
}

function utf8(value: string): Uint8Array {
  return sodium.from_string(value);
}

function fromUtf8(bytes: Uint8Array): string {
  return sodium.to_string(bytes);
}

export function randomBytesBase64(length: number): string {
  return b64(sodium.randombytes_buf(length));
}

export function newSalt(): string {
  return randomBytesBase64(SALT_BYTES);
}

export async function deriveMaster(password: string, saltB64: string): Promise<{ authKey: string; wrapKey: string }> {
  await initCrypto();
  const normalized = password.normalize('NFKC');
  const derived = sodium.crypto_pwhash(
    64,
    normalized,
    unb64(saltB64),
    sodium.crypto_pwhash_OPSLIMIT_INTERACTIVE,
    sodium.crypto_pwhash_MEMLIMIT_INTERACTIVE,
    sodium.crypto_pwhash_ALG_ARGON2ID13,
  );
  return {
    authKey: b64(derived.slice(0, KEY_BYTES)),
    wrapKey: b64(derived.slice(KEY_BYTES, 64)),
  };
}

export function createKeyRing(): KeyRing {
  const box = sodium.crypto_box_keypair();
  const sign = sodium.crypto_sign_keypair();
  return {
    boxPublicKey: b64(box.publicKey),
    boxPrivateKey: b64(box.privateKey),
    signPublicKey: b64(sign.publicKey),
    signPrivateKey: b64(sign.privateKey),
    profileKey: b64(sodium.randombytes_buf(KEY_BYTES)),
  };
}

export function encryptBytesWithKey(keyB64: string, message: Uint8Array): CipherEnvelope {
  const nonce = sodium.randombytes_buf(NONCE_BYTES);
  const key = unb64(keyB64);
  const ciphertext = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(message, null, null, nonce, key);
  return { ciphertext: b64(ciphertext), nonce: b64(nonce) };
}

export function decryptBytesWithKey(keyB64: string, envelope: CipherEnvelope): Uint8Array {
  const key = unb64(keyB64);
  const nonce = unb64(envelope.nonce);
  const ciphertext = unb64(envelope.ciphertext);
  return sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(null, ciphertext, null, nonce, key);
}

export function encryptWithKey(keyB64: string, plaintext: string): CipherEnvelope {
  return encryptBytesWithKey(keyB64, utf8(plaintext));
}

export function decryptWithKey(keyB64: string, envelope: CipherEnvelope): string {
  return fromUtf8(decryptBytesWithKey(keyB64, envelope));
}

export function encryptJson<T>(keyB64: string, value: T): CipherEnvelope {
  return encryptWithKey(keyB64, JSON.stringify(value));
}

export function decryptJson<T>(keyB64: string, envelope: CipherEnvelope): T {
  return JSON.parse(decryptWithKey(keyB64, envelope)) as T;
}

export function safeDecryptJson<T>(keyB64: string, envelope: CipherEnvelope | null | undefined): T | null {
  if (!envelope) return null;
  try {
    return decryptJson<T>(keyB64, envelope);
  } catch {
    return null;
  }
}

export function packEnvelope(envelope: CipherEnvelope): string {
  return b64(utf8(JSON.stringify({ n: envelope.nonce, c: envelope.ciphertext })));
}

export function unpackEnvelope(packed: string): CipherEnvelope {
  const parsed = JSON.parse(fromUtf8(unb64(packed))) as { n?: string; c?: string };
  if (!parsed.n || !parsed.c) throw new Error('Malformed encrypted envelope.');
  return { nonce: parsed.n, ciphertext: parsed.c };
}

export function wrapKeyFor(secretB64: string, recipientPublicKeyB64: string): string {
  const sealed = sodium.crypto_box_seal(unb64(secretB64), unb64(recipientPublicKeyB64));
  return b64(sealed);
}

export function unwrapKeyFor(wrappedB64: string, publicKeyB64: string, privateKeyB64: string): string {
  const opened = sodium.crypto_box_seal_open(unb64(wrappedB64), unb64(publicKeyB64), unb64(privateKeyB64));
  if (!opened || opened.length !== KEY_BYTES) throw new Error('Unable to unlock shared key.');
  return b64(opened);
}

export function tryUnwrapKeyFor(wrappedB64: string, publicKeyB64: string, privateKeyB64: string): string | null {
  try {
    return unwrapKeyFor(wrappedB64, publicKeyB64, privateKeyB64);
  } catch {
    return null;
  }
}

export function wrapKeyRing(keyRing: KeyRing, wrappingKeyB64: string): string {
  const envelope = encryptWithKey(wrappingKeyB64, JSON.stringify({ v: 1, ring: keyRing }));
  return packEnvelope(envelope);
}

export function unwrapKeyRing(packed: string, wrappingKeyB64: string): KeyRing {
  const envelope = unpackEnvelope(packed);
  const parsed = JSON.parse(decryptWithKey(wrappingKeyB64, envelope)) as { v?: number; ring?: KeyRing };
  const ring = parsed.ring;
  if (
    !ring ||
    typeof ring.boxPublicKey !== 'string' ||
    typeof ring.boxPrivateKey !== 'string' ||
    typeof ring.signPublicKey !== 'string' ||
    typeof ring.signPrivateKey !== 'string' ||
    typeof ring.profileKey !== 'string'
  ) {
    throw new Error('Key backup is not in the expected format.');
  }
  return ring;
}

export function createConversationKey(): string {
  return b64(sodium.randombytes_buf(KEY_BYTES));
}

export function deriveKeyFromBytes(secret: Uint8Array, domain: string): string {
  const ctx = utf8(domain);
  const input = new Uint8Array(ctx.length + secret.length);
  input.set(ctx, 0);
  input.set(secret, ctx.length);
  return b64(sodium.crypto_hash_sha256(input));
}

export function wrapCrewInviteKey(crewKeyB64: string): { linkSecret: string; wrappedKeyBlob: string } {
  const linkSecret = sodium.to_base64(sodium.randombytes_buf(KEY_BYTES), sodium.base64_variants.URLSAFE_NO_PADDING);
  const wrappingKey = b64(sodium.crypto_hash_sha256(utf8(`hearth-invite-v1:${linkSecret}`)));
  const envelope = encryptWithKey(wrappingKey, crewKeyB64);
  return { linkSecret, wrappedKeyBlob: packEnvelope(envelope) };
}

export function unwrapCrewInviteKey(wrappedKeyBlob: string, linkSecret: string): string {
  const wrappingKey = b64(sodium.crypto_hash_sha256(utf8(`hearth-invite-v1:${linkSecret}`)));
  return decryptWithKey(wrappingKey, unpackEnvelope(wrappedKeyBlob));
}

export function normalizeRecoveryCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function formatRecoveryCode(normalized: string): string {
  return normalized.replace(/(.{4})/g, '$1-').replace(/-$/, '');
}

export function hashRecoveryCode(code: string): string {
  const normalized = normalizeRecoveryCode(code);
  return sodium.to_hex(sodium.crypto_hash_sha256(utf8(normalized)));
}

function recoveryCodeKey(code: string): string {
  const normalized = normalizeRecoveryCode(code);
  return b64(sodium.crypto_hash_sha256(utf8(normalized)));
}

export function generateRecoveryKit(keyRing: KeyRing): RecoveryKit {
  const codes: string[] = [];
  const entries: RecoveryCodeEntry[] = [];
  for (let index = 0; index < 10; index += 1) {
    let raw = '';
    for (let charIndex = 0; charIndex < RECOVERY_CODE_LENGTH; charIndex += 1) {
      raw += RECOVERY_ALPHABET[sodium.randombytes_uniform(RECOVERY_ALPHABET.length)];
    }
    const code = formatRecoveryCode(raw);
    codes.push(code);
    entries.push({
      hash: hashRecoveryCode(code),
      wrappedBackup: wrapKeyRing(keyRing, recoveryCodeKey(code)),
    });
  }
  return { codes, entries };
}

export function recoverKeyRing(keyRingBackupPacked: string, code: string): KeyRing {
  return unwrapKeyRing(keyRingBackupPacked, recoveryCodeKey(code));
}

export function encryptProfile(profileKeyB64: string, profile: ProfileData): CipherEnvelope {
  return encryptJson(profileKeyB64, profile);
}

export function decryptProfile(profileKeyB64: string, envelope: CipherEnvelope | null | undefined): ProfileData | null {
  const data = safeDecryptJson<Partial<ProfileData>>(profileKeyB64, envelope);
  if (!data) return null;
  return {
    displayName: typeof data.displayName === 'string' ? data.displayName : '',
    bio: typeof data.bio === 'string' ? data.bio : '',
    status: typeof data.status === 'string' ? data.status : '',
  };
}

export function encryptBlob(keyB64: string, bytes: Uint8Array): Uint8Array {
  const nonce = sodium.randombytes_buf(NONCE_BYTES);
  const key = unb64(keyB64);
  const ciphertext = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(bytes, null, null, nonce, key);
  const combined = new Uint8Array(NONCE_BYTES + ciphertext.length);
  combined.set(nonce, 0);
  combined.set(ciphertext, NONCE_BYTES);
  return combined;
}

export function decryptBlob(keyB64: string, combined: Uint8Array): Uint8Array {
  if (combined.length <= NONCE_BYTES) throw new Error('Encrypted file is incomplete.');
  const nonce = combined.slice(0, NONCE_BYTES);
  const ciphertext = combined.slice(NONCE_BYTES);
  const key = unb64(keyB64);
  return sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(null, ciphertext, null, nonce, key);
}

function fingerprint(boxPublicKeyB64: string, signPublicKeyB64: string): Uint8Array {
  const box = unb64(boxPublicKeyB64);
  const sign = unb64(signPublicKeyB64);
  const combined = new Uint8Array(box.length + sign.length);
  combined.set(box, 0);
  combined.set(sign, box.length);
  return sodium.crypto_generichash(32, combined, null);
}

export function computeSafetyNumber(
  myBoxPublicKey: string,
  mySignPublicKey: string,
  theirBoxPublicKey: string,
  theirSignPublicKey: string,
): string[] {
  const mine = fingerprint(myBoxPublicKey, mySignPublicKey);
  const theirs = fingerprint(theirBoxPublicKey, theirSignPublicKey);
  const [first, second] = sodium.compare(mine, theirs) <= 0 ? [mine, theirs] : [theirs, mine];
  const prefix = utf8('HearthSafetyV1');
  const payload = new Uint8Array(prefix.length + first.length + second.length);
  payload.set(prefix, 0);
  payload.set(first, prefix.length);
  payload.set(second, prefix.length + first.length);
  const digest = sodium.crypto_hash_sha512(payload);
  const groups: string[] = [];
  for (let index = 0; index < 12; index += 1) {
    let value = 0;
    for (let byteIndex = 0; byteIndex < 4; byteIndex += 1) {
      value = (value * 256 + digest[index * 4 + byteIndex]) % 100000;
    }
    groups.push(String(value).padStart(5, '0'));
  }
  return groups;
}

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = sodium.randombytes_buf(16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = sodium.to_hex(bytes);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
