import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  PackageCheck,
  PackageX,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { Product, StockAdjustment } from '../types/pos';
import { formatCurrency, getLowStockProducts, roundQty } from '../utils/posLogic';

interface StockManagementViewProps {
  products: Product[];
  stockAdjustments: StockAdjustment[];
  onSaveProduct: (product: Product) => void;
  onAdjustStock: (input: {
    productId: string;
    delta: number;
    reason: string;
  }) => void;
}

type StockAdjustMode = 'set' | 'add' | 'remove';

export function StockManagementView({
  products,
  stockAdjustments,
  onSaveProduct,
  onAdjustStock,
}: StockManagementViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'low' | 'out'>('all');
  const [minDrafts, setMinDrafts] = useState<Record<string, string>>({});
  const [savedMinId, setSavedMinId] = useState<string | null>(null);

  const [adjustingProduct, setAdjustingProduct] = useState<Product | null>(null);
  const [adjustMode, setAdjustMode] = useState<StockAdjustMode>('set');
  const [adjustAmount, setAdjustAmount] = useState('0');
  const [adjustReason, setAdjustReason] = useState('Manual stock set');

  useEffect(() => {
    if (!adjustingProduct) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setAdjustingProduct(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [adjustingProduct]);

  const lowOrOutProducts = getLowStockProducts(products);
  const outCount = products.filter((p) => roundQty(p.stock) <= 0).length;
  const lowWarningCount = products.filter(
    (p) => roundQty(p.stock) > 0 && roundQty(p.stock) <= roundQty(p.reorderLevel),
  ).length;
  const healthyCount = products.length - outCount - lowWarningCount;

  const filtered = products.filter((p) => {
    const matchesStatus =
      statusFilter === 'all' ||
      (statusFilter === 'low' && roundQty(p.stock) <= roundQty(p.reorderLevel)) ||
      (statusFilter === 'out' && roundQty(p.stock) <= 0);

    const q = search.trim().toLowerCase();
    const matchesQuery =
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.sku.toLowerCase().includes(q) ||
      p.barcode.toLowerCase().includes(q);

    return matchesStatus && matchesQuery;
  });

  const handleSaveMinLevel = (product: Product) => {
    const raw = minDrafts[product.id];
    const parsed = raw !== undefined ? Number.parseFloat(raw) : product.reorderLevel;
    if (!Number.isFinite(parsed) || parsed < 0) return;

    const cleanLevel = product.isCustomQuantity
      ? roundQty(parsed)
      : Math.floor(parsed);

    onSaveProduct({
      ...product,
      reorderLevel: cleanLevel,
      updatedAt: new Date().toISOString(),
    });
    setMinDrafts((prev) => {
      const next = { ...prev };
      delete next[product.id];
      return next;
    });
    setSavedMinId(product.id);
    setTimeout(() => {
      setSavedMinId((curr) => (curr === product.id ? null : curr));
    }, 1400);
  };

  const openAdjustModal = (product: Product, mode: StockAdjustMode) => {
    setAdjustingProduct(product);
    setAdjustMode(mode);
    if (mode === 'set') {
      setAdjustAmount(String(roundQty(product.stock)));
      setAdjustReason('Manual stock set');
    } else if (mode === 'add') {
      setAdjustAmount(product.isCustomQuantity ? '1' : '5');
      setAdjustReason('Restock');
    } else {
      setAdjustAmount(product.isCustomQuantity ? '1' : '5');
      setAdjustReason('Removed');
    }
  };

  const switchAdjustMode = (mode: StockAdjustMode) => {
    if (!adjustingProduct) return;
    setAdjustMode(mode);
    if (mode === 'set') {
      setAdjustAmount(String(roundQty(adjustingProduct.stock)));
      setAdjustReason('Manual stock set');
    } else if (mode === 'add') {
      setAdjustAmount(adjustingProduct.isCustomQuantity ? '1' : '5');
      setAdjustReason('Restock');
    } else {
      setAdjustAmount(adjustingProduct.isCustomQuantity ? '1' : '5');
      setAdjustReason('Removed');
    }
  };

  const handleAdjustSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustingProduct) return;
    const raw = Number.parseFloat(adjustAmount);
    if (!Number.isFinite(raw)) return;

    if (adjustMode === 'set') {
      if (raw < 0) return;
      const targetStock = adjustingProduct.isCustomQuantity
        ? roundQty(raw)
        : Math.floor(raw);
      const currentStock = roundQty(adjustingProduct.stock);
      const delta = roundQty(targetStock - currentStock);
      if (delta === 0) {
        setAdjustingProduct(null);
        return;
      }
      onAdjustStock({
        productId: adjustingProduct.id,
        delta,
        reason: adjustReason.trim() || 'Manual stock set',
      });
      setAdjustingProduct(null);
      return;
    }

    if (raw <= 0) return;
    const cleanAmt = adjustingProduct.isCustomQuantity
      ? roundQty(raw)
      : Math.floor(raw);
    if (cleanAmt <= 0) return;

    onAdjustStock({
      productId: adjustingProduct.id,
      delta: adjustMode === 'add' ? cleanAmt : -cleanAmt,
      reason: adjustReason.trim() || (adjustMode === 'add' ? 'Added' : 'Removed'),
    });
    setAdjustingProduct(null);
  };

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-extrabold text-black">Stock Management</h1>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-bold text-slate-600">SKUs</p>
          <p className="mt-1 text-2xl font-extrabold font-mono text-black tabular-nums">
            {products.length}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-slate-600">Healthy</p>
            <PackageCheck className="w-4 h-4 text-blue-600" />
          </div>
          <p className="mt-1 text-2xl font-extrabold font-mono text-black tabular-nums">
            {healthyCount}
          </p>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-amber-800">Low Warning</p>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          <p className="mt-1 text-2xl font-extrabold font-mono text-amber-800 tabular-nums">
            {lowWarningCount}
          </p>
        </div>
        <div className="rounded-2xl border border-red-200 bg-red-50/40 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-red-700">Sold Out</p>
            <PackageX className="w-4 h-4 text-red-600" />
          </div>
          <p className="mt-1 text-2xl font-extrabold font-mono text-red-600 tabular-nums">
            {outCount}
          </p>
        </div>
      </div>

      {/* Low Stock Banner */}
      {lowOrOutProducts.length > 0 && (
        <section
          aria-label="Low stock items"
          className="rounded-2xl border border-amber-300 bg-amber-50 p-4 space-y-2.5 shadow-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              <h2 className="text-sm font-bold text-amber-900">
                Low / Out ({lowOrOutProducts.length})
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setStatusFilter('low')}
              className="text-xs font-bold text-blue-700 hover:text-blue-800"
            >
              Filter
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {lowOrOutProducts.map((p) => {
              const isOut = roundQty(p.stock) <= 0;
              return (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-white px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-black truncate">
                      {p.name}
                    </p>
                    <p
                      className={`text-[11px] font-mono font-semibold tabular-nums ${
                        isOut ? 'text-red-600' : 'text-amber-700'
                      }`}
                    >
                      {roundQty(p.stock)} / min {p.reorderLevel} {p.unit}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openAdjustModal(p, 'add')}
                    className="rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-extrabold text-white hover:bg-blue-700 shrink-0"
                  >
                    + Stock
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Search & Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search item or code"
            aria-label="Search stock items"
            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-black placeholder:text-slate-400 focus:border-blue-600 focus:outline-none shadow-xs"
          />
        </div>

        <div
          className="flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl shadow-xs"
          role="tablist"
          aria-label="Stock filter"
        >
          {(
            [
              { id: 'all', label: `All (${products.length})` },
              { id: 'low', label: `Low (${lowOrOutProducts.length})` },
              { id: 'out', label: `Out (${outCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={statusFilter === tab.id}
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === tab.id
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-700 hover:text-black hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Stock Table */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-800">
                <th className="py-3 px-4">Item</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4 text-right">Stock</th>
                <th className="py-3 px-4">Min Alert</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Stock Edit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 px-4 text-center text-xs text-slate-500">
                    No matching items
                  </td>
                </tr>
              ) : (
                filtered.map((p) => {
                  const isOut = roundQty(p.stock) <= 0;
                  const isLow =
                    !isOut && roundQty(p.stock) <= roundQty(p.reorderLevel);
                  const draftVal =
                    minDrafts[p.id] !== undefined
                      ? minDrafts[p.id]
                      : String(p.reorderLevel);
                  const hasMinEdit =
                    minDrafts[p.id] !== undefined &&
                    Number.parseFloat(minDrafts[p.id]) !== p.reorderLevel;

                  return (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-black">{p.name}</div>
                        <div className="text-[11px] font-mono text-slate-600">
                          {p.barcode} · {formatCurrency(p.price)}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        {p.isCustomQuantity ? `kg (${p.customUnitKg ?? 1}kg)` : p.unit}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-black whitespace-nowrap">
                        {roundQty(p.stock)} {p.unit}
                      </td>
                      <td className="py-3 px-4">
                        <div className="inline-flex items-center gap-1.5">
                          <input
                            type="number"
                            min="0"
                            step={p.isCustomQuantity ? '0.01' : '1'}
                            value={draftVal}
                            aria-label={`Minimum stock for ${p.name}`}
                            onChange={(e) =>
                              setMinDrafts((prev) => ({
                                ...prev,
                                [p.id]: e.target.value,
                              }))
                            }
                            className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs text-black focus:border-blue-600 focus:outline-none"
                          />
                          {hasMinEdit && (
                            <button
                              type="button"
                              onClick={() => handleSaveMinLevel(p)}
                              aria-label={`Save minimum for ${p.name}`}
                              className="rounded-lg bg-blue-600 px-2 py-1 text-xs font-extrabold text-white hover:bg-blue-700"
                            >
                              Save
                            </button>
                          )}
                          {savedMinId === p.id && (
                            <Check className="w-3.5 h-3.5 text-blue-600" />
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs font-bold">
                        {isOut ? (
                          <span className="text-red-600">Out</span>
                        ) : isLow ? (
                          <span className="text-amber-700">Low</span>
                        ) : (
                          <span className="text-black">OK</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => openAdjustModal(p, 'set')}
                          aria-label={`Edit stock for ${p.name}`}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-blue-700 transition-colors"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          Edit
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Log */}
      {stockAdjustments.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
          <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5">
            <h2 className="text-sm font-bold text-black">Movement Log</h2>
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {stockAdjustments.slice(0, 12).map((adj) => (
              <div
                key={adj.id}
                className="flex items-center justify-between gap-4 px-4 py-2.5"
              >
                <div>
                  <span className="font-semibold text-black">
                    {adj.productName}
                  </span>{' '}
                  <span className="text-slate-600">· {adj.reason}</span>
                </div>
                <div className="font-mono tabular-nums shrink-0">
                  <span className={adj.delta >= 0 ? 'font-bold text-black' : 'font-bold text-red-600'}>
                    {adj.delta >= 0 ? `+${roundQty(adj.delta)}` : roundQty(adj.delta)}
                  </span>{' '}
                  <span className="text-slate-600">
                    ({roundQty(adj.previousStock)} → {roundQty(adj.newStock)})
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modal: Set Stock / + Add / - Remove */}
      {adjustingProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="stock-mgmt-modal-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white text-black shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 bg-slate-50">
              <h2 id="stock-mgmt-modal-title" className="text-base font-bold text-black truncate">
                {adjustingProduct.name}
              </h2>
              <button
                type="button"
                onClick={() => setAdjustingProduct(null)}
                aria-label="Close stock modal"
                className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 hover:text-black"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAdjustSubmit} className="p-5 space-y-4">
              <p className="text-xs font-mono text-slate-700 tabular-nums">
                Current Stock: {roundQty(adjustingProduct.stock)} {adjustingProduct.unit} · Min:{' '}
                {adjustingProduct.reorderLevel}
              </p>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => switchAdjustMode('set')}
                  className={`rounded-xl py-2 text-xs font-extrabold transition-colors ${
                    adjustMode === 'set'
                      ? 'bg-blue-600 text-white'
                      : 'border border-slate-300 bg-slate-50 text-black'
                  }`}
                >
                  Set Stock
                </button>
                <button
                  type="button"
                  onClick={() => switchAdjustMode('add')}
                  className={`rounded-xl py-2 text-xs font-extrabold transition-colors ${
                    adjustMode === 'add'
                      ? 'bg-blue-600 text-white'
                      : 'border border-slate-300 bg-slate-50 text-black'
                  }`}
                >
                  + Add
                </button>
                <button
                  type="button"
                  onClick={() => switchAdjustMode('remove')}
                  className={`rounded-xl py-2 text-xs font-extrabold transition-colors ${
                    adjustMode === 'remove'
                      ? 'bg-red-600 text-white'
                      : 'border border-slate-300 bg-slate-50 text-black'
                  }`}
                >
                  &minus; Remove
                </button>
              </div>

              <div>
                <label
                  htmlFor="stock-mgmt-amount"
                  className="block text-xs font-bold text-slate-800 mb-1"
                >
                  {adjustMode === 'set'
                    ? `New Stock Value (${adjustingProduct.unit})`
                    : `Qty (${adjustingProduct.unit})`}
                </label>
                <input
                  id="stock-mgmt-amount"
                  type="number"
                  autoFocus
                  min={
                    adjustMode === 'set'
                      ? '0'
                      : adjustingProduct.isCustomQuantity
                        ? '0.01'
                        : '1'
                  }
                  step={adjustingProduct.isCustomQuantity ? '0.01' : '1'}
                  required
                  value={adjustAmount}
                  onChange={(e) => setAdjustAmount(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-black focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="stock-mgmt-reason"
                  className="block text-xs font-bold text-slate-800 mb-1"
                >
                  Reason
                </label>
                <input
                  id="stock-mgmt-reason"
                  type="text"
                  required
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-black focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setAdjustingProduct(null)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-black hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={`rounded-xl px-4 py-2 text-sm font-extrabold ${
                    adjustMode === 'remove'
                      ? 'bg-red-600 text-white hover:bg-red-700'
                      : 'bg-blue-600 text-white hover:bg-blue-700'
                  }`}
                >
                  {adjustMode === 'set'
                    ? 'Save Stock'
                    : adjustMode === 'add'
                      ? 'Add Stock'
                      : 'Remove Stock'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
