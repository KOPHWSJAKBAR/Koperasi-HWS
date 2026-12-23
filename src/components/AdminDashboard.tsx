import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import {
  AppState,
  AdminUser,
} from '../types';
import {
  formatRupiah,
  playNotificationSound,
  requestNotificationPermission,
  triggerBrowserNotification,
  dismissBrowserNotification,
  getHasHydratedRemoteState,
  fetchStateFromServer,
  getUnifiedSedekahList,
  canApproveByRole,
  getRequiredApproverLabel,
  deduplicateSetoranListPostCutoffClient,
} from '../lib/storage';
import { LogoHws } from '../lib/logo';
import {
  getAnggotaTetapKasTotals,
  isAdminCanManageAnggotaTetap,
} from '../lib/anggotaTetap';
import { MemberVerificationView } from './MemberVerificationView';
import { MemberListView } from './MemberListView';
import { BukuKasView } from './BukuKasView';
import { PenyesuaianSaldoView } from './PenyesuaianSaldoView';
import { ErrorBoundary } from './ErrorBoundary';
import { ZakatQurbanView } from './ZakatQurbanView';
import { SuratMenyuratView } from './SuratMenyuratView';
import { ChatOnlineView } from './ChatOnlineView';
import { SettingModal } from './SettingModal';
import { InstallAppModal } from './InstallAppModal';
import { MenuBerbagiModal } from './MenuBerbagiModal';
import { HapusTransaksiAnggotaModal } from './HapusTransaksiAnggotaModal';
import { TabunganUmumView } from './TabunganUmumView';
import { downloadExcelCsv, printDocumentHtml } from '../lib/exportPdf';
import { initFCM, cleanupFCM } from '../lib/fcm';
import { sendTestDevicePush } from '../lib/firebase-init';
import { syncDeviceAppBadge } from '../lib/appBadge';
import {
  BookOpen,
  Users,
  CheckCircle2,
  HeartHandshake,
  Heart,
  FileSpreadsheet,
  Send,
  Mail,
  MessageSquare,
  Settings,
  LogOut,
  DollarSign,
  ChevronLeft,
  FileDown,
  Printer,
  PlusCircle,
  TrendingUp,
  Building,
  Shield,
  Layers,
  Bell,
  Volume2,
  VolumeX,
  X,
  Sparkles,
  Activity,
  SlidersHorizontal,
  Lock,
  Fingerprint,
  Trash2,
  CheckCheck,
  Wallet,
  ChevronRight,
  Award,
} from 'lucide-react';

interface AdminToast {
  id: string;
  type: 'deposit' | 'chat' | 'test';
  title: string;
  message: string;
  timestamp: string;
  targetId?: string;
}

interface AdminDashboardProps {
  state: AppState;
  updateState: (updater: (prev: AppState) => AppState) => Promise<void>;
  admin: AdminUser;
  onLogout: (reason?: string) => void;
}

const FIT_TEXT_STEPS = [
  'text-lg',
  'text-base',
  'text-[15px]',
  'text-sm',
  'text-[13px]',
  'text-xs',
  'text-[11px]',
  'text-[10.5px]',
  'text-[10px]',
  'text-[9.5px]',
  'text-[9px]',
  'text-[8.5px]',
  'text-[8px]',
] as const;

const getInitialFitStep = (text: string, minStepIndex: number): number => {
  const len = text.length;
  let step = minStepIndex;
  if (len <= 10) step = minStepIndex;
  else if (len <= 12) step = Math.max(minStepIndex, 3);
  else if (len <= 14) step = Math.max(minStepIndex, 5);
  else if (len <= 16) step = Math.max(minStepIndex, 6);
  else if (len <= 18) step = Math.max(minStepIndex, 8);
  else step = Math.max(minStepIndex, 10);
  return Math.min(step, FIT_TEXT_STEPS.length - 1);
};

const AutoFitAmount: React.FC<{
  text: string;
  className?: string;
  minStepIndex?: number;
}> = ({ text, className = '', minStepIndex = 1 }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [stepIndex, setStepIndex] = useState(() => getInitialFitStep(text, minStepIndex));

  useLayoutEffect(() => {
    setStepIndex(getInitialFitStep(text, minStepIndex));
  }, [text, minStepIndex]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.scrollWidth > el.clientWidth + 1 && stepIndex < FIT_TEXT_STEPS.length - 1) {
      setStepIndex((prev) => Math.min(prev + 1, FIT_TEXT_STEPS.length - 1));
    }
  }, [stepIndex, text]);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let lastWidth = el.clientWidth;
    const ro = new ResizeObserver(() => {
      const nextWidth = el.clientWidth;
      if (Math.abs(nextWidth - lastWidth) >= 2) {
        lastWidth = nextWidth;
        setStepIndex(getInitialFitStep(text, minStepIndex));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, minStepIndex]);

  return (
    <div
      ref={ref}
      title={text}
      className={`${FIT_TEXT_STEPS[stepIndex]} font-black font-mono tabular-nums tracking-tight whitespace-nowrap overflow-hidden w-full leading-tight ${className}`}
    >
      {text}
    </div>
  );
};

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  state,
  updateState,
  admin,
  onLogout,
}) => {
  // Sync admin with latest state
  const currentAdmin = state.admins.find((a) => a.id === admin.id) || admin;

  const [activeTab, setActiveTab] = useState<
    'dashboard' | 'verifikasi' | 'anggota' | 'kas' | 'penyesuaian_saldo' | 'zakat' | 'surat' | 'chat' | 'tabungan_umum'
  >(() => {
    if (typeof window === 'undefined') return 'dashboard';
    const tabParam = new URLSearchParams(window.location.search).get('tab');
    const validTabs = new Set([
      'dashboard',
      'verifikasi',
      'anggota',
      'kas',
      'penyesuaian_saldo',
      'zakat',
      'surat',
      'chat',
      'tabungan_umum',
    ]);
    return tabParam && validTabs.has(tabParam) ? (tabParam as any) : 'dashboard';
  });

  const [showSettings, setShowSettings] = useState(false);
  const [initialKasTab, setInitialKasTab] = useState<'koperasi' | 'anggota' | 'anggota_tetap' | 'neraca' | undefined>(undefined);
  const openBukuKas = (tab?: 'koperasi' | 'anggota' | 'anggota_tetap' | 'neraca') => {
    setInitialKasTab(tab);
    setActiveTab('kas');
  };
  const [settingSubModal, setSettingSubModal] = useState<any>(null);
  const [showInstallModal, setShowInstallModal] = useState(false);
  const [showBerbagiModal, setShowBerbagiModal] = useState(false);
  const [berbagiInitialTab, setBerbagiInitialTab] = useState<'laporan' | 'salurkan' | 'konfirmasi'>('laporan');
  const [showHapusTxModal, setShowHapusTxModal] = useState(false);

  // Orcas Policy Engine confirmation modal state for Mobile & PC
  const [orcasConfirmation, setOrcasConfirmation] = useState<{
    isOpen: boolean;
    title: string;
    actionName: string;
    details: string;
    onApprove?: () => void;
    onReject?: () => void;
  } | null>(null);

  // Notification state
  const [toasts, setToasts] = useState<AdminToast[]>([]);
  const [showNotifCenter, setShowNotifCenter] = useState(false);
  const [isBellShaking, setIsBellShaking] = useState(false);
  const [bellShakeKey, setBellShakeKey] = useState(0);
  const bellShakeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasSeededBellRef = useRef(false);
  const prevTotalNotifRef = useRef(0);
  const prevPendingAtIdsRef = useRef<Set<string>>(new Set());
  const hasSyncedInitialAtRef = useRef(false);

  const triggerAdminBellShake = React.useCallback(() => {
    setBellShakeKey((k) => k + 1);
    setIsBellShaking(true);
    if (bellShakeTimerRef.current) {
      clearTimeout(bellShakeTimerRef.current);
    }
    bellShakeTimerRef.current = setTimeout(() => {
      setIsBellShaking(false);
    }, 1900);
  }, []);

  useEffect(() => {
    return () => {
      if (bellShakeTimerRef.current) clearTimeout(bellShakeTimerRef.current);
    };
  }, []);

  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('koperasi_admin_sound') !== 'false';
    } catch {
      return true;
    }
  });

  const [wibTime, setWibTime] = useState<string>(() => {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date());
  });

  useEffect(() => {
    const timer = setInterval(() => {
      setWibTime(
        new Intl.DateTimeFormat('id-ID', {
          timeZone: 'Asia/Jakarta',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        }).format(new Date())
      );
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Hitung daftar setoran yang benar-benar masih menunggu verifikasi (belum diproses admin manapun & bebas duplikat >= 24/11/2026)
  const pendingDeposits = React.useMemo(() => {
    const deletedSet = new Set(state.deletedSetoranIds || []);
    const sedekahStatusById = new Map((state.sedekahList || []).map((sdk) => [sdk.id, sdk.status]));
    const txRefsSet = new Set<string>();
    (state.memberTransactions || []).forEach((tx) => {
      if (!tx) return;
      if (tx.referensiId) txRefsSet.add(tx.referensiId);
      const m = String(tx.id || '').match(/^tx-(?:dep|sdk)-(.+)$/);
      if (m) txRefsSet.add(m[1]);
    });
    const dedupedList = deduplicateSetoranListPostCutoffClient(
      state.setoranList || [],
      state.members || [],
      new Set(state.deletedMemberIds || [])
    ).list;
    return dedupedList.filter((s) => {
      if (!s || !s.id || deletedSet.has(s.id)) return false;
      if (s.status !== 'pending' || s.verifiedBy || s.verifiedAt) return false;
      if (txRefsSet.has(s.id)) return false;
      if (s.jenis === 'sedekah') {
        const sdkSt = sedekahStatusById.get(s.id);
        if (sdkSt === 'approved' || sdkSt === 'rejected') return false;
      }
      return true;
    });
  }, [state.setoranList, state.sedekahList, state.memberTransactions, state.deletedSetoranIds, state.members, state.deletedMemberIds]);

  const prevPendingIdsRef = useRef<Set<string>>(
    new Set(pendingDeposits.map((s) => s.id))
  );
  const notifiedDepositIdsRef = useRef<Set<string>>(new Set());
  const processedDepositIdsRef = useRef<Set<string>>(
    new Set(
      (state.setoranList || [])
        .filter((s) => s.status === 'disetujui' || s.status === 'ditolak' || Boolean(s.verifiedBy || s.verifiedAt))
        .map((s) => s.id)
    )
  );
  const hasSyncedInitialRef = useRef<boolean>(false);
  const prevChatIdsRef = useRef<Set<string>>(
    new Set(state.chatMessages.map((m) => m.id))
  );
  const hasSyncedInitialChatRef = useRef<boolean>(false);

  const unreadSuratAdminCount = state.suratList.filter((s) => {
    const readList = s.readByAdminIds || [];
    return !readList.includes(currentAdmin.id);
  }).length;

  // Requirement 7: 1x klik kembali ke menu sebelumnya, 3x klik logout
  const backClicksRef = useRef<number>(0);
  const lastBackClickTimeRef = useRef<number>(0);

  const handleSubmenuBack = () => {
    const now = Date.now();
    if (now - lastBackClickTimeRef.current < 3000) {
      backClicksRef.current += 1;
    } else {
      backClicksRef.current = 1;
    }
    lastBackClickTimeRef.current = now;

    if (backClicksRef.current >= 3) {
      backClicksRef.current = 0;
      onLogout('Anda telah berhasil keluar dari akun admin (3x klik tombol kembali).');
    } else if (backClicksRef.current === 2) {
      setToasts((prev) => [
        {
          id: `toast-${Date.now()}`,
          type: 'test',
          title: 'Konfirmasi Logout',
          message: 'Klik 1x lagi untuk keluar / logout dari akun admin.',
          timestamp: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
        },
        ...prev,
      ]);
    } else {
      // 1x click: Kembali ke menu sebelumnya (dashboard) tanpa menampilkan note (Req 2)
      setActiveTab('dashboard');
    }
  };

  useEffect(() => {
    const onAppBack = (e: Event) => {
      if (e.defaultPrevented) return;
      if (showSettings) {
        setShowSettings(false);
      } else if (showBerbagiModal) {
        setShowBerbagiModal(false);
      } else if (activeTab !== 'dashboard') {
        setActiveTab('dashboard');
      }
    };
    window.addEventListener('app:back_press', onAppBack);
    return () => window.removeEventListener('app:back_press', onAppBack);
  }, [showSettings, showBerbagiModal, activeTab]);

  // Request browser notification permission once on admin dashboard mount & register FCM
  useEffect(() => {
    requestNotificationPermission().catch(() => {});
    if (currentAdmin?.id) {
      initFCM(currentAdmin.id, 'admin').catch(() => {});
    }
    if (!getHasHydratedRemoteState()) {
      fetchStateFromServer(true).catch(() => {});
    }
    return () => {
      cleanupFCM();
    };
  }, [currentAdmin?.id]);

  // Listen immediate SSE / local verification events to prune open deposit toasts & browser notifications
  useEffect(() => {
    const dismissByDepositId = (depositId?: string) => {
      if (!depositId) return;
      processedDepositIdsRef.current.add(depositId);
      dismissBrowserNotification(`hws-setoran-${depositId}`);
      setToasts((prev) => prev.filter((t) => !(t.type === 'deposit' && t.targetId === depositId)));
    };
    const onSetoranUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      const dep = detail?.deposit;
      if (dep?.id && (dep.status === 'disetujui' || dep.status === 'ditolak')) {
        dismissByDepositId(dep.id);
      }
    };
    const onSetoranProcessed = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      dismissByDepositId(detail?.depositId);
    };
    const onNavigateFromNotif = (e: Event) => {
      const detail = (e as CustomEvent)?.detail || {};
      const type = String(detail.type || '');
      const url = String(detail.url || '');
      if (type.includes('anggota_tetap') || url.includes('anggota_tetap')) {
        setSettingSubModal('anggota_tetap');
        setShowSettings(true);
      } else if (type === 'setoran_baru' || type === 'deposit' || url.includes('tab=verifikasi')) {
        setActiveTab('verifikasi');
      } else if (type === 'chat' || url.includes('tab=chat')) {
        setActiveTab('chat');
      } else if (type === 'surat_baru' || url.includes('tab=surat')) {
        setActiveTab('surat');
      }
    };
    const onRealtimeAdminNotif = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (!detail) return;
      const recipientId = String(detail.recipientId || '');
      if (recipientId === 'admin' || recipientId === currentAdmin?.id) {
        triggerAdminBellShake();
      }
    };
    window.addEventListener('hws:setoran_updated', onSetoranUpdated);
    window.addEventListener('hws:setoran_processed', onSetoranProcessed);
    window.addEventListener('hws:navigate_from_notification', onNavigateFromNotif);
    window.addEventListener('hws:realtime_notification', onRealtimeAdminNotif);
    return () => {
      window.removeEventListener('hws:setoran_updated', onSetoranUpdated);
      window.removeEventListener('hws:setoran_processed', onSetoranProcessed);
      window.removeEventListener('hws:navigate_from_notification', onNavigateFromNotif);
      window.removeEventListener('hws:realtime_notification', onRealtimeAdminNotif);
    };
  }, [currentAdmin?.id, triggerAdminBellShake]);

  // Save sound setting
  const toggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    try {
      localStorage.setItem('koperasi_admin_sound', String(next));
    } catch {}
  };

  // Test notification helper
  const handleTestNotification = () => {
    playNotificationSound('deposit');
    setTimeout(() => playNotificationSound('chat'), 500);
    syncDeviceAppBadge(Math.max(1, totalNotifCount));
    setTimeout(() => {
      syncDeviceAppBadge(totalNotifCount);
    }, 6000);
    triggerBrowserNotification(
      '🔔 Tes Notifikasi Koperasi HWS',
      'Sistem notifikasi suara, badge ikon aplikasi, dan push notifikasi admin aktif dengan normal!'
    );
    window.dispatchEvent(
      new CustomEvent('hws:realtime_notification', {
        detail: {
          id: `toast-test-${Date.now()}`,
          recipientId: 'admin',
          type: 'info',
          title: 'Tes Notifikasi Berhasil!',
          body: 'Perangkat admin kini siap menerima notifikasi dan badge ikon aplikasi secara realtime.',
          url: '/?tab=verifikasi',
        },
      })
    );
  };

  // Detection effect for incoming deposits and chats (with remote hydration guard & auto-dismissal)
  useEffect(() => {
    // Catat semua setoran yang sudah terminal agar tidak pernah memicu notifikasi ulang
    const currentPendingIds = new Set(pendingDeposits.map((s) => s.id));
    (state.setoranList || []).forEach((s) => {
      if (s && s.id && (s.status === 'disetujui' || s.status === 'ditolak' || s.verifiedBy || s.verifiedAt)) {
        processedDepositIdsRef.current.add(s.id);
        dismissBrowserNotification(`hws-setoran-${s.id}`);
      }
    });

    // Otomatis tutup toast setoran masuk jika setoran tsb sudah diverifikasi oleh admin lain
    setToasts((prev) => {
      const filtered = prev.filter((t) => !(t.type === 'deposit' && t.targetId && !currentPendingIds.has(t.targetId)));
      return filtered.length === prev.length ? prev : filtered;
    });

    const isHydrated = getHasHydratedRemoteState();

    // Tunggu hidrasi server/Firestore selesai sebelum membunyikan notifikasi agar cache lama tidak memicu alert palsu
    if (!isHydrated) {
      prevPendingIdsRef.current = currentPendingIds;
      prevChatIdsRef.current = new Set(state.chatMessages.map((m) => m.id));
      return;
    }

    // Seed awal setelah hidrasi remote pertama selesai: jangan bunyikan notif untuk data yang sudah ada di server
    if (!hasSyncedInitialRef.current) {
      hasSyncedInitialRef.current = true;
      prevPendingIdsRef.current = currentPendingIds;
      currentPendingIds.forEach((id) => notifiedDepositIdsRef.current.add(id));
    } else {
      // 1. Check truly new pending deposits arriving after initial sync
      const newPendingDeposits = pendingDeposits.filter(
        (s) =>
          !prevPendingIdsRef.current.has(s.id) &&
          !notifiedDepositIdsRef.current.has(s.id) &&
          !processedDepositIdsRef.current.has(s.id)
      );

      if (newPendingDeposits.length > 0) {
        if (soundEnabled) {
          playNotificationSound('deposit');
        }

        newPendingDeposits.forEach((dep) => {
          notifiedDepositIdsRef.current.add(dep.id);
          const depTitle = '🔔 Setoran Masuk Baru - Koperasi HWS';
          const depBody = `${dep.memberNama} mengajukan setoran ${dep.jenis} sebesar Rp ${dep.nominal.toLocaleString('id-ID')} (${dep.metode})`;
          triggerBrowserNotification(
            depTitle,
            depBody,
            () => setActiveTab('verifikasi'),
            `hws-setoran-${dep.id}`
          );
          window.dispatchEvent(
            new CustomEvent('hws:realtime_notification', {
              detail: {
                id: `notif-dep-${dep.id}`,
                recipientId: 'admin',
                type: 'setoran_baru',
                title: depTitle,
                body: depBody,
                url: '/?tab=verifikasi',
                data: { depositId: dep.id },
              },
            })
          );
        });
      }
      prevPendingIdsRef.current = currentPendingIds;
    }

    if (!hasSyncedInitialChatRef.current) {
      hasSyncedInitialChatRef.current = true;
      prevChatIdsRef.current = new Set(state.chatMessages.map((m) => m.id));
      return;
    }

    // 2. Check new incoming chat messages from members
    const newChatMessages = state.chatMessages.filter(
      (m) =>
        !prevChatIdsRef.current.has(m.id) &&
        m.senderType === 'member' &&
        !m.isReadByAdmin
    );

    if (newChatMessages.length > 0) {
      if (soundEnabled) {
        playNotificationSound('chat');
      }

      newChatMessages.forEach((msg) => {
        const chatTitle = `💬 Chat dari ${msg.senderNama}`;
        triggerBrowserNotification(
          chatTitle,
          msg.pesan,
          () => setActiveTab('chat'),
          `hws-chat-${msg.id}`
        );
        window.dispatchEvent(
          new CustomEvent('hws:realtime_notification', {
            detail: {
              id: `notif-chat-${msg.id}`,
              recipientId: 'admin',
              type: 'chat',
              title: chatTitle,
              body: msg.pesan || 'Mengirim pesan atau lampiran baru',
              url: '/?tab=chat',
              data: { memberId: msg.memberId, messageId: msg.id },
            },
          })
        );
      });
    }
    prevChatIdsRef.current = new Set(state.chatMessages.map((m) => m.id));
  }, [pendingDeposits, state.setoranList, state.chatMessages, soundEnabled]);

  // Auto-dismiss toasts after 9s
  useEffect(() => {
    if (toasts.length === 0) return;
    const timer = setTimeout(() => {
      setToasts((prev) => prev.slice(0, -1));
    }, 9000);
    return () => clearTimeout(timer);
  }, [toasts]);

  // Role permissions (Req I)
  const isSuperAdmin = currentAdmin.role === 'super_admin';
  const isApproval = currentAdmin.role === 'admin_approval' || currentAdmin.role === 'admin_kelola' || currentAdmin.role === 'admin_pembukuan';
  const isKelola = isApproval;
  const isWriter = currentAdmin.role === 'admin_write';
  const isLaporan = currentAdmin.role === 'admin_laporan';

  // Filter out deleted kas entries
  const deletedKasSet = new Set(state.deletedKasIds || []);
  const activeKasList = (state.kasList || []).filter(
    (k) => !deletedKasSet.has(k.id) && (k as any).status !== 'deleted'
  );

  // Perhitungan buku kas terpisah (tanpa double-counting) menggunakan helper terpusat
  const tetapKasTotals = getAnggotaTetapKasTotals(state.members, activeKasList, state.deletedKasIds);
  const totalPokok = tetapKasTotals.totalPokokSemua;
  const totalUmum = tetapKasTotals.totalUmum;
  const totalZakat = tetapKasTotals.totalZakat;
  const totalQurban = tetapKasTotals.totalQurban;
  const totalDanaZakatQurban = tetapKasTotals.totalDanaZakatQurban;

  // 1. Saldo Buku Kas Anggota = Simpanan Wajib Reguler + Tabungan Umum + Zakat Fitrah + Qurban
  const totalSaldoAnggota = tetapKasTotals.saldoKasAnggota;
  const saldoKasAnggota = tetapKasTotals.saldoKasAnggota;

  // 2. Saldo Buku Kas Anggota Tetap = Simpanan Wajib Upgrade + Tabungan Pokok + Transaksi Manual/Transfer
  const saldoKasAnggotaTetap = tetapKasTotals.saldoKasAnggotaTetap;
  const jumlahAnggotaTetap = tetapKasTotals.jumlahAnggotaTetap;

  // 3. Saldo Buku Kas Koperasi = total dari seluruh transaksi pada buku kas koperasi
  let saldoKasKoperasi = 0;
  activeKasList
    .filter((k) => k.bukuKas === 'koperasi' && k.status === 'approved')
    .forEach((k) => {
      if (k.tipe === 'masuk') saldoKasKoperasi += k.nominal;
      else saldoKasKoperasi -= k.nominal;
    });

  // Perhitungan Saldo Kas Berbagi & Sedekah Koperasi (Req 1D)
  const namaSubuh = state.pengaturanBerbagi?.namaSubuh || 'Sedekah Subuh';
  const namaJumat = state.pengaturanBerbagi?.namaJumat || 'Sedekah Jumat';
  const namaUmum = state.pengaturanBerbagi?.namaUmum || 'Sedekah Umum';
  const allSedekah = getUnifiedSedekahList(state);
  const totalSedekahMasuk = allSedekah.filter((e) => e.tipe === 'penerimaan' && e.status === 'approved').reduce((acc, e) => acc + e.nominal, 0);
  const totalSedekahSalur = allSedekah.filter((e) => e.tipe === 'penyaluran' && e.status === 'approved').reduce((acc, e) => acc + e.nominal, 0);
  const saldoSedekahTersedia = Math.max(0, totalSedekahMasuk - totalSedekahSalur);
  const subuhSaldo = Math.max(0, allSedekah.filter((e) => e.jenis === 'sedekah_subuh' && e.tipe === 'penerimaan' && e.status === 'approved').reduce((s, e) => s + e.nominal, 0)
    - allSedekah.filter((e) => e.jenis === 'sedekah_subuh' && e.tipe === 'penyaluran' && e.status === 'approved').reduce((s, e) => s + e.nominal, 0));
  const jumatSaldo = Math.max(0, allSedekah.filter((e) => e.jenis === 'sedekah_jumat' && e.tipe === 'penerimaan' && e.status === 'approved').reduce((s, e) => s + e.nominal, 0)
    - allSedekah.filter((e) => e.jenis === 'sedekah_jumat' && e.tipe === 'penyaluran' && e.status === 'approved').reduce((s, e) => s + e.nominal, 0));
  const umumSaldo = Math.max(0, allSedekah.filter((e) => e.jenis === 'sedekah_umum' && e.tipe === 'penerimaan' && e.status === 'approved').reduce((s, e) => s + e.nominal, 0)
    - allSedekah.filter((e) => e.jenis === 'sedekah_umum' && e.tipe === 'penyaluran' && e.status === 'approved').reduce((s, e) => s + e.nominal, 0));

  // 4. Saldo Kas Berjalan = Kas Anggota + Kas Anggota Tetap + Kas Koperasi
  const saldoKasBerjalan = totalSaldoAnggota + saldoKasAnggotaTetap + saldoKasKoperasi;

  // Jumlah anggota yang memiliki saldo tabungan umum > 0
  const tabunganUmumMembersCount = state.members.filter((m) => (m.saldoUmum || 0) > 0).length;

  // Pending deposits count (hanya setoran yang benar-benar masih menunggu verifikasi)
  const pendingDepositsCount = pendingDeposits.length;

  // Pending Tabungan Pokok Lock / Unlock requests yang dapat disetujui oleh role saat ini
  const pendingLockPokokCount = state.members.filter(
    (m) => !!m.lockPokokRequest && canApproveByRole(m.lockPokokRequest.requestedByRole, currentAdmin.role)
  ).length;

  // Pending Buku Kas (Anggota & Koperasi) yang dapat disetujui oleh role saat ini
  const pendingKasCount = state.kasList.filter(
    (k) => k.status === 'pending_approval' && canApproveByRole(k.requestedByRole || 'admin_write', currentAdmin.role)
  ).length;

  // Pending Mutasi Anggota (Hapus Mutasi / Koreksi Saldo / Bagi Hasil) yang dapat disetujui oleh role saat ini
  const pendingMutasiCount = (state.pendingMutasiRequests || []).filter(
    (r) => r.status === 'pending' && canApproveByRole(r.requestedByRole, currentAdmin.role)
  ).length;

  // Unread chat messages from members (only count active existing members)
  const unreadChatCount = state.chatMessages.filter(
    (m) => m.senderType === 'member' && !m.isReadByAdmin && state.members.some((mem) => mem.id === m.memberId)
  ).length;

  // Pending Penyaluran Sedekah Approval yang dapat disetujui oleh role saat ini
  const pendingSalurCount = (state.sedekahList || []).filter(
    (e) => e.tipe === 'penyaluran' && e.status === 'pending' && canApproveByRole(e.requestedByRole || 'admin_write', currentAdmin.role)
  ).length;

  // Pending Pendaftaran & Cicilan Pokok Anggota Tetap (khusus Super Admin, Admin Write, & Admin Approval)
  const canManageAnggotaTetap = isAdminCanManageAnggotaTetap(currentAdmin);
  const pendingAnggotaTetapMembers = canManageAnggotaTetap
    ? (state.members || []).filter(
        (m) =>
          m.anggotaTetap?.status === 'pending' &&
          !m.anggotaTetap?.approvedAt &&
          !m.anggotaTetap?.approvedBy &&
          !m.anggotaTetap?.rejectedAt &&
          !m.anggotaTetap?.rejectedBy
      )
    : [];
  const pendingCicilanTetapItems = canManageAnggotaTetap
    ? (state.members || []).flatMap((m) =>
        m.anggotaTetap?.status !== 'pending'
          ? (m.anggotaTetap?.cicilanPokok || [])
              .filter((c) => c.status === 'pending' && !c.verifiedAt && !c.verifiedBy)
              .map((c) => ({ member: m, cicilan: c }))
          : []
      )
    : [];
  const pendingAnggotaTetapCount = pendingAnggotaTetapMembers.length + pendingCicilanTetapItems.length;

  // Deteksi realtime pengajuan Anggota Tetap / cicilan pokok baru agar langsung muncul notifikasi & suara
  useEffect(() => {
    if (!canManageAnggotaTetap) return;
    if (!getHasHydratedRemoteState()) return;
    const currentKeys = new Set<string>([
      ...pendingAnggotaTetapMembers.map((m) => `reg:${m.id}:${m.anggotaTetap?.submittedAt || m.anggotaTetap?.updatedAt || ''}`),
      ...pendingCicilanTetapItems.map(({ member, cicilan }) => `cicil:${member.id}:${cicilan.id}`),
    ]);
    if (!hasSyncedInitialAtRef.current) {
      hasSyncedInitialAtRef.current = true;
      prevPendingAtIdsRef.current = currentKeys;
      return;
    }
    const newlyAddedRegs = pendingAnggotaTetapMembers.filter(
      (m) => !prevPendingAtIdsRef.current.has(`reg:${m.id}:${m.anggotaTetap?.submittedAt || m.anggotaTetap?.updatedAt || ''}`)
    );
    const newlyAddedCicil = pendingCicilanTetapItems.filter(
      ({ member, cicilan }) => !prevPendingAtIdsRef.current.has(`cicil:${member.id}:${cicilan.id}`)
    );
    if (newlyAddedRegs.length > 0 || newlyAddedCicil.length > 0) {
      if (soundEnabled) {
        playNotificationSound('deposit');
      }
      newlyAddedRegs.forEach((m) => {
        const title = '📋 Pengajuan Anggota Tetap Baru';
        const body = `${m.nama} (${m.nomorRekening}) mengajukan pendaftaran Anggota Tetap. Klik untuk memverifikasi.`;
        triggerBrowserNotification(
          title,
          body,
          () => {
            setSettingSubModal('anggota_tetap');
            setShowSettings(true);
          },
          `hws-at-reg-${m.id}`
        );
        window.dispatchEvent(
          new CustomEvent('hws:realtime_notification', {
            detail: {
              id: `notif-at-reg-${m.id}`,
              recipientId: 'admin',
              type: 'anggota_tetap_baru',
              title,
              body,
              url: '/?setting=anggota_tetap',
              data: { memberId: m.id, subModal: 'anggota_tetap' },
            },
          })
        );
      });
      newlyAddedCicil.forEach(({ member, cicilan }) => {
        const title = '💰 Cicilan Pokok Anggota Tetap';
        const body = `${member.nama} mengirim bukti cicilan pokok ${formatRupiah(cicilan.nominal)}. Klik untuk memverifikasi.`;
        triggerBrowserNotification(
          title,
          body,
          () => {
            setSettingSubModal('anggota_tetap');
            setShowSettings(true);
          },
          `hws-at-cicil-${cicilan.id}`
        );
        window.dispatchEvent(
          new CustomEvent('hws:realtime_notification', {
            detail: {
              id: `notif-at-cicil-${cicilan.id}`,
              recipientId: 'admin',
              type: 'anggota_tetap_cicilan',
              title,
              body,
              url: '/?setting=anggota_tetap',
              data: { memberId: member.id, subModal: 'anggota_tetap' },
            },
          })
        );
      });
    }
    prevPendingAtIdsRef.current = currentKeys;
  }, [canManageAnggotaTetap, pendingAnggotaTetapMembers, pendingCicilanTetapItems, soundEnabled]);

  // Buka panel verifikasi Anggota Tetap otomatis jika dibuka dari notifikasi push / link ?setting=anggota_tetap
  useEffect(() => {
    if (!canManageAnggotaTetap || typeof window === 'undefined') return;
    const settingParam = new URLSearchParams(window.location.search).get('setting');
    if (settingParam === 'anggota_tetap') {
      setSettingSubModal('anggota_tetap');
      setShowSettings(true);
    }
  }, [canManageAnggotaTetap]);

  const totalNotifCount =
    pendingDepositsCount +
    pendingAnggotaTetapCount +
    unreadChatCount +
    unreadSuratAdminCount +
    ((isSuperAdmin || isApproval) ? pendingLockPokokCount + pendingKasCount + pendingMutasiCount + pendingSalurCount : 0);

  // Sinkronkan jumlah notifikasi belum terbaca ke badge ikon aplikasi pada device (Android/iOS/Desktop)
  useEffect(() => {
    syncDeviceAppBadge(totalNotifCount);
    if (!getHasHydratedRemoteState()) {
      prevTotalNotifRef.current = totalNotifCount;
      return;
    }
    if (!hasSeededBellRef.current) {
      hasSeededBellRef.current = true;
      prevTotalNotifRef.current = totalNotifCount;
      return;
    }
    if (totalNotifCount > prevTotalNotifRef.current) {
      triggerAdminBellShake();
    }
    prevTotalNotifRef.current = totalNotifCount;
  }, [totalNotifCount, triggerAdminBellShake]);

  // Bersihkan notifikasi & tandai pesan/surat sudah terbaca permanen
  const handleClearAllNotifications = async () => {
    try {
      fetch('/api/chat/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ markAll: true, readBy: 'admin' }),
      }).catch(() => {});
      fetch('/api/surat/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          markAll: true,
          readerId: currentAdmin.id,
          readerType: 'admin',
        }),
      }).catch(() => {});
    } catch {}

    const remainingPending =
      pendingDepositsCount +
      pendingAnggotaTetapCount +
      ((isSuperAdmin || isApproval) ? pendingLockPokokCount + pendingKasCount + pendingMutasiCount + pendingSalurCount : 0);
    syncDeviceAppBadge(remainingPending);

    await updateState((prev) => ({
      ...prev,
      chatMessages: prev.chatMessages.map((m) => ({ ...m, isReadByAdmin: true })),
      suratList: prev.suratList.map((s) => ({
        ...s,
        readByAdminIds: Array.from(new Set([...(s.readByAdminIds || []), currentAdmin.id])),
      })),
    }));

    setToasts([]);
  };

  // Print summary report
  const handlePrintSummary = () => {
    const html = `
      <div style="padding: 20px;">
        <div style="display: flex; justify-content: space-between; border-bottom: 2px solid #000; padding-bottom: 8px;">
          <div>
            <h2 style="font-size: 16px; font-weight: 900; margin: 0;">KOPERASI HIMPUNAN WIRAUSAHA SEJAHTERA</h2>
            <div style="font-size: 12px; font-weight: 700; color: #b45309;">Laporan Ringkasan Posisi Kas & Saldo Anggota</div>
          </div>
          <div style="font-size: 10px; text-align: right;">Dicetak: ${new Date().toLocaleDateString('id-ID')}</div>
        </div>
        <table style="width: 100%; border-collapse: collapse; margin-top: 14px; font-size: 12px;">
          <tr style="border-bottom: 1px solid #ddd;"><td style="padding: 8px;">Total Simpanan Wajib (Semua Anggota):</td><td style="text-align: right; font-weight: 700;">${formatRupiah(totalPokok)}</td></tr>
          <tr style="border-bottom: 1px solid #ddd;"><td style="padding: 8px;">Total Tabungan Umum:</td><td style="text-align: right; font-weight: 700;">${formatRupiah(totalUmum)}</td></tr>
          <tr style="border-bottom: 1px solid #ddd;"><td style="padding: 8px;">Dana Zakat dan Qurban:</td><td style="text-align: right; font-weight: 700;">${formatRupiah(totalDanaZakatQurban)}</td></tr>
          <tr style="border-bottom: 1px solid #ddd;"><td style="padding: 8px;">Saldo Sedekah Koperasi:</td><td style="text-align: right; font-weight: 700; color: #e11d48;">${formatRupiah(saldoSedekahTersedia)}</td></tr>
          <tr style="border-bottom: 1px solid #ddd; background: #fafafa;"><td style="padding: 8px;">Buku Kas Anggota (Reguler):</td><td style="text-align: right; font-weight: 700;">${formatRupiah(saldoKasAnggota)}</td></tr>
          <tr style="border-bottom: 1px solid #ddd; background: #f0fdfa;"><td style="padding: 8px;">Buku Kas Anggota Tetap (${jumlahAnggotaTetap} Anggota):</td><td style="text-align: right; font-weight: 700; color: #0f766e;">${formatRupiah(saldoKasAnggotaTetap)}</td></tr>
          <tr style="border-bottom: 1px solid #ddd; background: #fafafa;"><td style="padding: 8px;">Buku Kas Koperasi:</td><td style="text-align: right; font-weight: 700;">${formatRupiah(saldoKasKoperasi)}</td></tr>
          <tr style="background: #ecfdf5; font-weight: 900; font-size: 13px; color: #047857; border-top: 2px solid #059669;"><td style="padding: 10px 8px;">SALDO KAS BERJALAN (KAS ANGGOTA + KAS ANGGOTA TETAP + KAS KOPERASI):</td><td style="text-align: right; font-family: monospace;">${formatRupiah(saldoKasBerjalan)}</td></tr>
        </table>
      </div>
    `;
    printDocumentHtml(html, 'Ringkasan_Kas_HWS');
  };

  useEffect(() => {
    import('../lib/firebase').then(({ logAnalyticsEvent }) => {
      logAnalyticsEvent('admin_view_tab', {
        tab: activeTab,
        admin_role: currentAdmin.role,
        admin_name: currentAdmin.nama,
      });
    }).catch(() => {});
  }, [activeTab, currentAdmin.role, currentAdmin.nama]);

  const activeTabTitle =
    activeTab === 'verifikasi'
      ? 'Verifikasi Setoran'
      : activeTab === 'anggota'
      ? 'Data Anggota'
      : activeTab === 'kas'
      ? 'Buku Kas Neraca'
      : activeTab === 'penyesuaian_saldo'
      ? 'Penyesuaian Saldo'
      : activeTab === 'zakat'
      ? 'Zakat & Qurban'
      : activeTab === 'surat'
      ? 'Surat Menyurat'
      : activeTab === 'chat'
      ? 'Chat Online'
      : activeTab === 'tabungan_umum'
      ? 'Tabungan Umum'
      : 'Dashboard Utama';

  const logoMenuItems = [
    !isLaporan && {
      id: 'verifikasi',
      label: 'Verifikasi Setoran',
      icon: CheckCircle2,
      iconClass: 'text-sky-700',
      badgeBgClass: 'bg-sky-50 border-sky-200',
      active: activeTab === 'verifikasi',
      badge: pendingDepositsCount > 0 ? pendingDepositsCount : null,
      badgeColor: 'bg-amber-500 text-[#07261e]',
      onClick: () => setActiveTab('verifikasi'),
    },
    {
      id: 'anggota',
      label: 'Data Anggota',
      icon: Users,
      iconClass: 'text-emerald-700',
      badgeBgClass: 'bg-emerald-50 border-emerald-200',
      active: activeTab === 'anggota',
      badge:
        pendingLockPokokCount + pendingMutasiCount > 0 && (isSuperAdmin || isApproval)
          ? pendingLockPokokCount + pendingMutasiCount
          : state.members.length,
      badgeColor:
        pendingLockPokokCount + pendingMutasiCount > 0 && (isSuperAdmin || isApproval)
          ? 'bg-sky-600 text-white'
          : 'bg-[#082d23]/10 text-[#07261e] border border-[#082d23]/20',
      onClick: () => setActiveTab('anggota'),
    },
    {
      id: 'kas',
      label: 'Buku Kas Neraca',
      icon: BookOpen,
      iconClass: 'text-amber-700',
      badgeBgClass: 'bg-amber-50 border-amber-200',
      active: activeTab === 'kas',
      badge: pendingKasCount > 0 && (isSuperAdmin || isApproval) ? pendingKasCount : null,
      badgeColor: 'bg-amber-500 text-[#07261e]',
      onClick: () => setActiveTab('kas'),
    },
    !isLaporan && {
      id: 'penyesuaian_saldo',
      label: 'Penyesuaian Saldo',
      icon: SlidersHorizontal,
      iconClass: 'text-amber-700',
      badgeBgClass: 'bg-amber-50 border-amber-200',
      active: activeTab === 'penyesuaian_saldo',
      badge: null,
      badgeColor: '',
      onClick: () => setActiveTab('penyesuaian_saldo'),
    },
    {
      id: 'zakat',
      label: 'Zakat & Qurban',
      icon: HeartHandshake,
      iconClass: 'text-emerald-700',
      badgeBgClass: 'bg-emerald-50 border-emerald-200',
      active: activeTab === 'zakat',
      badge: null,
      badgeColor: '',
      onClick: () => setActiveTab('zakat'),
    },
    {
      id: 'penyaluran',
      label: 'Penyaluran',
      icon: Send,
      iconClass: 'text-amber-700',
      badgeBgClass: 'bg-amber-50 border-amber-200',
      active: false,
      badge: pendingSalurCount > 0 ? pendingSalurCount : null,
      badgeColor: 'bg-rose-600 text-white',
      onClick: () => {
        setBerbagiInitialTab('salurkan');
        setShowBerbagiModal(true);
      },
    },
    {
      id: 'sedekah',
      label: 'Sedekah',
      icon: Heart,
      iconClass: 'text-rose-600',
      badgeBgClass: 'bg-rose-50 border-rose-200',
      active: false,
      badge: null,
      badgeColor: '',
      onClick: () => {
        setBerbagiInitialTab('laporan');
        setShowBerbagiModal(true);
      },
    },
    !isLaporan && {
      id: 'surat',
      label: 'Surat Menyurat',
      icon: Mail,
      iconClass: 'text-sky-700',
      badgeBgClass: 'bg-sky-50 border-sky-200',
      active: activeTab === 'surat',
      badge: unreadSuratAdminCount > 0 ? unreadSuratAdminCount : null,
      badgeColor: 'bg-rose-600 text-white',
      onClick: () => setActiveTab('surat'),
    },
    !isLaporan && {
      id: 'chat',
      label: 'Chat Online',
      icon: MessageSquare,
      iconClass: 'text-amber-700',
      badgeBgClass: 'bg-amber-50 border-amber-200',
      active: activeTab === 'chat',
      badge: unreadChatCount > 0 ? unreadChatCount : null,
      badgeColor: 'bg-sky-600 text-white',
      onClick: () => setActiveTab('chat'),
    },
    isSuperAdmin && {
      id: 'log_audit',
      label: 'Log Audit',
      icon: Activity,
      iconClass: 'text-purple-700',
      badgeBgClass: 'bg-purple-50 border-purple-200',
      active: false,
      badge: null,
      badgeColor: '',
      onClick: () => {
        setSettingSubModal('log_audit');
        setShowSettings(true);
      },
    },
    (isSuperAdmin || isApproval || isWriter) && {
      id: 'hapus_mutasi',
      label: 'Hapus Mutasi',
      icon: Trash2,
      iconClass: 'text-rose-600',
      badgeBgClass: 'bg-rose-50 border-rose-200',
      active: false,
      badge: null,
      badgeColor: '',
      onClick: () => setShowHapusTxModal(true),
    },
    {
      id: 'tabungan_umum',
      label: 'Tabungan Umum',
      icon: Wallet,
      iconClass: 'text-sky-700',
      badgeBgClass: 'bg-sky-50 border-sky-200',
      active: activeTab === 'tabungan_umum',
      badge: tabunganUmumMembersCount > 0 ? tabunganUmumMembersCount : null,
      badgeColor: 'bg-sky-100 text-sky-800 border border-sky-300',
      onClick: () => setActiveTab('tabungan_umum'),
    },
  ].filter(Boolean) as Array<{
    id: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    iconClass: string;
    badgeBgClass: string;
    active: boolean;
    badge: number | null;
    badgeColor: string;
    onClick: () => void;
  }>;

  return (
    <div className="min-h-screen hws-glass-canvas text-[#07261e] flex flex-col font-sans relative overflow-x-hidden selection:bg-[#082d23] selection:text-white">
      {/* Hijau Navy Bercorak Pattern & Soft Glass Orbs */}
      <div className="fixed inset-0 hws-navy-pattern-overlay opacity-75 pointer-events-none"></div>
      <div className="fixed -top-28 -left-24 w-[460px] h-[460px] rounded-full bg-[#0a3b2e]/15 pointer-events-none blur-3xl"></div>
      <div className="fixed -bottom-28 -right-24 w-[480px] h-[480px] rounded-full bg-[#072e24]/15 pointer-events-none blur-3xl"></div>

      {/* ================= HEADER (Fixed Sticky Top, Hijau Navy Bercorak Glass) ================= */}
      <header className="sticky top-0 z-50 hws-navy-pattern-header border-b border-white/25 px-3 sm:px-6 py-1.5 sm:py-2 shadow-xl text-white">
        <div className={`${activeTab === 'dashboard' ? 'max-w-7xl' : 'max-w-[1440px]'} mx-auto flex items-center justify-between gap-2 sm:gap-3`}>
          {/* Left Brand & Admin Badge */}
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className="flex items-center gap-1.5 sm:gap-2 min-w-0 text-left cursor-pointer group"
            title="Kembali ke Dashboard Admin"
          >
            <div className="w-6 h-6 sm:w-8 sm:h-8 rounded-full bg-white p-0.5 shadow-sm ring-1 ring-white/40 flex items-center justify-center shrink-0 overflow-hidden">
              <LogoHws className="w-full h-full rounded-full" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1 sm:gap-1.5 flex-wrap">
                <span className="font-black text-[10px] sm:text-sm tracking-wide text-white truncate group-hover:text-amber-300 transition-colors">
                  KOPERASI HWS
                </span>
                <span className="hidden sm:inline-block bg-sky-300 text-[#07261e] font-black text-[7px] sm:text-[9px] px-1 sm:px-1.5 py-0.5 rounded-md uppercase shrink-0 shadow-sm">
                  ADMIN
                </span>
                <span className="bg-amber-400 text-[#07261e] font-black text-[7px] sm:text-[9px] px-1 sm:px-1.5 py-0.5 rounded-md uppercase shrink-0 shadow-sm">
                  {currentAdmin.role.replace('_', ' ')}
                </span>
              </div>
              <div className="text-[9px] sm:text-[11px] text-emerald-100/85 font-medium truncate">
                {currentAdmin.nama} • {currentAdmin.wilayahKantor}
              </div>
            </div>
          </button>

          {/* Right Action Buttons: Notif + Menu Setting */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">

            {/* Realtime Notification Center Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowNotifCenter(!showNotifCenter)}
                className={`relative min-w-[32px] min-h-[32px] py-1 px-1.5 sm:px-2 rounded-xl bg-white/15 hover:bg-white/25 text-white backdrop-blur-md border transition-all shadow-sm flex items-center justify-center gap-1 cursor-pointer ${
                  isBellShaking
                    ? 'border-amber-300 ring-2 ring-amber-300/50 shadow-amber-500/30'
                    : 'border-white/25'
                }`}
                title="Pusat Notifikasi Realtime"
              >
                <Bell
                  key={bellShakeKey}
                  className={`w-3.5 h-3.5 ${
                    isBellShaking ? 'text-amber-300 animate-bell-shake' : 'text-amber-300'
                  }`}
                />
                {totalNotifCount > 0 ? (
                  <span className="min-w-[15px] h-[15px] px-1 rounded-full bg-red-500 text-white text-[9px] font-black flex items-center justify-center shadow tabular-nums">
                    {totalNotifCount}
                  </span>
                ) : (
                  <span className="text-[10px] text-emerald-100 font-semibold hidden sm:inline">Notif</span>
                )}
              </button>

              {/* Notification Center Popover (Frosted White Glass) */}
              {showNotifCenter && (
                <div className="fixed top-14 inset-x-2 sm:inset-x-auto sm:right-4 sm:top-auto sm:absolute sm:mt-2 w-auto sm:w-96 max-w-[calc(100vw-16px)] bg-white/95 backdrop-blur-2xl border border-white text-[#07261e] rounded-2xl shadow-2xl z-50 overflow-hidden text-xs">
                  <div className="p-3 hws-navy-pattern-header border-b border-white/20 flex items-center justify-between text-white">
                    <div className="flex items-center gap-2">
                      <Bell className="w-4 h-4 text-amber-300" />
                      <span className="font-extrabold text-white text-xs">Pusat Notifikasi Realtime</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={toggleSound}
                        className={`p-1 rounded-lg text-xs font-bold flex items-center gap-1 px-2 border transition-all cursor-pointer ${
                          soundEnabled
                            ? 'bg-emerald-400/20 text-emerald-100 border-emerald-300/40'
                            : 'bg-white/10 text-white/70 border-white/20'
                        }`}
                        title={soundEnabled ? 'Matikan Suara Notifikasi' : 'Aktifkan Suara Notifikasi'}
                      >
                        {soundEnabled ? <Volume2 className="w-3.5 h-3.5 text-emerald-300" /> : <VolumeX className="w-3.5 h-3.5" />}
                        <span className="text-[10px]">{soundEnabled ? 'Suara ON' : 'MUTE'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowNotifCenter(false)}
                        className="w-6 h-6 rounded-lg bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Actions & Test bar */}
                  <div className="p-2.5 bg-slate-50/90 border-b border-slate-200 flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleTestNotification}
                        className="px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 font-bold text-[10px] flex items-center gap-1 transition-all cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3" />
                        Tes Suara
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await sendTestDevicePush(currentAdmin.id, 'admin');
                          window.dispatchEvent(
                            new CustomEvent('hws:realtime_notification', {
                              detail: {
                                id: `push-perm-${Date.now()}`,
                                recipientId: 'admin',
                                type: 'info',
                                title: res.pushSubscribed
                                  ? '✅ Notifikasi Push Device Aktif'
                                  : '⚠️ Cek Izin Notifikasi Browser',
                                body: res.pushSubscribed
                                  ? 'Perangkat admin terdaftar menerima notifikasi setoran & chat walau aplikasi tertutup.'
                                  : 'Mohon izinkan notifikasi pada setelan browser/perangkat Anda.',
                                url: '/?tab=verifikasi',
                              },
                            })
                          );
                        }}
                        className="px-2 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 font-bold text-[10px] flex items-center gap-1 transition-all cursor-pointer"
                      >
                        Izin Push
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={handleClearAllNotifications}
                      className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-extrabold text-[10px] flex items-center gap-1 transition-all ml-auto cursor-pointer"
                      title="Tandai semua pesan dan surat resmi sebagai sudah dibaca"
                    >
                      <CheckCheck className="w-3 h-3 text-emerald-600" />
                      Tandai Semua Terbaca
                    </button>
                  </div>

                  {/* Notification List */}
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-200/80 p-2 space-y-1">
                    {pendingDepositsCount > 0 && (
                      <div className="p-2 bg-amber-50/90 rounded-xl border border-amber-200 space-y-1">
                        <div className="flex items-center justify-between text-[11px] font-bold text-amber-900">
                          <span>🔔 {pendingDepositsCount} Setoran Menunggu Verifikasi</span>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTab('verifikasi');
                              setShowNotifCenter(false);
                            }}
                            className="text-[10px] text-amber-800 underline font-extrabold cursor-pointer"
                          >
                            Buka Semua
                          </button>
                        </div>
                        {pendingDeposits
                          .slice(0, 3)
                          .map((dep) => (
                            <div
                              key={dep.id}
                              onClick={() => {
                                setActiveTab('verifikasi');
                                setShowNotifCenter(false);
                              }}
                              className="p-1.5 bg-white hover:bg-amber-50/50 rounded-lg border border-amber-100 cursor-pointer transition-colors text-[10px]"
                            >
                              <div className="font-bold text-[#07261e] flex justify-between">
                                <span>{dep.memberNama}</span>
                                <span className="text-emerald-700 font-black">
                                  Rp {Number(dep.nominal).toLocaleString('id-ID')}
                                </span>
                              </div>
                              <div className="text-slate-600 text-[9px] flex items-center justify-between gap-2">
                                <span>{dep.jenis.toUpperCase()} • {dep.metode}</span>
                                <span className="font-mono text-amber-700">
                                  {dep.createdAt
                                    ? new Date(dep.createdAt).toLocaleTimeString('id-ID', {
                                        timeZone: 'Asia/Jakarta',
                                        hour: '2-digit',
                                        minute: '2-digit',
                                        hour12: false,
                                      }) + ' WIB'
                                    : '-'}
                                </span>
                              </div>
                            </div>
                          ))}
                      </div>
                    )}

                    {pendingAnggotaTetapCount > 0 && (
                      <div className="p-2 bg-teal-50/95 rounded-xl border border-teal-300 space-y-1">
                        <div className="flex items-center justify-between text-[11px] font-bold text-teal-950">
                          <span className="flex items-center gap-1">
                            <Award className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                            <span>{pendingAnggotaTetapCount} Verifikasi Anggota Tetap</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setSettingSubModal('anggota_tetap');
                              setShowSettings(true);
                              setShowNotifCenter(false);
                            }}
                            className="text-[10px] text-teal-800 underline font-extrabold cursor-pointer"
                          >
                            Verifikasi
                          </button>
                        </div>
                        {pendingAnggotaTetapMembers.slice(0, 3).map((mem) => (
                          <div
                            key={`at-reg-${mem.id}`}
                            onClick={() => {
                              setSettingSubModal('anggota_tetap');
                              setShowSettings(true);
                              setShowNotifCenter(false);
                            }}
                            className="p-1.5 bg-white hover:bg-teal-50/60 rounded-lg border border-teal-100 cursor-pointer transition-colors text-[10px]"
                          >
                            <div className="font-bold text-[#07261e] flex justify-between gap-2">
                              <span className="truncate">{mem.nama}</span>
                              <span className="text-teal-700 font-black shrink-0">Pendaftaran</span>
                            </div>
                            <div className="text-slate-600 text-[9px] flex items-center justify-between gap-2">
                              <span className="font-mono">{mem.nomorRekening}</span>
                              <span className="font-bold text-teal-800">
                                Wajib {formatRupiah(mem.anggotaTetap?.kewajibanBulanan || 60000)}/bln
                              </span>
                            </div>
                          </div>
                        ))}
                        {pendingCicilanTetapItems.slice(0, 3).map(({ member: mem, cicilan }) => (
                          <div
                            key={`at-cicil-${cicilan.id}`}
                            onClick={() => {
                              setSettingSubModal('anggota_tetap');
                              setShowSettings(true);
                              setShowNotifCenter(false);
                            }}
                            className="p-1.5 bg-white hover:bg-teal-50/60 rounded-lg border border-teal-100 cursor-pointer transition-colors text-[10px]"
                          >
                            <div className="font-bold text-[#07261e] flex justify-between gap-2">
                              <span className="truncate">{mem.nama}</span>
                              <span className="text-emerald-700 font-black shrink-0">
                                {formatRupiah(cicilan.nominal)}
                              </span>
                            </div>
                            <div className="text-slate-600 text-[9px] flex items-center justify-between gap-2">
                              <span>Cicilan Pokok Anggota Tetap</span>
                              <span className="font-mono text-amber-700">{cicilan.tanggal}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {unreadChatCount > 0 && (
                      <div className="p-2 bg-sky-50/90 rounded-xl border border-sky-200 space-y-1">
                        <div className="flex items-center justify-between text-[11px] font-bold text-sky-900">
                          <span>💬 {unreadChatCount} Pesan Chat Baru</span>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTab('chat');
                              setShowNotifCenter(false);
                            }}
                            className="text-[10px] text-sky-800 underline font-extrabold cursor-pointer"
                          >
                            Buka Chat
                          </button>
                        </div>
                        {state.chatMessages
                          .filter((m) => m.senderType === 'member' && !m.isReadByAdmin)
                          .slice(0, 3)
                          .map((msg) => (
                            <div
                              key={msg.id}
                              onClick={() => {
                                setActiveTab('chat');
                                setShowNotifCenter(false);
                              }}
                              className="p-1.5 bg-white hover:bg-sky-50/50 rounded-lg border border-sky-100 cursor-pointer transition-colors text-[10px]"
                            >
                              <div className="font-bold text-[#07261e] flex justify-between">
                                <span>{msg.senderNama}</span>
                                <span className="text-slate-500 text-[9px]">
                                  {new Date(msg.timestamp).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                                </span>
                              </div>
                              <div className="text-slate-600 text-[10px] truncate">{msg.pesan}</div>
                            </div>
                          ))}
                      </div>
                    )}

                    {unreadSuratAdminCount > 0 && (
                      <div className="p-2 bg-purple-50/90 rounded-xl border border-purple-200 space-y-1">
                        <div className="flex items-center justify-between text-[11px] font-bold text-purple-900">
                          <span>📬 {unreadSuratAdminCount} Surat Edaran Baru</span>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTab('surat');
                              setShowNotifCenter(false);
                            }}
                            className="text-[10px] text-purple-800 underline font-extrabold cursor-pointer"
                          >
                            Buka Surat
                          </button>
                        </div>
                        {state.suratList
                          .filter((s) => !(s.readByAdminIds || []).includes(currentAdmin.id))
                          .slice(0, 3)
                          .map((surat) => (
                            <div
                              key={surat.id}
                              onClick={() => {
                                setActiveTab('surat');
                                setShowNotifCenter(false);
                              }}
                              className="p-1.5 bg-white hover:bg-purple-50/50 rounded-lg border border-purple-100 cursor-pointer transition-colors text-[10px]"
                            >
                              <div className="font-bold text-[#07261e] flex justify-between">
                                <span className="truncate max-w-[200px]">{surat.perihal}</span>
                                <span className="text-purple-700 font-mono text-[9px]">
                                  {surat.nomorSurat}
                                </span>
                              </div>
                              <div className="text-slate-600 text-[9px]">
                                Tujuan: {surat.targetMemberNama || 'Seluruh Anggota'}
                              </div>
                            </div>
                          ))}
                      </div>
                    )}

                    {totalNotifCount === 0 && (
                      <div className="py-6 text-center text-slate-600 text-[11px]">
                        ✓ Semua notifikasi telah ditinjau! Tidak ada setoran, chat, atau surat baru saat ini.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Live WIB Time Badge */}
            <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/15 border border-white/25 backdrop-blur-md text-[10px] font-bold text-amber-200">
              <span className="text-emerald-100/80">WIB:</span>
              <span className="font-mono tabular-nums text-white">{wibTime}</span>
            </div>

            {/* Realtime Online Status Badge */}
            <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-400/20 border border-emerald-300/35 text-[10px] font-extrabold text-emerald-200">
              <span>Online Realtime</span>
            </div>

            {/* Write Permission Status */}
            <div className="hidden lg:flex items-center gap-1 px-2 py-1 rounded-xl bg-white/15 border border-white/25 text-[10px] font-bold">
              <span className="text-emerald-100/80">Akses Tulis:</span>
              <span className={isSuperAdmin ? 'text-amber-300 font-black' : 'text-white/80'}>
                {isSuperAdmin ? 'Super Admin' : 'Terbatas'}
              </span>
            </div>

            {/* Menu Setting */}
            <button
              type="button"
              onClick={() => {
                setSettingSubModal(pendingAnggotaTetapCount > 0 ? 'anggota_tetap' : null);
                setShowSettings(true);
              }}
              className="relative min-h-[32px] py-1 px-2 sm:px-2.5 rounded-xl bg-white/92 hover:bg-white text-[#07261e] border border-white text-[10px] sm:text-[11px] font-black flex items-center gap-1 sm:gap-1.5 transition-all shadow-md active:scale-95 cursor-pointer shrink-0"
              title="Menu Pengaturan (Kelola Admin, Anggota Tetap, Keamanan Biometrik, Pasang Aplikasi, Profil Koperasi)"
            >
              <Settings className="w-3.5 h-3.5 text-[#0b4233] shrink-0" />
              <span>Menu Setting</span>
              {pendingAnggotaTetapCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-teal-600 text-white text-[9px] font-black leading-tight animate-pulse">
                  {pendingAnggotaTetapCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* ================= DESKTOP OVERVIEW MENU BAR (SAAT DI DASHBOARD UTAMA) ================= */}
      {activeTab === 'dashboard' && (
        <nav
          aria-label="Menu Utama Admin Desktop"
          className="hidden lg:block bg-white/70 backdrop-blur-xl border-b border-white/85 px-6 py-2 relative z-20 shadow-sm"
        >
          <div className="max-w-7xl mx-auto flex items-stretch [&>button]:flex-1 [&>button]:min-w-0 gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              title="Dashboard"
              className="group relative flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-xl border transition-all cursor-pointer min-h-[48px] hws-navy-pattern-header border-white/30 text-white shadow-md"
            >
              <div className="w-5 h-5 rounded-md flex items-center justify-center bg-white/15 border border-white/25 text-amber-300">
                <Layers className="w-3 h-3" />
              </div>
              <span className="text-[9px] font-bold leading-tight text-center line-clamp-2">
                Dashboard
              </span>
            </button>

            {logoMenuItems.map((item) => {
              const IconComp = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onClick}
                  title={item.label}
                  className={`group relative flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-xl border transition-all cursor-pointer min-h-[48px] ${
                    item.active
                      ? 'hws-navy-pattern-header border-white/30 text-white shadow-md'
                      : 'bg-white/75 border-[#082d23]/12 text-[#07261e] hover:bg-white hover:border-[#082d23]/25 shadow-sm'
                  }`}
                >
                  {item.badge !== null && (
                    <span
                      className={`absolute top-0.5 right-0.5 min-w-[14px] h-3.5 px-1 rounded-full text-[8px] font-black flex items-center justify-center font-mono tabular-nums ${item.badgeColor}`}
                    >
                      {item.badge}
                    </span>
                  )}
                  <div
                    className={`w-5 h-5 rounded-md flex items-center justify-center border ${
                      item.active
                        ? 'bg-white/20 border-white/25 text-amber-300'
                        : `${item.badgeBgClass} ${item.iconClass}`
                    }`}
                  >
                    <IconComp className="w-3 h-3" />
                  </div>
                  <span className="text-[9px] font-bold leading-tight text-center line-clamp-2">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* ================= MOBILE DASHBOARD: 12 LOGO + LABEL MENU LAUNCHER ================= */}
      {activeTab === 'dashboard' && (
        <section
          aria-label="Menu Dashboard Mobile Admin"
          className="lg:hidden px-3 pt-2.5 pb-1 relative z-10"
        >
          <div className="hws-glass-card rounded-2xl p-2.5">
            <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-[#082d23]/10">
              <div className="flex items-center gap-1.5">
                <Layers className="w-3 h-3 text-[#0b4233]" />
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#07261e]">
                  Menu Layanan Admin
                </span>
              </div>
              <span className="text-[9.5px] font-mono tabular-nums text-emerald-700 font-bold">
                {wibTime} WIB
              </span>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
              {logoMenuItems.map((item) => {
                const IconComp = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={item.onClick}
                    title={item.label}
                    className="relative flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-xl hws-glass-subcard hover:bg-white active:scale-[0.97] transition-all cursor-pointer min-h-[62px]"
                  >
                    {item.badge !== null && (
                      <span
                        className={`absolute top-1 right-1 min-w-[14px] h-[14px] px-1 rounded-full text-[8px] font-black flex items-center justify-center font-mono tabular-nums ${item.badgeColor}`}
                      >
                        {item.badge}
                      </span>
                    )}
                    <div
                      className={`w-7 h-7 rounded-lg border flex items-center justify-center ${item.badgeBgClass} ${item.iconClass}`}
                    >
                      <IconComp className="w-3.5 h-3.5" />
                    </div>
                    <span className="text-[9px] font-bold leading-tight text-center text-[#07261e] line-clamp-2">
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* ================= MOBILE SUBMENU BACK BAR + QUICK LOGO STRIP (< LG ONLY) ================= */}
      {activeTab !== 'dashboard' && (
        <div className="lg:hidden relative z-20">
          <div className="bg-white/80 backdrop-blur-xl border-b border-[#082d23]/15 px-3 sm:px-4 py-2">
            <div className="max-w-7xl mx-auto flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleSubmenuBack}
                className="inline-flex items-center gap-1.5 min-h-[36px] text-xs sm:text-sm font-extrabold text-[#082d23] hover:text-[#0d4d3c] transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4 shrink-0" />
                <span>Kembali ke Dashboard Admin</span>
              </button>
              <span className="text-[10px] sm:text-xs text-slate-600 font-bold uppercase truncate">
                {activeTabTitle}
              </span>
            </div>
          </div>

          <nav
            aria-label="Navigasi Cepat Mobile Admin"
            className="bg-white/70 backdrop-blur-xl border-b border-white/80 px-3 py-1.5"
          >
            <div className="flex items-stretch gap-1 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => setActiveTab('dashboard')}
                className="shrink-0 w-[56px] min-h-[46px] flex flex-col items-center justify-center gap-0.5 py-1 px-1 rounded-xl border bg-white/85 border-[#082d23]/15 text-[#07261e] active:scale-95 transition-all cursor-pointer"
              >
                <div className="w-5 h-5 rounded-md bg-[#082d23]/10 text-[#082d23] flex items-center justify-center">
                  <Layers className="w-3 h-3" />
                </div>
                <span className="text-[8.5px] font-bold leading-tight text-center line-clamp-1">
                  Dashboard
                </span>
              </button>
              {logoMenuItems.map((item) => {
                const IconComp = item.icon;
                return (
                  <button
                    key={`mob-strip-${item.id}`}
                    type="button"
                    onClick={item.onClick}
                    className={`relative shrink-0 w-[60px] min-h-[46px] flex flex-col items-center justify-center gap-0.5 py-1 px-1 rounded-xl border active:scale-95 transition-all cursor-pointer ${
                      item.active
                        ? 'hws-navy-pattern-header border-white/30 text-white shadow-sm'
                        : 'bg-white/85 border-[#082d23]/15 text-[#07261e]'
                    }`}
                  >
                    {item.badge !== null && (
                      <span
                        className={`absolute top-0.5 right-0.5 min-w-[13px] h-[13px] px-1 rounded-full text-[7.5px] font-black flex items-center justify-center font-mono tabular-nums ${item.badgeColor}`}
                      >
                        {item.badge}
                      </span>
                    )}
                    <div
                      className={`w-5 h-5 rounded-md flex items-center justify-center border ${
                        item.active
                          ? 'bg-white/20 border-white/25 text-amber-300'
                          : `${item.badgeBgClass} ${item.iconClass}`
                      }`}
                    >
                      <IconComp className="w-3 h-3" />
                    </div>
                    <span className="text-[8.5px] font-bold leading-tight text-center line-clamp-2">
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </nav>
        </div>
      )}

      {/* ================= DESKTOP SUBMENU WORKSPACE (SIDEBAR + CONTEXTUAL WORKSPACE PANEL) ================= */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 relative z-10">
        {activeTab !== 'dashboard' && (
          <aside
            aria-label="Sidebar Navigasi Menu Admin PC"
            className="hidden lg:flex lg:w-64 xl:w-72 shrink-0 flex-col bg-white/80 backdrop-blur-2xl text-[#07261e] border-r border-white/90 shadow-lg"
          >
            <div className="p-3.5 border-b border-[#082d23]/10 space-y-2">
              <button
                type="button"
                onClick={handleSubmenuBack}
                className="w-full py-2 px-3 rounded-xl bg-white/85 hover:bg-white border border-[#082d23]/15 text-[#082d23] text-xs font-extrabold flex items-center gap-2 transition-colors shadow-sm cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4 shrink-0" />
                <span className="truncate">Kembali ke Dashboard</span>
              </button>
              <div className="px-1 pt-1 flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-slate-500">
                <span>Menu Layanan Admin</span>
                <span className="font-mono tabular-nums text-emerald-700">{wibTime}</span>
              </div>
            </div>

            <nav className="flex-1 overflow-y-auto p-2.5 space-y-1">
              {logoMenuItems.map((item) => {
                const IconComp = item.icon;
                return (
                  <button
                    key={`pc-side-${item.id}`}
                    type="button"
                    onClick={item.onClick}
                    className={`w-full px-2.5 py-1.5 rounded-xl border flex items-center justify-between gap-2 text-[11px] font-bold transition-colors cursor-pointer ${
                      item.active
                        ? 'hws-navy-pattern-header border-white/30 text-white font-extrabold shadow-md'
                        : 'bg-transparent border-transparent text-slate-700 hover:bg-white/90 hover:border-[#082d23]/15 hover:text-[#07261e]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div
                        className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 border ${
                          item.active
                            ? 'bg-white/20 border-white/25 text-amber-300'
                            : `${item.badgeBgClass} ${item.iconClass}`
                        }`}
                      >
                        <IconComp className="w-3 h-3" />
                      </div>
                      <span className="truncate">{item.label}</span>
                    </div>
                    {item.badge !== null && (
                      <span
                        className={`min-w-[18px] h-4 px-1 rounded-full text-[9px] font-black flex items-center justify-center font-mono tabular-nums shrink-0 ${item.badgeColor}`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="p-3 border-t border-[#082d23]/10 space-y-2 bg-white/60">
              <button
                type="button"
                onClick={() => {
                  setSettingSubModal(null);
                  setShowSettings(true);
                }}
                className="w-full py-1.5 px-2.5 rounded-xl bg-white/90 hover:bg-white border border-[#082d23]/15 text-[#07261e] text-[11px] font-extrabold flex items-center justify-between transition-colors shadow-sm cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  <Settings className="w-3 h-3 text-[#0b4233]" />
                  <span>Menu Setting Web</span>
                </span>
                <ChevronRight className="w-3 h-3 text-slate-400" />
              </button>
              <button
                type="button"
                onClick={() => onLogout()}
                className="w-full py-1.5 px-2.5 rounded-xl bg-rose-50/90 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <LogOut className="w-3 h-3" />
                <span>Keluar Akun</span>
              </button>
            </div>
          </aside>
        )}

        <div className="flex-1 min-w-0 flex flex-col">
          {activeTab !== 'dashboard' && (
            <div className="hidden lg:flex items-center justify-between px-6 py-3 bg-white/70 backdrop-blur-xl border-b border-white/80 shrink-0">
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setActiveTab('dashboard')}
                  className="text-slate-600 hover:text-[#082d23] font-semibold transition-colors cursor-pointer"
                >
                  Dashboard Admin
                </button>
                <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                <span className="text-[#07261e] font-extrabold tracking-wide">
                  {activeTabTitle}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSubmenuBack}
                  className="px-3 py-1.5 rounded-xl bg-white/85 hover:bg-white border border-[#082d23]/15 text-[#07261e] text-xs font-bold flex items-center gap-1.5 transition-colors shadow-sm cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5 text-[#0b4233]" />
                  <span>Dashboard Utama</span>
                </button>
              </div>
            </div>
          )}

          {/* ================= MAIN CONTENT BODY ================= */}
          <main
            className={`${
              activeTab === 'dashboard'
                ? 'max-w-7xl'
                : 'max-w-[1440px]'
            } w-full mx-auto flex-1 overflow-x-hidden ${
              activeTab === 'chat'
                ? 'p-2 sm:p-4 lg:p-6 flex flex-col min-h-0'
                : 'p-4 sm:p-6 lg:p-7 space-y-6'
            }`}
          >
        {activeTab === 'dashboard' ? (
          <>
            {/* PENDING LOCK POKOK APPROVAL ALERT BANNER */}
            {(isSuperAdmin || isApproval) && pendingLockPokokCount > 0 && (
              <div
                onClick={() => setActiveTab('anggota')}
                className="bg-sky-50/90 backdrop-blur-xl border border-sky-300 rounded-3xl p-4 sm:p-5 shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer hover:bg-sky-50 transition-all"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-sky-100 text-sky-700 border border-sky-200 flex items-center justify-center shrink-0">
                    <Lock className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-sm font-extrabold text-sky-950">
                        Ada {pendingLockPokokCount} Pengajuan Kunci / Buka Simpanan Wajib Menunggu Persetujuan
                      </h4>
                      <span className="text-[10px] font-black bg-sky-600 text-white px-2 py-0.5 rounded-full animate-pulse">
                        Perlu Disahkan
                      </span>
                    </div>
                    <p className="text-[11px] text-sky-800 mt-0.5">
                      Diajukan oleh Admin Write beserta alasan permohonan. Klik untuk membuka menu Data Anggota dan memberikan persetujuan.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white font-black rounded-xl text-xs shrink-0 shadow-md transition-all cursor-pointer self-end sm:self-center"
                >
                  Buka Pengesahan
                </button>
              </div>
            )}

            {/* PENDING MUTASI ANGGOTA APPROVAL ALERT BANNER */}
            {(isSuperAdmin || isApproval) && pendingMutasiCount > 0 && (
              <div
                onClick={() => setActiveTab('anggota')}
                className="bg-rose-50/90 backdrop-blur-xl border border-rose-300 rounded-3xl p-4 sm:p-5 shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer hover:bg-rose-50 transition-all"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-rose-100 text-rose-700 border border-rose-200 flex items-center justify-center shrink-0">
                    <Trash2 className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-sm font-extrabold text-rose-950">
                        Ada {pendingMutasiCount} Pengajuan Mutasi / Penghapusan Mutasi Anggota Menunggu Persetujuan Anda
                      </h4>
                      <span className="text-[10px] font-black bg-rose-600 text-white px-2 py-0.5 rounded-full animate-pulse">
                        Approval Mutasi
                      </span>
                    </div>
                    <p className="text-[11px] text-rose-800 mt-0.5">
                      Klik untuk membuka menu Data Anggota atau Penyesuaian Saldo dan meninjau pengajuan.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-black rounded-xl text-xs shrink-0 shadow-md transition-all cursor-pointer self-end sm:self-center"
                >
                  Tinjau Mutasi →
                </button>
              </div>
            )}

            {/* PENDING BUKU KAS APPROVAL ALERT BANNER */}
            {(isSuperAdmin || isApproval) && pendingKasCount > 0 && (
              <div
                onClick={() => setActiveTab('kas')}
                className="bg-amber-50/90 backdrop-blur-xl border border-amber-300 rounded-3xl p-4 sm:p-5 shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer hover:bg-amber-50 transition-all"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-amber-100 text-amber-700 border border-amber-200 flex items-center justify-center shrink-0">
                    <BookOpen className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-sm font-extrabold text-amber-950">
                        Ada {pendingKasCount} Transaksi Buku Kas Menunggu Persetujuan Anda
                      </h4>
                      <span className="text-[10px] font-black bg-amber-500 text-[#07261e] px-2 py-0.5 rounded-full animate-pulse">
                        Approval Kas
                      </span>
                    </div>
                    <p className="text-[11px] text-amber-800 mt-0.5">
                      Pengajuan input, edit, atau hapus Buku Kas Anggota & Koperasi. Klik untuk membuka Buku Kas dan menyetujui atau menolak.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="px-4 py-2 hws-navy-pattern-header text-white font-black rounded-xl text-xs shrink-0 shadow-md transition-all cursor-pointer self-end sm:self-center"
                >
                  Buka Kas →
                </button>
              </div>
            )}

            {/* PENDING PENDAFTARAN & CICILAN ANGGOTA TETAP ALERT BANNER */}
            {canManageAnggotaTetap && pendingAnggotaTetapCount > 0 && (
              <div
                onClick={() => {
                  setSettingSubModal('anggota_tetap');
                  setShowSettings(true);
                }}
                className="bg-teal-50/95 backdrop-blur-xl border border-teal-300 rounded-3xl p-4 sm:p-5 shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer hover:bg-teal-50 transition-all"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-teal-100 text-teal-700 border border-teal-200 flex items-center justify-center shrink-0">
                    <Award className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-sm font-extrabold text-teal-950">
                        Ada {pendingAnggotaTetapMembers.length > 0 ? `${pendingAnggotaTetapMembers.length} Pendaftaran` : ''}{pendingAnggotaTetapMembers.length > 0 && pendingCicilanTetapItems.length > 0 ? ' & ' : ''}{pendingCicilanTetapItems.length > 0 ? `${pendingCicilanTetapItems.length} Cicilan Pokok` : ''} Anggota Tetap Menunggu Verifikasi
                      </h4>
                      <span className="text-[10px] font-black bg-teal-600 text-white px-2 py-0.5 rounded-full animate-pulse">
                        Verifikasi Anggota Tetap
                      </span>
                    </div>
                    <p className="text-[11px] text-teal-800 mt-0.5">
                      {pendingAnggotaTetapMembers.length > 0
                        ? `Diajukan oleh: ${pendingAnggotaTetapMembers.slice(0, 3).map((m) => m.nama).join(', ')}${pendingAnggotaTetapMembers.length > 3 ? ` +${pendingAnggotaTetapMembers.length - 3} lainnya` : ''}. `
                        : ''}
                      Klik untuk memeriksa biodata, foto KTP, tanda tangan digital & bukti Tabungan Pokok.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white font-black rounded-xl text-xs shrink-0 shadow-md transition-all cursor-pointer self-end sm:self-center"
                >
                  Verifikasi Sekarang →
                </button>
              </div>
            )}

            {/* ================= MOBILE KPI GRID (< lg) ================= */}
            <div className="grid grid-cols-2 lg:hidden gap-2.5">
              {/* 1. Total Simpanan Wajib */}
              <div className="hws-glass-card rounded-2xl p-3.5 min-w-0 overflow-hidden flex flex-col justify-between">
                <span className="text-[10px] text-slate-600 font-bold uppercase tracking-wider block break-words">
                  TOTAL SIMPANAN WAJIB
                </span>
                <AutoFitAmount
                  text={formatRupiah(totalPokok)}
                  className="text-amber-700 mt-1.5"
                />
                <div className="text-[10px] text-slate-600 mt-1 break-words leading-tight">
                  Rp1.000 / hari • Terkunci
                </div>
              </div>

              {/* 2. Total Tabungan Umum */}
              <div
                onClick={() => setActiveTab('tabungan_umum')}
                className="hws-glass-card hover:bg-white rounded-2xl p-3.5 min-w-0 overflow-hidden flex flex-col justify-between cursor-pointer transition-all group"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] text-slate-600 font-bold uppercase tracking-wider block break-words">
                    TOTAL TABUNGAN UMUM
                  </span>
                  <Wallet className="w-4 h-4 text-sky-700 shrink-0" />
                </div>
                <AutoFitAmount
                  text={formatRupiah(totalUmum)}
                  className="text-sky-700 mt-1.5"
                />
                <div className="text-[10px] text-slate-600 mt-1 flex items-center justify-between gap-1 leading-tight">
                  <span className="truncate">Setor & tarik bebas</span>
                  <span className="text-sky-700 font-bold shrink-0">Lihat ›</span>
                </div>
              </div>

              {/* 3. Dana Zakat & Qurban */}
              <div className="hws-glass-card rounded-2xl p-3.5 min-w-0 overflow-hidden flex flex-col justify-between">
                <span className="text-[10px] text-slate-600 font-bold uppercase tracking-wider block break-words">
                  DANA ZAKAT & QURBAN
                </span>
                <AutoFitAmount
                  text={formatRupiah(totalZakat + totalQurban)}
                  className="text-emerald-700 mt-1.5"
                />
                <div className="text-[10px] text-slate-600 mt-1 leading-tight flex flex-wrap gap-x-1.5">
                  <span className="whitespace-nowrap">Fitrah: {formatRupiah(totalZakat)}</span>
                  <span className="whitespace-nowrap">• Qurban: {formatRupiah(totalQurban)}</span>
                </div>
              </div>

              {/* 4. Saldo Sedekah Koperasi */}
              <div
                onClick={() => {
                  setBerbagiInitialTab('laporan');
                  setShowBerbagiModal(true);
                }}
                className="hws-glass-card !border-rose-200 hover:bg-white rounded-2xl p-3.5 cursor-pointer transition-all min-w-0 overflow-hidden flex flex-col justify-between"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] text-rose-700 font-bold uppercase tracking-wider block break-words">
                    SALDO SEDEKAH KOPERASI
                  </span>
                  <Heart className="w-4 h-4 text-rose-600 fill-rose-600/20 shrink-0" />
                </div>
                <AutoFitAmount
                  text={formatRupiah(saldoSedekahTersedia)}
                  className="text-rose-700 mt-1.5"
                />
                <div className="text-[10px] text-slate-600 mt-1 flex items-center justify-between gap-1 min-w-0">
                  <span>Saldo Tersedia</span>
                  <span className="text-rose-700 font-bold underline shrink-0">Kelola ›</span>
                </div>
              </div>

              {/* 5. Saldo Anggota Tetap */}
              <div
                onClick={() => openBukuKas('anggota_tetap')}
                className="col-span-2 hws-glass-card !border-teal-200 hover:bg-white rounded-2xl p-3.5 cursor-pointer transition-all min-w-0 overflow-hidden flex flex-col justify-between"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] text-teal-800 font-extrabold uppercase tracking-wider flex items-center gap-1.5">
                    <Award className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                    SALDO ANGGOTA TETAP
                  </span>
                  <span className="text-[9px] bg-teal-100 text-teal-800 font-bold px-2 py-0.5 rounded border border-teal-200 shrink-0">
                    {jumlahAnggotaTetap} Anggota
                  </span>
                </div>
                <AutoFitAmount
                  text={formatRupiah(saldoKasAnggotaTetap)}
                  className="text-teal-800 mt-1.5"
                  minStepIndex={0}
                />
                <div className="text-[10px] text-slate-600 mt-1 flex items-center justify-between gap-1 leading-tight">
                  <span className="truncate">
                    Wajib {formatRupiah(tetapKasTotals.saldoWajibAnggotaTetap)} • Pokok {formatRupiah(tetapKasTotals.saldoTabunganPokokTetap)}
                  </span>
                  <span className="text-teal-700 font-bold underline shrink-0">Buku Kas ›</span>
                </div>
              </div>

              {/* 6. Saldo Kas Berjalan */}
              <div className="col-span-2 hws-glass-card rounded-2xl p-3.5 min-w-0 overflow-hidden flex flex-col justify-between relative">
                <div className="absolute top-0 inset-x-0 h-1 hws-navy-pattern-header" />
                <div className="flex items-center justify-between gap-1 pt-1">
                  <span className="text-[10px] text-[#0b4233] font-extrabold uppercase tracking-wider block">
                    SALDO KAS BERJALAN
                  </span>
                  <span className="text-[9px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded border border-emerald-200 shrink-0">
                    Konsolidasi
                  </span>
                </div>
                <AutoFitAmount
                  text={formatRupiah(saldoKasBerjalan)}
                  className="text-[#07261e] mt-1.5"
                  minStepIndex={0}
                />
                <div className="text-[10px] text-slate-600 mt-1 leading-tight font-medium">
                  Kas Anggota + Kas Anggota Tetap + Kas Koperasi
                </div>
              </div>
            </div>

            {/* ================= PC & WEB EXECUTIVE OVERVIEW (hidden lg:grid) ================= */}
            <section aria-label="Ringkasan Keuangan Koperasi PC" className="hidden lg:grid grid-cols-12 gap-4">
              {/* Primary Anchor: Saldo Kas Berjalan */}
              <div className="col-span-5 hws-glass-card rounded-2xl p-5 flex flex-col justify-between relative overflow-hidden">
                <div className="absolute top-0 inset-x-0 h-1.5 hws-navy-pattern-header pointer-events-none" />
                <div className="flex items-start justify-between gap-3 pt-1">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#0b4233]">
                        Saldo Kas Berjalan Koperasi
                      </span>
                      <span className="px-2 py-0.5 rounded bg-emerald-100 border border-emerald-200 text-[10px] font-bold text-emerald-800">
                        Konsolidasi Aktif
                      </span>
                    </div>
                    <div
                      className="text-3xl xl:text-4xl font-black text-[#07261e] font-mono tabular-nums tracking-tight mt-2"
                      title={formatRupiah(saldoKasBerjalan)}
                    >
                      {formatRupiah(saldoKasBerjalan)}
                    </div>
                    <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                      Kas Anggota ({formatRupiah(totalSaldoAnggota)}) + Kas Anggota Tetap ({formatRupiah(saldoKasAnggotaTetap)}) + Kas Koperasi ({formatRupiah(saldoKasKoperasi)})
                    </p>
                  </div>
                  <div className="w-11 h-11 rounded-xl bg-[#082d23]/10 border border-[#082d23]/15 text-[#082d23] flex items-center justify-center shrink-0">
                    <TrendingUp className="w-5 h-5" />
                  </div>
                </div>

                <div className="mt-4 pt-3.5 border-t border-[#082d23]/10 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-4">
                    <div>
                      <span className="text-slate-500 block text-[10px] uppercase font-bold">Total Anggota</span>
                      <span className="font-mono tabular-nums font-extrabold text-[#07261e] text-sm">{state.members.length} Orang</span>
                    </div>
                    <div className="h-6 w-px bg-slate-200" />
                    <div>
                      <span className="text-slate-500 block text-[10px] uppercase font-bold">Antrean Verifikasi</span>
                      <span className={`font-mono tabular-nums font-extrabold text-sm ${pendingDepositsCount > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                        {pendingDepositsCount} Setoran
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handlePrintSummary}
                    className="px-3 py-1.5 rounded-xl bg-white/90 hover:bg-white border border-[#082d23]/15 text-[#07261e] font-bold text-[11px] flex items-center gap-1.5 transition-colors shadow-sm cursor-pointer shrink-0"
                  >
                    <Printer className="w-3.5 h-3.5 text-[#0b4233]" />
                    Cetak Ringkasan
                  </button>
                </div>
              </div>

              {/* 5 Sub-Balance KPI Tiles */}
              <div className="col-span-7 grid grid-cols-2 xl:grid-cols-3 gap-3.5">
                {/* 1. Simpanan Wajib */}
                <div className="hws-glass-card rounded-2xl p-4 flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-600 font-bold uppercase tracking-wider">
                      Total Simpanan Wajib
                    </span>
                    <span className="text-[10px] font-mono font-bold text-amber-800 bg-amber-100 border border-amber-200 px-2 py-0.5 rounded">
                      50%
                    </span>
                  </div>
                  <div className="text-xl xl:text-2xl font-black text-amber-700 font-mono tabular-nums tracking-tight mt-2">
                    {formatRupiah(totalPokok)}
                  </div>
                  <div className="text-[11px] text-slate-600 mt-1">
                    Rp1.000 / hari • Terkunci
                  </div>
                </div>

                {/* 2. Tabungan Umum */}
                <button
                  type="button"
                  onClick={() => setActiveTab('tabungan_umum')}
                  className="hws-glass-card hover:bg-white rounded-2xl p-4 flex flex-col justify-between text-left transition-colors cursor-pointer group"
                >
                  <div className="flex items-center justify-between gap-2 w-full">
                    <span className="text-[11px] text-slate-600 font-bold uppercase tracking-wider">
                      Total Tabungan Umum
                    </span>
                    <Wallet className="w-4 h-4 text-sky-700 shrink-0" />
                  </div>
                  <div className="text-xl xl:text-2xl font-black text-sky-700 font-mono tabular-nums tracking-tight mt-2">
                    {formatRupiah(totalUmum)}
                  </div>
                  <div className="text-[11px] text-slate-600 mt-1 flex items-center justify-between w-full">
                    <span>{tabunganUmumMembersCount} anggota</span>
                    <span className="text-sky-700 font-bold group-hover:translate-x-0.5 transition-transform">Daftar ›</span>
                  </div>
                </button>

                {/* 3. Dana Zakat & Qurban */}
                <button
                  type="button"
                  onClick={() => setActiveTab('zakat')}
                  className="hws-glass-card hover:bg-white rounded-2xl p-4 flex flex-col justify-between text-left transition-colors cursor-pointer group"
                >
                  <div className="flex items-center justify-between gap-2 w-full">
                    <span className="text-[11px] text-slate-600 font-bold uppercase tracking-wider">
                      Dana Zakat & Qurban
                    </span>
                    <HeartHandshake className="w-4 h-4 text-emerald-700 shrink-0" />
                  </div>
                  <div className="text-xl xl:text-2xl font-black text-emerald-700 font-mono tabular-nums tracking-tight mt-2">
                    {formatRupiah(totalZakat + totalQurban)}
                  </div>
                  <div className="text-[11px] text-slate-600 mt-1 font-mono tabular-nums truncate">
                    F {formatRupiah(totalZakat)} • Q {formatRupiah(totalQurban)}
                  </div>
                </button>

                {/* 4. Saldo Sedekah Koperasi */}
                <button
                  type="button"
                  onClick={() => {
                    setBerbagiInitialTab('laporan');
                    setShowBerbagiModal(true);
                  }}
                  className="hws-glass-card !border-rose-200 hover:bg-white rounded-2xl p-4 flex flex-col justify-between text-left transition-colors cursor-pointer group"
                >
                  <div className="flex items-center justify-between gap-2 w-full">
                    <span className="text-[11px] text-rose-700 font-bold uppercase tracking-wider">
                      Saldo Sedekah
                    </span>
                    <Heart className="w-4 h-4 text-rose-600 fill-rose-600/20 shrink-0" />
                  </div>
                  <div className="text-xl xl:text-2xl font-black text-rose-700 font-mono tabular-nums tracking-tight mt-2">
                    {formatRupiah(saldoSedekahTersedia)}
                  </div>
                  <div className="text-[11px] text-slate-600 mt-1 flex items-center justify-between w-full">
                    <span>Siap disalurkan</span>
                    <span className="text-rose-700 font-bold group-hover:translate-x-0.5 transition-transform">Kelola ›</span>
                  </div>
                </button>

                {/* 5. Saldo Anggota Tetap */}
                <button
                  type="button"
                  onClick={() => openBukuKas('anggota_tetap')}
                  className="col-span-2 xl:col-span-2 hws-glass-card !border-teal-200 hover:bg-white rounded-2xl p-4 flex flex-col justify-between text-left transition-colors cursor-pointer group"
                >
                  <div className="flex items-center justify-between gap-2 w-full">
                    <span className="text-[11px] text-teal-800 font-extrabold uppercase tracking-wider flex items-center gap-1.5">
                      <Award className="w-4 h-4 text-teal-700 shrink-0" />
                      Saldo Anggota Tetap
                    </span>
                    <span className="text-[10px] font-bold text-teal-800 bg-teal-100 border border-teal-200 px-2 py-0.5 rounded shrink-0">
                      {jumlahAnggotaTetap} Anggota Tetap
                    </span>
                  </div>
                  <div className="text-xl xl:text-2xl font-black text-teal-800 font-mono tabular-nums tracking-tight mt-2">
                    {formatRupiah(saldoKasAnggotaTetap)}
                  </div>
                  <div className="text-[11px] text-slate-600 mt-1 flex items-center justify-between gap-2 w-full">
                    <span className="truncate">
                      Wajib {formatRupiah(tetapKasTotals.saldoWajibAnggotaTetap)} • Pokok {formatRupiah(tetapKasTotals.saldoTabunganPokokTetap)}
                    </span>
                    <span className="text-teal-700 font-bold group-hover:translate-x-0.5 transition-transform shrink-0">Buku Kas ›</span>
                  </div>
                </button>
              </div>
            </section>

            {/* ================= 4 LEDGER PANELS (Frosted White Glass Accounting Tables) ================= */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 sm:gap-5">
              {/* Card 1: Buku Kas Anggota */}
              <div className="hws-glass-card rounded-2xl sm:rounded-3xl p-4 sm:p-5 flex flex-col justify-between space-y-4 min-w-0 overflow-hidden">
                <div className="space-y-3">
                  <div className="flex items-center justify-between pb-3 border-b border-[#082d23]/10 gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="p-2 bg-amber-50 rounded-xl border border-amber-200 shrink-0">
                        <BookOpen className="w-5 h-5 text-amber-700 shrink-0" />
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-sm sm:text-base font-extrabold text-[#07261e] break-words">Buku Kas Anggota</h4>
                        <div className="text-[11px] text-slate-600 leading-tight">
                          Rekapitulasi Simpanan & Tabungan Anggota
                        </div>
                      </div>
                    </div>
                    <span className="text-[10px] font-bold uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-200 px-2 py-0.5 rounded shrink-0">
                      Anggota
                    </span>
                  </div>

                  {/* Highlighted Total Row */}
                  <div className="py-2.5 px-3.5 hws-glass-subcard border-l-4 !border-l-amber-600 rounded-r-xl flex flex-col justify-center">
                    <span className="text-[10px] font-bold text-amber-800 uppercase tracking-wider">
                      Saldo Buku Kas Anggota
                    </span>
                    <div
                      className="text-2xl sm:text-3xl font-black text-emerald-700 font-mono tabular-nums tracking-tight mt-0.5 break-all"
                      title={formatRupiah(saldoKasAnggota)}
                    >
                      {formatRupiah(saldoKasAnggota)}
                    </div>
                    <div className="text-[10px] text-slate-600 mt-0.5">
                      Simpanan Wajib + Tabungan Umum + Zakat Fitrah + Qurban
                    </div>
                  </div>

                  {/* Aligned Ledger Breakdown */}
                  <div className="divide-y divide-slate-200/80 text-xs">
                    <div className="py-2.5 flex items-center justify-between gap-2 min-w-0">
                      <span className="text-slate-700 font-medium leading-tight">Simpanan Wajib Reguler</span>
                      <span className="font-bold text-amber-700 font-mono tabular-nums shrink-0">{formatRupiah(tetapKasTotals.saldoPokokReguler)}</span>
                    </div>
                    <div className="py-2.5 flex items-center justify-between gap-2 min-w-0">
                      <span className="text-slate-700 font-medium leading-tight">Tabungan Umum Anggota</span>
                      <span className="font-bold text-sky-700 font-mono tabular-nums shrink-0">{formatRupiah(totalUmum)}</span>
                    </div>
                    <div className="py-2.5 flex items-center justify-between gap-2 min-w-0">
                      <span className="text-slate-700 font-medium leading-tight">Tabungan Zakat Fitrah (25%)</span>
                      <span className="font-bold text-emerald-700 font-mono tabular-nums shrink-0">{formatRupiah(totalZakat)}</span>
                    </div>
                    <div className="py-2.5 flex items-center justify-between gap-2 min-w-0">
                      <span className="text-slate-700 font-medium leading-tight">Tabungan Qurban (25%)</span>
                      <span className="font-bold text-teal-700 font-mono tabular-nums shrink-0">{formatRupiah(totalQurban)}</span>
                    </div>
                  </div>
                </div>

                <div className="flex gap-2 pt-2 border-t border-[#082d23]/10">
                  <button
                    type="button"
                    onClick={() => openBukuKas('anggota')}
                    className="flex-1 py-2 bg-white/90 hover:bg-white text-amber-800 border border-amber-300 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-sm cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    PDF Laporan
                  </button>
                  <button
                    type="button"
                    onClick={() => openBukuKas('anggota')}
                    className="flex-1 py-2 bg-white/90 hover:bg-white text-emerald-800 border border-emerald-300 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-sm cursor-pointer"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    Unduh Excel
                  </button>
                </div>
              </div>

              {/* Card 2: Buku Kas Anggota Tetap */}
              <div className="hws-glass-card !border-teal-200 rounded-2xl sm:rounded-3xl p-4 sm:p-5 flex flex-col justify-between space-y-4 min-w-0 overflow-hidden">
                <div className="space-y-3">
                  <div className="flex items-center justify-between pb-3 border-b border-teal-200/80 gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="p-2 bg-teal-50 rounded-xl border border-teal-200 shrink-0">
                        <Award className="w-5 h-5 text-teal-700 shrink-0" />
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-sm sm:text-base font-extrabold text-[#07261e] break-words">Buku Kas Anggota Tetap</h4>
                        <div className="text-[11px] text-teal-700 leading-tight">
                          Setoran Pokok & Wajib ({jumlahAnggotaTetap} Anggota)
                        </div>
                      </div>
                    </div>
                    <span className="text-[10px] font-bold uppercase tracking-wider bg-teal-100 text-teal-800 border border-teal-200 px-2 py-0.5 rounded shrink-0">
                      Tetap
                    </span>
                  </div>

                  {/* Highlighted Total Row */}
                  <div className="py-2.5 px-3.5 hws-glass-subcard border-l-4 !border-l-teal-600 rounded-r-xl flex flex-col justify-center">
                    <span className="text-[10px] font-bold text-teal-800 uppercase tracking-wider">
                      Saldo Anggota Tetap
                    </span>
                    <div
                      className="text-2xl sm:text-3xl font-black text-teal-800 font-mono tabular-nums tracking-tight mt-0.5 break-all"
                      title={formatRupiah(saldoKasAnggotaTetap)}
                    >
                      {formatRupiah(saldoKasAnggotaTetap)}
                    </div>
                    <div className="text-[10px] text-slate-600 mt-0.5">
                      Simpanan Wajib Upgrade + Tabungan Pokok
                    </div>
                  </div>

                  {/* Aligned Ledger Breakdown */}
                  <div className="divide-y divide-slate-200/80 text-xs">
                    <div className="py-2.5 flex items-center justify-between gap-2 min-w-0">
                      <span className="text-slate-700 font-medium leading-tight">Simpanan Wajib (Tetap)</span>
                      <span className="font-bold text-teal-700 font-mono tabular-nums shrink-0">{formatRupiah(tetapKasTotals.saldoWajibAnggotaTetap)}</span>
                    </div>
                    <div className="py-2.5 flex items-center justify-between gap-2 min-w-0">
                      <span className="text-slate-700 font-medium leading-tight">Tabungan Pokok (Rp100rb)</span>
                      <span className="font-bold text-emerald-700 font-mono tabular-nums shrink-0">{formatRupiah(tetapKasTotals.saldoTabunganPokokTetap)}</span>
                    </div>
                    <div className="py-2.5 flex items-center justify-between gap-2 min-w-0">
                      <span className="text-slate-700 font-medium leading-tight">Mutasi / Transfer Kas</span>
                      <span className="font-bold text-slate-700 font-mono tabular-nums shrink-0">{formatRupiah(tetapKasTotals.netManualKasTetap)}</span>
                    </div>
                  </div>
                </div>

                <div className="flex gap-2 pt-2 border-t border-teal-200/80">
                  <button
                    type="button"
                    onClick={() => openBukuKas('anggota_tetap')}
                    className="flex-1 py-2 bg-white/90 hover:bg-white text-teal-800 border border-teal-300 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-sm cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    PDF Laporan
                  </button>
                  <button
                    type="button"
                    onClick={() => openBukuKas('anggota_tetap')}
                    className="flex-1 py-2 bg-teal-700 hover:bg-teal-800 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-sm cursor-pointer"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    Buka Kas Tetap
                  </button>
                </div>
              </div>

              {/* Card 2: Buku Kas Koperasi */}
              <div className="hws-glass-card rounded-2xl sm:rounded-3xl p-4 sm:p-5 flex flex-col justify-between space-y-4 min-w-0 overflow-hidden">
                <div className="space-y-3">
                  <div className="flex items-center justify-between pb-3 border-b border-[#082d23]/10 gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="p-2 bg-sky-50 rounded-xl border border-sky-200 shrink-0">
                        <Building className="w-5 h-5 text-sky-700 shrink-0" />
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-sm sm:text-base font-extrabold text-[#07261e] break-words">Buku Kas Koperasi</h4>
                        <div className="text-[11px] text-slate-600 leading-tight">
                          Operasional, Sedekah & Lembaga Koperasi
                        </div>
                      </div>
                    </div>
                    <span className="text-[10px] font-bold uppercase tracking-wider bg-sky-100 text-sky-800 border border-sky-200 px-2 py-0.5 rounded shrink-0">
                      Lembaga
                    </span>
                  </div>

                  {/* Highlighted Total Row */}
                  <div className="py-2.5 px-3.5 hws-glass-subcard border-l-4 !border-l-sky-600 rounded-r-xl flex flex-col justify-center">
                    <span className="text-[10px] font-bold text-sky-800 uppercase tracking-wider">
                      Total Saldo Kas Koperasi
                    </span>
                    <div
                      className="text-2xl sm:text-3xl font-black text-sky-700 font-mono tabular-nums tracking-tight mt-0.5 break-all"
                      title={formatRupiah(saldoKasKoperasi)}
                    >
                      {formatRupiah(saldoKasKoperasi)}
                    </div>
                    <div className="text-[10px] text-slate-600 mt-0.5">
                      Kas Induk Operasional & Lembaga
                    </div>
                  </div>

                  {/* Aligned Ledger Breakdown */}
                  <div className="divide-y divide-slate-200/80 text-xs">
                    <div className="py-2.5 flex items-center justify-between gap-2 min-w-0">
                      <span className="text-slate-700 font-medium">Total Bersedekah</span>
                      <span className="font-bold text-rose-700 font-mono tabular-nums shrink-0">{formatRupiah(saldoSedekahTersedia)}</span>
                    </div>
                    <div className="py-2.5 flex items-center justify-between gap-2 min-w-0">
                      <div className="min-w-0">
                        <div className="text-slate-700 font-medium">Saldo Kas Operasional</div>
                        <div className="text-[10px] text-slate-500">Total Kas Koperasi - Total Bersedekah</div>
                      </div>
                      <span className="font-bold text-emerald-700 font-mono tabular-nums shrink-0">
                        {formatRupiah(Math.max(0, saldoKasKoperasi - saldoSedekahTersedia))}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex gap-2 pt-2 border-t border-[#082d23]/10">
                  <button
                    type="button"
                    onClick={() => openBukuKas('koperasi')}
                    className="flex-1 py-2 bg-white/90 hover:bg-white text-[#07261e] border border-[#082d23]/20 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-sm cursor-pointer"
                  >
                    <PlusCircle className="w-3.5 h-3.5 text-emerald-700" />
                    Input Kas Koperasi
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('zakat')}
                    className="flex-1 py-2 hws-navy-pattern-header hover:brightness-110 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-md cursor-pointer"
                  >
                    <HeartHandshake className="w-3.5 h-3.5 text-amber-300" />
                    Salurkan Zakat
                  </button>
                </div>
              </div>

              {/* Card 3: Kas Berbagi & Sedekah Koperasi */}
              <div className="hws-glass-card !border-rose-200 rounded-2xl sm:rounded-3xl p-4 sm:p-5 flex flex-col justify-between space-y-4 min-w-0 overflow-hidden">
                <div className="space-y-3">
                  <div className="flex items-center justify-between pb-3 border-b border-rose-200/80 gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="p-2 bg-rose-50 rounded-xl border border-rose-200 shrink-0">
                        <Heart className="w-5 h-5 text-rose-600 fill-rose-600/20 shrink-0" />
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-sm sm:text-base font-extrabold text-[#07261e] break-words">Kas Berbagi & Sedekah</h4>
                        <div className="text-[11px] text-rose-700 leading-tight truncate">
                          {namaSubuh}, {namaJumat} & {namaUmum}
                        </div>
                      </div>
                    </div>
                    <span className="text-[10px] font-bold uppercase tracking-wider bg-rose-100 text-rose-800 border border-rose-200 px-2 py-0.5 rounded shrink-0">
                      Sedekah
                    </span>
                  </div>

                  {/* Highlighted Total Row */}
                  <div className="py-2.5 px-3.5 hws-glass-subcard border-l-4 !border-l-rose-600 rounded-r-xl flex flex-col justify-center">
                    <span className="text-[10px] font-bold text-rose-700 uppercase tracking-wider">
                      Saldo Siap Disalurkan
                    </span>
                    <div
                      className="text-2xl sm:text-3xl font-black text-rose-700 font-mono tabular-nums tracking-tight mt-0.5 break-all"
                      title={formatRupiah(saldoSedekahTersedia)}
                    >
                      {formatRupiah(saldoSedekahTersedia)}
                    </div>
                    <div className="text-[10px] text-slate-600 mt-0.5">
                      Masuk {formatRupiah(totalSedekahMasuk)} • Disalurkan {formatRupiah(totalSedekahSalur)}
                    </div>
                  </div>

                  {/* Aligned Ledger Breakdown */}
                  <div className="divide-y divide-slate-200/80 text-xs">
                    <div className="py-2.5 flex items-center justify-between gap-2 min-w-0">
                      <span className="text-slate-700 font-medium truncate">{namaSubuh}</span>
                      <span className="font-bold text-amber-700 font-mono tabular-nums shrink-0">{formatRupiah(subuhSaldo)}</span>
                    </div>
                    <div className="py-2.5 flex items-center justify-between gap-2 min-w-0">
                      <span className="text-slate-700 font-medium truncate">{namaJumat}</span>
                      <span className="font-bold text-emerald-700 font-mono tabular-nums shrink-0">{formatRupiah(jumatSaldo)}</span>
                    </div>
                    <div className="py-2.5 flex items-center justify-between gap-2 min-w-0">
                      <span className="text-slate-700 font-medium truncate">{namaUmum}</span>
                      <span className="font-bold text-sky-700 font-mono tabular-nums shrink-0">{formatRupiah(umumSaldo)}</span>
                    </div>
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t border-rose-200/80">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setBerbagiInitialTab('konfirmasi');
                        setShowBerbagiModal(true);
                      }}
                      className="flex-1 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-sm cursor-pointer"
                    >
                      <Heart className="w-3.5 h-3.5 fill-current" />
                      <span>Kas Sedekah</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBerbagiInitialTab('salurkan');
                        setShowBerbagiModal(true);
                      }}
                      className="flex-1 py-2 bg-white/90 hover:bg-white text-amber-800 border border-amber-300 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-sm cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Salurkan</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setBerbagiInitialTab('laporan');
                      setShowBerbagiModal(true);
                    }}
                    className="w-full py-1.5 bg-white/90 hover:bg-white text-[#07261e] border border-[#082d23]/15 rounded-xl font-semibold text-[11px] flex items-center justify-center gap-1.5 transition-all shadow-sm cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3 h-3 text-emerald-700" />
                    <span>Laporan Mutasi Sedekah (PDF / Excel)</span>
                  </button>
                </div>
              </div>
            </div>

            {/* ================= PC & WEB OPERATIONAL ACTIVITY PANELS (hidden lg:grid) ================= */}
            <section aria-label="Ringkasan Operasional PC" className="hidden lg:grid grid-cols-2 gap-5">
              {/* Left: Pending Setoran Queue */}
              <div className="hws-glass-card rounded-2xl p-5 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between pb-3 border-b border-[#082d23]/10">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-sky-700" />
                      <h4 className="text-sm font-extrabold text-[#07261e]">Antrean Verifikasi Setoran</h4>
                    </div>
                    {!isLaporan && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('verifikasi')}
                        className="text-xs font-bold text-[#082d23] hover:underline cursor-pointer"
                      >
                        Buka Semua ({pendingDepositsCount}) ›
                      </button>
                    )}
                  </div>

                  {pendingDepositsCount === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-500">
                      Semua pengajuan setoran anggota telah diverifikasi. Tidak ada antrean menunggu.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200/80 mt-1">
                      {pendingDeposits.slice(0, 4).map((dep) => (
                        <div
                          key={dep.id}
                          onClick={() => !isLaporan && setActiveTab('verifikasi')}
                          className="py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-white/70 px-2 rounded-lg transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-[#07261e] truncate">{dep.memberNama}</div>
                            <div className="text-[11px] text-slate-600">
                              {dep.jenis.toUpperCase()} • {dep.metode}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-mono tabular-nums font-extrabold text-emerald-700">
                              {formatRupiah(dep.nominal)}
                            </div>
                            <div className="text-[10px] font-mono text-amber-700">
                              {dep.createdAt
                                ? new Date(dep.createdAt).toLocaleTimeString('id-ID', {
                                    timeZone: 'Asia/Jakarta',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                    hour12: false,
                                  }) + ' WIB'
                                : '-'}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Right: Top Tabungan Umum & Quick Directory */}
              <div className="hws-glass-card rounded-2xl p-5 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between pb-3 border-b border-[#082d23]/10">
                    <div className="flex items-center gap-2">
                      <Wallet className="w-4 h-4 text-sky-700" />
                      <h4 className="text-sm font-extrabold text-[#07261e]">Pemilik Simpanan Tabungan Umum</h4>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('tabungan_umum')}
                      className="text-xs font-bold text-sky-700 hover:underline cursor-pointer"
                    >
                      Lihat ({tabunganUmumMembersCount} Anggota) ›
                    </button>
                  </div>

                  {tabunganUmumMembersCount === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-500">
                      Belum ada anggota yang memiliki saldo Tabungan Umum saat ini.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200/80 mt-1">
                      {state.members
                        .filter((m) => (m.saldoUmum || 0) > 0)
                        .sort((a, b) => (b.saldoUmum || 0) - (a.saldoUmum || 0))
                        .slice(0, 4)
                        .map((mem) => (
                          <div
                            key={mem.id}
                            onClick={() => setActiveTab('tabungan_umum')}
                            className="py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-white/70 px-2 rounded-lg transition-colors cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-[#07261e] truncate">{mem.nama}</div>
                              <div className="text-[11px] font-mono text-slate-600">
                                {mem.nomorRekening || mem.nomorAnggota} • {mem.wilayah}
                              </div>
                            </div>
                            <div className="font-mono tabular-nums font-extrabold text-sky-700 shrink-0">
                              {formatRupiah(mem.saldoUmum)}
                            </div>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </div>
            </section>

          </>
        ) : activeTab === 'verifikasi' ? (
          <MemberVerificationView
            state={state}
            updateState={updateState}
            currentAdmin={currentAdmin}
            onBackToDashboard={() => setActiveTab('dashboard')}
            pendingAnggotaTetapCount={pendingAnggotaTetapCount}
            onOpenAnggotaTetapVerification={() => {
              setSettingSubModal('anggota_tetap');
              setShowSettings(true);
            }}
          />
        ) : activeTab === 'anggota' ? (
          <MemberListView
            state={state}
            updateState={updateState}
            currentAdmin={currentAdmin}
            onBackToDashboard={() => setActiveTab('dashboard')}
          />
        ) : activeTab === 'kas' ? (
          <BukuKasView
            state={state}
            updateState={updateState}
            currentAdmin={currentAdmin}
            initialKasTab={initialKasTab}
          />
        ) : activeTab === 'penyesuaian_saldo' ? (
          <ErrorBoundary fallbackTitle="Menu Penyesuaian Saldo">
            <PenyesuaianSaldoView
              state={state}
              updateState={updateState}
              currentAdmin={currentAdmin}
            />
          </ErrorBoundary>
        ) : activeTab === 'zakat' ? (
          <ZakatQurbanView
            state={state}
            updateState={updateState}
            currentAdmin={currentAdmin}
          />
        ) : activeTab === 'surat' ? (
          <SuratMenyuratView
            state={state}
            updateState={updateState}
            currentAdmin={currentAdmin}
          />
        ) : activeTab === 'chat' ? (
          <ChatOnlineView
            state={state}
            updateState={updateState}
            currentAdmin={currentAdmin}
          />
        ) : activeTab === 'tabungan_umum' ? (
          <TabunganUmumView
            state={state}
            currentAdmin={currentAdmin}
          />
        ) : null}
          </main>
        </div>
      </div>

      {/* ================= SETTING MODAL ================= */}
      {showSettings && (
        <SettingModal
          state={state}
          updateState={updateState}
          currentAdmin={currentAdmin}
          initialSubModal={settingSubModal}
          onClose={() => {
            setShowSettings(false);
            setSettingSubModal(null);
          }}
          onLogout={onLogout}
        />
      )}

      {/* ================= MODAL INSTALASI APLIKASI ================= */}
      <InstallAppModal
        isOpen={showInstallModal}
        onClose={() => setShowInstallModal(false)}
      />

      {/* ================= ORCAS POLICY ENGINE CONFIRMATION MODAL (MOBILE & PC) ================= */}
      {orcasConfirmation?.isOpen && (
        <div className="fixed inset-0 z-50 bg-[#041d17]/55 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white/92 backdrop-blur-2xl border border-white text-[#07261e] w-full max-w-md rounded-3xl p-5 shadow-2xl">
            <div className="flex items-center gap-3 pb-3 border-b border-[#082d23]/10 mb-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 border border-amber-200 flex items-center justify-center font-black">
                <Shield className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-xs font-black text-amber-800 uppercase tracking-wider">
                  Orcas Policy Engine SDK
                </h4>
                <div className="text-[11px] text-[#07261e] font-bold">
                  Konfirmasi Kebijakan Keamanan Sistem
                </div>
              </div>
            </div>

            <div className="p-3 hws-glass-subcard rounded-2xl space-y-2 mb-4">
              <div className="text-[11px] font-bold text-[#07261e]">
                Orcas policy engine requires confirmation for this tool call, please approve or reject
              </div>
              <div className="text-[10px] text-slate-600">
                Aksi: <span className="text-[#082d23] font-semibold">{orcasConfirmation.actionName}</span>
              </div>
              <div className="text-[10px] text-slate-600">
                Keterangan: <span className="text-slate-800">{orcasConfirmation.details}</span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  orcasConfirmation.onReject?.();
                  setOrcasConfirmation(null);
                }}
                className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-all cursor-pointer"
              >
                Reject (Tolak)
              </button>
              <button
                type="button"
                onClick={() => {
                  orcasConfirmation.onApprove?.();
                  setOrcasConfirmation(null);
                }}
                className="flex-1 py-2.5 rounded-xl hws-navy-pattern-header hover:brightness-110 text-white font-black text-xs shadow-lg transition-all cursor-pointer"
              >
                Approve (Setujui)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL MENU BERBAGI (REQ 2: SEDEKAH SUBUH, JUMAT, UMUM & LAPORAN) ================= */}
      <MenuBerbagiModal
        isOpen={showBerbagiModal}
        onClose={() => setShowBerbagiModal(false)}
        state={state}
        updateState={updateState}
        currentAdmin={currentAdmin}
        initialTab={berbagiInitialTab}
        onBackToDashboard={() => setActiveTab('dashboard')}
      />

      {/* ================= MODAL HAPUS TRANSAKSI & RESET MUTASI ANGGOTA ================= */}
      {showHapusTxModal && (isSuperAdmin || isApproval || isWriter) && (
        <HapusTransaksiAnggotaModal
          state={state}
          updateState={updateState}
          currentAdmin={currentAdmin}
          initialWilayah="semua"
          initialMemberId="semua"
          onClose={() => setShowHapusTxModal(false)}
        />
      )}
    </div>
  );
};
