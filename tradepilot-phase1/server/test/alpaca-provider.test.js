import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createAlpacaProvider
} from '../src/providers/alpaca.provider.js';

const instruments = [
  {
    id: 'instrument-aapl',
    symbol: 'AAPL',
    name: 'Apple Inc.',
    exchange_mic: 'XNAS',
    currency: 'USD'
  },
  {
    id: 'instrument-msft',
    symbol: 'MSFT',
    name: 'Microsoft Corporation',
    exchange_mic: 'XNAS',
    currency: 'USD'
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

test('Alpaca market-data provider', async (t) => {
  await t.test('requires both API credentials', () => {
    assert.throws(
      () => createAlpacaProvider({
        apiKey: '',
        apiSecret: ''
      }),
      {
        message: 'Alpaca API key and secret are required.'
      }
    );
  });

  await t.test('requests bulk IEX snapshots with server-side authentication', async () => {
    let requestUrl;
    let requestOptions;

    const provider = createAlpacaProvider({
      apiKey: 'test-key',
      apiSecret: 'test-secret',
      fetchImpl: async (url, options) => {
        requestUrl = url;
        requestOptions = options;

        return createResponse({
          AAPL: {
            latestTrade: {
              p: 200,
              t: '2026-12-01T10:00:00Z'
            },
            latestQuote: {
              bp: 199.9,
              ap: 200.1,
              t: '2026-12-01T10:00:01Z'
            },
            prevDailyBar: {
              c: 190
            }
          },
          MSFT: {
            latestTrade: {
              p: 410,
              t: '2026-12-01T10:00:02Z'
            },
            prevDailyBar: {
              c: 400
            }
          }
        });
      }
    });

    const quotes = await provider.getQuotes(instruments);

    const url = new URL(requestUrl);

    assert.equal(url.pathname, '/v2/stocks/snapshots');
    assert.equal(url.searchParams.get('symbols'), 'AAPL,MSFT');
    assert.equal(url.searchParams.get('feed'), 'iex');

    assert.equal(requestOptions.method, 'GET');
    assert.equal(requestOptions.headers['APCA-API-KEY-ID'], 'test-key');
    assert.equal(
      requestOptions.headers['APCA-API-SECRET-KEY'],
      'test-secret'
    );

    assert.equal(quotes.length, 2);

    assert.deepEqual(quotes[0], {
      instrument_id: 'instrument-aapl',
      symbol: 'AAPL',
      name: 'Apple Inc.',
      exchange_mic: 'XNAS',
      currency: 'USD',
      price: 200,
      change: 10,
      change_percent: 5.26,
      price_type: 'LAST_TRADE',
      data_timestamp: '2026-12-01T10:00:00Z',
      feed: 'iex',
      source: 'alpaca-iex',
      data_status: 'FRESHNESS_UNKNOWN'
    });

    assert.equal(quotes[1].price, 410);
    assert.equal(quotes[1].change, 10);
  });

  await t.test('uses bid-ask midpoint when latest trade is unavailable', async () => {
    const provider = createAlpacaProvider({
      apiKey: 'test-key',
      apiSecret: 'test-secret',
      fetchImpl: async () => createResponse({
        AAPL: {
          latestQuote: {
            bp: 99,
            ap: 101,
            t: '2026-12-01T10:00:00Z'
          },
          prevDailyBar: {
            c: 90
          }
        }
      })
    });

    const [quote] = await provider.getQuotes([instruments[0]]);

    assert.equal(quote.price, 100);
    assert.equal(quote.price_type, 'BID_ASK_MIDPOINT');
    assert.equal(quote.change, 10);
    assert.equal(quote.change_percent, 11.11);
  });

  await t.test('marks missing snapshots as unavailable', async () => {
    const provider = createAlpacaProvider({
      apiKey: 'test-key',
      apiSecret: 'test-secret',
      fetchImpl: async () => createResponse({})
    });

    const [quote] = await provider.getQuotes([instruments[0]]);

    assert.equal(quote.price, null);
    assert.equal(quote.change, null);
    assert.equal(quote.change_percent, null);
    assert.equal(quote.data_timestamp, null);
    assert.equal(quote.data_status, 'UNAVAILABLE');
  });

  await t.test('does not make an HTTP request for empty input', async () => {
    let called = false;

    const provider = createAlpacaProvider({
      apiKey: 'test-key',
      apiSecret: 'test-secret',
      fetchImpl: async () => {
        called = true;
        return createResponse({});
      }
    });

    assert.deepEqual(await provider.getQuotes([]), []);
    assert.equal(called, false);
  });

  await t.test('reports provider HTTP errors without exposing response bodies', async () => {
    const provider = createAlpacaProvider({
      apiKey: 'test-key',
      apiSecret: 'test-secret',
      fetchImpl: async () => createResponse(
        { message: 'Sensitive provider response' },
        429
      )
    });

    await assert.rejects(
      provider.getQuotes([instruments[0]]),
      {
        message: 'Alpaca market-data request failed with HTTP 429.',
        status: 429
      }
    );
  });

  await t.test('supports only US exchanges', () => {
    const provider = createAlpacaProvider({
      apiKey: 'test-key',
      apiSecret: 'test-secret'
    });

    assert.deepEqual(
      provider.supportedExchanges,
      ['XNAS', 'XNYS', 'XASE']
    );

    assert.equal(provider.supportedExchanges.includes('XKLS'), false);
  });
});
