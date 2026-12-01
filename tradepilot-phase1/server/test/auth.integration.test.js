import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../src/app.js';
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

async function request(path, options = {}) {
  const headers = {};

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (options.cookies) {
    headers.Cookie = cookieHeader(options.cookies);
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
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

async function registerAccount(account) {
  const result = await request('/api/v1/auth/register', {
    method: 'POST',
    body: account
  });

  assert.equal(result.status, 201, JSON.stringify(result.data));
  assert.ok(result.data.user?.id);
  assert.ok(result.cookies.tp_access);
  assert.ok(result.cookies.tp_refresh);

  return {
    user: result.data.user,
    cookies: result.cookies
  };
}

server = app.listen(0);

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
  let portfolioA;

  await t.test('register account A', async () => {
    const result = await registerAccount(accountA);

    userA = result.user;
    cookiesA = result.cookies;
    accountAOldRefreshToken = cookiesA.tp_refresh;

    assert.equal(userA.email, accountA.email.toLowerCase());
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

  await t.test('reject incorrect login password', async () => {
    const result = await request('/api/v1/auth/login', {
      method: 'POST',
      body: {
        email: accountA.email,
        password: 'Wrong-Password-2026!'
      }
    });

    assert.equal(result.status, 401);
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
    const result = await request('/api/v1/auth/login', {
      method: 'POST',
      body: accountB
    });

    assert.equal(result.status, 401);
  });
});
