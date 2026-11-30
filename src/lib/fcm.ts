// Firebase Cloud Messaging (FCM) & Real-time Push Notification Client for Koperasi HWS
import { collection, addDoc, onSnapshot, query, where, limit, serverTimestamp } from 'firebase/firestore';
import {
  db,
  registerDevicePushAndFCM,
  subscribeForegroundFCMMessages,
  triggerNativeSystemNotification,
} from './firebase-init';
import { playNotificationSound, sanitizeForFirestore } from './storage';
import { bumpDeviceAppBadge } from './appBadge';
import { isNotificationAllowedForMember } from './notificationPrefs';

const recentNotificationDedup = new Map<string, number>();

export function isDuplicateNotificationEvent(key: string): boolean {
  const now = Date.now();
  for (const [k, ts] of recentNotificationDedup.entries()) {
    if (now - ts > 4500) recentNotificationDedup.delete(k);
  }
  const prev = recentNotificationDedup.get(key);
  if (prev && now - prev < 4000) return true;
  recentNotificationDedup.set(key, now);
  return false;
}

export interface HwsNotification {
  id?: string;
  recipientId: string; // member.id or 'all' or 'admin'
  recipientNama?: string;
  title: string;
  body: string;
  type: 'setoran_baru' | 'setoran_verified' | 'mutasi_baru' | 'surat_baru' | 'chat' | 'info';
  timestamp?: string;
  read?: boolean;
  badgeCount?: number;
  url?: string;
  data?: Record<string, any>;
}

let currentToken: string | null = null;
let unsubscribeFirestoreListener: (() => void) | null = null;
let unsubscribeFcmOnMessage: (() => void) | null = null;
let activeUserId: string | null = null;
let activeUserRole: 'member' | 'admin' | null = null;

export function cleanupFCM() {
  activeUserId = null;
  activeUserRole = null;
  if (unsubscribeFirestoreListener) {
    unsubscribeFirestoreListener();
    unsubscribeFirestoreListener = null;
  }
  if (unsubscribeFcmOnMessage) {
    unsubscribeFcmOnMessage();
    unsubscribeFcmOnMessage = null;
  }
}

// Initialize FCM, Web Push VAPID Subscription, and Real-time Notification Listener
export async function initFCM(
  userId: string,
  userRole: 'member' | 'admin',
  onNotificationReceived?: (notif: HwsNotification) => void,
  options?: { promptPermission?: boolean }
): Promise<string | null> {
  if (typeof window === 'undefined') return null;

  activeUserId = userId;
  activeUserRole = userRole;

  // 1. Daftarkan Web Push + FCM token via firebase-init.ts (menggunakan /sw.js terpadu agar tidak bentrok scope)
  try {
    const regResult = await registerDevicePushAndFCM(userId, userRole, options);
    if (regResult.fcmToken) {
      currentToken = regResult.fcmToken;
    }

    if (unsubscribeFcmOnMessage) {
      unsubscribeFcmOnMessage();
      unsubscribeFcmOnMessage = null;
    }

    unsubscribeFcmOnMessage = await subscribeForegroundFCMMessages((mapped) => {
      if (!activeUserId || !activeUserRole) return;
      const recipientId = mapped.recipientId || userId;

      if (activeUserRole === 'admin') {
        const isForAdmin = recipientId === activeUserId || recipientId === 'admin';
        if (!isForAdmin || mapped.type === 'setoran_verified') {
          return;
        }
      } else if (activeUserRole === 'member') {
        if (recipientId !== activeUserId && recipientId !== 'all') {
          return;
        }
        if (!isNotificationAllowedForMember(mapped.type, activeUserId)) {
          return;
        }
      }

      const dedupKey = `${recipientId}:${mapped.title}:${mapped.body}`;
      if (isDuplicateNotificationEvent(dedupKey)) return;

      if (mapped.type === 'setoran_verified' || mapped.type === 'mutasi_baru' || mapped.type === 'setoran_baru') {
        playNotificationSound('deposit');
      } else {
        playNotificationSound('chat');
      }

      triggerNativeSystemNotification(mapped.title, mapped.body, {
        tag: mapped.data?.tag || `hws-fcm-${mapped.type}`,
        url: mapped.url,
        badgeCount: mapped.badgeCount,
        data: mapped.data,
      }).catch(() => {});

      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        bumpDeviceAppBadge(1);
      }

      const notifObj: HwsNotification = {
        id: mapped.id,
        recipientId,
        title: mapped.title,
        body: mapped.body,
        type: mapped.type,
        badgeCount: mapped.badgeCount,
        url: mapped.url,
        timestamp: mapped.timestamp,
        data: mapped.data,
      };

      window.dispatchEvent(new CustomEvent('hws:realtime_notification', { detail: notifObj }));
      onNotificationReceived?.(notifObj);
    });
  } catch {}

  // 2. Real-time Firestore Listener (Single-field query tanpa memerlukan composite index manual)
  try {
    if (unsubscribeFirestoreListener) {
      unsubscribeFirestoreListener();
      unsubscribeFirestoreListener = null;
    }

    const notifCol = collection(db, 'notifications');
    const q = query(
      notifCol,
      where('recipientId', 'in', userRole === 'admin' ? [userId, 'admin'] : [userId, 'all']),
      limit(20)
    );

    let initialLoadDone = false;
    unsubscribeFirestoreListener = onSnapshot(
      q,
      (snapshot) => {
        if (!initialLoadDone) {
          initialLoadDone = true;
          return;
        }

        snapshot.docChanges().forEach((change) => {
          if (change.type === 'added') {
            const data = change.doc.data() as any;
            const notif: HwsNotification = {
              id: change.doc.id,
              recipientId: data.recipientId || userId,
              recipientNama: data.recipientNama,
              title: data.title || 'Notifikasi Koperasi HWS',
              body: data.body || 'Pemberitahuan transaksi atau verifikasi baru.',
              type: data.type || 'info',
              timestamp: data.createdAt?.toDate
                ? data.createdAt.toDate().toISOString()
                : data.createdAt || new Date().toISOString(),
              data: data.data || {},
            };

            if (activeUserRole === 'admin') {
              const isForAdmin = notif.recipientId === activeUserId || notif.recipientId === 'admin';
              if (!isForAdmin || notif.type === 'setoran_verified') {
                return;
              }
            } else if (activeUserRole === 'member') {
              if (notif.recipientId !== activeUserId && notif.recipientId !== 'all') {
                return;
              }
              if (!isNotificationAllowedForMember(notif.type, activeUserId)) {
                return;
              }
            }

            const dedupKey = `${notif.recipientId}:${notif.title}:${notif.body}`;
            if (isDuplicateNotificationEvent(dedupKey)) return;

            if (notif.type === 'setoran_verified' || notif.type === 'mutasi_baru' || notif.type === 'setoran_baru') {
              playNotificationSound('deposit');
            } else {
              playNotificationSound('chat');
            }

            triggerNativeSystemNotification(notif.title, notif.body, {
              tag: notif.id ? `hws-fs-${notif.id}` : undefined,
              data: notif.data,
            }).catch(() => {});

            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
              bumpDeviceAppBadge(1);
            }
            window.dispatchEvent(new CustomEvent('hws:realtime_notification', { detail: notif }));
            onNotificationReceived?.(notif);
          }
        });
      },
      () => {
        // Silent error handler - Web Push, SSE & Polling tetap aktif sebagai jalur utama
      }
    );
  } catch {}

  return currentToken;
}

// Function to send real-time notification across Server Push, FCM & Firestore
export async function sendRealtimeNotification(notification: {
  recipientId: string;
  recipientNama?: string;
  title: string;
  body: string;
  type: 'setoran_baru' | 'setoran_verified' | 'mutasi_baru' | 'surat_baru' | 'chat' | 'info';
  data?: Record<string, any>;
}): Promise<boolean> {
  let success = false;

  // 1. Kirim via Server Endpoint (SSE + Web Push VAPID ke perangkat tertutup)
  try {
    const res = await fetch('/api/notifications/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(notification),
    });
    if (res.ok) success = true;
  } catch {}

  // 2. Simpan ke Firestore Realtime Collection
  try {
    const notifCol = collection(db, 'notifications');
    const cleanNotif = sanitizeForFirestore({
      ...notification,
      read: false,
    });
    await addDoc(notifCol, {
      ...cleanNotif,
      createdAt: serverTimestamp(),
    });
    success = true;
  } catch {}

  return success;
}
