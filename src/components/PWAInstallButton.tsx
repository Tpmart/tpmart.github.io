import { useState } from 'react';
import { Download, ExternalLink, Share, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { playActionSound } from '../utils/soundFx';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, inIframe, install } =
    usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    playActionSound();
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        return;
      }
      return;
    }
    setShowGuideModal(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        aria-label="Install app on device"
        className={`inline-flex items-center gap-1.5 rounded-xl h-8 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
          compact ? 'px-2.5' : 'px-3'
        } ${
          isInstallable
            ? 'bg-blue-600 text-white hover:bg-blue-700'
            : 'border border-slate-200 bg-white text-black hover:bg-slate-100'
        }`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>Install App</span>
      </button>

      {showGuideModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-title"
        >
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white text-black shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 bg-slate-50">
              <div className="flex items-center gap-2">
                <Download className="w-4 h-4 text-black" />
                <h2
                  id="pwa-install-title"
                  className="text-base font-extrabold text-black"
                >
                  Install tpmart POS
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                aria-label="Close install dialog"
                className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 hover:text-black"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-sm text-slate-800">
              {isIOS ? (
                <ol className="space-y-2 list-decimal list-inside">
                  <li>
                    Tap{' '}
                    <span className="inline-flex items-center gap-1 font-bold text-black">
                      <Share className="w-3.5 h-3.5 text-black" />
                      Share
                    </span>
                  </li>
                  <li>
                    Tap <strong className="text-black">Add to Home Screen</strong>
                  </li>
                </ol>
              ) : inIframe ? (
                <div className="space-y-3">
                  <p className="text-xs text-slate-700">
                    Open in standalone tab to install on this device.
                  </p>
                  <a
                    href={
                      typeof window !== 'undefined' ? window.location.href : '/'
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setShowGuideModal(false)}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-blue-700 transition-colors"
                  >
                    <ExternalLink className="w-4 h-4" />
                    Open App Tab
                  </a>
                </div>
              ) : (
                <ol className="space-y-2 list-decimal list-inside">
                  <li>Open browser menu (⋮ or address bar icon)</li>
                  <li>
                    Select <strong className="text-black">Install tpmart POS</strong> /{' '}
                    <strong className="text-black">Add to Home screen</strong>
                  </li>
                </ol>
              )}

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => setShowGuideModal(false)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-black hover:bg-slate-100"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-md border border-amber-400 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 text-amber-700 shrink-0" />
      <span>Offline</span>
    </div>
  );
}
