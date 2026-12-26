import axios from 'axios';

export const USER_KEY = 'karmasetu_user';

/**
 * All requests are relative to /api so the same build works behind the Vite
 * dev proxy (browser -> Vite -> Express) and in the hosted preview. Browser
 * authentication uses the server's HttpOnly session cookie; JavaScript never
 * reads or attaches the credential.
 */
const api = axios.create({
  baseURL: '/api',
  timeout: 20000,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const body = error.response?.data;

    if (status === 401 && !String(error.config?.url || '').includes('/auth/logout')) {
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

export default api;
