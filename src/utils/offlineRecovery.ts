import type {
  InvoiceDraft,
  Product,
  Sale,
  StockAdjustment,
  StoreState,
} from '../types/pos';
import {
  adjustStockOnServer,
  deleteProductOnServer,
  deleteSaleOnServer,
  isConnectionError,
  mergeInvoicesOnServer,
  recordSaleOnServer,
  reopenSaleOnServer,
  upsertProductOnServer,
} from './storeClient';

const PENDING_OPS_STORAGE_KEY = 'tpmart_pos_pending_ops_v1';
const DIRTY_INVOICES_STORAGE_KEY = 'tpmart_pos_dirty_invoices_v1';

export type PendingServerOp =
  | {
      opId: string;
      type: 'COMPLETE_SALE';
      sale: Sale;
      closedInvoiceId?: string;
      createdAt: string;
    }
  | {
      opId: string;
      type: 'REOPEN_SALE';
      saleId: string;
      createdAt: string;
    }
  | {
      opId: string;
      type: 'DELETE_SALE';
      saleId: string;
      createdAt: string;
    }
  | {
      opId: string;
      type: 'UPSERT_PRODUCT';
      product: Product;
      createdAt: string;
    }
  | {
      opId: string;
      type: 'DELETE_PRODUCT';
      productId: string;
      createdAt: string;
    }
  | {
      opId: string;
      type: 'ADJUST_STOCK';
      adjustment: StockAdjustment;
      createdAt: string;
    };

export interface DirtyInvoicesSnapshot {
  revision: number;
  invoices: InvoiceDraft[];
  activeInvoiceId: string;
  updatedAt: string;
}

function readJsonStorage<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined' || !window.localStorage) return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key: string, value: unknown): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (value === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify(value));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function loadPendingOps(): PendingServerOp[] {
  const parsed = readJsonStorage<PendingServerOp[]>(PENDING_OPS_STORAGE_KEY, []);
  return Array.isArray(parsed) ? parsed : [];
}

export function savePendingOps(ops: PendingServerOp[]): void {
  writeJsonStorage(PENDING_OPS_STORAGE_KEY, ops.length > 0 ? ops : null);
}

export function enqueuePendingOp(op: PendingServerOp): PendingServerOp[] {
  const curr = loadPendingOps();
  if (curr.some((item) => item.opId === op.opId)) {
    return curr;
  }
  const next = [...curr, op];
  savePendingOps(next);
  return next;
}

export function loadDirtyInvoicesSnapshot(): DirtyInvoicesSnapshot | null {
  const parsed = readJsonStorage<DirtyInvoicesSnapshot | null>(
    DIRTY_INVOICES_STORAGE_KEY,
    null,
  );
  if (!parsed || !Array.isArray(parsed.invoices) || parsed.invoices.length === 0) {
    return null;
  }
  return parsed;
}

export function saveDirtyInvoicesSnapshot(
  snapshot: DirtyInvoicesSnapshot | null,
): void {
  writeJsonStorage(DIRTY_INVOICES_STORAGE_KEY, snapshot);
}

export function clearDirtyInvoicesIfRevisionMatches(revision: number): void {
  const curr = loadDirtyInvoicesSnapshot();
  if (curr && curr.revision <= revision) {
    saveDirtyInvoicesSnapshot(null);
  }
}

export function removeClosedInvoiceFromDirtySnapshot(invoiceId: string): void {
  const curr = loadDirtyInvoicesSnapshot();
  if (!curr) return;
  const remaining = curr.invoices.filter((inv) => inv.id !== invoiceId);
  const hasMeaningfulDraft = remaining.some(
    (inv) =>
      inv.items.length > 0 ||
      inv.cashTenderedInput.trim() !== '' ||
      inv.paymentMethod !== 'cash',
  );
  if (!hasMeaningfulDraft) {
    saveDirtyInvoicesSnapshot(null);
    return;
  }
  const nextActiveId = remaining.some((i) => i.id === curr.activeInvoiceId)
    ? curr.activeInvoiceId
    : remaining[0].id;
  saveDirtyInvoicesSnapshot({
    ...curr,
    invoices: remaining,
    activeInvoiceId: nextActiveId,
    updatedAt: new Date().toISOString(),
  });
}

export function getPendingRecoveryCount(): number {
  const opsCount = loadPendingOps().length;
  const dirty = loadDirtyInvoicesSnapshot();
  const dirtyCount =
    dirty &&
    dirty.invoices.some(
      (inv) =>
        inv.items.length > 0 ||
        inv.cashTenderedInput.trim() !== '' ||
        inv.paymentMethod !== 'cash',
    )
      ? 1
      : 0;
  return opsCount + dirtyCount;
}

export async function flushPendingRecoveryToServer(): Promise<{
  flushed: boolean;
  latestState: StoreState | null;
  resolvedSales: Sale[];
}> {
  const ops = loadPendingOps();
  let latestState: StoreState | null = null;
  const resolvedSales: Sale[] = [];

  for (let i = 0; i < ops.length; i++) {
    const op = ops[i];
    try {
      switch (op.type) {
        case 'COMPLETE_SALE': {
          const res = await recordSaleOnServer(op.sale, op.closedInvoiceId);
          latestState = res.state;
          resolvedSales.push(res.sale);
          break;
        }
        case 'REOPEN_SALE': {
          const res = await reopenSaleOnServer(op.saleId);
          latestState = res.state;
          break;
        }
        case 'DELETE_SALE': {
          latestState = await deleteSaleOnServer(op.saleId);
          break;
        }
        case 'UPSERT_PRODUCT': {
          latestState = await upsertProductOnServer(op.product);
          break;
        }
        case 'DELETE_PRODUCT': {
          latestState = await deleteProductOnServer(op.productId);
          break;
        }
        case 'ADJUST_STOCK': {
          latestState = await adjustStockOnServer(op.adjustment);
          break;
        }
      }
      savePendingOps(ops.slice(i + 1));
    } catch (err) {
      if (isConnectionError(err)) {
        return { flushed: false, latestState, resolvedSales };
      }
      // Non-network rejection (e.g., 404 already deleted): drop invalid op and continue
      savePendingOps(ops.slice(i + 1));
    }
  }

  const dirty = loadDirtyInvoicesSnapshot();
  if (dirty) {
    try {
      latestState = await mergeInvoicesOnServer(
        dirty.invoices,
        dirty.activeInvoiceId,
      );
      clearDirtyInvoicesIfRevisionMatches(dirty.revision);
    } catch (err) {
      if (isConnectionError(err)) {
        return { flushed: false, latestState, resolvedSales };
      }
      saveDirtyInvoicesSnapshot(null);
    }
  }

  return { flushed: true, latestState, resolvedSales };
}
