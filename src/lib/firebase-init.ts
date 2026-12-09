import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import {
  initializeFirestore,
  getFirestore,
  Firestore,
  setLogLevel,
  doc,
  setDoc,
  getDocFromServer,
  enableNetwork,
} from 'firebase/firestore';
import { getAuth, Auth } from 'firebase/auth';
import { getStorage, FirebaseStorage } from 'firebase/storage';
import {
  getMessaging,
  getToken,
  onMessage,
  isSupported as isMessagingSupported,
  Messaging,
  MessagePayload,
} from 'firebase/messaging';
import appletFirebaseConfig from '../../firebase-applet-config.json';

// Centralized Firebase configuration sourced directly from firebase-applet-config.json
export const firebaseConfig = appletFirebaseConfig;

// Singleton instances to guarantee no double-initialization
let cachedApp: FirebaseApp | null = null;
let cachedDb: Firestore | null = null;
let cachedAuth: Auth | null = null;
let cachedStorage: FirebaseStorage | null = null;
let cachedMessaging: Messaging | null = null;

// Suppress verbose Firebase SDK logs in browser / iframe
try {
  setLogLevel('silent');
} catch {}

export function getFirebaseApp(): FirebaseApp {
  if (!cachedApp) {
    if (getApps().length > 0) {
      cachedApp = getApp();
    } else {
      cachedApp = initializeApp(firebaseConfig);
    }
  }
  return cachedApp;
}

export function getFirebaseFirestore(): Firestore {
  if (!cachedDb) {
    const currentApp = getFirebaseApp();
    const isBrowser = typeof window !== 'undefined';
    try {
      cachedDb = initializeFirestore(
        currentApp,
        isBrowser
          ? {
              // Long polling avoids WebChannel HTTP/2 stream stalls in sandboxed iframes, proxies, and mobile WebViews
              experimentalForceLongPolling: true,
              experimentalLongPollingOptions: { timeoutSeconds: 15 },
              ignoreUndefinedProperties: true,
            }
          : {
              ignoreUndefinedProperties: true,
            },
        firebaseConfig.firestoreDatabaseId || undefined
      );
    } catch {
      cachedDb = firebaseConfig.firestoreDatabaseId
        ? getFirestore(currentApp, firebaseConfig.firestoreDatabaseId)
        : getFirestore(currentApp);
    }
  }
  return cachedDb;
}

export function getFirebaseAuth(): Auth {
  if (!cachedAuth) {
    cachedAuth = getAuth(getFirebaseApp());
  }
  return cachedAuth;
}

export function getFirebaseStorage(): FirebaseStorage {
  if (!cachedStorage) {
    const currentApp = getFirebaseApp();
    cachedStorage = getStorage(currentApp, firebaseConfig.storageBucket);
  }
  return cachedStorage;
}

const FALLBACK_FCM_VAPID_KEY =
  'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDZKrxZJGESBuSnjvjFi0KrAFCcKeDTMrTvVIh6p5gu4';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function getFirebaseMessagingSafe(): Promise<Messaging | null> {
  if (typeof window === 'undefined') return null;
  if (cachedMessaging) return cachedMessaging;
  try {
    const supported = await isMessagingSupported().catch(() => false);
    if (supported && 'serviceWorker' in navigator) {
      cachedMessaging = getMessaging(getFirebaseApp());
      return cachedMessaging;
    }
  } catch {}
  return null;
}

export interface NativeNotificationTriggerOptions {
  tag?: string;
  url?: string;
  badgeCount?: number;
  data?: Record<string, any>;
  onClick?: () => void;
}

/**
 * Menampilkan notifikasi sistem native (Android, iOS PWA, Desktop) melalui Service Worker aktif
 * dengan fallback ke Window Notification API pada browser desktop.
 */
export async function triggerNativeSystemNotification(
  title: string,
  body: string,
  options: NativeNotificationTriggerOptions = {}
): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  const notifTag = options.tag || `hws-${Date.now()}`;
  const payloadData = {
    url: options.url || '/',
    tag: notifTag,
    ...(options.data || {}),
  };

  const swSupported = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
  const isStandalonePwa =
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;

  const showViaSw = async (): Promise<boolean> => {
    if (!swSupported) return false;
    try {
      const reg =
        (await Promise.race([
          navigator.serviceWorker.ready.catch(() => null),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
        ])) ||
        (await navigator.serviceWorker.getRegistration('/sw.js').catch(() => null)) ||
        (await navigator.serviceWorker.getRegistration('/').catch(() => null));

      if (reg && typeof reg.showNotification === 'function') {
        if (typeof options.badgeCount === 'number' && options.badgeCount >= 0) {
          reg.active?.postMessage({ type: 'SET_APP_BADGE', count: options.badgeCount });
        }
        await reg.showNotification(title, {
          body,
          icon: '/icon-192.png',
          badge: '/icon-192.png',
          tag: notifTag,
          renotify: true,
          vibrate: [200, 100, 200],
          data: payloadData,
        } as NotificationOptions);
        return true;
      }
    } catch {}
    return false;
  };

  if (isStandalonePwa || swSupported) {
    const shown = await showViaSw();
    if (shown) return;
  }

  try {
    const notif = new Notification(title, {
      body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: notifTag,
    });
    if (options.onClick) {
      notif.onclick = () => {
        window.focus();
        options.onClick?.();
        notif.close();
      };
    }
  } catch {
    await showViaSw();
  }
}

export interface MappedPushNotification {
  id: string;
  recipientId: string;
  title: string;
  body: string;
  type: 'setoran_baru' | 'setoran_verified' | 'mutasi_baru' | 'surat_baru' | 'chat' | 'info';
  badgeCount?: number;
  url?: string;
  timestamp: string;
  data: Record<string, any>;
}

export interface StoredPushIdentity {
  type: 'member' | 'admin';
  id: string;
  nama?: string;
}

const PUSH_IDENTITY_STORAGE_KEY = 'koperasi_hws_push_identity';

export function getStoredPushIdentity(): StoredPushIdentity | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(PUSH_IDENTITY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && (parsed.type === 'member' || parsed.type === 'admin') && typeof parsed.id === 'string' && parsed.id.trim()) {
      return {
        type: parsed.type,
        id: parsed.id.trim(),
        nama: typeof parsed.nama === 'string' ? parsed.nama : undefined,
      };
    }
  } catch {}
  return null;
}

export function setStoredPushIdentity(identity: StoredPushIdentity): void {
  if (typeof window === 'undefined' || !identity?.id) return;
  try {
    localStorage.setItem(
      PUSH_IDENTITY_STORAGE_KEY,
      JSON.stringify({
        type: identity.type,
        id: identity.id,
        ...(identity.nama ? { nama: identity.nama } : {}),
      })
    );
  } catch {}
}

export function clearStoredPushIdentity(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(PUSH_IDENTITY_STORAGE_KEY);
  } catch {}
}

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function isStandalonePwaMode(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function applicationServerKeysMatch(
  existingKey: ArrayBuffer | null | undefined,
  expectedBytes: Uint8Array
): boolean {
  if (!existingKey) return false;
  const existingBytes = new Uint8Array(existingKey);
  if (existingBytes.length !== expectedBytes.length) return false;
  for (let i = 0; i < existingBytes.length; i++) {
    if (existingBytes[i] !== expectedBytes[i]) return false;
  }
  return true;
}

/**
 * Mendaftarkan Service Worker terpadu (/sw.js), Web Push VAPID Subscription untuk push saat aplikasi tertutup/logout,
 * dan menjaga kecocokan kunci VAPID server agar notifikasi perangkat & badge ikon selalu aktif di Android & iOS.
 */
export async function registerDevicePushAndFCM(
  userId: string,
  role: 'member' | 'admin',
  options?: { promptPermission?: boolean }
): Promise<{ pushSubscribed: boolean; fcmToken: string | null; permission: NotificationPermission | 'unsupported' }> {
  if (typeof window === 'undefined' || !userId) {
    return { pushSubscribed: false, fcmToken: null, permission: 'unsupported' };
  }

  // PENTING untuk iOS 16.4+ & Android Safari/Chrome:
  // Panggil Notification.requestPermission() SECARA SINKRON sebelum await apa pun agar user-gesture tidak kedaluwarsa.
  const notificationsSupported = 'Notification' in window;
  const pendingPermissionPromise =
    notificationsSupported && options?.promptPermission && Notification.permission === 'default'
      ? Notification.requestPermission().catch(() => Notification.permission)
      : null;

  let swReg: ServiceWorkerRegistration | undefined;
  if ('serviceWorker' in navigator) {
    try {
      swReg =
        (await navigator.serviceWorker.getRegistration('/sw.js').catch(() => undefined)) ||
        (await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => undefined));
      const readyReg = await Promise.race([
        navigator.serviceWorker.ready.catch(() => undefined),
        new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 3000)),
      ]);
      if (readyReg) swReg = readyReg;
    } catch {}
  }

  if (!notificationsSupported) {
    return { pushSubscribed: false, fcmToken: null, permission: 'unsupported' };
  }

  if (pendingPermissionPromise) {
    await pendingPermissionPromise;
  }

  const finalPermission = Notification.permission;
  if (finalPermission !== 'granted') {
    return { pushSubscribed: false, fcmToken: null, permission: finalPermission };
  }

  let serverVapidPublicKey = '';
  try {
    const keyRes = await fetch('/api/push/vapid-public-key', { cache: 'no-store' });
    if (keyRes.ok) {
      const keyData = await keyRes.json();
      if (keyData?.publicKey) serverVapidPublicKey = String(keyData.publicKey);
    }
  } catch {}

  let pushSubscribed = false;
  if (swReg && 'pushManager' in swReg && serverVapidPublicKey) {
    const expectedKeyBytes = urlBase64ToUint8Array(serverVapidPublicKey);
    try {
      let subscription = await swReg.pushManager.getSubscription();
      if (subscription && !applicationServerKeysMatch(subscription.options?.applicationServerKey, expectedKeyBytes)) {
        await subscription.unsubscribe().catch(() => {});
        subscription = null;
      }
      if (!subscription) {
        subscription = await swReg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: expectedKeyBytes as BufferSource,
        });
      }
      if (subscription) {
        const subRes = await fetch('/api/push/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId,
            role,
            subscription: subscription.toJSON ? subscription.toJSON() : subscription,
          }),
        }).catch(() => null);
        pushSubscribed = Boolean(subRes && subRes.ok);
      }
    } catch {
      try {
        const existingSub = await swReg.pushManager.getSubscription();
        if (existingSub) {
          await existingSub.unsubscribe().catch(() => {});
        }
        const freshSub = await swReg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: expectedKeyBytes as BufferSource,
        });
        if (freshSub) {
          const subRes = await fetch('/api/push/subscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              userId,
              role,
              subscription: freshSub.toJSON ? freshSub.toJSON() : freshSub,
            }),
          }).catch(() => null);
          pushSubscribed = Boolean(subRes && subRes.ok);
        }
      } catch {}
    }
  }

  // Hanya ambil FCM token tambahan apabila Web Push subscription utama tidak tersedia
  let fcmToken: string | null = null;
  if (!pushSubscribed) {
    try {
      const messaging = await getFirebaseMessagingSafe();
      if (messaging) {
        fcmToken = await getToken(messaging, {
          vapidKey: serverVapidPublicKey || FALLBACK_FCM_VAPID_KEY,
          serviceWorkerRegistration: swReg,
        }).catch(() => null);

        if (fcmToken) {
          await fetch('/api/fcm/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId, role, token: fcmToken }),
          }).catch(() => {});
        }
      }
    } catch {}
  }

  return { pushSubscribed, fcmToken, permission: finalPermission };
}

export async function unregisterDevicePushAndIdentity(): Promise<void> {
  clearStoredPushIdentity();
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const reg =
      (await navigator.serviceWorker.getRegistration('/sw.js').catch(() => undefined)) ||
      (await navigator.serviceWorker.getRegistration('/').catch(() => undefined));
    const sub = await reg?.pushManager?.getSubscription().catch(() => null);
    if (sub) {
      await fetch('/api/push/unsubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint: sub.endpoint }),
      }).catch(() => {});
      await sub.unsubscribe().catch(() => {});
    }
  } catch {}
}

export async function sendTestDevicePush(
  userId: string,
  role: 'member' | 'admin'
): Promise<{ ok: boolean; pushSubscribed: boolean; sent: number; permission: NotificationPermission | 'unsupported' }> {
  const reg = await registerDevicePushAndFCM(userId, role, { promptPermission: true });
  try {
    const res = await fetch('/api/push/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, role }),
    });
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      return {
        ok: true,
        pushSubscribed: reg.pushSubscribed,
        sent: Number(data?.sent || 0),
        permission: reg.permission,
      };
    }
  } catch {}
  return { ok: false, pushSubscribed: reg.pushSubscribed, sent: 0, permission: reg.permission };
}

/**
 * Mendengarkan pesan FCM saat aplikasi aktif di foreground, memetakan payload,
 * memicu native system notification alert, dan meneruskannya ke handler UI.
 */
export async function subscribeForegroundFCMMessages(
  onMappedMessage: (notif: MappedPushNotification) => void
): Promise<() => void> {
  const messaging = await getFirebaseMessagingSafe();
  if (!messaging) return () => {};

  const unsubscribe = onMessage(messaging, (payload: MessagePayload) => {
    const rawData = (payload.data || {}) as Record<string, any>;
    const title = payload.notification?.title || rawData.title || 'Notifikasi Koperasi HWS';
    const body = payload.notification?.body || rawData.body || 'Anda menerima pembaruan terbaru.';
    const type = (rawData.type || 'info') as MappedPushNotification['type'];
    const recipientId = String(rawData.recipientId || '');
    const parsedBadge = Number(rawData.badgeCount);
    const badgeCount = Number.isFinite(parsedBadge) && parsedBadge >= 0 ? parsedBadge : undefined;

    const mapped: MappedPushNotification = {
      id: rawData.id || `fcm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      recipientId,
      title,
      body,
      type,
      badgeCount,
      url: rawData.url || '/',
      timestamp: new Date().toISOString(),
      data: rawData,
    };

    onMappedMessage(mapped);
  });

  return unsubscribe;
}

// Avoid calling firebase/analytics getAnalytics() which fetches firebase.googleapis.com/.../webConfig
// and throws NetworkError inside sandboxed iframes / Cloud Run previews.
export async function getFirebaseAnalyticsSafe(): Promise<null> {
  return null;
}

let lastAnalyticsKey = '';
let lastAnalyticsTime = 0;

export async function logAnalyticsEvent(eventName: string, params?: Record<string, any>) {
  try {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const serializedParams = params ? JSON.parse(JSON.stringify(params)) : {};
    const dedupeKey = `${eventName}:${JSON.stringify(serializedParams)}`;
    const nowMs = Date.now();
    if (dedupeKey === lastAnalyticsKey && nowMs - lastAnalyticsTime < 3000) {
      return;
    }
    lastAnalyticsKey = dedupeKey;
    lastAnalyticsTime = nowMs;

    const firestoreDb = getFirebaseFirestore();
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    const platform = /Android/i.test(ua)
      ? 'Android'
      : /iPhone|iPad|iPod/i.test(ua)
      ? 'iOS'
      : /Windows|Macintosh|Linux/i.test(ua)
      ? 'PC / Web'
      : 'Web';
    await setDoc(
      doc(firestoreDb, 'settings', 'analytics_realtime'),
      {
        id: 'analytics_realtime',
        lastEventName: eventName,
        lastEventParams: serializedParams,
        lastEventPlatform: platform,
        lastEventTime: new Date().toISOString(),
        measurementId: firebaseConfig.measurementId,
        projectId: firebaseConfig.projectId,
        databaseId: firebaseConfig.firestoreDatabaseId,
      },
      { merge: true }
    ).catch(() => {});
  } catch {}
}

// Singletons exported directly for convenience and backwards-compatibility
export const app: FirebaseApp = getFirebaseApp();
export const db: Firestore = getFirebaseFirestore();
export const auth: Auth = getFirebaseAuth();
export const storage: FirebaseStorage = getFirebaseStorage();

let activeOnlineCheckPromise: Promise<boolean> | null = null;
let lastOnlineCheckTime = 0;
let lastOnlineCheckResult = true;
let hasTestedStartupConnection = false;

async function probeFirestoreServerWithRecovery(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    lastOnlineCheckResult = false;
    return false;
  }

  const readOnce = () =>
    Promise.race([
      getDocFromServer(doc(db, 'koperasi_state', 'main_database')),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 6000)),
    ]);

  try {
    await readOnce();
    lastOnlineCheckTime = Date.now();
    lastOnlineCheckResult = true;
    return true;
  } catch (firstErr) {
    const firstMsg = firstErr instanceof Error ? firstErr.message : String(firstErr);
    // Only invoke enableNetwork if SDK explicitly entered offline state while browser reports online
    if (firstMsg.includes('client is offline') || firstMsg.includes('unavailable') || firstMsg === 'timeout') {
      try {
        if (firstMsg.includes('client is offline')) {
          await enableNetwork(db).catch(() => {});
        }
        await new Promise((resolve) => setTimeout(resolve, 400));
        await readOnce();
        lastOnlineCheckTime = Date.now();
        lastOnlineCheckResult = true;
        return true;
      } catch {
        // Fallback: verify Firestore REST API reachability quietly so transient WebChannel/long-poll warmup never emits false offline warnings
        try {
          const restUrl = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents/koperasi_state/main_database?key=${firebaseConfig.apiKey}`;
          const res = await fetch(restUrl, { method: 'GET', cache: 'no-store' });
          if (res.ok) {
            lastOnlineCheckTime = Date.now();
            lastOnlineCheckResult = true;
            return true;
          }
        } catch {}
      }
    } else if (firstMsg.includes('permission-denied') || firstMsg.includes('Missing or insufficient permissions')) {
      console.error('Firestore configuration/rules check failed:', firstMsg);
    }

    lastOnlineCheckTime = Date.now();
    lastOnlineCheckResult = typeof navigator !== 'undefined' ? navigator.onLine : false;
    return lastOnlineCheckResult;
  }
}

export async function testFirestoreConnection(): Promise<boolean> {
  if (hasTestedStartupConnection) return lastOnlineCheckResult;
  hasTestedStartupConnection = true;
  return ensureFirestoreOnline(true);
}

// Deduplicated server reachability check: only wakes Firestore network if client actually stalled offline
export async function ensureFirestoreOnline(force = false): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    lastOnlineCheckResult = false;
    return false;
  }
  const now = Date.now();
  if (!force && now - lastOnlineCheckTime < 5000 && lastOnlineCheckResult) {
    return true;
  }
  if (activeOnlineCheckPromise) {
    return activeOnlineCheckPromise;
  }

  activeOnlineCheckPromise = probeFirestoreServerWithRecovery().finally(() => {
    activeOnlineCheckPromise = null;
  });

  return activeOnlineCheckPromise;
}

let isSystemErrorGuardInstalled = false;

// Guard browser runtime against transient Firebase internal stream rejections so the app never crashes
export function installFirestoreSystemErrorGuard() {
  if (typeof window === 'undefined' || isSystemErrorGuardInstalled) return;
  isSystemErrorGuardInstalled = true;

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg = String(reason?.message || reason || '');
    const stack = String(reason?.stack || '');
    const isTransientFirestoreInternal =
      msg.includes('INTERNAL ASSERTION FAILED') ||
      msg.includes('client is offline') ||
      msg.includes('49232') ||
      msg.includes('47125') ||
      msg.includes('12678') ||
      msg.includes('55816') ||
      msg.includes('31322') ||
      stack.includes('firebase_firestore') ||
      stack.includes('PersistentWriteStream') ||
      stack.includes('__PRIVATE_fromVersion') ||
      stack.includes('__PRIVATE_hardAssert');

    if (isTransientFirestoreInternal) {
      event.preventDefault();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('hws:firestore_stream_recovered'));
      }
    }
  });
}

export default {
  app,
  db,
  auth,
  storage,
  firebaseConfig,
  getFirebaseApp,
  getFirebaseFirestore,
  getFirebaseAuth,
  getFirebaseStorage,
  getFirebaseMessagingSafe,
  triggerNativeSystemNotification,
  registerDevicePushAndFCM,
  subscribeForegroundFCMMessages,
  getFirebaseAnalyticsSafe,
  logAnalyticsEvent,
  testFirestoreConnection,
  ensureFirestoreOnline,
  installFirestoreSystemErrorGuard,
};
