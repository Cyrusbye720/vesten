import pg from 'pg';
import { CFG } from './config.js';
import { SCHEMA_SQL } from './schema.js';

const { Pool } = pg;

export const pool = new Pool({
  connectionString: CFG.databaseUrl,
  max: 12,
  idleTimeoutMillis: 30_000,
});

export type Row = Record<string, any>;

export async function q<T = Row>(text: string, params: unknown[] = []): Promise<T[]> {
  const result = await pool.query(text, params as any[]);
  return result.rows as T[];
}

export async function one<T = Row>(text: string, params: unknown[] = []): Promise<T | null> {
  const rows = await q<T>(text, params);
  return rows[0] ?? null;
}

export async function tx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function ensureSchema(): Promise<void> {
  await pool.query(SCHEMA_SQL);
}

export async function closePool(): Promise<void> {
  await pool.end();
}
