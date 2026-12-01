const API_BASE = import.meta.env.VITE_API_BASE || '';

async function request(path, options = {}, retry = true) {
  const response = await fetch(`${API_BASE}/api/v1${path}`, {
    ...options,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
  });
  if (response.status === 401 && retry && path !== '/auth/login' && path !== '/auth/register' && path !== '/auth/refresh') {
    const refresh = await fetch(`${API_BASE}/api/v1/auth/refresh`, {
      method: 'POST', credentials: 'include'
    });
    if (refresh.ok) return request(path, options, false);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Request failed.');
  return data;
}

export const api = {
  get: (path) => request(path),
  post: (path, body) => request(path, { method: 'POST', body: JSON.stringify(body) }),
  patch: (path, body) => request(path, { method: 'PATCH', body: JSON.stringify(body) }),
  delete: (path) => request(path, { method: 'DELETE' })
};
