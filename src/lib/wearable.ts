import type { CatalogProduct } from '../types/kajufa';

export type WearableTryOnType = 'clothing' | 'watch' | 'jewellery' | 'eyewear';

export interface WearablePreset {
  type: WearableTryOnType;
  label: string;
  hint: string;
  defaultX: number; // 0..1 fraction of container width
  defaultY: number; // 0..1 fraction of container height
  defaultScale: number; // fraction of min(containerW, containerH)
  defaultRemoveBg: boolean;
}

export const WEARABLE_PRESETS: Record<WearableTryOnType, WearablePreset> = {
  clothing: {
    type: 'clothing',
    label: 'Apparel',
    hint: 'Drag over your chest/shoulders and adjust size to preview the fit.',
    defaultX: 0.5,
    defaultY: 0.56,
    defaultScale: 0.68,
    defaultRemoveBg: true,
  },
  watch: {
    type: 'watch',
    label: 'Watch',
    hint: 'Drag onto your wrist photo, rotate to match your angle, and resize.',
    defaultX: 0.5,
    defaultY: 0.52,
    defaultScale: 0.42,
    defaultRemoveBg: true,
  },
  jewellery: {
    type: 'jewellery',
    label: 'Jewellery',
    hint: 'Drag onto your hand, ear, or neckline and adjust opacity for realism.',
    defaultX: 0.5,
    defaultY: 0.5,
    defaultScale: 0.34,
    defaultRemoveBg: true,
  },
  eyewear: {
    type: 'eyewear',
    label: 'Eyewear',
    hint: 'Drag across your eyes on a front-facing photo and rotate to align.',
    defaultX: 0.5,
    defaultY: 0.38,
    defaultScale: 0.46,
    defaultRemoveBg: true,
  },
};

/**
 * Strictly blocked categories (never show Wear on You on intimate, innerwear, or non-wearable categories)
 * to remain fully compliant with Amazon Appstore content & privacy policies.
 */
const BLOCKED_CATEGORIES = new Set([
  'womens-innerwear',
  'mens-essentials', // contains boxers, briefs, vests, undershirts, body shapers
  'cosmetics-beauty',
  'personal-care',
  'home-decor',
  'kitchenware-bottles',
  'kids-toys-bags',
  'gift-items',
  'mobile-covers',
  'mobile-accessories',
  'tripods-stands',
  'ring-lights',
  'power-banks',
  'audio-earbuds',
  'chargers-cables',
  'speakers',
  'shoes-footwear',
  'perfumes',
  'bags-wallets',
  'home-bedding',
]);

/**
 * Strictly blocked title/description keywords so intimate apparel, undergarments,
 * sexual wellness items, masks, gloves, rainsuits, and DIY craft bead kits never display the Wear on You button.
 */
const BLOCKED_KEYWORD_RE =
  /\b(bra|bras|bralette|backless|tube\s*top|camisole|lingerie|panty|panties|pantyliner|sanitary|napkin|period|pad|pads|underwire|brief|briefs|boxer|boxers|nicker|underwear|innerwear|undershirt|baniyan|sando|vest|shaper|slimming\s*body|bikini|swimwear|corset|condom|condoms|durex|sexual|breast\s*pump|rainsuit|rain\s*suit|bike\s*mask|full\s*face|gloves|beads|bead|diy|craft|seed\s*beads|scissors|elastic\s*thread)\b/i;

const WATCH_CATEGORY_SLUGS = new Set(['watches', 'smart-watches']);
const EYEWEAR_CATEGORY_SLUGS = new Set(['sunglasses-eyewear']);
const JEWELLERY_CATEGORY_SLUGS = new Set(['jewellery']);
const CLOTHING_CATEGORY_SLUGS = new Set(['womens-fashion', 'mens-fashion', 'kids-clothing']);

const WEARABLE_JEWELLERY_RE =
  /\b(ring|rings|necklace|bracelet|bangle|bangles|earring|earrings|pendant|chain|choker|anklet|jewellery\s*deal|jewelry\s*deal|locket|brooch)\b/i;

const WEARABLE_CLOTHING_RE =
  /\b(hoodie|hoodies|sweatshirt|sweater|shirt|t-shirt|tee|poncho|jacket|coat|kurti|kurta|pullover|top|cardigan|shawl|dupatta|abayas?|abaya|frock|dress|trouser|pant|jeans|track\s*suit)\b/i;

export function getWearableTryOnType(
  product: Pick<CatalogProduct, 'categorySlug' | 'title' | 'subCategory'>
): WearableTryOnType | null {
  const slug = (product.categorySlug || '').toLowerCase().trim();
  if (!slug || BLOCKED_CATEGORIES.has(slug)) return null;

  const text = `${product.title || ''} ${product.subCategory || ''}`.toLowerCase();
  if (BLOCKED_KEYWORD_RE.test(text)) return null;

  if (WATCH_CATEGORY_SLUGS.has(slug)) return 'watch';
  if (EYEWEAR_CATEGORY_SLUGS.has(slug)) return 'eyewear';

  if (JEWELLERY_CATEGORY_SLUGS.has(slug)) {
    return WEARABLE_JEWELLERY_RE.test(text) ? 'jewellery' : null;
  }

  if (CLOTHING_CATEGORY_SLUGS.has(slug)) {
    return WEARABLE_CLOTHING_RE.test(text) ? 'clothing' : null;
  }

  return null;
}

export function isWearableForTryOn(
  product: Pick<CatalogProduct, 'categorySlug' | 'title' | 'subCategory'>
): boolean {
  return getWearableTryOnType(product) !== null;
}
