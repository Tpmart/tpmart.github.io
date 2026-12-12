import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bone,
  Dog,
  Maximize2,
  Minimize2,
  Package,
  PawPrint,
  QrCode,
  ShoppingBag,
  Smile,
  Sparkles,
  Star,
  Wifi,
} from 'lucide-react';
import type { Product, Sale, StoreState } from '../types/pos';
import { CASHIER_NAME, LANKA_QR_URL, STORE_LOGO_URL } from '../data/seed';
import {
  calculateCartTotals,
  formatCompactWeightLabel,
  formatCurrency,
  roundMoney,
  roundQty,
} from '../utils/posLogic';
import { SHARED_SESSION_ID } from '../utils/storeClient';
import { PWAInstallButton } from './PWAInstallButton';
import { ThemeSwitch } from './ThemeSwitch';
import type { ThemeMode } from '../utils/themeCookie';

interface CustomerDisplayViewProps {
  storeState: StoreState;
  onSyncStoreState: (state: StoreState) => void;
  onSwitchToPos?: () => void;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
}

const IDLE_AMBIENT_PALETTES = [
  {
    orbA: 'bg-blue-500/35',
    orbB: 'bg-indigo-500/30',
    orbC: 'bg-sky-400/30',
    wash: 'from-blue-500/15 via-indigo-400/10 to-sky-400/15',
  },
  {
    orbA: 'bg-purple-500/35',
    orbB: 'bg-pink-500/30',
    orbC: 'bg-violet-400/30',
    wash: 'from-purple-500/15 via-pink-500/10 to-indigo-400/15',
  },
  {
    orbA: 'bg-amber-400/35',
    orbB: 'bg-rose-500/30',
    orbC: 'bg-orange-400/30',
    wash: 'from-amber-400/15 via-orange-400/10 to-rose-400/15',
  },
  {
    orbA: 'bg-cyan-400/35',
    orbB: 'bg-blue-600/30',
    orbC: 'bg-fuchsia-400/30',
    wash: 'from-cyan-400/15 via-blue-500/10 to-fuchsia-400/15',
  },
  {
    orbA: 'bg-rose-400/35',
    orbB: 'bg-indigo-500/30',
    orbC: 'bg-amber-300/30',
    wash: 'from-rose-400/15 via-fuchsia-400/10 to-amber-300/15',
  },
];

export function CustomerDisplayView({
  storeState,
  onSyncStoreState,
  onSwitchToPos,
  theme = 'light',
  onToggleTheme,
}: CustomerDisplayViewProps) {
  const [wsConnected, setWsConnected] = useState(false);
  const [browserOffline, setBrowserOffline] = useState(
    () => typeof navigator !== 'undefined' && navigator.onLine === false,
  );
  const [recentCompletedSale, setRecentCompletedSale] = useState<Sale | null>(
    null,
  );
  const [clockNow, setClockNow] = useState(() => new Date());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [topBarHovered, setTopBarHovered] = useState(false);
  const [qrImgFailed, setQrImgFailed] = useState(false);
  const [ambientIdx, setAmbientIdx] = useState(() =>
    Math.floor(Math.random() * IDLE_AMBIENT_PALETTES.length),
  );
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeInvoice =
    storeState.invoices.find((inv) => inv.id === storeState.activeInvoiceId) ??
    storeState.invoices[0];

  const activeItemsLen = activeInvoice?.items.length ?? 0;
  const activeCashier = storeState.activeCashierName || CASHIER_NAME;
  const layout = storeState.layoutConfig;

  const scheduleDismissToIdle = () => {
    if (dismissTimerRef.current) {
      clearTimeout(dismissTimerRef.current);
    }
    dismissTimerRef.current = setTimeout(() => {
      dismissTimerRef.current = null;
      setRecentCompletedSale(null);
    }, 3000);
  };

  useEffect(() => {
    return () => {
      if (dismissTimerRef.current) {
        clearTimeout(dismissTimerRef.current);
        dismissTimerRef.current = null;
      }
    };
  }, []);

  // Clear post-sale screen immediately if a new order starts receiving items
  useEffect(() => {
    if (activeItemsLen > 0) {
      if (dismissTimerRef.current) {
        clearTimeout(dismissTimerRef.current);
        dismissTimerRef.current = null;
      }
      setRecentCompletedSale(null);
    }
  }, [activeItemsLen]);

  // If browser goes offline, return silently to idle welcome screen instead of showing an offline notice
  useEffect(() => {
    const onOffline = () => {
      setBrowserOffline(true);
      if (dismissTimerRef.current) {
        clearTimeout(dismissTimerRef.current);
        dismissTimerRef.current = null;
      }
      setRecentCompletedSale(null);
    };
    const onOnline = () => {
      setBrowserOffline(false);
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  // Live clock tick
  useEffect(() => {
    const timer = setInterval(() => {
      setClockNow(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Continuously cycle ambient background colors
  useEffect(() => {
    const timer = setInterval(() => {
      setAmbientIdx((prev) => {
        if (IDLE_AMBIENT_PALETTES.length <= 1) return 0;
        let next = Math.floor(Math.random() * IDLE_AMBIENT_PALETTES.length);
        if (next === prev) {
          next = (prev + 1) % IDLE_AMBIENT_PALETTES.length;
        }
        return next;
      });
    }, 4500);
    return () => clearInterval(timer);
  }, []);

  // Track fullscreen changes & Escape back to POS
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && onSwitchToPos) {
        e.preventDefault();
        onSwitchToPos();
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onSwitchToPos]);

  // Fast same-browser BroadcastChannel listener for 0ms dual-monitor sync
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel('tpmart-pos-live');
    channel.onmessage = (evt) => {
      const msg = evt.data as {
        type?: string;
        state?: StoreState;
        sale?: Sale;
      };
      if (msg.type === 'store:state' && msg.state) {
        onSyncStoreState(msg.state);
      } else if (msg.type === 'sale:completed' && msg.sale) {
        if (dismissTimerRef.current) {
          clearTimeout(dismissTimerRef.current);
          dismissTimerRef.current = null;
        }
        setRecentCompletedSale(msg.sale);
      } else if (msg.type === 'sale:dismissed') {
        scheduleDismissToIdle();
      }
    };
    return () => channel.close();
  }, [onSyncStoreState]);

  // Shared WebSocket listener for cross-device customer display
  useEffect(() => {
    let disposed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let ws: WebSocket | null = null;

    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws?session=${encodeURIComponent(
        SHARED_SESSION_ID,
      )}&role=customer`;
      ws = new WebSocket(wsUrl);

      ws.onopen = () => setWsConnected(true);

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data as string) as {
            type?: string;
            state?: StoreState;
            sale?: Sale;
          };
          if (msg.type === 'store:state' && msg.state) {
            onSyncStoreState(msg.state);
          } else if (msg.type === 'sale:completed' && msg.sale) {
            if (dismissTimerRef.current) {
              clearTimeout(dismissTimerRef.current);
              dismissTimerRef.current = null;
            }
            setRecentCompletedSale(msg.sale);
          } else if (msg.type === 'sale:dismissed') {
            scheduleDismissToIdle();
          }
        } catch {
          // Ignore malformed WS message
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!disposed) {
          reconnectTimer = setTimeout(connect, 1500);
        }
      };

      ws.onerror = () => ws?.close();
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [onSyncStoreState]);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial in embedded iframe
    }
  };

  const showingCompleted =
    !browserOffline &&
    recentCompletedSale !== null &&
    (!activeInvoice || activeInvoice.items.length === 0);

  const liveTotals = calculateCartTotals(activeInvoice?.items ?? []);
  const isOnlinePay = showingCompleted
    ? recentCompletedSale.paymentMethod === 'online'
    : activeInvoice?.paymentMethod === 'online';

  const displayTotal = showingCompleted
    ? recentCompletedSale.total
    : liveTotals.total;

  const cashCollected = showingCompleted
    ? recentCompletedSale.amountTendered
    : !isOnlinePay
      ? Number.parseFloat(activeInvoice?.cashTenderedInput ?? '') || 0
      : 0;

  const returnCash = showingCompleted
    ? recentCompletedSale.changeDue
    : !isOnlinePay && cashCollected > 0
      ? Math.max(0, roundMoney(cashCollected - displayTotal))
      : 0;

  const displayItems: Array<{
    key: string;
    productId: string;
    barcode: string;
    name: string;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
    isCustomQuantity?: boolean;
  }> = browserOffline
    ? []
    : showingCompleted
      ? recentCompletedSale.items.map((i, idx) => ({
          key: `${i.productId}-${idx}`,
          productId: i.productId,
          barcode: i.barcode,
          name: i.name,
          unitPrice: i.unitPrice,
          quantity: i.quantity,
          lineTotal: i.lineTotal,
          isCustomQuantity: i.isCustomQuantity,
        }))
      : (activeInvoice?.items ?? []).map((i, idx) => ({
          key: `${i.productId}-${idx}`,
          productId: i.productId,
          barcode: i.barcode,
          name: i.name,
          unitPrice: i.unitPrice,
          quantity: i.quantity,
          lineTotal: roundMoney(i.unitPrice * i.quantity),
          isCustomQuantity: i.isCustomQuantity,
        }));

  const hasOngoingOrder = !browserOffline && (displayItems.length > 0 || showingCompleted);
  const compactRows = displayItems.length > 6;
  const ambientPalette = IDLE_AMBIENT_PALETTES[ambientIdx];

  const itemCount = displayItems.reduce(
    (sum, item) => sum + (item.isCustomQuantity ? 1 : item.quantity),
    0,
  );

  const findProductThumb = (productId: string): Product | undefined =>
    storeState.products.find((p) => p.id === productId);

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#f4f7fb] dark:bg-[#07090d] text-black relative">
      {/* Auto-hidden top bar: invisible in customer screen unless hovering top 12px edge */}
      <div
        data-testid="customer-top-hover-zone"
        onMouseEnter={() => setTopBarHovered(true)}
        onMouseLeave={() => setTopBarHovered(false)}
        className="fixed top-0 inset-x-0 z-50 h-3"
      >
        <header
          data-testid="customer-hidden-topbar"
          className={`border-b border-slate-200 bg-white px-4 py-2.5 shadow-md transition-all duration-200 ${
            topBarHovered
              ? 'opacity-100 translate-y-0 pointer-events-auto'
              : 'opacity-0 -translate-y-full pointer-events-none'
          }`}
        >
          <div className="w-full flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              {onSwitchToPos && (
                <button
                  type="button"
                  onClick={onSwitchToPos}
                  aria-label="Back to POS"
                  className="rounded-xl border border-slate-200 bg-slate-100 p-2 text-black hover:bg-slate-200 shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
              <img
                src={STORE_LOGO_URL}
                alt={layout?.posBrandName || 'Tharushi Pet Mart POS'}
                className="w-10 h-10 rounded-full object-cover bg-white border border-slate-200 shrink-0"
              />
              <div className="min-w-0">
                <h1 className="text-base font-extrabold tracking-tight text-black truncate">
                  {layout?.receiptShopName || 'THARUSHI PET MART'}
                </h1>
                <p className="text-xs font-semibold text-slate-600 truncate">
                  {showingCompleted
                    ? `Receipt ${recentCompletedSale.receiptNumber} · Cashier: ${recentCompletedSale.cashierName || activeCashier}`
                    : `${activeInvoice?.label ?? 'Invoice -1'} · Cashier: ${activeCashier}`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {wsConnected && !browserOffline && (
                <span className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-bold border bg-slate-100 text-black border-slate-200">
                  <Wifi className="w-3.5 h-3.5 text-black" />
                  Live
                </span>
              )}

              {onToggleTheme && (
                <ThemeSwitch theme={theme} onToggle={onToggleTheme} />
              )}

              <PWAInstallButton compact />

              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-slate-100 h-8 w-8 text-black hover:bg-slate-200 transition-colors"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-4 h-4" />
                ) : (
                  <Maximize2 className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
        </header>
      </div>

      {/* Zero outer margin, rounded inner corners, independent scrollable split panels */}
      <main className="relative z-10 flex-1 h-full w-full p-0 m-0 overflow-hidden grid grid-cols-12 gap-2.5 items-stretch">
        {/* Left/Full-Width: Idle Welcome Animation OR Opaque Crisp White Item Table */}
        <section
          aria-label="Customer item list"
          className={`${
            hasOngoingOrder ? 'col-span-8' : 'col-span-12'
          } relative h-full min-h-0 rounded-2xl border border-slate-200 bg-white dark:bg-[#10141c] flex flex-col overflow-hidden shadow-xs`}
        >
          {/* Ambient background animation always stays behind both idle welcome view and under the invoice */}
          <div
            data-testid="customer-idle-ambient"
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 z-0 overflow-hidden bg-gradient-to-br ${ambientPalette.wash} transition-colors duration-1000`}
          >
            <div
              className={`absolute -top-24 -left-24 h-96 w-96 rounded-full blur-3xl transition-colors duration-1000 animate-ambient-drift ${ambientPalette.orbA}`}
            />
            <div
              className={`absolute top-1/3 -right-24 h-[26rem] w-[26rem] rounded-full blur-3xl transition-colors duration-1000 animate-ambient-drift ${ambientPalette.orbB}`}
            />
            <div
              className={`absolute -bottom-24 left-1/3 h-96 w-96 rounded-full blur-3xl transition-colors duration-1000 animate-ambient-drift ${ambientPalette.orbC}`}
            />
          </div>

          {displayItems.length === 0 ? (
            <div className="relative z-10 flex-1 flex flex-col items-center justify-center p-8 text-center space-y-6 animate-customer-pop">
              <div className="relative flex items-center justify-center w-80 sm:w-96 h-48 select-none">
                <Star
                  aria-hidden="true"
                  className="absolute top-2 left-12 w-5 h-5 text-amber-400 fill-amber-400 animate-star-twinkle"
                />
                <Star
                  aria-hidden="true"
                  className="absolute top-4 right-14 w-4 h-4 text-sky-400 fill-sky-400 animate-star-twinkle-slow delay-300"
                />
                <Sparkles
                  aria-hidden="true"
                  className="absolute top-10 left-24 w-5 h-5 text-blue-500 animate-star-twinkle delay-500"
                />
                <Star
                  aria-hidden="true"
                  className="absolute bottom-4 left-16 w-4 h-4 text-amber-300 fill-amber-300 animate-star-twinkle-slow delay-700"
                />
                <Sparkles
                  aria-hidden="true"
                  className="absolute bottom-6 right-16 w-5 h-5 text-indigo-400 animate-star-twinkle delay-150"
                />
                <Star
                  aria-hidden="true"
                  className="absolute top-1 right-28 w-3.5 h-3.5 text-amber-400 fill-amber-400 animate-star-twinkle delay-1000"
                />

                <div
                  aria-hidden="true"
                  className="absolute left-4 sm:left-6 bottom-6 flex flex-col items-center gap-1"
                >
                  <Bone className="w-5 h-5 text-amber-500 animate-paw-hop delay-200" />
                  <Dog className="w-11 h-11 text-blue-600 dark:text-blue-400 animate-dog-play-left" />
                </div>

                <img
                  src={STORE_LOGO_URL}
                  alt={layout?.receiptShopName || 'Tharushi Pet Mart'}
                  data-testid="customer-solid-logo"
                  className="relative z-10 w-32 h-32 sm:w-36 sm:h-36 rounded-full object-cover bg-white border-2 border-blue-600 shadow-lg"
                />

                <div
                  aria-hidden="true"
                  className="absolute right-4 sm:right-6 bottom-6 flex flex-col items-center gap-1"
                >
                  <PawPrint className="w-5 h-5 text-blue-500 animate-paw-hop delay-500" />
                  <Dog className="w-11 h-11 text-amber-600 dark:text-amber-400 animate-dog-play-right" />
                </div>
              </div>

              <div className="space-y-1.5">
                <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-black">
                  {layout?.customerWelcomeTitle || 'Welcome to Tharushi Pet Mart'}
                </h2>
                <p className="text-base font-semibold text-slate-600">
                  {layout?.customerWelcomeSubtitle || 'Ready for next order'}
                </p>
              </div>
              <div
                data-testid="customer-welcome-clock"
                className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-[#151a24] px-8 py-4 font-mono text-5xl sm:text-7xl font-extrabold tracking-tight text-black dark:text-white tabular-nums shadow-sm animate-customer-pop"
              >
                {clockNow.toLocaleTimeString('en-US', {
                  hour: 'numeric',
                  minute: '2-digit',
                  second: '2-digit',
                  hour12: true,
                })}
              </div>
            </div>
          ) : (
            <div
              data-testid="customer-items-scroll-pane"
              className="relative z-10 flex-1 min-h-0 overflow-y-auto overflow-x-auto bg-transparent"
            >
              <table className="w-full text-left border-collapse bg-transparent">
                <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-xs font-extrabold uppercase tracking-wider text-slate-800">
                  <tr>
                    <th className={`${compactRows ? 'py-2' : 'py-3'} px-2.5 w-8`}>#</th>
                    <th className={`${compactRows ? 'py-2' : 'py-3'} px-2.5`}>Item</th>
                    <th className={`${compactRows ? 'py-2' : 'py-3'} px-2.5 text-right`}>Price</th>
                    <th className={`${compactRows ? 'py-2' : 'py-3'} px-2.5 text-center`}>Qty</th>
                    <th className={`${compactRows ? 'py-2' : 'py-3'} px-3 text-right`}>Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-transparent border-b border-slate-200 dark:border-slate-800">
                  {displayItems.map((item, idx) => {
                    const isLatest =
                      !showingCompleted && idx === displayItems.length - 1;
                    const prod = findProductThumb(item.productId);
                    const cellPadY = compactRows ? 'py-1.5' : 'py-3';
                    return (
                      <tr
                        key={`${item.key}-${item.quantity}`}
                        data-testid="customer-order-row"
                        className={`animate-customer-row ${
                          isLatest
                            ? 'bg-slate-100 dark:bg-[#1b212d] ring-1 ring-inset ring-blue-500/40'
                            : 'bg-white dark:bg-[#10141c]'
                        }`}
                      >
                        <td className={`${cellPadY} px-2.5 font-mono text-sm font-bold text-slate-600 tabular-nums`}>
                          {idx + 1}
                        </td>
                        <td className={`${cellPadY} px-2.5`}>
                          <div className="flex items-center gap-2.5">
                            {prod?.imageUrl ? (
                              <img
                                src={prod.imageUrl}
                                alt={item.name}
                                className={`${
                                  compactRows ? 'w-8 h-8' : 'w-10 h-10'
                                } rounded-lg object-cover border border-slate-200 shrink-0 hidden md:block`}
                              />
                            ) : (
                              <div
                                className={`${
                                  compactRows ? 'w-8 h-8' : 'w-10 h-10'
                                } rounded-lg bg-slate-100 border border-slate-200 items-center justify-center text-slate-500 shrink-0 hidden md:flex`}
                              >
                                <Package className="w-4 h-4" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <p
                                className={`${
                                  compactRows ? 'text-xs sm:text-sm' : 'text-sm sm:text-base'
                                } font-bold text-black leading-snug`}
                              >
                                {item.name}
                              </p>
                              <p className="font-mono text-[11px] text-slate-600">
                                #{item.barcode}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className={`${cellPadY} px-2.5 text-right font-mono text-xs sm:text-sm text-slate-800 tabular-nums whitespace-nowrap`}>
                          {formatCurrency(item.unitPrice)}
                          {item.isCustomQuantity ? '/kg' : ''}
                        </td>
                        <td className={`${cellPadY} px-2.5 text-center font-mono text-sm sm:text-base font-extrabold text-black tabular-nums whitespace-nowrap`}>
                          {item.isCustomQuantity
                            ? formatCompactWeightLabel(item.quantity)
                            : `× ${roundQty(item.quantity)}`}
                        </td>
                        <td className={`${cellPadY} px-3 text-right font-mono text-base sm:text-lg font-extrabold text-black tabular-nums whitespace-nowrap`}>
                          {formatCurrency(item.lineTotal)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Top-Right Pinned Independent Scrolling Summary + Bottom LankaQR */}
        {hasOngoingOrder && (
          <aside
            data-testid="customer-right-panel"
            aria-label="Order total, payment summary, and LankaQR"
            className="col-span-4 h-full min-h-0 overflow-y-auto flex flex-col justify-between gap-2.5 rounded-2xl border border-slate-200 bg-white dark:bg-[#10141c] p-3.5 shadow-xs animate-customer-pop"
          >
            <div className="space-y-2.5">
              {/* Total Amount at Top Right */}
              <div
                key={`total-${displayTotal}`}
                className="rounded-2xl bg-black border border-black p-4 text-right shadow-inner animate-customer-pop"
              >
                <span className="block text-xs font-extrabold uppercase tracking-widest text-slate-300">
                  {showingCompleted ? 'Total Paid' : 'Total Amount'}
                </span>
                <span
                  data-testid="customer-total"
                  className="mt-1 block font-mono text-2xl lg:text-3xl xl:text-4xl font-extrabold text-white tabular-nums leading-none whitespace-nowrap"
                >
                  {formatCurrency(displayTotal)}
                </span>
              </div>

              {/* Order Metrics */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 divide-y divide-slate-200">
                <div className="px-3.5 py-2.5 flex items-center justify-between text-xs sm:text-sm">
                  <span className="font-semibold text-slate-700 flex items-center gap-2">
                    <ShoppingBag className="w-4 h-4 text-black" />
                    Items
                  </span>
                  <span className="font-mono text-base font-extrabold text-black tabular-nums">
                    {roundQty(itemCount)}
                  </span>
                </div>

                <div className="px-3.5 py-2.5 flex items-center justify-between text-xs sm:text-sm">
                  <span className="font-semibold text-slate-700">Payment</span>
                  <span className="rounded-lg bg-white border border-slate-200 px-2 py-0.5 font-mono text-[11px] font-extrabold uppercase text-black">
                    {isOnlinePay ? 'Online Payment' : 'Cash'}
                  </span>
                </div>

                {!isOnlinePay && cashCollected > 0 && (
                  <div className="px-3.5 py-2.5 flex items-center justify-between text-xs sm:text-sm animate-customer-row">
                    <span className="font-semibold text-slate-700">
                      Cash Collected
                    </span>
                    <span className="font-mono text-base font-bold text-black tabular-nums">
                      {formatCurrency(cashCollected)}
                    </span>
                  </div>
                )}
              </div>

              {!isOnlinePay && (cashCollected > 0 || showingCompleted) && (
                <div className="rounded-2xl bg-slate-100 border-2 border-blue-600 p-3 text-right animate-customer-pop">
                  <span className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                    Return Cash
                  </span>
                  <span className="mt-0.5 block font-mono text-2xl sm:text-3xl font-extrabold text-black tabular-nums">
                    {formatCurrency(returnCash)}
                  </span>
                </div>
              )}
            </div>

            {/* Bottom Area: Always-Visible LankaQR + Cashier Footer */}
            <div className="space-y-2 pt-1">
              <div
                data-testid="customer-lanka-qr-card"
                className="rounded-2xl border border-slate-200 bg-slate-50 p-3 flex flex-col items-center text-center gap-2"
              >
                <div className="rounded-xl bg-white p-2 border border-slate-200 shadow-xs">
                  {!qrImgFailed ? (
                    <img
                      src={LANKA_QR_URL}
                      alt="LankaQR Payment Code"
                      onError={() => setQrImgFailed(true)}
                      className="w-28 h-28 sm:w-32 sm:h-32 object-contain"
                    />
                  ) : (
                    <div className="w-28 h-28 flex items-center justify-center text-slate-500">
                      <QrCode className="w-12 h-12" />
                    </div>
                  )}
                </div>
                <p className="text-xs sm:text-sm font-extrabold tracking-tight text-black">
                  {layout?.lankaQrLabel || 'Pay with LankaQR'}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 flex items-center justify-between text-xs text-slate-700">
                <span>
                  Cashier:{' '}
                  <strong className="text-black font-mono">
                    {showingCompleted
                      ? recentCompletedSale.cashierName || activeCashier
                      : activeCashier}
                  </strong>
                </span>
                <span className="font-mono text-black font-semibold">
                  {activeInvoice?.label ?? 'Invoice -1'}
                </span>
              </div>
            </div>
          </aside>
        )}
      </main>

      {/* Order Closed Celebration Overlay: Held until POS "Done" -> fades to idle in 3s */}
      {showingCompleted && recentCompletedSale && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="customer-thankyou-overlay"
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 backdrop-blur-md p-6"
        >
          <div className="relative w-full max-w-2xl rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#10141c] p-7 sm:p-9 text-center shadow-2xl space-y-5 animate-customer-pop overflow-hidden">
            <div className="pointer-events-none absolute -top-16 -left-16 h-44 w-44 rounded-full bg-blue-500/20 blur-2xl animate-ambient-drift" />
            <div className="pointer-events-none absolute -bottom-16 -right-16 h-44 w-44 rounded-full bg-amber-400/20 blur-2xl animate-ambient-drift" />

            <div className="relative flex flex-col items-center gap-4">
              <div className="relative">
                <div className="h-20 w-20 rounded-full bg-blue-600 text-white flex items-center justify-center shadow-lg animate-happy-face">
                  <Smile className="w-12 h-12 stroke-[2.2]" />
                </div>
                <Sparkles className="absolute -top-2 -right-2 w-6 h-6 text-amber-500 animate-bounce" />
                <Sparkles className="absolute -bottom-1 -left-2 w-5 h-5 text-blue-500 animate-pulse" />
              </div>

              <div className="space-y-1">
                <h2 className="text-3xl font-extrabold tracking-tight text-black">
                  Thank You! Come Again!
                </h2>
                <p className="font-mono text-xs font-bold text-slate-600 uppercase tracking-wider">
                  Receipt {recentCompletedSale.receiptNumber} ·{' '}
                  {recentCompletedSale.paymentMethod} · Cashier:{' '}
                  {recentCompletedSale.cashierName || activeCashier}
                </p>
              </div>

              <div className="w-full grid grid-cols-1 sm:grid-cols-12 gap-3 items-stretch">
                <div className="sm:col-span-8 flex flex-col justify-between gap-2.5">
                  <div className="w-full rounded-2xl bg-black border border-black px-5 py-4 shadow-inner space-y-1">
                    <span className="block text-xs font-extrabold uppercase tracking-widest text-slate-300">
                      Total Amount
                    </span>
                    <span
                      data-testid="customer-closed-total"
                      className="block font-mono text-4xl font-extrabold text-white tabular-nums leading-none"
                    >
                      {formatCurrency(recentCompletedSale.total)}
                    </span>
                  </div>

                  {recentCompletedSale.paymentMethod === 'cash' &&
                    recentCompletedSale.changeDue > 0 && (
                      <div className="w-full rounded-2xl border-2 border-blue-600 bg-slate-100 px-4 py-3 flex items-center justify-between">
                        <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                          Return Cash
                        </span>
                        <span className="font-mono text-2xl font-extrabold text-black tabular-nums">
                          {formatCurrency(recentCompletedSale.changeDue)}
                        </span>
                      </div>
                    )}
                </div>

                <div className="sm:col-span-4 rounded-2xl border border-slate-200 bg-slate-50 p-3 flex flex-col items-center justify-center gap-1.5">
                  <div className="rounded-lg bg-white p-1.5 border border-slate-200">
                    {!qrImgFailed ? (
                      <img
                        src={LANKA_QR_URL}
                        alt="Pay with LankaQR"
                        className="w-24 h-24 object-contain"
                      />
                    ) : (
                      <QrCode className="w-12 h-12 text-slate-500" />
                    )}
                  </div>
                  <span className="text-[11px] font-extrabold text-black">
                    {layout?.lankaQrLabel || 'Pay with LankaQR'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
