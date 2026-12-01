import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from './client.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(here, '../../migrations');

async function validateInstrumentMarketConsistency() {
  const result = await db.execute(`
    SELECT
      id,
      symbol,
      exchange_mic,
      country_code,
      currency
    FROM instruments
    WHERE NOT (
      (
        exchange_mic IN ('XNAS', 'XNYS', 'XASE')
        AND country_code = 'US'
        AND currency = 'USD'
      )
      OR
      (
        exchange_mic = 'XKLS'
        AND country_code = 'MY'
        AND currency = 'MYR'
      )
    )
  `);

  if (result.rows.length > 0) {
    console.error(
      'Migration blocked: inconsistent existing instrument records were found:'
    );

    for (const row of result.rows) {
      console.error({
        id: row.id,
        symbol: row.symbol,
        exchange_mic: row.exchange_mic,
        country_code: row.country_code,
        currency: row.currency
      });
    }

    throw new Error(
      'Resolve inconsistent instrument records before applying migration 0003.'
    );
  }

  console.log('PASS: Existing instrument market combinations are valid.');
}

try {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    )
  `);

  const files = (await fs.readdir(migrationsDir))
    .filter((name) => /^\d+_[a-z0-9_-]+\.sql$/i.test(name))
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

    if (file === '0003_instrument_market_consistency.sql') {
      await validateInstrumentMarketConsistency();
    }

    const sql = await fs.readFile(
      path.join(migrationsDir, file),
      'utf8'
    );

    const statements = sql
      .split('-- statement-break')
      .map((statement) => statement.trim())
      .filter(Boolean);

    const timestamp = new Date().toISOString();

    // Execute schema changes and migration tracking together.
    // libSQL batch runs the statements as one transaction.
    await db.batch([
      ...statements.map((statement) => ({
        sql: statement,
        args: []
      })),
      {
        sql: `INSERT INTO schema_migrations (version, applied_at)
              VALUES (?, ?)`,
        args: [file, timestamp]
      }
    ], 'write');

    console.log(`APPLIED ${file}`);
  }
} catch (error) {
  console.error('Database migration failed:', error);
  process.exitCode = 1;
} finally {
  await db.close();
}
