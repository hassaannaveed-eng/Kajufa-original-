/**
 * Kajufa Coins Rewards & Profit-Safe Redemption Engine
 * ----------------------------------------------------
 * - Welcome / first verified sign-in bonus: 20 coins (Rs. 60 value)
 * - Daily check-in streak (Pakistan Standard Time, UTC+5):
 *     Day 1:      1 coin
 *     Day 2:      1 coin
 *     Day 3 - 8:  3 coins / day
 *     Day 9 - 15: 5 coins / day
 *   (Cycle wraps cleanly back to Day 1 after Day 15, or resets on a missed day.)
 * - Coin value: 1 coin = Rs. 3
 * - Redemption safety:
 *     1. Products whose profit after coupon <= Rs. 100 earn 0 coin eligibility.
 *     2. Order-wide coin discount is capped at 15% of net subtotal (after coupon)
 *        so customers with large balances (e.g., 70 coins) never wipe out margins.
 */

export const COIN_VALUE_PKR = 3;
export const WELCOME_BONUS_COINS = 20;
export const MIN_PROFIT_FLOOR_PKR = 100;
export const MAX_ORDER_COIN_DISCOUNT_RATIO = 0.15; // Max 15% of order subtotal after coupon
export const CHECKIN_CYCLE_DAYS = 15;

export function getCheckInRewardForDay(day: number): number {
  const safeDay = Math.max(1, Math.min(CHECKIN_CYCLE_DAYS, Math.floor(day)));
  if (safeDay <= 2) return 1;
  if (safeDay <= 8) return 3;
  return 5;
}

/** Returns current YYYY-MM-DD in Pakistan Standard Time (Asia/Karachi, UTC+5). */
export function getPakistanDateKey(date: Date = new Date()): string {
  const pktMs = date.getTime() + 5 * 60 * 60 * 1000;
  return new Date(pktMs).toISOString().slice(0, 10);
}

/** Returns yesterday's YYYY-MM-DD in Pakistan Standard Time (Asia/Karachi, UTC+5). */
export function getPakistanYesterdayKey(date: Date = new Date()): string {
  return getPakistanDateKey(new Date(date.getTime() - 24 * 60 * 60 * 1000));
}

/** Milliseconds remaining until next midnight (12:00 AM) in Pakistan Standard Time (UTC+5). */
export function getMsUntilNextPakistanMidnight(now: Date = new Date()): number {
  const pktOffsetMs = 5 * 60 * 60 * 1000;
  const pktNowMs = now.getTime() + pktOffsetMs;
  const pktDate = new Date(pktNowMs);
  const nextMidnightUtcEquivalent = Date.UTC(
    pktDate.getUTCFullYear(),
    pktDate.getUTCMonth(),
    pktDate.getUTCDate() + 1,
    0,
    0,
    0,
    0
  );
  return Math.max(0, nextMidnightUtcEquivalent - pktNowMs);
}

/** Formats milliseconds into HH:MM:SS for the midnight check-in countdown. */
export function formatCountdownHms(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
}

export function getNextCheckInInfo(streakDay: number, lastCheckInDate: string, now: Date = new Date()) {
  const todayKey = getPakistanDateKey(now);
  const yesterdayKey = getPakistanYesterdayKey(now);
  const alreadyCheckedInToday = lastCheckInDate === todayKey;
  const continuedFromYesterday = lastCheckInDate === yesterdayKey && streakDay >= 1;
  const streakBroken =
    !alreadyCheckedInToday &&
    Boolean(lastCheckInDate) &&
    lastCheckInDate !== yesterdayKey &&
    streakDay > 0;

  let nextDay: number;
  if (alreadyCheckedInToday) {
    nextDay = streakDay >= CHECKIN_CYCLE_DAYS ? 1 : Math.max(1, streakDay + 1);
  } else if (continuedFromYesterday) {
    nextDay = streakDay >= CHECKIN_CYCLE_DAYS ? 1 : streakDay + 1;
  } else {
    nextDay = 1;
  }

  return {
    todayKey,
    yesterdayKey,
    alreadyCheckedInToday,
    continuedFromYesterday,
    streakBroken,
    effectiveStreakDay: alreadyCheckedInToday
      ? Math.max(1, Math.min(CHECKIN_CYCLE_DAYS, streakDay || 1))
      : continuedFromYesterday
        ? Math.min(CHECKIN_CYCLE_DAYS, streakDay)
        : 0,
    nextDay,
    nextRewardCoins: getCheckInRewardForDay(nextDay),
    activeDisplayDay: alreadyCheckedInToday
      ? Math.max(1, Math.min(CHECKIN_CYCLE_DAYS, streakDay || 1))
      : nextDay,
    msUntilMidnightPkt: getMsUntilNextPakistanMidnight(now),
  };
}

/**
 * Privacy-safe per-unit PKR coin discount cap saved on public `catalog_products`.
 * Returns 0 if expected unit profit is <= Rs. 100.
 * Caps at min(unitProfit - 100, floor(sellingUnitPrice * 0.15)) so high-margin
 * supplier costs can never be inferred from public catalog records.
 */
export function computeMaxCoinDiscountPerUnitPkr(
  finalUnitPricePkr: number,
  basePricePkr: number,
  variantPriceDeltaPkr = 0
): number {
  const selling = Math.max(0, finalUnitPricePkr + variantPriceDeltaPkr);
  const cost = Math.max(0, basePricePkr + variantPriceDeltaPkr);
  const profit = selling - cost;
  if (profit <= MIN_PROFIT_FLOOR_PKR) return 0;
  const headroomAboveFloor = Math.floor(profit - MIN_PROFIT_FLOOR_PKR);
  const orderPctCap = Math.floor(selling * MAX_ORDER_COIN_DISCOUNT_RATIO);
  return Math.max(0, Math.min(headroomAboveFloor, orderPctCap));
}

export interface CoinCartLineInput {
  productId: string;
  quantity: number;
  finalUnitPricePkr: number;
  /** Safe per-unit PKR coin discount buffer from catalog_products (0 / undefined = blocked). */
  maxCoinDiscountPerUnitPkr?: number;
}

export interface CoinQuoteResult {
  maxCoinsAllowed: number;
  maxDiscountPkr: number;
  eligibleLinesCount: number;
  blockedLinesCount: number;
  orderPriceCapPkr: number;
  profitSafeHeadroomPkr: number;
  limitedBy: 'none' | 'balance' | 'profit_floor' | 'order_cap';
  lineEligibility: Record<string, { eligible: boolean; maxDiscountPkr: number; reason?: string }>;
}

/**
 * Computes the exact maximum Kajufa Coins a customer can redeem on an order,
 * preserving >= Rs. 100 profit per product line after voucher + coins, AND
 * enforcing the 15% order-price cap so balances like 70 coins can never cause loss.
 */
export function calculateSafeCoinRedemption(input: {
  walletBalance: number;
  items: CoinCartLineInput[];
  couponDiscountPkr: number;
}): CoinQuoteResult {
  const balance = Math.max(0, Math.floor(input.walletBalance || 0));
  const subtotal = input.items.reduce((s, i) => s + Math.max(0, i.finalUnitPricePkr) * i.quantity, 0);
  const couponDiscount = Math.max(0, Math.min(subtotal, input.couponDiscountPkr || 0));
  const netAfterCoupon = Math.max(0, subtotal - couponDiscount);
  const orderPriceCapPkr = Math.floor(netAfterCoupon * MAX_ORDER_COIN_DISCOUNT_RATIO);

  const lineEligibility: Record<string, { eligible: boolean; maxDiscountPkr: number; reason?: string }> = {};
  let totalHeadroomPkr = 0;
  let eligibleLinesCount = 0;
  let blockedLinesCount = 0;

  for (const item of input.items) {
    const qty = Math.max(1, Math.floor(item.quantity));
    const lineTotal = Math.max(0, item.finalUnitPricePkr) * qty;
    const rawCapPerUnit = Math.max(0, Math.floor(item.maxCoinDiscountPerUnitPkr ?? 0));
    if (rawCapPerUnit <= 0) {
      blockedLinesCount++;
      lineEligibility[item.productId] = {
        eligible: false,
        maxDiscountPkr: 0,
        reason: 'Low-margin item (coins not applicable)',
      };
      continue;
    }

    // Allocate coupon discount proportionally across the cart to guarantee
    // stacking voucher + coins never pushes this product below Rs. 100 profit.
    const allocatedCoupon = subtotal > 0 ? (lineTotal / subtotal) * couponDiscount : 0;
    const lineSafeHeadroom = Math.max(0, Math.floor(rawCapPerUnit * qty - allocatedCoupon));

    if (lineSafeHeadroom < COIN_VALUE_PKR) {
      blockedLinesCount++;
      lineEligibility[item.productId] = {
        eligible: false,
        maxDiscountPkr: 0,
        reason:
          allocatedCoupon > 0
            ? 'Voucher already applied — coins disabled to protect Rs. 100 margin'
            : 'Insufficient margin for coins',
      };
    } else {
      eligibleLinesCount++;
      totalHeadroomPkr += lineSafeHeadroom;
      lineEligibility[item.productId] = {
        eligible: true,
        maxDiscountPkr: lineSafeHeadroom,
      };
    }
  }

  const maxCoinsByProfit = Math.floor(totalHeadroomPkr / COIN_VALUE_PKR);
  const maxCoinsByOrderCap = Math.floor(orderPriceCapPkr / COIN_VALUE_PKR);
  const maxCoinsAllowed = Math.max(0, Math.min(balance, maxCoinsByProfit, maxCoinsByOrderCap));

  let limitedBy: CoinQuoteResult['limitedBy'] = 'none';
  if (maxCoinsAllowed === 0 && maxCoinsByProfit === 0) {
    limitedBy = 'profit_floor';
  } else if (balance > maxCoinsAllowed) {
    limitedBy = maxCoinsByProfit <= maxCoinsByOrderCap ? 'profit_floor' : 'order_cap';
  } else if (balance > 0) {
    limitedBy = 'balance';
  }

  return {
    maxCoinsAllowed,
    maxDiscountPkr: maxCoinsAllowed * COIN_VALUE_PKR,
    eligibleLinesCount,
    blockedLinesCount,
    orderPriceCapPkr,
    profitSafeHeadroomPkr: totalHeadroomPkr,
    limitedBy,
    lineEligibility,
  };
}

export function buildCheckInCycleSchedule() {
  return Array.from({ length: CHECKIN_CYCLE_DAYS }, (_, idx) => {
    const day = idx + 1;
    return {
      day,
      coins: getCheckInRewardForDay(day),
      pkrValue: getCheckInRewardForDay(day) * COIN_VALUE_PKR,
    };
  });
}
