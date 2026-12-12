import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Bone,
  Cat,
  Check,
  Dog,
  Download,
  Edit3,
  HeartPulse,
  LayoutGrid,
  Package,
  Pill,
  Plus,
  Scale,
  Search,
  Sparkles,
  Stethoscope,
  Trash2,
  X,
} from 'lucide-react';
import {
  PET_CATEGORIES,
  type CartItem,
  type InvoiceDraft,
  type LayoutConfig,
  type PaymentMethod,
  type PetCategory,
  type Product,
  type Sale,
} from '../types/pos';
import {
  buildCustomUnregisteredCartItem,
  calculateCartTotals,
  computeCustomWeightPrice,
  computeWeightFromTargetPrice,
  findProductByBarcodeOrSku,
  formatCompactWeightLabel,
  formatCurrency,
  formatWeightDisplay,
  roundMoney,
  roundQty,
  validateStockForCart,
} from '../utils/posLogic';
import {
  playActionSound,
  playAddSound,
  playErrorSound,
  playRemoveSound,
  playScanSound,
} from '../utils/soundFx';
import { downloadReceiptPdf } from '../utils/receiptExport';

const CATEGORY_ICONS: Record<string, typeof LayoutGrid> = {
  ALL: LayoutGrid,
  'CAT FOOD': Cat,
  'DOG FOOD': Dog,
  'PUPPY FOOD': Bone,
  'PET FOOD': Package,
  'PET CARE': Sparkles,
  'PET SUPPLEMENT': Pill,
  'VETERINARY PRODUCT': Stethoscope,
};

const SHORT_CATEGORY_LABEL: Record<string, string> = {
  'CAT FOOD': 'Cat Food',
  'DOG FOOD': 'Dog Food',
  'PUPPY FOOD': 'Puppy',
  'PET FOOD': 'Pet Food',
  'PET CARE': 'Pet Care',
  'PET SUPPLEMENT': 'Supplement',
  'VETERINARY PRODUCT': 'Vet Care',
};

const INVOICE_TAB_PALETTES = [
  {
    active: 'border-blue-600 bg-blue-600 text-white shadow-xs',
    inactive: 'border-blue-300 bg-blue-50 text-blue-900 hover:bg-blue-100',
    subActive: 'text-blue-100',
    subInactive: 'text-blue-700',
    closeActive: 'text-blue-100 hover:bg-blue-700 hover:text-white',
    closeInactive: 'text-blue-600 hover:bg-blue-200 hover:text-blue-900',
  },
  {
    active: 'border-violet-600 bg-violet-600 text-white shadow-xs',
    inactive: 'border-violet-300 bg-violet-50 text-violet-900 hover:bg-violet-100',
    subActive: 'text-violet-100',
    subInactive: 'text-violet-700',
    closeActive: 'text-violet-100 hover:bg-violet-700 hover:text-white',
    closeInactive: 'text-violet-600 hover:bg-violet-200 hover:text-violet-900',
  },
  {
    active: 'border-amber-600 bg-amber-600 text-white shadow-xs',
    inactive: 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100',
    subActive: 'text-amber-100',
    subInactive: 'text-amber-700',
    closeActive: 'text-amber-100 hover:bg-amber-700 hover:text-white',
    closeInactive: 'text-amber-700 hover:bg-amber-200 hover:text-amber-900',
  },
  {
    active: 'border-cyan-700 bg-cyan-700 text-white shadow-xs',
    inactive: 'border-cyan-300 bg-cyan-50 text-cyan-900 hover:bg-cyan-100',
    subActive: 'text-cyan-100',
    subInactive: 'text-cyan-800',
    closeActive: 'text-cyan-100 hover:bg-cyan-800 hover:text-white',
    closeInactive: 'text-cyan-700 hover:bg-cyan-200 hover:text-cyan-900',
  },
  {
    active: 'border-rose-600 bg-rose-600 text-white shadow-xs',
    inactive: 'border-rose-300 bg-rose-50 text-rose-900 hover:bg-rose-100',
    subActive: 'text-rose-100',
    subInactive: 'text-rose-700',
    closeActive: 'text-rose-100 hover:bg-rose-700 hover:text-white',
    closeInactive: 'text-rose-600 hover:bg-rose-200 hover:text-rose-900',
  },
  {
    active: 'border-indigo-600 bg-indigo-600 text-white shadow-xs',
    inactive: 'border-indigo-300 bg-indigo-50 text-indigo-900 hover:bg-indigo-100',
    subActive: 'text-indigo-100',
    subInactive: 'text-indigo-700',
    closeActive: 'text-indigo-100 hover:bg-indigo-700 hover:text-white',
    closeInactive: 'text-indigo-600 hover:bg-indigo-200 hover:text-indigo-900',
  },
];

function getInvoiceTabPalette(inv: InvoiceDraft, idx: number) {
  const match = inv.label.match(/(\d+)/);
  const paletteIdx = match
    ? (Math.max(1, Number.parseInt(match[1], 10)) - 1) % INVOICE_TAB_PALETTES.length
    : idx % INVOICE_TAB_PALETTES.length;
  return INVOICE_TAB_PALETTES[paletteIdx];
}

function ProductThumb({ product }: { product: Product }) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [product.imageUrl]);

  return (
    <div className="p-2 pb-0">
      <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-slate-50 border border-slate-100">
        {!product.imageUrl || imgFailed ? (
          <div className="h-full w-full flex items-center justify-center text-slate-400 bg-slate-50">
            <HeartPulse className="w-7 h-7" />
          </div>
        ) : (
          <img
            src={product.imageUrl}
            alt={product.name}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-125"
          />
        )}
      </div>
    </div>
  );
}

interface PosWorkspaceProps {
  products: Product[];
  categories?: string[];
  invoices: InvoiceDraft[];
  activeInvoiceId: string;
  activeCashierName: string;
  tabletMode?: boolean;
  layoutConfig?: LayoutConfig;
  storeName: string;
  storeAddress: string;
  storePhone: string;
  completedSaleSummary: Sale | null;
  onDismissCompletedSale: () => void;
  onReopenCompletedSale: (saleId: string) => void;
  externalFeedback?: { type: 'success' | 'error'; message: string } | null;
  lowStockToast?: string | null;
  onDismissLowStockToast?: () => void;
  externalCustomScan?: { product: Product; token: number } | null;
  onDismissExternalFeedback?: () => void;
  onConsumeExternalCustomScan?: () => void;
  onSelectInvoice: (id: string) => void;
  onCreateInvoice: () => void;
  onCloseInvoice: (id: string) => void;
  onUpdateInvoice: (id: string, updater: (draft: InvoiceDraft) => InvoiceDraft) => void;
  onCompleteSale: (input: {
    invoiceId: string;
    items: CartItem[];
    paymentMethod: PaymentMethod;
    amountTendered: number;
  }) => void;
}

export function PosWorkspace({
  products,
  categories,
  invoices,
  activeInvoiceId,
  activeCashierName,
  tabletMode = false,
  layoutConfig,
  storeName,
  storeAddress,
  storePhone,
  completedSaleSummary,
  onDismissCompletedSale,
  onReopenCompletedSale,
  externalFeedback = null,
  lowStockToast = null,
  onDismissLowStockToast,
  externalCustomScan = null,
  onDismissExternalFeedback,
  onConsumeExternalCustomScan,
  onSelectInvoice,
  onCreateInvoice,
  onCloseInvoice,
  onUpdateInvoice,
  onCompleteSale,
}: PosWorkspaceProps) {
  const activeInvoice =
    invoices.find((inv) => inv.id === activeInvoiceId) ?? invoices[0];

  const categoryList =
    categories && categories.length > 0 ? categories : [...PET_CATEGORIES];

  const [barcodeOrSearch, setBarcodeOrSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'ALL' | PetCategory>('ALL');

  const [toastFeedback, setToastFeedback] = useState<{
    id: number;
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  const [customWeightPrompt, setCustomWeightPrompt] = useState<{
    product: Product;
    mode: 'add' | 'edit';
  } | null>(null);
  const [customEntryMode, setCustomEntryMode] = useState<'price' | 'weight'>('price');
  const [priceInput, setPriceInput] = useState('');
  const [weightUnit, setWeightUnit] = useState<'g' | 'kg'>('g');
  const [weightInput, setWeightInput] = useState('500');
  const [customWeightError, setCustomWeightError] = useState<string | null>(null);

  // Unregistered Custom Item Modal
  const [showUnregisteredModal, setShowUnregisteredModal] = useState(false);
  const [unregName, setUnregName] = useState('');
  const [unregPrice, setUnregPrice] = useState('');
  const [unregWeight, setUnregWeight] = useState('');
  const [unregWeightUnit, setUnregWeightUnit] = useState<'g' | 'kg'>('g');
  const [unregQty, setUnregQty] = useState('');
  const [unregError, setUnregError] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const cashInputRef = useRef<HTMLInputElement>(null);
  const menuScrollPaneRef = useRef<HTMLDivElement>(null);
  const invoicePaneRef = useRef<HTMLDivElement>(null);
  const doneButtonRef = useRef<HTMLButtonElement>(null);
  const priceInputRef = useRef<HTMLInputElement>(null);
  const weightInputRef = useRef<HTMLInputElement>(null);

  const [highlightedProductId, setHighlightedProductId] = useState<string | null>(
    null,
  );
  const highlightedProductIdRef = useRef<string | null>(null);
  const navigatedWithArrowsRef = useRef<boolean>(false);
  const [invoiceFocusActive, setInvoiceFocusActive] = useState<boolean>(false);
  const [selectedInvoiceRowIdx, setSelectedInvoiceRowIdx] = useState<number>(0);

  const [cashInputLocal, setCashInputLocal] = useState<string>(
    activeInvoice.cashTenderedInput,
  );
  const cashInputLocalRef = useRef<string>(activeInvoice.cashTenderedInput);
  const cashEditingInvoiceIdRef = useRef<string>(activeInvoice.id);
  const cashFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cashDirtyLocalRef = useRef<boolean>(false);

  const customWeightPromptRef = useRef(customWeightPrompt);
  customWeightPromptRef.current = customWeightPrompt;
  const completedSaleSummaryRef = useRef(completedSaleSummary);
  completedSaleSummaryRef.current = completedSaleSummary;
  const tabletModeRef = useRef(tabletMode);
  tabletModeRef.current = tabletMode;

  const focusSearchInput = (selectText = false) => {
    if (tabletModeRef.current) return;
    requestAnimationFrame(() => {
      if (
        tabletModeRef.current ||
        customWeightPromptRef.current ||
        completedSaleSummaryRef.current
      ) {
        return;
      }
      if (document.activeElement?.closest('[role="dialog"]')) return;
      setInvoiceFocusActive(false);
      searchInputRef.current?.focus();
      if (selectText) {
        searchInputRef.current?.select();
      }
    });
  };

  useEffect(() => {
    highlightedProductIdRef.current = highlightedProductId;
  }, [highlightedProductId]);

  const flushCashToInvoice = (invoiceId?: string) => {
    if (cashFlushTimerRef.current) {
      clearTimeout(cashFlushTimerRef.current);
      cashFlushTimerRef.current = null;
    }
    if (!cashDirtyLocalRef.current) return;
    cashDirtyLocalRef.current = false;
    const targetId = invoiceId ?? cashEditingInvoiceIdRef.current;
    const val = cashInputLocalRef.current;
    onUpdateInvoice(targetId, (inv) =>
      inv.cashTenderedInput === val ? inv : { ...inv, cashTenderedInput: val },
    );
  };

  useEffect(() => {
    if (cashEditingInvoiceIdRef.current !== activeInvoice.id) {
      if (cashFlushTimerRef.current) {
        clearTimeout(cashFlushTimerRef.current);
        cashFlushTimerRef.current = null;
      }
      cashDirtyLocalRef.current = false;
      cashEditingInvoiceIdRef.current = activeInvoice.id;
      cashInputLocalRef.current = activeInvoice.cashTenderedInput;
      setCashInputLocal(activeInvoice.cashTenderedInput);
      return;
    }
    if (
      !cashDirtyLocalRef.current &&
      activeInvoice.cashTenderedInput !== cashInputLocalRef.current
    ) {
      cashInputLocalRef.current = activeInvoice.cashTenderedInput;
      setCashInputLocal(activeInvoice.cashTenderedInput);
    }
  }, [activeInvoice.id, activeInvoice.cashTenderedInput]);

  useEffect(() => {
    const handleOfflineCapture = () => {
      flushCashToInvoice();
    };
    window.addEventListener('offline', handleOfflineCapture, { capture: true });
    return () => {
      window.removeEventListener('offline', handleOfflineCapture, { capture: true });
      if (cashFlushTimerRef.current) {
        clearTimeout(cashFlushTimerRef.current);
        cashFlushTimerRef.current = null;
      }
    };
  }, []);

  const showToast = (type: 'success' | 'error', message: string) => {
    const id = Date.now();
    setToastFeedback({ id, type, message });
    setTimeout(() => {
      setToastFeedback((curr) => (curr?.id === id ? null : curr));
    }, 3200);
  };

  useEffect(() => {
    if (tabletModeRef.current) return;
    const timer = setTimeout(() => {
      if (
        !tabletModeRef.current &&
        !customWeightPromptRef.current &&
        !completedSaleSummaryRef.current
      ) {
        searchInputRef.current?.focus();
      }
    }, 40);
    return () => clearTimeout(timer);
  }, []);

  const prevCompletedSaleIdRef = useRef<string | null>(null);
  useEffect(() => {
    const prevId = prevCompletedSaleIdRef.current;
    const currId = completedSaleSummary?.id ?? null;
    prevCompletedSaleIdRef.current = currId;
    if (currId && currId !== prevId) {
      if (!tabletModeRef.current) {
        setTimeout(() => {
          doneButtonRef.current?.focus();
        }, 25);
      }
    } else if (!currId && prevId) {
      focusSearchInput();
    }
  }, [completedSaleSummary]);

  const wasCustomModalOpenRef = useRef<boolean>(false);
  useEffect(() => {
    const isOpen = Boolean(customWeightPrompt);
    const wasOpen = wasCustomModalOpenRef.current;
    wasCustomModalOpenRef.current = isOpen;
    if (wasOpen && !isOpen) {
      focusSearchInput();
    }
  }, [customWeightPrompt]);

  const openCustomWeightPrompt = (product: Product, mode: 'add' | 'edit') => {
    setCheckoutError(null);
    setCustomWeightError(null);
    setCustomEntryMode('price');
    if (mode === 'edit') {
      const existing = activeInvoice.items.find((i) => i.productId === product.id);
      if (existing) {
        setPriceInput(String(roundMoney(existing.unitPrice * existing.quantity)));
        if (Math.round(existing.quantity * 1000) <= 999) {
          setWeightUnit('g');
          setWeightInput(String(Math.round(existing.quantity * 1000)));
        } else {
          setWeightUnit('kg');
          setWeightInput(String(roundQty(existing.quantity)));
        }
      } else {
        setPriceInput('');
        setWeightUnit('g');
        setWeightInput('500');
      }
    } else {
      // Keep default By Price (Rs.) input empty rather than pre-typing 200
      setPriceInput('');
      setWeightUnit('g');
      setWeightInput('500');
    }
    setCustomWeightPrompt({ product, mode });
    if (!tabletModeRef.current) {
      setTimeout(() => {
        priceInputRef.current?.focus();
      }, 20);
    }
  };

  useEffect(() => {
    if (externalCustomScan) {
      openCustomWeightPrompt(externalCustomScan.product, 'add');
      onConsumeExternalCustomScan?.();
    }
  }, [externalCustomScan]);

  const totals = calculateCartTotals(activeInvoice.items);

  const addStandardProductToInvoice = (product: Product, viaScan = false) => {
    setCheckoutError(null);
    if (product.stock <= 0) {
      playErrorSound();
      showToast('error', `${product.name} out of stock`);
      return;
    }

    const existing = activeInvoice.items.find(
      (item) => item.productId === product.id,
    );
    if (existing && existing.quantity + 1 > product.stock) {
      playErrorSound();
      showToast('error', `Max stock (${product.stock}) for ${product.name}`);
      return;
    }

    onUpdateInvoice(activeInvoice.id, (inv) => {
      const match = inv.items.find((i) => i.productId === product.id);
      if (match) {
        return {
          ...inv,
          items: inv.items.map((i) =>
            i.productId === product.id ? { ...i, quantity: i.quantity + 1 } : i,
          ),
        };
      }
      return {
        ...inv,
        items: [
          ...inv.items,
          {
            productId: product.id,
            barcode: product.barcode,
            name: product.name,
            unitPrice: product.price,
            quantity: 1,
            category: product.category,
            isCustomQuantity: false,
          },
        ],
      };
    });

    if (viaScan) {
      playScanSound();
    } else {
      playAddSound();
    }
    showToast(
      'success',
      `Added ${product.name} · ${formatCurrency(product.price)} (${activeInvoice.label})`,
    );
    focusSearchInput();
  };

  const handleSelectProductForInvoice = (product: Product, viaScan = false) => {
    setHighlightedProductId(product.id);
    if (product.stock <= 0) {
      playErrorSound();
      showToast('error', `${product.name} out of stock`);
      focusSearchInput();
      return;
    }
    if (product.isCustomQuantity) {
      playActionSound();
      openCustomWeightPrompt(product, 'add');
      return;
    }
    addStandardProductToInvoice(product, viaScan);
  };

  const searchQ = barcodeOrSearch.trim().toLowerCase();
  const matchesQuery = (p: Product) =>
    !searchQ ||
    p.name.toLowerCase().includes(searchQ) ||
    p.barcode.toLowerCase().includes(searchQ) ||
    p.sku.toLowerCase().includes(searchQ);

  const visibleCategories =
    selectedCategory === 'ALL'
      ? categoryList
      : [selectedCategory];

  const groupedSections = visibleCategories
    .map((cat) => ({
      category: cat,
      items: products.filter((p) => p.category === cat && matchesQuery(p)),
    }))
    .filter((sec) => sec.items.length > 0);

  const selectableProducts = groupedSections
    .flatMap((sec) => sec.items)
    .filter((p) => roundQty(p.stock) > 0);

  useEffect(() => {
    navigatedWithArrowsRef.current = false;
    const firstId = selectableProducts[0]?.id ?? null;
    highlightedProductIdRef.current = firstId;
    setHighlightedProductId(firstId);
  }, [searchQ, selectedCategory]);

  useEffect(() => {
    const curr = highlightedProductIdRef.current;
    if (!curr || !selectableProducts.some((p) => p.id === curr)) {
      const firstId = selectableProducts[0]?.id ?? null;
      highlightedProductIdRef.current = firstId;
      setHighlightedProductId(firstId);
    }
  }, [products]);

  const moveMenuHighlight = (dir: 'left' | 'right' | 'up' | 'down') => {
    const pane = menuScrollPaneRef.current;
    if (!pane) return;
    const btns = Array.from(
      pane.querySelectorAll<HTMLButtonElement>(
        'button[data-menu-product-id]:not(:disabled)',
      ),
    );
    if (btns.length === 0) return;

    const currIdx = Math.max(
      0,
      btns.findIndex((b) => b.dataset.menuProductId === highlightedProductIdRef.current),
    );

    let nextBtn: HTMLButtonElement | undefined;
    if (dir === 'left' || dir === 'right') {
      const nextIdx =
        dir === 'right'
          ? Math.min(btns.length - 1, currIdx + 1)
          : Math.max(0, currIdx - 1);
      nextBtn = btns[nextIdx];
    } else {
      type Entry = { btn: HTMLButtonElement; top: number; centerX: number };
      const entries: Entry[] = btns.map((btn) => {
        const r = btn.getBoundingClientRect();
        return { btn, top: r.top, centerX: r.left + r.width / 2 };
      });

      const rows: Entry[][] = [];
      for (const entry of entries) {
        const lastRow = rows[rows.length - 1];
        if (!lastRow || Math.abs(lastRow[0].top - entry.top) > 28) {
          rows.push([entry]);
        } else {
          lastRow.push(entry);
        }
      }

      const currBtn = btns[currIdx];
      const currRowIdx = rows.findIndex((row) => row.some((e) => e.btn === currBtn));
      const safeRowIdx = currRowIdx >= 0 ? currRowIdx : 0;
      const currEntry =
        rows[safeRowIdx].find((e) => e.btn === currBtn) ?? rows[safeRowIdx][0];
      const targetRowIdx =
        dir === 'down'
          ? Math.min(rows.length - 1, safeRowIdx + 1)
          : Math.max(0, safeRowIdx - 1);

      if (targetRowIdx !== safeRowIdx) {
        const targetRow = rows[targetRowIdx];
        let best = targetRow[0];
        let bestDist = Math.abs(best.centerX - currEntry.centerX);
        for (let i = 1; i < targetRow.length; i += 1) {
          const d = Math.abs(targetRow[i].centerX - currEntry.centerX);
          if (d < bestDist) {
            best = targetRow[i];
            bestDist = d;
          }
        }
        nextBtn = best.btn;
      } else {
        nextBtn = currBtn;
      }
    }

    const nextId = nextBtn?.dataset.menuProductId;
    if (nextId) {
      navigatedWithArrowsRef.current = true;
      highlightedProductIdRef.current = nextId;
      setHighlightedProductId(nextId);
      nextBtn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  };

  const handleBarcodeOrSearchChange = (value: string) => {
    navigatedWithArrowsRef.current = false;
    setBarcodeOrSearch(value);
    const q = value.trim().toLowerCase();
    if (!q) return;

    const exactBarcode = products.find((p) => p.barcode.toLowerCase() === q);
    if (exactBarcode) {
      const collision = products.some(
        (p) =>
          p.id !== exactBarcode.id &&
          (p.barcode.toLowerCase().startsWith(q) ||
            p.sku.toLowerCase().startsWith(q)),
      );
      if (!collision) {
        handleSelectProductForInvoice(exactBarcode, true);
        setBarcodeOrSearch('');
      }
    }
  };

  const handleSearchOrScanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = barcodeOrSearch.trim();
    const highlighted =
      selectableProducts.find((p) => p.id === highlightedProductIdRef.current) ??
      selectableProducts[0];

    if (!code) {
      if (highlighted) {
        handleSelectProductForInvoice(highlighted, false);
      }
      return;
    }

    if (!navigatedWithArrowsRef.current) {
      const exact = findProductByBarcodeOrSku(products, code);
      if (exact) {
        handleSelectProductForInvoice(exact, true);
        setBarcodeOrSearch('');
        return;
      }
    }

    if (highlighted) {
      handleSelectProductForInvoice(highlighted, false);
      setBarcodeOrSearch('');
      return;
    }

    playErrorSound();
    showToast('error', `No match for "${code}"`);
    focusSearchInput(true);
  };

  const openUnregisteredItemModal = () => {
    playActionSound();
    setUnregName('');
    setUnregPrice('');
    setUnregWeight('');
    setUnregWeightUnit('g');
    setUnregQty('');
    setUnregError(null);
    setShowUnregisteredModal(true);
  };

  const handleAddUnregisteredItem = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedPrice = unregPrice.trim() ? Number.parseFloat(unregPrice) : null;
    const parsedWeight = unregWeight.trim() ? Number.parseFloat(unregWeight) : null;
    const parsedQty = unregQty.trim() ? Number.parseFloat(unregQty) : null;

    const item = buildCustomUnregisteredCartItem({
      name: unregName.trim() || undefined,
      price: parsedPrice,
      weight: parsedWeight,
      weightUnit: unregWeightUnit,
      quantity: parsedQty,
    });

    if (!item) {
      playErrorSound();
      setUnregError('Fill at least one field: Price, Weight, or Quantity');
      return;
    }

    setCheckoutError(null);
    onUpdateInvoice(activeInvoice.id, (inv) => ({
      ...inv,
      items: [...inv.items, item],
    }));

    playAddSound();
    showToast(
      'success',
      `Added ${item.name} · ${formatCurrency(roundMoney(item.unitPrice * item.quantity))}`,
    );
    setShowUnregisteredModal(false);
    focusSearchInput();
  };

  const parsedPriceNum = Number.parseFloat(priceInput);
  const priceComputed = customWeightPrompt
    ? computeWeightFromTargetPrice(
        customWeightPrompt.product,
        Number.isFinite(parsedPriceNum) ? parsedPriceNum : 0,
      )
    : { unitPricePerKg: 1, quantityKg: 0, grams: 0, lineTotal: 0 };

  const parsedCustomWeightNum = Number.parseFloat(weightInput);
  const requestedWeightKg =
    Number.isFinite(parsedCustomWeightNum) && parsedCustomWeightNum > 0
      ? roundQty(
          weightUnit === 'g'
            ? parsedCustomWeightNum / 1000
            : parsedCustomWeightNum,
        )
      : 0;

  const requestedCustomKg =
    customEntryMode === 'price' ? priceComputed.quantityKg : requestedWeightKg;

  const roundPreciseKg = (v: number) =>
    Math.round((v + Number.EPSILON) * 1000000) / 1000000;

  const handleConfirmCustomWeight = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customWeightPrompt) return;

    const { product, mode } = customWeightPrompt;
    if (requestedCustomKg <= 0) {
      playErrorSound();
      setCustomWeightError(
        customEntryMode === 'price'
          ? 'Amount must exceed Rs. 0'
          : 'Weight must exceed 0',
      );
      return;
    }

    const existing = activeInvoice.items.find((i) => i.productId === product.id);
    const finalKg =
      mode === 'edit'
        ? requestedCustomKg
        : roundPreciseKg((existing?.quantity ?? 0) + requestedCustomKg);

    if (finalKg > roundQty(product.stock) + 0.0005) {
      playErrorSound();
      setCustomWeightError(`Only ${roundQty(product.stock)} kg left`);
      return;
    }

    const { unitPricePerKg } = computeCustomWeightPrice(product, finalKg);

    onUpdateInvoice(activeInvoice.id, (inv) => {
      const match = inv.items.find((i) => i.productId === product.id);
      if (match) {
        return {
          ...inv,
          items: inv.items.map((i) =>
            i.productId === product.id
              ? {
                  ...i,
                  quantity: finalKg,
                  unitPrice: unitPricePerKg,
                  isCustomQuantity: true,
                  customUnitKg: product.customUnitKg ?? 1,
                }
              : i,
          ),
        };
      }
      return {
        ...inv,
        items: [
          ...inv.items,
          {
            productId: product.id,
            barcode: product.barcode,
            name: product.name,
            unitPrice: unitPricePerKg,
            quantity: finalKg,
            category: product.category,
            isCustomQuantity: true,
            customUnitKg: product.customUnitKg ?? 1,
          },
        ],
      };
    });

    playAddSound();
    showToast(
      'success',
      `Added ${product.name} · ${formatCompactWeightLabel(requestedCustomKg)} · ${formatCurrency(
        roundMoney(unitPricePerKg * requestedCustomKg),
      )}`,
    );
    setCustomWeightPrompt(null);
  };

  const updateItemQty = (productId: string, direction: 1 | -1) => {
    setCheckoutError(null);
    const product = products.find((p) => p.id === productId);
    onUpdateInvoice(activeInvoice.id, (inv) => ({
      ...inv,
      items: inv.items
        .map((item) => {
          if (item.productId !== productId) return item;
          const step = item.isCustomQuantity ? 0.1 : 1;
          const nextQty = roundQty(item.quantity + direction * step);
          if (nextQty <= 0) {
            playRemoveSound();
            return null;
          }
          if (product && nextQty > roundQty(product.stock)) {
            playErrorSound();
            showToast('error', `Max stock: ${roundQty(product.stock)} ${product.unit}`);
            return item;
          }
          if (direction > 0) playAddSound();
          else playRemoveSound();
          return { ...item, quantity: nextQty };
        })
        .filter((x): x is CartItem => x !== null),
    }));
  };

  const removeItem = (productId: string) => {
    setCheckoutError(null);
    playRemoveSound();
    onUpdateInvoice(activeInvoice.id, (inv) => ({
      ...inv,
      items: inv.items.filter((i) => i.productId !== productId),
    }));
  };

  const handleClearInvoice = () => {
    setCheckoutError(null);
    playRemoveSound();
    if (cashFlushTimerRef.current) {
      clearTimeout(cashFlushTimerRef.current);
      cashFlushTimerRef.current = null;
    }
    cashDirtyLocalRef.current = false;
    cashInputLocalRef.current = '';
    setCashInputLocal('');
    onUpdateInvoice(activeInvoice.id, (inv) => ({
      ...inv,
      items: [],
      cashTenderedInput: '',
      paymentMethod: 'cash',
    }));
  };

  const isOnline = activeInvoice.paymentMethod === 'online';
  const parsedCashCollected = !isOnline
    ? Number.parseFloat(cashInputLocal) || 0
    : totals.total;
  const returnCash = !isOnline
    ? Math.max(0, roundMoney(parsedCashCollected - totals.total))
    : 0;

  const handleCheckout = () => {
    if (activeInvoice.items.length === 0) {
      playErrorSound();
      setCheckoutError('Invoice is empty');
      return;
    }

    const stockCheck = validateStockForCart(activeInvoice.items, products);
    if (!stockCheck.valid) {
      playErrorSound();
      setCheckoutError(stockCheck.errors[0]);
      return;
    }

    const rawCashStr = cashInputLocalRef.current;
    const latestCashVal = !isOnline ? Number.parseFloat(rawCashStr) || 0 : totals.total;
    const effectiveTendered = isOnline
      ? totals.total
      : rawCashStr.trim() === ''
        ? totals.total
        : latestCashVal;

    if (!isOnline && effectiveTendered < totals.total) {
      playErrorSound();
      setCheckoutError(`Cash < ${formatCurrency(totals.total)}`);
      return;
    }

    if (cashFlushTimerRef.current) {
      clearTimeout(cashFlushTimerRef.current);
      cashFlushTimerRef.current = null;
    }
    cashDirtyLocalRef.current = false;

    onCompleteSale({
      invoiceId: activeInvoice.id,
      items: activeInvoice.items,
      paymentMethod: activeInvoice.paymentMethod,
      amountTendered: effectiveTendered,
    });

    setCheckoutError(null);
  };

  const posKeyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  posKeyHandlerRef.current = (e: KeyboardEvent) => {
    if (document.querySelector('[aria-labelledby="keyboard-shortcuts-title"]')) {
      return;
    }

    if (showUnregisteredModal) {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowUnregisteredModal(false);
      }
      return;
    }

    if (completedSaleSummary) {
      if (e.key === 'Escape') {
        e.preventDefault();
        playActionSound();
        onDismissCompletedSale();
        return;
      }
      if (e.key === 'Enter') {
        const activeTag = document.activeElement?.tagName;
        if (activeTag !== 'BUTTON') {
          e.preventDefault();
          playActionSound();
          onDismissCompletedSale();
        }
        return;
      }
      if (e.key.toLowerCase() === 'r' && (e.altKey || document.activeElement?.tagName !== 'INPUT')) {
        e.preventDefault();
        onReopenCompletedSale(completedSaleSummary.id);
        return;
      }
      if (e.key.toLowerCase() === 'p' && (e.altKey || document.activeElement?.tagName !== 'INPUT')) {
        e.preventDefault();
        void downloadReceiptPdf(completedSaleSummary, {
          storeName,
          storeAddress,
          storePhone,
        });
      }
      return;
    }

    if (customWeightPrompt) {
      if (e.key === 'Escape') {
        e.preventDefault();
        setCustomWeightPrompt(null);
        return;
      }
      if (e.key === 'F2' || (e.altKey && e.key.toLowerCase() === 'm')) {
        e.preventDefault();
        playActionSound();
        const nextMode = customEntryMode === 'price' ? 'weight' : 'price';
        setCustomEntryMode(nextMode);
        setCustomWeightError(null);
        if (!tabletModeRef.current) {
          setTimeout(() => {
            const targetRef = nextMode === 'price' ? priceInputRef : weightInputRef;
            targetRef.current?.focus();
            targetRef.current?.select();
          }, 15);
        }
        return;
      }
      if (customEntryMode === 'weight' && e.altKey && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        setWeightUnit('g');
        return;
      }
      if (customEntryMode === 'weight' && e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setWeightUnit('kg');
      }
      return;
    }

    if (e.key === 'F2') {
      e.preventDefault();
      if (!tabletModeRef.current) {
        focusSearchInput(true);
      }
      return;
    }

    if (
      e.key === 'F4' ||
      (e.altKey && e.key.toLowerCase() === 'c') ||
      (e.ctrlKey && e.key === 'Enter')
    ) {
      e.preventDefault();
      if (isOnline) {
        onUpdateInvoice(activeInvoice.id, (inv) => ({
          ...inv,
          paymentMethod: 'cash',
        }));
      }
      setInvoiceFocusActive(false);
      if (!tabletModeRef.current) {
        setTimeout(() => {
          cashInputRef.current?.focus();
          cashInputRef.current?.select();
        }, 20);
      }
      return;
    }

    if (e.key === 'F6' || (e.altKey && e.key.toLowerCase() === 'o')) {
      e.preventDefault();
      playActionSound();
      onUpdateInvoice(activeInvoice.id, (inv) => ({
        ...inv,
        paymentMethod: inv.paymentMethod === 'online' ? 'cash' : 'online',
      }));
      setCheckoutError(null);
      return;
    }

    if (e.key === 'F7' || (e.altKey && e.key.toLowerCase() === 'n')) {
      e.preventDefault();
      playActionSound();
      flushCashToInvoice(activeInvoice.id);
      onCreateInvoice();
      focusSearchInput();
      return;
    }

    if (
      (e.altKey && (e.key === '[' || e.key === ']')) ||
      e.key === 'PageUp' ||
      e.key === 'PageDown'
    ) {
      if (invoices.length > 1) {
        e.preventDefault();
        const currIdx = Math.max(
          0,
          invoices.findIndex((i) => i.id === activeInvoice.id),
        );
        const dir = e.key === '[' || e.key === 'PageUp' ? -1 : 1;
        const nextIdx = (currIdx + dir + invoices.length) % invoices.length;
        playActionSound();
        flushCashToInvoice(activeInvoice.id);
        onSelectInvoice(invoices[nextIdx].id);
        setCheckoutError(null);
        focusSearchInput();
      }
      return;
    }

    if (e.key === 'F8') {
      e.preventDefault();
      handleCheckout();
      return;
    }

    if (e.key === 'F9' || (e.altKey && e.key.toLowerCase() === 'g')) {
      e.preventDefault();
      const cats: Array<'ALL' | PetCategory> = ['ALL', ...categoryList];
      const idx = cats.indexOf(selectedCategory);
      const next = cats[(idx + 1) % cats.length];
      playActionSound();
      setSelectedCategory(next);
      focusSearchInput();
      return;
    }

    if (e.altKey && e.key.toLowerCase() === 'i') {
      e.preventDefault();
      if (activeInvoice.items.length > 0) {
        setInvoiceFocusActive(true);
        setSelectedInvoiceRowIdx((prev) =>
          Math.min(prev, activeInvoice.items.length - 1),
        );
        invoicePaneRef.current?.focus();
      }
      return;
    }

    if (e.altKey && e.key === 'Backspace') {
      if (activeInvoice.items.length > 0) {
        e.preventDefault();
        handleClearInvoice();
        focusSearchInput();
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      setInvoiceFocusActive(false);
      focusSearchInput();
      return;
    }

    if (invoiceFocusActive && activeInvoice.items.length > 0) {
      const clampedIdx = Math.max(
        0,
        Math.min(selectedInvoiceRowIdx, activeInvoice.items.length - 1),
      );
      const targetRow = activeInvoice.items[clampedIdx];
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedInvoiceRowIdx(
          Math.min(activeInvoice.items.length - 1, clampedIdx + 1),
        );
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedInvoiceRowIdx(Math.max(0, clampedIdx - 1));
        return;
      }
      if (e.key === '+' || e.key === '=' || e.key === 'ArrowRight') {
        e.preventDefault();
        updateItemQty(targetRow.productId, 1);
        return;
      }
      if (e.key === '-' || e.key === '_' || e.key === 'ArrowLeft') {
        e.preventDefault();
        updateItemQty(targetRow.productId, -1);
        return;
      }
      if (e.key.toLowerCase() === 'e' && targetRow.isCustomQuantity) {
        e.preventDefault();
        const catProd = products.find((p) => p.id === targetRow.productId);
        if (catProd) openCustomWeightPrompt(catProd, 'edit');
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        removeItem(targetRow.productId);
        if (activeInvoice.items.length <= 1) {
          focusSearchInput();
        }
        return;
      }
    }

    const activeEl = document.activeElement as HTMLElement | null;
    const inTextOrCashInput =
      activeEl &&
      (activeEl.tagName === 'INPUT' ||
        activeEl.tagName === 'TEXTAREA' ||
        activeEl.tagName === 'SELECT');

    if (!inTextOrCashInput) {
      if (
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown'
      ) {
        e.preventDefault();
        const dirMap = {
          ArrowLeft: 'left',
          ArrowRight: 'right',
          ArrowUp: 'up',
          ArrowDown: 'down',
        } as const;
        moveMenuHighlight(dirMap[e.key]);
        return;
      }

      if (e.key === 'Enter' && activeEl === document.body) {
        const target =
          selectableProducts.find((p) => p.id === highlightedProductIdRef.current) ??
          selectableProducts[0];
        if (target) {
          e.preventDefault();
          handleSelectProductForInvoice(target, false);
        }
      }
    }
  };

  useEffect(() => {
    const listener = (e: KeyboardEvent) => posKeyHandlerRef.current(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const quickCashNotes = [500, 1000, 2000, 3000, 4000, 5000];

  const activeToast = externalFeedback
    ? {
        key: `ext-${externalFeedback.message}`,
        type: externalFeedback.type,
        message: externalFeedback.message,
        isExternal: true,
      }
    : toastFeedback
      ? {
          key: `loc-${toastFeedback.id}`,
          type: toastFeedback.type,
          message: toastFeedback.message,
          isExternal: false,
        }
      : null;

  return (
    <div className="flex flex-col md:flex-row gap-3 md:h-[calc(100vh-80px)] md:overflow-hidden items-stretch">
      {/* Left Floating Notifications (Low Stock & Action Toasts) */}
      <div className="fixed bottom-4 left-4 z-50 flex flex-col gap-2 max-w-sm">
        {lowStockToast && (
          <div
            role="alert"
            className="animate-toast-left flex items-center gap-2.5 rounded-xl border border-amber-400 bg-amber-50 px-4 py-2.5 text-sm font-bold text-amber-900 shadow-xl"
          >
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span className="truncate">{lowStockToast}</span>
            {onDismissLowStockToast && (
              <button
                type="button"
                onClick={onDismissLowStockToast}
                aria-label="Dismiss low stock alert"
                className="text-amber-700 hover:text-black shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {activeToast && (
          <div
            key={activeToast.key}
            role="status"
            className={`animate-toast-left flex items-center gap-2.5 rounded-xl border px-4 py-2.5 text-sm font-semibold shadow-xl ${
              activeToast.type === 'success'
                ? 'border-slate-200 bg-white text-black'
                : 'border-red-300 bg-red-50 text-red-900'
            }`}
          >
            {activeToast.type === 'success' ? (
              <Check className="w-4 h-4 text-blue-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            )}
            <span className="truncate">{activeToast.message}</span>
            <button
              type="button"
              onClick={() => {
                if (activeToast.isExternal) onDismissExternalFeedback?.();
                else setToastFeedback(null);
              }}
              aria-label="Dismiss notification"
              className="text-slate-500 hover:text-black shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Left/Center Column: Color-Coded Invoice Tabs + Single-Line Categories + Search + Custom + Menu */}
      <section className="flex-1 min-w-0 min-h-0 flex flex-col gap-2">
        {/* Individual Colored Multi-Invoice Tabs */}
        <div
          className="shrink-0 flex items-center gap-1.5 overflow-x-auto pb-0.5"
          role="tablist"
          aria-label="Active invoices"
        >
          {invoices.map((inv, idx) => {
            const isActive = inv.id === activeInvoice.id;
            const palette = getInvoiceTabPalette(inv, idx);
            const itemCount = inv.items.reduce(
              (sum, i) => sum + (i.isCustomQuantity ? 1 : i.quantity),
              0,
            );
            const invTotals = calculateCartTotals(inv.items);
            return (
              <div
                key={inv.id}
                className={`inline-flex items-center rounded-xl border transition-colors shrink-0 ${
                  isActive ? palette.active : palette.inactive
                }`}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => {
                    playActionSound();
                    flushCashToInvoice(activeInvoice.id);
                    onSelectInvoice(inv.id);
                    setCheckoutError(null);
                    focusSearchInput();
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-extrabold whitespace-nowrap"
                >
                  <span>{inv.label}</span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      isActive ? palette.subActive : palette.subInactive
                    }`}
                  >
                    ({itemCount} · {formatCurrency(invTotals.total)})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playActionSound();
                    flushCashToInvoice(activeInvoice.id);
                    onCloseInvoice(inv.id);
                    focusSearchInput();
                  }}
                  aria-label={`Close ${inv.label}`}
                  className={`mr-1 rounded-lg p-1 transition-colors ${
                    isActive ? palette.closeActive : palette.closeInactive
                  }`}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => {
              playActionSound();
              flushCashToInvoice(activeInvoice.id);
              onCreateInvoice();
              focusSearchInput();
            }}
            className="inline-flex items-center gap-1 rounded-xl bg-white border border-slate-200 px-3 py-1.5 text-xs font-bold text-black hover:border-blue-600 hover:text-blue-700 transition-colors whitespace-nowrap shrink-0 shadow-xs"
          >
            <Plus className="w-3.5 h-3.5" />
            New
          </button>
        </div>

        {/* Single-Line Compact Category Filter Bar */}
        <div
          data-testid="pos-category-strip"
          className="shrink-0 flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5"
          role="tablist"
          aria-label={layoutConfig?.categoriesTitle || 'Item categories'}
        >
          {(['ALL', ...categoryList] as const).map((cat) => {
            const active = selectedCategory === cat;
            const Icon = CATEGORY_ICONS[cat] ?? Package;
            const catCount =
              cat === 'ALL'
                ? products.length
                : products.filter((p) => p.category === cat).length;
            return (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  playActionSound();
                  setSelectedCategory(cat);
                  focusSearchInput();
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl bg-white px-2.5 py-1.5 text-left transition-all whitespace-nowrap shrink-0 shadow-xs ${
                  active
                    ? 'border-2 border-blue-600 bg-blue-50/50'
                    : 'border border-slate-200 hover:border-slate-300'
                }`}
              >
                <span
                  className={`h-6 w-6 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </span>
                <span
                  className={`text-[11px] font-extrabold leading-none ${
                    active ? 'text-blue-700' : 'text-black'
                  }`}
                >
                  {cat === 'ALL' ? 'All Menu' : SHORT_CATEGORY_LABEL[cat] ?? cat}
                </span>
                <span className="font-mono text-[10px] font-bold text-slate-500 tabular-nums">
                  {catCount}
                </span>
              </button>
            );
          })}
        </div>

        {/* Barcode / Search Input + Right-side Custom Unregistered Item Button */}
        <div className="shrink-0 flex items-center gap-2">
          <form onSubmit={handleSearchOrScanSubmit} className="relative flex-1 min-w-0">
            <label htmlFor="pos-barcode-search" className="sr-only">
              Barcode or product search
            </label>
            <input
              id="pos-barcode-search"
              ref={searchInputRef}
              type="text"
              value={barcodeOrSearch}
              onFocus={() => setInvoiceFocusActive(false)}
              onChange={(e) => handleBarcodeOrSearchChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.ctrlKey && e.key === 'Enter') {
                  e.preventDefault();
                  return;
                }
                const input = e.currentTarget;
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  moveMenuHighlight('down');
                  return;
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  moveMenuHighlight('up');
                  return;
                }
                if (e.key === 'ArrowRight') {
                  if (
                    navigatedWithArrowsRef.current ||
                    (input.selectionStart === input.value.length &&
                      input.selectionEnd === input.value.length)
                  ) {
                    e.preventDefault();
                    moveMenuHighlight('right');
                  }
                  return;
                }
                if (e.key === 'ArrowLeft') {
                  if (navigatedWithArrowsRef.current || input.value.length === 0) {
                    e.preventDefault();
                    moveMenuHighlight('left');
                  }
                  return;
                }
                if (e.key === 'Escape' && input.value.length > 0) {
                  e.preventDefault();
                  navigatedWithArrowsRef.current = false;
                  setBarcodeOrSearch('');
                }
              }}
              placeholder={
                layoutConfig?.searchPlaceholder ||
                'Barcode / Item (F2) · Arrow keys to jump · Enter to add'
              }
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-4 pr-10 text-sm text-black placeholder:text-slate-400 focus:border-blue-600 focus:outline-none shadow-xs"
            />
            <Search className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
          </form>

          <button
            type="button"
            onClick={openUnregisteredItemModal}
            aria-label="Add custom unregistered item"
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 shadow-xs"
          >
            <Plus className="w-4 h-4" />
            Custom
          </button>
        </div>

        {/* Independent Scrollbar for Menu Grid */}
        <div
          ref={menuScrollPaneRef}
          data-testid="menu-scroll-pane"
          className="flex-1 min-h-0 overflow-y-auto pr-1 pb-2"
        >
          {groupedSections.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white py-12 px-6 text-center text-sm text-slate-500 shadow-xs">
              No items matched
            </div>
          ) : (
            <div className="space-y-3.5">
              {groupedSections.map((section) => (
                <div key={section.category} className="space-y-2">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-1">
                    <h2 className="text-[11px] font-extrabold tracking-wider uppercase text-slate-700">
                      {section.category}
                    </h2>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {section.items.length}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5">
                    {section.items.map((product) => {
                      const outOfStock = roundQty(product.stock) <= 0;
                      const lowStock =
                        roundQty(product.stock) > 0 &&
                        roundQty(product.stock) <= roundQty(product.reorderLevel);
                      const isSelected =
                        !outOfStock && highlightedProductId === product.id;
                      return (
                        <button
                          key={product.id}
                          type="button"
                          data-menu-product-id={product.id}
                          aria-pressed={isSelected}
                          disabled={outOfStock}
                          onClick={() => handleSelectProductForInvoice(product)}
                          className={`group text-left rounded-2xl border overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-45 disabled:cursor-not-allowed transition-all flex flex-col shadow-xs ${
                            isSelected
                              ? 'pos-menu-selected'
                              : 'border-slate-200 bg-white hover:border-blue-500 hover:shadow-md'
                          }`}
                        >
                          <ProductThumb product={product} />
                          <div className="p-2.5 pt-2 flex-1 flex flex-col justify-between gap-2">
                            <h3 className="text-sm font-bold text-black leading-snug line-clamp-2">
                              {product.name}
                            </h3>
                            <div className="flex items-center justify-between gap-1.5">
                              <span
                                className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-semibold truncate ${
                                  outOfStock
                                    ? 'bg-red-50 text-red-700'
                                    : lowStock
                                      ? 'bg-amber-50 text-amber-800'
                                      : isSelected
                                        ? 'bg-white/75 dark:bg-slate-900/60 text-black'
                                        : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                {outOfStock
                                  ? 'Out'
                                  : lowStock
                                    ? `${roundQty(product.stock)}${
                                        product.isCustomQuantity ? 'kg' : ''
                                      } low`
                                    : SHORT_CATEGORY_LABEL[product.category] ?? product.category}
                              </span>
                              <span className="font-mono text-xs sm:text-sm font-extrabold text-black tabular-nums whitespace-nowrap">
                                {formatCurrency(product.price)}
                              </span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Right: Thinner Reserved Area for Active Invoice Panel */}
      <section
        data-testid="invoice-panel-section"
        className="w-full md:w-[376px] lg:w-[404px] shrink-0 md:h-full rounded-2xl border border-slate-200 bg-white p-2.5 flex flex-col gap-2 shadow-sm overflow-hidden"
      >
        <div className="flex-1 min-h-0 flex flex-col gap-2">
          {/* Invoice Header: Logged-in Cashier + Online Payment Tick */}
          <div className="shrink-0 flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5">
            <div className="text-xs font-semibold text-slate-700">
              {layoutConfig?.invoiceCashierLabel || 'Cashier'}:{' '}
              <span className="font-mono font-bold text-black">
                {activeCashierName}
              </span>
            </div>
            <label
              htmlFor="invoice-online-payment"
              className="inline-flex items-center gap-2 cursor-pointer select-none text-xs font-bold text-black"
            >
              <input
                id="invoice-online-payment"
                type="checkbox"
                checked={isOnline}
                onChange={(e) => {
                  playActionSound();
                  const checked = e.target.checked;
                  onUpdateInvoice(activeInvoice.id, (inv) => ({
                    ...inv,
                    paymentMethod: checked ? 'online' : 'cash',
                  }));
                  setCheckoutError(null);
                  focusSearchInput();
                }}
                className="h-4 w-4 rounded border-slate-400 bg-white accent-blue-600"
              />
              Online Payment
            </label>
          </div>

          {/* Independent Scrollbar Line Items Table (No + / - buttons inside invoice rows) */}
          <div
            ref={invoicePaneRef}
            tabIndex={0}
            data-testid="invoice-scroll-pane"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setInvoiceFocusActive(false);
              }
            }}
            className="flex-1 min-h-0 rounded-xl border border-slate-200 bg-white overflow-y-auto focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <table className="w-full text-left border-collapse table-fixed">
              <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
                <tr>
                  <th className="py-2 px-2">Item</th>
                  <th className="py-2 px-1 text-center w-[72px]">Qty</th>
                  <th className="py-2 pr-1.5 pl-1 text-right w-[90px]">Amt</th>
                  <th className="py-2 pr-2 pl-1 text-center w-8"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {activeInvoice.items.length === 0 ? (
                  <tr>
                    <td
                      colSpan={4}
                      className="py-8 px-3 text-center text-sm font-semibold text-slate-500"
                    >
                      {activeInvoice.label} Empty
                    </td>
                  </tr>
                ) : (
                  activeInvoice.items.map((item, rowIdx) => {
                    const catalogProd = products.find(
                      (p) => p.id === item.productId,
                    );
                    const rowSelected =
                      invoiceFocusActive && selectedInvoiceRowIdx === rowIdx;
                    return (
                      <tr
                        key={item.productId}
                        className={rowSelected ? 'bg-blue-50' : 'hover:bg-slate-50'}
                      >
                        <td className="py-2 px-2 min-w-0">
                          <p className="text-xs sm:text-sm font-bold text-black leading-tight line-clamp-2">
                            {item.name}
                          </p>
                          {item.isCustomQuantity && !item.isUnregistered && catalogProd && (
                            <div className="mt-1">
                              <button
                                type="button"
                                onClick={() =>
                                  openCustomWeightPrompt(catalogProd, 'edit')
                                }
                                aria-label={`Edit weight for ${item.name}`}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-bold text-black hover:border-blue-600 hover:bg-blue-600 hover:text-white transition-colors whitespace-nowrap"
                              >
                                <Edit3 className="w-3 h-3 shrink-0" />
                                <span>{formatCompactWeightLabel(item.quantity)}</span>
                              </button>
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-1 text-center font-mono text-xs font-extrabold text-black tabular-nums whitespace-nowrap">
                          {item.isCustomQuantity
                            ? formatCompactWeightLabel(item.quantity)
                            : roundQty(item.quantity)}
                        </td>
                        <td className="py-2 pr-1.5 pl-1 text-right font-mono text-xs font-extrabold text-black tabular-nums whitespace-nowrap">
                          {formatCurrency(roundMoney(item.unitPrice * item.quantity))}
                        </td>
                        <td className="py-2 pr-2 pl-1 text-center">
                          <button
                            type="button"
                            onClick={() => removeItem(item.productId)}
                            aria-label={`Remove ${item.name}`}
                            className="h-6 w-6 rounded-lg bg-red-600 text-white hover:bg-red-700 inline-flex items-center justify-center shrink-0"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Cash Collected & Return Cash Calculation (Quick buttons always shown on Tablet Mode or Cash) */}
          {(!isOnline || tabletMode) && (
            <div className="shrink-0 rounded-xl border border-slate-200 bg-slate-50 p-2 space-y-1.5">
              {!isOnline && (
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="pos-cash-collected"
                    className="text-xs font-bold text-black whitespace-nowrap"
                  >
                    Cash Collected
                  </label>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-xs font-semibold text-slate-600">
                      Rs.
                    </span>
                    <input
                      id="pos-cash-collected"
                      ref={cashInputRef}
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={cashInputLocal}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val !== '' && !/^\d*\.?\d*$/.test(val)) return;
                        cashDirtyLocalRef.current = true;
                        cashInputLocalRef.current = val;
                        setCashInputLocal(val);
                        setCheckoutError(null);

                        if (cashFlushTimerRef.current) {
                          clearTimeout(cashFlushTimerRef.current);
                        }
                        const targetInvId = activeInvoice.id;
                        cashFlushTimerRef.current = setTimeout(() => {
                          cashFlushTimerRef.current = null;
                          cashDirtyLocalRef.current = false;
                          onUpdateInvoice(targetInvId, (inv) =>
                            inv.cashTenderedInput === val
                              ? inv
                              : { ...inv, cashTenderedInput: val },
                          );
                        }, 240);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          e.stopPropagation();
                          handleCheckout();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          flushCashToInvoice(activeInvoice.id);
                          focusSearchInput();
                        }
                      }}
                      onBlur={() => flushCashToInvoice(activeInvoice.id)}
                      placeholder={totals.total > 0 ? totals.total.toFixed(0) : '0'}
                      className="w-28 rounded-lg border border-slate-300 bg-white py-1 px-2 text-right font-mono text-base font-extrabold text-black focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <div
                className="grid grid-cols-3 gap-1.5"
                role="group"
                aria-label="Quick collected cash amounts"
              >
                {quickCashNotes.map((amt) => {
                  const strAmt = String(amt);
                  const isSelected = !isOnline && cashInputLocal.trim() === strAmt;
                  return (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => {
                        playActionSound();
                        if (cashFlushTimerRef.current) {
                          clearTimeout(cashFlushTimerRef.current);
                          cashFlushTimerRef.current = null;
                        }
                        cashDirtyLocalRef.current = false;
                        cashInputLocalRef.current = strAmt;
                        setCashInputLocal(strAmt);
                        setCheckoutError(null);
                        onUpdateInvoice(activeInvoice.id, (inv) => ({
                          ...inv,
                          paymentMethod: 'cash',
                          cashTenderedInput: strAmt,
                        }));
                      }}
                      className={`h-9 rounded-xl border font-mono text-xs sm:text-sm font-extrabold tabular-nums transition-colors ${
                        isSelected
                          ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                          : 'border-slate-300 bg-white text-black hover:bg-blue-600 hover:text-white hover:border-blue-600'
                      }`}
                    >
                      {amt}
                    </button>
                  );
                })}
              </div>

              {!isOnline && (
                <div className="flex items-center justify-between pt-0.5 tabular-nums whitespace-nowrap">
                  <span className="text-xs font-bold uppercase tracking-wide text-slate-600">
                    Return Cash
                  </span>
                  <span className="font-mono text-base font-extrabold text-black">
                    {formatCurrency(returnCash)}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom Bar: Total Left + Close Sale Right */}
        <div className="shrink-0 space-y-1.5 pt-0.5">
          {checkoutError && (
            <p role="alert" className="text-xs font-bold text-red-600">
              {checkoutError}
            </p>
          )}

          <div className="grid grid-cols-12 gap-2 items-stretch">
            <div className="col-span-7 rounded-xl bg-black border border-black px-3 py-2 flex flex-col justify-center overflow-hidden">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-300">
                Total
              </span>
              <span className="font-mono text-lg sm:text-xl font-extrabold text-white tabular-nums leading-tight whitespace-nowrap">
                {formatCurrency(totals.total)}
              </span>
            </div>

            <button
              type="button"
              onClick={handleCheckout}
              disabled={activeInvoice.items.length === 0}
              className="col-span-5 rounded-xl bg-blue-600 px-3 py-2 text-sm sm:text-base font-extrabold text-white hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors shadow-xs"
            >
              {layoutConfig?.closeSaleButtonText || 'Close Sale'}
            </button>
          </div>

          {activeInvoice.items.length > 0 && (
            <button
              type="button"
              onClick={() => {
                handleClearInvoice();
                focusSearchInput();
              }}
              className="w-full rounded-xl border border-red-200 bg-red-50 py-1.5 text-xs font-bold text-red-700 hover:bg-red-600 hover:text-white transition-colors"
            >
              Clear {activeInvoice.label}
            </button>
          )}
        </div>
      </section>

      {/* Custom Weight Popup Modal (Price input starts empty) */}
      {customWeightPrompt && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="custom-weight-modal-title"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white text-black shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 bg-slate-50">
              <div className="flex items-center gap-2.5 min-w-0">
                <Scale className="w-5 h-5 text-blue-600 shrink-0" />
                <h2
                  id="custom-weight-modal-title"
                  className="text-lg font-extrabold text-black truncate"
                >
                  {customWeightPrompt.product.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setCustomWeightPrompt(null)}
                aria-label="Close weight dialog"
                className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 hover:text-black shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmCustomWeight} className="p-5 space-y-4">
              <div className="flex items-center justify-between text-xs text-slate-700 tabular-nums">
                <span>
                  Rate:{' '}
                  <strong className="font-mono text-black">
                    {formatCurrency(customWeightPrompt.product.price)} /{' '}
                    {customWeightPrompt.product.customUnitKg ?? 1} kg
                  </strong>
                </span>
                <span className="font-mono text-slate-700">
                  Stock: {roundQty(customWeightPrompt.product.stock)} kg
                </span>
              </div>

              <div
                className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-100 p-1"
                role="tablist"
                aria-label="Bulk entry mode"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={customEntryMode === 'price'}
                  onClick={() => {
                    playActionSound();
                    setCustomEntryMode('price');
                    setCustomWeightError(null);
                    if (!tabletModeRef.current) {
                      setTimeout(() => {
                        priceInputRef.current?.focus();
                      }, 15);
                    }
                  }}
                  className={`rounded-lg py-2 px-3 text-xs font-extrabold transition-colors ${
                    customEntryMode === 'price'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-black hover:bg-white'
                  }`}
                >
                  By Price (Rs.)
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={customEntryMode === 'weight'}
                  onClick={() => {
                    playActionSound();
                    setCustomEntryMode('weight');
                    setCustomWeightError(null);
                    if (!tabletModeRef.current) {
                      setTimeout(() => {
                        weightInputRef.current?.focus();
                      }, 15);
                    }
                  }}
                  className={`rounded-lg py-2 px-3 text-xs font-extrabold transition-colors ${
                    customEntryMode === 'weight'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-black hover:bg-white'
                  }`}
                >
                  By Weight (kg / g)
                </button>
              </div>

              {customEntryMode === 'price' ? (
                <>
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                    {[100, 200, 250, 300, 500, 750, 1000, 1500].map((amt) => {
                      const strAmt = String(amt);
                      const selected = priceInput.trim() === strAmt;
                      return (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => {
                            playActionSound();
                            setPriceInput(strAmt);
                            setCustomWeightError(null);
                          }}
                          className={`rounded-xl py-3 px-2 font-mono text-sm font-extrabold transition-colors ${
                            selected
                              ? 'bg-blue-600 text-white shadow-xs'
                              : 'border border-slate-200 bg-slate-50 text-black hover:bg-slate-100'
                          }`}
                        >
                          Rs. {amt}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-3">
                    <label
                      htmlFor="custom-price-value-input"
                      className="text-sm font-extrabold text-black whitespace-nowrap"
                    >
                      Amount (Rs.)
                    </label>
                    <input
                      id="custom-price-value-input"
                      ref={priceInputRef}
                      type="text"
                      inputMode="decimal"
                      aria-label="Custom amount in Rupees"
                      placeholder="Enter Rs."
                      required
                      value={priceInput}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val !== '' && !/^\d*\.?\d*$/.test(val)) return;
                        setPriceInput(val);
                        setCustomWeightError(null);
                      }}
                      className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-right font-mono text-lg font-extrabold text-black placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                    {[
                      { label: '100 g', unit: 'g' as const, val: '100' },
                      { label: '250 g', unit: 'g' as const, val: '250' },
                      { label: '450 g', unit: 'g' as const, val: '450' },
                      { label: '500 g', unit: 'g' as const, val: '500' },
                      { label: '1 kg', unit: 'kg' as const, val: '1' },
                      { label: '2 kg', unit: 'kg' as const, val: '2' },
                      { label: '3 kg', unit: 'kg' as const, val: '3' },
                      { label: '5 kg', unit: 'kg' as const, val: '5' },
                    ].map((preset) => {
                      const selected =
                        weightUnit === preset.unit && weightInput === preset.val;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            playActionSound();
                            setWeightUnit(preset.unit);
                            setWeightInput(preset.val);
                            setCustomWeightError(null);
                          }}
                          className={`rounded-xl py-3.5 px-3 font-mono text-base font-extrabold transition-colors ${
                            selected
                              ? 'bg-blue-600 text-white shadow-xs'
                              : 'border border-slate-200 bg-slate-50 text-black hover:bg-slate-100'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-12 gap-2 items-center">
                    <div className="col-span-4 grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (weightUnit === 'kg' && requestedWeightKg > 0) {
                            setWeightInput(String(Math.round(requestedWeightKg * 1000)));
                          }
                          setWeightUnit('g');
                        }}
                        className={`rounded-xl py-2.5 text-sm font-bold ${
                          weightUnit === 'g'
                            ? 'bg-blue-600 text-white'
                            : 'border border-slate-200 bg-slate-100 text-black'
                        }`}
                      >
                        g
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (weightUnit === 'g' && requestedWeightKg > 0) {
                            setWeightInput(String(requestedWeightKg));
                          }
                          setWeightUnit('kg');
                        }}
                        className={`rounded-xl py-2.5 text-sm font-bold ${
                          weightUnit === 'kg'
                            ? 'bg-blue-600 text-white'
                            : 'border border-slate-200 bg-slate-100 text-black'
                        }`}
                      >
                        kg
                      </button>
                    </div>

                    <input
                      id="custom-weight-value-input"
                      ref={weightInputRef}
                      type="text"
                      inputMode="decimal"
                      aria-label="Custom weight value"
                      required
                      value={weightInput}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val !== '' && !/^\d*\.?\d*$/.test(val)) return;
                        setWeightInput(val);
                        setCustomWeightError(null);
                      }}
                      className="col-span-8 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-right font-mono text-lg font-bold text-black focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                </>
              )}

              <div className="rounded-xl bg-slate-100 border border-slate-200 px-4 py-3 flex items-center justify-between tabular-nums">
                <div className="flex flex-col">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Calculated Weight
                  </span>
                  <span
                    data-testid="custom-weight-preview"
                    className="font-mono text-base font-extrabold text-black"
                  >
                    {requestedCustomKg > 0
                      ? formatCompactWeightLabel(requestedCustomKg)
                      : '0g'}
                  </span>
                </div>
                <span
                  data-testid="custom-price-preview"
                  className="font-mono text-2xl font-extrabold text-black"
                >
                  {formatCurrency(
                    computeCustomWeightPrice(
                      customWeightPrompt.product,
                      requestedCustomKg,
                    ).lineTotal,
                  )}
                </span>
              </div>

              {customWeightError && (
                <p role="alert" className="text-xs font-bold text-red-600">
                  {customWeightError}
                </p>
              )}

              <div className="flex justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setCustomWeightPrompt(null)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-black hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-blue-600 px-6 py-2.5 text-sm font-extrabold text-white hover:bg-blue-700"
                >
                  {customWeightPrompt.mode === 'edit' ? 'Update' : 'Add'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Custom Unregistered Item Modal (Price, Weight, Quantity all optional, >=1 required) */}
      {showUnregisteredModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="custom-unregistered-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white text-black shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 bg-slate-50">
              <div className="flex items-center gap-2">
                <Plus className="w-5 h-5 text-blue-600" />
                <h2
                  id="custom-unregistered-title"
                  className="text-base font-extrabold text-black"
                >
                  Add Custom Item
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowUnregisteredModal(false)}
                aria-label="Close custom item modal"
                className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 hover:text-black"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddUnregisteredItem} className="p-5 space-y-4">
              <p className="text-xs font-medium text-slate-600">
                Enter an unregistered item. Fill at least one of Price, Weight, or Quantity.
              </p>

              <div>
                <label
                  htmlFor="unreg-item-name"
                  className="block text-xs font-bold text-slate-800 mb-1"
                >
                  Item Name (optional)
                </label>
                <input
                  id="unreg-item-name"
                  type="text"
                  autoFocus={!tabletMode}
                  value={unregName}
                  onChange={(e) => {
                    setUnregName(e.target.value);
                    setUnregError(null);
                  }}
                  placeholder="Custom Item"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-black placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="unreg-item-price"
                    className="block text-xs font-bold text-slate-800 mb-1"
                  >
                    Price (Rs.) (optional)
                  </label>
                  <input
                    id="unreg-item-price"
                    type="text"
                    inputMode="decimal"
                    value={unregPrice}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v !== '' && !/^\d*\.?\d*$/.test(v)) return;
                      setUnregPrice(v);
                      setUnregError(null);
                    }}
                    placeholder="0.00"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-right font-mono text-sm font-bold text-black placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="unreg-item-qty"
                    className="block text-xs font-bold text-slate-800 mb-1"
                  >
                    Quantity (optional)
                  </label>
                  <input
                    id="unreg-item-qty"
                    type="text"
                    inputMode="decimal"
                    value={unregQty}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v !== '' && !/^\d*\.?\d*$/.test(v)) return;
                      setUnregQty(v);
                      setUnregError(null);
                    }}
                    placeholder="1"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-right font-mono text-sm font-bold text-black placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="unreg-item-weight"
                  className="block text-xs font-bold text-slate-800 mb-1"
                >
                  Weight (optional)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="unreg-item-weight"
                    type="text"
                    inputMode="decimal"
                    value={unregWeight}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v !== '' && !/^\d*\.?\d*$/.test(v)) return;
                      setUnregWeight(v);
                      setUnregError(null);
                    }}
                    placeholder="Weight"
                    className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-right font-mono text-sm font-bold text-black placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                  />
                  <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1">
                    {(['g', 'kg'] as const).map((unit) => (
                      <button
                        key={unit}
                        type="button"
                        onClick={() => setUnregWeightUnit(unit)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                          unregWeightUnit === unit
                            ? 'bg-blue-600 text-white'
                            : 'text-black hover:bg-white'
                        }`}
                      >
                        {unit}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {unregError && (
                <p role="alert" className="text-xs font-bold text-red-600">
                  {unregError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowUnregisteredModal(false)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-black hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-blue-600 px-5 py-2 text-sm font-extrabold text-white hover:bg-blue-700"
                >
                  Add to Invoice
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Post-Close Return Cash Summary Modal */}
      {completedSaleSummary && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sale-complete-title"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white text-black shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 bg-slate-50">
              <div className="flex items-center gap-2">
                <Check className="w-5 h-5 text-blue-600" />
                <h2 id="sale-complete-title" className="text-base font-extrabold text-black">
                  {completedSaleSummary.receiptNumber}
                </h2>
              </div>
              <span className="font-mono text-xs text-slate-600 font-bold">
                JPG Saved
              </span>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto">
              <div className="rounded-xl bg-slate-100 border border-slate-200 p-4 text-center">
                <span className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                  {completedSaleSummary.paymentMethod === 'online'
                    ? 'Online Payment'
                    : 'Return Cash'}
                </span>
                <span className="mt-1 block font-mono text-4xl font-extrabold text-black tabular-nums">
                  {formatCurrency(completedSaleSummary.changeDue)}
                </span>
                <div className="mt-3 pt-2.5 border-t border-slate-200 flex items-center justify-between text-sm font-mono tabular-nums">
                  <span className="text-slate-700">
                    Total: <strong className="text-black">{formatCurrency(completedSaleSummary.total)}</strong>
                  </span>
                  <span className="text-slate-700">
                    Collected:{' '}
                    <strong className="text-black">
                      {formatCurrency(completedSaleSummary.amountTendered)}
                    </strong>
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
                {completedSaleSummary.items.map((item, idx) => (
                  <div
                    key={`${item.productId}-${idx}`}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-black truncate">
                        {item.name}
                      </p>
                      <p className="font-mono text-xs text-slate-600 tabular-nums">
                        {item.isCustomQuantity
                          ? `${formatWeightDisplay(item.quantity)} × ${formatCurrency(item.unitPrice)}/kg`
                          : `${item.quantity} × ${formatCurrency(item.unitPrice)}`}
                      </p>
                    </div>
                    <span className="font-mono font-bold text-black tabular-nums shrink-0">
                      {formatCurrency(item.lineTotal)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
              <button
                type="button"
                onClick={() => onReopenCompletedSale(completedSaleSummary.id)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400 bg-amber-50 px-3.5 py-2.5 text-xs font-extrabold text-amber-900 hover:bg-amber-100 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                Back to Invoice
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void downloadReceiptPdf(completedSaleSummary, {
                      storeName,
                      storeAddress,
                      storePhone,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-bold text-black hover:bg-slate-100 transition-colors"
                >
                  <Download className="w-4 h-4 text-black" />
                  PDF
                </button>
                <button
                  ref={doneButtonRef}
                  type="button"
                  onClick={() => {
                    playActionSound();
                    onDismissCompletedSale();
                  }}
                  className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-extrabold text-white hover:bg-blue-700 transition-colors"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
