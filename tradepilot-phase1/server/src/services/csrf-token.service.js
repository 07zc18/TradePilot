import crypto from 'node:crypto';
import { env } from '../config/env.js';

export const CSRF_COOKIE_NAME = 'tp_csrf';

function signToken(token) {
  return crypto
    .createHmac('sha256', env.CSRF_SECRET)
    .update(token)
    .digest('base64url');
}

function safeEqual(left, right) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);

  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function createCsrfToken() {
  const token = crypto.randomBytes(32).toString('base64url');
  const signature = signToken(token);

  return {
    token,
    cookieValue: `${token}.${signature}`
  };
}

export function getCsrfTokenFromCookie(cookieValue) {
  if (typeof cookieValue !== 'string') return null;

  const parts = cookieValue.split('.');
  if (parts.length !== 2) return null;

  const [token, signature] = parts;

  if (
    !/^[A-Za-z0-9_-]{43}$/.test(token) ||
    !/^[A-Za-z0-9_-]{43}$/.test(signature)
  ) {
    return null;
  }

  const expectedSignature = signToken(token);

  return safeEqual(signature, expectedSignature) ? token : null;
}

export function verifyCsrfToken(headerToken, cookieValue) {
  if (
    typeof headerToken !== 'string' ||
    typeof cookieValue !== 'string'
  ) {
    return false;
  }

  const parts = cookieValue.split('.');

  if (parts.length !== 2) return false;

  const [cookieToken, signature] = parts;

  if (
    !/^[A-Za-z0-9_-]{43}$/.test(headerToken) ||
    !/^[A-Za-z0-9_-]{43}$/.test(cookieToken) ||
    !/^[A-Za-z0-9_-]{43}$/.test(signature)
  ) {
    return false;
  }

  const expectedSignature = signToken(cookieToken);

  return (
    safeEqual(headerToken, cookieToken) &&
    safeEqual(signature, expectedSignature)
  );
}
