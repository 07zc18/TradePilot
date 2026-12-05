const BASE_URL = 'https://data.alpaca.markets';
const SOURCE = 'alpaca-iex';

function round(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function getPrice(snapshot) {
  if (Number.isFinite(snapshot?.latestTrade?.p) &&
      snapshot.latestTrade.p > 0) {
    return {
      price: snapshot.latestTrade.p,
      timestamp: snapshot.latestTrade.t,
      priceType: 'LAST_TRADE'
    };
  }

  const bid = snapshot?.latestQuote?.bp;
  const ask = snapshot?.latestQuote?.ap;

  if (
    Number.isFinite(bid) &&
    Number.isFinite(ask) &&
    bid > 0 &&
    ask > 0
  ) {
    return {
      price: round((bid + ask) / 2),
      timestamp: snapshot.latestQuote.t,
      priceType: 'BID_ASK_MIDPOINT'
    };
  }

  return {
    price: null,
    timestamp: null,
    priceType: 'UNAVAILABLE'
  };
}

export function createAlpacaProvider({
  apiKey,
  apiSecret,
  fetchImpl = fetch,
  baseUrl = BASE_URL
}) {
  if (!apiKey || !apiSecret) {
    throw new Error('Alpaca API key and secret are required.');
  }

  return {
    id: SOURCE,

    supportedExchanges: ['XNAS', 'XNYS', 'XASE'],

    async getQuotes(instruments) {
      if (instruments.length === 0) {
        return [];
      }

      const symbols = [...new Set(
        instruments.map((instrument) => instrument.symbol)
      )];

      const url = new URL('/v2/stocks/snapshots', baseUrl);
      url.searchParams.set('symbols', symbols.join(','));
      url.searchParams.set('feed', 'iex');

      const response = await fetchImpl(url, {
        method: 'GET',
        headers: {
          accept: 'application/json',
          'APCA-API-KEY-ID': apiKey,
          'APCA-API-SECRET-KEY': apiSecret
        },
        signal: AbortSignal.timeout(10000)
      });

      if (!response.ok) {
        const error = new Error(
          `Alpaca market-data request failed with HTTP ${response.status}.`
        );

        error.status = response.status;
        throw error;
      }

      const payload = await response.json();

      return instruments.map((instrument) => {
        const snapshot = payload[instrument.symbol];
        const { price, timestamp, priceType } = getPrice(snapshot);

        const previousClose = snapshot?.prevDailyBar?.c;

        const hasChangeData =
          Number.isFinite(price) &&
          Number.isFinite(previousClose) &&
          previousClose > 0;

        const change = hasChangeData
          ? round(price - previousClose)
          : null;

        const changePercent = hasChangeData
          ? round((change / previousClose) * 100)
          : null;

        return {
          instrument_id: instrument.id,
          symbol: instrument.symbol,
          name: instrument.name,
          exchange_mic: instrument.exchange_mic,
          currency: instrument.currency,
          price,
          change,
          change_percent: changePercent,
          price_type: priceType,
          data_timestamp: timestamp,
          feed: 'iex',
          source: SOURCE,
          data_status: price === null ? 'UNAVAILABLE' : 'FRESHNESS_UNKNOWN'
        };
      });
    }
  };
}
