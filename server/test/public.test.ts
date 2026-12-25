import assert from 'node:assert/strict';
import test from 'node:test';
import { Hono } from 'hono';
import pub from '../src/routes/public.js';
import type { AppEnv } from '../src/util.js';

function buildApp() {
  const app = new Hono<AppEnv>();
  app.route('/api', pub);
  return app;
}

test('health reports version and timestamp', async () => {
  const app = buildApp();
  const response = await app.request('/api/health');
  assert.equal(response.status, 200);
  const body = (await response.json()) as { ok: boolean; version: string; time: string };
  assert.equal(body.ok, true);
  assert.match(body.version, /^\d+\.\d+\.\d+/);
  assert.ok(!Number.isNaN(Date.parse(body.time)));
});

test('latest update reads GitHub Releases and caches the response', async () => {
  const app = buildApp();
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async (input: string | URL | Request) => {
    calls += 1;
    assert.equal(String(input), 'https://api.github.com/repos/Cyrusbye720/vesten/releases/latest');
    return new Response(
      JSON.stringify({
        tag_name: 'v0.2.0',
        name: 'Vesten 0.2.0',
        html_url: 'https://github.com/Cyrusbye720/vesten/releases/tag/v0.2.0',
        body: 'Bug fixes and a calmer feed.',
        published_at: '2026-12-24T00:00:00Z',
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  }) as typeof fetch;
  try {
    const first = await app.request('/api/updates/latest');
    assert.equal(first.status, 200);
    const body = (await first.json()) as Record<string, unknown>;
    assert.equal(body.version, '0.2.0');
    assert.equal(body.name, 'Vesten 0.2.0');
    assert.equal(body.notes, 'Bug fixes and a calmer feed.');
    assert.equal(body.url, 'https://github.com/Cyrusbye720/vesten/releases/tag/v0.2.0');
    assert.equal(calls, 1);

    const second = await app.request('/api/updates/latest');
    const cached = (await second.json()) as Record<string, unknown>;
    assert.deepEqual(cached, body);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
