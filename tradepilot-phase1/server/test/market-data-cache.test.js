import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createProviderQuoteCache
} from '../src/services/market-data-cache.service.js';

const instruments = [
  { id: 'instrument-1', symbol: 'AAPL' }
];

function createQuote(instrument, price = 100) {
  return {
    instrument_id: instrument.id,
    symbol: instrument.symbol,
    price,
    source: 'test-provider',
    data_timestamp: '2026-12-01T10:00:00Z'
  };
}

test('Market data cache', async (t) => {
  await t.test('caches successful provider responses', async () => {
    let calls = 0;
    let clock = 1000;

    const provider = {
      id: 'test-provider',
      async getQuotes(items) {
        calls += 1;
        return items.map((item) => createQuote(item));
      }
    };

    const cache = createProviderQuoteCache(provider, {
      ttlMs: 10000,
      now: () => clock
    });

    const first = await cache.getQuotes(instruments);
    const second = await cache.getQuotes(instruments);

    assert.equal(calls, 1);
    assert.equal(first[0].cache.status, 'MISS');
    assert.equal(second[0].cache.status, 'HIT');
    assert.equal(second[0].price, 100);
    assert.equal(second[0].data_timestamp, '2026-12-01T10:00:00Z');
  });

  await t.test('expires cached data after its TTL', async () => {
    let calls = 0;
    let clock = 1000;

    const provider = {
      id: 'test-provider',
      async getQuotes(items) {
        calls += 1;
        return items.map((item) => createQuote(item, calls * 100));
      }
    };

    const cache = createProviderQuoteCache(provider, {
      ttlMs: 1000,
      now: () => clock
    });

    await cache.getQuotes(instruments);

    clock += 1000;

    const result = await cache.getQuotes(instruments);

    assert.equal(calls, 2);
    assert.equal(result[0].cache.status, 'MISS');
    assert.equal(result[0].price, 200);
  });

  await t.test('evicts the oldest batch when the cache is full', async () => {
    let calls = 0;

    const provider = {
      id: 'test-provider',
      async getQuotes(items) {
        calls += 1;
        return items.map((item) => createQuote(item, calls * 100));
      }
    };

    const cache = createProviderQuoteCache(provider, {
      ttlMs: 10000,
      maxEntries: 2
    });

    const first = [{ id: 'instrument-1', symbol: 'AAPL' }];
    const second = [{ id: 'instrument-2', symbol: 'MSFT' }];
    const third = [{ id: 'instrument-3', symbol: 'NVDA' }];

    await cache.getQuotes(first);
    await cache.getQuotes(second);
    await cache.getQuotes(third);

    const result = await cache.getQuotes(first);

    assert.equal(calls, 4);
    assert.equal(result[0].cache.status, 'MISS');
    assert.equal(result[0].price, 400);
  });

  await t.test('rejects an invalid cache entry limit', () => {
    assert.throws(
      () => createProviderQuoteCache(
        { id: 'test-provider', getQuotes: async () => [] },
        { ttlMs: 10000, maxEntries: 0 }
      ),
      { message: 'Market-data cache maxEntries must be a positive integer.' }
    );
  });

  await t.test('deduplicates concurrent identical requests', async () => {
    let calls = 0;

    const provider = {
      id: 'test-provider',
      async getQuotes(items) {
        calls += 1;
        await new Promise((resolve) => setTimeout(resolve, 10));
        return items.map((item) => createQuote(item));
      }
    };

    const cache = createProviderQuoteCache(provider, {
      ttlMs: 10000
    });

    const [first, second] = await Promise.all([
      cache.getQuotes(instruments),
      cache.getQuotes(instruments)
    ]);

    assert.equal(calls, 1);
    assert.equal(first[0].price, second[0].price);
  });

  await t.test('returns stale cache when provider fails', async () => {
    let calls = 0;
    let clock = 1000;

    const provider = {
      id: 'test-provider',
      async getQuotes(items) {
        calls += 1;

        if (calls > 1) {
          throw new Error('Provider unavailable');
        }

        return items.map((item) => createQuote(item));
      }
    };

    const cache = createProviderQuoteCache(provider, {
      ttlMs: 1000,
      now: () => clock
    });

    await cache.getQuotes(instruments);

    clock += 5000;

    const result = await cache.getQuotes(instruments);

    assert.equal(calls, 2);
    assert.equal(result[0].cache.status, 'STALE');
    assert.equal(result[0].cache.age_ms, 5000);
    assert.equal(result[0].price, 100);
  });

  await t.test('does not hide provider errors without a cached quote', async () => {
    const provider = {
      id: 'test-provider',
      async getQuotes() {
        throw new Error('Provider unavailable');
      }
    };

    const cache = createProviderQuoteCache(provider, {
      ttlMs: 10000
    });

    await assert.rejects(
      cache.getQuotes(instruments),
      { message: 'Provider unavailable' }
    );
  });

  await t.test('returns an empty array without calling the provider', async () => {
    let calls = 0;

    const provider = {
      id: 'test-provider',
      async getQuotes() {
        calls += 1;
        return [];
      }
    };

    const cache = createProviderQuoteCache(provider, {
      ttlMs: 10000
    });

    assert.deepEqual(await cache.getQuotes([]), []);
    assert.equal(calls, 0);
  });
});
