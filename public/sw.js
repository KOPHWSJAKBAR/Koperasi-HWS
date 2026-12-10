// Service Worker for Koperasi HWS PWA (Android, iOS, Web, PC, AI Studio)
const CACHE_NAME = 'koperasi-hws-v2.15.0';
const STATIC_ASSETS = [
  '/',
  '/manifest.json',
  '/assets/aistudio/1796880324205_da883f9d.jpg',
  '/logo-khws.jpg',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png'
];

const BADGE_DB_NAME = 'hws-app-badge-db';
const BADGE_STORE_NAME = 'badge';
let swBadgeCount = 0;

function openBadgeDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('No IDB'));
    const req = indexedDB.open(BADGE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(BADGE_STORE_NAME)) {
        db.createObjectStore(BADGE_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readStoredBadgeCount() {
  try {
    const db = await openBadgeDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(BADGE_STORE_NAME, 'readonly');
      const req = tx.objectStore(BADGE_STORE_NAME).get('count');
      req.onsuccess = () => resolve(Number(req.result) || 0);
      req.onerror = () => resolve(swBadgeCount || 0);
    });
  } catch {
    return swBadgeCount || 0;
  }
}

async function writeStoredBadgeCount(count) {
  const safe = Math.max(0, Math.floor(Number(count) || 0));
  swBadgeCount = safe;
  try {
    const db = await openBadgeDb();
    await new Promise((resolve) => {
      const tx = db.transaction(BADGE_STORE_NAME, 'readwrite');
      tx.objectStore(BADGE_STORE_NAME).put(safe, 'count');
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {}
  return safe;
}

async function applySwAppBadge(nextCount) {
  const safe = await writeStoredBadgeCount(nextCount);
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

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS).catch(() => {});
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data) return;
  if (data === 'SKIP_WAITING' || data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (data === 'CLEAR_CACHES' || data.type === 'CLEAR_CACHES') {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
    );
  } else if (data.type === 'SET_APP_BADGE') {
    event.waitUntil(applySwAppBadge(Number(data.count) || 0));
  } else if (data.type === 'CLEAR_APP_BADGE') {
    event.waitUntil(applySwAppBadge(0));
  }
});

// Network-First for app shell & static assets so updates sync seamlessly across Android, iOS, Web, PC, and AI Studio
// Never intercept or cache /api/* or Firestore network traffic so database data is never stale or altered
self.addEventListener('fetch', (event) => {
  const url = event.request.url;
  if (
    url.includes('/api/') ||
    url.includes('firestore.googleapis.com') ||
    url.includes('firebase') ||
    event.request.method !== 'GET'
  ) {
    return;
  }
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response && response.status === 200 && response.type === 'basic') {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
        }
        return response;
      })
      .catch(() => {
        return caches.match(event.request);
      })
  );
});

// Unified Closed-App & Background Push Listener (Web Push VAPID + FCM payload) + Device App Icon Badge
self.addEventListener('push', (event) => {
  if (!event.data) return;
  event.waitUntil((async () => {
    try {
      const raw = event.data.json();
      const nestedData = raw.data || {};
      const notifBlock = raw.notification || {};
      const title = raw.title || notifBlock.title || nestedData.title || 'Notifikasi Koperasi HWS';
      const body = raw.body || notifBlock.body || nestedData.body || 'Anda menerima pembaruan terbaru.';
      const explicitBadge = Number(raw.badgeCount ?? nestedData.badgeCount ?? notifBlock.badgeCount);
      const prevCount = await readStoredBadgeCount();
      const nextBadge = Number.isFinite(explicitBadge) && explicitBadge > 0 ? explicitBadge : prevCount + 1;
      const targetUrl = raw.url || nestedData.url || '/';

      const options = {
        body,
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        tag: raw.tag || nestedData.tag || `hws-push-${Date.now()}`,
        renotify: true,
        requireInteraction: false,
        vibrate: [200, 100, 200],
        data: {
          ...nestedData,
          url: targetUrl,
          type: raw.type || nestedData.type || 'info',
        },
      };

      const openClients = await clients.matchAll({ type: 'window', includeUncontrolled: true }).catch(() => []);
      openClients.forEach((client) => {
        try {
          client.postMessage({
            type: 'REALTIME_PUSH_RECEIVED',
            notification: {
              id: raw.id || nestedData.id || `sw-push-${Date.now()}`,
              recipientId: raw.recipientId || nestedData.recipientId || '',
              title,
              body,
              type: raw.type || nestedData.type || 'info',
              url: targetUrl,
              badgeCount: nextBadge,
              data: nestedData,
            },
          });
        } catch {}
      });

      await Promise.all([
        self.registration.showNotification(title, options),
        applySwAppBadge(nextBadge),
      ]);
    } catch (e) {
      const text = event.data.text();
      const prevCount = await readStoredBadgeCount();
      await Promise.all([
        self.registration.showNotification('Koperasi HWS', {
          body: text,
          icon: '/icon-192.png',
          badge: '/icon-192.png',
          renotify: true,
          data: { url: '/' },
        }),
        applySwAppBadge(prevCount + 1),
      ]);
    }
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification && event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clientList) => {
      for (const client of clientList) {
        if (client.url && 'focus' in client) {
          await client.focus();
          try {
            client.postMessage({
              type: 'NOTIFICATION_CLICKED',
              data: event.notification.data || {},
            });
          } catch {}
          return client;
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
