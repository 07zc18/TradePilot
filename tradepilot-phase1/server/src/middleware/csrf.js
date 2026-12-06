import { env } from '../config/env.js';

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

  // Preserve compatibility with non-browser API clients.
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
