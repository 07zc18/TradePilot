import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/client.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

router.use(requireAuth);

function isUniqueConstraint(error) {
  return (
    String(error?.code || '').includes('CONSTRAINT_UNIQUE') ||
    String(error?.code || '').includes('CONSTRAINT_PRIMARYKEY') ||
    /UNIQUE constraint failed|PRIMARY KEY constraint failed/i.test(
      String(error?.message || '')
    )
  );
}

function conflict(res, message) {
  return res.status(409).json({ error: message });
}

// List only the authenticated user's watchlists.
router.get('/', async (req, res, next) => {
  try {
    const result = await db.execute({
      sql: `SELECT
              w.id,
              w.name,
              w.description,
              w.created_at,
              w.updated_at,
              COUNT(wi.id) AS item_count
            FROM watchlists w
            LEFT JOIN watchlist_items wi
              ON wi.watchlist_id = w.id
             AND wi.user_id = w.user_id
            WHERE w.user_id = ?
            GROUP BY w.id
            ORDER BY w.created_at DESC`,
      args: [req.user.id]
    });

    res.json({ watchlists: result.rows });
  } catch (error) {
    next(error);
  }
});

// Create a watchlist for the authenticated user.
router.post('/', async (req, res, next) => {
  try {
    const input = z.object({
      name: z.string().trim().min(1).max(80),
      description: z.string().trim().max(300).nullable().optional()
    }).strict().parse(req.body);

    const id = crypto.randomUUID();
    const timestamp = new Date().toISOString();
    const description = input.description || null;

    try {
      await db.execute({
        sql: `INSERT INTO watchlists
                (id, user_id, name, description, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?)`,
        args: [
          id,
          req.user.id,
          input.name,
          description,
          timestamp,
          timestamp
        ]
      });
    } catch (error) {
      if (isUniqueConstraint(error)) {
        return conflict(res, 'A watchlist with this name already exists.');
      }
      throw error;
    }

    res.status(201).json({
      watchlist: {
        id,
        name: input.name,
        description,
        created_at: timestamp,
        updated_at: timestamp,
        item_count: 0
      }
    });
  } catch (error) {
    next(error);
  }
});

// Get one watchlist and its instruments.
router.get('/:id', async (req, res, next) => {
  try {
    const result = await db.execute({
      sql: `SELECT id, name, description, created_at, updated_at
            FROM watchlists
            WHERE id = ? AND user_id = ?`,
      args: [req.params.id, req.user.id]
    });

    const watchlist = result.rows[0];

    if (!watchlist) {
      return res.status(404).json({ error: 'Watchlist not found.' });
    }

    const items = await db.execute({
      sql: `SELECT
              wi.id,
              wi.instrument_id,
              wi.notes,
              wi.added_at,
              i.symbol,
              i.name AS instrument_name,
              i.exchange_mic,
              i.country_code,
              i.currency,
              i.instrument_type
            FROM watchlist_items wi
            INNER JOIN instruments i ON i.id = wi.instrument_id
            WHERE wi.watchlist_id = ?
              AND wi.user_id = ?
            ORDER BY wi.added_at DESC`,
      args: [req.params.id, req.user.id]
    });

    res.json({
      watchlist,
      items: items.rows
    });
  } catch (error) {
    next(error);
  }
});

// Update a watchlist's name and/or description.
router.patch('/:id', async (req, res, next) => {
  try {
    const input = z.object({
      name: z.string().trim().min(1).max(80).optional(),
      description: z.string().trim().max(300).nullable().optional()
    }).strict().refine(
      (value) => Object.keys(value).length > 0,
      'At least one field must be provided.'
    ).parse(req.body);

    const existing = await db.execute({
      sql: 'SELECT id FROM watchlists WHERE id = ? AND user_id = ?',
      args: [req.params.id, req.user.id]
    });

    if (!existing.rows.length) {
      return res.status(404).json({ error: 'Watchlist not found.' });
    }

    const fields = [];
    const args = [];

    if (input.name !== undefined) {
      fields.push('name = ?');
      args.push(input.name);
    }

    if (input.description !== undefined) {
      fields.push('description = ?');
      args.push(input.description);
    }

    fields.push('updated_at = ?');
    args.push(new Date().toISOString(), req.params.id, req.user.id);

    try {
      await db.execute({
        sql: `UPDATE watchlists
              SET ${fields.join(', ')}
              WHERE id = ? AND user_id = ?`,
        args
      });
    } catch (error) {
      if (isUniqueConstraint(error)) {
        return conflict(res, 'A watchlist with this name already exists.');
      }
      throw error;
    }

    const updated = await db.execute({
      sql: `SELECT id, name, description, created_at, updated_at
            FROM watchlists
            WHERE id = ? AND user_id = ?`,
      args: [req.params.id, req.user.id]
    });

    res.json({ watchlist: updated.rows[0] });
  } catch (error) {
    next(error);
  }
});

// Delete only a watchlist owned by the authenticated user.
router.delete('/:id', async (req, res, next) => {
  try {
    const result = await db.execute({
      sql: 'DELETE FROM watchlists WHERE id = ? AND user_id = ?',
      args: [req.params.id, req.user.id]
    });

    if (Number(result.rowsAffected) === 0) {
      return res.status(404).json({ error: 'Watchlist not found.' });
    }

    res.json({ message: 'Watchlist deleted.' });
  } catch (error) {
    next(error);
  }
});

// Add an active instrument to an owned watchlist.
router.post('/:id/items', async (req, res, next) => {
  try {
    const input = z.object({
      instrument_id: z.string().trim().min(1).max(100),
      notes: z.string().trim().max(500).nullable().optional()
    }).strict().parse(req.body);

    const watchlist = await db.execute({
      sql: 'SELECT id FROM watchlists WHERE id = ? AND user_id = ?',
      args: [req.params.id, req.user.id]
    });

    if (!watchlist.rows.length) {
      return res.status(404).json({ error: 'Watchlist not found.' });
    }

    const instrument = await db.execute({
      sql: `SELECT id
            FROM instruments
            WHERE id = ? AND is_active = 1`,
      args: [input.instrument_id]
    });

    if (!instrument.rows.length) {
      return res.status(404).json({ error: 'Active instrument not found.' });
    }

    const id = crypto.randomUUID();
    const addedAt = new Date().toISOString();

    try {
      await db.execute({
        sql: `INSERT INTO watchlist_items
                (id, watchlist_id, user_id, instrument_id, notes, added_at)
              VALUES (?, ?, ?, ?, ?, ?)`,
        args: [
          id,
          req.params.id,
          req.user.id,
          input.instrument_id,
          input.notes || null,
          addedAt
        ]
      });
    } catch (error) {
      if (isUniqueConstraint(error)) {
        return conflict(res, 'This instrument is already in the watchlist.');
      }
      throw error;
    }

    res.status(201).json({
      item: {
        id,
        watchlist_id: req.params.id,
        instrument_id: input.instrument_id,
        notes: input.notes || null,
        added_at: addedAt
      }
    });
  } catch (error) {
    next(error);
  }
});

// Remove an item only from an owned watchlist.
router.delete('/:id/items/:itemId', async (req, res, next) => {
  try {
    const result = await db.execute({
      sql: `DELETE FROM watchlist_items
            WHERE id = ?
              AND watchlist_id = ?
              AND user_id = ?`,
      args: [req.params.itemId, req.params.id, req.user.id]
    });

    if (Number(result.rowsAffected) === 0) {
      return res.status(404).json({ error: 'Watchlist item not found.' });
    }

    res.json({ message: 'Watchlist item removed.' });
  } catch (error) {
    next(error);
  }
});

export default router;
