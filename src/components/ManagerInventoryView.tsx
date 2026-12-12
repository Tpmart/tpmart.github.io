import { useEffect, useState } from 'react';
import {
  Database,
  Edit3,
  FileSpreadsheet,
  ImagePlus,
  Package,
  Plus,
  Printer,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  DEFAULT_PET_TYPES,
  PET_CATEGORIES,
  type PetCategory,
  type Product,
  type StockAdjustment,
  type StoreState,
} from '../types/pos';
import type { ThemeMode } from '../utils/themeCookie';
import { formatCurrency, roundQty } from '../utils/posLogic';
import { cropFileToSquareDataUrl } from '../utils/imageCrop';
import {
  exportMasterBackupFile,
  exportStoreToExcel,
  importStoreBackupFile,
} from '../utils/excelBackup';
import { BarcodeSvg } from './BarcodeSvg';

interface ManagerInventoryViewProps {
  products: Product[];
  stockAdjustments: StockAdjustment[];
  categories?: string[];
  petTypes?: string[];
  storeState: StoreState;
  theme?: ThemeMode;
  onRestoreStore: (
    restored: StoreState,
    restoredTheme?: ThemeMode,
    onProgress?: (percent: number, label: string) => void,
  ) => Promise<void>;
  onRestoreProgress?: (percent: number, label: string) => void;
  onRequestAdminAction?: (action: 'format' | 'clear-sales') => void;
  onSaveProduct: (product: Product) => void;
  onDeleteProduct: (productId: string) => void;
  onAdjustStock: (input: {
    productId: string;
    delta: number;
    reason: string;
  }) => void;
}

export function ManagerInventoryView({
  products,
  stockAdjustments,
  categories,
  petTypes,
  storeState,
  theme = 'light',
  onRestoreStore,
  onRestoreProgress,
  onRequestAdminAction,
  onSaveProduct,
  onDeleteProduct,
  onAdjustStock,
}: ManagerInventoryViewProps) {
  const categoryList =
    categories && categories.length > 0 ? categories : [...PET_CATEGORIES];
  const petTypeList =
    petTypes && petTypes.length > 0 ? petTypes : [...DEFAULT_PET_TYPES];
  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'out'>('all');
  const [editingProduct, setEditingProduct] = useState<Partial<Product> | null>(
    null,
  );
  const [deletingProduct, setDeletingProduct] = useState<Product | null>(null);
  const [adjustingProduct, setAdjustingProduct] = useState<Product | null>(null);
  const [adjustDelta, setAdjustDelta] = useState('10');
  const [adjustReason, setAdjustReason] = useState('Restock');
  const [barcodeProduct, setBarcodeProduct] = useState<Product | null>(null);
  const [imageEditingProduct, setImageEditingProduct] = useState<Product | null>(null);
  const [imageUrlDraft, setImageUrlDraft] = useState('');
  const [imageUploadBusy, setImageUploadBusy] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [backupStatus, setBackupStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);

  const filtered = products.filter((p) => {
    const matchesStatus =
      stockFilter === 'all' ||
      (stockFilter === 'low' && p.stock > 0 && p.stock <= p.reorderLevel) ||
      (stockFilter === 'out' && p.stock <= 0);

    const q = search.trim().toLowerCase();
    const matchesQuery =
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.sku.toLowerCase().includes(q) ||
      p.barcode.toLowerCase().includes(q);

    return matchesStatus && matchesQuery;
  });

  const openAddModal = () => {
    const nextNum = 1001 + products.length;
    const code = String(nextNum);
    setEditingProduct({
      id: `prod-${Date.now()}`,
      sku: code,
      barcode: code,
      name: '',
      category: categoryList[0] ?? 'DOG FOOD',
      petType: petTypeList[0] ?? 'Dog',
      price: 1000,
      stock: 15,
      reorderLevel: 5,
      unit: 'each',
      isCustomQuantity: false,
      customUnitKg: 1,
    });
  };

  const handleSaveProductSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct?.name?.trim() || !editingProduct?.barcode?.trim()) return;

    const category = editingProduct.category ?? 'DOG FOOD';
    const isCustomQty = Boolean(editingProduct.isCustomQuantity);
    const parsedBaseKg = Math.max(
      0.01,
      roundQty(Number(editingProduct.customUnitKg) || 1),
    );
    const parsedStock = Math.max(0, Number(editingProduct.stock) || 0);
    const parsedReorder = Math.max(0, Number(editingProduct.reorderLevel) || 0);

    const product: Product = {
      id: editingProduct.id ?? `prod-${Date.now()}`,
      sku: editingProduct.sku?.trim() || editingProduct.barcode.trim(),
      barcode: editingProduct.barcode.trim(),
      name: editingProduct.name.trim(),
      category,
      petType: editingProduct.petType ?? 'All Pets',
      price: Math.max(0.01, Number(editingProduct.price) || 0),
      stock: isCustomQty ? roundQty(parsedStock) : Math.floor(parsedStock),
      reorderLevel: isCustomQty
        ? roundQty(parsedReorder)
        : Math.floor(parsedReorder),
      unit: isCustomQty
        ? editingProduct.unit?.trim() || 'kg'
        : editingProduct.unit?.trim() || 'each',
      isCustomQuantity: isCustomQty,
      customUnitKg: isCustomQty ? parsedBaseKg : undefined,
      imageUrl: editingProduct.imageUrl,
      updatedAt: new Date().toISOString(),
    };

    onSaveProduct(product);
    setEditingProduct(null);
  };

  const handleAdjustSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustingProduct) return;
    const rawDelta = adjustingProduct.isCustomQuantity
      ? roundQty(Number.parseFloat(adjustDelta))
      : Number.parseInt(adjustDelta, 10);
    if (!Number.isFinite(rawDelta) || rawDelta === 0) return;
    onAdjustStock({
      productId: adjustingProduct.id,
      delta: rawDelta,
      reason: adjustReason.trim() || 'Adjustment',
    });
    setAdjustingProduct(null);
  };

  const handleImageFileSelect = async (
    file: File | undefined,
    onDone: (dataUrl: string) => void,
  ) => {
    if (!file) return;
    setImageError(null);
    setImageUploadBusy(true);
    try {
      const squareDataUrl = await cropFileToSquareDataUrl(file, 400);
      onDone(squareDataUrl);
    } catch {
      setImageError('Could not process image');
    } finally {
      setImageUploadBusy(false);
    }
  };

  const openImageModal = (product: Product) => {
    setImageError(null);
    setImageUrlDraft(product.imageUrl ?? '');
    setImageEditingProduct(product);
  };

  const handleSaveQuickImage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!imageEditingProduct) return;
    const cleanUrl = imageUrlDraft.trim();
    onSaveProduct({
      ...imageEditingProduct,
      imageUrl: cleanUrl || undefined,
      updatedAt: new Date().toISOString(),
    });
    setImageEditingProduct(null);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (imageEditingProduct) {
        e.preventDefault();
        setImageEditingProduct(null);
      } else if (barcodeProduct) {
        e.preventDefault();
        setBarcodeProduct(null);
      } else if (adjustingProduct) {
        e.preventDefault();
        setAdjustingProduct(null);
      } else if (deletingProduct) {
        e.preventDefault();
        setDeletingProduct(null);
      } else if (editingProduct) {
        e.preventDefault();
        setEditingProduct(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    adjustingProduct,
    barcodeProduct,
    deletingProduct,
    editingProduct,
    imageEditingProduct,
  ]);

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
        <h1 className="text-lg font-extrabold text-black">Inventory</h1>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={backupBusy}
            onClick={() => void handleExportMasterFile()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-extrabold text-black hover:border-blue-600 transition-colors whitespace-nowrap shrink-0 shadow-xs disabled:opacity-50"
          >
            <Database className="w-4 h-4 text-blue-600" />
            Export Master File
          </button>

          <button
            type="button"
            disabled={backupBusy}
            onClick={() => void handleExportExcelBackup()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-extrabold text-black hover:border-blue-600 transition-colors whitespace-nowrap shrink-0 shadow-xs disabled:opacity-50"
          >
            <FileSpreadsheet className="w-4 h-4 text-blue-600" />
            Export Excel Backup
          </button>

          <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-extrabold text-black hover:border-blue-600 cursor-pointer transition-colors whitespace-nowrap shrink-0 shadow-xs">
            <Upload className="w-4 h-4 text-blue-600" />
            {backupBusy ? 'Restoring...' : 'Restore Backup'}
            <input
              type="file"
              accept=".json,.xlsx,.xls"
              aria-label="Restore inventory and store from Master File or Excel"
              disabled={backupBusy}
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                void handleRestoreBackupFile(file);
              }}
            />
          </label>

          {onRequestAdminAction && (
            <>
              <button
                type="button"
                onClick={() => onRequestAdminAction('clear-sales')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-extrabold text-amber-900 hover:bg-amber-100 transition-colors whitespace-nowrap shrink-0 shadow-xs"
              >
                <Trash2 className="w-3.5 h-3.5 text-amber-700" />
                Clear Sales
              </button>
              <button
                type="button"
                onClick={() => onRequestAdminAction('format')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs font-extrabold text-red-700 hover:bg-red-600 hover:text-white transition-colors whitespace-nowrap shrink-0 shadow-xs"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                Format DB
              </button>
            </>
          )}

          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-sm font-extrabold text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 shadow-xs"
          >
            <Plus className="w-4 h-4" />
            Add Item
          </button>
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

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search item, SKU, barcode"
            aria-label="Filter inventory"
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
              {
                id: 'low',
                label: `Low (${products.filter((p) => p.stock > 0 && p.stock <= p.reorderLevel).length})`,
              },
              {
                id: 'out',
                label: `Out (${products.filter((p) => p.stock <= 0).length})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={stockFilter === tab.id}
              onClick={() => setStockFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                stockFilter === tab.id
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-700 hover:text-black hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Inventory Table (Price & Stock Only — No Cost) */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-800">
                <th className="py-3 px-4">Item</th>
                <th className="py-3 px-4">Code</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4 text-right">Price</th>
                <th className="py-3 px-4 text-right">Stock</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 px-4 text-center text-xs text-slate-500">
                    No matching items
                  </td>
                </tr>
              ) : (
                filtered.map((p) => {
                  const isOut = p.stock <= 0;
                  const isLow = p.stock > 0 && p.stock <= p.reorderLevel;
                  return (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-semibold text-black">
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => openImageModal(p)}
                            aria-label={`Change image for ${p.name}`}
                            className="relative h-10 w-10 aspect-square rounded-lg border border-slate-200 bg-slate-50 overflow-hidden shrink-0 hover:border-blue-600 transition-colors group"
                          >
                            {p.imageUrl ? (
                              <img
                                src={p.imageUrl}
                                alt={p.name}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <span className="h-full w-full flex items-center justify-center text-slate-400">
                                <Package className="w-4 h-4" />
                              </span>
                            )}
                          </button>
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span>{p.name}</span>
                            {p.isCustomQuantity && (
                              <span className="inline-flex rounded-md border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">
                                /{p.customUnitKg ?? 1}kg
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700 tabular-nums">
                        {p.barcode}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        {p.category}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-extrabold text-black tabular-nums whitespace-nowrap">
                        {formatCurrency(p.price)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-black whitespace-nowrap">
                        {roundQty(p.stock)} {p.unit}
                      </td>
                      <td className="py-3 px-4 text-xs font-bold whitespace-nowrap">
                        {isOut ? (
                          <span className="text-red-600">
                            Out (min {p.reorderLevel})
                          </span>
                        ) : isLow ? (
                          <span className="text-amber-700">
                            Low (min {p.reorderLevel})
                          </span>
                        ) : (
                          <span className="text-black">
                            OK (min {p.reorderLevel})
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setAdjustingProduct(p);
                              setAdjustDelta('10');
                              setAdjustReason('Restock');
                            }}
                            aria-label={`Adjust stock for ${p.name}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-black hover:border-blue-500"
                          >
                            <SlidersHorizontal className="w-3 h-3 text-slate-700" />
                            Stock
                          </button>
                          <button
                            type="button"
                            onClick={() => openImageModal(p)}
                            aria-label={`Photo for ${p.name}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-black hover:border-blue-500"
                          >
                            <ImagePlus className="w-3 h-3 text-slate-700" />
                            Image
                          </button>
                          <button
                            type="button"
                            onClick={() => setBarcodeProduct(p)}
                            aria-label={`Barcode for ${p.name}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-black hover:border-blue-500"
                          >
                            <Package className="w-3 h-3 text-slate-700" />
                            Label
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingProduct(p)}
                            aria-label={`Edit ${p.name}`}
                            className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-blue-700"
                          >
                            <Edit3 className="w-3 h-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingProduct(p)}
                            aria-label={`Delete ${p.name}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-bold text-red-700 hover:bg-red-600 hover:text-white transition-colors"
                          >
                            <Trash2 className="w-3 h-3" />
                            Del
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Stock Adjustments */}
      {stockAdjustments.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
          <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5">
            <h2 className="text-sm font-bold text-black">Stock Log</h2>
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {stockAdjustments.slice(0, 6).map((adj) => (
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
                    {adj.delta >= 0 ? `+${adj.delta}` : adj.delta}
                  </span>{' '}
                  <span className="text-slate-600">
                    ({adj.previousStock} → {adj.newStock})
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Add / Edit Product Modal (No Cost Field) */}
      {editingProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="product-modal-title"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white text-black shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 bg-slate-50">
              <h2 id="product-modal-title" className="text-base font-bold text-black">
                {products.some((p) => p.id === editingProduct.id)
                  ? 'Edit Item'
                  : 'Add Item'}
              </h2>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                aria-label="Close item dialog"
                className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 hover:text-black"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProductSubmit} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
              {/* Item Image (1:1 Ratio) */}
              <div className="flex items-center gap-3.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="h-16 w-16 aspect-square rounded-xl border border-slate-200 bg-white overflow-hidden shrink-0 flex items-center justify-center">
                  {editingProduct.imageUrl ? (
                    <img
                      src={editingProduct.imageUrl}
                      alt={editingProduct.name || 'Item preview'}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Package className="w-6 h-6 text-slate-400" />
                  )}
                </div>
                <div className="flex-1 min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      {imageUploadBusy ? 'Cropping...' : 'Upload (1:1)'}
                      <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          void handleImageFileSelect(file, (dataUrl) => {
                            setEditingProduct((prev) =>
                              prev ? { ...prev, imageUrl: dataUrl } : prev,
                            );
                          });
                        }}
                      />
                    </label>
                    {editingProduct.imageUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          setEditingProduct({ ...editingProduct, imageUrl: undefined })
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-black hover:bg-slate-100"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={editingProduct.imageUrl ?? ''}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, imageUrl: e.target.value })
                    }
                    placeholder="Image URL"
                    aria-label="Item image URL"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-black placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="prod-name"
                  className="block text-xs font-bold text-slate-800 mb-1"
                >
                  Item Name
                </label>
                <input
                  id="prod-name"
                  type="text"
                  required
                  value={editingProduct.name ?? ''}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, name: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-black focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="prod-sku"
                    className="block text-xs font-bold text-slate-800 mb-1"
                  >
                    SKU
                  </label>
                  <input
                    id="prod-sku"
                    type="text"
                    required
                    value={editingProduct.sku ?? ''}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, sku: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-black focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="prod-barcode"
                    className="block text-xs font-bold text-slate-800 mb-1"
                  >
                    Barcode / Code
                  </label>
                  <input
                    id="prod-barcode"
                    type="text"
                    required
                    value={editingProduct.barcode ?? ''}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        barcode: e.target.value,
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-black focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="prod-category"
                    className="block text-xs font-bold text-slate-800 mb-1"
                  >
                    Category
                  </label>
                  <select
                    id="prod-category"
                    value={editingProduct.category ?? categoryList[0] ?? 'DOG FOOD'}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        category: e.target.value as PetCategory,
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black focus:border-blue-600 focus:outline-none"
                  >
                    {Array.from(
                      new Set([
                        ...categoryList,
                        ...(editingProduct.category ? [editingProduct.category] : []),
                      ]),
                    ).map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="prod-pet-type"
                    className="block text-xs font-bold text-slate-800 mb-1"
                  >
                    Pet Type
                  </label>
                  <select
                    id="prod-pet-type"
                    value={editingProduct.petType ?? petTypeList[0] ?? 'Dog'}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        petType: e.target.value as Product['petType'],
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black focus:border-blue-600 focus:outline-none"
                  >
                    {Array.from(
                      new Set([
                        ...petTypeList,
                        ...(editingProduct.petType ? [editingProduct.petType] : []),
                      ]),
                    ).map((pt) => (
                      <option key={pt} value={pt}>
                        {pt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="prod-price"
                    className="block text-xs font-bold text-slate-800 mb-1"
                  >
                    Price (Rs.)
                  </label>
                  <input
                    id="prod-price"
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={editingProduct.price ?? 0}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        price: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-black focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="prod-stock"
                    className="block text-xs font-bold text-slate-800 mb-1"
                  >
                    Stock {editingProduct.isCustomQuantity ? '(kg)' : ''}
                  </label>
                  <input
                    id="prod-stock"
                    type="number"
                    min="0"
                    step={editingProduct.isCustomQuantity ? '0.01' : '1'}
                    required
                    value={editingProduct.stock ?? 0}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        stock: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-black focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="prod-reorder"
                    className="block text-xs font-bold text-slate-800 mb-1"
                  >
                    Min Alert
                  </label>
                  <input
                    id="prod-reorder"
                    type="number"
                    min="0"
                    step={editingProduct.isCustomQuantity ? '0.01' : '1'}
                    required
                    value={editingProduct.reorderLevel ?? 5}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        reorderLevel: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-black focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-3">
                <label
                  htmlFor="prod-custom-qty"
                  className="flex items-center gap-2.5 cursor-pointer select-none"
                >
                  <input
                    id="prod-custom-qty"
                    type="checkbox"
                    checked={Boolean(editingProduct.isCustomQuantity)}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setEditingProduct({
                        ...editingProduct,
                        isCustomQuantity: checked,
                        customUnitKg: checked
                          ? editingProduct.customUnitKg ?? 1
                          : editingProduct.customUnitKg,
                        unit: checked
                          ? 'kg'
                          : editingProduct.unit === 'kg'
                            ? 'each'
                            : editingProduct.unit || 'each',
                      });
                    }}
                    className="h-4 w-4 rounded border-slate-400 bg-white accent-blue-600"
                  />
                  <span className="text-xs font-bold text-black">
                    Custom kg / g Repack
                  </span>
                </label>

                {editingProduct.isCustomQuantity && (
                  <div className="flex items-center gap-3 pt-2 border-t border-slate-200">
                    <label
                      htmlFor="prod-custom-unit-kg"
                      className="text-xs font-bold text-slate-800 whitespace-nowrap"
                    >
                      Base Weight (kg):
                    </label>
                    <input
                      id="prod-custom-unit-kg"
                      type="number"
                      min="0.01"
                      step="0.01"
                      required
                      value={editingProduct.customUnitKg ?? 1}
                      onChange={(e) =>
                        setEditingProduct({
                          ...editingProduct,
                          customUnitKg: Number(e.target.value),
                        })
                      }
                      className="w-28 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm text-black focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingProduct(null)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-black hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-blue-600 px-5 py-2 text-sm font-extrabold text-white hover:bg-blue-700"
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Product Modal */}
      {deletingProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-product-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white text-black shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 bg-slate-50">
              <h2 id="delete-product-title" className="text-base font-bold text-black">
                Delete {deletingProduct.name}
              </h2>
              <button
                type="button"
                onClick={() => setDeletingProduct(null)}
                aria-label="Cancel delete"
                className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 hover:text-black"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingProduct(null)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-black hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteProduct(deletingProduct.id);
                  setDeletingProduct(null);
                }}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Adjust Stock Modal */}
      {adjustingProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="adjust-stock-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white text-black shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 bg-slate-50">
              <h2 id="adjust-stock-title" className="text-base font-bold text-black truncate">
                {adjustingProduct.name}
              </h2>
              <button
                type="button"
                onClick={() => setAdjustingProduct(null)}
                aria-label="Close stock adjustment"
                className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 hover:text-black"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAdjustSubmit} className="p-5 space-y-4">
              <p className="text-xs font-mono text-slate-700 tabular-nums">
                Current: {adjustingProduct.stock} {adjustingProduct.unit}
              </p>

              <div>
                <label
                  htmlFor="stock-delta-input"
                  className="block text-xs font-bold text-slate-800 mb-1"
                >
                  Change (+/-)
                </label>
                <input
                  id="stock-delta-input"
                  type="number"
                  step={adjustingProduct.isCustomQuantity ? '0.01' : '1'}
                  required
                  value={adjustDelta}
                  onChange={(e) => setAdjustDelta(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-black focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="stock-reason-input"
                  className="block text-xs font-bold text-slate-800 mb-1"
                >
                  Reason
                </label>
                <input
                  id="stock-reason-input"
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
                  className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-extrabold text-white hover:bg-blue-700"
                >
                  Apply
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable Barcode Label Modal */}
      {barcodeProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="barcode-label-title"
        >
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white text-black shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 bg-slate-50">
              <h2 id="barcode-label-title" className="text-base font-bold text-black truncate">
                {barcodeProduct.name}
              </h2>
              <button
                type="button"
                onClick={() => setBarcodeProduct(null)}
                aria-label="Close barcode label"
                className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 hover:text-black"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 flex justify-center bg-slate-100">
              <div
                id="thermal-receipt-print-area"
                className="w-full max-w-[260px] rounded-xl border border-slate-300 bg-white p-4 text-center text-black"
              >
                <p className="text-xs font-bold text-black leading-snug">
                  {barcodeProduct.name}
                </p>
                <p className="mt-1 text-lg font-extrabold font-mono text-black tabular-nums">
                  {formatCurrency(barcodeProduct.price)}
                </p>
                <div className="mt-3 flex justify-center">
                  <BarcodeSvg code={barcodeProduct.barcode} height={46} />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
              <button
                type="button"
                onClick={() => setBarcodeProduct(null)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-black hover:bg-slate-100"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-sm font-extrabold text-white hover:bg-blue-700"
              >
                <Printer className="w-4 h-4" />
                Print
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Change Item Image Modal (1:1 Ratio) */}
      {imageEditingProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="change-image-modal-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white text-black shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 bg-slate-50">
              <h2
                id="change-image-modal-title"
                className="text-base font-bold text-black truncate"
              >
                {imageEditingProduct.name}
              </h2>
              <button
                type="button"
                onClick={() => setImageEditingProduct(null)}
                aria-label="Close image dialog"
                className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 hover:text-black"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveQuickImage} className="p-5 space-y-4">
              <div className="flex justify-center">
                <div className="h-44 w-44 aspect-square rounded-2xl border border-slate-200 bg-slate-50 overflow-hidden flex items-center justify-center">
                  {imageUrlDraft.trim() ? (
                    <img
                      src={imageUrlDraft.trim()}
                      alt={imageEditingProduct.name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Package className="w-10 h-10 text-slate-400" />
                  )}
                </div>
              </div>

              <div className="flex items-center justify-center gap-2">
                <label className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-blue-700 cursor-pointer">
                  <Upload className="w-4 h-4" />
                  {imageUploadBusy ? 'Processing...' : 'Upload Image (1:1)'}
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      void handleImageFileSelect(file, (dataUrl) => {
                        setImageUrlDraft(dataUrl);
                      });
                    }}
                  />
                </label>
                {imageUrlDraft.trim() && (
                  <button
                    type="button"
                    onClick={() => setImageUrlDraft('')}
                    className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-black hover:bg-slate-100"
                  >
                    Remove
                  </button>
                )}
              </div>

              <div>
                <label
                  htmlFor="quick-image-url"
                  className="block text-xs font-bold text-slate-800 mb-1"
                >
                  Image URL
                </label>
                <input
                  id="quick-image-url"
                  type="text"
                  value={imageUrlDraft}
                  onChange={(e) => setImageUrlDraft(e.target.value)}
                  placeholder="https://... or /assets/..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-black focus:border-blue-600 focus:outline-none"
                />
              </div>

              {imageError && (
                <p role="alert" className="text-xs font-bold text-red-600">
                  {imageError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setImageEditingProduct(null)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-black hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-blue-600 px-5 py-2 text-sm font-extrabold text-white hover:bg-blue-700"
                >
                  Save Image
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
