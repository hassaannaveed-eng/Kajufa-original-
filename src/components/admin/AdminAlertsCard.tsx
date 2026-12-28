import React, { useCallback, useEffect, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import { BellRing, Copy, RefreshCw, Send, Trash2, Users } from 'lucide-react';
import { db } from '../../lib/firebase';
import {
  fetchFcmAdminStatus,
  sendFcmBroadcastFromAdmin,
  type FcmServerStatus,
} from '../../lib/fcm';
import type { StoreAlertRecord, StoreAlertType } from '../../types/kajufa';

export const AdminAlertsCard: React.FC<{
  adminUid?: string;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}> = ({ adminUid, onToast }) => {
  const [alerts, setAlerts] = useState<StoreAlertRecord[]>([]);
  const [type, setType] = useState<StoreAlertType>('new_stock');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [targetRoute, setTargetRoute] = useState<'home' | 'categories' | 'resell'>('home');
  const [sending, setSending] = useState(false);
  const [fcmStatus, setFcmStatus] = useState<FcmServerStatus | null>(null);
  const [checkingFcm, setCheckingFcm] = useState(false);

  const loadFcmStatus = useCallback(async () => {
    setCheckingFcm(true);
    try {
      const status = await fetchFcmAdminStatus();
      setFcmStatus(status);
    } finally {
      setCheckingFcm(false);
    }
  }, []);

  useEffect(() => {
    void loadFcmStatus();
  }, [loadFcmStatus]);

  useEffect(() => {
    const q = query(collection(db, 'store_alerts'), orderBy('createdAt', 'desc'), limit(20));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setAlerts(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StoreAlertRecord, 'id'>) })));
      },
      () => {
        // non-fatal
      }
    );
    return () => unsub();
  }, []);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    const cleanBody = body.trim();
    if (cleanTitle.length < 3 || cleanBody.length < 4) {
      onToast('Enter a clear alert title and message.', 'error');
      return;
    }
    setSending(true);
    try {
      const docRef = await addDoc(collection(db, 'store_alerts'), {
        type,
        title: cleanTitle.slice(0, 100),
        body: cleanBody.slice(0, 280),
        targetRoute,
        createdAt: new Date().toISOString(),
        createdBy: adminUid || 'admin',
        isAuto: false,
      });

      // Only attempt background FCM HTTP v1 dispatch when both FCM keys are configured
      if (!fcmStatus?.configured || !fcmStatus?.vapidConfigured) {
        setTitle('');
        setBody('');
        onToast('Alert published! Customers will see it in the bell & top popup.', 'success');
        return;
      }

      try {
        const pushResult = await sendFcmBroadcastFromAdmin({
          alertId: docRef.id,
          type,
          title: cleanTitle.slice(0, 100),
          body: cleanBody.slice(0, 280),
          targetRoute,
        });
        setTitle('');
        setBody('');

        if (!pushResult.configured || pushResult.totalTokens === 0) {
          onToast('Alert published! Customers will see it in the bell & top popup.', 'success');
        } else if (pushResult.ok) {
          onToast(
            `Alert published & background push sent to ${pushResult.sent}/${pushResult.totalTokens} device(s)!`,
            'success'
          );
        } else {
          onToast(
            'Alert published to bell & top popup! (Background FCM delivery skipped.)',
            'info'
          );
        }
      } catch {
        setTitle('');
        setBody('');
        onToast('Alert published to bell & top popup!', 'success');
      }
      void loadFcmStatus();
    } catch {
      onToast('Could not publish alert. Please check admin sign-in.', 'error');
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'store_alerts', id));
      onToast('Alert removed.', 'info');
    } catch {
      onToast('Could not remove alert.', 'error');
    }
  };

  const applyTemplate = (kind: StoreAlertType) => {
    setType(kind);
    if (kind === 'new_stock') {
      setTitle('New Stock Just Arrived!');
      setBody('Fresh arrivals are live on Kajufa with Cash on Delivery across Pakistan.');
      setTargetRoute('categories');
    } else if (kind === 'sale') {
      setTitle('Flash Sale Live Now!');
      setBody('Limited-time discounts up to 40% OFF — grab your favorites before stock runs out.');
      setTargetRoute('home');
    } else if (kind === 'coupon_expiring') {
      setTitle('Coupon Expiring Tonight!');
      setBody('Apply your voucher at checkout before it expires and save extra PKR.');
      setTargetRoute('home');
    } else if (kind === 'discount') {
      setTitle('Special Discount Alert');
      setBody('Check out newly discounted items across Kajufa today.');
      setTargetRoute('categories');
    }
  };

  return (
    <section className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-extrabold text-[#0F172A] flex items-center gap-2">
            <BellRing className="h-5 w-5 text-[#F85606]" />
            Push Notifications Broadcast (In-App + Background FCM)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Every alert saves to the notification bell immediately and fires an FCM background push to wake closed devices when keys are connected.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadFcmStatus()}
          disabled={checkingFcm}
          className="h-8 px-3 rounded-lg border border-[#E2E8F0] bg-[#F5F6F8] hover:bg-slate-100 text-[11px] font-bold text-[#0F172A] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${checkingFcm ? 'animate-spin' : ''}`} />
          Refresh Status
        </button>
      </div>

      {/* FCM Readiness Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px]">
        <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 flex items-center justify-between gap-2">
          <span className="font-semibold text-slate-600 inline-flex items-center gap-1.5">
            <Users className="h-3.5 w-3.5 text-[#F85606]" />
            Subscribed Devices
          </span>
          <span className="font-extrabold font-mono text-[#0F172A]">
            {fcmStatus ? fcmStatus.subscriberCount.toLocaleString() : '—'}
          </span>
        </div>
        <div
          className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 ${
            fcmStatus?.vapidConfigured
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-amber-50 border-amber-200 text-amber-800'
          }`}
        >
          <span className="font-semibold">Web Push VAPID Key</span>
          <span className="font-extrabold">{fcmStatus?.vapidConfigured ? 'READY' : 'EMPTY'}</span>
        </div>
        <div
          className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 ${
            fcmStatus?.configured
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-amber-50 border-amber-200 text-amber-800'
          }`}
        >
          <span className="font-semibold">FCM Server Secret</span>
          <span className="font-extrabold">{fcmStatus?.configured ? 'READY' : 'EMPTY'}</span>
        </div>
      </div>

      {/* Future-Ready Secret Slots (kept strictly in Settings -> Secrets for security) */}
      <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] p-3.5 space-y-2.5">
        <div className="text-[11px] font-extrabold text-[#0F172A]">
          Optional Background Push Setup (App Band Hone Par Bhejne Ke Liye)
        </div>
        <p className="text-[11px] text-slate-600 leading-relaxed">
          Security ke liye private keys Admin form ya database mein save nahi ki jaatin. Top-of-screen app-open notifications abhi active hain — jab bhi future mein background push on karna ho, yeh 2 exact names{' '}
          <strong>AI Studio → Settings → Secrets</strong> mein add karein aur <strong>Refresh Status</strong> dabayein (code change ki zaroorat nahi):
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          {[
            {
              key: 'VITE_FIREBASE_VAPID_KEY',
              ready: Boolean(fcmStatus?.vapidConfigured),
              hint: 'Firebase Console → Cloud Messaging → Web Push certificates',
            },
            {
              key: 'FIREBASE_SERVICE_ACCOUNT_JSON',
              ready: Boolean(fcmStatus?.configured),
              hint: 'Firebase Console → Service accounts → Generate new private key',
            },
          ].map((slot) => (
            <div
              key={slot.key}
              className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-mono font-bold text-[#0F172A] truncate">
                    {slot.key}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold shrink-0 ${
                      slot.ready
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {slot.ready ? 'READY' : 'EMPTY'}
                  </span>
                </div>
                <div className="text-[10px] text-slate-500 truncate mt-0.5">{slot.hint}</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard
                    ?.writeText(slot.key)
                    .then(() => onToast(`Copied ${slot.key}`, 'success'))
                    .catch(() => onToast(slot.key, 'info'));
                }}
                aria-label={`Copy ${slot.key}`}
                className="h-7 px-2 rounded-md border border-[#E2E8F0] hover:bg-slate-50 text-[10px] font-bold text-[#0F172A] inline-flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <Copy className="h-3 w-3" />
                Copy
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          { t: 'new_stock' as const, label: 'New Stock Template' },
          { t: 'sale' as const, label: 'Flash Sale Template' },
          { t: 'discount' as const, label: 'Discount Template' },
          { t: 'coupon_expiring' as const, label: 'Coupon Expiry Template' },
        ].map((tpl) => (
          <button
            key={tpl.t}
            type="button"
            onClick={() => applyTemplate(tpl.t)}
            className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#F5F6F8] hover:bg-orange-50 hover:border-orange-200 text-[11px] font-bold text-[#0F172A] cursor-pointer"
          >
            {tpl.label}
          </button>
        ))}
      </div>

      <form onSubmit={(e) => void handleSend(e)} className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label className="block text-[11px] font-bold text-slate-600 mb-1">Alert Type</label>
          <select
            value={type}
            onChange={(e) => setType(e.target.value as StoreAlertType)}
            className="w-full h-10 px-3 rounded-lg border border-[#E2E8F0] bg-white text-xs font-semibold text-[#0F172A]"
          >
            <option value="new_stock">New Stock Arrived</option>
            <option value="sale">Flash Sale</option>
            <option value="discount">Discount Offer</option>
            <option value="coupon_expiring">Coupon Expiring</option>
            <option value="announcement">Announcement</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-600 mb-1">Tap Destination</label>
          <select
            value={targetRoute}
            onChange={(e) => setTargetRoute(e.target.value as 'home' | 'categories' | 'resell')}
            className="w-full h-10 px-3 rounded-lg border border-[#E2E8F0] bg-white text-xs font-semibold text-[#0F172A]"
          >
            <option value="home">Home (Flash Sale &amp; Deals)</option>
            <option value="categories">All Categories / Products</option>
            <option value="resell">Resell Mode</option>
          </select>
        </div>

        <div className="md:col-span-2">
          <label className="block text-[11px] font-bold text-slate-600 mb-1">Notification Title</label>
          <input
            type="text"
            maxLength={100}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g., 50+ New Watches Just Arrived!"
            className="w-full h-10 px-3.5 rounded-lg border border-[#E2E8F0] bg-[#F5F6F8] focus:bg-white text-sm focus:outline-none focus:border-[#F85606]"
          />
        </div>

        <div className="md:col-span-2">
          <label className="block text-[11px] font-bold text-slate-600 mb-1">Message</label>
          <textarea
            rows={2}
            maxLength={280}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Short message customers see on their notification banner..."
            className="w-full px-3.5 py-2 rounded-lg border border-[#E2E8F0] bg-[#F5F6F8] focus:bg-white text-sm focus:outline-none focus:border-[#F85606]"
          />
        </div>

        <div className="md:col-span-2 flex justify-end">
          <button
            type="submit"
            disabled={sending}
            className="h-10 px-5 rounded-xl bg-[#F85606] hover:bg-[#EA580C] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
          >
            <Send className="h-4 w-4" />
            {sending ? 'Sending...' : 'Send Push Alert'}
          </button>
        </div>
      </form>

      {alerts.length > 0 && (
        <div className="pt-3 border-t border-[#E2E8F0] space-y-2">
          <div className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wide">
            Published Alerts ({alerts.length})
          </div>
          <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
            {alerts.map((a) => (
              <div key={a.id} className="py-2.5 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#0F172A]">
                    {a.title}{' '}
                    <span className="text-[10px] font-semibold text-slate-400">
                      · {a.type.replace('_', ' ')} · {a.createdAt.slice(0, 10)}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 truncate">{a.body}</div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDelete(a.id)}
                  aria-label="Delete alert"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-[#DC2626] hover:bg-rose-50 shrink-0 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
