import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeSafetyNumber,
  createConversationKey,
  createKeyRing,
  decryptBlob,
  decryptJson,
  decryptProfile,
  decryptWithKey,
  deriveMaster,
  encryptBlob,
  encryptJson,
  encryptProfile,
  encryptWithKey,
  formatRecoveryCode,
  generateId,
  generateRecoveryKit,
  hashRecoveryCode,
  initCrypto,
  newSalt,
  normalizeRecoveryCode,
  packEnvelope,
  recoverKeyRing,
  tryUnwrapKeyFor,
  unpackEnvelope,
  unwrapKeyFor,
  unwrapKeyRing,
  wrapKeyFor,
  wrapKeyRing,
} from '../src/lib/crypto.ts';

await initCrypto();

test('deriveMaster is deterministic and normalizes password input', async () => {
  const salt = newSalt();
  const first = await deriveMaster('correct horse battery staple', salt);
  const second = await deriveMaster('correct horse battery staple', salt);
  assert.equal(first.authKey, second.authKey);
  assert.equal(first.wrapKey, second.wrapKey);
  assert.notEqual(first.authKey, first.wrapKey);

  const composed = await deriveMaster('\u00e9clair', salt);
  const decomposed = await deriveMaster('e\u0301clair', salt);
  assert.equal(composed.authKey, decomposed.authKey);

  const other = await deriveMaster('correct horse battery stapl', salt);
  assert.notEqual(other.authKey, first.authKey);
  assert.notEqual(other.wrapKey, first.wrapKey);

  const otherSalt = await deriveMaster('correct horse battery staple', newSalt());
  assert.notEqual(otherSalt.authKey, first.authKey);
});

test('recovery codes normalize consistently and hash as sha256 hex', () => {
  const code = 'ab cd-efgh-jklm-npqr';
  const normalized = normalizeRecoveryCode(code);
  assert.equal(normalized, 'ABCDEFGHJKLMNPQR');
  assert.equal(hashRecoveryCode(code), hashRecoveryCode('ABCDEFGHJKLMNPQR'));
  assert.match(hashRecoveryCode(code), /^[0-9a-f]{64}$/);
  assert.equal(formatRecoveryCode('ABCDEFGHJKLMNPQR'), 'ABCD-EFGH-JKLM-NPQR');
});

test('recovery kit wraps the keyring with ten distinct single-use codes', () => {
  const ring = createKeyRing();
  const kit = generateRecoveryKit(ring);
  assert.equal(kit.codes.length, 10);
  assert.equal(kit.entries.length, 10);
  assert.equal(new Set(kit.codes).size, 10);
  for (const code of kit.codes) {
    assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  }
  for (const entry of kit.entries) {
    assert.match(entry.hash, /^[0-9a-f]{64}$/);
  }
  const recovered = recoverKeyRing(kit.entries[3].wrappedBackup, kit.codes[3].toLowerCase().replace(/-/g, ' '));
  assert.deepEqual(recovered, ring);
  assert.notEqual(kit.entries[0].wrappedBackup, kit.entries[1].wrappedBackup);
  assert.throws(() => recoverKeyRing(kit.entries[0].wrappedBackup, kit.codes[1]));
});

test('keyring wrap and unwrap round-trips and rejects wrong wrapping keys', async () => {
  const ring = createKeyRing();
  const salt = newSalt();
  const { wrapKey } = await deriveMaster('a strong password', salt);
  const packed = wrapKeyRing(ring, wrapKey);
  assert.deepEqual(unwrapKeyRing(packed, wrapKey), ring);

  const other = await deriveMaster('another password', salt);
  assert.throws(() => unwrapKeyRing(packed, other.wrapKey));
  assert.throws(() => unwrapKeyRing('not base64 at all', wrapKey));
  assert.throws(() => unwrapKeyRing(packEnvelope({ ciphertext: 'AAAA', nonce: 'BBBB' }), wrapKey));
  assert.throws(() => unwrapKeyRing(packed.slice(0, packed.length - 8), wrapKey));
});

test('conversation keys seal to a recipient and reject other keyrings', () => {
  const alice = createKeyRing();
  const bob = createKeyRing();
  const eve = createKeyRing();
  const key = createConversationKey();
  const forBob = wrapKeyFor(key, bob.boxPublicKey);
  assert.equal(unwrapKeyFor(forBob, bob.boxPublicKey, bob.boxPrivateKey), key);
  assert.equal(tryUnwrapKeyFor(forBob, eve.boxPublicKey, eve.boxPrivateKey), null);
  assert.equal(tryUnwrapKeyFor('%%%invalid', bob.boxPublicKey, bob.boxPrivateKey), null);
});

test('authenticated encryption round-trips JSON, text, profile and blobs', () => {
  const key = createConversationKey();
  const wrong = createConversationKey();

  const envelope = encryptJson(key, { kind: 'text', text: 'hello \u2603' });
  assert.deepEqual(decryptJson(key, envelope), { kind: 'text', text: 'hello \u2603' });
  assert.notEqual(envelope.nonce, encryptJson(key, { kind: 'text', text: 'hello \u2603' }).nonce);
  assert.throws(() => decryptJson(wrong, envelope));

  const packed = packEnvelope(envelope);
  assert.deepEqual(unpackEnvelope(packed), envelope);
  assert.throws(() => unpackEnvelope('AAAA'));

  const text = encryptWithKey(key, 'secret');
  assert.equal(decryptWithKey(key, text), 'secret');

  const profile = encryptProfile(key, { displayName: 'Sam', bio: 'Line\nbreak', status: 'Cozy' });
  assert.deepEqual(decryptProfile(key, profile), { displayName: 'Sam', bio: 'Line\nbreak', status: 'Cozy' });
  assert.equal(decryptProfile(wrong, profile), null);
  assert.equal(decryptProfile(key, null), null);

  const bytes = new Uint8Array([0, 1, 2, 250, 255, 42, 42, 42]);
  const combined = encryptBlob(key, bytes);
  assert.equal(combined.length, bytes.length + 24 + 16);
  assert.deepEqual(decryptBlob(key, combined), bytes);
  assert.notDeepEqual(combined.slice(24), bytes);
  assert.throws(() => decryptBlob(wrong, combined));
  const tampered = combined.slice();
  tampered[tampered.length - 1] ^= 1;
  assert.throws(() => decryptBlob(key, tampered));
  assert.throws(() => decryptBlob(key, new Uint8Array(10)));
});

test('safety numbers are symmetric, sixty digits, and peer-specific', () => {
  const alice = createKeyRing();
  const bob = createKeyRing();
  const carol = createKeyRing();
  const fromAlice = computeSafetyNumber(alice.boxPublicKey, alice.signPublicKey, bob.boxPublicKey, bob.signPublicKey);
  const fromBob = computeSafetyNumber(bob.boxPublicKey, bob.signPublicKey, alice.boxPublicKey, alice.signPublicKey);
  assert.deepEqual(fromAlice, fromBob);
  assert.equal(fromAlice.length, 12);
  assert.equal(fromAlice.join('').length, 60);
  for (const group of fromAlice) assert.match(group, /^\d{5}$/);
  const withCarol = computeSafetyNumber(alice.boxPublicKey, alice.signPublicKey, carol.boxPublicKey, carol.signPublicKey);
  assert.notDeepEqual(fromAlice, withCarol);
});

test('generateId returns uuid v4 values', () => {
  const id = generateId();
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(generateId(), id);
});
