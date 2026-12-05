const BASE_URL = 'https://api.isaham.my';
const SOURCE = 'isaham';
const REQUEST_INTERVAL_MS = 550;

function isValidTimestamp(value) {
  return typeof value === 'string' &&
    Number.isFinite(Date.parse(value));
}

function quoteFromResponse(instrument, payload) {
  const data = payload?.data;
  const price = data?.last_price;
  const hasPrice = Number.isFinite(price) && price > 0;

  return {
    instrument_id: instrument.id,
    symbol: instrument.symbol,
    name: instrument.name,
    exchange_mic: instrument.exchange_mic,
    currency: instrument.currency,
    price: hasPrice ? price : null,
    change: hasPrice && Number.isFinite(data?.daily_change_amount)
      ? data.daily_change_amount
      : null,
    change_percent: hasPrice && Number.isFinite(data?.daily_change_percent)
      ? data.daily_change_percent
      : null,
    volume: Number.isFinite(data?.volume) ? data.volume : null,
    provider_batch_timestamp: isValidTimestamp(data?.last_updated_timestamp)
      ? data.last_updated_timestamp
      : null,
    source: SOURCE,
    data_status: hasPrice ? 'FRESHNESS_UNKNOWN' : 'UNAVAILABLE'
  };
}

export function createIsahamProvider({
  apiToken,
  fetchImpl = fetch,
  sleep = (milliseconds) => new Promise((resolve) =>
    setTimeout(resolve, milliseconds)
  ),
  requestIntervalMs = REQUEST_INTERVAL_MS,
  now = Date.now,
  baseUrl = BASE_URL
}) {
  if (!apiToken) {
    throw new Error('iSaham API token is required.');
  }

  let requestQueue = Promise.resolve();
  let nextRequestAt = 0;

  function scheduleRequest(request) {
    const scheduled = requestQueue.then(async () => {
      const delay = Math.max(0, nextRequestAt - now());

      if (delay > 0) {
        await sleep(delay);
      }

      nextRequestAt = now() + requestIntervalMs;

      return request();
    });

    requestQueue = scheduled.catch(() => {});

    return scheduled;
  }

  return {
    id: SOURCE,
    supportedExchanges: ['XKLS'],

    async getQuotes(instruments) {
      const quotes = [];

      for (let index = 0; index < instruments.length; index += 1) {
        const instrument = instruments[index];

        const url = new URL('/v1/stocks/quote', baseUrl);
        url.searchParams.set('symbol', instrument.symbol);

        const response = await scheduleRequest(() => fetchImpl(url, {
          method: 'GET',
          headers: {
            accept: 'application/json',
            authorization: `Bearer ${apiToken}`
          },
          signal: AbortSignal.timeout(10000)
        }));

        if (response.status === 404) {
          quotes.push(quoteFromResponse(instrument, {}));
          continue;
        }

        if (!response.ok) {
          const error = new Error(
            `iSaham market-data request failed with HTTP ${response.status}.`
          );
          error.status = response.status;
          throw error;
        }

        const payload = await response.json();

        if (payload?.status !== 'success') {
          throw new Error(
            'iSaham returned an unsuccessful market-data response.'
          );
        }

        quotes.push(quoteFromResponse(instrument, payload));
      }

      return quotes;
    }
  };
}
