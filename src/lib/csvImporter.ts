import type { CatalogProduct, ProductInternalCost, ProductVariant } from '../types/kajufa';
import { calculateProductPricing, sanitizeDocId } from './commerce';
import { computeMaxCoinDiscountPerUnitPkr } from './coins';

export interface CsvImportPreviewRow {
  id: string;
  sku: string;
  title: string;
  categorySlug: string;
  categoryName: string;
  subCategory: string;
  basePricePkr: number;
  finalUnitPricePkr: number;
  compareAtPricePkr: number;
  productDiscountPercent: number;
  stockQty: number;
  weightGrams: number;
  variantCount: number;
  imageCount: number;
  status: 'new' | 'update';
  priceDiffPkr: number;
  stockDiff: number;
  product: CatalogProduct;
  internal: ProductInternalCost;
}

function parseCsvMatrix(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (inQuotes) {
      if (c === '"' && clean[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        inQuotes = false;
      } else {
        field += c;
      }
    } else {
      if (c === '"') inQuotes = true;
      else if (c === ',') {
        row.push(field);
        field = '';
      } else if (c === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else if (c !== '\r') {
        field += c;
      }
    }
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function extractDirectImage(url: string): string {
  if (!url) return '';
  try {
    const u = new URL(url.trim());
    const src = u.searchParams.get('src');
    if (src && (src.startsWith('https://') || src.startsWith('http://'))) return src;
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
  } catch {
    if (url.trim().startsWith('/')) return url.trim();
  }
  return '';
}

function stripHtml(html: string): string {
  return (html || '')
    .replace(/<a[^>]*>View this product on Markaz<\/a>/gi, '')
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<\/li>/gi, '')
    .replace(/<p[^>]*>/gi, '\n')
    .replace(/<\/p>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractSpecs(html: string): Record<string, string> {
  const specs: Record<string, string> = {};
  const matches = (html || '').matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi);
  for (const m of matches) {
    const clean = m[1].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim();
    const idx = clean.indexOf(':');
    if (idx > 0 && idx < 28) {
      const k = clean.slice(0, idx).replace(/^[•\-\s?]+/, '').trim();
      const v = clean.slice(idx + 1).trim();
      if (k && v && !k.toLowerCase().includes('note') && v.length < 120) {
        specs[k] = v;
      }
    }
  }
  return specs;
}

function mapCategory(typeStr: string, tagsStr: string): { slug: string; name: string } {
  const t = `${typeStr} ${tagsStr}`.toLowerCase();
  if (t.includes('power bank')) return { slug: 'power-banks', name: 'Power Banks' };
  if (t.includes('ring light') || t.includes('fill light')) return { slug: 'ring-lights', name: 'Ring Lights' };
  if (t.includes('tripod') || t.includes('selfie') || t.includes('vlogging') || t.includes('holder')) {
    return { slug: 'tripods-stands', name: 'Tripods & Stands' };
  }
  if (t.includes('smart watch')) return { slug: 'smart-watches', name: 'Smart Watches' };
  if (t.includes('speaker') || t.includes('wireless radio')) return { slug: 'speakers', name: 'Speakers' };
  if (
    t.includes('earbud') ||
    t.includes('headphone') ||
    t.includes('neckband') ||
    t.includes('airpod') ||
    t.includes('microphone') ||
    t.includes('headset')
  ) {
    return { slug: 'audio-earbuds', name: 'Audio & Earbuds' };
  }
  if (t.includes('charger') || t.includes('charging cable') || t.includes('cables')) {
    return { slug: 'chargers-cables', name: 'Chargers & Cables' };
  }
  if (
    t.includes("men's undergarments") ||
    t.includes('boxer') ||
    t.includes('trunk') ||
    t.includes('brief') ||
    t.includes('undershirt') ||
    t.includes('vest') ||
    t.includes('body shaper')
  ) {
    return { slug: 'mens-essentials', name: "Men's Essentials" };
  }
  if (
    t.includes('women undergarments') ||
    t.includes('undergarment accessories') ||
    t.includes('bra') ||
    t.includes('panties') ||
    t.includes('panty')
  ) {
    return { slug: 'womens-innerwear', name: "Women's Innerwear" };
  }
  if (t.includes('sunglass') || t.includes('eyewear') || t.includes('goggle')) {
    return { slug: 'sunglasses-eyewear', name: 'Sunglasses & Eyewear' };
  }
  if (
    t.includes('kitchenware') ||
    t.includes('kitchen accessories') ||
    t.includes('bottle') ||
    t.includes('ice cube') ||
    t.includes('water jug')
  ) {
    return { slug: 'kitchenware-bottles', name: 'Kitchenware & Bottles' };
  }
  if (t.includes('underwire') || t.includes('sanitary')) {
    return { slug: 'personal-care', name: 'Personal Care' };
  }
  if (
    t.includes('gift') ||
    t.includes('party') ||
    t.includes('balloon') ||
    t.includes('banner') ||
    t.includes('backdrop')
  ) {
    return { slug: 'gift-items', name: 'Gift & Party Items' };
  }
  if (t.includes('cover') || t.includes('case') || t.includes('pouch') || t.includes('sleeve')) {
    return { slug: 'mobile-covers', name: 'Mobile Covers' };
  }
  return { slug: 'mobile-accessories', name: 'Mobile Accessories' };
}

export function parseCatalogCsvForPreview(
  csvText: string,
  existingProducts: CatalogProduct[],
  defaultMarginPercent = 22,
  defaultDiscountPercent = 8,
  options?: { zeroProfit?: boolean }
): CsvImportPreviewRow[] {
  const zeroProfit = Boolean(options?.zeroProfit);
  const effMarginPct = zeroProfit ? 0 : defaultMarginPercent;
  const effDiscountPct = zeroProfit ? 0 : defaultDiscountPercent;
  const matrix = parseCsvMatrix(csvText);
  if (matrix.length < 2) return [];
  const headers = matrix[0].map((h) => h.trim());
  const bySku = new Map<string, CatalogProduct>();
  const byId = new Map<string, CatalogProduct>();
  existingProducts.forEach((p) => {
    bySku.set(p.sku.toLowerCase(), p);
    byId.set(p.id, p);
  });

  const isShopify = headers.includes('Handle') && headers.includes('Variant Price');
  const nowIso = new Date().toISOString();

  if (isShopify) {
    const grouped = new Map<
      string,
      {
        handle: string;
        title: string;
        bodyHtml: string;
        type: string;
        tags: string;
        basePrice: number;
        skuBase: string;
        images: string[];
        variants: ProductVariant[];
        stockQty: number;
      }
    >();

    for (let i = 1; i < matrix.length; i++) {
      const row = matrix[i];
      if (!row[0] || !row[0].trim()) continue;
      const o: Record<string, string> = {};
      headers.forEach((h, idx) => {
        o[h] = (row[idx] || '').trim();
      });
      const handle = o['Handle'];
      if (!grouped.has(handle)) {
        grouped.set(handle, {
          handle,
          title: o['Title'] || handle,
          bodyHtml: o['Body (HTML)'] || '',
          type: o['Type'] || '',
          tags: o['Tags'] || '',
          basePrice: zeroProfit
            ? Math.max(0, Math.round(Number(o['Variant Price']) || 0))
            : Math.max(50, Math.round(Number(o['Variant Price']) || 0)),
          skuBase: (o['Variant SKU'] || handle).replace(/-\d+$/, ''),
          images: [],
          variants: [],
          stockQty: Number(o['Variant Inventory Qty']) || 20,
        });
      }
      const g = grouped.get(handle)!;
      if (o['Image Src']) {
        const direct = extractDirectImage(o['Image Src']);
        if (direct && !direct.includes('withcode') && !g.images.includes(direct) && g.images.length < 6) {
          g.images.push(direct);
        }
      }
      if (o['Option1 Value']) {
        const vName = o['Option1 Value'].slice(0, 48);
        if (!g.variants.some((v) => v.variantName === vName)) {
          g.variants.push({
            id: sanitizeDocId(`var-${vName}-${g.variants.length}`),
            variantName: vName,
            optionName: o['Option1 Name'] || 'Option',
            skuSuffix: (o['Variant SKU'] || String(g.variants.length + 1)).split('-').pop() || '1',
            priceDeltaPkr: 0,
            stockQty: Number(o['Variant Inventory Qty']) || 10,
          });
        }
      }
    }

    const usedIds = new Set<string>();
    return [...grouped.values()].map((g) => {
      const skuSlug = sanitizeDocId(g.skuBase.toLowerCase()).slice(0, 40);
      const handleSlug = sanitizeDocId(g.handle.toLowerCase());
      let baseId =
        handleSlug.length <= 96
          ? handleSlug
          : `${handleSlug.slice(0, Math.max(20, 95 - skuSlug.length))}-${skuSlug}`;
      if (skuSlug && !baseId.includes(skuSlug)) {
        baseId = `${baseId.slice(0, Math.max(20, 95 - skuSlug.length))}-${skuSlug}`;
      }
      let id = sanitizeDocId(baseId);
      let suffix = 2;
      while (usedIds.has(id)) {
        id = sanitizeDocId(`${baseId.slice(0, 90)}-${suffix++}`);
      }
      const existingBySku = bySku.get(g.skuBase.toLowerCase());
      const existingById = byId.get(id);
      const existing =
        existingBySku ??
        (existingById && existingById.sku.toLowerCase() === g.skuBase.toLowerCase()
          ? existingById
          : undefined);
      const finalId = existing ? existing.id : id;
      usedIds.add(finalId);

      const cat = mapCategory(g.type, g.tags);
      const specs = extractSpecs(g.bodyHtml);
      const pricing = calculateProductPricing({
        basePricePkr: g.basePrice,
        marginType: zeroProfit ? 'fixed' : 'percent',
        profitMarginValue: effMarginPct,
        discountBasis: zeroProfit ? 'base_only' : 'base_plus_margin',
        productDiscountPercent: effDiscountPct,
        minAllowedProfitPkr: zeroProfit || effMarginPct === 0 ? 0 : 80,
      });
      const cleanDesc = stripHtml(g.bodyHtml);
      const shortDesc =
        cleanDesc.split('\n').find((l) => l.length > 24 && !l.startsWith('•')) ||
        `${g.title} — delivered across Pakistan with Cash on Delivery.`;
      const markazUrl = (g.bodyHtml.match(/href="(https:\/\/www\.markaz\.app\/shop\/product\/[^"]+)"/) || [])[1] || '';

      const product: CatalogProduct = {
        id: finalId,
        sku: g.skuBase.slice(0, 80),
        categorySlug: cat.slug,
        categoryName: cat.name,
        subCategory: (g.type || cat.name).slice(0, 80),
        title: g.title.slice(0, 180),
        slug: g.handle.slice(0, 180),
        shortDescription: shortDesc.slice(0, 280),
        description: cleanDesc.slice(0, 3600),
        specifications: specs,
        productDiscountPercent: effDiscountPct,
        compareAtPricePkr: zeroProfit ? g.basePrice : Math.round(pricing.preDiscountPricePkr),
        finalUnitPricePkr: zeroProfit ? g.basePrice : Math.round(pricing.finalUnitPricePkr),
        weightGrams: 350,
        stockQty: Math.max(0, Math.round(g.stockQty)),
        lowStockThreshold: 5,
        codAvailable: true,
        deliveryWindowText: g.basePrice >= 2500 ? '2-4 working days' : '3-5 working days',
        isActive: true,
        ratingAvg: existing?.ratingAvg ?? 4.6,
        reviewCount: existing?.reviewCount ?? 18,
        images: g.images.length ? g.images : existing?.images ?? [],
        variants: g.variants.length
          ? g.variants
          : [{ id: 'var-default', variantName: 'Standard', optionName: 'Variant', skuSuffix: 'STD', priceDeltaPkr: 0, stockQty: g.stockQty }],
        maxCoinDiscountPerUnitPkr: zeroProfit
          ? 0
          : computeMaxCoinDiscountPerUnitPkr(Math.round(pricing.finalUnitPricePkr), g.basePrice),
        freeDelivery: false,
        lastVerifiedAt: nowIso,
      };

      const internal: ProductInternalCost = {
        productId: product.id,
        sku: product.sku,
        supplierName: 'Markaz',
        supplierSku: (specs['Product Code'] || product.sku).slice(0, 100),
        markazUrl: markazUrl.slice(0, 512),
        basePricePkr: g.basePrice,
        marginType: zeroProfit ? 'fixed' : 'percent',
        profitMarginValue: effMarginPct,
        discountBasis: zeroProfit ? 'base_only' : 'base_plus_margin',
      };

      return {
        id: product.id,
        sku: product.sku,
        title: product.title,
        categorySlug: product.categorySlug,
        categoryName: product.categoryName,
        subCategory: product.subCategory,
        basePricePkr: g.basePrice,
        finalUnitPricePkr: product.finalUnitPricePkr,
        compareAtPricePkr: product.compareAtPricePkr,
        productDiscountPercent: product.productDiscountPercent,
        stockQty: product.stockQty,
        weightGrams: product.weightGrams,
        variantCount: product.variants.length,
        imageCount: product.images.length,
        status: existing ? 'update' : 'new',
        priceDiffPkr: existing ? product.finalUnitPricePkr - existing.finalUnitPricePkr : 0,
        stockDiff: existing ? product.stockQty - existing.stockQty : product.stockQty,
        product,
        internal,
      };
    });
  }

  // Flat Kajufa CSV format: sku, title, category, base_price_pkr, margin_percent, discount_percent, stock_qty, image_url
  const results: CsvImportPreviewRow[] = [];
  for (let i = 1; i < matrix.length; i++) {
    const row = matrix[i];
    if (!row[0] || !row[0].trim()) continue;
    const o: Record<string, string> = {};
    headers.forEach((h, idx) => {
      o[h.toLowerCase()] = (row[idx] || '').trim();
    });
    const sku = o['sku'] || `KJF-${i}`;
    const title = o['title'] || sku;
    const cat = mapCategory(o['category'] || '', o['tags'] || '');
    const basePrice = Math.max(0, Number(o['base_price_pkr'] || o['price'] || 0));
    const marginTypeRaw = (o['margin_type'] || 'percent').toLowerCase();
    const marginType: 'fixed' | 'percent' = zeroProfit
      ? 'fixed'
      : marginTypeRaw === 'fixed'
        ? 'fixed'
        : 'percent';
    const marginVal = zeroProfit
      ? 0
      : Number(o['margin_value'] ?? o['margin_percent'] ?? effMarginPct);
    const discountBasisRaw = (o['discount_basis'] || 'base_plus_margin').toLowerCase();
    const discountBasis: 'base_only' | 'base_plus_margin' = zeroProfit
      ? 'base_only'
      : discountBasisRaw === 'base_only'
        ? 'base_only'
        : 'base_plus_margin';
    const discVal = zeroProfit
      ? 0
      : Math.min(100, Math.max(0, Number(o['discount_percent'] ?? effDiscountPct)));
    const stockQty = Math.max(0, Math.round(Number(o['stock_qty'] || 15)));
    const lowStockThreshold = Math.max(0, Math.round(Number(o['low_stock_threshold'] || 5)));
    const codAvailable = o['cod_available'] ? o['cod_available'].toLowerCase() !== 'false' : true;
    const isActive = o['is_active'] ? o['is_active'].toLowerCase() !== 'false' : true;
    const pricing = calculateProductPricing({
      basePricePkr: basePrice,
      marginType,
      profitMarginValue: marginVal,
      discountBasis,
      productDiscountPercent: discVal,
      minAllowedProfitPkr: 0,
    });
    const manualCompare = Number(o['compare_at_price_pkr']);
    const manualFinal = Number(o['final_unit_price_pkr']);
    const useManualFinal =
      !zeroProfit &&
      Number.isFinite(manualFinal) &&
      manualFinal > 0 &&
      o['final_unit_price_pkr'] !== undefined &&
      o['final_unit_price_pkr'] !== '';
    const finalUnitPricePkr = zeroProfit
      ? Math.round(basePrice)
      : useManualFinal
        ? Math.round(manualFinal)
        : Math.round(pricing.finalUnitPricePkr);
    const compareAtPricePkr = zeroProfit
      ? Math.round(basePrice)
      : Number.isFinite(manualCompare) && manualCompare >= finalUnitPricePkr
        ? Math.round(manualCompare)
        : Math.max(finalUnitPricePkr, Math.round(pricing.preDiscountPricePkr));
    const existing = bySku.get(sku.toLowerCase());
    const id = existing ? existing.id : sanitizeDocId(sku.toLowerCase());
    const allImgs = (o['all_images'] || '')
      .split('|')
      .map((u) => extractDirectImage(u))
      .filter(Boolean);
    const singleImg = extractDirectImage(o['image_url'] || '');
    const mergedImgs = allImgs.length > 0 ? allImgs.slice(0, 12) : singleImg ? [singleImg] : existing?.images ?? [];
    const product: CatalogProduct = {
      id,
      sku: sku.slice(0, 80),
      categorySlug: (o['category_slug'] || cat.slug).slice(0, 80),
      categoryName: (o['category'] || cat.name).slice(0, 80),
      subCategory: (o['sub_category'] || cat.name).slice(0, 80),
      title: title.slice(0, 180),
      slug: sanitizeDocId(title.toLowerCase()).slice(0, 180),
      shortDescription: (o['short_description'] || `${title} — Cash on Delivery across Pakistan.`).slice(0, 280),
      description: (o['description'] || title).slice(0, 3600),
      specifications: existing?.specifications ?? {},
      productDiscountPercent: discVal,
      compareAtPricePkr,
      finalUnitPricePkr,
      weightGrams: Math.max(0, Math.round(Number(o['weight_grams'] || 350))),
      stockQty,
      lowStockThreshold,
      codAvailable,
      deliveryWindowText: (o['delivery_window'] || '3-5 working days').slice(0, 64),
      isActive,
      ratingAvg: existing?.ratingAvg ?? 4.7,
      reviewCount: existing?.reviewCount ?? 10,
      images: mergedImgs,
      variants: existing?.variants ?? [{ id: 'var-default', variantName: 'Standard', optionName: 'Variant', skuSuffix: 'STD', priceDeltaPkr: 0, stockQty }],
      maxCoinDiscountPerUnitPkr: zeroProfit ? 0 : computeMaxCoinDiscountPerUnitPkr(finalUnitPricePkr, basePrice),
      freeDelivery: false,
      lastVerifiedAt: nowIso,
    };
    const internal: ProductInternalCost = {
      productId: id,
      sku: product.sku,
      supplierName: (o['supplier_name'] || 'Markaz').slice(0, 64),
      supplierSku: (o['supplier_sku'] || product.sku).slice(0, 100),
      markazUrl: (extractDirectImage(o['markaz_url'] || '') || '').slice(0, 512),
      basePricePkr: basePrice,
      marginType,
      profitMarginValue: marginVal,
      discountBasis,
    };
    results.push({
      id,
      sku: product.sku,
      title: product.title,
      categorySlug: product.categorySlug,
      categoryName: product.categoryName,
      subCategory: product.subCategory,
      basePricePkr: basePrice,
      finalUnitPricePkr: product.finalUnitPricePkr,
      compareAtPricePkr: product.compareAtPricePkr,
      productDiscountPercent: product.productDiscountPercent,
      stockQty,
      weightGrams: product.weightGrams,
      variantCount: product.variants.length,
      imageCount: product.images.length,
      status: existing ? 'update' : 'new',
      priceDiffPkr: existing ? product.finalUnitPricePkr - existing.finalUnitPricePkr : 0,
      stockDiff: existing ? product.stockQty - existing.stockQty : product.stockQty,
      product,
      internal,
    });
  }
  return results;
}
