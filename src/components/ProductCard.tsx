import React from 'react';
import { Gift, Heart, ShoppingCart, Sparkles, Star, Truck } from 'lucide-react';
import { FLAT_DELIVERY_CHARGE_PKR, formatPkr } from '../lib/commerce';
import { isWearableForTryOn } from '../lib/wearable';
import type { CatalogProduct } from '../types/kajufa';
import { ProductImage } from './BrandUI';
import { useSocialCard } from './SocialCardStudioModal';
import { useTryOn } from './WearOnYouModal';

export const ProductCard: React.FC<{
  product: CatalogProduct;
  isWishlisted: boolean;
  onOpen: (productId: string) => void;
  onToggleWishlist: (productId: string) => void;
  onQuickAdd: (product: CatalogProduct) => void;
}> = ({ product, isWishlisted, onOpen, onToggleWishlist, onQuickAdd }) => {
  const { openTryOn } = useTryOn();
  const { openAskFriendCard } = useSocialCard();
  const inStock = product.stockQty > 0;
  const hasDiscount = product.productDiscountPercent > 0 && product.compareAtPricePkr > product.finalUnitPricePkr;
  const canTryOn = isWearableForTryOn(product);

  return (
    <article className="group flex flex-col bg-white rounded-xl border border-[#E2E8F0] overflow-hidden transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
      <div className="relative">
        <button
          type="button"
          onClick={() => onOpen(product.id)}
          className="block w-full text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F85606]"
          aria-label={`View ${product.title}`}
        >
          <ProductImage src={product.images[0]} alt={product.title} aspectClass="aspect-[4/3]" />
        </button>

        {hasDiscount && (
          <span className="absolute top-2.5 left-2.5 rounded-md bg-[#F85606] px-2 py-0.5 text-[11px] font-bold text-white tabular-nums">
            -{Math.round(product.productDiscountPercent)}%
          </span>
        )}

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleWishlist(product.id);
          }}
          aria-label={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
          className={`absolute top-2.5 right-2.5 h-8 w-8 rounded-full flex items-center justify-center backdrop-blur-sm transition-colors cursor-pointer ${
            isWishlisted ? 'bg-rose-50 text-[#DC2626]' : 'bg-white/90 text-slate-500 hover:text-[#DC2626]'
          }`}
        >
          <Heart className={`h-4 w-4 ${isWishlisted ? 'fill-current' : ''}`} />
        </button>
      </div>

      <div className="flex flex-col flex-1 p-3.5">
        <div className="text-[11px] font-medium text-slate-500 truncate">{product.categoryName}</div>

        <button
          type="button"
          onClick={() => onOpen(product.id)}
          className="mt-1 text-left text-sm font-semibold text-[#0F172A] leading-snug line-clamp-2 min-h-[2.5rem] hover:text-[#F85606] transition-colors cursor-pointer"
        >
          {product.title}
        </button>

        <div className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-500">
          {product.reviewCount > 0 ? (
            <>
              <Star className="h-3.5 w-3.5 text-amber-500 fill-amber-500 shrink-0" />
              <span className="font-semibold text-slate-700 tabular-nums">{product.ratingAvg.toFixed(1)}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{product.reviewCount} reviews</span>
            </>
          ) : (
            <span className="font-semibold text-[#16A34A]">New Arrival</span>
          )}
        </div>

        <div className="mt-auto pt-2.5 flex items-end justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-baseline gap-1.5 flex-wrap">
              <div className="text-base font-extrabold text-[#F85606] tabular-nums leading-tight">
                {formatPkr(product.finalUnitPricePkr)}
              </div>
              {hasDiscount && (
                <span className="text-[11px] text-slate-400 line-through tabular-nums">
                  {formatPkr(product.compareAtPricePkr)}
                </span>
              )}
            </div>
            <div className="mt-0.5 flex items-center gap-1 text-[11px] font-medium tabular-nums">
              {!inStock ? (
                <span className="text-[#DC2626] font-semibold">Out of stock</span>
              ) : (
                <span className="inline-flex items-center gap-1 text-slate-600">
                  <Truck className="h-3 w-3 text-slate-400 shrink-0" />
                  Delivery: {formatPkr(FLAT_DELIVERY_CHARGE_PKR)}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={!inStock}
            onClick={(e) => {
              e.stopPropagation();
              onQuickAdd(product);
            }}
            aria-label={`Add ${product.title} to cart`}
            className="h-9 w-9 shrink-0 rounded-lg bg-[#0F172A] text-white flex items-center justify-center hover:bg-[#F85606] disabled:bg-slate-200 disabled:text-slate-400 transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            <ShoppingCart className="h-4 w-4" />
          </button>
        </div>

        <div className={`mt-2.5 grid gap-1.5 ${canTryOn ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {canTryOn && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openTryOn(product);
              }}
              className="h-8 rounded-lg border border-orange-200 bg-orange-50/70 hover:bg-orange-100 text-[#F85606] text-[11px] font-bold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer truncate px-1.5"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Wear on You</span>
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openAskFriendCard(product);
            }}
            className="h-8 rounded-lg border border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-rose-600 text-[11px] font-bold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer truncate px-1.5"
          >
            <Gift className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Ask a Friend</span>
          </button>
        </div>
      </div>
    </article>
  );
};
