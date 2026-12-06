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

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
});

async function sendProbe(headers = {}) {
  return fetch(`${baseUrl}${probePath}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...headers
    },
    body: '{}'
  });
}

test('CSRF protection through the Express application', async (t) => {
  await t.test('rejects a foreign Origin before route handling', async () => {
    const response = await sendProbe({
      Origin: 'https://attacker.example'
    });

    assert.equal(response.status, 403);
    const body = await response.json();
    assert.equal(body.error, 'Request origin is not allowed.');
  });

  await t.test('rejects cross-site Fetch Metadata without Origin', async () => {
    const response = await sendProbe({
      'Sec-Fetch-Site': 'cross-site'
    });

    assert.equal(response.status, 403);
    const body = await response.json();
    assert.equal(body.error, 'Cross-site requests are not allowed.');
  });

  await t.test('allows the configured application Origin through middleware', async () => {
    const response = await sendProbe({
      Origin: new URL(env.CLIENT_ORIGIN).origin
    });

    // The probe route does not exist, so reaching it produces 404.
    assert.equal(response.status, 404);
  });

  await t.test('allows requests without Origin for non-browser clients', async () => {
    const response = await sendProbe();

    // The probe route does not exist, so reaching it produces 404.
    assert.equal(response.status, 404);
  });
});
