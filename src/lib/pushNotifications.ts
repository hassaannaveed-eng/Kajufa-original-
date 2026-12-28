import type { CatalogProduct, CouponRecord, StoreAlertRecord, StoreAlertType, StoreSettings } from '../types/kajufa';

const PREFS_KEY = 'kjf_push_prefs_v1';
const READ_IDS_KEY = 'kjf_alert_read_ids_v1';
const NOTIFIED_IDS_KEY = 'kjf_alert_notified_ids_v1';
const KNOWN_PRODUCT_COUNT_KEY = 'kjf_known_product_ids_v1';

export interface NotificationPrefs {
  enabled: boolean;
  newStock: boolean;
  salesAndDiscounts: boolean;
  couponExpiry: boolean;
  announcements: boolean;
}

const DEFAULT_PREFS: NotificationPrefs = {
  enabled: false,
  newStock: true,
  salesAndDiscounts: true,
  couponExpiry: true,
  announcements: true,
};

export function getNotificationPrefs(): NotificationPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<NotificationPrefs>;
    return {
      enabled: parsed.enabled === true,
      newStock: parsed.newStock !== false,
      salesAndDiscounts: parsed.salesAndDiscounts !== false,
      couponExpiry: parsed.couponExpiry !== false,
      announcements: parsed.announcements !== false,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function saveNotificationPrefs(prefs: NotificationPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore quota errors
  }
}

export function getReadAlertIds(): Set<string> {
  try {
    const raw = localStorage.getItem(READ_IDS_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as unknown;
    return Array.isArray(arr) ? new Set(arr.filter((x): x is string => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

export function saveReadAlertIds(ids: Set<string>): void {
  try {
    const trimmed = Array.from(ids).slice(-120);
    localStorage.setItem(READ_IDS_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore
  }
}

export function getNotifiedAlertIds(): Set<string> {
  try {
    const raw = localStorage.getItem(NOTIFIED_IDS_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as unknown;
    return Array.isArray(arr) ? new Set(arr.filter((x): x is string => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

export function saveNotifiedAlertIds(ids: Set<string>): void {
  try {
    const trimmed = Array.from(ids).slice(-120);
    localStorage.setItem(NOTIFIED_IDS_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore
  }
}

export function isPushSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!isPushSupported()) return 'unsupported';
  return Notification.permission;
}

export function isAlertTypeAllowed(type: StoreAlertType, prefs: NotificationPrefs): boolean {
  if (type === 'new_stock') return prefs.newStock;
  if (type === 'sale' || type === 'discount') return prefs.salesAndDiscounts;
  if (type === 'coupon_expiring') return prefs.couponExpiry;
  return prefs.announcements;
}

export async function sendBrowserPushNotification(alert: StoreAlertRecord): Promise<boolean> {
  if (!isPushSupported() || Notification.permission !== 'granted') return false;

  const options: NotificationOptions = {
    body: alert.body,
    icon: '/pwa-192x192.png',
    badge: '/favicon.png',
    tag: `kajufa-${alert.id}`,
    data: {
      url: '/',
      targetRoute: alert.targetRoute || 'home',
      targetId: alert.targetId || '',
      alertId: alert.id,
    },
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
      ]);
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(alert.title, options);
        return true;
      }
    }
  } catch {
    // fall back to window Notification
  }

  try {
    new Notification(alert.title, options);
    return true;
  } catch {
    return false;
  }
}

/**
 * Automatically derives real, non-spammy store alerts from live catalog, flash sale, and coupons.
 * Runs 100% client-side with zero paid push server required.
 */
export function computeAutoAlerts(params: {
  products: CatalogProduct[];
  coupons: CouponRecord[];
  settings: StoreSettings;
}): StoreAlertRecord[] {
  const { products, coupons, settings } = params;
  const now = Date.now();
  const alerts: StoreAlertRecord[] = [];

  // 1. Active Flash Sale alert
  if (settings.flashSaleEnabled) {
    const endMs = settings.flashSaleEndsAt ? Date.parse(settings.flashSaleEndsAt) : NaN;
    if (Number.isNaN(endMs) || endMs > now) {
      const title = settings.flashSaleTitle?.trim() || 'Flash Sale Live Now!';
      const endTag = !Number.isNaN(endMs) ? settings.flashSaleEndsAt?.slice(0, 10) : new Date().toISOString().slice(0, 10);
      alerts.push({
        id: `auto-flash-${endTag}`,
        type: 'sale',
        title,
        body: 'Limited-time discounts are live across Kajufa Pakistan. Tap to shop deals before they end!',
        targetRoute: 'home',
        createdAt: new Date().toISOString(),
        isAuto: true,
      });
    }
  }

  // 2. Coupons expiring within 48 hours (1 alert per coupon per day)
  const todayKey = new Date().toISOString().slice(0, 10);
  for (const coupon of coupons) {
    if (!coupon.isActive || !coupon.expiresAt) continue;
    const expMs = Date.parse(coupon.expiresAt);
    if (Number.isNaN(expMs) || expMs <= now) continue;
    const hoursLeft = (expMs - now) / (1000 * 60 * 60);
    if (hoursLeft <= 48) {
      const timeText =
        hoursLeft < 1
          ? 'less than 1 hour'
          : hoursLeft < 24
          ? `${Math.ceil(hoursLeft)} hours`
          : `${Math.ceil(hoursLeft / 24)} days`;
      const offer =
        coupon.discountType === 'percent'
          ? `${coupon.discountValue}% OFF`
          : `Rs. ${coupon.discountValue} OFF`;
      alerts.push({
        id: `auto-coupon-exp-${coupon.code}-${todayKey}`,
        type: 'coupon_expiring',
        title: `Coupon ${coupon.code} expiring in ${timeText}!`,
        body: `Use code ${coupon.code} for ${offer} before it expires.`,
        targetRoute: 'home',
        targetId: coupon.code,
        createdAt: new Date().toISOString(),
        expiresAt: coupon.expiresAt,
        isAuto: true,
      });
    }
  }

  // 3. New Stock / Newly Added Products detection (compares current product IDs vs last visit)
  if (products.length > 0) {
    try {
      const rawKnown = localStorage.getItem(KNOWN_PRODUCT_COUNT_KEY);
      const currentIds = products.map((p) => p.id);
      if (!rawKnown) {
        // First visit: remember baseline without spamming, show 1 gentle New Arrivals alert
        localStorage.setItem(KNOWN_PRODUCT_COUNT_KEY, JSON.stringify(currentIds.slice(0, 600)));
        alerts.push({
          id: `auto-welcome-stock-${todayKey}`,
          type: 'new_stock',
          title: 'New Arrivals Ready to Shop',
          body: `Browse ${products.length}+ curated products with Cash on Delivery across Pakistan.`,
          targetRoute: 'categories',
          targetId: 'all',
          createdAt: new Date().toISOString(),
          isAuto: true,
        });
      } else {
        const knownSet = new Set<string>(JSON.parse(rawKnown) as string[]);
        const added = products.filter((p) => !knownSet.has(p.id));
        if (added.length > 0) {
          localStorage.setItem(KNOWN_PRODUCT_COUNT_KEY, JSON.stringify(currentIds.slice(0, 600)));
          const first = added[0];
          alerts.push({
            id: `auto-new-stock-${todayKey}-${added.length}`,
            type: 'new_stock',
            title:
              added.length === 1
                ? 'New Product Just Arrived!'
                : `${added.length} New Products Arrived!`,
            body:
              added.length === 1
                ? `${first.title} is now in stock on Kajufa.`
                : `Check out "${first.title}" and ${added.length - 1} more fresh arrivals.`,
            targetRoute: 'product',
            targetId: first.id,
            createdAt: new Date().toISOString(),
            isAuto: true,
          });
        }
      }
    } catch {
      // ignore storage errors
    }
  }

  // 4. Discount deals alert (if any discounted products exist and no flash sale alert shown)
  const discountedCount = products.filter((p) => p.productDiscountPercent >= 10 && p.stockQty > 0).length;
  if (discountedCount > 0 && !settings.flashSaleEnabled) {
    const maxDisc = Math.round(
      Math.max(...products.map((p) => p.productDiscountPercent || 0))
    );
    alerts.push({
      id: `auto-discount-${todayKey}`,
      type: 'discount',
      title: `Up to ${maxDisc}% Off Today`,
      body: `${discountedCount} products currently have live discounts. Tap to explore savings!`,
      targetRoute: 'categories',
      targetId: 'all',
      createdAt: new Date().toISOString(),
      isAuto: true,
    });
  }

  return alerts;
}
