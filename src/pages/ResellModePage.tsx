import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Megaphone,
  MessageCircle,
  Search,
  ShoppingBag,
  Shuffle,
  Store,
  Truck,
  X,
} from 'lucide-react';
import { ProductImage } from '../components/BrandUI';
import { StructuredAddressField } from '../components/StructuredAddressField';
import { OTHER_AREA_VALUE, composeStructuredAddress, getAreasForCity } from '../data/pakistanAreas';
import { useStore } from '../context/StoreContext';
import { FLAT_DELIVERY_CHARGE_PKR, formatPkr, isValidPakistanPhone } from '../lib/commerce';
import { calculateResellerQuote } from '../lib/wallet';
import type { CatalogProduct, OrderItemRecord, OrderRecord } from '../types/kajufa';

function cleanPublicDescription(raw: string): string {
  return (raw || '')
    .replace(/markaz(\.app)?/gi, 'Kajufa')
    .replace(/product\s*code\s*[:\-]\s*[^\n]+/gi, '')
    .replace(/\b(MKZ-[A-Z0-9-]+|MZ\d{4,})\b/gi, '')
    .trim();
}

async function downloadImageFile(url: string, filename: string): Promise<boolean> {
  try {
    const resp = await fetch(url, { mode: 'cors' });
    if (!resp.ok) throw new Error('fetch failed');
    const blob = await resp.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    return true;
  } catch {
    return false;
  }
}

export const ResellModePage: React.FC<{
  onOrderBooked?: (order: OrderRecord, items: OrderItemRecord[]) => void;
}> = ({ onOrderBooked }) => {
  const {
    products,
    categories,
    requireAccountReady,
    placeResellerOrder,
    navigate,
    shuffleProducts,
    toast,
  } = useStore();

  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');

  // Promote Now Modal
  const [promoProduct, setPromoProduct] = useState<CatalogProduct | null>(null);
  const [promoProfitInput, setPromoProfitInput] = useState('250');
  const [downloadingAll, setDownloadingAll] = useState(false);

  // Order for Customer Modal
  const [orderProduct, setOrderProduct] = useState<CatalogProduct | null>(null);
  const [orderVariantId, setOrderVariantId] = useState('');
  const [orderQty, setOrderQty] = useState(1);
  const [orderProfitInput, setOrderProfitInput] = useState('250');
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custCity, setCustCity] = useState('Lahore');
  const [custArea, setCustArea] = useState<string>(() => getAreasForCity('Lahore')[0] || OTHER_AREA_VALUE);
  const [custCustomArea, setCustCustomArea] = useState('');
  const [custAddress, setCustAddress] = useState('');
  const [custLandmark, setCustLandmark] = useState('');
  const [fineAck, setFineAck] = useState(false);
  const [bookingError, setBookingError] = useState('');
  const [booking, setBooking] = useState(false);

  const visibleProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products.filter((p) => {
      if (!p.isActive) return false;
      if (selectedCategory !== 'all' && p.categorySlug !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.categoryName.toLowerCase().includes(q) ||
        (p.shortDescription || '').toLowerCase().includes(q)
      );
    });
  }, [products, query, selectedCategory]);

  const promoQuote = useMemo(() => {
    if (!promoProduct) return null;
    return calculateResellerQuote({
      basePricePkr: promoProduct.finalUnitPricePkr,
      customProfitPkr: Number(promoProfitInput) || 0,
      freeDelivery: false,
      qty: 1,
    });
  }, [promoProduct, promoProfitInput]);

  const activeOrderVariant = useMemo(() => {
    if (!orderProduct) return undefined;
    return orderProduct.variants.find((v) => v.id === orderVariantId) ?? orderProduct.variants[0];
  }, [orderProduct, orderVariantId]);

  const orderQuote = useMemo(() => {
    if (!orderProduct) return null;
    const unitBase = Math.max(0, orderProduct.finalUnitPricePkr + (activeOrderVariant?.priceDeltaPkr ?? 0));
    return calculateResellerQuote({
      basePricePkr: unitBase,
      customProfitPkr: Number(orderProfitInput) || 0,
      freeDelivery: false,
      qty: orderQty,
    });
  }, [activeOrderVariant, orderProduct, orderProfitInput, orderQty]);

  const openOrderModal = (product: CatalogProduct) => {
    if (!requireAccountReady('book an order for your customer', 'resell')) return;
    setOrderProduct(product);
    setOrderVariantId(product.variants[0]?.id || 'var-default');
    setOrderQty(1);
    setOrderProfitInput(String(Math.min(200, Math.floor(product.finalUnitPricePkr * 0.3))));
    setBookingError('');
    setFineAck(false);
  };

  const handleBookCustomerOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderProduct || !orderQuote) return;
    setBookingError('');

    if (!orderQuote.valid) {
      setBookingError(`Profit cannot exceed 30% of base cost (max ${formatPkr(orderQuote.maxProfitPkr)}).`);
      return;
    }
    if (custName.trim().length < 2) {
      setBookingError('Enter customer full name.');
      return;
    }
    if (!isValidPakistanPhone(custPhone)) {
      setBookingError('Enter a valid customer mobile number (03XX-XXXXXXX).');
      return;
    }
    if (custArea === OTHER_AREA_VALUE && custCustomArea.trim().length < 2) {
      setBookingError('Enter customer area / colony / village name.');
      return;
    }
    if (custAddress.trim().length < 6) {
      setBookingError('Enter customer full house / street / block address.');
      return;
    }
    if (!fineAck) {
      setBookingError('Please acknowledge the return fine policy before booking.');
      return;
    }

    setBooking(true);
    try {
      const composed = composeStructuredAddress(custArea, custCustomArea, custAddress);
      const res = await placeResellerOrder({
        product: orderProduct,
        variantId: activeOrderVariant?.id,
        qty: orderQty,
        resellerProfitPkr: orderQuote.appliedProfitPkr,
        customerName: custName,
        customerPhone: custPhone,
        city: custCity,
        streetAddress: composed,
        landmark: custLandmark,
      });
      setOrderProduct(null);
      setCustName('');
      setCustPhone('');
      setCustAddress('');
      setCustCustomArea('');
      setCustLandmark('');
      if (onOrderBooked) {
        onOrderBooked(res.order, res.items);
        navigate('order-confirmation', { orderId: res.order.id });
      }
    } catch (err) {
      setBookingError(err instanceof Error ? err.message : 'Could not book order.');
    } finally {
      setBooking(false);
    }
  };

  const buildPromoCaption = (p: CatalogProduct, customerPrice: number, deliveryFee: number) => {
    const cleanDesc = cleanPublicDescription(p.shortDescription || p.description || '').slice(0, 320);
    return [
      `✨ *${p.title}*`,
      '',
      cleanDesc ? cleanDesc : 'Premium quality product available now with Cash on Delivery across Pakistan.',
      '',
      `💰 Price: *${formatPkr(customerPrice)}*`,
      `🚚 Delivery: *${deliveryFee === 0 ? 'Free Delivery' : formatPkr(deliveryFee)}*`,
      `📦 Payment: Cash on Delivery (COD) Nationwide`,
      '',
      '📩 Inbox / WhatsApp to place your order now!',
    ].join('\n');
  };

  const handleCopyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${label} copied!`, 'success');
    } catch {
      toast('Could not copy text.', 'error');
    }
  };

  const handleDownloadSingleImage = async (url: string, idx: number, title: string) => {
    const safeTitle = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'product';
    const ok = await downloadImageFile(url, `${safeTitle}-${idx + 1}.jpg`);
    if (ok) {
      toast(`Image ${idx + 1} downloaded!`, 'success');
    } else {
      toast('Opening image in a new tab — long-press or right-click to save.', 'info');
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  const handleDownloadAllImages = async (product: CatalogProduct) => {
    setDownloadingAll(true);
    let successCount = 0;
    for (let i = 0; i < product.images.length; i++) {
      const safeTitle = product.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'product';
      const ok = await downloadImageFile(product.images[i], `${safeTitle}-${i + 1}.jpg`);
      if (ok) successCount++;
    }
    setDownloadingAll(false);
    if (successCount > 0) {
      toast(`Downloaded ${successCount} of ${product.images.length} images.`, 'success');
    } else {
      toast('Browser blocked direct bulk download — use Open & Save below each image.', 'info');
    }
  };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 pb-20 space-y-5">
      {/* Resell Mode Hero Strip */}
      <section className="rounded-2xl bg-gradient-to-r from-[#0F172A] via-[#1E293B] to-[#0F172A] text-white p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-orange-400">
            <Store className="h-3.5 w-3.5" />
            Resell Mode Active
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold mt-1">
            Promote &amp; Earn Profit on Every Product
          </h1>
          <p className="text-xs text-slate-300 mt-1 max-w-2xl leading-relaxed">
            Pick any Kajufa product, download clean photos &amp; descriptions with <strong>Promote Now</strong>, or book Cash on Delivery directly for your customer with your custom profit via <strong>Order for Customer</strong>. Returned orders carry a return fine payable from your reseller wallet.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => navigate('wallet')}
            className="h-10 px-4 rounded-lg bg-[#F85606] hover:bg-[#EA580C] text-white text-xs font-extrabold cursor-pointer"
          >
            Open My Wallet
          </button>
          <button
            type="button"
            onClick={() => navigate('home')}
            className="h-10 px-4 rounded-lg border border-white/25 hover:bg-white/10 text-white text-xs font-bold cursor-pointer"
          >
            Exit Resell Mode
          </button>
        </div>
      </section>

      {/* Search & Category Filter */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search products to promote or resell..."
              className="w-full h-10 pl-9 pr-4 rounded-xl border border-[#E2E8F0] bg-white text-sm focus:outline-none focus:border-[#F85606]"
            />
          </div>
          <button
            type="button"
            onClick={shuffleProducts}
            title="Refresh product order"
            className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl border border-[#E2E8F0] bg-white text-xs font-semibold text-slate-700 hover:border-[#F85606] hover:text-[#F85606] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Shuffle className="h-3.5 w-3.5" />
            Shuffle
          </button>
        </div>

        <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
          <button
            type="button"
            onClick={() => setSelectedCategory('all')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer ${
              selectedCategory === 'all' ? 'bg-[#0F172A] text-white' : 'bg-white border border-[#E2E8F0] text-slate-700 hover:bg-slate-50'
            }`}
          >
            All ({products.filter((p) => p.isActive).length})
          </button>
          {categories.filter((c) => c.isActive).map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setSelectedCategory(c.slug)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer ${
                selectedCategory === c.slug ? 'bg-[#0F172A] text-white' : 'bg-white border border-[#E2E8F0] text-slate-700 hover:bg-slate-50'
              }`}
            >
              {c.name}
            </button>
          ))}
        </div>
      </section>

      {/* Product Grid tailored for Resellers */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {visibleProducts.map((product) => {
          const inStock = product.stockQty > 0;
          return (
            <article
              key={product.id}
              className="flex flex-col bg-white rounded-xl border border-[#E2E8F0] overflow-hidden shadow-xs hover:shadow-md transition-shadow"
            >
              <div className="relative">
                <ProductImage src={product.images[0]} alt={product.title} aspectClass="aspect-[4/3]" />
                <span className="absolute top-2.5 left-2.5 rounded-md bg-[#0F172A]/85 text-white px-2 py-0.5 text-[10px] font-bold">
                  {product.images.length} Photo{product.images.length === 1 ? '' : 's'}
                </span>
              </div>

              <div className="flex flex-col flex-1 p-3.5 space-y-2.5">
                <div>
                  <div className="text-[11px] text-slate-500 truncate">{product.categoryName}</div>
                  <h2 className="text-sm font-bold text-[#0F172A] line-clamp-2 min-h-[2.5rem] mt-0.5">
                    {product.title}
                  </h2>
                </div>

                <div className="flex items-end justify-between">
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                      Kajufa Base Price
                    </div>
                    <div className="text-base font-extrabold text-[#F85606] tabular-nums">
                      {formatPkr(product.finalUnitPricePkr)}
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-600 inline-flex items-center gap-1">
                    <Truck className="h-3 w-3 text-slate-400" />
                    {formatPkr(FLAT_DELIVERY_CHARGE_PKR)}
                  </div>
                </div>

                <div className="mt-auto pt-2 grid grid-cols-1 gap-2">
                  <button
                    type="button"
                    disabled={!inStock}
                    onClick={() => openOrderModal(product)}
                    className="h-9 rounded-lg bg-[#F85606] hover:bg-[#EA580C] disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ShoppingBag className="h-3.5 w-3.5" />
                    {inStock ? 'Order for Customer' : 'Out of Stock'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPromoProduct(product);
                      setPromoProfitInput(String(Math.min(200, Math.floor(product.finalUnitPricePkr * 0.3))));
                    }}
                    className="h-9 rounded-lg border border-[#0F172A] bg-white hover:bg-[#0F172A] hover:text-white text-[#0F172A] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Megaphone className="h-3.5 w-3.5" />
                    Promote Now
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </section>

      {visibleProducts.length === 0 && (
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-10 text-center text-sm text-slate-500">
          No products match your search.
        </div>
      )}

      {/* PROMOTE NOW MODAL (Download Photos + Copy Clean Description & Ready Post) */}
      {promoProduct && promoQuote && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-[#E2E8F0] max-w-2xl w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-bold text-[#F85606] uppercase tracking-wider">Promote Kit</div>
                <h3 className="text-lg font-extrabold text-[#0F172A] leading-snug">{promoProduct.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setPromoProduct(null)}
                aria-label="Close promote modal"
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Downloadable Product Images */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-extrabold text-[#0F172A]">Product Images ({promoProduct.images.length})</h4>
                <button
                  type="button"
                  disabled={downloadingAll}
                  onClick={() => void handleDownloadAllImages(promoProduct)}
                  className="h-8 px-3 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  {downloadingAll ? 'Downloading...' : 'Download All'}
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {promoProduct.images.map((imgUrl, idx) => (
                  <div key={`${imgUrl}-${idx}`} className="rounded-xl border border-[#E2E8F0] overflow-hidden bg-slate-50">
                    <img src={imgUrl} alt={`${promoProduct.title} ${idx + 1}`} className="w-full h-28 object-cover" />
                    <div className="p-1.5 flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleDownloadSingleImage(imgUrl, idx, promoProduct.title)}
                        className="flex-1 h-7 rounded-md bg-white border border-[#E2E8F0] hover:bg-slate-100 text-[10px] font-bold text-[#0F172A] inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Download className="h-3 w-3" />
                        Save
                      </button>
                      <a
                        href={imgUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-7 w-7 rounded-md bg-white border border-[#E2E8F0] hover:bg-slate-100 flex items-center justify-center text-slate-600"
                        aria-label="Open full image"
                      >
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Clean Description */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-extrabold text-[#0F172A]">Clean Product Description</h4>
                <button
                  type="button"
                  onClick={() =>
                    void handleCopyText(
                      cleanPublicDescription(promoProduct.description || promoProduct.shortDescription || promoProduct.title),
                      'Description'
                    )
                  }
                  className="text-[11px] font-bold text-[#F85606] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="h-3 w-3" />
                  Copy Description
                </button>
              </div>
              <div className="rounded-xl bg-[#F5F6F8] border border-[#E2E8F0] p-3 text-xs text-slate-700 whitespace-pre-line max-h-36 overflow-y-auto leading-relaxed">
                {cleanPublicDescription(promoProduct.description || promoProduct.shortDescription || promoProduct.title)}
              </div>
            </div>

            {/* Ready-to-Post Caption with Custom Profit */}
            <div className="space-y-2.5 border-t border-slate-100 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-extrabold text-[#0F172A]">
                  Set Your Profit for Post Caption (Rs.) <span className="text-[11px] font-semibold text-slate-500">(Max 30%: {formatPkr(promoQuote.maxProfitPkr)})</span>
                </label>
                <input
                  type="number"
                  min={0}
                  max={promoQuote.maxProfitPkr}
                  value={promoProfitInput}
                  onChange={(e) => setPromoProfitInput(e.target.value)}
                  className="w-28 h-8 px-2.5 rounded-lg border border-[#E2E8F0] text-xs font-mono font-bold text-right"
                />
              </div>
              <div className="text-[11px] text-slate-600 flex flex-wrap gap-3">
                <span>Base: <strong>{formatPkr(promoQuote.totalBase)}</strong></span>
                <span>Your Profit: <strong className="text-[#16A34A]">{formatPkr(promoQuote.appliedProfitPkr)}</strong></span>
                <span>Customer Price: <strong className="text-[#F85606]">{formatPkr(promoQuote.customerItemsTotalPkr)}</strong></span>
              </div>
              <pre className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3 text-[11px] text-slate-800 whitespace-pre-wrap font-sans leading-relaxed">
                {buildPromoCaption(promoProduct, promoQuote.customerItemsTotalPkr, promoQuote.deliveryFeePkr)}
              </pre>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void handleCopyText(
                      buildPromoCaption(promoProduct, promoQuote.customerItemsTotalPkr, promoQuote.deliveryFeePkr),
                      'Promo caption'
                    )
                  }
                  className="flex-1 h-10 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy Full Post
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(
                    buildPromoCaption(promoProduct, promoQuote.customerItemsTotalPkr, promoQuote.deliveryFeePkr)
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 h-10 rounded-lg bg-[#16A34A] hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  Share on WhatsApp
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ORDER FOR CUSTOMER MODAL */}
      {orderProduct && orderQuote && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
          <form
            onSubmit={handleBookCustomerOrder}
            className="bg-white rounded-2xl border border-[#E2E8F0] max-w-xl w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-bold text-[#F85606] uppercase tracking-wider">Order for Customer (COD)</div>
                <h3 className="text-base font-extrabold text-[#0F172A] leading-snug">{orderProduct.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setOrderProduct(null)}
                aria-label="Close order modal"
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {bookingError && (
              <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-[#DC2626]">
                {bookingError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {orderProduct.variants.length > 1 && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Variant</label>
                  <select
                    value={activeOrderVariant?.id || ''}
                    onChange={(e) => setOrderVariantId(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-[#E2E8F0] bg-white text-xs"
                  >
                    {orderProduct.variants.map((v) => (
                      <option key={v.id} value={v.id}>{v.variantName}</option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Quantity</label>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, orderProduct.stockQty)}
                  value={orderQty}
                  onChange={(e) => setOrderQty(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                  className="w-full h-9 px-2.5 rounded-lg border border-[#E2E8F0] text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#16A34A] mb-1">
                  Your Profit (Max 30%: {formatPkr(orderQuote.maxProfitPkr)}) *
                </label>
                <input
                  required
                  type="number"
                  min={0}
                  max={orderQuote.maxProfitPkr}
                  value={orderProfitInput}
                  onChange={(e) => setOrderProfitInput(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border-2 border-[#16A34A]/50 text-xs font-mono font-bold"
                />
              </div>
            </div>

            {/* Live Pricing Summary */}
            <div className="rounded-xl bg-[#F5F6F8] border border-[#E2E8F0] p-3 text-xs space-y-1 tabular-nums">
              <div className="flex justify-between text-slate-600">
                <span>Kajufa Base Subtotal ({orderQuote.qty}x)</span>
                <span className="font-semibold">{formatPkr(orderQuote.totalBase)}</span>
              </div>
              <div className="flex justify-between text-[#16A34A]">
                <span>Your Reseller Profit ({orderQuote.marginPercent}%)</span>
                <span className="font-bold">+ {formatPkr(orderQuote.appliedProfitPkr)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Delivery Charges</span>
                <span className="font-semibold">{orderQuote.deliveryFeePkr === 0 ? 'Free' : formatPkr(orderQuote.deliveryFeePkr)}</span>
              </div>
              <div className="flex justify-between text-sm font-extrabold text-[#0F172A] pt-1.5 border-t border-slate-200">
                <span>Customer Pays on Delivery (COD)</span>
                <span className="text-[#F85606]">{formatPkr(orderQuote.customerGrandTotalPkr)}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Customer Full Name *</label>
                <input
                  required
                  value={custName}
                  onChange={(e) => setCustName(e.target.value)}
                  placeholder="Recipient full name"
                  className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Customer Active Phone *</label>
                <input
                  required
                  value={custPhone}
                  onChange={(e) => setCustPhone(e.target.value)}
                  placeholder="0300-1234567"
                  className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs font-mono"
                />
              </div>
            </div>

            <StructuredAddressField
              city={custCity}
              onCityChange={setCustCity}
              area={custArea}
              onAreaChange={setCustArea}
              customArea={custCustomArea}
              onCustomAreaChange={setCustCustomArea}
              fullAddress={custAddress}
              onFullAddressChange={setCustAddress}
              landmark={custLandmark}
              onLandmarkChange={setCustLandmark}
              compact
            />

            <label className="flex items-start gap-2 rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-[11px] text-amber-900 cursor-pointer">
              <input
                type="checkbox"
                checked={fineAck}
                onChange={(e) => setFineAck(e.target.checked)}
                className="mt-0.5 h-3.5 w-3.5 accent-[#F85606]"
              />
              <span>
                <AlertTriangle className="h-3 w-3 inline mr-1 text-amber-600" />
                I understand that if this order is returned by my customer, any applicable return fine will be deducted from my reseller wallet.
              </span>
            </label>

            <button
              type="submit"
              disabled={booking}
              className="w-full h-11 rounded-xl bg-[#F85606] hover:bg-[#EA580C] disabled:opacity-50 text-white text-sm font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="h-4 w-4" />
              {booking ? 'Booking Order...' : `Confirm Customer Order (${formatPkr(orderQuote.customerGrandTotalPkr)})`}
            </button>
          </form>
        </div>
      )}
    </main>
  );
};
