import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createMarketDataProviderService
} from '../src/services/market-data-provider.service.js';

test('Market data provider selection', async (t) => {
  await t.test('groups instruments by provider and preserves quote metadata', async () => {
    const calls = [];

    const usProvider = {
      id: 'us-test-provider',
      supportedExchanges: ['XNAS', 'XNYS'],
      async getQuotes(instruments) {
        calls.push({
          provider: this.id,
          instruments: instruments.map((item) => item.symbol)
        });

        return instruments.map((instrument) => ({
          instrument_id: instrument.id,
          symbol: instrument.symbol,
          source: 'us-test-provider',
          data_status: 'DELAYED'
        }));
      }
    };

    const malaysiaProvider = {
      id: 'malaysia-test-provider',
      supportedExchanges: ['XKLS'],
      async getQuotes(instruments) {
        calls.push({
          provider: this.id,
          instruments: instruments.map((item) => item.symbol)
        });

        return instruments.map((instrument) => ({
          instrument_id: instrument.id,
          symbol: instrument.symbol,
          source: 'malaysia-test-provider',
          data_status: 'LIVE'
        }));
      }
    };

    const service = createMarketDataProviderService([
      usProvider,
      malaysiaProvider
    ]);

    const instruments = [
      { id: '1', symbol: 'AAPL', exchange_mic: 'XNAS' },
      { id: '2', symbol: 'MAYBANK', exchange_mic: 'XKLS' },
      { id: '3', symbol: 'MSFT', exchange_mic: 'XNAS' },
      { id: '4', symbol: 'IBM', exchange_mic: 'XNYS' }
    ];

    const quotes = await service.getMarketDataQuotes(instruments);

    assert.deepEqual(calls, [
      {
        provider: 'us-test-provider',
        instruments: ['AAPL', 'MSFT', 'IBM']
      },
      {
        provider: 'malaysia-test-provider',
        instruments: ['MAYBANK']
      }
    ]);

    assert.equal(quotes.length, 4);

    assert.deepEqual(
      quotes.map((quote) => quote.symbol),
      ['AAPL', 'MAYBANK', 'MSFT', 'IBM']
    );

    assert.deepEqual(
      quotes.map((quote) => quote.source),
      [
        'us-test-provider',
        'malaysia-test-provider',
        'us-test-provider',
        'us-test-provider'
      ]
    );

    assert.deepEqual(
      quotes.map((quote) => quote.data_status),
      ['DELAYED', 'LIVE', 'DELAYED', 'DELAYED']
    );
  });

  await t.test('returns an empty array when no instruments are supplied', async () => {
    const service = createMarketDataProviderService([]);

    const quotes = await service.getMarketDataQuotes([]);

    assert.deepEqual(quotes, []);
  });

  await t.test('rejects an exchange without a configured provider', async () => {
    const service = createMarketDataProviderService([]);

    await assert.rejects(
      service.getMarketDataQuotes([
        { id: '1', symbol: 'UNKNOWN', exchange_mic: 'UNKNOWN' }
      ]),
      {
        message: 'No market-data provider configured for exchange: UNKNOWN'
      }
    );
  });
});
