import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Search, Shuffle, SlidersHorizontal, X } from 'lucide-react';
import { NativePromoBanner } from '../components/BrandUI';
import { ProductCard } from '../components/ProductCard';
import { useStore } from '../context/StoreContext';

type SortKey = 'featured' | 'price_asc' | 'price_desc' | 'rating' | 'discount';
const BATCH_SIZE = 16;

export const CatalogPage: React.FC = () => {
  const {
    categories,
    products,
    settings,
    activeCategorySlug,
    setActiveCategorySlug,
    searchQuery,
    setSearchQuery,
    wishlist,
    navigate,
    toggleWishlist,
    addToCart,
    shuffleProducts,
  } = useStore();

  const [sortBy, setSortBy] = useState<SortKey>('featured');
  const [codOnly, setCodOnly] = useState(false);
  const [visibleCount, setVisibleCount] = useState(BATCH_SIZE);
  const [autoLoading, setAutoLoading] = useState(false);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = products.filter((p) => {
      if (activeCategorySlug !== 'all' && p.categorySlug !== activeCategorySlug) return false;
      if (codOnly && !p.codAvailable) return false;
      if (q) {
        const hay = `${p.title} ${p.categoryName} ${p.subCategory} ${p.shortDescription}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });

    const sorted = [...list];
    if (sortBy === 'price_asc') sorted.sort((a, b) => a.finalUnitPricePkr - b.finalUnitPricePkr);
    else if (sortBy === 'price_desc') sorted.sort((a, b) => b.finalUnitPricePkr - a.finalUnitPricePkr);
    else if (sortBy === 'rating') sorted.sort((a, b) => b.ratingAvg - a.ratingAvg);
    else if (sortBy === 'discount') sorted.sort((a, b) => b.productDiscountPercent - a.productDiscountPercent);
    return sorted;
  }, [activeCategorySlug, codOnly, products, searchQuery, sortBy]);

  // Reset visible batch whenever filters or sort change
  useEffect(() => {
    setVisibleCount(BATCH_SIZE);
  }, [activeCategorySlug, codOnly, searchQuery, sortBy]);

  const visibleItems = filtered.slice(0, visibleCount);
  const hasMore = visibleCount < filtered.length;

  useEffect(() => {
    if (!hasMore) return undefined;
    const sentinel = loadMoreRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') return undefined;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setAutoLoading(true);
          window.setTimeout(() => {
            setVisibleCount((prev) => Math.min(filtered.length, prev + BATCH_SIZE));
            setAutoLoading(false);
          }, 160);
        }
      },
      { rootMargin: '400px 0px' }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [filtered.length, hasMore]);

  const activeCategoryName =
    activeCategorySlug === 'all'
      ? 'All Categories'
      : categories.find((c) => c.slug === activeCategorySlug)?.name ?? 'Catalog';

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 pb-12">
      {/* Header & Search */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-4 border-b border-[#E2E8F0]">
        <div>
          <h1 className="text-2xl font-extrabold text-[#0F172A]">{activeCategoryName}</h1>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            Showing {visibleItems.length} of {filtered.length} products
            {searchQuery.trim() ? ` for "${searchQuery.trim()}"` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 sm:w-64">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by title or category..."
              className="w-full h-10 pl-9 pr-8 rounded-lg border border-[#E2E8F0] bg-white text-sm focus:outline-none focus:border-[#F85606]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="inline-flex items-center gap-1.5 h-10 px-3 rounded-lg border border-[#E2E8F0] bg-white">
            <SlidersHorizontal className="h-3.5 w-3.5 text-slate-500" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              aria-label="Sort products"
              className="text-xs font-semibold text-[#0F172A] bg-transparent focus:outline-none cursor-pointer"
            >
              <option value="featured">Featured</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
              <option value="rating">Top Rated</option>
              <option value="discount">Biggest Discount</option>
            </select>
          </div>

          {sortBy === 'featured' && (
            <button
              type="button"
              onClick={shuffleProducts}
              title="Refresh product order"
              aria-label="Shuffle product order"
              className="inline-flex items-center gap-1.5 h-10 px-3 rounded-lg border border-[#E2E8F0] bg-white text-xs font-semibold text-slate-700 hover:border-[#F85606] hover:text-[#F85606] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Shuffle className="h-3.5 w-3.5" />
              Shuffle
            </button>
          )}
        </div>
      </div>

      {/* Category Filter Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-4">
        <button
          type="button"
          onClick={() => setActiveCategorySlug('all')}
          className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            activeCategorySlug === 'all'
              ? 'bg-[#F85606] text-white'
              : 'bg-white border border-[#E2E8F0] text-[#0F172A] hover:bg-slate-50'
          }`}
        >
          All ({products.length})
        </button>
        {categories.map((cat) => {
          const count = products.filter((p) => p.categorySlug === cat.slug).length;
          const active = activeCategorySlug === cat.slug;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCategorySlug(cat.slug)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                active
                  ? 'bg-[#F85606] text-white'
                  : 'bg-white border border-[#E2E8F0] text-[#0F172A] hover:bg-slate-50'
              }`}
            >
              {cat.name} ({count})
            </button>
          );
        })}

        <label className="ml-auto inline-flex items-center gap-2 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0 pl-2 cursor-pointer">
          <input
            type="checkbox"
            checked={codOnly}
            onChange={(e) => setCodOnly(e.target.checked)}
            className="accent-[#F85606]"
          />
          COD Available
        </label>
      </div>

      {/* Subtle top banner below filters (policy safe) */}
      <NativePromoBanner
        enabled={settings.showNativeAdPlaceholders}
        eyebrow="Cash on Delivery Across Pakistan"
        title="Bundle & Save with Combined Shipping"
        subtitle="Add multiple accessories to your cart and pay one low combined delivery rate in PKR."
      />

      {/* Results Grid */}
      {visibleItems.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-12 text-center mt-4">
          <h2 className="text-base font-bold text-[#0F172A]">No matching products found</h2>
          <p className="text-sm text-slate-500 mt-1">
            Try clearing your search term or selecting another category.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setActiveCategorySlug('all');
              setCodOnly(false);
            }}
            className="mt-4 px-5 py-2 rounded-lg bg-[#0F172A] text-white text-xs font-bold hover:bg-slate-800 cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-5 mt-2">
            {visibleItems.map((product) => (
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

          {/* Vertical Auto-Load Sentinel + Load More Button */}
          <div ref={loadMoreRef} className="mt-8 flex flex-col items-center justify-center">
            {hasMore ? (
              <button
                type="button"
                onClick={() => setVisibleCount((c) => Math.min(filtered.length, c + BATCH_SIZE))}
                className="inline-flex items-center gap-2 px-7 py-3 rounded-xl border border-[#0F172A] bg-white text-[#0F172A] hover:bg-[#0F172A] hover:text-white text-sm font-bold transition-colors cursor-pointer"
              >
                {autoLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading more products...
                  </>
                ) : (
                  `Load More Products (${filtered.length - visibleCount} remaining)`
                )}
              </button>
            ) : (
              <p className="text-xs font-medium text-slate-500 py-2 tabular-nums">
                You have viewed all {filtered.length} matching products.
              </p>
            )}
          </div>
        </>
      )}
    </main>
  );
};
