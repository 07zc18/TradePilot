import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createConfiguredMarketDataProviders,
  createMarketDataProviderService
} from '../src/services/market-data-provider.service.js';

const realConfig = {
  MARKET_DATA_MODE: 'real',
  ALPACA_API_KEY: 'test-alpaca-key',
  ALPACA_API_SECRET: 'test-alpaca-secret',
  ISAHAM_API_TOKEN: 'test-isaham-token'
};

test('Market data provider configuration', async (t) => {
  await t.test('mock mode selects only the simulated provider', () => {
    const providers = createConfiguredMarketDataProviders({
      MARKET_DATA_MODE: 'mock',
      ALPACA_API_KEY: '',
      ALPACA_API_SECRET: '',
      ISAHAM_API_TOKEN: ''
    });

    assert.equal(providers.length, 1);
    assert.equal(providers[0].id, 'tradepilot-mock');
  });

  await t.test('real mode selects Alpaca and iSaham', () => {
    const providers = createConfiguredMarketDataProviders(realConfig);

    assert.deepEqual(
      providers.map((provider) => provider.id),
      ['alpaca-iex', 'isaham']
    );

    assert.deepEqual(providers[0].supportedExchanges, [
      'XNAS', 'XNYS', 'XASE'
    ]);

    assert.deepEqual(providers[1].supportedExchanges, ['XKLS']);

    assert.equal(
      providers.some((provider) => provider.id === 'tradepilot-mock'),
      false
    );
  });

  await t.test('real mode rejects missing Alpaca credentials', () => {
    assert.throws(
      () => createConfiguredMarketDataProviders({
        ...realConfig,
        ALPACA_API_KEY: '',
        ALPACA_API_SECRET: ''
      }),
      {
        message:
          'MARKET_DATA_MODE is real, but provider credentials are missing: ALPACA_API_KEY and ALPACA_API_SECRET.'
      }
    );
  });

  await t.test('real mode rejects a missing iSaham token', () => {
    assert.throws(
      () => createConfiguredMarketDataProviders({
        ...realConfig,
        ISAHAM_API_TOKEN: ''
      }),
      {
        message:
          'MARKET_DATA_MODE is real, but provider credentials are missing: ISAHAM_API_TOKEN.'
      }
    );
  });

  await t.test('real mode rejects all missing credentials together', () => {
    assert.throws(
      () => createConfiguredMarketDataProviders({
        ...realConfig,
        ALPACA_API_KEY: '',
        ALPACA_API_SECRET: '',
        ISAHAM_API_TOKEN: ''
      }),
      {
        message:
          'MARKET_DATA_MODE is real, but provider credentials are missing: ALPACA_API_KEY and ALPACA_API_SECRET; ISAHAM_API_TOKEN.'
      }
    );
  });
});

test('Market data provider selection', async (t) => {
  function createProvider(id, exchanges, source = id) {
    return {
      id,
      supportedExchanges: exchanges,
      async getQuotes(instruments) {
        return instruments.map((instrument) => ({
          instrument_id: instrument.id,
          symbol: instrument.symbol,
          source,
          data_status: 'DELAYED'
        }));
      }
    };
  }

  const usProvider = createProvider(
    'us-test-provider',
    ['XNAS', 'XNYS']
  );

  const malaysiaProvider = createProvider(
    'malaysia-test-provider',
    ['XKLS']
  );

  await t.test('groups instruments and preserves original order', async () => {
    const calls = [];

    const providers = [
      {
        ...usProvider,
        async getQuotes(instruments) {
          calls.push({
            provider: this.id,
            instruments: instruments.map((item) => item.symbol)
          });

          return usProvider.getQuotes(instruments);
        }
      },
      {
        ...malaysiaProvider,
        async getQuotes(instruments) {
          calls.push({
            provider: this.id,
            instruments: instruments.map((item) => item.symbol)
          });

          return malaysiaProvider.getQuotes(instruments);
        }
      }
    ];

    const service = createMarketDataProviderService(providers);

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

    assert.deepEqual(
      quotes.map((quote) => quote.symbol),
      ['AAPL', 'MAYBANK', 'MSFT', 'IBM']
    );
  });

  await t.test('returns an empty array for empty input', async () => {
    const service = createMarketDataProviderService([]);

    assert.deepEqual(await service.getMarketDataQuotes([]), []);
  });

  await t.test('does not cache invalid provider responses', async () => {
    let calls = 0;

    const provider = {
      id: 'invalid-response-provider',
      supportedExchanges: ['XNAS'],

      async getQuotes(instruments) {
        calls += 1;

        if (calls === 1) {
          return [{ instrument_id: 'unexpected-id' }];
        }

        return instruments.map((instrument) => ({
          instrument_id: instrument.id,
          symbol: instrument.symbol
        }));
      }
    };

    const service = createMarketDataProviderService([provider]);

    const instruments = [
      { id: '1', symbol: 'AAPL', exchange_mic: 'XNAS' }
    ];

    await assert.rejects(
      service.getMarketDataQuotes(instruments),
      {
        message:
          'Market-data provider returned an unexpected instrument.'
      }
    );

    const quotes = await service.getMarketDataQuotes(instruments);

    assert.equal(calls, 2);
    assert.equal(quotes.length, 1);
    assert.equal(quotes[0].symbol, 'AAPL');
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

  await t.test('rejects an unexpected instrument returned by a provider', async () => {
    const provider = {
      id: 'test-provider',
      supportedExchanges: ['XNAS'],
      async getQuotes() {
        return [{ instrument_id: 'unexpected-id' }];
      }
    };

    const service = createMarketDataProviderService([provider]);

    await assert.rejects(
      service.getMarketDataQuotes([
        { id: '1', symbol: 'AAPL', exchange_mic: 'XNAS' }
      ]),
      {
        message:
          'Market-data provider returned an unexpected instrument.'
      }
    );
  });

  await t.test('rejects duplicate quotes returned by a provider', async () => {
    const provider = {
      id: 'test-provider',
      supportedExchanges: ['XNAS'],
      async getQuotes() {
        return [
          { instrument_id: '1' },
          { instrument_id: '1' }
        ];
      }
    };

    const service = createMarketDataProviderService([provider]);

    await assert.rejects(
      service.getMarketDataQuotes([
        { id: '1', symbol: 'AAPL', exchange_mic: 'XNAS' }
      ]),
      {
        message:
          'Market-data provider returned a duplicate quote for instrument: 1'
      }
    );
  });

  await t.test('rejects a missing quote', async () => {
    const provider = {
      id: 'test-provider',
      supportedExchanges: ['XNAS'],
      async getQuotes() {
        return [];
      }
    };

    const service = createMarketDataProviderService([provider]);

    await assert.rejects(
      service.getMarketDataQuotes([
        { id: '1', symbol: 'AAPL', exchange_mic: 'XNAS' }
      ]),
      {
        message:
          'Market-data provider did not return a quote for instrument: 1'
      }
    );
  });
});
