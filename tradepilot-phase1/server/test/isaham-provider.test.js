import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createIsahamProvider
} from '../src/providers/isaham.provider.js';

const instruments = [
  {
    id: 'instrument-maybank',
    symbol: 'MAYBANK',
    name: 'Malayan Banking Berhad',
    exchange_mic: 'XKLS',
    currency: 'MYR'
  },
  {
    id: 'instrument-tenaga',
    symbol: 'TENAGA',
    name: 'Tenaga Nasional Berhad',
    exchange_mic: 'XKLS',
    currency: 'MYR'
  }
];

function createResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return payload;
    }
  };
}

function successfulQuote(symbol, overrides = {}) {
  return {
    status: 'success',
    data: {
      symbol,
      last_price: 9.45,
      daily_change_amount: 0.05,
      daily_change_percent: 0.53,
      volume: 12500000,
      last_updated_timestamp: '2026-12-01T09:01:00+08:00',
      ...overrides
    },
    metadata: {
      timestamp: '2026-12-01T16:05:00+08:00',
      credits_used: 1
    }
  };
}

test('iSaham market-data provider', async (t) => {
  await t.test('requires an API token', () => {
    assert.throws(
      () => createIsahamProvider({ apiToken: '' }),
      { message: 'iSaham API token is required.' }
    );
  });

  await t.test('requests symbols separately with bearer authentication', async () => {
    const requests = [];
    const delays = [];
    let currentTime = 1000;

    const provider = createIsahamProvider({
      apiToken: 'test-token',
      requestIntervalMs: 550,
      now: () => currentTime,
      sleep: async (milliseconds) => {
        delays.push(milliseconds);
        currentTime += milliseconds;
      },
      fetchImpl: async (url, options) => {
        requests.push({ url: new URL(url), options });
        const symbol = new URL(url).searchParams.get('symbol');
        return createResponse(successfulQuote(symbol));
      }
    });

    const quotes = await provider.getQuotes(instruments);

    assert.equal(requests.length, 2);
    assert.deepEqual(
      requests.map(({ url }) => url.searchParams.get('symbol')),
      ['MAYBANK', 'TENAGA']
    );

    for (const { options } of requests) {
      assert.equal(options.method, 'GET');
      assert.equal(options.headers.authorization, 'Bearer test-token');
    }

    assert.deepEqual(delays, [550]);
    assert.equal(quotes.length, 2);

    assert.deepEqual(quotes[0], {
      instrument_id: 'instrument-maybank',
      symbol: 'MAYBANK',
      name: 'Malayan Banking Berhad',
      exchange_mic: 'XKLS',
      currency: 'MYR',
      price: 9.45,
      change: 0.05,
      change_percent: 0.53,
      volume: 12500000,
      provider_batch_timestamp: '2026-12-01T09:01:00+08:00',
      source: 'isaham',
      data_status: 'FRESHNESS_UNKNOWN'
    });
  });

  await t.test('serializes concurrent calls through the shared rate limiter', async () => {
    let currentTime = 1000;
    const requests = [];
    const delays = [];

    const provider = createIsahamProvider({
      apiToken: 'test-token',
      requestIntervalMs: 550,
      now: () => currentTime,
      sleep: async (milliseconds) => {
        delays.push(milliseconds);
        currentTime += milliseconds;
      },
      fetchImpl: async (url) => {
        const symbol = new URL(url).searchParams.get('symbol');
        requests.push(symbol);
        return createResponse(successfulQuote(symbol));
      }
    });

    await Promise.all([
      provider.getQuotes([instruments[0]]),
      provider.getQuotes([instruments[1]])
    ]);

    assert.deepEqual(requests, ['MAYBANK', 'TENAGA']);
    assert.deepEqual(delays, [550]);
  });

  await t.test('does not claim known freshness when timestamp is missing', async () => {
    const provider = createIsahamProvider({
      apiToken: 'test-token',
      fetchImpl: async () => createResponse(
        successfulQuote('MAYBANK', {
          last_updated_timestamp: null
        })
      )
    });

    const [quote] = await provider.getQuotes([instruments[0]]);

    assert.equal(quote.price, 9.45);
    assert.equal(quote.provider_batch_timestamp, null);
    assert.equal(quote.data_status, 'FRESHNESS_UNKNOWN');
  });

  await t.test('marks invalid prices as unavailable', async () => {
    const provider = createIsahamProvider({
      apiToken: 'test-token',
      fetchImpl: async () => createResponse(
        successfulQuote('MAYBANK', { last_price: null })
      )
    });

    const [quote] = await provider.getQuotes([instruments[0]]);

    assert.equal(quote.price, null);
    assert.equal(quote.change, null);
    assert.equal(quote.change_percent, null);
    assert.equal(quote.data_status, 'UNAVAILABLE');
  });

  await t.test('marks a stock not found by iSaham as unavailable', async () => {
    const provider = createIsahamProvider({
      apiToken: 'test-token',
      fetchImpl: async () => createResponse({ status: 'error' }, 404)
    });

    const [quote] = await provider.getQuotes([instruments[0]]);

    assert.equal(quote.price, null);
    assert.equal(quote.data_status, 'UNAVAILABLE');
  });

  await t.test('does not request anything for empty input', async () => {
    let called = false;

    const provider = createIsahamProvider({
      apiToken: 'test-token',
      fetchImpl: async () => {
        called = true;
        return createResponse({});
      }
    });

    assert.deepEqual(await provider.getQuotes([]), []);
    assert.equal(called, false);
  });

  await t.test('reports HTTP errors without exposing response bodies', async () => {
    const provider = createIsahamProvider({
      apiToken: 'test-token',
      fetchImpl: async () => createResponse(
        { message: 'Sensitive provider response' },
        429
      )
    });

    await assert.rejects(
      provider.getQuotes([instruments[0]]),
      {
        message: 'iSaham market-data request failed with HTTP 429.',
        status: 429
      }
    );
  });

  await t.test('rejects unsuccessful API response envelopes', async () => {
    const provider = createIsahamProvider({
      apiToken: 'test-token',
      fetchImpl: async () => createResponse({
        status: 'error',
        error: { code: 'QUOTA_EXCEEDED' }
      })
    });

    await assert.rejects(
      provider.getQuotes([instruments[0]]),
      {
        message: 'iSaham returned an unsuccessful market-data response.'
      }
    );
  });

  await t.test('supports only Bursa Malaysia instruments', () => {
    const provider = createIsahamProvider({ apiToken: 'test-token' });

    assert.deepEqual(provider.supportedExchanges, ['XKLS']);
    assert.equal(provider.supportedExchanges.includes('XNAS'), false);
  });
});
