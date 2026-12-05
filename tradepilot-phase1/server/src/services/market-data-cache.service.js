export function createProviderQuoteCache(provider, {
  ttlMs,
  maxEntries = 500,
  now = Date.now
}) {
  if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
    throw new Error('Market-data cache TTL must be positive.');
  }

  if (!Number.isInteger(maxEntries) || maxEntries <= 0) {
    throw new Error('Market-data cache maxEntries must be a positive integer.');
  }

  const cache = new Map();
  const inFlight = new Map();

  function decorate(quotes, status, ageMs) {
    return quotes.map((quote) => ({
      ...quote,
      cache: {
        status,
        age_ms: ageMs
      }
    }));
  }

  async function getQuotes(instruments) {
    if (instruments.length === 0) {
      return [];
    }

    const instrumentIds = instruments
      .map((instrument) => instrument.id)
      .sort();

    const key = `${provider.id}:${JSON.stringify(instrumentIds)}`;
    const cached = cache.get(key);

    if (cached) {
      const ageMs = Math.max(0, now() - cached.storedAt);

      if (ageMs < ttlMs) {
        return decorate(cached.quotes, 'HIT', ageMs);
      }
    }

    if (inFlight.has(key)) {
      return inFlight.get(key);
    }

    const request = Promise.resolve()
      .then(() => provider.getQuotes(instruments))
      .then((quotes) => {
        const storedAt = now();

        if (!cache.has(key) && cache.size >= maxEntries) {
          const oldestKey = cache.keys().next().value;
          cache.delete(oldestKey);
        }

        cache.delete(key);
        cache.set(key, {
          quotes,
          storedAt
        });

        return decorate(quotes, 'MISS', 0);
      })
      .catch((error) => {
        if (cached) {
          const ageMs = Math.max(0, now() - cached.storedAt);
          return decorate(cached.quotes, 'STALE', ageMs);
        }

        throw error;
      })
      .finally(() => {
        inFlight.delete(key);
      });

    inFlight.set(key, request);

    return request;
  }

  return { getQuotes };
}
