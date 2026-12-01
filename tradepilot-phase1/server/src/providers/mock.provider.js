function hashSymbol(symbol) {
  let hash = 0;

  for (const character of symbol) {
    hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  }

  return hash;
}

function round(value) {
  return Math.round(value * 100) / 100;
}

// Development provider only.
// These values are simulated, not real market prices.
export const mockMarketDataProvider = {
  id: 'tradepilot-mock',

  supportedExchanges: ['XNAS', 'XNYS', 'XASE', 'XKLS'],

  async getQuotes(instruments) {
    return instruments.map((instrument) => {
      const hash = hashSymbol(
        `${instrument.exchange_mic}:${instrument.symbol}`
      );

      const price = round(10 + (hash % 49000) / 100);
      const changePercent = round(((hash % 601) - 300) / 100);
      const change = round(price * changePercent / 100);

      return {
        instrument_id: instrument.id,
        symbol: instrument.symbol,
        name: instrument.name,
        exchange_mic: instrument.exchange_mic,
        currency: instrument.currency,
        price,
        change,
        change_percent: changePercent,
        source: 'tradepilot-mock',
        data_status: 'SIMULATED'
      };
    });
  }
};
