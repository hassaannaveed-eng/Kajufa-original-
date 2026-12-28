import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';
import {
  CheckCircle2,
  ChevronLeft,
  Gift,
  Heart,
  Mail,
  MapPin,
  Minus,
  Plus,
  RotateCcw,
  Share2,
  ShoppingCart,
  Sparkles,
  Star,
  Truck,
  Volume2,
  VolumeX,
  ZoomIn,
  X,
} from 'lucide-react';
import { ProductImage } from '../components/BrandUI';
import { ProductCard } from '../components/ProductCard';
import { ResellerProfitPicker } from '../components/ResellerProfitPicker';
import { useSocialCard } from '../components/SocialCardStudioModal';
import { useTryOn } from '../components/WearOnYouModal';
import { useStore } from '../context/StoreContext';
import { FLAT_DELIVERY_CHARGE_PKR, PAKISTAN_CITIES, calculateDarazShipping, formatPkr, safeExternalUrl } from '../lib/commerce';
import { isWearableForTryOn } from '../lib/wearable';
import { db } from '../lib/firebase';
import type { QuestionRecord, ReviewRecord } from '../types/kajufa';

export const ProductDetailPage: React.FC = () => {
  const {
    products,
    activeProductId,
    shippingZones,
    settings,
    wishlist,
    recentlyViewed,
    user,
    navigate,
    addToCart,
    toggleWishlist,
    markViewed,
    requireAccountReady,
    toast,
  } = useStore();
  const { openTryOn } = useTryOn();
  const { openAskFriendCard } = useSocialCard();

  const product = useMemo(
    () => products.find((p) => p.id === activeProductId) ?? products[0],
    [activeProductId, products]
  );

  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [videoMuted, setVideoMuted] = useState(true);
  const [selectedVariantId, setSelectedVariantId] = useState<string>('');
  const [qty, setQty] = useState(1);
  const [deliveryCity, setDeliveryCity] = useState('Lahore');
  const [tab, setTab] = useState<'specs' | 'description' | 'reviews' | 'qa'>('specs');

  const [reviews, setReviews] = useState<ReviewRecord[]>([]);
  const [questions, setQuestions] = useState<QuestionRecord[]>([]);
  const [newRating, setNewRating] = useState(5);
  const [newComment, setNewComment] = useState('');
  const [newQuestion, setNewQuestion] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);
  const [submittingQ, setSubmittingQ] = useState(false);

  useEffect(() => {
    if (!product) return;
    setActiveImageIdx(0);
    setSelectedVariantId(product.variants[0]?.id || 'var-default');
    setQty(1);
    markViewed(product.id);

    // Load reviews & Q&A from Firestore
    const loadExtras = async () => {
      try {
        const [rSnap, qSnap] = await Promise.all([
          getDocs(query(collection(db, 'reviews'), where('productId', '==', product.id), limit(30))),
          getDocs(query(collection(db, 'product_questions'), where('productId', '==', product.id), limit(30))),
        ]);
        setReviews(rSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ReviewRecord, 'id'>) })));
        setQuestions(qSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<QuestionRecord, 'id'>) })));
      } catch {
        // non-fatal if empty/offline
      }
    };
    void loadExtras();
  }, [markViewed, product]);

  if (!product) {
    return (
      <main className="max-w-7xl mx-auto px-4 py-12 text-center">
        <p className="text-sm text-slate-600">Product not found.</p>
        <button
          type="button"
          onClick={() => navigate('home')}
          className="mt-4 px-5 py-2 rounded-lg bg-[#0F172A] text-white text-xs font-bold cursor-pointer"
        >
          Back to Store
        </button>
      </main>
    );
  }

  const selectedVariant = product.variants.find((v) => v.id === selectedVariantId) ?? product.variants[0];
  const unitPrice = Math.max(0, product.finalUnitPricePkr + (selectedVariant?.priceDeltaPkr ?? 0));
  const compareAt = Math.max(unitPrice, product.compareAtPricePkr + (selectedVariant?.priceDeltaPkr ?? 0));
  const stockAvailable = selectedVariant?.stockQty ?? product.stockQty;
  const isWishlisted = wishlist.includes(product.id);
  const safeVideoUrl = safeExternalUrl(product.videoUrl);

  const shippingQuote = calculateDarazShipping({
    city: deliveryCity,
    zones: shippingZones,
    mode: settings.defaultShippingMode,
    subtotalAfterProductDiscountsPkr: unitPrice * qty,
    couponDiscountPkr: 0,
    freeShippingThresholdPkr: settings.freeShippingThresholdPkr,
    items: [
      {
        productId: product.id,
        categorySlug: product.categorySlug,
        quantity: qty,
        finalUnitPricePkr: unitPrice,
        weightGrams: product.weightGrams,
        freeDelivery: false,
      },
    ],
  });

  const supportEmail = settings.supportEmail || 'kajufaofficial@gmail.com';
  const deliveryFeeLabel = shippingQuote.isFreeShipping
    ? 'Free'
    : formatPkr(shippingQuote.shippingFeePkr);
  const emailInquiryBody = [
    `Assalam-o-Alaikum ${settings.brandName || 'Kajufa'}! I want to inquire / order:`,
    `Product: ${product.title}`,
    selectedVariant?.variantName ? `Variant: ${selectedVariant.variantName}` : '',
    `Qty: ${qty}`,
    `Price: ${formatPkr(unitPrice * qty)}`,
    `Delivery: ${deliveryFeeLabel}`,
    `Total: ${formatPkr(unitPrice * qty + (shippingQuote.isFreeShipping ? 0 : shippingQuote.shippingFeePkr))} (Cash on Delivery)`,
    typeof window !== 'undefined' ? `Link: ${window.location.href}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  const emailInquiryUrl = `mailto:${supportEmail}?subject=${encodeURIComponent(`Order Inquiry: ${product.title}`)}&body=${encodeURIComponent(emailInquiryBody)}`;

  const handleShare = async () => {
    const discountLine =
      product.productDiscountPercent > 0 ? ` (${Math.round(product.productDiscountPercent)}% OFF)` : '';
    const text = `${product.title}\nPrice: ${formatPkr(unitPrice)}${discountLine} — Cash on Delivery on Kajufa Pakistan`;
    try {
      if (navigator.share) {
        await navigator.share({ title: product.title, text, url: window.location.href });
      } else {
        await navigator.clipboard.writeText(`${text}\n${window.location.href}`);
        toast('Product details & link copied!', 'success');
      }
    } catch {
      try {
        await navigator.clipboard.writeText(`${text}\n${window.location.href}`);
        toast('Product details & link copied!', 'success');
      } catch {
        toast('Could not share product', 'info');
      }
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      navigate('auth');
      return;
    }
    if (newComment.trim().length < 4) {
      toast('Write a short review first.', 'error');
      return;
    }
    setSubmittingReview(true);
    try {
      const payload = {
        productId: product.id,
        userId: user.uid,
        authorName: (user.displayName || 'Kajufa Shopper').slice(0, 80),
        rating: newRating,
        comment: newComment.trim().slice(0, 1000),
        isVerifiedBuyer: false, // Enforced strictly by Firestore rules
        createdAt: new Date().toISOString(),
      };
      const ref = await addDoc(collection(db, 'reviews'), payload);
      setReviews((prev) => [{ id: ref.id, ...payload }, ...prev]);
      setNewComment('');
      toast('Review submitted', 'success');
    } catch {
      toast('Could not submit review. Please sign in with a verified email.', 'error');
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleQuestionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      navigate('auth');
      return;
    }
    if (newQuestion.trim().length < 4) {
      toast('Enter your question (at least 4 characters).', 'error');
      return;
    }
    setSubmittingQ(true);
    try {
      const payload = {
        productId: product.id,
        userId: user.uid,
        authorName: (user.displayName || 'Customer').slice(0, 80),
        question: newQuestion.trim().slice(0, 400),
        answer: '',
        createdAt: new Date().toISOString(),
      };
      const ref = await addDoc(collection(db, 'product_questions'), payload);
      setQuestions((prev) => [{ id: ref.id, ...payload }, ...prev]);
      setNewQuestion('');
      toast('Question posted for Kajufa team', 'success');
    } catch {
      toast('Could not post question.', 'error');
    } finally {
      setSubmittingQ(false);
    }
  };

  const recentProducts = recentlyViewed
    .filter((id) => id !== product.id)
    .map((id) => products.find((p) => p.id === id))
    .filter((x): x is NonNullable<typeof x> => Boolean(x))
    .slice(0, 4);

  const isHiddenSupplierText = (s: string) =>
    /\b(markaz|mkz-\d+|mz\d{4,}[a-z0-9]*)\b/i.test(s);
  const specEntries = Object.entries(product.specifications || {}).filter(
    ([k, v]) =>
      !/^(sku|product\s*code|supplier|supplier\s*sku|markaz)/i.test(k.trim()) &&
      !isHiddenSupplierText(String(v || ''))
  );
  const publicDescription = (product.description || product.shortDescription || '')
    .split('\n')
    .filter((line) => !/product\s*code\s*:|markaz|\bmkz-\d+\b|\bmz\d{4,}[a-z0-9]*\b/i.test(line))
    .join('\n')
    .trim();

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-4 pb-16">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-xs text-slate-500 mb-4 overflow-x-auto no-scrollbar">
        <button
          type="button"
          onClick={() => navigate('home')}
          className="inline-flex items-center gap-1 hover:text-[#0F172A] shrink-0 cursor-pointer"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Home
        </button>
        <span aria-hidden="true">/</span>
        <button
          type="button"
          onClick={() => navigate('categories', { categorySlug: product.categorySlug, query: '' })}
          className="hover:text-[#0F172A] shrink-0 cursor-pointer"
        >
          {product.categoryName}
        </button>
        <span aria-hidden="true">/</span>
        <span className="text-[#0F172A] font-medium truncate">{product.title}</span>
      </div>

      {/* Main Contiguous PDP Module */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 bg-white rounded-2xl border border-[#E2E8F0] p-4 sm:p-6">
        {/* Left: Image Gallery & Optional Video */}
        <div className="lg:col-span-5 space-y-3">
          <div className="relative rounded-xl overflow-hidden bg-slate-100 border border-[#E2E8F0]">
            <ProductImage
              src={product.images[activeImageIdx] || product.images[0]}
              alt={product.title}
              aspectClass="aspect-square"
            />
            <button
              type="button"
              onClick={() => setZoomOpen(true)}
              aria-label="Zoom product image"
              className="absolute bottom-3 right-3 h-9 w-9 rounded-lg bg-white/90 text-[#0F172A] flex items-center justify-center shadow hover:bg-white cursor-pointer"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
          </div>

          {product.images.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              {product.images.map((img, i) => (
                <button
                  key={`${img}-${i}`}
                  type="button"
                  onClick={() => setActiveImageIdx(i)}
                  className={`h-16 w-16 shrink-0 rounded-lg overflow-hidden border-2 transition-colors cursor-pointer ${
                    i === activeImageIdx ? 'border-[#F85606]' : 'border-transparent hover:border-slate-300'
                  }`}
                >
                  <ProductImage src={img} alt={`${product.title} view ${i + 1}`} aspectClass="aspect-square" />
                </button>
              ))}
            </div>
          )}

          {isWearableForTryOn(product) && (
            <button
              type="button"
              onClick={() => openTryOn(product)}
              className="w-full h-11 rounded-xl border border-orange-200 bg-orange-50 hover:bg-orange-100 text-[#F85606] text-sm font-extrabold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-xs"
            >
              <Sparkles className="h-4 w-4 shrink-0" />
              Wear on You — Try On Your Photo
            </button>
          )}

          <button
            type="button"
            onClick={() => openAskFriendCard(product)}
            className="w-full h-11 rounded-xl border border-rose-200 bg-gradient-to-r from-rose-50 via-orange-50 to-amber-50 hover:from-rose-100 hover:to-orange-100 text-rose-700 text-sm font-extrabold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-xs"
          >
            <Gift className="h-4 w-4 shrink-0 text-rose-600" />
            Ask a Friend to Buy It
          </button>

          {safeVideoUrl && (
            <div className="relative rounded-xl overflow-hidden bg-black">
              <video
                src={safeVideoUrl}
                muted={videoMuted}
                controls
                playsInline
                className="w-full max-h-64 object-contain"
              />
              <button
                type="button"
                onClick={() => setVideoMuted((m) => !m)}
                aria-label={videoMuted ? 'Unmute video' : 'Mute video'}
                className="absolute top-2 right-2 h-8 w-8 rounded-full bg-black/60 text-white flex items-center justify-center cursor-pointer"
              >
                {videoMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
            </div>
          )}
        </div>

        {/* Middle: Details, Variants & Purchase Controls (ZERO ads allowed here) */}
        <div className="lg:col-span-4 flex flex-col">
          <div className="text-xs font-medium text-slate-500">
            {product.categoryName}
            {product.subCategory && product.subCategory !== product.categoryName ? (
              <>
                {' '}
                <span aria-hidden="true">·</span> {product.subCategory}
              </>
            ) : null}
          </div>
          <h1 className="mt-1.5 text-xl sm:text-2xl font-extrabold text-[#0F172A] leading-snug">
            {product.title}
          </h1>

          <div className="mt-2.5 flex items-center gap-3 text-xs text-slate-600">
            {product.reviewCount + reviews.length > 0 ? (
              <>
                <span className="inline-flex items-center gap-1 font-semibold text-[#0F172A]">
                  <Star className="h-4 w-4 text-amber-500 fill-amber-500" />
                  <span className="tabular-nums">{product.ratingAvg.toFixed(1)}</span>
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{product.reviewCount + reviews.length} ratings</span>
              </>
            ) : (
              <span className="font-semibold text-[#16A34A]">New Arrival</span>
            )}
            <span aria-hidden="true">·</span>
            <span
              className={`font-semibold ${
                stockAvailable > product.lowStockThreshold
                  ? 'text-[#16A34A]'
                  : stockAvailable > 0
                  ? 'text-[#D97706]'
                  : 'text-[#DC2626]'
              }`}
            >
              {stockAvailable > product.lowStockThreshold
                ? 'In Stock'
                : stockAvailable > 0
                ? `Only ${stockAvailable} left`
                : 'Out of Stock'}
            </span>
          </div>

          <div className="mt-4 py-4 border-y border-[#E2E8F0]">
            <div className="flex items-baseline gap-3">
              <span className="text-3xl font-extrabold text-[#F85606] tabular-nums">
                {formatPkr(unitPrice)}
              </span>
              {product.productDiscountPercent > 0 && compareAt > unitPrice && (
                <>
                  <span className="text-sm text-slate-400 line-through tabular-nums">
                    {formatPkr(compareAt)}
                  </span>
                  <span className="text-xs font-bold text-[#DC2626] tabular-nums">
                    Save {Math.round(product.productDiscountPercent)}%
                  </span>
                </>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>Inclusive of applicable taxes · PKR</span>
              <span className="inline-flex items-center gap-1 rounded bg-slate-100 border border-[#E2E8F0] px-2 py-0.5 text-[11px] font-bold text-[#0F172A] tabular-nums">
                <Truck className="h-3 w-3 text-[#F85606]" />
                Delivery Charges: {formatPkr(FLAT_DELIVERY_CHARGE_PKR)}
              </span>
            </div>
          </div>

          {/* Variants */}
          {product.variants.length > 0 && (
            <div className="mt-4">
              <div className="text-xs font-bold text-[#0F172A] mb-2">
                {selectedVariant?.optionName || 'Option'}:{' '}
                <span className="font-normal text-slate-600">{selectedVariant?.variantName}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {product.variants.map((v) => {
                  const active = v.id === selectedVariant?.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setSelectedVariantId(v.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                        active
                          ? 'border-[#F85606] bg-orange-50 text-[#F85606]'
                          : 'border-[#E2E8F0] bg-white text-[#0F172A] hover:border-slate-400'
                      }`}
                    >
                      {v.variantName}
                      {v.priceDeltaPkr !== 0 ? ` (${v.priceDeltaPkr > 0 ? '+' : ''}${formatPkr(v.priceDeltaPkr)})` : ''}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Quantity Stepper */}
          <div className="mt-4 flex items-center gap-4">
            <span className="text-xs font-bold text-[#0F172A]">Quantity</span>
            <div className="inline-flex items-center rounded-lg border border-[#E2E8F0] bg-[#F5F6F8]">
              <button
                type="button"
                onClick={() => setQty((q) => Math.max(1, q - 1))}
                aria-label="Decrease quantity"
                className="h-9 w-9 flex items-center justify-center text-[#0F172A] hover:bg-slate-200 rounded-l-lg cursor-pointer"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="w-10 text-center text-sm font-bold tabular-nums">{qty}</span>
              <button
                type="button"
                onClick={() => setQty((q) => Math.min(Math.max(1, stockAvailable), Math.min(50, q + 1)))}
                aria-label="Increase quantity"
                className="h-9 w-9 flex items-center justify-center text-[#0F172A] hover:bg-slate-200 rounded-r-lg cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Primary CTAs — clean buffer, zero ads adjacent */}
          <div className="mt-6 grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={stockAvailable <= 0}
              onClick={() => {
                if (!requireAccountReady('buy now and checkout', 'checkout')) return;
                addToCart(product, selectedVariant?.id, qty);
                navigate('checkout');
              }}
              className="h-12 rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:bg-slate-300 text-white text-sm font-bold transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              Buy Now
            </button>
            <button
              type="button"
              disabled={stockAvailable <= 0}
              onClick={() => addToCart(product, selectedVariant?.id, qty)}
              className="h-12 rounded-lg bg-[#F85606] hover:bg-[#EA580C] disabled:bg-slate-300 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <ShoppingCart className="h-4 w-4" />
              Add to Cart
            </button>
          </div>

          {/* Direct Email Support Inquiry (SKU-free) */}
          <a
            href={emailInquiryUrl}
            className="mt-3 h-11 w-full rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors shadow-xs"
          >
            <Mail className="h-4 w-4" />
            Contact Support via Email
          </a>

          {/* Wishlist & Share */}
          <div className="mt-3 flex items-center gap-3">
            <button
              type="button"
              onClick={() => toggleWishlist(product.id)}
              className="flex-1 h-10 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F172A] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Heart className={`h-4 w-4 ${isWishlisted ? 'text-[#DC2626] fill-[#DC2626]' : 'text-slate-500'}`} />
              {isWishlisted ? 'Saved' : 'Save to Wishlist'}
            </button>
            <button
              type="button"
              onClick={handleShare}
              className="flex-1 h-10 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F172A] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Share2 className="h-4 w-4 text-slate-500" />
              Share Product
            </button>
          </div>

          {/* Reseller Profit Margin & Share Tool */}
          <ResellerProfitPicker
            product={product}
            unitBasePricePkr={unitPrice}
            variantName={selectedVariant?.variantName}
            qty={qty}
            supportPhone={settings.supportPhone}
            onToast={toast}
          />
        </div>

        {/* Right: Delivery & Return Info */}
        <aside className="lg:col-span-3 bg-[#F5F6F8] rounded-xl p-4 space-y-4 self-start">
          <div>
            <div className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5">
              <MapPin className="h-4 w-4 text-[#F85606]" />
              Delivery Estimate
            </div>
            <select
              value={deliveryCity}
              onChange={(e) => setDeliveryCity(e.target.value)}
              aria-label="Select city for shipping estimate"
              className="mt-2 w-full h-9 px-3 rounded-lg border border-[#E2E8F0] bg-white text-xs font-semibold text-[#0F172A]"
            >
              {PAKISTAN_CITIES.map((city) => (
                <option key={city} value={city}>
                  {city}
                </option>
              ))}
            </select>
            <div className="mt-2.5 flex items-center justify-between text-xs">
              <span className="text-slate-600">Standard Courier</span>
              <span className={`font-bold tabular-nums ${shippingQuote.isFreeShipping ? 'text-[#16A34A]' : 'text-[#0F172A]'}`}>
                {shippingQuote.isFreeShipping ? 'Free Delivery' : formatPkr(shippingQuote.shippingFeePkr)}
              </span>
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              {shippingQuote.zoneName} · {shippingQuote.estimatedDays}
            </div>
          </div>

          <div className="border-t border-[#E2E8F0] pt-3 space-y-2.5 text-xs">
            <div className="flex items-start gap-2">
              <Truck className="h-4 w-4 text-[#16A34A] shrink-0 mt-0.5" />
              <div>
                <div className="font-bold text-[#0F172A]">Cash on Delivery Available</div>
                <div className="text-[11px] text-slate-500">Pay safely at your doorstep in PKR</div>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <RotateCcw className="h-4 w-4 text-[#0F172A] shrink-0 mt-0.5" />
              <div>
                <div className="font-bold text-[#0F172A]">7-Day Return Policy</div>
                <div className="text-[11px] text-slate-500">{settings.returnPolicySummary}</div>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <CheckCircle2 className="h-4 w-4 text-[#16A34A] shrink-0 mt-0.5" />
              <div>
                <div className="font-bold text-[#0F172A]">Stock-Checked Fulfillment</div>
                <div className="text-[11px] text-slate-500">Verified prior to dispatch</div>
              </div>
            </div>
          </div>
        </aside>
      </section>

      {/* Tabs: Specs / Description / Reviews / Q&A */}
      <section className="mt-6 bg-white rounded-2xl border border-[#E2E8F0] overflow-hidden">
        <div className="flex items-center gap-1 border-b border-[#E2E8F0] px-4 overflow-x-auto no-scrollbar">
          {[
            { id: 'specs', label: 'Specifications' },
            { id: 'description', label: 'Description' },
            { id: 'reviews', label: `Reviews (${reviews.length})` },
            { id: 'qa', label: `Q&A (${questions.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`px-4 py-3.5 text-xs font-bold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === t.id
                  ? 'border-[#F85606] text-[#F85606]'
                  : 'border-transparent text-slate-600 hover:text-[#0F172A]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="p-5 sm:p-6">
          {tab === 'specs' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2.5 text-sm">
              <div className="flex justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500">Category</span>
                <span className="font-semibold text-[#0F172A]">{product.categoryName}</span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500">Weight (est.)</span>
                <span className="font-semibold text-[#0F172A] tabular-nums">{product.weightGrams} g</span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500">Delivery Window</span>
                <span className="font-semibold text-[#0F172A]">{product.deliveryWindowText}</span>
              </div>
              {specEntries.map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 py-2 border-b border-slate-100">
                  <span className="text-slate-500 shrink-0">{k}</span>
                  <span className="font-semibold text-[#0F172A] text-right">{v}</span>
                </div>
              ))}
            </div>
          )}

          {tab === 'description' && (
            <div className="text-sm text-slate-700 leading-relaxed whitespace-pre-line max-w-3xl">
              {publicDescription || 'Delivered across Pakistan with Cash on Delivery.'}
            </div>
          )}

          {tab === 'reviews' && (
            <div className="space-y-6">
              <form onSubmit={handleReviewSubmit} className="bg-[#F5F6F8] rounded-xl p-4 space-y-3 max-w-xl">
                <div className="text-sm font-bold text-[#0F172A]">Write a Product Review</div>
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setNewRating(star)}
                      aria-label={`Rate ${star} stars`}
                      className="cursor-pointer"
                    >
                      <Star
                        className={`h-5 w-5 ${
                          star <= newRating ? 'text-amber-500 fill-amber-500' : 'text-slate-300'
                        }`}
                      />
                    </button>
                  ))}
                </div>
                <textarea
                  value={newComment}
                  onChange={(e) => setNewComment(e.target.value)}
                  rows={3}
                  placeholder={user ? 'Share quality, delivery speed, and packaging feedback...' : 'Sign in to leave a review'}
                  className="w-full rounded-lg border border-[#E2E8F0] bg-white p-3 text-sm focus:outline-none focus:border-[#F85606]"
                />
                <button
                  type="submit"
                  disabled={submittingReview}
                  className="px-4 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {user ? (submittingReview ? 'Submitting...' : 'Submit Review') : 'Sign In to Review'}
                </button>
              </form>

              {reviews.length === 0 ? (
                <p className="text-sm text-slate-500">No customer reviews posted yet. Be the first to review this item.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {reviews.map((r) => (
                    <div key={r.id} className="py-4">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-bold text-[#0F172A]">{r.authorName}</span>
                        {r.isVerifiedBuyer && (
                          <span className="text-[#16A34A] font-semibold">· Verified Buyer</span>
                        )}
                        <span className="text-slate-400">· {r.createdAt ? r.createdAt.slice(0, 10) : 'Recent'}</span>
                      </div>
                      <div className="mt-1 flex items-center gap-0.5">
                        {[1, 2, 3, 4, 5].map((s) => (
                          <Star
                            key={s}
                            className={`h-3.5 w-3.5 ${s <= r.rating ? 'text-amber-500 fill-amber-500' : 'text-slate-200'}`}
                          />
                        ))}
                      </div>
                      <p className="mt-2 text-sm text-slate-700">{r.comment}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'qa' && (
            <div className="space-y-6">
              <form onSubmit={handleQuestionSubmit} className="flex flex-col sm:flex-row gap-2.5 max-w-xl">
                <input
                  type="text"
                  value={newQuestion}
                  onChange={(e) => setNewQuestion(e.target.value)}
                  placeholder={user ? 'Ask about warranty, size, color, or compatibility...' : 'Sign in to ask a question'}
                  className="flex-1 h-10 px-3.5 rounded-lg border border-[#E2E8F0] bg-[#F5F6F8] focus:bg-white text-sm focus:outline-none focus:border-[#F85606]"
                />
                <button
                  type="submit"
                  disabled={submittingQ}
                  className="h-10 px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  {user ? (submittingQ ? 'Posting...' : 'Ask Question') : 'Sign In'}
                </button>
              </form>

              {questions.length === 0 ? (
                <p className="text-sm text-slate-500">No questions yet. Ask our team anything about this item.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {questions.map((q) => (
                    <div key={q.id} className="py-4 space-y-1.5">
                      <div className="text-sm font-semibold text-[#0F172A]">Q: {q.question}</div>
                      <div className="text-xs text-slate-500">Asked by {q.authorName}</div>
                      {q.answer ? (
                        <div className="mt-1.5 text-sm text-slate-700 bg-[#F5F6F8] rounded-lg px-3.5 py-2.5">
                          <span className="font-bold text-[#F85606]">Kajufa: </span>
                          {q.answer}
                        </div>
                      ) : (
                        <div className="text-xs text-[#D97706] font-medium">Awaiting Kajufa response</div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Recently Viewed */}
      {recentProducts.length > 0 && (
        <section className="mt-10">
          <h2 className="text-lg font-bold text-[#0F172A] mb-4">Recently Viewed</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5 sm:gap-5">
            {recentProducts.map((p) => (
              <ProductCard
                key={p.id}
                product={p}
                isWishlisted={wishlist.includes(p.id)}
                onOpen={(id) => navigate('product', { productId: id })}
                onToggleWishlist={toggleWishlist}
                onQuickAdd={(item) => addToCart(item)}
              />
            ))}
          </div>
        </section>
      )}

      {/* Image Zoom Modal */}
      {zoomOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
          onClick={() => setZoomOpen(false)}
        >
          <button
            type="button"
            onClick={() => setZoomOpen(false)}
            aria-label="Close zoom"
            className="absolute top-4 right-4 h-10 w-10 rounded-full bg-white/15 text-white flex items-center justify-center hover:bg-white/25 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={safeExternalUrl(product.images[activeImageIdx] || product.images[0]) || ''}
            alt={product.title}
            referrerPolicy="no-referrer"
            className="max-h-[88vh] max-w-[92vw] object-contain rounded-xl bg-white"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </main>
  );
};
