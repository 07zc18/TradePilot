import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { env } from '../src/config/env.js';

if (
  !env.DATABASE_URL.startsWith('file:') ||
  !env.DATABASE_URL.includes('tradepilot-test.db')
) {
  throw new Error(
    'SAFETY STOP: Integration tests require the local tradepilot-test.db database.'
  );
}

let server;
let baseUrl;
let testInstrumentId;
let testBursaInstrumentId;
const sentEmails = [];

const emailService = {
  sendVerificationEmail: async (message) => {
    sentEmails.push({ type: 'verification', ...message });
  },
  sendPasswordResetEmail: async (message) => {
    sentEmails.push({ type: 'password_reset', ...message });
  }
};

const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const accountA = {
  username: 'TradePilot Test A',
  email: `test-a-${unique}@example.com`,
  password: 'TradePilot-Test-Password-A-2026!'
};

const accountB = {
  username: 'TradePilot Test B',
  email: `test-b-${unique}@example.com`,
  password: 'TradePilot-Test-Password-B-2026!'
};

function readCookies(response) {
  const cookies = {};

  for (const value of response.headers.getSetCookie()) {
    const firstPart = value.split(';')[0];
    const separator = firstPart.indexOf('=');

    if (separator < 0) continue;

    const name = firstPart.slice(0, separator);
    const cookieValue = firstPart.slice(separator + 1);

    if (/Max-Age=0/i.test(value)) {
      delete cookies[name];
    } else {
      cookies[name] = cookieValue;
    }
  }

  return cookies;
}

function cookieHeader(cookies) {
  return Object.entries(cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join('; ');
}

let csrfStatePromise;

async function getCsrfState() {
  if (!csrfStatePromise) {
    csrfStatePromise = (async () => {
      const response = await fetch(`${baseUrl}/api/v1/csrf-token`);
      assert.equal(response.status, 200, 'Expected CSRF token endpoint to succeed.');

      const data = await response.json();
      const cookies = readCookies(response);

      assert.ok(data.csrfToken, 'Expected a CSRF token.');
      assert.ok(cookies.tp_csrf, 'Expected a CSRF cookie.');

      return {
        token: data.csrfToken,
        cookies: { tp_csrf: cookies.tp_csrf }
      };
    })();
  }

  return csrfStatePromise;
}

async function request(path, options = {}) {
  const method = options.method || 'GET';
  const headers = {};

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const cookies = { ...(options.cookies || {}) };

  if (['POST', 'PATCH', 'DELETE'].includes(method)) {
    const csrf = await getCsrfState();
    headers['X-CSRF-Token'] = csrf.token;
    Object.assign(cookies, csrf.cookies);
  }

  if (Object.keys(cookies).length > 0) {
    headers.Cookie = cookieHeader(cookies);
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: options.body === undefined
      ? undefined
      : JSON.stringify(options.body)
  });

  const text = await response.text();

  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }

  return {
    status: response.status,
    data,
    cookies: readCookies(response),
    setCookies: response.headers.getSetCookie()
  };
}

async function countFailedLoginAudits(userId) {
  const result = await db.execute({
    sql: `SELECT COUNT(*) AS total
          FROM audit_logs
          WHERE action = 'auth.login_failed'
            AND ${userId === null ? 'user_id IS NULL' : 'user_id = ?'}`,
    args: userId === null ? [] : [userId]
  });

  return Number(result.rows[0].total);
}

async function registerAccount(account) {
  const result = await request('/api/v1/auth/register', {
    method: 'POST',
    body: account
  });

  assert.equal(result.status, 201, JSON.stringify(result.data));
  assert.ok(result.data.user?.id);
  assert.equal(result.data.user.status, 'pending_verification');
  assert.equal(result.cookies.tp_access, undefined);
  assert.equal(result.cookies.tp_refresh, undefined);

  const verificationEmail = [...sentEmails].reverse().find(
    (message) => message.type === 'verification' &&
      message.to === account.email.toLowerCase()
  );

  assert.ok(verificationEmail, 'Expected a verification email.');

  const blockedLogin = await request('/api/v1/auth/login', {
    method: 'POST',
    body: {
      email: account.email,
      password: account.password
    }
  });

  assert.equal(blockedLogin.status, 401);

  const verification = await request('/api/v1/auth/verify-email', {
    method: 'POST',
    body: { token: verificationEmail.token }
  });

  assert.equal(verification.status, 200, JSON.stringify(verification.data));
  assert.equal(verification.data.verified, true);

  const login = await request('/api/v1/auth/login', {
    method: 'POST',
    body: {
      email: account.email,
      password: account.password
    }
  });

  assert.equal(login.status, 200, JSON.stringify(login.data));
  assert.ok(login.cookies.tp_access);
  assert.ok(login.cookies.tp_refresh);

  return {
    user: result.data.user,
    cookies: login.cookies,
    verificationToken: verificationEmail.token
  };
}

server = createApp({ emailService, authRateLimit: 100 }).listen(0);

await new Promise((resolve, reject) => {
  server.once('listening', resolve);
  server.once('error', reject);
});

const address = server.address();
baseUrl = `http://127.0.0.1:${address.port}`;

after(async () => {
  try {
    await db.execute({
      sql: 'DELETE FROM users WHERE email IN (?, ?)',
      args: [accountA.email, accountB.email]
    });

    if (testInstrumentId) {
      await db.execute({
        sql: 'DELETE FROM instruments WHERE id = ?',
        args: [testInstrumentId]
      });
    }

    if (testBursaInstrumentId) {
      await db.execute({
        sql: 'DELETE FROM instruments WHERE id = ?',
        args: [testBursaInstrumentId]
      });
    }
  } finally {
    if (server?.listening) {
      await new Promise((resolve) => server.close(resolve));
    }

    await db.close();
  }
});

test('TradePilot authentication and account isolation', async (t) => {
  let userA;
  let userB;
  let cookiesA;
  let cookiesB;
  let accountAOldRefreshToken;
  let verificationTokenA;
  let portfolioA;
  let watchlistA;
  let watchlistB;

  await t.test('register account A', async () => {
    const result = await registerAccount(accountA);

    userA = result.user;
    cookiesA = result.cookies;
    accountAOldRefreshToken = cookiesA.tp_refresh;
    verificationTokenA = result.verificationToken;

    assert.equal(userA.email, accountA.email.toLowerCase());
  });

  await t.test('reject an invalid email verification token', async () => {
    const result = await request('/api/v1/auth/verify-email', {
      method: 'POST',
      body: { token: 'invalid-verification-token' }
    });

    assert.equal(result.status, 400);
  });

  await t.test('reject reuse of a consumed verification token', async () => {
    const result = await request('/api/v1/auth/verify-email', {
      method: 'POST',
      body: { token: verificationTokenA }
    });

    assert.equal(result.status, 400);
  });

  await t.test('reject duplicate email regardless of case', async () => {
    const result = await request('/api/v1/auth/register', {
      method: 'POST',
      body: {
        ...accountA,
        email: accountA.email.toUpperCase()
      }
    });

    assert.equal(result.status, 409);
  });

  await t.test('audit unknown-email login failures without storing the email', async () => {
    const previousCount = await countFailedLoginAudits(null);

    const result = await request('/api/v1/auth/login', {
      method: 'POST',
      body: {
        email: `unknown-${unique}@example.com`,
        password: 'Unknown-Account-Password-2026!'
      }
    });

    assert.equal(result.status, 401);
    assert.equal(
      await countFailedLoginAudits(null),
      previousCount + 1
    );

    const audit = await db.execute({
      sql: `SELECT user_id, action, ip_address, created_at
            FROM audit_logs
            WHERE action = 'auth.login_failed'
              AND user_id IS NULL
            ORDER BY created_at DESC
            LIMIT 1`
    });

    assert.equal(audit.rows.length, 1);
    assert.equal(audit.rows[0].user_id, null);
    assert.equal(audit.rows[0].action, 'auth.login_failed');
    assert.ok(audit.rows[0].ip_address);
    assert.ok(audit.rows[0].created_at);
  });

  await t.test('reject incorrect login password', async () => {
    const previousCount = await countFailedLoginAudits(userA.id);

    const result = await request('/api/v1/auth/login', {
      method: 'POST',
      body: {
        email: accountA.email,
        password: 'Wrong-Password-2026!'
      }
    });

    assert.equal(result.status, 401);
    assert.equal(
      await countFailedLoginAudits(userA.id),
      previousCount + 1
    );

    const audit = await db.execute({
      sql: `SELECT user_id, action
            FROM audit_logs
            WHERE action = 'auth.login_failed'
              AND user_id = ?
            ORDER BY created_at DESC
            LIMIT 1`,
      args: [userA.id]
    });

    assert.equal(audit.rows.length, 1);
    assert.equal(audit.rows[0].user_id, userA.id);
    assert.equal(audit.rows[0].action, 'auth.login_failed');
  });

  await t.test('allow account A to access its own profile', async () => {
    const result = await request('/api/v1/auth/me', {
      cookies: cookiesA
    });

    assert.equal(result.status, 200);
    assert.equal(result.data.user.id, userA.id);
  });

  await t.test('reject unauthenticated portfolio access', async () => {
    const result = await request('/api/v1/portfolios');

    assert.equal(result.status, 401);
  });

  await t.test('create a portfolio for account A', async () => {
    const result = await request('/api/v1/portfolios', {
      method: 'POST',
      cookies: cookiesA,
      body: {
        name: 'Account A Private Portfolio',
        base_currency: 'USD'
      }
    });

    assert.equal(result.status, 201, JSON.stringify(result.data));
    portfolioA = result.data.portfolio;

    assert.ok(portfolioA.id);
  });

  await t.test('register account B independently', async () => {
    const result = await registerAccount(accountB);

    userB = result.user;
    cookiesB = result.cookies;

    assert.notEqual(userA.id, userB.id);
    assert.notEqual(cookiesA.tp_refresh, cookiesB.tp_refresh);
  });


  await t.test('reject unauthenticated watchlist access', async () => {
    const result = await request('/api/v1/watchlists');

    assert.equal(result.status, 401);
  });

  await t.test('create private watchlists for both accounts', async () => {
    const resultA = await request('/api/v1/watchlists', {
      method: 'POST',
      cookies: cookiesA,
      body: {
        name: `Account A Watchlist ${unique}`,
        description: 'Private test watchlist'
      }
    });

    assert.equal(resultA.status, 201, JSON.stringify(resultA.data));
    watchlistA = resultA.data.watchlist;
    assert.ok(watchlistA.id);
    assert.equal(watchlistA.item_count, 0);

    const duplicate = await request('/api/v1/watchlists', {
      method: 'POST',
      cookies: cookiesA,
      body: {
        name: watchlistA.name.toLowerCase()
      }
    });

    assert.equal(duplicate.status, 409);

    const resultB = await request('/api/v1/watchlists', {
      method: 'POST',
      cookies: cookiesB,
      body: {
        name: `Account B Watchlist ${unique}`
      }
    });

    assert.equal(resultB.status, 201, JSON.stringify(resultB.data));
    watchlistB = resultB.data.watchlist;

    assert.notEqual(watchlistA.id, watchlistB.id);
  });

  await t.test('owner can update its watchlist', async () => {
    const result = await request(
      `/api/v1/watchlists/${watchlistA.id}`,
      {
        method: 'PATCH',
        cookies: cookiesA,
        body: {
          name: `Updated Account A Watchlist ${unique}`,
          description: 'Updated integration test description'
        }
      }
    );

    assert.equal(result.status, 200, JSON.stringify(result.data));
    assert.equal(result.data.watchlist.name, `Updated Account A Watchlist ${unique}`);
    assert.equal(
      result.data.watchlist.description,
      'Updated integration test description'
    );

    watchlistA.name = result.data.watchlist.name;
  });

  await t.test('create a temporary shared test instrument', async () => {
    testInstrumentId = `test-instrument-${unique}`;

    const timestamp = new Date().toISOString();

    await db.execute({
      sql: `INSERT INTO instruments (
              id, symbol, name, exchange_mic, country_code,
              currency, instrument_type, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        testInstrumentId,
        `TP${unique.replace(/[^a-z0-9]/gi, '').slice(-10)}`,
        'TradePilot Integration Test Instrument',
        'XNAS',
        'US',
        'USD',
        'stock',
        timestamp,
        timestamp
      ]
    });

    const result = await db.execute({
      sql: 'SELECT id FROM instruments WHERE id = ?',
      args: [testInstrumentId]
    });

    assert.equal(result.rows.length, 1);
  });

  await t.test('reject unauthenticated market-data requests', async () => {
    const result = await request(
      '/api/v1/market-data/quotes?symbols=AAPL'
    );

    assert.equal(result.status, 401);
  });

  await t.test('return clearly labelled simulated quotes', async () => {
    const instrumentResult = await db.execute({
      sql: 'SELECT symbol FROM instruments WHERE id = ?',
      args: [testInstrumentId]
    });

    const symbol = instrumentResult.rows[0].symbol;

    const result = await request(
      `/api/v1/market-data/quotes?symbols=${encodeURIComponent(symbol)}`,
      { cookies: cookiesA }
    );

    assert.equal(result.status, 200, JSON.stringify(result.data));
    assert.equal(result.data.data_status, 'SIMULATED');
    assert.equal(result.data.source, 'tradepilot-mock');
    assert.ok(result.data.generated_at);
    assert.equal(result.data.quotes.length, 1);

    const quote = result.data.quotes[0];

    assert.equal(quote.instrument_id, testInstrumentId);
    assert.equal(quote.symbol, symbol);
    assert.equal(quote.currency, 'USD');
    assert.equal(quote.data_status, 'SIMULATED');
    assert.equal(quote.source, 'tradepilot-mock');
    assert.equal(typeof quote.price, 'number');
    assert.equal(typeof quote.change, 'number');
    assert.equal(typeof quote.change_percent, 'number');
  });

  await t.test('return simulated Bursa Malaysia quotes in MYR', async () => {
    testBursaInstrumentId = `test-bursa-${unique}`;
    const symbol = `MY${unique.replace(/[^a-z0-9]/gi, '').slice(-8)}`;
    const timestamp = new Date().toISOString();

    await db.execute({
      sql: `INSERT INTO instruments (
              id, symbol, name, exchange_mic, country_code,
              currency, instrument_type, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        testBursaInstrumentId,
        symbol,
        'TradePilot Bursa Integration Test',
        'XKLS',
        'MY',
        'MYR',
        'stock',
        timestamp,
        timestamp
      ]
    });

    const result = await request(
      `/api/v1/market-data/quotes?symbols=${encodeURIComponent(symbol)}`,
      { cookies: cookiesA }
    );

    assert.equal(result.status, 200, JSON.stringify(result.data));
    assert.equal(result.data.quotes.length, 1);

    const quote = result.data.quotes[0];

    assert.equal(quote.instrument_id, testBursaInstrumentId);
    assert.equal(quote.symbol, symbol);
    assert.equal(quote.exchange_mic, 'XKLS');
    assert.equal(quote.currency, 'MYR');
    assert.equal(quote.data_status, 'SIMULATED');
  });

  await t.test('reject invalid market-data symbols', async () => {
    const result = await request(
      '/api/v1/market-data/quotes?symbols=INVALID%20SYMBOL',
      { cookies: cookiesA }
    );

    assert.equal(result.status, 400);
  });

  await t.test('report unknown market-data symbols', async () => {
    const result = await request(
      '/api/v1/market-data/quotes?symbols=UNKNOWNTRADEPILOT',
      { cookies: cookiesA }
    );

    assert.equal(result.status, 200);
    assert.equal(result.data.quotes.length, 0);
    assert.deepEqual(result.data.not_found, ['UNKNOWNTRADEPILOT']);
  });

  await t.test('reject inactive instruments in watchlists', async () => {
    const inactiveId = `inactive-instrument-${unique}`;
    const timestamp = new Date().toISOString();

    await db.execute({
      sql: `INSERT INTO instruments (
              id, symbol, name, exchange_mic, country_code,
              currency, instrument_type, is_active, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        inactiveId,
        `IN${unique.replace(/[^a-z0-9]/gi, '').slice(-10)}`,
        'Inactive Integration Test Instrument',
        'XNAS',
        'US',
        'USD',
        'stock',
        0,
        timestamp,
        timestamp
      ]
    });

    try {
      const result = await request(
        `/api/v1/watchlists/${watchlistA.id}/items`,
        {
          method: 'POST',
          cookies: cookiesA,
          body: { instrument_id: inactiveId }
        }
      );

      assert.equal(result.status, 404);
    } finally {
      await db.execute({
        sql: 'DELETE FROM instruments WHERE id = ?',
        args: [inactiveId]
      });
    }
  });

  await t.test('account A adds an instrument to its watchlist', async () => {
    const result = await request(
      `/api/v1/watchlists/${watchlistA.id}/items`,
      {
        method: 'POST',
        cookies: cookiesA,
        body: {
          instrument_id: testInstrumentId,
          notes: 'Integration test entry'
        }
      }
    );

    assert.equal(result.status, 201, JSON.stringify(result.data));
    assert.ok(result.data.item.id);
    assert.equal(result.data.item.instrument_id, testInstrumentId);
    watchlistA.itemId = result.data.item.id;
  });

  await t.test('reject duplicate instrument in the same watchlist', async () => {
    const result = await request(
      `/api/v1/watchlists/${watchlistA.id}/items`,
      {
        method: 'POST',
        cookies: cookiesA,
        body: {
          instrument_id: testInstrumentId
        }
      }
    );

    assert.equal(result.status, 409);
  });

  await t.test('account B cannot read account A watchlist', async () => {
    const result = await request(
      `/api/v1/watchlists/${watchlistA.id}`,
      { cookies: cookiesB }
    );

    assert.equal(result.status, 404);
  });

  await t.test('account B cannot modify account A watchlist', async () => {
    const result = await request(
      `/api/v1/watchlists/${watchlistA.id}`,
      {
        method: 'PATCH',
        cookies: cookiesB,
        body: { name: 'Unauthorized watchlist change' }
      }
    );

    assert.equal(result.status, 404);
  });

  await t.test('account B cannot delete account A watchlist', async () => {
    const result = await request(
      `/api/v1/watchlists/${watchlistA.id}`,
      {
        method: 'DELETE',
        cookies: cookiesB
      }
    );

    assert.equal(result.status, 404);
  });

  await t.test('account B cannot add items to account A watchlist', async () => {
    const result = await request(
      `/api/v1/watchlists/${watchlistA.id}/items`,
      {
        method: 'POST',
        cookies: cookiesB,
        body: {
          instrument_id: testInstrumentId
        }
      }
    );

    assert.equal(result.status, 404);
  });

  await t.test('account B sees only its own watchlists', async () => {
    const result = await request('/api/v1/watchlists', {
      cookies: cookiesB
    });

    assert.equal(result.status, 200);
    assert.ok(
      result.data.watchlists.some((item) => item.id === watchlistB.id)
    );
    assert.ok(
      result.data.watchlists.every((item) => item.id !== watchlistA.id)
    );
  });

  await t.test('account A can read its watchlist and instrument', async () => {
    const result = await request(
      `/api/v1/watchlists/${watchlistA.id}`,
      { cookies: cookiesA }
    );

    assert.equal(result.status, 200);
    assert.equal(result.data.watchlist.id, watchlistA.id);
    assert.equal(result.data.items.length, 1);
    assert.equal(result.data.items[0].instrument_id, testInstrumentId);
    assert.equal(result.data.items[0].symbol.startsWith('TP'), true);
  });

  await t.test('owner can remove an individual watchlist item', async () => {
    const result = await request(
      `/api/v1/watchlists/${watchlistA.id}/items/${watchlistA.itemId}`,
      {
        method: 'DELETE',
        cookies: cookiesA
      }
    );

    assert.equal(result.status, 200, JSON.stringify(result.data));

    const remainingItems = await db.execute({
      sql: 'SELECT id FROM watchlist_items WHERE watchlist_id = ?',
      args: [watchlistA.id]
    });

    assert.equal(remainingItems.rows.length, 0);
  });

  await t.test('deleting a watchlist cascades to its items', async () => {
    const result = await request(
      `/api/v1/watchlists/${watchlistA.id}`,
      {
        method: 'DELETE',
        cookies: cookiesA
      }
    );

    assert.equal(result.status, 200);

    const remainingItems = await db.execute({
      sql: 'SELECT id FROM watchlist_items WHERE watchlist_id = ?',
      args: [watchlistA.id]
    });

    assert.equal(remainingItems.rows.length, 0);

    const deletedWatchlist = await request(
      `/api/v1/watchlists/${watchlistA.id}`,
      { cookies: cookiesA }
    );

    assert.equal(deletedWatchlist.status, 404);
  });

  await t.test('prevent account B from reading account A portfolio', async () => {
    const result = await request(
      `/api/v1/portfolios/${portfolioA.id}`,
      { cookies: cookiesB }
    );

    assert.equal(result.status, 404);
  });

  await t.test('prevent account B from modifying account A portfolio', async () => {
    const result = await request(
      `/api/v1/portfolios/${portfolioA.id}`,
      {
        method: 'PATCH',
        cookies: cookiesB,
        body: { name: 'Unauthorized change' }
      }
    );

    assert.equal(result.status, 404);
  });

  await t.test('account B sees only its own portfolios', async () => {
    const result = await request('/api/v1/portfolios', {
      cookies: cookiesB
    });

    assert.equal(result.status, 200);
    assert.ok(
      result.data.portfolios.every(
        (portfolio) => portfolio.user_id === undefined ||
          portfolio.id !== portfolioA.id
      )
    );
  });

  await t.test('allow only one of two simultaneous refresh requests', async () => {
    const originalCookies = { ...cookiesB };

    const results = await Promise.all([
      request('/api/v1/auth/refresh', {
        method: 'POST',
        cookies: originalCookies
      }),
      request('/api/v1/auth/refresh', {
        method: 'POST',
        cookies: originalCookies
      })
    ]);

    const successful = results.filter((result) => result.status === 200);
    const rejected = results.filter((result) => result.status === 401);

    assert.equal(successful.length, 1, 'Exactly one refresh must succeed.');
    assert.equal(rejected.length, 1, 'The other refresh must be rejected.');

    const winner = successful[0];
    const loser = rejected[0];

    assert.ok(winner.cookies.tp_access);
    assert.ok(winner.cookies.tp_refresh);
    assert.notEqual(
      winner.cookies.tp_refresh,
      originalCookies.tp_refresh
    );

    // A losing concurrent request must not clear the winner's cookies.
    assert.equal(
      loser.setCookies.length,
      0,
      'The losing refresh request must not send cookie-clearing headers.'
    );

    cookiesB = {
      ...originalCookies,
      ...winner.cookies
    };

    const profile = await request('/api/v1/auth/me', {
      cookies: cookiesB
    });

    assert.equal(profile.status, 200);
    assert.equal(profile.data.user.id, userB.id);
  });

  await t.test('rotate refresh token successfully', async () => {
    const result = await request('/api/v1/auth/refresh', {
      method: 'POST',
      cookies: cookiesA
    });

    assert.equal(result.status, 200, JSON.stringify(result.data));
    assert.ok(result.cookies.tp_access);
    assert.ok(result.cookies.tp_refresh);
    assert.notEqual(result.cookies.tp_refresh, cookiesA.tp_refresh);

    cookiesA = {
      ...cookiesA,
      ...result.cookies
    };
  });

  await t.test('reject reuse of the previous refresh token', async () => {
    const oldCookies = {
      tp_refresh: accountAOldRefreshToken
    };

    const result = await request('/api/v1/auth/refresh', {
      method: 'POST',
      cookies: oldCookies
    });

    assert.equal(result.status, 401);
    assert.equal(result.setCookies.length, 0);
  });

  await t.test('keep the successfully rotated session valid', async () => {
    const result = await request('/api/v1/auth/me', {
      cookies: cookiesA
    });

    assert.equal(result.status, 200);
    assert.equal(result.data.user.id, userA.id);
  });

  await t.test('logout using access cookie when refresh cookie is missing', async () => {
    const accessOnly = {
      tp_access: cookiesA.tp_access
    };

    const logoutResult = await request('/api/v1/auth/logout', {
      method: 'POST',
      cookies: accessOnly
    });

    assert.equal(logoutResult.status, 200);

    const profileResult = await request('/api/v1/auth/me', {
      cookies: accessOnly
    });

    assert.equal(profileResult.status, 401);
  });

  await t.test('allow a fresh login after logout', async () => {
    const result = await request('/api/v1/auth/login', {
      method: 'POST',
      body: {
        email: accountA.email,
        password: accountA.password
      }
    });

    assert.equal(result.status, 200, JSON.stringify(result.data));
    assert.ok(result.cookies.tp_access);
    assert.ok(result.cookies.tp_refresh);

    cookiesA = result.cookies;
  });

  await t.test('return a generic response for an unknown reset email', async () => {
    const result = await request('/api/v1/auth/forgot-password', {
      method: 'POST',
      body: { email: 'unknown-tradepilot@example.com' }
    });

    assert.equal(result.status, 200);
    assert.match(result.data.message, /If an active account exists/);
  });

  await t.test('request a password reset email for account A', async () => {
    const result = await request('/api/v1/auth/forgot-password', {
      method: 'POST',
      body: { email: accountA.email }
    });

    assert.equal(result.status, 200);

    const resetEmail = [...sentEmails].reverse().find(
      (message) => message.type === 'password_reset' &&
        message.to === accountA.email.toLowerCase()
    );

    assert.ok(resetEmail, 'Expected a password reset email.');
    assert.ok(resetEmail.token);

    accountA.resetToken = resetEmail.token;
  });

  await t.test('reject an invalid password reset token', async () => {
    const result = await request('/api/v1/auth/reset-password', {
      method: 'POST',
      body: {
        token: 'invalid-password-reset-token',
        password: 'TradePilot-New-Password-2026!'
      }
    });

    assert.equal(result.status, 400);
  });

  await t.test('reset account A password and invalidate sessions', async () => {
    const oldSession = { ...cookiesA };

    const result = await request('/api/v1/auth/reset-password', {
      method: 'POST',
      cookies: oldSession,
      body: {
        token: accountA.resetToken,
        password: 'TradePilot-New-Password-2026!'
      }
    });

    assert.equal(result.status, 200, JSON.stringify(result.data));
    assert.equal(result.data.reset, true);

    assert.ok(
      result.setCookies.some((cookie) => cookie.startsWith('tp_access='))
    );
    assert.ok(
      result.setCookies.some((cookie) => cookie.startsWith('tp_refresh='))
    );

    const oldSessionProfile = await request('/api/v1/auth/me', {
      cookies: oldSession
    });

    assert.equal(oldSessionProfile.status, 401);

    const oldPasswordLogin = await request('/api/v1/auth/login', {
      method: 'POST',
      body: accountA
    });

    assert.equal(oldPasswordLogin.status, 401);

    const newPasswordLogin = await request('/api/v1/auth/login', {
      method: 'POST',
      body: {
        email: accountA.email,
        password: 'TradePilot-New-Password-2026!'
      }
    });

    assert.equal(newPasswordLogin.status, 200);
    assert.ok(newPasswordLogin.cookies.tp_access);
    assert.ok(newPasswordLogin.cookies.tp_refresh);

    cookiesA = newPasswordLogin.cookies;
    accountA.password = 'TradePilot-New-Password-2026!';
  });

  await t.test('reject reuse of a consumed password reset token', async () => {
    const result = await request('/api/v1/auth/reset-password', {
      method: 'POST',
      body: {
        token: accountA.resetToken,
        password: 'TradePilot-Another-Password-2026!'
      }
    });

    assert.equal(result.status, 400);
  });

  await t.test('reject access after account suspension', async () => {
    await db.execute({
      sql: "UPDATE users SET status = 'suspended' WHERE id = ?",
      args: [userB.id]
    });

    const result = await request('/api/v1/auth/me', {
      cookies: cookiesB
    });

    assert.equal(result.status, 401);
  });

  await t.test('reject login for a suspended account', async () => {
    const previousCount = await countFailedLoginAudits(userB.id);

    const result = await request('/api/v1/auth/login', {
      method: 'POST',
      body: accountB
    });

    assert.equal(result.status, 401);
    assert.equal(
      await countFailedLoginAudits(userB.id),
      previousCount + 1
    );

    const audit = await db.execute({
      sql: `SELECT user_id, action
            FROM audit_logs
            WHERE action = 'auth.login_failed'
              AND user_id = ?
            ORDER BY created_at DESC
            LIMIT 1`,
      args: [userB.id]
    });

    assert.equal(audit.rows.length, 1);
    assert.equal(audit.rows[0].user_id, userB.id);
    assert.equal(audit.rows[0].action, 'auth.login_failed');
  });
});
