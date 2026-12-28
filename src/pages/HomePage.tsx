import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Loader2,
  ShieldCheck,
  Shuffle,
} from 'lucide-react';
import { AppDownloadBanner } from '../components/AppDownloadBanner';
import { NativePromoBanner, TrustBar } from '../components/BrandUI';
import { FlashSaleSection } from '../components/FlashSaleSection';
import { ProductCard } from '../components/ProductCard';
import { VoucherStrip } from '../components/VoucherStrip';
import { useStore } from '../context/StoreContext';
import { safeExternalUrl } from '../lib/commerce';

const HERO_BANNER_URL = '/assets/aistudio/1797150525844_4072a58a.jpg';
const FEED_BATCH_SIZE = 16;
const RECENT_PREVIEW_COUNT = 4;

export const HomePage: React.FC = () => {
  const {
    settings,
    products,
    wishlist,
    recentlyViewed,
    navigate,
    toggleWishlist,
    addToCart,
    shuffleProducts,
  } = useStore();

  const [visibleCount, setVisibleCount] = useState(FEED_BATCH_SIZE);
  const [showAllRecent, setShowAllRecent] = useState(false);
  const [autoLoading, setAutoLoading] = useState(false);
  const [heroIndex, setHeroIndex] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const [failedSlideIds, setFailedSlideIds] = useState<string[]>([]);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const productsSectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setFailedSlideIds([]);
  }, [settings.heroBannerUrl]);

  const heroSlides = useMemo(() => {
    const slides: Array<{ id: string; src: string; alt: string; target: 'products' | 'flash' }> = [
      {
        id: 'default-kajufa',
        src: HERO_BANNER_URL,
        alt: 'Kajufa online shopping bags, mobile app showcase, headphones, smartwatch, sneakers, and accessories',
        target: 'products',
      },
    ];
    const customUrl = safeExternalUrl(settings.heroBannerUrl);
    if (customUrl && customUrl !== HERO_BANNER_URL && !failedSlideIds.includes('custom-promo')) {
      slides.push({
        id: 'custom-promo',
        src: customUrl,
        alt: settings.flashSaleTitle?.trim() || 'Kajufa Flash Sale & Special Offer Banner',
        target: 'flash',
      });
    }
    return slides;
  }, [failedSlideIds, settings.flashSaleTitle, settings.heroBannerUrl]);

  useEffect(() => {
    if (heroIndex >= heroSlides.length) {
      setHeroIndex(0);
    }
  }, [heroIndex, heroSlides.length]);

  useEffect(() => {
    if (heroSlides.length <= 1 || heroPaused) return undefined;
    const timer = window.setInterval(() => {
      setHeroIndex((prev) => (prev + 1) % heroSlides.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [heroPaused, heroSlides.length]);

  const allRecentProducts = useMemo(() => {
    return recentlyViewed
      .map((id) => products.find((p) => p.id === id))
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [products, recentlyViewed]);

  const displayedRecentProducts = showAllRecent
    ? allRecentProducts
    : allRecentProducts.slice(0, RECENT_PREVIEW_COUNT);

  const feedProducts = products.slice(0, visibleCount);
  const hasMore = visibleCount < products.length;

  // Auto-load next batch vertically as user scrolls near bottom (no pagination)
  useEffect(() => {
    if (!hasMore) return undefined;
    const sentinel = loadMoreRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') return undefined;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setAutoLoading(true);
          window.setTimeout(() => {
            setVisibleCount((prev) => Math.min(products.length, prev + FEED_BATCH_SIZE));
            setAutoLoading(false);
          }, 160);
        }
      },
      { rootMargin: '400px 0px' }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, products.length]);

  const scrollToProducts = () => {
    productsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSlideClick = (target: 'products' | 'flash') => {
    if (target === 'flash') {
      const flashEl = document.getElementById('flash-sale');
      if (flashEl) {
        flashEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
    }
    scrollToProducts();
  };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-4 pb-12 space-y-7">
      {/* 1. Full-Width Kajufa Hero Banner Carousel (always keeps default Kajufa banner!) */}
      <section
        aria-label="Kajufa Featured Banners"
        className="relative group"
        onMouseEnter={() => setHeroPaused(true)}
        onMouseLeave={() => setHeroPaused(false)}
      >
        <div className="relative overflow-hidden rounded-2xl border border-[#E2E8F0] bg-[#0F172A] shadow-sm hover:shadow-md transition-shadow">
          <div className="relative aspect-[16/9] sm:aspect-[16/7] w-full bg-[#0F172A]">
            {heroSlides.map((slide, idx) => {
              const active = idx === heroIndex;
              return (
                <button
                  key={slide.id}
                  type="button"
                  onClick={() => handleSlideClick(slide.target)}
                  aria-label={slide.alt}
                  aria-hidden={!active}
                  tabIndex={active ? 0 : -1}
                  className={`absolute inset-0 w-full h-full cursor-pointer transition-opacity duration-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F85606] ${
                    active ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'
                  }`}
                >
                  <img
                    src={slide.src}
                    alt={slide.alt}
                    referrerPolicy="no-referrer"
                    onError={() => {
                      if (slide.id !== 'default-kajufa') {
                        setFailedSlideIds((prev) =>
                          prev.includes(slide.id) ? prev : [...prev, slide.id]
                        );
                        setHeroIndex(0);
                      }
                    }}
                    className="h-full w-full object-cover object-center transition-transform duration-500 group-hover:scale-[1.015]"
                  />
                </button>
              );
            })}
          </div>

          {heroSlides.length > 1 && (
            <>
              <button
                type="button"
                aria-label="Previous banner"
                onClick={(e) => {
                  e.stopPropagation();
                  setHeroIndex((prev) => (prev - 1 + heroSlides.length) % heroSlides.length);
                }}
                className="absolute left-3 top-1/2 -translate-y-1/2 z-20 h-9 w-9 rounded-full bg-[#0F172A]/60 hover:bg-[#0F172A]/85 text-white flex items-center justify-center backdrop-blur-xs transition-opacity sm:opacity-0 sm:group-hover:opacity-100 cursor-pointer"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                aria-label="Next banner"
                onClick={(e) => {
                  e.stopPropagation();
                  setHeroIndex((prev) => (prev + 1) % heroSlides.length);
                }}
                className="absolute right-3 top-1/2 -translate-y-1/2 z-20 h-9 w-9 rounded-full bg-[#0F172A]/60 hover:bg-[#0F172A]/85 text-white flex items-center justify-center backdrop-blur-xs transition-opacity sm:opacity-0 sm:group-hover:opacity-100 cursor-pointer"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 rounded-full bg-[#0F172A]/45 px-2.5 py-1 backdrop-blur-xs">
                {heroSlides.map((slide, idx) => (
                  <button
                    key={`dot-${slide.id}`}
                    type="button"
                    aria-label={`Show banner ${idx + 1}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setHeroIndex(idx);
                    }}
                    className={`h-2 rounded-full transition-all cursor-pointer ${
                      idx === heroIndex ? 'w-5 bg-[#F85606]' : 'w-2 bg-white/65 hover:bg-white'
                    }`}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      </section>

      {/* 1.25. Visible App Download / One-Tap Install Banner */}
      <AppDownloadBanner />

      {/* 1.5. Admin-Controlled Daraz-Style Flash Sale Countdown */}
      <FlashSaleSection />

      {/* 2. Horizontal Daraz-Style Kajufa Coupons & Vouchers */}
      <VoucherStrip />

      {/* 3. Recently Viewed (preview first 4, reveal all on View All) */}
      <section aria-label="Recently Viewed Products" className="space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-[#0F172A] shrink-0" />
            <h2 className="text-base sm:text-lg font-extrabold text-[#0F172A] tracking-tight">
              Recently Viewed
            </h2>
            {allRecentProducts.length > 0 && (
              <span className="text-xs font-medium text-slate-500 tabular-nums">
                ({allRecentProducts.length})
              </span>
            )}
          </div>

          {allRecentProducts.length > RECENT_PREVIEW_COUNT && (
            <button
              type="button"
              onClick={() => setShowAllRecent((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-bold text-[#F85606] hover:text-[#EA580C] whitespace-nowrap shrink-0 cursor-pointer"
            >
              {showAllRecent ? (
                <>
                  Show Less
                  <ChevronUp className="h-3.5 w-3.5" />
                </>
              ) : (
                <>
                  View All ({allRecentProducts.length})
                  <ChevronDown className="h-3.5 w-3.5" />
                </>
              )}
            </button>
          )}
        </div>

        {displayedRecentProducts.length > 0 ? (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5 sm:gap-5">
            {displayedRecentProducts.map((product) => (
              <ProductCard
                key={`recent-${product.id}`}
                product={product}
                isWishlisted={wishlist.includes(product.id)}
                onOpen={(id) => navigate('product', { productId: id })}
                onToggleWishlist={toggleWishlist}
                onQuickAdd={(p) => addToCart(p)}
              />
            ))}
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-dashed border-slate-300 bg-white px-4 py-3.5">
            <p className="text-xs text-slate-500">
              Products you open will appear here automatically so you can quickly find them again.
            </p>
            <button
              type="button"
              onClick={scrollToProducts}
              className="self-start sm:self-auto text-xs font-bold text-[#F85606] hover:text-[#EA580C] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Browse Products
            </button>
          </div>
        )}
      </section>

      {/* Admin-editable Amazon-safe Sponsored / Featured Store Promo Banner (zero external ad SDK) */}
      {settings.promoBannerEnabled && settings.promoBannerTitle?.trim() && (
        <NativePromoBanner
          enabled
          eyebrow="Featured Offer"
          title={settings.promoBannerTitle.trim()}
          subtitle={settings.promoBannerSubtitle?.trim() || 'Shop limited-time Kajufa deals with Cash on Delivery across Pakistan.'}
          ctaLabel={settings.promoBannerCtaLabel?.trim() || 'Shop Offer'}
          onAction={() =>
            navigate('categories', {
              categorySlug: settings.promoBannerCategorySlug || 'all',
              query: '',
            })
          }
        />
      )}

      {/* 4. Continuous Vertical Products Feed (Auto-Load + Load More, No Pagination) */}
      <section ref={productsSectionRef} id="home-products" className="space-y-4 scroll-mt-24">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg sm:text-xl font-extrabold text-[#0F172A] tracking-tight">
              All Products
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              Showing {feedProducts.length} of {products.length} items · Cash on Delivery across Pakistan
            </p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={shuffleProducts}
              title="Refresh product order"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-white text-xs font-semibold text-slate-700 hover:border-[#F85606] hover:text-[#F85606] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Shuffle className="h-3.5 w-3.5" />
              Shuffle
            </button>
            <button
              type="button"
              onClick={() => navigate('search', { query: '', categorySlug: 'all' })}
              className="text-xs font-bold text-[#0F172A] hover:text-[#F85606] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Filter &amp; Sort
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-5">
          {feedProducts.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              isWishlisted={wishlist.includes(product.id)}
              onOpen={(id) => navigate('product', { productId: id })}
              onToggleWishlist={toggleWishlist}
              onQuickAdd={(p) => addToCart(p)}
            />
          ))}
        </div>

        {/* Auto-load sentinel + manual Load More fallback */}
        <div ref={loadMoreRef} className="pt-4 flex flex-col items-center justify-center gap-3">
          {hasMore ? (
            <button
              type="button"
              onClick={() => setVisibleCount((c) => Math.min(products.length, c + FEED_BATCH_SIZE))}
              className="inline-flex items-center gap-2 px-7 py-3 rounded-xl border border-[#0F172A] bg-white text-[#0F172A] hover:bg-[#0F172A] hover:text-white text-sm font-bold transition-colors cursor-pointer"
            >
              {autoLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading more products...
                </>
              ) : (
                `Load More Products (${products.length - visibleCount} remaining)`
              )}
            </button>
          ) : (
            <p className="text-xs font-medium text-slate-500 py-2 tabular-nums">
              You have viewed all {products.length} Kajufa products.
            </p>
          )}
        </div>
      </section>

      {/* Trust Bar */}
      <TrustBar />

      {/* Guarantee Note */}
      <div className="flex items-center justify-center gap-2 text-xs text-slate-500 pt-1">
        <ShieldCheck className="h-4 w-4 text-[#16A34A] shrink-0" />
        <span>Every Kajufa order is manually stock-checked before dispatch to prevent cancelled shipments.</span>
      </div>
    </main>
  );
};
