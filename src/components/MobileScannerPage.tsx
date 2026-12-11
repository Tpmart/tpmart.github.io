import { useCallback, useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import {
  ArrowLeft,
  Camera,
  CameraOff,
  CheckCircle2,
  Send,
  Smartphone,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { Product } from '../types/pos';
import { findProductByBarcodeOrSku, formatCurrency } from '../utils/posLogic';
import { sendMobileScanHttp, SHARED_SESSION_ID } from '../utils/storeClient';
import { playScanSound } from '../utils/soundFx';
import { PWAInstallButton } from './PWAInstallButton';
import { ThemeSwitch } from './ThemeSwitch';
import type { ThemeMode } from '../utils/themeCookie';

interface MobileScannerPageProps {
  products: Product[];
  onSwitchToPos?: () => void;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
}

interface ScannedLogEntry {
  scanId: string;
  code: string;
  matchedName: string | null;
  matchedPrice: number | null;
  timestamp: string;
  delivered: boolean;
}

export function MobileScannerPage({
  products,
  onSwitchToPos,
  theme = 'light',
  onToggleTheme,
}: MobileScannerPageProps) {
  const [wsConnected, setWsConnected] = useState(false);
  const [posCount, setPosCount] = useState(0);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [scanHistory, setScanHistory] = useState<ScannedLogEntry[]>([]);
  const [lastBanner, setLastBanner] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const lastScanCooldownRef = useRef<{ code: string; at: number }>({
    code: '',
    at: 0,
  });

  // Connect directly to single shared POS session (no pair code needed)
  useEffect(() => {
    let closedByUser = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (closedByUser) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws?session=${encodeURIComponent(
        SHARED_SESSION_ID,
      )}&role=scanner`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data as string) as {
            type?: string;
            posCount?: number;
            scanId?: string;
          };
          if (msg.type === 'session:presence') {
            setPosCount(msg.posCount ?? 0);
          } else if (msg.type === 'scan:ack' && msg.scanId) {
            setPosCount(msg.posCount ?? 0);
            setScanHistory((prev) =>
              prev.map((item) =>
                item.scanId === msg.scanId ? { ...item, delivered: true } : item,
              ),
            );
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!closedByUser) {
          reconnectTimer = setTimeout(connect, 1500);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      closedByUser = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, []);

  const sendCodeToPos = useCallback(
    async (rawCode: string) => {
      const code = rawCode.trim();
      if (!code) return;

      const now = Date.now();
      if (
        lastScanCooldownRef.current.code === code &&
        now - lastScanCooldownRef.current.at < 1400
      ) {
        return;
      }
      lastScanCooldownRef.current = { code, at: now };

      const scanId = `scan-${now}-${Math.random().toString(36).slice(2, 6)}`;
      const matched = findProductByBarcodeOrSku(products, code);

      playScanSound();
      if (navigator.vibrate) {
        navigator.vibrate(60);
      }

      const entry: ScannedLogEntry = {
        scanId,
        code,
        matchedName: matched ? matched.name : null,
        matchedPrice: matched ? matched.price : null,
        timestamp: new Date().toISOString(),
        delivered: false,
      };
      setScanHistory((prev) => [entry, ...prev].slice(0, 15));
      setLastBanner(matched ? `${matched.name}` : `${code}`);

      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'scan:code',
            scanId,
            code,
          }),
        );
      } else {
        try {
          await sendMobileScanHttp({ scanId, code });
          setScanHistory((prev) =>
            prev.map((item) =>
              item.scanId === scanId ? { ...item, delivered: true } : item,
            ),
          );
        } catch {
          // Keep visible
        }
      }
    },
    [products],
  );

  const stopCamera = useCallback(async () => {
    const instance = scannerRef.current;
    scannerRef.current = null;
    if (instance) {
      try {
        if (instance.isScanning) {
          await instance.stop();
        }
      } catch {
        // Ignore stop errors
      }
      try {
        instance.clear();
      } catch {
        // Ignore clear errors
      }
    }
    const readerEl = document.getElementById('mobile-qr-reader');
    if (readerEl) {
      readerEl.innerHTML = '';
    }
    setCameraActive(false);
    setCameraStarting(false);
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    setCameraStarting(true);
    try {
      await stopCamera();
      setCameraStarting(true);
      const readerEl = document.getElementById('mobile-qr-reader');
      if (!readerEl) {
        setCameraError('Camera unavailable');
        setCameraStarting(false);
        return;
      }

      const instance = new Html5Qrcode('mobile-qr-reader', {
        verbose: false,
        experimentalFeatures: {
          useBarCodeDetectorIfSupported: true,
        },
      });
      scannerRef.current = instance;

      const scanConfig = {
        fps: 10,
        qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
          const minEdge = Math.max(140, Math.min(viewfinderWidth, viewfinderHeight));
          return {
            width: Math.floor(minEdge * 0.78),
            height: Math.floor(minEdge * 0.56),
          };
        },
        aspectRatio: 1.333334,
      };

      const onDecoded = (decodedText: string) => {
        void sendCodeToPos(decodedText);
      };
      const onScanFailure = () => {
        // Ignore frame misses
      };

      try {
        await instance.start(
          { facingMode: 'environment' },
          scanConfig,
          onDecoded,
          onScanFailure,
        );
      } catch {
        const cameras = await Html5Qrcode.getCameras().catch(() => []);
        if (cameras.length > 0) {
          const preferred =
            cameras.find((c) => /back|rear|environment/i.test(c.label)) ??
            cameras[cameras.length - 1];
          await instance.start(preferred.id, scanConfig, onDecoded, onScanFailure);
        } else {
          await instance.start(
            { facingMode: 'user' },
            scanConfig,
            onDecoded,
            onScanFailure,
          );
        }
      }

      setCameraActive(true);
      setCameraStarting(false);
    } catch (err) {
      await stopCamera();
      const msg =
        err instanceof Error ? err.message : 'Camera permission denied';
      setCameraError(msg);
      setCameraActive(false);
      setCameraStarting(false);
    }
  }, [sendCodeToPos, stopCamera]);

  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, [stopCamera]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    void sendCodeToPos(manualCode);
    setManualCode('');
  };

  return (
    <div className="min-h-screen bg-[#f4f7fb] text-black flex flex-col">
      <header className="border-b border-slate-200 bg-white px-4 py-3 shadow-xs">
        <div className="max-w-lg mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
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
            <div className="flex items-center gap-2 min-w-0">
              <Smartphone className="w-4 h-4 text-blue-600 shrink-0" />
              <h1 className="text-sm font-extrabold text-black truncate">
                tpmart Scanner
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onToggleTheme && (
              <ThemeSwitch theme={theme} onToggle={onToggleTheme} />
            )}
            <PWAInstallButton compact />
            <span
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold border ${
                wsConnected
                  ? 'bg-slate-100 text-black border-slate-200'
                  : 'bg-red-50 text-red-700 border-red-300'
              }`}
            >
              {wsConnected ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
              {wsConnected ? `POS (${posCount})` : 'Offline'}
            </span>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-lg mx-auto p-4 space-y-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 shadow-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
              Camera
            </h2>
            {cameraActive ? (
              <button
                type="button"
                onClick={() => void stopCamera()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-red-700"
              >
                <CameraOff className="w-3.5 h-3.5" />
                Stop
              </button>
            ) : (
              <button
                type="button"
                disabled={cameraStarting}
                onClick={() => void startCamera()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-1.5 text-xs font-extrabold text-white hover:bg-blue-700 disabled:opacity-60"
              >
                <Camera className="w-3.5 h-3.5" />
                {cameraStarting ? 'Starting...' : 'Start Camera'}
              </button>
            )}
          </div>

          <div className="relative w-full min-h-[240px] rounded-md border border-dashed border-gray-300 bg-gray-100 overflow-hidden">
            <div
              id="mobile-qr-reader"
              className="w-full min-h-[240px] [&_video]:w-full [&_video]:block [&_video]:rounded-md"
            />
            {!cameraActive && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center space-y-2 bg-gray-100">
                <Camera className="w-8 h-8 text-gray-600 mx-auto" />
                <p className="text-xs text-gray-800 font-semibold">
                  {cameraStarting ? 'Starting...' : 'Camera Ready'}
                </p>
              </div>
            )}
          </div>

          {cameraError && (
            <p className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              {cameraError}
            </p>
          )}
        </div>

        <form
          onSubmit={handleManualSubmit}
          className="rounded-lg border border-gray-300 bg-white p-4 space-y-2.5 shadow-xs"
        >
          <label
            htmlFor="mobile-manual-code"
            className="block text-xs font-bold text-black"
          >
            Barcode / SKU
          </label>
          <div className="flex gap-2">
            <input
              id="mobile-manual-code"
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="1001"
              className="flex-1 rounded border border-gray-300 bg-white px-3 py-2 font-mono text-sm text-black placeholder:text-gray-400 focus:border-black focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded bg-blue-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-blue-700 shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              Send
            </button>
          </div>
        </form>

        {lastBanner && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-md border border-gray-300 bg-white px-3.5 py-2.5 text-xs font-bold text-black shadow-xs"
          >
            <CheckCircle2 className="w-4 h-4 text-black shrink-0" />
            <span>{lastBanner}</span>
          </div>
        )}

        <div className="rounded-lg border border-gray-300 bg-white overflow-hidden shadow-xs">
          <div className="border-b border-gray-200 px-4 py-2.5 flex items-center justify-between bg-gray-50">
            <h2 className="text-xs font-bold text-black">
              Sent ({scanHistory.length})
            </h2>
          </div>
          {scanHistory.length === 0 ? (
            <div className="py-6 px-4 text-center text-xs text-gray-600">
              No scans
            </div>
          ) : (
            <div className="divide-y divide-gray-200">
              {scanHistory.map((item) => (
                <div
                  key={item.scanId}
                  className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-black truncate">
                      {item.matchedName ?? item.code}
                    </p>
                    <p className="font-mono text-[11px] text-gray-600">
                      {item.code}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    {item.matchedPrice !== null && (
                      <p className="font-mono font-bold text-black tabular-nums">
                        {formatCurrency(item.matchedPrice)}
                      </p>
                    )}
                    <p className="text-[10px] text-gray-600">
                      {item.delivered ? 'OK' : 'Sent'}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
