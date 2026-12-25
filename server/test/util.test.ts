import assert from 'node:assert/strict';
import test from 'node:test';
import { allowedOrigins } from '../src/config.js';
import {
  ApiError,
  bearerToken,
  contentSecurityPolicy,
  decodeB64,
  decodePageToken,
  encodePageToken,
  enforceRateLimit,
  fakeSalt,
  isB64,
  jsonError,
  stepUpActive,
  uuidSchemaCheck,
  validateHandle,
} from '../src/util.js';

test('handle validation normalizes and enforces reserved and shape rules', () => {
  assert.equal(validateHandle('  Ash_01 '), null);
  assert.equal(validateHandle('abc'), null);
  assert.equal(validateHandle('a'.repeat(20)), null);
  assert.match(validateHandle('ab') || '', /3-20/);
  assert.match(validateHandle('a'.repeat(21)) || '', /3-20/);
  assert.match(validateHandle('ash__01') || '', /consecutive/);
  assert.match(validateHandle('_ash') || '', /3-20/);
  assert.match(validateHandle('ash-01') || '', /3-20/);
  assert.match(validateHandle('admin') || '', /reserved/);
  assert.match(validateHandle('Hearth') || '', /reserved/);
});

test('base64 helpers accept canonical data and reject malformed input', () => {
  const bytes = Buffer.from('hearth');
  const encoded = bytes.toString('base64');
  assert.deepEqual(decodeB64(encoded), bytes);
  assert.deepEqual(decodeB64(`${encoded.slice(0, 4)} \n${encoded.slice(4)}`), bytes);
  assert.equal(isB64(encoded, 6, 6), true);
  assert.equal(isB64(encoded, 7, 10), false);
  assert.equal(isB64(encoded, 1, 5), false);
  assert.equal(isB64('not-base64!', 1, 100), false);
  assert.equal(isB64('abc', 1, 100), false);
  assert.equal(isB64(123, 1, 100), false);
  assert.throws(() => decodeB64('***'), (error: unknown) => error instanceof ApiError && error.status === 400);
});

test('page tokens round-trip and reject tampered values', () => {
  const id = '0b6f3a52-8e6d-4a1b-9d42-5a7c1f2e3d4c';
  const createdAt = '2026-12-23T10:11:12.000Z';
  const pageToken = encodePageToken(createdAt, id);
  assert.deepEqual(decodePageToken(pageToken), { createdAt, id });
  assert.equal(decodePageToken(createdAt), null);
  assert.equal(decodePageToken(''), null);
  const bad = Buffer.from(`not-a-date|${id}`).toString('base64url');
  assert.equal(decodePageToken(bad), null);
  const badId = Buffer.from(`${createdAt}|nope`).toString('base64url');
  assert.equal(decodePageToken(badId), null);
  assert.equal(uuidSchemaCheck(id), true);
  assert.equal(uuidSchemaCheck('nope'), false);
});

test('fake salt is deterministic and sensitive to handle', () => {
  const first = fakeSalt('alice');
  assert.equal(first, fakeSalt('alice'));
  assert.notEqual(first, fakeSalt('bob'));
  assert.equal(Buffer.from(first, 'base64').length, 16);
});

test('allowed origins include web and native app schemes', () => {
  const origins = allowedOrigins();
  for (const origin of ['tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost']) {
    assert.ok(origins.includes(origin));
  }
  assert.equal(origins.includes('https://evil.example'), false);
});

test('native bearer token parsing requires a plausible token', () => {
  const context = (value?: string) =>
    ({ req: { header: (name: string) => (name === 'authorization' ? value : undefined) } }) as never;
  assert.equal(bearerToken(context(undefined)), null);
  assert.equal(bearerToken(context('Bearer short')), null);
  const token = 'a'.repeat(43);
  assert.equal(bearerToken(context(`Bearer ${token}`)), token);
  assert.equal(bearerToken(context(`bearer ${token}`)), token);
  assert.equal(bearerToken(context(`Basic ${token}`)), null);
});

test('security policy and step-up checks', () => {
  const policy = contentSecurityPolicy();
  assert.ok(policy.includes("default-src 'self'"));
  assert.ok(policy.includes("script-src 'self' 'wasm-unsafe-eval'"));
  assert.ok(policy.includes("object-src 'none'"));
  assert.ok(policy.includes("frame-ancestors 'none'"));
  assert.ok(contentSecurityPolicy('abc').includes("'nonce-abc'"));
  assert.equal(stepUpActive(new Date(Date.now() + 60_000).toISOString()), true);
  assert.equal(stepUpActive(new Date(Date.now() - 60_000).toISOString()), false);
  assert.equal(stepUpActive(null), false);
});

test('rate limiter blocks after the configured maximum', () => {
  const key = `test-bucket-${Date.now()}`;
  enforceRateLimit(key, 2, 60_000);
  enforceRateLimit(key, 2, 60_000);
  assert.throws(
    () => enforceRateLimit(key, 2, 60_000),
    (error: unknown) => error instanceof ApiError && error.status === 429 && error.code === 'RATE_LIMITED',
  );
});

test('jsonError hides internal errors but preserves ApiError details', () => {
  const headers = new Map<string, string>();
  const context = {
    get: () => 'req-1',
    json: (body: unknown, status: number) => ({ body, status }),
    header: (name: string, value: string) => headers.set(name, value),
  } as never;
  const api = jsonError(context, new ApiError(403, 'STEP_UP_REQUIRED', 'Confirm your password.', { password: ['Required'] }));
  assert.deepEqual(api, {
    status: 403,
    body: {
      error: {
        code: 'STEP_UP_REQUIRED',
        message: 'Confirm your password.',
        fields: { password: ['Required'] },
      },
      requestId: 'req-1',
    },
  });
  const originalError = console.error;
  console.error = () => undefined;
  try {
    const internal = jsonError(context, new Error('database password leaked in detail'));
    assert.equal((internal as { status: number }).status, 500);
    assert.ok(!JSON.stringify(internal).includes('leaked'));
    assert.ok(!JSON.stringify(internal).includes('database'));
  } finally {
    console.error = originalError;
  }
});
