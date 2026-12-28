import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardCopy,
  Coins,
  Database,
  Download,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  FolderKanban,
  MessageSquare,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Settings,
  ShieldCheck,
  Tag,
  Trash2,
  Truck,
  Users,
  Wallet,
  Zap,
} from 'lucide-react';
import { KajufaLogo } from '../components/BrandUI';
import { CatalogManagerTab } from '../components/admin/CatalogManagerTab';
import { CouponsManagerTab } from '../components/admin/CouponsManagerTab';
import { ImportExportTab } from '../components/admin/ImportExportTab';
import {
  MarkazSyncTab,
  type MarkazSyncPrefs,
  type MarkazSyncRowResult,
} from '../components/admin/MarkazSyncTab';
import { ProductEditorModal } from '../components/admin/ProductEditorModal';
import { PromotionsReturnsTab } from '../components/admin/PromotionsReturnsTab';
import { AdminPayoutsTab } from '../components/admin/AdminPayoutsTab';
import { AdminAlertsCard } from '../components/admin/AdminAlertsCard';
import { useStore } from '../context/StoreContext';
import { ADMIN_INITIAL_INTERNAL_COSTS } from '../data/adminMarkazSeed';
import { INITIAL_CATEGORIES, INITIAL_PUBLIC_PRODUCTS } from '../data/markazCatalog';
import {
  ADMIN_EMAIL,
  DEFAULT_APP_DOWNLOAD_URL,
  DEFAULT_COUPONS,
  DEFAULT_SHIPPING_ZONES,
  MAX_CATALOG_PRODUCTS_CAP,
  ORDER_STATUS_META,
  calculateProductPricing,
  formatPkr,
  isCouponPastExpiry,
  resolveAppDownloadUrl,
  resolveCatalogLimit,
  sanitizeDocId,
  stripNullish,
} from '../lib/commerce';
import {
  exportCustomersCsv,
  exportFullBackupJson,
  exportOrdersCsv,
  exportReviewsCsv,
} from '../lib/csvExporter';
import { computeMaxCoinDiscountPerUnitPkr } from '../lib/coins';
import { parseCatalogCsvForPreview, type CsvImportPreviewRow } from '../lib/csvImporter';
import { db } from '../lib/firebase';
import type {
  CatalogProduct,
  CategoryRecord,
  CouponRecord,
  FulfillmentLogRecord,
  OrderInternalRecord,
  OrderItemRecord,
  OrderRecord,
  OrderStatus,
  ProductInternalCost,
  QuestionRecord,
  ReferralClaimRecord,
  ReturnRequestRecord,
  ReturnRequestStatus,
  ReviewRecord,
  ShippingTier,
  ShippingZone,
  StoreSettings,
  UserProfile,
} from '../types/kajufa';

type AdminTab =
  | 'overview'
  | 'orders'
  | 'returns'
  | 'payouts'
  | 'catalog'
  | 'categories'
  | 'promotions'
  | 'coupons'
  | 'markaz_sync'
  | 'import_export'
  | 'shipping'
  | 'customers'
  | 'moderation'
  | 'settings';

const MARKAZ_PREFS_KEY = 'kajufa_markaz_sync_prefs_v1';
const MARKAZ_META_KEY = 'kajufa_markaz_sync_meta_v1';
const DEFAULT_MARKAZ_PREFS: MarkazSyncPrefs = {
  autoCheckOnOpen: true,
  intervalMinutes: 60,
  outOfStockAction: 'zero_stock',
  autoRestock: true,
  restockQty: 20,
  autoUpdatePrice: false,
};

function formatErr(err: unknown, fallback: string): string {
  if (err && typeof err === 'object' && 'message' in err && typeof err.message === 'string') {
    const m = err.message.replace(/^Firebase:\s*/i, '').trim();
    return m.length > 140 ? `${m.slice(0, 140)}…` : m;
  }
  return fallback;
}

export const AdminDashboard: React.FC = () => {
  const {
    user,
    isAdmin,
    settings,
    categories: publicCategories,
    products: publicProducts,
    shippingZones,
    navigate,
    refreshPublicCatalog,
    toast,
  } = useStore();

  const [tab, setTab] = useState<AdminTab>('overview');

  // Admin full datasets (includes hidden/inactive products & categories)
  const [adminProducts, setAdminProducts] = useState<CatalogProduct[]>(publicProducts);
  const [adminCategories, setAdminCategories] = useState<CategoryRecord[]>(publicCategories);
  const [internalsMap, setInternalsMap] = useState<Record<string, ProductInternalCost>>({});
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [orderInternalsMap, setOrderInternalsMap] = useState<Record<string, OrderInternalRecord>>({});
  const [coupons, setCoupons] = useState<CouponRecord[]>([]);
  const [zones, setZones] = useState<ShippingZone[]>(shippingZones);
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [reviews, setReviews] = useState<ReviewRecord[]>([]);
  const [questions, setQuestions] = useState<QuestionRecord[]>([]);
  const [returnRequests, setReturnRequests] = useState<ReturnRequestRecord[]>([]);
  const [referralClaims, setReferralClaims] = useState<ReferralClaimRecord[]>([]);
  const [pendingPayoutsCount, setPendingPayoutsCount] = useState(0);
  const [settingsDraft, setSettingsDraft] = useState<StoreSettings>(settings);
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [confirmAdminEmail, setConfirmAdminEmail] = useState('');
  const [transferAck, setTransferAck] = useState(false);
  const [transferBusy, setTransferBusy] = useState(false);

  // Orders detail state
  const [orderFilter, setOrderFilter] = useState<'all' | OrderStatus>('all');
  const [orderSearch, setOrderSearch] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<OrderRecord | null>(null);
  const [selectedItems, setSelectedItems] = useState<OrderItemRecord[]>([]);
  const [selectedLogs, setSelectedLogs] = useState<FulfillmentLogRecord[]>([]);
  const [selectedInternal, setSelectedInternal] = useState<OrderInternalRecord | null>(null);
  const [transitionNote, setTransitionNote] = useState('');
  const [trackingDraft, setTrackingDraft] = useState('');
  const [supplierRefDraft, setSupplierRefDraft] = useState('');
  const [adminNotesDraft, setAdminNotesDraft] = useState('');
  const [manualStatusDraft, setManualStatusDraft] = useState<OrderStatus>('pending_verification');
  const [customStatusTextDraft, setCustomStatusTextDraft] = useState('');
  const [customerStatusNoteDraft, setCustomerStatusNoteDraft] = useState('');
  const [syncingCoinCaps, setSyncingCoinCaps] = useState(false);

  // Loading & UI state
  const [seeding, setSeeding] = useState(false);
  const [loadingData, setLoadingData] = useState(false);

  // Product editor modal state
  const [editorState, setEditorState] = useState<{
    open: boolean;
    mode: 'create' | 'edit';
    product: CatalogProduct | null;
    internal: ProductInternalCost | null;
  }>({ open: false, mode: 'create', product: null, internal: null });

  // CSV Importer state
  const [csvMarginPct, setCsvMarginPct] = useState(22);
  const [csvDiscountPct, setCsvDiscountPct] = useState(8);
  const [csvZeroProfit, setCsvZeroProfit] = useState(false);
  const [csvPreview, setCsvPreview] = useState<CsvImportPreviewRow[]>([]);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [importingCsv, setImportingCsv] = useState(false);

  // Category editor state
  const [catEditId, setCatEditId] = useState<string | null>(null);
  const [catName, setCatName] = useState('');
  const [catSlug, setCatSlug] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catOrder, setCatOrder] = useState(1);
  const [catActive, setCatActive] = useState(true);
  const [catConfirmDelete, setCatConfirmDelete] = useState<string | null>(null);

  // Shipping Zone editor state
  const [zoneEditId, setZoneEditId] = useState<string | null>(null);
  const [zoneName, setZoneName] = useState('');
  const [zoneTier, setZoneTier] = useState<ShippingTier>('standard');
  const [zoneBaseFee, setZoneBaseFee] = useState(199);
  const [zoneAddonFee, setZoneAddonFee] = useState(40);
  const [zonePerKgFee, setZonePerKgFee] = useState(80);
  const [zoneDays, setZoneDays] = useState('3-5 working days');
  const [zoneCitiesText, setZoneCitiesText] = useState('');
  const [zoneActive, setZoneActive] = useState(true);
  const [zoneConfirmDelete, setZoneConfirmDelete] = useState<string | null>(null);

  // Customer search
  const [customerSearch, setCustomerSearch] = useState('');

  // Reviews & Q&A moderation
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [editingReplyId, setEditingReplyId] = useState<string | null>(null);

  // Markaz Live Stock Sync state
  const [markazPrefs, setMarkazPrefs] = useState<MarkazSyncPrefs>(() => {
    try {
      const raw = window.localStorage.getItem(MARKAZ_PREFS_KEY);
      return raw ? { ...DEFAULT_MARKAZ_PREFS, ...(JSON.parse(raw) as Partial<MarkazSyncPrefs>) } : DEFAULT_MARKAZ_PREFS;
    } catch {
      return DEFAULT_MARKAZ_PREFS;
    }
  });
  const [markazSyncing, setMarkazSyncing] = useState(false);
  const [markazLastSyncAt, setMarkazLastSyncAt] = useState<string | null>(() => {
    try {
      const raw = window.localStorage.getItem(MARKAZ_META_KEY);
      return raw ? (JSON.parse(raw) as { lastSyncAt?: string }).lastSyncAt ?? null : null;
    } catch {
      return null;
    }
  });
  const [markazLastResults, setMarkazLastResults] = useState<MarkazSyncRowResult[]>(() => {
    try {
      const raw = window.localStorage.getItem(MARKAZ_META_KEY);
      return raw ? (JSON.parse(raw) as { results?: MarkazSyncRowResult[] }).results ?? [] : [];
    } catch {
      return [];
    }
  });
  const [initialDataLoaded, setInitialDataLoaded] = useState(false);
  const autoCheckRanRef = React.useRef(false);

  const updateMarkazPrefs = useCallback((next: MarkazSyncPrefs) => {
    setMarkazPrefs(next);
    try {
      window.localStorage.setItem(MARKAZ_PREFS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    setSettingsDraft(settings);
  }, [settings]);

  // If somehow rendered while not admin, silently send home
  useEffect(() => {
    if (!isAdmin) {
      navigate('home');
    }
  }, [isAdmin, navigate]);

  const loadAdminData = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingData(true);
    try {
      const catalogLimit = resolveCatalogLimit(settings.maxCatalogProducts);
      const [
        prodSnap,
        catSnap,
        ordSnap,
        ordIntSnap,
        intSnap,
        cpnSnap,
        zoneSnap,
        profSnap,
        revSnap,
        qSnap,
        retSnap,
        refSnap,
        walletAppSnap,
        wdSnap,
      ] = await Promise.all([
        getDocs(query(collection(db, 'catalog_products'), limit(catalogLimit))),
        getDocs(query(collection(db, 'categories'), limit(60))),
        getDocs(query(collection(db, 'orders'), limit(200))),
        getDocs(query(collection(db, 'order_internals'), limit(200))),
        getDocs(query(collection(db, 'product_internals'), limit(catalogLimit))),
        getDocs(query(collection(db, 'coupons'), limit(150))),
        getDocs(query(collection(db, 'shipping_zones'), limit(40))),
        getDocs(query(collection(db, 'profiles'), limit(300))),
        getDocs(query(collection(db, 'reviews'), limit(200))),
        getDocs(query(collection(db, 'product_questions'), limit(200))),
        getDocs(query(collection(db, 'return_requests'), limit(150))),
        getDocs(query(collection(db, 'referral_claims'), limit(150))),
        getDocs(query(collection(db, 'wallet_applications'), limit(100))),
        getDocs(query(collection(db, 'withdrawal_requests'), limit(100))),
      ]);

      if (!prodSnap.empty) {
        const list = prodSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CatalogProduct, 'id'>) }));
        list.sort((a, b) => a.title.localeCompare(b.title));
        setAdminProducts(list);
      } else {
        setAdminProducts(publicProducts);
      }

      if (!catSnap.empty) {
        const list = catSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CategoryRecord, 'id'>) }));
        list.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
        setAdminCategories(list);
      } else {
        setAdminCategories(publicCategories);
      }

      const ordList = ordSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<OrderRecord, 'id'>) }));
      ordList.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setOrders(ordList);

      const oiMap: Record<string, OrderInternalRecord> = {};
      ordIntSnap.docs.forEach((d) => {
        oiMap[d.id] = d.data() as OrderInternalRecord;
      });
      setOrderInternalsMap(oiMap);

      const iMap: Record<string, ProductInternalCost> = { ...ADMIN_INITIAL_INTERNAL_COSTS };
      intSnap.docs.forEach((d) => {
        iMap[d.id] = d.data() as ProductInternalCost;
      });
      setInternalsMap(iMap);

      const allCoupons = cpnSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CouponRecord, 'id'>) }));
      const expiredCoupons = allCoupons.filter((c) => isCouponPastExpiry(c));
      const validCoupons = allCoupons.filter((c) => !isCouponPastExpiry(c));
      setCoupons(validCoupons);

      if (expiredCoupons.length > 0) {
        try {
          for (let i = 0; i < expiredCoupons.length; i += 400) {
            const batch = writeBatch(db);
            expiredCoupons.slice(i, i + 400).forEach((c) => {
              batch.delete(doc(db, 'coupons', c.id));
            });
            await batch.commit();
          }
          toast(
            `${expiredCoupons.length} expired coupon${expiredCoupons.length === 1 ? '' : 's'} automatically deleted.`,
            'info'
          );
          void refreshPublicCatalog();
        } catch (expErr) {
          console.warn('Expired coupon auto-delete warning:', expErr);
        }
      }

      if (!zoneSnap.empty) {
        setZones(zoneSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ShippingZone, 'id'>) })));
      }

      const profList = profSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<UserProfile, 'id'>) }));
      profList.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setProfiles(profList);

      const revList = revSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ReviewRecord, 'id'>) }));
      revList.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setReviews(revList);

      const qList = qSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<QuestionRecord, 'id'>) }));
      qList.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setQuestions(qList);

      const retList = retSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ReturnRequestRecord, 'id'>) }));
      retList.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setReturnRequests(retList);

      const refList = refSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ReferralClaimRecord, 'id'>) }));
      refList.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setReferralClaims(refList);

      const pApps = walletAppSnap.docs.filter((d) => d.data()?.status === 'pending_verification').length;
      const pWds = wdSnap.docs.filter((d) => {
        const st = d.data()?.status;
        return st === 'pending' || st === 'processing';
      }).length;
      setPendingPayoutsCount(pApps + pWds);
    } catch (err) {
      console.error('Admin load error:', err);
      toast(formatErr(err, 'Could not load all admin records.'), 'error');
    } finally {
      setLoadingData(false);
      setInitialDataLoaded(true);
    }
  }, [isAdmin, publicCategories, publicProducts, refreshPublicCatalog, settings.maxCatalogProducts, toast]);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  // ---------------------------------------------------------------------------
  // Markaz Live Stock & Price Auto-Sync
  // ---------------------------------------------------------------------------
  const handleRunMarkazSync = useCallback(
    async (silent = false) => {
      if (!user || !isAdmin || markazSyncing) return;

      const linked = adminProducts
        .map((p) => {
          const url = internalsMap[p.id]?.markazUrl || '';
          return url.includes('markaz.app/shop/product/') ? { product: p, url } : null;
        })
        .filter((x): x is { product: CatalogProduct; url: string } => Boolean(x));

      if (linked.length === 0) {
        if (!silent) toast('No products have Markaz URLs linked yet.', 'info');
        return;
      }

      setMarkazSyncing(true);
      try {
        const idToken = await user.getIdToken();
        const apiResults: Array<{
          productId: string;
          url: string;
          status: 'in_stock' | 'out_of_stock' | 'not_found' | 'error';
          markazPricePkr: number | null;
          checkedAt: string;
          reason?: string;
        }> = [];

        // Check in batches of 50 items so even very large catalogs stay fast & reliable
        for (let i = 0; i < linked.length; i += 50) {
          const chunk = linked.slice(i, i + 50).map((x) => ({
            productId: x.product.id,
            url: x.url,
          }));
          const resp = await fetch('/api/markaz/check-stock', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({ items: chunk }),
          });
          const body = (await resp.json().catch(() => ({}))) as {
            error?: string;
            results?: typeof apiResults;
          };
          if (!resp.ok) {
            throw new Error(body.error || `Stock check failed (HTTP ${resp.status})`);
          }
          if (Array.isArray(body.results)) {
            apiResults.push(...body.results);
          }
        }

        const nowIso = new Date().toISOString();
        const updatedProducts = new Map<string, CatalogProduct>();
        const updatedInternals: Record<string, ProductInternalCost> = {};
        const reportRows: MarkazSyncRowResult[] = [];
        const writes: Array<() => Promise<void>> = [];

        const pendingProds: Array<{ id: string; prod: CatalogProduct; internal?: ProductInternalCost }> = [];

        for (const r of apiResults) {
          const prod = adminProducts.find((p) => p.id === r.productId);
          if (!prod) continue;
          const info = internalsMap[prod.id];
          const prevCost = info?.basePricePkr ?? 0;

          let nextProd: CatalogProduct = { ...prod };
          let nextInt: ProductInternalCost | undefined = info ? { ...info } : undefined;
          let changedProd = false;
          let changedInt = false;
          const actions: string[] = [];

          if (r.status === 'out_of_stock' || r.status === 'not_found') {
            if (prod.stockQty > 0) {
              nextProd.stockQty = 0;
              changedProd = true;
              actions.push('Set Stock = 0');
            }
            if (markazPrefs.outOfStockAction === 'hide_product' && prod.isActive) {
              nextProd.isActive = false;
              changedProd = true;
              actions.push('Hidden');
            }
          } else if (r.status === 'in_stock') {
            if (markazPrefs.autoRestock && prod.stockQty <= 0) {
              nextProd.stockQty = markazPrefs.restockQty;
              nextProd.isActive = true;
              changedProd = true;
              actions.push(`Restocked (${markazPrefs.restockQty})`);
            }
          }

          if (
            markazPrefs.autoUpdatePrice &&
            r.markazPricePkr != null &&
            r.markazPricePkr > 0 &&
            nextInt &&
            r.markazPricePkr !== prevCost
          ) {
            const pricing = calculateProductPricing({
              basePricePkr: r.markazPricePkr,
              marginType: nextInt.marginType,
              profitMarginValue: nextInt.profitMarginValue,
              discountBasis: nextInt.discountBasis,
              productDiscountPercent: nextProd.productDiscountPercent,
              minAllowedProfitPkr: 0,
            });
            nextInt.basePricePkr = r.markazPricePkr;
            nextInt.updatedAt = nowIso;
            nextProd.compareAtPricePkr = Math.round(pricing.preDiscountPricePkr);
            nextProd.finalUnitPricePkr = Math.round(pricing.finalUnitPricePkr);
            changedProd = true;
            changedInt = true;
            actions.push(`Cost ${formatPkr(prevCost)} → ${formatPkr(r.markazPricePkr)}`);
          }

          if (changedProd) {
            nextProd.lastVerifiedAt = nowIso;
            nextProd.updatedAt = nowIso;
            updatedProducts.set(prod.id, nextProd);
          }
          if (changedInt && nextInt) {
            updatedInternals[prod.id] = nextInt;
          }
          if (changedProd || changedInt) {
            pendingProds.push({
              id: prod.id,
              prod: nextProd,
              internal: changedInt ? nextInt : undefined,
            });
          }

          reportRows.push({
            productId: prod.id,
            title: prod.title,
            sku: prod.sku,
            url: r.url,
            status: r.status,
            previousCostPkr: prevCost,
            markazPricePkr: r.markazPricePkr,
            actionTaken:
              actions.length > 0
                ? actions.join(', ')
                : r.status === 'error'
                  ? 'Skipped'
                  : 'No change',
            reason: r.reason,
            checkedAt: r.checkedAt,
          });
        }

        // Persist changed items in Firestore batches (chunks of 20 products)
        for (let i = 0; i < pendingProds.length; i += 20) {
          const chunk = pendingProds.slice(i, i + 20);
          writes.push(async () => {
            const batch = writeBatch(db);
            chunk.forEach((entry) => {
              batch.set(
                doc(db, 'catalog_products', entry.id),
                stripNullish(entry.prod as unknown as Record<string, unknown>)
              );
              if (entry.internal) {
                batch.set(
                  doc(db, 'product_internals', entry.id),
                  stripNullish(entry.internal as unknown as Record<string, unknown>)
                );
              }
            });
            await batch.commit();
          });
        }
        for (const fn of writes) {
          await fn();
        }

        if (updatedProducts.size > 0) {
          setAdminProducts((prev) => prev.map((p) => updatedProducts.get(p.id) ?? p));
          await refreshPublicCatalog();
        }
        if (Object.keys(updatedInternals).length > 0) {
          setInternalsMap((prev) => ({ ...prev, ...updatedInternals }));
        }

        // Sort report so out-of-stock / changed rows appear first
        reportRows.sort((a, b) => {
          const score = (r: MarkazSyncRowResult) =>
            r.actionTaken !== 'No change' && r.actionTaken !== 'Skipped'
              ? 0
              : r.status === 'out_of_stock' || r.status === 'not_found'
                ? 1
                : r.status === 'error'
                  ? 2
                  : 3;
          return score(a) - score(b);
        });

        setMarkazLastSyncAt(nowIso);
        setMarkazLastResults(reportRows);
        try {
          window.localStorage.setItem(
            MARKAZ_META_KEY,
            JSON.stringify({ lastSyncAt: nowIso, results: reportRows })
          );
        } catch {
          // ignore storage quota errors
        }

        const outCount = reportRows.filter(
          (r) => r.status === 'out_of_stock' || r.status === 'not_found'
        ).length;
        if (!silent || pendingProds.length > 0) {
          toast(
            `Markaz sync done: ${reportRows.length} checked · ${outCount} out of stock · ${pendingProds.length} updated`,
            pendingProds.length > 0 ? 'info' : 'success'
          );
        }
      } catch (err) {
        if (!silent) {
          toast(formatErr(err, 'Markaz stock sync failed.'), 'error');
        } else {
          console.warn('Silent Markaz auto-sync error:', err);
        }
      } finally {
        setMarkazSyncing(false);
      }
    },
    [adminProducts, internalsMap, isAdmin, markazPrefs, markazSyncing, refreshPublicCatalog, toast, user]
  );

  // Auto-check Markaz stock once when owner opens dashboard (if > 60 min since last check)
  useEffect(() => {
    if (!initialDataLoaded || !isAdmin || !markazPrefs.autoCheckOnOpen || autoCheckRanRef.current) {
      return;
    }
    const lastMs = markazLastSyncAt ? Date.parse(markazLastSyncAt) : 0;
    const sixtyMinMs = 60 * 60 * 1000;
    if (Date.now() - lastMs >= sixtyMinMs) {
      autoCheckRanRef.current = true;
      void handleRunMarkazSync(true);
    }
  }, [handleRunMarkazSync, initialDataLoaded, isAdmin, markazLastSyncAt, markazPrefs.autoCheckOnOpen]);

  // Optional auto-repeat timer while Owner keeps Admin Dashboard open
  useEffect(() => {
    if (!isAdmin || !markazPrefs.intervalMinutes || markazPrefs.intervalMinutes <= 0) return;
    const id = window.setInterval(
      () => void handleRunMarkazSync(true),
      markazPrefs.intervalMinutes * 60 * 1000
    );
    return () => window.clearInterval(id);
  }, [handleRunMarkazSync, isAdmin, markazPrefs.intervalMinutes]);

  // ---------------------------------------------------------------------------
  // Orders Fulfillment Actions
  // ---------------------------------------------------------------------------
  const openOrderDetail = async (order: OrderRecord) => {
    setSelectedOrder(order);
    setTrackingDraft(order.trackingNumber || '');
    setManualStatusDraft(order.status);
    setCustomStatusTextDraft(order.customStatusText || '');
    setCustomerStatusNoteDraft(order.customerStatusNote || '');
    setTransitionNote('');
    try {
      const [itemSnap, logSnap, intSnap] = await Promise.all([
        getDocs(collection(db, 'orders', order.id, 'items')),
        getDocs(collection(db, 'orders', order.id, 'fulfillment_logs')),
        getDoc(doc(db, 'order_internals', order.id)),
      ]);
      const items = itemSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<OrderItemRecord, 'id'>) }));
      setSelectedItems(items);
      const logs = logSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FulfillmentLogRecord, 'id'>) }));
      logs.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setSelectedLogs(logs);
      if (intSnap.exists()) {
        const internalData = intSnap.data() as OrderInternalRecord;
        setSelectedInternal(internalData);
        setSupplierRefDraft(internalData.supplierReference || '');
        setAdminNotesDraft(internalData.adminNotes || '');
      } else {
        const cost = items.reduce((sum, it) => {
          const intInfo = internalsMap[it.productId] || ADMIN_INITIAL_INTERNAL_COSTS[it.productId];
          return sum + (intInfo?.basePricePkr ?? Math.round(it.unitPricePkr * 0.78)) * it.quantity;
        }, 0);
        const profit = Math.round(
          order.subtotalPkr - (order.couponDiscountPkr || 0) - (order.coinsDiscountPkr || 0) - cost
        );
        setSelectedInternal({
          orderId: order.id,
          supplierCostTotalPkr: Math.round(cost),
          expectedNetProfitPkr: profit,
          supplierReference: '',
          adminNotes: '',
        });
        setSupplierRefDraft('');
        setAdminNotesDraft('');
      }
    } catch (err) {
      toast(formatErr(err, 'Could not load order details.'), 'error');
    }
  };

  const handleSaveOrderNotes = async () => {
    if (!selectedOrder) return;
    const nowIso = new Date().toISOString();
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'orders', selectedOrder.id), {
        trackingNumber: trackingDraft.trim().slice(0, 80),
        customStatusText: customStatusTextDraft.trim().slice(0, 80),
        customerStatusNote: customerStatusNoteDraft.trim().slice(0, 300),
        updatedAt: nowIso,
      });
      const intPayload: OrderInternalRecord = {
        orderId: selectedOrder.id,
        supplierCostTotalPkr: selectedInternal?.supplierCostTotalPkr ?? 0,
        expectedNetProfitPkr: selectedInternal?.expectedNetProfitPkr ?? 0,
        supplierReference: supplierRefDraft.trim().slice(0, 120),
        adminNotes: adminNotesDraft.trim().slice(0, 1000),
        updatedAt: nowIso,
      };
      batch.set(doc(db, 'order_internals', selectedOrder.id), stripNullish(intPayload as unknown as Record<string, unknown>));
      await batch.commit();

      const updatedOrder: OrderRecord = {
        ...selectedOrder,
        trackingNumber: trackingDraft.trim(),
        customStatusText: customStatusTextDraft.trim().slice(0, 80),
        customerStatusNote: customerStatusNoteDraft.trim().slice(0, 300),
        updatedAt: nowIso,
      };
      setSelectedOrder(updatedOrder);
      setSelectedInternal(intPayload);
      setOrders((prev) => prev.map((o) => (o.id === updatedOrder.id ? updatedOrder : o)));
      setOrderInternalsMap((prev) => ({ ...prev, [selectedOrder.id]: intPayload }));
      toast('Tracking, status note & supplier ref saved!', 'success');
    } catch (err) {
      toast(formatErr(err, 'Could not save order notes.'), 'error');
    }
  };

  const handleAdvanceStatus = async (toStatus: OrderStatus) => {
    if (!selectedOrder || !user) return;
    const nowIso = new Date().toISOString();
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'orders', selectedOrder.id), {
        status: toStatus,
        customStatusText: customStatusTextDraft.trim().slice(0, 80),
        customerStatusNote: customerStatusNoteDraft.trim().slice(0, 300),
        trackingNumber: trackingDraft.trim().slice(0, 80),
        updatedAt: nowIso,
      });
      const intPayload: OrderInternalRecord = {
        orderId: selectedOrder.id,
        supplierCostTotalPkr: selectedInternal?.supplierCostTotalPkr ?? 0,
        expectedNetProfitPkr: selectedInternal?.expectedNetProfitPkr ?? 0,
        supplierReference: supplierRefDraft.trim().slice(0, 120),
        adminNotes: adminNotesDraft.trim().slice(0, 1000),
        updatedAt: nowIso,
      };
      batch.set(doc(db, 'order_internals', selectedOrder.id), stripNullish(intPayload as unknown as Record<string, unknown>));
      const logId = sanitizeDocId(`log-${Date.now()}-${toStatus}`);
      const labelNote = customStatusTextDraft.trim() ? ` [${customStatusTextDraft.trim()}]` : '';
      const noteText =
        transitionNote.trim() ||
        `Status set to ${ORDER_STATUS_META[toStatus].label}${labelNote} (manual owner update).`;
      batch.set(doc(db, 'orders', selectedOrder.id, 'fulfillment_logs', logId), {
        orderId: selectedOrder.id,
        actorId: user.uid,
        fromStatus: selectedOrder.status,
        toStatus,
        note: noteText.slice(0, 500),
        createdAt: nowIso,
      });
      await batch.commit();

      const updated: OrderRecord = {
        ...selectedOrder,
        status: toStatus,
        customStatusText: customStatusTextDraft.trim().slice(0, 80),
        customerStatusNote: customerStatusNoteDraft.trim().slice(0, 300),
        trackingNumber: trackingDraft.trim(),
        updatedAt: nowIso,
      };
      setManualStatusDraft(toStatus);
      setSelectedOrder(updated);
      setSelectedInternal(intPayload);
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      setOrderInternalsMap((prev) => ({ ...prev, [updated.id]: intPayload }));
      setSelectedLogs((prev) => [
        { id: logId, orderId: updated.id, actorId: user.uid, fromStatus: selectedOrder.status, toStatus, note: noteText, createdAt: nowIso },
        ...prev,
      ]);
      setTransitionNote('');
      toast(`Order updated to "${updated.customStatusText || ORDER_STATUS_META[toStatus].label}"`, 'success');
    } catch (err) {
      toast(formatErr(err, 'Could not update order status.'), 'error');
    }
  };

  const handleCopySupplierSheet = async () => {
    if (!selectedOrder) return;
    const sheetLines = [
      `=== KAJUFA -> MARKAZ SUPPLIER ORDER SHEET ===`,
      `Order #: ${selectedOrder.orderNumber}`,
      `Date: ${(selectedOrder.createdAt || '').slice(0, 10)}`,
      `Status: ${ORDER_STATUS_META[selectedOrder.status].label}`,
      ``,
      `CUSTOMER & COD DETAILS:`,
      `Name: ${selectedOrder.recipientName}`,
      `Phone: ${selectedOrder.phone}`,
      `City: ${selectedOrder.city}`,
      `Address: ${selectedOrder.streetAddress}${selectedOrder.landmark ? ` (${selectedOrder.landmark})` : ''}`,
      `Collect COD Amount: ${formatPkr(selectedOrder.totalPayablePkr)}`,
      ``,
      `ITEMS TO ORDER:`,
      ...selectedItems.map((it, idx) => {
        const info = internalsMap[it.productId] || ADMIN_INITIAL_INTERNAL_COSTS[it.productId];
        return `${idx + 1}. ${it.titleSnapshot}
   Variant: ${it.variantNameSnapshot || 'Standard'} | Qty: ${it.quantity}
   Markaz Code: ${info?.supplierSku || it.skuSnapshot} | Cost est: ${formatPkr(info?.basePricePkr ?? 0)}
   Link: ${info?.markazUrl || 'N/A'}`;
      }),
      ``,
      `Supplier Ref: ${supplierRefDraft || '(add after placing on Markaz)'}`,
    ];
    try {
      await navigator.clipboard.writeText(sheetLines.join('\n'));
      toast('Markaz Supplier Order Sheet copied!', 'success');
    } catch {
      toast('Clipboard blocked — copy manually.', 'error');
    }
  };

  // ---------------------------------------------------------------------------
  // Seed Catalog
  // ---------------------------------------------------------------------------
  const handleSeedMarkazCatalog = async () => {
    if (!isAdmin) return;
    setSeeding(true);
    try {
      const nowIso = new Date().toISOString();
      const existingCatIds = new Set(adminCategories.map((c) => c.id));
      const existingProdIds = new Set(adminProducts.map((p) => p.id));
      const existingSkus = new Set(adminProducts.map((p) => p.sku.toLowerCase()));

      const b1 = writeBatch(db);
      let b1Ops = 0;
      if (adminProducts.length === 0) {
        b1.set(doc(db, 'store_settings', 'main'), stripNullish({ ...settingsDraft, updatedAt: nowIso }));
        b1Ops++;
        DEFAULT_SHIPPING_ZONES.forEach((z) => {
          b1.set(doc(db, 'shipping_zones', z.id), stripNullish({ ...z, updatedAt: nowIso }));
          b1Ops++;
        });
        DEFAULT_COUPONS.forEach((c) => {
          b1.set(doc(db, 'coupons', c.code.toUpperCase()), stripNullish({ ...c, updatedAt: nowIso }));
          b1Ops++;
        });
      }
      INITIAL_CATEGORIES.forEach((cat) => {
        if (!existingCatIds.has(cat.id)) {
          b1.set(doc(db, 'categories', cat.id), stripNullish({ ...cat, isActive: true, updatedAt: nowIso }));
          b1Ops++;
        }
      });
      if (b1Ops > 0) {
        await b1.commit();
      }

      const toAdd = INITIAL_PUBLIC_PRODUCTS.filter(
        (prod) => !existingProdIds.has(prod.id) && !existingSkus.has(prod.sku.toLowerCase())
      );
      const skipped = INITIAL_PUBLIC_PRODUCTS.length - toAdd.length;

      const sanitizeSeedProduct = (prod: (typeof INITIAL_PUBLIC_PRODUCTS)[number]) =>
        stripNullish({
          ...prod,
          title: prod.title.slice(0, 180),
          slug: prod.slug ? prod.slug.slice(0, 180).replace(/-+$/, '') : undefined,
          shortDescription: prod.shortDescription ? prod.shortDescription.slice(0, 320) : undefined,
          description: prod.description ? prod.description.slice(0, 4000) : undefined,
          lastVerifiedAt: nowIso,
          updatedAt: nowIso,
        });

      let added = 0;
      for (let i = 0; i < toAdd.length; i += 20) {
        const chunk = toAdd.slice(i, i + 20);
        try {
          const bx = writeBatch(db);
          chunk.forEach((prod) => {
            bx.set(doc(db, 'catalog_products', prod.id), sanitizeSeedProduct(prod));
            const internal = ADMIN_INITIAL_INTERNAL_COSTS[prod.id];
            if (internal) {
              bx.set(doc(db, 'product_internals', prod.id), stripNullish({ ...internal, updatedAt: nowIso }));
            }
          });
          await bx.commit();
          added += chunk.length;
        } catch {
          for (const prod of chunk) {
            try {
              const single = writeBatch(db);
              single.set(doc(db, 'catalog_products', prod.id), sanitizeSeedProduct(prod));
              const internal = ADMIN_INITIAL_INTERNAL_COSTS[prod.id];
              if (internal) {
                single.set(doc(db, 'product_internals', prod.id), stripNullish({ ...internal, updatedAt: nowIso }));
              }
              await single.commit();
              added += 1;
            } catch (rowErr) {
              console.error('Seed row failed:', prod.sku, rowErr);
            }
          }
        }
      }

      await refreshPublicCatalog();
      await loadAdminData();
      if (toAdd.length === 0) {
        toast(`All ${INITIAL_PUBLIC_PRODUCTS.length} catalog products are already live in Firestore!`, 'info');
      } else {
        toast(`Added ${added} new products (skipped ${skipped} existing duplicates)!`, 'success');
      }
    } catch (err) {
      toast(formatErr(err, 'Seeding failed.'), 'error');
    } finally {
      setSeeding(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Single Product CRUD & Bulk Actions
  // ---------------------------------------------------------------------------
  const handleSaveProduct = async (product: CatalogProduct, internal: ProductInternalCost) => {
    const safeProduct: CatalogProduct = {
      ...product,
      maxCoinDiscountPerUnitPkr: computeMaxCoinDiscountPerUnitPkr(
        product.finalUnitPricePkr,
        internal.basePricePkr
      ),
    };
    const batch = writeBatch(db);
    batch.set(doc(db, 'catalog_products', safeProduct.id), stripNullish(safeProduct as unknown as Record<string, unknown>));
    batch.set(doc(db, 'product_internals', safeProduct.id), stripNullish(internal as unknown as Record<string, unknown>));
    await batch.commit();

    setAdminProducts((prev) => {
      const exists = prev.some((p) => p.id === safeProduct.id);
      const next = exists ? prev.map((p) => (p.id === safeProduct.id ? safeProduct : p)) : [safeProduct, ...prev];
      return next.sort((a, b) => a.title.localeCompare(b.title));
    });
    setInternalsMap((prev) => ({ ...prev, [safeProduct.id]: internal }));
    await refreshPublicCatalog();
    toast(`Saved "${safeProduct.title}"`, 'success');
  };

  const handleSyncCoinCaps = async () => {
    if (!isAdmin || adminProducts.length === 0) return;
    setSyncingCoinCaps(true);
    try {
      const nowIso = new Date().toISOString();
      let updatedCount = 0;
      for (let i = 0; i < adminProducts.length; i += 25) {
        const chunk = adminProducts.slice(i, i + 25);
        const batch = writeBatch(db);
        let ops = 0;
        for (const prod of chunk) {
          const intInfo = internalsMap[prod.id] || ADMIN_INITIAL_INTERNAL_COSTS[prod.id];
          if (!intInfo) continue;
          const cap = computeMaxCoinDiscountPerUnitPkr(prod.finalUnitPricePkr, intInfo.basePricePkr);
          if (prod.maxCoinDiscountPerUnitPkr !== cap) {
            batch.update(doc(db, 'catalog_products', prod.id), {
              maxCoinDiscountPerUnitPkr: cap,
              updatedAt: nowIso,
            });
            ops++;
            updatedCount++;
          }
        }
        if (ops > 0) await batch.commit();
      }
      await refreshPublicCatalog();
      await loadAdminData();
      toast(
        updatedCount > 0
          ? `Synced coin profit limits on ${updatedCount} product(s)!`
          : 'All live products already have up-to-date coin profit limits!',
        'success'
      );
    } catch (err) {
      toast(formatErr(err, 'Could not sync coin limits.'), 'error');
    } finally {
      setSyncingCoinCaps(false);
    }
  };

  const handleToggleProductActive = async (product: CatalogProduct) => {
    const nextActive = !product.isActive;
    const nowIso = new Date().toISOString();
    try {
      await updateDoc(doc(db, 'catalog_products', product.id), { isActive: nextActive, updatedAt: nowIso });
      setAdminProducts((prev) => prev.map((p) => (p.id === product.id ? { ...p, isActive: nextActive } : p)));
      await refreshPublicCatalog();
      toast(nextActive ? 'Product is now visible on store' : 'Product hidden from store', 'info');
    } catch (err) {
      toast(formatErr(err, 'Could not update visibility. Sync catalog to Firestore first.'), 'error');
    }
  };

  const handleDeleteProduct = async (product: CatalogProduct) => {
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'catalog_products', product.id));
      batch.delete(doc(db, 'product_internals', product.id));
      await batch.commit();
      setAdminProducts((prev) => prev.filter((p) => p.id !== product.id));
      setInternalsMap((prev) => {
        const next = { ...prev };
        delete next[product.id];
        return next;
      });
      await refreshPublicCatalog();
      toast(`Deleted "${product.title}"`, 'info');
    } catch (err) {
      toast(formatErr(err, 'Could not delete product.'), 'error');
    }
  };

  const handleBulkApplyDiscount = async (productIds: string[], discountPct: number) => {
    const pct = Math.min(90, Math.max(0, Math.round(discountPct)));
    const nowIso = new Date().toISOString();
    try {
      const updatedMap = new Map<string, CatalogProduct>();
      for (let i = 0; i < productIds.length; i += 40) {
        const chunk = productIds.slice(i, i + 40);
        const batch = writeBatch(db);
        chunk.forEach((id) => {
          const p = adminProducts.find((x) => x.id === id);
          if (!p) return;
          const baseCompare = Math.max(p.compareAtPricePkr, p.finalUnitPricePkr);
          const newFinal = Math.round(baseCompare * (1 - pct / 100));
          const updated: CatalogProduct = {
            ...p,
            productDiscountPercent: pct,
            compareAtPricePkr: baseCompare,
            finalUnitPricePkr: Math.max(0, newFinal),
            updatedAt: nowIso,
          };
          updatedMap.set(id, updated);
          batch.set(doc(db, 'catalog_products', id), stripNullish(updated as unknown as Record<string, unknown>));
        });
        await batch.commit();
      }
      setAdminProducts((prev) => prev.map((p) => updatedMap.get(p.id) ?? p));
      await refreshPublicCatalog();
      toast(`Applied ${pct}% discount to ${updatedMap.size} products`, 'success');
    } catch (err) {
      toast(formatErr(err, 'Bulk discount update failed.'), 'error');
    }
  };

  const handleBulkAdjustMargin = async (productIds: string[], marginPct: number) => {
    const mPct = Math.min(200, Math.max(0, marginPct));
    const nowIso = new Date().toISOString();
    try {
      const updatedProds = new Map<string, CatalogProduct>();
      const updatedInts: Record<string, ProductInternalCost> = {};
      for (let i = 0; i < productIds.length; i += 25) {
        const chunk = productIds.slice(i, i + 25);
        const batch = writeBatch(db);
        chunk.forEach((id) => {
          const p = adminProducts.find((x) => x.id === id);
          const info = internalsMap[id];
          if (!p || !info) return;
          const pricing = calculateProductPricing({
            basePricePkr: info.basePricePkr,
            marginType: 'percent',
            profitMarginValue: mPct,
            discountBasis: info.discountBasis,
            productDiscountPercent: p.productDiscountPercent,
            minAllowedProfitPkr: 0,
          });
          const nextProd: CatalogProduct = {
            ...p,
            compareAtPricePkr: Math.round(pricing.preDiscountPricePkr),
            finalUnitPricePkr: Math.round(pricing.finalUnitPricePkr),
            updatedAt: nowIso,
          };
          const nextInt: ProductInternalCost = {
            ...info,
            marginType: 'percent',
            profitMarginValue: mPct,
            updatedAt: nowIso,
          };
          updatedProds.set(id, nextProd);
          updatedInts[id] = nextInt;
          batch.set(doc(db, 'catalog_products', id), stripNullish(nextProd as unknown as Record<string, unknown>));
          batch.set(doc(db, 'product_internals', id), stripNullish(nextInt as unknown as Record<string, unknown>));
        });
        await batch.commit();
      }
      setAdminProducts((prev) => prev.map((p) => updatedProds.get(p.id) ?? p));
      setInternalsMap((prev) => ({ ...prev, ...updatedInts }));
      await refreshPublicCatalog();
      toast(`Updated margin to ${mPct}% on ${updatedProds.size} products`, 'success');
    } catch (err) {
      toast(formatErr(err, 'Bulk margin update failed.'), 'error');
    }
  };

  const handleBulkSetActive = async (productIds: string[], isActive: boolean) => {
    const nowIso = new Date().toISOString();
    try {
      for (let i = 0; i < productIds.length; i += 40) {
        const chunk = productIds.slice(i, i + 40);
        const batch = writeBatch(db);
        chunk.forEach((id) => {
          const p = adminProducts.find((x) => x.id === id);
          if (!p) return;
          batch.set(doc(db, 'catalog_products', id), stripNullish({ ...p, isActive, updatedAt: nowIso }));
        });
        await batch.commit();
      }
      const idSet = new Set(productIds);
      setAdminProducts((prev) => prev.map((p) => (idSet.has(p.id) ? { ...p, isActive } : p)));
      await refreshPublicCatalog();
      toast(`${isActive ? 'Shown' : 'Hidden'} ${productIds.length} products`, 'success');
    } catch (err) {
      toast(formatErr(err, 'Bulk visibility update failed.'), 'error');
    }
  };

  const handleBulkDelete = async (productIds: string[]) => {
    try {
      for (let i = 0; i < productIds.length; i += 25) {
        const chunk = productIds.slice(i, i + 25);
        const batch = writeBatch(db);
        chunk.forEach((id) => {
          batch.delete(doc(db, 'catalog_products', id));
          batch.delete(doc(db, 'product_internals', id));
        });
        await batch.commit();
      }
      const idSet = new Set(productIds);
      setAdminProducts((prev) => prev.filter((p) => !idSet.has(p.id)));
      await refreshPublicCatalog();
      toast(`Deleted ${productIds.length} products`, 'info');
    } catch (err) {
      toast(formatErr(err, 'Bulk delete failed.'), 'error');
    }
  };

  // ---------------------------------------------------------------------------
  // Categories CRUD
  // ---------------------------------------------------------------------------
  const resetCategoryForm = () => {
    setCatEditId(null);
    setCatName('');
    setCatSlug('');
    setCatDesc('');
    setCatOrder(adminCategories.length + 1);
    setCatActive(true);
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = catName.trim();
    const cleanSlug = sanitizeDocId((catSlug.trim() || cleanName).toLowerCase()).slice(0, 80);
    if (!cleanName || !cleanSlug) {
      toast('Enter a valid category name.', 'error');
      return;
    }
    const id = catEditId || sanitizeDocId(`cat-${cleanSlug}`);
    const payload: CategoryRecord = {
      id,
      name: cleanName.slice(0, 80),
      slug: cleanSlug,
      description: catDesc.trim().slice(0, 280),
      sortOrder: Math.max(0, Math.round(Number(catOrder) || 0)),
      isActive: catActive,
    };
    try {
      await setDoc(doc(db, 'categories', id), stripNullish({ ...payload, updatedAt: new Date().toISOString() }));
      setAdminCategories((prev) => {
        const exists = prev.some((c) => c.id === id);
        const next = exists ? prev.map((c) => (c.id === id ? payload : c)) : [...prev, payload];
        return next.sort((a, b) => a.sortOrder - b.sortOrder);
      });
      await refreshPublicCatalog();
      resetCategoryForm();
      toast(`Category "${cleanName}" saved!`, 'success');
    } catch (err) {
      toast(formatErr(err, 'Could not save category.'), 'error');
    }
  };

  const handleDeleteCategory = async (cat: CategoryRecord) => {
    try {
      await deleteDoc(doc(db, 'categories', cat.id));
      setAdminCategories((prev) => prev.filter((c) => c.id !== cat.id));
      setCatConfirmDelete(null);
      await refreshPublicCatalog();
      toast(`Category "${cat.name}" deleted`, 'info');
    } catch (err) {
      toast(formatErr(err, 'Could not delete category.'), 'error');
    }
  };

  // ---------------------------------------------------------------------------
  // Shipping Zones CRUD
  // ---------------------------------------------------------------------------
  const resetZoneForm = () => {
    setZoneEditId(null);
    setZoneName('');
    setZoneTier('standard');
    setZoneBaseFee(199);
    setZoneAddonFee(40);
    setZonePerKgFee(80);
    setZoneDays('3-5 working days');
    setZoneCitiesText('');
    setZoneActive(true);
  };

  const handleSaveZone = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = zoneName.trim();
    if (!cleanName) {
      toast('Enter a zone name.', 'error');
      return;
    }
    const id = zoneEditId || sanitizeDocId(`zone-${cleanName.toLowerCase()}`);
    const cities = zoneCitiesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 100);
    const payload: ShippingZone = {
      id,
      name: cleanName.slice(0, 80),
      tier: zoneTier,
      cities,
      baseFeePkr: Math.max(0, Math.round(Number(zoneBaseFee) || 0)),
      addonItemFeePkr: Math.max(0, Math.round(Number(zoneAddonFee) || 0)),
      perKgFeePkr: Math.max(0, Math.round(Number(zonePerKgFee) || 0)),
      estimatedDays: (zoneDays.trim() || '3-5 working days').slice(0, 40),
      isActive: zoneActive,
    };
    try {
      await setDoc(doc(db, 'shipping_zones', id), stripNullish({ ...payload, updatedAt: new Date().toISOString() }));
      setZones((prev) => {
        const exists = prev.some((z) => z.id === id);
        return exists ? prev.map((z) => (z.id === id ? payload : z)) : [...prev, payload];
      });
      await refreshPublicCatalog();
      resetZoneForm();
      toast(`Shipping zone "${cleanName}" saved!`, 'success');
    } catch (err) {
      toast(formatErr(err, 'Could not save shipping zone.'), 'error');
    }
  };

  const handleDeleteZone = async (z: ShippingZone) => {
    try {
      await deleteDoc(doc(db, 'shipping_zones', z.id));
      setZones((prev) => prev.filter((x) => x.id !== z.id));
      setZoneConfirmDelete(null);
      await refreshPublicCatalog();
      toast(`Zone "${z.name}" deleted`, 'info');
    } catch (err) {
      toast(formatErr(err, 'Could not delete zone.'), 'error');
    }
  };

  // ---------------------------------------------------------------------------
  // CSV Import
  // ---------------------------------------------------------------------------
  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    e.target.value = '';
    const preview = parseCatalogCsvForPreview(text, adminProducts, csvMarginPct, csvDiscountPct, {
      zeroProfit: csvZeroProfit,
    });
    setCsvPreview(preview);
    toast(
      csvZeroProfit
        ? `Parsed ${preview.length} unique products with Zero Profit (exact base cost)`
        : `Parsed ${preview.length} unique products for diff preview`,
      'info'
    );
  };

  const applyZeroProfitToPreview = () => {
    setCsvPreview((prev) =>
      prev.map((row) => {
        const base = Math.max(0, Math.round(row.internal.basePricePkr));
        const existingProd = adminProducts.find((p) => p.id === row.id);
        return {
          ...row,
          basePricePkr: base,
          finalUnitPricePkr: base,
          compareAtPricePkr: base,
          productDiscountPercent: 0,
          priceDiffPkr: existingProd ? base - existingProd.finalUnitPricePkr : 0,
          product: {
            ...row.product,
            productDiscountPercent: 0,
            finalUnitPricePkr: base,
            compareAtPricePkr: base,
            maxCoinDiscountPerUnitPkr: 0,
            freeDelivery: false,
          },
          internal: {
            ...row.internal,
            basePricePkr: base,
            marginType: 'fixed',
            profitMarginValue: 0,
            discountBasis: 'base_only',
          },
        };
      })
    );
  };

  const handleToggleCsvZeroProfit = (enabled: boolean) => {
    setCsvZeroProfit(enabled);
    if (enabled && csvPreview.length > 0) {
      applyZeroProfitToPreview();
      toast(`Zero Profit applied to all ${csvPreview.length} preview products (Rs. 0 margin, 0% discount).`, 'success');
    }
  };

  const handleApplyZeroProfit = () => {
    setCsvZeroProfit(true);
    setCsvMarginPct(0);
    setCsvDiscountPct(0);
    if (csvPreview.length > 0) {
      applyZeroProfitToPreview();
      toast(`Set Zero Profit on all ${csvPreview.length} preview products (no extra charges).`, 'success');
    } else {
      toast('Zero Profit mode enabled for next CSV import.', 'info');
    }
  };

  const handleApplyHalfDiscount8 = () => {
    if (csvPreview.length === 0) return;
    setCsvZeroProfit(false);
    const halfCount = Math.ceil(csvPreview.length / 2);
    setCsvPreview((prev) =>
      prev.map((row, idx) => {
        const disc = idx < halfCount ? 8 : 0;
        const pricing = calculateProductPricing({
          basePricePkr: row.internal.basePricePkr,
          marginType: row.internal.marginType,
          profitMarginValue: row.internal.profitMarginValue,
          discountBasis: row.internal.discountBasis,
          productDiscountPercent: disc,
        });
        const finalPrice = Math.round(pricing.finalUnitPricePkr);
        const compareAt = Math.round(pricing.preDiscountPricePkr);
        const existingProd = adminProducts.find((p) => p.id === row.id);
        return {
          ...row,
          productDiscountPercent: disc,
          finalUnitPricePkr: finalPrice,
          compareAtPricePkr: compareAt,
          priceDiffPkr: existingProd ? finalPrice - existingProd.finalUnitPricePkr : 0,
          product: {
            ...row.product,
            productDiscountPercent: disc,
            finalUnitPricePkr: finalPrice,
            compareAtPricePkr: compareAt,
          },
        };
      })
    );
    toast(`Applied 8% discount on ${halfCount}/${csvPreview.length} products (0% on remaining).`, 'success');
  };

  const handleCommitCsvImport = async () => {
    if (csvPreview.length === 0) return;
    setImportingCsv(true);
    try {
      const nowIso = new Date().toISOString();
      // Deduplicate by document ID so a Firestore batch never hits the same doc twice
      const uniqueRowsMap = new Map<string, CsvImportPreviewRow>();
      csvPreview.forEach((row) => {
        if (skipDuplicates && row.status === 'update') return;
        uniqueRowsMap.set(row.id, row);
      });
      const uniqueRows = [...uniqueRowsMap.values()];
      if (uniqueRows.length === 0) {
        toast('All products in this CSV already exist on Kajufa — no duplicates added.', 'info');
        return;
      }

      let uploadedCount = 0;
      const failedSkus: string[] = [];

      // Safe chunks of 20 products (40 Firestore writes per commit)
      for (let i = 0; i < uniqueRows.length; i += 20) {
        const chunk = uniqueRows.slice(i, i + 20);
        try {
          const batch = writeBatch(db);
          chunk.forEach((row) => {
            batch.set(
              doc(db, 'catalog_products', row.id),
              stripNullish({ ...row.product, id: row.id, lastVerifiedAt: nowIso, updatedAt: nowIso })
            );
            batch.set(
              doc(db, 'product_internals', row.id),
              stripNullish({ ...row.internal, productId: row.id, updatedAt: nowIso })
            );
          });
          await batch.commit();
          uploadedCount += chunk.length;
        } catch {
          // If one row in the batch fails validation, upload the remaining rows individually
          for (const row of chunk) {
            try {
              const single = writeBatch(db);
              single.set(
                doc(db, 'catalog_products', row.id),
                stripNullish({ ...row.product, id: row.id, lastVerifiedAt: nowIso, updatedAt: nowIso })
              );
              single.set(
                doc(db, 'product_internals', row.id),
                stripNullish({ ...row.internal, productId: row.id, updatedAt: nowIso })
              );
              await single.commit();
              uploadedCount += 1;
            } catch (rowErr) {
              console.error('Row import failed:', row.sku, row.id, rowErr);
              failedSkus.push(row.sku);
            }
          }
        }
      }

      await refreshPublicCatalog();
      await loadAdminData();
      setCsvPreview([]);

      if (failedSkus.length > 0) {
        toast(
          `Uploaded ${uploadedCount}/${uniqueRows.length} products. Skipped ${failedSkus.length}: ${failedSkus.slice(0, 3).join(', ')}`,
          'info'
        );
      } else {
        toast(`Uploaded all ${uploadedCount}/${uniqueRows.length} products into Firestore!`, 'success');
      }
    } catch (err) {
      toast(formatErr(err, 'CSV import failed.'), 'error');
    } finally {
      setImportingCsv(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Coupons Handlers (delegated to CouponsManagerTab)
  // ---------------------------------------------------------------------------
  const handleSaveCoupon = async (
    docId: string,
    payload: Record<string, unknown>,
    record: CouponRecord
  ) => {
    await setDoc(doc(db, 'coupons', docId), payload);
    setCoupons((prev) => [record, ...prev.filter((c) => c.id !== docId)]);
    void refreshPublicCatalog();
    toast(`Coupon ${docId} saved & active!`, 'success');
  };

  const handleToggleCouponActive = async (coupon: CouponRecord) => {
    const next = !coupon.isActive;
    try {
      const payload = stripNullish({
        id: coupon.id,
        code: coupon.code,
        description: coupon.description,
        discountType: coupon.discountType,
        discountValue: coupon.discountValue,
        maxDiscountPkr: coupon.maxDiscountPkr,
        minSubtotalPkr: coupon.minSubtotalPkr,
        firstOrderOnly: coupon.firstOrderOnly,
        eligibleCategorySlug: coupon.eligibleCategorySlug,
        eligibleProductId: coupon.eligibleProductId,
        usageLimitTotal: coupon.usageLimitTotal,
        usageCountTotal: coupon.usageCountTotal ?? 0,
        usageLimitPerUser: coupon.usageLimitPerUser ?? 1,
        startsAt: coupon.startsAt,
        expiresAt: coupon.expiresAt,
        isActive: next,
        updatedAt: new Date().toISOString(),
      });
      await setDoc(doc(db, 'coupons', coupon.id), payload);
      setCoupons((prev) => prev.map((c) => (c.id === coupon.id ? { ...c, isActive: next } : c)));
      void refreshPublicCatalog();
      toast(next ? `Coupon ${coupon.code} activated` : `Coupon ${coupon.code} paused`, 'info');
    } catch (err) {
      toast(formatErr(err, 'Could not toggle coupon status.'), 'error');
    }
  };

  const handleDeleteCoupon = async (coupon: CouponRecord) => {
    try {
      await deleteDoc(doc(db, 'coupons', coupon.id));
      setCoupons((prev) => prev.filter((c) => c.id !== coupon.id));
      void refreshPublicCatalog();
      toast(`Coupon ${coupon.code} deleted`, 'info');
    } catch (err) {
      toast(formatErr(err, 'Could not delete coupon.'), 'error');
    }
  };

  const handleRestoreDefaultCoupons = async () => {
    const existingCodes = new Set(coupons.map((c) => c.code.toUpperCase()));
    const missing = DEFAULT_COUPONS.filter((c) => !existingCodes.has(c.code.toUpperCase()));
    if (missing.length === 0) {
      toast('All default vouchers are already in Firestore.', 'info');
      return;
    }
    try {
      const nowIso = new Date().toISOString();
      const wb = writeBatch(db);
      missing.forEach((c) => {
        const docId = c.code.toUpperCase();
        wb.set(doc(db, 'coupons', docId), stripNullish({ ...c, id: docId, code: docId, updatedAt: nowIso }));
      });
      await wb.commit();
      try {
        window.localStorage.setItem('kajufa_default_coupons_synced_v1', '1');
      } catch {
        // ignore
      }
      setCoupons((prev) => [...prev, ...missing]);
      void refreshPublicCatalog();
      toast(`Added ${missing.length} default voucher(s): ${missing.map((m) => m.code).join(', ')}`, 'success');
    } catch (err) {
      toast(formatErr(err, 'Could not add default vouchers.'), 'error');
    }
  };

  const handleUpdateReturnStatus = async (
    req: ReturnRequestRecord,
    status: ReturnRequestStatus,
    adminNote: string
  ) => {
    try {
      const updatedAt = new Date().toISOString();
      await updateDoc(doc(db, 'return_requests', req.id), {
        status,
        adminNote: adminNote.trim().slice(0, 400),
        updatedAt,
      });
      setReturnRequests((prev) =>
        prev.map((r) => (r.id === req.id ? { ...r, status, adminNote: adminNote.trim(), updatedAt } : r))
      );
      toast(`Return ${req.orderNumber} marked ${status}`, 'success');
    } catch (err) {
      toast(formatErr(err, 'Could not update return request.'), 'error');
    }
  };

  const handleUpdateReferralStatus = async (
    claim: ReferralClaimRecord,
    status: ReferralClaimRecord['status']
  ) => {
    try {
      const updatedAt = new Date().toISOString();
      await updateDoc(doc(db, 'referral_claims', claim.id), { status, updatedAt });
      setReferralClaims((prev) =>
        prev.map((c) => (c.id === claim.id ? { ...c, status, updatedAt } : c))
      );
      toast(`Referral ${claim.referredByCode} marked ${status}`, 'success');
    } catch (err) {
      toast(formatErr(err, 'Could not update referral status.'), 'error');
    }
  };

  // ---------------------------------------------------------------------------
  // Store Settings
  // ---------------------------------------------------------------------------
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const safeLimit = resolveCatalogLimit(settingsDraft.maxCatalogProducts);
    const rawDownloadUrl = (settingsDraft.appDownloadUrl || '').trim();
    if (rawDownloadUrl && !/^https?:\/\//i.test(rawDownloadUrl)) {
      toast('App Download Link must start with https:// or http://', 'error');
      return;
    }
    const safeDownloadUrl = rawDownloadUrl || DEFAULT_APP_DOWNLOAD_URL;
    try {
      await setDoc(
        doc(db, 'store_settings', 'main'),
        stripNullish({
          ...settingsDraft,
          maxCatalogProducts: safeLimit,
          appDownloadUrl: safeDownloadUrl,
          ownerEmail: (settings.ownerEmail || ADMIN_EMAIL).trim().toLowerCase(),
          updatedAt: new Date().toISOString(),
        })
      );
      setSettingsDraft((s) => ({
        ...s,
        maxCatalogProducts: safeLimit,
        appDownloadUrl: safeDownloadUrl,
      }));
      await refreshPublicCatalog();
      toast('Store settings saved! Download link & load limit updated.', 'success');
    } catch (err) {
      toast(formatErr(err, 'Could not save settings.'), 'error');
    }
  };

  const handleTransferAdminEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const currentEmail = (settings.ownerEmail || ADMIN_EMAIL).trim().toLowerCase();
    const nextEmail = newAdminEmail.trim().toLowerCase();
    const confirmEmail = confirmAdminEmail.trim().toLowerCase();
    const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailRe.test(nextEmail)) {
      toast('Enter a valid new admin email address.', 'error');
      return;
    }
    if (nextEmail !== confirmEmail) {
      toast('New admin email and confirmation email do not match.', 'error');
      return;
    }
    if (nextEmail === currentEmail) {
      toast('New email is the same as the current admin email.', 'info');
      return;
    }
    if (!transferAck) {
      toast('Please confirm you understand access will transfer immediately.', 'error');
      return;
    }

    setTransferBusy(true);
    try {
      const nowIso = new Date().toISOString();
      const batch = writeBatch(db);
      batch.set(
        doc(db, 'audit_logs', sanitizeDocId(`aud-own-${Date.now()}`)),
        {
          actorId: user?.uid || 'admin',
          action: 'admin_email_transferred',
          targetType: 'store_settings',
          targetId: 'main',
          note: `Admin portal ownership transferred from ${currentEmail} to ${nextEmail}`,
          createdAt: nowIso,
        }
      );
      batch.set(
        doc(db, 'store_settings', 'main'),
        { ownerEmail: nextEmail, updatedAt: nowIso },
        { merge: true }
      );
      await batch.commit();
      await refreshPublicCatalog();
      setNewAdminEmail('');
      setConfirmAdminEmail('');
      setTransferAck(false);
      toast(`Admin Portal transferred to ${nextEmail}.`, 'success');
      navigate('home');
    } catch (err) {
      toast(formatErr(err, 'Could not transfer admin email.'), 'error');
    } finally {
      setTransferBusy(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Computed KPIs & Filtered Lists
  // ---------------------------------------------------------------------------
  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return orders.filter((o) => {
      if (orderFilter !== 'all' && o.status !== orderFilter) return false;
      if (q && !`${o.orderNumber} ${o.recipientName} ${o.phone} ${o.city}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [orderFilter, orderSearch, orders]);

  const lowStockProducts = useMemo(
    () => adminProducts.filter((p) => p.stockQty <= p.lowStockThreshold),
    [adminProducts]
  );

  const totalRevenue = useMemo(
    () =>
      orders
        .filter((o) => o.status !== 'cancelled' && o.status !== 'returned')
        .reduce((s, o) => s + o.totalPayablePkr, 0),
    [orders]
  );

  const totalExpectedProfit = useMemo(
    () =>
      orders
        .filter((o) => o.status !== 'cancelled' && o.status !== 'returned')
        .reduce((s, o) => s + (orderInternalsMap[o.id]?.expectedNetProfitPkr ?? 0), 0),
    [orders, orderInternalsMap]
  );

  const pendingCount = useMemo(
    () => orders.filter((o) => o.status === 'pending_verification').length,
    [orders]
  );

  const customerStats = useMemo(() => {
    const map = new Map<string, { count: number; total: number }>();
    orders.forEach((o) => {
      if (o.status === 'cancelled' || o.status === 'returned') return;
      const prev = map.get(o.userId) ?? { count: 0, total: 0 };
      map.set(o.userId, { count: prev.count + 1, total: prev.total + o.totalPayablePkr });
    });
    return map;
  }, [orders]);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    return profiles.filter((p) => {
      if (!q) return true;
      return `${p.fullName} ${p.email} ${p.phone} ${p.defaultCity}`.toLowerCase().includes(q);
    });
  }, [profiles, customerSearch]);

  if (!user || !isAdmin) {
    return null;
  }

  return (
    <div className="min-h-screen bg-[#F5F6F8] flex flex-col lg:flex-row">
      {/* Sidebar Navigation */}
      <aside className="lg:w-64 bg-[#0F172A] text-slate-300 shrink-0 p-4 flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between pb-4 border-b border-slate-800">
            <KajufaLogo src={settings.logoUrl} size="sm" showWordmark tone="light" />
            <button
              type="button"
              onClick={() => navigate('home')}
              className="text-xs font-semibold text-slate-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Store
            </button>
          </div>
          <div className="mt-3 text-[10px] font-bold uppercase tracking-widest text-slate-500 px-2">
            Owner Control Center
          </div>

          <nav className="mt-2 flex lg:flex-col gap-1 overflow-x-auto no-scrollbar pt-1.5 pb-1">
            {[
              { id: 'overview', label: 'Overview', icon: <Database className="h-4 w-4" />, badge: 0 },
              { id: 'orders', label: 'Orders', icon: <Truck className="h-4 w-4" />, badge: pendingCount },
              { id: 'returns', label: 'Returns', icon: <RotateCcw className="h-4 w-4" />, badge: returnRequests.filter((r) => r.status === 'pending').length },
              { id: 'payouts', label: 'Payouts & Security', icon: <Wallet className="h-4 w-4" />, badge: pendingPayoutsCount },
              { id: 'catalog', label: `Products (${adminProducts.length})`, icon: <Package className="h-4 w-4" />, badge: 0 },
              { id: 'categories', label: 'Categories', icon: <FolderKanban className="h-4 w-4" />, badge: 0 },
              { id: 'promotions', label: 'Flash Sale & Banners', icon: <Zap className="h-4 w-4" />, badge: 0 },
              { id: 'coupons', label: `Coupons (${coupons.length})`, icon: <Tag className="h-4 w-4" />, badge: 0 },
              { id: 'markaz_sync', label: 'Markaz Stock Sync', icon: <RefreshCw className="h-4 w-4" />, badge: 0 },
              { id: 'import_export', label: 'Import / Export', icon: <FileSpreadsheet className="h-4 w-4" />, badge: 0 },
              { id: 'shipping', label: 'Shipping Zones', icon: <Truck className="h-4 w-4" />, badge: 0 },
              { id: 'customers', label: `Customers (${profiles.length})`, icon: <Users className="h-4 w-4" />, badge: 0 },
              { id: 'moderation', label: 'Reviews & Q&A', icon: <MessageSquare className="h-4 w-4" />, badge: questions.filter((q) => !q.answer?.trim()).length },
              { id: 'settings', label: 'Store Settings', icon: <Settings className="h-4 w-4" />, badge: 0 },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as AdminTab)}
                className={`relative flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  tab === item.id ? 'bg-[#F85606] text-white' : 'hover:bg-slate-800 hover:text-white'
                }`}
              >
                {item.icon}
                <span className="flex-1 text-left">{item.label}</span>
                {item.badge > 0 && (
                  <span
                    aria-label={`${item.badge} new notifications`}
                    className={`min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-extrabold inline-flex items-center justify-center tabular-nums shadow-sm ${
                      tab === item.id
                        ? 'bg-white text-[#F85606]'
                        : 'bg-[#EF4444] text-white'
                    }`}
                  >
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                )}
              </button>
            ))}
          </nav>
        </div>

        <div className="hidden lg:block pt-4 border-t border-slate-800 text-[11px] text-slate-500">
          Owner Only · Private Console
          <div className="text-slate-300 font-semibold truncate mt-0.5">{user.email}</div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-4 sm:p-6 overflow-x-hidden">
        {tab === 'overview' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl font-extrabold text-[#0F172A]">Owner Command Center</h1>
                <p className="text-xs text-slate-500 mt-0.5">
                  Full private control over products, prices, discounts, coupons, orders, exports & store settings.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={loadAdminData}
                  disabled={loadingData}
                  className="px-3 py-2 rounded-lg border border-[#E2E8F0] bg-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => {
                    exportFullBackupJson({
                      settings,
                      categories: adminCategories,
                      products: adminProducts,
                      productInternals: internalsMap,
                      shippingZones: zones,
                      coupons,
                      orders,
                      orderInternals: orderInternalsMap,
                      profiles,
                      reviews,
                      questions,
                    });
                    toast('Full backup JSON downloaded!', 'success');
                  }}
                  className="px-3 py-2 rounded-lg border border-[#E2E8F0] bg-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5 text-[#F85606]" />
                  Backup JSON
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setEditorState({ open: true, mode: 'create', product: null, internal: null })
                  }
                  className="px-3.5 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Product
                </button>
                <button
                  type="button"
                  onClick={() => void handleSyncCoinCaps()}
                  disabled={syncingCoinCaps}
                  className="px-3.5 py-2 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 disabled:opacity-60 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Coins className="h-3.5 w-3.5 text-amber-600" />
                  {syncingCoinCaps ? 'Syncing Coins...' : 'Sync Coin Limits'}
                </button>
                <button
                  type="button"
                  onClick={handleSeedMarkazCatalog}
                  disabled={seeding}
                  className="px-4 py-2 rounded-lg bg-[#F85606] hover:bg-[#EA580C] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                >
                  {seeding ? 'Syncing...' : `Sync New Products (${INITIAL_PUBLIC_PRODUCTS.length})`}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { label: 'Active Revenue', value: formatPkr(totalRevenue), accent: 'text-[#0F172A]' },
                { label: 'Est. Profit (Recorded)', value: formatPkr(totalExpectedProfit), accent: 'text-[#16A34A]' },
                { label: 'Pending Orders', value: String(pendingCount), accent: 'text-[#D97706]' },
                { label: 'Total Orders', value: String(orders.length), accent: 'text-[#0F172A]' },
                {
                  label: 'Active / Hidden Products',
                  value: `${adminProducts.filter((p) => p.isActive).length} / ${adminProducts.filter((p) => !p.isActive).length}`,
                  accent: 'text-[#0F172A]',
                },
                {
                  label: 'Discounted Products',
                  value: String(adminProducts.filter((p) => p.productDiscountPercent > 0).length),
                  accent: 'text-[#F85606]',
                },
                { label: 'Low Stock Alerts', value: String(lowStockProducts.length), accent: 'text-[#DC2626]' },
                {
                  label: 'Active Coupons',
                  value: `${coupons.filter((c) => c.isActive).length} / ${coupons.length}`,
                  accent: 'text-[#16A34A]',
                },
              ].map((kpi) => (
                <div key={kpi.label} className="bg-white rounded-xl border border-[#E2E8F0] p-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    {kpi.label}
                  </div>
                  <div className={`mt-1.5 text-2xl font-extrabold tabular-nums ${kpi.accent}`}>
                    {kpi.value}
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-sm font-bold text-[#0F172A]">Recent Orders</h2>
                  <button
                    type="button"
                    onClick={() => setTab('orders')}
                    className="text-xs font-bold text-[#F85606] cursor-pointer"
                  >
                    Manage All
                  </button>
                </div>
                <div className="divide-y divide-slate-100">
                  {orders.slice(0, 6).map((ord) => (
                    <button
                      key={ord.id}
                      type="button"
                      onClick={() => {
                        setTab('orders');
                        void openOrderDetail(ord);
                      }}
                      className="w-full py-2.5 flex items-center justify-between text-left hover:bg-slate-50 px-1 rounded cursor-pointer"
                    >
                      <div>
                        <div className="text-xs font-bold text-[#0F172A]">{ord.orderNumber}</div>
                        <div className="text-[11px] text-slate-500">
                          {ord.recipientName} · {ord.city}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-xs font-bold tabular-nums">{formatPkr(ord.totalPayablePkr)}</div>
                        <div className={`text-[10px] font-semibold ${ORDER_STATUS_META[ord.status].textClass}`}>
                          {ORDER_STATUS_META[ord.status].label}
                        </div>
                      </div>
                    </button>
                  ))}
                  {orders.length === 0 && (
                    <p className="py-6 text-xs text-slate-500 text-center">No customer orders yet.</p>
                  )}
                </div>
              </div>

              <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-sm font-bold text-[#0F172A]">Low Stock Alerts</h2>
                  <button
                    type="button"
                    onClick={() => setTab('catalog')}
                    className="text-xs font-bold text-[#F85606] cursor-pointer"
                  >
                    Edit Stock
                  </button>
                </div>
                <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                  {lowStockProducts.slice(0, 12).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() =>
                        setEditorState({
                          open: true,
                          mode: 'edit',
                          product: p,
                          internal: internalsMap[p.id] ?? null,
                        })
                      }
                      className="w-full py-2 flex items-center justify-between gap-2 text-xs hover:bg-slate-50 px-1 rounded cursor-pointer"
                    >
                      <span className="truncate font-medium text-[#0F172A]">{p.title}</span>
                      <span className="shrink-0 font-mono tabular-nums font-bold text-[#DC2626]">
                        {p.stockQty} left
                      </span>
                    </button>
                  ))}
                  {lowStockProducts.length === 0 && (
                    <p className="py-6 text-xs text-[#16A34A] text-center font-semibold">
                      All products are healthy in stock!
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'orders' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="text-2xl font-extrabold text-[#0F172A]">Orders & Markaz Fulfillment Queue</h1>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  placeholder="Search order #, phone, city..."
                  className="h-9 px-3 rounded-lg border border-[#E2E8F0] bg-white text-xs w-56"
                />
                <select
                  value={orderFilter}
                  onChange={(e) => setOrderFilter(e.target.value as 'all' | OrderStatus)}
                  className="h-9 px-3 rounded-lg border border-[#E2E8F0] bg-white text-xs font-semibold"
                >
                  <option value="all">All Statuses ({orders.length})</option>
                  {Object.entries(ORDER_STATUS_META).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    const n = exportOrdersCsv(orders, orderInternalsMap, orderFilter);
                    toast(`Exported ${n} orders to CSV`, 'success');
                  }}
                  className="h-9 px-3 rounded-lg border border-[#E2E8F0] bg-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5 text-[#F85606]" />
                  Export CSV
                </button>
              </div>
            </div>

            <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-2.5 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong>Manual Fulfillment Mode:</strong> Orders are <strong>never</strong> placed automatically on Markaz. Review each customer order here, place it manually on Markaz, then edit the status & customer message below.
              </span>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
              <div className="xl:col-span-6 bg-white rounded-xl border border-[#E2E8F0] overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F5F6F8] border-b border-[#E2E8F0] text-slate-500">
                    <tr>
                      <th className="py-2.5 px-3 font-semibold">Order</th>
                      <th className="py-2.5 px-3 font-semibold">Customer</th>
                      <th className="py-2.5 px-3 font-semibold">Status</th>
                      <th className="py-2.5 px-3 font-semibold text-right">COD Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredOrders.map((ord) => (
                      <tr
                        key={ord.id}
                        onClick={() => void openOrderDetail(ord)}
                        className={`cursor-pointer hover:bg-slate-50 ${
                          selectedOrder?.id === ord.id ? 'bg-orange-50/70' : ''
                        }`}
                      >
                        <td className="py-2.5 px-3 font-bold text-[#0F172A]">{ord.orderNumber}</td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold">{ord.recipientName}</div>
                          <div className="text-[11px] text-slate-500">{ord.city}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <span className={`font-bold ${ORDER_STATUS_META[ord.status].textClass}`}>
                            {ord.customStatusText?.trim() || ORDER_STATUS_META[ord.status].label}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold tabular-nums">
                          {formatPkr(ord.totalPayablePkr)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {filteredOrders.length === 0 && (
                  <p className="py-10 text-center text-xs text-slate-500">No orders in this filter.</p>
                )}
              </div>

              <div className="xl:col-span-6">
                {selectedOrder ? (
                  <div className="bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-100">
                      <div>
                        <h2 className="text-base font-extrabold text-[#0F172A]">
                          {selectedOrder.orderNumber}
                        </h2>
                        <p className="text-xs text-slate-500">
                          {selectedOrder.customStatusText?.trim() || ORDER_STATUS_META[selectedOrder.status].label} ·{' '}
                          {selectedOrder.paymentMethod.toUpperCase()}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleCopySupplierSheet}
                        className="px-3 py-1.5 rounded-lg bg-[#0F172A] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <ClipboardCopy className="h-3.5 w-3.5" />
                        Copy Supplier Order Sheet
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div className="bg-[#F5F6F8] rounded-lg p-3 space-y-0.5">
                        <div className="text-slate-500">Recipient</div>
                        <div className="font-bold text-[#0F172A]">{selectedOrder.recipientName}</div>
                        <div className="font-mono">{selectedOrder.phone}</div>
                        <div className="text-slate-600">
                          {selectedOrder.streetAddress}, {selectedOrder.city}
                        </div>
                      </div>
                      {selectedInternal && (
                        <div className="bg-emerald-50/70 rounded-lg p-3 border border-emerald-100 space-y-0.5">
                          <div className="text-slate-500">Admin Profit Snapshot</div>
                          <div className="font-bold text-[#0F172A] tabular-nums">
                            COD: {formatPkr(selectedOrder.totalPayablePkr)}
                          </div>
                          {(selectedOrder.coinsDiscountPkr ?? 0) > 0 && (
                            <div className="text-amber-800 tabular-nums font-semibold">
                              Coins Used: {selectedOrder.coinsApplied} (-{formatPkr(selectedOrder.coinsDiscountPkr!)})
                            </div>
                          )}
                          <div className="text-slate-600 tabular-nums">
                            Supplier Est: {formatPkr(selectedInternal.supplierCostTotalPkr)}
                          </div>
                          <div className="font-bold text-[#16A34A] tabular-nums">
                            Net Profit: {formatPkr(selectedInternal.expectedNetProfitPkr)}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      <div className="text-xs font-bold text-[#0F172A]">Order Items</div>
                      {selectedItems.map((it) => {
                        const info = internalsMap[it.productId] || ADMIN_INITIAL_INTERNAL_COSTS[it.productId];
                        return (
                          <div
                            key={it.id}
                            className="flex items-center justify-between gap-2 text-xs py-1.5 border-b border-slate-100"
                          >
                            <div>
                              <div className="font-semibold text-[#0F172A]">{it.titleSnapshot}</div>
                              <div className="text-[11px] text-slate-500">
                                {it.variantNameSnapshot} · Qty {it.quantity} · Markaz Code:{' '}
                                {info?.supplierSku || it.skuSnapshot}
                              </div>
                            </div>
                            <div className="font-bold tabular-nums">{formatPkr(it.lineTotalPkr)}</div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Markaz Order / Ref #
                        </label>
                        <input
                          value={supplierRefDraft}
                          onChange={(e) => setSupplierRefDraft(e.target.value)}
                          placeholder="e.g. MKZ-981234"
                          className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Courier Tracking #
                        </label>
                        <input
                          value={trackingDraft}
                          onChange={(e) => setTrackingDraft(e.target.value)}
                          placeholder="e.g. TCS-7728191"
                          className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs font-mono"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Private Admin Notes
                      </label>
                      <textarea
                        rows={2}
                        value={adminNotesDraft}
                        onChange={(e) => setAdminNotesDraft(e.target.value)}
                        placeholder="Internal notes (never visible to customer)..."
                        className="w-full p-2.5 rounded-lg border border-[#E2E8F0] text-xs"
                      />
                      <button
                        type="button"
                        onClick={handleSaveOrderNotes}
                        className="mt-2 px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#F5F6F8] hover:bg-slate-200 text-xs font-bold text-[#0F172A] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Save className="h-3.5 w-3.5" />
                        Save Tracking & Notes
                      </button>
                    </div>

                    {/* Manual Order Status Editor (Owner writes custom status & customer update) */}
                    <div className="rounded-xl bg-[#F5F6F8] border border-[#E2E8F0] p-4 space-y-3">
                      <div className="text-xs font-extrabold text-[#0F172A] flex items-center gap-1.5">
                        <Edit3 className="h-3.5 w-3.5 text-[#F85606]" />
                        Manual Order Status Editor (Shown to Customer)
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Order Stage
                          </label>
                          <select
                            value={manualStatusDraft}
                            onChange={(e) => setManualStatusDraft(e.target.value as OrderStatus)}
                            className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] bg-white text-xs font-semibold"
                          >
                            {Object.entries(ORDER_STATUS_META).map(([k, v]) => (
                              <option key={k} value={k}>
                                {v.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Custom Status Label (optional)
                          </label>
                          <input
                            maxLength={80}
                            value={customStatusTextDraft}
                            onChange={(e) => setCustomStatusTextDraft(e.target.value)}
                            placeholder="e.g. Dispatched via TCS Lahore"
                            className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] bg-white text-xs"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Public Update Message for Customer (optional)
                        </label>
                        <textarea
                          rows={2}
                          maxLength={300}
                          value={customerStatusNoteDraft}
                          onChange={(e) => setCustomerStatusNoteDraft(e.target.value)}
                          placeholder="e.g. Your order has been confirmed and will be handed over to TCS tomorrow."
                          className="w-full p-2.5 rounded-lg border border-[#E2E8F0] bg-white text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Internal Log Note (admin history only)
                        </label>
                        <input
                          value={transitionNote}
                          onChange={(e) => setTransitionNote(e.target.value)}
                          placeholder="Confirmed stock on Markaz, placed order manually..."
                          className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] bg-white text-xs"
                        />
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => void handleAdvanceStatus(manualStatusDraft)}
                          className="px-4 py-2 rounded-lg bg-[#F85606] hover:bg-[#EA580C] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Save className="h-3.5 w-3.5" />
                          Update Order Status
                        </button>
                        {ORDER_STATUS_META[selectedOrder.status].next.map((nextSt) => (
                          <button
                            key={nextSt}
                            type="button"
                            onClick={() => void handleAdvanceStatus(nextSt)}
                            className={`px-3 py-2 rounded-lg text-xs font-bold text-white cursor-pointer ${
                              nextSt === 'cancelled' || nextSt === 'returned'
                                ? 'bg-[#DC2626] hover:bg-rose-700'
                                : 'bg-[#0F172A] hover:bg-slate-800'
                            }`}
                          >
                            Quick: {ORDER_STATUS_META[nextSt].label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {selectedLogs.length > 0 && (
                      <div className="pt-3 border-t border-slate-100 space-y-2">
                        <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                          Fulfillment History
                        </div>
                        {selectedLogs.map((log) => (
                          <div key={log.id} className="text-[11px] text-slate-600 flex items-start justify-between gap-2">
                            <span>
                              <strong className="text-[#0F172A]">
                                {ORDER_STATUS_META[log.toStatus]?.label || log.toStatus}:
                              </strong>{' '}
                              {log.note}
                            </span>
                            <span className="text-slate-400 shrink-0 font-mono">
                              {(log.createdAt || '').slice(5, 16).replace('T', ' ')}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="bg-white rounded-xl border border-[#E2E8F0] p-12 text-center text-xs text-slate-500">
                    Select an order on the left to inspect items, profit snapshot, copy the Markaz order sheet, and update status.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'catalog' && (
          <CatalogManagerTab
            products={adminProducts}
            categories={adminCategories}
            internalsMap={internalsMap}
            onAddProduct={() =>
              setEditorState({ open: true, mode: 'create', product: null, internal: null })
            }
            onEditProduct={(product) =>
              setEditorState({
                open: true,
                mode: 'edit',
                product,
                internal: internalsMap[product.id] ?? null,
              })
            }
            onDuplicateProduct={(product) =>
              setEditorState({
                open: true,
                mode: 'create',
                product: {
                  ...product,
                  title: `${product.title} (Copy)`,
                  sku: `${product.sku}-COPY`,
                },
                internal: internalsMap[product.id] ?? null,
              })
            }
            onToggleActive={handleToggleProductActive}
            onDeleteProduct={handleDeleteProduct}
            onBulkApplyDiscount={handleBulkApplyDiscount}
            onBulkAdjustMargin={handleBulkAdjustMargin}
            onBulkSetActive={handleBulkSetActive}
            onBulkDelete={handleBulkDelete}
            toast={toast}
          />
        )}

        {tab === 'categories' && (
          <div className="space-y-5 max-w-4xl">
            <h1 className="text-2xl font-extrabold text-[#0F172A]">Categories Management</h1>

            <form onSubmit={handleSaveCategory} className="bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-3">
              <div className="text-sm font-extrabold text-[#0F172A]">
                {catEditId ? 'Edit Category' : 'Add Category'}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <input
                  required
                  value={catName}
                  onChange={(e) => {
                    setCatName(e.target.value);
                    if (!catEditId) setCatSlug(sanitizeDocId(e.target.value.toLowerCase()));
                  }}
                  placeholder="Name (e.g. Smart Watches)"
                  className="h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs"
                />
                <input
                  required
                  value={catSlug}
                  onChange={(e) => setCatSlug(e.target.value)}
                  placeholder="Slug (smart-watches)"
                  className="h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs font-mono"
                />
                <input
                  type="number"
                  min={0}
                  value={catOrder}
                  onChange={(e) => setCatOrder(Number(e.target.value))}
                  placeholder="Sort Order"
                  className="h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs font-mono"
                />
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F172A] px-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={catActive}
                    onChange={(e) => setCatActive(e.target.checked)}
                    className="h-4 w-4 accent-[#16A34A]"
                  />
                  Active
                </label>
                <input
                  value={catDesc}
                  onChange={(e) => setCatDesc(e.target.value)}
                  placeholder="Short description (optional)"
                  className="sm:col-span-4 h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs"
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="h-9 px-4 rounded-lg bg-[#F85606] hover:bg-[#EA580C] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5" />
                  {catEditId ? 'Update Category' : 'Add Category'}
                </button>
                {catEditId && (
                  <button
                    type="button"
                    onClick={resetCategoryForm}
                    className="h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>

            <div className="bg-white rounded-xl border border-[#E2E8F0] divide-y divide-slate-100">
              {adminCategories.map((c) => (
                <div key={c.id} className="p-4 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-[#0F172A]">{c.name}</span>
                      <span className="font-mono text-slate-400">/{c.slug}</span>
                      <span className={`text-[10px] font-bold uppercase ${c.isActive ? 'text-[#16A34A]' : 'text-slate-400'}`}>
                        {c.isActive ? 'Active' : 'Hidden'}
                      </span>
                    </div>
                    {c.description && <div className="text-slate-500 mt-0.5">{c.description}</div>}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-slate-400 font-mono">#{c.sortOrder}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setCatEditId(c.id);
                        setCatName(c.name);
                        setCatSlug(c.slug);
                        setCatDesc(c.description || '');
                        setCatOrder(c.sortOrder);
                        setCatActive(c.isActive);
                      }}
                      className="p-1.5 rounded-lg border border-slate-200 hover:bg-[#0F172A] hover:text-white cursor-pointer"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    {catConfirmDelete === c.id ? (
                      <button
                        type="button"
                        onClick={() => void handleDeleteCategory(c)}
                        className="px-2 py-1 rounded bg-[#DC2626] text-white text-[10px] font-bold cursor-pointer"
                      >
                        Confirm
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setCatConfirmDelete(c.id)}
                        className="p-1.5 rounded-lg border border-slate-200 text-[#DC2626] hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {(tab === 'promotions' || tab === 'returns') && (
          <div className="space-y-6">
            <PromotionsReturnsTab
              mode={tab}
              settingsDraft={settingsDraft}
              setSettingsDraft={setSettingsDraft}
              products={adminProducts}
              categories={adminCategories}
              onSaveSettings={handleSaveSettings}
              returnRequests={returnRequests}
              referralClaims={referralClaims}
              onUpdateReturnStatus={handleUpdateReturnStatus}
              onUpdateReferralStatus={handleUpdateReferralStatus}
            />
            {tab === 'promotions' && (
              <AdminAlertsCard adminUid={user?.uid} onToast={toast} />
            )}
          </div>
        )}

        {tab === 'coupons' && (
          <CouponsManagerTab
            coupons={coupons}
            categories={adminCategories}
            onSaveCoupon={handleSaveCoupon}
            onToggleCouponActive={handleToggleCouponActive}
            onDeleteCoupon={handleDeleteCoupon}
            onRestoreDefaultCoupons={handleRestoreDefaultCoupons}
            toast={toast}
          />
        )}

        {tab === 'payouts' && user && (
          <AdminPayoutsTab
            adminUid={user.uid}
            toast={toast}
            onPendingCountChange={setPendingPayoutsCount}
          />
        )}

        {tab === 'markaz_sync' && (
          <MarkazSyncTab
            products={adminProducts}
            internalsMap={internalsMap}
            prefs={markazPrefs}
            onUpdatePrefs={updateMarkazPrefs}
            syncing={markazSyncing}
            lastSyncAt={markazLastSyncAt}
            lastResults={markazLastResults}
            onRunSync={() => handleRunMarkazSync(false)}
          />
        )}

        {tab === 'import_export' && (
          <ImportExportTab
            settings={settingsDraft}
            categories={adminCategories}
            products={adminProducts}
            internalsMap={internalsMap}
            shippingZones={zones}
            coupons={coupons}
            orders={orders}
            orderInternalsMap={orderInternalsMap}
            profiles={profiles}
            reviews={reviews}
            questions={questions}
            csvMarginPct={csvMarginPct}
            setCsvMarginPct={setCsvMarginPct}
            csvDiscountPct={csvDiscountPct}
            setCsvDiscountPct={setCsvDiscountPct}
            csvZeroProfit={csvZeroProfit}
            setCsvZeroProfit={handleToggleCsvZeroProfit}
            csvPreview={csvPreview}
            importingCsv={importingCsv}
            skipDuplicates={skipDuplicates}
            setSkipDuplicates={setSkipDuplicates}
            onApplyHalfDiscount8={handleApplyHalfDiscount8}
            onApplyZeroProfit={handleApplyZeroProfit}
            onCsvUpload={handleCsvUpload}
            onCommitCsvImport={handleCommitCsvImport}
            onClearPreview={() => setCsvPreview([])}
            toast={toast}
          />
        )}

        {tab === 'shipping' && (
          <div className="space-y-5 max-w-4xl">
            <h1 className="text-2xl font-extrabold text-[#0F172A]">Pakistan Shipping Zones (Editable)</h1>

            <form onSubmit={handleSaveZone} className="bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-3">
              <div className="text-sm font-extrabold text-[#0F172A]">
                {zoneEditId ? 'Edit Shipping Zone' : 'Add Shipping Zone'}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Zone Name *</label>
                  <input
                    required
                    value={zoneName}
                    onChange={(e) => setZoneName(e.target.value)}
                    placeholder="e.g. Metro Express Cities"
                    className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Tier</label>
                  <select
                    value={zoneTier}
                    onChange={(e) => setZoneTier(e.target.value as ShippingTier)}
                    className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] bg-white text-xs"
                  >
                    <option value="same_city">Same City / Metro</option>
                    <option value="standard">Standard Nationwide</option>
                    <option value="remote">Remote / Northern</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Base Fee (PKR)</label>
                  <input
                    type="number"
                    min={0}
                    value={zoneBaseFee}
                    onChange={(e) => setZoneBaseFee(Number(e.target.value))}
                    className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Add-on Item Fee (PKR)</label>
                  <input
                    type="number"
                    min={0}
                    value={zoneAddonFee}
                    onChange={(e) => setZoneAddonFee(Number(e.target.value))}
                    className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Per Extra Kg (PKR)</label>
                  <input
                    type="number"
                    min={0}
                    value={zonePerKgFee}
                    onChange={(e) => setZonePerKgFee(Number(e.target.value))}
                    className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Delivery Estimate</label>
                  <input
                    value={zoneDays}
                    onChange={(e) => setZoneDays(e.target.value)}
                    placeholder="3-5 working days"
                    className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Cities (comma separated)
                  </label>
                  <input
                    value={zoneCitiesText}
                    onChange={(e) => setZoneCitiesText(e.target.value)}
                    placeholder="Lahore, Islamabad, Rawalpindi"
                    className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs"
                  />
                </div>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F172A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={zoneActive}
                  onChange={(e) => setZoneActive(e.target.checked)}
                  className="h-4 w-4 accent-[#16A34A]"
                />
                Zone Active
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="h-9 px-4 rounded-lg bg-[#F85606] hover:bg-[#EA580C] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5" />
                  {zoneEditId ? 'Update Zone' : 'Add Zone'}
                </button>
                {zoneEditId && (
                  <button
                    type="button"
                    onClick={resetZoneForm}
                    className="h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>

            <div className="grid grid-cols-1 gap-4">
              {zones.map((z) => (
                <div key={z.id} className="bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-[#0F172A]">{z.name}</span>
                      <span className={`text-[10px] font-bold uppercase ${z.isActive ? 'text-[#16A34A]' : 'text-slate-400'}`}>
                        {z.isActive ? 'Active' : 'Paused'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-slate-500">{z.estimatedDays}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setZoneEditId(z.id);
                          setZoneName(z.name);
                          setZoneTier(z.tier);
                          setZoneBaseFee(z.baseFeePkr);
                          setZoneAddonFee(z.addonItemFeePkr);
                          setZonePerKgFee(z.perKgFeePkr);
                          setZoneDays(z.estimatedDays);
                          setZoneCitiesText(z.cities.join(', '));
                          setZoneActive(z.isActive);
                        }}
                        className="p-1.5 rounded-lg border border-slate-200 hover:bg-[#0F172A] hover:text-white cursor-pointer"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      {zoneConfirmDelete === z.id ? (
                        <button
                          type="button"
                          onClick={() => void handleDeleteZone(z)}
                          className="px-2 py-1 rounded bg-[#DC2626] text-white text-[10px] font-bold cursor-pointer"
                        >
                          Confirm
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setZoneConfirmDelete(z.id)}
                          className="p-1.5 rounded-lg border border-slate-200 text-[#DC2626] hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-6 tabular-nums text-slate-700">
                    <span>Base: <strong>{formatPkr(z.baseFeePkr)}</strong></span>
                    <span>Add-on Item: <strong>{formatPkr(z.addonItemFeePkr)}</strong></span>
                    <span>Per Extra Kg: <strong>{formatPkr(z.perKgFeePkr)}</strong></span>
                  </div>
                  <div className="text-slate-500">{z.cities.join(', ')}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'customers' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="text-2xl font-extrabold text-[#0F172A]">Customers Directory</h1>
              <div className="flex items-center gap-2">
                <input
                  value={customerSearch}
                  onChange={(e) => setCustomerSearch(e.target.value)}
                  placeholder="Search name, email, phone, city..."
                  className="h-9 px-3 rounded-lg border border-[#E2E8F0] bg-white text-xs w-64"
                />
                <button
                  type="button"
                  onClick={() => {
                    const n = exportCustomersCsv(profiles, orders);
                    toast(`Exported ${n} customers to CSV`, 'success');
                  }}
                  className="h-9 px-3 rounded-lg border border-[#E2E8F0] bg-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5 text-[#F85606]" />
                  Export CSV
                </button>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[700px]">
                <thead className="bg-[#F5F6F8] border-b border-[#E2E8F0] text-slate-500">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">Customer</th>
                    <th className="py-2.5 px-3 font-semibold">Phone</th>
                    <th className="py-2.5 px-3 font-semibold">City</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Orders</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Lifetime Spend</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredCustomers.map((p) => {
                    const stat = customerStats.get(p.id) ?? { count: 0, total: 0 };
                    return (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-[#0F172A]">{p.fullName || 'Customer'}</div>
                          <div className="text-[11px] text-slate-500">{p.email}</div>
                        </td>
                        <td className="py-2.5 px-3 font-mono">{p.phone || '—'}</td>
                        <td className="py-2.5 px-3">{p.defaultCity || '—'}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{stat.count}</td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-[#16A34A]">
                          {formatPkr(stat.total)}
                        </td>
                      </tr>
                    );
                  })}
                  {filteredCustomers.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-xs text-slate-500">
                        No registered customers found yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'moderation' && (
          <div className="space-y-6 max-w-4xl">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="text-2xl font-extrabold text-[#0F172A]">Reviews & Q&A Moderation</h1>
              <button
                type="button"
                onClick={() => {
                  const n = exportReviewsCsv(reviews, questions);
                  toast(`Exported ${n} reviews & Q&A rows`, 'success');
                }}
                className="h-9 px-3 rounded-lg border border-[#E2E8F0] bg-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-[#F85606]" />
                Export CSV
              </button>
            </div>

            <div className="bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-3">
              <h2 className="text-sm font-bold text-[#0F172A]">Customer Reviews ({reviews.length})</h2>
              {reviews.map((r) => (
                <div key={r.id} className="py-3 border-b border-slate-100 flex items-start justify-between gap-4 text-xs">
                  <div>
                    <div className="font-bold text-[#0F172A]">
                      {r.authorName} · {r.rating}/5{' '}
                      {r.isVerifiedBuyer && <span className="text-[#16A34A]">· Verified Buyer</span>}
                    </div>
                    <p className="text-slate-600 mt-1">{r.comment}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await updateDoc(doc(db, 'reviews', r.id), { isVerifiedBuyer: !r.isVerifiedBuyer });
                          setReviews((prev) =>
                            prev.map((x) => (x.id === r.id ? { ...x, isVerifiedBuyer: !r.isVerifiedBuyer } : x))
                          );
                        } catch (err) {
                          toast(formatErr(err, 'Could not update review.'), 'error');
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] font-semibold cursor-pointer"
                    >
                      {r.isVerifiedBuyer ? 'Unverify' : 'Mark Verified'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await deleteDoc(doc(db, 'reviews', r.id));
                          setReviews((prev) => prev.filter((x) => x.id !== r.id));
                          toast('Review deleted', 'info');
                        } catch (err) {
                          toast(formatErr(err, 'Could not delete review.'), 'error');
                        }
                      }}
                      className="p-1.5 rounded-lg border border-slate-200 text-[#DC2626] hover:bg-rose-50 cursor-pointer"
                      title="Delete review"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              {reviews.length === 0 && <p className="text-xs text-slate-500">No reviews to moderate.</p>}
            </div>

            <div className="bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-3">
              <h2 className="text-sm font-bold text-[#0F172A]">Product Q&A ({questions.length})</h2>
              {questions.map((q) => {
                const isEditing = editingReplyId === q.id || !q.answer;
                return (
                  <div key={q.id} className="py-3 border-b border-slate-100 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-bold text-[#0F172A]">Q: {q.question}</div>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await deleteDoc(doc(db, 'product_questions', q.id));
                            setQuestions((prev) => prev.filter((x) => x.id !== q.id));
                            toast('Question deleted', 'info');
                          } catch (err) {
                            toast(formatErr(err, 'Could not delete question.'), 'error');
                          }
                        }}
                        className="p-1 rounded border border-slate-200 text-[#DC2626] hover:bg-rose-50 shrink-0 cursor-pointer"
                        title="Delete question"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    {!isEditing && q.answer ? (
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-[#16A34A] flex items-center gap-1.5">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Answered: {q.answer}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingReplyId(q.id);
                            setReplyDrafts((prev) => ({ ...prev, [q.id]: q.answer || '' }));
                          }}
                          className="text-[11px] font-semibold text-slate-600 hover:underline cursor-pointer"
                        >
                          Edit Reply
                        </button>
                      </div>
                    ) : (
                      <div className="flex gap-2">
                        <input
                          value={replyDrafts[q.id] ?? ''}
                          onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [q.id]: e.target.value }))}
                          placeholder="Type Kajufa answer..."
                          className="flex-1 h-8 px-3 rounded-lg border border-[#E2E8F0] text-xs"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            const ans = (replyDrafts[q.id] || '').trim();
                            if (!ans) return;
                            try {
                              await updateDoc(doc(db, 'product_questions', q.id), {
                                answer: ans.slice(0, 800),
                                answeredAt: new Date().toISOString(),
                              });
                              setQuestions((prev) =>
                                prev.map((x) => (x.id === q.id ? { ...x, answer: ans } : x))
                              );
                              setEditingReplyId(null);
                              toast('Answer saved', 'success');
                            } catch (err) {
                              toast(formatErr(err, 'Could not post answer.'), 'error');
                            }
                          }}
                          className="h-8 px-3 rounded-lg bg-[#0F172A] text-white font-bold cursor-pointer"
                        >
                          {q.answer ? 'Update Reply' : 'Post Reply'}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
              {questions.length === 0 && <p className="text-xs text-slate-500">No pending questions.</p>}
            </div>
          </div>
        )}

        {tab === 'settings' && (
          <div className="space-y-6 max-w-2xl">
            <form onSubmit={handleSaveSettings} className="bg-white rounded-xl border border-[#E2E8F0] p-6 space-y-4">
              <h1 className="text-xl font-extrabold text-[#0F172A]">Storefront Settings & Policy Controls</h1>

              <div className="flex items-start gap-2.5 rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-800">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  Native banners only render in policy-safe slots (home feed, below search filters, and order confirmation footer) when enabled below.
                </span>
              </div>

              <label className="flex items-center justify-between py-2 border-b border-slate-100 cursor-pointer">
                <div>
                  <div className="text-sm font-bold text-[#0F172A]">Show Native Ad / Promo Banners</div>
                  <div className="text-xs text-slate-500">Toggle promotional / sponsored slots across storefront</div>
                </div>
                <input
                  type="checkbox"
                  checked={settingsDraft.showNativeAdPlaceholders}
                  onChange={(e) => setSettingsDraft((s) => ({ ...s, showNativeAdPlaceholders: e.target.checked }))}
                  className="h-5 w-5 accent-[#F85606]"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Brand Name</label>
                  <input
                    value={settingsDraft.brandName}
                    onChange={(e) => setSettingsDraft((s) => ({ ...s, brandName: e.target.value }))}
                    className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Logo URL</label>
                  <input
                    value={settingsDraft.logoUrl}
                    onChange={(e) => setSettingsDraft((s) => ({ ...s, logoUrl: e.target.value }))}
                    className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Free Shipping Threshold (PKR)</label>
                  <input
                    type="number"
                    min={0}
                    value={settingsDraft.freeShippingThresholdPkr}
                    onChange={(e) => setSettingsDraft((s) => ({ ...s, freeShippingThresholdPkr: Number(e.target.value) }))}
                    className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Shipping Calculation Mode</label>
                  <select
                    value={settingsDraft.defaultShippingMode}
                    onChange={(e) => setSettingsDraft((s) => ({ ...s, defaultShippingMode: e.target.value as 'combined' | 'per_item' }))}
                    className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs bg-white"
                  >
                    <option value="combined">Combined Cart (Daraz style)</option>
                    <option value="per_item">Per Item</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Customer Support Email
                  </label>
                  <input
                    type="email"
                    value={settingsDraft.supportEmail || 'kajufaofficial@gmail.com'}
                    onChange={(e) => setSettingsDraft((s) => ({ ...s, supportEmail: e.target.value, supportPhone: '' }))}
                    placeholder="kajufaofficial@gmail.com"
                    className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs font-mono"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Shown as a clickable support email link across the footer, product page, order receipts, and customer help page.
                  </p>
                </div>

                <div className="sm:col-span-2 rounded-xl bg-orange-50/60 border border-orange-200 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <label className="block text-xs font-extrabold text-[#0F172A]">
                        App Download Button Link
                      </label>
                      <p className="text-[11px] text-slate-600">
                        Link opened when customers tap <strong>Download App</strong> on the storefront (supports APK link, Amazon Appstore, Play Store, or published web app URL).
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="url"
                      value={settingsDraft.appDownloadUrl ?? DEFAULT_APP_DOWNLOAD_URL}
                      onChange={(e) => setSettingsDraft((s) => ({ ...s, appDownloadUrl: e.target.value }))}
                      placeholder="https://your-new-app-link.com/kajufa.apk"
                      className="flex-1 h-9 px-3 rounded-lg border border-[#E2E8F0] bg-white text-xs font-mono"
                    />
                    <a
                      href={resolveAppDownloadUrl(settingsDraft.appDownloadUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-9 px-3.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-bold text-[#0F172A] inline-flex items-center justify-center gap-1.5 shrink-0"
                    >
                      <ExternalLink className="h-3.5 w-3.5 text-[#F85606]" />
                      Test Link
                    </a>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    If the URL ends with <span className="font-mono font-semibold">.apk</span> it downloads as <span className="font-mono">Kajufa.apk</span>; otherwise it opens directly in the browser or app store. Click <strong>Save Store Settings</strong> below to apply live.
                  </p>
                </div>

                <div className="sm:col-span-2 rounded-xl bg-[#F5F6F8] border border-[#E2E8F0] p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <label className="block text-xs font-extrabold text-[#0F172A]">
                        Max Product Load Limit
                      </label>
                      <p className="text-[11px] text-slate-500">
                        Maximum products loaded from Firestore on both storefront &amp; Admin Panel (default 10,000, max {MAX_CATALOG_PRODUCTS_CAP.toLocaleString()}).
                      </p>
                    </div>
                    <span className="text-xs font-extrabold font-mono text-[#F85606]">
                      Currently loaded: {adminProducts.length.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="number"
                      min={100}
                      max={MAX_CATALOG_PRODUCTS_CAP}
                      step={500}
                      value={resolveCatalogLimit(settingsDraft.maxCatalogProducts)}
                      onChange={(e) =>
                        setSettingsDraft((s) => ({
                          ...s,
                          maxCatalogProducts: Math.min(MAX_CATALOG_PRODUCTS_CAP, Math.max(100, Number(e.target.value) || 10000)),
                        }))
                      }
                      className="w-36 h-9 px-3 rounded-lg border border-[#E2E8F0] bg-white text-xs font-mono font-bold"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setSettingsDraft((s) => ({
                          ...s,
                          maxCatalogProducts: Math.min(
                            MAX_CATALOG_PRODUCTS_CAP,
                            resolveCatalogLimit(s.maxCatalogProducts) + 5000
                          ),
                        }))
                      }
                      className="h-9 px-3 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-xs font-bold text-emerald-700 cursor-pointer"
                    >
                      +5,000
                    </button>
                    {[10000, 25000, 50000, 100000].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setSettingsDraft((s) => ({ ...s, maxCatalogProducts: preset }))}
                        className={`h-9 px-3 rounded-lg border text-xs font-bold cursor-pointer ${
                          resolveCatalogLimit(settingsDraft.maxCatalogProducts) === preset
                            ? 'bg-[#0F172A] border-[#0F172A] text-white'
                            : 'bg-white border-[#E2E8F0] text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {preset.toLocaleString()}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Return Policy Summary</label>
                <textarea
                  rows={2}
                  value={settingsDraft.returnPolicySummary}
                  onChange={(e) => setSettingsDraft((s) => ({ ...s, returnPolicySummary: e.target.value }))}
                  className="w-full p-3 rounded-lg border border-[#E2E8F0] text-xs"
                />
              </div>

              <button
                type="submit"
                className="px-5 py-2.5 rounded-lg bg-[#F85606] hover:bg-[#EA580C] text-white text-xs font-bold cursor-pointer"
              >
                Save Store Settings
              </button>
            </form>

            {/* Transfer Admin Ownership (Change Admin Email) */}
            <form
              onSubmit={handleTransferAdminEmail}
              className="bg-white rounded-xl border border-rose-200 p-6 space-y-4"
            >
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="h-5 w-5 text-[#DC2626] shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-base font-extrabold text-[#0F172A]">Transfer Admin Portal Email</h2>
                  <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                    Changing the admin email immediately shifts full Admin Portal &amp; Owner Fulfillment access to the new verified email address. Your current email will lose access right away.
                  </p>
                </div>
              </div>

              <div className="rounded-lg bg-[#F5F6F8] border border-[#E2E8F0] px-3.5 py-2.5 text-xs">
                <span className="text-slate-500 font-semibold">Current Active Admin Email: </span>
                <span className="font-mono font-bold text-[#0F172A]">{settings.ownerEmail || ADMIN_EMAIL}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">New Admin Email *</label>
                  <input
                    required
                    type="email"
                    value={newAdminEmail}
                    onChange={(e) => setNewAdminEmail(e.target.value)}
                    placeholder="newowner@gmail.com"
                    className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Confirm New Admin Email *</label>
                  <input
                    required
                    type="email"
                    value={confirmAdminEmail}
                    onChange={(e) => setConfirmAdminEmail(e.target.value)}
                    placeholder="newowner@gmail.com"
                    className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs font-mono"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2 rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs text-rose-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={transferAck}
                  onChange={(e) => setTransferAck(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#DC2626]"
                />
                <span>
                  I understand Admin Portal access will immediately shift to the new email and my current email will lose access.
                </span>
              </label>

              <button
                type="submit"
                disabled={transferBusy}
                className="px-5 py-2.5 rounded-lg bg-[#DC2626] hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                {transferBusy ? 'Transferring...' : 'Transfer Admin Email'}
              </button>
            </form>
          </div>
        )}
      </main>

      {editorState.open && (
        <ProductEditorModal
          mode={editorState.mode}
          initialProduct={editorState.product}
          initialInternal={editorState.internal}
          categories={adminCategories}
          onClose={() => setEditorState({ open: false, mode: 'create', product: null, internal: null })}
          onSave={handleSaveProduct}
        />
      )}
    </div>
  );
};

export default AdminDashboard;
