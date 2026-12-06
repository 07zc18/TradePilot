const API_BASE = import.meta.env.VITE_API_BASE || '';

let csrfToken;
let csrfTokenPromise;

async function getCsrfToken() {
  if (csrfToken) return csrfToken;
  if (csrfTokenPromise) return csrfTokenPromise;

  csrfTokenPromise = (async () => {
    const response = await fetch(`${API_BASE}/api/v1/csrf-token`, {
      method: 'GET',
      credentials: 'include'
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok || !data.csrfToken) {
      throw new Error(data.error || 'Unable to obtain CSRF token.');
    }

    csrfToken = data.csrfToken;
    return csrfToken;
  })();

  try {
    return await csrfTokenPromise;
  } finally {
    csrfTokenPromise = undefined;
  }
}

async function fetchRequest(path, options = {}, retryCsrf = true) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };

  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    headers['X-CSRF-Token'] = await getCsrfToken();
  }

  const response = await fetch(`${API_BASE}/api/v1${path}`, {
    ...options,
    method,
    credentials: 'include',
    headers
  });

  if (response.status === 403 && retryCsrf) {
    const data = await response.clone().json().catch(() => ({}));

    if (data.error === 'CSRF token missing or invalid.') {
      csrfToken = undefined;
      csrfTokenPromise = undefined;

      return fetchRequest(path, options, false);
    }
  }

  return response;
}

async function request(path, options = {}, retrySession = true) {
  const response = await fetchRequest(path, options);

  if (
    response.status === 401 &&
    retrySession &&
    path !== '/auth/login' &&
    path !== '/auth/register' &&
    path !== '/auth/refresh'
  ) {
    const refresh = await fetchRequest('/auth/refresh', {
      method: 'POST'
    });

    if (refresh.ok) {
      return request(path, options, false);
    }
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || 'Request failed.');
  }

  return data;
}

export const api = {
  get: (path) => request(path),
  post: (path, body) => request(path, {
    method: 'POST',
    body: JSON.stringify(body)
  }),
  patch: (path, body) => request(path, {
    method: 'PATCH',
    body: JSON.stringify(body)
  }),
  delete: (path) => request(path, { method: 'DELETE' })
};
