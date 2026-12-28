import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Image as ImageIcon,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { calculateProductPricing, formatPkr, sanitizeDocId } from '../../lib/commerce';
import type {
  CatalogProduct,
  CategoryRecord,
  DiscountBasis,
  MarginType,
  ProductInternalCost,
  ProductVariant,
} from '../../types/kajufa';

interface ProductEditorModalProps {
  mode: 'create' | 'edit';
  initialProduct?: CatalogProduct | null;
  initialInternal?: ProductInternalCost | null;
  categories: CategoryRecord[];
  onClose: () => void;
  onSave: (product: CatalogProduct, internal: ProductInternalCost) => Promise<void>;
}

export const ProductEditorModal: React.FC<ProductEditorModalProps> = ({
  mode,
  initialProduct,
  initialInternal,
  categories,
  onClose,
  onSave,
}) => {
  const defaultCat = categories[0] ?? {
    id: 'cat-mobile-accessories',
    slug: 'mobile-accessories',
    name: 'Mobile Accessories',
  };

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Public product fields
  const [title, setTitle] = useState(initialProduct?.title ?? '');
  const [sku, setSku] = useState(initialProduct?.sku ?? '');
  const [categorySlug, setCategorySlug] = useState(initialProduct?.categorySlug ?? defaultCat.slug);
  const [subCategory, setSubCategory] = useState(initialProduct?.subCategory ?? defaultCat.name);
  const [shortDescription, setShortDescription] = useState(initialProduct?.shortDescription ?? '');
  const [description, setDescription] = useState(initialProduct?.description ?? '');
  const [weightGrams, setWeightGrams] = useState(initialProduct?.weightGrams ?? 350);
  const [stockQty, setStockQty] = useState(initialProduct?.stockQty ?? 20);
  const [lowStockThreshold, setLowStockThreshold] = useState(initialProduct?.lowStockThreshold ?? 5);
  const [deliveryWindowText, setDeliveryWindowText] = useState(
    initialProduct?.deliveryWindowText ?? '3-5 working days'
  );
  const [codAvailable, setCodAvailable] = useState(initialProduct?.codAvailable ?? true);
  const [isActive, setIsActive] = useState(initialProduct?.isActive ?? true);
  const [videoUrl, setVideoUrl] = useState(initialProduct?.videoUrl ?? '');

  // Pricing & Manual Discount Controls
  const [basePricePkr, setBasePricePkr] = useState(initialInternal?.basePricePkr ?? 1000);
  const [marginType, setMarginType] = useState<MarginType>(initialInternal?.marginType ?? 'percent');
  const [profitMarginValue, setProfitMarginValue] = useState(initialInternal?.profitMarginValue ?? 25);
  const [discountBasis, setDiscountBasis] = useState<DiscountBasis>(
    initialInternal?.discountBasis ?? 'base_plus_margin'
  );
  const [discountPercent, setDiscountPercent] = useState(initialProduct?.productDiscountPercent ?? 0);
  const [zeroProfitMode, setZeroProfitMode] = useState(
    () =>
      mode === 'edit' &&
      (initialInternal?.profitMarginValue ?? 0) === 0 &&
      (initialProduct?.productDiscountPercent ?? 0) === 0 &&
      initialProduct?.finalUnitPricePkr === initialInternal?.basePricePkr
  );
  const [manualPriceOverride, setManualPriceOverride] = useState(false);
  const [manualCompareAtPkr, setManualCompareAtPkr] = useState(initialProduct?.compareAtPricePkr ?? 1250);
  const [manualFinalPkr, setManualFinalPkr] = useState(initialProduct?.finalUnitPricePkr ?? 1250);

  // Admin-only supplier fields
  const [supplierName, setSupplierName] = useState(initialInternal?.supplierName ?? 'Markaz');
  const [supplierSku, setSupplierSku] = useState(initialInternal?.supplierSku ?? '');
  const [markazUrl, setMarkazUrl] = useState(initialInternal?.markazUrl ?? '');

  // Media & Variants & Specs
  const [images, setImages] = useState<string[]>(initialProduct?.images ?? []);
  const [newImageUrl, setNewImageUrl] = useState('');
  const [variants, setVariants] = useState<ProductVariant[]>(
    initialProduct?.variants?.length
      ? initialProduct.variants
      : [
          {
            id: 'var-default',
            variantName: 'Standard',
            optionName: 'Variant',
            skuSuffix: 'STD',
            priceDeltaPkr: 0,
            stockQty: initialProduct?.stockQty ?? 20,
          },
        ]
  );
  const [specsList, setSpecsList] = useState<Array<{ key: string; val: string }>>(() => {
    const entries = Object.entries(initialProduct?.specifications ?? {});
    return entries.map(([key, val]) => ({ key, val }));
  });

  const computedPricing = useMemo(
    () =>
      calculateProductPricing({
        basePricePkr: Number(basePricePkr) || 0,
        marginType,
        profitMarginValue: Number(profitMarginValue) || 0,
        discountBasis,
        productDiscountPercent: Number(discountPercent) || 0,
        minAllowedProfitPkr: 0,
      }),
    [basePricePkr, marginType, profitMarginValue, discountBasis, discountPercent]
  );

  const effectiveFinalPrice = zeroProfitMode
    ? Math.max(0, Math.round(Number(basePricePkr) || 0))
    : manualPriceOverride
      ? Math.max(0, Math.round(Number(manualFinalPkr) || 0))
      : Math.round(computedPricing.finalUnitPricePkr);

  const effectiveCompareAt = zeroProfitMode
    ? effectiveFinalPrice
    : manualPriceOverride
      ? Math.max(effectiveFinalPrice, Math.round(Number(manualCompareAtPkr) || 0))
      : Math.max(effectiveFinalPrice, Math.round(computedPricing.preDiscountPricePkr));

  const effectiveDiscountPct = zeroProfitMode
    ? 0
    : manualPriceOverride
      ? effectiveCompareAt > effectiveFinalPrice && effectiveCompareAt > 0
        ? Math.round(((effectiveCompareAt - effectiveFinalPrice) / effectiveCompareAt) * 100)
        : 0
      : Math.min(100, Math.max(0, Math.round(Number(discountPercent) || 0)));

  const effectiveProfit = Math.round(effectiveFinalPrice - (Number(basePricePkr) || 0));

  const handleAddImage = () => {
    const trimmed = newImageUrl.trim();
    if (!trimmed) return;
    if (!trimmed.startsWith('https://') && !trimmed.startsWith('http://') && !trimmed.startsWith('/')) {
      setErrorMsg('Image URL must start with https://, http://, or /');
      return;
    }
    if (images.length >= 12) {
      setErrorMsg('Maximum 12 images allowed per product.');
      return;
    }
    if (!images.includes(trimmed)) {
      setImages((prev) => [...prev, trimmed]);
    }
    setNewImageUrl('');
    setErrorMsg('');
  };

  const moveImage = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= images.length) return;
    setImages((prev) => {
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const cleanTitle = title.trim();
    const cleanSku = sku.trim();
    if (cleanTitle.length < 2) {
      setErrorMsg('Product title must be at least 2 characters.');
      return;
    }
    if (!cleanSku) {
      setErrorMsg('SKU is required.');
      return;
    }

    const catObj = categories.find((c) => c.slug === categorySlug) ?? defaultCat;
    const prodId =
      mode === 'edit' && initialProduct
        ? initialProduct.id
        : sanitizeDocId(`${cleanSku.toLowerCase()}-${Date.now().toString(36).slice(-4)}`);

    const cleanSpecs: Record<string, string> = {};
    specsList.forEach(({ key, val }) => {
      const k = key.trim();
      const v = val.trim();
      if (k && v) cleanSpecs[k.slice(0, 60)] = v.slice(0, 180);
    });

    const cleanVariants: ProductVariant[] = variants
      .filter((v) => v.variantName.trim().length > 0)
      .slice(0, 30)
      .map((v, i) => ({
        id: sanitizeDocId(v.id || `var-${i + 1}`),
        variantName: v.variantName.trim().slice(0, 60),
        optionName: (v.optionName || 'Option').trim().slice(0, 40),
        skuSuffix: (v.skuSuffix || String(i + 1)).trim().slice(0, 20),
        priceDeltaPkr: Number(v.priceDeltaPkr) || 0,
        stockQty: Math.max(0, Math.round(Number(v.stockQty) || 0)),
      }));

    if (cleanVariants.length === 0) {
      cleanVariants.push({
        id: 'var-default',
        variantName: 'Standard',
        optionName: 'Variant',
        skuSuffix: 'STD',
        priceDeltaPkr: 0,
        stockQty: Math.max(0, Math.round(Number(stockQty) || 0)),
      });
    }

    const nowIso = new Date().toISOString();
    const productDoc: CatalogProduct = {
      id: prodId,
      sku: cleanSku.slice(0, 80),
      categorySlug: catObj.slug.slice(0, 80),
      categoryName: catObj.name.slice(0, 80),
      subCategory: (subCategory.trim() || catObj.name).slice(0, 80),
      title: cleanTitle.slice(0, 180),
      slug: sanitizeDocId(initialProduct?.slug || cleanTitle.toLowerCase()).slice(0, 180),
      shortDescription: (
        shortDescription.trim() || `${cleanTitle} — Cash on Delivery across Pakistan.`
      ).slice(0, 320),
      description: (description.trim() || cleanTitle).slice(0, 4000),
      specifications: cleanSpecs,
      productDiscountPercent: effectiveDiscountPct,
      compareAtPricePkr: effectiveCompareAt,
      finalUnitPricePkr: effectiveFinalPrice,
      weightGrams: Math.max(0, Math.round(Number(weightGrams) || 0)),
      stockQty: Math.max(0, Math.round(Number(stockQty) || 0)),
      lowStockThreshold: Math.max(0, Math.round(Number(lowStockThreshold) || 0)),
      codAvailable,
      deliveryWindowText: (deliveryWindowText.trim() || '3-5 working days').slice(0, 64),
      isActive,
      ratingAvg: initialProduct?.ratingAvg ?? 4.7,
      reviewCount: initialProduct?.reviewCount ?? 0,
      images: images.slice(0, 12),
      variants: cleanVariants,
      freeDelivery: false,
      ...(zeroProfitMode ? { maxCoinDiscountPerUnitPkr: 0 } : {}),
      ...(videoUrl.trim() ? { videoUrl: videoUrl.trim().slice(0, 512) } : {}),
      lastVerifiedAt: nowIso,
      updatedAt: nowIso,
    };

    const internalDoc: ProductInternalCost = {
      productId: prodId,
      sku: cleanSku.slice(0, 80),
      supplierName: (supplierName.trim() || 'Markaz').slice(0, 64),
      supplierSku: (supplierSku.trim() || cleanSku).slice(0, 100),
      markazUrl: markazUrl.trim().slice(0, 512),
      basePricePkr: Math.max(0, Math.round(Number(basePricePkr) || 0)),
      marginType: zeroProfitMode ? 'fixed' : marginType,
      profitMarginValue: zeroProfitMode ? 0 : Math.max(0, Number(profitMarginValue) || 0),
      discountBasis: zeroProfitMode ? 'base_only' : discountBasis,
      updatedAt: nowIso,
    };

    setSaving(true);
    try {
      await onSave(productDoc, internalDoc);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save product.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-start justify-center p-2 sm:p-6 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-[#E2E8F0] w-full max-w-4xl shadow-2xl my-4 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 bg-[#0F172A] text-white">
          <div>
            <h2 className="text-base font-extrabold">
              {mode === 'create' ? 'Add New Product' : 'Edit Product & Pricing'}
            </h2>
            <p className="text-[11px] text-slate-300 mt-0.5">
              Changes sync immediately to the live Kajufa storefront. Supplier costs stay private.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="h-8 w-8 rounded-lg hover:bg-slate-800 flex items-center justify-center cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-6 max-h-[82vh] overflow-y-auto">
          {errorMsg && (
            <div className="rounded-lg bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-[#DC2626] flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Section 1: Core Details */}
          <section className="space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-100 pb-1.5">
              Basic Details & Visibility
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Product Title *</label>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs"
                  placeholder="e.g. Fast Charge 20000mAh Power Bank"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">SKU *</label>
                <input
                  required
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs font-mono"
                  placeholder="e.g. KJF-PB-20K"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Category</label>
                <select
                  value={categorySlug}
                  onChange={(e) => {
                    const slug = e.target.value;
                    setCategorySlug(slug);
                    const match = categories.find((c) => c.slug === slug);
                    if (match) setSubCategory(match.name);
                  }}
                  className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs bg-white"
                >
                  {categories.map((c) => (
                    <option key={c.slug} value={c.slug}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Sub-category</label>
                <input
                  value={subCategory}
                  onChange={(e) => setSubCategory(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Delivery Window</label>
                <input
                  value={deliveryWindowText}
                  onChange={(e) => setDeliveryWindowText(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs"
                  placeholder="3-5 working days"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-5 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F172A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="h-4 w-4 accent-[#16A34A]"
                />
                Visible on Storefront (Active)
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F172A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={codAvailable}
                  onChange={(e) => setCodAvailable(e.target.checked)}
                  className="h-4 w-4 accent-[#F85606]"
                />
                Cash on Delivery (COD) Available
              </label>
            </div>
          </section>

          {/* Section 2: Pricing, Cost, Margin & Manual Discount */}
          <section className="rounded-xl bg-[#F5F6F8] border border-[#E2E8F0] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0F172A]">
                Pricing, Margin & Manual Discount (PKR)
              </h3>
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 text-[11px] font-bold text-emerald-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={zeroProfitMode}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setZeroProfitMode(next);
                      if (next) {
                        setManualPriceOverride(false);
                        setMarginType('fixed');
                        setProfitMarginValue(0);
                        setDiscountBasis('base_only');
                        setDiscountPercent(0);
                      }
                    }}
                    className="h-3.5 w-3.5 accent-[#16A34A]"
                  />
                  Add with Zero Profit
                </label>
                <label className="inline-flex items-center gap-2 text-[11px] font-bold text-[#F85606] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={manualPriceOverride}
                    disabled={zeroProfitMode}
                    onChange={(e) => {
                      const next = e.target.checked;
                      if (next) {
                        setZeroProfitMode(false);
                        setManualCompareAtPkr(Math.round(computedPricing.preDiscountPricePkr));
                        setManualFinalPkr(Math.round(computedPricing.finalUnitPricePkr));
                      }
                      setManualPriceOverride(next);
                    }}
                    className="h-3.5 w-3.5 accent-[#F85606]"
                  />
                  Manual Retail Price Override
                </label>
              </div>
            </div>

            {zeroProfitMode && (
              <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-[11px] font-semibold text-emerald-800">
                Zero Profit active: Selling price matches exact supplier cost (Rs. 0 margin, 0% discount, no extra charges).
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Supplier Cost (PKR)
                </label>
                <input
                  type="number"
                  min={0}
                  value={basePricePkr}
                  onChange={(e) => setBasePricePkr(Number(e.target.value))}
                  className="w-full h-9 px-2.5 rounded-lg border border-[#E2E8F0] bg-white text-xs font-mono"
                />
              </div>

              {!manualPriceOverride ? (
                <>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">Margin Type</label>
                    <select
                      value={zeroProfitMode ? 'fixed' : marginType}
                      disabled={zeroProfitMode}
                      onChange={(e) => setMarginType(e.target.value as MarginType)}
                      className="w-full h-9 px-2 rounded-lg border border-[#E2E8F0] bg-white text-xs disabled:bg-slate-100 disabled:text-slate-400"
                    >
                      <option value="percent">Percent (%)</option>
                      <option value="fixed">Fixed PKR (Rs.)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">Margin Value</label>
                    <input
                      type="number"
                      min={0}
                      disabled={zeroProfitMode}
                      value={zeroProfitMode ? 0 : profitMarginValue}
                      onChange={(e) => setProfitMarginValue(Number(e.target.value))}
                      className="w-full h-9 px-2.5 rounded-lg border border-[#E2E8F0] bg-white text-xs font-mono disabled:bg-slate-100 disabled:text-slate-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">Discount Basis</label>
                    <select
                      value={zeroProfitMode ? 'base_only' : discountBasis}
                      disabled={zeroProfitMode}
                      onChange={(e) => setDiscountBasis(e.target.value as DiscountBasis)}
                      className="w-full h-9 px-2 rounded-lg border border-[#E2E8F0] bg-white text-xs disabled:bg-slate-100 disabled:text-slate-400"
                    >
                      <option value="base_plus_margin">Retail Price</option>
                      <option value="base_only">Base Cost Only</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">Discount %</label>
                    <input
                      type="number"
                      min={0}
                      max={95}
                      disabled={zeroProfitMode}
                      value={zeroProfitMode ? 0 : discountPercent}
                      onChange={(e) => setDiscountPercent(Number(e.target.value))}
                      className="w-full h-9 px-2.5 rounded-lg border border-[#E2E8F0] bg-white text-xs font-mono font-bold text-[#F85606] disabled:bg-slate-100 disabled:text-slate-400"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Original / Strike Price (PKR)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={manualCompareAtPkr}
                      onChange={(e) => setManualCompareAtPkr(Number(e.target.value))}
                      className="w-full h-9 px-2.5 rounded-lg border border-[#E2E8F0] bg-white text-xs font-mono"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Final Selling Price (PKR)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={manualFinalPkr}
                      onChange={(e) => setManualFinalPkr(Number(e.target.value))}
                      className="w-full h-9 px-2.5 rounded-lg border border-[#F85606] bg-white text-xs font-mono font-bold text-[#F85606]"
                    />
                  </div>
                </>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
              <div className="rounded-lg bg-white border border-[#E2E8F0] p-2.5">
                <div className="text-[10px] font-semibold text-slate-500 uppercase">Compare-At</div>
                <div className="text-sm font-bold text-slate-500 line-through tabular-nums">
                  {formatPkr(effectiveCompareAt)}
                </div>
              </div>
              <div className="rounded-lg bg-white border border-[#E2E8F0] p-2.5">
                <div className="text-[10px] font-semibold text-slate-500 uppercase">Live Retail Price</div>
                <div className="text-sm font-extrabold text-[#F85606] tabular-nums">
                  {formatPkr(effectiveFinalPrice)}
                </div>
              </div>
              <div className="rounded-lg bg-white border border-[#E2E8F0] p-2.5">
                <div className="text-[10px] font-semibold text-slate-500 uppercase">Discount Badge</div>
                <div className="text-sm font-extrabold text-[#0F172A] tabular-nums">
                  {effectiveDiscountPct > 0 ? `-${effectiveDiscountPct}% OFF` : 'No Discount'}
                </div>
              </div>
              <div className="rounded-lg bg-white border border-[#E2E8F0] p-2.5">
                <div className="text-[10px] font-semibold text-slate-500 uppercase">Net Profit / Unit</div>
                <div
                  className={`text-sm font-extrabold tabular-nums ${
                    effectiveProfit >= 100
                      ? 'text-[#16A34A]'
                      : effectiveProfit >= 0
                        ? 'text-[#D97706]'
                        : 'text-[#DC2626]'
                  }`}
                >
                  {formatPkr(effectiveProfit)}
                </div>
              </div>
            </div>

            {effectiveProfit < 0 && (
              <p className="text-[11px] font-semibold text-[#DC2626]">
                Warning: Selling price is below supplier cost! You will lose {formatPkr(Math.abs(effectiveProfit))} per unit.
              </p>
            )}
          </section>

          {/* Section 3: Inventory & Supplier Reference */}
          <section className="grid grid-cols-2 sm:grid-cols-6 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Stock Qty</label>
              <input
                type="number"
                min={0}
                value={stockQty}
                onChange={(e) => setStockQty(Number(e.target.value))}
                className="w-full h-9 px-2.5 rounded-lg border border-[#E2E8F0] text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Low Alert At</label>
              <input
                type="number"
                min={0}
                value={lowStockThreshold}
                onChange={(e) => setLowStockThreshold(Number(e.target.value))}
                className="w-full h-9 px-2.5 rounded-lg border border-[#E2E8F0] text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Weight (g)</label>
              <input
                type="number"
                min={0}
                value={weightGrams}
                onChange={(e) => setWeightGrams(Number(e.target.value))}
                className="w-full h-9 px-2.5 rounded-lg border border-[#E2E8F0] text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Supplier</label>
              <input
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-[#E2E8F0] text-xs"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Supplier / Markaz Code
              </label>
              <input
                value={supplierSku}
                onChange={(e) => setSupplierSku(e.target.value)}
                placeholder="Private supplier SKU"
                className="w-full h-9 px-2.5 rounded-lg border border-[#E2E8F0] text-xs font-mono"
              />
            </div>
            <div className="col-span-2 sm:col-span-6">
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Markaz / Supplier Product URL (Admin-only, never shown to buyers)
              </label>
              <input
                value={markazUrl}
                onChange={(e) => setMarkazUrl(e.target.value)}
                placeholder="https://www.markaz.app/shop/product/..."
                className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs"
              />
            </div>
          </section>

          {/* Section 4: Descriptions */}
          <section className="space-y-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Short Description</label>
              <input
                value={shortDescription}
                onChange={(e) => setShortDescription(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs"
                placeholder="One-line summary shown under title"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Full Description</label>
              <textarea
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full p-3 rounded-lg border border-[#E2E8F0] text-xs"
              />
            </div>
          </section>

          {/* Section 5: Images & Video */}
          <section className="space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-100 pb-1.5 flex items-center gap-1.5">
              <ImageIcon className="h-3.5 w-3.5" /> Images ({images.length}/12) & Optional Video
            </h3>
            <div className="flex gap-2">
              <input
                value={newImageUrl}
                onChange={(e) => setNewImageUrl(e.target.value)}
                placeholder="Paste image URL (https://...)"
                className="flex-1 h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs"
              />
              <button
                type="button"
                onClick={handleAddImage}
                className="h-9 px-3 rounded-lg bg-[#0F172A] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Add
              </button>
            </div>
            {images.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {images.map((url, idx) => (
                  <div key={`${url}-${idx}`} className="border border-[#E2E8F0] rounded-lg p-1.5 bg-slate-50 space-y-1">
                    <div className="aspect-square rounded overflow-hidden bg-white">
                      <img
                        src={url}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-1 text-[10px]">
                      <span className="font-bold text-slate-500">{idx === 0 ? 'Cover' : `#${idx + 1}`}</span>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => moveImage(idx, -1)}
                          className="p-1 hover:bg-slate-200 rounded cursor-pointer"
                          title="Move left"
                        >
                          <ArrowUp className="h-3 w-3 -rotate-90" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveImage(idx, 1)}
                          className="p-1 hover:bg-slate-200 rounded cursor-pointer"
                          title="Move right"
                        >
                          <ArrowDown className="h-3 w-3 -rotate-90" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1 text-[#DC2626] hover:bg-rose-50 rounded cursor-pointer"
                          title="Remove"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Product Video URL (optional MP4/WebM link)
              </label>
              <input
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                placeholder="https://..."
                className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs"
              />
            </div>
          </section>

          {/* Section 6: Variants */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                Variants ({variants.length})
              </h3>
              <button
                type="button"
                onClick={() =>
                  setVariants((prev) => [
                    ...prev,
                    {
                      id: sanitizeDocId(`var-${Date.now()}-${prev.length}`),
                      variantName: '',
                      optionName: 'Color',
                      skuSuffix: String(prev.length + 1),
                      priceDeltaPkr: 0,
                      stockQty: 10,
                    },
                  ])
                }
                className="text-[11px] font-bold text-[#F85606] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="h-3 w-3" /> Add Variant
              </button>
            </div>
            <div className="space-y-2">
              {variants.map((v, idx) => (
                <div key={v.id} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    value={v.variantName}
                    onChange={(e) =>
                      setVariants((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, variantName: e.target.value } : x))
                      )
                    }
                    placeholder="Variant name (e.g. Black)"
                    className="col-span-4 h-8 px-2.5 rounded border border-[#E2E8F0] text-xs"
                  />
                  <input
                    value={v.optionName}
                    onChange={(e) =>
                      setVariants((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, optionName: e.target.value } : x))
                      )
                    }
                    placeholder="Type (Color)"
                    className="col-span-2 h-8 px-2 rounded border border-[#E2E8F0] text-xs"
                  />
                  <input
                    type="number"
                    value={v.priceDeltaPkr}
                    onChange={(e) =>
                      setVariants((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, priceDeltaPkr: Number(e.target.value) } : x))
                      )
                    }
                    placeholder="+PKR"
                    title="Price difference in PKR"
                    className="col-span-2 h-8 px-2 rounded border border-[#E2E8F0] text-xs font-mono"
                  />
                  <input
                    type="number"
                    min={0}
                    value={v.stockQty}
                    onChange={(e) =>
                      setVariants((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, stockQty: Number(e.target.value) } : x))
                      )
                    }
                    placeholder="Stock"
                    title="Variant stock quantity"
                    className="col-span-2 h-8 px-2 rounded border border-[#E2E8F0] text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setVariants((prev) => prev.filter((_, i) => i !== idx))}
                    className="col-span-2 h-8 rounded border border-slate-200 text-[#DC2626] hover:bg-rose-50 inline-flex items-center justify-center cursor-pointer"
                    title="Remove variant"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* Section 7: Specifications */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                Specifications ({specsList.length})
              </h3>
              <button
                type="button"
                onClick={() => setSpecsList((prev) => [...prev, { key: '', val: '' }])}
                className="text-[11px] font-bold text-[#F85606] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="h-3 w-3" /> Add Spec
              </button>
            </div>
            {specsList.map((s, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2">
                <input
                  value={s.key}
                  onChange={(e) =>
                    setSpecsList((prev) => prev.map((x, i) => (i === idx ? { ...x, key: e.target.value } : x)))
                  }
                  placeholder="Label (e.g. Battery)"
                  className="col-span-4 h-8 px-2.5 rounded border border-[#E2E8F0] text-xs"
                />
                <input
                  value={s.val}
                  onChange={(e) =>
                    setSpecsList((prev) => prev.map((x, i) => (i === idx ? { ...x, val: e.target.value } : x)))
                  }
                  placeholder="Value (e.g. 20000mAh)"
                  className="col-span-7 h-8 px-2.5 rounded border border-[#E2E8F0] text-xs"
                />
                <button
                  type="button"
                  onClick={() => setSpecsList((prev) => prev.filter((_, i) => i !== idx))}
                  className="col-span-1 h-8 rounded border border-slate-200 text-[#DC2626] flex items-center justify-center cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </section>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 sticky bottom-0 bg-white pb-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-lg bg-[#F85606] hover:bg-[#EA580C] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Saving...' : mode === 'create' ? 'Create Product' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
