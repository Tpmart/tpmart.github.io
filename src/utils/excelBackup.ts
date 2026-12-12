import * as XLSX from 'xlsx';
import {
  createDefaultLayoutConfig,
  createDefaultSeedInvoice,
  createInitialStoreState,
  STORE_LOGO_URL,
  STORE_SCHEMA_VERSION,
} from '../data/seed.ts';
import {
  DEFAULT_PET_TYPES,
  PET_CATEGORIES,
  type CartItem,
  type InvoiceDraft,
  type PaymentMethod,
  type PetCategory,
  type Product,
  type Sale,
  type SaleItem,
  type StockAdjustment,
  type StoreState,
} from '../types/pos.ts';
import { formatReceiptFilenameTimestamp, roundMoney, roundQty } from './posLogic.ts';
import type { ThemeMode } from './themeCookie.ts';

const IMAGE_CHUNK_SIZE = 24000;

function asCategory(val: unknown): PetCategory {
  const s = String(val ?? '').trim();
  if (!s) return 'PET FOOD';
  const match = PET_CATEGORIES.find((c) => c.toUpperCase() === s.toUpperCase());
  return match ?? s;
}

function asBool(val: unknown): boolean {
  if (typeof val === 'boolean') return val;
  const s = String(val ?? '').trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'yes';
}

function asNum(val: unknown, fallback = 0): number {
  const n = typeof val === 'number' ? val : Number.parseFloat(String(val ?? ''));
  return Number.isFinite(n) ? n : fallback;
}

function asStr(val: unknown, fallback = ''): string {
  if (val === undefined || val === null) return fallback;
  return String(val);
}

export interface BackupSheetsMap {
  Metadata: Record<string, unknown>[];
  Products: Record<string, unknown>[];
  ProductImages: Record<string, unknown>[];
  Sales: Record<string, unknown>[];
  SaleItems: Record<string, unknown>[];
  StockAdjustments: Record<string, unknown>[];
  ActiveInvoices: Record<string, unknown>[];
  ActiveInvoiceItems: Record<string, unknown>[];
}

export interface MasterBackupFile {
  format: 'tpmart-pos-master-backup';
  version: 1;
  exportedAt: string;
  theme?: ThemeMode;
  store: StoreState;
  embeddedPhotos: Record<string, string>;
  storeLogoDataUrl?: string;
}

async function fetchImageUrlAsDataUrl(url: string): Promise<string | null> {
  if (!url || url.startsWith('data:')) return url || null;
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () =>
        resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function collectEmbeddedPhotos(
  products: Product[],
): Promise<{
  embeddedPhotos: Record<string, string>;
  storeLogoDataUrl?: string;
}> {
  const embeddedPhotos: Record<string, string> = {};
  await Promise.all(
    products.map(async (p) => {
      if (!p.imageUrl) return;
      const dataUrl = await fetchImageUrlAsDataUrl(p.imageUrl);
      if (dataUrl) {
        embeddedPhotos[p.id] = dataUrl;
      }
    }),
  );
  const logoData = await fetchImageUrlAsDataUrl(STORE_LOGO_URL);
  return {
    embeddedPhotos,
    storeLogoDataUrl: logoData ?? undefined,
  };
}

export function buildMasterBackupPayload(
  state: StoreState,
  options: {
    exportedAt?: string;
    theme?: ThemeMode;
    embeddedPhotos?: Record<string, string>;
    storeLogoDataUrl?: string;
  } = {},
): MasterBackupFile {
  const exportedAt = options.exportedAt ?? new Date().toISOString();
  const embeddedPhotos = { ...(options.embeddedPhotos ?? {}) };

  const productsWithPhotos = state.products.map((p) => {
    const resolved = embeddedPhotos[p.id] ?? p.imageUrl;
    if (resolved && resolved.startsWith('data:') && !embeddedPhotos[p.id]) {
      embeddedPhotos[p.id] = resolved;
    }
    return {
      ...p,
      imageUrl: resolved,
    };
  });

  return {
    format: 'tpmart-pos-master-backup',
    version: 1,
    exportedAt,
    theme: options.theme,
    store: {
      ...state,
      schemaVersion: STORE_SCHEMA_VERSION,
      taxRate: 0,
      products: productsWithPhotos,
    },
    embeddedPhotos,
    storeLogoDataUrl: options.storeLogoDataUrl,
  };
}

export function parseMasterBackupPayload(
  rawInput: unknown,
  fallback = createInitialStoreState(),
): { state: StoreState; theme?: ThemeMode } {
  const parsed =
    typeof rawInput === 'string'
      ? (JSON.parse(rawInput) as Partial<MasterBackupFile> & Partial<StoreState>)
      : (rawInput as Partial<MasterBackupFile> & Partial<StoreState>);

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid Master Backup file');
  }

  let candidateStore: Partial<StoreState> | undefined;
  let theme: ThemeMode | undefined;
  const embeddedPhotos =
    parsed.embeddedPhotos && typeof parsed.embeddedPhotos === 'object'
      ? parsed.embeddedPhotos
      : {};

  if (parsed.format === 'tpmart-pos-master-backup' && parsed.store) {
    candidateStore = parsed.store;
    if (parsed.theme === 'dark' || parsed.theme === 'light') {
      theme = parsed.theme;
    }
  } else if (Array.isArray(parsed.products) && Array.isArray(parsed.sales)) {
    candidateStore = parsed;
  } else {
    throw new Error('Invalid Master Backup file: missing store catalog/sales');
  }

  if (!Array.isArray(candidateStore.products)) {
    throw new Error('Master Backup contains invalid products list');
  }

  const products: Product[] = candidateStore.products.map((p) => ({
    ...p,
    imageUrl: embeddedPhotos[p.id] || p.imageUrl,
  }));

  const invoices: InvoiceDraft[] =
    Array.isArray(candidateStore.invoices) && candidateStore.invoices.length > 0
      ? candidateStore.invoices
      : [createDefaultSeedInvoice()];
  const activeInvoiceId =
    candidateStore.activeInvoiceId &&
    invoices.some((inv) => inv.id === candidateStore.activeInvoiceId)
      ? candidateStore.activeInvoiceId
      : invoices[0].id;

  return {
    theme,
    state: {
      schemaVersion: STORE_SCHEMA_VERSION,
      storeName: candidateStore.storeName || fallback.storeName,
      storeAddress: candidateStore.storeAddress || fallback.storeAddress,
      storePhone:
        typeof candidateStore.storePhone === 'string'
          ? candidateStore.storePhone
          : fallback.storePhone,
      taxRate: 0,
      activeCashierName:
        candidateStore.activeCashierName || fallback.activeCashierName,
      categories:
        Array.isArray(candidateStore.categories) && candidateStore.categories.length > 0
          ? candidateStore.categories
          : fallback.categories ?? [...PET_CATEGORIES],
      petTypes:
        Array.isArray(candidateStore.petTypes) && candidateStore.petTypes.length > 0
          ? candidateStore.petTypes
          : fallback.petTypes ?? [...DEFAULT_PET_TYPES],
      layoutConfig: candidateStore.layoutConfig ?? fallback.layoutConfig ?? createDefaultLayoutConfig(),
      systemLogs: Array.isArray(candidateStore.systemLogs)
        ? candidateStore.systemLogs.slice(0, 100)
        : [],
      products,
      sales: Array.isArray(candidateStore.sales) ? candidateStore.sales : [],
      stockAdjustments: Array.isArray(candidateStore.stockAdjustments)
        ? candidateStore.stockAdjustments
        : [],
      invoices,
      activeInvoiceId,
    },
  };
}

export async function exportMasterBackupFile(
  state: StoreState,
  theme?: ThemeMode,
  prefix = 'tpmart-pos-master',
): Promise<void> {
  if (typeof window === 'undefined') return;
  const { embeddedPhotos, storeLogoDataUrl } = await collectEmbeddedPhotos(
    state.products,
  );
  const payload = buildMasterBackupPayload(state, {
    theme,
    embeddedPhotos,
    storeLogoDataUrl,
  });
  const jsonText = JSON.stringify(payload, null, 2);
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const stamp = formatReceiptFilenameTimestamp(new Date());
  const a = document.createElement('a');
  a.href = url;
  a.download = `${prefix}-${stamp}.json`;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildStoreBackupSheets(
  state: StoreState,
  exportedAt = new Date().toISOString(),
  embeddedPhotos: Record<string, string> = {},
): BackupSheetsMap {
  const Metadata: Record<string, unknown>[] = [
    { key: 'schemaVersion', value: state.schemaVersion },
    { key: 'storeName', value: state.storeName },
    { key: 'storeAddress', value: state.storeAddress },
    { key: 'storePhone', value: state.storePhone },
    { key: 'taxRate', value: state.taxRate },
    { key: 'activeInvoiceId', value: state.activeInvoiceId },
    { key: 'categoriesJson', value: JSON.stringify(state.categories ?? PET_CATEGORIES) },
    { key: 'petTypesJson', value: JSON.stringify(state.petTypes ?? DEFAULT_PET_TYPES) },
    { key: 'layoutConfigJson', value: JSON.stringify(state.layoutConfig ?? createDefaultLayoutConfig()) },
    { key: 'exportedAt', value: exportedAt },
  ];

  const ProductImages: Record<string, unknown>[] = [];
  const Products = state.products.map((p) => {
    const img = embeddedPhotos[p.id] || p.imageUrl || '';
    let inlineImage = img;
    if (img.length > IMAGE_CHUNK_SIZE) {
      inlineImage = '__CHUNKED__';
      for (let i = 0, idx = 0; i < img.length; i += IMAGE_CHUNK_SIZE, idx++) {
        ProductImages.push({
          productId: p.id,
          chunkIndex: idx,
          chunk: img.slice(i, i + IMAGE_CHUNK_SIZE),
        });
      }
    }
    return {
      id: p.id,
      sku: p.sku,
      barcode: p.barcode,
      name: p.name,
      category: p.category,
      petType: p.petType,
      price: p.price,
      stock: p.stock,
      reorderLevel: p.reorderLevel,
      unit: p.unit,
      isCustomQuantity: Boolean(p.isCustomQuantity),
      customUnitKg: p.customUnitKg ?? '',
      imageUrl: inlineImage,
      updatedAt: p.updatedAt,
    };
  });

  const Sales = state.sales.map((s) => ({
    id: s.id,
    receiptNumber: s.receiptNumber,
    createdAt: s.createdAt,
    cashierName: s.cashierName,
    subtotal: s.subtotal,
    taxRate: s.taxRate,
    taxAmount: s.taxAmount,
    total: s.total,
    paymentMethod: s.paymentMethod,
    amountTendered: s.amountTendered,
    changeDue: s.changeDue,
  }));

  const SaleItems: Record<string, unknown>[] = [];
  for (const sale of state.sales) {
    for (const item of sale.items) {
      SaleItems.push({
        saleId: sale.id,
        productId: item.productId,
        barcode: item.barcode,
        name: item.name,
        category: item.category,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        lineTotal: item.lineTotal,
        isCustomQuantity: Boolean(item.isCustomQuantity),
        customUnitKg: item.customUnitKg ?? '',
        isUnregistered: Boolean(item.isUnregistered),
      });
    }
  }

  const StockAdjustments = state.stockAdjustments.map((adj) => ({
    id: adj.id,
    productId: adj.productId,
    productName: adj.productName,
    delta: adj.delta,
    previousStock: adj.previousStock,
    newStock: adj.newStock,
    reason: adj.reason,
    createdAt: adj.createdAt,
  }));

  const ActiveInvoices = state.invoices.map((inv) => ({
    id: inv.id,
    label: inv.label,
    paymentMethod: inv.paymentMethod,
    cashTenderedInput: inv.cashTenderedInput,
    createdAt: inv.createdAt,
  }));

  const ActiveInvoiceItems: Record<string, unknown>[] = [];
  for (const inv of state.invoices) {
    for (const item of inv.items) {
      ActiveInvoiceItems.push({
        invoiceId: inv.id,
        productId: item.productId,
        barcode: item.barcode,
        name: item.name,
        unitPrice: item.unitPrice,
        quantity: item.quantity,
        category: item.category,
        isCustomQuantity: Boolean(item.isCustomQuantity),
        customUnitKg: item.customUnitKg ?? '',
        isUnregistered: Boolean(item.isUnregistered),
      });
    }
  }

  return {
    Metadata,
    Products,
    ProductImages,
    Sales,
    SaleItems,
    StockAdjustments,
    ActiveInvoices,
    ActiveInvoiceItems,
  };
}

export function parseStoreBackupSheets(
  sheets: Partial<Record<keyof BackupSheetsMap, Record<string, unknown>[]>>,
  fallback = createInitialStoreState(),
): StoreState {
  const hasProducts = Array.isArray(sheets.Products);
  const hasSales = Array.isArray(sheets.Sales);
  if (!hasProducts && !hasSales) {
    throw new Error('Invalid backup Excel file: missing Products/Sales sheets');
  }

  const metaMap = new Map<string, string>();
  for (const row of sheets.Metadata ?? []) {
    const k = asStr(row.key).trim();
    if (k) metaMap.set(k, asStr(row.value));
  }

  const imageChunks = new Map<string, Array<{ idx: number; chunk: string }>>();
  for (const row of sheets.ProductImages ?? []) {
    const pid = asStr(row.productId).trim();
    const chunk = asStr(row.chunk);
    if (!pid || !chunk) continue;
    const idx = Math.floor(asNum(row.chunkIndex, 0));
    const list = imageChunks.get(pid) ?? [];
    list.push({ idx, chunk });
    imageChunks.set(pid, list);
  }

  const products: Product[] = (sheets.Products ?? [])
    .filter((r) => asStr(r.id).trim() && asStr(r.name).trim())
    .map((r) => {
      const id = asStr(r.id).trim();
      const isCustom = asBool(r.isCustomQuantity);
      let imageUrl = asStr(r.imageUrl).trim();
      if (imageUrl === '__CHUNKED__') {
        const chunks = (imageChunks.get(id) ?? []).sort((a, b) => a.idx - b.idx);
        imageUrl = chunks.map((c) => c.chunk).join('');
      }
      const customKgRaw = asNum(r.customUnitKg, 0);
      return {
        id,
        sku: asStr(r.sku, asStr(r.barcode)).trim(),
        barcode: asStr(r.barcode, asStr(r.sku)).trim(),
        name: asStr(r.name).trim(),
        category: asCategory(r.category),
        petType: asStr(r.petType, 'All Pets'),
        price: roundMoney(Math.max(0.01, asNum(r.price, 0))),
        stock: isCustom ? roundQty(Math.max(0, asNum(r.stock, 0))) : Math.max(0, Math.floor(asNum(r.stock, 0))),
        reorderLevel: isCustom
          ? roundQty(Math.max(0, asNum(r.reorderLevel, 0)))
          : Math.max(0, Math.floor(asNum(r.reorderLevel, 0))),
        unit: asStr(r.unit, isCustom ? 'kg' : 'each').trim() || (isCustom ? 'kg' : 'each'),
        isCustomQuantity: isCustom,
        customUnitKg: isCustom ? Math.max(0.01, roundQty(customKgRaw || 1)) : undefined,
        imageUrl: imageUrl || undefined,
        updatedAt: asStr(r.updatedAt, new Date().toISOString()),
      };
    });

  const saleItemsMap = new Map<string, SaleItem[]>();
  for (const r of sheets.SaleItems ?? []) {
    const saleId = asStr(r.saleId).trim();
    if (!saleId) continue;
    const isCustom = asBool(r.isCustomQuantity);
    const customKgRaw = asNum(r.customUnitKg, 0);
    const list = saleItemsMap.get(saleId) ?? [];
    list.push({
      productId: asStr(r.productId).trim(),
      barcode: asStr(r.barcode).trim(),
      name: asStr(r.name).trim(),
      category: asCategory(r.category),
      quantity: asNum(r.quantity, 1),
      unitPrice: asNum(r.unitPrice, 0),
      lineTotal: roundMoney(asNum(r.lineTotal, 0)),
      isCustomQuantity: isCustom,
      customUnitKg: isCustom && customKgRaw > 0 ? customKgRaw : undefined,
      isUnregistered: asBool(r.isUnregistered),
    });
    saleItemsMap.set(saleId, list);
  }

  const sales: Sale[] = (sheets.Sales ?? [])
    .filter((r) => asStr(r.id).trim() && asStr(r.receiptNumber).trim())
    .map((r) => {
      const id = asStr(r.id).trim();
      const pm: PaymentMethod =
        asStr(r.paymentMethod).toLowerCase() === 'online' ? 'online' : 'cash';
      return {
        id,
        receiptNumber: asStr(r.receiptNumber).trim(),
        createdAt: asStr(r.createdAt, new Date().toISOString()),
        cashierName: asStr(r.cashierName, 'Tharushi').trim() || 'Tharushi',
        items: saleItemsMap.get(id) ?? [],
        subtotal: roundMoney(asNum(r.subtotal, 0)),
        taxRate: 0,
        taxAmount: 0,
        total: roundMoney(asNum(r.total, 0)),
        paymentMethod: pm,
        amountTendered: roundMoney(asNum(r.amountTendered, 0)),
        changeDue: roundMoney(asNum(r.changeDue, 0)),
      };
    });

  const stockAdjustments: StockAdjustment[] = (sheets.StockAdjustments ?? [])
    .filter((r) => asStr(r.id).trim() && asStr(r.productId).trim())
    .map((r) => ({
      id: asStr(r.id).trim(),
      productId: asStr(r.productId).trim(),
      productName: asStr(r.productName).trim(),
      delta: roundQty(asNum(r.delta, 0)),
      previousStock: roundQty(asNum(r.previousStock, 0)),
      newStock: roundQty(asNum(r.newStock, 0)),
      reason: asStr(r.reason, 'Adjustment'),
      createdAt: asStr(r.createdAt, new Date().toISOString()),
    }));

  const invItemsMap = new Map<string, CartItem[]>();
  for (const r of sheets.ActiveInvoiceItems ?? []) {
    const invoiceId = asStr(r.invoiceId).trim();
    if (!invoiceId) continue;
    const isCustom = asBool(r.isCustomQuantity);
    const customKgRaw = asNum(r.customUnitKg, 0);
    const list = invItemsMap.get(invoiceId) ?? [];
    list.push({
      productId: asStr(r.productId).trim(),
      barcode: asStr(r.barcode).trim(),
      name: asStr(r.name).trim(),
      unitPrice: asNum(r.unitPrice, 0),
      quantity: asNum(r.quantity, 1),
      category: asCategory(r.category),
      isCustomQuantity: isCustom,
      customUnitKg: isCustom && customKgRaw > 0 ? customKgRaw : undefined,
      isUnregistered: asBool(r.isUnregistered),
    });
    invItemsMap.set(invoiceId, list);
  }

  const parsedInvoices: InvoiceDraft[] = (sheets.ActiveInvoices ?? [])
    .filter((r) => asStr(r.id).trim())
    .map((r, index) => {
      const id = asStr(r.id).trim();
      const pm: PaymentMethod =
        asStr(r.paymentMethod).toLowerCase() === 'online' ? 'online' : 'cash';
      return {
        id,
        label: asStr(r.label, `Invoice -${index + 1}`),
        items: invItemsMap.get(id) ?? [],
        paymentMethod: pm,
        cashTenderedInput: asStr(r.cashTenderedInput, ''),
        createdAt: asStr(r.createdAt, new Date().toISOString()),
      };
    });

  const invoices =
    parsedInvoices.length > 0 ? parsedInvoices : [createDefaultSeedInvoice()];
  const rawActiveId = metaMap.get('activeInvoiceId') || invoices[0].id;
  const activeInvoiceId = invoices.some((inv) => inv.id === rawActiveId)
    ? rawActiveId
    : invoices[0].id;

  let categories = fallback.categories ?? [...PET_CATEGORIES];
  let petTypes = fallback.petTypes ?? [...DEFAULT_PET_TYPES];
  let layoutConfig = fallback.layoutConfig ?? createDefaultLayoutConfig();
  try {
    const rawCats = metaMap.get('categoriesJson');
    if (rawCats) categories = JSON.parse(rawCats) as string[];
  } catch {}
  try {
    const rawPets = metaMap.get('petTypesJson');
    if (rawPets) petTypes = JSON.parse(rawPets) as string[];
  } catch {}
  try {
    const rawLayout = metaMap.get('layoutConfigJson');
    if (rawLayout) layoutConfig = JSON.parse(rawLayout);
  } catch {}

  return {
    schemaVersion: STORE_SCHEMA_VERSION,
    storeName: metaMap.get('storeName') || fallback.storeName,
    storeAddress: metaMap.get('storeAddress') || fallback.storeAddress,
    storePhone: metaMap.get('storePhone') ?? fallback.storePhone,
    taxRate: 0,
    activeCashierName: fallback.activeCashierName,
    categories,
    petTypes,
    layoutConfig,
    systemLogs: fallback.systemLogs ?? [],
    products: products.length > 0 ? products : fallback.products,
    sales,
    stockAdjustments,
    invoices,
    activeInvoiceId,
  };
}

export async function exportStoreToExcel(state: StoreState): Promise<void> {
  if (typeof window === 'undefined') return;
  const { embeddedPhotos } = await collectEmbeddedPhotos(state.products);
  const sheets = buildStoreBackupSheets(
    state,
    new Date().toISOString(),
    embeddedPhotos,
  );
  const workbook = XLSX.utils.book_new();

  (Object.keys(sheets) as Array<keyof BackupSheetsMap>).forEach((sheetName) => {
    const rows = sheets[sheetName];
    const worksheet =
      rows.length > 0
        ? XLSX.utils.json_to_sheet(rows)
        : XLSX.utils.aoa_to_sheet([['Empty']]);
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
  });

  const stamp = formatReceiptFilenameTimestamp(new Date());
  XLSX.writeFile(workbook, `tpmart-pos-backup-${stamp}.xlsx`);
}

export async function importStoreFromExcelFile(
  file: File,
  fallback?: StoreState,
): Promise<StoreState> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });

  const sheets: Partial<Record<keyof BackupSheetsMap, Record<string, unknown>[]>> = {};
  const knownNames: Array<keyof BackupSheetsMap> = [
    'Metadata',
    'Products',
    'ProductImages',
    'Sales',
    'SaleItems',
    'StockAdjustments',
    'ActiveInvoices',
    'ActiveInvoiceItems',
  ];

  for (const name of knownNames) {
    const ws = workbook.Sheets[name];
    if (!ws) continue;
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
      defval: '',
    });
    const cleanRows = rows.filter(
      (r) => !(Object.keys(r).length === 1 && 'Empty' in r),
    );
    sheets[name] = cleanRows;
  }

  return parseStoreBackupSheets(sheets, fallback);
}

export async function importStoreBackupFile(
  file: File,
  fallback?: StoreState,
): Promise<{
  state: StoreState;
  theme?: ThemeMode;
  source: 'master' | 'excel';
}> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.json') || file.type === 'application/json') {
    const text = await file.text();
    const parsed = parseMasterBackupPayload(text, fallback);
    return {
      state: parsed.state,
      theme: parsed.theme,
      source: 'master',
    };
  }

  const excelState = await importStoreFromExcelFile(file, fallback);
  return {
    state: excelState,
    source: 'excel',
  };
}
