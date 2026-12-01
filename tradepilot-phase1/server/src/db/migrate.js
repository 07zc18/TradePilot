import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from './client.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(here, '../../migrations');

await db.execute(`
  CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL
  )
`);

const files = (await fs.readdir(migrationsDir))
  .filter((name) => name.endsWith('.sql'))
  .sort();

for (const file of files) {
  const existing = await db.execute({
    sql: 'SELECT version FROM schema_migrations WHERE version = ?',
    args: [file]
  });
  if (existing.rows.length) {
    console.log(`SKIP ${file}`);
    continue;
  }

  const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8');
  const statements = sql.split('-- statement-break').map((s) => s.trim()).filter(Boolean);
  try {
    await db.batch(statements.map((statement) => ({ sql: statement, args: [] })), 'write');
    await db.execute({
      sql: 'INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)',
      args: [file, new Date().toISOString()]
    });
    console.log(`APPLIED ${file}`);
  } catch (error) {
    console.error(`Migration failed: ${file}`, error);
    process.exitCode = 1;
    break;
  }
}
await db.close();
