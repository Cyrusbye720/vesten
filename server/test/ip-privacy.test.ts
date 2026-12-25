import assert from 'node:assert/strict';
import test from 'node:test';
import { Algorithm, hash as argonHash } from '@node-rs/argon2';
import { Hono } from 'hono';
import { pool } from '../src/db.js';
import auth, { shouldSendIpChangeAlert } from '../src/routes/auth.js';
import { issueSession, recordSecurityEvent, type AppEnv } from '../src/util.js';

function fakeContext(ip: string, ua = 'VestenTest/1.0') {
  return {
    req: {
      header: (name: string) => {
        const lower = name.toLowerCase();
        if (lower === 'cf-connecting-ip') return ip;
        if (lower === 'user-agent') return ua;
        return undefined;
      },
    },
    header: () => undefined,
  } as never;
}

test('shouldSendIpChangeAlert fires only on non-empty changed previousIp', () => {
  assert.equal(shouldSendIpChangeAlert(undefined, '203.0.113.10'), false);
  assert.equal(shouldSendIpChangeAlert('', '203.0.113.10'), false);
  assert.equal(shouldSendIpChangeAlert('   ', '203.0.113.10'), false);
  assert.equal(shouldSendIpChangeAlert('203.0.113.10', '203.0.113.10'), false);
  assert.equal(shouldSendIpChangeAlert('  2001:DB8::1 ', '2001:db8::1'), false);
  assert.equal(shouldSendIpChangeAlert('203.0.113.10', '198.51.100.7'), true);
});

test('issueSession and recordSecurityEvent always write NULL to ip column', async () => {
  const calls: { sql: string; params: unknown[] }[] = [];
  const originalQuery = pool.query;
  pool.query = (async (text: string, params?: unknown[]) => {
    calls.push({ sql: text, params: params || [] });
    return { rows: [] } as never;
  }) as typeof pool.query;
  try {
    await issueSession(fakeContext('203.0.113.99'), 'user-1');
    await recordSecurityEvent('user-1', 'login', fakeContext('203.0.113.99'), { test: true });
  } finally {
    pool.query = originalQuery;
  }
  assert.equal(calls.length, 2);
  assert.match(calls[0].sql, /INSERT INTO sessions/i);
  assert.equal(calls[0].params[4], null);
  assert.match(calls[1].sql, /INSERT INTO security_events/i);
  assert.equal(calls[1].params[2], null);
});

test('POST /login returns clientIp without persisting IP and GET /sessions, /events return ip: null', async () => {
  const app = new Hono<AppEnv>();
  app.route('/api/auth', auth);
  const authKey = Buffer.alloc(32, 7).toString('base64');
  const authHash = await argonHash(authKey, {
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
    algorithm: Algorithm.Argon2id,
  });
  const queries: { sql: string; params: unknown[] }[] = [];
  const originalQuery = pool.query;
  pool.query = (async (text: string, params?: unknown[]) => {
    queries.push({ sql: text, params: params || [] });
    if (text.includes('FROM users WHERE handle =')) {
      return {
        rows: [
          {
            id: 'user-1',
            handle: 'alice',
            auth_hash: authHash,
            key_backup: 'backup',
            kdf_salt: 'salt',
          },
        ],
      } as never;
    }
    if (text.includes('FROM sessions s JOIN users u')) {
      return {
        rows: [
          {
            session_id: 'sess-1',
            user_id: 'user-1',
            handle: 'alice',
            step_up_until: null,
          },
        ],
      } as never;
    }
    if (text.includes('FROM sessions') && text.includes('WHERE user_id =')) {
      return {
        rows: [
          {
            id: 'sess-1',
            created_at: '2026-12-25T10:00:00.000Z',
            last_seen_at: '2026-12-25T10:05:00.000Z',
            expires_at: '2027-01-24T10:00:00.000Z',
            user_agent: 'Vesten/0.6.0',
          },
        ],
      } as never;
    }
    if (text.includes('FROM security_events WHERE user_id =')) {
      return {
        rows: [
          {
            id: 1,
            type: 'login',
            user_agent: 'Vesten/0.6.0',
            meta: {},
            created_at: '2026-12-25T10:00:00.000Z',
          },
        ],
      } as never;
    }
    return { rows: [] } as never;
  }) as typeof pool.query;
  try {
    const loginRes = await app.request('/api/auth/login', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'cf-connecting-ip': '198.51.100.42',
        'x-hearth-client': 'native',
      },
      body: JSON.stringify({ handle: 'alice', authKey, previousIp: '203.0.113.5' }),
    });
    assert.equal(loginRes.status, 200);
    const loginBody = (await loginRes.json()) as { clientIp?: string; token?: string };
    assert.equal(loginBody.clientIp, '198.51.100.42');
    assert.ok(loginBody.token);

    const insertSession = queries.find((q) => q.sql.includes('INSERT INTO sessions'));
    const insertEvent = queries.find((q) => q.sql.includes('INSERT INTO security_events'));
    assert.equal(insertSession?.params[4], null);
    assert.equal(insertEvent?.params[2], null);

    const sessionsRes = await app.request('/api/auth/sessions', {
      headers: { authorization: `Bearer ${'a'.repeat(43)}` },
    });
    assert.equal(sessionsRes.status, 200);
    const sessionsBody = (await sessionsRes.json()) as { sessions: { ip: string | null }[] };
    assert.equal(sessionsBody.sessions[0].ip, null);

    const eventsRes = await app.request('/api/auth/events', {
      headers: { authorization: `Bearer ${'a'.repeat(43)}` },
    });
    assert.equal(eventsRes.status, 200);
    const eventsBody = (await eventsRes.json()) as { events: { ip: string | null }[] };
    assert.equal(eventsBody.events[0].ip, null);
  } finally {
    pool.query = originalQuery;
  }
});
