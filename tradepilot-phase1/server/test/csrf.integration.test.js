import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';

const app = createApp({
  emailService: {
    sendVerificationEmail: async () => {},
    sendPasswordResetEmail: async () => {}
  },
  authRateLimit: 100
});

const server = app.listen(0);

await new Promise((resolve, reject) => {
  server.once('listening', resolve);
  server.once('error', reject);
});

const baseUrl = `http://127.0.0.1:${server.address().port}`;
const probePath = '/api/v1/__csrf_probe';
const tokenPath = '/api/v1/csrf-token';

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
});

function extractCsrfCookie(response) {
  const cookies = response.headers.getSetCookie();
  const cookie = cookies.find((value) => value.startsWith('tp_csrf='));

  assert.ok(cookie, 'Expected tp_csrf Set-Cookie header.');

  return cookie.split(';', 1)[0].slice('tp_csrf='.length);
}

async function obtainCsrfState(cookieValue) {
  const headers = cookieValue
    ? { Cookie: `tp_csrf=${cookieValue}` }
    : {};

  const response = await fetch(`${baseUrl}${tokenPath}`, { headers });
  const data = await response.json();

  return {
    response,
    data,
    cookieValue: response.headers.getSetCookie().some(
      (value) => value.startsWith('tp_csrf=')
    )
      ? extractCsrfCookie(response)
      : cookieValue
  };
}

async function sendProbe({
  token,
  cookieValue,
  headers = {}
} = {}) {
  const requestHeaders = {
    'Content-Type': 'application/json',
    ...headers
  };

  if (token !== undefined) {
    requestHeaders['X-CSRF-Token'] = token;
  }

  if (cookieValue !== undefined) {
    requestHeaders.Cookie = `tp_csrf=${cookieValue}`;
  }

  return fetch(`${baseUrl}${probePath}`, {
    method: 'POST',
    headers: requestHeaders,
    body: '{}'
  });
}

test('CSRF protection through the Express application', async (t) => {
  const csrf = await obtainCsrfState();

  assert.equal(csrf.response.status, 200);
  assert.ok(csrf.data.csrfToken);
  assert.match(csrf.data.csrfToken, /^[A-Za-z0-9_-]{43}$/);
  assert.ok(csrf.cookieValue);
  assert.match(csrf.response.headers.get('cache-control') || '', /no-store/i);

  const setCookie = csrf.response.headers.getSetCookie()
    .find((value) => value.startsWith('tp_csrf='));

  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);

  await t.test('reuses a valid CSRF cookie on subsequent token requests', async () => {
    const second = await obtainCsrfState(csrf.cookieValue);

    assert.equal(second.response.status, 200);
    assert.equal(second.data.csrfToken, csrf.data.csrfToken);
    assert.equal(second.cookieValue, csrf.cookieValue);
    assert.equal(
      second.response.headers.getSetCookie().some(
        (value) => value.startsWith('tp_csrf=')
      ),
      false
    );
  });

  await t.test('rejects a missing CSRF token', async () => {
    const response = await sendProbe();

    assert.equal(response.status, 403);
    assert.equal((await response.json()).error, 'CSRF token missing or invalid.');
  });

  await t.test('rejects a missing CSRF cookie', async () => {
    const response = await sendProbe({ token: csrf.data.csrfToken });

    assert.equal(response.status, 403);
    assert.equal((await response.json()).error, 'CSRF token missing or invalid.');
  });

  await t.test('rejects a mismatched CSRF header token', async () => {
    const response = await sendProbe({
      token: `${csrf.data.csrfToken.slice(0, -1)}A`,
      cookieValue: csrf.cookieValue
    });

    assert.equal(response.status, 403);
    assert.equal((await response.json()).error, 'CSRF token missing or invalid.');
  });

  await t.test('rejects a tampered CSRF cookie signature', async () => {
    const [token, signature] = csrf.cookieValue.split('.');
    const replacement = signature.endsWith('A')
      ? `${signature.slice(0, -1)}B`
      : `${signature.slice(0, -1)}A`;

    const response = await sendProbe({
      token: csrf.data.csrfToken,
      cookieValue: `${token}.${replacement}`
    });

    assert.equal(response.status, 403);
    assert.equal((await response.json()).error, 'CSRF token missing or invalid.');
  });

  await t.test('rejects a foreign Origin before token validation', async () => {
    const response = await sendProbe({
      token: csrf.data.csrfToken,
      cookieValue: csrf.cookieValue,
      headers: { Origin: 'https://attacker.example' }
    });

    assert.equal(response.status, 403);
    assert.equal((await response.json()).error, 'Request origin is not allowed.');
  });

  await t.test('rejects cross-site Fetch Metadata without Origin', async () => {
    const response = await sendProbe({
      token: csrf.data.csrfToken,
      cookieValue: csrf.cookieValue,
      headers: { 'Sec-Fetch-Site': 'cross-site' }
    });

    assert.equal(response.status, 403);
    assert.equal((await response.json()).error, 'Cross-site requests are not allowed.');
  });

  await t.test('allows a valid token with the configured application Origin', async () => {
    const response = await sendProbe({
      token: csrf.data.csrfToken,
      cookieValue: csrf.cookieValue,
      headers: { Origin: new URL(env.CLIENT_ORIGIN).origin }
    });

    // The probe route does not exist; 404 confirms both CSRF checks passed.
    assert.equal(response.status, 404);
  });

  await t.test('allows a valid token without Origin for non-browser clients', async () => {
    const response = await sendProbe({
      token: csrf.data.csrfToken,
      cookieValue: csrf.cookieValue
    });

    assert.equal(response.status, 404);
  });
});
