import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { INITIAL_CATEGORIES, INITIAL_PUBLIC_PRODUCTS } from '../data/markazCatalog';
import { createRotationSeed, rotateProductsDiversified } from '../lib/catalogRotation';
import {
  ADMIN_EMAIL,
  DEFAULT_COUPONS,
  DEFAULT_SHIPPING_ZONES,
  DEFAULT_STORE_SETTINGS,
  FLAT_DELIVERY_CHARGE_PKR,
  calculateDarazShipping,
  isCouponPastExpiry,
  isValidPakistanPhone,
  normalizePakistanPhone,
  resolveCatalogLimit,
  sanitizeDocId,
  stripNullish,
  validateAndApplyCoupon,
} from '../lib/commerce';
import {
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  testFirestoreConnection,
} from '../lib/firebase';
import {
  COIN_VALUE_PKR,
  WELCOME_BONUS_COINS,
  calculateSafeCoinRedemption,
  getNextCheckInInfo,
} from '../lib/coins';
import type {
  AppRoute,
  CartEntry,
  CatalogProduct,
  CategoryRecord,
  CoinTransaction,
  CoinWallet,
  CouponRecord,
  OrderItemRecord,
  OrderRecord,
  PaymentMethod,
  ShippingZone,
  StoreSettings,
  UserProfile,
} from '../types/kajufa';

interface ToastMsg {
  id: number;
  text: string;
  tone: 'success' | 'error' | 'info';
}

interface PlaceOrderInput {
  recipientName: string;
  phone: string;
  city: string;
  streetAddress: string;
  landmark: string;
  paymentMethod: PaymentMethod;
  paymentProofUrl?: string;
  couponCode?: string;
  coinsToApply?: number;
}

interface PlaceResellerOrderInput {
  product: CatalogProduct;
  variantId?: string;
  qty: number;
  resellerProfitPkr: number;
  customerName: string;
  customerPhone: string;
  city: string;
  streetAddress: string;
  landmark?: string;
}

interface StoreContextValue {
  route: AppRoute;
  activeProductId: string | null;
  activeCategorySlug: string;
  searchQuery: string;
  activeOrderId: string | null;
  navigate: (route: AppRoute, opts?: { productId?: string; categorySlug?: string; query?: string; orderId?: string }) => void;
  setSearchQuery: (q: string) => void;
  setActiveCategorySlug: (slug: string) => void;

  bootLoading: boolean;
  authReady: boolean;
  user: User | null;
  profile: UserProfile | null;
  isAdmin: boolean;
  isProfileComplete: boolean;
  postAuthRedirect: AppRoute | null;
  consumePostAuthRedirect: () => AppRoute | null;
  requireAccountReady: (actionLabel?: string, redirectBackTo?: AppRoute) => boolean;
  authBusy: boolean;
  authError: string | null;
  clearAuthError: () => void;
  signInWithGoogle: () => Promise<boolean>;
  logout: () => Promise<void>;
  updateMyProfile: (patch: Partial<Pick<UserProfile, 'fullName' | 'phone' | 'defaultCity' | 'defaultArea' | 'defaultRegion' | 'defaultAddress' | 'defaultLandmark'>>) => Promise<void>;

  settings: StoreSettings;
  categories: CategoryRecord[];
  products: CatalogProduct[];
  shippingZones: ShippingZone[];
  publicCoupons: CouponRecord[];
  catalogFromFirestore: boolean;
  refreshPublicCatalog: () => Promise<void>;
  shuffleProducts: () => void;

  cart: CartEntry[];
  cartCount: number;
  cartSubtotalPkr: number;
  addToCart: (product: CatalogProduct, variantId?: string, qty?: number) => void;
  updateCartQty: (key: string, qty: number) => void;
  removeFromCart: (key: string) => void;
  clearCart: () => void;

  wishlist: string[];
  toggleWishlist: (productId: string) => void;
  collectedCoupons: string[];
  collectCoupon: (code: string) => Promise<boolean>;
  accountTabRequest: 'orders' | 'coupons' | 'track' | 'profile' | 'wishlist' | 'recent' | 'help' | null;
  openAccountCoupons: () => void;
  clearAccountTabRequest: () => void;
  recentlyViewed: string[];
  markViewed: (productId: string) => void;

  myOrders: OrderRecord[];
  loadMyOrders: () => Promise<void>;
  loadOrderItems: (orderId: string) => Promise<OrderItemRecord[]>;
  validateCouponByCode: (code: string) => Promise<{
    valid: boolean;
    reason?: string;
    code?: string;
    description?: string;
    discountAmountPkr: number;
  }>;
  placeCustomerOrder: (input: PlaceOrderInput) => Promise<{ order: OrderRecord; items: OrderItemRecord[] }>;
  placeResellerOrder: (input: PlaceResellerOrderInput) => Promise<{ order: OrderRecord; items: OrderItemRecord[] }>;

  toast: (text: string, tone?: 'success' | 'error' | 'info') => void;

  coinWallet: CoinWallet | null;
  coinTransactions: CoinTransaction[];
  checkingIn: boolean;
  performDailyCheckIn: () => Promise<void>;
}

const StoreContext = createContext<StoreContextValue | null>(null);

const CART_KEY = 'kajufa_guest_cart_v1';
const WISHLIST_KEY = 'kajufa_wishlist_v1';
const RECENT_KEY = 'kajufa_recent_v1';
const COLLECTED_COUPONS_KEY = 'kajufa_collected_coupons_v1';
const DEFAULT_COUPONS_SYNCED_KEY = 'kajufa_default_coupons_synced_v1';
const FLAT_DELIVERY_SYNCED_KEY = 'kajufa_flat_delivery_99_v1';
const CSV_BATCH_SYNCED_KEY = 'kajufa_csv_2026_12_26_synced_v1';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [route, setRoute] = useState<AppRoute>('home');
  const [activeProductId, setActiveProductId] = useState<string | null>(null);
  const [activeCategorySlug, setActiveCategorySlug] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeOrderId, setActiveOrderId] = useState<string | null>(null);

  const [bootLoading, setBootLoading] = useState(true);
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);

  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_STORE_SETTINGS);
  const [categories, setCategories] = useState<CategoryRecord[]>(
    INITIAL_CATEGORIES.map((c) => ({ ...c, isActive: true }))
  );
  const [rawProducts, setRawProducts] = useState<CatalogProduct[]>(INITIAL_PUBLIC_PRODUCTS);
  const [rotationSeed, setRotationSeed] = useState<number>(() => createRotationSeed());
  const products = useMemo(
    () => rotateProductsDiversified(rawProducts, rotationSeed),
    [rawProducts, rotationSeed]
  );
  const lastRotatedAtRef = useRef<number>(Date.now());
  const routeRef = useRef<AppRoute>(route);
  routeRef.current = route;
  const shuffleProducts = useCallback(() => {
    lastRotatedAtRef.current = Date.now();
    setRotationSeed((prev) => {
      let next = createRotationSeed();
      if (next === prev) next = (prev % 2147483645) + 2;
      return next;
    });
  }, []);
  useEffect(() => {
    const ROTATE_COOLDOWN_MS = 10 * 60 * 1000;
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      const r = routeRef.current;
      if (r !== 'home' && r !== 'categories' && r !== 'search' && r !== 'resell') return;
      if (Date.now() - lastRotatedAtRef.current >= ROTATE_COOLDOWN_MS) {
        shuffleProducts();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [shuffleProducts]);
  const [shippingZones, setShippingZones] = useState<ShippingZone[]>(DEFAULT_SHIPPING_ZONES);
  const [publicCoupons, setPublicCoupons] = useState<CouponRecord[]>(DEFAULT_COUPONS);
  const [catalogFromFirestore, setCatalogFromFirestore] = useState(false);

  const [cart, setCart] = useState<CartEntry[]>(() => readJson<CartEntry[]>(CART_KEY, []));
  const [wishlist, setWishlist] = useState<string[]>(() => readJson<string[]>(WISHLIST_KEY, []));
  const [collectedCoupons, setCollectedCoupons] = useState<string[]>(() =>
    readJson<string[]>(COLLECTED_COUPONS_KEY, []).map((c) => String(c).trim().toUpperCase()).filter(Boolean)
  );
  const [accountTabRequest, setAccountTabRequest] = useState<
    'orders' | 'coupons' | 'track' | 'profile' | 'wishlist' | 'recent' | 'help' | null
  >(null);
  const [recentlyViewed, setRecentlyViewed] = useState<string[]>(() => readJson<string[]>(RECENT_KEY, []));
  const [myOrders, setMyOrders] = useState<OrderRecord[]>([]);
  const [coinWallet, setCoinWallet] = useState<CoinWallet | null>(null);
  const [coinTransactions, setCoinTransactions] = useState<CoinTransaction[]>([]);
  const [checkingIn, setCheckingIn] = useState(false);
  const [postAuthRedirect, setPostAuthRedirect] = useState<AppRoute | null>(null);
  const [toasts, setToasts] = useState<ToastMsg[]>([]);

  const isAdmin = useMemo(() => {
    if (!user || !user.emailVerified || !user.email) return false;
    const activeOwnerEmail = (settings.ownerEmail || ADMIN_EMAIL).trim().toLowerCase();
    return user.email.trim().toLowerCase() === activeOwnerEmail;
  }, [settings.ownerEmail, user]);

  const isProfileComplete = useMemo(() => {
    if (!user || !profile) return false;
    const hasName = (profile.fullName || '').trim().length >= 2;
    const hasPhone = isValidPakistanPhone(profile.phone || '');
    const hasCity = (profile.defaultCity || '').trim().length >= 2;
    const hasAddress = (profile.defaultAddress || '').trim().length >= 6;
    return hasName && hasPhone && hasCity && hasAddress;
  }, [profile, user]);

  const toast = useCallback((text: string, tone: 'success' | 'error' | 'info' = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-2), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  const navigate = useCallback(
    (
      nextRoute: AppRoute,
      opts?: { productId?: string; categorySlug?: string; query?: string; orderId?: string }
    ) => {
      if (opts?.productId !== undefined) setActiveProductId(opts.productId);
      if (opts?.categorySlug !== undefined) setActiveCategorySlug(opts.categorySlug);
      if (opts?.query !== undefined) setSearchQuery(opts.query);
      if (opts?.orderId !== undefined) setActiveOrderId(opts.orderId);
      setRoute(nextRoute);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    []
  );

  const consumePostAuthRedirect = useCallback(() => {
    const target = postAuthRedirect;
    setPostAuthRedirect(null);
    return target;
  }, [postAuthRedirect]);

  const requireAccountReady = useCallback(
    (actionLabel = 'continue', redirectBackTo?: AppRoute) => {
      if (!user) {
        setPostAuthRedirect(redirectBackTo ?? route);
        toast(`Please create your Kajufa account to ${actionLabel}.`, 'info');
        navigate('auth');
        return false;
      }
      if (!isProfileComplete) {
        setPostAuthRedirect(redirectBackTo ?? route);
        toast(`Complete your name, phone & address to ${actionLabel}.`, 'info');
        navigate('auth');
        return false;
      }
      return true;
    },
    [isProfileComplete, navigate, route, toast, user]
  );

  // Persist guest preferences locally
  useEffect(() => {
    try {
      window.localStorage.setItem(CART_KEY, JSON.stringify(cart));
    } catch {
      // ignore storage errors
    }
  }, [cart]);

  useEffect(() => {
    try {
      window.localStorage.setItem(WISHLIST_KEY, JSON.stringify(wishlist));
    } catch {
      // ignore
    }
  }, [wishlist]);

  useEffect(() => {
    try {
      window.localStorage.setItem(RECENT_KEY, JSON.stringify(recentlyViewed));
    } catch {
      // ignore
    }
  }, [recentlyViewed]);

  useEffect(() => {
    try {
      window.localStorage.setItem(COLLECTED_COUPONS_KEY, JSON.stringify(collectedCoupons));
    } catch {
      // ignore
    }
  }, [collectedCoupons]);

  // Public catalog fetch (reads catalog_products ONLY — zero supplier costs)
  const refreshPublicCatalog = useCallback(async (): Promise<void> => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return;
    }
    try {
      // Fetch lightweight config docs first so a slow/offline link doesn't saturate with a 500-doc burst.
      const [settingsSnap, catSnap, zoneSnap] = await Promise.all([
        getDoc(doc(db, 'store_settings', 'main')),
        getDocs(query(collection(db, 'categories'), where('isActive', '==', true), limit(40))),
        getDocs(query(collection(db, 'shipping_zones'), where('isActive', '==', true), limit(20))),
      ]);

      let activeCatalogLimit = resolveCatalogLimit(DEFAULT_STORE_SETTINGS.maxCatalogProducts);
      if (settingsSnap.exists()) {
        const remote = settingsSnap.data() as Partial<StoreSettings>;
        const email =
          remote.supportEmail && remote.supportEmail.includes('@')
            ? remote.supportEmail.trim()
            : 'kajufaofficial@gmail.com';
        activeCatalogLimit = resolveCatalogLimit(remote.maxCatalogProducts);
        setSettings({
          ...DEFAULT_STORE_SETTINGS,
          ...remote,
          maxCatalogProducts: activeCatalogLimit,
          supportPhone: '',
          supportEmail: email,
        });
      }
      if (!catSnap.empty) {
        const list = catSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CategoryRecord, 'id'>) }));
        list.sort((a, b) => a.sortOrder - b.sortOrder);
        setCategories(list);
      }
      if (!zoneSnap.empty) {
        setShippingZones(zoneSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ShippingZone, 'id'>) })));
      }

      const prodSnap = await getDocs(
        query(collection(db, 'catalog_products'), where('isActive', '==', true), limit(activeCatalogLimit))
      );
      if (!prodSnap.empty) {
        const list = prodSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CatalogProduct, 'id'>) }));
        setRawProducts(list);
        setCatalogFromFirestore(true);
      } else {
        setRawProducts(INITIAL_PUBLIC_PRODUCTS);
        setCatalogFromFirestore(false);
      }

      // Sync active storefront coupons separately so new Admin coupons show up immediately
      try {
        const couponSnap = await getDocs(
          query(collection(db, 'coupons'), where('isActive', '==', true), limit(50))
        );
        if (!couponSnap.empty) {
          const list = couponSnap.docs
            .map((d) => ({
              id: d.id,
              ...(d.data() as Omit<CouponRecord, 'id'>),
            }))
            .filter((c) => !isCouponPastExpiry(c));
          setPublicCoupons(list);
        } else {
          setPublicCoupons(DEFAULT_COUPONS.filter((c) => !isCouponPastExpiry(c)));
        }
      } catch (couponErr) {
        console.warn('Public coupons sync warning:', couponErr);
      }
    } catch (err) {
      // Keep bundled public catalog usable even on transient network / offline errors
      console.warn('Public catalog sync warning:', err);
    }
  }, []);

  // One-time admin sync: ensure default vouchers exist in Firestore alongside custom coupons
  useEffect(() => {
    if (!authReady || !isAdmin) return;
    try {
      if (window.localStorage.getItem(DEFAULT_COUPONS_SYNCED_KEY) === '1') return;
    } catch {
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const snap = await getDocs(query(collection(db, 'coupons'), limit(150)));
        if (cancelled) return;
        const existingCodes = new Set(
          snap.docs.map((d) => String(d.data()?.code || d.id).trim().toUpperCase())
        );
        const missing = DEFAULT_COUPONS.filter((c) => !existingCodes.has(c.code.toUpperCase()));
        if (missing.length > 0) {
          const nowIso = new Date().toISOString();
          const wb = writeBatch(db);
          missing.forEach((c) => {
            const docId = c.code.toUpperCase();
            wb.set(doc(db, 'coupons', docId), stripNullish({ ...c, id: docId, code: docId, updatedAt: nowIso }));
          });
          await wb.commit();
          if (cancelled) return;
          try {
            window.localStorage.setItem(DEFAULT_COUPONS_SYNCED_KEY, '1');
          } catch {
            // ignore
          }
          await refreshPublicCatalog();
          toast(`Default vouchers (${missing.map((m) => m.code).join(', ')}) added & live!`, 'success');
        } else {
          try {
            window.localStorage.setItem(DEFAULT_COUPONS_SYNCED_KEY, '1');
          } catch {
            // ignore
          }
        }
      } catch (err) {
        console.warn('Default coupons sync warning:', err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authReady, isAdmin, refreshPublicCatalog, toast]);

  // One-time admin sync: set flat Rs. 99 delivery zones, disable free-shipping threshold, and clear freeDelivery on existing products
  useEffect(() => {
    if (!authReady || !isAdmin) return;
    try {
      if (window.localStorage.getItem(FLAT_DELIVERY_SYNCED_KEY) === '1') return;
    } catch {
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const nowIso = new Date().toISOString();
        const wb = writeBatch(db);
        DEFAULT_SHIPPING_ZONES.forEach((zone) => {
          wb.set(
            doc(db, 'shipping_zones', zone.id),
            stripNullish({
              ...zone,
              baseFeePkr: FLAT_DELIVERY_CHARGE_PKR,
              addonItemFeePkr: 0,
              perKgFeePkr: 0,
              updatedAt: nowIso,
            })
          );
        });
        const settingsRef = doc(db, 'store_settings', 'main');
        const settingsSnap = await getDoc(settingsRef);
        if (settingsSnap.exists()) {
          wb.update(settingsRef, { freeShippingThresholdPkr: 0, updatedAt: nowIso });
        }
        await wb.commit();

        // Update any existing products marked freeDelivery: true -> false
        const freeSnap = await getDocs(
          query(collection(db, 'catalog_products'), where('freeDelivery', '==', true), limit(500))
        );
        if (!freeSnap.empty && !cancelled) {
          const docs = freeSnap.docs;
          for (let i = 0; i < docs.length; i += 400) {
            const chunk = docs.slice(i, i + 400);
            const pb = writeBatch(db);
            chunk.forEach((d) => {
              pb.update(d.ref, { freeDelivery: false, updatedAt: nowIso });
            });
            await pb.commit();
          }
        }

        if (cancelled) return;
        try {
          window.localStorage.setItem(FLAT_DELIVERY_SYNCED_KEY, '1');
        } catch {
          // ignore
        }
        await refreshPublicCatalog();
      } catch (err) {
        console.warn('Flat Rs. 99 delivery sync warning:', err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authReady, isAdmin, refreshPublicCatalog]);

  // One-time admin sync: upload any missing categories/products from the 2026-12-24 CSV import batch
  useEffect(() => {
    if (!authReady || !isAdmin) return;
    try {
      if (window.localStorage.getItem(CSV_BATCH_SYNCED_KEY) === '1') return;
    } catch {
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const syncLimit = resolveCatalogLimit(settings.maxCatalogProducts);
        const [catSnap, prodSnap, adminSeedMod] = await Promise.all([
          getDocs(query(collection(db, 'categories'), limit(60))),
          getDocs(query(collection(db, 'catalog_products'), limit(syncLimit))),
          import('../data/adminMarkazSeed'),
        ]);
        if (cancelled) return;

        const existingCatIds = new Set(catSnap.docs.map((d) => d.id));
        const existingProdIds = new Set(prodSnap.docs.map((d) => d.id));
        const existingSkus = new Set(
          prodSnap.docs.map((d) => String(d.data()?.sku || '').toLowerCase()).filter(Boolean)
        );
        const nowIso = new Date().toISOString();

        const missingCats = INITIAL_CATEGORIES.filter((c) => !existingCatIds.has(c.id));
        if (missingCats.length > 0) {
          const cb = writeBatch(db);
          missingCats.forEach((cat) => {
            cb.set(doc(db, 'categories', cat.id), stripNullish({ ...cat, isActive: true, updatedAt: nowIso }));
          });
          await cb.commit();
        }

        const missingProds = INITIAL_PUBLIC_PRODUCTS.filter(
          (p) => !existingProdIds.has(p.id) && !existingSkus.has(p.sku.toLowerCase())
        );
        let added = 0;
        for (let i = 0; i < missingProds.length; i += 20) {
          if (cancelled) return;
          const chunk = missingProds.slice(i, i + 20);
          const bx = writeBatch(db);
          chunk.forEach((prod) => {
            bx.set(
              doc(db, 'catalog_products', prod.id),
              stripNullish({
                ...prod,
                title: prod.title.slice(0, 180),
                slug: prod.slug ? prod.slug.slice(0, 180).replace(/-+$/, '') : undefined,
                shortDescription: prod.shortDescription ? prod.shortDescription.slice(0, 320) : undefined,
                description: prod.description ? prod.description.slice(0, 4000) : undefined,
                lastVerifiedAt: nowIso,
                updatedAt: nowIso,
              })
            );
            const internal = adminSeedMod.ADMIN_INITIAL_INTERNAL_COSTS[prod.id];
            if (internal) {
              bx.set(doc(db, 'product_internals', prod.id), stripNullish({ ...internal, updatedAt: nowIso }));
            }
          });
          await bx.commit();
          added += chunk.length;
        }

        if (cancelled) return;
        try {
          window.localStorage.setItem(CSV_BATCH_SYNCED_KEY, '1');
        } catch {
          // ignore
        }
        if (added > 0 || missingCats.length > 0) {
          await refreshPublicCatalog();
          toast(`${added} new products synced to store with Rs. ${FLAT_DELIVERY_CHARGE_PKR} delivery!`, 'success');
        }
      } catch (err) {
        console.warn('CSV catalog auto-sync warning:', err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authReady, isAdmin, refreshPublicCatalog, toast]);

  // Boot splash (<1.1s smooth fade once ready, hard 2.8s cap so app never hangs)
  useEffect(() => {
    let active = true;
    const minDelay = new Promise((r) => window.setTimeout(r, 1050));
    const maxCap = window.setTimeout(() => {
      if (active) setBootLoading(false);
    }, 2800);

    const bootstrap = async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return;
      }
      const connected = await testFirestoreConnection();
      if (!active || !connected) return;
      await refreshPublicCatalog();
    };

    Promise.all([bootstrap(), minDelay]).finally(() => {
      window.clearTimeout(maxCap);
      if (active) setBootLoading(false);
    });

    const handleOnline = () => {
      if (!active) return;
      void refreshPublicCatalog();
    };
    window.addEventListener('online', handleOnline);

    return () => {
      active = false;
      window.clearTimeout(maxCap);
      window.removeEventListener('online', handleOnline);
    };
  }, [refreshPublicCatalog]);

  // Auth listener & profile hydration
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setUser(fbUser);
      if (fbUser) {
        try {
          const ref = doc(db, 'profiles', fbUser.uid);
          const snap = await getDoc(ref);
          if (snap.exists()) {
            setProfile(snap.data() as UserProfile);
          } else {
            const newProfile: UserProfile = {
              id: fbUser.uid,
              role: 'customer',
              fullName: fbUser.displayName || '',
              email: fbUser.email || '',
              phone: '',
              defaultCity: 'Lahore',
              defaultRegion: 'standard',
              defaultAddress: '',
              defaultLandmark: '',
              completedOrdersCount: 0,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };
            if (fbUser.emailVerified) {
              await setDoc(ref, newProfile);
            }
            setProfile(newProfile);
          }
          if (fbUser.emailVerified) {
            try {
              const walletRef = doc(db, 'coin_wallets', fbUser.uid);
              const walletSnap = await getDoc(walletRef);
              const nowIso = new Date().toISOString();
              if (!walletSnap.exists()) {
                const initWallet: CoinWallet = {
                  userId: fbUser.uid,
                  balance: WELCOME_BONUS_COINS,
                  welcomeBonusClaimed: true,
                  streakDay: 0,
                  lastCheckInDate: '',
                  totalEarned: WELCOME_BONUS_COINS,
                  totalRedeemed: 0,
                  updatedAt: nowIso,
                };
                const txId = sanitizeDocId(`tx-welcome-${fbUser.uid.slice(0, 24)}`);
                const initTx: Omit<CoinTransaction, 'id'> = {
                  userId: fbUser.uid,
                  type: 'welcome_bonus',
                  coinsDelta: WELCOME_BONUS_COINS,
                  description: `Welcome login bonus (+${WELCOME_BONUS_COINS} Coins = Rs. ${WELCOME_BONUS_COINS * COIN_VALUE_PKR})`,
                  createdAt: nowIso,
                };
                const wb = writeBatch(db);
                wb.set(walletRef, initWallet);
                wb.set(doc(db, 'coin_wallets', fbUser.uid, 'transactions', txId), initTx);
                await wb.commit();
                setCoinWallet(initWallet);
                setCoinTransactions([{ id: txId, ...initTx }]);
                toast(`Welcome! +${WELCOME_BONUS_COINS} Kajufa Coins (Rs. ${WELCOME_BONUS_COINS * COIN_VALUE_PKR}) added to your wallet!`, 'success');
              } else {
                const existingWallet = walletSnap.data() as CoinWallet;
                if (!existingWallet.welcomeBonusClaimed) {
                  const patched: CoinWallet = {
                    ...existingWallet,
                    balance: existingWallet.balance + WELCOME_BONUS_COINS,
                    welcomeBonusClaimed: true,
                    totalEarned: existingWallet.totalEarned + WELCOME_BONUS_COINS,
                    updatedAt: nowIso,
                  };
                  const txId = sanitizeDocId(`tx-welcome-${fbUser.uid.slice(0, 24)}`);
                  const initTx: Omit<CoinTransaction, 'id'> = {
                    userId: fbUser.uid,
                    type: 'welcome_bonus',
                    coinsDelta: WELCOME_BONUS_COINS,
                    description: `Welcome login bonus (+${WELCOME_BONUS_COINS} Coins = Rs. ${WELCOME_BONUS_COINS * COIN_VALUE_PKR})`,
                    createdAt: nowIso,
                  };
                  const wb = writeBatch(db);
                  wb.update(walletRef, {
                    balance: patched.balance,
                    welcomeBonusClaimed: true,
                    totalEarned: patched.totalEarned,
                    updatedAt: nowIso,
                  });
                  wb.set(doc(db, 'coin_wallets', fbUser.uid, 'transactions', txId), initTx);
                  await wb.commit();
                  setCoinWallet(patched);
                  toast(`Welcome! +${WELCOME_BONUS_COINS} Kajufa Coins (Rs. ${WELCOME_BONUS_COINS * COIN_VALUE_PKR}) added!`, 'success');
                } else {
                  setCoinWallet(existingWallet);
                }
                try {
                  const txSnap = await getDocs(
                    query(collection(db, 'coin_wallets', fbUser.uid, 'transactions'), limit(20))
                  );
                  const txList = txSnap.docs.map((d) => ({
                    id: d.id,
                    ...(d.data() as Omit<CoinTransaction, 'id'>),
                  }));
                  txList.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
                  setCoinTransactions(txList);
                } catch {
                  // non-fatal tx history load
                }
              }
            } catch (wErr) {
              console.warn('Coin wallet hydration warning:', wErr);
            }

            // Hydrate & merge customer's collected Kajufa vouchers
            try {
              const ccSnap = await getDocs(collection(db, 'collected_coupons', fbUser.uid, 'items'));
              const remoteCodes = ccSnap.docs
                .map((d) => String(d.data()?.code || d.id).trim().toUpperCase())
                .filter((c) => /^[A-Z0-9_-]{2,40}$/.test(c));
              const localCodes = readJson<string[]>(COLLECTED_COUPONS_KEY, [])
                .map((c) => String(c).trim().toUpperCase())
                .filter((c) => /^[A-Z0-9_-]{2,40}$/.test(c));
              const mergedSet = new Set<string>([...remoteCodes, ...localCodes]);
              const remoteSet = new Set(remoteCodes);
              const nowIso = new Date().toISOString();
              const missingRemotely = localCodes.filter((c) => !remoteSet.has(c));
              if (missingRemotely.length > 0) {
                const wb = writeBatch(db);
                missingRemotely.forEach((code) => {
                  wb.set(doc(db, 'collected_coupons', fbUser.uid, 'items', code), {
                    code,
                    collectedAt: nowIso,
                  });
                });
                await wb.commit().catch(() => undefined);
              }
              setCollectedCoupons(Array.from(mergedSet));
            } catch (ccErr) {
              console.warn('Collected coupons sync warning:', ccErr);
            }
          }
        } catch (err) {
          console.warn('Profile hydration warning:', err);
        }
      } else {
        setProfile(null);
        setMyOrders([]);
        setCoinWallet(null);
        setCoinTransactions([]);
      }
      setAuthReady(true);
    });
    return unsub;
  }, [toast]);

  // Load user's saved orders (scoped strictly to userId == uid)
  const loadMyOrders = useCallback(async () => {
    if (!user) {
      setMyOrders([]);
      return;
    }
    try {
      const q = query(
        collection(db, 'orders'),
        where('userId', '==', user.uid),
        orderBy('createdAt', 'desc'),
        limit(50)
      );
      const snap = await getDocs(q);
      setMyOrders(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<OrderRecord, 'id'>) })));
    } catch {
      // Fallback query without composite index if index not yet built
      try {
        const q2 = query(collection(db, 'orders'), where('userId', '==', user.uid), limit(50));
        const snap = await getDocs(q2);
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<OrderRecord, 'id'>) }));
        list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        setMyOrders(list);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'orders');
      }
    }
  }, [user]);

  useEffect(() => {
    if (authReady && user) {
      loadMyOrders().catch(() => undefined);
    }
  }, [authReady, user, loadMyOrders]);

  // Sync guest cart items to Firestore when signed in
  const syncCartItemToFirestore = useCallback(
    async (entry: CartEntry) => {
      if (!user || !user.emailVerified) return;
      try {
        await setDoc(doc(db, 'carts', user.uid, 'items', sanitizeDocId(entry.key)), {
          productId: entry.productId,
          variantId: entry.variantId,
          quantity: entry.quantity,
          updatedAt: new Date().toISOString(),
        });
      } catch {
        // non-fatal background sync
      }
    },
    [user]
  );

  const addToCart = useCallback(
    (product: CatalogProduct, variantId?: string, qty = 1) => {
      if (!requireAccountReady('add items to cart')) {
        return;
      }
      const chosenVariant = variantId || product.variants[0]?.id || 'var-default';
      const key = `${product.id}__${chosenVariant}`;
      const maxStock =
        product.variants.find((v) => v.id === chosenVariant)?.stockQty ?? product.stockQty;
      if (maxStock <= 0) {
        toast('This item is currently out of stock.', 'error');
        return;
      }
      setCart((prev) => {
        const existing = prev.find((i) => i.key === key);
        const nextQty = Math.min(Math.max(1, maxStock), Math.min(50, (existing?.quantity ?? 0) + qty));
        const nextItem: CartEntry = { key, productId: product.id, variantId: chosenVariant, quantity: nextQty };
        void syncCartItemToFirestore(nextItem);
        return existing ? prev.map((i) => (i.key === key ? nextItem : i)) : [...prev, nextItem];
      });
      toast(`Added "${product.title.slice(0, 32)}${product.title.length > 32 ? '...' : ''}" to cart`, 'success');
    },
    [requireAccountReady, syncCartItemToFirestore, toast]
  );

  const updateCartQty = useCallback(
    (key: string, qty: number) => {
      if (qty <= 0) {
        setCart((prev) => prev.filter((i) => i.key !== key));
        if (user) {
          void deleteDoc(doc(db, 'carts', user.uid, 'items', sanitizeDocId(key))).catch(() => undefined);
        }
        return;
      }
      setCart((prev) =>
        prev.map((i) => {
          if (i.key !== key) return i;
          const updated = { ...i, quantity: Math.min(50, qty) };
          void syncCartItemToFirestore(updated);
          return updated;
        })
      );
    },
    [syncCartItemToFirestore, user]
  );

  const removeFromCart = useCallback(
    (key: string) => {
      setCart((prev) => prev.filter((i) => i.key !== key));
      if (user) {
        void deleteDoc(doc(db, 'carts', user.uid, 'items', sanitizeDocId(key))).catch(() => undefined);
      }
      toast('Removed item from cart', 'info');
    },
    [toast, user]
  );

  const clearCart = useCallback(() => {
    setCart((prev) => {
      if (user) {
        prev.forEach((entry) => {
          void deleteDoc(doc(db, 'carts', user.uid, 'items', sanitizeDocId(entry.key))).catch(() => undefined);
        });
      }
      return [];
    });
  }, [user]);

  const toggleWishlist = useCallback(
    (productId: string) => {
      setWishlist((prev) => {
        const exists = prev.includes(productId);
        const next = exists ? prev.filter((id) => id !== productId) : [productId, ...prev];
        if (user && user.emailVerified) {
          const ref = doc(db, 'wishlists', user.uid, 'items', sanitizeDocId(productId));
          if (exists) {
            void deleteDoc(ref).catch(() => undefined);
          } else {
            void setDoc(ref, { productId: sanitizeDocId(productId), updatedAt: new Date().toISOString() }).catch(() => undefined);
          }
        }
        toast(exists ? 'Removed from wishlist' : 'Saved to wishlist', 'info');
        return next;
      });
    },
    [toast, user]
  );

  const markViewed = useCallback((productId: string) => {
    setRecentlyViewed((prev) => [productId, ...prev.filter((id) => id !== productId)].slice(0, 12));
  }, []);

  const collectCoupon = useCallback(
    async (rawCode: string): Promise<boolean> => {
      const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      if (!code || code.length < 2 || code.length > 40) return false;

      let alreadyHad = false;
      setCollectedCoupons((prev) => {
        if (prev.includes(code)) {
          alreadyHad = true;
          return prev;
        }
        return [code, ...prev];
      });

      if (alreadyHad) {
        toast(`Voucher ${code} is already in My Coupons.`, 'info');
        return false;
      }

      if (user && user.emailVerified) {
        try {
          await setDoc(doc(db, 'collected_coupons', user.uid, 'items', code), {
            code,
            collectedAt: new Date().toISOString(),
          });
        } catch (err) {
          console.warn('Could not sync collected coupon to Firestore:', err);
        }
      }

      toast(`Voucher ${code} collected! Saved to Profile → My Coupons.`, 'success');
      return true;
    },
    [toast, user]
  );

  const openAccountCoupons = useCallback(() => {
    setAccountTabRequest('coupons');
    navigate('account');
  }, [navigate]);

  const clearAccountTabRequest = useCallback(() => {
    setAccountTabRequest(null);
  }, []);

  const cartCount = useMemo(() => cart.reduce((s, i) => s + i.quantity, 0), [cart]);

  const cartSubtotalPkr = useMemo(() => {
    return cart.reduce((sum, entry) => {
      const p = products.find((x) => x.id === entry.productId);
      if (!p) return sum;
      const v = p.variants.find((x) => x.id === entry.variantId);
      const unit = Math.max(0, p.finalUnitPricePkr + (v?.priceDeltaPkr ?? 0));
      return sum + unit * entry.quantity;
    }, 0);
  }, [cart, products]);

  const signInInFlightRef = useRef(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const clearAuthError = useCallback(() => setAuthError(null), []);

  const formatAuthError = useCallback((err: unknown): { text: string; tone: 'error' | 'info' } => {
    const code = (err as { code?: string } | null)?.code || '';
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    if (code === 'auth/cancelled-popup-request' || code === 'auth/popup-closed-by-user') {
      return { text: 'Sign-in cancelled. Tap Continue with Google whenever you are ready.', tone: 'info' };
    }
    if (code === 'auth/unauthorized-domain') {
      return {
        text: `Domain "${host}" is not authorized in Firebase Authentication → Settings → Authorized domains.`,
        tone: 'error',
      };
    }
    if (code === 'auth/operation-not-allowed') {
      return {
        text: 'Google Sign-In is disabled in Firebase Console (Authentication → Sign-in method → Google).',
        tone: 'error',
      };
    }
    if (code === 'auth/network-request-failed') {
      return {
        text: 'Network error while connecting to Google Sign-In. Please check your internet and try again.',
        tone: 'error',
      };
    }
    if (code === 'auth/web-storage-unsupported') {
      return {
        text: 'Browser storage/cookies are blocked. Allow cookies for this site and try again.',
        tone: 'error',
      };
    }
    if (code === 'auth/popup-blocked') {
      return {
        text: 'Popup was blocked by your browser. Please allow popups for this site and try again.',
        tone: 'error',
      };
    }
    return {
      text: code ? `Sign-in failed (${code}). Please try again.` : 'Sign-in failed. Please try again.',
      tone: 'error',
    };
  }, []);

  // Complete Google Sign-In when returning from signInWithRedirect fallback
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const result = await getRedirectResult(auth);
        if (!cancelled && result?.user) {
          setAuthError(null);
          toast('Signed in to Kajufa', 'success');
        }
      } catch (err) {
        if (cancelled) return;
        const formatted = formatAuthError(err);
        if (formatted.tone === 'error') {
          setAuthError(formatted.text);
        }
        toast(formatted.text, formatted.tone);
        console.error('Redirect sign-in error:', err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [formatAuthError, toast]);

  const signInWithGoogle = useCallback(async () => {
    if (signInInFlightRef.current) {
      toast('Sign-in window is already open. Please complete it to continue.', 'info');
      return false;
    }

    const isNativeApp =
      typeof window !== 'undefined' &&
      Boolean((window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());

    const isEmbedded = (() => {
      try {
        return typeof window !== 'undefined' && window.self !== window.top;
      } catch {
        return true;
      }
    })();

    setAuthError(null);

    if (isNativeApp) {
      const cap = (
        window as {
          Capacitor?: {
            Plugins?: {
              SocialLogin?: {
                initialize?: (opts: {
                  google: {
                    webClientId: string;
                    mode: 'online';
                    skipAuthOnlyAuthorizationAfterSignIn?: boolean;
                  };
                }) => Promise<void>;
                login?: (opts: {
                  provider: 'google';
                  options?: Record<string, never>;
                }) => Promise<{ result?: { idToken?: string | null } }>;
              };
            };
          };
        }
      ).Capacitor;
      const socialLogin = cap?.Plugins?.SocialLogin;
      if (socialLogin?.initialize && socialLogin?.login && firebaseConfig.oAuthClientId) {
        signInInFlightRef.current = true;
        setAuthBusy(true);
        try {
          await socialLogin.initialize({
            google: {
              webClientId: firebaseConfig.oAuthClientId,
              mode: 'online',
              skipAuthOnlyAuthorizationAfterSignIn: true,
            },
          });
          // Omit options.scopes — @capgo/capacitor-social-login automatically includes
          // openid/email/profile and rejects custom scopes unless MainActivity is modified.
          const loginRes = await socialLogin.login({
            provider: 'google',
            options: {},
          });
          const idToken = loginRes?.result?.idToken;
          if (!idToken) {
            throw new Error('NO_ID_TOKEN');
          }
          const credential = GoogleAuthProvider.credential(idToken);
          await signInWithCredential(auth, credential);
          setAuthError(null);
          toast('Signed in to Kajufa', 'success');
          return true;
        } catch (nativeErr) {
          const errObj = nativeErr as { code?: string; message?: string } | null;
          const code = String(errObj?.code || '');
          const rawMsg = String(errObj?.message || '');
          if (code === 'USER_CANCELLED' || /cancel/i.test(rawMsg)) {
            toast('Sign-in cancelled. Tap Continue with Google whenever you are ready.', 'info');
            return false;
          }
          const detail = code || rawMsg.slice(0, 120) || 'unknown';
          const isShaMismatch = /developer_error|\b10\b|sha|credential|28444|no credential/i.test(
            `${code} ${rawMsg}`
          );
          const msg = isShaMismatch
            ? `Google Sign-In configuration error (${detail}). Confirm package "com.kajufaorgbkgh.app" and this APK's SHA-1 are added in Firebase Console.`
            : `Google Sign-In failed (${detail}). Please try again.`;
          setAuthError(msg);
          toast(isShaMismatch ? 'Check SHA-1 in Firebase Console.' : 'Google Sign-In failed.', 'error');
          console.error('Native Google Sign-In error:', nativeErr);
          return false;
        } finally {
          signInInFlightRef.current = false;
          setAuthBusy(false);
        }
      }

      const msg =
        'This APK build does not include native Google Sign-In yet. Push the latest code to GitHub, rebuild & install the new APK.';
      setAuthError(msg);
      toast('Install the latest APK build for Google Sign-In.', 'info');
      return false;
    }

    signInInFlightRef.current = true;
    setAuthBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
      setAuthError(null);
      toast('Signed in to Kajufa', 'success');
      return true;
    } catch (err) {
      const code = (err as { code?: string } | null)?.code;
      // On regular web browsers (not embedded iframes), automatically fall back to redirect when popups are blocked
      if (
        !isEmbedded &&
        (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment')
      ) {
        try {
          toast('Opening Google Sign-In...', 'info');
          await signInWithRedirect(auth, googleProvider);
          return false;
        } catch (redirectErr) {
          const formatted = formatAuthError(redirectErr);
          setAuthError(formatted.text);
          toast(formatted.text, formatted.tone);
          console.error('Redirect fallback error:', redirectErr);
          return false;
        }
      }
      const formatted = formatAuthError(err);
      if (formatted.tone === 'error') {
        setAuthError(formatted.text);
      }
      toast(formatted.text, formatted.tone);
      console.error('Sign-in error:', err);
      return false;
    } finally {
      signInInFlightRef.current = false;
      setAuthBusy(false);
    }
  }, [formatAuthError, toast]);

  const logout = useCallback(async () => {
    await signOut(auth);
    setProfile(null);
    setMyOrders([]);
    setCoinWallet(null);
    setCoinTransactions([]);
    setCollectedCoupons([]);
    try {
      window.localStorage.removeItem(COLLECTED_COUPONS_KEY);
    } catch {
      // ignore
    }
    toast('Signed out', 'info');
    if (route === 'admin' || route === 'checkout') {
      navigate('home');
    }
  }, [navigate, route, toast]);

  const performDailyCheckIn = useCallback(async () => {
    if (!user || !user.emailVerified || !coinWallet) {
      toast('Please sign in first to claim daily coins.', 'error');
      return;
    }
    const info = getNextCheckInInfo(coinWallet.streakDay, coinWallet.lastCheckInDate);
    if (info.alreadyCheckedInToday) {
      toast('You already checked in today! Come back tomorrow.', 'info');
      return;
    }
    setCheckingIn(true);
    try {
      const nowIso = new Date().toISOString();
      const reward = info.nextRewardCoins;
      const nextWallet: CoinWallet = {
        ...coinWallet,
        balance: coinWallet.balance + reward,
        streakDay: info.nextDay,
        lastCheckInDate: info.todayKey,
        totalEarned: coinWallet.totalEarned + reward,
        updatedAt: nowIso,
      };
      const txId = sanitizeDocId(`tx-checkin-${info.todayKey}`);
      const txDoc: Omit<CoinTransaction, 'id'> = {
        userId: user.uid,
        type: 'daily_checkin',
        coinsDelta: reward,
        description: `Day ${info.nextDay} Daily Check-In (+${reward} ${reward === 1 ? 'Coin' : 'Coins'})`,
        createdAt: nowIso,
      };
      const wb = writeBatch(db);
      wb.update(doc(db, 'coin_wallets', user.uid), {
        balance: nextWallet.balance,
        streakDay: nextWallet.streakDay,
        lastCheckInDate: nextWallet.lastCheckInDate,
        totalEarned: nextWallet.totalEarned,
        updatedAt: nowIso,
      });
      wb.set(doc(db, 'coin_wallets', user.uid, 'transactions', txId), txDoc);
      await wb.commit();

      setCoinWallet(nextWallet);
      setCoinTransactions((prev) => [{ id: txId, ...txDoc }, ...prev].slice(0, 20));
      toast(
        `Day ${info.nextDay} check-in complete! +${reward} ${reward === 1 ? 'coin' : 'coins'} (Rs. ${reward * COIN_VALUE_PKR}) earned!`,
        'success'
      );
    } catch (err) {
      console.error('Daily check-in error:', err);
      toast('Could not complete check-in right now. Please try again.', 'error');
    } finally {
      setCheckingIn(false);
    }
  }, [coinWallet, toast, user]);

  const updateMyProfile = useCallback(
    async (
      patch: Partial<
        Pick<UserProfile, 'fullName' | 'phone' | 'defaultCity' | 'defaultArea' | 'defaultRegion' | 'defaultAddress' | 'defaultLandmark'>
      >
    ) => {
      if (!user) throw new Error('Sign in required');
      const cleanedPhone = patch.phone ? normalizePakistanPhone(patch.phone) : profile?.phone || '';
      if (cleanedPhone && !isValidPakistanPhone(cleanedPhone)) {
        throw new Error('Enter a valid Pakistani mobile number (03XX-XXXXXXX or +923XXXXXXXXX).');
      }
      const updatePayload = {
        fullName: (patch.fullName ?? profile?.fullName ?? '').slice(0, 100),
        phone: cleanedPhone,
        defaultCity: (patch.defaultCity ?? profile?.defaultCity ?? 'Lahore').slice(0, 64),
        defaultArea: (patch.defaultArea ?? profile?.defaultArea ?? '').slice(0, 100),
        defaultRegion: patch.defaultRegion ?? profile?.defaultRegion ?? 'standard',
        defaultAddress: (patch.defaultAddress ?? profile?.defaultAddress ?? '').slice(0, 280),
        defaultLandmark: (patch.defaultLandmark ?? profile?.defaultLandmark ?? '').slice(0, 160),
        updatedAt: new Date().toISOString(),
      };
      try {
        await updateDoc(doc(db, 'profiles', user.uid), updatePayload);
        setProfile((prev) => (prev ? { ...prev, ...updatePayload } : null));
        toast('Profile saved', 'success');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `profiles/${user.uid}`);
      }
    },
    [profile, toast, user]
  );

  // Exact-code coupon lookup (NO listing/enumeration of coupons collection!)
  const validateCouponByCode = useCallback(
    async (rawCode: string) => {
      const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      if (!code) return { valid: false, reason: 'Enter a coupon code.', discountAmountPkr: 0 };
      if (!user) return { valid: false, reason: 'Sign in first to apply a coupon code.', discountAmountPkr: 0 };

      let coupon: CouponRecord | null = null;
      try {
        const snap = await getDoc(doc(db, 'coupons', code));
        if (snap.exists()) {
          coupon = { id: snap.id, ...(snap.data() as Omit<CouponRecord, 'id'>) };
        }
      } catch {
        // Ignore if doc doesn't exist or not yet seeded
      }

      if (!coupon) {
        coupon =
          publicCoupons.find((c) => c.code.toUpperCase() === code) ??
          DEFAULT_COUPONS.find((c) => c.code.toUpperCase() === code) ??
          null;
      }

      const items = cart
        .map((entry) => {
          const p = products.find((x) => x.id === entry.productId);
          if (!p) return null;
          const v = p.variants.find((x) => x.id === entry.variantId);
          return {
            productId: p.id,
            categorySlug: p.categorySlug,
            quantity: entry.quantity,
            finalUnitPricePkr: Math.max(0, p.finalUnitPricePkr + (v?.priceDeltaPkr ?? 0)),
            weightGrams: p.weightGrams,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      const res = validateAndApplyCoupon(coupon, {
        userCompletedOrdersCount: profile?.completedOrdersCount ?? 0,
        userCouponRedemptionsCount: 0,
        items,
      });
      return res;
    },
    [cart, catalogFromFirestore, products, profile?.completedOrdersCount, publicCoupons, user]
  );

  const loadOrderItems = useCallback(async (orderId: string): Promise<OrderItemRecord[]> => {
    try {
      const snap = await getDocs(collection(db, 'orders', orderId, 'items'));
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<OrderItemRecord, 'id'>) }));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, `orders/${orderId}/items`);
    }
  }, []);

  // Order placement: re-validates prices from catalog_products, coupon & Daraz shipping;
  // ALWAYS writes status = 'pending_verification' and creates initial fulfillment_logs atomically.
  const placeCustomerOrder = useCallback(
    async (input: PlaceOrderInput) => {
      if (!user || !user.emailVerified) {
        throw new Error('Please sign in with a verified Google account to place an order.');
      }
      if (cart.length === 0) {
        throw new Error('Your cart is empty.');
      }
      const cleanedPhone = normalizePakistanPhone(input.phone);
      if (!isValidPakistanPhone(cleanedPhone)) {
        throw new Error('Enter a valid Pakistani mobile number (03XX-XXXXXXX or +923XXXXXXXXX).');
      }
      if (input.recipientName.trim().length < 2) {
        throw new Error('Recipient full name is required.');
      }
      if (input.streetAddress.trim().length < 6) {
        throw new Error('Complete street address is required.');
      }

      // Re-resolve item pricing cleanly
      const builtItems: OrderItemRecord[] = [];
      let subtotal = 0;
      let productDiscountTotal = 0;
      const pricedLines: {
        productId: string;
        categorySlug: string;
        quantity: number;
        finalUnitPricePkr: number;
        weightGrams: number;
        freeDelivery?: boolean;
        maxCoinDiscountPerUnitPkr?: number;
      }[] = [];

      for (const entry of cart) {
        const prod = products.find((p) => p.id === entry.productId);
        if (!prod || !prod.isActive) {
          throw new Error('An item in your cart is no longer available.');
        }
        const variant = prod.variants.find((v) => v.id === entry.variantId);
        const unitPrice = Math.max(0, prod.finalUnitPricePkr + (variant?.priceDeltaPkr ?? 0));
        const preDiscountUnit = Math.max(unitPrice, prod.compareAtPricePkr + (variant?.priceDeltaPkr ?? 0));
        const qty = Math.min(50, Math.max(1, entry.quantity));
        const lineTotal = Math.round(unitPrice * qty);

        subtotal += lineTotal;
        productDiscountTotal += Math.round((preDiscountUnit - unitPrice) * qty);

        pricedLines.push({
          productId: prod.id,
          categorySlug: prod.categorySlug,
          quantity: qty,
          finalUnitPricePkr: unitPrice,
          weightGrams: prod.weightGrams,
          freeDelivery: false,
          maxCoinDiscountPerUnitPkr: prod.maxCoinDiscountPerUnitPkr ?? 0,
        });

        builtItems.push({
          id: sanitizeDocId(`${prod.id}-${variant?.id || 'std'}`),
          productId: prod.id,
          variantId: variant?.id || 'var-default',
          skuSnapshot: variant?.skuSuffix ? `${prod.sku}-${variant.skuSuffix}` : prod.sku,
          titleSnapshot: prod.title.slice(0, 180),
          variantNameSnapshot: variant?.variantName || 'Standard',
          imageSnapshot: prod.images[0] || '',
          quantity: qty,
          unitPricePkr: Math.round(unitPrice),
          lineTotalPkr: lineTotal,
        });
      }

      let couponCodeApplied = '';
      let couponDiscountPkr = 0;
      if (input.couponCode && input.couponCode.trim()) {
        const res = await validateCouponByCode(input.couponCode);
        if (res.valid && res.code) {
          couponCodeApplied = res.code;
          couponDiscountPkr = Math.round(res.discountAmountPkr);
        } else {
          throw new Error(res.reason || 'Invalid coupon code.');
        }
      }

      // Strictly re-verify safe Kajufa Coins cap preserving >= Rs. 100 profit per item & <= 15% order cap
      const requestedCoins = Math.max(0, Math.floor(input.coinsToApply || 0));
      const coinQuote = calculateSafeCoinRedemption({
        walletBalance: coinWallet?.balance ?? 0,
        items: pricedLines,
        couponDiscountPkr,
      });
      const coinsApplied = Math.min(requestedCoins, coinQuote.maxCoinsAllowed);
      const coinsDiscountPkr = coinsApplied * COIN_VALUE_PKR;

      const shipping = calculateDarazShipping({
        city: input.city,
        zones: shippingZones,
        mode: settings.defaultShippingMode,
        subtotalAfterProductDiscountsPkr: subtotal,
        couponDiscountPkr: couponDiscountPkr + coinsDiscountPkr,
        freeShippingThresholdPkr: settings.freeShippingThresholdPkr,
        items: pricedLines,
      });

      const totalPayable = Math.max(
        0,
        Math.round(subtotal - couponDiscountPkr - coinsDiscountPkr + shipping.shippingFeePkr)
      );
      const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
      const orderNumber = `KJF-${dateStr}-${rand}`;
      const orderId = sanitizeDocId(`ord-${Date.now()}-${rand.toLowerCase()}`);
      const nowIso = new Date().toISOString();

      const orderDoc: Omit<OrderRecord, 'id'> = {
        orderNumber,
        userId: user.uid,
        status: 'pending_verification',
        paymentMethod: input.paymentMethod,
        paymentProofUrl: (input.paymentProofUrl || '').trim().slice(0, 512),
        recipientName: input.recipientName.trim().slice(0, 100),
        phone: cleanedPhone,
        city: input.city.trim().slice(0, 64),
        streetAddress: input.streetAddress.trim().slice(0, 300),
        landmark: input.landmark.trim().slice(0, 160),
        couponCode: couponCodeApplied,
        subtotalPkr: Math.round(subtotal),
        productDiscountTotalPkr: Math.round(productDiscountTotal),
        couponDiscountPkr,
        coinsApplied,
        coinsDiscountPkr,
        shippingFeePkr: Math.round(shipping.shippingFeePkr),
        totalPayablePkr: totalPayable,
        trackingNumber: '',
        customStatusText: '',
        customerStatusNote: '',
        itemCount: builtItems.reduce((s, i) => s + i.quantity, 0),
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const txId = sanitizeDocId(`tx-ord-${orderId}`);
      const coinTxDoc: Omit<CoinTransaction, 'id'> | null =
        coinsApplied > 0
          ? {
              userId: user.uid,
              type: 'order_redeem',
              coinsDelta: -coinsApplied,
              description: `Redeemed on Order ${orderNumber} (-Rs. ${coinsDiscountPkr})`,
              orderNumber,
              createdAt: nowIso,
            }
          : null;

      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'orders', orderId), orderDoc);
        builtItems.forEach((item) => {
          batch.set(doc(db, 'orders', orderId, 'items', item.id), {
            productId: item.productId,
            variantId: item.variantId,
            skuSnapshot: item.skuSnapshot,
            titleSnapshot: item.titleSnapshot,
            variantNameSnapshot: item.variantNameSnapshot,
            imageSnapshot: item.imageSnapshot,
            quantity: item.quantity,
            unitPricePkr: item.unitPricePkr,
            lineTotalPkr: item.lineTotalPkr,
          });
        });
        batch.set(doc(db, 'orders', orderId, 'fulfillment_logs', sanitizeDocId(`log-init-${orderId}`)), {
          orderId,
          actorId: user.uid,
          fromStatus: '',
          toStatus: 'pending_verification',
          note: 'Order placed by customer. Owner will verify and process manually.',
          createdAt: nowIso,
        });
        if (coinsApplied > 0 && coinWallet && coinTxDoc) {
          batch.update(doc(db, 'coin_wallets', user.uid), {
            balance: coinWallet.balance - coinsApplied,
            totalRedeemed: coinWallet.totalRedeemed + coinsApplied,
            updatedAt: nowIso,
          });
          batch.set(doc(db, 'coin_wallets', user.uid, 'transactions', txId), coinTxDoc);
        }
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `orders/${orderId}`);
      }

      if (coinsApplied > 0 && coinWallet && coinTxDoc) {
        setCoinWallet({
          ...coinWallet,
          balance: coinWallet.balance - coinsApplied,
          totalRedeemed: coinWallet.totalRedeemed + coinsApplied,
          updatedAt: nowIso,
        });
        setCoinTransactions((prev) => [{ id: txId, ...coinTxDoc }, ...prev].slice(0, 20));
      }

      const fullOrder: OrderRecord = { id: orderId, ...orderDoc };
      setMyOrders((prev) => [fullOrder, ...prev]);
      clearCart();
      setActiveOrderId(orderId);
      toast(`Order ${orderNumber} placed!`, 'success');
      return { order: fullOrder, items: builtItems };
    },
    [cart, clearCart, coinWallet, products, settings, shippingZones, toast, user, validateCouponByCode]
  );

  // Resell Mode: books a COD order for a reseller's customer with profit tracking & strict PII/SKU safety
  const placeResellerOrder = useCallback(
    async (input: PlaceResellerOrderInput) => {
      if (!user || !user.emailVerified) {
        throw new Error('Please sign in with your verified Kajufa account first.');
      }
      if (!isProfileComplete) {
        throw new Error('Complete your own Kajufa account profile first.');
      }
      const prod = products.find((p) => p.id === input.product.id) ?? input.product;
      if (!prod || !prod.isActive || prod.stockQty <= 0) {
        throw new Error('This product is currently out of stock.');
      }
      const variant = prod.variants.find((v) => v.id === input.variantId) ?? prod.variants[0];
      const qty = Math.min(50, Math.max(1, Math.floor(input.qty)));
      const unitPrice = Math.max(0, prod.finalUnitPricePkr + (variant?.priceDeltaPkr ?? 0));
      const baseSubtotal = Math.round(unitPrice * qty);
      const profit = Math.round(Number(input.resellerProfitPkr) || 0);
      const maxProfitAllowed = Math.floor(baseSubtotal * 0.3);
      if (profit < 0 || profit > maxProfitAllowed) {
        throw new Error(`Your profit cannot exceed 30% of base cost (max Rs. ${maxProfitAllowed.toLocaleString('en-PK')}).`);
      }

      const cleanedPhone = normalizePakistanPhone(input.customerPhone);
      if (!isValidPakistanPhone(cleanedPhone)) {
        throw new Error('Enter a valid customer mobile number (03XX-XXXXXXX).');
      }
      if (input.customerName.trim().length < 2) {
        throw new Error('Customer full name is required.');
      }
      if (input.streetAddress.trim().length < 6) {
        throw new Error('Customer complete address is required.');
      }

      const deliveryFee = FLAT_DELIVERY_CHARGE_PKR;
      const totalPayable = Math.round(baseSubtotal + profit + deliveryFee);
      const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
      const orderNumber = `KJF-R-${dateStr}-${rand}`;
      const orderId = sanitizeDocId(`ord-r-${Date.now()}-${rand.toLowerCase()}`);
      const nowIso = new Date().toISOString();

      const orderDoc: Omit<OrderRecord, 'id'> = {
        orderNumber,
        userId: user.uid,
        resellerUserId: user.uid,
        resellerProfitPkr: profit,
        resellerProfitStatus: profit > 0 ? 'pending' : 'none',
        status: 'pending_verification',
        paymentMethod: 'cod',
        paymentProofUrl: '',
        recipientName: input.customerName.trim().slice(0, 100),
        phone: cleanedPhone,
        city: input.city.trim().slice(0, 64),
        streetAddress: input.streetAddress.trim().slice(0, 300),
        landmark: (input.landmark || '').trim().slice(0, 160),
        couponCode: '',
        subtotalPkr: baseSubtotal,
        productDiscountTotalPkr: 0,
        couponDiscountPkr: 0,
        coinsApplied: 0,
        coinsDiscountPkr: 0,
        shippingFeePkr: deliveryFee,
        totalPayablePkr: totalPayable,
        trackingNumber: '',
        customStatusText: '',
        customerStatusNote: '',
        itemCount: qty,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const itemId = sanitizeDocId(`${prod.id}-${variant?.id || 'std'}`);
      const builtItem: OrderItemRecord = {
        id: itemId,
        productId: prod.id,
        variantId: variant?.id || 'var-default',
        skuSnapshot: variant?.skuSuffix ? `${prod.sku}-${variant.skuSuffix}` : prod.sku,
        titleSnapshot: prod.title.slice(0, 180),
        variantNameSnapshot: variant?.variantName || 'Standard',
        imageSnapshot: prod.images[0] || '',
        quantity: qty,
        unitPricePkr: Math.round(unitPrice),
        lineTotalPkr: baseSubtotal,
      };

      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'orders', orderId), orderDoc);
        batch.set(doc(db, 'orders', orderId, 'items', itemId), {
          productId: builtItem.productId,
          variantId: builtItem.variantId,
          skuSnapshot: builtItem.skuSnapshot,
          titleSnapshot: builtItem.titleSnapshot,
          variantNameSnapshot: builtItem.variantNameSnapshot,
          imageSnapshot: builtItem.imageSnapshot,
          quantity: builtItem.quantity,
          unitPricePkr: builtItem.unitPricePkr,
          lineTotalPkr: builtItem.lineTotalPkr,
        });
        batch.set(doc(db, 'orders', orderId, 'fulfillment_logs', sanitizeDocId(`log-init-${orderId}`)), {
          orderId,
          actorId: user.uid,
          fromStatus: '',
          toStatus: 'pending_verification',
          note: `Reseller COD order booked. Profit: Rs. ${profit} (pending delivery). Return fines apply if returned.`,
          createdAt: nowIso,
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `orders/${orderId}`);
      }

      const fullOrder: OrderRecord = { id: orderId, ...orderDoc };
      setMyOrders((prev) => [fullOrder, ...prev]);
      toast(`Customer order ${orderNumber} booked!`, 'success');
      return { order: fullOrder, items: [builtItem] };
    },
    [isProfileComplete, products, toast, user]
  );

  return (
    <StoreContext.Provider
      value={{
        route,
        activeProductId,
        activeCategorySlug,
        searchQuery,
        activeOrderId,
        navigate,
        setSearchQuery,
        setActiveCategorySlug,
        bootLoading,
        authReady,
        user,
        profile,
        isAdmin,
        isProfileComplete,
        postAuthRedirect,
        consumePostAuthRedirect,
        requireAccountReady,
        authBusy,
        authError,
        clearAuthError,
        signInWithGoogle,
        logout,
        updateMyProfile,
        settings,
        categories,
        products,
        shippingZones,
        publicCoupons,
        catalogFromFirestore,
        refreshPublicCatalog,
        shuffleProducts,
        cart,
        cartCount,
        cartSubtotalPkr,
        addToCart,
        updateCartQty,
        removeFromCart,
        clearCart,
        wishlist,
        toggleWishlist,
        collectedCoupons,
        collectCoupon,
        accountTabRequest,
        openAccountCoupons,
        clearAccountTabRequest,
        recentlyViewed,
        markViewed,
        myOrders,
        loadMyOrders,
        loadOrderItems,
        validateCouponByCode,
        placeCustomerOrder,
        placeResellerOrder,
        toast,
        coinWallet,
        coinTransactions,
        checkingIn,
        performDailyCheckIn,
      }}
    >
      {children}
      {/* Toast stack */}
      <div className="fixed top-20 right-4 z-[90] flex flex-col gap-2 pointer-events-none max-w-xs w-full no-print">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto rounded-lg px-4 py-2.5 text-xs font-semibold text-white shadow-lg transition-all ${
              t.tone === 'success'
                ? 'bg-[#16A34A]'
                : t.tone === 'error'
                ? 'bg-[#DC2626]'
                : 'bg-[#0F172A]'
            }`}
          >
            {t.text}
          </div>
        ))}
      </div>
    </StoreContext.Provider>
  );
};

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}
