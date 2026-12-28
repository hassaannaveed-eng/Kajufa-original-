import type {
  CouponRecord,
  DiscountBasis,
  MarginType,
  OrderStatus,
  ShippingMode,
  ShippingTier,
  ShippingZone,
  StoreSettings,
} from '../types/kajufa';

export const ADMIN_EMAIL = 'onlyforwork6040@gmail.com';
export const PRIVACY_POLICY_URL = 'https://www.termsfeed.com/live/f677e3bc-1541-46a2-8034-395b8b587fbd';
export const ACCOUNT_DELETION_URL = 'https://support-url-generator.com/account-deletion/e6tP7LTm5-_u';
export const FLAT_DELIVERY_CHARGE_PKR = 99;

/** Deterministic referral code from Firebase UID (e.g. KJF-A1B2C3). */
export function getUserReferralCode(uid: string): string {
  const clean = (uid || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (!clean) return 'KJF-KAJUFA';
  let hash = 2166136261;
  for (let i = 0; i < clean.length; i++) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const suffix = (hash >>> 0).toString(36).toUpperCase().padStart(6, '0').slice(-6);
  return `KJF-${suffix}`;
}

export const DEFAULT_MAX_CATALOG_PRODUCTS = 10000;
export const MAX_CATALOG_PRODUCTS_CAP = 100000;
export const DEFAULT_APP_DOWNLOAD_URL = 'https://kajufa.ai.studio';

export function resolveCatalogLimit(value?: number | null): number {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_MAX_CATALOG_PRODUCTS;
  return Math.max(100, Math.min(MAX_CATALOG_PRODUCTS_CAP, n));
}

export function resolveAppDownloadUrl(value?: string | null): string {
  const trimmed = (value || '').trim();
  if (!trimmed) return DEFAULT_APP_DOWNLOAD_URL;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return DEFAULT_APP_DOWNLOAD_URL;
}

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  brandName: 'Kajufa',
  currencyCode: 'PKR',
  currencySymbol: 'Rs.',
  logoUrl: '/kajufa-logo.png',
  primaryColor: '#F85606',
  secondaryColor: '#0F172A',
  surfaceColor: '#F5F6F8',
  showNativeAdPlaceholders: true,
  freeShippingThresholdPkr: 0,
  defaultShippingMode: 'combined',
  supportPhone: '',
  supportEmail: 'kajufaofficial@gmail.com',
  returnPolicySummary: '7-day easy return for damaged, defective, or wrong items with unboxing proof.',
  flashSaleEnabled: false,
  flashSaleTitle: 'Flash Sale',
  flashSaleEndsAt: '',
  flashSaleProductIds: [],
  announcementText: '',
  heroBannerUrl: '',
  promoBannerEnabled: false,
  promoBannerTitle: '',
  promoBannerSubtitle: '',
  promoBannerCtaLabel: 'Shop Offer',
  promoBannerCategorySlug: 'all',
  maxCatalogProducts: DEFAULT_MAX_CATALOG_PRODUCTS,
  appDownloadUrl: DEFAULT_APP_DOWNLOAD_URL,
};

export const PAKISTAN_CITIES: string[] = [
  'Karachi',
  'Lahore',
  'Islamabad',
  'Rawalpindi',
  'Faisalabad',
  'Multan',
  'Peshawar',
  'Quetta',
  'Sialkot',
  'Gujranwala',
  'Hyderabad',
  'Bahawalpur',
  'Sargodha',
  'Sukkur',
  'Abbottabad',
  'Mardan',
  'Sahiwal',
  'Gujrat',
  'Sheikhupura',
  'Jhelum',
  'Rahim Yar Khan',
  'Larkana',
  'Okara',
  'Kasur',
  'Mirpur (AJK)',
  'Muzaffarabad',
  'Gilgit',
  'Skardu',
  'Swat (Mingora)',
  'Dera Ghazi Khan',
  'Dera Ismail Khan',
  'Bahawalnagar',
  'Jhang',
  'Wah Cantt',
  'Attock',
  'Chakwal',
  'Nawabshah',
  'Gwadar',
  'Turbat',
  'Khuzdar',
];

export const DEFAULT_SHIPPING_ZONES: ShippingZone[] = [
  {
    id: 'zone-same-city',
    name: 'Metro Express (Lahore / Islamabad / Rawalpindi)',
    tier: 'same_city',
    cities: ['Lahore', 'Islamabad', 'Rawalpindi', 'Wah Cantt'],
    baseFeePkr: FLAT_DELIVERY_CHARGE_PKR,
    addonItemFeePkr: 0,
    perKgFeePkr: 0,
    estimatedDays: '2-3 working days',
    isActive: true,
  },
  {
    id: 'zone-standard',
    name: 'Nationwide Standard Cities',
    tier: 'standard',
    cities: [
      'Karachi', 'Faisalabad', 'Multan', 'Peshawar', 'Sialkot', 'Gujranwala',
      'Hyderabad', 'Bahawalpur', 'Sargodha', 'Sukkur', 'Abbottabad', 'Mardan',
      'Sahiwal', 'Gujrat', 'Sheikhupura', 'Jhelum', 'Rahim Yar Khan', 'Larkana',
      'Okara', 'Kasur', 'Dera Ghazi Khan', 'Jhang', 'Attock', 'Chakwal', 'Nawabshah',
    ],
    baseFeePkr: FLAT_DELIVERY_CHARGE_PKR,
    addonItemFeePkr: 0,
    perKgFeePkr: 0,
    estimatedDays: '3-5 working days',
    isActive: true,
  },
  {
    id: 'zone-remote',
    name: 'Remote & Northern / Balochistan Areas',
    tier: 'remote',
    cities: ['Quetta', 'Mirpur (AJK)', 'Muzaffarabad', 'Gilgit', 'Skardu', 'Swat (Mingora)', 'Dera Ismail Khan', 'Bahawalnagar', 'Gwadar', 'Turbat', 'Khuzdar'],
    baseFeePkr: FLAT_DELIVERY_CHARGE_PKR,
    addonItemFeePkr: 0,
    perKgFeePkr: 0,
    estimatedDays: '5-7 working days',
    isActive: true,
  },
];

export const DEFAULT_COUPONS: CouponRecord[] = [
  {
    id: 'KAJUFA10',
    code: 'KAJUFA10',
    description: '10% off on orders above Rs. 1,500 (max Rs. 500)',
    discountType: 'percent',
    discountValue: 10,
    maxDiscountPkr: 500,
    minSubtotalPkr: 1500,
    firstOrderOnly: false,
    usageLimitTotal: 500,
    usageCountTotal: 0,
    usageLimitPerUser: 2,
    startsAt: '2025-01-01T00:00:00.000Z',
    expiresAt: '2028-12-31T23:59:59.000Z',
    isActive: true,
  },
  {
    id: 'WELCOME250',
    code: 'WELCOME250',
    description: 'Rs. 250 flat off on your first Kajufa order above Rs. 1,200',
    discountType: 'fixed_pkr',
    discountValue: 250,
    maxDiscountPkr: 250,
    minSubtotalPkr: 1200,
    firstOrderOnly: true,
    usageLimitTotal: 1000,
    usageCountTotal: 0,
    usageLimitPerUser: 1,
    startsAt: '2025-01-01T00:00:00.000Z',
    expiresAt: '2028-12-31T23:59:59.000Z',
    isActive: true,
  },
  {
    id: 'POWER15',
    code: 'POWER15',
    description: '15% off on Power Banks above Rs. 2,000',
    discountType: 'percent',
    discountValue: 15,
    maxDiscountPkr: 750,
    minSubtotalPkr: 2000,
    firstOrderOnly: false,
    eligibleCategorySlug: 'power-banks',
    usageLimitTotal: 250,
    usageCountTotal: 0,
    usageLimitPerUser: 1,
    startsAt: '2025-01-01T00:00:00.000Z',
    expiresAt: '2028-12-31T23:59:59.000Z',
    isActive: true,
  },
];

export const ORDER_STATUS_META: Record<
  OrderStatus,
  { label: string; colorClass: string; textClass: string; next: OrderStatus[] }
> = {
  pending_verification: {
    label: 'Pending Verification',
    colorClass: 'bg-amber-50 border-amber-200',
    textClass: 'text-amber-700',
    next: ['stock_checked', 'cancelled'],
  },
  stock_checked: {
    label: 'Stock Checked',
    colorClass: 'bg-sky-50 border-sky-200',
    textClass: 'text-sky-700',
    next: ['ordered_from_supplier', 'cancelled'],
  },
  ordered_from_supplier: {
    label: 'Processing & Packing',
    colorClass: 'bg-indigo-50 border-indigo-200',
    textClass: 'text-indigo-700',
    next: ['shipped', 'cancelled'],
  },
  shipped: {
    label: 'Shipped',
    colorClass: 'bg-orange-50 border-orange-200',
    textClass: 'text-[#EA580C]',
    next: ['delivered', 'returned'],
  },
  delivered: {
    label: 'Delivered',
    colorClass: 'bg-emerald-50 border-emerald-200',
    textClass: 'text-[#16A34A]',
    next: ['returned'],
  },
  cancelled: {
    label: 'Cancelled',
    colorClass: 'bg-rose-50 border-rose-200',
    textClass: 'text-[#DC2626]',
    next: [],
  },
  returned: {
    label: 'Returned',
    colorClass: 'bg-slate-100 border-slate-300',
    textClass: 'text-slate-700',
    next: [],
  },
};

export function formatPkr(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `Rs. ${safe.toLocaleString('en-PK')}`;
}

export function normalizePakistanPhone(phone: string): string {
  return phone.replace(/[\s\-()]/g, '').trim();
}

export function isValidPakistanPhone(phone: string): boolean {
  const cleaned = normalizePakistanPhone(phone);
  return /^(03[0-9]{9}|\+923[0-9]{9})$/.test(cleaned);
}

const roundPkr = (v: number) => Math.round(v * 100) / 100;

export function calculateProductPricing(input: {
  basePricePkr: number;
  marginType: MarginType;
  profitMarginValue: number;
  discountBasis: DiscountBasis;
  productDiscountPercent: number;
  variantPriceDeltaPkr?: number;
  minAllowedProfitPkr?: number;
}) {
  const base = Math.max(0, input.basePricePkr);
  const delta = input.variantPriceDeltaPkr ?? 0;
  const minProfit = input.minAllowedProfitPkr ?? 0;
  const marginAmountPkr =
    input.marginType === 'fixed'
      ? Math.max(0, input.profitMarginValue)
      : (base * Math.max(0, input.profitMarginValue)) / 100;
  const preDiscountPricePkr = Math.max(0, base + marginAmountPkr + delta);
  const pct = Math.min(100, Math.max(0, input.productDiscountPercent));
  const discountBase = input.discountBasis === 'base_only' ? base : preDiscountPricePkr;
  let finalUnitPricePkr = preDiscountPricePkr - (discountBase * pct) / 100;
  const floorPrice = base + delta + minProfit;
  let isProfitGuardTriggered = false;
  if (finalUnitPricePkr < floorPrice) {
    finalUnitPricePkr = floorPrice;
    isProfitGuardTriggered = true;
  }
  finalUnitPricePkr = roundPkr(Math.max(0, finalUnitPricePkr));
  return {
    marginAmountPkr: roundPkr(marginAmountPkr),
    preDiscountPricePkr: roundPkr(preDiscountPricePkr),
    discountAmountPkr: roundPkr(Math.max(0, preDiscountPricePkr - finalUnitPricePkr)),
    finalUnitPricePkr,
    expectedProfitPerUnitPkr: roundPkr(finalUnitPricePkr - (base + delta)),
    isProfitGuardTriggered,
  };
}

export interface PricedLineItem {
  productId: string;
  categorySlug?: string | null;
  quantity: number;
  finalUnitPricePkr: number;
  weightGrams?: number;
  freeDelivery?: boolean;
}

export function isCouponPastExpiry(coupon: { expiresAt?: string | null }, now: Date = new Date()): boolean {
  if (!coupon.expiresAt) return false;
  const ts = Date.parse(coupon.expiresAt);
  return Number.isFinite(ts) && now.getTime() > ts;
}

export function validateAndApplyCoupon(
  coupon: CouponRecord | null,
  ctx: {
    now?: Date;
    userCompletedOrdersCount: number;
    userCouponRedemptionsCount: number;
    items: PricedLineItem[];
  }
): { valid: boolean; reason?: string; couponId?: string; code?: string; description?: string; discountAmountPkr: number } {
  const subtotal = ctx.items.reduce((s, i) => s + i.finalUnitPricePkr * i.quantity, 0);
  const now = ctx.now ?? new Date();
  if (!coupon || !coupon.isActive) {
    return { valid: false, reason: 'Invalid or inactive coupon code.', discountAmountPkr: 0 };
  }
  if (now < new Date(coupon.startsAt) || (coupon.expiresAt && now > new Date(coupon.expiresAt))) {
    return { valid: false, reason: 'Coupon has expired or is not active yet.', discountAmountPkr: 0 };
  }
  if (coupon.usageLimitTotal != null && coupon.usageCountTotal >= coupon.usageLimitTotal) {
    return { valid: false, reason: 'Coupon total usage limit reached.', discountAmountPkr: 0 };
  }
  if (ctx.userCouponRedemptionsCount >= coupon.usageLimitPerUser) {
    return { valid: false, reason: 'You have reached the usage limit for this coupon.', discountAmountPkr: 0 };
  }
  if (coupon.firstOrderOnly && ctx.userCompletedOrdersCount > 0) {
    return { valid: false, reason: 'This coupon is valid for first orders only.', discountAmountPkr: 0 };
  }
  if (subtotal < coupon.minSubtotalPkr) {
    return {
      valid: false,
      reason: `Minimum order ${formatPkr(coupon.minSubtotalPkr)} required.`,
      discountAmountPkr: 0,
    };
  }
  const eligible = ctx.items.filter(
    (i) =>
      (!coupon.eligibleProductId || i.productId === coupon.eligibleProductId) &&
      (!coupon.eligibleCategorySlug || i.categorySlug === coupon.eligibleCategorySlug)
  );
  const eligibleSubtotal = eligible.reduce((s, i) => s + i.finalUnitPricePkr * i.quantity, 0);
  if (eligibleSubtotal <= 0) {
    return { valid: false, reason: 'Coupon is not eligible for items in your cart.', discountAmountPkr: 0 };
  }
  let discount =
    coupon.discountType === 'percent' ? (eligibleSubtotal * coupon.discountValue) / 100 : coupon.discountValue;
  if (coupon.maxDiscountPkr != null) discount = Math.min(discount, coupon.maxDiscountPkr);
  return {
    valid: true,
    couponId: coupon.id,
    code: coupon.code.toUpperCase(),
    description: coupon.description,
    discountAmountPkr: roundPkr(Math.min(discount, eligibleSubtotal)),
  };
}

export function calculateDarazShipping(input: {
  city: string;
  zones: ShippingZone[];
  mode: ShippingMode;
  subtotalAfterProductDiscountsPkr: number;
  couponDiscountPkr: number;
  freeShippingThresholdPkr?: number | null;
  items: PricedLineItem[];
}) {
  const norm = input.city.trim().toLowerCase();
  const active = input.zones.filter((z) => z.isActive);
  const zone =
    active.find((z) => z.cities.some((c) => c.trim().toLowerCase() === norm)) ??
    active.find((z) => z.tier === 'standard') ??
    active[0];
  const netMerch = Math.max(0, input.subtotalAfterProductDiscountsPkr - input.couponDiscountPkr);
  if (input.freeShippingThresholdPkr != null && input.freeShippingThresholdPkr > 0 && netMerch >= input.freeShippingThresholdPkr) {
    return {
      zoneId: zone?.id ?? null,
      zoneName: zone?.name ?? 'Default Nationwide',
      tier: zone?.tier ?? ('standard' as ShippingTier),
      estimatedDays: zone?.estimatedDays ?? '3-5 working days',
      shippingFeePkr: 0,
      isFreeShipping: true,
    };
  }
  if (!zone) {
    return {
      zoneId: null,
      zoneName: 'Default Nationwide',
      tier: 'standard' as ShippingTier,
      estimatedDays: '3-5 working days',
      shippingFeePkr: input.items.length > 0 ? FLAT_DELIVERY_CHARGE_PKR : 0,
      isFreeShipping: false,
    };
  }
  const units = input.items.reduce((s, i) => s + i.quantity, 0);
  const kg = input.items.reduce((s, i) => s + (i.weightGrams ?? 500) * i.quantity, 0) / 1000;
  const billableKg = Math.max(0, kg - 0.5);
  const fee =
    input.mode === 'per_item'
      ? zone.baseFeePkr * Math.max(1, units) + billableKg * zone.perKgFeePkr
      : zone.baseFeePkr + Math.max(0, units - 1) * zone.addonItemFeePkr + billableKg * zone.perKgFeePkr;
  return {
    zoneId: zone.id,
    zoneName: zone.name,
    tier: zone.tier,
    estimatedDays: zone.estimatedDays,
    shippingFeePkr: input.items.length > 0 ? roundPkr(Math.max(0, fee)) : 0,
    isFreeShipping: false,
  };
}

export function safeExternalUrl(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
  } catch {
    return null;
  }
  return null;
}

export function sanitizeDocId(raw: string): string {
  return raw
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 120) || `doc-${Date.now()}`;
}

/** Removes keys whose values are null or undefined (Firestore security rules reject null for optional typed fields). */
export function stripNullish<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  Object.entries(obj).forEach(([k, v]) => {
    if (v !== null && v !== undefined) {
      out[k] = v;
    }
  });
  return out;
}

