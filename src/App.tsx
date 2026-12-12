import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Boxes,
  FileText,
  HeartPulse,
  History,
  Keyboard,
  Lock,
  LogOut,
  Monitor,
  Package,
  RefreshCw,
  ShieldAlert,
  ShoppingCart,
  Sliders,
  Smartphone,
  Sparkles,
  Tablet,
  Tag,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  AppNavViewId,
  AuthUser,
  CartItem,
  InvoiceDraft,
  LayoutConfig,
  PaymentMethod,
  Product,
  Sale,
  StockAdjustment,
  StoreState,
} from './types/pos';
import {
  CASHIER_NAME,
  createBlankFormattedStoreState,
  createDefaultLayoutConfig,
  STORE_LOGO_URL,
} from './data/seed';
import {
  applySaleRecordToState,
  applyStockAdjustmentToState,
  calculateCartTotals,
  closeInvoiceTabSafely,
  computeTodaySalesTotal,
  createEmptyInvoiceDraft,
  deleteProductFromState,
  deleteSaleFromState,
  findNewlyLowStockProducts,
  findProductByBarcodeOrSku,
  formatCurrency,
  formatTaskbarClockTime,
  formatTaskbarDate,
  generateReceiptNumber,
  getLowStockProducts,
  getStoreCategories,
  getStorePetTypes,
  reopenSaleAsInvoiceState,
  roundMoney,
  roundQty,
  upsertProductInState,
} from './utils/posLogic';
import {
  adjustStockOnServer,
  checkServerReachable,
  clearAllSalesOnServer,
  CLIENT_INSTANCE_ID,
  deleteProductOnServer,
  deleteSaleOnServer,
  dismissCustomerCompletedOnServer,
  fetchAuthMe,
  fetchServerStore,
  formatMasterDatabaseOnServer,
  isConnectionError,
  logoutSession,
  onUnauthorizedResponse,
  recordSaleOnServer,
  reopenSaleOnServer,
  restoreStoreOnServer,
  saveMaintainConfigOnServer,
  SHARED_SESSION_ID,
  syncInvoicesOnServer,
  upsertProductOnServer,
  verifyAdminPinOnServer,
} from './utils/storeClient';
import {
  clearDirtyInvoicesIfRevisionMatches,
  enqueuePendingOp,
  flushPendingRecoveryToServer,
  getPendingRecoveryCount,
  removeClosedInvoiceFromDirtySnapshot,
  saveDirtyInvoicesSnapshot,
  savePendingOps,
} from './utils/offlineRecovery';
import { exportMasterBackupFile } from './utils/excelBackup';
import { downloadReceiptJpg } from './utils/receiptExport';
import {
  playActionSound,
  playAddSound,
  playErrorSound,
  playRemoveSound,
  playSaleCompleteSound,
  playScanSound,
} from './utils/soundFx';
import { LoginScreen } from './components/LoginScreen';
import { PosWorkspace } from './components/PosWorkspace';
import { HistoryView } from './components/HistoryView';
import { InvoicesView } from './components/InvoicesView';
import { ManagerInventoryView } from './components/ManagerInventoryView';
import { StockManagementView } from './components/StockManagementView';
import { ManagerAnalyticsView } from './components/ManagerAnalyticsView';
import { MaintainView } from './components/MaintainView';
import { MobileScannerPage } from './components/MobileScannerPage';
import { CustomerDisplayView } from './components/CustomerDisplayView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ThemeSwitch } from './components/ThemeSwitch';
import {
  applyThemeToDocument,
  readThemeFromCookie,
  saveThemeToCookie,
  type ThemeMode,
} from './utils/themeCookie';

type AuthStatus = 'checking' | 'unauthenticated' | 'authenticated';

const TABLET_MODE_STORAGE_KEY = 'tpmart_tablet_mode';
const OFFLINE_CACHE_KEY = 'tpmart_offline_store_cache_v1';

const NAV_ICON_MAP: Record<string, typeof ShoppingCart> = {
  ShoppingCart,
  History,
  FileText,
  Package,
  Boxes,
  BarChart3,
  Smartphone,
  Monitor,
  Sliders,
  Tag,
  Sparkles,
  HeartPulse,
};

function readTabletModePreference(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  return window.localStorage.getItem(TABLET_MODE_STORAGE_KEY) === '1';
}

function saveTabletModePreference(enabled: boolean): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(TABLET_MODE_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage error
  }
}

function saveAuthenticatedStoreCache(state: StoreState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(OFFLINE_CACHE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota errors
  }
}

function loadAuthenticatedStoreCache(): StoreState | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(OFFLINE_CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as StoreState;
  } catch {
    return null;
  }
}

function clearAuthenticatedStoreCache(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(OFFLINE_CACHE_KEY);
  } catch {
    // Ignore
  }
}

function parseUrlParams(): {
  isScannerRoute: boolean;
  isCustomerRoute: boolean;
  autostart: boolean;
} {
  if (typeof window === 'undefined') {
    return { isScannerRoute: false, isCustomerRoute: false, autostart: false };
  }
  const params = new URLSearchParams(window.location.search);
  const mode = params.get('mode');
  return {
    isScannerRoute: mode === 'scanner',
    isCustomerRoute: mode === 'customer',
    autostart: params.get('autostart') === '1',
  };
}

export default function App() {
  const initialRoute = parseUrlParams();

  const [theme, setTheme] = useState<ThemeMode>(() => readThemeFromCookie());

  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      saveThemeToCookie(next);
      applyThemeToDocument(next);
      return next;
    });
  }, []);

  const [authStatus, setAuthStatus] = useState<AuthStatus>('checking');
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);

  const [activeView, setActiveView] = useState<AppNavViewId>(
    initialRoute.isScannerRoute
      ? 'scanner'
      : initialRoute.isCustomerRoute
        ? 'customer'
        : 'pos',
  );

  const [tabletMode, setTabletMode] = useState<boolean>(() =>
    readTabletModePreference(),
  );

  const handleToggleTabletMode = useCallback(() => {
    playActionSound();
    setTabletMode((prev) => {
      const next = !prev;
      saveTabletModePreference(next);
      return next;
    });
  }, []);

  const [loadingDone, setLoadingDone] = useState<boolean>(false);
  const [loadProgress, setLoadProgress] = useState<number>(15);
  const [loadingElement, setLoadingElement] = useState<string>('Store Logo & Branding');
  const [cachedLogoUrl, setCachedLogoUrl] = useState<string>(STORE_LOGO_URL);

  const [connectionLost, setConnectionLost] = useState<boolean>(false);
  const [isSyncingRecovery, setIsSyncingRecovery] = useState<boolean>(false);
  const [pendingRecoveryCount, setPendingRecoveryCount] = useState<number>(() =>
    getPendingRecoveryCount(),
  );

  // Neutral initial state until authenticated store fetch completes
  const [storeState, setStoreState] = useState<StoreState>(() =>
    createBlankFormattedStoreState(),
  );
  const [completedSaleSummary, setCompletedSaleSummary] = useState<Sale | null>(
    null,
  );
  const [clockNow, setClockNow] = useState<Date>(() => new Date());
  const [showShortcutsModal, setShowShortcutsModal] = useState<boolean>(false);
  const [lowStockToast, setLowStockToast] = useState<string | null>(null);
  const lowStockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [restoreProgress, setRestoreProgress] = useState<{
    percent: number;
    label: string;
  } | null>(null);

  const [adminPinAction, setAdminPinAction] = useState<'format' | 'clear-sales' | null>(
    null,
  );
  const [adminPinInput, setAdminPinInput] = useState('');
  const [adminPinError, setAdminPinError] = useState<string | null>(null);
  const [adminPinBusy, setAdminPinBusy] = useState(false);

  const [externalScanFeedback, setExternalScanFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [pendingMobileCustomScan, setPendingMobileCustomScan] = useState<{
    product: Product;
    token: number;
  } | null>(null);

  const seenScanIdsRef = useRef<Set<string>>(new Set());
  const storeStateRef = useRef<StoreState>(storeState);
  const invoiceSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightInvoiceSyncCountRef = useRef<number>(0);
  const dirtyRevisionRef = useRef<number>(0);
  const connectionLostRef = useRef<boolean>(false);
  const syncingRecoveryRef = useRef<boolean>(false);
  const completedSaleSummaryRef = useRef<Sale | null>(null);

  useEffect(() => {
    storeStateRef.current = storeState;
    if (authStatus === 'authenticated' && loadingDone) {
      saveAuthenticatedStoreCache(storeState);
    }
  }, [storeState, authStatus, loadingDone]);

  useEffect(() => {
    completedSaleSummaryRef.current = completedSaleSummary;
  }, [completedSaleSummary]);

  useEffect(() => {
    const timer = setInterval(() => {
      setClockNow(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const wipeProtectedStateToLogin = useCallback(() => {
    if (invoiceSyncTimerRef.current) {
      clearTimeout(invoiceSyncTimerRef.current);
      invoiceSyncTimerRef.current = null;
    }
    if (lowStockTimerRef.current) {
      clearTimeout(lowStockTimerRef.current);
      lowStockTimerRef.current = null;
    }
    clearAuthenticatedStoreCache();
    setAuthStatus('unauthenticated');
    setCurrentUser(null);
    setLoadingDone(false);
    setCompletedSaleSummary(null);
    setLowStockToast(null);
    setShowShortcutsModal(false);
    setAdminPinAction(null);
    setRestoreProgress(null);
    setStoreState(createBlankFormattedStoreState());
  }, []);

  // Strict authentication-first session check on mount
  useEffect(() => {
    let cancelled = false;
    const unsub = onUnauthorizedResponse(() => {
      if (!cancelled) {
        wipeProtectedStateToLogin();
      }
    });

    const verifySession = async () => {
      try {
        const res = await fetchAuthMe(4500);
        if (cancelled) return;
        if (res.authenticated && res.user) {
          setCurrentUser(res.user);
          setAuthStatus('authenticated');
        } else {
          wipeProtectedStateToLogin();
        }
      } catch {
        if (!cancelled) {
          wipeProtectedStateToLogin();
        }
      }
    };

    void verifySession();
    return () => {
      cancelled = true;
      unsub();
    };
  }, [wipeProtectedStateToLogin]);

  const handleLoginSuccess = useCallback((user: AuthUser) => {
    setCurrentUser(user);
    setLoadingDone(false);
    setLoadProgress(20);
    setLoadingElement('Syncing POS Session...');
    setAuthStatus('authenticated');
  }, []);

  const handleLogout = useCallback(async () => {
    playActionSound();
    await logoutSession();
    wipeProtectedStateToLogin();
  }, [wipeProtectedStateToLogin]);

  const refreshPendingCount = useCallback(() => {
    setPendingRecoveryCount(getPendingRecoveryCount());
  }, []);

  const markConnectionLost = useCallback(() => {
    connectionLostRef.current = true;
    setConnectionLost(true);
    refreshPendingCount();
  }, [refreshPendingCount]);

  const triggerLowStockNotification = useCallback(
    (prevProducts: Product[], nextProducts: Product[]) => {
      const alerted = findNewlyLowStockProducts(prevProducts, nextProducts);
      if (alerted.length === 0) return;

      const summary =
        alerted.length === 1
          ? `Low stock alert: ${alerted[0].name} (${roundQty(alerted[0].stock)} ${alerted[0].unit} left)`
          : `Low stock alert: ${alerted[0].name} + ${alerted.length - 1} more item(s)`;

      setLowStockToast(summary);
      if (lowStockTimerRef.current) {
        clearTimeout(lowStockTimerRef.current);
      }
      lowStockTimerRef.current = setTimeout(() => {
        setLowStockToast(null);
      }, 5500);
    },
    [],
  );

  // Fetch protected store data ONLY AFTER authentication is verified
  useEffect(() => {
    if (authStatus !== 'authenticated') return;
    let cancelled = false;

    const loadAuthenticatedStore = async () => {
      if (!initialRoute.autostart) {
        setLoadingElement('Store Logo & Branding');
        setLoadProgress(25);
        await fetch(STORE_LOGO_URL)
          .then((r) => (r.ok ? r.blob() : null))
          .then((blob) => {
            if (!blob || cancelled) return;
            const reader = new FileReader();
            reader.onloadend = () => {
              if (!cancelled && typeof reader.result === 'string') {
                setCachedLogoUrl(reader.result);
              }
            };
            reader.readAsDataURL(blob);
          })
          .catch(() => undefined);
      }

      if (cancelled) return;

      const online =
        typeof navigator === 'undefined' ? true : navigator.onLine !== false;
      const reachable = online ? await checkServerReachable(3000) : false;

      if (online && reachable) {
        if (getPendingRecoveryCount() > 0) {
          setLoadingElement('Syncing offline invoices...');
          setLoadProgress(62);
          await flushPendingRecoveryToServer();
          refreshPendingCount();
        }
        try {
          setLoadingElement('POS Database & Catalog');
          setLoadProgress(88);
          const fresh = await fetchServerStore(4500);
          if (cancelled) return;
          connectionLostRef.current = false;
          setConnectionLost(false);
          setStoreState(fresh);
          saveAuthenticatedStoreCache(fresh);
          setLoadProgress(100);
          setLoadingDone(true);
          return;
        } catch (err) {
          if (cancelled) return;
          if (!isConnectionError(err)) {
            return;
          }
        }
      }

      // If authenticated and server temporarily unreachable, allow offline POS using authenticated cache
      const cached = loadAuthenticatedStoreCache();
      if (cached && !cancelled) {
        markConnectionLost();
        setStoreState(cached);
        setLoadProgress(100);
        setLoadingDone(true);
      } else if (!cancelled) {
        // Retry once cleanly
        setTimeout(() => {
          if (!cancelled) {
            void loadAuthenticatedStore();
          }
        }, 1200);
      }
    };

    void loadAuthenticatedStore();
    return () => {
      cancelled = true;
    };
  }, [authStatus, initialRoute.autostart, markConnectionLost, refreshPendingCount]);

  const attemptReconnectAndFlush = useCallback(async () => {
    if (authStatus !== 'authenticated') return;
    if (syncingRecoveryRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      markConnectionLost();
      return;
    }

    const reachable = await checkServerReachable(3000);
    if (!reachable) {
      markConnectionLost();
      return;
    }

    syncingRecoveryRef.current = true;
    setIsSyncingRecovery(true);
    try {
      const { flushed, latestState, resolvedSales } =
        await flushPendingRecoveryToServer();
      refreshPendingCount();
      if (!flushed) {
        markConnectionLost();
        return;
      }

      const fresh = latestState ?? (await fetchServerStore(4500));
      setStoreState(fresh);
      saveAuthenticatedStoreCache(fresh);

      const currSummary = completedSaleSummaryRef.current;
      if (currSummary && resolvedSales.length > 0) {
        const updatedSale = resolvedSales.find((s) => s.id === currSummary.id);
        if (updatedSale) {
          setCompletedSaleSummary(updatedSale);
        }
      }

      connectionLostRef.current = false;
      setConnectionLost(false);
    } catch (err) {
      if (isConnectionError(err)) {
        markConnectionLost();
      }
    } finally {
      syncingRecoveryRef.current = false;
      setIsSyncingRecovery(false);
    }
  }, [authStatus, markConnectionLost, refreshPendingCount]);

  useEffect(() => {
    if (authStatus !== 'authenticated' || !loadingDone) return;

    const handleOffline = () => {
      markConnectionLost();
    };
    const handleOnline = () => {
      void attemptReconnectAndFlush();
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      markConnectionLost();
    }

    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [authStatus, loadingDone, markConnectionLost, attemptReconnectAndFlush]);

  useEffect(() => {
    if (authStatus !== 'authenticated' || !loadingDone) return;
    if (!connectionLost && pendingRecoveryCount === 0) return;
    const timer = setInterval(() => {
      void attemptReconnectAndFlush();
    }, 3000);
    return () => clearInterval(timer);
  }, [
    authStatus,
    loadingDone,
    connectionLost,
    pendingRecoveryCount,
    attemptReconnectAndFlush,
  ]);

  useEffect(() => {
    if (authStatus !== 'authenticated' || !loadingDone) return;
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTextField =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (showShortcutsModal) {
        if (e.key === 'Escape' || e.key === 'Enter') {
          e.preventDefault();
          setShowShortcutsModal(false);
        }
        return;
      }

      if (e.key === '?' && !isTextField && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setShowShortcutsModal(true);
        return;
      }

      if (e.key === 'F1') {
        e.preventDefault();
        setShowShortcutsModal((v) => !v);
        return;
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const viewByDigit: Record<string, AppNavViewId> = {
          '1': 'pos',
          '2': 'history',
          '3': 'invoices',
          '4': 'inventory',
          '5': 'stock',
          '6': 'analytics',
          '7': 'scanner',
          '8': 'customer',
          '9': 'maintain',
        };
        const matchedView = viewByDigit[e.key];
        if (matchedView) {
          e.preventDefault();
          playActionSound();
          setActiveView(matchedView);
          return;
        }
        if (e.key.toLowerCase() === 'd') {
          e.preventDefault();
          handleToggleTheme();
          return;
        }
      }

      if (
        e.key === 'F2' &&
        activeView !== 'pos' &&
        activeView !== 'scanner' &&
        activeView !== 'customer'
      ) {
        e.preventDefault();
        playActionSound();
        setActiveView('pos');
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [authStatus, loadingDone, showShortcutsModal, activeView, handleToggleTheme]);

  const postLiveBroadcast = useCallback(
    (
      payload:
        | { type: 'store:state'; state: StoreState }
        | { type: 'sale:completed'; sale: Sale }
        | { type: 'sale:dismissed' },
    ) => {
      if (typeof BroadcastChannel === 'undefined') return;
      try {
        const ch = new BroadcastChannel('tpmart-pos-live');
        ch.postMessage(payload);
        ch.close();
      } catch {
        // Ignore BroadcastChannel errors
      }
    },
    [],
  );

  const queueInvoiceSync = useCallback(
    (invoices: InvoiceDraft[], activeInvoiceId: string) => {
      const rev = ++dirtyRevisionRef.current;
      saveDirtyInvoicesSnapshot({
        revision: rev,
        invoices,
        activeInvoiceId,
        updatedAt: new Date().toISOString(),
      });
      refreshPendingCount();

      const nextSnapshot: StoreState = {
        ...storeStateRef.current,
        invoices,
        activeInvoiceId,
      };
      postLiveBroadcast({ type: 'store:state', state: nextSnapshot });

      if (invoiceSyncTimerRef.current) {
        clearTimeout(invoiceSyncTimerRef.current);
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        markConnectionLost();
        return;
      }

      invoiceSyncTimerRef.current = setTimeout(() => {
        invoiceSyncTimerRef.current = null;
        inFlightInvoiceSyncCountRef.current += 1;
        void syncInvoicesOnServer(invoices, activeInvoiceId)
          .then(() => {
            clearDirtyInvoicesIfRevisionMatches(rev);
            refreshPendingCount();
          })
          .catch((err) => {
            if (isConnectionError(err)) {
              markConnectionLost();
            }
          })
          .finally(() => {
            inFlightInvoiceSyncCountRef.current = Math.max(
              0,
              inFlightInvoiceSyncCountRef.current - 1,
            );
          });
      }, 250);
    },
    [markConnectionLost, postLiveBroadcast, refreshPendingCount],
  );

  const handleIncomingMobileScan = useCallback(
    (scanId: string, rawCode: string) => {
      if (seenScanIdsRef.current.has(scanId)) return;
      seenScanIdsRef.current.add(scanId);

      const code = rawCode.trim();
      const currState = storeStateRef.current;
      const matched = findProductByBarcodeOrSku(currState.products, code);

      if (!matched) {
        playErrorSound();
        setExternalScanFeedback({
          type: 'error',
          message: `No match "${code}"`,
        });
        return;
      }

      if (matched.stock <= 0) {
        playErrorSound();
        setExternalScanFeedback({
          type: 'error',
          message: `${matched.name} out of stock`,
        });
        return;
      }

      if (matched.isCustomQuantity) {
        playScanSound();
        setPendingMobileCustomScan({ product: matched, token: Date.now() });
        setActiveView('pos');
        return;
      }

      const targetInvoice =
        currState.invoices.find((inv) => inv.id === currState.activeInvoiceId) ??
        currState.invoices[0];

      const existingItem = targetInvoice.items.find(
        (i) => i.productId === matched.id,
      );
      if (existingItem && existingItem.quantity + 1 > matched.stock) {
        playErrorSound();
        setExternalScanFeedback({
          type: 'error',
          message: `Max stock (${matched.stock})`,
        });
        return;
      }

      const nextInvoices = currState.invoices.map((inv) => {
        if (inv.id !== targetInvoice.id) return inv;
        const match = inv.items.find((i) => i.productId === matched.id);
        if (match) {
          return {
            ...inv,
            items: inv.items.map((i) =>
              i.productId === matched.id
                ? { ...i, quantity: i.quantity + 1 }
                : i,
            ),
          };
        }
        return {
          ...inv,
          items: [
            ...inv.items,
            {
              productId: matched.id,
              barcode: matched.barcode,
              name: matched.name,
              unitPrice: matched.price,
              quantity: 1,
              category: matched.category,
              isCustomQuantity: false,
            },
          ],
        };
      });

      const rev = ++dirtyRevisionRef.current;
      saveDirtyInvoicesSnapshot({
        revision: rev,
        invoices: nextInvoices,
        activeInvoiceId: targetInvoice.id,
        updatedAt: new Date().toISOString(),
      });
      refreshPendingCount();

      setStoreState((prev) => ({ ...prev, invoices: nextInvoices }));
      void syncInvoicesOnServer(nextInvoices, targetInvoice.id)
        .then(() => {
          clearDirtyInvoicesIfRevisionMatches(rev);
          refreshPendingCount();
        })
        .catch((err) => {
          if (isConnectionError(err)) {
            markConnectionLost();
          }
        });

      playAddSound();
      setExternalScanFeedback({
        type: 'success',
        message: `Added ${matched.name}`,
      });
    },
    [markConnectionLost, refreshPendingCount],
  );

  // Shared live POS WebSocket (authenticated users only)
  useEffect(() => {
    if (
      authStatus !== 'authenticated' ||
      !loadingDone ||
      activeView === 'scanner' ||
      activeView === 'customer'
    ) {
      return;
    }

    let disposed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let ws: WebSocket | null = null;

    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws?session=${encodeURIComponent(
        SHARED_SESSION_ID,
      )}&role=pos`;
      ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        if (connectionLostRef.current || getPendingRecoveryCount() > 0) {
          void attemptReconnectAndFlush();
        }
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data as string) as {
            type?: string;
            state?: StoreState;
            originClientId?: string;
            scanId?: string;
            code?: string;
          };
          if (msg.type === 'store:state' && msg.state) {
            if (msg.originClientId === CLIENT_INSTANCE_ID) {
              return;
            }
            if (
              syncingRecoveryRef.current ||
              connectionLostRef.current ||
              getPendingRecoveryCount() > 0 ||
              inFlightInvoiceSyncCountRef.current > 0 ||
              invoiceSyncTimerRef.current !== null
            ) {
              if (!syncingRecoveryRef.current && getPendingRecoveryCount() > 0) {
                void attemptReconnectAndFlush();
              }
              return;
            }
            setStoreState(msg.state);
          } else if (msg.type === 'scan:code' && msg.scanId && msg.code) {
            handleIncomingMobileScan(msg.scanId, msg.code);
          }
        } catch {
          // Ignore malformed WS message
        }
      };

      ws.onclose = () => {
        if (!disposed) {
          void checkServerReachable(2000).then((ok) => {
            if (!ok && !disposed) {
              markConnectionLost();
            }
          });
          reconnectTimer = setTimeout(connect, 2200);
        }
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [
    authStatus,
    loadingDone,
    activeView,
    handleIncomingMobileScan,
    attemptReconnectAndFlush,
    markConnectionLost,
  ]);

  const handleSelectInvoice = useCallback(
    (id: string) => {
      setStoreState((prev) => {
        queueInvoiceSync(prev.invoices, id);
        return { ...prev, activeInvoiceId: id };
      });
    },
    [queueInvoiceSync],
  );

  const handleCreateInvoice = useCallback(() => {
    setStoreState((prev) => {
      const nextInv = createEmptyInvoiceDraft(prev.invoices);
      const nextInvoices = [...prev.invoices, nextInv];
      queueInvoiceSync(nextInvoices, nextInv.id);
      return {
        ...prev,
        invoices: nextInvoices,
        activeInvoiceId: nextInv.id,
      };
    });
    setActiveView('pos');
  }, [queueInvoiceSync]);

  const handleCloseInvoice = useCallback(
    (closingId: string) => {
      setStoreState((prev) => {
        const result = closeInvoiceTabSafely(
          prev.invoices,
          prev.activeInvoiceId,
          closingId,
        );
        queueInvoiceSync(result.nextTabs, result.nextActiveId);
        return {
          ...prev,
          invoices: result.nextTabs,
          activeInvoiceId: result.nextActiveId,
        };
      });
    },
    [queueInvoiceSync],
  );

  const handleUpdateInvoice = useCallback(
    (id: string, updater: (draft: InvoiceDraft) => InvoiceDraft) => {
      setStoreState((prev) => {
        const nextInvoices = prev.invoices.map((inv) =>
          inv.id === id ? updater(inv) : inv,
        );
        queueInvoiceSync(nextInvoices, prev.activeInvoiceId);
        return { ...prev, invoices: nextInvoices };
      });
    },
    [queueInvoiceSync],
  );

  const handleCompleteSale = useCallback(
    (input: {
      invoiceId: string;
      items: CartItem[];
      paymentMethod: PaymentMethod;
      amountTendered: number;
    }) => {
      const curr = storeStateRef.current;
      const cashierName =
        currentUser?.username || curr.activeCashierName || CASHIER_NAME;
      const now = new Date().toISOString();
      const totals = calculateCartTotals(input.items);

      const newSale: Sale = {
        id: `sale-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        receiptNumber: generateReceiptNumber(curr.sales, now),
        createdAt: now,
        cashierName,
        items: input.items.map((item) => ({
          productId: item.productId,
          barcode: item.barcode,
          name: item.name,
          category: item.category,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          lineTotal: roundMoney(item.unitPrice * item.quantity),
          isCustomQuantity: item.isCustomQuantity,
          customUnitKg: item.customUnitKg,
          isUnregistered: item.isUnregistered,
        })),
        subtotal: totals.subtotal,
        taxRate: 0,
        taxAmount: 0,
        total: totals.total,
        paymentMethod: input.paymentMethod,
        amountTendered: roundMoney(input.amountTendered),
        changeDue:
          input.paymentMethod === 'cash'
            ? Math.max(0, roundMoney(input.amountTendered - totals.total))
            : 0,
      };

      if (invoiceSyncTimerRef.current) {
        clearTimeout(invoiceSyncTimerRef.current);
        invoiceSyncTimerRef.current = null;
      }
      removeClosedInvoiceFromDirtySnapshot(input.invoiceId);

      const prevProducts = curr.products;
      const nextPreviewState = applySaleRecordToState(curr, newSale);
      triggerLowStockNotification(prevProducts, nextPreviewState.products);

      setStoreState((prev) => {
        const withSale = applySaleRecordToState(prev, newSale);
        const closed = closeInvoiceTabSafely(
          withSale.invoices,
          withSale.activeInvoiceId,
          input.invoiceId,
        );
        return {
          ...withSale,
          invoices: closed.nextTabs,
          activeInvoiceId: closed.nextActiveId,
        };
      });

      postLiveBroadcast({ type: 'sale:completed', sale: newSale });
      void recordSaleOnServer(newSale, input.invoiceId)
        .then(({ state, sale }) => {
          setStoreState(state);
          setCompletedSaleSummary(sale);
          refreshPendingCount();
        })
        .catch((err) => {
          if (isConnectionError(err)) {
            enqueuePendingOp({
              opId: newSale.id,
              type: 'COMPLETE_SALE',
              sale: newSale,
              closedInvoiceId: input.invoiceId,
              createdAt: now,
            });
            markConnectionLost();
          }
        });

      playSaleCompleteSound();
      const receiptName =
        curr.layoutConfig?.receiptShopName || curr.storeName || 'Tharushi Pet Mart';
      void downloadReceiptJpg(newSale, {
        storeName: receiptName,
        storeAddress: curr.storeAddress,
        storePhone: curr.storePhone,
      });

      setCompletedSaleSummary(newSale);
    },
    [
      currentUser?.username,
      markConnectionLost,
      postLiveBroadcast,
      refreshPendingCount,
      triggerLowStockNotification,
    ],
  );

  const handleDismissCompletedSale = useCallback(() => {
    setCompletedSaleSummary(null);
    postLiveBroadcast({ type: 'sale:dismissed' });
    void dismissCustomerCompletedOnServer();
  }, [postLiveBroadcast]);

  const handleReopenSale = useCallback(
    (saleId: string) => {
      playActionSound();
      setCompletedSaleSummary(null);
      setStoreState((prev) => reopenSaleAsInvoiceState(prev, saleId).state);
      setActiveView('pos');
      void reopenSaleOnServer(saleId)
        .then((res) => {
          setStoreState(res.state);
          refreshPendingCount();
        })
        .catch((err) => {
          if (isConnectionError(err)) {
            enqueuePendingOp({
              opId: `reopen-${saleId}-${Date.now()}`,
              type: 'REOPEN_SALE',
              saleId,
              createdAt: new Date().toISOString(),
            });
            markConnectionLost();
          }
        });
    },
    [markConnectionLost, refreshPendingCount],
  );

  const handleDeleteSale = useCallback(
    (saleId: string) => {
      playRemoveSound();
      setStoreState((prev) => deleteSaleFromState(prev, saleId, true));
      void deleteSaleOnServer(saleId)
        .then((next) => {
          setStoreState(next);
          refreshPendingCount();
        })
        .catch((err) => {
          if (isConnectionError(err)) {
            enqueuePendingOp({
              opId: `del-sale-${saleId}-${Date.now()}`,
              type: 'DELETE_SALE',
              saleId,
              createdAt: new Date().toISOString(),
            });
            markConnectionLost();
          }
        });
    },
    [markConnectionLost, refreshPendingCount],
  );

  const handleSaveProduct = useCallback(
    (product: Product) => {
      playAddSound();
      setStoreState((prev) => upsertProductInState(prev, product));
      void upsertProductOnServer(product)
        .then((next) => {
          setStoreState(next);
          refreshPendingCount();
        })
        .catch((err) => {
          if (isConnectionError(err)) {
            enqueuePendingOp({
              opId: `prod-${product.id}-${Date.now()}`,
              type: 'UPSERT_PRODUCT',
              product,
              createdAt: new Date().toISOString(),
            });
            markConnectionLost();
          }
        });
    },
    [markConnectionLost, refreshPendingCount],
  );

  const handleDeleteProduct = useCallback(
    (productId: string) => {
      playRemoveSound();
      setStoreState((prev) => deleteProductFromState(prev, productId));
      void deleteProductOnServer(productId)
        .then((next) => {
          setStoreState(next);
          refreshPendingCount();
        })
        .catch((err) => {
          if (isConnectionError(err)) {
            enqueuePendingOp({
              opId: `del-prod-${productId}-${Date.now()}`,
              type: 'DELETE_PRODUCT',
              productId,
              createdAt: new Date().toISOString(),
            });
            markConnectionLost();
          }
        });
    },
    [markConnectionLost, refreshPendingCount],
  );

  const handleAdjustStock = useCallback(
    (input: { productId: string; delta: number; reason: string }) => {
      const target = storeStateRef.current.products.find(
        (p) => p.id === input.productId,
      );
      if (!target) return;
      const now = new Date().toISOString();
      const newStock = Math.max(0, roundQty(target.stock + input.delta));
      const adjustment: StockAdjustment = {
        id: `adj-${Date.now()}`,
        productId: target.id,
        productName: target.name,
        delta: roundQty(input.delta),
        previousStock: roundQty(target.stock),
        newStock,
        reason: input.reason,
        createdAt: now,
      };
      if (input.delta >= 0) playAddSound();
      else playRemoveSound();

      const prevProducts = storeStateRef.current.products;
      const nextPreviewState = applyStockAdjustmentToState(
        storeStateRef.current,
        adjustment,
      );
      triggerLowStockNotification(prevProducts, nextPreviewState.products);

      setStoreState((prev) => applyStockAdjustmentToState(prev, adjustment));
      void adjustStockOnServer(adjustment)
        .then((next) => {
          setStoreState(next);
          refreshPendingCount();
        })
        .catch((err) => {
          if (isConnectionError(err)) {
            enqueuePendingOp({
              opId: adjustment.id,
              type: 'ADJUST_STOCK',
              adjustment,
              createdAt: now,
            });
            markConnectionLost();
          }
        });
    },
    [markConnectionLost, refreshPendingCount, triggerLowStockNotification],
  );

  const handleSaveMaintain = useCallback(
    async (payload: {
      storeName?: string;
      storeAddress?: string;
      storePhone?: string;
      categories?: string[];
      petTypes?: string[];
      categoryRenames?: Record<string, string>;
      layoutConfig?: LayoutConfig;
      logNote?: string;
    }) => {
      const saved = await saveMaintainConfigOnServer(payload);
      setStoreState(saved);
      postLiveBroadcast({ type: 'store:state', state: saved });
      playAddSound();
    },
    [postLiveBroadcast],
  );

  const handleRestoreProgress = useCallback((percent: number, label: string) => {
    setRestoreProgress({ percent, label });
  }, []);

  const handleRestoreStore = useCallback(
    async (
      restored: StoreState,
      restoredTheme?: ThemeMode,
      onProgress?: (percent: number, label: string) => void,
    ): Promise<void> => {
      setRestoreProgress({ percent: 60, label: 'Uploading restored database to server...' });
      onProgress?.(60, 'Uploading restored database to server...');
      try {
        if (invoiceSyncTimerRef.current) {
          clearTimeout(invoiceSyncTimerRef.current);
          invoiceSyncTimerRef.current = null;
        }
        const saved = await restoreStoreOnServer(restored);
        setRestoreProgress({ percent: 90, label: 'Applying settings & syncing terminals...' });
        onProgress?.(90, 'Applying settings & syncing terminals...');
        if (restoredTheme === 'dark' || restoredTheme === 'light') {
          saveThemeToCookie(restoredTheme);
          applyThemeToDocument(restoredTheme);
          setTheme(restoredTheme);
        }
        savePendingOps([]);
        saveDirtyInvoicesSnapshot(null);
        refreshPendingCount();
        setCompletedSaleSummary(null);
        setStoreState(saved);
        postLiveBroadcast({ type: 'store:state', state: saved });
        playSaleCompleteSound();
        setRestoreProgress({ percent: 100, label: 'Restore complete!' });
        await new Promise((r) => setTimeout(r, 400));
      } finally {
        setRestoreProgress(null);
      }
    },
    [postLiveBroadcast, refreshPendingCount],
  );

  const openAdminPinDialog = useCallback((action: 'format' | 'clear-sales') => {
    setAdminPinAction(action);
    setAdminPinInput('');
    setAdminPinError(null);
  }, []);

  const handleAdminPinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminPinAction) return;
    const pin = adminPinInput.trim();
    if (!pin) {
      setAdminPinError('Enter admin password');
      return;
    }

    setAdminPinBusy(true);
    setAdminPinError(null);
    try {
      await verifyAdminPinOnServer(pin);
      await exportMasterBackupFile(storeStateRef.current, theme);
      const nextState =
        adminPinAction === 'format'
          ? await formatMasterDatabaseOnServer(pin)
          : await clearAllSalesOnServer(pin);

      savePendingOps([]);
      saveDirtyInvoicesSnapshot(null);
      refreshPendingCount();
      setCompletedSaleSummary(null);
      setStoreState(nextState);
      postLiveBroadcast({ type: 'store:state', state: nextState });
      playSaleCompleteSound();
      setAdminPinAction(null);
      setAdminPinInput('');
    } catch (err) {
      playErrorSound();
      setAdminPinError(
        err instanceof Error && err.message ? err.message : 'Incorrect password',
      );
    } finally {
      setAdminPinBusy(false);
    }
  };

  // STRICT AUTH-FIRST GATE: 1. Neutral session check screen (zero protected UI)
  if (authStatus === 'checking') {
    return (
      <main
        className="min-h-screen bg-[#f4f7fb] dark:bg-[#07090d] text-black flex items-center justify-center p-6"
        role="status"
        aria-live="polite"
      >
        <div className="w-full max-w-xs rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#10141c] p-6 shadow-md text-center space-y-3">
          <div className="h-8 w-8 rounded-full border-2 border-blue-600 border-t-transparent animate-spin mx-auto" />
          <p className="text-xs font-bold text-slate-600">
            Checking session...
          </p>
        </div>
      </main>
    );
  }

  // STRICT AUTH-FIRST GATE: 2. Login screen ONLY until authenticated
  if (authStatus === 'unauthenticated' || !currentUser) {
    return <LoginScreen onLoginSuccess={handleLoginSuccess} />;
  }

  // Authenticated loading splash while fetching store DB
  if (!loadingDone) {
    return (
      <div
        className="min-h-screen bg-[#f4f7fb] text-black flex flex-col items-center justify-center p-6"
        role="status"
        aria-live="polite"
      >
        <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-xl space-y-5 text-center">
          <img
            src={cachedLogoUrl}
            alt="Tharushi Pet Mart POS"
            className="w-24 h-24 rounded-full mx-auto object-cover border-2 border-blue-600 bg-white"
          />
          <div>
            <h1 className="text-xl font-extrabold tracking-tight text-black">
              Tharushi Pet Mart POS
            </h1>
            <p className="mt-0.5 text-xs font-semibold text-slate-600">
              Signed in as {currentUser.username}
            </p>
          </div>

          <div className="space-y-2 text-left">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold truncate text-slate-800">
                {loadingElement}
              </span>
              <span className="font-mono font-extrabold tabular-nums shrink-0 text-black">
                {loadProgress}%
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-slate-200 border border-slate-300 overflow-hidden">
              <div
                style={{ width: `${loadProgress}%` }}
                className="h-full bg-blue-600 transition-all duration-200"
              />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (activeView === 'scanner') {
    return (
      <MobileScannerPage
        products={storeState.products}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onSwitchToPos={() => {
          if (typeof window !== 'undefined') {
            const nextUrl = new URL(window.location.href);
            nextUrl.searchParams.delete('mode');
            window.history.replaceState({}, '', nextUrl.toString());
          }
          setActiveView('pos');
        }}
      />
    );
  }

  if (activeView === 'customer') {
    return (
      <CustomerDisplayView
        storeState={storeState}
        onSyncStoreState={setStoreState}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onSwitchToPos={() => {
          if (typeof window !== 'undefined') {
            const nextUrl = new URL(window.location.href);
            nextUrl.searchParams.delete('mode');
            window.history.replaceState({}, '', nextUrl.toString());
          }
          setActiveView('pos');
        }}
      />
    );
  }

  const layoutConfig = storeState.layoutConfig ?? createDefaultLayoutConfig();
  const brandTitle =
    layoutConfig.posBrandName || storeState.storeName || 'Tharushi Pet Mart POS';
  const receiptShopName =
    layoutConfig.receiptShopName || storeState.storeName || 'Tharushi Pet Mart';
  const todaySalesTotal = computeTodaySalesTotal(storeState.sales);
  const lowStockCount = getLowStockProducts(storeState.products).length;
  const activeCashierName =
    currentUser.username || storeState.activeCashierName || CASHIER_NAME;
  const storeCategories = getStoreCategories(storeState);
  const storePetTypes = getStorePetTypes(storeState);

  const visibleNavTabs = layoutConfig.navTabs.filter(
    (tab) => tab.visible || tab.id === 'pos' || tab.id === 'maintain',
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#f4f7fb] text-black">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white px-3 py-1.5 shadow-xs">
        <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 shrink-0">
            <img
              src={cachedLogoUrl}
              alt={brandTitle}
              className="w-8 h-8 rounded-full object-cover bg-white border border-slate-200 shrink-0"
            />
            <span className="text-sm font-extrabold tracking-tight text-black whitespace-nowrap">
              {brandTitle}
            </span>
            <span
              data-testid="pos-today-sales-value"
              className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 font-mono text-xs sm:text-sm font-extrabold text-blue-700 tabular-nums whitespace-nowrap"
            >
              {formatCurrency(todaySalesTotal)}
            </span>
          </div>

          <nav
            className="flex flex-wrap items-center gap-1.5"
            aria-label="Primary navigation"
          >
            {visibleNavTabs.map((btn) => {
              const Icon = NAV_ICON_MAP[btn.icon] ?? ShoppingCart;
              const isActive = activeView === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  aria-label={btn.label}
                  title={btn.label}
                  onClick={() => {
                    playActionSound();
                    setActiveView(btn.id);
                  }}
                  style={
                    isActive
                      ? { backgroundColor: btn.color || '#2563eb', color: '#ffffff' }
                      : undefined
                  }
                  className={`group relative inline-flex items-center justify-center rounded-xl px-2.5 h-8 text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'shadow-xs'
                      : 'bg-slate-100 text-black border border-slate-200 hover:bg-slate-200'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="max-w-0 overflow-hidden opacity-0 group-hover:max-w-[100px] group-hover:opacity-100 group-hover:ml-1.5 group-focus-visible:max-w-[100px] group-focus-visible:opacity-100 group-focus-visible:ml-1.5 transition-all duration-150 whitespace-nowrap">
                    {btn.label}
                  </span>
                  {btn.id === 'stock' && lowStockCount > 0 && (
                    <span className="ml-1 inline-flex items-center justify-center rounded-sm bg-red-600 px-1 py-0.5 font-mono text-[10px] font-bold text-white tabular-nums leading-none">
                      {lowStockCount}
                    </span>
                  )}
                </button>
              );
            })}

            {(connectionLost || pendingRecoveryCount > 0) && (
              <button
                type="button"
                onClick={() => void attemptReconnectAndFlush()}
                title="Offline mode active — click to sync queued items"
                className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-2.5 h-8 text-xs font-bold text-amber-900 whitespace-nowrap shrink-0"
              >
                {isSyncingRecovery ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-600" />
                ) : (
                  <WifiOff className="w-3.5 h-3.5 text-amber-700" />
                )}
                <span>
                  {isSyncingRecovery
                    ? 'Syncing...'
                    : pendingRecoveryCount > 0
                      ? `Offline · ${pendingRecoveryCount}`
                      : 'Offline'}
                </span>
              </button>
            )}

            <ThemeSwitch theme={theme} onToggle={handleToggleTheme} />

            <button
              type="button"
              onClick={handleToggleTabletMode}
              aria-pressed={tabletMode}
              aria-label="Tablet mode"
              title="Tablet Mode (prevent auto keyboard focus & show quick cash)"
              className={`group inline-flex items-center justify-center rounded-xl px-2.5 h-8 text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                tabletMode
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'border border-slate-200 bg-slate-100 text-black hover:bg-slate-200'
              }`}
            >
              <Tablet className="w-4 h-4 shrink-0" />
              <span className="max-w-0 overflow-hidden opacity-0 group-hover:max-w-[90px] group-hover:opacity-100 group-hover:ml-1.5 transition-all duration-150 whitespace-nowrap">
                Tablet
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowShortcutsModal(true)}
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
              className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-slate-100 h-8 w-8 text-black hover:bg-slate-200 transition-colors shrink-0"
            >
              <Keyboard className="w-4 h-4" />
            </button>

            <PWAInstallButton compact />

            <button
              type="button"
              onClick={() => void handleLogout()}
              aria-label={`Log out (${activeCashierName})`}
              title={`Sign out (${activeCashierName})`}
              className="group inline-flex items-center justify-center rounded-xl border border-slate-200 bg-slate-100 px-2.5 h-8 text-xs font-bold text-black hover:border-red-300 hover:bg-red-50 hover:text-red-700 transition-colors shrink-0"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span className="max-w-0 overflow-hidden opacity-0 group-hover:max-w-[110px] group-hover:opacity-100 group-hover:ml-1.5 transition-all duration-150 whitespace-nowrap">
                {activeCashierName}
              </span>
            </button>

            {/* Windows Taskbar Style Two-Line Clock */}
            <div
              data-testid="pos-header-clock"
              aria-label="Current time and date"
              className="ml-0.5 inline-flex flex-col items-end justify-center rounded-xl border border-slate-200 bg-slate-100 px-2.5 py-0.5 leading-tight whitespace-nowrap shrink-0"
            >
              <span className="font-sans text-xs font-bold text-black tabular-nums">
                {formatTaskbarClockTime(clockNow)}
              </span>
              <span className="font-sans text-[10px] font-semibold text-slate-600 tabular-nums">
                {formatTaskbarDate(clockNow)}
              </span>
            </div>
          </nav>
        </div>
      </header>

      <main className="flex-1 p-2.5 sm:p-3.5 max-w-[1600px] w-full mx-auto">
        {activeView === 'pos' && (
          <PosWorkspace
            products={storeState.products}
            categories={storeCategories}
            invoices={storeState.invoices}
            activeInvoiceId={storeState.activeInvoiceId}
            activeCashierName={activeCashierName}
            tabletMode={tabletMode}
            layoutConfig={layoutConfig}
            storeName={receiptShopName}
            storeAddress={storeState.storeAddress}
            storePhone={storeState.storePhone}
            completedSaleSummary={completedSaleSummary}
            onDismissCompletedSale={handleDismissCompletedSale}
            onReopenCompletedSale={handleReopenSale}
            externalFeedback={externalScanFeedback}
            lowStockToast={lowStockToast}
            onDismissLowStockToast={() => setLowStockToast(null)}
            externalCustomScan={pendingMobileCustomScan}
            onDismissExternalFeedback={() => setExternalScanFeedback(null)}
            onConsumeExternalCustomScan={() => setPendingMobileCustomScan(null)}
            onSelectInvoice={handleSelectInvoice}
            onCreateInvoice={handleCreateInvoice}
            onCloseInvoice={handleCloseInvoice}
            onUpdateInvoice={handleUpdateInvoice}
            onCompleteSale={handleCompleteSale}
          />
        )}

        {activeView === 'history' && (
          <HistoryView
            sales={storeState.sales}
            storeName={receiptShopName}
            storeAddress={storeState.storeAddress}
            storePhone={storeState.storePhone}
            onRetakeSale={handleReopenSale}
          />
        )}

        {activeView === 'invoices' && (
          <InvoicesView
            sales={storeState.sales}
            products={storeState.products}
            storeName={receiptShopName}
            storeAddress={storeState.storeAddress}
            storePhone={storeState.storePhone}
            onRetakeSale={handleReopenSale}
            onDeleteSale={handleDeleteSale}
          />
        )}

        {activeView === 'inventory' && (
          <ManagerInventoryView
            products={storeState.products}
            stockAdjustments={storeState.stockAdjustments}
            categories={storeCategories}
            petTypes={storePetTypes}
            storeState={storeState}
            theme={theme}
            onRestoreStore={handleRestoreStore}
            onRestoreProgress={handleRestoreProgress}
            onRequestAdminAction={openAdminPinDialog}
            onSaveProduct={handleSaveProduct}
            onDeleteProduct={handleDeleteProduct}
            onAdjustStock={handleAdjustStock}
          />
        )}

        {activeView === 'stock' && (
          <StockManagementView
            products={storeState.products}
            stockAdjustments={storeState.stockAdjustments}
            onSaveProduct={handleSaveProduct}
            onAdjustStock={handleAdjustStock}
          />
        )}

        {activeView === 'analytics' && (
          <ManagerAnalyticsView
            sales={storeState.sales}
            products={storeState.products}
            categories={storeCategories}
            storeState={storeState}
            theme={theme}
            onRestoreStore={handleRestoreStore}
            onRestoreProgress={handleRestoreProgress}
            onRequestAdminAction={openAdminPinDialog}
            onNavigateInventory={() => setActiveView('stock')}
          />
        )}

        {activeView === 'maintain' && (
          <MaintainView
            storeState={storeState}
            theme={theme}
            onSaveMaintain={handleSaveMaintain}
            onRequestAdminAction={openAdminPinDialog}
          />
        )}
      </main>

      {/* Restore Progress Locking Overlay */}
      {restoreProgress && (
        <div
          className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-xs flex items-center justify-center p-6"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="restore-progress-title"
        >
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4 text-center">
            <RefreshCw className="w-8 h-8 text-blue-600 animate-spin mx-auto" />
            <div>
              <h2
                id="restore-progress-title"
                className="text-base font-extrabold text-black"
              >
                Restoring Backup ({restoreProgress.percent}%)
              </h2>
              <p className="mt-1 text-xs font-semibold text-slate-600">
                {restoreProgress.label}
              </p>
            </div>
            <div className="h-3 w-full rounded-full bg-slate-200 overflow-hidden">
              <div
                style={{ width: `${restoreProgress.percent}%` }}
                className="h-full bg-blue-600 transition-all duration-200"
              />
            </div>
            <p className="text-[11px] font-semibold text-slate-500">
              POS locked until restore completes. Do not close window.
            </p>
          </div>
        </div>
      )}

      {/* Admin Password Confirmation Modal (Format DB / Clear Sales + Auto Master Backup) */}
      {adminPinAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-pin-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white text-black shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 bg-slate-50">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-red-600" />
                <h2 id="admin-pin-title" className="text-base font-extrabold text-black">
                  {adminPinAction === 'format'
                    ? 'Format Master Database'
                    : 'Clear All Sales'}
                </h2>
              </div>
              <button
                type="button"
                disabled={adminPinBusy}
                onClick={() => setAdminPinAction(null)}
                aria-label="Close confirmation dialog"
                className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 hover:text-black"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleAdminPinSubmit(e)} className="p-5 space-y-4">
              <p className="text-xs text-slate-700 leading-relaxed">
                {adminPinAction === 'format'
                  ? 'A complete Master Backup (.json with all photos and data) will download automatically first, then all products, sales, and stock movements will be wiped.'
                  : 'A complete Master Backup (.json with all photos and data) will download automatically first, then all recorded sales invoices will be cleared.'}
              </p>

              <div>
                <label
                  htmlFor="admin-pin-input"
                  className="block text-xs font-bold text-slate-800 mb-1"
                >
                  Admin Password
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    id="admin-pin-input"
                    type="password"
                    autoFocus
                    required
                    value={adminPinInput}
                    onChange={(e) => {
                      setAdminPinInput(e.target.value);
                      setAdminPinError(null);
                    }}
                    placeholder="Enter admin password"
                    className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 font-mono text-sm text-black focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              {adminPinError && (
                <p role="alert" className="text-xs font-bold text-red-600">
                  {adminPinError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={adminPinBusy}
                  onClick={() => setAdminPinAction(null)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-black hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={adminPinBusy}
                  className="rounded-xl bg-red-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-red-700 disabled:opacity-60"
                >
                  {adminPinBusy
                    ? 'Backing up & Executing...'
                    : adminPinAction === 'format'
                      ? 'Backup & Format DB'
                      : 'Backup & Clear Sales'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Shortcuts Modal */}
      {showShortcutsModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="keyboard-shortcuts-title"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white text-black shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 bg-slate-50">
              <div className="flex items-center gap-2">
                <Keyboard className="w-4 h-4 text-blue-600" />
                <h2 id="keyboard-shortcuts-title" className="text-base font-extrabold text-black">
                  Keyboard Controls
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowShortcutsModal(false)}
                aria-label="Close shortcuts dialog"
                className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 hover:text-black"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              {[
                { keys: 'F2', desc: 'Focus Barcode / Search' },
                { keys: 'Arrow Keys', desc: 'Move green menu highlight' },
                { keys: 'Enter (Menu/Search)', desc: 'Add highlighted item' },
                { keys: 'Ctrl+Enter / F4 / Alt+C', desc: 'Jump to Cash Collected' },
                { keys: 'Enter (in Cash)', desc: 'Close Sale immediately' },
                { keys: 'F8', desc: 'Close Sale anywhere' },
                { keys: 'F6 / Alt+O', desc: 'Toggle Online Payment' },
                { keys: 'F7 / Alt+N', desc: 'Create New Invoice' },
                { keys: 'Alt+[ / Alt+]', desc: 'Switch invoice tabs' },
                { keys: 'F9 / Alt+G', desc: 'Cycle menu category' },
                { keys: 'Alt+I', desc: 'Edit invoice rows (+ / - / Del)' },
                { keys: 'Alt+1 .. Alt+9', desc: 'Switch screen tabs' },
                { keys: 'Alt+D', desc: 'Toggle Light / Dark mode' },
                { keys: 'Esc', desc: 'Close modal / back to Search' },
              ].map((row) => (
                <div
                  key={row.keys}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                >
                  <span className="text-slate-700 font-semibold">{row.desc}</span>
                  <kbd className="rounded-md border border-slate-300 bg-white px-2 py-0.5 font-mono text-[11px] font-bold text-black whitespace-nowrap shrink-0">
                    {row.keys}
                  </kbd>
                </div>
              ))}
            </div>

            <div className="border-t border-slate-200 bg-slate-50 px-5 py-3 flex justify-end">
              <button
                type="button"
                onClick={() => setShowShortcutsModal(false)}
                className="rounded-xl bg-blue-600 px-5 py-2 text-xs font-extrabold text-white hover:bg-blue-700"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
