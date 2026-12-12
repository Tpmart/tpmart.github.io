import { useEffect, useState } from 'react';
import {
  Calendar,
  Download,
  Filter,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { PaymentMethod, Product, Sale } from '../types/pos';
import {
  filterAndSortSales,
  formatCurrency,
  formatWeightDisplay,
  getRecentSevenDaysStrip,
  toLocalDateKey,
  type InvoiceSortOption,
  type InvoiceTimeOfDayFilter,
} from '../utils/posLogic';
import { downloadReceiptPdf } from '../utils/receiptExport';

interface InvoicesViewProps {
  sales: Sale[];
  products?: Product[];
  storeName: string;
  storeAddress: string;
  storePhone: string;
  onRetakeSale: (saleId: string) => void;
  onDeleteSale: (saleId: string) => void;
}

export function InvoicesView({
  sales,
  products = [],
  storeName,
  storeAddress,
  storePhone,
  onRetakeSale,
  onDeleteSale,
}: InvoicesViewProps) {
  const [selectedDateKey, setSelectedDateKey] = useState<string>(() =>
    toLocalDateKey(new Date()),
  );
  const [query, setQuery] = useState('');
  const [productQuery, setProductQuery] = useState('');
  const [cashierFilter, setCashierFilter] = useState('all');
  const [paymentFilter, setPaymentFilter] = useState<'all' | PaymentMethod>('all');
  const [timeOfDay, setTimeOfDay] = useState<InvoiceTimeOfDayFilter>('all');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [sortBy, setSortBy] = useState<InvoiceSortOption>('newest');
  const [showFilters, setShowFilters] = useState(true);
  const [confirmDeleteSale, setConfirmDeleteSale] = useState<Sale | null>(null);

  useEffect(() => {
    if (!confirmDeleteSale) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setConfirmDeleteSale(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmDeleteSale]);

  const recentDays = getRecentSevenDaysStrip();
  const todayKey = toLocalDateKey(new Date());

  const cashierOptions = Array.from(
    new Set([
      'Tharushi',
      'Nimali',
      ...sales.map((s) => s.cashierName).filter(Boolean),
    ]),
  );

  const productSuggestions = Array.from(
    new Set([
      ...products.map((p) => p.name),
      ...sales.flatMap((s) => s.items.map((i) => i.name)),
    ]),
  ).sort();

  const parsedMin =
    minPrice.trim() !== '' && Number.isFinite(Number(minPrice))
      ? Number(minPrice)
      : null;
  const parsedMax =
    maxPrice.trim() !== '' && Number.isFinite(Number(maxPrice))
      ? Number(maxPrice)
      : null;

  const filtered = filterAndSortSales(sales, {
    dateKey: selectedDateKey,
    query,
    productQuery,
    cashier: cashierFilter,
    paymentMethod: paymentFilter,
    timeOfDay,
    minPrice: parsedMin,
    maxPrice: parsedMax,
    sortBy,
  });

  const totalSalesSum = filtered.reduce((sum, s) => sum + s.total, 0);

  const hasExtraFilters =
    query.trim() !== '' ||
    productQuery.trim() !== '' ||
    cashierFilter !== 'all' ||
    paymentFilter !== 'all' ||
    timeOfDay !== 'all' ||
    minPrice.trim() !== '' ||
    maxPrice.trim() !== '' ||
    sortBy !== 'newest';

  const resetFilters = () => {
    setQuery('');
    setProductQuery('');
    setCashierFilter('all');
    setPaymentFilter('all');
    setTimeOfDay('all');
    setMinPrice('');
    setMaxPrice('');
    setSortBy('newest');
  };

  return (
    <div className="space-y-4">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-lg font-extrabold text-black">Invoices</h1>
          <span className="font-mono text-sm font-bold text-black tabular-nums">
            {filtered.length} · {formatCurrency(totalSalesSum)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search invoice #, item, cashier"
              aria-label="Search invoices"
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-black placeholder:text-slate-400 focus:border-blue-600 focus:outline-none shadow-xs"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            aria-expanded={showFilters}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-colors shadow-xs whitespace-nowrap ${
              showFilters
                ? 'border-blue-600 bg-blue-50 text-blue-700'
                : 'border-slate-200 bg-white text-black hover:bg-slate-50'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            Filters
          </button>
        </div>
      </div>

      {/* 7-Day Date Strip + Calendar Picker */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-xs flex flex-wrap items-center justify-between gap-2.5">
        <div
          className="flex items-center gap-1.5 overflow-x-auto flex-nowrap py-0.5"
          role="tablist"
          aria-label="Recent 7 days invoices"
        >
          {recentDays.map((chip, idx) => {
            const isSelected = selectedDateKey === chip.dateKey;
            const dayCount = sales.filter(
              (s) => toLocalDateKey(s.createdAt) === chip.dateKey,
            ).length;
            return (
              <div key={chip.dateKey} className="inline-flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  title={chip.fullLabel}
                  onClick={() => setSelectedDateKey(chip.dateKey)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-extrabold transition-colors whitespace-nowrap ${
                    isSelected
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'border border-slate-200 bg-slate-50 text-black hover:border-blue-500'
                  }`}
                >
                  <span>{chip.label}</span>
                  {dayCount > 0 && (
                    <span
                      className={`font-mono text-[10px] tabular-nums ${
                        isSelected ? 'text-blue-100' : 'text-slate-500'
                      }`}
                    >
                      ({dayCount})
                    </span>
                  )}
                </button>
                {idx < recentDays.length - 1 && (
                  <span className="text-slate-300 font-bold select-none">-</span>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-black">
            <Calendar className="w-3.5 h-3.5 text-blue-600 shrink-0" />
            <input
              type="date"
              aria-label="Select specific date"
              value={selectedDateKey === 'ALL' ? '' : selectedDateKey}
              onChange={(e) => {
                if (e.target.value) {
                  setSelectedDateKey(e.target.value);
                } else {
                  setSelectedDateKey(todayKey);
                }
              }}
              className="bg-transparent font-mono text-xs text-black focus:outline-none"
            />
          </label>

          <button
            type="button"
            onClick={() => setSelectedDateKey('ALL')}
            className={`rounded-xl px-3 py-1.5 text-xs font-extrabold transition-colors whitespace-nowrap ${
              selectedDateKey === 'ALL'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'border border-slate-200 bg-white text-black hover:bg-slate-100'
            }`}
          >
            All Dates
          </button>
        </div>
      </div>

      {/* Advanced Filters & Sorting */}
      {showFilters && (
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5 items-end">
          <div>
            <label
              htmlFor="inv-product-filter"
              className="block text-[11px] font-bold text-slate-600 mb-1"
            >
              Product
            </label>
            <input
              id="inv-product-filter"
              type="text"
              list="invoice-product-suggestions"
              value={productQuery}
              onChange={(e) => setProductQuery(e.target.value)}
              placeholder="Filter by product"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-black placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
            <datalist id="invoice-product-suggestions">
              {productSuggestions.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </div>

          <div>
            <label
              htmlFor="inv-cashier-filter"
              className="block text-[11px] font-bold text-slate-600 mb-1"
            >
              Cashier
            </label>
            <select
              id="inv-cashier-filter"
              value={cashierFilter}
              onChange={(e) => setCashierFilter(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-black focus:border-blue-600 focus:outline-none"
            >
              <option value="all">All Cashiers</option>
              {cashierOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="inv-payment-filter"
              className="block text-[11px] font-bold text-slate-600 mb-1"
            >
              Payment
            </label>
            <select
              id="inv-payment-filter"
              value={paymentFilter}
              onChange={(e) =>
                setPaymentFilter(e.target.value as 'all' | PaymentMethod)
              }
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-black focus:border-blue-600 focus:outline-none"
            >
              <option value="all">All Payments</option>
              <option value="cash">Cash</option>
              <option value="online">Online</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="inv-time-filter"
              className="block text-[11px] font-bold text-slate-600 mb-1"
            >
              Time of Day
            </label>
            <select
              id="inv-time-filter"
              value={timeOfDay}
              onChange={(e) =>
                setTimeOfDay(e.target.value as InvoiceTimeOfDayFilter)
              }
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-black focus:border-blue-600 focus:outline-none"
            >
              <option value="all">Any Time</option>
              <option value="morning">Morning (before 12 PM)</option>
              <option value="afternoon">Afternoon (12–5 PM)</option>
              <option value="evening">Evening (after 5 PM)</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="inv-min-price"
              className="block text-[11px] font-bold text-slate-600 mb-1"
            >
              Min Price (Rs.)
            </label>
            <input
              id="inv-min-price"
              type="number"
              min="0"
              step="10"
              value={minPrice}
              onChange={(e) => setMinPrice(e.target.value)}
              placeholder="0"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-black placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="inv-max-price"
              className="block text-[11px] font-bold text-slate-600 mb-1"
            >
              Max Price (Rs.)
            </label>
            <input
              id="inv-max-price"
              type="number"
              min="0"
              step="10"
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
              placeholder="Any"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-black placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <div className="flex-1">
              <label
                htmlFor="inv-sort-by"
                className="block text-[11px] font-bold text-slate-600 mb-1"
              >
                Sort By
              </label>
              <select
                id="inv-sort-by"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as InvoiceSortOption)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-black focus:border-blue-600 focus:outline-none"
              >
                <option value="newest">Newest First</option>
                <option value="oldest">Oldest First</option>
                <option value="price-desc">Highest Price</option>
                <option value="price-asc">Lowest Price</option>
                <option value="items-desc">Most Items</option>
              </select>
            </div>

            {hasExtraFilters && (
              <button
                type="button"
                onClick={resetFilters}
                title="Clear filters"
                aria-label="Clear invoice filters"
                className="mt-5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-black hover:bg-slate-100 shrink-0"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      )}

      {/* Invoices Table */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
        {filtered.length === 0 ? (
          <div className="py-12 px-6 text-center text-sm text-slate-500">
            No invoices found for{' '}
            {selectedDateKey === 'ALL' ? 'the selected filters' : selectedDateKey}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-800">
                  <th className="py-3 px-3">Invoice #</th>
                  <th className="py-3 px-2.5">Date &amp; Time</th>
                  <th className="py-3 px-2.5">Cashier</th>
                  <th className="py-3 px-2.5">Items</th>
                  <th className="py-3 px-2.5">Pay</th>
                  <th className="py-3 px-2.5 text-right">Total</th>
                  <th className="py-3 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((sale) => (
                  <tr key={sale.id} className="hover:bg-slate-50">
                    <td className="py-3 px-3 font-mono text-xs font-bold text-black tabular-nums whitespace-nowrap">
                      {sale.receiptNumber}
                    </td>
                    <td className="py-3 px-2.5 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {new Date(sale.createdAt).toLocaleString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        hour: 'numeric',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="py-3 px-2.5 text-xs font-bold text-black whitespace-nowrap">
                      {sale.cashierName}
                    </td>
                    <td className="py-3 px-2.5 text-xs text-slate-800">
                      <div className="truncate max-w-[140px] xl:max-w-[280px]">
                        {sale.items
                          .map((i) =>
                            i.isCustomQuantity
                              ? `${i.name} (${formatWeightDisplay(i.quantity)})`
                              : `${i.name} ×${i.quantity}`,
                          )
                          .join(', ')}
                      </div>
                    </td>
                    <td className="py-3 px-2.5 uppercase font-mono text-xs font-bold text-slate-800 whitespace-nowrap">
                      {sale.paymentMethod}
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono font-extrabold text-black tabular-nums whitespace-nowrap">
                      {formatCurrency(sale.total)}
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            void downloadReceiptPdf(sale, {
                              storeName,
                              storeAddress,
                              storePhone,
                            })
                          }
                          aria-label={`Download PDF ${sale.receiptNumber}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold text-black hover:bg-slate-100 transition-colors"
                        >
                          <Download className="w-3.5 h-3.5 text-black" />
                          PDF
                        </button>
                        <button
                          type="button"
                          onClick={() => onRetakeSale(sale.id)}
                          aria-label={`Retake and edit ${sale.receiptNumber}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2 py-1.5 text-xs font-extrabold text-white hover:bg-blue-700 transition-colors"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Retake
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteSale(sale)}
                          aria-label={`Delete ${sale.receiptNumber}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1.5 text-xs font-bold text-red-700 hover:bg-red-600 hover:text-white transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Confirm Delete Past Invoice Modal */}
      {confirmDeleteSale && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-invoice-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white text-black shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 bg-slate-50">
              <h2 id="delete-invoice-title" className="text-base font-bold text-black">
                Delete {confirmDeleteSale.receiptNumber}
              </h2>
              <button
                type="button"
                onClick={() => setConfirmDeleteSale(null)}
                aria-label="Close delete dialog"
                className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 hover:text-black"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-sm text-slate-800 tabular-nums">
                Remove{' '}
                <strong className="font-mono text-black">
                  {confirmDeleteSale.receiptNumber}
                </strong>{' '}
                ({formatCurrency(confirmDeleteSale.total)}) from calculations and
                history?
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteSale(null)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-black hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteSale(confirmDeleteSale.id);
                    setConfirmDeleteSale(null);
                  }}
                  className="rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
