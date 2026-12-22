import React, { useState, useRef, useEffect, useCallback } from 'react';
import { AppState, MemberUser, MemberTransaction, KasEntry, MemberNotificationPreferences } from '../types';
import { formatRupiah, applyAuthoritativeServerState, createAuditLog, fetchStateFromServer, getWibDateStr, getWibTimeStr, triggerBrowserNotification, playNotificationSound, requestNotificationPermission, getHasHydratedRemoteState, getUnifiedSedekahList, isMemberBiodataIncomplete, filterAndDeduplicateMemberTransactions } from '../lib/storage';
import { LogoHws } from '../lib/logo';
import { initFCM, cleanupFCM } from '../lib/fcm';
import { sendTestDevicePush } from '../lib/firebase-init';
import { syncDeviceAppBadge } from '../lib/appBadge';
import {
  DEFAULT_MEMBER_NOTIFICATION_PREFS,
  NotificationCategoryKey,
  getMemberNotificationPreferences,
  isNotificationAllowedForMember,
  saveMemberNotificationPreferencesLocal,
} from '../lib/notificationPrefs';
import { MemberVerificationView } from './MemberVerificationView';
import { MutasiRekeningView } from './MutasiRekeningView';
import { ZakatQurbanView } from './ZakatQurbanView';
import { SuratMenyuratView } from './SuratMenyuratView';
import { ChatOnlineView } from './ChatOnlineView';
import { SettingModal } from './SettingModal';
import { KtaDigitalModal } from './KtaDigitalModal';
import { InstallAppModal } from './InstallAppModal';
import { MenuBerbagiModal } from './MenuBerbagiModal';
import { BiometricPolicyModal } from './BiometricPolicyModal';
import { AnggotaTetapView } from './AnggotaTetapView';
import {
  getMemberMonthlyKewajibanStatus,
  isMemberAllowedOpenAnggotaTetap,
  isMemberAnggotaTetapAktif,
} from '../lib/anggotaTetap';
import {
  CreditCard,
  ArrowUpRight,
  User,
  FileText,
  HeartHandshake,
  Heart,
  Mail,
  MessageSquare,
  Settings,
  Copy,
  ChevronLeft,
  Lock,
  Unlock,
  CheckCircle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowRight,
  X,
  AlertCircle,
  ShieldCheck,
  Building,
  Smartphone,
  TrendingUp,
  Eye,
  EyeOff,
  Fingerprint,
  ChevronRight,
  LogOut,
  Home,
  Bell,
  BellRing,
  SlidersHorizontal,
  Sparkles,
  Wallet,
  Palette,
  Award,
} from 'lucide-react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';

interface MemberDashboardProps {
  state: AppState;
  updateState: (updater: (prev: AppState) => AppState) => Promise<void>;
  member: MemberUser;
  onLogout: (reason?: string) => void;
}

export const MemberDashboard: React.FC<MemberDashboardProps> = ({
  state,
  updateState,
  member,
  onLogout,
}) => {
  // Sync member with latest state in case balance updated in real-time
  const currentMember = state.members.find((m) => m.id === member.id) || member;

  const [activeMenu, setActiveMenu] = useState<
    'dashboard' | 'setoran' | 'kta' | 'mutasi' | 'zakat' | 'surat' | 'chat' | 'anggota_tetap'
  >(() => {
    if (typeof window === 'undefined') return 'dashboard';
    const menuParam = new URLSearchParams(window.location.search).get('menu');
    const validMenus = new Set(['dashboard', 'setoran', 'kta', 'mutasi', 'zakat', 'surat', 'chat', 'anggota_tetap']);
    return menuParam && validMenus.has(menuParam) ? (menuParam as any) : 'dashboard';
  });

  const [showSettings, setShowSettings] = useState(false);
  const [settingsInitialSubModal, setSettingsInitialSubModal] = useState<null | 'edit_profile' | 'tema_tampilan'>(null);
  const [showKtaModal, setShowKtaModal] = useState(false);
  const [showInstallModal, setShowInstallModal] = useState(false);
  const [copiedRekening, setCopiedRekening] = useState(false);

  // Transfer Sesama Anggota State (Req 3: Konfirmasi sebelum memasukkan PIN)
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [tfStep, setTfStep] = useState<'input' | 'confirm' | 'pin'>('input');
  const [tfTargetRek, setTfTargetRek] = useState('');
  const [tfNominal, setTfNominal] = useState('');
  const [tfCatatan, setTfCatatan] = useState('');
  const [tfPin, setTfPin] = useState('');
  const [tfError, setTfError] = useState('');
  const [tfSuccess, setTfSuccess] = useState('');

  // Requirement A.8: Ganti PIN 6-digit saat transfer
  const [showChangePinInTransfer, setShowChangePinInTransfer] = useState(false);
  const [pinChangePassword, setPinChangePassword] = useState('');
  const [pinChangeNewPin, setPinChangeNewPin] = useState('');
  const [pinChangeConfirmPin, setPinChangeConfirmPin] = useState('');
  const [pinChangeMsg, setPinChangeMsg] = useState('');

  // Tarik Tabungan (Umum / Pokok) State
  const [showTarikModal, setShowTarikModal] = useState(false);
  const [tarikJenisTabungan, setTarikJenisTabungan] = useState<'umum' | 'pokok'>('umum');
  const [tarikNominal, setTarikNominal] = useState('');
  const [tarikCatatan, setTarikCatatan] = useState('');
  const [tarikPin, setTarikPin] = useState('');
  const [tarikError, setTarikError] = useState('');
  const [showBerbagiModal, setShowBerbagiModal] = useState(false);
  const [showBiometricPolicyModal, setShowBiometricPolicyModal] = useState(false);

  // Req 6: Grafik pada anggota dapat di hide atau di lihat
  const [showGrafik, setShowGrafik] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('hws_member_show_grafik');
      return saved !== null ? saved === 'true' : true;
    }
    return true;
  });

  // Req 3C: Saldo Sedekah Anggota & Total Kas Sedekah Koperasi (Realtime Online)
  const sedekahList = getUnifiedSedekahList(state);
  const totalSedekahPenerimaan = sedekahList
    .filter((e) => e.tipe === 'penerimaan' && e.status === 'approved')
    .reduce((s, e) => s + e.nominal, 0);
  const totalSedekahPenyaluran = sedekahList
    .filter((e) => e.tipe === 'penyaluran' && e.status === 'approved')
    .reduce((s, e) => s + e.nominal, 0);
  const totalKasSedekahTersedia = Math.max(0, totalSedekahPenerimaan - totalSedekahPenyaluran);

  const memberApprovedSedekah = sedekahList
    .filter(
      (e) =>
        (e.donaturMemberId === currentMember.id ||
          (e.donaturNama && e.donaturNama.toLowerCase() === currentMember.nama.toLowerCase())) &&
        e.tipe === 'penerimaan' &&
        e.status === 'approved'
    )
    .reduce((s, e) => s + e.nominal, 0);

  const memberDisbursedAllocation = totalSedekahPenerimaan > 0
    ? Math.round(memberApprovedSedekah * Math.min(1, totalSedekahPenyaluran / totalSedekahPenerimaan))
    : 0;
  const memberSaldoSedekah = Math.max(0, memberApprovedSedekah - memberDisbursedAllocation);

  const [backToast, setBackToast] = useState<string | null>(null);
  const [unreadSystemAlerts, setUnreadSystemAlerts] = useState(0);
  const [showNotifPanel, setShowNotifPanel] = useState(false);
  const [notifPrefs, setNotifPrefs] = useState<MemberNotificationPreferences>(() =>
    getMemberNotificationPreferences(currentMember.id, currentMember)
  );
  const [prefsSavedBanner, setPrefsSavedBanner] = useState<string | null>(null);
  const [isBellShaking, setIsBellShaking] = useState(false);
  const [bellShakeKey, setBellShakeKey] = useState(0);
  const bellShakeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasSeededMemberBellRef = useRef(false);
  const prevMemberBadgeCountRef = useRef(0);

  const triggerMemberBellShake = React.useCallback(() => {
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

  // Sinkronkan preferensi notifikasi anggota dari state server/Firestore ke state lokal & localStorage
  useEffect(() => {
    if (currentMember.notificationPreferences) {
      const merged = saveMemberNotificationPreferencesLocal(
        currentMember.id,
        currentMember.notificationPreferences
      );
      setNotifPrefs(merged);
    } else {
      setNotifPrefs(getMemberNotificationPreferences(currentMember.id, currentMember));
    }
  }, [currentMember.id, currentMember.notificationPreferences]);

  const handleSaveNotifPrefs = async (nextPrefs: MemberNotificationPreferences, label?: string) => {
    const stamped: MemberNotificationPreferences = {
      ...nextPrefs,
      updatedAt: new Date().toISOString(),
    };
    const normalized = saveMemberNotificationPreferencesLocal(currentMember.id, stamped);
    setNotifPrefs(normalized);
    setPrefsSavedBanner(label || 'Preferensi notifikasi tersimpan & disinkronkan.');
    setTimeout(() => setPrefsSavedBanner(null), 2600);

    try {
      await updateState((prev) => ({
        ...prev,
        members: (prev.members || []).map((m) =>
          m.id === currentMember.id
            ? {
                ...m,
                notificationPreferences: normalized,
                updatedAt: new Date().toISOString(),
              }
            : m
        ),
      }));
    } catch {}
  };

  const handleToggleNotifCategory = (key: NotificationCategoryKey) => {
    const nextPrefs: MemberNotificationPreferences = {
      ...notifPrefs,
      [key]: !notifPrefs[key],
    };
    handleSaveNotifPrefs(nextPrefs);
  };

  const handleTestMemberBellAndNotif = () => {
    playNotificationSound('deposit');
    triggerMemberBellShake();
    triggerBrowserNotification(
      '🔔 Tes Lonceng Notifikasi Anggota HWS',
      'Preferensi kategori notifikasi & animasi lonceng aktif dengan normal.',
      () => setShowNotifPanel(true)
    );
    window.dispatchEvent(
      new CustomEvent('hws:realtime_notification', {
        detail: {
          id: `member-bell-test-${Date.now()}`,
          recipientId: currentMember.id,
          type: notifPrefs.transaksiPenting
            ? 'setoran_verified'
            : notifPrefs.chatAdmin
            ? 'chat'
            : notifPrefs.suratMasuk
            ? 'surat_baru'
            : 'info',
          title: '🔔 Tes Notifikasi Anggota Berhasil',
          body: 'Lonceng bergetar & notifikasi sesuai kategori pilihan Anda aktif.',
          url: '/?menu=dashboard',
        },
      })
    );
  };

  const [memberToasts, setMemberToasts] = useState<Array<{
    id: string;
    title: string;
    message: string;
    type: string;
    timestamp: string;
    action?: () => void;
  }>>([]);
  const hasSeededChatRef = useRef(false);
  const seenAdminChatIdsRef = useRef<Set<string>>(new Set());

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
      setBackToast(null);
      onLogout('Anda telah berhasil keluar dari akun (3x klik tombol kembali).');
    } else if (backClicksRef.current === 2) {
      setBackToast('Klik 1x lagi untuk keluar / logout dari akun Anda.');
      setTimeout(() => setBackToast(null), 3000);
    } else {
      // 1x click: Kembali ke menu sebelumnya (dashboard) tanpa menampilkan note (Req 2)
      setActiveMenu('dashboard');
    }
  };

  useEffect(() => {
    const onAppBack = (e: Event) => {
      if (e.defaultPrevented) return;
      if (showNotifPanel) {
        setShowNotifPanel(false);
      } else if (showSettings) {
        setShowSettings(false);
      } else if (showBerbagiModal) {
        setShowBerbagiModal(false);
      } else if (showTransferModal) {
        setShowTransferModal(false);
      } else if (showTarikModal) {
        setShowTarikModal(false);
      } else if (showKtaModal) {
        setShowKtaModal(false);
      } else if (activeMenu !== 'dashboard') {
        setActiveMenu('dashboard');
      }
    };
    window.addEventListener('app:back_press', onAppBack);
    return () => window.removeEventListener('app:back_press', onAppBack);
  }, [showNotifPanel, showSettings, showBerbagiModal, showTransferModal, showTarikModal, showKtaModal, activeMenu]);

  // Auto-lookup recipient for transfer (Req 2: Transfer sesama anggota terkirim akurat)
  const cleanTargetQuery = tfTargetRek.trim().toLowerCase();
  const cleanDigits = cleanTargetQuery.replace(/\D/g, '');
  const targetMemberRecipient = cleanTargetQuery
    ? state.members.find(
        (m) =>
          m.id !== currentMember.id &&
          (m.nomorRekening.toLowerCase() === cleanTargetQuery ||
            (cleanDigits.length >= 4 && m.nomorRekening.replace(/\D/g, '') === cleanDigits) ||
            m.nomorAnggota.toLowerCase() === cleanTargetQuery ||
            m.nama.toLowerCase() === cleanTargetQuery ||
            m.nama.toLowerCase().includes(cleanTargetQuery) ||
            (cleanDigits.length >= 4 && m.nomorRekening.replace(/\D/g, '').includes(cleanDigits)) ||
            (cleanDigits.length >= 4 && m.whatsapp.replace(/\D/g, '').includes(cleanDigits)))
      )
    : null;

  // Total Simpanan Keseluruhan
  const totalSimpanan =
    currentMember.saldoPokok +
    currentMember.saldoZakatFitrah +
    currentMember.saldoQurban +
    currentMember.saldoUmum;

  // Unread messages count for member
  const unreadChatCount = state.chatMessages.filter(
    (m) => m.memberId === currentMember.id && m.senderType === 'admin' && !m.isReadByMember
  ).length;

  // Unread surat count for member (Req 5: ada notifikasi angka jika belum dibaca, hilangkan jika sudah terbaca)
  const unreadSuratCount = state.suratList.filter((s) => {
    const isTarget = s.tujuanTipe === 'semua' || s.targetMemberId === currentMember.id;
    if (!isTarget) return false;
    const readList = s.readByMemberIds || [];
    return !readList.includes(currentMember.id);
  }).length;

  const unreadMemberNotificationsList = (state.notifications || []).filter((n) => {
    if (!n || n.read || n.isRead) return false;
    if (n.recipientId !== currentMember.id && n.recipientId !== 'all') return false;
    return isNotificationAllowedForMember(n.type, currentMember.id, notifPrefs);
  });
  const unreadMemberNotificationsCount = unreadMemberNotificationsList.length;

  // Anggota Tetap: Status akses Menu 11 & Notifikasi Kewajiban Bulanan (HANYA untuk Anggota Tetap)
  const anggotaTetapAccess = isMemberAllowedOpenAnggotaTetap(currentMember, state);
  const isMemberTetapAktif = isMemberAnggotaTetapAktif(currentMember);
  const monthlyKewajibanStatus = getMemberMonthlyKewajibanStatus(currentMember, state);
  const hasKewajibanReminder =
    monthlyKewajibanStatus.applicable && !monthlyKewajibanStatus.isFulfilled;

  // Picu notifikasi pengingat kewajiban bulanan 1x per hari khusus bagi Anggota Tetap
  useEffect(() => {
    if (!hasKewajibanReminder) return;
    if (typeof window === 'undefined') return;
    const todayStr = getWibDateStr(new Date());
    const storageKey = `hws_at_kw_notif_${currentMember.id}_${monthlyKewajibanStatus.monthStr}_${todayStr}`;
    try {
      if (localStorage.getItem(storageKey)) return;
      localStorage.setItem(storageKey, '1');
    } catch {}
    const title = '⏰ Pengingat Kewajiban Bulanan Anggota Tetap';
    const body = `Tabungan kewajiban bulan ${monthlyKewajibanStatus.monthLabel} masih kurang ${formatRupiah(monthlyKewajibanStatus.remaining)} dari target ${formatRupiah(monthlyKewajibanStatus.target)}.`;
    playNotificationSound('deposit');
    triggerBrowserNotification(title, body, () => setActiveMenu('setoran'), `hws-kw-${monthlyKewajibanStatus.monthStr}`);
  }, [
    hasKewajibanReminder,
    currentMember.id,
    monthlyKewajibanStatus.monthStr,
    monthlyKewajibanStatus.monthLabel,
    monthlyKewajibanStatus.remaining,
    monthlyKewajibanStatus.target,
  ]);

  const markMemberNotificationsRead = useCallback(
    async (types?: string[]) => {
      const hasUnread = unreadMemberNotificationsList.some((n) =>
        types ? types.includes(String(n.type || '')) : true
      );
      if (!hasUnread) return;
      try {
        fetch('/api/notifications/read', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            memberId: currentMember.id,
            ...(types ? { types } : { markAll: true }),
          }),
        }).catch(() => {});
      } catch {}
      await updateState((prev) => ({
        ...prev,
        notifications: (prev.notifications || []).map((n) => {
          if (!n || n.read || n.isRead) return n;
          const belongs = n.recipientId === currentMember.id || n.recipientId === 'all';
          if (!belongs) return n;
          if (types && !types.includes(String(n.type || ''))) return n;
          return { ...n, read: true, isRead: true };
        }),
      }));
    },
    [currentMember.id, unreadMemberNotificationsList, updateState]
  );

  // Initialize FCM and listen for real-time notifications (Req 1 & 5)
  useEffect(() => {
    requestNotificationPermission().catch(() => {});
    initFCM(currentMember.id, 'member').catch(() => {});

    const handleNotifEvent = (e: any) => {
      const notif = e.detail;
      if (!notif) return;
      if (notif.recipientId === currentMember.id || notif.recipientId === 'all') {
        if (!isNotificationAllowedForMember(notif.type, currentMember.id)) {
          return;
        }
        triggerMemberBellShake();
        if (notif.type !== 'surat_baru' && notif.type !== 'chat') {
          const alreadyPersisted = (state.notifications || []).some(
            (n) => n && n.id === notif.id && !n.read && !n.isRead
          );
          if (!alreadyPersisted) {
            setUnreadSystemAlerts((c) => c + 1);
          }
        }
      }
    };

    const handleNavigateFromNotif = (e: Event) => {
      const detail = (e as CustomEvent)?.detail || {};
      const type = String(detail.type || '');
      const url = String(detail.url || '');
      if (type === 'surat_baru' || url.includes('menu=surat')) {
        setActiveMenu('surat');
      } else if (type === 'chat' || url.includes('menu=chat')) {
        setActiveMenu('chat');
      } else if (type === 'setoran_verified' || type === 'mutasi_baru' || url.includes('menu=mutasi')) {
        setActiveMenu('mutasi');
      }
      setUnreadSystemAlerts(0);
    };

    window.addEventListener('hws:realtime_notification', handleNotifEvent);
    window.addEventListener('hws:navigate_from_notification', handleNavigateFromNotif);
    return () => {
      window.removeEventListener('hws:realtime_notification', handleNotifEvent);
      window.removeEventListener('hws:navigate_from_notification', handleNavigateFromNotif);
      cleanupFCM();
    };
  }, [currentMember.id, triggerMemberBellShake, state.notifications]);

  // Trigger notifikasi perangkat saat ada pesan chat baru dari Admin setelah hidrasi awal selesai
  useEffect(() => {
    const memberAdminChats = state.chatMessages.filter(
      (m) => m.memberId === currentMember.id && m.senderType === 'admin' && !m.isReadByMember
    );

    if (!getHasHydratedRemoteState()) {
      seenAdminChatIdsRef.current = new Set(memberAdminChats.map((m) => m.id));
      return;
    }

    if (!hasSeededChatRef.current) {
      hasSeededChatRef.current = true;
      seenAdminChatIdsRef.current = new Set(memberAdminChats.map((m) => m.id));
      return;
    }

    const newlyArrived = memberAdminChats.filter((m) => !seenAdminChatIdsRef.current.has(m.id));
    if (newlyArrived.length > 0 && activeMenu !== 'chat' && notifPrefs.chatAdmin) {
      playNotificationSound('chat');
      newlyArrived.forEach((msg) => {
        const title = `💬 Pesan dari ${msg.senderNama || 'Admin Koperasi HWS'}`;
        const body = msg.pesan || 'Ada pesan balasan baru dari pengurus.';
        triggerBrowserNotification(
          title,
          body,
          () => setActiveMenu('chat'),
          `hws-chat-${msg.id}`
        );
        window.dispatchEvent(
          new CustomEvent('hws:realtime_notification', {
            detail: {
              id: `notif-chat-${msg.id}`,
              recipientId: currentMember.id,
              type: 'chat',
              title,
              body,
              url: '/?menu=chat',
              data: { memberId: currentMember.id, messageId: msg.id },
            },
          })
        );
      });
    }
    memberAdminChats.forEach((m) => seenAdminChatIdsRef.current.add(m.id));
  }, [state.chatMessages, currentMember.id, activeMenu, notifPrefs.chatAdmin]);

  // Reset unreadSystemAlerts & tandai notifikasi approval terbaca saat member membuka menu mutasi / surat / chat
  useEffect(() => {
    if (activeMenu === 'mutasi') {
      setUnreadSystemAlerts(0);
      markMemberNotificationsRead(['setoran_verified', 'mutasi_baru', 'info']).catch(() => {});
    } else if (activeMenu === 'surat' || activeMenu === 'chat') {
      setUnreadSystemAlerts(0);
    }
  }, [activeMenu, markMemberNotificationsRead]);

  // Sinkronkan total notifikasi belum terbaca anggota (sesuai preferensi) ke badge ikon device & animasi lonceng
  const totalMemberBadgeCount =
    (notifPrefs.chatAdmin ? unreadChatCount : 0) +
    (notifPrefs.suratMasuk ? unreadSuratCount : 0) +
    Math.max(unreadMemberNotificationsCount, unreadSystemAlerts) +
    (hasKewajibanReminder ? 1 : 0);

  useEffect(() => {
    syncDeviceAppBadge(totalMemberBadgeCount);
    if (!getHasHydratedRemoteState()) {
      prevMemberBadgeCountRef.current = totalMemberBadgeCount;
      return;
    }
    if (!hasSeededMemberBellRef.current) {
      hasSeededMemberBellRef.current = true;
      prevMemberBadgeCountRef.current = totalMemberBadgeCount;
      return;
    }
    if (totalMemberBadgeCount > prevMemberBadgeCountRef.current) {
      triggerMemberBellShake();
    }
    prevMemberBadgeCountRef.current = totalMemberBadgeCount;
  }, [totalMemberBadgeCount, triggerMemberBellShake]);

  const handleCopyRekening = () => {
    navigator.clipboard?.writeText(currentMember.nomorRekening);
    setCopiedRekening(true);
    setTimeout(() => setCopiedRekening(false), 2000);
  };

  // Step 1 -> Step 2: Konfirmasi Rincian Sebelum Masukkan PIN (Req 3)
  const handleProceedToConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setTfError('');
    if (!targetMemberRecipient) {
      setTfError('Nomor Rekening / Anggota tujuan tidak ditemukan.');
      return;
    }

    const amount = Number(tfNominal);
    if (!amount || amount <= 0) {
      setTfError('Nominal transfer harus lebih dari Rp 0.');
      return;
    }

    if (amount > currentMember.saldoUmum) {
      setTfError(`Saldo Tabungan Umum tidak mencukupi (Tersedia: ${formatRupiah(currentMember.saldoUmum)}).`);
      return;
    }

    setTfStep('confirm');
  };

  // Handle Transfer Sesama Anggota (Step 3: Kirim setelah PIN diverifikasi)
  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTfError('');
    setTfSuccess('');

    if (!targetMemberRecipient) {
      setTfError('Nomor Rekening / Anggota tujuan tidak ditemukan.');
      return;
    }

    const amount = Number(tfNominal);
    if (!amount || amount <= 0) {
      setTfError('Nominal transfer harus lebih dari Rp 0.');
      return;
    }

    if (amount > currentMember.saldoUmum) {
      setTfError(`Saldo Tabungan Umum tidak mencukupi (Tersedia: ${formatRupiah(currentMember.saldoUmum)}).`);
      return;
    }

    // Validate PIN Transaksi
    const validPin = currentMember.pinTransaksi || '123456';
    if (tfPin !== validPin) {
      setTfError('PIN Transaksi salah.');
      return;
    }

    const now = new Date();
    const tgl = getWibDateStr(now);
    const jam = getWibTimeStr(now, false);
    const refId = `TF-${Date.now().toString().slice(-6)}`;

    // 1. Transaction for Sender (Keluar / DB)
    const txSender: MemberTransaction = {
      id: `tx-tf-send-${Date.now()}`,
      memberId: currentMember.id,
      tanggal: tgl,
      jam,
      keterangan: `Transfer ke Rek ${targetMemberRecipient.nomorRekening} a/n ${targetMemberRecipient.nama}${tfCatatan ? ' - ' + tfCatatan : ''}`,
      cbg: `KCP ${currentMember.wilayah.toUpperCase()}`,
      tipe: 'keluar',
      nominal: amount,
      saldoSetelah: currentMember.saldoUmum - amount,
      kategori: 'umum',
      referensiId: refId,
    };

    // 2. Transaction for Recipient (Masuk / CR)
    const txReceiver: MemberTransaction = {
      id: `tx-tf-rcv-${Date.now() + 1}`,
      memberId: targetMemberRecipient.id,
      tanggal: tgl,
      jam,
      keterangan: `Transfer dari Rek ${currentMember.nomorRekening} a/n ${currentMember.nama}${tfCatatan ? ' - ' + tfCatatan : ''}`,
      cbg: `KCP ${targetMemberRecipient.wilayah.toUpperCase()}`,
      tipe: 'masuk',
      nominal: amount,
      saldoSetelah: targetMemberRecipient.saldoUmum + amount,
      kategori: 'umum',
      referensiId: refId,
    };

    // Kirim transfer SEKALI lewat endpoint otoritatif /api/transfer agar saldo pengirim & penerima tidak terpotong ganda
    let processedRef = refId;
    let transferredViaServer = false;
    try {
      const res = await fetch('/api/transfer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          senderId: currentMember.id,
          targetRek: targetMemberRecipient.nomorRekening,
          nominal: amount,
          catatan: tfCatatan,
          pin: tfPin,
          refId,
          txSenderId: txSender.id,
          txReceiverId: txReceiver.id,
        }),
      });

      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        transferredViaServer = true;
        if (data.refId) processedRef = data.refId;
        if (data.state) {
          applyAuthoritativeServerState(data.state);
        }
      } else if (res.status >= 400 && res.status < 500 && data?.error) {
        setTfError(data.error);
        return;
      }
    } catch (apiErr: any) {
      console.warn('Backend transfer notice:', apiErr);
    }

    // Fallback lokal hanya apabila server offline/tidak terjangkau
    if (!transferredViaServer) {
      await updateState((prev) => {
        const updatedMembers = prev.members.map((m) => {
          if (m.id === currentMember.id) {
            return { ...m, saldoUmum: (Number(m.saldoUmum) || 0) - amount };
          }
          if (m.id === targetMemberRecipient.id) {
            return { ...m, saldoUmum: (Number(m.saldoUmum) || 0) + amount };
          }
          return m;
        });

        return {
          ...prev,
          members: updatedMembers,
          memberTransactions: [txSender, txReceiver, ...(prev.memberTransactions || [])],
        };
      });
    }

    setTfSuccess(`✓ Transfer ${formatRupiah(amount)} ke ${targetMemberRecipient.nama} (${targetMemberRecipient.nomorRekening}) berhasil terkirim! Ref: ${processedRef}`);
    setTimeout(() => {
      setShowTransferModal(false);
      setTfStep('input');
      setTfTargetRek('');
      setTfNominal('');
      setTfCatatan('');
      setTfPin('');
      setTfSuccess('');
    }, 2000);
  };

  // Requirement A.8: Proses pergantian PIN 6 digit saat transfer
  const handleChangePinInTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinChangeMsg('');

    if (pinChangePassword !== currentMember.password) {
      setPinChangeMsg('Password login Anda tidak cocok.');
      return;
    }

    if (!pinChangeNewPin || pinChangeNewPin.length !== 6 || !/^\d{6}$/.test(pinChangeNewPin)) {
      setPinChangeMsg('PIN baru harus 6 digit angka.');
      return;
    }

    if (pinChangeNewPin !== pinChangeConfirmPin) {
      setPinChangeMsg('Konfirmasi PIN baru tidak sesuai.');
      return;
    }

    await updateState((prev) => ({
      ...prev,
      members: prev.members.map((m) =>
        m.id === currentMember.id ? { ...m, pinTransaksi: pinChangeNewPin } : m
      ),
      auditLogs: [
        createAuditLog(
          { id: currentMember.id, nama: currentMember.nama, role: 'admin_read' } as any,
          'Ganti PIN Transaksi',
          `Anggota ${currentMember.nama} berhasil mengganti PIN transaksi 6 digit saat proses transfer`
        ),
        ...prev.auditLogs,
      ],
    }));

    setTfPin(pinChangeNewPin);
    setPinChangeMsg('✓ PIN transaksi 6-digit berhasil diganti!');
    setTimeout(() => {
      setShowChangePinInTransfer(false);
      setPinChangePassword('');
      setPinChangeNewPin('');
      setPinChangeConfirmPin('');
      setPinChangeMsg('');
    }, 1200);
  };

  // Handle Penarikan Tabungan (Umum / Pokok)
  const handleTarikSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTarikError('');

    if (currentMember.status === 'dibekukan') {
      setTarikError('Akun Anda sedang dibekukan oleh pengurus koperasi. Penarikan saldo tidak diizinkan.');
      return;
    }

    const amount = Number(tarikNominal);
    if (!amount || amount <= 0) {
      setTarikError('Nominal penarikan harus lebih dari Rp 0.');
      return;
    }

    const availableBalance = tarikJenisTabungan === 'pokok' ? currentMember.saldoPokok : currentMember.saldoUmum;
    const labelTabungan = tarikJenisTabungan === 'pokok' ? 'Simpanan Wajib' : 'Tabungan Umum';

    if (tarikJenisTabungan === 'pokok' && currentMember.isPokokLocked) {
      setTarikError('Penarikan Simpanan Wajib sedang dikunci oleh Koperasi. Pembukaan kunci harus diajukan oleh Admin Write dan disahkan oleh Admin Approval.');
      return;
    }

    if (amount > availableBalance) {
      setTarikError(`Saldo ${labelTabungan} tidak mencukupi (Tersedia: ${formatRupiah(availableBalance)}).`);
      return;
    }

    // Pemisahan Wewenang (Two-Factor Protection): Penarikan Dana WAJIB memasukkan PIN Transaksi 6 digit
    const validPin = currentMember.pinTransaksi || '123456';
    if (!tarikPin || tarikPin.length !== 6 || tarikPin !== validPin) {
      setTarikError('PIN Transaksi 6 digit salah atau belum lengkap. Silakan masukkan PIN yang benar.');
      return;
    }

    const now = new Date();
    const tgl = getWibDateStr(now);
    const jam = getWibTimeStr(now, false);
    const ket = `Tarikan ${labelTabungan} ${currentMember.nama}${tarikCatatan ? ' - ' + tarikCatatan : ''}`;

    const refTarikId = `TRK-${Date.now().toString().slice(-6)}`;

    const newTx: MemberTransaction = {
      id: `tx-tarik-${Date.now()}`,
      memberId: currentMember.id,
      tanggal: tgl,
      jam,
      keterangan: ket,
      cbg: `KCP ${currentMember.wilayah.toUpperCase()}`,
      tipe: 'keluar',
      nominal: amount,
      saldoSetelah: availableBalance - amount,
      kategori: tarikJenisTabungan === 'pokok' ? 'pokok' : 'umum',
      referensiId: refTarikId,
    };

    const newKas: KasEntry = {
      id: `kas-tarik-${Date.now()}`,
      bukuKas: 'anggota',
      tanggal: tgl,
      jam,
      kategori: `Penarikan ${labelTabungan}`,
      keterangan: ket,
      namaPenerima: currentMember.nama,
      memberId: currentMember.id,
      referensiId: refTarikId,
      tipe: 'keluar',
      nominal: amount,
      saldoKasSetelah: 0,
      inputBy: currentMember.nama,
      status: 'approved',
      createdAt: now.toISOString(),
    };

    await updateState((prev) => {
      const updatedMembers = prev.members.map((m) => {
        if (m.id !== currentMember.id) return m;
        if (tarikJenisTabungan === 'pokok') {
          const newPokok = Math.max(0, m.saldoPokok - amount);
          return {
            ...m,
            saldoPokok: newPokok,
            totalSimpanan: newPokok + m.saldoZakatFitrah + m.saldoQurban + m.saldoUmum,
            jumlahHariPokok: Math.floor(newPokok / (prev.profile?.pembagianPokokHarian || 1000)),
          };
        } else {
          const newUmum = Math.max(0, m.saldoUmum - amount);
          return {
            ...m,
            saldoUmum: newUmum,
            totalSimpanan: m.saldoPokok + m.saldoZakatFitrah + m.saldoQurban + newUmum,
          };
        }
      });

      return {
        ...prev,
        members: updatedMembers,
        memberTransactions: [newTx, ...prev.memberTransactions],
        kasList: [newKas, ...prev.kasList],
      };
    });

    setMemberToasts((prev) => [
      {
        id: `toast-tarik-${Date.now()}`,
        title: `Penarikan ${labelTabungan} Berhasil`,
        message: `${formatRupiah(amount)} diproses ke ${currentMember.bankPribadi.namaBank} (${currentMember.bankPribadi.nomorRekening}).`,
        type: 'success',
        timestamp: `${jam} WIB`,
      },
      ...prev.slice(0, 3),
    ]);
    setShowTarikModal(false);
    setTarikNominal('');
    setTarikCatatan('');
    setTarikPin('');
  };

  // Generate data for Recharts: Ringkasan Mutasi Saldo & Transaksi 30 Hari Terakhir
  const chartData30Days = React.useMemo(() => {
    const points: Array<{
      date: string;
      label: string;
      total: number;
      pokok: number;
      umum: number;
      mutasi: number;
    }> = [];

    const now = new Date();
    const { transactions: cleanTxs } = filterAndDeduplicateMemberTransactions({
      transactions: state.memberTransactions || [],
      setoranList: state.setoranList || [],
      deletedTransactionIds: state.deletedTransactionIds || [],
      deletedSetoranIds: state.deletedSetoranIds || [],
      members: state.members || [],
      deletedMemberIds: state.deletedMemberIds || [],
    });
    const memberTxs = cleanTxs.filter((tx) => tx.memberId === currentMember.id);
    const currentTotal = (currentMember.saldoPokok || 0) + (currentMember.saldoZakatFitrah || 0) + (currentMember.saldoQurban || 0) + (currentMember.saldoUmum || 0);

    for (let i = 29; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().split('T')[0];
      const dayLabel = `${d.getDate()} ${d.toLocaleDateString('id-ID', { month: 'short' })}`;

      const dayTxs = memberTxs.filter((tx) => tx.tanggal === dateStr && tx.kategori !== 'sedekah');
      const mutasiHariIni = dayTxs.reduce((acc, tx) => acc + (tx.tipe === 'masuk' ? tx.nominal : -tx.nominal), 0);

      points.push({
        date: dateStr,
        label: dayLabel,
        total: Math.max(0, currentTotal),
        pokok: Math.max(0, currentMember.saldoPokok || 0),
        umum: Math.max(0, currentMember.saldoUmum || 0),
        mutasi: mutasiHariIni,
      });
    }

    return points;
  }, [state.memberTransactions, currentMember]);

  const activeMemberMenuTitle =
    activeMenu === 'setoran'
      ? 'Verifikasi Setoran'
      : activeMenu === 'mutasi'
      ? 'Mutasi Rekening'
      : activeMenu === 'zakat'
      ? 'Zakat & Qurban'
      : activeMenu === 'surat'
      ? 'Surat Menyurat'
      : activeMenu === 'chat'
      ? 'Chat Online'
      : activeMenu === 'anggota_tetap'
      ? 'Anggota Tetap'
      : 'Dashboard Utama';

  return (
    <div className="min-h-screen hws-glass-canvas text-[#07261e] flex flex-col font-sans relative overflow-x-hidden selection:bg-[#082d23] selection:text-white">
      {/* Hijau Navy Bercorak Pattern & Soft Glass Orbs */}
      <div className="fixed inset-0 hws-navy-pattern-overlay opacity-75 pointer-events-none"></div>
      <div className="fixed -top-28 -left-24 w-[440px] h-[440px] rounded-full bg-[#0a3b2e]/15 pointer-events-none blur-3xl"></div>
      <div className="fixed -bottom-28 -right-24 w-[460px] h-[460px] rounded-full bg-[#072e24]/15 pointer-events-none blur-3xl"></div>

      {/* ================= HEADER (Fixed Sticky Top, Hijau Navy Bercorak Glass) ================= */}
      <header className="sticky top-0 z-50 hws-navy-pattern-header border-b border-white/25 px-3 sm:px-6 py-2.5 sm:py-3 shadow-xl text-white">
        <div className={`${activeMenu === 'dashboard' ? 'max-w-md md:max-w-4xl lg:max-w-6xl xl:max-w-7xl' : 'max-w-md md:max-w-4xl lg:max-w-[1440px]'} mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4`}>
          {/* Top Row: Logo & Member Info */}
          <div className="flex items-center justify-between sm:justify-start gap-3">
            <div className="flex items-center gap-2.5 sm:gap-3">
              <div className="w-10 h-10 rounded-full bg-white p-0.5 shadow-md ring-2 ring-white/40 flex items-center justify-center shrink-0 overflow-hidden">
                <LogoHws className="w-full h-full rounded-full" />
              </div>
              <div>
                <div className="flex items-center gap-1.5 sm:gap-2">
                  <span className="font-black text-sm sm:text-base tracking-wide text-white">
                    KOPERASI HWS
                  </span>
                  <span className="bg-amber-400 text-[#07261e] font-black text-[9px] sm:text-[10px] px-2 py-0.5 rounded-md uppercase shadow-sm">
                    ANGGOTA
                  </span>
                </div>
                <div className="text-[11px] sm:text-xs text-emerald-100/85 font-medium truncate max-w-[210px] sm:max-w-none">
                  {currentMember.nama} • KCP {currentMember.wilayah}
                </div>
              </div>
            </div>

            {/* Desktop Only Right Action Buttons */}
            <div className="hidden sm:flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveMenu('chat')}
                className="relative p-2 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/25 backdrop-blur-md transition-all cursor-pointer"
                title="Chat Online Pengurus"
              >
                <MessageSquare className="w-4 h-4" />
                {unreadChatCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-emerald-400 text-[#07261e] font-black text-[9px] flex items-center justify-center">
                    {unreadChatCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setActiveMenu('surat')}
                className="relative p-2 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/25 backdrop-blur-md transition-all cursor-pointer"
                title="Surat Menyurat & Edaran Resmi"
              >
                <Mail className="w-4 h-4 text-sky-200" />
                {unreadSuratCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-500 text-white font-black text-[9px] flex items-center justify-center animate-pulse">
                    {unreadSuratCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowNotifPanel((prev) => !prev)}
                className={`relative py-1.5 px-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white backdrop-blur-md border transition-all flex items-center gap-1.5 cursor-pointer ${
                  isBellShaking
                    ? 'border-amber-300 ring-2 ring-amber-300/50 shadow-lg shadow-amber-500/25'
                    : showNotifPanel
                    ? 'border-amber-300'
                    : 'border-white/25'
                }`}
                title="Pusat & Preferensi Notifikasi Anggota"
              >
                <Bell
                  key={`desk-${bellShakeKey}`}
                  className={`w-4 h-4 ${
                    isBellShaking ? 'text-amber-300 animate-bell-shake' : 'text-amber-300'
                  }`}
                />
                {totalMemberBadgeCount > 0 && (
                  <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white font-black text-[10px] flex items-center justify-center tabular-nums">
                    {totalMemberBadgeCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setSettingsInitialSubModal(null);
                  setShowSettings(true);
                }}
                className="py-1.5 px-3 rounded-xl bg-white/90 hover:bg-white text-[#07261e] border border-white text-xs font-extrabold flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
              >
                <Settings className="w-4 h-4 text-[#0b4233]" />
                <span>Pengaturan</span>
              </button>
            </div>
          </div>

          {/* Mobile Action Bar inside sticky header */}
          <div className="flex sm:hidden items-center gap-2 pt-1.5 border-t border-white/15">
            <button
              type="button"
              onClick={() => setActiveMenu('chat')}
              className="py-1.5 px-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/25 backdrop-blur-md text-xs font-bold flex items-center gap-1.5 transition-all shadow-sm"
            >
              <MessageSquare className="w-3.5 h-3.5 text-amber-300" />
              <span>Chat</span>
              {unreadChatCount > 0 && (
                <span className="w-4 h-4 rounded-full bg-emerald-400 text-[#07261e] font-black text-[9px] flex items-center justify-center ml-0.5">
                  {unreadChatCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveMenu('surat')}
              className="py-1.5 px-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/25 backdrop-blur-md text-xs font-bold flex items-center gap-1.5 transition-all shadow-sm"
            >
              <Mail className="w-3.5 h-3.5 text-sky-200" />
              <span>Surat</span>
              {unreadSuratCount > 0 && (
                <span className="w-4 h-4 rounded-full bg-red-500 text-white font-black text-[9px] flex items-center justify-center ml-0.5 animate-pulse">
                  {unreadSuratCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowNotifPanel((prev) => !prev)}
              className={`relative ml-auto py-1.5 px-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white border backdrop-blur-md flex items-center gap-1.5 transition-all shadow-sm shrink-0 ${
                isBellShaking
                  ? 'border-amber-300 ring-2 ring-amber-300/50'
                  : 'border-white/25'
              }`}
              title="Pusat & Preferensi Notifikasi Anggota"
            >
              <Bell
                key={`mob-${bellShakeKey}`}
                className={`w-4 h-4 ${
                  isBellShaking ? 'text-amber-300 animate-bell-shake' : 'text-amber-300'
                }`}
              />
              {totalMemberBadgeCount > 0 && (
                <span className="min-w-[16px] h-[16px] px-1 rounded-full bg-red-500 text-white font-black text-[9px] flex items-center justify-center tabular-nums">
                  {totalMemberBadgeCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setSettingsInitialSubModal(null);
                setShowSettings(true);
              }}
              className="w-8 h-8 rounded-xl bg-white/90 hover:bg-white text-[#07261e] border border-white flex items-center justify-center transition-all shadow-sm shrink-0"
              title="Pengaturan Koperasi"
            >
              <Settings className="w-4 h-4 text-[#0b4233]" />
            </button>
          </div>
        </div>
      </header>

      {/* ================= BACK BUTTON ON SUBMENUS (MOBILE & TABLET ONLY) ================= */}
      {activeMenu !== 'dashboard' && (
        <div className="lg:hidden bg-white/80 backdrop-blur-xl border-b border-[#082d23]/15 px-3 sm:px-4 py-2.5 relative z-20">
          <div className="max-w-md md:max-w-4xl mx-auto flex items-center justify-between">
            <button
              type="button"
              onClick={handleSubmenuBack}
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-extrabold text-[#082d23] hover:text-[#0d4d3c] transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Kembali ke Dashboard Utama</span>
            </button>
            <span className="text-xs text-slate-600 font-bold uppercase">
              {activeMemberMenuTitle}
            </span>
          </div>
        </div>
      )}

      {/* ================= DESKTOP SUBMENU WORKSPACE (SIDEBAR + BREADCRUMB + MAIN BODY) ================= */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 relative z-10">
        {activeMenu !== 'dashboard' && (
          <aside
            aria-label="Sidebar Navigasi Anggota PC"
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
              <div className="px-1 pt-1 text-[10px] font-black uppercase tracking-wider text-slate-500">
                Menu Layanan Anggota
              </div>
            </div>

            <nav className="flex-1 overflow-y-auto p-2.5 space-y-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => setActiveMenu('dashboard')}
                className="w-full px-3 py-2 rounded-xl border border-transparent text-slate-700 hover:bg-white/90 hover:border-[#082d23]/15 hover:text-[#07261e] flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <div className="w-7 h-7 rounded-lg bg-[#082d23]/10 border border-[#082d23]/15 text-[#082d23] flex items-center justify-center shrink-0">
                  <Home className="w-3.5 h-3.5" />
                </div>
                <span className="truncate">Dashboard Utama</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveMenu('setoran')}
                className={`w-full px-3 py-2 rounded-xl border flex items-center gap-2.5 transition-colors cursor-pointer ${
                  activeMenu === 'setoran'
                    ? 'hws-navy-pattern-header border-white/30 text-white font-extrabold shadow-md'
                    : 'border-transparent text-slate-700 hover:bg-white/90 hover:border-[#082d23]/15 hover:text-[#07261e]'
                }`}
              >
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                    activeMenu === 'setoran'
                      ? 'bg-white/20 text-amber-300'
                      : 'bg-sky-50 border border-sky-200 text-sky-700'
                  }`}
                >
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </div>
                <span className="truncate">Verifikasi Setoran</span>
              </button>

              <button
                type="button"
                onClick={() => setShowKtaModal(true)}
                className="w-full px-3 py-2 rounded-xl border border-transparent text-slate-700 hover:bg-white/90 hover:border-[#082d23]/15 hover:text-[#07261e] flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <div className="w-7 h-7 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                  <User className="w-3.5 h-3.5" />
                </div>
                <span className="truncate">KTA Digital Anggota</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveMenu('mutasi')}
                className={`w-full px-3 py-2 rounded-xl border flex items-center gap-2.5 transition-colors cursor-pointer ${
                  activeMenu === 'mutasi'
                    ? 'hws-navy-pattern-header border-white/30 text-white font-extrabold shadow-md'
                    : 'border-transparent text-slate-700 hover:bg-white/90 hover:border-[#082d23]/15 hover:text-[#07261e]'
                }`}
              >
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                    activeMenu === 'mutasi'
                      ? 'bg-white/20 text-amber-300'
                      : 'bg-amber-50 border border-amber-200 text-amber-700'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                </div>
                <span className="truncate">Mutasi Rekening</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveMenu('zakat')}
                className={`w-full px-3 py-2 rounded-xl border flex items-center gap-2.5 transition-colors cursor-pointer ${
                  activeMenu === 'zakat'
                    ? 'hws-navy-pattern-header border-white/30 text-white font-extrabold shadow-md'
                    : 'border-transparent text-slate-700 hover:bg-white/90 hover:border-[#082d23]/15 hover:text-[#07261e]'
                }`}
              >
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                    activeMenu === 'zakat'
                      ? 'bg-white/20 text-amber-300'
                      : 'bg-emerald-50 border border-emerald-200 text-emerald-700'
                  }`}
                >
                  <HeartHandshake className="w-3.5 h-3.5" />
                </div>
                <span className="truncate">Zakat & Qurban</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveMenu('surat')}
                className={`w-full px-3 py-2 rounded-xl border flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  activeMenu === 'surat'
                    ? 'hws-navy-pattern-header border-white/30 text-white font-extrabold shadow-md'
                    : 'border-transparent text-slate-700 hover:bg-white/90 hover:border-[#082d23]/15 hover:text-[#07261e]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                      activeMenu === 'surat'
                        ? 'bg-white/20 text-amber-300'
                        : 'bg-sky-50 border border-sky-200 text-sky-700'
                    }`}
                  >
                    <Mail className="w-3.5 h-3.5" />
                  </div>
                  <span className="truncate">Surat Menyurat</span>
                </div>
                {unreadSuratCount > 0 && (
                  <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-red-500 text-white text-[10px] font-black flex items-center justify-center font-mono tabular-nums shrink-0">
                    {unreadSuratCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setActiveMenu('chat')}
                className={`w-full px-3 py-2 rounded-xl border flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  activeMenu === 'chat'
                    ? 'hws-navy-pattern-header border-white/30 text-white font-extrabold shadow-md'
                    : 'border-transparent text-slate-700 hover:bg-white/90 hover:border-[#082d23]/15 hover:text-[#07261e]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                      activeMenu === 'chat'
                        ? 'bg-white/20 text-amber-300'
                        : 'bg-amber-50 border border-amber-200 text-amber-700'
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                  </div>
                  <span className="truncate">Chat Online</span>
                </div>
                {unreadChatCount > 0 && (
                  <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-emerald-500 text-white text-[10px] font-black flex items-center justify-center font-mono tabular-nums shrink-0">
                    {unreadChatCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowBerbagiModal(true)}
                className="w-full px-3 py-2 rounded-xl border border-transparent text-rose-700 hover:bg-rose-50/90 hover:border-rose-200 flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <div className="w-7 h-7 rounded-lg bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center shrink-0">
                  <Heart className="w-3.5 h-3.5" />
                </div>
                <span className="truncate">Menu Berbagi</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveMenu('anggota_tetap')}
                className={`w-full px-3 py-2 rounded-xl border flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  activeMenu === 'anggota_tetap'
                    ? 'hws-navy-pattern-header border-white/30 text-white font-extrabold shadow-md'
                    : 'border-transparent text-emerald-800 hover:bg-emerald-50/90 hover:border-emerald-200'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                      activeMenu === 'anggota_tetap'
                        ? 'bg-white/20 text-amber-300'
                        : 'bg-emerald-50 border border-emerald-200 text-emerald-700'
                    }`}
                  >
                    <Award className="w-3.5 h-3.5" />
                  </div>
                  <span className="truncate">Anggota Tetap</span>
                </div>
                {!anggotaTetapAccess.unlocked && <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />}
              </button>
            </nav>

            <div className="p-3 border-t border-[#082d23]/10 space-y-2 bg-white/60">
              <button
                type="button"
                onClick={() => {
                  setSettingsInitialSubModal('tema_tampilan');
                  setShowSettings(true);
                }}
                className="w-full py-2 px-3 rounded-xl bg-amber-50/90 hover:bg-amber-50 border border-amber-200 text-[#07261e] text-xs font-extrabold flex items-center justify-between transition-colors shadow-sm cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Palette className="w-3.5 h-3.5 text-amber-600" />
                  <span>Tema & Warna Dashboard</span>
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-amber-700" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setSettingsInitialSubModal(null);
                  setShowSettings(true);
                }}
                className="w-full py-2 px-3 rounded-xl bg-white/90 hover:bg-white border border-[#082d23]/15 text-[#07261e] text-xs font-extrabold flex items-center justify-between transition-colors shadow-sm cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Settings className="w-3.5 h-3.5 text-[#0b4233]" />
                  <span>Pengaturan Web</span>
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
              </button>
              <button
                type="button"
                onClick={() => onLogout()}
                className="w-full py-2 px-3 rounded-xl bg-rose-50/90 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Keluar Akun</span>
              </button>
            </div>
          </aside>
        )}

        <div className="flex-1 min-w-0 flex flex-col">
          {activeMenu !== 'dashboard' && (
            <div className="hidden lg:flex items-center justify-between px-6 py-3 bg-white/70 backdrop-blur-xl border-b border-white/80 shrink-0">
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setActiveMenu('dashboard')}
                  className="text-slate-600 hover:text-[#082d23] font-semibold transition-colors cursor-pointer"
                >
                  Dashboard Anggota
                </button>
                <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                <span className="text-[#07261e] font-extrabold tracking-wide">
                  {activeMemberMenuTitle}
                </span>
              </div>
              <button
                type="button"
                onClick={handleSubmenuBack}
                className="px-3 py-1.5 rounded-xl bg-white/85 hover:bg-white border border-[#082d23]/15 text-[#07261e] text-xs font-bold flex items-center gap-1.5 transition-colors shadow-sm cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5 text-[#0b4233]" />
                <span>Dashboard Utama</span>
              </button>
            </div>
          )}

          {/* ================= MAIN BODY CONTAINER (Anti Melebar Kesamping di Mobile, Spacious di PC) ================= */}
          <main
            className={`w-full ${
              activeMenu === 'dashboard'
                ? 'max-w-md md:max-w-4xl lg:max-w-6xl xl:max-w-7xl'
                : 'max-w-md md:max-w-4xl lg:max-w-[1440px]'
            } mx-auto flex-1 overflow-x-hidden ${
              activeMenu === 'chat'
                ? 'p-2 sm:p-4 lg:p-6 flex flex-col min-h-0'
                : 'p-3 sm:p-6 lg:p-7 space-y-5 sm:space-y-6'
            }`}
          >
        {activeMenu === 'dashboard' ? (
          <>
            {isMemberBiodataIncomplete(currentMember) && (
              <div className="p-3.5 sm:p-4 rounded-2xl bg-amber-50/90 backdrop-blur-xl border border-amber-300 text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-lg">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                  <div className="text-xs">
                    <div className="font-black text-amber-900">Biodata Wajib Belum Lengkap</div>
                    <div className="text-amber-800 mt-0.5">
                      Mohon lengkapi <b>Nama, NIK, Email, No. HP, Nomor Rekening, dan Pemilik Rekening Bank Pribadi</b> Anda yang unik dan aktif.
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSettingsInitialSubModal('edit_profile');
                    setShowSettings(true);
                  }}
                  className="shrink-0 py-2 px-3.5 hws-navy-pattern-header text-white font-black rounded-xl text-xs transition-all cursor-pointer shadow-md"
                >
                  Lengkapi Biodata
                </button>
              </div>
            )}

            {/* Pengingat Kewajiban Bulanan (Hanya Muncul Untuk Anggota Tetap) */}
            {hasKewajibanReminder && (
              <div className="w-full bg-amber-50/95 border border-amber-400 rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
                <div className="flex items-start gap-2.5">
                  <BellRing className="w-5 h-5 text-amber-600 shrink-0 mt-0.5 animate-pulse" />
                  <div className="text-xs">
                    <div className="font-black text-amber-900">
                      Pengingat Kewajiban Bulanan Anggota Tetap ({monthlyKewajibanStatus.monthLabel})
                    </div>
                    <div className="text-amber-800 mt-0.5">
                      Setoran kewajiban bulan ini baru tercapai <b>{formatRupiah(monthlyKewajibanStatus.paid)}</b> dari target <b>{formatRupiah(monthlyKewajibanStatus.target)}</b>. Kekurangan: <b>{formatRupiah(monthlyKewajibanStatus.remaining)}</b>.
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveMenu('setoran')}
                  className="shrink-0 py-2 px-3.5 bg-amber-600 hover:bg-amber-500 text-white font-black rounded-xl text-xs transition-all cursor-pointer shadow-md"
                >
                  Setor Kewajiban
                </button>
              </div>
            )}

            {/* Top Balance Card (Frosted White Glassmorphism with Hijau Navy Pattern Accent) */}
            <div className="w-full hws-glass-card rounded-3xl p-5 sm:p-7 relative overflow-hidden">
              {/* Subtle Navy Pattern Accent Ribbon & Logo Watermark */}
              <div className="absolute top-0 inset-x-0 h-1.5 hws-navy-pattern-header opacity-90 pointer-events-none" />
              <div className="absolute -right-6 -bottom-6 opacity-[0.07] pointer-events-none hidden sm:block">
                <LogoHws className="w-64 h-64" variant="watermark" />
              </div>

              {/* Title & Copyable Account Number */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 relative z-10 min-w-0">
                <div className="min-w-0">
                  <span className="text-[10px] sm:text-xs font-extrabold text-[#0b4233] tracking-wider uppercase block break-words">
                    TOTAL SIMPANAN KESELURUHAN
                  </span>
                  <div
                    className="text-2xl sm:text-3xl lg:text-4xl font-black text-[#07261e] mt-1 tracking-tight break-all font-mono"
                    title={formatRupiah(totalSimpanan)}
                  >
                    {formatRupiah(totalSimpanan)}
                  </div>
                </div>

                {/* Account Number Pill */}
                <button
                  type="button"
                  onClick={handleCopyRekening}
                  className="self-start sm:self-auto py-1.5 px-3 bg-white/85 hover:bg-white border border-[#082d23]/20 text-xs font-mono font-bold text-[#07261e] rounded-xl flex items-center gap-2 transition-all shadow-sm shrink-0 cursor-pointer"
                  title="Klik untuk menyalin nomor rekening koperasi"
                >
                  <Copy className="w-3.5 h-3.5 text-[#0b4233]" />
                  <span>{currentMember.nomorRekening}</span>
                  {copiedRekening && <span className="text-[10px] text-emerald-700 font-extrabold">✓ Tersalin</span>}
                </button>
              </div>

              {/* 5 Sub-Cards Grid: Wajib, Fitrah, Qurban, Umum, Saldo Sedekah */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4 mt-5 relative z-10">
                {/* 1. Simpanan Wajib */}
                <div className="hws-glass-subcard rounded-2xl p-3 sm:p-4 min-w-0 overflow-hidden flex flex-col justify-between">
                  <span className="text-[10px] sm:text-xs text-slate-700 font-bold block break-words leading-tight">
                    Simpanan Wajib (Rp1rb/hr)
                  </span>
                  <div
                    className="text-sm sm:text-base font-black text-amber-700 mt-1 break-all font-mono tracking-tight"
                    title={formatRupiah(currentMember.saldoPokok)}
                  >
                    {formatRupiah(currentMember.saldoPokok)}
                  </div>
                  <div className="text-[10px] text-slate-600 flex items-center gap-1 mt-1 min-w-0">
                    <Lock className="w-3 h-3 text-amber-600 shrink-0" />
                    <span className="break-words leading-tight text-[9px] sm:text-[10px]">Terkunci Sistem</span>
                  </div>
                </div>

                {/* 2. Zakat Fitrah */}
                <div className="hws-glass-subcard rounded-2xl p-3 sm:p-4 min-w-0 overflow-hidden flex flex-col justify-between">
                  <span className="text-[10px] sm:text-xs text-slate-700 font-bold block break-words leading-tight">
                    Zakat Fitrah (Rp500/hr)
                  </span>
                  <div
                    className="text-sm sm:text-base font-black text-emerald-700 mt-1 break-all font-mono tracking-tight"
                    title={formatRupiah(currentMember.saldoZakatFitrah)}
                  >
                    {formatRupiah(currentMember.saldoZakatFitrah)}
                  </div>
                  <div className="text-[9px] sm:text-[10px] text-slate-600 mt-1 break-words leading-tight">
                    Dikelola Pengurus
                  </div>
                </div>

                {/* 3. Tabungan Qurban */}
                <div className="hws-glass-subcard rounded-2xl p-3 sm:p-4 min-w-0 overflow-hidden flex flex-col justify-between">
                  <span className="text-[10px] sm:text-xs text-slate-700 font-bold block break-words leading-tight">
                    Tabungan Qurban (Rp500/hr)
                  </span>
                  <div
                    className="text-sm sm:text-base font-black text-emerald-700 mt-1 break-all font-mono tracking-tight"
                    title={formatRupiah(currentMember.saldoQurban)}
                  >
                    {formatRupiah(currentMember.saldoQurban)}
                  </div>
                  <div className="text-[9px] sm:text-[10px] text-slate-600 mt-1 break-words leading-tight">
                    Dikelola Pengurus
                  </div>
                </div>

                {/* 4. Tabungan Umum Bebas */}
                <div className="hws-glass-subcard rounded-2xl p-3 sm:p-4 min-w-0 overflow-hidden flex flex-col justify-between">
                  <span className="text-[10px] sm:text-xs text-slate-700 font-bold block break-words leading-tight">
                    Tabungan Umum Bebas
                  </span>
                  <div
                    className="text-sm sm:text-base font-black text-sky-700 mt-1 break-all font-mono tracking-tight"
                    title={formatRupiah(currentMember.saldoUmum)}
                  >
                    {formatRupiah(currentMember.saldoUmum)}
                  </div>
                  <div className="text-[9px] sm:text-[10px] text-sky-700 font-bold mt-1 break-words leading-tight">
                    Bebas Setor & Tarik
                  </div>
                </div>

                {/* 5. Saldo Sedekah Anggota & Kas Sedekah Koperasi */}
                <div
                  onClick={() => setShowBerbagiModal(true)}
                  className="hws-glass-subcard !border-rose-300/80 hover:!border-rose-400 rounded-2xl p-3 sm:p-4 cursor-pointer transition-all hover:scale-[1.02] group col-span-2 sm:col-span-1 min-w-0 overflow-hidden flex flex-col justify-between"
                  title="Klik untuk membuka Menu Sedekah (QRIS atau Tabungan Umum / TFTU)"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10px] sm:text-xs text-rose-700 font-bold block break-words leading-tight">
                      Saldo Sedekah Saya
                    </span>
                    <Heart className="w-3.5 h-3.5 text-rose-600 fill-rose-600/20 group-hover:scale-110 transition-transform shrink-0" />
                  </div>
                  <div
                    className="text-sm sm:text-base font-black text-rose-700 mt-1 break-all font-mono tracking-tight"
                    title={formatRupiah(memberSaldoSedekah)}
                  >
                    {formatRupiah(memberSaldoSedekah)}
                  </div>
                  <div className="text-[9px] sm:text-[10px] text-slate-600 mt-1 flex items-center justify-between gap-1 min-w-0">
                    <span className="break-words min-w-0 leading-tight">Kas: {formatRupiah(totalKasSedekahTersedia)}</span>
                    <span className="font-bold underline text-[9px] text-rose-700 group-hover:text-rose-800 shrink-0 whitespace-nowrap">Donasi ›</span>
                  </div>
                </div>
              </div>

              {/* Kartu Khusus Anggota Tetap: Kekurangan Kewajiban Perbulan */}
              {isMemberTetapAktif && (
                <div
                  className={`mt-4 relative z-10 rounded-2xl p-3.5 sm:p-4 border transition-all ${
                    monthlyKewajibanStatus.isFulfilled
                      ? 'bg-emerald-50/85 border-emerald-300'
                      : 'bg-amber-50/90 border-amber-300'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Award className={`w-4 h-4 shrink-0 ${monthlyKewajibanStatus.isFulfilled ? 'text-emerald-700' : 'text-amber-700'}`} />
                        <span className="text-[11px] sm:text-xs font-black text-[#07261e] uppercase tracking-wide">
                          Kewajiban Anggota Tetap • {monthlyKewajibanStatus.monthLabel}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[9px] font-black ${
                            monthlyKewajibanStatus.isFulfilled
                              ? 'bg-emerald-600 text-white'
                              : 'bg-amber-500 text-white'
                          }`}
                        >
                          {monthlyKewajibanStatus.isFulfilled ? '✓ Lunas' : 'Belum Lunas'}
                        </span>
                      </div>
                      <div className="text-[10px] sm:text-[11px] text-slate-700">
                        Kesepakatan Pendaftaran: <b className="font-mono text-[#07261e]">{formatRupiah(monthlyKewajibanStatus.target)}/bulan</b> • Sudah Disetor: <b className="font-mono text-emerald-700">{formatRupiah(monthlyKewajibanStatus.paid)}</b>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                      <div className="text-left sm:text-right">
                        <div className="text-[9px] font-bold uppercase tracking-wider text-slate-600">
                          Kekurangan Kewajiban Perbulan
                        </div>
                        <div
                          className={`text-sm sm:text-base font-black font-mono tabular-nums ${
                            monthlyKewajibanStatus.isFulfilled ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {monthlyKewajibanStatus.isFulfilled ? 'Rp 0' : formatRupiah(monthlyKewajibanStatus.remaining)}
                        </div>
                      </div>
                      {!monthlyKewajibanStatus.isFulfilled && (
                        <button
                          type="button"
                          onClick={() => setActiveMenu('setoran')}
                          className="py-1.5 px-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-extrabold shadow-sm cursor-pointer whitespace-nowrap"
                        >
                          Setor
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="mt-2.5 h-2 w-full rounded-full bg-white/90 overflow-hidden border border-slate-200/80">
                    <div
                      className={`h-full transition-all ${
                        monthlyKewajibanStatus.isFulfilled ? 'bg-emerald-500' : 'bg-amber-500'
                      }`}
                      style={{
                        width: `${Math.min(100, Math.round((monthlyKewajibanStatus.paid / Math.max(1, monthlyKewajibanStatus.target)) * 100))}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {/* ================= 3 TOMBOL UTAMA: SETOR, TARIK & TRANSFER SESAMA ANGGOTA ================= */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3 mt-5 pt-4 border-t border-[#082d23]/10 relative z-10">
                <button
                  type="button"
                  onClick={() => setActiveMenu('setoran')}
                  className="py-3 px-4 hws-navy-pattern-header hover:brightness-110 text-white font-black rounded-2xl flex items-center justify-center gap-2 shadow-lg shadow-[#072e24]/25 active:scale-[0.98] transition-all text-xs sm:text-sm border border-white/25 cursor-pointer"
                >
                  <ArrowUpRight className="w-4 h-4 text-amber-300" />
                  <span>Setor Tabungan</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowTarikModal(true)}
                  className="py-3 px-4 bg-white/85 hover:bg-white text-sky-800 border border-sky-200 font-extrabold rounded-2xl flex items-center justify-center gap-2 shadow-sm active:scale-[0.98] transition-all text-xs sm:text-sm cursor-pointer"
                >
                  <ArrowDownLeft className="w-4 h-4 text-sky-600" />
                  <span>Tarik Tabungan (Umum / Wajib)</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowTransferModal(true)}
                  className="py-3 px-4 bg-white/85 hover:bg-white text-emerald-800 border border-emerald-200 font-extrabold rounded-2xl flex items-center justify-center gap-2 shadow-sm active:scale-[0.98] transition-all text-xs sm:text-sm cursor-pointer"
                >
                  <ArrowLeftRight className="w-4 h-4 text-emerald-600" />
                  <span>Transfer Sesama Anggota</span>
                </button>
              </div>

              {/* Tombol Menu Berbagi (Sedekah Subuh, Sedekah Jumat, Sedekah Umum) */}
              <button
                type="button"
                onClick={() => setShowBerbagiModal(true)}
                className="w-full mt-3 py-3 px-4 bg-white/80 hover:bg-white border border-rose-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs sm:text-sm font-black text-rose-800 shadow-sm active:scale-[0.99] transition-all cursor-pointer group"
              >
                <div className="flex items-center gap-2.5">
                  <span className="p-1.5 rounded-xl bg-rose-600 text-white group-hover:scale-110 transition-transform shadow-sm">
                    <Heart className="w-4 h-4 fill-white" />
                  </span>
                  <div className="text-left">
                    <div className="text-[#07261e] font-extrabold text-xs sm:text-sm flex flex-wrap items-center gap-2">
                      <span>Menu Berbagi (Sedekah Subuh, Jumat & Umum)</span>
                      <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold">
                        Buku Kas Koperasi
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-600 font-normal mt-0.5">
                      Via QRIS atau Tabungan Umum (TFTU) • Tercatat di Buku Kas Koperasi & Mutasi Anggota
                    </div>
                  </div>
                </div>
                <span className="self-end sm:self-auto text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 px-3 py-1 rounded-xl group-hover:bg-rose-100 transition-colors shrink-0">
                  Salurkan Berkah →
                </span>
              </button>
            </div>

            {/* ================= RECHARTS: GRAFIK RINGKASAN MUTASI SALDO & TRANSAKSI 30 HARI TERAKHIR ================= */}
            <div className="hws-glass-card rounded-3xl p-4 sm:p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#082d23]/10 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-[#082d23]/10 text-[#082d23] flex items-center justify-center border border-[#082d23]/15">
                    <TrendingUp className="w-4 h-4 text-[#082d23]" />
                  </div>
                  <div>
                    <h4 className="text-xs sm:text-sm font-extrabold text-[#07261e]">
                      Grafik Ringkasan Mutasi Saldo Tabungan (30 Hari Terakhir)
                    </h4>
                    <p className="text-[10px] sm:text-[11px] text-slate-600">
                      Visualisasi perkembangan saldo Simpanan Wajib, Tabungan Umum, & Total Simpanan
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div className="hidden sm:flex items-center gap-3 text-[10px] font-bold">
                    <div className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                      <span className="text-amber-700">Total Simpanan</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-sky-500" />
                      <span className="text-sky-700">Tabungan Umum</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setShowGrafik((prev) => {
                        const next = !prev;
                        try {
                          localStorage.setItem('hws_member_show_grafik', String(next));
                        } catch {}
                        return next;
                      });
                    }}
                    className="px-3 py-1.5 bg-white/85 hover:bg-white text-[#07261e] text-xs font-bold rounded-xl border border-[#082d23]/15 flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm active:scale-95"
                    title={showGrafik ? 'Sembunyikan grafik mutasi' : 'Tampilkan grafik mutasi'}
                  >
                    {showGrafik ? <EyeOff className="w-3.5 h-3.5 text-amber-600" /> : <Eye className="w-3.5 h-3.5 text-emerald-700" />}
                    <span>{showGrafik ? 'Sembunyikan Grafik' : 'Lihat Grafik'}</span>
                  </button>
                </div>
              </div>

              {showGrafik ? (
                <div className="w-full h-56 sm:h-64 pt-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData30Days} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="colorTotal" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#d97706" stopOpacity={0.35}/>
                          <stop offset="95%" stopColor="#d97706" stopOpacity={0}/>
                        </linearGradient>
                        <linearGradient id="colorUmum" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#0284c7" stopOpacity={0.35}/>
                          <stop offset="95%" stopColor="#0284c7" stopOpacity={0}/>
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#cbd5e1" opacity={0.7} />
                      <XAxis
                        dataKey="label"
                        stroke="#475569"
                        fontSize={10}
                        tickLine={false}
                        interval={4}
                      />
                      <YAxis
                        stroke="#475569"
                        fontSize={10}
                        tickLine={false}
                        tickFormatter={(val) => val >= 1000000 ? `${(val/1000000).toFixed(1)}jt` : val >= 1000 ? `${(val/1000).toFixed(0)}rb` : String(val)}
                      />
                      <Tooltip
                        content={({ active, payload, label }) => {
                          if (active && payload && payload.length) {
                            return (
                              <div className="bg-white/95 backdrop-blur-md border border-[#082d23]/20 p-2.5 rounded-xl shadow-xl text-xs space-y-1">
                                <p className="font-bold text-[#07261e] border-b border-slate-200 pb-1">{label}</p>
                                <p className="text-amber-700 font-bold">
                                  Total: {formatRupiah(Number(payload[0]?.value || 0))}
                                </p>
                                {payload[1] && (
                                  <p className="text-sky-700 font-semibold text-[11px]">
                                    Tabungan Umum: {formatRupiah(Number(payload[1]?.value || 0))}
                                  </p>
                                )}
                              </div>
                            );
                          }
                          return null;
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="total"
                        stroke="#d97706"
                        strokeWidth={2.5}
                        fillOpacity={1}
                        fill="url(#colorTotal)"
                        name="Total Simpanan"
                      />
                      <Area
                        type="monotone"
                        dataKey="umum"
                        stroke="#0284c7"
                        strokeWidth={2}
                        fillOpacity={1}
                        fill="url(#colorUmum)"
                        name="Tabungan Umum"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="py-7 text-center text-slate-600 text-xs italic bg-white/60 rounded-2xl border border-[#082d23]/10 flex flex-col items-center justify-center gap-1.5">
                  <span className="text-xl">📊</span>
                  <span>Grafik mutasi tabungan sedang disembunyikan. Klik tombol "Lihat Grafik" untuk menampilkan.</span>
                </div>
              )}
            </div>

            {/* Menu Pilihan Anggota Grid (Vertical stack on mobile, 2-col on PC) */}
            <div className="space-y-3">
              <div className="flex justify-between items-center px-1">
                <div className="flex items-center gap-2">
                  <span className="text-[#0b4233] font-bold">📚</span>
                  <h3 className="text-sm sm:text-base font-extrabold text-[#07261e]">
                    Menu Pilihan Anggota
                  </h3>
                </div>
                <span className="text-xs text-slate-600 font-medium">Pilih menu di bawah</span>
              </div>

              {/* Menu Buttons */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-3">
                {/* 1. Dashboard */}
                <button
                  type="button"
                  onClick={() => setActiveMenu('dashboard')}
                  className="p-3.5 sm:p-4 rounded-2xl hws-navy-pattern-header text-white font-extrabold flex items-center justify-between shadow-lg shadow-[#072e24]/25 border border-white/25 text-left transition-all cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-white/15 border border-white/25 text-amber-300 flex items-center justify-center shrink-0">
                      <CreditCard className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                    <div>
                      <div className="text-xs sm:text-sm font-black">1. Dashboard</div>
                      <div className="text-[11px] sm:text-xs font-medium text-emerald-100/85 mt-0.5">
                        Ringkasan 4 simpanan & saldo
                      </div>
                    </div>
                  </div>
                  <span className="text-lg font-bold text-amber-300">›</span>
                </button>

                {/* 2. Verifikasi Setoran */}
                <button
                  type="button"
                  onClick={() => setActiveMenu('setoran')}
                  className="p-3.5 sm:p-4 rounded-2xl hws-glass-card hover:bg-white text-[#07261e] flex items-center justify-between text-left transition-all cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center shrink-0 border border-sky-200">
                      <ArrowUpRight className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                    <div>
                      <div className="text-xs sm:text-sm font-extrabold text-[#07261e]">2. Verifikasi Setoran</div>
                      <div className="text-[11px] sm:text-xs text-slate-600 mt-0.5">
                        Setor via QRIS & upload bukti resi
                      </div>
                    </div>
                  </div>
                  <span className="text-slate-400 text-lg">›</span>
                </button>

                {/* 3. Data Anggota */}
                <button
                  type="button"
                  onClick={() => setShowKtaModal(true)}
                  className="p-3.5 sm:p-4 rounded-2xl hws-glass-card hover:bg-white text-[#07261e] flex items-center justify-between text-left transition-all cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0 border border-emerald-200">
                      <User className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                    <div>
                      <div className="text-xs sm:text-sm font-extrabold text-[#07261e]">3. Data Anggota</div>
                      <div className="text-[11px] sm:text-xs text-slate-600 mt-0.5">
                        Profil & KTA digital resmi
                      </div>
                    </div>
                  </div>
                  <span className="text-slate-400 text-lg">›</span>
                </button>

                {/* 4. Mutasi Rekening */}
                <button
                  type="button"
                  onClick={() => setActiveMenu('mutasi')}
                  className="p-3.5 sm:p-4 rounded-2xl hws-glass-card hover:bg-white text-[#07261e] flex items-center justify-between text-left transition-all cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0 border border-amber-200">
                      <FileText className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                    <div>
                      <div className="text-xs sm:text-sm font-extrabold text-[#07261e]">4. Mutasi Rekening</div>
                      <div className="text-[11px] sm:text-xs text-slate-600 mt-0.5">
                        Mutasi tabungan wajib & umum (Unduh PDF)
                      </div>
                    </div>
                  </div>
                  <span className="text-slate-400 text-lg">›</span>
                </button>

                {/* 5. Zakat & Qurban */}
                <button
                  type="button"
                  onClick={() => setActiveMenu('zakat')}
                  className="p-3.5 sm:p-4 rounded-2xl hws-glass-card hover:bg-white text-[#07261e] flex items-center justify-between text-left transition-all cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0 border border-emerald-200">
                      <HeartHandshake className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                    <div>
                      <div className="text-xs sm:text-sm font-extrabold text-[#07261e]">5. Zakat & Qurban</div>
                      <div className="text-[11px] sm:text-xs text-slate-600 mt-0.5">
                        Rincian tabungan syariah
                      </div>
                    </div>
                  </div>
                  <span className="text-slate-400 text-lg">›</span>
                </button>

                {/* 6. Surat Menyurat */}
                <button
                  type="button"
                  onClick={() => setActiveMenu('surat')}
                  className="p-3.5 sm:p-4 rounded-2xl hws-glass-card hover:bg-white text-[#07261e] flex items-center justify-between text-left transition-all cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center shrink-0 border border-sky-200">
                      <Mail className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                    <div>
                      <div className="text-xs sm:text-sm font-extrabold flex items-center gap-1.5 text-[#07261e]">
                        <span>6. Surat Menyurat</span>
                        {unreadSuratCount > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-black flex items-center justify-center animate-pulse shadow-md">
                            {unreadSuratCount}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] sm:text-xs text-slate-600 mt-0.5">
                        Edaran resmi koperasi
                      </div>
                    </div>
                  </div>
                  <span className="text-slate-400 text-lg">›</span>
                </button>

                {/* 7. Chat Online */}
                <button
                  type="button"
                  onClick={() => setActiveMenu('chat')}
                  className="p-3.5 sm:p-4 rounded-2xl hws-glass-card hover:bg-white text-[#07261e] flex items-center justify-between text-left transition-all cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0 border border-amber-200">
                      <MessageSquare className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                    <div>
                      <div className="text-xs sm:text-sm font-extrabold flex items-center gap-1.5 text-[#07261e]">
                        <span>7. Chat Online</span>
                        {unreadChatCount > 0 && (
                          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                        )}
                      </div>
                      <div className="text-[11px] sm:text-xs text-slate-600 mt-0.5">
                        Obrolan langsung realtime dengan pengurus
                      </div>
                    </div>
                  </div>
                  <span className="text-slate-400 text-lg">›</span>
                </button>

                {/* 8. Menu Berbagi (Sedekah Subuh, Sedekah Jumat, Sedekah Umum) */}
                <button
                  type="button"
                  onClick={() => setShowBerbagiModal(true)}
                  className="p-3.5 sm:p-4 rounded-2xl hws-glass-card !border-rose-200 hover:bg-white text-[#07261e] flex items-center justify-between text-left transition-all cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0 border border-rose-200">
                      <Heart className="w-4 h-4 sm:w-5 sm:h-5 text-rose-600 fill-rose-600/20" />
                    </div>
                    <div>
                      <div className="text-xs sm:text-sm font-extrabold flex items-center gap-1.5 text-rose-800">
                        <span>8. Menu Berbagi (Sedekah)</span>
                        <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold">
                          Sosial Syariah
                        </span>
                      </div>
                      <div className="text-[11px] sm:text-xs text-slate-600 mt-0.5">
                        Sedekah Subuh, Sedekah Jumat & Sedekah Umum
                      </div>
                    </div>
                  </div>
                  <span className="text-rose-500 text-lg">›</span>
                </button>

                {/* 9. Pengaturan Keamanan (Security Settings - Biometrik) */}
                <button
                  type="button"
                  onClick={() => {
                    setSettingsInitialSubModal(null);
                    setShowSettings(true);
                  }}
                  className="p-3.5 sm:p-4 rounded-2xl hws-glass-card hover:bg-white text-[#07261e] flex items-center justify-between text-left transition-all group cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#082d23]/10 text-[#082d23] flex items-center justify-center shrink-0 border border-[#082d23]/20 group-hover:scale-105 transition-transform">
                      <Lock className="w-4 h-4 sm:w-5 sm:h-5 text-[#082d23]" />
                    </div>
                    <div>
                      <div className="text-xs sm:text-sm font-extrabold flex flex-wrap items-center gap-1.5 text-[#07261e]">
                        <span>9. Pengaturan Keamanan</span>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                          Biometrik
                        </span>
                      </div>
                      <div className="text-[11px] sm:text-xs text-slate-600 mt-0.5">
                        Aktifkan / nonaktifkan sidik jari & wajah pada perangkat ini
                      </div>
                    </div>
                  </div>
                  <span className="text-slate-400 text-lg">›</span>
                </button>

                {/* 10. Pengaturan Tema & Warna Dashboard Anggota */}
                <button
                  type="button"
                  onClick={() => {
                    setSettingsInitialSubModal('tema_tampilan');
                    setShowSettings(true);
                  }}
                  className="p-3.5 sm:p-4 rounded-2xl hws-glass-card hover:bg-white text-[#07261e] flex items-center justify-between text-left transition-all group cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0 border border-amber-200 group-hover:scale-105 transition-transform">
                      <Palette className="w-4 h-4 sm:w-5 sm:h-5 text-amber-700" />
                    </div>
                    <div>
                      <div className="text-xs sm:text-sm font-extrabold flex flex-wrap items-center gap-1.5 text-[#07261e]">
                        <span>10. Pengaturan Tema & Warna</span>
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                          Tampilan
                        </span>
                      </div>
                      <div className="text-[11px] sm:text-xs text-slate-600 mt-0.5">
                        20 preset warna, custom 60/30/10 & foto background
                      </div>
                    </div>
                  </div>
                  <span className="text-amber-600 text-lg">›</span>
                </button>

                {/* 11. Pendaftaran Anggota Tetap */}
                <button
                  type="button"
                  onClick={() => setActiveMenu('anggota_tetap')}
                  className={`md:col-span-2 p-3.5 sm:p-4 rounded-2xl hws-glass-card hover:bg-white text-[#07261e] flex items-center justify-between text-left transition-all group cursor-pointer ${
                    isMemberTetapAktif
                      ? '!border-emerald-300'
                      : anggotaTetapAccess.unlocked
                      ? '!border-sky-300'
                      : '!border-amber-200 opacity-90'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shrink-0 border group-hover:scale-105 transition-transform ${
                        isMemberTetapAktif
                          ? 'bg-emerald-100 text-emerald-700 border-emerald-300'
                          : anggotaTetapAccess.unlocked
                          ? 'bg-sky-100 text-sky-700 border-sky-300'
                          : 'bg-amber-100 text-amber-700 border-amber-300'
                      }`}
                    >
                      {anggotaTetapAccess.unlocked ? (
                        <Award className="w-4 h-4 sm:w-5 sm:h-5" />
                      ) : (
                        <Lock className="w-4 h-4 sm:w-5 sm:h-5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-extrabold flex flex-wrap items-center gap-1.5 text-[#07261e]">
                        <span>11. Pendaftaran Anggota Tetap</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            isMemberTetapAktif
                              ? 'bg-emerald-100 text-emerald-800'
                              : currentMember.anggotaTetap?.status === 'pending'
                              ? 'bg-amber-100 text-amber-800'
                              : anggotaTetapAccess.unlocked
                              ? 'bg-sky-100 text-sky-800'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {isMemberTetapAktif
                            ? '★ Aktif Tetap'
                            : currentMember.anggotaTetap?.status === 'pending'
                            ? '⏳ Menunggu Verifikasi'
                            : anggotaTetapAccess.unlocked
                            ? 'Terbuka'
                            : '🔒 Terkunci'}
                        </span>
                      </div>
                      <div className="text-[11px] sm:text-xs text-slate-600 mt-0.5">
                        {isMemberTetapAktif
                          ? `Kewajiban ${formatRupiah(currentMember.anggotaTetap?.kewajibanBulanan || 60000)}/bln • Cek progres pokok & surat pernyataan`
                          : anggotaTetapAccess.unlocked
                          ? 'Lengkapi biodata, foto KTP, tabungan pokok Rp 100rb (maks. cicil 2 bln), & tanda tangan digital'
                          : 'Terbuka otomatis jika aktif berkoperasi atau diaktifkan pengurus'}
                      </div>
                    </div>
                  </div>
                  <span className="text-emerald-700 text-lg shrink-0">›</span>
                </button>
              </div>
            </div>
          </>
        ) : activeMenu === 'setoran' ? (
          <MemberVerificationView
            state={state}
            updateState={updateState}
            currentMember={currentMember}
            onBackToDashboard={() => setActiveMenu('dashboard')}
          />
        ) : activeMenu === 'mutasi' ? (
          <MutasiRekeningView state={state} member={currentMember} />
        ) : activeMenu === 'zakat' ? (
          <ZakatQurbanView
            state={state}
            updateState={updateState}
            currentMember={currentMember}
          />
        ) : activeMenu === 'surat' ? (
          <SuratMenyuratView
            state={state}
            updateState={updateState}
            currentMember={currentMember}
          />
        ) : activeMenu === 'chat' ? (
          <ChatOnlineView
            state={state}
            updateState={updateState}
            currentMember={currentMember}
          />
        ) : activeMenu === 'anggota_tetap' ? (
          <AnggotaTetapView
            state={state}
            updateState={updateState}
            currentMember={currentMember}
            onBackToDashboard={() => setActiveMenu('dashboard')}
            onGoToSetoran={() => setActiveMenu('setoran')}
          />
        ) : null}
          </main>
        </div>
      </div>

      {/* ================= MODAL: TRANSFER SESAMA ANGGOTA ================= */}
      {showTransferModal && (
        <div className="fixed inset-0 z-50 bg-[#041d17]/55 backdrop-blur-md flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white/92 backdrop-blur-2xl text-[#07261e] border border-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden my-4">
            <div className="p-4 hws-navy-pattern-header border-b border-white/20 flex items-center justify-between text-white">
              <div className="flex items-center gap-2">
                <ArrowLeftRight className="w-5 h-5 text-emerald-300" />
                <h3 className="text-sm font-extrabold text-white">
                  Transfer Sesama Anggota Koperasi
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowTransferModal(false);
                  setTfError('');
                  setTfSuccess('');
                }}
                className="w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3.5 text-xs">
              {/* Sender Saldo Info */}
              <div className="p-3 hws-glass-subcard rounded-2xl flex justify-between items-center">
                <span className="text-slate-600 font-semibold">Saldo Tabungan Umum Anda:</span>
                <span className="font-mono font-black text-sky-700 text-sm">
                  {formatRupiah(currentMember.saldoUmum)}
                </span>
              </div>

              {tfError && (
                <div className="p-2.5 bg-red-50 border border-red-300 text-red-800 rounded-xl flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                  <span>{tfError}</span>
                </div>
              )}

              {tfSuccess && (
                <div className="p-2.5 bg-emerald-50 border border-emerald-300 text-emerald-800 rounded-xl flex items-center gap-2">
                  <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{tfSuccess}</span>
                </div>
              )}

              {/* TAHAP 1: INPUT TUJUAN & NOMINAL */}
              {tfStep === 'input' && (
                <form onSubmit={handleProceedToConfirm} className="space-y-3.5">
                  <div>
                    <label className="block font-bold text-[#07261e] mb-1">
                      No. Rekening / Anggota / HP Penerima *
                    </label>
                    <input
                      type="text"
                      required
                      value={tfTargetRek}
                      onChange={(e) => setTfTargetRek(e.target.value)}
                      placeholder="Masukkan No. Rekening / Anggota"
                      className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] font-mono text-xs focus:outline-none focus:ring-2 focus:ring-[#082d23]/30"
                    />

                    {targetMemberRecipient ? (
                      <div className="mt-2.5 p-3 bg-emerald-50/90 border border-emerald-300 rounded-2xl flex items-center gap-3 shadow-sm">
                        <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-bold text-base shrink-0">
                          ✓
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-[10px] text-emerald-700 font-extrabold uppercase tracking-wider">
                            Penerima Ditemukan:
                          </div>
                          <div className="font-extrabold text-[#07261e] text-xs sm:text-sm truncate">
                            {targetMemberRecipient.nama}
                          </div>
                          <div className="text-[11px] text-slate-600 font-mono">
                            Rek: {targetMemberRecipient.nomorRekening} • KCP {targetMemberRecipient.wilayah}
                          </div>
                        </div>
                      </div>
                    ) : tfTargetRek.trim().length >= 4 ? (
                      <div className="mt-2 text-[11px] text-amber-700 flex items-center gap-1.5 font-semibold">
                        <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                        <span>Memeriksa kecocokan nomor rekening penerima...</span>
                      </div>
                    ) : null}
                  </div>

                  <div>
                    <label className="block font-bold text-[#07261e] mb-1">
                      Nominal Transfer (Rp) *
                    </label>
                    <input
                      type="number"
                      required
                      min={1}
                      max={currentMember.saldoUmum}
                      value={tfNominal}
                      onChange={(e) => setTfNominal(e.target.value)}
                      placeholder="Contoh: 50000"
                      className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#082d23]/30"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-[#07261e] mb-1">
                      Catatan / Berita Transfer (Opsional)
                    </label>
                    <input
                      type="text"
                      value={tfCatatan}
                      onChange={(e) => setTfCatatan(e.target.value)}
                      placeholder="Keterangan pembayaran / kebutuhan"
                      className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] text-xs focus:outline-none focus:ring-2 focus:ring-[#082d23]/30"
                    />
                  </div>

                  <div className="pt-2 flex gap-2">
                    <button
                      type="button"
                      onClick={() => setShowTransferModal(false)}
                      className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      disabled={!targetMemberRecipient || !tfNominal}
                      className="flex-1 py-2.5 hws-navy-pattern-header hover:brightness-110 disabled:opacity-50 text-white font-black rounded-xl shadow-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      Lanjut ke Konfirmasi
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </form>
              )}

              {/* TAHAP 2: KONFIRMASI RINCIAN TRANSFER SEBELUM PIN */}
              {tfStep === 'confirm' && targetMemberRecipient && (
                <div className="space-y-3.5">
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl space-y-1 text-center">
                    <div className="font-extrabold text-amber-800 text-xs flex items-center justify-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-amber-600" />
                      Konfirmasi Transfer Dana
                    </div>
                    <p className="text-[11px] text-slate-600">
                      Periksa rincian transfer dengan teliti sebelum memasukkan PIN persetujuan.
                    </p>
                  </div>

                  <div className="hws-glass-subcard rounded-2xl p-3.5 space-y-2 text-xs">
                    <div className="flex justify-between py-1 border-b border-slate-200">
                      <span className="text-slate-600">Pengirim:</span>
                      <span className="font-bold text-[#07261e] text-right">
                        {currentMember.nama} ({currentMember.nomorRekening})
                      </span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-slate-200">
                      <span className="text-slate-600">Penerima Tujuan:</span>
                      <span className="font-extrabold text-[#082d23] text-right">
                        {targetMemberRecipient.nama}
                      </span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-slate-200">
                      <span className="text-slate-600">No. Rekening Tujuan:</span>
                      <span className="font-mono font-bold text-sky-700">
                        {targetMemberRecipient.nomorRekening} (KCP {targetMemberRecipient.wilayah})
                      </span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-slate-200">
                      <span className="text-slate-600">Nominal Transfer:</span>
                      <span className="font-mono font-black text-[#07261e] text-sm">
                        {formatRupiah(Number(tfNominal))}
                      </span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-slate-200">
                      <span className="text-slate-600">Biaya Administrasi:</span>
                      <span className="font-bold text-emerald-700">
                        Rp 0 (Gratis Sesama Anggota)
                      </span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-slate-200">
                      <span className="text-slate-600">Catatan / Berita:</span>
                      <span className="text-[#07261e] text-right">
                        {tfCatatan || '-'}
                      </span>
                    </div>
                    <div className="flex justify-between pt-1">
                      <span className="font-bold text-[#07261e]">Total Pengurangan Saldo:</span>
                      <span className="font-mono font-black text-amber-700 text-sm">
                        {formatRupiah(Number(tfNominal))}
                      </span>
                    </div>
                  </div>

                  <div className="pt-2 flex gap-2">
                    <button
                      type="button"
                      onClick={() => setTfStep('input')}
                      className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold transition-all cursor-pointer"
                    >
                      Ubah Rincian
                    </button>
                    <button
                      type="button"
                      onClick={() => setTfStep('pin')}
                      className="flex-1 py-2.5 hws-navy-pattern-header hover:brightness-110 text-white font-black rounded-xl shadow-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      Setuju & Masukkan PIN
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* TAHAP 3: MASUKKAN PIN UNTUK PERSETUJUAN KIRIM */}
              {tfStep === 'pin' && targetMemberRecipient && (
                <form onSubmit={handleTransferSubmit} className="space-y-3.5">
                  <div className="p-3 hws-glass-subcard rounded-2xl text-center space-y-1">
                    <div className="text-[11px] text-slate-600">Mengirimkan sejumlah:</div>
                    <div className="text-lg font-black font-mono text-[#082d23]">
                      {formatRupiah(Number(tfNominal))}
                    </div>
                    <div className="text-[11px] text-slate-700">
                      Kepada: <b className="text-[#07261e]">{targetMemberRecipient.nama}</b> ({targetMemberRecipient.nomorRekening})
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-[#07261e] mb-1 text-center">
                      Masukkan PIN Transaksi Anda (6 Digit) *
                    </label>
                    <input
                      type="password"
                      required
                      autoFocus
                      maxLength={6}
                      value={tfPin}
                      onChange={(e) => setTfPin(e.target.value.replace(/\D/g, ''))}
                      placeholder="••••••"
                      className="w-full px-3 py-3 bg-white border border-[#082d23]/25 rounded-xl text-[#07261e] font-mono text-center tracking-[0.5em] text-lg focus:outline-none focus:ring-2 focus:ring-[#082d23]/30"
                    />
                    <div className="flex justify-between items-center text-[10px] text-slate-600 mt-2 px-1">
                      <span>PIN default awal: 123456</span>
                      <button
                        type="button"
                        onClick={() => setShowChangePinInTransfer(!showChangePinInTransfer)}
                        className="text-[#082d23] hover:underline font-bold cursor-pointer"
                      >
                        {showChangePinInTransfer ? 'Tutup Ganti PIN' : 'Ganti PIN 6-Digit?'}
                      </button>
                    </div>

                    {showChangePinInTransfer && (
                      <div className="mt-3 p-3 bg-amber-50/70 rounded-2xl border border-amber-300 space-y-2 text-left">
                        <div className="text-xs font-extrabold text-amber-900">
                          Ganti PIN Transaksi (6-Digit)
                        </div>
                        {pinChangeMsg && (
                          <div className={`p-1.5 rounded-lg text-[10px] font-bold ${pinChangeMsg.startsWith('✓') ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>
                            {pinChangeMsg}
                          </div>
                        )}
                        <div>
                          <label className="block text-[10px] text-slate-700 font-semibold">Password Login Anda</label>
                          <input
                            type="password"
                            value={pinChangePassword}
                            onChange={(e) => setPinChangePassword(e.target.value)}
                            placeholder="Konfirmasi password akun"
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-[#07261e] text-xs"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10px] text-slate-700 font-semibold">PIN 6-Digit Baru</label>
                            <input
                              type="password"
                              maxLength={6}
                              value={pinChangeNewPin}
                              onChange={(e) => setPinChangeNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                              placeholder="6 digit baru"
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-[#07261e] font-mono text-center text-xs tracking-widest"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-700 font-semibold">Ulangi PIN Baru</label>
                            <input
                              type="password"
                              maxLength={6}
                              value={pinChangeConfirmPin}
                              onChange={(e) => setPinChangeConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                              placeholder="Ulangi 6 digit"
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-[#07261e] font-mono text-center text-xs tracking-widest"
                            />
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={handleChangePinInTransfer}
                          className="w-full py-1.5 hws-navy-pattern-header text-white font-bold text-xs rounded-lg transition-all cursor-pointer"
                        >
                          Simpan PIN Baru & Lanjutkan
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="pt-2 flex gap-2">
                    <button
                      type="button"
                      onClick={() => setTfStep('confirm')}
                      className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold cursor-pointer"
                    >
                      Kembali
                    </button>
                    <button
                      type="submit"
                      disabled={tfPin.length !== 6}
                      className="flex-1 py-2.5 hws-navy-pattern-header hover:brightness-110 disabled:opacity-45 disabled:cursor-not-allowed text-white font-black rounded-xl shadow-lg transition-all cursor-pointer"
                    >
                      Kirim Transfer Sekarang
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: TARIK TABUNGAN UMUM ================= */}
      {showTarikModal && (
        <div className="fixed inset-0 z-50 bg-[#041d17]/55 backdrop-blur-md flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white/92 backdrop-blur-2xl text-[#07261e] border border-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden my-4">
            <div className="p-4 hws-navy-pattern-header border-b border-white/20 flex items-center justify-between text-white">
              <div className="flex items-center gap-2">
                <ArrowDownLeft className="w-5 h-5 text-sky-300" />
                <h3 className="text-sm font-extrabold text-white">
                  Penarikan Saldo Tabungan (Umum / Wajib)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowTarikModal(false)}
                className="w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleTarikSubmit} className="p-4 space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-[#07261e] mb-1.5">
                  Pilih Sumber Tabungan yang Ditarik:
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setTarikJenisTabungan('umum');
                      setTarikNominal('');
                    }}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      tarikJenisTabungan === 'umum'
                        ? 'bg-sky-50 border-sky-400 text-sky-900 shadow-sm ring-1 ring-sky-300'
                        : 'bg-white/80 border-slate-200 text-slate-600 hover:bg-white'
                    }`}
                  >
                    <div className="font-extrabold text-xs">Tabungan Umum</div>
                    <div className="text-[11px] font-mono font-bold text-sky-700 mt-0.5">
                      {formatRupiah(currentMember.saldoUmum)}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setTarikJenisTabungan('pokok');
                      setTarikNominal('');
                    }}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer relative overflow-hidden ${
                      tarikJenisTabungan === 'pokok'
                        ? 'bg-amber-50 border-amber-400 text-amber-900 shadow-sm ring-1 ring-amber-300'
                        : 'bg-white/80 border-slate-200 text-slate-600 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <div className="font-extrabold text-xs">Simpanan Wajib</div>
                      {currentMember.isPokokLocked ? (
                        <span className="text-[10px] bg-red-100 text-red-700 border border-red-200 px-1.5 py-0.5 rounded-md font-bold flex items-center gap-1">
                          <Lock className="w-2.5 h-2.5" /> Terkunci
                        </span>
                      ) : (
                        <span className="text-[10px] bg-emerald-100 text-emerald-700 border border-emerald-200 px-1.5 py-0.5 rounded-md font-bold flex items-center gap-1">
                          <Unlock className="w-2.5 h-2.5" /> Terbuka
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-mono font-bold text-amber-700 mt-0.5">
                      {formatRupiah(currentMember.saldoPokok)}
                    </div>
                  </button>
                </div>
              </div>

              {tarikJenisTabungan === 'pokok' && (
                <div
                  className={`p-3 rounded-2xl border text-xs space-y-1 ${
                    currentMember.isPokokLocked
                      ? 'bg-red-50 border-red-200 text-red-800'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  }`}
                >
                  <div className="font-extrabold flex items-center gap-1.5">
                    {currentMember.isPokokLocked ? (
                      <>
                        <Lock className="w-4 h-4 text-red-600" />
                        <span>Simpanan Wajib Sedang Dikunci (Locked)</span>
                      </>
                    ) : (
                      <>
                        <Unlock className="w-4 h-4 text-emerald-600" />
                        <span>Simpanan Wajib Terbuka (Unlocked)</span>
                      </>
                    )}
                  </div>
                  <p className="text-[11px] opacity-90 leading-relaxed">
                    {currentMember.isPokokLocked
                      ? 'Penarikan simpanan wajib saat ini dikunci. Pembukaan kunci harus diajukan oleh Admin Write dengan mengetik alasan resmi dan disahkan oleh Admin Approval.'
                      : 'Pembukaan kunci penarikan simpanan wajib telah disetujui oleh pengurus koperasi. Anda dapat mencairkan dana ini ke rekening bank pribadi Anda.'}
                  </p>
                </div>
              )}

              <div className="p-3 hws-glass-subcard rounded-2xl space-y-1">
                <div className="text-slate-600 text-[11px] font-medium">Rekening Bank Pribadi Tujuan:</div>
                <div className="font-extrabold text-[#07261e] text-xs">
                  {currentMember.bankPribadi.namaBank} ({currentMember.bankPribadi.nomorRekening})
                </div>
                <div className="text-[10px] text-slate-600">a/n {currentMember.bankPribadi.atasNama}</div>
              </div>

              {tarikError && (
                <div className="p-2.5 bg-red-50 border border-red-300 text-red-800 rounded-xl flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                  <span>{tarikError}</span>
                </div>
              )}

              <div>
                <label className="block font-bold text-[#07261e] mb-1">
                  Nominal Penarikan (Rp) *
                </label>
                <input
                  type="number"
                  required
                  disabled={tarikJenisTabungan === 'pokok' && currentMember.isPokokLocked}
                  min={1}
                  max={tarikJenisTabungan === 'pokok' ? currentMember.saldoPokok : currentMember.saldoUmum}
                  value={tarikNominal}
                  onChange={(e) => setTarikNominal(e.target.value)}
                  placeholder={tarikJenisTabungan === 'pokok' && currentMember.isPokokLocked ? 'Penarikan dikunci oleh admin' : 'Ketik nominal rupiah'}
                  className="w-full px-3 py-2 bg-white/90 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed border border-[#082d23]/20 rounded-xl text-[#07261e] font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#082d23]/30"
                />
                <div className="text-[10px] text-slate-600 mt-1 flex justify-between">
                  <span>Maksimal Saldo: {formatRupiah(tarikJenisTabungan === 'pokok' ? currentMember.saldoPokok : currentMember.saldoUmum)}</span>
                  {!(tarikJenisTabungan === 'pokok' && currentMember.isPokokLocked) && (
                    <button
                      type="button"
                      onClick={() => setTarikNominal(String(tarikJenisTabungan === 'pokok' ? currentMember.saldoPokok : currentMember.saldoUmum))}
                      className="text-[#082d23] hover:underline font-bold cursor-pointer"
                    >
                      Tarik Semua
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block font-bold text-[#07261e] mb-1">
                  Keperluan / Catatan (Opsional)
                </label>
                <input
                  type="text"
                  disabled={tarikJenisTabungan === 'pokok' && currentMember.isPokokLocked}
                  value={tarikCatatan}
                  onChange={(e) => setTarikCatatan(e.target.value)}
                  className="w-full px-3 py-2 bg-white/90 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed border border-[#082d23]/20 rounded-xl text-[#07261e] text-xs"
                />
              </div>

              <div className="p-3 rounded-2xl bg-amber-50/80 border border-amber-200 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="block font-bold text-amber-900 text-xs flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
                    <span>PIN Transaksi (6 Digit) *</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowBiometricPolicyModal(true)}
                    className="text-[10px] text-amber-800 hover:underline flex items-center gap-1 cursor-pointer font-bold"
                  >
                    <Fingerprint className="w-3 h-3" />
                    <span>Aturan Biometrik & PIN</span>
                  </button>
                </div>
                <input
                  type="password"
                  required
                  maxLength={6}
                  disabled={tarikJenisTabungan === 'pokok' && currentMember.isPokokLocked}
                  value={tarikPin}
                  onChange={(e) => setTarikPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="••••••"
                  className="w-full px-3 py-2 bg-white disabled:bg-slate-100 border border-amber-300 rounded-xl text-[#07261e] font-mono text-center tracking-widest text-base focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
                <div className="text-[10px] text-slate-600 leading-snug">
                  *Sesuai standar keamanan perbankan, biometrik sidik jari hanya untuk Login Cepat. Penarikan dana wajib otentikasi PIN Transaksi 6 digit.
                </div>
              </div>

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowTarikModal(false);
                    setTarikPin('');
                  }}
                  className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold transition-colors cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={!tarikNominal || !tarikPin || tarikPin.length !== 6 || (tarikJenisTabungan === 'pokok' && currentMember.isPokokLocked)}
                  className="flex-1 py-2.5 hws-navy-pattern-header hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed text-white font-black rounded-xl shadow-lg transition-all cursor-pointer"
                >
                  {tarikJenisTabungan === 'pokok' && currentMember.isPokokLocked ? '🔒 Tabungan Pokok Terkunci' : 'Tarik Dana Sekarang'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODALS ================= */}
      <BiometricPolicyModal
        isOpen={showBiometricPolicyModal}
        onClose={() => setShowBiometricPolicyModal(false)}
      />
      {showSettings && (
        <SettingModal
          state={state}
          updateState={updateState}
          currentMember={currentMember}
          initialSubModal={settingsInitialSubModal}
          onClose={() => {
            setShowSettings(false);
            setSettingsInitialSubModal(null);
          }}
          onLogout={onLogout}
          onOpenKta={() => setShowKtaModal(true)}
          onOpenMutasi={() => setActiveMenu('mutasi')}
          onOpenChat={() => setActiveMenu('chat')}
        />
      )}

      {showKtaModal && (
        <KtaDigitalModal
          member={currentMember}
          onClose={() => setShowKtaModal(false)}
        />
      )}

      {/* ================= FLOATING BACK / LOGOUT TOAST ================= */}
      {backToast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[100] px-4 py-2.5 hws-navy-pattern-header border border-white/30 text-white text-xs sm:text-sm font-bold rounded-2xl shadow-2xl animate-bounce flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-amber-300 animate-ping" />
          <span>{backToast}</span>
        </div>
      )}

      {/* ================= MODAL PUSAT & PREFERENSI NOTIFIKASI ANGGOTA ================= */}
      {showNotifPanel && (
        <div
          className="fixed inset-0 z-[120] bg-[#041d17]/55 backdrop-blur-md flex items-center justify-center p-3 sm:p-4"
          onClick={() => setShowNotifPanel(false)}
        >
          <div
            className="w-full max-w-md bg-white/92 backdrop-blur-2xl border border-white rounded-3xl shadow-2xl overflow-hidden text-[#07261e]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="p-4 hws-navy-pattern-header border-b border-white/20 flex items-center justify-between gap-2 text-white">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center text-amber-300">
                  <BellRing className={`w-4 h-4 ${isBellShaking ? 'animate-bell-shake' : ''}`} />
                </div>
                <div>
                  <h3 className="text-sm font-black text-white leading-tight">
                    Preferensi & Pusat Notifikasi
                  </h3>
                  <p className="text-[11px] text-emerald-100/80">
                    Pilih kategori notifikasi yang ingin Anda terima
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowNotifPanel(false)}
                className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
                aria-label="Tutup panel notifikasi"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-4 max-h-[80vh] overflow-y-auto">
              {/* Bar Status & Tes Lonceng */}
              <div className="flex flex-wrap items-center justify-between gap-2 hws-glass-subcard rounded-2xl p-2.5">
                <button
                  type="button"
                  onClick={handleTestMemberBellAndNotif}
                  className="px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-800 text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Tes Lonceng & Suara
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await sendTestDevicePush(currentMember.id, 'member');
                    setPrefsSavedBanner(
                      res.pushSubscribed
                        ? 'Push Device aktif! Notifikasi muncul walau aplikasi tertutup.'
                        : 'Izin notifikasi belum aktif — aktifkan izin notifikasi di browser/perangkat.'
                    );
                    setTimeout(() => setPrefsSavedBanner(null), 3500);
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-[11px] font-bold transition-colors cursor-pointer"
                >
                  Izin Push Device
                </button>
              </div>

              {prefsSavedBanner && (
                <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs font-bold flex items-center gap-2">
                  <CheckCircle className="w-4 h-4 shrink-0" />
                  <span>{prefsSavedBanner}</span>
                </div>
              )}

              {/* Preset Cepat */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#082d23]" />
                  <span>Mode Cepat</span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      handleSaveNotifPrefs(
                        { ...DEFAULT_MEMBER_NOTIFICATION_PREFS },
                        'Mode Semua Notifikasi diaktifkan.'
                      )
                    }
                    className={`py-2 px-2 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                      notifPrefs.transaksiPenting &&
                      notifPrefs.chatAdmin &&
                      notifPrefs.suratMasuk &&
                      notifPrefs.infoUmum
                        ? 'hws-navy-pattern-header text-white border-white/30'
                        : 'bg-white/80 hover:bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    Semua Aktif
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleSaveNotifPrefs(
                        {
                          transaksiPenting: true,
                          chatAdmin: true,
                          suratMasuk: false,
                          infoUmum: false,
                        },
                        'Hanya Transaksi Penting & Chat Admin yang aktif.'
                      )
                    }
                    className={`py-2 px-2 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                      notifPrefs.transaksiPenting &&
                      notifPrefs.chatAdmin &&
                      !notifPrefs.suratMasuk &&
                      !notifPrefs.infoUmum
                        ? 'hws-navy-pattern-header text-white border-white/30'
                        : 'bg-white/80 hover:bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    Transaksi & Chat
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleSaveNotifPrefs(
                        {
                          transaksiPenting: true,
                          chatAdmin: false,
                          suratMasuk: false,
                          infoUmum: false,
                        },
                        'Hanya Transaksi Penting yang aktif.'
                      )
                    }
                    className={`py-2 px-2 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                      notifPrefs.transaksiPenting &&
                      !notifPrefs.chatAdmin &&
                      !notifPrefs.suratMasuk &&
                      !notifPrefs.infoUmum
                        ? 'hws-navy-pattern-header text-white border-white/30'
                        : 'bg-white/80 hover:bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    Hanya Transaksi
                  </button>
                </div>
              </div>

              {/* Pengaturan Per Kategori */}
              <div className="space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  Pilih Kategori Notifikasi
                </div>

                {[
                  {
                    key: 'transaksiPenting' as NotificationCategoryKey,
                    title: 'Transaksi Penting & Approval',
                    desc: 'Verifikasi setoran disetujui/ditolak & mutasi saldo tabungan',
                    icon: <Wallet className="w-4 h-4 text-emerald-700" />,
                  },
                  {
                    key: 'chatAdmin' as NotificationCategoryKey,
                    title: 'Chat Online Admin',
                    desc: 'Pesan balasan & informasi langsung dari pengurus koperasi',
                    icon: <MessageSquare className="w-4 h-4 text-sky-700" />,
                  },
                  {
                    key: 'suratMasuk' as NotificationCategoryKey,
                    title: 'Surat Resmi & Edaran',
                    desc: 'Surat resmi dan pemberitahuan penting untuk anggota',
                    icon: <Mail className="w-4 h-4 text-indigo-700" />,
                  },
                  {
                    key: 'infoUmum' as NotificationCategoryKey,
                    title: 'Informasi & Pembaruan Umum',
                    desc: 'Pengumuman sistem & info kegiatan koperasi lainnya',
                    icon: <Bell className="w-4 h-4 text-amber-700" />,
                  },
                ].map((cat) => {
                  const enabled = notifPrefs[cat.key];
                  return (
                    <button
                      key={cat.key}
                      type="button"
                      onClick={() => handleToggleNotifCategory(cat.key)}
                      className={`w-full text-left p-3 rounded-2xl border transition-all flex items-center justify-between gap-3 cursor-pointer ${
                        enabled
                          ? 'bg-white border-[#082d23]/20 shadow-sm hover:border-[#082d23]/40'
                          : 'bg-slate-50/80 border-slate-200 opacity-75 hover:opacity-100'
                      }`}
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0 mt-0.5">
                          {cat.icon}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold text-[#07261e]">{cat.title}</div>
                          <div className="text-[11px] text-slate-600 leading-snug">{cat.desc}</div>
                        </div>
                      </div>
                      <span
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                          enabled ? 'bg-[#0b4233]' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                            enabled ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Ringkasan Aktivitas Belum Dibaca */}
              {(unreadChatCount > 0 || unreadSuratCount > 0 || unreadMemberNotificationsCount > 0 || hasKewajibanReminder) && (
                <div className="pt-2 border-t border-slate-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                      Menunggu Dibaca
                    </span>
                    {unreadMemberNotificationsCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setUnreadSystemAlerts(0);
                          markMemberNotificationsRead().catch(() => {});
                        }}
                        className="text-[10px] font-bold text-[#082d23] hover:underline cursor-pointer"
                      >
                        Tandai Dibaca
                      </button>
                    )}
                  </div>
                  {hasKewajibanReminder && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowNotifPanel(false);
                        setActiveMenu('setoran');
                      }}
                      className="w-full p-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 flex items-center justify-between gap-2 text-left text-xs font-bold text-amber-900 cursor-pointer"
                    >
                      <span className="truncate">
                        ⏰ Kewajiban {monthlyKewajibanStatus.monthLabel} kurang {formatRupiah(monthlyKewajibanStatus.remaining)}
                      </span>
                      <span className="text-[11px] underline shrink-0">Setor ›</span>
                    </button>
                  )}
                  {unreadMemberNotificationsList.slice(0, 4).map((notifItem) => (
                    <button
                      key={notifItem.id}
                      type="button"
                      onClick={() => {
                        setShowNotifPanel(false);
                        setUnreadSystemAlerts(0);
                        markMemberNotificationsRead().catch(() => {});
                        setActiveMenu('mutasi');
                      }}
                      className="w-full p-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 flex items-center justify-between gap-2 text-left text-xs font-bold text-emerald-800 cursor-pointer"
                    >
                      <span className="truncate">
                        {notifItem.title}: {notifItem.body}
                      </span>
                      <span className="text-[11px] underline shrink-0">Mutasi ›</span>
                    </button>
                  ))}
                  {unreadChatCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowNotifPanel(false);
                        setActiveMenu('chat');
                      }}
                      className="w-full p-2.5 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 flex items-center justify-between text-xs font-bold text-sky-800 cursor-pointer"
                    >
                      <span>💬 {unreadChatCount} Pesan Chat Admin belum dibaca</span>
                      <span className="text-[11px] underline">Buka Chat ›</span>
                    </button>
                  )}
                  {unreadSuratCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowNotifPanel(false);
                        setActiveMenu('surat');
                      }}
                      className="w-full p-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 flex items-center justify-between text-xs font-bold text-indigo-800 cursor-pointer"
                    >
                      <span>📬 {unreadSuratCount} Surat Resmi belum dibaca</span>
                      <span className="text-[11px] underline">Buka Surat ›</span>
                    </button>
                  )}
                </div>
              )}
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
        currentMember={currentMember}
      />
    </div>
  );
};
