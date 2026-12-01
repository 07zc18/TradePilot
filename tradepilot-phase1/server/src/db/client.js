import { createClient } from '@libsql/client';
import { env } from '../config/env.js';

export const db = createClient({
  url: env.DATABASE_URL,
  authToken: env.DATABASE_AUTH_TOKEN || undefined
});

// Enable referential integrity for this libSQL connection.
await db.execute('PRAGMA foreign_keys = ON');

export async function execute(sql, args = []) {
  return db.execute({ sql, args });
}
