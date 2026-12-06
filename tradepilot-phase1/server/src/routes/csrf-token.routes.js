import { Router } from 'express';
import { env } from '../config/env.js';
import {
  createCsrfToken,
  getCsrfTokenFromCookie,
  CSRF_COOKIE_NAME
} from '../services/csrf-token.service.js';

const router = Router();

router.get('/', (req, res) => {
  const existingToken = getCsrfTokenFromCookie(
    req.cookies?.[CSRF_COOKIE_NAME]
  );

  res.set('Cache-Control', 'no-store');

  if (existingToken) {
    return res.json({ csrfToken: existingToken });
  }

  const { token, cookieValue } = createCsrfToken();

  res.cookie(CSRF_COOKIE_NAME, cookieValue, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'lax',
    path: '/',
    maxAge: 24 * 60 * 60 * 1000
  });

  return res.json({ csrfToken: token });
});

export default router;
