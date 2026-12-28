import { FLAT_DELIVERY_CHARGE_PKR, isValidPakistanPhone, normalizePakistanPhone } from './commerce';
import type { PayoutMethod, WalletTxType, WithdrawalStatus } from '../types/kajufa';

export const MIN_WITHDRAWAL_PKR = 100;
export const MAX_WITHDRAWAL_PKR = 500000;
export const MAX_PROFIT_MARGIN_RATIO = 0.3; // Server-side cap: profit <= 30% of Kajufa base price

export const PAYOUT_METHOD_META: Record<PayoutMethod, { label: string; placeholder: string; hint: string }> = {
  easypaisa: {
    label: 'EasyPaisa',
    placeholder: '0300-1234567',
    hint: 'Registered EasyPaisa mobile number (03XXXXXXXXX)',
  },
  jazzcash: {
    label: 'JazzCash',
    placeholder: '0301-1234567',
    hint: 'Registered JazzCash mobile number (03XXXXXXXXX)',
  },
  bank: {
    label: 'Bank Transfer / IBAN',
    placeholder: 'PK00MEZN0000000000000000',
    hint: 'Pakistani IBAN (24 chars starting with PK) or 10–20 digit account #',
  },
};

export const WALLET_TX_META: Record<WalletTxType, { label: string; toneClass: string; sign: '+' | '-' | '•' }> = {
  reseller_profit_pending: {
    label: 'Pending Profit',
    toneClass: 'bg-amber-50 text-amber-800 border-amber-200',
    sign: '+',
  },
  reseller_profit_released: {
    label: 'Profit Released',
    toneClass: 'bg-emerald-50 text-[#16A34A] border-emerald-200',
    sign: '+',
  },
  reseller_profit_cancelled: {
    label: 'Profit Cancelled',
    toneClass: 'bg-slate-100 text-slate-600 border-slate-200',
    sign: '-',
  },
  withdrawal_locked: {
    label: 'Withdrawal Locked',
    toneClass: 'bg-sky-50 text-sky-700 border-sky-200',
    sign: '-',
  },
  withdrawal_paid: {
    label: 'Withdrawal Paid',
    toneClass: 'bg-emerald-50 text-[#16A34A] border-emerald-200',
    sign: '•',
  },
  withdrawal_refunded: {
    label: 'Withdrawal Refunded',
    toneClass: 'bg-orange-50 text-[#F85606] border-orange-200',
    sign: '+',
  },
  return_fine: {
    label: 'Return Fine Deducted',
    toneClass: 'bg-rose-50 text-[#DC2626] border-rose-200',
    sign: '-',
  },
  admin_adjustment: {
    label: 'Admin Adjustment',
    toneClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    sign: '•',
  },
};

export const WITHDRAWAL_STATUS_META: Record<WithdrawalStatus, { label: string; className: string }> = {
  pending: { label: 'Pending Review', className: 'bg-amber-50 text-amber-700 border-amber-200' },
  processing: { label: 'Processing', className: 'bg-sky-50 text-sky-700 border-sky-200' },
  paid: { label: 'Paid', className: 'bg-emerald-50 text-[#16A34A] border-emerald-200' },
  rejected: { label: 'Rejected & Refunded', className: 'bg-rose-50 text-[#DC2626] border-rose-200' },
};

export function isValidPayoutAccount(method: PayoutMethod, rawAccount: string): boolean {
  const cleaned = normalizePakistanPhone(rawAccount).toUpperCase();
  if (method === 'easypaisa' || method === 'jazzcash') {
    return isValidPakistanPhone(cleaned);
  }
  return /^PK\d{2}[A-Z]{4}[0-9A-Z]{16}$/.test(cleaned) || /^\d{10,20}$/.test(cleaned);
}

export function calculateResellerQuote(input: {
  basePricePkr: number;
  customProfitPkr: number;
  freeDelivery?: boolean;
  qty?: number;
}) {
  const qty = Math.max(1, Math.min(50, Math.floor(input.qty ?? 1)));
  const unitBase = Math.max(0, Math.round(input.basePricePkr));
  const totalBase = unitBase * qty;
  const maxProfitPkr = Math.floor(totalBase * MAX_PROFIT_MARGIN_RATIO);
  const rawProfit = Math.round(Number.isFinite(input.customProfitPkr) ? input.customProfitPkr : 0);
  const exceedsCap = rawProfit > maxProfitPkr;
  const isNegative = rawProfit < 0;
  const appliedProfitPkr = Math.max(0, Math.min(maxProfitPkr, rawProfit));
  const deliveryFeePkr = FLAT_DELIVERY_CHARGE_PKR;
  const customerItemsTotalPkr = totalBase + appliedProfitPkr;
  const customerGrandTotalPkr = customerItemsTotalPkr + deliveryFeePkr;
  const marginPercent = totalBase > 0 ? Math.round((appliedProfitPkr / totalBase) * 1000) / 10 : 0;

  return {
    qty,
    unitBase,
    totalBase,
    maxProfitPkr,
    rawProfit,
    appliedProfitPkr,
    deliveryFeePkr,
    customerItemsTotalPkr,
    customerGrandTotalPkr,
    marginPercent,
    exceedsCap,
    isNegative,
    valid: !exceedsCap && !isNegative,
  };
}

export function createIdempotencyKey(prefix: string): string {
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'tx';
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${safePrefix}_${rand}`;
}

/** Deterministic unique registry key per EasyPaisa/JazzCash number (normalized, no raw spaces/dashes). */
export function buildWalletRegistryKey(method: 'easypaisa' | 'jazzcash', rawNumber: string): string {
  const normalized = normalizePakistanPhone(rawNumber).replace(/\D/g, '');
  const local = normalized.startsWith('92') ? `0${normalized.slice(2)}` : normalized;
  return `${method}_${local}`;
}

/** Human-friendly unique wallet code derived from the normalized mobile number & user ID. */
export function buildWalletCode(uid: string, rawNumber: string): string {
  const normalized = normalizePakistanPhone(rawNumber).replace(/\D/g, '');
  const tail = normalized.slice(-4) || '0000';
  const uidTag = (uid || 'USR').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 4).padEnd(4, 'X');
  return `KJF-W-${tail}-${uidTag}`;
}

/** Strict alphabetic check for Full Name as on CNIC / Account Holder Name (at least 2 words). */
export function isValidPersonName(raw: string): boolean {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (trimmed.length < 4 || trimmed.length > 80) return false;
  if (!/^[A-Za-z][A-Za-z\s.'-]+[A-Za-z]$/.test(trimmed)) return false;
  const words = trimmed.split(' ').filter((w) => w.length >= 2);
  return words.length >= 2;
}

