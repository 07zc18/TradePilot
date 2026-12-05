import { env } from '../config/env.js';
import { mockMarketDataProvider } from '../providers/mock.provider.js';
import { createAlpacaProvider } from '../providers/alpaca.provider.js';
import { createIsahamProvider } from '../providers/isaham.provider.js';
import {
  createProviderQuoteCache
} from './market-data-cache.service.js';

const CACHE_TTL_MS = {
  'alpaca-iex': 15 * 1000,
  isaham: 15 * 60 * 1000,
  'tradepilot-mock': 60 * 1000
};
const DEFAULT_CACHE_TTL_MS = 15 * 1000;

export function createConfiguredMarketDataProviders(config) {
  if (config.MARKET_DATA_MODE === 'mock') {
    return [mockMarketDataProvider];
  }

  const missingCredentials = [];

  if (!config.ALPACA_API_KEY || !config.ALPACA_API_SECRET) {
    missingCredentials.push('ALPACA_API_KEY and ALPACA_API_SECRET');
  }

  if (!config.ISAHAM_API_TOKEN) {
    missingCredentials.push('ISAHAM_API_TOKEN');
  }

  if (missingCredentials.length > 0) {
    throw new Error(
      `MARKET_DATA_MODE is real, but provider credentials are missing: ${missingCredentials.join('; ')}.`
    );
  }

  return [
    createAlpacaProvider({
      apiKey: config.ALPACA_API_KEY,
      apiSecret: config.ALPACA_API_SECRET
    }),
    createIsahamProvider({
      apiToken: config.ISAHAM_API_TOKEN
    })
  ];
}

function validateProviderQuotes(provider, instruments, quotes) {
  if (!Array.isArray(quotes)) {
    throw new Error(
      `Market-data provider returned an invalid response: ${provider.id}`
    );
  }

  const requestedIds = new Set(
    instruments.map((instrument) => instrument.id)
  );

  const returnedIds = new Set();

  for (const quote of quotes) {
    if (!quote || !requestedIds.has(quote.instrument_id)) {
      throw new Error(
        'Market-data provider returned an unexpected instrument.'
      );
    }

    if (returnedIds.has(quote.instrument_id)) {
      throw new Error(
        `Market-data provider returned a duplicate quote for instrument: ${quote.instrument_id}`
      );
    }

    returnedIds.add(quote.instrument_id);
  }

  for (const instrument of instruments) {
    if (!returnedIds.has(instrument.id)) {
      throw new Error(
        `Market-data provider did not return a quote for instrument: ${instrument.id}`
      );
    }
  }
}

export function createMarketDataProviderService(providers, {
  now = Date.now
} = {}) {
  const cachedProviders = providers.map((provider) => {
    const ttlMs = CACHE_TTL_MS[provider.id] ?? DEFAULT_CACHE_TTL_MS;

    const validatedProvider = {
      ...provider,

      async getQuotes(instruments) {
        const quotes = await provider.getQuotes(instruments);

        validateProviderQuotes(provider, instruments, quotes);

        return quotes;
      }
    };

    return {
      provider,
      cache: createProviderQuoteCache(validatedProvider, {
        ttlMs,
        now
      })
    };
  });

  function getProviderForExchange(exchangeMic) {
    const entry = cachedProviders.find(({ provider }) =>
      provider.supportedExchanges.includes(exchangeMic)
    );

    if (!entry) {
      throw new Error(
        `No market-data provider configured for exchange: ${exchangeMic}`
      );
    }

    return entry;
  }

  async function getMarketDataQuotes(instruments) {
    const groups = new Map();

    for (const instrument of instruments) {
      const entry = getProviderForExchange(instrument.exchange_mic);

      if (!groups.has(entry.provider.id)) {
        groups.set(entry.provider.id, {
          entry,
          instruments: []
        });
      }

      groups.get(entry.provider.id).instruments.push(instrument);
    }

    const results = await Promise.all(
      [...groups.values()].map(({ entry, instruments: group }) =>
        entry.cache.getQuotes(group)
      )
    );

    const requestedIds = new Set(
      instruments.map((instrument) => instrument.id)
    );

    const quotesByInstrumentId = new Map();

    for (const quote of results.flat()) {
      if (!requestedIds.has(quote.instrument_id)) {
        throw new Error(
          'Market-data provider returned an unexpected instrument.'
        );
      }

      if (quotesByInstrumentId.has(quote.instrument_id)) {
        throw new Error(
          `Market-data provider returned a duplicate quote for instrument: ${quote.instrument_id}`
        );
      }

      quotesByInstrumentId.set(quote.instrument_id, quote);
    }

    return instruments.map((instrument) => {
      const quote = quotesByInstrumentId.get(instrument.id);

      if (!quote) {
        throw new Error(
          `Market-data provider did not return a quote for instrument: ${instrument.id}`
        );
      }

      return quote;
    });
  }

  return { getMarketDataQuotes };
}

const configuredProviders = createConfiguredMarketDataProviders(env);

const marketDataProviderService = createMarketDataProviderService(
  configuredProviders
);

export const getMarketDataQuotes =
  marketDataProviderService.getMarketDataQuotes;
