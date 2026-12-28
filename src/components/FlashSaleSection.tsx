import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Zap } from 'lucide-react';
import { ProductCard } from './ProductCard';
import { useStore } from '../context/StoreContext';

function formatCountdownParts(remainingMs: number) {
  const totalSec = Math.max(0, Math.floor(remainingMs / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  return {
    days,
    hh: String(hours).padStart(2, '0'),
    mm: String(minutes).padStart(2, '0'),
    ss: String(seconds).padStart(2, '0'),
  };
}

export const FlashSaleSection: React.FC = () => {
  const { settings, products, wishlist, navigate, toggleWishlist, addToCart } = useStore();
  const [nowMs, setNowMs] = useState(() => Date.now());

  const endMs = useMemo(() => {
    if (!settings.flashSaleEndsAt) return 0;
    const parsed = Date.parse(settings.flashSaleEndsAt);
    return Number.isFinite(parsed) ? parsed : 0;
  }, [settings.flashSaleEndsAt]);

  useEffect(() => {
    if (!settings.flashSaleEnabled || endMs <= Date.now()) return undefined;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [endMs, settings.flashSaleEnabled]);

  const saleProducts = useMemo(() => {
    const selectedIds = Array.isArray(settings.flashSaleProductIds)
      ? settings.flashSaleProductIds
      : [];
    if (selectedIds.length > 0) {
      return selectedIds
        .map((id) => products.find((p) => p.id === id))
        .filter((x): x is NonNullable<typeof x> => Boolean(x))
        .slice(0, 8);
    }
    return [...products]
      .filter((p) => p.productDiscountPercent > 0)
      .sort((a, b) => b.productDiscountPercent - a.productDiscountPercent)
      .slice(0, 8);
  }, [products, settings.flashSaleProductIds]);

  const remainingMs = endMs - nowMs;
  if (!settings.flashSaleEnabled || endMs <= 0 || remainingMs <= 0 || saleProducts.length === 0) {
    return null;
  }

  const time = formatCountdownParts(remainingMs);
  const title = settings.flashSaleTitle?.trim() || 'Flash Sale';

  return (
    <section
      id="flash-sale"
      aria-label={title}
      className="scroll-mt-24 rounded-2xl border border-orange-200/80 bg-white overflow-hidden shadow-sm"
    >
      {/* Flagship Daraz-style Flash Sale Header */}
      <div className="bg-gradient-to-r from-[#0F172A] via-[#1E293B] to-[#C2410C] px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-1.5 text-white">
            <span className="h-7 w-7 rounded-lg bg-[#F85606] flex items-center justify-center shadow-sm">
              <Zap className="h-4 w-4 fill-amber-200 text-amber-100" />
            </span>
            <h2 className="text-base sm:text-lg font-extrabold tracking-tight">{title}</h2>
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-[11px] font-semibold text-orange-100 hidden sm:inline">
              Ends in
            </span>
            {time.days > 0 && (
              <span className="px-2 py-1 rounded-md bg-white text-[#0F172A] font-mono font-extrabold tabular-nums text-[11px]">
                {time.days}d
              </span>
            )}
            <span className="min-w-[28px] text-center px-1.5 py-1 rounded-md bg-[#F85606] text-white font-mono font-extrabold tabular-nums text-[11px]">
              {time.hh}
            </span>
            <span className="font-bold text-white/80">:</span>
            <span className="min-w-[28px] text-center px-1.5 py-1 rounded-md bg-[#F85606] text-white font-mono font-extrabold tabular-nums text-[11px]">
              {time.mm}
            </span>
            <span className="font-bold text-white/80">:</span>
            <span className="min-w-[28px] text-center px-1.5 py-1 rounded-md bg-[#F85606] text-white font-mono font-extrabold tabular-nums text-[11px]">
              {time.ss}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => navigate('search', { query: '', categorySlug: 'all' })}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Shop More
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Horizontal Scroll on Mobile / Crisp 4-Col Grid on Desktop */}
      <div className="p-3.5 sm:p-4">
        <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1 snap-x snap-mandatory lg:grid lg:grid-cols-4 lg:overflow-visible lg:gap-4">
          {saleProducts.map((product) => (
            <div key={`flash-${product.id}`} className="snap-start shrink-0 w-[180px] sm:w-[220px] lg:w-auto">
              <ProductCard
                product={product}
                isWishlisted={wishlist.includes(product.id)}
                onOpen={(id) => navigate('product', { productId: id })}
                onToggleWishlist={toggleWishlist}
                onQuickAdd={(p) => addToCart(p)}
              />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
