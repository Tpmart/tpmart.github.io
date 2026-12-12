import {
  DEFAULT_PET_TYPES,
  PET_CATEGORIES,
  type AnalyticsRange,
  type AnalyticsSummary,
  type CartItem,
  type CategoryComparisonMetric,
  type CategorySalesMetric,
  type DailyRevenuePoint,
  type InvoiceDraft,
  type PaymentMethod,
  type PeriodSnapshot,
  type PetCategory,
  type Product,
  type Sale,
  type StockAdjustment,
  type StoreState,
  type SystemLogEntry,
  type TodayVsLastWeekReport,
  type TopProductMetric,
} from '../types/pos.ts';

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function roundQty(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

export function formatCurrency(value: number): string {
  const rounded = roundMoney(value);
  const absFormatted = Math.abs(rounded).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return rounded < 0 ? `-Rs. ${absFormatted}` : `Rs. ${absFormatted}`;
}

export function formatWeightDisplay(kg: number): string {
  const cleanKg = roundQty(kg);
  const grams = Math.round(cleanKg * 1000);
  if (cleanKg < 1) {
    return `${grams}g (${cleanKg} kg)`;
  }
  return `${cleanKg} kg`;
}

export function formatCompactWeightLabel(kg: number): string {
  const grams = Math.round(kg * 1000);
  if (grams <= 999) {
    return `${grams}g`;
  }
  const cleanKg = Math.round((grams / 1000 + Number.EPSILON) * 1000) / 1000;
  return `${cleanKg} kg`;
}

export function computeCustomWeightPrice(
  product: Pick<Product, 'price' | 'isCustomQuantity' | 'customUnitKg'>,
  requestedKg: number,
): { unitPricePerKg: number; lineTotal: number } {
  const baseKg =
    product.isCustomQuantity && product.customUnitKg && product.customUnitKg > 0
      ? product.customUnitKg
      : 1;
  const unitPricePerKg = product.price / baseKg;
  const lineTotal = roundMoney(unitPricePerKg * requestedKg);
  return { unitPricePerKg, lineTotal };
}

export function computeWeightFromTargetPrice(
  product: Pick<Product, 'price' | 'isCustomQuantity' | 'customUnitKg'>,
  targetPriceRs: number,
): {
  unitPricePerKg: number;
  quantityKg: number;
  grams: number;
  lineTotal: number;
} {
  const baseKg =
    product.isCustomQuantity && product.customUnitKg && product.customUnitKg > 0
      ? product.customUnitKg
      : 1;
  const unitPricePerKg = product.price / baseKg;
  if (!Number.isFinite(targetPriceRs) || targetPriceRs <= 0 || unitPricePerKg <= 0) {
    return { unitPricePerKg, quantityKg: 0, grams: 0, lineTotal: 0 };
  }
  const cleanTarget = roundMoney(targetPriceRs);
  const quantityKg = Math.round((cleanTarget / unitPricePerKg) * 1000000) / 1000000;
  const grams = Math.round(quantityKg * 1000);
  const lineTotal = roundMoney(unitPricePerKg * quantityKg);
  return { unitPricePerKg, quantityKg, grams, lineTotal };
}

export function formatReceiptFilenameTimestamp(dateInput: Date | string = new Date()): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  const y = valid.getFullYear();
  const m = String(valid.getMonth() + 1).padStart(2, '0');
  const day = String(valid.getDate()).padStart(2, '0');
  const hh = String(valid.getHours()).padStart(2, '0');
  const mm = String(valid.getMinutes()).padStart(2, '0');
  const ss = String(valid.getSeconds()).padStart(2, '0');
  return `${y}-${m}-${day}_${hh}-${mm}-${ss}`;
}

export function formatHeaderClock12h(dateInput: Date | string = new Date()): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  const rawHour = valid.getHours();
  const period = rawHour >= 12 ? 'pm' : 'am';
  const hour12 = rawHour % 12 || 12;
  const mm = String(valid.getMinutes()).padStart(2, '0');
  const ss = String(valid.getSeconds()).padStart(2, '0');
  return `${hour12}.${mm}.${ss}${period}`;
}

export function formatTaskbarClockTime(dateInput: Date | string = new Date()): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  const rawHour = valid.getHours();
  const period = rawHour >= 12 ? 'PM' : 'AM';
  const hour12 = rawHour % 12 || 12;
  const mm = String(valid.getMinutes()).padStart(2, '0');
  const ss = String(valid.getSeconds()).padStart(2, '0');
  return `${hour12}:${mm}:${ss} ${period}`;
}

export function formatTaskbarDate(dateInput: Date | string = new Date()): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  return `${valid.getMonth() + 1}/${valid.getDate()}/${valid.getFullYear()}`;
}

export function toLocalDateKey(dateInput: Date | string): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function computeTodaySalesTotal(
  sales: Sale[],
  referenceDate: Date | string = new Date(),
): number {
  const todayKey = toLocalDateKey(referenceDate);
  return roundMoney(
    sales
      .filter((s) => toLocalDateKey(s.createdAt) === todayKey)
      .reduce((sum, s) => sum + s.total, 0),
  );
}

export function findProductByBarcodeOrSku(
  products: Product[],
  rawCode: string,
): Product | undefined {
  const normalized = rawCode.trim().toLowerCase();
  if (!normalized) return undefined;
  return products.find(
    (p) =>
      p.barcode.toLowerCase() === normalized ||
      p.sku.toLowerCase() === normalized,
  );
}

export function validateStockForCart(
  items: CartItem[],
  products: Product[],
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  for (const item of items) {
    if (item.isUnregistered || item.productId.startsWith('custom-')) {
      if (item.quantity <= 0) {
        errors.push(`${item.name} quantity must exceed 0.`);
      }
      continue;
    }
    const product = products.find((p) => p.id === item.productId);
    if (!product) {
      errors.push(`${item.name} not in inventory.`);
      continue;
    }
    if (item.quantity <= 0) {
      errors.push(`${item.name} quantity must exceed 0.`);
    }
    if (roundQty(item.quantity) > roundQty(product.stock)) {
      errors.push(
        `Insufficient stock for ${product.name}: ${roundQty(product.stock)} ${product.unit} left.`,
      );
    }
  }
  return { valid: errors.length === 0, errors };
}

export interface CustomUnregisteredItemInput {
  name?: string;
  price?: number | null;
  weight?: number | null;
  weightUnit?: 'g' | 'kg';
  quantity?: number | null;
}

export function buildCustomUnregisteredCartItem(
  input: CustomUnregisteredItemInput,
): CartItem | null {
  const rawPrice =
    input.price !== null && input.price !== undefined && Number.isFinite(input.price)
      ? Math.max(0, roundMoney(input.price))
      : 0;
  const hasPrice =
    input.price !== null &&
    input.price !== undefined &&
    Number.isFinite(input.price) &&
    input.price > 0;

  const weightUnit = input.weightUnit === 'kg' ? 'kg' : 'g';
  const rawWeight =
    input.weight !== null &&
    input.weight !== undefined &&
    Number.isFinite(input.weight) &&
    input.weight > 0
      ? input.weight
      : 0;
  const baseWeightKg =
    rawWeight > 0
      ? Math.round(
          ((weightUnit === 'g' ? rawWeight / 1000 : rawWeight) + Number.EPSILON) *
            1000000,
        ) / 1000000
      : 0;
  const hasWeight = baseWeightKg > 0;

  const rawQty =
    input.quantity !== null &&
    input.quantity !== undefined &&
    Number.isFinite(input.quantity) &&
    input.quantity > 0
      ? roundQty(input.quantity)
      : 0;
  const hasQty = rawQty > 0;

  if (!hasPrice && !hasWeight && !hasQty) {
    return null;
  }

  const labelName = input.name?.trim() || 'Custom Item';
  const id = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  if (hasWeight) {
    const multiplier = hasQty ? rawQty : 1;
    const totalKg =
      Math.round((baseWeightKg * multiplier + Number.EPSILON) * 1000000) /
      1000000;
    const unitPricePerKg = hasPrice ? rawPrice / baseWeightKg : 0;
    return {
      productId: id,
      barcode: 'CUSTOM',
      name: labelName,
      unitPrice: unitPricePerKg,
      quantity: totalKg,
      category: 'PET FOOD',
      isCustomQuantity: true,
      customUnitKg: 1,
      isUnregistered: true,
    };
  }

  const qty = hasQty ? rawQty : 1;
  return {
    productId: id,
    barcode: 'CUSTOM',
    name: labelName,
    unitPrice: hasPrice ? rawPrice : 0,
    quantity: qty,
    category: 'PET FOOD',
    isCustomQuantity: false,
    isUnregistered: true,
  };
}

export interface CartCalculation {
  subtotal: number;
  taxAmount: number;
  total: number;
}

export function calculateCartTotals(items: CartItem[]): CartCalculation {
  const subtotal = roundMoney(
    items.reduce((sum, item) => sum + roundMoney(item.unitPrice * item.quantity), 0),
  );
  if (subtotal <= 0) {
    return { subtotal: 0, taxAmount: 0, total: 0 };
  }
  return {
    subtotal,
    taxAmount: 0,
    total: subtotal,
  };
}

export function generateReceiptNumber(
  existingSales: Sale[],
  isoDate: string,
): string {
  const dateKey = toLocalDateKey(isoDate).replace(/-/g, '');
  const prefix = `TPM-${dateKey}-`;
  let maxSeq = 0;
  for (const s of existingSales) {
    if (s.receiptNumber.startsWith(prefix)) {
      const tail = Number.parseInt(s.receiptNumber.slice(prefix.length), 10);
      if (Number.isFinite(tail) && tail > maxSeq) maxSeq = tail;
    }
  }
  const seq = String(maxSeq + 1).padStart(3, '0');
  return `${prefix}${seq}`;
}

export function applySaleRecordToState(state: StoreState, sale: Sale): StoreState {
  if (state.sales.some((s) => s.id === sale.id)) {
    return state;
  }

  const nextProducts = state.products.map((product) => {
    const soldQty = sale.items
      .filter((i) => !i.isUnregistered && i.productId === product.id)
      .reduce((sum, i) => sum + i.quantity, 0);
    if (soldQty <= 0) return product;
    return {
      ...product,
      stock: Math.max(0, roundQty(product.stock - soldQty)),
      updatedAt: sale.createdAt,
    };
  });

  return {
    ...state,
    products: nextProducts,
    sales: [sale, ...state.sales],
  };
}

export function deleteSaleFromState(
  state: StoreState,
  saleId: string,
  restoreStock = true,
): StoreState {
  const targetSale = state.sales.find((s) => s.id === saleId);
  if (!targetSale) return state;

  const now = new Date().toISOString();
  const nextProducts = restoreStock
    ? state.products.map((product) => {
        const soldQty = targetSale.items
          .filter((i) => !i.isUnregistered && i.productId === product.id)
          .reduce((sum, i) => sum + i.quantity, 0);
        if (soldQty <= 0) return product;
        return {
          ...product,
          stock: roundQty(product.stock + soldQty),
          updatedAt: now,
        };
      })
    : state.products;

  return {
    ...state,
    products: nextProducts,
    sales: state.sales.filter((s) => s.id !== saleId),
  };
}

export function reopenSaleAsInvoiceState(
  state: StoreState,
  saleId: string,
): { state: StoreState; reopenedInvoice: InvoiceDraft | null } {
  const targetSale = state.sales.find((s) => s.id === saleId);
  if (!targetSale) {
    return { state, reopenedInvoice: null };
  }

  const restoredState = deleteSaleFromState(state, saleId, true);
  const existingInvoices =
    restoredState.invoices.length > 0
      ? restoredState.invoices
      : [createEmptyInvoiceDraft([])];

  const reopenedInvoice: InvoiceDraft = {
    id: `inv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    label: createNextInvoiceLabel(existingInvoices),
    items: targetSale.items.map((item) => ({
      productId: item.productId,
      barcode: item.barcode,
      name: item.name,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
      category: item.category,
      isCustomQuantity: item.isCustomQuantity,
      customUnitKg: item.customUnitKg,
      isUnregistered: item.isUnregistered,
    })),
    paymentMethod: targetSale.paymentMethod,
    cashTenderedInput:
      targetSale.paymentMethod === 'cash' && targetSale.amountTendered > 0
        ? String(targetSale.amountTendered)
        : '',
    createdAt: new Date().toISOString(),
  };

  const activeInv = existingInvoices.find(
    (inv) => inv.id === restoredState.activeInvoiceId,
  );
  const shouldReplaceBlank =
    activeInv && activeInv.items.length === 0 && existingInvoices.length === 1;

  const nextInvoices = shouldReplaceBlank
    ? [{ ...reopenedInvoice, label: activeInv.label }]
    : [...existingInvoices, reopenedInvoice];

  const finalInvoice = shouldReplaceBlank
    ? nextInvoices[0]
    : reopenedInvoice;

  return {
    state: {
      ...restoredState,
      invoices: nextInvoices,
      activeInvoiceId: finalInvoice.id,
    },
    reopenedInvoice: finalInvoice,
  };
}

export function upsertProductInState(
  state: StoreState,
  product: Product,
): StoreState {
  const exists = state.products.some((p) => p.id === product.id);
  const products = exists
    ? state.products.map((p) => (p.id === product.id ? product : p))
    : [product, ...state.products];
  return { ...state, products };
}

export function deleteProductFromState(
  state: StoreState,
  productId: string,
): StoreState {
  return {
    ...state,
    products: state.products.filter((p) => p.id !== productId),
    invoices: state.invoices.map((inv) => ({
      ...inv,
      items: inv.items.filter((item) => item.productId !== productId),
    })),
  };
}

export function applyStockAdjustmentToState(
  state: StoreState,
  adj: StockAdjustment,
): StoreState {
  if (state.stockAdjustments.some((a) => a.id === adj.id)) {
    return state;
  }
  const products = state.products.map((p) =>
    p.id === adj.productId
      ? {
          ...p,
          stock: Math.max(0, roundQty(adj.newStock)),
          updatedAt: adj.createdAt,
        }
      : p,
  );
  return {
    ...state,
    products,
    stockAdjustments: [adj, ...state.stockAdjustments],
  };
}

export function getLowStockProducts(products: Product[]): Product[] {
  return products.filter((p) => roundQty(p.stock) <= roundQty(p.reorderLevel));
}

export function findNewlyLowStockProducts(
  prevProducts: Product[],
  nextProducts: Product[],
): Product[] {
  const prevMap = new Map(prevProducts.map((p) => [p.id, p]));
  const alerted: Product[] = [];
  for (const nextP of nextProducts) {
    const prevP = prevMap.get(nextP.id);
    const nextLow = roundQty(nextP.stock) <= roundQty(nextP.reorderLevel);
    if (!nextLow) continue;
    if (!prevP || roundQty(nextP.stock) < roundQty(prevP.stock)) {
      alerted.push(nextP);
    }
  }
  return alerted;
}

export function appendSystemLog(
  existing: SystemLogEntry[] | undefined,
  input: Omit<SystemLogEntry, 'id' | 'createdAt'> & {
    id?: string;
    createdAt?: string;
  },
): SystemLogEntry[] {
  const entry: SystemLogEntry = {
    id: input.id ?? `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    action: input.action,
    details: input.details,
    actor: input.actor || 'Tharushi',
    createdAt: input.createdAt ?? new Date().toISOString(),
  };
  return [entry, ...(Array.isArray(existing) ? existing : [])].slice(0, 100);
}

export interface RecentDayChip {
  dateKey: string;
  label: string;
  fullLabel: string;
}

export function getRecentSevenDaysStrip(
  referenceDate: Date | string = new Date(),
): RecentDayChip[] {
  const ref =
    typeof referenceDate === 'string' ? new Date(referenceDate) : referenceDate;
  const validRef = Number.isNaN(ref.getTime()) ? new Date() : ref;
  const chips: RecentDayChip[] = [];

  for (let offset = 6; offset >= 0; offset -= 1) {
    const d = new Date(
      validRef.getFullYear(),
      validRef.getMonth(),
      validRef.getDate() - offset,
    );
    const dateKey = toLocalDateKey(d);
    const label =
      offset === 0
        ? 'Today'
        : offset === 1
          ? 'Yesterday'
          : String(d.getDate());
    const fullLabel = d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    chips.push({ dateKey, label, fullLabel });
  }
  return chips;
}

export type InvoiceSortOption =
  | 'newest'
  | 'oldest'
  | 'price-desc'
  | 'price-asc'
  | 'items-desc';

export type InvoiceTimeOfDayFilter = 'all' | 'morning' | 'afternoon' | 'evening';

export interface InvoiceFilterOptions {
  dateKey: string; // YYYY-MM-DD or 'ALL'
  query?: string;
  productQuery?: string;
  cashier?: string;
  paymentMethod?: 'all' | PaymentMethod;
  timeOfDay?: InvoiceTimeOfDayFilter;
  minPrice?: number | null;
  maxPrice?: number | null;
  sortBy?: InvoiceSortOption;
}

export function filterAndSortSales(
  sales: Sale[],
  opts: InvoiceFilterOptions,
): Sale[] {
  const q = opts.query?.trim().toLowerCase() ?? '';
  const pq = opts.productQuery?.trim().toLowerCase() ?? '';
  const cashierQ = opts.cashier?.trim().toLowerCase() ?? '';

  const filtered = sales.filter((sale) => {
    if (opts.dateKey !== 'ALL' && toLocalDateKey(sale.createdAt) !== opts.dateKey) {
      return false;
    }
    if (
      opts.paymentMethod &&
      opts.paymentMethod !== 'all' &&
      sale.paymentMethod !== opts.paymentMethod
    ) {
      return false;
    }
    if (
      cashierQ &&
      cashierQ !== 'all' &&
      sale.cashierName.trim().toLowerCase() !== cashierQ
    ) {
      return false;
    }
    if (opts.timeOfDay && opts.timeOfDay !== 'all') {
      const hr = new Date(sale.createdAt).getHours();
      if (opts.timeOfDay === 'morning' && hr >= 12) return false;
      if (opts.timeOfDay === 'afternoon' && (hr < 12 || hr >= 17)) return false;
      if (opts.timeOfDay === 'evening' && hr < 17) return false;
    }
    if (
      opts.minPrice !== null &&
      opts.minPrice !== undefined &&
      Number.isFinite(opts.minPrice) &&
      sale.total < opts.minPrice
    ) {
      return false;
    }
    if (
      opts.maxPrice !== null &&
      opts.maxPrice !== undefined &&
      Number.isFinite(opts.maxPrice) &&
      sale.total > opts.maxPrice
    ) {
      return false;
    }
    if (
      pq &&
      !sale.items.some(
        (item) =>
          item.name.toLowerCase().includes(pq) ||
          item.barcode.toLowerCase().includes(pq),
      )
    ) {
      return false;
    }
    if (q) {
      const match =
        sale.receiptNumber.toLowerCase().includes(q) ||
        sale.cashierName.toLowerCase().includes(q) ||
        sale.items.some(
          (item) =>
            item.name.toLowerCase().includes(q) ||
            item.barcode.toLowerCase().includes(q),
        );
      if (!match) return false;
    }
    return true;
  });

  const sortBy = opts.sortBy ?? 'newest';
  return [...filtered].sort((a, b) => {
    if (sortBy === 'oldest') {
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    }
    if (sortBy === 'price-desc') {
      return b.total - a.total;
    }
    if (sortBy === 'price-asc') {
      return a.total - b.total;
    }
    if (sortBy === 'items-desc') {
      return b.items.length - a.items.length;
    }
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
}

export function filterSalesByRange(
  sales: Sale[],
  range: AnalyticsRange,
  referenceNowIso?: string,
): Sale[] {
  if (range === 'all') return sales;
  const refDate = referenceNowIso ? new Date(referenceNowIso) : new Date();
  const startOfRefDay = new Date(
    refDate.getFullYear(),
    refDate.getMonth(),
    refDate.getDate(),
  ).getTime();

  let cutoffMs = startOfRefDay;
  if (range === '7d') {
    cutoffMs = startOfRefDay - 6 * 24 * 60 * 60 * 1000;
  } else if (range === '30d') {
    cutoffMs = startOfRefDay - 29 * 24 * 60 * 60 * 1000;
  }

  return sales.filter((sale) => new Date(sale.createdAt).getTime() >= cutoffMs);
}

export function computeSalesAnalytics(
  sales: Sale[],
  range: AnalyticsRange,
  referenceNowIso?: string,
): AnalyticsSummary {
  const filtered = filterSalesByRange(sales, range, referenceNowIso);
  const totalRevenue = roundMoney(filtered.reduce((s, sale) => s + sale.total, 0));
  let unitsSold = 0;

  const categoryTotals = new Map<PetCategory, { revenue: number; units: number }>();
  const productTotals = new Map<string, TopProductMetric>();
  const paymentBreakdown: Record<PaymentMethod, number> = {
    cash: 0,
    online: 0,
  };
  const dailyMap = new Map<string, { revenue: number; transactions: number }>();

  for (const sale of filtered) {
    const pm: PaymentMethod = sale.paymentMethod === 'online' ? 'online' : 'cash';
    paymentBreakdown[pm] = roundMoney(paymentBreakdown[pm] + sale.total);

    const dateKey = toLocalDateKey(sale.createdAt);
    const dayEntry = dailyMap.get(dateKey) ?? { revenue: 0, transactions: 0 };
    dayEntry.revenue = roundMoney(dayEntry.revenue + sale.total);
    dayEntry.transactions += 1;
    dailyMap.set(dateKey, dayEntry);

    for (const item of sale.items) {
      unitsSold = roundQty(unitsSold + item.quantity);

      const catEntry = categoryTotals.get(item.category) ?? { revenue: 0, units: 0 };
      catEntry.revenue = roundMoney(catEntry.revenue + item.lineTotal);
      catEntry.units = roundQty(catEntry.units + item.quantity);
      categoryTotals.set(item.category, catEntry);

      const prodEntry = productTotals.get(item.productId) ?? {
        productId: item.productId,
        name: item.name,
        category: item.category,
        unitsSold: 0,
        revenue: 0,
      };
      prodEntry.unitsSold = roundQty(prodEntry.unitsSold + item.quantity);
      prodEntry.revenue = roundMoney(prodEntry.revenue + item.lineTotal);
      productTotals.set(item.productId, prodEntry);
    }
  }

  const transactionCount = filtered.length;
  const averageBasket =
    transactionCount > 0 ? roundMoney(totalRevenue / transactionCount) : 0;

  const dailyTrend: DailyRevenuePoint[] = Array.from(dailyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dateKey, data]) => ({
      dateKey,
      label: dateKey.slice(5),
      revenue: data.revenue,
      transactions: data.transactions,
    }));

  const totalCategoryRevenue = Array.from(categoryTotals.values()).reduce(
    (sum, c) => sum + c.revenue,
    0,
  );
  const categoryBreakdown: CategorySalesMetric[] = Array.from(
    categoryTotals.entries(),
  )
    .map(([category, data]) => ({
      category,
      revenue: data.revenue,
      units: data.units,
      sharePercent:
        totalCategoryRevenue > 0
          ? roundMoney((data.revenue / totalCategoryRevenue) * 100)
          : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue);

  const topProducts = Array.from(productTotals.values()).sort(
    (a, b) => b.revenue - a.revenue,
  );

  return {
    totalRevenue,
    transactionCount,
    averageBasket,
    unitsSold,
    dailyTrend,
    categoryBreakdown,
    paymentBreakdown,
    topProducts,
  };
}

function summarizeSnapshot(sales: Sale[], divisorDays = 1): PeriodSnapshot {
  const safeDiv = Math.max(1, divisorDays);
  const rawRevenue = sales.reduce((s, sale) => s + sale.total, 0);
  let rawUnits = 0;
  for (const sale of sales) {
    for (const item of sale.items) {
      rawUnits += item.quantity;
    }
  }
  const revenue = roundMoney(rawRevenue / safeDiv);
  const transactionCount = roundMoney(sales.length / safeDiv);
  const unitsSold = roundQty(rawUnits / safeDiv);
  const averageBasket =
    sales.length > 0 ? roundMoney(rawRevenue / sales.length) : 0;

  return {
    revenue,
    transactionCount,
    averageBasket,
    unitsSold,
  };
}

function computeDeltaPercent(current: number, baseline: number): number | null {
  if (baseline <= 0) {
    return current > 0 ? 100 : null;
  }
  return roundMoney(((current - baseline) / baseline) * 100);
}

export function computeTodayVsLastWeekComparison(
  sales: Sale[],
  referenceNowIso?: string,
  categoriesList: string[] = PET_CATEGORIES,
): TodayVsLastWeekReport {
  const refDate = referenceNowIso ? new Date(referenceNowIso) : new Date();
  const todayDateKey = toLocalDateKey(refDate);

  const sameDayLastWeekDate = new Date(
    refDate.getFullYear(),
    refDate.getMonth(),
    refDate.getDate() - 7,
  );
  const sameDayLastWeekDateKey = toLocalDateKey(sameDayLastWeekDate);

  const last7DaysKeys = new Set<string>();
  for (let i = 1; i <= 7; i++) {
    const d = new Date(
      refDate.getFullYear(),
      refDate.getMonth(),
      refDate.getDate() - i,
    );
    last7DaysKeys.add(toLocalDateKey(d));
  }

  const todaySales = sales.filter((s) => toLocalDateKey(s.createdAt) === todayDateKey);
  const lastWeekSales = sales.filter((s) =>
    last7DaysKeys.has(toLocalDateKey(s.createdAt)),
  );
  const sameDayLastWeekSales = sales.filter(
    (s) => toLocalDateKey(s.createdAt) === sameDayLastWeekDateKey,
  );

  const today = summarizeSnapshot(todaySales, 1);
  const lastWeekTotal = summarizeSnapshot(lastWeekSales, 1);
  const lastWeekDailyAvg = summarizeSnapshot(lastWeekSales, 7);
  const sameDayLastWeek = summarizeSnapshot(sameDayLastWeekSales, 1);

  const categories =
    categoriesList.length > 0 ? categoriesList : PET_CATEGORIES;

  const categoryComparison: CategoryComparisonMetric[] = categories.map(
    (category) => {
      const todayCat = roundMoney(
        todaySales.reduce(
          (sum, sale) =>
            sum +
            sale.items
              .filter((i) => i.category === category)
              .reduce((sub, i) => sub + i.lineTotal, 0),
          0,
        ),
      );
      const weekCatTotal = lastWeekSales.reduce(
        (sum, sale) =>
          sum +
          sale.items
            .filter((i) => i.category === category)
            .reduce((sub, i) => sub + i.lineTotal, 0),
        0,
      );
      const lastWeekAvgCat = roundMoney(weekCatTotal / 7);
      return {
        category,
        todayRevenue: todayCat,
        lastWeekDailyAvgRevenue: lastWeekAvgCat,
        deltaPct: computeDeltaPercent(todayCat, lastWeekAvgCat),
      };
    },
  );

  return {
    todayDateKey,
    sameDayLastWeekDateKey,
    today,
    lastWeekDailyAvg,
    lastWeekTotal,
    sameDayLastWeek,
    revenueVsAvgPct: computeDeltaPercent(today.revenue, lastWeekDailyAvg.revenue),
    transactionsVsAvgPct: computeDeltaPercent(
      today.transactionCount,
      lastWeekDailyAvg.transactionCount,
    ),
    basketVsAvgPct: computeDeltaPercent(
      today.averageBasket,
      lastWeekDailyAvg.averageBasket,
    ),
    categoryComparison,
  };
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function generateSalesCsv(sales: Sale[]): string {
  const headers = [
    'Receipt Number',
    'Date (ISO)',
    'Cashier',
    'Payment Method',
    'Items Count',
    'Total (Rs.)',
    'Cash Collected (Rs.)',
    'Return Cash (Rs.)',
  ];

  const rows = sales.map((sale) => [
    sale.receiptNumber,
    sale.createdAt,
    sale.cashierName,
    sale.paymentMethod.toUpperCase(),
    sale.items.reduce((sum, i) => sum + (i.isCustomQuantity ? 1 : i.quantity), 0),
    sale.total.toFixed(2),
    sale.amountTendered.toFixed(2),
    sale.changeDue.toFixed(2),
  ]);

  return [headers, ...rows]
    .map((row) => row.map(escapeCsvCell).join(','))
    .join('\n');
}

export function generateTodayVsLastWeekCsv(report: TodayVsLastWeekReport): string {
  const rows: Array<Array<string | number>> = [
    ['Tharushi Pet Mart POS - Today vs Last Week Sales Analysis'],
    ['Today Date', report.todayDateKey, 'Same Day Last Week', report.sameDayLastWeekDateKey],
    [],
    [
      'Metric',
      'Today',
      'Last 7-Day Daily Avg',
      'Same Day Last Week',
      'Last 7 Days Total',
      'Today vs 7-Day Avg (%)',
    ],
    [
      'Total Sales (Rs.)',
      report.today.revenue.toFixed(2),
      report.lastWeekDailyAvg.revenue.toFixed(2),
      report.sameDayLastWeek.revenue.toFixed(2),
      report.lastWeekTotal.revenue.toFixed(2),
      report.revenueVsAvgPct === null ? 'N/A' : `${report.revenueVsAvgPct}%`,
    ],
    [
      'Transactions',
      report.today.transactionCount,
      report.lastWeekDailyAvg.transactionCount,
      report.sameDayLastWeek.transactionCount,
      report.lastWeekTotal.transactionCount,
      report.transactionsVsAvgPct === null ? 'N/A' : `${report.transactionsVsAvgPct}%`,
    ],
    [
      'Average Basket (Rs.)',
      report.today.averageBasket.toFixed(2),
      report.lastWeekDailyAvg.averageBasket.toFixed(2),
      report.sameDayLastWeek.averageBasket.toFixed(2),
      report.lastWeekTotal.averageBasket.toFixed(2),
      report.basketVsAvgPct === null ? 'N/A' : `${report.basketVsAvgPct}%`,
    ],
    [
      'Units Sold',
      report.today.unitsSold,
      report.lastWeekDailyAvg.unitsSold,
      report.sameDayLastWeek.unitsSold,
      report.lastWeekTotal.unitsSold,
      '',
    ],
    [],
    ['Category', 'Today Sales (Rs.)', 'Last 7-Day Avg (Rs.)', 'Change vs Avg (%)'],
    ...report.categoryComparison.map((c) => [
      c.category,
      c.todayRevenue.toFixed(2),
      c.lastWeekDailyAvgRevenue.toFixed(2),
      c.deltaPct === null ? 'N/A' : `${c.deltaPct}%`,
    ]),
  ];

  return rows.map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}

export function createNextInvoiceLabel(existing: InvoiceDraft[]): string {
  let maxNum = 0;
  for (const inv of existing) {
    const match = inv.label.match(/Invoice\s*[#-]\s*(\d+)/i);
    if (match) {
      const n = Number.parseInt(match[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return `Invoice -${maxNum + 1}`;
}

export function createEmptyInvoiceDraft(
  existing: InvoiceDraft[],
  nowIso = new Date().toISOString(),
): InvoiceDraft {
  return {
    id: `inv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    label: createNextInvoiceLabel(existing),
    items: [],
    paymentMethod: 'cash',
    cashTenderedInput: '',
    createdAt: nowIso,
  };
}

export function closeInvoiceTabSafely(
  tabs: InvoiceDraft[],
  activeTabId: string,
  closingTabId: string,
  nowIso = new Date().toISOString(),
): { nextTabs: InvoiceDraft[]; nextActiveId: string } {
  const remaining = tabs.filter((t) => t.id !== closingTabId);
  if (remaining.length === 0) {
    const fresh = createEmptyInvoiceDraft([], nowIso);
    return { nextTabs: [fresh], nextActiveId: fresh.id };
  }
  if (activeTabId === closingTabId) {
    const closingIdx = tabs.findIndex((t) => t.id === closingTabId);
    const fallbackIdx = Math.max(0, Math.min(closingIdx, remaining.length - 1));
    return { nextTabs: remaining, nextActiveId: remaining[fallbackIdx].id };
  }
  return { nextTabs: remaining, nextActiveId: activeTabId };
}

export function resolveUniqueReceiptNumber(
  existingSales: Sale[],
  candidateSale: Sale,
): Sale {
  const candidateNum = candidateSale.receiptNumber?.trim() ?? '';
  const hasCollision =
    !candidateNum ||
    existingSales.some(
      (s) => s.receiptNumber === candidateNum && s.id !== candidateSale.id,
    );

  if (!hasCollision) {
    return candidateSale;
  }

  return {
    ...candidateSale,
    receiptNumber: generateReceiptNumber(existingSales, candidateSale.createdAt),
  };
}

function hasInvoiceEnteredValues(inv: InvoiceDraft): boolean {
  return (
    inv.items.length > 0 ||
    inv.cashTenderedInput.trim() !== '' ||
    inv.paymentMethod !== 'cash'
  );
}

function areInvoicePayloadsEquivalent(a: InvoiceDraft, b: InvoiceDraft): boolean {
  if (a.paymentMethod !== b.paymentMethod) return false;
  if (a.cashTenderedInput !== b.cashTenderedInput) return false;
  if (a.items.length !== b.items.length) return false;
  for (let i = 0; i < a.items.length; i++) {
    const ai = a.items[i];
    const bi = b.items[i];
    if (
      ai.productId !== bi.productId ||
      roundQty(ai.quantity) !== roundQty(bi.quantity) ||
      roundMoney(ai.unitPrice) !== roundMoney(bi.unitPrice)
    ) {
      return false;
    }
  }
  return true;
}

export function mergeOfflineInvoicesWithoutCollision(
  serverInvoices: InvoiceDraft[],
  serverActiveId: string,
  localInvoices: InvoiceDraft[],
  localActiveId: string,
  nowIso = new Date().toISOString(),
): { invoices: InvoiceDraft[]; activeInvoiceId: string } {
  const merged: InvoiceDraft[] =
    serverInvoices.length > 0
      ? serverInvoices.map((inv) => ({ ...inv, items: [...inv.items] }))
      : [createEmptyInvoiceDraft([], nowIso)];

  let resolvedActiveId =
    merged.some((inv) => inv.id === serverActiveId)
      ? serverActiveId
      : merged[0].id;

  for (const localInv of localInvoices) {
    if (!hasInvoiceEnteredValues(localInv)) {
      continue;
    }

    const sameIdIdx = merged.findIndex((inv) => inv.id === localInv.id);

    if (sameIdIdx !== -1) {
      const serverInv = merged[sameIdIdx];
      if (areInvoicePayloadsEquivalent(serverInv, localInv)) {
        if (localInv.id === localActiveId) {
          resolvedActiveId = serverInv.id;
        }
        continue;
      }

      if (!hasInvoiceEnteredValues(serverInv)) {
        merged[sameIdIdx] = {
          ...localInv,
          label: serverInv.label,
        };
        if (localInv.id === localActiveId) {
          resolvedActiveId = localInv.id;
        }
        continue;
      }

      const preservedId = `${localInv.id}-rec-${Math.random().toString(36).slice(2, 6)}`;
      const preservedInv: InvoiceDraft = {
        ...localInv,
        id: preservedId,
        label: createNextInvoiceLabel(merged),
      };
      merged.push(preservedInv);
      if (localInv.id === localActiveId) {
        resolvedActiveId = preservedId;
      }
      continue;
    }

    if (
      merged.length === 1 &&
      !hasInvoiceEnteredValues(merged[0]) &&
      merged[0].label.toLowerCase() === localInv.label.toLowerCase()
    ) {
      merged[0] = { ...localInv };
      if (localInv.id === localActiveId) {
        resolvedActiveId = localInv.id;
      }
      continue;
    }

    const labelExists = merged.some(
      (inv) => inv.label.toLowerCase() === localInv.label.toLowerCase(),
    );
    const nextLabel = labelExists ? createNextInvoiceLabel(merged) : localInv.label;
    const idExists = merged.some((inv) => inv.id === localInv.id);
    const nextId = idExists
      ? `${localInv.id}-rec-${Math.random().toString(36).slice(2, 6)}`
      : localInv.id;

    merged.push({
      ...localInv,
      id: nextId,
      label: nextLabel,
    });
    if (localInv.id === localActiveId) {
      resolvedActiveId = nextId;
    }
  }

  return {
    invoices: merged,
    activeInvoiceId: resolvedActiveId,
  };
}

export function computeSquareCropRect(
  width: number,
  height: number,
): { sx: number; sy: number; size: number } {
  const safeW = Math.max(1, Math.floor(width));
  const safeH = Math.max(1, Math.floor(height));
  const size = Math.min(safeW, safeH);
  const sx = Math.floor((safeW - size) / 2);
  const sy = Math.floor((safeH - size) / 2);
  return { sx, sy, size };
}

export function getStoreCategories(state?: Pick<StoreState, 'categories' | 'products'>): string[] {
  const base =
    Array.isArray(state?.categories) && state.categories.length > 0
      ? state.categories
      : [...PET_CATEGORIES];
  const seen = new Set(base);
  for (const prod of state?.products ?? []) {
    if (prod.category && !seen.has(prod.category)) {
      base.push(prod.category);
      seen.add(prod.category);
    }
  }
  return base;
}

export function getStorePetTypes(state?: Pick<StoreState, 'petTypes' | 'products'>): string[] {
  const base =
    Array.isArray(state?.petTypes) && state.petTypes.length > 0
      ? [...state.petTypes]
      : [...DEFAULT_PET_TYPES];
  const seen = new Set(base);
  for (const prod of state?.products ?? []) {
    if (prod.petType && !seen.has(prod.petType)) {
      base.push(prod.petType);
      seen.add(prod.petType);
    }
  }
  return base;
}
