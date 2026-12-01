import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/client.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
const currencies = ['USD', 'MYR'];

router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const result = await db.execute({
      sql: `SELECT id, name, base_currency, created_at, updated_at
            FROM portfolios WHERE user_id = ? ORDER BY created_at DESC`,
      args: [req.user.id]
    });
    res.json({ portfolios: result.rows });
  } catch (error) { next(error); }
});

router.post('/', async (req, res, next) => {
  try {
    const input = z.object({
      name: z.string().trim().min(1).max(80),
      base_currency: z.enum(currencies).default('USD')
    }).strict().parse(req.body);
    const id = crypto.randomUUID();
    const timestamp = new Date().toISOString();
    await db.execute({
      sql: `INSERT INTO portfolios (id, user_id, name, base_currency, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)`,
      args: [id, req.user.id, input.name, input.base_currency, timestamp, timestamp]
    });
    res.status(201).json({ portfolio: { id, ...input, created_at: timestamp, updated_at: timestamp } });
  } catch (error) { next(error); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const result = await db.execute({
      sql: `SELECT id, name, base_currency, created_at, updated_at
            FROM portfolios WHERE id = ? AND user_id = ?`,
      args: [req.params.id, req.user.id]
    });
    if (!result.rows[0]) return res.status(404).json({ error: 'Portfolio not found.' });
    res.json({ portfolio: result.rows[0] });
  } catch (error) { next(error); }
});

router.patch('/:id', async (req, res, next) => {
  try {
    const input = z.object({
      name: z.string().trim().min(1).max(80).optional(),
      base_currency: z.enum(currencies).optional()
    }).strict().refine((v) => Object.keys(v).length > 0).parse(req.body);
    const existing = await db.execute({
      sql: 'SELECT id FROM portfolios WHERE id = ? AND user_id = ?',
      args: [req.params.id, req.user.id]
    });
    if (!existing.rows.length) return res.status(404).json({ error: 'Portfolio not found.' });

    const fields = [];
    const args = [];
    if (input.name !== undefined) { fields.push('name = ?'); args.push(input.name); }
    if (input.base_currency !== undefined) { fields.push('base_currency = ?'); args.push(input.base_currency); }
    fields.push('updated_at = ?');
    args.push(new Date().toISOString(), req.params.id, req.user.id);
    await db.execute({
      sql: `UPDATE portfolios SET ${fields.join(', ')} WHERE id = ? AND user_id = ?`,
      args
    });
    const result = await db.execute({
      sql: 'SELECT id, name, base_currency, created_at, updated_at FROM portfolios WHERE id = ? AND user_id = ?',
      args: [req.params.id, req.user.id]
    });
    res.json({ portfolio: result.rows[0] });
  } catch (error) { next(error); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const result = await db.execute({
      sql: 'DELETE FROM portfolios WHERE id = ? AND user_id = ?',
      args: [req.params.id, req.user.id]
    });
    if (Number(result.rowsAffected) === 0) return res.status(404).json({ error: 'Portfolio not found.' });
    res.json({ message: 'Portfolio deleted.' });
  } catch (error) { next(error); }
});

export default router;
