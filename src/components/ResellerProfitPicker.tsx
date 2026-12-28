import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Copy,
  MessageCircle,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { formatPkr } from '../lib/commerce';
import { calculateResellerQuote } from '../lib/wallet';
import type { CatalogProduct } from '../types/kajufa';

interface ResellerProfitPickerProps {
  product: CatalogProduct;
  unitBasePricePkr: number;
  variantName?: string;
  qty: number;
  supportPhone?: string;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export const ResellerProfitPicker: React.FC<ResellerProfitPickerProps> = ({
  product,
  unitBasePricePkr,
  variantName,
  qty,
  onToast,
}) => {
  const [open, setOpen] = useState(false);
  const [profitInput, setProfitInput] = useState(() =>
    String(Math.min(200, Math.floor(unitBasePricePkr * qty * 0.3)))
  );

  const rawProfit = Number(profitInput);
  const quote = useMemo(
    () =>
      calculateResellerQuote({
        basePricePkr: unitBasePricePkr,
        customProfitPkr: Number.isFinite(rawProfit) ? rawProfit : 0,
        freeDelivery: false,
        qty,
      }),
    [qty, rawProfit, unitBasePricePkr]
  );

  // Strictly NO Markaz SKU, NO supplier code, NO customer PII in reseller share message
  const shareText = useMemo(() => {
    const lines = [
      `*${product.title}*`,
      variantName ? `Option: ${variantName}` : '',
      `Qty: ${qty}`,
      `Price: ${formatPkr(quote.customerItemsTotalPkr)}`,
      quote.deliveryFeePkr > 0
        ? `Delivery: ${formatPkr(quote.deliveryFeePkr)} (Nationwide COD)`
        : 'Delivery: Free (Nationwide COD)',
      `*Total Payable: ${formatPkr(quote.customerGrandTotalPkr)}*`,
      'Cash on Delivery available across Pakistan. Reply to confirm your order!',
    ];
    return lines.filter(Boolean).join('\n');
  }, [product.title, qty, quote.customerGrandTotalPkr, quote.customerItemsTotalPkr, quote.deliveryFeePkr, variantName]);

  const handleCopyShare = async () => {
    if (!quote.valid) {
      onToast(`Enter a valid profit between Rs. 0 and ${formatPkr(quote.maxProfitPkr)}.`, 'error');
      return;
    }
    try {
      await navigator.clipboard.writeText(shareText);
      onToast('Reseller offer copied (zero supplier info or PII included)!', 'success');
    } catch {
      onToast('Could not copy offer text.', 'error');
    }
  };

  return (
    <div className="mt-4 rounded-xl border border-[#E2E8F0] bg-[#F5F6F8] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-100 transition-colors cursor-pointer"
      >
        <span className="inline-flex items-center gap-2 text-xs font-extrabold text-[#0F172A]">
          <TrendingUp className="h-4 w-4 text-[#F85606] shrink-0" />
          Reseller Mode: Set Your Profit
        </span>
        {open ? (
          <ChevronUp className="h-4 w-4 text-slate-500 shrink-0" />
        ) : (
          <ChevronDown className="h-4 w-4 text-slate-500 shrink-0" />
        )}
      </button>

      {open && (
        <div className="px-4 pb-4 pt-2 border-t border-[#E2E8F0] bg-white space-y-3">
          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label
                htmlFor="reseller-profit-input"
                className="text-xs font-bold text-[#0F172A]"
              >
                Your Profit (PKR)
              </label>
              <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                Max cap: {formatPkr(quote.maxProfitPkr)}
              </span>
            </div>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                Rs.
              </span>
              <input
                id="reseller-profit-input"
                type="number"
                min={0}
                max={quote.maxProfitPkr}
                step={10}
                value={profitInput}
                onChange={(e) => setProfitInput(e.target.value)}
                className={`w-full h-10 pl-10 pr-3 rounded-lg border text-sm font-bold tabular-nums focus:outline-none ${
                  quote.exceedsCap || quote.isNegative
                    ? 'border-[#DC2626] bg-rose-50 text-[#DC2626]'
                    : 'border-[#E2E8F0] bg-[#F5F6F8] focus:bg-white focus:border-[#F85606]'
                }`}
              />
            </div>

            <div className="mt-2 flex flex-wrap gap-1.5">
              {[50, 100, 150, 250].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={preset > quote.maxProfitPkr}
                  onClick={() => setProfitInput(String(preset))}
                  className="px-2.5 py-1 rounded-md border border-[#E2E8F0] bg-slate-50 hover:border-[#F85606] hover:text-[#F85606] disabled:opacity-40 text-[11px] font-bold text-[#0F172A] tabular-nums cursor-pointer"
                >
                  +Rs. {preset}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setProfitInput(String(quote.maxProfitPkr))}
                className="px-2.5 py-1 rounded-md border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-bold text-[#16A34A] tabular-nums cursor-pointer"
              >
                Max 30% ({formatPkr(quote.maxProfitPkr)})
              </button>
            </div>
          </div>

          {(quote.exceedsCap || quote.isNegative) && (
            <div className="flex items-start gap-2 rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-[11px] font-semibold text-[#DC2626]">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span>
                {quote.isNegative
                  ? 'Profit cannot be negative.'
                  : `Maximum allowed profit is ${formatPkr(quote.maxProfitPkr)} (30% of Kajufa base cost).`}
              </span>
            </div>
          )}

          {/* Live Breakdown */}
          <div className="rounded-lg bg-[#F5F6F8] border border-[#E2E8F0] p-3 space-y-1.5 text-xs tabular-nums">
            <div className="flex justify-between text-slate-600">
              <span>Kajufa Base ({qty}x)</span>
              <span className="font-semibold text-[#0F172A]">{formatPkr(quote.totalBase)}</span>
            </div>
            <div className="flex justify-between text-[#16A34A]">
              <span>Your Profit ({quote.marginPercent}% margin)</span>
              <span className="font-bold">+ {formatPkr(quote.appliedProfitPkr)}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Delivery Charges</span>
              <span className="font-semibold text-[#0F172A]">
                {quote.deliveryFeePkr > 0 ? formatPkr(quote.deliveryFeePkr) : 'Free'}
              </span>
            </div>
            <div className="flex justify-between pt-1.5 border-t border-slate-200 text-sm font-extrabold">
              <span className="text-[#0F172A]">Customer Price</span>
              <span className="text-[#F85606]">{formatPkr(quote.customerGrandTotalPkr)}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void handleCopyShare()}
              className="h-9 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 text-[#0F172A] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              Copy Offer
            </button>
            <a
              href={
                quote.valid
                  ? `https://wa.me/?text=${encodeURIComponent(shareText)}`
                  : undefined
              }
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                if (!quote.valid) {
                  e.preventDefault();
                  onToast('Adjust profit within the allowed cap first.', 'error');
                }
              }}
              className="h-9 rounded-lg bg-[#16A34A] hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              Share WhatsApp
            </a>
          </div>

          <div className="flex items-start gap-1.5 text-[10px] text-slate-500">
            <ShieldCheck className="h-3.5 w-3.5 text-[#16A34A] shrink-0 mt-0.5" />
            <span>
              Share text hides all supplier codes & customer PII. Profit releases to your Kajufa Wallet after delivery.
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
