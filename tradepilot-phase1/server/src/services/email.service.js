import { Resend } from 'resend';
import { env } from '../config/env.js';

export function createEmailService({
  apiKey,
  from,
  client
}) {
  let resend = client;

  async function sendEmail({ to, subject, html, text }) {
    if (!apiKey && !resend) {
      throw new Error('Resend API key is not configured.');
    }

    if (!from) {
      throw new Error('Email sender address is not configured.');
    }

    if (!resend) {
      resend = new Resend(apiKey);
    }

    const result = await resend.emails.send({
      from,
      to,
      subject,
      html,
      text
    });

    if (result.error) {
      throw new Error(`Email delivery failed: ${result.error.message}`);
    }

    return result.data;
  }

  return { sendEmail };
}

const emailService = createEmailService({
  apiKey: env.RESEND_API_KEY,
  from: env.EMAIL_FROM
});

export const sendEmail = emailService.sendEmail;
