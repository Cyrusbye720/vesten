import crypto from 'node:crypto';
import { createReadStream, existsSync, statSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { createNodeWebSocket } from '@hono/node-ws';
import { Hono } from 'hono';
import { CFG, allowedOrigins, isProduction } from './config.js';
import { ensureSchema, pool, q } from './db.js';
import account from './routes/account.js';
import auth from './routes/auth.js';
import chat from './routes/chat.js';
import email from './routes/email.js';
import moments from './routes/moments.js';
import passkeys from './routes/passkeys.js';
import pub from './routes/public.js';
import qr from './routes/qr.js';
import social from './routes/social.js';
import stickers from './routes/stickers.js';
import {
  ApiError,
  assertAllowedOrigin,
  contentSecurityPolicy,
  jsonError,
  securityHeaders,
  type AppEnv,
} from './util.js';
import { hub } from './ws.js';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

async function cleanup(): Promise<void> {
  try {
    const doomed = await q<{ id: string }>(
      `SELECT id FROM moments
        WHERE deleted_at IS NOT NULL OR (expires_at IS NOT NULL AND expires_at < now() - interval '1 hour')`,
    );
    if (doomed.length > 0) {
      const ids = doomed.map((row) => row.id);
      const media = await q<{ id: string }>('SELECT id FROM media WHERE moment_id = ANY($1::uuid[])', [ids]);
      await q('DELETE FROM moments WHERE id = ANY($1::uuid[])', [ids]);
      await Promise.all(media.map((row) => fs.unlink(path.join(CFG.dataDir, 'media', row.id)).catch(() => undefined)));
    }
    await q('DELETE FROM messages WHERE expires_at IS NOT NULL AND expires_at < now()');
    const orphans = await q<{ id: string }>(
      `SELECT id FROM media
        WHERE moment_id IS NULL AND conversation_id IS NULL
          AND purpose NOT IN ('avatar', 'sticker', 'wallpaper')
          AND id NOT IN (SELECT avatar_media_id FROM users WHERE avatar_media_id IS NOT NULL)
          AND id NOT IN (SELECT wallpaper_media_id FROM conversation_members WHERE wallpaper_media_id IS NOT NULL)
          AND created_at < now() - interval '1 day'`,
    );
    if (orphans.length > 0) {
      await q('DELETE FROM media WHERE id = ANY($1::uuid[])', [orphans.map((row) => row.id)]);
      await Promise.all(orphans.map((row) => fs.unlink(path.join(CFG.dataDir, 'media', row.id)).catch(() => undefined)));
    }
    await q("DELETE FROM recovery_tokens WHERE expires_at < now() - interval '1 day'");
    await q("DELETE FROM auth_challenges WHERE expires_at < now() - interval '1 hour'");
    await q("DELETE FROM email_codes WHERE expires_at < now() - interval '1 day'");
    await q("DELETE FROM qr_login_requests WHERE expires_at < now() - interval '10 minutes'");
    await q("DELETE FROM sessions WHERE expires_at < now() - interval '30 days'");
  } catch (error) {
    console.error('Cleanup failed:', error instanceof Error ? error.message : error);
  }
}

async function main(): Promise<void> {
  await ensureSchema();
  await fs.mkdir(path.join(CFG.dataDir, 'media'), { recursive: true });

  const app = new Hono<AppEnv>();
  const { injectWebSocket, upgradeWebSocket } = createNodeWebSocket({ app });

  app.use('*', async (c, next) => {
    const requestId = crypto.randomUUID();
    c.set('requestId', requestId);
    securityHeaders(c);
    c.header('X-Request-Id', requestId);
    c.header('Content-Security-Policy', contentSecurityPolicy());
    await next();
  });

  app.use('/api/*', async (c, next) => {
    const method = c.req.method.toUpperCase();
    const origin = c.req.header('origin');
    const allowed = Boolean(origin && allowedOrigins().includes(origin));
    if (allowed && origin) {
      c.header('Access-Control-Allow-Origin', origin);
      c.header('Vary', 'Origin');
      c.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      c.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Vesten-Client, X-Hearth-Client');
      c.header('Access-Control-Max-Age', '600');
    }
    if (method === 'OPTIONS') {
      if (!allowed) throw new ApiError(403, 'BAD_ORIGIN', 'Origin not allowed.');
      return c.body(null, 204);
    }
    if (method !== 'GET' && method !== 'HEAD') {
      const client = c.req.header('x-vesten-client') || c.req.header('x-hearth-client');
      if (client !== 'web' && client !== 'native') {
        throw new ApiError(403, 'CLIENT_HEADER_REQUIRED', 'Missing client header.');
      }
      assertAllowedOrigin(c);
      if (c.req.path !== '/api/media' && c.req.path !== '/api/push/subscribe') {
        const length = Number(c.req.header('content-length') || '0');
        if (length > 1_000_000) throw new ApiError(413, 'TOO_LARGE', 'Request body is too large.');
      }
    }
    await next();
  });

  app.route('/api/auth', auth);
  app.route('/api/auth/qr', qr);
  app.route('/api/email', email);
  app.route('/api/passkeys', passkeys);
  app.route('/api', pub);
  app.route('/api', social);
  app.route('/api/stickers', stickers);
  app.route('/api', chat);
  app.route('/api/moments', moments);
  app.route('/api', account);

  app.get(
    '/ws',
    upgradeWebSocket((c) => {
      let client: ReturnType<typeof hub.register> | null = null;
      const ticketValue = c.req.query('ticket');
      return {
        onOpen(_event, ws) {
          const ticket = hub.consumeTicket(ticketValue);
          if (!ticket) {
            ws.close(4001, 'unauthorized');
            return;
          }
          client = hub.register(ws, ticket);
          ws.send(JSON.stringify({ type: 'ready' }));
        },
        async onMessage(event, _ws) {
          if (client) await hub.handleClientMessage(client, event.data);
        },
        onClose() {
          if (client) hub.unregister(client);
          client = null;
        },
        onError() {
          if (client) hub.unregister(client);
          client = null;
        },
      };
    }),
  );

  app.on(['GET', 'HEAD'], '*', async (c) => {
    const requestPath = c.req.path;
    if (requestPath.startsWith('/api') || requestPath.startsWith('/ws')) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Not found.' }, requestId: c.get('requestId') }, 404);
    }
    const webRoot = CFG.webDir;
    let decoded: string;
    try {
      decoded = decodeURIComponent(requestPath);
    } catch {
      return c.text('Bad request', 400);
    }
    if (decoded.includes('\0')) return c.text('Bad request', 400);
    const relative = decoded.replace(/^\/+/, '');
    const candidate = path.resolve(webRoot, relative);
    const insideRoot = candidate === webRoot || candidate.startsWith(webRoot + path.sep);
    let filePath = insideRoot ? candidate : '';
    let isFile = false;
    if (filePath && existsSync(filePath)) {
      try {
        isFile = statSync(filePath).isFile();
      } catch {
        isFile = false;
      }
    }
    if (!isFile) {
      filePath = path.join(webRoot, 'index.html');
      if (!existsSync(filePath)) {
        return c.text('Vesten is not built yet.', 503);
      }
    }
    const ext = path.extname(filePath).toLowerCase();
    const mime = MIME[ext] || 'application/octet-stream';
    const isHashedAsset = filePath.startsWith(path.join(webRoot, 'assets') + path.sep);
    const isServiceWorker = path.basename(filePath) === 'sw.js';
    if (isHashedAsset) {
      c.header('Cache-Control', 'public, max-age=31536000, immutable');
    } else if (isServiceWorker || ext === '.html' || ext === '.webmanifest') {
      c.header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      c.header('CDN-Cache-Control', 'no-store');
      c.header('Cloudflare-CDN-Cache-Control', 'no-store');
    } else {
      c.header('Cache-Control', 'public, max-age=86400');
    }
    c.header('Content-Type', mime);
    if (c.req.method === 'HEAD') return c.body(null, 200);
    const stream = createReadStream(filePath);
    return c.body(stream as any, 200);
  });

  app.notFound((c) => {
    return c.json({ error: { code: 'NOT_FOUND', message: 'Not found.' }, requestId: c.get('requestId') || '' }, 404);
  });

  app.onError((error, c) => jsonError(c, error));

  const server = serve({ fetch: app.fetch, port: CFG.port, hostname: CFG.host }, (info) => {
    console.log(`Vesten server listening on http://${CFG.host}:${info.port} (${isProduction() ? 'production' : 'development'})`);
  });
  injectWebSocket(server);

  setInterval(() => void cleanup(), 30 * 60_000).unref();
  setInterval(() => hub.pruneStale(60_000), 25_000).unref();
  void cleanup();

  const shutdown = async () => {
    await pool.end().catch(() => undefined);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());
}

main().catch((error) => {
  console.error('Fatal startup error:', error);
  process.exit(1);
});
