import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/client.js';
import { requireAuth } from '../middleware/auth.js';
import { getMarketDataQuotes } from '../services/market-data.service.js';

const router = Router();

router.use(requireAuth);

const symbolSchema = z.string()
  .trim()
  .min(1)
  .max(20)
  .regex(/^[A-Z0-9][A-Z0-9._-]*$/);

router.get('/quotes', async (req, res, next) => {
  try {
    if (typeof req.query.symbols !== 'string') {
      return res.status(400).json({
        error: 'Provide a comma-separated symbols parameter.'
      });
    }

    const rawSymbols = req.query.symbols.split(',');

    if (rawSymbols.length > 50) {
      return res.status(400).json({
        error: 'A maximum of 50 symbols is allowed.'
      });
    }

    const parsedSymbols = rawSymbols.map((symbol) =>
      symbolSchema.safeParse(symbol.toUpperCase())
    );

    if (parsedSymbols.some((result) => !result.success)) {
      return res.status(400).json({
        error: 'One or more symbols are invalid.'
      });
    }

    const symbols = [
      ...new Set(parsedSymbols.map((result) => result.data))
    ];

    const placeholders = symbols.map(() => '?').join(', ');

    const result = await db.execute({
      sql: `SELECT
              id,
              symbol,
              name,
              exchange_mic,
              currency
            FROM instruments
            WHERE is_active = 1
              AND symbol IN (${placeholders})
            ORDER BY symbol, exchange_mic`,
      args: symbols
    });

    const foundSymbols = new Set(
      result.rows.map((instrument) => instrument.symbol.toUpperCase())
    );

    const quotes = await getMarketDataQuotes(result.rows);

    const dataStatuses = [...new Set(
      quotes.map((quote) => quote.data_status)
    )];

    const sources = [...new Set(
      quotes.map((quote) => quote.source)
    )];

    res.json({
      data_status: dataStatuses.length === 0
        ? 'UNAVAILABLE'
        : dataStatuses.length === 1
          ? dataStatuses[0]
          : 'MIXED',
      source: sources.length === 0
        ? 'none'
        : sources.length === 1
          ? sources[0]
          : 'multiple',
      generated_at: new Date().toISOString(),
      quotes,
      not_found: symbols.filter((symbol) => !foundSymbols.has(symbol))
    });
  } catch (error) {
    next(error);
  }
});

export default router;
