import { mockMarketDataProvider } from '../providers/mock.provider.js';

export function createMarketDataProviderService(providers) {
  function getProviderForExchange(exchangeMic) {
    const provider = providers.find((item) =>
      item.supportedExchanges.includes(exchangeMic)
    );

    if (!provider) {
      throw new Error(
        `No market-data provider configured for exchange: ${exchangeMic}`
      );
    }

    return provider;
  }

  async function getMarketDataQuotes(instruments) {
    const groups = new Map();

    for (const instrument of instruments) {
      const provider = getProviderForExchange(instrument.exchange_mic);

      if (!groups.has(provider.id)) {
        groups.set(provider.id, {
          provider,
          instruments: []
        });
      }

      groups.get(provider.id).instruments.push(instrument);
    }

    const results = await Promise.all(
      [...groups.values()].map(({ provider, instruments: group }) =>
        provider.getQuotes(group)
      )
    );

    const quotesByInstrumentId = new Map(
      results.flat().map((quote) => [quote.instrument_id, quote])
    );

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

const marketDataProviderService = createMarketDataProviderService([
  mockMarketDataProvider
]);

export const getMarketDataQuotes =
  marketDataProviderService.getMarketDataQuotes;
