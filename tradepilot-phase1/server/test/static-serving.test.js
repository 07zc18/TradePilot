import test, { after } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'production';
const { createApp } = await import('../src/app.js');

const server = createApp().listen(0);
const baseUrl = await new Promise((resolve) => {
  server.once('listening', () => {
    const address = server.address();
    resolve(`http://127.0.0.1:${address.port}`);
  });
});

after(() => new Promise((resolve, reject) => {
  server.close((error) => error ? reject(error) : resolve());
}));

test('missing CSS assets return 404 instead of the SPA HTML', async () => {
  const response = await fetch(`${baseUrl}/assets/__missing__.css`, {
    headers: { Accept: 'text/css,*/*;q=0.1' }
  });

  assert.equal(response.status, 404);
  assert.doesNotMatch(response.headers.get('content-type') || '', /text\/html/);
});

test('missing JavaScript assets return 404 instead of the SPA HTML', async () => {
  const response = await fetch(`${baseUrl}/assets/__missing__.js`);

  assert.equal(response.status, 404);
  assert.doesNotMatch(response.headers.get('content-type') || '', /text\/html/);
});

test('verification route still serves the SPA', async () => {
  const response = await fetch(`${baseUrl}/verify-email`, {
    headers: { Accept: 'text/html' }
  });

  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') || '', /text\/html/);
});

test('password reset route still serves the SPA', async () => {
  const response = await fetch(`${baseUrl}/reset-password`, {
    headers: { Accept: 'text/html' }
  });

  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') || '', /text\/html/);
});
