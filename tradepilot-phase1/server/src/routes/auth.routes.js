import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import * as auth from '../services/auth.service.js';
import { db } from '../db/client.js';

const router = Router();
const registerSchema = z.object({
  username: z.string().trim().min(2).max(40),
  email: z.string().email().max(254),
  password: z.string().min(10).max(128)
});
const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(128)
});

router.post('/register', async (req, res, next) => {
  try {
    const input = registerSchema.parse(req.body);
    const user = await auth.register(input, req, res);
    res.status(201).json({ user });
  } catch (error) { next(error); }
});

router.post('/login', async (req, res, next) => {
  try {
    const input = loginSchema.parse(req.body);
    const user = await auth.login(input, req, res);
    res.json({ user });
  } catch (error) { next(error); }
});

router.post('/refresh', async (req, res, next) => {
  try {
    const user = await auth.refresh(req.cookies?.tp_refresh, res);
    res.json({ user });
  } catch (error) { next(error); }
});

router.post('/logout', async (req, res, next) => {
  try {
    await auth.logout(req.cookies?.tp_refresh, req.cookies?.tp_access, res);
    res.json({ message: 'Signed out.' });
  } catch (error) { next(error); }
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const result = await db.execute({
      sql: 'SELECT id, username, email, role, created_at FROM users WHERE id = ? AND status = ?',
      args: [req.user.id, 'active']
    });
    if (!result.rows[0]) return res.status(401).json({ error: 'Account is unavailable.' });
    res.json({ user: result.rows[0] });
  } catch (error) { next(error); }
});

export default router;
