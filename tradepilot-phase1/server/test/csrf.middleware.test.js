import test from 'node:test';
import assert from 'node:assert/strict';
import { csrfOriginProtection } from '../src/middleware/csrf.js';
import { env } from '../src/config/env.js';

function runMiddleware({ method = 'POST', origin } = {}) {
  const req = {
    method,
    get: (header) => header.toLowerCase() === 'origin' ? origin : undefined
  };

  const result = { statusCode: 200, body: null, nextCalled: false };

  const res = {
    status(code) {
      result.statusCode = code;
      return this;
    },
    json(body) {
      result.body = body;
      return this;
    }
  };

  csrfOriginProtection(req, res, () => {
    result.nextCalled = true;
  });

  return result;
}

test('CSRF origin protection', async (t) => {
  await t.test('allows configured application origin', () => {
    const result = runMiddleware({
      origin: new URL(env.CLIENT_ORIGIN).origin
    });
    assert.equal(result.nextCalled, true);
  });

  await t.test('rejects foreign origin', () => {
    const result = runMiddleware({ origin: 'https://attacker.example' });
    assert.equal(result.statusCode, 403);
    assert.equal(result.nextCalled, false);
  });

  await t.test('rejects null origin', () => {
    const result = runMiddleware({ origin: 'null' });
    assert.equal(result.statusCode, 403);
  });

  await t.test('rejects malformed origin', () => {
    const result = runMiddleware({ origin: 'not-a-valid-origin' });
    assert.equal(result.statusCode, 403);
  });

  await t.test('allows requests without Origin', () => {
    const result = runMiddleware();
    assert.equal(result.nextCalled, true);
  });

  await t.test('rejects cross-site Fetch Metadata', () => {
    const req = {
      method: 'POST',
      get: (header) => (
        header.toLowerCase() === 'sec-fetch-site' ? 'cross-site' : undefined
      )
    };

    const result = { statusCode: 200, nextCalled: false };
    const res = {
      status(code) {
        result.statusCode = code;
        return this;
      },
      json() {
        return this;
      }
    };

    csrfOriginProtection(req, res, () => {
      result.nextCalled = true;
    });

    assert.equal(result.statusCode, 403);
    assert.equal(result.nextCalled, false);
  });

  await t.test('allows same-origin Fetch Metadata', () => {
    const req = {
      method: 'POST',
      get: (header) => (
        header.toLowerCase() === 'sec-fetch-site' ? 'same-origin' : undefined
      )
    };

    const result = { statusCode: 200, nextCalled: false };
    const res = {
      status(code) {
        result.statusCode = code;
        return this;
      },
      json() {
        return this;
      }
    };

    csrfOriginProtection(req, res, () => {
      result.nextCalled = true;
    });

    assert.equal(result.nextCalled, true);
    assert.equal(result.statusCode, 200);
  });

  await t.test('allows safe methods', () => {
    const result = runMiddleware({
      method: 'GET',
      origin: 'https://attacker.example'
    });
    assert.equal(result.nextCalled, true);
  });

  await t.test('allows OPTIONS preflight', () => {
    const result = runMiddleware({
      method: 'OPTIONS',
      origin: 'https://attacker.example'
    });
    assert.equal(result.nextCalled, true);
  });
});
