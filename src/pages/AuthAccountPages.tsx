import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  Gift,
  Heart,
  HelpCircle,
  LogOut,
  Mail,
  MapPin,
  MessageCircle,
  Package,
  PackageCheck,
  RotateCcw,
  Search,
  Shield,
  Ticket,
  Trash2,
  Truck,
  User as UserIcon,
  X,
} from 'lucide-react';
import { doc, getDoc, getDocs, collection, query, setDoc, where } from 'firebase/firestore';
import { KajufaLogo } from '../components/BrandUI';
import { CoinsRewardBanner } from '../components/CoinsRewardBanner';
import { ProductCard } from '../components/ProductCard';
import { StructuredAddressField } from '../components/StructuredAddressField';
import {
  CopyVoucherCodeButton,
  VoucherTicketCard,
  isCouponExpired,
} from '../components/VoucherStrip';
import { useStore } from '../context/StoreContext';
import {
  OTHER_AREA_VALUE,
  composeStructuredAddress,
  getAreasForCity,
  parseStructuredAddress,
} from '../data/pakistanAreas';
import {
  ACCOUNT_DELETION_URL,
  ORDER_STATUS_META,
  PRIVACY_POLICY_URL,
  formatPkr,
  getUserReferralCode,
  isValidPakistanPhone,
  normalizePakistanPhone,
  sanitizeDocId,
  stripNullish,
} from '../lib/commerce';
import { db } from '../lib/firebase';
import type {
  OrderItemRecord,
  OrderRecord,
  OrderStatus,
  ReferralClaimRecord,
  ReturnRequestRecord,
  ShippingTier,
} from '../types/kajufa';

function toSupportEmailLink(email: string, subject?: string, body?: string): string {
  const addr = (email || 'kajufaofficial@gmail.com').trim();
  const params: string[] = [];
  if (subject) params.push(`subject=${encodeURIComponent(subject)}`);
  if (body) params.push(`body=${encodeURIComponent(body)}`);
  return params.length > 0 ? `mailto:${addr}?${params.join('&')}` : `mailto:${addr}`;
}

const TIMELINE_STEPS: Array<{ key: string; label: string; statuses: OrderStatus[] }> = [
  { key: 'placed', label: 'Order Placed', statuses: ['pending_verification', 'stock_checked', 'ordered_from_supplier', 'shipped', 'delivered'] },
  { key: 'verified', label: 'Stock Checked', statuses: ['stock_checked', 'ordered_from_supplier', 'shipped', 'delivered'] },
  { key: 'packed', label: 'Processing', statuses: ['ordered_from_supplier', 'shipped', 'delivered'] },
  { key: 'shipped', label: 'In Delivery', statuses: ['shipped', 'delivered'] },
  { key: 'delivered', label: 'Delivered', statuses: ['delivered'] },
];

const OrderProgressTimeline: React.FC<{ status: OrderStatus }> = ({ status }) => {
  if (status === 'cancelled' || status === 'returned') {
    return (
      <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-[#DC2626]">
        This order is marked as {ORDER_STATUS_META[status].label}. Contact email support if you need help.
      </div>
    );
  }
  return (
    <div className="flex items-center justify-between gap-1 pt-2 pb-1 overflow-x-auto no-scrollbar">
      {TIMELINE_STEPS.map((step, idx) => {
        const reached = step.statuses.includes(status);
        return (
          <div key={step.key} className="flex-1 min-w-[68px] flex flex-col items-center text-center relative">
            <div className="flex items-center w-full">
              <div
                className={`h-0.5 flex-1 ${
                  idx === 0 ? 'bg-transparent' : reached ? 'bg-[#16A34A]' : 'bg-slate-200'
                }`}
              />
              <div
                className={`h-5 w-5 rounded-full flex items-center justify-center shrink-0 text-[10px] font-bold ${
                  reached ? 'bg-[#16A34A] text-white' : 'bg-slate-200 text-slate-500'
                }`}
              >
                {reached ? '✓' : idx + 1}
              </div>
              <div
                className={`h-0.5 flex-1 ${
                  idx === TIMELINE_STEPS.length - 1
                    ? 'bg-transparent'
                    : TIMELINE_STEPS[idx + 1]?.statuses.includes(status)
                      ? 'bg-[#16A34A]'
                      : 'bg-slate-200'
                }`}
              />
            </div>
            <span className={`mt-1 text-[10px] font-semibold leading-tight ${reached ? 'text-[#0F172A]' : 'text-slate-400'}`}>
              {step.label}
            </span>
          </div>
        );
      })}
    </div>
  );
};

export const AuthPage: React.FC = () => {
  const {
    settings,
    user,
    profile,
    shippingZones,
    isProfileComplete,
    authBusy,
    authError,
    signInWithGoogle,
    updateMyProfile,
    consumePostAuthRedirect,
    navigate,
    toast,
  } = useStore();

  const [fullName, setFullName] = useState(profile?.fullName || user?.displayName || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [city, setCity] = useState(profile?.defaultCity || 'Lahore');
  const [area, setArea] = useState<string>(() => getAreasForCity(profile?.defaultCity || 'Lahore')[0] || OTHER_AREA_VALUE);
  const [customArea, setCustomArea] = useState('');
  const [fullAddress, setFullAddress] = useState('');
  const [landmark, setLandmark] = useState(profile?.defaultLandmark || '');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (profile) {
      setFullName((prev) => prev || profile.fullName || user?.displayName || '');
      setPhone((prev) => prev || profile.phone || '');
      const nextCity = profile.defaultCity || 'Lahore';
      setCity(nextCity);
      const parsed = parseStructuredAddress(nextCity, profile.defaultAddress || '');
      setArea(profile.defaultArea && getAreasForCity(nextCity).includes(profile.defaultArea) ? profile.defaultArea : parsed.area);
      setCustomArea(parsed.customArea);
      setFullAddress((prev) => prev || parsed.fullAddress);
      setLandmark((prev) => prev || profile.defaultLandmark || '');
    } else if (user?.displayName) {
      setFullName((prev) => prev || user.displayName || '');
    }
  }, [profile, user]);

  useEffect(() => {
    if (user && isProfileComplete) {
      const target = consumePostAuthRedirect() || 'account';
      navigate(target === 'auth' ? 'account' : target);
    }
  }, [consumePostAuthRedirect, isProfileComplete, navigate, user]);

  const handleCompleteProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (fullName.trim().length < 2) {
      setErrorMsg('Please enter your full name.');
      return;
    }
    const cleanedPhone = normalizePakistanPhone(phone);
    if (!isValidPakistanPhone(cleanedPhone)) {
      setErrorMsg('Enter an active Pakistani mobile number (03XX-XXXXXXX).');
      return;
    }
    if (area === OTHER_AREA_VALUE && customArea.trim().length < 2) {
      setErrorMsg('Please enter your area / colony / village name.');
      return;
    }
    if (fullAddress.trim().length < 6) {
      setErrorMsg('Please enter your complete house / street / block address.');
      return;
    }
    setSaving(true);
    try {
      const resolvedArea = (area === OTHER_AREA_VALUE ? customArea : area).trim();
      const composed = composeStructuredAddress(area, customArea, fullAddress);
      const matchedZone = shippingZones.find((z) =>
        z.cities.some((c) => c.toLowerCase() === city.toLowerCase())
      );
      await updateMyProfile({
        fullName: fullName.trim(),
        phone: cleanedPhone,
        defaultCity: city,
        defaultArea: resolvedArea,
        defaultRegion: matchedZone?.tier ?? 'standard',
        defaultAddress: composed.slice(0, 280),
        defaultLandmark: landmark.trim(),
      });
      toast('Account setup complete! You can now add items to cart and checkout.', 'success');
      const target = consumePostAuthRedirect() || 'home';
      navigate(target === 'auth' ? 'home' : target);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save your account details.');
    } finally {
      setSaving(false);
    }
  };

  const stepTwo = Boolean(user && !isProfileComplete);

  return (
    <main className="min-h-[75vh] flex items-center justify-center px-4 py-8 sm:py-12">
      <div className="w-full max-w-xl bg-white rounded-2xl border border-[#E2E8F0] shadow-sm overflow-hidden">
        {/* Top Brand Banner (Daraz-style onboarding) */}
        <div className="bg-gradient-to-r from-[#0F172A] via-[#1E293B] to-[#0F172A] px-6 py-5 text-white flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <KajufaLogo src={settings.logoUrl} size="md" />
            <div>
              <h1 className="font-display text-lg sm:text-xl font-extrabold leading-tight">
                {stepTwo ? 'Complete Your Kajufa Account' : 'Welcome to Kajufa Pakistan'}
              </h1>
              <p className="text-[11px] text-slate-300 mt-0.5">
                {stepTwo
                  ? 'Add your active phone & delivery address to unlock Cart & Checkout'
                  : 'Create your account to shop, add to cart, checkout & earn rewards'}
              </p>
            </div>
          </div>
        </div>

        {/* 2-Step Progress Indicator */}
        <div className="px-6 pt-4 pb-2 flex items-center gap-3 border-b border-slate-100 text-[11px] font-bold">
          <div className={`inline-flex items-center gap-1.5 ${stepTwo ? 'text-[#16A34A]' : 'text-[#F85606]'}`}>
            <span className={`h-5 w-5 rounded-full flex items-center justify-center text-[10px] ${stepTwo ? 'bg-[#16A34A] text-white' : 'bg-[#F85606] text-white'}`}>
              {stepTwo ? '✓' : '1'}
            </span>
            Verify Account
          </div>
          <div className={`h-0.5 flex-1 ${stepTwo ? 'bg-[#F85606]' : 'bg-slate-200'}`} />
          <div className={`inline-flex items-center gap-1.5 ${stepTwo ? 'text-[#F85606]' : 'text-slate-400'}`}>
            <span className={`h-5 w-5 rounded-full flex items-center justify-center text-[10px] ${stepTwo ? 'bg-[#F85606] text-white' : 'bg-slate-200 text-slate-500'}`}>
              2
            </span>
            Name, Phone &amp; Address
          </div>
        </div>

        <div className="p-6 sm:p-7">
          {!stepTwo ? (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-center">
                {[
                  { title: 'Easy Checkout', desc: 'Auto-filled COD orders' },
                  { title: 'Live Tracking', desc: 'Verified order updates' },
                  { title: 'Resell Option', desc: 'Separate verified wallet' },
                ].map((f) => (
                  <div key={f.title} className="rounded-xl bg-[#F5F6F8] border border-slate-200/70 p-3">
                    <div className="text-xs font-extrabold text-[#0F172A]">{f.title}</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">{f.desc}</div>
                  </div>
                ))}
              </div>

              {authError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-semibold text-[#DC2626] leading-relaxed">
                  {authError}
                </div>
              )}

              <button
                type="button"
                disabled={authBusy}
                onClick={signInWithGoogle}
                className="w-full h-12 rounded-xl bg-[#F85606] hover:bg-[#EA580C] disabled:opacity-70 text-white text-sm font-extrabold shadow-sm transition-colors cursor-pointer disabled:cursor-wait"
              >
                {authBusy ? 'Signing in...' : 'Create Account / Continue with Google'}
              </button>

              <p className="text-[11px] text-slate-500 text-center leading-relaxed">
                By continuing, you agree to Kajufa&rsquo;s{' '}
                <a
                  href={PRIVACY_POLICY_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#F85606] font-semibold hover:underline"
                >
                  Privacy Policy
                </a>
                . Note: Creating a shopping account does not create a reseller wallet automatically — you can activate one anytime inside Wallet.
              </p>

              <div className="text-center">
                <button
                  type="button"
                  onClick={() => navigate('home')}
                  className="text-xs font-semibold text-slate-500 hover:text-[#0F172A] cursor-pointer"
                >
                  Back to Browsing Products
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleCompleteProfile} className="space-y-4">
              {errorMsg && (
                <div className="rounded-lg bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-semibold text-[#DC2626]">
                  {errorMsg}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name *</label>
                  <input
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Muhammad Ali"
                    className="w-full h-10 px-3 rounded-lg border border-[#E2E8F0] text-sm focus:outline-none focus:border-[#F85606]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Active Phone Number *</label>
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
                fullAddress={fullAddress}
                onFullAddressChange={setFullAddress}
                landmark={landmark}
                onLandmarkChange={setLandmark}
              />

              <button
                type="submit"
                disabled={saving}
                className="w-full h-12 rounded-xl bg-[#F85606] hover:bg-[#EA580C] disabled:opacity-50 text-white text-sm font-extrabold shadow-sm cursor-pointer"
              >
                {saving ? 'Saving Account Details...' : 'Save & Activate My Account'}
              </button>
              <p className="text-[11px] text-slate-500 text-center">
                Your phone and address are kept private and used only for Cash on Delivery verification &amp; shipping.
              </p>
            </form>
          )}
        </div>
      </div>
    </main>
  );
};

type AccountTab = 'orders' | 'coupons' | 'refer' | 'track' | 'profile' | 'wishlist' | 'recent' | 'help';
type OrderSubFilter = 'all' | 'pending' | 'processing' | 'in_delivery' | 'delivered' | 'cancelled';

export const AccountPage: React.FC<{
  onViewReceipt: (order: OrderRecord, items: OrderItemRecord[]) => void;
}> = ({ onViewReceipt }) => {
  const {
    user,
    profile,
    isAdmin,
    settings,
    shippingZones,
    myOrders,
    products,
    cart,
    wishlist,
    collectedCoupons,
    publicCoupons,
    accountTabRequest,
    clearAccountTabRequest,
    recentlyViewed,
    navigate,
    logout,
    updateMyProfile,
    loadOrderItems,
    toggleWishlist,
    addToCart,
    toast,
  } = useStore();

  const [tab, setTab] = useState<AccountTab>(accountTabRequest ?? 'orders');
  const [orderFilter, setOrderFilter] = useState<OrderSubFilter>('all');
  const [expandedTrackId, setExpandedTrackId] = useState<string | null>(null);
  const [trackQuery, setTrackQuery] = useState('');

  useEffect(() => {
    if (accountTabRequest) {
      setTab(accountTabRequest);
      clearAccountTabRequest();
    }
  }, [accountTabRequest, clearAccountTabRequest]);

  // Auto-fill Delivery Profile Form
  const [fullName, setFullName] = useState(profile?.fullName || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [city, setCity] = useState(profile?.defaultCity || 'Lahore');
  const [area, setArea] = useState<string>(() => getAreasForCity(profile?.defaultCity || 'Lahore')[0] || OTHER_AREA_VALUE);
  const [customArea, setCustomArea] = useState('');
  const [region, setRegion] = useState<ShippingTier>(profile?.defaultRegion || 'standard');
  const [address, setAddress] = useState(profile?.defaultAddress || '');
  const [landmark, setLandmark] = useState(profile?.defaultLandmark || '');
  const [saving, setSaving] = useState(false);

  // Return / Exchange Request state
  const [returnTargetOrder, setReturnTargetOrder] = useState<OrderRecord | null>(null);
  const [returnReason, setReturnReason] = useState('Damaged item received');
  const [returnDetails, setReturnDetails] = useState('');
  const [submittingReturn, setSubmittingReturn] = useState(false);
  const [myReturns, setMyReturns] = useState<ReturnRequestRecord[]>([]);

  // Referral Invite & Earn state
  const [referralInput, setReferralInput] = useState('');
  const [myReferralClaim, setMyReferralClaim] = useState<ReferralClaimRecord | null>(null);
  const [claimingReferral, setClaimingReferral] = useState(false);

  const supportEmail = settings.supportEmail || 'kajufaofficial@gmail.com';
  const myReferralCode = user ? getUserReferralCode(user.uid) : '';

  useEffect(() => {
    if (!user) {
      setMyReturns([]);
      setMyReferralClaim(null);
      return;
    }
    let active = true;
    (async () => {
      try {
        const [retSnap, refSnap] = await Promise.all([
          getDocs(query(collection(db, 'return_requests'), where('userId', '==', user.uid))),
          getDoc(doc(db, 'referral_claims', user.uid)),
        ]);
        if (!active) return;
        setMyReturns(retSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ReturnRequestRecord, 'id'>) })));
        if (refSnap.exists()) {
          setMyReferralClaim({ id: refSnap.id, ...(refSnap.data() as Omit<ReferralClaimRecord, 'id'>) });
        }
      } catch {
        // non-fatal offline read
      }
    })();
    return () => {
      active = false;
    };
  }, [user]);

  useEffect(() => {
    if (profile) {
      const nextCity = profile.defaultCity || 'Lahore';
      const parsed = parseStructuredAddress(nextCity, profile.defaultAddress || '');
      setFullName(profile.fullName || '');
      setPhone(profile.phone || '');
      setCity(nextCity);
      setArea(profile.defaultArea && getAreasForCity(nextCity).includes(profile.defaultArea) ? profile.defaultArea : parsed.area);
      setCustomArea(parsed.customArea);
      setRegion(profile.defaultRegion || 'standard');
      setAddress(parsed.fullAddress || '');
      setLandmark(profile.defaultLandmark || '');
    }
  }, [profile]);

  const counts = useMemo(() => {
    return {
      all: myOrders.length,
      pending: myOrders.filter((o) => o.status === 'pending_verification' || o.status === 'stock_checked').length,
      processing: myOrders.filter((o) => o.status === 'ordered_from_supplier').length,
      in_delivery: myOrders.filter((o) => o.status === 'shipped').length,
      delivered: myOrders.filter((o) => o.status === 'delivered').length,
      cancelled: myOrders.filter((o) => o.status === 'cancelled' || o.status === 'returned').length,
    };
  }, [myOrders]);

  const filteredOrders = useMemo(() => {
    return myOrders.filter((o) => {
      if (orderFilter === 'pending') return o.status === 'pending_verification' || o.status === 'stock_checked';
      if (orderFilter === 'processing') return o.status === 'ordered_from_supplier';
      if (orderFilter === 'in_delivery') return o.status === 'shipped';
      if (orderFilter === 'delivered') return o.status === 'delivered';
      if (orderFilter === 'cancelled') return o.status === 'cancelled' || o.status === 'returned';
      return true;
    });
  }, [myOrders, orderFilter]);

  const trackedOrder = useMemo(() => {
    const q = trackQuery.trim().toLowerCase();
    if (!q) return null;
    return (
      myOrders.find(
        (o) =>
          o.orderNumber.toLowerCase() === q ||
          o.orderNumber.toLowerCase().includes(q) ||
          (o.trackingNumber && o.trackingNumber.toLowerCase().includes(q))
      ) ?? null
    );
  }, [myOrders, trackQuery]);

  if (!user) {
    return <AuthPage />;
  }

  const wishlistProducts = wishlist
    .map((id) => products.find((p) => p.id === id))
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  const recentProducts = recentlyViewed
    .map((id) => products.find((p) => p.id === id))
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  const myCouponRecords = collectedCoupons
    .map((code) => publicCoupons.find((c) => c.code.toUpperCase() === code.toUpperCase()))
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (area === OTHER_AREA_VALUE && customArea.trim().length < 2) {
      toast('Enter your area / colony name.', 'error');
      return;
    }
    setSaving(true);
    try {
      const resolvedArea = (area === OTHER_AREA_VALUE ? customArea : area).trim();
      const matched = shippingZones.find((z) =>
        z.cities.some((c) => c.toLowerCase() === city.toLowerCase())
      );
      await updateMyProfile({
        fullName,
        phone,
        defaultCity: city,
        defaultArea: resolvedArea,
        defaultRegion: matched?.tier ?? region,
        defaultAddress: composeStructuredAddress(area, customArea, address).slice(0, 280),
        defaultLandmark: landmark,
      });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not update profile', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyTracking = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast('Tracking number copied!', 'success');
    } catch {
      toast('Could not copy tracking number.', 'error');
    }
  };

  const handleSubmitReturnRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !returnTargetOrder) return;
    setSubmittingReturn(true);
    try {
      const reqId = sanitizeDocId(`ret-${returnTargetOrder.id}`);
      const nowIso = new Date().toISOString();
      const record: ReturnRequestRecord = {
        id: reqId,
        orderId: returnTargetOrder.id,
        orderNumber: returnTargetOrder.orderNumber,
        userId: user.uid,
        customerName: (profile?.fullName || returnTargetOrder.recipientName || user.displayName || 'Customer').slice(0, 100),
        phone: (profile?.phone || returnTargetOrder.phone || '').slice(0, 24),
        reason: returnReason.slice(0, 120),
        details: returnDetails.trim().slice(0, 800),
        status: 'pending',
        createdAt: nowIso,
      };
      await setDoc(doc(db, 'return_requests', reqId), stripNullish({ ...record }));
      setMyReturns((prev) => [record, ...prev.filter((r) => r.id !== reqId)]);
      toast(`Return request submitted for ${returnTargetOrder.orderNumber}`, 'success');
      setReturnTargetOrder(null);
      setReturnDetails('');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not submit return request.', 'error');
    } finally {
      setSubmittingReturn(false);
    }
  };

  const handleClaimReferral = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const clean = referralInput.trim().toUpperCase();
    if (!/^KJF-[A-Z0-9]{4,10}$/.test(clean)) {
      toast('Enter a valid Kajufa invite code (e.g. KJF-AB12CD).', 'error');
      return;
    }
    if (clean === myReferralCode) {
      toast('You cannot use your own referral code.', 'error');
      return;
    }
    setClaimingReferral(true);
    try {
      const nowIso = new Date().toISOString();
      const record: ReferralClaimRecord = {
        id: user.uid,
        claimantUserId: user.uid,
        claimantName: (profile?.fullName || user.displayName || 'Kajufa Member').slice(0, 100),
        referredByCode: clean,
        status: 'pending',
        createdAt: nowIso,
      };
      await setDoc(doc(db, 'referral_claims', user.uid), stripNullish({ ...record }));
      setMyReferralClaim(record);
      setReferralInput('');
      toast('Invite code saved! Bonus coins are added after your first delivered order.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not save referral code.', 'error');
    } finally {
      setClaimingReferral(false);
    }
  };

  const isAddressComplete = Boolean(profile?.fullName && profile?.phone && profile?.defaultAddress);

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 pb-16 space-y-5">
      {/* Top SHEIN-style Kajufa Coins & Daily Check-In Box */}
      <CoinsRewardBanner />

      {/* Header Card */}
      <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="h-12 w-12 rounded-xl bg-[#0F172A] text-white font-display font-bold text-lg flex items-center justify-center shrink-0">
            {(profile?.fullName || user.displayName || user.email || 'K')[0].toUpperCase()}
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-extrabold text-[#0F172A] truncate">
              {profile?.fullName || user.displayName || 'Kajufa Member'}
            </h1>
            <div className="text-xs text-slate-500 truncate">
              {user.email} <span aria-hidden="true">·</span> {isAdmin ? 'Owner / Admin' : 'Verified Customer'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isAdmin && (
            <button
              type="button"
              onClick={() => navigate('admin')}
              className="h-9 px-3.5 rounded-lg bg-[#F85606] hover:bg-[#EA580C] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Shield className="h-3.5 w-3.5" />
              Open Admin Dashboard
            </button>
          )}
          <button
            type="button"
            onClick={logout}
            className="h-9 px-3.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F172A] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </div>

      {/* Daraz-style Quick Order Status Tiles */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          {
            label: 'Pending / Checking',
            value: counts.pending + counts.processing,
            icon: <Clock className="h-4 w-4 text-amber-600" />,
            onClick: () => {
              setTab('orders');
              setOrderFilter('pending');
            },
          },
          {
            label: 'In Delivery',
            value: counts.in_delivery,
            icon: <Truck className="h-4 w-4 text-[#F85606]" />,
            onClick: () => {
              setTab('orders');
              setOrderFilter('in_delivery');
            },
          },
          {
            label: 'Delivered Orders',
            value: counts.delivered,
            icon: <PackageCheck className="h-4 w-4 text-[#16A34A]" />,
            onClick: () => {
              setTab('orders');
              setOrderFilter('delivered');
            },
          },
          {
            label: 'Saved Wishlist',
            value: wishlistProducts.length,
            icon: <Heart className="h-4 w-4 text-rose-500" />,
            onClick: () => setTab('wishlist'),
          },
        ].map((card) => (
          <button
            key={card.label}
            type="button"
            onClick={card.onClick}
            className="bg-white rounded-xl border border-[#E2E8F0] hover:border-[#F85606] p-4 text-left transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-500">{card.label}</span>
              {card.icon}
            </div>
            <div className="mt-1 text-2xl font-extrabold text-[#0F172A] tabular-nums">{card.value}</div>
          </button>
        ))}
      </div>

      {/* Auto-fill nudge if address is incomplete */}
      {!isAddressComplete && tab !== 'profile' && (
        <div className="bg-orange-50 border border-orange-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-[#0F172A]">
            <MapPin className="h-4 w-4 text-[#F85606] shrink-0" />
            <span>
              <strong>Save your delivery details</strong> once to auto-fill Name, Phone & Address on every order.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setTab('profile')}
            className="px-3 py-1.5 rounded-lg bg-[#F85606] text-white font-bold cursor-pointer"
          >
            Complete Profile
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex items-center gap-1 border-b border-[#E2E8F0] overflow-x-auto no-scrollbar">
        {[
          { id: 'orders', label: `My Orders (${myOrders.length})`, icon: <Package className="h-4 w-4" /> },
          { id: 'coupons', label: `My Coupons (${myCouponRecords.length})`, icon: <Ticket className="h-4 w-4" /> },
          { id: 'refer', label: 'Invite & Earn', icon: <Gift className="h-4 w-4" /> },
          { id: 'track', label: 'Track Order', icon: <Truck className="h-4 w-4" /> },
          { id: 'profile', label: 'Address Book', icon: <UserIcon className="h-4 w-4" /> },
          { id: 'wishlist', label: `Wishlist (${wishlistProducts.length})`, icon: <Heart className="h-4 w-4" /> },
          { id: 'recent', label: `Recently Viewed (${recentProducts.length})`, icon: <Eye className="h-4 w-4" /> },
          { id: 'help', label: 'Help & Policies', icon: <HelpCircle className="h-4 w-4" /> },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as AccountTab)}
            className={`px-3.5 py-3 text-xs font-bold border-b-2 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === t.id
                ? 'border-[#F85606] text-[#F85606]'
                : 'border-transparent text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      <div>
        {tab === 'orders' && (
          <div className="space-y-4">
            {/* Daraz-style order status filters */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              {[
                { id: 'all', label: `All (${counts.all})` },
                { id: 'pending', label: `Pending (${counts.pending})` },
                { id: 'processing', label: `Processing (${counts.processing})` },
                { id: 'in_delivery', label: `In Delivery (${counts.in_delivery})` },
                { id: 'delivered', label: `Delivered (${counts.delivered})` },
                { id: 'cancelled', label: `Cancelled/Returns (${counts.cancelled})` },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setOrderFilter(f.id as OrderSubFilter)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    orderFilter === f.id
                      ? 'bg-[#0F172A] text-white border-[#0F172A]'
                      : 'bg-white text-slate-600 border-[#E2E8F0] hover:border-slate-400'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {filteredOrders.length === 0 ? (
              <div className="bg-white rounded-xl border border-[#E2E8F0] p-10 text-center">
                <p className="text-sm text-slate-600">
                  {myOrders.length === 0
                    ? 'You have not placed any orders yet.'
                    : 'No orders in this status right now.'}
                </p>
                <button
                  type="button"
                  onClick={() => (myOrders.length === 0 ? navigate('home') : setOrderFilter('all'))}
                  className="mt-4 px-5 py-2.5 rounded-lg bg-[#F85606] text-white text-xs font-bold cursor-pointer"
                >
                  {myOrders.length === 0 ? 'Browse Store' : 'Show All Orders'}
                </button>
              </div>
            ) : (
              filteredOrders.map((order) => {
                const meta = ORDER_STATUS_META[order.status];
                const isExpanded = expandedTrackId === order.id;
                return (
                  <div
                    key={order.id}
                    className="bg-white rounded-xl border border-[#E2E8F0] p-4 sm:p-5 space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-extrabold text-[#0F172A]">{order.orderNumber}</span>
                          <span aria-hidden="true">·</span>
                          <span className={`font-bold ${meta.textClass}`}>
                            {order.customStatusText?.trim() || meta.label}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-500">{(order.createdAt || '').slice(0, 10)}</span>
                        </div>
                        <div className="mt-1 text-xs text-slate-600">
                          {order.itemCount} item(s) · {order.city} · {order.paymentMethod.replace('_', ' ').toUpperCase()}
                          {(order.coinsDiscountPkr ?? 0) > 0 && (
                            <span className="ml-2 text-amber-700 font-semibold">
                              · {order.coinsApplied} coins (-{formatPkr(order.coinsDiscountPkr!)})
                            </span>
                          )}
                        </div>
                        {order.customerStatusNote && (
                          <div className="mt-1.5 text-[11px] bg-orange-50 border border-orange-200/80 text-[#0F172A] px-2.5 py-1 rounded-lg">
                            <strong>Update:</strong> {order.customerStatusNote}
                          </div>
                        )}
                        {order.trackingNumber && (
                          <div className="mt-1 inline-flex items-center gap-1.5 text-xs font-mono text-[#0F172A] bg-slate-100 px-2 py-0.5 rounded">
                            Tracking: {order.trackingNumber}
                            <button
                              type="button"
                              onClick={() => void handleCopyTracking(order.trackingNumber!)}
                              className="text-slate-500 hover:text-[#F85606] cursor-pointer"
                              title="Copy tracking number"
                            >
                              <Copy className="h-3 w-3" />
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <span className="text-base font-extrabold text-[#0F172A] tabular-nums mr-1">
                          {formatPkr(order.totalPayablePkr)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setExpandedTrackId(isExpanded ? null : order.id)}
                          className="h-8 px-3 rounded-lg border border-[#F85606] text-[#F85606] hover:bg-orange-50 text-xs font-bold cursor-pointer"
                        >
                          {isExpanded ? 'Hide Tracking' : 'Track Order'}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const items = await loadOrderItems(order.id);
                            onViewReceipt(order, items);
                            navigate('order-confirmation', { orderId: order.id });
                          }}
                          className="h-8 px-3 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                        >
                          Receipt
                        </button>
                        {order.status === 'delivered' && (() => {
                          const existingRet = myReturns.find((r) => r.orderId === order.id);
                          return existingRet ? (
                            <span className="h-8 px-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold inline-flex items-center gap-1 capitalize">
                              <RotateCcw className="h-3 w-3" />
                              Return: {existingRet.status}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setReturnReason('Damaged item received');
                                setReturnDetails('');
                                setReturnTargetOrder(order);
                              }}
                              className="h-8 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[#0F172A] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Return
                            </button>
                          );
                        })()}
                        <a
                          href={toSupportEmailLink(
                            supportEmail,
                            `Order Update: ${order.orderNumber}`,
                            `Assalam-o-Alaikum Kajufa, I want an update on Order ${order.orderNumber}.`
                          )}
                          className="h-8 px-3 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1"
                        >
                          <Mail className="h-3.5 w-3.5" />
                          Help
                        </a>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="pt-2 border-t border-slate-100 space-y-2">
                        <OrderProgressTimeline status={order.status} />
                        <div className="text-[11px] text-slate-500">
                          Delivering to: <strong className="text-[#0F172A]">{order.recipientName}</strong> ({order.phone}) — {order.streetAddress}, {order.city}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {tab === 'coupons' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold text-[#0F172A]">My Collected Coupons</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tap any eligible coupon directly inside Checkout to apply your discount instantly.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate(cart.length > 0 ? 'checkout' : 'home')}
                className="h-9 px-4 rounded-lg bg-[#F85606] hover:bg-[#EA580C] text-white text-xs font-bold cursor-pointer"
              >
                {cart.length > 0 ? 'Use at Checkout' : 'Browse Products'}
              </button>
            </div>

            {myCouponRecords.length === 0 ? (
              <div className="bg-white rounded-xl border border-[#E2E8F0] p-10 text-center space-y-3">
                <Ticket className="h-10 w-10 text-slate-300 mx-auto" />
                <p className="text-sm font-semibold text-slate-700">No coupons collected yet</p>
                <p className="text-xs text-slate-500">
                  Go to the Home page and tap <strong>Collect</strong> on any Kajufa voucher to save it here.
                </p>
                <button
                  type="button"
                  onClick={() => navigate('home')}
                  className="px-5 py-2.5 rounded-lg bg-[#0F172A] text-white text-xs font-bold cursor-pointer"
                >
                  Find Vouchers on Home
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {myCouponRecords.map((coupon, idx) => {
                  const expired = isCouponExpired(coupon);
                  const firstOrderUsed =
                    coupon.firstOrderOnly && (profile?.completedOrdersCount ?? 0) > 0;
                  const unavailable = expired || firstOrderUsed;
                  const statusNote = expired
                    ? 'Expired'
                    : firstOrderUsed
                    ? 'Valid for first order only'
                    : coupon.eligibleCategorySlug === 'power-banks'
                    ? 'Valid on Power Banks category'
                    : 'Ready to apply at checkout';

                  return (
                    <VoucherTicketCard
                      key={coupon.id}
                      coupon={coupon}
                      index={idx}
                      dimmed={unavailable}
                      statusNote={statusNote}
                      actionSlot={
                        <div className="flex items-center gap-1.5">
                          <CopyVoucherCodeButton code={coupon.code} />
                          {!unavailable && (
                            <button
                              type="button"
                              onClick={() => navigate(cart.length > 0 ? 'checkout' : 'home')}
                              className="h-8 px-2.5 rounded-md bg-[#F85606] hover:bg-[#EA580C] text-white text-[11px] font-bold whitespace-nowrap cursor-pointer"
                            >
                              Use
                            </button>
                          )}
                        </div>
                      }
                    />
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'track' && (
          <div className="bg-white rounded-xl border border-[#E2E8F0] p-6 max-w-2xl space-y-5">
            <div>
              <h2 className="text-base font-extrabold text-[#0F172A]">Track Your Kajufa Order</h2>
              <p className="text-xs text-slate-500 mt-1">
                Enter your Order Number (e.g. KJF-...) or Courier Tracking Number to check live status.
              </p>
            </div>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={trackQuery}
                  onChange={(e) => setTrackQuery(e.target.value)}
                  placeholder="Enter order # or tracking #"
                  className="w-full h-10 pl-9 pr-3 rounded-lg border border-[#E2E8F0] text-sm font-mono uppercase focus:outline-none focus:border-[#F85606]"
                />
              </div>
            </div>

            {trackQuery.trim() && (
              trackedOrder ? (
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F5F6F8] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-mono font-extrabold text-sm text-[#0F172A]">
                        {trackedOrder.orderNumber}
                      </div>
                      <div className={`text-xs font-bold ${ORDER_STATUS_META[trackedOrder.status].textClass}`}>
                        {trackedOrder.customStatusText?.trim() || ORDER_STATUS_META[trackedOrder.status].label}
                      </div>
                    </div>
                    <div className="text-right text-xs">
                      <div className="font-bold text-[#0F172A] tabular-nums">
                        {formatPkr(trackedOrder.totalPayablePkr)}
                      </div>
                      <div className="text-slate-500">{trackedOrder.city}</div>
                    </div>
                  </div>
                  <OrderProgressTimeline status={trackedOrder.status} />
                  {trackedOrder.customerStatusNote && (
                    <div className="text-xs bg-white border border-orange-200 rounded-lg px-3 py-2 text-[#0F172A]">
                      <strong>Latest Order Update:</strong> {trackedOrder.customerStatusNote}
                    </div>
                  )}
                  {trackedOrder.trackingNumber && (
                    <div className="text-xs text-slate-700 font-mono">
                      Courier Tracking #: <strong>{trackedOrder.trackingNumber}</strong>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  No order found in your account matching &ldquo;{trackQuery}&rdquo;. Need help? Email us at{' '}
                  <a
                    href={toSupportEmailLink(
                      supportEmail,
                      `Track Order: ${trackQuery}`,
                      `Assalam-o-Alaikum Kajufa, please help track order ${trackQuery}.`
                    )}
                    className="font-bold text-[#F85606] hover:underline"
                  >
                    {supportEmail}
                  </a>
                  .
                </p>
              )
            )}

            {myOrders.length > 0 && !trackQuery.trim() && (
              <div className="pt-2 space-y-2">
                <div className="text-xs font-bold text-slate-500">Quick select recent order:</div>
                <div className="flex flex-wrap gap-2">
                  {myOrders.slice(0, 5).map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => setTrackQuery(o.orderNumber)}
                      className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] hover:border-[#F85606] text-xs font-mono font-semibold cursor-pointer"
                    >
                      {o.orderNumber}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'profile' && (
          <form onSubmit={handleSaveProfile} className="bg-white rounded-xl border border-[#E2E8F0] p-6 max-w-2xl space-y-4">
            <div>
              <h2 className="text-base font-extrabold text-[#0F172A]">Default Delivery Address & Auto-Fill Profile</h2>
              <p className="text-xs text-slate-500 mt-1">
                Everything saved here is automatically filled in whenever you checkout on Kajufa.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name *</label>
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Ali Raza"
                  className="w-full h-10 px-3 rounded-lg border border-[#E2E8F0] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Active Phone / WhatsApp *</label>
                <input
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="03XX-XXXXXXX"
                  className="w-full h-10 px-3 rounded-lg border border-[#E2E8F0] text-sm font-mono"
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
              fullAddress={address}
              onFullAddressChange={setAddress}
              landmark={landmark}
              onLandmarkChange={setLandmark}
            />
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 rounded-lg bg-[#F85606] hover:bg-[#EA580C] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Delivery Profile'}
              </button>
              {isAddressComplete && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#16A34A]">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Auto-fill ready for checkout
                </span>
              )}
            </div>
          </form>
        )}

        {tab === 'wishlist' && (
          wishlistProducts.length === 0 ? (
            <div className="bg-white rounded-xl border border-[#E2E8F0] p-10 text-center text-sm text-slate-500">
              Your wishlist is empty. Tap the heart on any product to save it here.
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5 sm:gap-5">
              {wishlistProducts.map((p) => (
                <ProductCard
                  key={p.id}
                  product={p}
                  isWishlisted
                  onOpen={(id) => navigate('product', { productId: id })}
                  onToggleWishlist={toggleWishlist}
                  onQuickAdd={(item) => addToCart(item)}
                />
              ))}
            </div>
          )
        )}

        {tab === 'recent' && (
          recentProducts.length === 0 ? (
            <div className="bg-white rounded-xl border border-[#E2E8F0] p-10 text-center text-sm text-slate-500">
              Products you browse will appear here so you can easily find them again.
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5 sm:gap-5">
              {recentProducts.map((p) => (
                <ProductCard
                  key={p.id}
                  product={p}
                  isWishlisted={wishlist.includes(p.id)}
                  onOpen={(id) => navigate('product', { productId: id })}
                  onToggleWishlist={toggleWishlist}
                  onQuickAdd={(item) => addToCart(item)}
                />
              ))}
            </div>
          )
        )}

        {tab === 'refer' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-4xl">
            <div className="bg-white rounded-2xl border border-[#E2E8F0] p-6 space-y-4">
              <div className="flex items-center gap-2.5">
                <span className="h-10 w-10 rounded-xl bg-orange-50 border border-orange-200 flex items-center justify-center text-[#F85606]">
                  <Gift className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-base font-extrabold text-[#0F172A]">Invite Friends & Earn Coins</h2>
                  <p className="text-xs text-slate-500">Share your code — earn bonus Kajufa Coins after their first delivered order.</p>
                </div>
              </div>

              <div className="rounded-xl bg-[#F5F6F8] border border-dashed border-slate-300 px-4 py-3 flex items-center justify-between gap-3">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Your Invite Code</div>
                  <div className="font-mono text-xl font-black text-[#0F172A] tracking-wider">{myReferralCode}</div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(myReferralCode);
                      toast(`Copied invite code ${myReferralCode}`, 'success');
                    } catch {
                      toast('Could not copy invite code', 'error');
                    }
                  }}
                  className="h-9 px-3.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </button>
              </div>

              <a
                href={`https://wa.me/?text=${encodeURIComponent(`Shop affordable tech & accessories with Cash on Delivery on Kajufa Pakistan! Use my invite code ${myReferralCode} after signing in: ${typeof window !== 'undefined' ? window.location.origin : ''}`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="h-10 w-full rounded-lg bg-[#16A34A] hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-2"
              >
                <MessageCircle className="h-4 w-4" />
                Share Invite on WhatsApp
              </a>
            </div>

            <div className="bg-white rounded-2xl border border-[#E2E8F0] p-6 space-y-4">
              <h2 className="text-base font-extrabold text-[#0F172A]">Have a Friend&rsquo;s Invite Code?</h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                Enter your friend&rsquo;s Kajufa code once. Our team verifies and credits bonus coins when your first order is delivered.
              </p>
              {myReferralClaim ? (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-xs text-emerald-900 space-y-1">
                  <div className="font-bold inline-flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 text-[#16A34A]" />
                    Code applied: <span className="font-mono">{myReferralClaim.referredByCode}</span>
                  </div>
                  <div className="text-emerald-700 capitalize">Status: {myReferralClaim.status}</div>
                </div>
              ) : (
                <form onSubmit={handleClaimReferral} className="space-y-3">
                  <input
                    value={referralInput}
                    onChange={(e) => setReferralInput(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))}
                    placeholder="e.g. KJF-AB12CD"
                    className="w-full h-10 px-3 rounded-lg border border-[#E2E8F0] text-sm font-mono uppercase"
                  />
                  <button
                    type="submit"
                    disabled={claimingReferral || !referralInput.trim()}
                    className="h-10 px-5 rounded-lg bg-[#F85606] hover:bg-[#EA580C] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                  >
                    {claimingReferral ? 'Saving...' : 'Apply Invite Code'}
                  </button>
                </form>
              )}
            </div>
          </div>
        )}

        {tab === 'help' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-4xl">
            <div className="bg-white rounded-xl border border-[#E2E8F0] p-6 space-y-3">
              <h2 className="text-base font-extrabold text-[#0F172A]">Email Customer Support</h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                Questions about your order, delivery status, Cash on Delivery, or returns? Email our support team directly.
              </p>
              <div className="text-base sm:text-lg font-mono font-extrabold text-[#0F172A] break-all">{supportEmail}</div>
              <a
                href={toSupportEmailLink(
                  supportEmail,
                  'Kajufa Support Request',
                  'Assalam-o-Alaikum Kajufa Support, I need assistance.'
                )}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#F85606] hover:bg-[#EA580C] text-white text-xs font-bold"
              >
                <Mail className="h-4 w-4" />
                Email Support Now
              </a>
            </div>

            <div className="bg-white rounded-xl border border-[#E2E8F0] p-6 space-y-3 text-xs text-slate-600">
              <h2 className="text-base font-extrabold text-[#0F172A]">Delivery & Return Policy</h2>
              <p>{settings.returnPolicySummary}</p>
              <p>
                Free nationwide delivery on orders above{' '}
                <strong className="text-[#0F172A]">{formatPkr(settings.freeShippingThresholdPkr)}</strong>.
              </p>
              <div className="pt-2 space-y-1 border-t border-slate-100">
                {shippingZones.filter((z) => z.isActive).map((z) => (
                  <div key={z.id} className="flex justify-between gap-2">
                    <span className="font-semibold text-[#0F172A]">{z.name}</span>
                    <span className="text-slate-500 shrink-0">{z.estimatedDays}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="md:col-span-2 bg-white rounded-xl border border-[#E2E8F0] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-base font-extrabold text-[#0F172A]">Privacy Policy & Account Deletion</h2>
                <p className="text-xs text-slate-600">
                  Review how Kajufa handles your information or submit a permanent account deletion request at any time.
                </p>
              </div>
              <div className="flex flex-wrap gap-2 shrink-0">
                <a
                  href={PRIVACY_POLICY_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-9 px-4 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-bold text-[#0F172A] inline-flex items-center gap-1.5"
                >
                  Privacy Policy
                  <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
                </a>
                <a
                  href={ACCOUNT_DELETION_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-9 px-4 rounded-lg border border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-xs font-bold text-[#DC2626] inline-flex items-center gap-1.5"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Account
                </a>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Return / Exchange Request Modal */}
      {returnTargetOrder && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitReturnRequest}
            className="bg-white rounded-2xl border border-[#E2E8F0] max-w-md w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-extrabold text-[#0F172A]">Return / Exchange Request</h3>
                <p className="text-xs text-slate-500 mt-0.5 font-mono">{returnTargetOrder.orderNumber}</p>
              </div>
              <button
                type="button"
                onClick={() => setReturnTargetOrder(null)}
                aria-label="Close return modal"
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Reason *</label>
              <select
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#E2E8F0] bg-white text-sm"
              >
                <option value="Damaged item received">Damaged item received</option>
                <option value="Defective / not working">Defective / not working</option>
                <option value="Wrong item or variant sent">Wrong item or variant sent</option>
                <option value="Missing part or accessory">Missing part or accessory</option>
                <option value="Exchange for different variant">Exchange for different variant</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Details (optional)</label>
              <textarea
                rows={3}
                value={returnDetails}
                onChange={(e) => setReturnDetails(e.target.value)}
                placeholder="Describe the issue briefly. Please keep your unboxing video ready for fast approval."
                className="w-full p-3 rounded-lg border border-[#E2E8F0] text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <a
                href={toSupportEmailLink(
                  supportEmail,
                  `Return/Exchange Request: Order ${returnTargetOrder.orderNumber}`,
                  `Assalam-o-Alaikum Kajufa, I want to request a return/exchange for Order ${returnTargetOrder.orderNumber}. Reason: ${returnReason}. ${returnDetails}`
                )}
                className="text-xs font-bold text-[#F85606] hover:underline inline-flex items-center gap-1"
              >
                <Mail className="h-3.5 w-3.5" />
                Send Video/Details via Email
              </a>
              <button
                type="submit"
                disabled={submittingReturn}
                className="h-10 px-5 rounded-lg bg-[#F85606] hover:bg-[#EA580C] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                {submittingReturn ? 'Submitting...' : 'Submit Request'}
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
};
