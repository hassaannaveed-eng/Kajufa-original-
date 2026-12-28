import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useStore } from '../context/StoreContext';
import { DEFAULT_APP_DOWNLOAD_URL, resolveAppDownloadUrl } from '../lib/commerce';

export const APP_DOWNLOAD_URL = DEFAULT_APP_DOWNLOAD_URL;

export const AppDownloadBanner: React.FC = () => {
  const { settings } = useStore();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  const downloadUrl = resolveAppDownloadUrl(settings.appDownloadUrl);
  const isDirectApk = /\.apk(\?.*)?$/i.test(downloadUrl);

  // Hide inside the already-installed app
  if (isInstalled) return null;

  const buttonClass =
    'inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#F85606] to-[#EA580C] hover:from-[#EA580C] hover:to-[#C2410C] text-white px-5 py-2.5 text-xs sm:text-sm font-extrabold shadow-md shadow-orange-950/30 active:scale-[0.97] transition-all whitespace-nowrap shrink-0 cursor-pointer';

  return (
    <>
      <section
        aria-label="Download Kajufa App"
        className="relative overflow-hidden rounded-2xl border border-cyan-400/20 px-4 py-3.5 sm:px-6 sm:py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm"
        style={{
          background: 'linear-gradient(120deg, #011627 0%, #02233E 52%, #063554 100%)',
        }}
      >
        {/* Subtle ambient corner glow */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full opacity-25 blur-2xl"
          style={{ background: '#F85606' }}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-1/3 -bottom-10 h-28 w-28 rounded-full opacity-20 blur-2xl"
          style={{ background: '#24B4C2' }}
        />

        <div className="relative z-10 flex items-center gap-3.5 min-w-0">
          <div className="h-11 w-11 sm:h-12 sm:w-12 rounded-xl overflow-hidden border border-white/15 bg-[#02233E] shadow-md shrink-0">
            <img
              src="/kajufa-logo.png"
              alt="Kajufa App"
              className="h-full w-full object-cover"
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm sm:text-base font-extrabold text-white tracking-tight truncate">
                Get the Kajufa App
              </h2>
              <span className="hidden xs:inline-flex items-center rounded bg-[#24B4C2]/20 border border-[#24B4C2]/40 px-1.5 py-0.5 text-[10px] font-bold text-cyan-200 uppercase tracking-wide shrink-0">
                Free
              </span>
            </div>
            <p className="text-[11px] sm:text-xs text-slate-300 mt-0.5 truncate sm:whitespace-normal">
              Faster checkout, daily Kajufa Coins, Flash Sales &amp; live order tracking
            </p>
          </div>
        </div>

        <div className="relative z-10 flex items-center sm:justify-end">
          {isInstallable ? (
            <button
              type="button"
              onClick={() => void install()}
              className={`${buttonClass} w-full sm:w-auto`}
            >
              <Download className="h-4 w-4" />
              Download App
            </button>
          ) : isIOS ? (
            <button
              type="button"
              onClick={() => setShowIOSGuide(true)}
              className={`${buttonClass} w-full sm:w-auto`}
            >
              <Smartphone className="h-4 w-4" />
              Download App
            </button>
          ) : (
            <a
              href={downloadUrl}
              {...(isDirectApk ? { download: 'Kajufa.apk' } : {})}
              target="_blank"
              rel="noopener noreferrer"
              className={`${buttonClass} w-full sm:w-auto`}
            >
              <Download className="h-4 w-4" />
              Download App
            </a>
          )}
        </div>
      </section>

      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl border border-[#E2E8F0]">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-extrabold text-[#0F172A]">Install Kajufa App</h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-3 text-xs text-slate-600 leading-relaxed">
              1. Tap the <strong>Share</strong> icon in your browser.<br />
              2. Select <strong>Add to Home Screen</strong> to install Kajufa instantly.
            </p>
            <div className="mt-4 flex flex-col gap-2">
              <a
                href={downloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full rounded-xl bg-[#F85606] hover:bg-[#EA580C] py-2.5 text-center text-xs font-bold text-white"
              >
                Open Kajufa App Link
              </a>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full rounded-xl border border-[#E2E8F0] py-2.5 text-xs font-bold text-[#0F172A] hover:bg-slate-50 cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
