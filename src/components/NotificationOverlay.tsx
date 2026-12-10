import React, { useEffect, useRef, useState } from 'react';
import { Bell, CheckCircle2, Mail, MessageSquare, Wallet, X, Sparkles } from 'lucide-react';
import {
  registerDevicePushAndFCM,
  getStoredPushIdentity,
  isIosDevice,
  isStandalonePwaMode,
  StoredPushIdentity,
} from '../lib/firebase-init';
import { isNotificationAllowedForMember } from '../lib/notificationPrefs';

export interface OverlayNotificationItem {
  id: string;
  recipientId?: string;
  title: string;
  body: string;
  type: 'setoran_baru' | 'setoran_verified' | 'mutasi_baru' | 'surat_baru' | 'chat' | 'info' | string;
  timestamp: string;
  url?: string;
  data?: Record<string, any>;
}

interface NotificationOverlayProps {
  activeSession: { type: 'member' | 'admin'; id: string } | null;
  fallbackIdentity?: StoredPushIdentity | null;
  onNavigate?: (target: { type: string; url?: string; data?: Record<string, any> }) => void;
  onActiveCountChange?: (count: number) => void;
}

export const NotificationOverlay: React.FC<NotificationOverlayProps> = ({
  activeSession,
  fallbackIdentity,
  onNavigate,
  onActiveCountChange,
}) => {
  const [alerts, setAlerts] = useState<OverlayNotificationItem[]>([]);
  const [permissionState, setPermissionState] = useState<NotificationPermission | 'unsupported'>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });
  const [dismissedPrompt, setDismissedPrompt] = useState(false);
  const recentKeysRef = useRef<Map<string, number>>(new Map());

  const effectiveIdentity = activeSession || fallbackIdentity || getStoredPushIdentity();
  const needsIosHomeScreen = isIosDevice() && !isStandalonePwaMode();

  useEffect(() => {
    onActiveCountChange?.(alerts.length);
  }, [alerts.length, onActiveCountChange]);

  useEffect(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    const syncPerm = () => setPermissionState(Notification.permission);
    syncPerm();
    window.addEventListener('focus', syncPerm);
    document.addEventListener('visibilitychange', syncPerm);
    return () => {
      window.removeEventListener('focus', syncPerm);
      document.removeEventListener('visibilitychange', syncPerm);
    };
  }, []);

  useEffect(() => {
    if (!effectiveIdentity) {
      setAlerts([]);
    }
  }, [effectiveIdentity?.id, effectiveIdentity?.type]);

  useEffect(() => {
    const handleRealtimeNotif = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      const targetId = effectiveIdentity;
      if (!detail || !targetId) return;

      const recipientId = String(detail.recipientId || '');
      if (targetId.type === 'admin') {
        const isForAdmin = recipientId === 'admin' || recipientId === targetId.id;
        if (!isForAdmin) return;
      } else if (targetId.type === 'member') {
        const isForMember = recipientId === targetId.id || recipientId === 'all';
        if (!isForMember) return;
        if (!isNotificationAllowedForMember(detail.type, targetId.id)) return;
      }

      const title = String(detail.title || 'Pemberitahuan Koperasi HWS');
      const body = String(detail.body || detail.message || '');
      const type = String(detail.type || 'info');
      const dedupKey = `${targetId.id}:${type}:${title}:${body}`;
      const now = Date.now();
      for (const [k, ts] of recentKeysRef.current.entries()) {
        if (now - ts > 4500) recentKeysRef.current.delete(k);
      }
      const prevTs = recentKeysRef.current.get(dedupKey);
      if (prevTs && now - prevTs < 3800) return;
      recentKeysRef.current.set(dedupKey, now);

      const item: OverlayNotificationItem = {
        id: detail.id || `ov-${now}-${Math.random().toString(36).slice(2, 6)}`,
        recipientId,
        title,
        body,
        type,
        url: detail.url,
        data: detail.data || {},
        timestamp: new Date().toLocaleTimeString('id-ID', {
          timeZone: 'Asia/Jakarta',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }),
      };

      setAlerts((prev) => [item, ...prev.slice(0, 3)]);
    };

    window.addEventListener('hws:realtime_notification', handleRealtimeNotif);
    return () => window.removeEventListener('hws:realtime_notification', handleRealtimeNotif);
  }, [effectiveIdentity?.id, effectiveIdentity?.type]);

  // Auto-dismiss alert terlama setiap 8 detik saat aplikasi aktif digunakan
  useEffect(() => {
    if (alerts.length === 0) return;
    const timer = setTimeout(() => {
      setAlerts((prev) => prev.slice(0, -1));
    }, 8000);
    return () => clearTimeout(timer);
  }, [alerts]);

  const handleEnableDeviceNotifications = async () => {
    if (!effectiveIdentity) return;
    try {
      await registerDevicePushAndFCM(effectiveIdentity.id, effectiveIdentity.type, {
        promptPermission: true,
      });
      if ('Notification' in window) {
        setPermissionState(Notification.permission);
      }
    } catch {}
    setDismissedPrompt(true);
  };

  const renderIcon = (type: string) => {
    if (type === 'setoran_baru' || type === 'setoran_verified' || type === 'deposit') {
      return <Wallet className="w-4 h-4 text-emerald-300" />;
    }
    if (type === 'chat') {
      return <MessageSquare className="w-4 h-4 text-sky-300" />;
    }
    if (type === 'surat_baru') {
      return <Mail className="w-4 h-4 text-indigo-300" />;
    }
    if (type === 'mutasi_baru') {
      return <CheckCircle2 className="w-4 h-4 text-amber-300" />;
    }
    return <Bell className="w-4 h-4 text-amber-300" />;
  };

  const getAccentBorder = (type: string) => {
    if (type === 'setoran_baru' || type === 'setoran_verified' || type === 'deposit') {
      return 'border-emerald-300 shadow-emerald-950/15';
    }
    if (type === 'chat') {
      return 'border-sky-300 shadow-sky-950/15';
    }
    if (type === 'surat_baru') {
      return 'border-indigo-300 shadow-indigo-950/15';
    }
    return 'border-amber-300 shadow-amber-950/15';
  };

  const showEnableBanner =
    !!effectiveIdentity &&
    (permissionState === 'default' || (needsIosHomeScreen && permissionState === 'unsupported')) &&
    !dismissedPrompt;

  if (!showEnableBanner && alerts.length === 0) {
    return null;
  }

  return (
    <div
      aria-live="polite"
      className="fixed top-3 inset-x-0 z-[160] flex flex-col items-center gap-2 px-3 pointer-events-none"
    >
      {showEnableBanner && (
        <div className="pointer-events-auto w-full max-w-md bg-white/95 border border-amber-300 rounded-2xl px-3.5 py-2.5 shadow-2xl backdrop-blur-xl text-[#07261e] flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl hws-navy-pattern-header text-amber-300 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-[#07261e] truncate">
                {needsIosHomeScreen
                  ? 'Pasang ke Layar Utama (iOS Push & Badge)'
                  : 'Aktifkan Notifikasi Device & Ikon'}
              </div>
              <div className="text-[10px] text-slate-600 leading-tight">
                {needsIosHomeScreen
                  ? 'Tekan ikon Bagikan (Share) → "Add to Home Screen" di Safari iPhone/iPad agar push & badge angka aktif walau logout/tertutup.'
                  : 'Agar notifikasi setoran, approval, chat & surat muncul di Android/iOS walau logout atau tertutup.'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {!needsIosHomeScreen && (
              <button
                type="button"
                onClick={handleEnableDeviceNotifications}
                className="px-2.5 py-1.5 rounded-xl hws-navy-pattern-header hover:brightness-110 text-white font-black text-[11px] transition-all cursor-pointer"
              >
                Aktifkan
              </button>
            )}
            <button
              type="button"
              onClick={() => setDismissedPrompt(true)}
              className="p-1 rounded-lg text-slate-500 hover:text-[#07261e] cursor-pointer"
              aria-label="Tutup ajakan notifikasi"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {alerts.map((alert) => (
        <div
          key={alert.id}
          onClick={() => {
            onNavigate?.({ type: alert.type, url: alert.url, data: alert.data });
            window.dispatchEvent(
              new CustomEvent('hws:navigate_from_notification', {
                detail: { type: alert.type, url: alert.url, data: alert.data },
              })
            );
            setAlerts((prev) => prev.filter((a) => a.id !== alert.id));
          }}
          className={`pointer-events-auto w-full max-w-md bg-white/95 border ${getAccentBorder(
            alert.type
          )} rounded-2xl p-3.5 shadow-2xl backdrop-blur-xl text-[#07261e] flex items-start gap-3 cursor-pointer hover:bg-white transition-all animate-in slide-in-from-top-3 duration-200`}
        >
          <div className="w-9 h-9 rounded-xl hws-navy-pattern-header flex items-center justify-center shrink-0">
            {renderIcon(alert.type)}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-[#07261e] truncate">{alert.title}</span>
              <span className="text-[10px] font-mono text-slate-500 shrink-0">{alert.timestamp} WIB</span>
            </div>
            {alert.body && (
              <p className="text-[11px] text-slate-700 mt-0.5 line-clamp-2 leading-snug">{alert.body}</p>
            )}
            <span className="inline-block text-[10px] font-bold text-[#0a3b2e] mt-1">
              Ketuk untuk membuka ›
            </span>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setAlerts((prev) => prev.filter((a) => a.id !== alert.id));
            }}
            className="p-1 rounded-lg text-slate-500 hover:text-[#07261e] shrink-0 cursor-pointer"
            aria-label="Tutup notifikasi"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
};
