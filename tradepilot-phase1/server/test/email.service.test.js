import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmailService } from '../src/services/email.service.js';

test('Resend email service', async (t) => {
  await t.test('sends an email with the configured sender', async () => {
    let received;

    const service = createEmailService({
      apiKey: 'test-api-key',
      from: 'TradePilot <noreply@example.com>',
      client: {
        emails: {
          send: async (message) => {
            received = message;
            return { data: { id: 'email-test-123' }, error: null };
          }
        }
      }
    });

    const result = await service.sendEmail({
      to: 'user@example.com',
      subject: 'Verify your email',
      html: '<p>Verify your email</p>',
      text: 'Verify your email'
    });

    assert.equal(result.id, 'email-test-123');
    assert.equal(received.from, 'TradePilot <noreply@example.com>');
    assert.equal(received.to, 'user@example.com');
    assert.equal(received.subject, 'Verify your email');
  });

  await t.test('rejects missing API credentials', async () => {
    const service = createEmailService({
      apiKey: '',
      from: 'TradePilot <noreply@example.com>'
    });

    await assert.rejects(
      service.sendEmail({
        to: 'user@example.com',
        subject: 'Test',
        html: '<p>Test</p>',
        text: 'Test'
      }),
      /Resend API key is not configured/
    );
  });

  await t.test('rejects missing sender address', async () => {
    const service = createEmailService({
      apiKey: 'test-api-key',
      from: '',
      client: {
        emails: {
          send: async () => ({ data: { id: 'unexpected' }, error: null })
        }
      }
    });

    await assert.rejects(
      service.sendEmail({
        to: 'user@example.com',
        subject: 'Test',
        html: '<p>Test</p>',
        text: 'Test'
      }),
      /Email sender address is not configured/
    );
  });

  await t.test('reports Resend delivery errors', async () => {
    const service = createEmailService({
      apiKey: 'test-api-key',
      from: 'TradePilot <noreply@example.com>',
      client: {
        emails: {
          send: async () => ({
            data: null,
            error: { message: 'Invalid API key' }
          })
        }
      }
    });

    await assert.rejects(
      service.sendEmail({
        to: 'user@example.com',
        subject: 'Test',
        html: '<p>Test</p>',
        text: 'Test'
      }),
      /Email delivery failed: Invalid API key/
    );
  });
});
