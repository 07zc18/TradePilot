import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import * as auth from '../services/auth.service.js';
import { createAuthEmailService } from '../services/auth-email.service.js';
import { db } from '../db/client.js';

export function createAuthRouter({
  emailService = createAuthEmailService(),
  rateLimiters = {}
} = {}) {
  const router = Router();
  const passThrough = (_req, _res, next) => next();

  const registerSchema = z.object({
    username: z.string().trim().min(2).max(40),
    email: z.string().email().max(254),
    password: z.string().min(10).max(128)
  });

  const loginSchema = z.object({
    email: z.string().email().max(254),
    password: z.string().min(1).max(128)
  });

  router.post('/register', rateLimiters.register || passThrough, async (req, res, next) => {
    try {
      const input = registerSchema.parse(req.body);
      const user = await auth.register(input, req, res, emailService);
      res.status(201).json({ user });
    } catch (error) {
      next(error);
    }
  });

  router.post('/verify-email', rateLimiters.verifyEmail || passThrough, async (req, res, next) => {
    try {
      const input = z.object({
        token: z.string().min(1).max(512)
      }).parse(req.body);

      const result = await auth.verifyEmail(input.token);
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  router.post('/forgot-password', rateLimiters.forgotPassword || passThrough, async (req, res, next) => {
    try {
      const input = z.object({
        email: z.string().email().max(254)
      }).parse(req.body);

      await auth.requestPasswordReset(input.email, emailService);

      res.json({
        message: 'If an active account exists for that email, a password reset link will be sent.'
      });
    } catch (error) {
      next(error);
    }
  });

  router.post('/reset-password', rateLimiters.resetPassword || passThrough, async (req, res, next) => {
    try {
      const input = z.object({
        token: z.string().min(1).max(512),
        password: z.string().min(10).max(128)
      }).parse(req.body);

      const result = await auth.resetPassword(
        input.token,
        input.password,
        res
      );

      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  router.post('/login', rateLimiters.login || passThrough, async (req, res, next) => {
    try {
      const input = loginSchema.parse(req.body);
      const user = await auth.login(input, req, res);
      res.json({ user });
    } catch (error) {
      next(error);
    }
  });

  router.post('/refresh', rateLimiters.refresh || passThrough, async (req, res, next) => {
    try {
      const user = await auth.refresh(req.cookies?.tp_refresh, res);
      res.json({ user });
    } catch (error) {
      next(error);
    }
  });

  router.post('/logout', rateLimiters.logout || passThrough, async (req, res, next) => {
    try {
      await auth.logout(
        req.cookies?.tp_refresh,
        req.cookies?.tp_access,
        res
      );
      res.json({ message: 'Signed out.' });
    } catch (error) {
      next(error);
    }
  });

  router.get('/me', requireAuth, async (req, res, next) => {
    try {
      const result = await db.execute({
        sql: `SELECT id, username, email, role, created_at
              FROM users
              WHERE id = ? AND status = ?`,
        args: [req.user.id, 'active']
      });

      if (!result.rows[0]) {
        return res.status(401).json({
          error: 'Account is unavailable.'
        });
      }

      res.json({ user: result.rows[0] });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

export default createAuthRouter;
