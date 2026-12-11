import { Download, RotateCcw } from 'lucide-react';
import type { Sale } from '../types/pos';
import { formatCurrency, formatWeightDisplay } from '../utils/posLogic';
import { downloadReceiptPdf } from '../utils/receiptExport';

interface HistoryViewProps {
  sales: Sale[];
  storeName: string;
  storeAddress: string;
  storePhone: string;
  onRetakeSale: (saleId: string) => void;
}

export function HistoryView({
  sales,
  storeName,
  storeAddress,
  storePhone,
  onRetakeSale,
}: HistoryViewProps) {
  const recentTen = [...sales]
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    )
    .slice(0, 10);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-extrabold text-black">
          Recent History (Last 10)
        </h1>
        <span className="font-mono text-xs text-slate-600 tabular-nums">
          {recentTen.length} / 10
        </span>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
        {recentTen.length === 0 ? (
          <div className="py-12 px-6 text-center text-sm text-slate-500">
            No recent invoices
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-800">
                  <th className="py-3 px-3">Invoice #</th>
                  <th className="py-3 px-2.5">Time</th>
                  <th className="py-3 px-2.5">Items</th>
                  <th className="py-3 px-2.5">Pay</th>
                  <th className="py-3 px-2.5 text-right">Total</th>
                  <th className="py-3 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {recentTen.map((sale) => (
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
                      <div className="truncate max-w-[160px] xl:max-w-[300px]">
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
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-black hover:bg-slate-100 transition-colors"
                        >
                          <Download className="w-3.5 h-3.5 text-black" />
                          PDF
                        </button>
                        <button
                          type="button"
                          onClick={() => onRetakeSale(sale.id)}
                          aria-label={`Retake ${sale.receiptNumber}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-blue-700 transition-colors"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Retake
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
    </div>
  );
}
