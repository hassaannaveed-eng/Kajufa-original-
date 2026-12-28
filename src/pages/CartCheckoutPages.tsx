import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Gift,
  Lock,
  Minus,
  Plus,
  Printer,
  ShoppingBag,
  Tag,
  Ticket,
  Trash2,
  Truck,
} from 'lucide-react';
import { KajufaLogo, NativePromoBanner, ProductImage } from '../components/BrandUI';
import { KajufaCoinIcon } from '../components/KajufaCoinIcon';
import { useSocialCard } from '../components/SocialCardStudioModal';
import { StructuredAddressField } from '../components/StructuredAddressField';
import { getDiscountHeadline, getVoucherTheme } from '../components/VoucherStrip';
import { useStore } from '../context/StoreContext';
import { sendBrowserPushNotification } from '../lib/pushNotifications';
import { saveOrderFlexNotification } from '../lib/socialCards';
import {
  OTHER_AREA_VALUE,
  composeStructuredAddress,
  getAreasForCity,
  parseStructuredAddress,
} from '../data/pakistanAreas';
import {
  COIN_VALUE_PKR,
  calculateSafeCoinRedemption,
} from '../lib/coins';
import {
  FLAT_DELIVERY_CHARGE_PKR,
  ORDER_STATUS_META,
  calculateDarazShipping,
  formatPkr,
  isValidPakistanPhone,
  validateAndApplyCoupon,
} from '../lib/commerce';
import type { OrderItemRecord, OrderRecord } from '../types/kajufa';

export const CartPage: React.FC = () => {
  const {
    cart,
    products,
    cartSubtotalPkr,
    settings,
    navigate,
    updateCartQty,
    removeFromCart,
    user,
  } = useStore();

  const resolvedItems = useMemo(() => {
    return cart
      .map((entry) => {
        const product = products.find((p) => p.id === entry.productId);
        if (!product) return null;
        const variant = product.variants.find((v) => v.id === entry.variantId) ?? product.variants[0];
        const unitPrice = Math.max(0, product.finalUnitPricePkr + (variant?.priceDeltaPkr ?? 0));
        return { entry, product, variant, unitPrice, lineTotal: unitPrice * entry.quantity };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [cart, products]);

  const freeThreshold = settings.freeShippingThresholdPkr || 0;
  const remainingForFree = Math.max(0, freeThreshold - cartSubtotalPkr);
  const progressPct = freeThreshold > 0 ? Math.min(100, (cartSubtotalPkr / freeThreshold) * 100) : 100;

  if (resolvedItems.length === 0) {
    return (
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center">
        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-10">
          <ShoppingBag className="h-12 w-12 text-slate-300 mx-auto" />
          <h1 className="mt-4 text-xl font-extrabold text-[#0F172A]">Your Kajufa cart is empty</h1>
          <p className="mt-2 text-sm text-slate-500">
            Explore power banks, ring lights, tripods, mobile cases, and gift sets with Cash on Delivery across Pakistan.
          </p>
          <button
            type="button"
            onClick={() => navigate('home')}
            className="mt-6 px-6 py-3 rounded-lg bg-[#F85606] hover:bg-[#EA580C] text-white text-sm font-bold cursor-pointer"
          >
            Start Shopping
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 pb-14">
      <h1 className="text-2xl font-extrabold text-[#0F172A]">Shopping Cart</h1>
      <p className="text-xs text-slate-500 mt-1 tabular-nums">{resolvedItems.length} item line(s) in your bag</p>

      {freeThreshold > 0 && (
        <div className="mt-4 bg-white rounded-xl border border-[#E2E8F0] p-4">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="text-[#0F172A]">
              {remainingForFree > 0
                ? `Add ${formatPkr(remainingForFree)} more to unlock free nationwide shipping`
                : 'You unlocked Free Nationwide Shipping!'}
            </span>
            <span className="text-[#16A34A] tabular-nums">{Math.round(progressPct)}%</span>
          </div>
          <div className="mt-2 h-2 rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full bg-[#16A34A] transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      <div className="mt-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 space-y-3">
          {resolvedItems.map(({ entry, product, variant, unitPrice, lineTotal }) => (
            <div
              key={entry.key}
              className="bg-white rounded-xl border border-[#E2E8F0] p-3.5 sm:p-4 flex gap-3.5 items-center"
            >
              <button
                type="button"
                onClick={() => navigate('product', { productId: product.id })}
                className="h-20 w-20 sm:h-24 sm:w-24 shrink-0 rounded-lg overflow-hidden bg-slate-100 cursor-pointer"
              >
                <ProductImage src={product.images[0]} alt={product.title} aspectClass="aspect-square" />
              </button>

              <div className="flex-1 min-w-0">
                <button
                  type="button"
                  onClick={() => navigate('product', { productId: product.id })}
                  className="text-left text-sm font-bold text-[#0F172A] line-clamp-2 hover:text-[#F85606] cursor-pointer"
                >
                  {product.title}
                </button>
                <div className="mt-0.5 text-xs text-slate-500">
                  {variant?.variantName || 'Standard'}
                  <span className="ml-2 text-slate-400 tabular-nums">
                    · Delivery {formatPkr(FLAT_DELIVERY_CHARGE_PKR)}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-extrabold text-[#F85606] tabular-nums">
                    {formatPkr(lineTotal)}{' '}
                    <span className="text-[11px] font-medium text-slate-400">
                      ({formatPkr(unitPrice)} ea)
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="inline-flex items-center rounded-lg border border-[#E2E8F0] bg-[#F5F6F8]">
                      <button
                        type="button"
                        onClick={() => updateCartQty(entry.key, entry.quantity - 1)}
                        aria-label="Decrease quantity"
                        className="h-8 w-8 flex items-center justify-center hover:bg-slate-200 rounded-l-lg cursor-pointer"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-8 text-center text-xs font-bold tabular-nums">{entry.quantity}</span>
                      <button
                        type="button"
                        onClick={() => updateCartQty(entry.key, entry.quantity + 1)}
                        aria-label="Increase quantity"
                        className="h-8 w-8 flex items-center justify-center hover:bg-slate-200 rounded-r-lg cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeFromCart(entry.key)}
                      aria-label="Remove item"
                      className="h-8 w-8 rounded-lg text-slate-400 hover:text-[#DC2626] hover:bg-rose-50 flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Summary (ZERO ads above or below checkout CTA) */}
        <aside className="lg:col-span-4 bg-white rounded-xl border border-[#E2E8F0] p-5 self-start space-y-4">
          <h2 className="text-base font-bold text-[#0F172A]">Order Summary</h2>
          <div className="space-y-2 text-sm border-b border-[#E2E8F0] pb-4">
            <div className="flex justify-between">
              <span className="text-slate-600">Subtotal</span>
              <span className="font-bold text-[#0F172A] tabular-nums">{formatPkr(cartSubtotalPkr)}</span>
            </div>
            <div className="flex justify-between text-xs text-slate-600">
              <span>Delivery Charges</span>
              <span className="font-semibold text-[#0F172A] tabular-nums">
                {formatPkr(FLAT_DELIVERY_CHARGE_PKR)}
              </span>
            </div>
          </div>
          <div className="flex justify-between text-base font-extrabold">
            <span>Estimated Total</span>
            <span className="text-[#F85606] tabular-nums">
              {formatPkr(cartSubtotalPkr + FLAT_DELIVERY_CHARGE_PKR)}
            </span>
          </div>
          <button
            type="button"
            onClick={() => navigate('checkout')}
            className="w-full h-12 rounded-lg bg-[#F85606] hover:bg-[#EA580C] text-white text-sm font-bold transition-colors cursor-pointer"
          >
            {user ? 'Proceed to Checkout' : 'Sign In & Checkout'}
          </button>
          <p className="text-[11px] text-slate-500 text-center">
            Guest browsing is open. An account is required to place orders and track deliveries.
          </p>
        </aside>
      </div>
    </main>
  );
};

export const CheckoutPage: React.FC<{
  onOrderComplete: (order: OrderRecord, items: OrderItemRecord[]) => void;
}> = ({ onOrderComplete }) => {
  const {
    user,
    profile,
    coinWallet,
    collectedCoupons,
    publicCoupons,
    cart,
    products,
    shippingZones,
    settings,
    isProfileComplete,
    requireAccountReady,
    authBusy,
    authError,
    signInWithGoogle,
    validateCouponByCode,
    placeCustomerOrder,
    updateMyProfile,
    navigate,
    toast,
  } = useStore();

  const [recipientName, setRecipientName] = useState(profile?.fullName || user?.displayName || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [city, setCity] = useState(profile?.defaultCity || 'Lahore');
  const [area, setArea] = useState<string>(() => getAreasForCity(profile?.defaultCity || 'Lahore')[0] || OTHER_AREA_VALUE);
  const [customArea, setCustomArea] = useState('');
  const [streetAddress, setStreetAddress] = useState('');
  const [landmark, setLandmark] = useState(profile?.defaultLandmark || '');
  const [saveAsDefault, setSaveAsDefault] = useState(true);
  const [didAutofill, setDidAutofill] = useState(false);

  // Auto-fill checkout fields whenever saved profile finishes loading
  useEffect(() => {
    if (!profile) return;
    let filledAny = false;
    if (!recipientName && profile.fullName) {
      setRecipientName(profile.fullName);
      filledAny = true;
    }
    if (!phone && profile.phone) {
      setPhone(profile.phone);
      filledAny = true;
    }
    const nextCity = profile.defaultCity || 'Lahore';
    if (profile.defaultCity && city === 'Lahore' && profile.defaultCity !== 'Lahore') {
      setCity(nextCity);
      filledAny = true;
    }
    if (!streetAddress && profile.defaultAddress) {
      const parsed = parseStructuredAddress(nextCity, profile.defaultAddress);
      setArea(profile.defaultArea && getAreasForCity(nextCity).includes(profile.defaultArea) ? profile.defaultArea : parsed.area);
      setCustomArea(parsed.customArea);
      setStreetAddress(parsed.fullAddress);
      filledAny = true;
    }
    if (!landmark && profile.defaultLandmark) {
      setLandmark(profile.defaultLandmark);
      filledAny = true;
    }
    if (filledAny || profile.defaultAddress || profile.phone) {
      setDidAutofill(true);
    }
  }, [profile]);

  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    description: string;
    discountAmountPkr: number;
  } | null>(null);
  const [couponMessage, setCouponMessage] = useState('');
  const [checkingCoupon, setCheckingCoupon] = useState(false);
  const [useCoins, setUseCoins] = useState(false);
  const [coinsDraft, setCoinsDraft] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const lineItems = useMemo(() => {
    return cart
      .map((entry) => {
        const product = products.find((p) => p.id === entry.productId);
        if (!product) return null;
        const variant = product.variants.find((v) => v.id === entry.variantId) ?? product.variants[0];
        const unitPrice = Math.max(0, product.finalUnitPricePkr + (variant?.priceDeltaPkr ?? 0));
        return {
          key: entry.key,
          productId: product.id,
          categorySlug: product.categorySlug,
          title: product.title,
          variantName: variant?.variantName || 'Standard',
          quantity: entry.quantity,
          finalUnitPricePkr: unitPrice,
          weightGrams: product.weightGrams,
          freeDelivery: false,
          maxCoinDiscountPerUnitPkr: product.maxCoinDiscountPerUnitPkr ?? 0,
          lineTotal: unitPrice * entry.quantity,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [cart, products]);

  const subtotal = lineItems.reduce((s, i) => s + i.lineTotal, 0);
  const couponDiscount = appliedCoupon?.discountAmountPkr ?? 0;

  // Evaluate every coupon directly against the live cart so customer can tap to apply
  const checkoutCoupons = useMemo(() => {
    const collectedSet = new Set(collectedCoupons.map((c) => c.toUpperCase()));
    const list = [...publicCoupons].sort((a, b) => {
      const aCol = collectedSet.has(a.code.toUpperCase()) ? 0 : 1;
      const bCol = collectedSet.has(b.code.toUpperCase()) ? 0 : 1;
      return aCol - bCol;
    });
    return list.map((coupon) => {
      const check = validateAndApplyCoupon(coupon, {
        userCompletedOrdersCount: profile?.completedOrdersCount ?? 0,
        userCouponRedemptionsCount: 0,
        items: lineItems,
      });
      return {
        coupon,
        collected: collectedSet.has(coupon.code.toUpperCase()),
        check,
      };
    });
  }, [collectedCoupons, lineItems, profile?.completedOrdersCount, publicCoupons]);

  const coinQuote = useMemo(
    () =>
      calculateSafeCoinRedemption({
        walletBalance: coinWallet?.balance ?? 0,
        items: lineItems,
        couponDiscountPkr: couponDiscount,
      }),
    [coinWallet?.balance, couponDiscount, lineItems]
  );

  // Auto-clamp selected coins whenever cart or coupon changes
  useEffect(() => {
    if (!useCoins) {
      if (coinsDraft !== 0) setCoinsDraft(0);
      return;
    }
    if (coinQuote.maxCoinsAllowed <= 0) {
      setUseCoins(false);
      setCoinsDraft(0);
    } else if (coinsDraft > coinQuote.maxCoinsAllowed || coinsDraft === 0) {
      setCoinsDraft(coinQuote.maxCoinsAllowed);
    }
  }, [coinQuote.maxCoinsAllowed, coinsDraft, useCoins]);

  const appliedCoins = useCoins ? Math.min(coinsDraft, coinQuote.maxCoinsAllowed) : 0;
  const coinsDiscount = appliedCoins * COIN_VALUE_PKR;

  const shipping = calculateDarazShipping({
    city,
    zones: shippingZones,
    mode: settings.defaultShippingMode,
    subtotalAfterProductDiscountsPkr: subtotal,
    couponDiscountPkr: couponDiscount + coinsDiscount,
    freeShippingThresholdPkr: settings.freeShippingThresholdPkr,
    items: lineItems,
  });
  const totalPayable = Math.max(
    0,
    Math.round(subtotal - couponDiscount - coinsDiscount + shipping.shippingFeePkr)
  );

  // Mandatory Auth Gate
  if (!user) {
    return (
      <main className="max-w-lg mx-auto px-4 sm:px-6 py-14">
        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-8 text-center">
          <KajufaLogo src={settings.logoUrl} size="xl" className="justify-center" />
          <div className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F172A]">
            <Lock className="h-4 w-4 text-[#F85606]" />
            Account Required for Checkout
          </div>
          <h1 className="mt-2 text-xl font-extrabold text-[#0F172A]">Sign in to place your Kajufa order</h1>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            Signing in lets us verify your order, apply first-order coupons safely, and show live delivery tracking updates.
          </p>
          {authError && (
            <div className="mt-4 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-semibold text-[#DC2626] text-left leading-relaxed">
              {authError}
            </div>
          )}
          <button
            type="button"
            disabled={authBusy}
            onClick={signInWithGoogle}
            className="mt-5 w-full h-12 rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:opacity-70 text-white text-sm font-bold transition-colors cursor-pointer disabled:cursor-wait"
          >
            {authBusy ? 'Signing in...' : 'Continue with Google'}
          </button>
          <button
            type="button"
            onClick={() => navigate('cart')}
            className="mt-3 text-xs font-semibold text-slate-500 hover:text-[#0F172A] cursor-pointer"
          >
            Back to Cart
          </button>
        </div>
      </main>
    );
  }

  if (!isProfileComplete) {
    return (
      <main className="max-w-lg mx-auto px-4 py-14 text-center">
        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-8 space-y-4">
          <Lock className="h-10 w-10 text-[#F85606] mx-auto" />
          <h1 className="text-xl font-extrabold text-[#0F172A]">Complete Your Account First</h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            Before checking out on Kajufa, please add your full name, active mobile number, and city/area delivery address to your account.
          </p>
          <button
            type="button"
            onClick={() => requireAccountReady('complete checkout', 'checkout')}
            className="w-full h-12 rounded-lg bg-[#F85606] hover:bg-[#EA580C] text-white text-sm font-bold cursor-pointer"
          >
            Complete Name, Phone &amp; Address
          </button>
        </div>
      </main>
    );
  }

  if (lineItems.length === 0) {
    return (
      <main className="max-w-lg mx-auto px-4 py-14 text-center">
        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-8">
          <h1 className="text-lg font-bold text-[#0F172A]">Your cart is empty</h1>
          <button
            type="button"
            onClick={() => navigate('home')}
            className="mt-4 px-5 py-2.5 rounded-lg bg-[#F85606] text-white text-sm font-bold cursor-pointer"
          >
            Browse Products
          </button>
        </div>
      </main>
    );
  }

  const handleApplyCoupon = async (codeOverride?: string) => {
    setCouponMessage('');
    const targetCode = (codeOverride ?? couponInput).trim().toUpperCase();
    if (!targetCode) {
      setCouponMessage('Enter a promo code first.');
      return;
    }
    setCouponInput(targetCode);
    setCheckingCoupon(true);
    try {
      const res = await validateCouponByCode(targetCode);
      if (res.valid && res.code) {
        setAppliedCoupon({
          code: res.code,
          description: res.description || 'Coupon applied',
          discountAmountPkr: res.discountAmountPkr,
        });
        setCouponMessage(`Applied ${res.code} (-${formatPkr(res.discountAmountPkr)})`);
        toast(`Coupon ${res.code} applied`, 'success');
      } else {
        setAppliedCoupon(null);
        setCouponMessage(res.reason || 'Invalid coupon code.');
      }
    } finally {
      setCheckingCoupon(false);
    }
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    setCouponInput('');
    setCouponMessage('');
    toast('Coupon removed', 'info');
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!isValidPakistanPhone(phone)) {
      setErrorMsg('Please enter a valid Pakistani mobile number (03XX-XXXXXXX or +923XXXXXXXXX).');
      return;
    }
    if (area === OTHER_AREA_VALUE && customArea.trim().length < 2) {
      setErrorMsg('Please enter your area / colony / village name.');
      return;
    }
    const composedAddress = composeStructuredAddress(area, customArea, streetAddress);
    const resolvedArea = (area === OTHER_AREA_VALUE ? customArea : area).trim();
    setSubmitting(true);
    try {
      const result = await placeCustomerOrder({
        recipientName,
        phone,
        city,
        streetAddress: composedAddress,
        landmark,
        paymentMethod: 'cod',
        paymentProofUrl: '',
        couponCode: appliedCoupon?.code,
        coinsToApply: appliedCoins,
      });
      if (saveAsDefault) {
        const matchedZone = shippingZones.find((z) =>
          z.cities.some((c) => c.toLowerCase() === city.toLowerCase())
        );
        updateMyProfile({
          fullName: recipientName,
          phone,
          defaultCity: city,
          defaultArea: resolvedArea,
          defaultRegion: matchedZone?.tier ?? 'standard',
          defaultAddress: composedAddress.slice(0, 280),
          defaultLandmark: landmark,
        }).catch(() => {
          // non-blocking profile sync after order succeeds
        });
      }
      const flexEntry = saveOrderFlexNotification(result.order, result.items, products);
      void sendBrowserPushNotification({
        id: flexEntry.id,
        type: 'announcement',
        title: flexEntry.title,
        body: flexEntry.body,
        targetRoute: 'home',
        createdAt: flexEntry.createdAt,
      });
      onOrderComplete(result.order, result.items);
      navigate('order-confirmation', { orderId: result.order.id });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not place order. Please review your details.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 pb-16">
      <h1 className="text-2xl font-extrabold text-[#0F172A]">Checkout</h1>
      <p className="text-xs text-slate-500 mt-1">
        Orders start in Pending Verification so our team can confirm live supplier stock before dispatch.
      </p>

      <form onSubmit={handlePlaceOrder} className="mt-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-5">
          {/* Delivery Address */}
          <section className="bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-4">
            <h2 className="text-base font-bold text-[#0F172A]">1. Delivery Details (Pakistan)</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name *</label>
                <input
                  required
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="e.g., Ali Raza"
                  className="w-full h-10 px-3 rounded-lg border border-[#E2E8F0] text-sm focus:outline-none focus:border-[#F85606]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Mobile Number (Pakistan) *</label>
                <input
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0300-1234567"
                  className="w-full h-10 px-3 rounded-lg border border-[#E2E8F0] text-sm font-mono focus:outline-none focus:border-[#F85606]"
                />
              </div>
            </div>
            <StructuredAddressField
              city={city}
              onCityChange={setCity}
              area={area}
              onAreaChange={setArea}
              customArea={customArea}
              onCustomAreaChange={setCustomArea}
              fullAddress={streetAddress}
              onFullAddressChange={setStreetAddress}
              landmark={landmark}
              onLandmarkChange={setLandmark}
            />
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveAsDefault}
                  onChange={(e) => setSaveAsDefault(e.target.checked)}
                  className="h-4 w-4 accent-[#F85606]"
                />
                Save this address to my profile for faster future orders
              </label>
              {didAutofill && (
                <span className="text-[11px] font-semibold text-[#16A34A]">
                  Auto-filled from your saved profile
                </span>
              )}
            </div>
          </section>

          {/* Payment Method — Cash on Delivery ONLY */}
          <section className="bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-3">
            <h2 className="text-base font-bold text-[#0F172A]">2. Payment Method</h2>
            <div className="rounded-xl border-2 border-[#F85606] bg-orange-50/70 p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-lg bg-[#F85606] text-white flex items-center justify-center shrink-0">
                  <Truck className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-extrabold text-[#0F172A]">Cash on Delivery (COD)</div>
                  <div className="text-xs text-slate-600 mt-0.5">
                    Pay in PKR directly to the courier when your parcel arrives at your doorstep.
                  </div>
                </div>
              </div>
              <CheckCircle2 className="h-5 w-5 text-[#16A34A] shrink-0" />
            </div>
          </section>
        </div>

        {/* Summary & Place Order (ZERO ads near Place Order!) */}
        <aside className="lg:col-span-5 bg-white rounded-xl border border-[#E2E8F0] p-5 self-start space-y-4">
          <h2 className="text-base font-bold text-[#0F172A]">Order Summary ({lineItems.length})</h2>
          <div className="divide-y divide-slate-100 max-h-56 overflow-y-auto pr-1">
            {lineItems.map((item) => (
              <div key={item.key} className="py-2.5 flex justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <div className="font-semibold text-[#0F172A] truncate">{item.title}</div>
                  <div className="text-slate-500">
                    {item.variantName} × {item.quantity}
                  </div>
                </div>
                <div className="font-bold text-[#0F172A] tabular-nums shrink-0">
                  {formatPkr(item.lineTotal)}
                </div>
              </div>
            ))}
          </div>

          {/* Coupon Input & Direct Voucher Picker */}
          <div className="border-t border-[#E2E8F0] pt-4 space-y-3">
            <label className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
              <Tag className="h-3.5 w-3.5 text-[#F85606]" />
              Promo Coupon Code
            </label>
            <div className="flex gap-2">
              <input
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                placeholder="Enter code (e.g. KAJUFA10)"
                className="flex-1 h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs font-mono uppercase focus:outline-none focus:border-[#F85606]"
              />
              <button
                type="button"
                disabled={checkingCoupon}
                onClick={() => void handleApplyCoupon()}
                className="h-9 px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {checkingCoupon ? 'Checking' : 'Apply'}
              </button>
            </div>
            {couponMessage && (
              <div className="flex items-center justify-between gap-2">
                <p className={`text-[11px] font-semibold ${appliedCoupon ? 'text-[#16A34A]' : 'text-[#DC2626]'}`}>
                  {couponMessage}
                </p>
                {appliedCoupon && (
                  <button
                    type="button"
                    onClick={handleRemoveCoupon}
                    className="text-[11px] font-bold text-slate-500 hover:text-[#DC2626] cursor-pointer"
                  >
                    Remove
                  </button>
                )}
              </div>
            )}

            {/* Direct clickable Kajufa coupons list (dimmed if expired or ineligible for cart) */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <Ticket className="h-3.5 w-3.5 text-[#F85606]" />
                  Available Coupons (tap to apply)
                </span>
              </div>
              <div className="space-y-2 max-h-56 overflow-y-auto pr-0.5">
                {checkoutCoupons.map(({ coupon, collected, check }, idx) => {
                  const code = coupon.code.toUpperCase();
                  const isApplied = appliedCoupon?.code === code;
                  const eligible = check.valid;
                  const theme = getVoucherTheme(coupon, idx);
                  const headline = getDiscountHeadline(coupon);

                  return (
                    <button
                      key={coupon.id}
                      type="button"
                      disabled={!eligible || checkingCoupon}
                      onClick={() => {
                        if (isApplied) handleRemoveCoupon();
                        else void handleApplyCoupon(code);
                      }}
                      className={`w-full text-left flex items-stretch rounded-lg border overflow-hidden transition-all ${
                        isApplied
                          ? 'border-[#16A34A] bg-emerald-50/60 ring-1 ring-[#16A34A]'
                          : eligible
                          ? 'border-[#E2E8F0] bg-white hover:border-[#F85606] cursor-pointer'
                          : 'border-slate-200 bg-slate-50 opacity-45 grayscale-[30%] cursor-not-allowed'
                      }`}
                    >
                      <div
                        className={`w-[74px] shrink-0 ${theme.stubClass} text-white flex flex-col items-center justify-center px-1.5 py-2 text-center`}
                      >
                        <span className="text-[8px] font-extrabold tracking-[0.18em] text-amber-200 uppercase">
                          KAJUFA
                        </span>
                        <span className="text-xs font-black tabular-nums leading-tight mt-0.5">
                          {headline.main}
                        </span>
                        <span className="text-[8px] font-bold tracking-wider">{headline.sub}</span>
                      </div>

                      <div className="flex-1 min-w-0 px-2.5 py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[11px] font-extrabold text-[#0F172A] truncate">
                              {code}
                            </span>
                            {collected && (
                              <span className="text-[9px] font-bold text-[#F85606] bg-orange-50 px-1 py-0.5 rounded shrink-0">
                                Saved
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-600 truncate mt-0.5">
                            {eligible
                              ? `Save ${formatPkr(check.discountAmountPkr)} on this order`
                              : check.reason || 'Not eligible for current cart'}
                          </div>
                        </div>

                        <span
                          className={`text-[10px] font-bold px-2 py-1 rounded shrink-0 whitespace-nowrap ${
                            isApplied
                              ? 'bg-[#16A34A] text-white'
                              : eligible
                              ? 'bg-[#F85606] text-white'
                              : 'bg-slate-200 text-slate-500'
                          }`}
                        >
                          {isApplied ? 'Applied ✓' : eligible ? 'Apply' : 'Locked'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Kajufa Coins Redemption */}
          <div className="border-t border-[#E2E8F0] pt-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
                <KajufaCoinIcon size="xs" />
                Kajufa Coins
                <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                  ({coinWallet?.balance ?? 0} available · 1 = Rs. {COIN_VALUE_PKR})
                </span>
              </div>
              {coinQuote.maxCoinsAllowed > 0 && (
                <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[#F85606] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useCoins}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setUseCoins(next);
                      setCoinsDraft(next ? coinQuote.maxCoinsAllowed : 0);
                    }}
                    className="h-4 w-4 accent-[#F85606]"
                  />
                  Apply
                </label>
              )}
            </div>

            {coinQuote.maxCoinsAllowed > 0 ? (
              <div className="rounded-lg bg-amber-50 border border-amber-200 p-2.5 space-y-2 text-[11px]">
                <div className="flex items-center justify-between text-amber-900 font-semibold">
                  <span>Max redeemable on this order:</span>
                  <span className="tabular-nums">
                    {coinQuote.maxCoinsAllowed} coins (-{formatPkr(coinQuote.maxDiscountPkr)})
                  </span>
                </div>
                {useCoins && coinQuote.maxCoinsAllowed > 1 && (
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min={1}
                      max={coinQuote.maxCoinsAllowed}
                      value={appliedCoins}
                      onChange={(e) => setCoinsDraft(Number(e.target.value))}
                      className="flex-1 accent-[#F85606]"
                    />
                    <span className="font-mono font-bold text-[#0F172A] shrink-0">
                      {appliedCoins}
                    </span>
                  </div>
                )}
                {coinQuote.limitedBy === 'order_cap' && (
                  <p className="text-amber-800/90">
                    Capped based on order price (up to 15% of net order) so your balance stays ready for future orders.
                  </p>
                )}
                {coinQuote.limitedBy === 'profit_floor' && (
                  <p className="text-amber-800/90">
                    Limited on eligible items after voucher discount to protect minimum store margin.
                  </p>
                )}
                {coinQuote.blockedLinesCount > 0 && (
                  <p className="text-slate-600">
                    Note: {coinQuote.blockedLinesCount} item(s) in your cart are excluded from coin discounts.
                  </p>
                )}
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">
                {(coinWallet?.balance ?? 0) === 0
                  ? 'No coins yet. Visit your Profile to claim your daily check-in reward!'
                  : appliedCoupon
                    ? 'Coins cannot be combined with this voucher on your current items.'
                    : 'Coins are not applicable on the low-margin items currently in your cart.'}
              </p>
            )}
          </div>

          {/* Totals */}
          <div className="space-y-2 border-t border-[#E2E8F0] pt-4 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-600">Subtotal</span>
              <span className="font-semibold tabular-nums">{formatPkr(subtotal)}</span>
            </div>
            {couponDiscount > 0 && (
              <div className="flex justify-between text-[#16A34A]">
                <span>Coupon ({appliedCoupon?.code})</span>
                <span className="font-semibold tabular-nums">-{formatPkr(couponDiscount)}</span>
              </div>
            )}
            {coinsDiscount > 0 && (
              <div className="flex justify-between text-amber-700">
                <span>Kajufa Coins ({appliedCoins} coins)</span>
                <span className="font-semibold tabular-nums">-{formatPkr(coinsDiscount)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-slate-600">Shipping ({shipping.estimatedDays})</span>
              <span className="font-semibold tabular-nums">
                {shipping.isFreeShipping ? 'Free' : formatPkr(shipping.shippingFeePkr)}
              </span>
            </div>
            <div className="flex justify-between text-base font-extrabold pt-2 border-t border-[#E2E8F0]">
              <span>Total Payable</span>
              <span className="text-[#F85606] tabular-nums">{formatPkr(totalPayable)}</span>
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-[#DC2626]">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-12 rounded-lg bg-[#F85606] hover:bg-[#EA580C] disabled:bg-slate-300 text-white text-sm font-bold transition-colors cursor-pointer"
          >
            {submitting ? 'Placing Order...' : `Place Order · ${formatPkr(totalPayable)}`}
          </button>
        </aside>
      </form>
    </main>
  );
};

export const OrderConfirmationPage: React.FC<{
  order: OrderRecord | null;
  items: OrderItemRecord[];
}> = ({ order, items }) => {
  const { settings, products, navigate, toast } = useStore();
  const { openFlexCard } = useSocialCard();

  if (!order) {
    return (
      <main className="max-w-lg mx-auto px-4 py-14 text-center">
        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-8">
          <h1 className="text-lg font-bold text-[#0F172A]">No recent order found</h1>
          <button
            type="button"
            onClick={() => navigate('home')}
            className="mt-4 px-5 py-2.5 rounded-lg bg-[#F85606] text-white text-sm font-bold cursor-pointer"
          >
            Return Home
          </button>
        </div>
      </main>
    );
  }

  const meta = ORDER_STATUS_META[order.status];
  const displayStatusLabel = order.customStatusText?.trim() || meta.label;
  const copyReceipt = async () => {
    const lines = [
      `KAJUFA ORDER RECEIPT`,
      `Order #: ${order.orderNumber}`,
      `Status: ${displayStatusLabel}`,
      `Recipient: ${order.recipientName} (${order.phone})`,
      `Address: ${order.streetAddress}, ${order.city}`,
      `---`,
      ...items.map((i) => `${i.titleSnapshot} (${i.variantNameSnapshot || 'Std'}) x${i.quantity} = ${formatPkr(i.lineTotalPkr)}`),
      `---`,
      `Subtotal: ${formatPkr(order.subtotalPkr)}`,
      order.couponDiscountPkr > 0 ? `Coupon (${order.couponCode}): -${formatPkr(order.couponDiscountPkr)}` : '',
      (order.coinsDiscountPkr ?? 0) > 0 ? `Kajufa Coins (${order.coinsApplied} coins): -${formatPkr(order.coinsDiscountPkr!)}` : '',
      `Shipping: ${order.shippingFeePkr === 0 ? 'Free' : formatPkr(order.shippingFeePkr)}`,
      `Total Payable (${order.paymentMethod.toUpperCase()}): ${formatPkr(order.totalPayablePkr)}`,
      `Support Email: ${settings.supportEmail || 'kajufaofficial@gmail.com'}`,
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      toast('Receipt copied to clipboard', 'success');
    } catch {
      toast('Could not copy receipt', 'error');
    }
  };

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 pt-6 pb-16">
      <div className="bg-white rounded-2xl border border-[#E2E8F0] p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E2E8F0] pb-5">
          <div className="flex items-center gap-3">
            <KajufaLogo src={settings.logoUrl} size="lg" />
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#16A34A]">
                <CheckCircle2 className="h-4 w-4" />
                Order Received
              </div>
              <h1 className="text-xl font-extrabold text-[#0F172A] font-mono">{order.orderNumber}</h1>
            </div>
          </div>
          <div className="flex items-center gap-2 no-print">
            <button
              type="button"
              onClick={copyReceipt}
              className="h-9 px-3 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              Copy Receipt
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="h-9 px-3 rounded-lg bg-[#0F172A] text-white hover:bg-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              Print
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="bg-[#F5F6F8] rounded-xl p-4">
            <div className="font-bold text-[#0F172A]">Delivery Address</div>
            <div className="mt-1.5 text-slate-700 font-semibold">{order.recipientName}</div>
            <div className="text-slate-600 font-mono">{order.phone}</div>
            <div className="text-slate-600 mt-1">
              {order.streetAddress}
              {order.landmark ? ` (${order.landmark})` : ''}, {order.city}
            </div>
          </div>
          <div className="bg-[#F5F6F8] rounded-xl p-4">
            <div className="font-bold text-[#0F172A]">Fulfillment Status</div>
            <div className={`mt-1.5 text-sm font-bold ${meta.textClass}`}>{displayStatusLabel}</div>
            {order.customerStatusNote && (
              <div className="mt-1 text-slate-700 font-medium">{order.customerStatusNote}</div>
            )}
            <div className="text-slate-600 mt-1">
              Payment: <span className="font-semibold uppercase">{order.paymentMethod.replace('_', ' ')}</span>
            </div>
            <div className="text-slate-500 mt-1">
              Our team verifies supplier stock manually and posts live order updates inside My Account.
            </div>
          </div>
        </div>

        <div className="divide-y divide-slate-100 text-sm">
          {items.map((item) => (
            <div key={item.id} className="py-3 flex justify-between gap-4">
              <div>
                <div className="font-semibold text-[#0F172A]">{item.titleSnapshot}</div>
                <div className="text-xs text-slate-500">
                  {item.variantNameSnapshot || 'Standard'} × {item.quantity}
                </div>
              </div>
              <div className="font-bold tabular-nums shrink-0">{formatPkr(item.lineTotalPkr)}</div>
            </div>
          ))}
        </div>

        <div className="border-t border-[#E2E8F0] pt-4 space-y-1.5 text-sm">
          <div className="flex justify-between">
            <span className="text-slate-600">Subtotal</span>
            <span className="tabular-nums">{formatPkr(order.subtotalPkr)}</span>
          </div>
          {order.couponDiscountPkr > 0 && (
            <div className="flex justify-between text-[#16A34A]">
              <span>Coupon ({order.couponCode})</span>
              <span className="tabular-nums">-{formatPkr(order.couponDiscountPkr)}</span>
            </div>
          )}
          {(order.coinsDiscountPkr ?? 0) > 0 && (
            <div className="flex justify-between text-amber-700">
              <span>Kajufa Coins ({order.coinsApplied} coins)</span>
              <span className="tabular-nums">-{formatPkr(order.coinsDiscountPkr!)}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span className="text-slate-600">Shipping</span>
            <span className="tabular-nums">{order.shippingFeePkr === 0 ? 'Free' : formatPkr(order.shippingFeePkr)}</span>
          </div>
          <div className="flex justify-between text-base font-extrabold pt-2 border-t border-[#E2E8F0]">
            <span>Total Payable</span>
            <span className="text-[#F85606] tabular-nums">{formatPkr(order.totalPayablePkr)}</span>
          </div>
        </div>

        <div className="text-[11px] text-slate-500 text-center pt-2 border-t border-slate-100">
          Kajufa Support Email:{' '}
          <a
            href={`mailto:${settings.supportEmail || 'kajufaofficial@gmail.com'}?subject=${encodeURIComponent(`Help with Order ${order.orderNumber}`)}&body=${encodeURIComponent(`Assalam-o-Alaikum Kajufa, I need help with Order ${order.orderNumber}.`)}`}
            className="font-bold text-[#F85606] hover:underline"
          >
            {settings.supportEmail || 'kajufaofficial@gmail.com'}
          </a>
        </div>

        <div className="rounded-xl bg-gradient-to-r from-[#02233E] to-[#0A3352] text-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
          <div className="flex items-start gap-3">
            <div className="h-9 w-9 rounded-lg bg-[#F85606] text-white flex items-center justify-center shrink-0">
              <Gift className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs font-extrabold">Tease your friend — share your ORDERED card!</div>
              <div className="text-[11px] text-slate-300 mt-0.5">
                Customize your card message, colors, or hide the price before sharing on WhatsApp.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              const firstItem = items[0];
              const matched = firstItem ? products.find((p) => p.id === firstItem.productId) : undefined;
              const extra = items.length > 1 ? ` (+${items.length - 1} more)` : '';
              openFlexCard({
                mode: 'ordered_flex',
                title: `${firstItem?.titleSnapshot || matched?.title || order.orderNumber}${extra}`,
                imageUrl: firstItem?.imageSnapshot || matched?.images?.[0] || '',
                pricePkr: firstItem?.unitPricePkr ?? order.subtotalPkr,
                compareAtPricePkr: matched?.compareAtPricePkr,
                discountPercent: matched?.productDiscountPercent,
                orderNumber: order.orderNumber,
                categoryName: matched?.categoryName || 'Kajufa Order',
              });
            }}
            className="h-9 px-4 rounded-lg bg-[#F85606] hover:bg-[#EA580C] text-white text-xs font-extrabold whitespace-nowrap cursor-pointer shrink-0"
          >
            Create ORDERED Card
          </button>
        </div>

        <div className="flex flex-wrap justify-center gap-3 no-print">
          <button
            type="button"
            onClick={() => navigate('account')}
            className="px-5 py-2.5 rounded-lg bg-[#0F172A] text-white text-xs font-bold cursor-pointer"
          >
            Track My Orders
          </button>
          <button
            type="button"
            onClick={() => navigate('home')}
            className="px-5 py-2.5 rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A] text-xs font-bold cursor-pointer"
          >
            Continue Shopping
          </button>
        </div>
      </div>

      {/* Optional footer banner on order confirmation (policy safe) */}
      <NativePromoBanner
        enabled={settings.showNativeAdPlaceholders}
        eyebrow="Thank You for Shopping with Kajufa"
        title="Discover More Tech & Creator Accessories"
        subtitle="Check out our best-selling ring lights, tripods, and protective smartphone cases."
        ctaLabel="Explore Catalog"
        onAction={() => navigate('categories', { categorySlug: 'all', query: '' })}
      />
    </main>
  );
};
