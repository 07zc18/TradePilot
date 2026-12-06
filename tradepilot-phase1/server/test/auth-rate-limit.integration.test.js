import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';

if (
  !env.DATABASE_URL.startsWith('file:') ||
  !env.DATABASE_URL.includes('tradepilot-test.db')
) {
  throw new Error(
    'SAFETY STOP: Integration tests require the local tradepilot-test.db database.'
  );
}

const app = createApp({
  emailService: {
    sendVerificationEmail: async () => {},
    sendPasswordResetEmail: async () => {}
  },
  authRateLimits: {
    register: 1,
    verifyEmail: 1,
    forgotPassword: 1,
    resetPassword: 1,
    login: 1,
    refresh: 1,
    logout: 1
  }
});

const server = app.listen(0);

await new Promise((resolve, reject) => {
  server.once('listening', resolve);
  server.once('error', reject);
});

const baseUrl = `http://127.0.0.1:${server.address().port}`;

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
});

async function getCsrfState() {
  const response = await fetch(`${baseUrl}/api/v1/csrf-token`);

  assert.equal(response.status, 200);

  const data = await response.json();
  const cookie = response.headers.getSetCookie().find(
    (value) => value.startsWith('tp_csrf=')
  );

  assert.ok(data.csrfToken);
  assert.ok(cookie);

  return {
    token: data.csrfToken,
    cookie: cookie.split(';', 1)[0]
  };
}

async function postAuth(path, csrf) {
  return fetch(`${baseUrl}/api/v1/auth/${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: new URL(env.CLIENT_ORIGIN).origin,
      'X-CSRF-Token': csrf.token,
      Cookie: csrf.cookie
    },
    body: '{}'
  });
}

test('authentication endpoints have independent rate limits', async (t) => {
  const csrf = await getCsrfState();

  const endpoints = [
    'login',
    'register',
    'verify-email',
    'forgot-password',
    'reset-password',
    'refresh',
    'logout'
  ];

  for (const endpoint of endpoints) {
    await t.test(`${endpoint} is limited independently`, async () => {
      const first = await postAuth(endpoint, csrf);

      assert.notEqual(
        first.status,
        429,
        `The first ${endpoint} request should pass its limiter.`
      );

      const second = await postAuth(endpoint, csrf);

      assert.equal(
        second.status,
        429,
        `The second ${endpoint} request should be rate limited.`
      );

      const data = await second.json();

      assert.equal(
        data.error,
        'Too many requests. Please try again later.'
      );
    });
  }
});
