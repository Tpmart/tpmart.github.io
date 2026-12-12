import type {
  AuthUser,
  InvoiceDraft,
  LayoutConfig,
  Product,
  Sale,
  StockAdjustment,
  StoreState,
} from '../types/pos';

export const SHARED_SESSION_ID = 'POS-MAIN';
export const CLIENT_INSTANCE_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `client-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

export class HttpStatusError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'HttpStatusError';
    this.status = status;
  }
}

type UnauthorizedListener = () => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

export function onUnauthorizedResponse(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

function notifyUnauthorized(): void {
  for (const listener of unauthorizedListeners) {
    try {
      listener();
    } catch {
      // Ignore listener errors
    }
  }
}

export function isConnectionError(err: unknown): boolean {
  if (err instanceof HttpStatusError) {
    if (err.status === 401 || err.status === 403 || err.status === 404 || err.status === 400) {
      return false;
    }
    return err.status >= 500 || err.status === 0;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  if (err instanceof TypeError) {
    return true;
  }
  if (err instanceof DOMException && err.name === 'AbortError') {
    return true;
  }
  return false;
}

async function apiFetch(
  url: string,
  init: RequestInit = {},
  options: { notifyOn401?: boolean } = { notifyOn401: true },
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'tpmart-pos');
  const res = await fetch(url, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...init,
    headers,
  });
  if (res.status === 401 && options.notifyOn401 !== false) {
    notifyUnauthorized();
  }
  return res;
}

export async function checkServerReachable(timeoutMs = 3000): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await apiFetch(
      '/api/health',
      { signal: controller.signal },
      { notifyOn401: false },
    );
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchAuthMe(
  timeoutMs = 4500,
): Promise<{ authenticated: boolean; user: AuthUser | null }> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new TypeError('Offline');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await apiFetch(
      '/api/auth/me',
      { signal: controller.signal },
      { notifyOn401: false },
    );
    if (res.status === 401) {
      return { authenticated: false, user: null };
    }
    if (!res.ok) {
      throw new HttpStatusError(`Auth check failed (${res.status})`, res.status);
    }
    const data = (await res.json()) as { authenticated?: boolean; user?: AuthUser };
    return {
      authenticated: Boolean(data.authenticated && data.user),
      user: data.user ?? null,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function loginWithCredentials(
  username: string,
  password: string,
): Promise<AuthUser> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new TypeError('Offline');
  }
  const res = await apiFetch(
    '/api/auth/login',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    },
    { notifyOn401: false },
  );
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    user?: AuthUser;
    error?: string;
  };
  if (!res.ok || !data.user) {
    throw new HttpStatusError(
      data.error || `Login failed (${res.status})`,
      res.status,
    );
  }
  return data.user;
}

export async function logoutSession(): Promise<void> {
  try {
    await apiFetch(
      '/api/auth/logout',
      { method: 'POST' },
      { notifyOn401: false },
    );
  } catch {
    // Clear local session regardless of network state
  }
}

export async function fetchServerStore(timeoutMs = 4500): Promise<StoreState> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new TypeError('Offline');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await apiFetch('/api/store', { signal: controller.signal });
    if (!res.ok) {
      throw new HttpStatusError(`Failed to fetch store (${res.status})`, res.status);
    }
    return (await res.json()) as StoreState;
  } finally {
    clearTimeout(timer);
  }
}

export async function syncInvoicesOnServer(
  invoices: InvoiceDraft[],
  activeInvoiceId: string,
): Promise<StoreState> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new TypeError('Offline');
  }
  const res = await apiFetch('/api/invoices', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      invoices,
      activeInvoiceId,
      clientId: CLIENT_INSTANCE_ID,
    }),
  });
  if (!res.ok) {
    throw new HttpStatusError(`Failed to sync invoices (${res.status})`, res.status);
  }
  const data = (await res.json()) as { state: StoreState };
  return data.state;
}

export async function mergeInvoicesOnServer(
  invoices: InvoiceDraft[],
  activeInvoiceId: string,
): Promise<StoreState> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new TypeError('Offline');
  }
  const res = await apiFetch('/api/invoices/merge', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      invoices,
      activeInvoiceId,
      clientId: CLIENT_INSTANCE_ID,
    }),
  });
  if (!res.ok) {
    throw new HttpStatusError(`Failed to merge invoices (${res.status})`, res.status);
  }
  const data = (await res.json()) as { state: StoreState };
  return data.state;
}

export async function recordSaleOnServer(
  sale: Sale,
  closedInvoiceId?: string,
): Promise<{ state: StoreState; sale: Sale }> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new TypeError('Offline');
  }
  const res = await apiFetch('/api/sales', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sale, closedInvoiceId }),
  });
  if (!res.ok) {
    throw new HttpStatusError(`Failed to save sale (${res.status})`, res.status);
  }
  const data = (await res.json()) as { state: StoreState; sale?: Sale };
  return { state: data.state, sale: data.sale ?? sale };
}

export async function dismissCustomerCompletedOnServer(): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  await apiFetch('/api/customer/dismiss-completed', {
    method: 'POST',
  }).catch(() => undefined);
}

export async function reopenSaleOnServer(saleId: string): Promise<{
  state: StoreState;
  reopenedInvoice: InvoiceDraft;
}> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new TypeError('Offline');
  }
  const res = await apiFetch(`/api/sales/${encodeURIComponent(saleId)}/reopen`, {
    method: 'POST',
  });
  if (!res.ok) {
    throw new HttpStatusError(`Failed to reopen invoice (${res.status})`, res.status);
  }
  return (await res.json()) as {
    state: StoreState;
    reopenedInvoice: InvoiceDraft;
  };
}

export async function deleteSaleOnServer(saleId: string): Promise<StoreState> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new TypeError('Offline');
  }
  const res = await apiFetch(`/api/sales/${encodeURIComponent(saleId)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    throw new HttpStatusError(`Failed to delete invoice (${res.status})`, res.status);
  }
  const data = (await res.json()) as { state: StoreState };
  return data.state;
}

export async function upsertProductOnServer(product: Product): Promise<StoreState> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new TypeError('Offline');
  }
  const res = await apiFetch('/api/products', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(product),
  });
  if (!res.ok) {
    throw new HttpStatusError(`Failed to save product (${res.status})`, res.status);
  }
  const data = (await res.json()) as { state: StoreState };
  return data.state;
}

export async function deleteProductOnServer(productId: string): Promise<StoreState> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new TypeError('Offline');
  }
  const res = await apiFetch(`/api/products/${encodeURIComponent(productId)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    throw new HttpStatusError(`Failed to delete product (${res.status})`, res.status);
  }
  const data = (await res.json()) as { state: StoreState };
  return data.state;
}

export async function adjustStockOnServer(
  adjustment: StockAdjustment,
): Promise<StoreState> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new TypeError('Offline');
  }
  const res = await apiFetch('/api/stock-adjustments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(adjustment),
  });
  if (!res.ok) {
    throw new HttpStatusError(`Failed to adjust stock (${res.status})`, res.status);
  }
  const data = (await res.json()) as { state: StoreState };
  return data.state;
}

export async function saveMaintainConfigOnServer(payload: {
  storeName?: string;
  storeAddress?: string;
  storePhone?: string;
  categories?: string[];
  petTypes?: string[];
  categoryRenames?: Record<string, string>;
  layoutConfig?: LayoutConfig;
  logNote?: string;
}): Promise<StoreState> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new TypeError('Offline');
  }
  const res = await apiFetch('/api/maintain', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new HttpStatusError(`Failed to save settings (${res.status})`, res.status);
  }
  const data = (await res.json()) as { state: StoreState };
  return data.state;
}

export async function verifyAdminPinOnServer(pin: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new TypeError('Offline');
  }
  const res = await apiFetch('/api/admin/verify-pin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new HttpStatusError(data.error || 'Incorrect password', res.status);
  }
}

export async function formatMasterDatabaseOnServer(pin: string): Promise<StoreState> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new TypeError('Offline');
  }
  const res = await apiFetch('/api/admin/format', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new HttpStatusError(data.error || 'Format failed', res.status);
  }
  const data = (await res.json()) as { state: StoreState };
  return data.state;
}

export async function clearAllSalesOnServer(pin: string): Promise<StoreState> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new TypeError('Offline');
  }
  const res = await apiFetch('/api/admin/clear-sales', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new HttpStatusError(data.error || 'Clear sales failed', res.status);
  }
  const data = (await res.json()) as { state: StoreState };
  return data.state;
}

export async function restoreStoreOnServer(
  state: StoreState,
): Promise<StoreState> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new TypeError('Offline');
  }
  const res = await apiFetch('/api/restore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(state),
  });
  if (!res.ok) {
    throw new HttpStatusError(`Failed to restore backup (${res.status})`, res.status);
  }
  const data = (await res.json()) as { state: StoreState };
  return data.state;
}

export async function sendMobileScanHttp(input: {
  scanId: string;
  code: string;
}): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new TypeError('Offline');
  }
  const res = await apiFetch('/api/scanner/scan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    throw new HttpStatusError(`Scanner relay error (${res.status})`, res.status);
  }
}
