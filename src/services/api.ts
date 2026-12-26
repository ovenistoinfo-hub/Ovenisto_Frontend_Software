/**
 * Base API Client
 * Handles HTTP requests, token management, and error handling
 */

import { outletStore } from './outletStore';

export const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3001/api';

// Token storage keys
const ACCESS_TOKEN_KEY = 'ovenisto_access_token';
const REFRESH_TOKEN_KEY = 'ovenisto_refresh_token';

// --- Token helpers ---

export function getAccessToken(): string | null {
  return localStorage.getItem(ACCESS_TOKEN_KEY);
}

export function getRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_TOKEN_KEY);
}

export function setTokens(accessToken: string, refreshToken: string): void {
  localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
  localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
}

export function clearTokens(): void {
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
}

// --- API Error class ---

/** Backend code: the caller is off the branch Wi-Fi. The session is fine, so nobody is signed out for it. */
export const OFF_NETWORK = 'OFF_BRANCH_NETWORK';
/** Window event BranchNetworkGuard listens to. */
export const OFF_NETWORK_EVENT = 'ovenisto:off-network';

export class ApiError extends Error {
  status: number;
  code?: string;
  errors?: Array<{ field: string; message: string }>;

  constructor(message: string, status: number, errors?: Array<{ field: string; message: string }>, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.errors = errors;
  }
}

// --- Waking a slept backend ---

// With Railway Serverless on, a slept backend's first requests can get 502/503/504 from Railway's
// edge while the container boots. A GET is safe to send again, so it is retried a few times; writes
// are not (the caller decides).
const WAKE_RETRY_DELAYS_MS = [1500, 3000, 5000];

async function fetchWithWakeRetry(url: string, init: RequestInit): Promise<Response> {
  let res = await fetch(url, init);
  if ((init.method ?? 'GET').toUpperCase() !== 'GET') return res;
  for (const delay of WAKE_RETRY_DELAYS_MS) {
    if (![502, 503, 504].includes(res.status) || init.signal?.aborted) return res;
    await new Promise((resolve) => setTimeout(resolve, delay));
    res = await fetch(url, init);
  }
  return res;
}

// --- Core request function ---

/** `suppressAuthRedirect` opts a caller out of the hard `/login` redirect below on an
 *  unrecoverable 401 — used by the offline order sync engine so a background flush running
 *  while the cashier is mid-shift on another screen can't yank them off it; that 401 is treated
 *  as "can't authenticate right now" (stays queued), not a rejection of that specific request.
 *  `signal` is plain `RequestInit`, forwarded to `fetch` as-is (a real, cancellable timeout). */
export interface RequestOptions extends RequestInit {
  suppressAuthRedirect?: boolean;
}

async function request<T = unknown>(
  endpoint: string,
  options: RequestOptions = {}
): Promise<T> {
  const { suppressAuthRedirect, ...fetchOptions } = options;
  const token = getAccessToken();
  const outletId = outletStore.get();
  const outletHeader = outletId && outletId !== 'all' ? { 'X-Outlet-Id': outletId } : {};

  let res = await fetchWithWakeRetry(`${API_BASE}${endpoint}`, {
    ...fetchOptions,
    headers: {
      'Content-Type': 'application/json',
      ...outletHeader,
      ...(token && { Authorization: `Bearer ${token}` }),
      ...fetchOptions.headers,
    },
  });

  // Handle 401 - try token refresh
  if (res.status === 401 && !endpoint.includes('/auth/login') && !endpoint.includes('/auth/refresh')) {
    const refreshed = await tryRefreshToken();
    if (refreshed) {
      // Retry original request with new token
      const newToken = getAccessToken();
      const retryRes = await fetch(`${API_BASE}${endpoint}`, {
        ...fetchOptions,
        headers: {
          'Content-Type': 'application/json',
          ...outletHeader,
          ...(newToken && { Authorization: `Bearer ${newToken}` }),
          ...fetchOptions.headers,
        },
      });
      // Any other answer (a refused value, off the branch Wi-Fi) is about this request, not the session.
      if (retryRes.status !== 401) res = retryRes;
    }
  }

  if (res.status === 401 && !endpoint.includes('/auth/login') && !endpoint.includes('/auth/refresh')) {
    // Refresh failed - clear tokens and redirect to login, unless the caller opted out
    // (a background offline-sync retry shouldn't yank a mid-shift cashier to the login screen).
    if (!suppressAuthRedirect) {
      clearTokens();
      localStorage.removeItem('ovenisto_user');
      window.location.href = '/login';
    }
    throw new ApiError('Session expired. Please login again.', 401);
  }

  if (!res.ok) {
    let errorData: { error?: string; code?: string; errors?: Array<{ field: string; message: string }> } = {};
    try {
      errorData = await res.json();
    } catch {
      // Response wasn't JSON
    }
    if (errorData.code === OFF_NETWORK && token) window.dispatchEvent(new Event(OFF_NETWORK_EVENT));
    throw new ApiError(
      errorData.error || `Request failed with status ${res.status}`,
      res.status,
      errorData.errors,
      errorData.code
    );
  }

  if (res.status === 204) {
    return null as T;
  }

  return res.json();
}

// --- Token refresh ---

async function tryRefreshToken(): Promise<boolean> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return false;

  try {
    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });

    if (!res.ok) return false;

    const data = await res.json();
    if (data.success && data.data) {
      setTokens(data.data.accessToken, data.data.refreshToken);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

// --- GET Request Cache ---

interface CacheEntry {
  data: unknown;
  timestamp: number;
  inflight?: Promise<unknown>;
}

const cache = new Map<string, CacheEntry>();
const DEFAULT_TTL = 30_000; // 30 seconds

// Endpoints that change rarely — cache longer (5 min)
const LONG_TTL_PATTERNS = [
  '/inventory/ingredient-categories',
  '/inventory/units',
  '/inventory/ingredients',
  '/warehouses',
  '/suppliers',
];

function getCacheTTL(endpoint: string): number {
  // One customer's notes, follow-ups, bookings and profile are edited by several staff at once: always fetch fresh.
  if (endpoint.startsWith('/crm/customers/') || /^\/customers\/[^/?]+$/.test(endpoint)) return 0;
  if (LONG_TTL_PATTERNS.some(p => endpoint.startsWith(p) && !endpoint.includes('stock'))) {
    return 300_000; // 5 minutes for reference data
  }
  return DEFAULT_TTL;
}

function getCacheKey(endpoint: string): string {
  // Per-outlet cache: switching outlets must not serve another outlet's rows.
  return `${outletStore.get()}::${endpoint}`;
}

// Get base path for invalidation: "/purchases/abc123" → "/purchases"
function getBasePath(endpoint: string): string {
  const parts = endpoint.split('?')[0].split('/').filter(Boolean);
  return '/' + (parts[0] || '');
}

const MUTATION_DEPENDENCIES: Record<string, string[]> = {
  '/purchases': ['/suppliers', '/warehouses', '/inventory'],
  '/suppliers': ['/purchases'],
  // '/reports' added alongside '/warehouses'/'/inventory' for the same reason as '/expenses'
  // below: POST /stock/waste has no socket event either, so the Dashboard's Net Profit + Waste /
  // Food Loss Trends sections would otherwise show a stale /reports response for up to 30s after
  // logging waste on the Stock Adjustments page.
  '/stock': ['/warehouses', '/inventory', '/reports'],
  '/challans': ['/warehouses', '/inventory'],
  '/demands': ['/warehouses', '/inventory'],
  '/purchase-requests': ['/warehouses', '/inventory'],
  // '/payments' too: declining a paid-online order creates a refund due, and Order Monitor reads
  // that list (GET /payments/refunds-due) through the 30s GET cache below.
  '/orders': ['/warehouses', '/inventory', '/payments', '/crm', '/loyalty'], // an order spends and earns points
  // The CRM groups follow the customer list and the branch's group rules (Settings → CRM).
  '/customers': ['/crm'],
  // Tags and offers consent are saved through /crm but read back through /customers (the profile and the list).
  '/crm': ['/customers'],
  '/settings': ['/crm', '/customers'],
  // Expenses have no socket event at all (grep confirms — unlike orders/purchases/cancellation
  // requests), so the Dashboard's Net Profit + Expenses Breakdown sections would otherwise show a
  // stale /reports response for up to 30s (api.ts's own GET cache) after adding/editing/deleting
  // an expense on the Expenses page, same bug class as the two /reports cache gaps fixed
  // elsewhere this session for socket-driven sections.
  '/expenses': ['/reports'],
  // Ending someone's employment also suspends their login.
  '/employees': ['/users'],
};

// POSTs that read rather than write. They live under a mutating base path
// ("/orders"), so the normal base-path invalidation would blow the entire
// orders/warehouses/inventory cache — and POS calls this one on every cart
// change, which would defeat the GET cache this whole file exists to keep
// (Neon compute-hours, see NEON_OPTIMIZATION.md). Nothing they touch is
// persisted, so there is nothing to invalidate.
const READ_ONLY_POST_PATHS = ['/orders/validate-coupon'];

function invalidateCache(endpoint: string): void {
  if (READ_ONLY_POST_PATHS.some(p => endpoint.split('?')[0] === p)) return;
  const base = getBasePath(endpoint);
  const pathsToInvalidate = [base];

  if (MUTATION_DEPENDENCIES[base]) {
    pathsToInvalidate.push(...MUTATION_DEPENDENCIES[base]);
  }

  const keysToDelete: string[] = [];
  cache.forEach((_, key) => {
    const sep = key.indexOf('::');
    const path = sep >= 0 ? key.slice(sep + 2) : key;
    if (pathsToInvalidate.some(p => path.startsWith(p))) {
      keysToDelete.push(key);
    }
  });
  keysToDelete.forEach(k => cache.delete(k));
}

async function cachedGet<T>(endpoint: string, options?: RequestInit): Promise<T> {
  const key = getCacheKey(endpoint);
  const ttl = getCacheTTL(endpoint);
  const now = Date.now();

  const cached = cache.get(key);

  // Return cached data if fresh
  if (cached && (now - cached.timestamp) < ttl) {
    return cached.data as T;
  }

  // Deduplicate: if same request is already in-flight, wait for it
  if (cached?.inflight) {
    return cached.inflight as Promise<T>;
  }

  // Make the request and cache the promise for deduplication
  const promise = request<T>(endpoint, options).then(data => {
    // Only save to cache if this request key wasn't invalidated while in-flight
    if (cache.has(key)) {
      cache.set(key, { data, timestamp: Date.now() });
    }
    return data;
  }).catch(err => {
    // Remove failed entry
    cache.delete(key);
    throw err;
  });

  cache.set(key, { data: cached?.data, timestamp: cached?.timestamp ?? 0, inflight: promise });
  return promise;
}

// --- Exported API methods ---

export const api = {
  get: <T = unknown>(endpoint: string, options?: RequestInit) => cachedGet<T>(endpoint, options),

  /** Bypass cache — always fetch fresh */
  getFresh: <T = unknown>(endpoint: string) => {
    cache.delete(getCacheKey(endpoint));
    return cachedGet<T>(endpoint);
  },

  post: <T = unknown>(endpoint: string, data?: unknown, options?: RequestOptions) => {
    invalidateCache(endpoint);
    return request<T>(endpoint, {
      ...options,
      method: 'POST',
      body: data ? JSON.stringify(data) : undefined,
    });
  },

  put: <T = unknown>(endpoint: string, data?: unknown) => {
    invalidateCache(endpoint);
    return request<T>(endpoint, {
      method: 'PUT',
      body: data ? JSON.stringify(data) : undefined,
    });
  },

  patch: <T = unknown>(endpoint: string, data?: unknown) => {
    invalidateCache(endpoint);
    return request<T>(endpoint, {
      method: 'PATCH',
      body: data ? JSON.stringify(data) : undefined,
    });
  },

  delete: <T = unknown>(endpoint: string) => {
    invalidateCache(endpoint);
    return request<T>(endpoint, { method: 'DELETE' });
  },

  /** Manually clear all cache or specific endpoint */
  clearCache: (endpoint?: string) => {
    if (endpoint) invalidateCache(endpoint);
    else cache.clear();
  },
};
