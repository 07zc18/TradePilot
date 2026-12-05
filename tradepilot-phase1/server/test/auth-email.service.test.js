import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthEmailService } from '../src/services/auth-email.service.js';

test('authentication email templates', async (t) => {
  const messages = [];
  const service = createAuthEmailService({
    clientOrigin: 'https://tradepilot.example/',
    send: async (message) => {
      messages.push(message);
      return { id: `test-${messages.length}` };
    }
  });

  await t.test('creates an email verification link', async () => {
    await service.sendVerificationEmail({
      to: 'user@example.com',
      token: 'verification-token'
    });

    const message = messages.at(-1);

    assert.equal(message.to, 'user@example.com');
    assert.match(message.subject, /Verify your TradePilot email/);
    assert.match(
      message.text,
      /https:\/\/tradepilot\.example\/verify-email\?token=verification-token/
    );
    assert.match(message.html, /Verify email address/);
    assert.match(message.text, /expires in 24 hours/);
  });

  await t.test('creates a password reset link', async () => {
    await service.sendPasswordResetEmail({
      to: 'user@example.com',
      token: 'reset-token'
    });

    const message = messages.at(-1);

    assert.equal(message.to, 'user@example.com');
    assert.match(message.subject, /Reset your TradePilot password/);
    assert.match(
      message.text,
      /https:\/\/tradepilot\.example\/reset-password\?token=reset-token/
    );
    assert.match(message.html, /Reset your password/);
    assert.match(message.text, /expires in 1 hour/);
  });

  await t.test('URL-encodes tokens in links', async () => {
    await service.sendVerificationEmail({
      to: 'user@example.com',
      token: 'token with spaces'
    });

    assert.match(
      messages.at(-1).text,
      /token=token%20with%20spaces/
    );
  });
});
