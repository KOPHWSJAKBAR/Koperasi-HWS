/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useKoperasiState } from './lib/storage';
import { MemberUser, AdminUser } from './types';
import { LoginView } from './components/LoginView';
import { MemberDashboard } from './components/MemberDashboard';
import { AdminDashboard } from './components/AdminDashboard';
import { installFirestoreSystemErrorGuard } from './lib/firebase-init';

import { detectPlatform } from './lib/activityLogger';
import { useNetworkStatus, getIsInternetConnected } from './components/NetworkStatusGuard';
import { syncDeviceAppBadge, syncDeviceAppBadgeFromState } from './lib/appBadge';
import { NotificationOverlay } from './components/NotificationOverlay';
import {
  registerDevicePushAndFCM,
  getStoredPushIdentity,
  setStoredPushIdentity,
  StoredPushIdentity,
} from './lib/firebase-init';
import {
  applyDashboardThemeToDocument,
  getUserThemeLocal,
  resolveEffectiveTheme,
} from './lib/themePresets';

const SESSION_KEY = 'koperasi_hws_active_session';
const LAST_ACTIVITY_KEY = 'koperasi_hws_last_activity';
const AUTO_LOGOUT_MS = 2 * 60 * 1000; // 2 Menit (Auto-Logout apabila aplikasi tidak dipergunakan)

export default function App() {
  const { state, updateState } = useKoperasiState();

  const [initialExpired] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(SESSION_KEY);
      if (!saved) return false;
      const lastAt = Number(localStorage.getItem(LAST_ACTIVITY_KEY) || '0');
      if (lastAt > 0 && Date.now() - lastAt >= AUTO_LOGOUT_MS) {
        localStorage.removeItem(SESSION_KEY);
        localStorage.removeItem(LAST_ACTIVITY_KEY);
        return true;
      }
    } catch {}
    return false;
  });

  const [activeSession, setActiveSession] = useState<{
    type: 'member' | 'admin';
    id: string;
  } | null>(() => {
    if (initialExpired) return null;
    try {
      const saved = localStorage.getItem(SESSION_KEY);
      if (saved) {
        if (!localStorage.getItem(LAST_ACTIVITY_KEY)) {
          localStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now()));
        }
        return JSON.parse(saved);
      }
    } catch {}
    return null;
  });

  const [backToastMessage, setBackToastMessage] = useState<string | null>(null);
  const [logoutNotice, setLogoutNotice] = useState<string | null>(null);
  const [overlayAlertCount, setOverlayAlertCount] = useState(0);
  const [storedPushIdentity, setStoredPushIdentityState] = useState<StoredPushIdentity | null>(() =>
    getStoredPushIdentity()
  );

  // Pasang penjaga kesalahan stream Firestore, sinkronisasi SW & versi build aplikasi lintas perangkat
  useEffect(() => {
    installFirestoreSystemErrorGuard();

    const BUILD_SESSION_KEY = 'koperasi_hws_active_build_id';
    const RELOAD_GUARD_KEY = 'koperasi_hws_build_reloaded_for';

    const syncServiceWorker = async () => {
      try {
        if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
          const reg = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => null);
          reg?.update().catch(() => {});
        }
      } catch {}
    };

    const handleServerBuildId = async (incomingBuildId?: string) => {
      if (!incomingBuildId) return;
      try {
        const known = sessionStorage.getItem(BUILD_SESSION_KEY);
        if (!known) {
          sessionStorage.setItem(BUILD_SESSION_KEY, incomingBuildId);
          return;
        }
        if (known !== incomingBuildId && sessionStorage.getItem(RELOAD_GUARD_KEY) !== incomingBuildId) {
          sessionStorage.setItem(RELOAD_GUARD_KEY, incomingBuildId);
          sessionStorage.setItem(BUILD_SESSION_KEY, incomingBuildId);
          if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
            const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
            regs.forEach((r) => {
              r.waiting?.postMessage({ type: 'SKIP_WAITING' });
              r.active?.postMessage({ type: 'CLEAR_CACHES' });
              r.update().catch(() => {});
            });
          }
          window.location.reload();
        }
      } catch {}
    };

    const checkAppBuildVersion = async () => {
      if (!getIsInternetConnected()) return;
      try {
        const res = await fetch(`/api/version?_t=${Date.now()}`, { cache: 'no-store' });
        if (res.ok) {
          const info = await res.json().catch(() => null);
          if (info?.buildId) {
            await handleServerBuildId(String(info.buildId));
          }
        }
      } catch {}
    };

    syncServiceWorker();
    checkAppBuildVersion();

    const onVisibilityOrOnline = () => {
      if (document.visibilityState === 'visible') {
        checkAppBuildVersion();
      }
    };
    const onServerBuildInfo = (ev: any) => {
      const bId = ev?.detail?.buildId;
      if (bId) handleServerBuildId(String(bId));
    };

    const handleStorageSync = (ev: StorageEvent) => {
      if (ev.key === SESSION_KEY) {
        try {
          setActiveSession(ev.newValue ? JSON.parse(ev.newValue) : null);
        } catch {
          setActiveSession(null);
        }
      } else if (ev.key === 'koperasi_hws_push_identity') {
        setStoredPushIdentityState(getStoredPushIdentity());
      }
    };
    const handlePushIdentityChanged = () => {
      setStoredPushIdentityState(getStoredPushIdentity());
    };
    window.addEventListener('storage', handleStorageSync);
    window.addEventListener('hws:push_identity_changed', handlePushIdentityChanged);
    window.addEventListener('visibilitychange', onVisibilityOrOnline);
    window.addEventListener('online', checkAppBuildVersion);
    window.addEventListener('hws:server_build_info', onServerBuildInfo);

    const onSwMessage = (ev: MessageEvent) => {
      if (ev.data?.type === 'NOTIFICATION_CLICKED') {
        window.dispatchEvent(
          new CustomEvent('hws:navigate_from_notification', { detail: ev.data.data || {} })
        );
      } else if (ev.data?.type === 'REALTIME_PUSH_RECEIVED' && ev.data.notification) {
        const notif = ev.data.notification;
        let sessionFallbackId = '';
        try {
          const raw = localStorage.getItem(SESSION_KEY);
          if (raw) {
            const parsed = JSON.parse(raw);
            sessionFallbackId = parsed?.type === 'admin' ? 'admin' : parsed?.id || '';
          } else {
            const storedPush = getStoredPushIdentity();
            if (storedPush) {
              sessionFallbackId = storedPush.type === 'admin' ? 'admin' : storedPush.id;
            }
          }
        } catch {}
        window.dispatchEvent(
          new CustomEvent('hws:realtime_notification', {
            detail: {
              ...notif,
              recipientId: notif.recipientId || sessionFallbackId,
            },
          })
        );
      }
    };
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onSwMessage);
    }

    return () => {
      window.removeEventListener('storage', handleStorageSync);
      window.removeEventListener('hws:push_identity_changed', handlePushIdentityChanged);
      window.removeEventListener('visibilitychange', onVisibilityOrOnline);
      window.removeEventListener('online', checkAppBuildVersion);
      window.removeEventListener('hws:server_build_info', onServerBuildInfo);
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', onSwMessage);
      }
    };
  }, []);

  // Sinkronisasi realtime sharded telah terhubung langsung dan otomatis melalui useKoperasiState di lib/storage.ts
  // Tanpa reset credential auth anonim yang memutus stream Listen/Write Firestore.

  // Handle Logout secara aman tanpa memutus langganan notifikasi perangkat maupun badge ikon aplikasi
  const handleLogout = useCallback(
    async (reason?: unknown) => {
      try {
        localStorage.removeItem(SESSION_KEY);
        localStorage.removeItem(LAST_ACTIVITY_KEY);
      } catch {}
      const pushIdentity = getStoredPushIdentity();
      if (pushIdentity) {
        syncDeviceAppBadgeFromState(state, pushIdentity, 0);
      } else {
        syncDeviceAppBadge(0);
      }
      setActiveSession(null);
      if (typeof reason === 'string' && reason.trim()) {
        setLogoutNotice(reason.trim());
      }
    },
    [state]
  );

  // Keep background network state tracked without color monitoring or offline auto-logout
  const { checkNow } = useNetworkStatus();

  // Handle Login Member
  const handleLoginMember = async (member: MemberUser) => {
    const session = { type: 'member' as const, id: member.id };
    const pushIdentity: StoredPushIdentity = { type: 'member', id: member.id, nama: member.nama };
    const now = Date.now();
    lastActivityRef.current = now;
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
      localStorage.setItem(LAST_ACTIVITY_KEY, String(now));
    } catch {}
    setStoredPushIdentity(pushIdentity);
    setStoredPushIdentityState(pushIdentity);
    setLogoutNotice(null);
    setActiveSession(session);
    registerDevicePushAndFCM(member.id, 'member', { promptPermission: true }).catch(() => {});
  };

  // Handle Login Admin
  const handleLoginAdmin = async (admin: AdminUser) => {
    const session = { type: 'admin' as const, id: admin.id };
    const pushIdentity: StoredPushIdentity = { type: 'admin', id: admin.id, nama: admin.nama };
    const now = Date.now();
    lastActivityRef.current = now;
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
      localStorage.setItem(LAST_ACTIVITY_KEY, String(now));
    } catch {}
    setStoredPushIdentity(pushIdentity);
    setStoredPushIdentityState(pushIdentity);
    setLogoutNotice(null);
    setActiveSession(session);
    registerDevicePushAndFCM(admin.id, 'admin', { promptPermission: true }).catch(() => {});
  };

  // Find active entity - Do NOT fallback to first member or super admin
  const currentMember =
    activeSession?.type === 'member'
      ? state.members.find((m) => m.id === activeSession.id) || null
      : null;

  const currentAdmin =
    activeSession?.type === 'admin'
      ? state.admins.find((a) => a.id === activeSession.id) || null
      : null;

  // Terapkan tema warna per pengguna HANYA pada dashboard setelah login (LoginView selalu default)
  useEffect(() => {
    if (currentMember) {
      const effective = resolveEffectiveTheme(
        currentMember.themePreference || null,
        getUserThemeLocal('member', currentMember.id)
      );
      applyDashboardThemeToDocument(effective);
    } else if (currentAdmin) {
      const effective = resolveEffectiveTheme(
        currentAdmin.themePreference || null,
        getUserThemeLocal('admin', currentAdmin.id)
      );
      applyDashboardThemeToDocument(effective);
    } else {
      applyDashboardThemeToDocument(null);
    }
  }, [
    currentMember?.id,
    currentMember?.themePreference,
    currentAdmin?.id,
    currentAdmin?.themePreference,
  ]);

  // Pastikan koperasi_hws_push_identity terisi bila sesi aktif dipulihkan dari localStorage
  useEffect(() => {
    if (currentMember) {
      const nextId: StoredPushIdentity = { type: 'member', id: currentMember.id, nama: currentMember.nama };
      setStoredPushIdentity(nextId);
      setStoredPushIdentityState((prev) =>
        prev?.id === nextId.id && prev?.type === nextId.type && prev?.nama === nextId.nama ? prev : nextId
      );
    } else if (currentAdmin) {
      const nextId: StoredPushIdentity = { type: 'admin', id: currentAdmin.id, nama: currentAdmin.nama };
      setStoredPushIdentity(nextId);
      setStoredPushIdentityState((prev) =>
        prev?.id === nextId.id && prev?.type === nextId.type && prev?.nama === nextId.nama ? prev : nextId
      );
    }
  }, [currentMember?.id, currentMember?.nama, currentAdmin?.id, currentAdmin?.nama]);

  // Sinkronkan badge ikon aplikasi secara dinamis baik saat login maupun saat logout (menggunakan storedPushIdentity perangkat)
  useEffect(() => {
    const effectiveBadgeTarget =
      currentMember || currentAdmin ? activeSession : storedPushIdentity;
    if (!effectiveBadgeTarget) {
      syncDeviceAppBadge(0);
      return;
    }
    syncDeviceAppBadgeFromState(state, effectiveBadgeTarget, overlayAlertCount);
  }, [
    state.notifications,
    state.pendingTransactions,
    state.setoranList,
    state.chatMessages,
    state.suratList,
    state.kasList,
    state.pendingMutasiRequests,
    state.sedekahList,
    state.members,
    state.admins,
    activeSession?.id,
    activeSession?.type,
    storedPushIdentity?.id,
    storedPushIdentity?.type,
    currentMember,
    currentAdmin,
    overlayAlertCount,
  ]);

  // Pastikan langganan Web Push perangkat selalu sinkron (baik saat aktif login maupun logout) ketika izin diberikan
  const pushSyncTarget = activeSession || storedPushIdentity;
  useEffect(() => {
    if (!pushSyncTarget?.id || !pushSyncTarget?.type) return;
    let lastSyncAt = 0;
    let permStatusObj: PermissionStatus | null = null;

    const ensurePushSynced = (force = false) => {
      if (typeof window === 'undefined' || !('Notification' in window)) return;
      if (Notification.permission !== 'granted') return;
      const now = Date.now();
      if (!force && now - lastSyncAt < 30000) return;
      lastSyncAt = now;
      registerDevicePushAndFCM(pushSyncTarget.id, pushSyncTarget.type).catch(() => {});
    };

    ensurePushSynced(true);

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        ensurePushSynced(false);
      }
    };
    const onSwControllerChange = () => ensurePushSynced(true);

    window.addEventListener('focus', onVisibilityOrFocus);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', onSwControllerChange);
    }
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'notifications' as PermissionName })
        .then((status) => {
          permStatusObj = status;
          status.onchange = () => {
            if (status.state === 'granted') {
              ensurePushSynced(true);
            }
          };
        })
        .catch(() => {});
    }

    return () => {
      window.removeEventListener('focus', onVisibilityOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', onSwControllerChange);
      }
      if (permStatusObj) {
        permStatusObj.onchange = null;
      }
    };
  }, [pushSyncTarget?.id, pushSyncTarget?.type]);

  // Auto-logout dalam 2 menit (120 detik) apabila tidak dipergunakan
  const lastActivityRef = useRef<number>(Date.now());

  useEffect(() => {
    if (!activeSession) return;

    const getPersistedLastActivity = () => {
      try {
        const stored = Number(localStorage.getItem(LAST_ACTIVITY_KEY) || '0');
        return stored > 0 && stored <= Date.now() ? stored : 0;
      } catch {
        return 0;
      }
    };

    const persisted = getPersistedLastActivity();
    if (persisted > 0) {
      lastActivityRef.current = persisted;
    } else {
      const now = Date.now();
      lastActivityRef.current = now;
      try {
        localStorage.setItem(LAST_ACTIVITY_KEY, String(now));
      } catch {}
    }

    const checkAndExpireIfIdle = () => {
      const effectiveLast = Math.max(lastActivityRef.current, getPersistedLastActivity());
      const idleTime = Date.now() - effectiveLast;
      if (idleTime >= AUTO_LOGOUT_MS) {
        clearInterval(checkInterval);
        handleLogout();
        return true;
      }
      return false;
    };

    let lastSavedAt = 0;
    const recordActivity = (ev?: Event) => {
      if (ev && ev.type === 'mousemove') {
        const me = ev as MouseEvent;
        if (me.movementX === 0 && me.movementY === 0) return;
      }
      const now = Date.now();
      lastActivityRef.current = now;
      if (now - lastSavedAt >= 1000) {
        lastSavedAt = now;
        try {
          localStorage.setItem(LAST_ACTIVITY_KEY, String(now));
        } catch {}
      }
    };

    // Periksa segera saat sesi dipulihkan & setiap 1 detik
    const checkInterval = setInterval(checkAndExpireIfIdle, 1000);
    if (checkAndExpireIfIdle()) {
      return () => clearInterval(checkInterval);
    }

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'hidden') {
        try {
          localStorage.setItem(LAST_ACTIVITY_KEY, String(lastActivityRef.current));
        } catch {}
      } else {
        checkAndExpireIfIdle();
      }
    };

    const handleStorageActivity = (ev: StorageEvent) => {
      if (ev.key === LAST_ACTIVITY_KEY && ev.newValue) {
        const ts = Number(ev.newValue);
        if (ts > lastActivityRef.current) {
          lastActivityRef.current = ts;
        }
      }
    };

    const activityEvents = [
      'mousedown',
      'mousemove',
      'keydown',
      'scroll',
      'touchstart',
      'click',
      'wheel',
      'pointerdown',
      'input',
    ];
    activityEvents.forEach((ev) =>
      window.addEventListener(ev, recordActivity, { passive: true, capture: true })
    );
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('pageshow', handleVisibilityOrFocus);
    window.addEventListener('pagehide', handleVisibilityOrFocus);
    window.addEventListener('storage', handleStorageActivity);

    return () => {
      clearInterval(checkInterval);
      activityEvents.forEach((ev) =>
        window.removeEventListener(ev, recordActivity, { capture: true })
      );
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('pageshow', handleVisibilityOrFocus);
      window.removeEventListener('pagehide', handleVisibilityOrFocus);
      window.removeEventListener('storage', handleStorageActivity);
    };
  }, [activeSession?.id, activeSession?.type, handleLogout]);

  // Requirement 7: Apabila masuk kedalam suatu menu tombol 1x klik Kembali ke menu sebelumnya, 3 klik logout
  useEffect(() => {
    if (!currentMember && !currentAdmin) return;

    let backPressCount = 0;
    let lastBackPressTime = 0;
    let toastTimer: any = null;

    // Push dummy history state so popstate is captured
    window.history.pushState({ page: 'app-main' }, '', window.location.href);

    const handlePopState = (e: PopStateEvent) => {
      e.preventDefault();
      const now = Date.now();

      if (now - lastBackPressTime < 3000) {
        backPressCount += 1;
      } else {
        backPressCount = 1;
      }
      lastBackPressTime = now;

      // Push state again so next back can be captured
      window.history.pushState({ page: 'app-main' }, '', window.location.href);

      clearTimeout(toastTimer);

      if (backPressCount === 1) {
        // 1x klik: Kembali ke menu sebelumnya / tutup modal yang terbuka (tanpa toast note sesuai Req 2)
        window.dispatchEvent(new CustomEvent('app:back_press', { cancelable: true, detail: { count: 1 } }));
      } else if (backPressCount === 2) {
        setBackToastMessage('Klik 1x lagi untuk keluar / logout dari aplikasi');
        toastTimer = setTimeout(() => {
          setBackToastMessage(null);
          backPressCount = 0;
        }, 3000);
      } else if (backPressCount >= 3) {
        // 3x klik: Logout
        setBackToastMessage('Keluar dari akun...');
        backPressCount = 0;
        setTimeout(() => {
          setBackToastMessage(null);
          handleLogout('Anda telah berhasil keluar dari akun (3x klik tombol kembali).');
        }, 300);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      clearTimeout(toastTimer);
    };
  }, [currentMember, currentAdmin]);

  // Online Presence Heartbeat across Web, Mobile, and PC (Req 1 & 19)
  useEffect(() => {
    const sendPresence = async () => {
      if (!getIsInternetConnected()) return;
      try {
        const platform = detectPlatform();
        const activeId = currentMember?.id || currentAdmin?.id || 'guest';
        const activeName = currentMember?.nama || currentAdmin?.nama || 'Pengunjung';
        const role = currentAdmin
          ? (currentAdmin.role === 'super_admin' ? 'super_admin' : 'admin')
          : 'member';

        await fetch('/api/presence', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: activeId,
            userName: activeName,
            role,
            platform,
          }),
        });
      } catch {}
    };

    sendPresence();
    const interval = setInterval(sendPresence, 25000);
    return () => clearInterval(interval);
  }, [currentMember, currentAdmin]);

  // Keep device network & screen awake whenever app is open and visible (Req 1: Selalu terhubung internet saat aplikasi terbuka)
  useEffect(() => {
    let wakeLockSentinel: any = null;

    const keepConnectedAndAwake = async () => {
      if (document.visibilityState === 'visible') {
        checkNow().catch(() => {});
        try {
          const nav = navigator as any;
          if (nav?.wakeLock?.request && !wakeLockSentinel) {
            wakeLockSentinel = await nav.wakeLock.request('screen');
            wakeLockSentinel?.addEventListener?.('release', () => {
              wakeLockSentinel = null;
            });
          }
        } catch {}
      }
    };

    keepConnectedAndAwake();
    document.addEventListener('visibilitychange', keepConnectedAndAwake);
    window.addEventListener('focus', keepConnectedAndAwake);
    window.addEventListener('online', keepConnectedAndAwake);

    return () => {
      document.removeEventListener('visibilitychange', keepConnectedAndAwake);
      window.removeEventListener('focus', keepConnectedAndAwake);
      window.removeEventListener('online', keepConnectedAndAwake);
      try {
        wakeLockSentinel?.release?.();
      } catch {}
    };
  }, [checkNow]);

  // Capture PWA install prompt and notification permission
  useEffect(() => {
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      (window as any).deferredPrompt = e;
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);

    if ('Notification' in window && Notification.permission === 'default') {
      try {
        Notification.requestPermission()
          .then((perm) => {
            if (perm === 'granted' && pushSyncTarget?.id && pushSyncTarget?.type) {
              registerDevicePushAndFCM(pushSyncTarget.id, pushSyncTarget.type).catch(() => {});
            }
          })
          .catch(() => {});
      } catch {}
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    };
  }, [pushSyncTarget?.id, pushSyncTarget?.type]);

  // Enforce Maintenance Lock: Hanya mengunci akun anggota saat mode maintenance aktif (Admin tetap aktif & tidak terkunci)
  const isMaintenanceActive = !!state.maintenanceLock?.isLocked;

  if (isMaintenanceActive && currentMember) {
    return (
      <div className="min-h-screen hws-glass-canvas text-[#07261e] flex items-center justify-center p-4 relative overflow-hidden">
        <div className="fixed inset-0 hws-navy-pattern-overlay pointer-events-none" />
        <div className="relative z-10 w-full max-w-lg hws-glass-card border-2 border-rose-300 rounded-3xl p-6 sm:p-8 shadow-2xl text-center space-y-5 animate-in fade-in">
          <div className="w-16 h-16 rounded-3xl bg-rose-50 text-rose-600 border border-rose-200 flex items-center justify-center mx-auto shadow-lg">
            <svg className="w-8 h-8 text-rose-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
            </svg>
          </div>

          <div className="space-y-1.5">
            <span className="px-3 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-black uppercase tracking-wider">
              Mode Lock Maintenance Aktif
            </span>
            <h2 className="text-xl sm:text-2xl font-black text-[#07261e]">
              Sistem Dalam Pemeliharaan
            </h2>
            <p className="text-xs text-slate-600 max-w-md mx-auto">
              Akses aplikasi anggota dibekukan sementara oleh pengurus koperasi untuk pemeliharaan dan rekonsiliasi data. Admin tetap aktif mengelola sistem.
            </p>
          </div>

          {state.maintenanceLock?.note && (
            <div className="p-4 hws-glass-subcard rounded-2xl border border-rose-200 text-left space-y-1 text-xs">
              <div className="font-extrabold text-amber-700 text-[11px] uppercase tracking-wider flex items-center gap-1.5">
                <span>⚠️ Keterangan Resmi Pengurus:</span>
              </div>
              <p className="text-[#07261e] leading-relaxed italic">
                "{state.maintenanceLock.note}"
              </p>
              <div className="text-[10px] text-slate-500 pt-1 border-t border-slate-200">
                Dikunci: {state.maintenanceLock.lockedAt ? new Date(state.maintenanceLock.lockedAt).toLocaleString('id-ID') : '-'}
              </div>
            </div>
          )}

          <div className="pt-2">
            <button
              type="button"
              onClick={() => handleLogout('Keluar dari mode maintenance.')}
              className="w-full py-3 hws-navy-pattern-header hover:brightness-110 text-white font-bold rounded-xl text-xs transition-all cursor-pointer shadow-md"
            >
              Kembali ke Layar Login
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      {currentMember ? (
        <MemberDashboard
          state={state}
          updateState={updateState}
          member={currentMember}
          onLogout={handleLogout}
        />
      ) : currentAdmin ? (
        <AdminDashboard
          state={state}
          updateState={updateState}
          admin={currentAdmin}
          onLogout={handleLogout}
        />
      ) : (
        <LoginView
          state={state}
          updateState={updateState}
          onLoginMember={handleLoginMember}
          onLoginAdmin={handleLoginAdmin}
        />
      )}

      {/* Floating Back Button Double-Click Toast (Req 11) */}
      {backToastMessage && (
        <div className="fixed bottom-6 inset-x-0 mx-auto w-fit z-50 px-4 py-2 bg-white/95 text-[#07261e] border border-amber-300 rounded-2xl shadow-2xl text-xs font-bold flex items-center gap-2 backdrop-blur-xl animate-fade-in">
          <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping" />
          <span>{backToastMessage}</span>
        </div>
      )}

      {/* Non-blocking Logout Notice Banner */}
      {typeof logoutNotice === 'string' && logoutNotice.trim() !== '' && (
        <div className="fixed top-4 inset-x-0 mx-auto w-fit max-w-[92vw] z-[9990] px-4 py-3 bg-white/95 text-[#07261e] border border-amber-300 rounded-2xl shadow-2xl text-xs font-semibold flex items-center gap-3 backdrop-blur-xl">
          <span className="w-2.5 h-2.5 rounded-full bg-amber-500 shrink-0" />
          <span>{logoutNotice}</span>
          <button
            type="button"
            onClick={() => setLogoutNotice(null)}
            className="px-2.5 py-1 rounded-lg hws-navy-pattern-header text-white font-bold text-[11px] cursor-pointer shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      <NotificationOverlay
        activeSession={activeSession}
        fallbackIdentity={storedPushIdentity}
        onActiveCountChange={setOverlayAlertCount}
      />

    </>
  );
}
