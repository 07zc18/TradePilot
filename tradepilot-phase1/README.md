# TradePilot — Phase 1 Foundation

Premium-dark trading intelligence PWA foundation for US and Bursa Malaysia markets.

## Requirements
- Node.js 20.19+ (or 22.12+)
- npm 10+
- A Turso database and auth token for deployment. Local development can use a local libSQL file.

## Setup
```bash
cp server/.env.example server/.env
# Edit server/.env and set JWT_SECRET and REFRESH_TOKEN_SECRET.
npm install
npm run migrate
npm run dev
```
Open http://localhost:5173.

## Environment
See `server/.env.example`. For local development:
- `DATABASE_URL=file:./data/tradepilot.db`
- `DATABASE_AUTH_TOKEN=` (blank)
- `CLIENT_ORIGIN=http://localhost:5173`

For Turso, use the database URL and auth token from the Turso dashboard. Keep secrets only in server environment variables.

Generate secrets:
```bash
openssl rand -base64 48
```
Use different values for `JWT_SECRET` and `REFRESH_TOKEN_SECRET`.

## Phase 1 API
- `POST /api/v1/auth/register`
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/refresh`
- `POST /api/v1/auth/logout`
- `GET /api/v1/auth/me`
- `PATCH /api/v1/users/me`
- `GET /api/v1/portfolios`
- `POST /api/v1/portfolios`
- `GET /api/v1/portfolios/:id`
- `PATCH /api/v1/portfolios/:id`
- `DELETE /api/v1/portfolios/:id`
- `GET /api/health`

## Security notes
- Passwords are hashed with Argon2id.
- Access and refresh tokens are HttpOnly cookies; refresh tokens are stored hashed in the database and rotated.
- Every portfolio query is scoped to the authenticated user's ID. Never remove the `user_id` ownership conditions.
- CORS is restricted to `CLIENT_ORIGIN`; cookies require credentials.
- This is a foundation, not a completed production security audit. Add email verification, MFA, CSRF defence for cross-site deployments, account deletion workflow, audit coverage and rate-limit tuning before public launch.

## Migrations
SQL migrations are in `server/migrations`. `npm run migrate` applies unapplied migrations and records them in `schema_migrations`.
