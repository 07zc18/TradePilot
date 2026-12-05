import { env } from '../config/env.js';
import { sendEmail } from './email.service.js';

export function createAuthEmailService({
  send = sendEmail,
  clientOrigin = env.CLIENT_ORIGIN
} = {}) {
  const baseUrl = clientOrigin.replace(/\/+$/, '');

  async function sendVerificationEmail({ to, token }) {
    const link = `${baseUrl}/verify-email?token=${encodeURIComponent(token)}`;

    return send({
      to,
      subject: 'Verify your TradePilot email',
      html: `
        <h2>Welcome to TradePilot</h2>
        <p>Please verify your email address to activate your account.</p>
        <p><a href="${link}">Verify email address</a></p>
        <p>This link expires in 24 hours. If you did not create this account, you can ignore this email.</p>
      `,
      text: `Welcome to TradePilot. Verify your email address: ${link}\n\nThis link expires in 24 hours.`
    });
  }

  async function sendPasswordResetEmail({ to, token }) {
    const link = `${baseUrl}/reset-password?token=${encodeURIComponent(token)}`;

    return send({
      to,
      subject: 'Reset your TradePilot password',
      html: `
        <h2>Password reset request</h2>
        <p>We received a request to reset your TradePilot password.</p>
        <p><a href="${link}">Reset your password</a></p>
        <p>This link expires in 1 hour. If you did not request a password reset, you can ignore this email.</p>
      `,
      text: `Reset your TradePilot password: ${link}\n\nThis link expires in 1 hour. If you did not request this, you can ignore this email.`
    });
  }

  return {
    sendVerificationEmail,
    sendPasswordResetEmail
  };
}

const authEmailService = createAuthEmailService();

export const sendVerificationEmail = authEmailService.sendVerificationEmail;
export const sendPasswordResetEmail = authEmailService.sendPasswordResetEmail;
