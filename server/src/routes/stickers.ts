import fs from 'node:fs/promises';
import path from 'node:path';
import { Hono } from 'hono';
import { z } from 'zod';
import { CFG, randomId } from '../config.js';
import { one, q } from '../db.js';
import {
  ApiError,
  jsonError,
  parseJson,
  rateLimit,
  requireAuth,
  uuidSchemaCheck,
  type AppEnv,
} from '../util.js';

const stickers = new Hono<AppEnv>();
stickers.use('*', requireAuth);

stickers.get('/', async (c) => {
  const me = c.get('user');
  const rows = await q<any>(
    `SELECT id, media_id, label, pack, created_at
       FROM stickers
      WHERE owner_id = $1
      ORDER BY created_at DESC
      LIMIT 200`,
    [me.id],
  );
  return c.json({
    stickers: rows.map((row) => ({
      id: row.id,
      mediaId: row.media_id,
      label: row.label,
      pack: row.pack,
      createdAt: row.created_at,
    })),
  });
});

stickers.post('/', rateLimit('sticker-create', 60, 3_600_000, 'user'), async (c) => {
  const me = c.get('user');
  const body = await parseJson(
    c,
    z.object({
      mediaId: z.string().refine(uuidSchemaCheck, 'Invalid media identifier.'),
      label: z.string().trim().max(40).optional(),
      pack: z.string().trim().max(40).optional(),
    }),
  );
  const countRow = await one<{ count: string }>('SELECT count(*)::text AS count FROM stickers WHERE owner_id = $1', [me.id]);
  if (Number(countRow?.count || 0) >= 200) {
    throw new ApiError(400, 'LIMIT_REACHED', 'You can save up to 200 stickers.');
  }
  const media = await one<{ id: string }>('SELECT id FROM media WHERE id = $1 AND owner_id = $2', [body.mediaId, me.id]);
  if (!media) throw new ApiError(404, 'NOT_FOUND', 'Sticker image upload not found.');
  await q("UPDATE media SET purpose = 'sticker' WHERE id = $1", [body.mediaId]);
  const id = randomId();
  const label = body.label || '';
  const pack = body.pack || 'Personal';
  await q(
    'INSERT INTO stickers (id, owner_id, media_id, label, pack) VALUES ($1, $2, $3, $4, $5)',
    [id, me.id, body.mediaId, label, pack],
  );
  return c.json({
    sticker: {
      id,
      mediaId: body.mediaId,
      label,
      pack,
      createdAt: new Date().toISOString(),
    },
  }, 201);
});

stickers.delete('/:id', async (c) => {
  const me = c.get('user');
  const id = c.req.param('id');
  if (!uuidSchemaCheck(id)) throw new ApiError(404, 'NOT_FOUND', 'Sticker not found.');
  const removed = await one<{ media_id: string }>(
    'DELETE FROM stickers WHERE id = $1 AND owner_id = $2 RETURNING media_id',
    [id, me.id],
  );
  if (!removed) throw new ApiError(404, 'NOT_FOUND', 'Sticker not found.');
  const used = await one('SELECT 1 AS ok FROM stickers WHERE media_id = $1', [removed.media_id]);
  if (!used) {
    await q('DELETE FROM media WHERE id = $1 AND owner_id = $2', [removed.media_id, me.id]);
    await fs.unlink(path.join(CFG.dataDir, 'media', removed.media_id)).catch(() => undefined);
  }
  return c.json({ ok: true });
});

stickers.onError((error, c) => jsonError(c, error));

export default stickers;
