function singleOrMixed(values, emptyValue) {
  const unique = [...new Set(values)];

  if (unique.length === 0) return emptyValue;
  return unique.length === 1 ? unique[0] : 'MIXED';
}

export function buildMarketDataResponse(quotes) {
  const responseQuotes = quotes.map((quote) => ({
    ...quote,
    ...(quote.cache?.status === 'STALE'
      ? {
          provider_data_status: quote.data_status,
          data_status: 'STALE'
        }
      : {})
  }));

  return {
    data_status: singleOrMixed(
      responseQuotes.map((quote) => quote.data_status),
      'UNAVAILABLE'
    ),
    cache_status: singleOrMixed(
      responseQuotes.map((quote) => quote.cache?.status ?? 'UNKNOWN'),
      'UNAVAILABLE'
    ),
    source: (() => {
      const sources = [...new Set(
        responseQuotes.map((quote) => quote.source)
      )];

      return sources.length === 0
        ? 'none'
        : sources.length === 1 ? sources[0] : 'multiple';
    })(),
    quotes: responseQuotes
  };
}
