import assert from 'node:assert/strict';
import test from 'node:test';
import { Hono } from 'hono';
import { decryptEmail, encryptEmail, hashEmail, maskEmail, normalizeEmail } from '../src/email.js';
import pub from '../src/routes/public.js';
import { maskIp, type AppEnv } from '../src/util.js';

test('maskIp redacts IPv4 host octets, IPv6 suffixes, and opaque values', () => {
  assert.equal(maskIp('local'), 'local');
  assert.equal(maskIp(''), 'local');
  assert.equal(maskIp('203.0.113.42'), '203.0.113.x');
  assert.equal(maskIp('2001:0db8:85a3:0000:0000:8a2e:0370:7334'), '2001:0db8:85a3::');
  const opaque = maskIp('custom-proxy-peer');
  assert.match(opaque, /^h:[a-f0-9]{10}$/);
  assert.equal(opaque, maskIp('custom-proxy-peer'));
  assert.notEqual(opaque, maskIp('other-proxy-peer'));
});

test('email helpers normalize, hash, mask, and encrypt with AES-GCM round-trip', () => {
  assert.equal(normalizeEmail('  Hello@Example.COM '), 'hello@example.com');
  assert.equal(hashEmail('Hello@Example.com'), hashEmail('hello@example.com'));
  assert.notEqual(hashEmail('a@example.com'), hashEmail('b@example.com'));
  const encrypted = encryptEmail('  Friend@Example.COM ');
  assert.ok(!encrypted.toLowerCase().includes('friend'));
  assert.equal(decryptEmail(encrypted), 'friend@example.com');
  assert.equal(maskEmail('friend@example.com'), 'fr••••@example.com');
  assert.equal(maskEmail('a@example.com'), 'a••@example.com');
});

test('latest update maps per-OS release assets', async () => {
  const app = new Hono<AppEnv>();
  app.route('/api', pub);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        tag_name: 'native-v0.6.0',
        name: 'Vesten Native 0.6.0',
        html_url: 'https://github.com/Cyrusbye720/vesten/releases/tag/native-v0.6.0',
        body: 'Editorial redesign and live cameras.',
        published_at: '2026-12-25T12:00:00Z',
        assets: [
          { name: 'Vesten_0.6.0_windows-x64.exe', browser_download_url: 'https://example.test/win-portable.exe', size: 11 },
          { name: 'Vesten_0.6.0_windows-x64-setup.exe', browser_download_url: 'https://example.test/win-setup.exe', size: 10 },
          { name: 'Vesten_0.6.0_macos-universal.dmg', browser_download_url: 'https://example.test/mac.dmg', size: 20 },
          { name: 'Vesten_0.6.0_macos-universal.zip', browser_download_url: 'https://example.test/mac.zip', size: 21 },
          { name: 'Vesten_0.6.0_linux-x64.deb', browser_download_url: 'https://example.test/lin.deb', size: 30 },
          { name: 'Vesten_0.6.0_linux-x64.tar.gz', browser_download_url: 'https://example.test/lin.tar.gz', size: 33 },
          { name: 'Vesten_0.6.0_amd64.AppImage', browser_download_url: 'https://example.test/lin.AppImage', size: 32 },
          { name: 'Vesten_0.6.0_android-compose.apk', browser_download_url: 'https://example.test/app.apk', size: 40 },
          { name: 'Vesten_0.6.0_ios-swiftui-sim.zip', browser_download_url: 'https://example.test/sim.zip', size: 51 },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )) as typeof fetch;
  try {
    const response = await app.request('/api/updates/latest');
    assert.equal(response.status, 200);
    const body = (await response.json()) as {
      version: string;
      privateRepo: boolean;
      assets: Record<string, { name: string; url: string; size: number } | null>;
    };
    assert.equal(body.version, '0.6.0');
    assert.equal(body.privateRepo, false);
    assert.equal(body.assets.windows?.url, 'https://example.test/win-setup.exe');
    assert.equal(body.assets.macos?.url, 'https://example.test/mac.dmg');
    assert.equal(body.assets.macosZip?.url, 'https://example.test/mac.zip');
    assert.equal(body.assets.linuxDeb?.url, 'https://example.test/lin.deb');
    assert.equal(body.assets.linuxTar?.url, 'https://example.test/lin.tar.gz');
    assert.equal(body.assets.linuxAppImage?.url, 'https://example.test/lin.AppImage');
    assert.equal(body.assets.android?.url, 'https://example.test/app.apk');
    assert.equal(body.assets.iosSim?.url, 'https://example.test/sim.zip');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
