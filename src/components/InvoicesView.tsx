import { useEffect, useState } from 'react';
import { Download, RotateCcw, Search, Trash2, X } from 'lucide-react';
import type { Sale } from '../types/pos';
import { formatCurrency, formatWeightDisplay } from '../utils/posLogic';
import { downloadReceiptPdf } from '../utils/receiptExport';

interface InvoicesViewProps {
  sales: Sale[];
  storeName: string;
  storeAddress: string;
  storePhone: string;
  onRetakeSale: (saleId: string) => void;
  onDeleteSale: (saleId: string) => void;
}

export function InvoicesView({
  sales,
  storeName,
  storeAddress,
  storePhone,
  onRetakeSale,
  onDeleteSale,
}: InvoicesViewProps) {
  const [query, setQuery] = useState('');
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

  const sorted = [...sales].sort(
    (a, b) =>
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );

  const filtered = sorted.filter((sale) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      sale.receiptNumber.toLowerCase().includes(q) ||
      sale.items.some((item) => item.name.toLowerCase().includes(q))
    );
  });

  const totalSalesSum = filtered.reduce((sum, s) => sum + s.total, 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-4">
          <h1 className="text-lg font-extrabold text-black">All Invoices</h1>
          <span className="font-mono text-sm font-bold text-black tabular-nums">
            {filtered.length} · {formatCurrency(totalSalesSum)}
          </span>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search invoice # or item"
            aria-label="Search all invoices"
            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-black placeholder:text-slate-400 focus:border-blue-600 focus:outline-none shadow-xs"
          />
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
        {filtered.length === 0 ? (
          <div className="py-12 px-6 text-center text-sm text-slate-500">
            No invoices found
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-800">
                  <th className="py-3 px-3">Invoice #</th>
                  <th className="py-3 px-2.5">Date &amp; Time</th>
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
