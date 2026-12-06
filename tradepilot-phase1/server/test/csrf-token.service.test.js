import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCsrfToken,
  verifyCsrfToken
} from '../src/services/csrf-token.service.js';

test('CSRF token service', async (t) => {
  const generated = createCsrfToken();

  await t.test('generates a random token and signed cookie', () => {
    assert.match(generated.token, /^[A-Za-z0-9_-]{43}$/);
    assert.match(
      generated.cookieValue,
      /^[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/
    );
  });

  await t.test('accepts a valid token and signature', () => {
    assert.equal(
      verifyCsrfToken(generated.token, generated.cookieValue),
      true
    );
  });

  await t.test('rejects a mismatched header token', () => {
    const another = createCsrfToken();

    assert.equal(
      verifyCsrfToken(another.token, generated.cookieValue),
      false
    );
  });

  await t.test('rejects a tampered signature', () => {
    const [token, signature] = generated.cookieValue.split('.');
    const replacement = signature[0] === 'A' ? 'B' : 'A';

    assert.equal(
      verifyCsrfToken(
        generated.token,
        `${token}.${replacement}${signature.slice(1)}`
      ),
      false
    );
  });

  await t.test('rejects missing header or cookie', () => {
    assert.equal(verifyCsrfToken(undefined, generated.cookieValue), false);
    assert.equal(verifyCsrfToken(generated.token, undefined), false);
  });

  await t.test('rejects malformed cookie values', () => {
    assert.equal(verifyCsrfToken(generated.token, 'invalid'), false);
    assert.equal(verifyCsrfToken('invalid', generated.cookieValue), false);
  });

  await t.test('generates different tokens for separate requests', () => {
    const another = createCsrfToken();

    assert.notEqual(another.token, generated.token);
    assert.notEqual(another.cookieValue, generated.cookieValue);
  });
});
