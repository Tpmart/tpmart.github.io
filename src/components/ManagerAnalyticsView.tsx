import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Database,
  Download,
  FileSpreadsheet,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
} from 'lucide-react';
import type { AnalyticsRange, Product, Sale, StoreState } from '../types/pos';
import type { ThemeMode } from '../utils/themeCookie';
import {
  computeSalesAnalytics,
  computeTodayVsLastWeekComparison,
  formatCurrency,
  generateSalesCsv,
  generateTodayVsLastWeekCsv,
} from '../utils/posLogic';
import {
  exportMasterBackupFile,
  exportStoreToExcel,
  importStoreBackupFile,
} from '../utils/excelBackup';

interface ManagerAnalyticsViewProps {
  sales: Sale[];
  products: Product[];
  categories?: string[];
  storeState: StoreState;
  theme?: ThemeMode;
  onRestoreStore: (
    restored: StoreState,
    restoredTheme?: ThemeMode,
    onProgress?: (percent: number, label: string) => void,
  ) => Promise<void>;
  onRestoreProgress?: (percent: number, label: string) => void;
  onRequestAdminAction?: (action: 'format' | 'clear-sales') => void;
  onNavigateInventory: () => void;
}

const RANGE_OPTIONS: Array<{ id: AnalyticsRange; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7D' },
  { id: '30d', label: '30D' },
  { id: 'all', label: 'All' },
];

function DeltaBadge({ pct }: { pct: number | null }) {
  if (pct === null) {
    return <span className="text-[11px] font-mono text-slate-400">—</span>;
  }
  const positive = pct >= 0;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
        positive
          ? 'bg-slate-100 text-black border border-slate-300'
          : 'bg-red-50 text-red-700 border border-red-200'
      }`}
    >
      {positive ? (
        <TrendingUp className="w-3 h-3" />
      ) : (
        <TrendingDown className="w-3 h-3" />
      )}
      {positive ? `+${pct.toFixed(1)}%` : `${pct.toFixed(1)}%`}
    </span>
  );
}

export function ManagerAnalyticsView({
  sales,
  products,
  categories,
  storeState,
  theme = 'light',
  onRestoreStore,
  onRestoreProgress,
  onRequestAdminAction,
  onNavigateInventory,
}: ManagerAnalyticsViewProps) {
  const [range, setRange] = useState<AnalyticsRange>('7d');
  const [backupStatus, setBackupStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);

  const analytics = computeSalesAnalytics(sales, range);
  const comparison = computeTodayVsLastWeekComparison(sales, undefined, categories);
  const lowStockCount = products.filter(
    (p) => p.stock <= p.reorderLevel,
  ).length;
  const maxDailyRevenue = Math.max(
    1,
    ...analytics.dailyTrend.map((d) => d.revenue),
  );

  const handleDownloadCsv = () => {
    const csv = generateSalesCsv(sales);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tpmart-sales-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadTodayVsLastWeek = () => {
    const csv = generateTodayVsLastWeekCsv(comparison);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `today-vs-last-week-${comparison.todayDateKey}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportMasterFile = async () => {
    setBackupBusy(true);
    setBackupStatus(null);
    try {
      await exportMasterBackupFile(storeState, theme);
      setBackupStatus({
        type: 'success',
        message: 'Master backup downloaded (.json with photos & all data)',
      });
    } catch {
      setBackupStatus({
        type: 'error',
        message: 'Could not export Master File',
      });
    } finally {
      setBackupBusy(false);
    }
  };

  const handleExportExcelBackup = async () => {
    setBackupBusy(true);
    setBackupStatus(null);
    try {
      await exportStoreToExcel(storeState);
      setBackupStatus({
        type: 'success',
        message: 'Full Excel backup downloaded (.xlsx)',
      });
    } catch {
      setBackupStatus({
        type: 'error',
        message: 'Could not export Excel backup',
      });
    } finally {
      setBackupBusy(false);
    }
  };

  const handleRestoreBackupFile = async (file: File | undefined) => {
    if (!file) return;
    setBackupBusy(true);
    setBackupStatus(null);
    onRestoreProgress?.(15, 'Reading backup file...');
    try {
      const result = await importStoreBackupFile(file, storeState);
      onRestoreProgress?.(45, 'Validating products, sales & layout...');
      await onRestoreStore(result.state, result.theme, onRestoreProgress);
      setBackupStatus({
        type: 'success',
        message: `Restored ${result.state.products.length} items and ${result.state.sales.length} invoices from ${
          result.source === 'master' ? 'Master File' : 'Excel'
        }`,
      });
    } catch (err) {
      setBackupStatus({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Invalid backup file',
      });
    } finally {
      setBackupBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-lg font-extrabold text-black">Sales Analytics</h1>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={backupBusy}
            onClick={() => void handleExportMasterFile()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-extrabold text-black hover:border-blue-600 transition-colors whitespace-nowrap shrink-0 shadow-xs disabled:opacity-50"
          >
            <Database className="w-3.5 h-3.5 text-blue-600" />
            Export Master File
          </button>

          <button
            type="button"
            disabled={backupBusy}
            onClick={() => void handleExportExcelBackup()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-extrabold text-black hover:border-blue-600 transition-colors whitespace-nowrap shrink-0 shadow-xs disabled:opacity-50"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-blue-600" />
            Export Excel Backup
          </button>

          <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-extrabold text-black hover:border-blue-600 cursor-pointer transition-colors whitespace-nowrap shrink-0 shadow-xs">
            <Upload className="w-3.5 h-3.5 text-blue-600" />
            {backupBusy ? 'Restoring...' : 'Restore Backup'}
            <input
              type="file"
              accept=".json,.xlsx,.xls"
              aria-label="Restore backup from Master File or Excel"
              disabled={backupBusy}
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                void handleRestoreBackupFile(file);
              }}
            />
          </label>

          <button
            type="button"
            onClick={handleDownloadTodayVsLastWeek}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 shadow-xs"
          >
            <Download className="w-3.5 h-3.5" />
            Today vs Last Week CSV
          </button>

          <button
            type="button"
            onClick={handleDownloadCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-black hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 shadow-xs"
          >
            <Download className="w-3.5 h-3.5 text-black" />
            All Sales CSV
          </button>

          {onRequestAdminAction && (
            <button
              type="button"
              onClick={() => onRequestAdminAction('clear-sales')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-extrabold text-amber-900 hover:bg-amber-100 transition-colors whitespace-nowrap shrink-0 shadow-xs"
            >
              <Trash2 className="w-3.5 h-3.5 text-amber-700" />
              Clear Sales
            </button>
          )}
        </div>
      </div>

      {backupStatus && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-2.5 text-xs font-bold ${
            backupStatus.type === 'success'
              ? 'border-blue-200 bg-blue-50 text-black'
              : 'border-red-300 bg-red-50 text-red-900'
          }`}
        >
          {backupStatus.message}
        </div>
      )}

      {/* Today vs Last Week (Sales Only) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
          <h2 className="text-sm font-bold text-black">
            Today vs Last Week ({comparison.todayDateKey})
          </h2>
          <span className="font-mono text-xs font-bold text-black tabular-nums">
            7D Total: {formatCurrency(comparison.lastWeekTotal.revenue)}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-700">Today Sales</span>
              <DeltaBadge pct={comparison.revenueVsAvgPct} />
            </div>
            <p className="text-xl font-extrabold font-mono text-black tabular-nums">
              {formatCurrency(comparison.today.revenue)}
            </p>
            <p className="text-[11px] text-slate-600 font-mono tabular-nums">
              7D avg: {formatCurrency(comparison.lastWeekDailyAvg.revenue)} · Same day:{' '}
              {formatCurrency(comparison.sameDayLastWeek.revenue)}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-700">Orders</span>
              <DeltaBadge pct={comparison.transactionsVsAvgPct} />
            </div>
            <p className="text-xl font-extrabold font-mono text-black tabular-nums">
              {comparison.today.transactionCount}
            </p>
            <p className="text-[11px] text-slate-600 font-mono tabular-nums">
              7D avg: {comparison.lastWeekDailyAvg.transactionCount.toFixed(1)} · Same day:{' '}
              {comparison.sameDayLastWeek.transactionCount}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-700">Avg Bill</span>
              <DeltaBadge pct={comparison.basketVsAvgPct} />
            </div>
            <p className="text-xl font-extrabold font-mono text-black tabular-nums">
              {formatCurrency(comparison.today.averageBasket)}
            </p>
            <p className="text-[11px] text-slate-600 font-mono tabular-nums">
              7D avg: {formatCurrency(comparison.lastWeekDailyAvg.averageBasket)} · Same day:{' '}
              {formatCurrency(comparison.sameDayLastWeek.averageBasket)}
            </p>
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-800 font-bold">
                <th className="py-2.5 px-3.5">Category</th>
                <th className="py-2.5 px-3.5 text-right">Today</th>
                <th className="py-2.5 px-3.5 text-right">7D Avg</th>
                <th className="py-2.5 px-3.5 text-right">Delta</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {comparison.categoryComparison.map((row) => (
                <tr key={row.category} className="hover:bg-slate-50">
                  <td className="py-2 px-3.5 font-semibold text-black">
                    {row.category}
                  </td>
                  <td className="py-2 px-3.5 text-right font-mono font-bold text-black tabular-nums">
                    {formatCurrency(row.todayRevenue)}
                  </td>
                  <td className="py-2 px-3.5 text-right font-mono text-slate-600 tabular-nums">
                    {formatCurrency(row.lastWeekDailyAvgRevenue)}
                  </td>
                  <td className="py-2 px-3.5 text-right">
                    <DeltaBadge pct={row.deltaPct} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Period Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-extrabold text-black">Period Sales</h2>
        <div
          className="flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl shadow-xs"
          role="tablist"
          aria-label="Analytics range"
        >
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="tab"
              aria-selected={range === opt.id}
              onClick={() => setRange(opt.id)}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                range === opt.id
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-700 hover:text-black hover:bg-slate-100'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Period KPIs (Sales Only — No Profit/Cost) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-bold text-slate-600">Total Sales</p>
          <p className="mt-1.5 text-2xl font-extrabold font-mono text-black tabular-nums">
            {formatCurrency(analytics.totalRevenue)}
          </p>
          <p className="mt-1 text-xs text-slate-600 tabular-nums">
            {analytics.transactionCount} orders · {analytics.unitsSold} qty
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-bold text-slate-600">Average Bill</p>
          <p className="mt-1.5 text-2xl font-extrabold font-mono text-black tabular-nums">
            {formatCurrency(analytics.averageBasket)}
          </p>
          <p className="mt-1 text-xs text-slate-600 tabular-nums">
            {products.length} items
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-bold text-slate-600">Low Stock Alerts</p>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold font-mono text-black tabular-nums">
              {lowStockCount}
            </span>
            {lowStockCount > 0 && (
              <AlertTriangle className="w-4 h-4 text-amber-600" />
            )}
          </div>
          <button
            type="button"
            onClick={onNavigateInventory}
            className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:text-blue-700"
          >
            Open Stock
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-black">Daily Sales</h3>
            <span className="text-xs font-mono text-slate-600 tabular-nums">
              Peak: {formatCurrency(maxDailyRevenue)}
            </span>
          </div>

          {analytics.dailyTrend.length === 0 ? (
            <div className="h-52 flex items-center justify-center text-xs text-slate-500">
              No sales in range
            </div>
          ) : (
            <div className="h-52 flex items-end gap-3 pt-5 pb-2 border-b border-slate-200">
              {analytics.dailyTrend.map((point) => {
                const heightPct = Math.max(
                  8,
                  Math.round((point.revenue / maxDailyRevenue) * 100),
                );
                return (
                  <div
                    key={point.dateKey}
                    className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end group"
                  >
                    <div className="text-[11px] font-mono text-slate-700 tabular-nums">
                      {formatCurrency(point.revenue)}
                    </div>
                    <div className="w-full max-w-[46px] flex-1 flex items-end">
                      <div
                        style={{ height: `${heightPct}%` }}
                        className="w-full rounded-t-md bg-blue-600 group-hover:bg-blue-700 transition-colors"
                      />
                    </div>
                    <div className="text-[11px] font-mono text-slate-600 tabular-nums">
                      {point.label}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-4 space-y-4 shadow-xs">
          <div>
            <h3 className="text-sm font-bold text-black">By Category</h3>
            <div className="mt-3 space-y-2.5">
              {analytics.categoryBreakdown.length === 0 ? (
                <p className="text-xs text-slate-500">No data</p>
              ) : (
                analytics.categoryBreakdown.map((cat) => (
                  <div key={cat.category} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-semibold text-black">
                        {cat.category}
                      </span>
                      <span className="font-mono font-bold text-black tabular-nums">
                        {formatCurrency(cat.revenue)} ({cat.sharePercent.toFixed(0)}%)
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                      <div
                        style={{ width: `${Math.max(4, cat.sharePercent)}%` }}
                        className="h-full rounded-full bg-blue-600"
                      />
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200">
            <h3 className="text-xs font-bold text-slate-800">Payment Split</h3>
            <div className="mt-2.5 grid grid-cols-2 gap-3 text-center">
              {(
                [
                  { key: 'cash', label: 'Cash' },
                  { key: 'online', label: 'Online' },
                ] as const
              ).map((pm) => (
                <div
                  key={pm.key}
                  className="rounded-xl border border-slate-200 bg-slate-50 py-2.5 px-2"
                >
                  <p className="text-[11px] font-bold text-slate-600">{pm.label}</p>
                  <p className="mt-0.5 text-sm font-extrabold font-mono text-black tabular-nums">
                    {formatCurrency(analytics.paymentBreakdown[pm.key])}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Top Selling Products (Sales Only) */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
          <h3 className="text-sm font-bold text-black">Top Items</h3>
        </div>

        {analytics.topProducts.length === 0 ? (
          <div className="py-10 px-6 text-center text-xs text-slate-500">
            No sales in period
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-800">
                  <th className="py-3 px-4">Item</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4 text-right">Qty</th>
                  <th className="py-3 px-4 text-right">Sales</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {analytics.topProducts.map((item) => (
                  <tr key={item.productId} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-semibold text-black">
                      {item.name}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      {item.category}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-black">
                      {item.unitsSold}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-black">
                      {formatCurrency(item.revenue)}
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
