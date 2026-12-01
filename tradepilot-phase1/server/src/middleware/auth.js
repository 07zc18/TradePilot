import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { db } from '../db/client.js';

export async function requireAuth(req, res, next) {
  const token = req.cookies?.tp_access;

  if (!token) {
    return res.status(401).json({
      error: 'Authentication required.'
    });
  }

  let payload;

  try {
    payload = jwt.verify(token, env.JWT_SECRET, {
      issuer: 'tradepilot-api',
      audience: 'tradepilot-client'
    });
  } catch {
    return res.status(401).json({
      error: 'Session expired. Please sign in again.'
    });
  }

  if (
    !payload ||
    typeof payload.sub !== 'string' ||
    typeof payload.sid !== 'string'
  ) {
    return res.status(401).json({
      error: 'Invalid authentication session.'
    });
  }

  try {
    const result = await db.execute({
      sql: `SELECT
              u.id,
              u.username,
              u.email,
              u.role
            FROM users u
            INNER JOIN sessions s ON s.user_id = u.id
            WHERE u.id = ?
              AND s.id = ?
              AND u.status = 'active'
              AND s.expires_at > ?`,
      args: [
        payload.sub,
        payload.sid,
        new Date().toISOString()
      ]
    });

    const user = result.rows[0];

    if (!user) {
      return res.status(401).json({
        error: 'Your account or session is no longer available. Please sign in again.'
      });
    }

    req.user = {
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
      sessionId: payload.sid
    };

    return next();
  } catch (error) {
    return next(error);
  }
}
