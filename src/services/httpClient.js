import axios from 'axios';
import { API_URL } from '../config';
import { fromHttpError, ApiError } from './errors';

export const HTTP_TOKEN_KEY = 'karmasetu_token';

const http = axios.create({
  baseURL: API_URL,
  timeout: 15000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

http.interceptors.request.use((config) => {
  try {
    const token = localStorage.getItem(HTTP_TOKEN_KEY);
    if (token) {
      config.headers = config.headers || {};
      config.headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // ignore storage errors
  }
  return config;
});

http.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status || 0;
    const url = String(error?.config?.url || '');
    const apiErr = fromHttpError(error);

    if (status === 401 && !url.includes('/auth/login')) {
      try {
        localStorage.removeItem(HTTP_TOKEN_KEY);
        localStorage.removeItem('karmasetu_user');
      } catch {
        // ignore
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('karmasetu:unauthorized', { detail: apiErr }));
      }
    }

    if (status === 403) {
      // Preserve server message; surface password-change gate cleanly.
      if (apiErr.code === 'PASSWORD_CHANGE_REQUIRED' && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('karmasetu:password-change-required'));
      }
    }

    return Promise.reject(apiErr);
  }
);

export function unwrapResponse(res) {
  const body = res?.data;
  if (body && typeof body === 'object' && !('code' in body && typeof body.data === 'undefined')) {
    if ('data' in body && ('success' in body || Object.keys(body).length <= 3)) return body.data;
  }
  return body;
}

export function buildParams(obj = {}) {
  const clean = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== null && v !== '' && v !== false) {
      clean[k] = Array.isArray(v) ? v.join(',') : v;
    } else if (typeof v === 'boolean' && v === true) {
      clean[k] = 'true';
    }
  }
  return clean;
}

export async function httpRequest(config) {
  try {
    return await http(config);
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw fromHttpError(err);
  }
}

export default http;

export { http as httpClient };
