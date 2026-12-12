import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialStoreState } from '../data/seed.ts';
import {
  appendSystemLog,
  applySaleRecordToState,
  applyStockAdjustmentToState,
  buildCustomUnregisteredCartItem,
  calculateCartTotals,
  closeInvoiceTabSafely,
  computeCustomWeightPrice,
  computeSalesAnalytics,
  computeSquareCropRect,
  computeTodaySalesTotal,
  computeTodayVsLastWeekComparison,
  computeWeightFromTargetPrice,
  createEmptyInvoiceDraft,
  deleteProductFromState,
  deleteSaleFromState,
  filterAndSortSales,
  findNewlyLowStockProducts,
  findProductByBarcodeOrSku,
  formatCompactWeightLabel,
  formatCurrency,
  formatHeaderClock12h,
  formatReceiptFilenameTimestamp,
  formatTaskbarClockTime,
  formatTaskbarDate,
  formatWeightDisplay,
  generateReceiptNumber,
  generateSalesCsv,
  generateTodayVsLastWeekCsv,
  getLowStockProducts,
  getRecentSevenDaysStrip,
  mergeOfflineInvoicesWithoutCollision,
  reopenSaleAsInvoiceState,
  resolveUniqueReceiptNumber,
  roundMoney,
  toLocalDateKey,
  upsertProductInState,
  validateStockForCart,
} from './posLogic.ts';
import {
  buildMasterBackupPayload,
  buildStoreBackupSheets,
  parseMasterBackupPayload,
  parseStoreBackupSheets,
} from './excelBackup.ts';
import { parseThemeCookieString } from './themeCookie.ts';
import type { CartItem, Product, Sale, StockAdjustment, SystemLogEntry } from '../types/pos.ts';

test('formatCurrency uses Sri Lankan Rupees (Rs.) with 2 decimals and zero tax totals', () => {
  assert.equal(formatCurrency(1550), 'Rs. 1,550.00');
  assert.equal(formatCurrency(230.5), 'Rs. 230.50');

  const items: CartItem[] = [
    {
      productId: 'prod-1001',
      barcode: '1001',
      name: 'Cat & Joy - 1 Kg',
      unitPrice: 1550,
      quantity: 2,
      category: 'CAT FOOD',
    },
  ];
  const totals = calculateCartTotals(items);
  assert.equal(totals.subtotal, 3100);
  assert.equal(totals.taxAmount, 0);
  assert.equal(totals.total, 3100);
});

test('seed catalog contains exact 20 SKUs 1001-1020 and lookup matches barcode/SKU', () => {
  const state = createInitialStoreState();
  assert.equal(state.products.length, 20);
  assert.equal(state.taxRate, 0);

  const catJoy = findProductByBarcodeOrSku(state.products, ' 1001 ');
  assert.equal(catJoy?.name, 'Cat & Joy - 1 Kg');
  assert.equal(catJoy?.price, 1550);

  const ganadexil = findProductByBarcodeOrSku(state.products, '1020');
  assert.equal(ganadexil?.name, 'Ganadexil - 10 ml');
  assert.equal(ganadexil?.price, 190);
});

test('custom weight repacking calculates proportional Rs. price for grams and fractional kg', () => {
  const repacked = computeCustomWeightPrice(
    { price: 1000, isCustomQuantity: true, customUnitKg: 1 },
    0.45,
  );
  assert.equal(repacked.unitPricePerKg, 1000);
  assert.equal(repacked.lineTotal, 450);

  const catJoyHalf = computeCustomWeightPrice(
    { price: 1550, isCustomQuantity: true, customUnitKg: 1 },
    0.5,
  );
  assert.equal(catJoyHalf.lineTotal, 775);

  assert.equal(formatWeightDisplay(0.45), '450g (0.45 kg)');
  assert.equal(formatWeightDisplay(1.5), '1.5 kg');
});

test('validateStockForCart prevents overselling beyond stock while allowing unregistered custom items', () => {
  const state = createInitialStoreState();
  const outProduct: Product = {
    ...state.products[0],
    id: 'prod-out',
    stock: 0,
  };
  const result = validateStockForCart(
    [
      {
        productId: 'prod-out',
        barcode: '9999',
        name: outProduct.name,
        unitPrice: outProduct.price,
        quantity: 1,
        category: outProduct.category,
      },
    ],
    [outProduct],
  );
  assert.equal(result.valid, false);
  assert.equal(result.errors.length, 1);

  const customOnlyPrice = buildCustomUnregisteredCartItem({ price: 450 });
  assert.ok(customOnlyPrice);
  assert.equal(customOnlyPrice.unitPrice, 450);
  assert.equal(customOnlyPrice.quantity, 1);
  assert.equal(validateStockForCart([customOnlyPrice], []).valid, true);

  const customWeightOnly = buildCustomUnregisteredCartItem({
    weight: 500,
    weightUnit: 'g',
  });
  assert.ok(customWeightOnly);
  assert.equal(customWeightOnly.isCustomQuantity, true);
  assert.equal(customWeightOnly.quantity, 0.5);
  assert.equal(customWeightOnly.unitPrice, 0);

  const customWeightAndPrice = buildCustomUnregisteredCartItem({
    name: 'Loose Biscuit',
    price: 300,
    weight: 250,
    weightUnit: 'g',
  });
  assert.ok(customWeightAndPrice);
  assert.equal(customWeightAndPrice.name, 'Loose Biscuit');
  assert.equal(roundMoney(customWeightAndPrice.unitPrice * customWeightAndPrice.quantity), 300);

  assert.equal(buildCustomUnregisteredCartItem({ name: 'Empty' }), null);
});

test('applySaleRecordToState, reopenSaleAsInvoiceState, and deleteSaleFromState manage stock safely', () => {
  const state = createInitialStoreState();
  const targetProd = state.products.find((p) => p.id === 'prod-1001')!;
  const startingStock = targetProd.stock;

  const sale: Sale = {
    id: 'sale-test-99',
    receiptNumber: generateReceiptNumber(state.sales, new Date().toISOString()),
    createdAt: new Date().toISOString(),
    cashierName: 'Tharushi',
    items: [
      {
        productId: targetProd.id,
        barcode: targetProd.barcode,
        name: targetProd.name,
        category: targetProd.category,
        quantity: 0.45,
        unitPrice: targetProd.price,
        lineTotal: 697.5,
        isCustomQuantity: true,
        customUnitKg: 1,
      },
    ],
    subtotal: 697.5,
    taxRate: 0,
    taxAmount: 0,
    total: 697.5,
    paymentMethod: 'cash',
    amountTendered: 1000,
    changeDue: 302.5,
  };

  const afterSale = applySaleRecordToState(state, sale);
  assert.equal(
    afterSale.products.find((p) => p.id === targetProd.id)?.stock,
    startingStock - 0.45,
  );

  const reopened = reopenSaleAsInvoiceState(afterSale, sale.id);
  assert.ok(reopened.reopenedInvoice);
  assert.equal(reopened.reopenedInvoice.items.length, 1);
  assert.equal(
    reopened.state.products.find((p) => p.id === targetProd.id)?.stock,
    startingStock,
  );
  assert.equal(
    reopened.state.sales.some((s) => s.id === sale.id),
    false,
  );

  const afterSecondSale = applySaleRecordToState(reopened.state, {
    ...sale,
    id: 'sale-test-100',
  });
  const afterDelete = deleteSaleFromState(afterSecondSale, 'sale-test-100', true);
  assert.equal(
    afterDelete.sales.some((s) => s.id === 'sale-test-100'),
    false,
  );
  assert.equal(
    afterDelete.products.find((p) => p.id === targetProd.id)?.stock,
    startingStock,
  );
});

test('inventory CRUD and low stock notifications trigger when stock falls at or below minimum', () => {
  const state = createInitialStoreState();
  const newProd: Product = {
    id: 'prod-new',
    sku: '1099',
    barcode: '1099',
    name: 'Test Item',
    category: 'PET CARE',
    petType: 'All Pets',
    price: 500,
    stock: 2,
    reorderLevel: 3,
    unit: 'each',
    updatedAt: new Date().toISOString(),
  };

  const added = upsertProductInState(state, newProd);
  assert.ok(getLowStockProducts(added.products).some((p) => p.id === 'prod-new'));

  const adj: StockAdjustment = {
    id: 'adj-1',
    productId: 'prod-new',
    productName: newProd.name,
    delta: 5,
    previousStock: 2,
    newStock: 7,
    reason: 'Restock',
    createdAt: new Date().toISOString(),
  };
  const adjusted = applyStockAdjustmentToState(added, adj);
  assert.equal(adjusted.products.find((p) => p.id === 'prod-new')?.stock, 7);

  const dropped = applyStockAdjustmentToState(adjusted, {
    id: 'adj-2',
    productId: 'prod-new',
    productName: newProd.name,
    delta: -5,
    previousStock: 7,
    newStock: 2,
    reason: 'Damaged',
    createdAt: new Date().toISOString(),
  });
  const alerts = findNewlyLowStockProducts(adjusted.products, dropped.products);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].id, 'prod-new');

  const deleted = deleteProductFromState(adjusted, 'prod-new');
  assert.equal(deleted.products.find((p) => p.id === 'prod-new'), undefined);
});

test('computeSalesAnalytics, computeTodaySalesTotal, computeTodayVsLastWeekComparison, and CSV exports compute sales-only output', () => {
  const state = createInitialStoreState();
  const nowIso = new Date().toISOString();

  const todaySum = computeTodaySalesTotal(state.sales, nowIso);
  assert.equal(todaySum, 4372);

  const summary = computeSalesAnalytics(state.sales, 'all', nowIso);
  assert.equal(summary.transactionCount, state.sales.length);
  assert.ok(summary.totalRevenue > 5000);

  const comparison = computeTodayVsLastWeekComparison(state.sales, nowIso);
  assert.ok(comparison.today.revenue > 0);
  assert.ok(comparison.lastWeekTotal.revenue > 0);
  assert.equal(comparison.categoryComparison.length, 7);

  const csv = generateSalesCsv(state.sales);
  assert.ok(csv.includes('Total (Rs.)'));

  const compCsv = generateTodayVsLastWeekCsv(comparison);
  assert.ok(compCsv.includes('Tharushi Pet Mart POS'));
});

test('multi-invoice tab helpers use Invoice -1 naming, default to cash, and safely close tabs', () => {
  const inv1 = createEmptyInvoiceDraft([], '2026-12-10T14:00:00.000Z');
  assert.equal(inv1.label, 'Invoice -1');
  assert.equal(inv1.paymentMethod, 'cash');

  const inv2 = createEmptyInvoiceDraft([inv1], '2026-12-10T14:01:00.000Z');
  assert.equal(inv2.label, 'Invoice -2');

  const afterClose = closeInvoiceTabSafely([inv1, inv2], inv1.id, inv1.id);
  assert.equal(afterClose.nextTabs.length, 1);
  assert.equal(afterClose.nextActiveId, inv2.id);
});

test('7-day invoice date strip and advanced filtering/sorting work accurately', () => {
  const ref = new Date(2026, 11, 14, 15, 0, 0);
  const strip = getRecentSevenDaysStrip(ref);
  assert.equal(strip.length, 7);
  assert.deepEqual(
    strip.map((c) => c.label),
    ['8', '9', '10', '11', '12', 'Yesterday', 'Today'],
  );

  const state = createInitialStoreState();
  const todayKey = toLocalDateKey(new Date());
  const todaySales = filterAndSortSales(state.sales, {
    dateKey: todayKey,
    sortBy: 'price-desc',
  });
  assert.equal(todaySales.length, 2);
  assert.ok(todaySales[0].total >= todaySales[1].total);

  const onlineOnly = filterAndSortSales(state.sales, {
    dateKey: 'ALL',
    paymentMethod: 'online',
  });
  assert.equal(onlineOnly.length, 1);
});

test('appendSystemLog keeps last 100 system changes ordered newest-first', () => {
  let logs: SystemLogEntry[] = [];
  for (let i = 1; i <= 105; i++) {
    logs = appendSystemLog(logs, {
      action: 'EDIT',
      details: `Change #${i}`,
      actor: 'Tharushi',
    });
  }
  assert.equal(logs.length, 100);
  assert.equal(logs[0].details, 'Change #105');
  assert.equal(logs[99].details, 'Change #6');
});

test('resolveUniqueReceiptNumber prevents duplicate receipt numbers on reconnect', () => {
  const state = createInitialStoreState();
  const baseSale = state.sales[0];
  const collidingSale: Sale = {
    ...baseSale,
    id: 'sale-reconnect-1',
    receiptNumber: baseSale.receiptNumber,
  };

  const resolved = resolveUniqueReceiptNumber(state.sales, collidingSale);
  assert.notEqual(resolved.receiptNumber, baseSale.receiptNumber);
  assert.equal(
    state.sales.some((s) => s.receiptNumber === resolved.receiptNumber),
    false,
  );
});

test('mergeOfflineInvoicesWithoutCollision preserves unsynced drafts without colliding invoice labels', () => {
  const serverInv1 = createEmptyInvoiceDraft([], '2026-12-10T14:00:00.000Z');
  serverInv1.items = [
    {
      productId: 'prod-1001',
      barcode: '1001',
      name: 'Cat & Joy - 1 Kg',
      unitPrice: 1550,
      quantity: 1,
      category: 'CAT FOOD',
    },
  ];
  const serverInv2 = createEmptyInvoiceDraft([serverInv1], '2026-12-10T14:01:00.000Z');
  serverInv2.items = [
    {
      productId: 'prod-1002',
      barcode: '1002',
      name: 'Bonnie - 1 Kg',
      unitPrice: 1450,
      quantity: 1,
      category: 'PET FOOD',
    },
  ];

  const offlineInv1 = {
    ...serverInv1,
    cashTenderedInput: '3000',
    items: [
      {
        productId: 'prod-1009',
        barcode: '1009',
        name: 'Red Dog - 200 ml',
        unitPrice: 1500,
        quantity: 2,
        category: 'PET CARE' as const,
      },
    ],
  };
  const offlineInv2 = {
    ...createEmptyInvoiceDraft([offlineInv1], '2026-12-10T14:02:00.000Z'),
    label: 'Invoice -2',
    items: [
      {
        productId: 'prod-1018',
        barcode: '1018',
        name: 'Vermsil - 100 ml',
        unitPrice: 230,
        quantity: 1,
        category: 'VETERINARY PRODUCT' as const,
      },
    ],
  };

  const merged = mergeOfflineInvoicesWithoutCollision(
    [serverInv1, serverInv2],
    serverInv1.id,
    [offlineInv1, offlineInv2],
    offlineInv2.id,
  );

  assert.equal(merged.invoices.length, 4);
  const labels = merged.invoices.map((i) => i.label);
  assert.equal(new Set(labels).size, 4);
  assert.deepEqual(labels, ['Invoice -1', 'Invoice -2', 'Invoice -3', 'Invoice -4']);
  assert.equal(merged.activeInvoiceId, offlineInv2.id);
});

test('computeSquareCropRect center-crops landscape, portrait, and square images to 1:1', () => {
  assert.deepEqual(computeSquareCropRect(1200, 800), {
    sx: 200,
    sy: 0,
    size: 800,
  });
  assert.deepEqual(computeSquareCropRect(600, 1000), {
    sx: 0,
    sy: 200,
    size: 600,
  });
  assert.deepEqual(computeSquareCropRect(500, 500), {
    sx: 0,
    sy: 0,
    size: 500,
  });
});

test('parseThemeCookieString reads saved tpmart_theme dark/light cookie reliably', () => {
  assert.equal(parseThemeCookieString(''), 'light');
  assert.equal(parseThemeCookieString('other=1; tpmart_theme=dark'), 'dark');
  assert.equal(parseThemeCookieString('tpmart_theme=LIGHT; other=2'), 'light');
  assert.equal(parseThemeCookieString('foo=bar; tpmart_theme=unknown'), 'light');
});

test('formatCompactWeightLabel shows grams up to 999g and kg otherwise', () => {
  assert.equal(formatCompactWeightLabel(0.129), '129g');
  assert.equal(formatCompactWeightLabel(0.999), '999g');
  assert.equal(formatCompactWeightLabel(1), '1 kg');
  assert.equal(formatCompactWeightLabel(1.5), '1.5 kg');
});

test('computeWeightFromTargetPrice computes exact rupee total and weight for price-based buying', () => {
  const result = computeWeightFromTargetPrice(
    { price: 1550, isCustomQuantity: true, customUnitKg: 1 },
    200,
  );
  assert.equal(result.grams, 129);
  assert.equal(result.lineTotal, 200);
  assert.equal(roundMoney(result.unitPricePerKg * result.quantityKg), 200);

  const zero = computeWeightFromTargetPrice(
    { price: 1550, isCustomQuantity: true, customUnitKg: 1 },
    0,
  );
  assert.equal(zero.quantityKg, 0);
  assert.equal(zero.lineTotal, 0);
});

test('Windows taskbar clock, header clock, and receipt timestamp format consistently', () => {
  const noon = new Date(2026, 11, 11, 12, 0, 5);
  const morning = new Date(2026, 11, 11, 9, 5, 42);
  assert.equal(formatHeaderClock12h(noon), '12.00.05pm');
  assert.equal(formatHeaderClock12h(morning), '9.05.42am');
  assert.equal(formatTaskbarClockTime(noon), '12:00:05 PM');
  assert.equal(formatTaskbarClockTime(morning), '9:05:42 AM');
  assert.equal(formatTaskbarDate(morning), '12/11/2026');
  assert.equal(formatReceiptFilenameTimestamp(morning), '2026-12-11_09-05-42');
});

test('Excel backup buildStoreBackupSheets and parseStoreBackupSheets preserve all data including >24KB chunked images', () => {
  const state = createInitialStoreState();
  const largeDataUrl = `data:image/jpeg;base64,${'A'.repeat(52000)}`;
  state.products[0] = {
    ...state.products[0],
    imageUrl: largeDataUrl,
  };
  state.stockAdjustments.push({
    id: 'adj-backup-1',
    productId: state.products[0].id,
    productName: state.products[0].name,
    delta: 5,
    previousStock: 25,
    newStock: 30,
    reason: 'Backup verify',
    createdAt: '2026-12-11T05:00:00.000Z',
  });
  state.invoices[0].items.push({
    productId: state.products[1].id,
    barcode: state.products[1].barcode,
    name: state.products[1].name,
    unitPrice: state.products[1].price,
    quantity: 0.5,
    category: state.products[1].category,
    isCustomQuantity: true,
    customUnitKg: 1,
  });

  const sheets = buildStoreBackupSheets(state, '2026-12-11T05:05:00.000Z');
  assert.ok(sheets.ProductImages.length >= 3);
  assert.equal(sheets.Products[0].imageUrl, '__CHUNKED__');

  const restored = parseStoreBackupSheets(sheets);
  assert.equal(restored.products.length, state.products.length);
  assert.equal(restored.products[0].imageUrl, largeDataUrl);
  assert.equal(restored.sales.length, state.sales.length);
  assert.equal(restored.stockAdjustments.length, 1);
  assert.equal(restored.invoices[0].items.length, 1);
  assert.equal(restored.invoices[0].items[0].productId, state.products[1].id);
});

test('Master backup buildMasterBackupPayload and parseMasterBackupPayload preserve embedded photos, theme, and store data', () => {
  const state = createInitialStoreState();
  const sampleDataUrl = `data:image/png;base64,${'B'.repeat(4000)}`;
  state.products[0] = {
    ...state.products[0],
    imageUrl: sampleDataUrl,
  };

  const payload = buildMasterBackupPayload(state, {
    exportedAt: '2026-12-11T06:20:00.000Z',
    theme: 'dark',
    embeddedPhotos: { [state.products[0].id]: sampleDataUrl },
    storeLogoDataUrl: sampleDataUrl,
  });

  assert.equal(payload.format, 'tpmart-pos-master-backup');
  assert.equal(payload.theme, 'dark');
  assert.equal(payload.embeddedPhotos[state.products[0].id], sampleDataUrl);

  const parsed = parseMasterBackupPayload(JSON.stringify(payload));
  assert.equal(parsed.theme, 'dark');
  assert.equal(parsed.state.products.length, state.products.length);
  assert.equal(parsed.state.products[0].imageUrl, sampleDataUrl);
  assert.equal(parsed.state.sales.length, state.sales.length);
});
