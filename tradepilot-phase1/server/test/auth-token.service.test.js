import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { db } from '../src/db/client.js';
import { env } from '../src/config/env.js';
import {
  createAuthToken,
  consumeAuthToken
} from '../src/services/auth-token.service.js';
import { hashToken } from '../src/utils/tokens.js';

if (
  !env.DATABASE_URL.startsWith('file:') ||
  !env.DATABASE_URL.includes('tradepilot-test.db')
) {
  throw new Error(
    'SAFETY STOP: Auth token tests require tradepilot-test.db.'
  );
}

test('authentication token service', async (t) => {
  const userId = crypto.randomUUID();
  const timestamp = new Date().toISOString();

  await db.execute({
    sql: `INSERT INTO users
          (id, username, email, password_hash, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)`,
    args: [
      userId,
      'Auth Token Test',
      `auth-token-${userId}@example.com`,
      'test-password-hash',
      timestamp,
      timestamp
    ]
  });

  try {
    await t.test('creates a random opaque token', async () => {
      const token = await createAuthToken(
        userId,
        'email_verification',
        60000
      );

      assert.equal(typeof token, 'string');
      assert.ok(token.length >= 40);

      const stored = await db.execute({
        sql: 'SELECT token_hash FROM auth_tokens WHERE user_id = ?',
        args: [userId]
      });

      assert.equal(stored.rows.length, 1);
      assert.equal(stored.rows[0].token_hash, hashToken(token));
      assert.notEqual(stored.rows[0].token_hash, token);
    });

    await t.test('rejects invalid token purposes and expiry', async () => {
      await assert.rejects(
        createAuthToken(userId, 'invalid-purpose', 60000),
        /Invalid authentication token purpose/
      );

      await assert.rejects(
        createAuthToken(userId, 'password_reset', 0),
        /Token expiry must be positive/
      );
    });

    await t.test('replaces previous tokens for the same purpose', async () => {
      const oldToken = await createAuthToken(
        userId,
        'password_reset',
        60000
      );

      const newToken = await createAuthToken(
        userId,
        'password_reset',
        60000
      );

      assert.notEqual(oldToken, newToken);
      assert.equal(
        await consumeAuthToken(oldToken, 'password_reset'),
        null
      );

      assert.equal(
        await consumeAuthToken(newToken, 'password_reset'),
        userId
      );
    });

    await t.test('enforces token purpose and one-time consumption', async () => {
      const token = await createAuthToken(
        userId,
        'email_verification',
        60000
      );

      assert.equal(
        await consumeAuthToken(token, 'password_reset'),
        null
      );

      assert.equal(
        await consumeAuthToken(token, 'email_verification'),
        userId
      );

      assert.equal(
        await consumeAuthToken(token, 'email_verification'),
        null
      );
    });

    await t.test('rejects expired tokens', async () => {
      const token = await createAuthToken(
        userId,
        'password_reset',
        60000
      );

      await db.execute({
        sql: `UPDATE auth_tokens
              SET expires_at = ?
              WHERE token_hash = ?`,
        args: [
          new Date(Date.now() - 60000).toISOString(),
          hashToken(token)
        ]
      });

      assert.equal(
        await consumeAuthToken(token, 'password_reset'),
        null
      );

      const remaining = await db.execute({
        sql: 'SELECT id FROM auth_tokens WHERE token_hash = ?',
        args: [hashToken(token)]
      });

      assert.equal(remaining.rows.length, 0);
    });
  } finally {
    await db.execute({
      sql: 'DELETE FROM users WHERE id = ?',
      args: [userId]
    });
  }
});
