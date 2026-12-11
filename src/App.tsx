import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Boxes,
  FileText,
  History,
  Keyboard,
  Monitor,
  Package,
  RefreshCw,
  ShoppingCart,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  CartItem,
  InvoiceDraft,
  PaymentMethod,
  Product,
  Sale,
  StockAdjustment,
  StoreState,
} from './types/pos';
import {
  CASHIER_NAME,
  createInitialStoreState,
  STORE_LOGO_URL,
} from './data/seed';
import {
  applySaleRecordToState,
  applyStockAdjustmentToState,
  calculateCartTotals,
  closeInvoiceTabSafely,
  createEmptyInvoiceDraft,
  deleteProductFromState,
  deleteSaleFromState,
  findProductByBarcodeOrSku,
  formatHeaderClock12h,
  generateReceiptNumber,
  getLowStockProducts,
  reopenSaleAsInvoiceState,
  roundMoney,
  roundQty,
  upsertProductInState,
} from './utils/posLogic';
import {
  adjustStockOnServer,
  checkServerReachable,
  CLIENT_INSTANCE_ID,
  deleteProductOnServer,
  deleteSaleOnServer,
  fetchServerStore,
  isConnectionError,
  recordSaleOnServer,
  reopenSaleOnServer,
  restoreStoreOnServer,
  SHARED_SESSION_ID,
  syncInvoicesOnServer,
  upsertProductOnServer,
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
import { downloadReceiptJpg } from './utils/receiptExport';
import {
  playActionSound,
  playAddSound,
  playErrorSound,
  playRemoveSound,
  playSaleCompleteSound,
  playScanSound,
} from './utils/soundFx';
import { PosWorkspace } from './components/PosWorkspace';
import { HistoryView } from './components/HistoryView';
import { InvoicesView } from './components/InvoicesView';
import { ManagerInventoryView } from './components/ManagerInventoryView';
import { StockManagementView } from './components/StockManagementView';
import { ManagerAnalyticsView } from './components/ManagerAnalyticsView';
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

type ActiveView =
  | 'pos'
  | 'history'
  | 'invoices'
  | 'inventory'
  | 'stock'
  | 'analytics'
  | 'scanner'
  | 'customer';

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

  const [activeView, setActiveView] = useState<ActiveView>(
    initialRoute.isScannerRoute
      ? 'scanner'
      : initialRoute.isCustomerRoute
        ? 'customer'
        : 'pos',
  );

  // Loading splash screen: stays active until network & server reconnect
  const [loadingDone, setLoadingDone] = useState<boolean>(false);
  const [loadProgress, setLoadProgress] = useState<number>(15);
  const [loadingElement, setLoadingElement] = useState<string>('Store Logo & Branding');
  const [bootOfflineWaiting, setBootOfflineWaiting] = useState<boolean>(false);
  const [cachedLogoUrl, setCachedLogoUrl] = useState<string>(STORE_LOGO_URL);
  const [logoImgError, setLogoImgError] = useState<boolean>(false);

  // Live online enforcement lock when connection drops during active session
  const [connectionLost, setConnectionLost] = useState<boolean>(false);
  const [isSyncingRecovery, setIsSyncingRecovery] = useState<boolean>(false);
  const [pendingRecoveryCount, setPendingRecoveryCount] = useState<number>(() =>
    getPendingRecoveryCount(),
  );

  const [storeState, setStoreState] = useState<StoreState>(() =>
    createInitialStoreState(),
  );
  const [completedSaleSummary, setCompletedSaleSummary] = useState<Sale | null>(
    null,
  );
  const [clockNow, setClockNow] = useState<Date>(() => new Date());
  const [showShortcutsModal, setShowShortcutsModal] = useState<boolean>(false);

  useEffect(() => {
    const timer = setInterval(() => {
      setClockNow(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!loadingDone) return;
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
        const viewByDigit: Record<string, ActiveView> = {
          '1': 'pos',
          '2': 'history',
          '3': 'invoices',
          '4': 'inventory',
          '5': 'stock',
          '6': 'analytics',
          '7': 'scanner',
          '8': 'customer',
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

      if (e.key === 'F2' && activeView !== 'pos' && activeView !== 'scanner' && activeView !== 'customer') {
        e.preventDefault();
        playActionSound();
        setActiveView('pos');
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [loadingDone, showShortcutsModal, activeView, handleToggleTheme]);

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
  }, [storeState]);

  useEffect(() => {
    completedSaleSummaryRef.current = completedSaleSummary;
  }, [completedSaleSummary]);

  const refreshPendingCount = useCallback(() => {
    setPendingRecoveryCount(getPendingRecoveryCount());
  }, []);

  const markConnectionLost = useCallback(() => {
    connectionLostRef.current = true;
    setConnectionLost(true);
    refreshPendingCount();
  }, [refreshPendingCount]);

  // Progressive real initialization sequence: stays on Loading Screen until network + server respond
  useEffect(() => {
    let cancelled = false;

    const waitForOnlineOrDelay = (ms: number) =>
      new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          window.removeEventListener('online', onOnline);
          resolve();
        }, ms);
        const onOnline = () => {
          clearTimeout(timer);
          window.removeEventListener('online', onOnline);
          resolve();
        };
        window.addEventListener('online', onOnline);
      });

    const runBootSequence = async () => {
      if (!initialRoute.autostart) {
        setLoadingElement('Store Logo & Branding');
        setLoadProgress(18);
        await Promise.race([
          fetch(STORE_LOGO_URL)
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
            .catch(() => undefined),
          waitForOnlineOrDelay(300),
        ]);
        if (cancelled) return;
      }

      while (!cancelled) {
        const online =
          typeof navigator === 'undefined' ? true : navigator.onLine !== false;
        const reachable = online ? await checkServerReachable(3000) : false;

        if (!online || !reachable) {
          setBootOfflineWaiting(true);
          setLoadingElement('Waiting for network...');
          setLoadProgress(42);
          await waitForOnlineOrDelay(1800);
          continue;
        }

        setBootOfflineWaiting(false);

        if (getPendingRecoveryCount() > 0) {
          setLoadingElement('Syncing saved invoices...');
          setLoadProgress(68);
          const recovery = await flushPendingRecoveryToServer();
          refreshPendingCount();
          if (!recovery.flushed) {
            setBootOfflineWaiting(true);
            setLoadingElement('Waiting for network...');
            setLoadProgress(42);
            await waitForOnlineOrDelay(1800);
            continue;
          }
        }

        try {
          setLoadingElement('POS Database & Catalog');
          setLoadProgress(84);
          const fresh = await fetchServerStore(4500);
          if (cancelled) return;
          setStoreState(fresh);
          setLoadingElement('Shared POS Session');
          setLoadProgress(100);
          if (!initialRoute.autostart) {
            await waitForOnlineOrDelay(160);
          }
          if (!cancelled) {
            setLoadingDone(true);
          }
          return;
        } catch {
          if (cancelled) return;
          setBootOfflineWaiting(true);
          setLoadingElement('Waiting for network...');
          setLoadProgress(42);
          await waitForOnlineOrDelay(1800);
        }
      }
    };

    void runBootSequence();
    return () => {
      cancelled = true;
    };
  }, [initialRoute.autostart, refreshPendingCount]);

  const attemptReconnectAndFlush = useCallback(async () => {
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
  }, [markConnectionLost, refreshPendingCount]);

  // Monitor online/offline browser events and periodic reconnect probes while locked
  useEffect(() => {
    if (!loadingDone) return;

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
  }, [loadingDone, markConnectionLost, attemptReconnectAndFlush]);

  useEffect(() => {
    if (!loadingDone || !connectionLost) return;
    const timer = setInterval(() => {
      void attemptReconnectAndFlush();
    }, 1800);
    return () => clearInterval(timer);
  }, [loadingDone, connectionLost, attemptReconnectAndFlush]);

  const postLiveBroadcast = useCallback(
    (
      payload:
        | { type: 'store:state'; state: StoreState }
        | { type: 'sale:completed'; sale: Sale },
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
      if (connectionLostRef.current) return;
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

  // Connect single shared live POS WebSocket across all tabs/browsers/devices
  useEffect(() => {
    if (!loadingDone || activeView === 'scanner' || activeView === 'customer') return;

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
          reconnectTimer = setTimeout(connect, 1800);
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
    loadingDone,
    activeView,
    handleIncomingMobileScan,
    attemptReconnectAndFlush,
    markConnectionLost,
  ]);

  const handleSelectInvoice = useCallback(
    (id: string) => {
      if (connectionLostRef.current) return;
      setStoreState((prev) => {
        queueInvoiceSync(prev.invoices, id);
        return { ...prev, activeInvoiceId: id };
      });
    },
    [queueInvoiceSync],
  );

  const handleCreateInvoice = useCallback(() => {
    if (connectionLostRef.current) return;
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
      if (connectionLostRef.current) return;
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
      if (connectionLostRef.current) return;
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
      if (connectionLostRef.current) return;
      const curr = storeStateRef.current;
      const now = new Date().toISOString();
      const totals = calculateCartTotals(input.items);

      const newSale: Sale = {
        id: `sale-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        receiptNumber: generateReceiptNumber(curr.sales, now),
        createdAt: now,
        cashierName: CASHIER_NAME,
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
      void downloadReceiptJpg(newSale, {
        storeName: curr.storeName,
        storeAddress: curr.storeAddress,
        storePhone: curr.storePhone,
      });

      setCompletedSaleSummary(newSale);
    },
    [markConnectionLost, postLiveBroadcast, refreshPendingCount],
  );

  const handleReopenSale = useCallback(
    (saleId: string) => {
      if (connectionLostRef.current) return;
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
      if (connectionLostRef.current) return;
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
      if (connectionLostRef.current) return;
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
      if (connectionLostRef.current) return;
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
      if (connectionLostRef.current) return;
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
    [markConnectionLost, refreshPendingCount],
  );

  const handleRestoreStore = useCallback(
    async (restored: StoreState, restoredTheme?: ThemeMode): Promise<void> => {
      if (connectionLostRef.current) {
        throw new Error('Offline: reconnect before restoring backup');
      }
      if (invoiceSyncTimerRef.current) {
        clearTimeout(invoiceSyncTimerRef.current);
        invoiceSyncTimerRef.current = null;
      }
      const saved = await restoreStoreOnServer(restored);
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
    },
    [postLiveBroadcast, refreshPendingCount],
  );

  // Loading Splash Screen with Percentage, Element Name & Offline Blocking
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
            alt="tpmart POS"
            className={`w-24 h-24 rounded-full mx-auto object-cover border-2 bg-white ${
              bootOfflineWaiting ? 'border-amber-500' : 'border-blue-600'
            }`}
          />
          <div>
            <h1 className="text-xl font-extrabold tracking-tight text-black">
              tpmart POS
            </h1>
            <p className="mt-0.5 text-xs font-semibold text-slate-600">
              THARUSHI PET MART
            </p>
          </div>

          <div className="space-y-2 text-left">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span
                className={`font-semibold truncate flex items-center gap-1.5 ${
                  bootOfflineWaiting ? 'text-amber-800' : 'text-slate-800'
                }`}
              >
                {bootOfflineWaiting && (
                  <WifiOff className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                )}
                {loadingElement}
              </span>
              <span
                className={`font-mono font-extrabold tabular-nums shrink-0 ${
                  bootOfflineWaiting ? 'text-amber-800' : 'text-black'
                }`}
              >
                {loadProgress}%
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-slate-200 border border-slate-300 overflow-hidden">
              <div
                style={{ width: `${loadProgress}%` }}
                className={`h-full transition-all duration-200 ${
                  bootOfflineWaiting
                    ? 'bg-amber-500 animate-pulse'
                    : 'bg-blue-600'
                }`}
              />
            </div>
          </div>

          {bootOfflineWaiting && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
              {pendingRecoveryCount > 0
                ? `Network required · ${pendingRecoveryCount} saved`
                : 'Network required'}
            </div>
          )}
        </div>
      </div>
    );
  }

  const connectionLostOverlay = connectionLost ? (
    <div
      className="fixed inset-0 z-[100] bg-black/45 backdrop-blur-sm flex items-center justify-center p-6"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="connection-lost-title"
    >
      <div className="w-full max-w-sm rounded-2xl border border-gray-300 bg-white p-6 shadow-2xl text-center space-y-4">
        <div className="relative w-20 h-20 mx-auto">
          {!logoImgError ? (
            <img
              src={cachedLogoUrl}
              alt="tpmart POS"
              onError={() => setLogoImgError(true)}
              className="w-20 h-20 rounded-full object-cover bg-white border-2 border-amber-500"
            />
          ) : (
            <div className="w-20 h-20 rounded-full bg-gray-100 border-2 border-amber-500 flex items-center justify-center text-amber-700">
              <WifiOff className="w-8 h-8" />
            </div>
          )}
          <span className="absolute -bottom-1 -right-1 h-8 w-8 rounded-full bg-white border border-amber-500 flex items-center justify-center text-amber-700 shadow">
            {isSyncingRecovery ? (
              <RefreshCw className="w-4 h-4 animate-spin text-blue-600" />
            ) : (
              <WifiOff className="w-4 h-4" />
            )}
          </span>
        </div>

        <div className="space-y-1">
          <h2
            id="connection-lost-title"
            className="text-lg font-extrabold text-black"
          >
            {isSyncingRecovery ? 'Syncing...' : 'Connection Lost'}
          </h2>
          <p className="text-xs font-semibold text-amber-800">
            {isSyncingRecovery ? 'Updating server' : 'Reconnecting...'}
          </p>
        </div>

        {pendingRecoveryCount > 0 && (
          <div className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-xs font-bold text-black">
            Saved locally: {pendingRecoveryCount}
          </div>
        )}
      </div>
    </div>
  ) : null;

  if (activeView === 'scanner') {
    return (
      <>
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
        {connectionLostOverlay}
      </>
    );
  }

  if (activeView === 'customer') {
    return (
      <>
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
        {connectionLostOverlay}
      </>
    );
  }

  const lowStockCount = getLowStockProducts(storeState.products).length;

  const navButtons: Array<{
    id: ActiveView;
    label: string;
    icon: typeof ShoppingCart;
    badgeCount?: number;
  }> = [
    { id: 'pos', label: 'POS', icon: ShoppingCart },
    { id: 'history', label: 'History', icon: History },
    { id: 'invoices', label: 'Invoices', icon: FileText },
    { id: 'inventory', label: 'Inventory', icon: Package },
    { id: 'stock', label: 'Stock', icon: Boxes, badgeCount: lowStockCount },
    { id: 'analytics', label: 'Analytics', icon: BarChart3 },
    { id: 'scanner', label: 'Scanner', icon: Smartphone },
    { id: 'customer', label: 'Customer', icon: Monitor },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#f4f7fb] text-black">
      {/* Clean Light Header */}
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white px-3 py-2 shadow-xs">
        <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 shrink-0">
            <img
              src={cachedLogoUrl}
              alt="tpmart POS"
              className="w-8 h-8 rounded-full object-cover bg-white border border-slate-200 shrink-0"
            />
            <span className="text-sm font-extrabold tracking-tight text-black whitespace-nowrap">
              tpmart POS
            </span>
          </div>

          <nav
            className="flex flex-wrap items-center gap-1.5"
            aria-label="Primary navigation"
          >
            {navButtons.map((btn) => {
              const Icon = btn.icon;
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
                  className={`group relative inline-flex items-center justify-center rounded-xl px-2.5 h-8 text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-slate-100 text-black border border-slate-200 hover:bg-slate-200'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="max-w-0 overflow-hidden opacity-0 group-hover:max-w-[100px] group-hover:opacity-100 group-hover:ml-1.5 group-focus-visible:max-w-[100px] group-focus-visible:opacity-100 group-focus-visible:ml-1.5 transition-all duration-150 whitespace-nowrap">
                    {btn.label}
                  </span>
                  {btn.badgeCount !== undefined && btn.badgeCount > 0 && (
                    <span className="ml-1 inline-flex items-center justify-center rounded-sm bg-red-600 px-1 py-0.5 font-mono text-[10px] font-bold text-white tabular-nums leading-none">
                      {btn.badgeCount}
                    </span>
                  )}
                </button>
              );
            })}
            <ThemeSwitch theme={theme} onToggle={handleToggleTheme} />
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
            <span
              data-testid="pos-header-clock"
              aria-label="Current time"
              className="ml-0.5 inline-flex items-center justify-center rounded-xl border border-slate-200 bg-slate-100 px-3 h-8 font-mono text-sm sm:text-base font-extrabold text-black tabular-nums whitespace-nowrap shrink-0"
            >
              {formatHeaderClock12h(clockNow)}
            </span>
          </nav>
        </div>
      </header>

      <main className="flex-1 p-2.5 sm:p-3.5 max-w-[1600px] w-full mx-auto">
        {activeView === 'pos' && (
          <PosWorkspace
            products={storeState.products}
            invoices={storeState.invoices}
            activeInvoiceId={storeState.activeInvoiceId}
            storeName={storeState.storeName}
            storeAddress={storeState.storeAddress}
            storePhone={storeState.storePhone}
            completedSaleSummary={completedSaleSummary}
            onDismissCompletedSale={() => setCompletedSaleSummary(null)}
            onReopenCompletedSale={handleReopenSale}
            externalFeedback={externalScanFeedback}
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
            storeName={storeState.storeName}
            storeAddress={storeState.storeAddress}
            storePhone={storeState.storePhone}
            onRetakeSale={handleReopenSale}
          />
        )}

        {activeView === 'invoices' && (
          <InvoicesView
            sales={storeState.sales}
            storeName={storeState.storeName}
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
            storeState={storeState}
            theme={theme}
            onRestoreStore={handleRestoreStore}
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
            storeState={storeState}
            theme={theme}
            onRestoreStore={handleRestoreStore}
            onNavigateInventory={() => setActiveView('stock')}
          />
        )}
      </main>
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
                { keys: 'Alt+1 .. Alt+8', desc: 'Switch screen tabs' },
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
      {connectionLostOverlay}
    </div>
  );
}
