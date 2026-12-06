import crypto from 'node:crypto';
import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import { db } from '../db/client.js';
import { env } from '../config/env.js';
import { createAuthToken, consumeAuthToken } from './auth-token.service.js';
import {
  createAccessToken,
  hashToken,
  newOpaqueToken
} from '../utils/tokens.js';

const now = () => new Date().toISOString();
const newId = () => crypto.randomUUID();

export const cookieOptions = {
  httpOnly: true,
  secure: env.COOKIE_SECURE,
  sameSite: 'lax',
  path: '/'
};

function setAuthCookies(res, user, refreshToken, sessionId) {
  res.cookie('tp_access', createAccessToken(user, sessionId), {
    ...cookieOptions,
    maxAge: 15 * 60 * 1000
  });

  res.cookie('tp_refresh', refreshToken, {
    ...cookieOptions,
    maxAge: env.REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000
  });
}

function authenticationError(message) {
  const error = new Error(message);
  error.status = 401;
  return error;
}

export async function register(
  { username, email, password },
  req,
  res,
  emailService
) {
  if (!emailService?.sendVerificationEmail) {
    throw new Error('Email verification service is unavailable.');
  }

  const normalizedEmail = email.trim().toLowerCase();

  const existing = await db.execute({
    sql: 'SELECT id FROM users WHERE email = ?',
    args: [normalizedEmail]
  });

  if (existing.rows.length) {
    const error = new Error(
      'An account with this email already exists.'
    );
    error.status = 409;
    throw error;
  }

  const timestamp = now();

  const user = {
    id: newId(),
    username: username.trim(),
    email: normalizedEmail,
    role: 'user',
    status: 'pending_verification'
  };

  const passwordHash = await argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1
  });

  await db.batch([
    {
      sql: `INSERT INTO users
            (id, username, email, password_hash, role, status, created_at, updated_at)
            VALUES (?, ?, ?, ?, 'user', 'pending_verification', ?, ?)`,
      args: [
        user.id,
        user.username,
        user.email,
        passwordHash,
        timestamp,
        timestamp
      ]
    },
    {
      sql: `INSERT INTO user_settings (user_id, updated_at)
            VALUES (?, ?)`,
      args: [user.id, timestamp]
    },
    {
      sql: `INSERT INTO portfolios
            (id, user_id, name, base_currency, created_at, updated_at)
            VALUES (?, ?, 'My Portfolio', 'USD', ?, ?)`,
      args: [newId(), user.id, timestamp, timestamp]
    },
    {
      sql: `INSERT INTO audit_logs
            (id, user_id, action, resource_type, resource_id, ip_address, created_at)
            VALUES (?, ?, 'auth.register', 'user', ?, ?, ?)`,
      args: [
        newId(),
        user.id,
        user.id,
        req.ip,
        timestamp
      ]
    }
  ], 'write');

  try {
    const token = await createAuthToken(
      user.id,
      'email_verification',
      24 * 60 * 60 * 1000
    );

    await emailService.sendVerificationEmail({
      to: user.email,
      token
    });
  } catch (error) {
    await db.execute({
      sql: 'DELETE FROM users WHERE id = ? AND status = ?',
      args: [user.id, 'pending_verification']
    });

    throw error;
  }

  return user;
}

export async function verifyEmail(token) {
  const userId = await consumeAuthToken(
    token,
    'email_verification'
  );

  if (!userId) {
    const error = new Error(
      'Verification link is invalid, expired, or already used.'
    );
    error.status = 400;
    throw error;
  }

  const result = await db.execute({
    sql: `UPDATE users
          SET status = 'active', updated_at = ?
          WHERE id = ? AND status = 'pending_verification'`,
    args: [now(), userId]
  });

  if (Number(result.rowsAffected) !== 1) {
    const error = new Error(
      'Verification link is invalid, expired, or already used.'
    );
    error.status = 400;
    throw error;
  }

  return { verified: true };
}

export async function requestPasswordReset(email, emailService) {
  if (!emailService?.sendPasswordResetEmail) {
    throw new Error('Password reset email service is unavailable.');
  }

  const normalizedEmail = email.trim().toLowerCase();

  const result = await db.execute({
    sql: `SELECT id, email
          FROM users
          WHERE email = ? AND status = 'active'`,
    args: [normalizedEmail]
  });

  const user = result.rows[0];

  // Return the same result for unknown and inactive accounts.
  if (!user) return;

  const token = await createAuthToken(
    user.id,
    'password_reset',
    60 * 60 * 1000
  );

  try {
    await emailService.sendPasswordResetEmail({
      to: user.email,
      token
    });
  } catch (error) {
    await db.execute({
      sql: `DELETE FROM auth_tokens
            WHERE user_id = ? AND purpose = 'password_reset'`,
      args: [user.id]
    });
    throw error;
  }
}

export async function resetPassword(token, password, res) {
  const userId = await consumeAuthToken(token, 'password_reset');

  if (!userId) {
    const error = new Error(
      'Password reset link is invalid, expired, or already used.'
    );
    error.status = 400;
    throw error;
  }

  const passwordHash = await argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1
  });

  const timestamp = now();

  await db.batch([
    {
      sql: `UPDATE users
            SET password_hash = ?, updated_at = ?
            WHERE id = ? AND status = 'active'`,
      args: [passwordHash, timestamp, userId]
    },
    {
      sql: 'DELETE FROM sessions WHERE user_id = ?',
      args: [userId]
    },
    {
      sql: `DELETE FROM auth_tokens
            WHERE user_id = ? AND purpose = 'password_reset'`,
      args: [userId]
    },
    {
      sql: `INSERT INTO audit_logs
            (id, user_id, action, resource_type, resource_id, created_at)
            VALUES (?, ?, 'auth.password_reset', 'user', ?, ?)`,
      args: [newId(), userId, userId, timestamp]
    }
  ], 'write');

  clearAuthCookies(res);

  return { reset: true };
}

export async function login({ email, password }, req, res) {
  const result = await db.execute({
    sql: `SELECT id, username, email, password_hash, role, status
          FROM users
          WHERE email = ?`,
    args: [email.trim().toLowerCase()]
  });

  const row = result.rows[0];

  const valid =
    row &&
    row.status === 'active' &&
    await argon2.verify(row.password_hash, password);

  if (!valid) {
    await db.execute({
      sql: `INSERT INTO audit_logs
            (id, user_id, action, resource_type, ip_address, created_at)
            VALUES (?, ?, 'auth.login_failed', 'user', ?, ?)`,
      args: [
        newId(),
        row?.id ?? null,
        req.ip,
        now()
      ]
    });

    const error = new Error('Email or password is incorrect.');
    error.status = 401;
    throw error;
  }

  const user = {
    id: row.id,
    username: row.username,
    email: row.email,
    role: row.role
  };

  const refreshToken = newOpaqueToken();
  const sessionId = newId();
  const timestamp = now();

  const expiresAt = new Date(
    Date.now() + env.REFRESH_TOKEN_DAYS * 86400000
  ).toISOString();

  await db.batch([
    {
      sql: `INSERT INTO sessions
            (id, user_id, refresh_token_hash, expires_at, created_at, last_used_at)
            VALUES (?, ?, ?, ?, ?, ?)`,
      args: [
        sessionId,
        user.id,
        hashToken(refreshToken),
        expiresAt,
        timestamp,
        timestamp
      ]
    },
    {
      sql: `INSERT INTO audit_logs
            (id, user_id, action, resource_type, resource_id, ip_address, created_at)
            VALUES (?, ?, 'auth.login', 'user', ?, ?, ?)`,
      args: [
        newId(),
        user.id,
        user.id,
        req.ip,
        timestamp
      ]
    }
  ], 'write');

  setAuthCookies(res, user, refreshToken, sessionId);

  return user;
}

export async function refresh(refreshToken, res) {
  if (!refreshToken) {
    clearAuthCookies(res);
    throw authenticationError('Refresh session is missing.');
  }

  const previousHash = hashToken(refreshToken);

  const result = await db.execute({
    sql: `SELECT
            s.id AS session_id,
            s.user_id,
            s.expires_at,
            u.username,
            u.email,
            u.role,
            u.status
          FROM sessions s
          INNER JOIN users u ON u.id = s.user_id
          WHERE s.refresh_token_hash = ?`,
    args: [previousHash]
  });

  const row = result.rows[0];

  if (!row) {
    // An unknown token may be an old token from a concurrent refresh.
    // Do not clear cookies that may have been rotated by another request.
    throw authenticationError(
      'Refresh session is invalid or expired.'
    );
  }

  if (
    row.status !== 'active' ||
    new Date(row.expires_at) <= new Date()
  ) {
    await db.execute({
      sql: 'DELETE FROM sessions WHERE id = ?',
      args: [row.session_id]
    });

    clearAuthCookies(res);

    throw authenticationError(
      'Refresh session is invalid or expired.'
    );
  }

  const nextToken = newOpaqueToken();
  const nextHash = hashToken(nextToken);
  const timestamp = now();

  const nextExpiresAt = new Date(
    Date.now() + env.REFRESH_TOKEN_DAYS * 86400000
  ).toISOString();

  // Atomic rotation:
  // The old token hash must still match.
  // Only one concurrent request can successfully rotate it.
  const updateResult = await db.execute({
    sql: `UPDATE sessions
          SET refresh_token_hash = ?,
              expires_at = ?,
              last_used_at = ?
          WHERE id = ?
            AND refresh_token_hash = ?
            AND expires_at > ?
            AND EXISTS (
              SELECT 1
              FROM users
              WHERE users.id = sessions.user_id
                AND users.status = 'active'
            )`,
    args: [
      nextHash,
      nextExpiresAt,
      timestamp,
      row.session_id,
      previousHash,
      timestamp
    ]
  });

  if (Number(updateResult.rowsAffected) !== 1) {
    // Another request may have successfully rotated this token.
    // Reject this request without clearing the winning response's cookies.
    throw authenticationError(
      'Refresh token has already been used or is no longer valid.'
    );
  }

  const user = {
    id: row.user_id,
    username: row.username,
    email: row.email,
    role: row.role
  };

  setAuthCookies(res, user, nextToken, row.session_id);

  return user;
}

export async function logout(refreshToken, accessToken, res) {
  let sessionDeleted = false;

  if (refreshToken) {
    const result = await db.execute({
      sql: `DELETE FROM sessions
            WHERE refresh_token_hash = ?`,
      args: [hashToken(refreshToken)]
    });

    sessionDeleted = Number(result.rowsAffected) === 1;
  }

  // If the refresh cookie is missing or stale, verify the access JWT
  // before using its session ID. Never trust an unverified cookie claim.
  if (!sessionDeleted && accessToken) {
    try {
      const payload = jwt.verify(accessToken, env.JWT_SECRET, {
        issuer: 'tradepilot-api',
        audience: 'tradepilot-client'
      });

      if (
        payload &&
        typeof payload.sub === 'string' &&
        typeof payload.sid === 'string'
      ) {
        await db.execute({
          sql: `DELETE FROM sessions
                WHERE id = ?
                  AND user_id = ?`,
          args: [payload.sid, payload.sub]
        });
      }
    } catch {
      // Invalid or expired access cookies cannot identify a session.
    }
  }

  clearAuthCookies(res);
}

export function clearAuthCookies(res) {
  res.clearCookie('tp_access', cookieOptions);
  res.clearCookie('tp_refresh', cookieOptions);
}
