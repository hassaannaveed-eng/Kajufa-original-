import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import {
  Bell,
  BellOff,
  BellRing,
  CheckCheck,
  Clock,
  Flame,
  Gift,
  Megaphone,
  PackagePlus,
  Percent,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { db } from '../lib/firebase';
import {
  computeAutoAlerts,
  getNotifiedAlertIds,
  getNotificationPermission,
  getNotificationPrefs,
  getReadAlertIds,
  isAlertTypeAllowed,
  isPushSupported,
  saveNotifiedAlertIds,
  saveNotificationPrefs,
  saveReadAlertIds,
  sendBrowserPushNotification,
  type NotificationPrefs,
} from '../lib/pushNotifications';
import {
  registerFcmDeviceToken,
  subscribeForegroundFcm,
} from '../lib/fcm';
import {
  ORDER_FLEX_EVENT,
  getOrderFlexNotifications,
  type OrderFlexNotification,
} from '../lib/socialCards';
import { useSocialCard } from './SocialCardStudioModal';
import type { StoreAlertRecord, StoreAlertType } from '../types/kajufa';

function alertMeta(type: StoreAlertType) {
  switch (type) {
    case 'new_stock':
      return {
        label: 'New Stock',
        icon: <PackagePlus className="h-4 w-4 text-emerald-600" />,
        bg: 'bg-emerald-50 border-emerald-200',
      };
    case 'sale':
      return {
        label: 'Sale',
        icon: <Flame className="h-4 w-4 text-[#F85606]" />,
        bg: 'bg-orange-50 border-orange-200',
      };
    case 'discount':
      return {
        label: 'Discount',
        icon: <Percent className="h-4 w-4 text-amber-600" />,
        bg: 'bg-amber-50 border-amber-200',
      };
    case 'coupon_expiring':
      return {
        label: 'Coupon Expiry',
        icon: <Clock className="h-4 w-4 text-rose-600" />,
        bg: 'bg-rose-50 border-rose-200',
      };
    default:
      return {
        label: 'Update',
        icon: <Megaphone className="h-4 w-4 text-sky-600" />,
        bg: 'bg-sky-50 border-sky-200',
      };
  }
}

function isEmbeddedFrame(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

export const NotificationCenter: React.FC = () => {
  const { products, publicCoupons, settings, bootLoading, user, navigate, toast } = useStore();
  const { openFlexCard } = useSocialCard();
  const [open, setOpen] = useState(false);
  const [showStartupPrompt, setShowStartupPrompt] = useState(false);
  const [adminAlerts, setAdminAlerts] = useState<StoreAlertRecord[]>([]);
  const [orderFlexAlerts, setOrderFlexAlerts] = useState<OrderFlexNotification[]>(() =>
    getOrderFlexNotifications()
  );
  const [prefs, setPrefs] = useState<NotificationPrefs>(() => getNotificationPrefs());
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermission()
  );
  const [readIds, setReadIds] = useState<Set<string>>(() => getReadAlertIds());
  const [topPopup, setTopPopup] = useState<{
    kind: 'store' | 'flex';
    alert?: StoreAlertRecord;
    flex?: OrderFlexNotification;
  } | null>(null);
  const [topPopupPaused, setTopPopupPaused] = useState(false);
  const startupShownRef = useRef(false);
  const seenLiveAlertIdsRef = useRef<Set<string>>(new Set());
  const panelRef = useRef<HTMLDivElement | null>(null);

  // Listen to newly created post-order Flex Card notifications
  useEffect(() => {
    const sync = () => setOrderFlexAlerts(getOrderFlexNotifications());
    window.addEventListener(ORDER_FLEX_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(ORDER_FLEX_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  // Listen to live admin broadcast alerts (tiny limit=15, zero unnecessary read cost)
  useEffect(() => {
    const q = query(
      collection(db, 'store_alerts'),
      orderBy('createdAt', 'desc'),
      limit(15)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const now = Date.now();
        const docs = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<StoreAlertRecord, 'id'>) }))
          .filter((a) => {
            if (!a.expiresAt) return true;
            const ms = Date.parse(a.expiresAt);
            return Number.isNaN(ms) || ms > now;
          });
        setAdminAlerts(docs);
      },
      () => {
        // Offline / rules not deployed yet -> silent graceful fallback to auto alerts
      }
    );
    return () => unsub();
  }, []);

  // Listen to service worker notification click messages
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === 'KAJUFA_NOTIFICATION_CLICK') {
        const payload = event.data.payload as { targetRoute?: StoreAlertRecord['targetRoute']; targetId?: string };
        if (payload.targetRoute === 'product' && payload.targetId) {
          navigate('product', { productId: payload.targetId });
        } else if (payload.targetRoute === 'categories') {
          navigate('categories', { categorySlug: payload.targetId || 'all', query: '' });
        } else if (payload.targetRoute) {
          navigate(payload.targetRoute);
        }
      }
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [navigate]);

  // Register FCM background push token whenever permission is granted & listen for foreground pushes
  useEffect(() => {
    if (permission !== 'granted') return;
    void registerFcmDeviceToken(user?.uid || null);

    let unsub: (() => void) | null = null;
    let cancelled = false;
    void subscribeForegroundFcm((alert) => {
      if (!prefs.enabled) return;
      void sendBrowserPushNotification(alert);
      setAdminAlerts((prev) => (prev.some((a) => a.id === alert.id) ? prev : [alert, ...prev].slice(0, 20)));
    }).then((fn) => {
      if (cancelled) fn();
      else unsub = fn;
    });

    return () => {
      cancelled = true;
      unsub?.();
    };
  }, [permission, prefs.enabled, user?.uid]);

  // Close drawer on outside click or Escape
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onClickOutside = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClickOutside);
    };
  }, [open]);

  const autoAlerts = useMemo(
    () => computeAutoAlerts({ products, coupons: publicCoupons, settings }),
    [products, publicCoupons, settings]
  );

  const visibleAlerts = useMemo(() => {
    const merged = [...adminAlerts, ...autoAlerts];
    const seen = new Set<string>();
    return merged
      .filter((a) => {
        if (seen.has(a.id)) return false;
        seen.add(a.id);
        return isAlertTypeAllowed(a.type, prefs);
      })
      .sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''))
      .slice(0, 20);
  }, [adminAlerts, autoAlerts, prefs]);

  const unreadCount = useMemo(() => {
    const storeUnread = visibleAlerts.filter((a) => !readIds.has(a.id)).length;
    const flexUnread = orderFlexAlerts.filter((f) => !readIds.has(f.id)).length;
    return storeUnread + flexUnread;
  }, [visibleAlerts, orderFlexAlerts, readIds]);

  // On every app open, show up to 2 fresh notifications in the top popup banner
  // (and in the OS notification bar when permission is granted).
  useEffect(() => {
    if (bootLoading) return;
    if (startupShownRef.current) return;

    const candidates: Array<{
      id: string;
      kind: 'store' | 'flex';
      alert?: StoreAlertRecord;
      flex?: OrderFlexNotification;
    }> = [];

    const unreadFlex = orderFlexAlerts.find((f) => !readIds.has(f.id));
    if (unreadFlex) {
      candidates.push({ id: unreadFlex.id, kind: 'flex', flex: unreadFlex });
    }

    for (const a of visibleAlerts) {
      if (candidates.length >= 2) break;
      if (!readIds.has(a.id)) {
        candidates.push({ id: a.id, kind: 'store', alert: a });
      }
    }

    // Even if previous alerts were marked read, still surface the latest active deal/stock alert on app open
    if (candidates.length === 0 && visibleAlerts.length > 0) {
      candidates.push({ id: visibleAlerts[0].id, kind: 'store', alert: visibleAlerts[0] });
    }

    if (candidates.length === 0) return;

    startupShownRef.current = true;
    for (const a of visibleAlerts) seenLiveAlertIdsRef.current.add(a.id);

    const timers: number[] = [];
    const first = candidates[0];
    timers.push(
      window.setTimeout(() => {
        setTopPopup(first);
        if (prefs.enabled && permission === 'granted' && first.kind === 'store' && first.alert) {
          void sendBrowserPushNotification(first.alert);
          const notified = getNotifiedAlertIds();
          notified.add(first.alert.id);
          saveNotifiedAlertIds(notified);
        }
      }, 450)
    );

    if (candidates[1]) {
      const second = candidates[1];
      timers.push(
        window.setTimeout(() => {
          setTopPopup(second);
          if (prefs.enabled && permission === 'granted' && second.kind === 'store' && second.alert) {
            void sendBrowserPushNotification(second.alert);
            const notified = getNotifiedAlertIds();
            notified.add(second.alert.id);
            saveNotifiedAlertIds(notified);
          }
        }, 7200)
      );
    }

    return () => {
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [bootLoading, visibleAlerts, orderFlexAlerts, readIds, prefs.enabled, permission]);

  // Also pop down any brand-new Admin broadcast arriving live while the app is open
  useEffect(() => {
    if (!startupShownRef.current || adminAlerts.length === 0) return;
    const brandNew = adminAlerts.find(
      (a) => !seenLiveAlertIdsRef.current.has(a.id) && isAlertTypeAllowed(a.type, prefs)
    );
    if (!brandNew) return;
    seenLiveAlertIdsRef.current.add(brandNew.id);
    setTopPopup({ kind: 'store', alert: brandNew });
    if (prefs.enabled && permission === 'granted') {
      void sendBrowserPushNotification(brandNew);
    }
  }, [adminAlerts, prefs, permission]);

  // Auto-dismiss top popup banner after 6 seconds (pauses while hovered/touched)
  useEffect(() => {
    if (!topPopup || topPopupPaused) return;
    const timer = window.setTimeout(() => {
      setTopPopup(null);
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [topPopup, topPopupPaused]);

  const updatePref = (next: NotificationPrefs) => {
    setPrefs(next);
    saveNotificationPrefs(next);
  };

  // Keep permission state fresh whenever the panel opens (e.g. after returning from browser/app settings)
  useEffect(() => {
    if (open) {
      setPermission(getNotificationPermission());
    }
  }, [open]);

  // Show non-blocking top prompt on startup (never auto-call requestPermission without a user tap,
  // because browsers silently auto-block non-gesture prompts).
  useEffect(() => {
    if (bootLoading || !isPushSupported() || isEmbeddedFrame()) return;
    const current = getNotificationPermission();
    setPermission(current);
    if (current !== 'default') return;
    try {
      if (sessionStorage.getItem('kjf_push_auto_prompted_v1') === '1') return;
      sessionStorage.setItem('kjf_push_auto_prompted_v1', '1');
    } catch {
      // continue if sessionStorage unavailable
    }

    const timer = window.setTimeout(() => {
      if (getNotificationPermission() === 'default') {
        setShowStartupPrompt(true);
      }
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [bootLoading]);

  const handleRecheckPermission = () => {
    const current = getNotificationPermission();
    setPermission(current);
    if (current === 'granted') {
      const next = { ...prefs, enabled: true };
      updatePref(next);
      void registerFcmDeviceToken(user?.uid || null);
      toast('Notifications are enabled!', 'success');
    } else if (current === 'denied') {
      toast('Still blocked in browser/app settings — allow Notifications there, then tap Recheck.', 'info');
    } else if (current === 'default') {
      toast('Ready to enable — tap Enable to allow notifications.', 'info');
    }
  };

  const handleEnablePush = async () => {
    setShowStartupPrompt(false);
    const current = getNotificationPermission();
    setPermission(current);

    if (current === 'granted') {
      const next = { ...prefs, enabled: true };
      updatePref(next);
      void registerFcmDeviceToken(user?.uid || null);
      toast('Push alerts enabled!', 'success');
      return;
    }

    if (isEmbeddedFrame()) {
      updatePref({ ...prefs, enabled: true });
      toast(
        'Preview window blocks OS notifications — open the live site or installed Kajufa app to allow system alerts. In-app top alerts stay ON.',
        'info'
      );
      return;
    }

    if (!isPushSupported()) {
      updatePref({ ...prefs, enabled: true });
      toast('System notifications are not supported on this device — in-app top alerts stay ON.', 'info');
      return;
    }

    if (current === 'denied') {
      updatePref({ ...prefs, enabled: true });
      toast(
        'Notifications are blocked in your browser/app settings. Open Settings → Notifications → Allow, then tap Recheck.',
        'info'
      );
      return;
    }

    try {
      const res = await Notification.requestPermission();
      setPermission(res);
      if (res === 'granted') {
        const next = { ...prefs, enabled: true };
        updatePref(next);
        void registerFcmDeviceToken(user?.uid || null);
        toast('Free push alerts enabled!', 'success');
        await sendBrowserPushNotification({
          id: `welcome-push-${Date.now()}`,
          type: 'announcement',
          title: 'Kajufa Alerts Enabled!',
          body: 'You will now receive free alerts for new stock, flash sales, discounts & expiring coupons.',
          targetRoute: 'home',
          createdAt: new Date().toISOString(),
        });
      } else {
        // Keep in-app top alerts enabled even if OS notification bar permission is blocked
        updatePref({ ...prefs, enabled: true });
        toast(
          'Blocked in browser/app settings. Allow Notifications in site/app settings anytime — in-app top alerts stay ON.',
          'info'
        );
      }
    } catch {
      updatePref({ ...prefs, enabled: true });
      toast('Could not open the system prompt here — in-app top alerts stay ON.', 'info');
    }
  };

  const handleMarkAllRead = () => {
    const next = new Set(readIds);
    for (const a of visibleAlerts) next.add(a.id);
    for (const f of orderFlexAlerts) next.add(f.id);
    setReadIds(next);
    saveReadAlertIds(next);
  };

  const handleOpenFlexAlert = (flex: OrderFlexNotification) => {
    const next = new Set(readIds);
    next.add(flex.id);
    setReadIds(next);
    saveReadAlertIds(next);
    setOpen(false);
    openFlexCard(flex.card);
  };

  const handleOpenAlert = (alert: StoreAlertRecord) => {
    const next = new Set(readIds);
    next.add(alert.id);
    setReadIds(next);
    saveReadAlertIds(next);
    setOpen(false);

    if (alert.targetRoute === 'product' && alert.targetId) {
      navigate('product', { productId: alert.targetId });
    } else if (alert.targetRoute === 'categories') {
      navigate('categories', { categorySlug: alert.targetId || 'all', query: '' });
    } else if (alert.targetRoute === 'search') {
      navigate('search', { query: alert.targetId || '', categorySlug: 'all' });
    } else if (alert.targetRoute === 'resell') {
      navigate('resell');
    } else {
      navigate('home');
    }
  };

  return (
    <div className="relative" ref={panelRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Notifications (${unreadCount} unread)`}
        className={`relative h-10 px-2.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer ${
          open ? 'bg-orange-50 text-[#F85606]' : 'text-[#0F172A] hover:bg-slate-100'
        }`}
      >
        {unreadCount > 0 ? <BellRing className="h-5 w-5" /> : <Bell className="h-5 w-5" />}
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#DC2626] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed sm:absolute right-2 sm:right-0 left-2 sm:left-auto top-16 sm:top-12 z-50 sm:w-96 max-h-[80vh] bg-white rounded-2xl border border-[#E2E8F0] shadow-2xl flex flex-col overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-[#E2E8F0] bg-[#0F172A] text-white">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-[#F85606]" />
              <h3 className="text-sm font-extrabold">Alerts &amp; Offers</h3>
              {unreadCount > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-[#DC2626] text-[10px] font-bold tabular-nums">
                  {unreadCount} new
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="text-[11px] font-semibold text-slate-200 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Read all
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close notifications"
                className="h-7 w-7 rounded-full hover:bg-white/10 flex items-center justify-center cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Push permission & toggle bar */}
          <div className="px-4 py-3 bg-[#F5F6F8] border-b border-[#E2E8F0] space-y-2.5">
            {permission === 'granted' && prefs.enabled ? (
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-bold text-[#16A34A]">
                  <BellRing className="h-3.5 w-3.5" />
                  Free Push Alerts ON
                </span>
                <button
                  type="button"
                  onClick={() => updatePref({ ...prefs, enabled: false })}
                  className="text-[11px] font-semibold text-slate-500 hover:text-[#DC2626] cursor-pointer"
                >
                  Mute
                </button>
              </div>
            ) : permission === 'denied' ? (
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-amber-700 flex items-center gap-1.5">
                    <BellOff className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                    Blocked in Settings (In-App Alerts ON)
                  </div>
                  <div className="text-[10px] text-slate-600 leading-snug mt-0.5">
                    Tap the browser lock/site icon or Android App Info → Notifications → Allow, then tap Recheck.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleRecheckPermission}
                  className="h-8 px-2.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold whitespace-nowrap cursor-pointer shrink-0"
                >
                  Recheck
                </button>
              </div>
            ) : isEmbeddedFrame() ? (
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5">
                    <BellRing className="h-3.5 w-3.5 text-[#F85606] shrink-0" />
                    In-App Top Alerts Active
                  </div>
                  <div className="text-[10px] text-slate-500 leading-snug mt-0.5">
                    System notification bar prompts work on the live published site or installed Kajufa APK.
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5">
                    <BellOff className="h-3.5 w-3.5 text-slate-400" />
                    Get Instant Deal Alerts
                  </div>
                  <div className="text-[10px] text-slate-500">
                    New stock, flash sales &amp; expiring coupons — 100% free
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleEnablePush()}
                  className="h-8 px-3 rounded-lg bg-[#F85606] hover:bg-[#EA580C] text-white text-[11px] font-bold whitespace-nowrap cursor-pointer shrink-0"
                >
                  Enable
                </button>
              </div>
            )}

            {/* Category filter chips */}
            <div className="flex flex-wrap gap-1.5">
              {[
                { key: 'newStock', label: 'New Stock' },
                { key: 'salesAndDiscounts', label: 'Sales & Deals' },
                { key: 'couponExpiry', label: 'Coupon Expiry' },
              ].map((item) => {
                const active = prefs[item.key as keyof NotificationPrefs] === true;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() =>
                      updatePref({ ...prefs, [item.key]: !active })
                    }
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0F172A] text-white border-[#0F172A]'
                        : 'bg-white text-slate-500 border-[#E2E8F0]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Alerts list */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {orderFlexAlerts.map((flex) => {
              const isRead = readIds.has(flex.id);
              return (
                <button
                  key={flex.id}
                  type="button"
                  onClick={() => handleOpenFlexAlert(flex)}
                  className={`w-full text-left px-4 py-3 flex items-start gap-3 hover:bg-emerald-50/70 transition-colors cursor-pointer ${
                    isRead ? 'bg-white' : 'bg-emerald-50/50'
                  }`}
                >
                  <div className="relative h-11 w-11 rounded-xl border border-emerald-200 bg-white overflow-hidden shrink-0 flex items-center justify-center">
                    {flex.card.imageUrl ? (
                      <img
                        src={flex.card.imageUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <Gift className="h-5 w-5 text-emerald-600" />
                    )}
                    <span className="absolute bottom-0 inset-x-0 bg-[#16A34A] text-white text-[8px] font-extrabold text-center leading-tight py-0.5">
                      ORDERED
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-extrabold uppercase tracking-wide text-emerald-700 inline-flex items-center gap-1">
                        <Gift className="h-3 w-3" />
                        Order Flex Card
                      </span>
                      {!isRead && <span className="h-2 w-2 rounded-full bg-[#16A34A] shrink-0" />}
                    </div>
                    <div className="text-xs font-extrabold text-[#0F172A] leading-snug mt-0.5">
                      {flex.title}
                    </div>
                    <p className="text-[11px] text-slate-600 leading-snug mt-0.5 line-clamp-2">
                      {flex.body}
                    </p>
                  </div>
                </button>
              );
            })}

            {visibleAlerts.length === 0 && orderFlexAlerts.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No new alerts right now. Check back for fresh arrivals &amp; sales!
              </div>
            ) : (
              visibleAlerts.map((alert) => {
                const meta = alertMeta(alert.type);
                const isRead = readIds.has(alert.id);
                return (
                  <button
                    key={alert.id}
                    type="button"
                    onClick={() => handleOpenAlert(alert)}
                    className={`w-full text-left px-4 py-3 flex items-start gap-3 hover:bg-slate-50 transition-colors cursor-pointer ${
                      isRead ? 'bg-white' : 'bg-orange-50/40'
                    }`}
                  >
                    <div className={`h-9 w-9 rounded-xl border flex items-center justify-center shrink-0 ${meta.bg}`}>
                      {meta.icon}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">
                          {meta.label}
                        </span>
                        {!isRead && <span className="h-2 w-2 rounded-full bg-[#F85606] shrink-0" />}
                      </div>
                      <div className="text-xs font-extrabold text-[#0F172A] leading-snug mt-0.5">
                        {alert.title}
                      </div>
                      <p className="text-[11px] text-slate-600 leading-snug mt-0.5 line-clamp-2">
                        {alert.body}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
      {/* Top-of-screen App-Open Notification Popup Banner */}
      {topPopup && !open && (
        <div
          role="status"
          aria-live="polite"
          onMouseEnter={() => setTopPopupPaused(true)}
          onMouseLeave={() => setTopPopupPaused(false)}
          onTouchStart={() => setTopPopupPaused(true)}
          onTouchEnd={() => setTopPopupPaused(false)}
          className="fixed top-2.5 left-2.5 right-2.5 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:w-[420px] z-[80] rounded-2xl bg-[#0F172A] text-white border border-white/15 shadow-2xl overflow-hidden"
        >
          <div className="flex items-start gap-3 p-3.5">
            {topPopup.kind === 'flex' && topPopup.flex ? (
              <button
                type="button"
                onClick={() => {
                  const target = topPopup.flex!;
                  setTopPopup(null);
                  handleOpenFlexAlert(target);
                }}
                className="flex-1 min-w-0 flex items-start gap-3 text-left cursor-pointer"
              >
                <div className="h-10 w-10 rounded-xl bg-[#16A34A] text-white flex items-center justify-center shrink-0 overflow-hidden">
                  {topPopup.flex.card.imageUrl ? (
                    <img
                      src={topPopup.flex.card.imageUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Gift className="h-5 w-5" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-400">
                    Kajufa • Order Flex Card
                  </div>
                  <div className="text-xs font-extrabold leading-snug mt-0.5 truncate">
                    {topPopup.flex.title}
                  </div>
                  <p className="text-[11px] text-slate-300 leading-snug line-clamp-2 mt-0.5">
                    {topPopup.flex.body}
                  </p>
                </div>
              </button>
            ) : topPopup.alert ? (
              <button
                type="button"
                onClick={() => {
                  const target = topPopup.alert!;
                  setTopPopup(null);
                  handleOpenAlert(target);
                }}
                className="flex-1 min-w-0 flex items-start gap-3 text-left cursor-pointer"
              >
                <div className="h-10 w-10 rounded-xl bg-[#F85606] text-white flex items-center justify-center shrink-0 overflow-hidden">
                  <img
                    src="/kajufa-logo.png"
                    alt="Kajufa"
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-orange-400">
                    Kajufa • {alertMeta(topPopup.alert.type).label}
                  </div>
                  <div className="text-xs font-extrabold leading-snug mt-0.5 truncate">
                    {topPopup.alert.title}
                  </div>
                  <p className="text-[11px] text-slate-300 leading-snug line-clamp-2 mt-0.5">
                    {topPopup.alert.body}
                  </p>
                </div>
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => setTopPopup(null)}
              aria-label="Dismiss notification"
              className="h-7 w-7 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="h-[3px] w-full bg-white/10">
            <div className="h-full w-full bg-gradient-to-r from-[#F85606] to-[#24B4C2]" />
          </div>
        </div>
      )}

      {showStartupPrompt && permission === 'default' && !open && !topPopup && (
        <div
          role="dialog"
          aria-label="Allow notifications"
          className="fixed top-2.5 left-2.5 right-2.5 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:w-[420px] z-[80] rounded-2xl bg-[#0F172A] text-white border border-slate-700 shadow-2xl p-4 flex items-start gap-3"
        >
          <div className="h-10 w-10 rounded-xl bg-[#F85606] text-white flex items-center justify-center shrink-0">
            <BellRing className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-extrabold leading-tight">
              Allow Notifications?
            </div>
            <p className="text-[11px] text-slate-300 mt-1 leading-snug">
              Get instant free alerts for new stock arrivals, flash sales, discounts &amp; expiring coupons.
            </p>
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleEnablePush()}
                className="h-8 px-4 rounded-lg bg-[#F85606] hover:bg-[#EA580C] text-white text-xs font-bold cursor-pointer"
              >
                Allow
              </button>
              <button
                type="button"
                onClick={() => setShowStartupPrompt(false)}
                className="h-8 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Not Now
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
