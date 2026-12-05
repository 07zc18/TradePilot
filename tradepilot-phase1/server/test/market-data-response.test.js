import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMarketDataResponse } from '../src/utils/market-data-response.js';

test('Market data response formatting', async (t) => {
  await t.test('marks stale quotes without losing provider status', () => {
    const result = buildMarketDataResponse([{
      instrument_id: '1',
      data_status: 'REALTIME',
      source: 'alpaca-iex',
      cache: { status: 'STALE', age_ms: 30000 }
    }]);

    assert.equal(result.data_status, 'STALE');
    assert.equal(result.cache_status, 'STALE');
    assert.equal(result.quotes[0].data_status, 'STALE');
    assert.equal(result.quotes[0].provider_data_status, 'REALTIME');
  });

  await t.test('keeps cache hit separate from data freshness', () => {
    const result = buildMarketDataResponse([{
      instrument_id: '1',
      data_status: 'FRESHNESS_UNKNOWN',
      source: 'isaham',
      cache: { status: 'HIT', age_ms: 1000 }
    }]);

    assert.equal(result.data_status, 'FRESHNESS_UNKNOWN');
    assert.equal(result.cache_status, 'HIT');
  });

  await t.test('reports cache misses', () => {
    const result = buildMarketDataResponse([{
      instrument_id: '1',
      data_status: 'SIMULATED',
      source: 'tradepilot-mock',
      cache: { status: 'MISS', age_ms: 0 }
    }]);

    assert.equal(result.data_status, 'SIMULATED');
    assert.equal(result.cache_status, 'MISS');
  });

  await t.test('reports mixed statuses', () => {
    const result = buildMarketDataResponse([
      {
        instrument_id: '1',
        data_status: 'STALE',
        source: 'alpaca-iex',
        cache: { status: 'STALE', age_ms: 30000 }
      },
      {
        instrument_id: '2',
        data_status: 'SIMULATED',
        source: 'tradepilot-mock',
        cache: { status: 'MISS', age_ms: 0 }
      }
    ]);

    assert.equal(result.data_status, 'MIXED');
    assert.equal(result.cache_status, 'MIXED');
    assert.equal(result.source, 'multiple');
  });

  await t.test('handles empty quote results', () => {
    const result = buildMarketDataResponse([]);

    assert.equal(result.data_status, 'UNAVAILABLE');
    assert.equal(result.cache_status, 'UNAVAILABLE');
    assert.equal(result.source, 'none');
    assert.deepEqual(result.quotes, []);
  });
});
