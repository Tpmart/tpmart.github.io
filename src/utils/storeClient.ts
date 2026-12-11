import type {
  InvoiceDraft,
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

export function isConnectionError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  if (err instanceof HttpStatusError) {
    return err.status >= 500 || err.status === 0;
  }
  if (err instanceof TypeError) {
    return true;
  }
  if (err instanceof DOMException && err.name === 'AbortError') {
    return true;
  }
  return false;
}

export async function checkServerReachable(timeoutMs = 3000): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch('/api/health', {
      cache: 'no-store',
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchServerStore(timeoutMs = 4500): Promise<StoreState> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new TypeError('Offline');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch('/api/store', {
      cache: 'no-store',
      signal: controller.signal,
    });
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
  const res = await fetch('/api/invoices', {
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
  const res = await fetch('/api/invoices/merge', {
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
  const res = await fetch('/api/sales', {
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

export async function reopenSaleOnServer(saleId: string): Promise<{
  state: StoreState;
  reopenedInvoice: InvoiceDraft;
}> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new TypeError('Offline');
  }
  const res = await fetch(`/api/sales/${encodeURIComponent(saleId)}/reopen`, {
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
  const res = await fetch(`/api/sales/${encodeURIComponent(saleId)}`, {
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
  const res = await fetch('/api/products', {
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
  const res = await fetch(`/api/products/${encodeURIComponent(productId)}`, {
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
  const res = await fetch('/api/stock-adjustments', {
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

export async function restoreStoreOnServer(
  state: StoreState,
): Promise<StoreState> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new TypeError('Offline');
  }
  const res = await fetch('/api/restore', {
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
  const res = await fetch('/api/scanner/scan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    throw new HttpStatusError(`Scanner relay error (${res.status})`, res.status);
  }
}
