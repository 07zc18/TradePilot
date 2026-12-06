import { env } from '../config/env.js';
import {
  verifyCsrfToken,
  CSRF_COOKIE_NAME
} from '../services/csrf-token.service.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const allowedOrigin = new URL(env.CLIENT_ORIGIN).origin;

export function csrfOriginProtection(req, res, next) {
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  const fetchSite = req.get('sec-fetch-site');

  if (fetchSite === 'cross-site') {
    return res.status(403).json({
      error: 'Cross-site requests are not allowed.'
    });
  }

  const origin = req.get('origin');

  if (!origin) {
    return next();
  }

  let requestOrigin;

  try {
    requestOrigin = new URL(origin).origin;
  } catch {
    return res.status(403).json({
      error: 'Request origin is not allowed.'
    });
  }

  if (origin === 'null' || requestOrigin !== allowedOrigin) {
    return res.status(403).json({
      error: 'Request origin is not allowed.'
    });
  }

  return next();
}

export function csrfTokenProtection(req, res, next) {
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  const headerToken = req.get('x-csrf-token');
  const cookieValue = req.cookies?.[CSRF_COOKIE_NAME];

  if (!verifyCsrfToken(headerToken, cookieValue)) {
    return res.status(403).json({
      error: 'CSRF token missing or invalid.'
    });
  }

  return next();
}
