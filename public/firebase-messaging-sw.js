/* eslint-disable no-undef */
// Kajufa Firebase Cloud Messaging (FCM) background service worker
// Runs independently at scope "/firebase-cloud-messaging-push-scope" so it never conflicts with VitePWA's /sw.js
importScripts('/vendor/firebase-app-compat.js');
importScripts('/vendor/firebase-messaging-compat.js');

firebase.initializeApp({
  projectId: 'vernal-nirvana-2r8gb',
  appId: '1:724953630190:web:4795302ae60774c255baff',
  apiKey: 'AIzaSyCYfWLr48R6LQlPvdPWlOx7iATXAVxYLK8',
  authDomain: 'vernal-nirvana-2r8gb.firebaseapp.com',
  storageBucket: 'vernal-nirvana-2r8gb.firebasestorage.app',
  messagingSenderId: '724953630190',
});

const messaging = firebase.messaging();

// Handles background data-only and notification messages even when app/tab is completely closed
messaging.onBackgroundMessage((payload) => {
  const notif = payload && payload.notification ? payload.notification : {};
  const data = payload && payload.data ? payload.data : {};
  const title = notif.title || data.title || 'Kajufa Pakistan';
  const body = notif.body || data.body || 'New deals & arrivals are live on Kajufa!';
  const tag = data.alertId ? `kajufa-${data.alertId}` : `kajufa-fcm-${Date.now()}`;

  return self.registration.showNotification(title, {
    body,
    icon: notif.icon || '/pwa-192x192.png',
    badge: '/favicon.png',
    tag,
    renotify: true,
    data: {
      url: data.url || '/',
      targetRoute: data.targetRoute || 'home',
      targetId: data.targetId || '',
      alertId: data.alertId || '',
    },
  });
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = (event.notification && event.notification.data) || {};
  const targetUrl = typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus();
          if ('postMessage' in client) {
            client.postMessage({
              type: 'KAJUFA_NOTIFICATION_CLICK',
              payload: data,
            });
          }
          return client;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
