import { Pool, type PoolClient } from 'pg';
import { databaseConnection } from './database-connection';
const globalDb = globalThis as unknown as { ertadPool?: Pool };
export function db() {
  if (!process.env.DATABASE_URL)
    throw new Error('DATABASE_URL is not configured');
  if (!globalDb.ertadPool) {
    const pool = new Pool({
      ...databaseConnection(),
      max: 5,
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 30000,
      // TCP keep-alive notices a connection the pooler dropped while the function slept.
      keepAlive: true,
    });
    // An idle client can be closed by the server (Neon suspends, a restart, an admin terminate).
    // pg emits that on the pool; without a listener Node treats it as an uncaught exception.
    // The pool already discards the broken client, so the next query simply opens a new one.
    pool.on('error', (error) => {
      console.warn('Idle database connection closed:', error.message);
    });
    globalDb.ertadPool = pool;
  }
  return globalDb.ertadPool;
}
export async function transaction<T>(fn: (client: PoolClient) => Promise<T>) {
  const c = await db().connect();
  try {
    await c.query('BEGIN');
    const result = await fn(c);
    await c.query('COMMIT');
    return result;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}
