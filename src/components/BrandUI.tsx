import React, { useState } from 'react';
import { Banknote, Download, Package, ShieldCheck, Smartphone, Truck, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { safeExternalUrl } from '../lib/commerce';

export const KajufaLogo: React.FC<{
  src?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  showWordmark?: boolean;
  tone?: 'dark' | 'light';
  className?: string;
}> = ({ src = '/kajufa-logo.png', size = 'md', showWordmark = false, tone = 'dark', className = '' }) => {
  const [failed, setFailed] = useState(false);
  const safeSrc = safeExternalUrl(src) || '/kajufa-logo.png';
  const dim =
    size === 'sm' ? 'h-8 w-8' : size === 'lg' ? 'h-14 w-14' : size === 'xl' ? 'h-20 w-20' : 'h-9 w-9';

  return (
    <span className={`inline-flex items-center gap-2.5 shrink-0 ${className}`}>
      {!failed ? (
        <img
          src={safeSrc}
          alt="Kajufa logo"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={`${dim} rounded-lg object-cover bg-[#02233E] shrink-0`}
        />
      ) : (
        <span
          className={`${dim} rounded-lg bg-[#02233E] text-white font-display font-bold flex items-center justify-center shrink-0`}
        >
          K
        </span>
      )}
      {showWordmark && (
        <span
          className={`font-display font-extrabold tracking-tight whitespace-nowrap ${
            size === 'xl' ? 'text-2xl' : size === 'lg' ? 'text-xl' : 'text-lg'
          } ${tone === 'light' ? 'text-white' : 'text-[#0F172A]'}`}
        >
          Kajufa
        </span>
      )}
    </span>
  );
};

export const SplashLoader: React.FC<{ visible: boolean; logoUrl?: string }> = ({
  visible,
  logoUrl = '/kajufa-app-icon.png',
}) => {
  const [unmounted, setUnmounted] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const safeSrc = safeExternalUrl(logoUrl) || '/kajufa-app-icon.png';

  React.useEffect(() => {
    if (!visible) {
      const t = window.setTimeout(() => setUnmounted(true), 480);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [visible]);

  if (unmounted) return null;

  return (
    <div
      aria-hidden={!visible}
      role="status"
      aria-label="Loading Kajufa"
      className={`fixed inset-0 z-[100] flex flex-col justify-between overflow-hidden px-6 pt-safe pb-safe select-none transition-all duration-500 ease-out ${
        visible ? 'opacity-100 scale-100' : 'opacity-0 scale-[1.03] pointer-events-none'
      }`}
      style={{
        background: 'linear-gradient(155deg, #011627 0%, #02233E 52%, #063554 100%)',
      }}
    >
      {/* Soft ambient brand lighting matching logo teal + orange */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-24 h-80 w-80 rounded-full opacity-20 blur-3xl"
        style={{ background: 'radial-gradient(circle, #F85606 0%, transparent 70%)' }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-28 -left-24 h-96 w-96 rounded-full opacity-20 blur-3xl"
        style={{ background: 'radial-gradient(circle, #24B4C2 0%, transparent 70%)' }}
      />

      {/* Delicate architectural concentric rings behind center emblem */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex items-center justify-center"
      >
        <div className="h-[340px] w-[340px] sm:h-[420px] sm:w-[420px] rounded-full border border-white/[0.05]" />
        <div className="absolute h-[230px] w-[230px] sm:h-[280px] sm:w-[280px] rounded-full border border-white/[0.07]" />
      </div>

      {/* Top spacer to keep center emblem optically balanced */}
      <div className="relative z-10 h-12" />

      {/* Center hero brand lockup */}
      <div className="relative z-10 flex flex-col items-center text-center">
        <div className="relative flex items-center justify-center animate-kjf-splash-logo">
          <div
            aria-hidden="true"
            className="absolute inset-0 rounded-[32px] border border-[#24B4C2]/35 animate-kjf-splash-ring"
          />
          <div className="relative h-24 w-24 sm:h-28 sm:w-28 rounded-[28px] bg-[#01223E] p-1.5 border border-white/15 shadow-[0_24px_64px_-12px_rgba(0,0,0,0.65)] ring-1 ring-[#F85606]/25">
            {!logoFailed ? (
              <img
                src={safeSrc}
                alt="Kajufa"
                referrerPolicy="no-referrer"
                onError={() => setLogoFailed(true)}
                className="h-full w-full rounded-[22px] object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center rounded-[22px] bg-[#02233E] font-display text-4xl font-extrabold text-white">
                K
              </div>
            )}
          </div>
        </div>

        <div className="mt-6 animate-kjf-splash-rise">
          <div className="font-display text-[32px] sm:text-[36px] leading-none font-extrabold tracking-[0.06em] text-white">
            KAJUFA
          </div>
          <div
            aria-hidden="true"
            className="mx-auto mt-3 h-[3px] w-10 rounded-full"
            style={{ background: 'linear-gradient(90deg, #24B4C2 0%, #F85606 100%)' }}
          />
          <p className="mt-3 text-[13px] sm:text-sm font-medium tracking-[0.02em] text-slate-300">
            Pakistan&apos;s Smart Marketplace
          </p>
        </div>

        {/* Sleek horizontal progress sweep (Daraz/Markaz style) */}
        <div className="mt-8 w-44 sm:w-52 animate-kjf-splash-rise-late">
          <div className="h-[3px] w-full overflow-hidden rounded-full bg-white/15">
            <div
              className="h-full w-[42%] rounded-full animate-kjf-progress-sweep"
              style={{
                background: 'linear-gradient(90deg, transparent 0%, #24B4C2 28%, #F85606 78%, #FDBA74 100%)',
              }}
            />
          </div>
        </div>
      </div>

      {/* Clean unboxed bottom trust strip */}
      <footer className="relative z-10 pb-6 sm:pb-8 flex flex-col items-center gap-3 animate-kjf-splash-rise-late">
        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[11px] sm:text-xs font-medium text-slate-300/90">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <Banknote className="h-3.5 w-3.5 text-[#F85606]" />
            Cash on Delivery
          </span>
          <span className="hidden sm:inline text-white/20" aria-hidden="true">
            |
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <ShieldCheck className="h-3.5 w-3.5 text-[#24B4C2]" />
            Verified Quality
          </span>
          <span className="hidden sm:inline text-white/20" aria-hidden="true">
            |
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <Truck className="h-3.5 w-3.5 text-[#F85606]" />
            Fast Nationwide
          </span>
        </div>
        <div className="text-[11px] tracking-[0.04em] text-slate-400/80">
          Kajufa Pakistan
        </div>
      </footer>
    </div>
  );
};

export const ProductImage: React.FC<{
  src?: string;
  alt: string;
  className?: string;
  aspectClass?: string;
}> = ({ src, alt, className = '', aspectClass = 'aspect-[4/3]' }) => {
  const [failed, setFailed] = useState(false);
  const safe = safeExternalUrl(src);

  if (!safe || failed) {
    return (
      <div
        className={`${aspectClass} w-full bg-gradient-to-br from-slate-100 via-slate-50 to-slate-200 flex flex-col items-center justify-center p-4 text-center text-slate-400 ${className}`}
      >
        <Package className="h-8 w-8 mb-1.5 stroke-[1.5]" />
        <span className="text-[11px] font-medium line-clamp-2 max-w-[160px] text-slate-500">{alt}</span>
      </div>
    );
  }

  return (
    <div className={`${aspectClass} w-full overflow-hidden bg-slate-100 ${className}`}>
      <img
        src={safe}
        alt={alt}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
      />
    </div>
  );
};

export const NativePromoBanner: React.FC<{
  enabled: boolean;
  eyebrow?: string;
  title: string;
  subtitle: string;
  ctaLabel?: string;
  onAction?: () => void;
}> = ({ enabled, eyebrow = 'Sponsored Partner Offer', title, subtitle, ctaLabel, onAction }) => {
  if (!enabled) return null;

  return (
    <aside className="my-5 rounded-xl border border-[#E2E8F0] bg-white px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <div className="min-w-0">
        <div className="text-[11px] font-medium text-slate-500">{eyebrow}</div>
        <h3 className="mt-0.5 text-base font-bold text-[#0F172A] truncate">{title}</h3>
        <p className="text-sm text-slate-600 line-clamp-2">{subtitle}</p>
      </div>
      {ctaLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="px-4 py-2 text-xs font-semibold text-[#0F172A] bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {ctaLabel}
        </button>
      )}
    </aside>
  );
};

export const PWAInstallButton: React.FC<{ variant?: 'light' | 'dark' }> = ({ variant = 'dark' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          variant === 'light'
            ? 'bg-white/10 text-white hover:bg-white/20'
            : 'bg-[#0F172A] text-white hover:bg-slate-800'
        }`}
      >
        <Download className="h-3.5 w-3.5" />
        Install App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuide(true)}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            variant === 'light'
              ? 'bg-white/10 text-white hover:bg-white/20'
              : 'border border-slate-200 bg-white text-[#0F172A] hover:bg-slate-50'
          }`}
        >
          <Smartphone className="h-3.5 w-3.5" />
          Add to Home
        </button>
        {showGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-[#0F172A]">Install Kajufa on iOS</h3>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
                  aria-label="Close"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-3 text-sm text-slate-600 leading-relaxed">
                1. Tap the <strong>Share</strong> icon in Safari.<br />
                2. Scroll down and select <strong>Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="mt-5 w-full rounded-lg bg-[#0F172A] py-2.5 text-sm font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;
  return (
    <div className="fixed bottom-20 md:bottom-5 left-4 z-50 flex items-center gap-2 rounded-lg bg-[#D97706] px-3.5 py-2 text-xs font-semibold text-white shadow-lg">
      <WifiOff className="h-3.5 w-3.5" />
      Offline mode — showing cached catalog
    </div>
  );
};

export const TrustBar: React.FC = () => (
  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 border-y border-[#E2E8F0] bg-white px-5 py-4 rounded-xl">
    {[
      { title: 'Cash on Delivery', desc: 'Pay in PKR at your doorstep nationwide' },
      { title: 'Verified Quality Stock', desc: 'Checked carefully before every dispatch' },
      { title: '7-Day Easy Return', desc: 'Protected for damaged or wrong items' },
      { title: '3-5 Day Delivery', desc: 'Tracked courier to 40+ Pakistani cities' },
    ].map((item) => (
      <div key={item.title} className="flex items-start gap-2.5">
        <ShieldCheck className="h-4 w-4 text-[#16A34A] mt-0.5 shrink-0" />
        <div>
          <div className="text-xs font-bold text-[#0F172A]">{item.title}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">{item.desc}</div>
        </div>
      </div>
    ))}
  </div>
);

export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || 'Something went wrong.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F5F6F8] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-2xl border border-[#E2E8F0] p-6 text-center">
            <KajufaLogo size="lg" className="justify-center" />
            <h1 className="mt-4 text-lg font-bold text-[#0F172A]">We hit a quick snag</h1>
            <p className="mt-2 text-sm text-slate-600">
              Please reload the page to continue shopping on Kajufa.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 px-5 py-2.5 rounded-lg bg-[#F85606] hover:bg-[#EA580C] text-white text-sm font-semibold cursor-pointer"
            >
              Reload Kajufa
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
