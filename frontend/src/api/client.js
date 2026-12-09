import axios from 'axios';

function resolveApiBase() {
  const configured = import.meta.env.VITE_API_URL?.trim();
  const isBrowserLocalhost =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

  // Guard against accidentally deploying VITE_API_URL=http://localhost:... to Vercel:
  // fall back to same-origin /api (proxied by frontend/vercel.json to Render).
  const pointsToLocalhost =
    configured && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(configured);

  if (configured && !(pointsToLocalhost && !isBrowserLocalhost)) {
    return `${configured.replace(/\/+$/, '').replace(/\/api$/, '')}/api`;
  }
  return '/api';
}

const rawBase = resolveApiBase();

// In-memory CSRF token (never persisted to localStorage)
let csrfToken = null;
let onUnauthorizedCallback = null;

export function setCsrfToken(token) {
  csrfToken = token || null;
}

export function getCsrfToken() {
  return csrfToken;
}

export function setUnauthorizedHandler(fn) {
  onUnauthorizedCallback = typeof fn === 'function' ? fn : null;
}

export const api = axios.create({
  baseURL: rawBase,
  withCredentials: true,
  timeout: 60000
});

api.interceptors.request.use(async (config) => {
  const method = (config.method || 'get').toLowerCase();
  if (['post', 'put', 'patch', 'delete'].includes(method)) {
    // Ensure a valid CSRF cookie/token pair is in memory before state-changing requests
    if (!csrfToken && !config.url?.includes('/auth/csrf-token')) {
      try {
        const res = await axios.get(`${rawBase}/auth/csrf-token`, {
          withCredentials: true,
          timeout: 60000
        });
        if (res.data?.csrfToken) {
          csrfToken = res.data.csrfToken;
        }
      } catch {
        // Proceed so caller receives normal network/server error
      }
    }
    if (csrfToken) {
      config.headers['X-CSRF-Token'] = csrfToken;
    }
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const url = error?.config?.url || '';
    // Clear client session state if an authenticated endpoint rejects an expired/invalid cookie
    if (
      status === 401 &&
      !url.includes('/auth/login') &&
      !url.includes('/auth/register') &&
      !url.includes('/auth/me')
    ) {
      onUnauthorizedCallback?.();
    }
    return Promise.reject(error);
  }
);

export function extractErrorMessage(err, fallback = 'Something went wrong.') {
  return err?.response?.data?.error || err?.message || fallback;
}

export function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function formatDateTime(value) {
  if (!value) return '—';
  return new Date(value).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}
