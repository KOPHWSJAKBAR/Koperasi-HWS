// Firebase Cloud Messaging Service Worker for Koperasi HWS
importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging-compat.js');

const firebaseConfig = {
  projectId: "gen-lang-client-0761736071",
  appId: "1:697954213543:web:6db9f5f24c364ea8198582",
  apiKey: "AIzaSyAXim9MUr_YKpVJAo6djUmcIF4qya3-mgc",
  authDomain: "gen-lang-client-0761736071.firebaseapp.com",
  firestoreDatabaseId: "ai-studio-koperasihimpunan-610ec60a-11c8-4d4d-b14c-85afbabb0f69",
  storageBucket: "gen-lang-client-0761736071.firebasestorage.app",
  messagingSenderId: "697954213543"
};

const FCM_BADGE_DB = 'hws-app-badge-db';
const FCM_BADGE_STORE = 'badge';
let fcmBadgeCount = 0;

function openFcmBadgeDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('No IDB'));
    const req = indexedDB.open(FCM_BADGE_DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(FCM_BADGE_STORE)) {
        db.createObjectStore(FCM_BADGE_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readFcmBadgeCount() {
  try {
    const db = await openFcmBadgeDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(FCM_BADGE_STORE, 'readonly');
      const req = tx.objectStore(FCM_BADGE_STORE).get('count');
      req.onsuccess = () => resolve(Number(req.result) || 0);
      req.onerror = () => resolve(fcmBadgeCount || 0);
    });
  } catch {
    return fcmBadgeCount || 0;
  }
}

async function applyFcmAppBadge(nextCount) {
  const safe = Math.max(0, Math.floor(Number(nextCount) || 0));
  fcmBadgeCount = safe;
  try {
    const db = await openFcmBadgeDb();
    await new Promise((resolve) => {
      const tx = db.transaction(FCM_BADGE_STORE, 'readwrite');
      tx.objectStore(FCM_BADGE_STORE).put(safe, 'count');
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {}
  try {
    const nav = self.navigator;
    if (!nav) return;
    if (safe > 0 && typeof nav.setAppBadge === 'function') {
      await nav.setAppBadge(safe).catch(async () => {
        if (typeof nav.setAppBadge === 'function') {
          await nav.setAppBadge().catch(() => {});
        }
      });
    } else if (safe === 0 && typeof nav.clearAppBadge === 'function') {
      await nav.clearAppBadge().catch(() => {});
    }
  } catch {}
}

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data) return;
  if (data.type === 'SET_APP_BADGE') {
    event.waitUntil(applyFcmAppBadge(Number(data.count) || 0));
  } else if (data.type === 'CLEAR_APP_BADGE') {
    event.waitUntil(applyFcmAppBadge(0));
  }
});

try {
  firebase.initializeApp(firebaseConfig);
  const messaging = firebase.messaging();

  messaging.onBackgroundMessage(async (payload) => {
    console.log('[firebase-messaging-sw.js] Background message received:', payload);
    const notificationTitle = payload.notification?.title || payload.data?.title || 'Notifikasi Koperasi HWS';
    const explicitBadge = Number(payload.data?.badgeCount ?? payload.notification?.badgeCount);
    const prevCount = await readFcmBadgeCount();
    const nextBadge = Number.isFinite(explicitBadge) && explicitBadge > 0 ? explicitBadge : prevCount + 1;

    const notificationOptions = {
      body: payload.notification?.body || payload.data?.body || 'Pemberitahuan transaksi atau verifikasi baru.',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      renotify: true,
      vibrate: [200, 100, 200],
      tag: payload.data?.tag || `hws-notif-${Date.now()}`,
      data: payload.data || {},
    };

    await Promise.all([
      self.registration.showNotification(notificationTitle, notificationOptions),
      applyFcmAppBadge(nextBadge),
    ]);
  });
} catch (err) {
  console.warn('[firebase-messaging-sw.js] Firebase messaging init warning:', err);
}

// Background push event fallback for standard web push
self.addEventListener('push', (event) => {
  if (!event.data) return;
  event.waitUntil((async () => {
    try {
      const data = event.data.json();
      const title = data.title || data.notification?.title || 'Koperasi HWS Realtime';
      const explicitBadge = Number(data.badgeCount ?? data.data?.badgeCount ?? data.notification?.badgeCount);
      const prevCount = await readFcmBadgeCount();
      const nextBadge = Number.isFinite(explicitBadge) && explicitBadge > 0 ? explicitBadge : prevCount + 1;
      const options = {
        body: data.body || data.notification?.body || 'Anda menerima notifikasi baru.',
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        tag: data.tag || data.data?.tag || `hws-push-${Date.now()}`,
        renotify: true,
        vibrate: [200, 100, 200],
        data: data.data || {},
      };
      await Promise.all([
        self.registration.showNotification(title, options),
        applyFcmAppBadge(nextBadge),
      ]);
    } catch (e) {
      const text = event.data.text();
      const prevCount = await readFcmBadgeCount();
      await Promise.all([
        self.registration.showNotification('Koperasi HWS', {
          body: text,
          icon: '/icon-192.png',
          badge: '/icon-192.png',
          renotify: true,
        }),
        applyFcmAppBadge(prevCount + 1),
      ]);
    }
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url && 'focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow('/');
      }
    })
  );
});
