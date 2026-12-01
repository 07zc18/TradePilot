# Phase 1 — Foundation checklist

- [x] React/Vite application shell with premium-dark TradePilot identity
- [x] Responsive navigation and dashboard
- [x] PWA manifest, icons, service-worker generation and auto-update
- [x] Express API and health endpoint
- [x] Turso/libSQL database client and SQL migration runner
- [x] Registration/login/logout/refresh/current-user endpoints
- [x] Argon2id password hashing
- [x] Hashed, rotating refresh-token records
- [x] Private portfolio CRUD with authenticated user scoping
- [x] Zod input validation, Helmet, CORS allowlist and auth rate limiting

## Still required before public production launch
- Email verification and password-reset flow
- MFA and device/session management UI
- CSRF protection if deployment topology requires cross-site cookies
- Stronger audit logging and security event monitoring
- Account export/deletion workflow
- Automated unit, integration and cross-account security tests
- Production PWA PNG icons and offline-safe authenticated-data policy
- Backup/restore drill and deployment health monitoring

The service worker caches static application assets only; authenticated API responses are not configured for offline caching.
