import type { CatalogProduct, OrderItemRecord, OrderRecord } from '../types/kajufa';

export type SocialCardMode = 'ask_friend' | 'ordered_flex';

export interface SocialCardTheme {
  id: string;
  name: string;
  bgStart: string;
  bgEnd: string;
  accent: string;
  cardBg: string;
  cardText: string;
  messageColor: string;
  watermarkColor: string;
  eyebrowBg: string;
  eyebrowText: string;
}

export interface SocialCardFont {
  id: string;
  label: string;
  family: string;
  weight: string;
  italic?: boolean;
}

export interface SocialCardPayload {
  mode: SocialCardMode;
  title: string;
  imageUrl?: string;
  pricePkr: number;
  compareAtPricePkr?: number;
  discountPercent?: number;
  orderNumber?: string;
  categoryName?: string;
}

export interface OrderFlexNotification {
  id: string;
  orderId: string;
  orderNumber: string;
  title: string;
  body: string;
  createdAt: string;
  card: SocialCardPayload;
}

export const SOCIAL_CARD_THEMES: SocialCardTheme[] = [
  {
    id: 'sunset',
    name: 'Sunset Glow',
    bgStart: '#FF6B2B',
    bgEnd: '#BE123C',
    accent: '#F85606',
    cardBg: '#FFFFFF',
    cardText: '#0F172A',
    messageColor: '#FFFFFF',
    watermarkColor: 'rgba(255,255,255,0.09)',
    eyebrowBg: 'rgba(255,255,255,0.22)',
    eyebrowText: '#FFFFFF',
  },
  {
    id: 'midnight',
    name: 'Midnight Luxe',
    bgStart: '#011627',
    bgEnd: '#0A3352',
    accent: '#24B4C2',
    cardBg: '#FFFFFF',
    cardText: '#0F172A',
    messageColor: '#FFFFFF',
    watermarkColor: 'rgba(36,180,194,0.11)',
    eyebrowBg: 'rgba(36,180,194,0.24)',
    eyebrowText: '#E0F7FA',
  },
  {
    id: 'rose',
    name: 'Rose Velvet',
    bgStart: '#DB2777',
    bgEnd: '#581C87',
    accent: '#DB2777',
    cardBg: '#FFF7FA',
    cardText: '#1F1229',
    messageColor: '#FFFFFF',
    watermarkColor: 'rgba(255,255,255,0.09)',
    eyebrowBg: 'rgba(255,255,255,0.22)',
    eyebrowText: '#FFFFFF',
  },
  {
    id: 'emerald',
    name: 'Emerald Mint',
    bgStart: '#047857',
    bgEnd: '#0F766E',
    accent: '#059669',
    cardBg: '#FFFFFF',
    cardText: '#0F172A',
    messageColor: '#FFFFFF',
    watermarkColor: 'rgba(255,255,255,0.09)',
    eyebrowBg: 'rgba(255,255,255,0.22)',
    eyebrowText: '#FFFFFF',
  },
  {
    id: 'lavender',
    name: 'Royal Iris',
    bgStart: '#4338CA',
    bgEnd: '#7C3AED',
    accent: '#6D28D9',
    cardBg: '#FFFFFF',
    cardText: '#0F172A',
    messageColor: '#FFFFFF',
    watermarkColor: 'rgba(255,255,255,0.09)',
    eyebrowBg: 'rgba(255,255,255,0.22)',
    eyebrowText: '#FFFFFF',
  },
  {
    id: 'pearl',
    name: 'Cream Editorial',
    bgStart: '#FFF1E6',
    bgEnd: '#FDE2E4',
    accent: '#F85606',
    cardBg: '#FFFFFF',
    cardText: '#0F172A',
    messageColor: '#0F172A',
    watermarkColor: 'rgba(15,23,42,0.055)',
    eyebrowBg: 'rgba(248,86,6,0.12)',
    eyebrowText: '#C2410C',
  },
];

export const SOCIAL_CARD_FONTS: SocialCardFont[] = [
  { id: 'jakarta', label: 'Modern Bold', family: '"Plus Jakarta Sans", system-ui, sans-serif', weight: '800' },
  { id: 'script', label: 'Handwritten', family: '"Caveat", cursive', weight: '700' },
  { id: 'serif', label: 'Classic Serif', family: '"Playfair Display", Georgia, serif', weight: '700', italic: true },
  { id: 'poppins', label: 'Clean Round', family: '"Poppins", system-ui, sans-serif', weight: '700' },
  { id: 'mono', label: 'Editorial Mono', family: '"IBM Plex Mono", monospace', weight: '600' },
];

export const ASK_FRIEND_QUICK_LINES = [
  'Dila do na bhai',
  'Meri treat next time, ye dila do!',
  'Birthday gift mil gaya, bas le do!',
];

export const ORDERED_FLEX_QUICK_LINES = [
  'Tum to nhi dilwate khud hi le lia',
  'No worries, bought it myself!',
  'Waiting for nobody — ORDERED!',
];

export const ORDER_FLEX_EVENT = 'kajufa:order-flex-updated';
const ORDER_FLEX_STORAGE_KEY = 'kajufa_order_flex_alerts_v1';

export function buildCardPayloadFromProduct(
  product: CatalogProduct,
  mode: SocialCardMode = 'ask_friend'
): SocialCardPayload {
  return {
    mode,
    title: product.title,
    imageUrl: product.images[0],
    pricePkr: product.finalUnitPricePkr,
    compareAtPricePkr: product.compareAtPricePkr,
    discountPercent: product.productDiscountPercent,
    categoryName: product.categoryName,
  };
}

/** Route remote images through our read-only HTTPS proxy so canvas export stays CORS-clean. */
export function toCanvasSafeImageUrl(rawUrl?: string): string {
  if (!rawUrl) return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/') || trimmed.startsWith('data:')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'static.markaz.app' ||
      host === 'www.markaz.app' ||
      host === 'firebasestorage.googleapis.com'
    ) {
      return `/api/product-image?url=${encodeURIComponent(trimmed)}`;
    }
  } catch {
    return trimmed;
  }
  return trimmed;
}

export function getOrderFlexNotifications(): OrderFlexNotification[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(ORDER_FLEX_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OrderFlexNotification[]) : [];
  } catch {
    return [];
  }
}

export function saveOrderFlexNotification(
  order: OrderRecord,
  items: OrderItemRecord[],
  products: CatalogProduct[]
): OrderFlexNotification {
  const firstItem = items[0];
  const matched = firstItem ? products.find((p) => p.id === firstItem.productId) : undefined;
  const title = firstItem?.titleSnapshot || matched?.title || `Order ${order.orderNumber}`;
  const imageUrl = firstItem?.imageSnapshot || matched?.images?.[0] || '';
  const unitPrice = firstItem?.unitPricePkr ?? order.subtotalPkr;
  const extraCount = items.length > 1 ? ` (+${items.length - 1} more)` : '';

  const entry: OrderFlexNotification = {
    id: `order-flex-${order.id}`,
    orderId: order.id,
    orderNumber: order.orderNumber,
    title: 'Tease your friend — Your order is in!',
    body: `Your order for "${title.slice(0, 48)}${extraCount}" is placed. Share your ORDERED card and remind them you bought it yourself.`,
    createdAt: new Date().toISOString(),
    card: {
      mode: 'ordered_flex',
      title: `${title}${extraCount}`,
      imageUrl,
      pricePkr: unitPrice,
      compareAtPricePkr: matched?.compareAtPricePkr,
      discountPercent: matched?.productDiscountPercent,
      orderNumber: order.orderNumber,
      categoryName: matched?.categoryName || 'Kajufa Order',
    },
  };

  try {
    const existing = getOrderFlexNotifications().filter((x) => x.id !== entry.id);
    const next = [entry, ...existing].slice(0, 12);
    window.localStorage.setItem(ORDER_FLEX_STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(ORDER_FLEX_EVENT));
  } catch {
    // ignore storage errors
  }

  return entry;
}

export function removeOrderFlexNotification(id: string): void {
  try {
    const next = getOrderFlexNotifications().filter((x) => x.id !== id);
    window.localStorage.setItem(ORDER_FLEX_STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(ORDER_FLEX_EVENT));
  } catch {
    // ignore
  }
}
