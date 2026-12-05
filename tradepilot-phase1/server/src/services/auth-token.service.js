import crypto from 'node:crypto';
import { db } from '../db/client.js';
import {
  hashToken,
  newOpaqueToken
} from '../utils/tokens.js';

const purposes = new Set([
  'email_verification',
  'password_reset'
]);

export async function createAuthToken(userId, purpose, ttlMs) {
  if (!purposes.has(purpose)) {
    throw new Error('Invalid authentication token purpose.');
  }

  if (typeof userId !== 'string' || !userId) {
    throw new Error('A valid user ID is required.');
  }

  if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
    throw new Error('Token expiry must be positive.');
  }

  const token = newOpaqueToken();
  const timestamp = new Date().toISOString();
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();

  await db.batch([
    {
      sql: `DELETE FROM auth_tokens
            WHERE user_id = ? AND purpose = ?`,
      args: [userId, purpose]
    },
    {
      sql: `INSERT INTO auth_tokens
            (id, user_id, token_hash, purpose, expires_at, created_at)
            VALUES (?, ?, ?, ?, ?, ?)`,
      args: [
        crypto.randomUUID(),
        userId,
        hashToken(token),
        purpose,
        expiresAt,
        timestamp
      ]
    }
  ], 'write');

  return token;
}

export async function consumeAuthToken(token, purpose) {
  if (
    typeof token !== 'string' ||
    !token ||
    !purposes.has(purpose)
  ) {
    return null;
  }

  const result = await db.execute({
    sql: `DELETE FROM auth_tokens
          WHERE token_hash = ? AND purpose = ?
          RETURNING user_id, expires_at`,
    args: [hashToken(token), purpose]
  });

  const row = result.rows[0];

  if (!row || new Date(row.expires_at) <= new Date()) {
    return null;
  }

  return row.user_id;
}
