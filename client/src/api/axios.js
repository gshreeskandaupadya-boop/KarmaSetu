import axios from 'axios';

export const TOKEN_KEY = 'karmasetu_token';
export const USER_KEY = 'karmasetu_user';

/**
 * All requests are relative to /api so the same build works behind the Vite
 * dev proxy (browser -> Vite -> Express) and in the hosted preview.
 */
const api = axios.create({
  baseURL: '/api',
  timeout: 20000,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const body = error.response?.data;

    if (status === 401 && !String(error.config?.url || '').includes('/auth/logout')) {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
      window.dispatchEvent(new CustomEvent('karmasetu:unauthorized'));
    }

    // Normalised rejection so screens can rely on { message, errors, status }.
    return Promise.reject({
      status: status || 0,
      message:
        body?.message ||
        (status ? `Request failed (${status})` : 'Cannot reach the server. Is the API running?'),
      errors: body?.errors || null,
      original: error,
    });
  }
);

export function setAuthHeaderToken(token) {
  if (token) api.defaults.headers.common.Authorization = `Bearer ${token}`;
  else delete api.defaults.headers.common.Authorization;
}

export default api;
