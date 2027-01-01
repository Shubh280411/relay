import React, { useState } from 'react';
import { Check, Download, Laptop, Share2, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'card' | 'button';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'header' }) => {
  const { isInstallable, isInstalled, platform, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  // Hide install triggers when already running inside the installed standalone app
  if (isInstalled) {
    if (variant === 'card') {
      return (
        <div className="flex items-center gap-2.5 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-sm font-medium text-emerald-700 dark:text-emerald-300">
          <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Relay app is installed on this device.</span>
        </div>
      );
    }
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) return;
      return;
    }
    setShowGuide(true);
  };

  const label =
    platform === 'ios'
      ? 'Get iOS App'
      : platform === 'android'
        ? 'Get Android App'
        : 'Download App';

  return (
    <>
      {variant === 'header' && (
        <button
          type="button"
          onClick={() => void handleClick()}
          aria-label="Download or install Relay app"
          className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-blue-600/30 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100 dark:border-blue-400/30 dark:bg-blue-500/15 dark:text-blue-300 dark:hover:bg-blue-500/25"
        >
          <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline">{label}</span>
          <span className="sm:hidden">App</span>
        </button>
      )}

      {variant === 'button' && (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-white/15 dark:bg-[#131a26] dark:text-slate-100 dark:hover:bg-[#1e2736]"
        >
          <Download className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
          <span>{label}</span>
        </button>
      )}

      {variant === 'card' && (
        <div className="glass-surface flex flex-col justify-between gap-5 rounded-2xl p-6 sm:flex-row sm:items-center">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <Laptop className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <Smartphone className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <span>Install Relay for PC & Mobile</span>
            </div>
            <p className="max-w-xl text-sm text-slate-600 dark:text-slate-300">
              Launch meetings in a dedicated full-screen app window on Windows, Mac, Android, or iPhone—faster load times, home screen icon, and clean mobile controls with no browser bars.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => void handleClick()}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>{isInstallable ? 'Install Now' : 'Download / Install'}</span>
            </button>
          </div>
        </div>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Install Relay app"
        >
          <div className="animate-scale-in w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl dark:border-white/15 dark:bg-[#131a26] dark:text-slate-100">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold tracking-tight">Install Relay App</h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Works directly on PC (Windows / Mac) and Mobile (Android / iPhone).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install guide"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 space-y-3 text-xs leading-relaxed">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-white/10 dark:bg-white/[0.04]">
                <p className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                  <Smartphone className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                  Android (Chrome / Edge)
                </p>
                <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-slate-600 dark:text-slate-300">
                  <li>Open Relay directly in Chrome or Edge (not inside an in-app browser).</li>
                  <li>Tap the <strong>⋮ Menu</strong> button at top-right.</li>
                  <li>Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
                </ol>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-white/10 dark:bg-white/[0.04]">
                <p className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                  <Share2 className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                  iPhone / iPad (Safari)
                </p>
                <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-slate-600 dark:text-slate-300">
                  <li>Open Relay in <strong>Safari</strong>.</li>
                  <li>Tap the <strong>Share</strong> icon in the toolbar.</li>
                  <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
                </ol>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-white/10 dark:bg-white/[0.04]">
                <p className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                  <Laptop className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                  PC / Mac (Chrome / Edge)
                </p>
                <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-slate-600 dark:text-slate-300">
                  <li>Open Relay in its own Chrome or Edge browser tab.</li>
                  <li>Click the <strong>Install icon</strong> on the right side of the address bar (or <strong>⋮ Menu → Apps → Install Relay</strong>).</li>
                </ol>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 inline-flex min-h-[42px] w-full items-center justify-center rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};
