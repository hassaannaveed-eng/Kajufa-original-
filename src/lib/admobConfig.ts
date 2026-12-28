import type { AppRoute } from '../types/kajufa';

/**
 * Kajufa Google AdMob configuration & Amazon Appstore policy guardrails.
 *
 * NOTE: Google AdMob serves real ads ONLY inside a native Android/iOS wrapper
 * (Capacitor / Android Studio APK). On standard web browsers these helpers cleanly no-op
 * so zero fake ads, broken scripts, or policy-violating popups ever appear.
 */
export const ADMOB_CONFIG = {
  appId: 'ca-app-pub-4728107696043060~7557421079',
  publisherId: 'pub-4728107696043060',
  appOpenUnitId: 'ca-app-pub-4728107696043060/5304305595',
  bannerUnitId: 'ca-app-pub-4728107696043060/3015540839',
  interstitialUnitId: 'ca-app-pub-4728107696043060/3426604372',
  // Policy-safe limits: never spam shoppers or interrupt purchases.
  appOpenCooldownMs: 4 * 60 * 60 * 1000, // max once every 4 hours
  appOpenMinAwayMs: 30 * 1000, // only after 30s+ in background
  interstitialCooldownMs: 3 * 60 * 1000, // max once every 3 minutes
  interstitialMinNavigations: 4, // wait for natural browsing transitions
  testMode: false,
} as const;

/** Banner ads are allowed ONLY on calm browsing routes (never near Cart, Checkout, Buy Now, Auth, Wallet, or Admin). */
export const BANNER_ALLOWED_ROUTES: ReadonlySet<AppRoute> = new Set<AppRoute>([
  'home',
  'categories',
  'search',
  'resell',
]);

/** Full-screen interstitial ads are strictly limited to safe browsing route transitions. */
export const INTERSTITIAL_ALLOWED_ROUTES: ReadonlySet<AppRoute> = new Set<AppRoute>([
  'home',
  'categories',
  'search',
  'resell',
]);

/** App Open ads must NEVER interrupt sensitive or conversion routes. */
export const APP_OPEN_BLOCKED_ROUTES: ReadonlySet<AppRoute> = new Set<AppRoute>([
  'cart',
  'checkout',
  'order-confirmation',
  'auth',
  'wallet',
  'admin',
]);

const APP_OPEN_STORAGE_KEY = 'kajufa_admob_last_app_open_ms';
const INTERSTITIAL_STORAGE_KEY = 'kajufa_admob_last_interstitial_ms';

interface CapacitorAdMobPlugin {
  initialize?: (opts?: { initializeForTesting?: boolean }) => Promise<void>;
  showBanner?: (opts: {
    adId: string;
    adSize?: string;
    position?: 'TOP_CENTER' | 'BOTTOM_CENTER';
    margin?: number;
    isTesting?: boolean;
  }) => Promise<void>;
  hideBanner?: () => Promise<void>;
  removeBanner?: () => Promise<void>;
  loadAppOpen?: (opts: { adId: string; isTesting?: boolean }) => Promise<void>;
  showAppOpen?: () => Promise<void>;
  prepareInterstitial?: (opts: { adId: string; isTesting?: boolean }) => Promise<void>;
  showInterstitial?: () => Promise<void>;
}

interface CustomAndroidAdBridge {
  init?: (appId: string) => void;
  showBanner?: (unitId: string) => void;
  hideBanner?: () => void;
  showAppOpen?: (unitId: string) => void;
  showInterstitial?: (unitId: string) => void;
}

declare global {
  interface Window {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      Plugins?: {
        AdMob?: CapacitorAdMobPlugin;
      };
    };
    KajufaAdBridge?: CustomAndroidAdBridge;
  }
}

export function isNativeAdRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.KajufaAdBridge) return true;
  if (window.Capacitor?.isNativePlatform?.() && window.Capacitor.Plugins?.AdMob) {
    return true;
  }
  return false;
}

export function canShowBannerOnRoute(route: AppRoute): boolean {
  return BANNER_ALLOWED_ROUTES.has(route);
}

export function canShowAppOpenOnRoute(route: AppRoute): boolean {
  return !APP_OPEN_BLOCKED_ROUTES.has(route);
}

export function canShowInterstitialOnRoute(route: AppRoute): boolean {
  return INTERSTITIAL_ALLOWED_ROUTES.has(route);
}

function readTimestamp(key: string): number {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeTimestamp(key: string, ts: number): void {
  try {
    window.localStorage.setItem(key, String(ts));
  } catch {
    // ignore storage errors
  }
}

export function isAppOpenCooldownElapsed(nowMs: number = Date.now()): boolean {
  return nowMs - readTimestamp(APP_OPEN_STORAGE_KEY) >= ADMOB_CONFIG.appOpenCooldownMs;
}

export function isInterstitialCooldownElapsed(nowMs: number = Date.now()): boolean {
  return nowMs - readTimestamp(INTERSTITIAL_STORAGE_KEY) >= ADMOB_CONFIG.interstitialCooldownMs;
}

export async function initializeNativeAdMob(): Promise<boolean> {
  if (!isNativeAdRuntime()) return false;
  try {
    const cap = window.Capacitor?.Plugins?.AdMob;
    if (cap?.initialize) {
      await cap.initialize({
        initializeForTesting: ADMOB_CONFIG.testMode,
      });
      await cap.loadAppOpen?.({
        adId: ADMOB_CONFIG.appOpenUnitId,
        isTesting: ADMOB_CONFIG.testMode,
      });
      await cap.prepareInterstitial?.({
        adId: ADMOB_CONFIG.interstitialUnitId,
        isTesting: ADMOB_CONFIG.testMode,
      });
      return true;
    }
    if (window.KajufaAdBridge?.init) {
      window.KajufaAdBridge.init(ADMOB_CONFIG.appId);
      return true;
    }
  } catch (err) {
    console.warn('AdMob init skipped:', err);
  }
  return false;
}

export async function syncNativeBannerForRoute(route: AppRoute): Promise<boolean> {
  if (!isNativeAdRuntime()) return false;
  const shouldShow = canShowBannerOnRoute(route);
  try {
    const cap = window.Capacitor?.Plugins?.AdMob;
    if (cap) {
      if (shouldShow && cap.showBanner) {
        await cap.showBanner({
          adId: ADMOB_CONFIG.bannerUnitId,
          adSize: 'ADAPTIVE_BANNER',
          position: 'BOTTOM_CENTER',
          // Keep clear above the fixed mobile bottom nav so clicks never overlap navigation.
          margin: 68,
          isTesting: ADMOB_CONFIG.testMode,
        });
        return true;
      }
      if (!shouldShow && cap.hideBanner) {
        await cap.hideBanner();
      }
      return false;
    }

    if (window.KajufaAdBridge) {
      if (shouldShow) {
        window.KajufaAdBridge.showBanner?.(ADMOB_CONFIG.bannerUnitId);
        return true;
      }
      window.KajufaAdBridge.hideBanner?.();
      return false;
    }
  } catch (err) {
    console.warn('AdMob banner toggle skipped:', err);
  }
  return false;
}

export async function maybeShowNativeAppOpen(route: AppRoute): Promise<boolean> {
  if (!isNativeAdRuntime()) return false;
  if (!canShowAppOpenOnRoute(route)) return false;
  if (!isAppOpenCooldownElapsed()) return false;

  try {
    const cap = window.Capacitor?.Plugins?.AdMob;
    if (cap?.showAppOpen) {
      await cap.showAppOpen();
      writeTimestamp(APP_OPEN_STORAGE_KEY, Date.now());
      // Preload the next one silently for the next 4h window
      void cap.loadAppOpen?.({
        adId: ADMOB_CONFIG.appOpenUnitId,
        isTesting: ADMOB_CONFIG.testMode,
      });
      return true;
    }
    if (window.KajufaAdBridge?.showAppOpen) {
      window.KajufaAdBridge.showAppOpen(ADMOB_CONFIG.appOpenUnitId);
      writeTimestamp(APP_OPEN_STORAGE_KEY, Date.now());
      return true;
    }
  } catch (err) {
    console.warn('AdMob app-open skipped:', err);
  }
  return false;
}

export async function maybeShowNativeInterstitial(route: AppRoute): Promise<boolean> {
  if (!isNativeAdRuntime()) return false;
  if (!canShowInterstitialOnRoute(route)) return false;
  if (!isInterstitialCooldownElapsed()) return false;

  try {
    const cap = window.Capacitor?.Plugins?.AdMob;
    if (cap?.showInterstitial) {
      await cap.showInterstitial();
      writeTimestamp(INTERSTITIAL_STORAGE_KEY, Date.now());
      // Preload the next interstitial silently for after cooldown
      void cap.prepareInterstitial?.({
        adId: ADMOB_CONFIG.interstitialUnitId,
        isTesting: ADMOB_CONFIG.testMode,
      });
      return true;
    }
    if (window.KajufaAdBridge?.showInterstitial) {
      window.KajufaAdBridge.showInterstitial(ADMOB_CONFIG.interstitialUnitId);
      writeTimestamp(INTERSTITIAL_STORAGE_KEY, Date.now());
      return true;
    }
  } catch (err) {
    console.warn('AdMob interstitial skipped:', err);
  }
  return false;
}
