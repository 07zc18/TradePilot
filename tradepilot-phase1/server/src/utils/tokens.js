import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export const newOpaqueToken = () =>
  crypto.randomBytes(48).toString('base64url');

export const hashToken = (token) =>
  crypto
    .createHash('sha256')
    .update(`${token}.${env.REFRESH_TOKEN_SECRET}`)
    .digest('hex');

export function createAccessToken(user, sessionId) {
  return jwt.sign(
    {
      sub: user.id,
      sid: sessionId,
      role: user.role,
      email: user.email
    },
    env.JWT_SECRET,
    {
      expiresIn: env.ACCESS_TOKEN_TTL,
      issuer: 'tradepilot-api',
      audience: 'tradepilot-client'
    }
  );
}
