import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/client.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
router.patch('/me', requireAuth, async (req, res, next) => {
  try {
    const body = z.object({ username: z.string().trim().min(2).max(40) }).strict().parse(req.body);
    await db.execute({
      sql: 'UPDATE users SET username = ?, updated_at = ? WHERE id = ?',
      args: [body.username, new Date().toISOString(), req.user.id]
    });
    const result = await db.execute({
      sql: 'SELECT id, username, email, role, created_at FROM users WHERE id = ?',
      args: [req.user.id]
    });
    res.json({ user: result.rows[0] });
  } catch (error) { next(error); }
});
export default router;
