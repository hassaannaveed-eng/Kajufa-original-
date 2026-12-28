import React, { useState } from 'react';
import { ArrowRight, Check, CheckCircle2, Copy, Plus, Ticket } from 'lucide-react';
import { formatPkr } from '../lib/commerce';
import { useStore } from '../context/StoreContext';
import type { CouponRecord } from '../types/kajufa';

export interface VoucherTheme {
  stubClass: string;
  accentText: string;
  badgeText: string;
  titleText: string;
  tagline: string;
}

export function getVoucherTheme(coupon: CouponRecord, index = 0): VoucherTheme {
  const code = coupon.code.toUpperCase();
  if (code === 'WELCOME250') {
    return {
      stubClass: 'bg-gradient-to-br from-[#F85606] via-[#EA580C] to-[#C2410C]',
      accentText: 'text-[#F85606]',
      badgeText: 'FIRST ORDER',
      titleText: 'Flat Cash Off',
      tagline: coupon.firstOrderOnly ? 'New Kajufa shoppers' : 'Special offer',
    };
  }
  if (code === 'KAJUFA10') {
    return {
      stubClass: 'bg-gradient-to-br from-[#0F172A] via-[#1E3A5F] to-[#0B2239]',
      accentText: 'text-[#0F172A]',
      badgeText: 'SITEWIDE',
      titleText: 'Storewide Savings',
      tagline: coupon.maxDiscountPkr ? `Up to ${formatPkr(coupon.maxDiscountPkr)} off` : 'All categories',
    };
  }
  if (code === 'POWER15') {
    return {
      stubClass: 'bg-gradient-to-br from-[#0F766E] via-[#0D9488] to-[#115E59]',
      accentText: 'text-[#0F766E]',
      badgeText: 'TECH DEAL',
      titleText: coupon.eligibleCategorySlug === 'power-banks' ? 'Power Banks Offer' : 'Bonus Discount',
      tagline: coupon.maxDiscountPkr ? `Max save ${formatPkr(coupon.maxDiscountPkr)}` : 'Selected items',
    };
  }

  const palette = [
    { stubClass: 'bg-gradient-to-br from-[#F85606] via-[#EA580C] to-[#C2410C]', accentText: 'text-[#F85606]' },
    { stubClass: 'bg-gradient-to-br from-[#0F172A] via-[#1E3A5F] to-[#0B2239]', accentText: 'text-[#0F172A]' },
    { stubClass: 'bg-gradient-to-br from-[#0F766E] via-[#0D9488] to-[#115E59]', accentText: 'text-[#0F766E]' },
  ][index % 3];

  const badgeText = coupon.firstOrderOnly
    ? 'FIRST ORDER'
    : coupon.eligibleProductId
      ? 'ITEM DEAL'
      : coupon.eligibleCategorySlug
        ? 'CATEGORY DEAL'
        : 'SITEWIDE';

  const titleText =
    coupon.description?.trim() ||
    (coupon.discountType === 'percent' ? 'Storewide Savings' : 'Flat Cash Off');

  const tagline = coupon.maxDiscountPkr
    ? `Up to ${formatPkr(coupon.maxDiscountPkr)} off`
    : coupon.firstOrderOnly
      ? 'New Kajufa shoppers'
      : coupon.eligibleCategorySlug
        ? coupon.eligibleCategorySlug.replace(/-/g, ' ')
        : 'All categories';

  return {
    ...palette,
    badgeText,
    titleText,
    tagline,
  };
}

export function getDiscountHeadline(coupon: CouponRecord): { main: string; sub: string } {
  if (coupon.discountType === 'percent') {
    return { main: `${coupon.discountValue}%`, sub: 'OFF' };
  }
  return { main: `Rs.${coupon.discountValue}`, sub: 'OFF' };
}

export function isCouponExpired(coupon: CouponRecord): boolean {
  if (!coupon.isActive) return true;
  const now = new Date();
  if (now < new Date(coupon.startsAt)) return true;
  if (coupon.expiresAt && now > new Date(coupon.expiresAt)) return true;
  return false;
}

export const VoucherTicketCard: React.FC<{
  coupon: CouponRecord;
  index?: number;
  notchBgClass?: string;
  dimmed?: boolean;
  statusNote?: string;
  actionSlot: React.ReactNode;
  className?: string;
}> = ({
  coupon,
  index = 0,
  notchBgClass = 'bg-[#F5F6F8]',
  dimmed = false,
  statusNote,
  actionSlot,
  className = '',
}) => {
  const theme = getVoucherTheme(coupon, index);
  const discount = getDiscountHeadline(coupon);
  const code = coupon.code.toUpperCase();

  return (
    <article
      className={`group relative flex rounded-xl bg-white border border-[#E2E8F0] transition-all duration-200 overflow-hidden ${
        dimmed ? 'opacity-50 grayscale-[25%] shadow-none' : 'shadow-sm hover:shadow-md'
      } ${className}`}
    >
      {/* Left Daraz-style Brand Stub */}
      <div
        className={`relative w-[108px] sm:w-[116px] shrink-0 ${theme.stubClass} text-white flex flex-col items-center justify-center px-2 py-3.5 text-center select-none`}
      >
        <span className="text-[10px] font-extrabold tracking-[0.22em] text-amber-200 uppercase">
          KAJUFA
        </span>
        <div className="mt-1.5 flex items-baseline justify-center gap-0.5 leading-none tabular-nums">
          <span className="text-xl sm:text-2xl font-black tracking-tight">{discount.main}</span>
        </div>
        <span className="text-[11px] font-extrabold tracking-[0.14em] text-white/95 mt-0.5">
          {discount.sub}
        </span>
        <span className="mt-2 px-1.5 py-0.5 rounded bg-white/15 text-[9px] font-bold tracking-wider uppercase text-white/95 whitespace-nowrap">
          {theme.badgeText}
        </span>

        {/* Perforated dashed edge */}
        <span
          aria-hidden="true"
          className="absolute right-0 top-2.5 bottom-2.5 border-r border-dashed border-white/60"
        />
      </div>

      {/* Ticket punch-out notches at seam */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute left-[101px] sm:left-[109px] -top-2 h-4 w-4 rounded-full ${notchBgClass} border border-[#E2E8F0]`}
      />
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute left-[101px] sm:left-[109px] -bottom-2 h-4 w-4 rounded-full ${notchBgClass} border border-[#E2E8F0]`}
      />

      {/* Right Ticket Details & Action */}
      <div className="flex-1 min-w-0 p-3.5 pl-4 flex flex-col justify-between gap-2.5 bg-white">
        <div>
          <h3 className={`text-sm font-extrabold leading-tight truncate ${theme.accentText}`}>
            {theme.titleText}
          </h3>
          <p className="mt-1 text-[11px] font-semibold text-slate-600 leading-snug">
            Min. order {formatPkr(coupon.minSubtotalPkr)}
            <span aria-hidden="true"> · </span>
            <span className="font-normal text-slate-500">{theme.tagline}</span>
          </p>
          {statusNote && (
            <p className="mt-1 text-[10px] font-bold text-slate-500">{statusNote}</p>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-dashed border-slate-200">
          <div className="inline-flex items-center gap-1 rounded-md bg-slate-50 border border-slate-200 px-2 py-1 min-w-0">
            <span className="font-mono text-[11px] font-extrabold text-[#0F172A] tracking-wide truncate">
              {code}
            </span>
          </div>

          {actionSlot}
        </div>
      </div>
    </article>
  );
};

export const VoucherStrip: React.FC = () => {
  const { collectedCoupons, publicCoupons, collectCoupon, openAccountCoupons } = useStore();
  const [animatingOut, setAnimatingOut] = useState<string[]>([]);
  const [counterPopKey, setCounterPopKey] = useState(0);

  const orderedVouchers = [...publicCoupons]
    .filter((c) => !isCouponExpired(c))
    .sort((a, b) => {
      const order: Record<string, number> = { WELCOME250: 10, KAJUFA10: 11, POWER15: 12 };
      return (order[a.code.toUpperCase()] ?? 0) - (order[b.code.toUpperCase()] ?? 0);
    });

  // Keep ticket visible briefly while its smooth "Saved to My Coupons" glide-out plays
  const availableToCollect = orderedVouchers.filter((c) => {
    const code = c.code.toUpperCase();
    return !collectedCoupons.includes(code) || animatingOut.includes(code);
  });

  const handleCollect = async (code: string) => {
    const clean = code.toUpperCase();
    if (animatingOut.includes(clean)) return;
    setAnimatingOut((prev) => [...prev, clean]);
    const saved = await collectCoupon(clean);
    if (saved) {
      setCounterPopKey(Date.now());
      window.setTimeout(() => {
        setAnimatingOut((prev) => prev.filter((c) => c !== clean));
      }, 540);
    } else {
      setAnimatingOut((prev) => prev.filter((c) => c !== clean));
    }
  };

  if (availableToCollect.length === 0) {
    return (
      <section aria-label="Kajufa Vouchers" className="rounded-xl border border-emerald-200 bg-emerald-50/75 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs font-bold text-emerald-900">
          <span className="h-7 w-7 rounded-full bg-[#16A34A] text-white flex items-center justify-center shrink-0">
            <CheckCircle2 className="h-4 w-4" />
          </span>
          <span>All available Kajufa vouchers are saved in your profile!</span>
        </div>
        <button
          type="button"
          onClick={openAccountCoupons}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 px-3.5 py-2 text-[11px] font-bold text-white whitespace-nowrap shrink-0 transition-transform active:scale-[0.97] cursor-pointer"
        >
          View My Coupons ({collectedCoupons.length})
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </section>
    );
  }

  return (
    <section aria-label="Kajufa Vouchers" className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Ticket className="h-5 w-5 text-[#F85606] shrink-0" />
          <h2 className="text-base sm:text-lg font-extrabold text-[#0F172A] tracking-tight">
            Kajufa Vouchers & Coupons
          </h2>
        </div>

        {collectedCoupons.length > 0 ? (
          <button
            key={counterPopKey}
            type="button"
            onClick={openAccountCoupons}
            className={`inline-flex items-center gap-1 text-xs font-bold text-[#F85606] hover:text-[#EA580C] whitespace-nowrap shrink-0 cursor-pointer ${
              counterPopKey > 0 ? 'animate-kjf-pop' : ''
            }`}
          >
            My Coupons ({collectedCoupons.length})
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        ) : (
          <span className="text-[11px] font-medium text-slate-500 hidden sm:inline">
            Tap Collect to save in Profile → My Coupons
          </span>
        )}
      </div>

      {/* Horizontal Daraz-style ticket strip with smooth glide-out collection */}
      <div
        className={`flex gap-3.5 overflow-x-auto no-scrollbar pb-1.5 snap-x snap-mandatory ${
          availableToCollect.length >= 3 ? 'lg:grid lg:grid-cols-3 lg:overflow-visible' : 'lg:grid lg:grid-cols-2 lg:overflow-visible'
        }`}
      >
        {availableToCollect.map((coupon, idx) => {
          const code = coupon.code.toUpperCase();
          const isSaving = animatingOut.includes(code);

          return (
            <div
              key={coupon.id}
              className={`relative snap-start shrink-0 w-[292px] sm:w-[320px] lg:w-auto ${
                isSaving ? 'animate-kjf-ticket-collect pointer-events-none' : ''
              }`}
            >
              <VoucherTicketCard
                coupon={coupon}
                index={idx}
                className={isSaving ? 'border-[#16A34A] ring-1 ring-[#16A34A]/50' : ''}
                actionSlot={
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => void handleCollect(code)}
                    className={`h-8 px-3.5 rounded-md text-white text-[11px] font-bold inline-flex items-center gap-1 transition-all whitespace-nowrap shrink-0 cursor-pointer active:scale-[0.95] ${
                      isSaving
                        ? 'bg-[#16A34A] animate-kjf-pop'
                        : 'bg-[#F85606] hover:bg-[#EA580C]'
                    }`}
                  >
                    {isSaving ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        Saved
                      </>
                    ) : (
                      <>
                        <Plus className="h-3.5 w-3.5" />
                        Collect
                      </>
                    )}
                  </button>
                }
              />
            </div>
          );
        })}
      </div>
    </section>
  );
};

export const CopyVoucherCodeButton: React.FC<{ code: string }> = ({ code }) => {
  const { toast } = useStore();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const clean = code.toUpperCase();
    try {
      await navigator.clipboard.writeText(clean);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = clean;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        // ignore
      }
    }
    setCopied(true);
    toast(`Copied code ${clean}`, 'success');
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      className={`h-8 px-2.5 rounded-md text-[11px] font-bold inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
        copied ? 'bg-[#16A34A] text-white' : 'bg-slate-100 hover:bg-slate-200 text-[#0F172A]'
      }`}
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
};
