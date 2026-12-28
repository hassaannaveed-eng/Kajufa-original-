export type UserRole = 'customer' | 'admin';
export type MarginType = 'fixed' | 'percent';
export type DiscountBasis = 'base_plus_margin' | 'base_only';
export type CouponDiscountType = 'percent' | 'fixed_pkr';
export type ShippingTier = 'same_city' | 'standard' | 'remote';
export type ShippingMode = 'combined' | 'per_item';
export type PaymentMethod = 'cod' | 'bank_transfer' | 'wallet_proof';
export type OrderStatus =
  | 'pending_verification'
  | 'stock_checked'
  | 'ordered_from_supplier'
  | 'shipped'
  | 'delivered'
  | 'cancelled'
  | 'returned';

export interface StoreSettings {
  brandName: string;
  currencyCode: 'PKR';
  currencySymbol: 'Rs.';
  logoUrl: string;
  primaryColor: string;
  secondaryColor: string;
  surfaceColor: string;
  showNativeAdPlaceholders: boolean;
  freeShippingThresholdPkr: number;
  defaultShippingMode: ShippingMode;
  supportPhone: string;
  supportEmail: string;
  returnPolicySummary: string;
  // Flash Sale configuration (optional)
  flashSaleEnabled?: boolean;
  flashSaleTitle?: string;
  flashSaleEndsAt?: string;
  flashSaleProductIds?: string[];
  // Admin-editable storefront banners (100% Amazon-safe, zero ad SDK)
  announcementText?: string;
  heroBannerUrl?: string;
  promoBannerEnabled?: boolean;
  promoBannerTitle?: string;
  promoBannerSubtitle?: string;
  promoBannerCtaLabel?: string;
  promoBannerCategorySlug?: string;
  ownerEmail?: string;
  maxCatalogProducts?: number;
  appDownloadUrl?: string;
  updatedAt?: string;
}

export interface UserProfile {
  id: string;
  role: UserRole;
  fullName: string;
  email: string;
  phone: string;
  defaultCity: string;
  defaultArea?: string;
  defaultRegion: ShippingTier;
  defaultAddress: string;
  defaultLandmark: string;
  completedOrdersCount: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface CategoryRecord {
  id: string;
  slug: string;
  name: string;
  description: string;
  sortOrder: number;
  isActive: boolean;
}

export interface ProductVariant {
  id: string;
  variantName: string;
  optionName: string;
  skuSuffix: string;
  priceDeltaPkr: number;
  stockQty: number;
}

export interface CatalogProduct {
  id: string;
  sku: string;
  categorySlug: string;
  categoryName: string;
  subCategory: string;
  title: string;
  slug: string;
  shortDescription: string;
  description: string;
  specifications: Record<string, string>;
  productDiscountPercent: number;
  compareAtPricePkr: number;
  finalUnitPricePkr: number;
  weightGrams: number;
  stockQty: number;
  lowStockThreshold: number;
  codAvailable: boolean;
  deliveryWindowText: string;
  isActive: boolean;
  ratingAvg: number;
  reviewCount: number;
  images: string[];
  variants: ProductVariant[];
  videoUrl?: string;
  /** Privacy-safe per-unit PKR coin discount cap preserving >= Rs. 100 profit and <= 15% order cap. */
  maxCoinDiscountPerUnitPkr?: number;
  freeDelivery?: boolean;
  lastVerifiedAt?: string;
  updatedAt?: string;
}

export interface ProductInternalCost {
  productId: string;
  sku: string;
  supplierName: string;
  supplierSku: string;
  markazUrl: string;
  basePricePkr: number;
  marginType: MarginType;
  profitMarginValue: number;
  discountBasis: DiscountBasis;
  updatedAt?: string;
}

export interface ShippingZone {
  id: string;
  name: string;
  tier: ShippingTier;
  cities: string[];
  baseFeePkr: number;
  addonItemFeePkr: number;
  perKgFeePkr: number;
  estimatedDays: string;
  isActive: boolean;
}

export interface CouponRecord {
  id: string;
  code: string;
  description: string;
  discountType: CouponDiscountType;
  discountValue: number;
  maxDiscountPkr?: number | null;
  minSubtotalPkr: number;
  firstOrderOnly: boolean;
  eligibleCategorySlug?: string | null;
  eligibleProductId?: string | null;
  usageLimitTotal?: number | null;
  usageCountTotal: number;
  usageLimitPerUser: number;
  startsAt: string;
  expiresAt?: string | null;
  isActive: boolean;
}

export interface CartEntry {
  key: string; // `${productId}__${variantId}`
  productId: string;
  variantId: string;
  quantity: number;
}

export interface OrderRecord {
  id: string;
  orderNumber: string;
  userId: string;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  paymentProofUrl?: string;
  recipientName: string;
  phone: string;
  city: string;
  streetAddress: string;
  landmark?: string;
  couponCode?: string;
  subtotalPkr: number;
  productDiscountTotalPkr: number;
  couponDiscountPkr: number;
  coinsApplied?: number;
  coinsDiscountPkr?: number;
  shippingFeePkr: number;
  totalPayablePkr: number;
  trackingNumber?: string;
  customStatusText?: string;
  customerStatusNote?: string;
  resellerUserId?: string;
  resellerProfitPkr?: number;
  resellerProfitStatus?: ResellerProfitStatus;
  profitReleasedAt?: string;
  itemCount: number;
  createdAt?: string;
  updatedAt?: string;
}

export type CoinTxType = 'welcome_bonus' | 'daily_checkin' | 'order_redeem' | 'admin_adjust';

export interface CoinWallet {
  userId: string;
  balance: number;
  welcomeBonusClaimed: boolean;
  streakDay: number; // 0 = never checked in, 1..15 = active cycle day
  lastCheckInDate: string; // '' or 'YYYY-MM-DD' in PKT
  totalEarned: number;
  totalRedeemed: number;
  updatedAt?: string;
}

export interface CoinTransaction {
  id: string;
  userId: string;
  type: CoinTxType;
  coinsDelta: number; // positive = earned, negative = spent
  description: string;
  orderNumber?: string;
  createdAt: string;
}

export interface OrderItemRecord {
  id: string;
  productId: string;
  variantId?: string;
  skuSnapshot: string;
  titleSnapshot: string;
  variantNameSnapshot?: string;
  imageSnapshot?: string;
  quantity: number;
  unitPricePkr: number;
  lineTotalPkr: number;
}

export interface OrderInternalRecord {
  orderId: string;
  supplierCostTotalPkr: number;
  expectedNetProfitPkr: number;
  supplierReference?: string;
  adminNotes?: string;
  updatedAt?: string;
}

export interface FulfillmentLogRecord {
  id: string;
  orderId: string;
  actorId?: string;
  fromStatus?: string;
  toStatus: OrderStatus;
  note: string;
  createdAt?: string;
}

export interface ReviewRecord {
  id: string;
  productId: string;
  userId: string;
  authorName: string;
  rating: number;
  comment: string;
  isVerifiedBuyer: boolean;
  createdAt?: string;
}

export interface QuestionRecord {
  id: string;
  productId: string;
  userId: string;
  authorName: string;
  question: string;
  answer?: string;
  answeredAt?: string;
  createdAt?: string;
}

export type ReturnRequestStatus = 'pending' | 'approved' | 'rejected' | 'resolved';

export interface ReturnRequestRecord {
  id: string;
  orderId: string;
  orderNumber: string;
  userId: string;
  customerName: string;
  phone: string;
  reason: string;
  details: string;
  status: ReturnRequestStatus;
  adminNote?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface ReferralClaimRecord {
  id: string; // claimant userId
  claimantUserId: string;
  claimantName: string;
  referredByCode: string;
  status: 'pending' | 'rewarded' | 'rejected';
  createdAt: string;
  updatedAt?: string;
}

export type ResellerProfitStatus = 'none' | 'pending' | 'released' | 'cancelled';
export type PayoutMethod = 'easypaisa' | 'jazzcash' | 'bank';
export type WithdrawalStatus = 'pending' | 'processing' | 'paid' | 'rejected';
export type WalletTxType =
  | 'reseller_profit_pending'
  | 'reseller_profit_released'
  | 'reseller_profit_cancelled'
  | 'withdrawal_locked'
  | 'withdrawal_paid'
  | 'withdrawal_refunded'
  | 'return_fine'
  | 'admin_adjustment';

export type WalletKycStatus = 'pending_verification' | 'verified' | 'rejected';

export interface ResellerWalletRecord {
  userId: string;
  walletCode?: string;
  availableBalancePkr: number;
  pendingBalancePkr: number;
  lockedWithdrawalPkr: number;
  totalEarnedPkr: number;
  totalWithdrawnPkr: number;
  totalFinesPkr?: number;
  negativeBalanceDuePkr?: number;
  walletStatus?: WalletKycStatus;
  payoutMethod?: 'easypaisa' | 'jazzcash';
  cnicFullName?: string;
  accountHolderName?: string;
  accountTitle?: string;
  accountNumberMasked?: string;
  registryKey?: string;
  verificationNote?: string;
  verifiedAt?: string;
  isFrozen: boolean;
  freezeReason?: string;
  updatedAt?: string;
}

export interface WalletApplicationRecord {
  userId: string;
  walletCode?: string;
  cnicFullName: string;
  accountHolderName: string;
  payoutMethod: 'easypaisa' | 'jazzcash';
  accountNumberMasked: string;
  registryKey: string;
  vaultDocId?: string;
  isAccountUpdate?: boolean;
  status: WalletKycStatus;
  autoCheckSummary?: string;
  adminNote?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface WalletTransactionRecord {
  id: string;
  userId: string;
  orderId?: string;
  withdrawalId?: string;
  txType: WalletTxType;
  amountPkr: number;
  idempotencyKey: string;
  note: string;
  createdBy?: string;
  createdAt: string;
}

export interface WithdrawalRequestRecord {
  id: string;
  userId: string;
  amountPkr: number;
  payoutMethod: PayoutMethod;
  accountTitle: string;
  accountNumberMasked: string;
  status: WithdrawalStatus;
  fundsLocked?: boolean;
  transactionRef?: string;
  adminNote?: string;
  idempotencyKey: string;
  processedBy?: string;
  processedAt?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface SavedPayoutMethodRecord {
  userId: string;
  payoutMethod: PayoutMethod;
  accountTitle: string;
  accountNumberMasked: string;
  lastVerifiedAt: string;
  updatedAt?: string;
}

export interface AuditLogRecord {
  id: string;
  actorId: string;
  action: string;
  targetType: string;
  targetId?: string;
  note?: string;
  createdAt: string;
}

export type StoreAlertType =
  | 'new_stock'
  | 'sale'
  | 'discount'
  | 'coupon_expiring'
  | 'announcement';

export interface StoreAlertRecord {
  id: string;
  type: StoreAlertType;
  title: string;
  body: string;
  targetRoute?: 'home' | 'categories' | 'search' | 'product' | 'resell';
  targetId?: string;
  createdAt: string;
  expiresAt?: string;
  createdBy?: string;
  isAuto?: boolean;
}

export type AppRoute =
  | 'home'
  | 'categories'
  | 'search'
  | 'product'
  | 'cart'
  | 'checkout'
  | 'order-confirmation'
  | 'resell'
  | 'wallet'
  | 'account'
  | 'auth'
  | 'admin';
