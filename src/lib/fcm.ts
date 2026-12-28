import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import { getMessaging, getToken, isSupported, onMessage, type Messaging } from 'firebase/messaging';
import { app, auth, db } from './firebase';
import type { StoreAlertRecord, StoreAlertType } from '../types/kajufa';

const FCM_SW_URL = '/firebase-messaging-sw.js';
const FCM_SW_SCOPE = '/firebase-cloud-messaging-push-scope';
const LOCAL_TOKEN_KEY = 'kjf_fcm_token_v1';

export const FCM_VAPID_KEY: string =
  (import.meta.env.VITE_FIREBASE_VAPID_KEY as string | undefined)?.trim() || '';

let cachedMessaging: Messaging | null = null;

async function getMessagingIfSupported(): Promise<Messaging | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  if (cachedMessaging) return cachedMessaging;
  try {
    const supported = await isSupported();
    if (!supported) return null;
    cachedMessaging = getMessaging(app);
    return cachedMessaging;
  } catch {
    return null;
  }
}

async function hashTokenToDocId(token: string): Promise<string> {
  const bytes = new TextEncoder().encode(token);
  if (window.crypto?.subtle?.digest) {
    const digest = await window.crypto.subtle.digest('SHA-256', bytes);
    const hex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return `tok_${hex.slice(0, 40)}`;
  }
  // Safe deterministic fallback if subtle crypto is unavailable
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < token.length; i++) {
    const ch = token.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  return `tok_${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function isFcmVapidConfigured(): boolean {
  return FCM_VAPID_KEY.length >= 20;
}

export function getSavedFcmToken(): string {
  try {
    return localStorage.getItem(LOCAL_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

/**
 * Registers the dedicated FCM background service worker, fetches a real FCM device token,
 * and saves it to Firestore `fcm_tokens` so admin broadcasts can wake the device notification bar
 * even when the app is completely closed.
 */
export async function registerFcmDeviceToken(userId?: string | null): Promise<{
  ok: boolean;
  token?: string;
  reason?: string;
}> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { ok: false, reason: 'Notifications not supported on this device.' };
  }
  if (Notification.permission !== 'granted') {
    return { ok: false, reason: 'Notification permission not granted yet.' };
  }
  if (!isFcmVapidConfigured()) {
    return {
      ok: false,
      reason: 'VITE_FIREBASE_VAPID_KEY is not configured yet.',
    };
  }

  try {
    const messaging = await getMessagingIfSupported();
    if (!messaging) {
      return { ok: false, reason: 'Firebase Cloud Messaging is not supported in this browser.' };
    }

    const registration = await navigator.serviceWorker.register(FCM_SW_URL, {
      scope: FCM_SW_SCOPE,
    });

    const token = await getToken(messaging, {
      vapidKey: FCM_VAPID_KEY,
      serviceWorkerRegistration: registration,
    });

    if (!token || token.length < 20) {
      return { ok: false, reason: 'Could not obtain FCM device token.' };
    }

    const docId = await hashTokenToDocId(token);
    const nowIso = new Date().toISOString();
    await setDoc(
      doc(db, 'fcm_tokens', docId),
      {
        token,
        platform: 'web',
        userId: userId || auth.currentUser?.uid || '',
        enabled: true,
        updatedAt: nowIso,
      },
      { merge: true }
    );

    try {
      localStorage.setItem(LOCAL_TOKEN_KEY, token);
    } catch {
      // ignore storage errors
    }

    return { ok: true, token };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, reason: msg };
  }
}

/**
 * Listens for FCM messages while the app tab is open in the foreground.
 */
export async function subscribeForegroundFcm(
  onAlert: (alert: StoreAlertRecord) => void
): Promise<() => void> {
  if (!isFcmVapidConfigured()) return () => undefined;
  const messaging = await getMessagingIfSupported();
  if (!messaging) return () => undefined;

  return onMessage(messaging, (payload) => {
    const data = payload.data || {};
    const title = payload.notification?.title || data.title || 'Kajufa Pakistan';
    const body = payload.notification?.body || data.body || 'New update available on Kajufa!';
    const rawType = data.type as StoreAlertType | undefined;
    const validType: StoreAlertType =
      rawType && ['new_stock', 'sale', 'discount', 'coupon_expiring', 'announcement'].includes(rawType)
        ? rawType
        : 'announcement';
    const rawRoute = data.targetRoute;
    const targetRoute: StoreAlertRecord['targetRoute'] =
      rawRoute === 'categories' || rawRoute === 'search' || rawRoute === 'product' || rawRoute === 'resell'
        ? rawRoute
        : 'home';

    onAlert({
      id: data.alertId || `fcm-${Date.now()}`,
      type: validType,
      title,
      body,
      targetRoute,
      targetId: data.targetId || '',
      createdAt: new Date().toISOString(),
    });
  });
}

export interface FcmServerStatus {
  configured: boolean;
  vapidConfigured: boolean;
  subscriberCount: number;
}

export async function fetchFcmAdminStatus(): Promise<FcmServerStatus> {
  let subscriberCount = 0;
  try {
    const snap = await getDocs(
      query(collection(db, 'fcm_tokens'), where('enabled', '==', true), limit(500))
    );
    subscriberCount = snap.size;
  } catch {
    subscriberCount = 0;
  }

  let configured = false;
  try {
    const idToken = await auth.currentUser?.getIdToken();
    if (idToken) {
      const resp = await fetch('/api/push/fcm-status', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (resp.ok) {
        const data = (await resp.json()) as { configured?: boolean };
        configured = data.configured === true;
      }
    }
  } catch {
    configured = false;
  }

  return {
    configured,
    vapidConfigured: isFcmVapidConfigured(),
    subscriberCount,
  };
}

export async function sendFcmBroadcastFromAdmin(params: {
  alertId: string;
  type: StoreAlertType;
  title: string;
  body: string;
  targetRoute: 'home' | 'categories' | 'search' | 'product' | 'resell';
  targetId?: string;
}): Promise<{
  ok: boolean;
  configured: boolean;
  sent: number;
  failed: number;
  totalTokens: number;
  error?: string;
}> {
  const idToken = await auth.currentUser?.getIdToken();
  if (!idToken) {
    return { ok: false, configured: false, sent: 0, failed: 0, totalTokens: 0, error: 'Admin sign-in required.' };
  }

  const snap = await getDocs(
    query(collection(db, 'fcm_tokens'), where('enabled', '==', true), limit(500))
  );
  const tokenDocs: Array<{ id: string; token: string }> = [];
  snap.forEach((d) => {
    const data = d.data() as { token?: string };
    if (typeof data.token === 'string' && data.token.length >= 20) {
      tokenDocs.push({ id: d.id, token: data.token });
    }
  });

  if (tokenDocs.length === 0) {
    return { ok: true, configured: true, sent: 0, failed: 0, totalTokens: 0 };
  }

  const resp = await fetch('/api/push/send-fcm', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      ...params,
      tokens: tokenDocs.map((t) => t.token),
    }),
  });

  const result = (await resp.json()) as {
    ok?: boolean;
    configured?: boolean;
    sent?: number;
    failed?: number;
    invalidTokens?: string[];
    error?: string;
  };

  // Auto-clean dead/unregistered tokens from Firestore so future broadcasts stay fast
  if (Array.isArray(result.invalidTokens) && result.invalidTokens.length > 0) {
    const deadSet = new Set(result.invalidTokens);
    const deadDocs = tokenDocs.filter((td) => deadSet.has(td.token));
    await Promise.allSettled(deadDocs.map((td) => deleteDoc(doc(db, 'fcm_tokens', td.id))));
  }

  return {
    ok: result.ok === true,
    configured: result.configured === true,
    sent: Number(result.sent || 0),
    failed: Number(result.failed || 0),
    totalTokens: tokenDocs.length,
    error: result.error,
  };
}
