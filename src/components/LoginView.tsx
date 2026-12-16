import React, { useState, useEffect, useRef } from 'react';
import { LogoHws } from '../lib/logo';
import { AppState, MemberUser, AdminUser, WilayahKoperasi, SetoranVerifikasi } from '../types';
import {
  generateNomorRekening,
  createAuditLog,
  registerMemberOnline,
  validateMemberBiodata,
  getWibDateStr,
  getWibTimeStr,
  formatRupiah,
  fetchStateFromServer,
  commitLocalStatePatch,
  scheduleShardedFirestoreSync,
} from '../lib/storage';
import { detectPlatform } from '../lib/activityLogger';
import { processProofImageFile } from '../lib/imageUpload';
import { uploadToCloudStorage } from '../lib/cloudStorage';
import { convertStaticToDynamicQris } from '../lib/qris';
import {
  decodeQrisFromImageClient,
  generateDynamicQrisPosterJpg,
  generateQrCodeDataUrl,
} from '../lib/qrisClient';
import {
  authenticateBiometric,
  clearBiometricData,
  hasRegisteredHardwareCredential,
  isPlatformBiometricSupported,
} from '../lib/webauthn';
import { InstallAppModal } from './InstallAppModal';
import { BiometricPolicyModal } from './BiometricPolicyModal';
import {
  Fingerprint,
  Lock,
  User,
  KeyRound,
  ArrowRight,
  ShieldCheck,
  UserPlus,
  HelpCircle,
  X,
  Upload,
  CheckCircle2,
  AlertCircle,
  Key,
  Check,
  Eye,
  EyeOff,
  Download,
  Smartphone,
  Monitor,
  CheckSquare,
  Square,
  QrCode,
  Sparkles,
  RefreshCw,
} from 'lucide-react';

interface LoginViewProps {
  state: AppState;
  updateState: (updater: (prev: AppState) => AppState) => Promise<void>;
  onLoginMember: (member: MemberUser) => void;
  onLoginAdmin: (admin: AdminUser) => void;
}

export const LoginView: React.FC<LoginViewProps> = ({
  state,
  updateState,
  onLoginMember,
  onLoginAdmin,
}) => {
  const [activeTab, setActiveTab] = useState<'member' | 'admin'>('member');

  // Anggota login fields
  const [memberIdentifier, setMemberIdentifier] = useState('');
  const [memberPassword, setMemberPassword] = useState('');
  const [showMemberPassword, setShowMemberPassword] = useState(false);

  // Admin login fields
  const [adminUsername, setAdminUsername] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);

  // Password visibility states for registration & reset (Req 22)
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [showRegConfirmPassword, setShowRegConfirmPassword] = useState(false);
  const [showRegPin, setShowRegPin] = useState(false);
  const [showResetPassword, setShowResetPassword] = useState(false);

  // Raw App Install Wizard with SDK Validation & Terms (Req 9 & 16)
  const [installWizardApp, setInstallWizardApp] = useState<'apk' | 'exe' | 'ios' | null>(null);
  const [agreeSdkTerms, setAgreeSdkTerms] = useState(false);
  const [isInstalling, setIsInstalling] = useState(false);
  const [installProgress, setInstallProgress] = useState(0);
  const [installDone, setInstallDone] = useState(false);

  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [liveMaintenanceLock, setLiveMaintenanceLock] = useState(state.maintenanceLock);

  useEffect(() => {
    setLiveMaintenanceLock(state.maintenanceLock);
  }, [state.maintenanceLock]);

  useEffect(() => {
    let active = true;
    const syncMaintStatus = async () => {
      try {
        const res = await fetch('/api/maintenance/status', { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        if (active && data && typeof data === 'object') {
          setLiveMaintenanceLock(data);
        }
      } catch {}
    };
    syncMaintStatus();
    const timer = setInterval(syncMaintStatus, 10000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  const activeMaintenanceLock = liveMaintenanceLock?.isLocked
    ? liveMaintenanceLock
    : state.maintenanceLock?.isLocked
    ? state.maintenanceLock
    : liveMaintenanceLock || state.maintenanceLock;

  const checkLiveMaintenanceLock = async () => {
    if (activeMaintenanceLock?.isLocked) return activeMaintenanceLock;
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 1500);
      const res = await fetch('/api/maintenance/status', {
        cache: 'no-store',
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (res.ok) {
        const data = await res.json();
        if (data && typeof data === 'object') {
          setLiveMaintenanceLock(data);
          return data;
        }
      }
    } catch {}
    return activeMaintenanceLock;
  };

  // Pengingat Password & User ID di Perangkat (Req 2, 6, 24, 25)
  const [rememberAccount, setRememberAccount] = useState<boolean>(() => {
    return typeof window !== 'undefined' && localStorage.getItem('hws_remember_pref') !== 'false';
  });

  const [savedMemberAccount, setSavedMemberAccount] = useState<{
    identifier: string;
    nama: string;
    password?: string;
  } | null>(() => {
    try {
      const data = localStorage.getItem('hws_saved_member_account');
      return data ? JSON.parse(data) : null;
    } catch {
      return null;
    }
  });

  const [savedAdminAccount, setSavedAdminAccount] = useState<{
    username: string;
    nama: string;
    password?: string;
  } | null>(() => {
    try {
      const data = localStorage.getItem('hws_saved_admin_account');
      return data ? JSON.parse(data) : null;
    } catch {
      return null;
    }
  });

  // Auto-fill form from saved reminder on mount or tab change
  useEffect(() => {
    if (activeTab === 'member' && savedMemberAccount) {
      if (!memberIdentifier) setMemberIdentifier(savedMemberAccount.identifier);
      if (!memberPassword && savedMemberAccount.password) setMemberPassword(savedMemberAccount.password);
    } else if (activeTab === 'admin' && savedAdminAccount) {
      if (!adminUsername) setAdminUsername(savedAdminAccount.username);
      if (!adminPassword && savedAdminAccount.password) setAdminPassword(savedAdminAccount.password);
    }
  }, [activeTab]);

  // Modals
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [showForgotModal, setShowForgotModal] = useState<'id' | 'password' | null>(null);
  const [showDownloadAppModal, setShowDownloadAppModal] = useState(false);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);

  // Biometric Device Connection State (Req 7 & User Req 1)
  const [showBiometricModal, setShowBiometricModal] = useState(false);
  const [biometricMethod] = useState<'fingerprint'>('fingerprint');
  const [biometricStatus, setBiometricStatus] = useState<'connecting' | 'ready' | 'scanning' | 'success' | 'failed'>('ready');
  const [biometricTargetUser, setBiometricTargetUser] = useState('');
  const [biometricMsg, setBiometricMsg] = useState('');
  const [biometricMode, setBiometricMode] = useState<'native_prompt' | 'sensor_pad'>('sensor_pad');
  const [biometricProgress, setBiometricProgress] = useState<number>(0);
  const scanTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isScanningHoldRef = useRef<boolean>(false);
  const bioHoldCompletedRef = useRef<boolean>(false);
  const [showBiometricPolicyModal, setShowBiometricPolicyModal] = useState(false);
  const [isMobileEnv, setIsMobileEnv] = useState(false);

  useEffect(() => {
    const checkMobile = () => {
      if (typeof window === 'undefined') return false;
      const ua = navigator.userAgent || '';
      const isMobileUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
      const isTouch = navigator.maxTouchPoints > 0;
      const isSmall = window.innerWidth <= 768;
      const isPwa = window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
      return isMobileUA || (isTouch && isSmall) || isPwa;
    };
    setIsMobileEnv(checkMobile());
  }, []);

  // Device Back Button: Menutup menu / modal yang telah dibuka (Req 3)
  useEffect(() => {
    const handleDeviceBack = () => {
      if (showBiometricModal) {
        setShowBiometricModal(false);
      } else if (showRegisterModal) {
        setShowRegisterModal(false);
      } else if (showForgotModal) {
        setShowForgotModal(null);
      } else if (showDownloadAppModal) {
        setShowDownloadAppModal(false);
      } else if (showIosGuide) {
        setShowIosGuide(false);
      }
    };
    window.addEventListener('app:back_press', handleDeviceBack);
    return () => window.removeEventListener('app:back_press', handleDeviceBack);
  }, [showBiometricModal, showRegisterModal, showForgotModal, showDownloadAppModal, showIosGuide]);

  useEffect(() => {
    const handler = (e: any) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handlePwaInstall = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice?.outcome === 'accepted') {
        setSuccessMessage('✓ Koperasi HWS berhasil dipasang di perangkat Anda!');
        setShowDownloadAppModal(false);
      }
      setDeferredPrompt(null);
    } else {
      setSuccessMessage('Untuk memasang di Android: Buka menu Chrome (titik tiga) lalu pilih "Instal Aplikasi" atau "Tambahkan ke Layar Utama".');
    }
  };

  // Requirement C: Pemasangan aplikasi mentah dengan validasi antivirus & Syarat Ketentuan
  const handleStartInstall = (appType: 'apk' | 'exe' | 'ios') => {
    setInstallWizardApp(appType);
    setAgreeSdkTerms(false);
    setIsInstalling(false);
    setInstallProgress(0);
    setInstallDone(false);
  };

  const handleExecuteInstall = () => {
    if (!agreeSdkTerms || !installWizardApp) return;
    setIsInstalling(true);
    setInstallProgress(25);

    setTimeout(() => setInstallProgress(60), 300);
    setTimeout(() => setInstallProgress(85), 650);
    setTimeout(() => {
      setInstallProgress(100);
      setIsInstalling(false);
      setInstallDone(true);

      if (installWizardApp === 'apk') {
        const a = document.createElement('a');
        a.href = '/api/download/android-launcher';
        a.download = 'Koperasi-HWS-Android.html';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setSuccessMessage('✓ Launcher resmi Android Koperasi HWS berhasil diunduh! Buka lewat Chrome lalu pilih "Instal Aplikasi".');
      } else if (installWizardApp === 'exe') {
        const a = document.createElement('a');
        a.href = '/api/download/exe';
        a.download = 'koperasi-hws-setup.exe';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setSuccessMessage('✓ Berkas installer desktop .EXE resmi berhasil diunduh dan siap dijalankan!');
      } else if (installWizardApp === 'ios') {
        const a = document.createElement('a');
        a.href = '/api/download/ios';
        a.download = 'koperasi-hws.mobileconfig';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setSuccessMessage('✓ Pemasangan profil WebClip Koperasi HWS di perangkat Apple iOS selesai disiapkan!');
      }
    }, 1000);
  };

  const handleFinishInstallAndEnterLogin = () => {
    setInstallWizardApp(null);
    setShowDownloadAppModal(false);
    setInstallDone(false);
    setSuccessMessage('✓ Pemasangan & persetujuan syarat ketentuan selesai. Silakan login ke akun Anda!');
  };

  const INITIAL_REG_FORM = {
    nama: '',
    nik: '',
    whatsapp: '',
    email: '',
    wilayah: 'Cengkareng' as WilayahKoperasi,
    alamatLengkap: '',
    provinsi: 'DKI Jakarta',
    kota: 'Jakarta Barat',
    kecamatan: 'Cengkareng',
    kelurahan: '',
    rt: '001',
    rw: '001',
    kodePos: '',
    namaBank: 'Bank Central Asia (BCA)',
    nomorRekeningBank: '',
    atasNamaBank: '',
    password: '',
    confirmPassword: '',
    pinTransaksi: '',
    confirmPinTransaksi: '',
    securityQuestion: 'Nama hewan peliharaan pertama?',
    securityAnswer: '',
    ktpPhotoUrl: '',
  };

  // Register Form State
  const [regForm, setRegForm] = useState(INITIAL_REG_FORM);

  // State untuk Registrasi Mandiri Anggota (Req 1) + Opsional Setoran Awal QRIS Dinamis
  const [regError, setRegError] = useState('');
  const [isRegistering, setIsRegistering] = useState(false);
  const isRegisterSubmittingRef = useRef(false);
  const [regSuccessMember, setRegSuccessMember] = useState<MemberUser | null>(null);

  const [includeInitialDeposit, setIncludeInitialDeposit] = useState(false);
  const [regDepositJenis, setRegDepositJenis] = useState<'kewajiban' | 'umum'>('kewajiban');
  const [regJumlahHari, setRegJumlahHari] = useState<string>('30');
  const [regNominalUmum, setRegNominalUmum] = useState<string>('50000');
  const [regDepositCatatan, setRegDepositCatatan] = useState<string>('');
  const [regBuktiUrl, setRegBuktiUrl] = useState<string>('');
  const [isUploadingRegProof, setIsUploadingRegProof] = useState(false);
  const [regDynamicQrData, setRegDynamicQrData] = useState<{
    qrDataUrl: string;
    dynamicPayload: string;
    crc: string;
    nominal: number;
    merchantName: string;
    merchantCity: string;
    nmid: string;
    acquirerName: string;
    aiSummary: string;
  } | null>(null);
  const [isGeneratingRegQr, setIsGeneratingRegQr] = useState(false);
  const [regQrError, setRegQrError] = useState<string>('');
  const [regQrTrigger, setRegQrTrigger] = useState(0);

  const regDaysCount = parseInt(regJumlahHari, 10) || 0;
  const regBiayaWajibHarian = state.profile?.biayaWajibHarian || 2000;
  const regNominalKewajiban = regDaysCount * regBiayaWajibHarian;
  const regNominalFinal =
    regDepositJenis === 'kewajiban' ? regNominalKewajiban : Math.round(Number(regNominalUmum) || 0);

  const regQrisDinamisCfg = state.profile?.qrisDinamisConfig;
  const isRegDynamicQrisActive = Boolean(
    regQrisDinamisCfg?.enabled && (regQrisDinamisCfg?.staticPayload || state.profile?.qrisImageUrl)
  );
  const isRegQrisAvailable = Boolean(isRegDynamicQrisActive || state.profile?.qrisImageUrl);

  useEffect(() => {
    if (showRegisterModal) {
      fetchStateFromServer(false).catch(() => {});
    }
  }, [showRegisterModal]);

  useEffect(() => {
    if (!showRegisterModal || !includeInitialDeposit || !isRegDynamicQrisActive || regNominalFinal <= 0) {
      setRegDynamicQrData(null);
      setRegQrError('');
      setIsGeneratingRegQr(false);
      return;
    }

    let cancelled = false;
    setIsGeneratingRegQr(true);
    setRegQrError('');

    const timer = setTimeout(async () => {
      const refId =
        regQrisDinamisCfg?.includeRefTag62 !== false
          ? `${regQrisDinamisCfg?.refPrefix || 'HWS'}-REG-${(regForm.whatsapp || 'BARU').replace(/\D/g, '').slice(-6) || 'BARU'}`
          : '';
      try {
        const res = await fetch('/api/qris/ai-convert-dynamic', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            nominal: regNominalFinal,
            referenceId: refId || undefined,
            staticPayload: regQrisDinamisCfg?.staticPayload || undefined,
            feeType: regQrisDinamisCfg?.feeType,
            feeValue: regQrisDinamisCfg?.feeValue,
            customMerchantName: regQrisDinamisCfg?.merchantName || undefined,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) {
          throw new Error(data?.error || 'Gagal mengonversi QRIS statis ke QRIS dinamis.');
        }
        setRegDynamicQrData({
          qrDataUrl: data.qrDataUrl,
          dynamicPayload: data.dynamicPayload,
          crc: data.crc,
          nominal: data.nominal,
          merchantName: data.merchantName,
          merchantCity: data.merchantCity,
          nmid: data.nmid,
          acquirerName: data.acquirerName,
          aiSummary: data.aiSummary,
        });
      } catch (err: any) {
        if (cancelled) return;
        // Fallback EMVCo client-side agar seluruh calon anggota tetap bisa memakai QRIS Dinamis
        try {
          let localStatic = String(regQrisDinamisCfg?.staticPayload || '').trim();
          if (!localStatic && state.profile?.qrisImageUrl) {
            localStatic = (await decodeQrisFromImageClient(state.profile.qrisImageUrl)) || '';
          }
          if (!localStatic) {
            throw new Error(err?.message || 'Payload QRIS statis belum tersedia.');
          }
          const converted = convertStaticToDynamicQris(localStatic, regNominalFinal, {
            feeType: regQrisDinamisCfg?.feeType || 'none',
            feeValue: regQrisDinamisCfg?.feeValue || 0,
            referenceId: refId || undefined,
            customMerchantName: regQrisDinamisCfg?.merchantName || undefined,
          });
          const qrDataUrl = await generateQrCodeDataUrl(converted.dynamicPayload);
          if (cancelled) return;
          setRegDynamicQrData({
            qrDataUrl,
            dynamicPayload: converted.dynamicPayload,
            crc: converted.crc,
            nominal: converted.nominal,
            merchantName: converted.merchantName,
            merchantCity: converted.merchantCity,
            nmid: converted.nmid,
            acquirerName: regQrisDinamisCfg?.acquirerName || 'QRIS Nasional',
            aiSummary: `QRIS Dinamis EMVCo aktif untuk nominal ${formatRupiah(converted.nominal)} (Tag 01=12, CRC ${converted.crc}).`,
          });
          setRegQrError('');
        } catch (fallbackErr: any) {
          if (!cancelled) {
            setRegDynamicQrData(null);
            setRegQrError(fallbackErr?.message || err?.message || 'Gagal memproses QRIS Dinamis.');
          }
        }
      } finally {
        if (!cancelled) {
          setIsGeneratingRegQr(false);
        }
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    showRegisterModal,
    includeInitialDeposit,
    isRegDynamicQrisActive,
    regNominalFinal,
    regQrTrigger,
    regQrisDinamisCfg?.staticPayload,
    regQrisDinamisCfg?.feeType,
    regQrisDinamisCfg?.feeValue,
    regQrisDinamisCfg?.includeRefTag62,
    regQrisDinamisCfg?.refPrefix,
    regQrisDinamisCfg?.merchantName,
    state.profile?.qrisImageUrl,
    regForm.whatsapp,
  ]);

  const handleRegProofUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsUploadingRegProof(true);
    setRegError('');
    try {
      const compressed = await processProofImageFile(file);
      setRegBuktiUrl(compressed);
    } catch (err: any) {
      setRegError(err?.message || 'Gagal memproses foto bukti transfer QRIS.');
    } finally {
      setIsUploadingRegProof(false);
    }
  };

  const handleDownloadRegQrisJpg = async () => {
    if (isRegDynamicQrisActive && regDynamicQrData && regNominalFinal > 0) {
      try {
        const jpgUrl = await generateDynamicQrisPosterJpg({
          dynamicPayload: regDynamicQrData.dynamicPayload,
          merchantName: regDynamicQrData.merchantName || state.profile?.nama || 'Koperasi HWS',
          merchantCity: regDynamicQrData.merchantCity || regQrisDinamisCfg?.merchantCity,
          nmid: regDynamicQrData.nmid || regQrisDinamisCfg?.nmid,
          nominal: regDynamicQrData.nominal,
          headerTitle: regQrisDinamisCfg?.customHeaderTitle || 'QRIS DINAMIS RESMI KOPERASI HWS',
        });
        const a = document.createElement('a');
        a.href = jpgUrl;
        a.download = `QRIS_Dinamis_Daftar_HWS_${regDynamicQrData.nominal}_${Date.now()}.jpg`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        return;
      } catch {}
    }
    if (!state.profile?.qrisImageUrl) return;
    const a = document.createElement('a');
    a.href = state.profile.qrisImageUrl;
    a.download = `QRIS_Resmi_Koperasi_HWS_${Date.now()}.jpg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  // Forgot Password / ID State
  const [forgotInput, setForgotInput] = useState('');
  const [securityAnswerInput, setForgotAnswer] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [foundUser, setFoundUser] = useState<any>(null);

  // Handle Login Anggota
  const handleMemberSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setErrorMessage('');

    // Req 1 & 2: Cek status kunci maintenance terlebih dahulu agar selalu muncul keterangan saat anggota ingin login
    const currentLock = await checkLiveMaintenanceLock();
    if (currentLock?.isLocked) {
      setErrorMessage(
        `🔒 AKSES ANGGOTA DIKUNCI (MODE MAINTENANCE):\n\nKeterangan: "${currentLock.note || 'Pemeliharaan sistem berkala.'}"\n\nHanya akses anggota yang dikunci sementara. Portal Pengurus / Admin tetap aktif. Silakan coba login kembali setelah pemeliharaan selesai.`
      );
      return;
    }

    const cleanId = memberIdentifier.trim();

    const member = state.members.find(
      (m) =>
        m.nomorAnggota?.toLowerCase() === cleanId.toLowerCase() ||
        (m as any).legacyNomorAnggota?.toLowerCase() === cleanId.toLowerCase() ||
        m.whatsapp.replace(/\D/g, '') === cleanId.replace(/\D/g, '') ||
        m.nomorRekening === cleanId ||
        (m.nik && String(m.nik).trim() === cleanId) ||
        (m.email && m.email.toLowerCase() === cleanId.toLowerCase())
    );

    if (!member) {
      setErrorMessage('No. Rekening / Anggota atau No. HP tidak ditemukan.');
      return;
    }

    if (member.status === 'dibekukan') {
      setErrorMessage('Akun Anda saat ini sedang DIBEKUKAN oleh pengurus koperasi. Hubungi pengurus koperasi untuk membuka status pembekuan.');
      return;
    }

    if (member.password && member.password !== memberPassword) {
      setErrorMessage('Password yang Anda masukkan salah.');
      return;
    }

    // Save or clear reminder on device (Req 6)
    if (rememberAccount) {
      const saved = {
        identifier: member.nomorAnggota,
        nama: member.nama,
        password: memberPassword,
      };
      localStorage.setItem('hws_saved_member_account', JSON.stringify(saved));
      localStorage.setItem('hws_remember_pref', 'true');
      setSavedMemberAccount(saved);
    } else {
      localStorage.removeItem('hws_saved_member_account');
      localStorage.setItem('hws_remember_pref', 'false');
      setSavedMemberAccount(null);
    }

    onLoginMember(member);
  };

  // Handle Login Admin
  const handleAdminSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setErrorMessage('');
    const clean = adminUsername.trim().toLowerCase();

    const admin = state.admins.find(
      (a) => a.username.toLowerCase() === clean || a.email.toLowerCase() === clean
    );

    if (!admin) {
      setErrorMessage('Username atau Email Admin tidak ditemukan.');
      return;
    }

    if (admin.status === 'dibekukan') {
      setErrorMessage('Akun pengurus ini sedang DIBEKUKAN oleh Super Admin koperasi. Hubungi ketua pengurus.');
      return;
    }

    // Kunci Maintenance hanya mengunci anggota — seluruh Admin tetap dapat login secara normal

    const linkedMember = state.members.find(
      (m) => m.nik === admin.nik || (m.email && admin.email && m.email.toLowerCase() === admin.email.toLowerCase())
    );
    const passwordMatches =
      !admin.password ||
      admin.password === adminPassword ||
      (linkedMember?.password && linkedMember.password === adminPassword);

    if (!passwordMatches) {
      setErrorMessage('Password pengurus salah.');
      return;
    }

    // Save or clear reminder on device (Req 6)
    if (rememberAccount) {
      const saved = {
        username: admin.username,
        nama: admin.nama,
        password: adminPassword,
      };
      localStorage.setItem('hws_saved_admin_account', JSON.stringify(saved));
      localStorage.setItem('hws_remember_pref', 'true');
      setSavedAdminAccount(saved);
    } else {
      localStorage.removeItem('hws_saved_admin_account');
      localStorage.setItem('hws_remember_pref', 'false');
      setSavedAdminAccount(null);
    }

    // Record login activity for Super Admin history across Web, Mobile, PC (Req 2)
    const platform = detectPlatform();
    const audit = createAuditLog(
      admin,
      'Login Admin',
      `Admin (${admin.nama} - Role: ${admin.role}) berhasil masuk ke sistem via [${platform.toUpperCase()}]`
    );
    updateState((prev) => ({
      ...prev,
      auditLogs: [audit, ...(prev.auditLogs || [])],
    }));

    onLoginAdmin(admin);
  };

  const stopFingerHoldInterval = () => {
    if (scanTimerRef.current) {
      clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    isScanningHoldRef.current = false;
  };

  useEffect(() => {
    if (!showBiometricModal) {
      stopFingerHoldInterval();
      setBiometricProgress(0);
      bioHoldCompletedRef.current = false;
    }
    return () => stopFingerHoldInterval();
  }, [showBiometricModal]);

  const triggerNativeBiometricScan = async (target: string) => {
    setBiometricStatus('scanning');
    setBiometricProgress(50);
    setBiometricMsg('Menunggu pemindaian sidik jari pada sensor perangkat Anda...');
    try {
      const bioAuth = await authenticateBiometric(target, activeTab);
      if (bioAuth.success && bioAuth.userId) {
        setBiometricProgress(100);
        executeBiometricLogin(bioAuth.userId);
        return;
      }
      if (bioAuth.requiresTouchPadScan) {
        setBiometricMode('sensor_pad');
        setBiometricProgress(0);
        setBiometricStatus('ready');
        setBiometricMsg('Tempel dan tahan jari Anda pada sensor sidik jari di bawah hingga 100% selesai untuk masuk.');
        return;
      }
      setBiometricProgress(0);
      setBiometricStatus('failed');
      setBiometricMsg(bioAuth.error || 'Pemindaian sidik jari dibatalkan atau tidak cocok. Sentuh sensor untuk memindai ulang.');
    } catch {
      setBiometricProgress(0);
      setBiometricStatus('failed');
      setBiometricMsg('Gagal membaca sensor sidik jari perangkat. Sentuh sensor untuk mencoba kembali.');
    }
  };

  const handleFingerScanStart = () => {
    if (biometricMode !== 'sensor_pad') return;
    if (biometricStatus === 'success' || bioHoldCompletedRef.current || isScanningHoldRef.current) return;

    if (typeof window !== 'undefined' && 'vibrate' in navigator) {
      try { navigator.vibrate(25); } catch {}
    }

    stopFingerHoldInterval();
    isScanningHoldRef.current = true;
    bioHoldCompletedRef.current = false;
    setBiometricStatus('scanning');
    setBiometricProgress(4);
    setBiometricMsg('Memindai sidik jari... Tahan jari Anda pada sensor hingga 100%.');

    let progress = 4;
    scanTimerRef.current = setInterval(async () => {
      progress = Math.min(100, progress + 3);
      setBiometricProgress(progress);

      if (progress >= 100) {
        stopFingerHoldInterval();
        bioHoldCompletedRef.current = true;
        const bioAuth = await authenticateBiometric(biometricTargetUser, activeTab, undefined, {
          allowTouchPadVerified: true,
        });
        if (bioAuth.success && bioAuth.userId) {
          executeBiometricLogin(bioAuth.userId);
        } else {
          bioHoldCompletedRef.current = false;
          setBiometricProgress(0);
          setBiometricStatus('failed');
          setBiometricMsg(bioAuth.error || 'Verifikasi sidik jari gagal. Silakan pindai ulang.');
        }
      }
    }, 36);
  };

  const handleFingerScanCancel = () => {
    if (biometricMode !== 'sensor_pad') return;
    if (!isScanningHoldRef.current || bioHoldCompletedRef.current || biometricStatus === 'success') return;

    stopFingerHoldInterval();
    setBiometricProgress(0);
    setBiometricStatus('failed');
    setBiometricMsg('Pemindaian terputus! Tempel dan tahan jari Anda pada sensor hingga 100% selesai.');
  };

  // Biometric Login: Wajib Scan Sidik Jari Terlebih Dahulu (Tidak Boleh Langsung Masuk)
  const handleBiometricAuth = async () => {
    setErrorMessage('');

    // Feedback getar hardware perangkat jika didukung
    if (typeof window !== 'undefined' && 'vibrate' in navigator) {
      try { navigator.vibrate([30, 50, 30]); } catch {}
    }

    // Tentukan akun target dari profil biometrik sidik jari lokal yang tersimpan di perangkat ini
    const storedBioUser = typeof window !== 'undefined' ? localStorage.getItem('hws_biometric_user') || '' : '';
    const storedBioRole = typeof window !== 'undefined' ? localStorage.getItem('hws_biometric_user_role') || '' : '';
    const storedBioNama = typeof window !== 'undefined' ? localStorage.getItem('hws_biometric_user_nama') || '' : '';
    const isBioActive = typeof window !== 'undefined' && localStorage.getItem('hws_biometric_active') === 'true';

    // Periksa apakah sidik jari telah didaftarkan di perangkat fisik ini
    if (!isBioActive || !storedBioUser) {
      alert(
        'Sensor sidik jari belum diaktifkan pada perangkat ini.\n\n' +
        'Keamanan Biometrik: Sidik jari hanya tersimpan lokal pada hardware sensor perangkat ini dan tidak disimpan di database server.\n\n' +
        'Silakan masuk menggunakan kata sandi/PIN terlebih dahulu, kemudian aktifkan sidik jari di menu Pengaturan pada perangkat ini.'
      );
      return;
    }

    if (storedBioRole !== activeTab) {
      alert(
        `Sensor sidik jari pada perangkat ini terdaftar untuk akun ${storedBioRole === 'admin' ? 'Petugas/Admin' : 'Anggota'} (${storedBioNama || storedBioUser}).\n\n` +
        `Silakan beralih ke tab ${storedBioRole === 'admin' ? 'Petugas' : 'Anggota'} atau masuk menggunakan kata sandi/PIN.`
      );
      return;
    }

    // Jika pengguna mengetik identifier manual, pastikan cocok dengan akun sidik jari di perangkat ini
    const typedIdentifier = activeTab === 'member' ? memberIdentifier.trim().toLowerCase() : adminUsername.trim().toLowerCase();
    if (typedIdentifier && typedIdentifier !== storedBioUser.toLowerCase()) {
      const isMatched = activeTab === 'member'
        ? state.members.some((m) =>
            (m.nomorAnggota.toLowerCase() === typedIdentifier || m.nomorRekening === typedIdentifier || m.whatsapp.replace(/\D/g, '') === typedIdentifier.replace(/\D/g, '')) &&
            m.nomorAnggota.toLowerCase() === storedBioUser.toLowerCase()
          )
        : state.admins.some((a) =>
            a.username.toLowerCase() === typedIdentifier && a.username.toLowerCase() === storedBioUser.toLowerCase()
          );

      if (!isMatched) {
        alert(
          `Sensor sidik jari pada perangkat ini hanya terdaftar untuk akun "${storedBioNama || storedBioUser}".\n\n` +
          'Tidak dapat digunakan oleh akun atau perangkat lain. Silakan masuk menggunakan kata sandi akun tersebut.'
        );
        return;
      }
    }

    const target = storedBioUser;
    stopFingerHoldInterval();
    bioHoldCompletedRef.current = false;
    setBiometricTargetUser(target);
    setBiometricProgress(0);
    setShowBiometricModal(true);

    const canUseNative = (await isPlatformBiometricSupported()) && hasRegisteredHardwareCredential();
    if (canUseNative) {
      setBiometricMode('native_prompt');
      await triggerNativeBiometricScan(target);
    } else {
      setBiometricMode('sensor_pad');
      setBiometricStatus('ready');
      setBiometricMsg('Tempel dan tahan jari Anda pada sensor sidik jari di bawah hingga 100% selesai untuk masuk.');
    }
  };

  const executeBiometricLogin = async (targetUser: string) => {
    const cleanTarget = targetUser.trim().toLowerCase();
    if (activeTab === 'member') {
      // Req 1 & 2: Cek kunci maintenance untuk anggota sebelum login biometrik
      const currentLock = await checkLiveMaintenanceLock();
      if (currentLock?.isLocked) {
        const msg = `🔒 AKSES ANGGOTA DIKUNCI (MAINTENANCE): "${currentLock.note || 'Pemeliharaan sistem berkala.'}"`;
        setBiometricStatus('failed');
        setBiometricMsg(msg);
        setErrorMessage(
          `🔒 AKSES ANGGOTA DIKUNCI (MODE MAINTENANCE):\n\nKeterangan: "${currentLock.note || 'Pemeliharaan sistem berkala.'}"\n\nHanya akses anggota yang dikunci sementara. Portal Pengurus / Admin tetap aktif.`
        );
        return;
      }

      const member = state.members.find(
        (m) =>
          m.nomorAnggota?.toLowerCase() === cleanTarget ||
          (m as any).legacyNomorAnggota?.toLowerCase() === cleanTarget ||
          m.whatsapp.replace(/\D/g, '') === cleanTarget.replace(/\D/g, '') ||
          m.nomorRekening === cleanTarget
      );
      if (!member) {
        setBiometricStatus('failed');
        setBiometricMsg('Akun anggota yang terdaftar pada sidik jari perangkat ini tidak ditemukan di database.');
        return;
      }
      if (member.status === 'dibekukan' || member.status === 'nonaktif') {
        setBiometricStatus('failed');
        setBiometricMsg('Akun anggota ini sedang tidak aktif atau dibekukan pengurus.');
        return;
      }

      setBiometricStatus('success');
      setBiometricMsg(`✓ Sidik Jari Terverifikasi! Masuk sebagai: ${member.nama}`);
      setTimeout(() => {
        setShowBiometricModal(false);
        onLoginMember(member);
      }, 650);
    } else {
      const admin = state.admins.find(
        (a) =>
          a.username.toLowerCase() === cleanTarget ||
          a.email.toLowerCase() === cleanTarget ||
          a.id.toLowerCase() === cleanTarget
      );
      if (!admin) {
        setBiometricStatus('failed');
        setBiometricMsg('Akun pengurus yang terdaftar pada sidik jari perangkat ini tidak ditemukan di database.');
        return;
      }
      if (admin.status === 'dibekukan') {
        setBiometricStatus('failed');
        setBiometricMsg('Akun pengurus sedang dibekukan oleh Super Admin.');
        return;
      }

      // Kunci Maintenance hanya mengunci anggota — seluruh Admin tetap dapat login via biometrik

      const platform = detectPlatform();
      const audit = createAuditLog(
        admin,
        'Login Biometrik Device',
        `Admin (${admin.nama} - Role: ${admin.role}) masuk via sensor biometrik device [${platform.toUpperCase()}]`
      );
      updateState((prev) => ({
        ...prev,
        auditLogs: [audit, ...(prev.auditLogs || [])],
      }));

      setBiometricStatus('success');
      setBiometricMsg(`✓ Sensor Biometrik Device Terverifikasi! Masuk sebagai: ${admin.nama}`);
      setTimeout(() => {
        setShowBiometricModal(false);
        onLoginAdmin(admin);
      }, 650);
    }
  };

  // Upload KTP image handler with automatic compression so Firestore 1MB limit is never exceeded
  const handleKtpUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = reader.result as string;
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 960;
          let w = img.width || maxDim;
          let h = img.height || maxDim;
          if (w > maxDim || h > maxDim) {
            if (w >= h) {
              h = Math.round((h * maxDim) / w);
              w = maxDim;
            } else {
              w = Math.round((w * maxDim) / h);
              h = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, w, h);
            let compressed = canvas.toDataURL('image/jpeg', 0.72);
            if (compressed.length > 260000) {
              compressed = canvas.toDataURL('image/jpeg', 0.5);
            }
            setRegForm((prev) => ({ ...prev, ktpPhotoUrl: compressed }));
            return;
          }
        } catch {}
        setRegForm((prev) => ({
          ...prev,
          ktpPhotoUrl: rawDataUrl.length <= 700000 ? rawDataUrl : '',
        }));
      };
      img.onerror = () => {
        setRegForm((prev) => ({
          ...prev,
          ktpPhotoUrl: rawDataUrl.length <= 700000 ? rawDataUrl : '',
        }));
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  };

  // Handle Register Anggota Baru (Pendaftaran Mandiri - Req 1)
  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isRegisterSubmittingRef.current || isRegistering) return;

    setRegError('');
    setErrorMessage('');

    if (regForm.password !== regForm.confirmPassword) {
      setRegError('Password dan Konfirmasi Password tidak sama.');
      return;
    }

    if (!regForm.pinTransaksi || regForm.pinTransaksi.length !== 6 || !/^\d{6}$/.test(regForm.pinTransaksi)) {
      setRegError('PIN Transaksi harus berupa 6 digit angka.');
      return;
    }

    if (regForm.pinTransaksi !== regForm.confirmPinTransaksi) {
      setRegError('PIN Transaksi dan Konfirmasi PIN tidak cocok.');
      return;
    }

    // Validasi biodata wajib & unik: Nama, NIK, Email, NO HP, No. Rekening Bank, Pemilik Rekening tidak boleh sama dengan anggota lain
    const biodataErr = validateMemberBiodata(
      {
        nama: regForm.nama.trim(),
        nik: regForm.nik.trim(),
        email: regForm.email.trim(),
        whatsapp: regForm.whatsapp.trim(),
        bankPribadi: {
          namaBank: regForm.namaBank || 'Bank Central Asia (BCA)',
          nomorRekening: regForm.nomorRekeningBank.trim(),
          atasNama: regForm.atasNamaBank.trim(),
        },
      },
      state.members
    );
    if (biodataErr) {
      setRegError(biodataErr);
      return;
    }

    if (includeInitialDeposit) {
      if (regDepositJenis === 'kewajiban' && regDaysCount <= 0) {
        setRegError('Isi jumlah hari Simpanan Wajib minimal 1 hari, atau matikan opsi setoran awal.');
        return;
      }
      if (regDepositJenis === 'umum' && regNominalFinal < 1000) {
        setRegError('Nominal Tabungan Umum awal minimal Rp 1.000, atau matikan opsi setoran awal.');
        return;
      }
      if (!regBuktiUrl || !regBuktiUrl.trim()) {
        setRegError('Bukti pembayaran QRIS wajib di-upload jika menyertakan setoran awal saat mendaftar.');
        return;
      }
    }

    isRegisterSubmittingRef.current = true;
    setIsRegistering(true);

    try {
      const regDateStr = getWibDateStr();
      // Generate No. Rekening = No. Anggota tunggal tanpa mengotori globalState sebelum konfirmasi server
      const { nomorRekening, nextRunningNumber } = generateNomorRekening(
        regForm.wilayah,
        regForm.whatsapp,
        state.lastRunningNumber,
        state.usedAccountNumbers,
        state.members,
        false,
        regDateStr
      );

      const candidateMember: MemberUser = {
        id: `mem-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        nomorAnggota: nomorRekening,
        nomorRekening,
        nama: regForm.nama.trim(),
        nik: regForm.nik.trim(),
        whatsapp: regForm.whatsapp.trim(),
        email: regForm.email.trim(),
        wilayah: regForm.wilayah,
        alamatLengkap: regForm.alamatLengkap.trim(),
        provinsi: regForm.provinsi || 'DKI Jakarta',
        kota: regForm.kota || 'Jakarta Barat',
        kecamatan: regForm.kecamatan || regForm.wilayah,
        kelurahan: regForm.kelurahan || 'Cengkareng Barat',
        rt: regForm.rt || '001',
        rw: regForm.rw || '001',
        kodePos: regForm.kodePos || '11740',
        ktpPhotoUrl: regForm.ktpPhotoUrl || '',
        bankPribadi: {
          namaBank: regForm.namaBank || 'Bank Central Asia (BCA)',
          nomorRekening: regForm.nomorRekeningBank.trim(),
          atasNama: regForm.atasNamaBank.trim(),
        },
        password: regForm.password,
        pinTransaksi: regForm.pinTransaksi,
        securityQuestion: regForm.securityQuestion,
        securityAnswer: regForm.securityAnswer.toLowerCase().trim(),
        saldoPokok: 0,
        isPokokLocked: true,
        saldoZakatFitrah: 0,
        saldoQurban: 0,
        saldoUmum: 0,
        totalSimpanan: 0,
        status: 'aktif',
        terdaftarSejak: regDateStr,
        createdAt: new Date().toISOString(),
      };

      // Authoritative Realtime Online Registration (Anti-Meniban & Anti-Pendaftaran Berulang across all devices)
      const regResult = await registerMemberOnline(candidateMember, nextRunningNumber);
      if (!regResult.success || !regResult.member) {
        setRegError(regResult.error || 'Pendaftaran gagal. Silakan coba lagi.');
        return;
      }

      const confirmedMember = regResult.member;
      const unifiedId = confirmedMember.nomorRekening || confirmedMember.nomorAnggota;

      // Jika anggota memilih menyertakan setoran awal via QRIS Dinamis saat mendaftar, kirim otomatis ke antrean verifikasi
      let initialDepositSubmitted = false;
      if (includeInitialDeposit && regNominalFinal > 0 && regBuktiUrl.trim()) {
        try {
          let finalBukti = regBuktiUrl;
          if (finalBukti.startsWith('data:image') && finalBukti.length > 280_000) {
            try {
              const cloudUrl = await uploadToCloudStorage(finalBukti, {
                folder: 'bukti_transfer',
                customFileName: `dep_reg_${confirmedMember.id}_${Date.now()}.jpg`,
              });
              if (cloudUrl && cloudUrl.startsWith('http')) {
                finalBukti = cloudUrl;
              }
            } catch {}
          }

          const now = new Date();
          const newDeposit: SetoranVerifikasi & { memberWhatsapp?: string; memberEmail?: string } = {
            id: `dep-${Date.now()}`,
            nomorReferensi: `REF-HWS-${Date.now().toString().slice(-6)}`,
            memberId: confirmedMember.id,
            memberNama: confirmedMember.nama,
            memberRekening: confirmedMember.nomorRekening,
            memberNomorAnggota: confirmedMember.nomorAnggota,
            memberWilayah: confirmedMember.wilayah,
            memberWhatsapp: confirmedMember.whatsapp,
            memberEmail: confirmedMember.email,
            jenis: regDepositJenis,
            jumlahHari: regDepositJenis === 'kewajiban' ? regDaysCount : undefined,
            nominal: regNominalFinal,
            rekeningTujuan: 'QRIS Resmi Koperasi HWS',
            metode: 'qris',
            buktiTransferUrl: finalBukti,
            catatanAnggota: regDepositCatatan.trim() || 'Setoran awal via QRIS Dinamis saat pendaftaran anggota',
            status: 'pending',
            tanggal: getWibDateStr(now),
            jam: getWibTimeStr(now, false),
            createdAt: now.toISOString(),
          };

          let serverOk = false;
          let savedDeposit: SetoranVerifikasi = newDeposit;
          let savedAudit: any = null;
          try {
            const submitRes = await fetch('/api/setoran/submit', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ deposit: newDeposit }),
            });
            if (submitRes.ok) {
              const resData = await submitRes.json().catch(() => null);
              serverOk = true;
              if (resData?.deposit) savedDeposit = resData.deposit;
              if (resData?.auditLog) savedAudit = resData.auditLog;
            }
          } catch {}

          if (serverOk) {
            const nextLocal = commitLocalStatePatch((prev) => ({
              ...prev,
              setoranList: [savedDeposit, ...(prev.setoranList || []).filter((s) => s.id !== savedDeposit.id)],
              ...(savedAudit ? { auditLogs: [savedAudit, ...(prev.auditLogs || [])] } : {}),
            }));
            scheduleShardedFirestoreSync(nextLocal, 10);
          } else {
            await updateState((prev) => ({
              ...prev,
              setoranList: [newDeposit, ...(prev.setoranList || []).filter((s) => s.id !== newDeposit.id)],
            }));
          }
          initialDepositSubmitted = true;
        } catch (depErr) {
          console.warn('Optional initial deposit notice:', depErr);
        }
      }

      // Clear registration state & close modal, then immediately direct user to Dashboard Anggota
      setMemberIdentifier(unifiedId);
      setMemberPassword(regForm.password);
      setRegForm(INITIAL_REG_FORM);
      setIncludeInitialDeposit(false);
      setRegBuktiUrl('');
      setRegDepositCatatan('');
      setRegDynamicQrData(null);
      setRegSuccessMember(null);
      setShowRegisterModal(false);

      const depositSuffix = initialDepositSubmitted
        ? ` Setoran awal QRIS Dinamis sebesar ${formatRupiah(regNominalFinal)} telah diajukan dan menunggu verifikasi admin.`
        : '';

      if (state.maintenanceLock?.isLocked) {
        setSuccessMessage(
          `✓ Pendaftaran berhasil! No. Rekening / Anggota: ${unifiedId}.${depositSuffix} Sistem sedang dalam mode maintenance.`
        );
      } else {
        setSuccessMessage(
          `✓ Pendaftaran berhasil! No. Rekening / Anggota: ${unifiedId}.${depositSuffix}`
        );
        onLoginMember(confirmedMember);
      }
    } catch (err: any) {
      setRegError(err?.message || 'Terjadi kesalahan saat memproses pendaftaran. Silakan coba lagi.');
    } finally {
      isRegisterSubmittingRef.current = false;
      setIsRegistering(false);
    }
  };

  // Find User for Lupa Password / ID
  const handleForgotSearch = () => {
    setErrorMessage('');
    const q = forgotInput.trim().toLowerCase();

    if (activeTab === 'member') {
      const u = state.members.find(
        (m) =>
          m.nik.toLowerCase() === q ||
          m.whatsapp.replace(/\D/g, '') === q.replace(/\D/g, '') ||
          m.email.toLowerCase() === q
      );
      if (!u) {
        setErrorMessage('Data anggota tidak ditemukan dengan NIK / No. HP / Email tersebut.');
        return;
      }
      setFoundUser(u);
    } else {
      const u = state.admins.find(
        (a) =>
          a.username.toLowerCase() === q ||
          a.email.toLowerCase() === q ||
          a.nik.toLowerCase() === q
      );
      if (!u) {
        setErrorMessage('Data pengurus tidak ditemukan.');
        return;
      }
      setFoundUser(u);
    }
  };

  // Reset Password via Security Question
  const handleResetPasswordSubmit = async () => {
    if (!foundUser) return;
    if (securityAnswerInput.trim().toLowerCase() !== (foundUser.securityAnswer || '').toLowerCase()) {
      setErrorMessage('Jawaban keamanan tidak cocok.');
      return;
    }
    if (!newPasswordInput.trim()) {
      setErrorMessage('Masukkan password baru.');
      return;
    }

    if (activeTab === 'member') {
      await updateState((prev) => ({
        ...prev,
        members: prev.members.map((m) =>
          m.id === foundUser.id ? { ...m, password: newPasswordInput.trim() } : m
        ),
      }));
      setSuccessMessage('Password anggota berhasil diperbarui!');
    } else {
      await updateState((prev) => ({
        ...prev,
        admins: prev.admins.map((a) =>
          a.id === foundUser.id ? { ...a, password: newPasswordInput.trim() } : a
        ),
      }));
      setSuccessMessage('Password pengurus berhasil diperbarui!');
    }

    setShowForgotModal(null);
    setFoundUser(null);
    setForgotAnswer('');
    setNewPasswordInput('');
  };

  return (
    <div className="min-h-screen hws-glass-canvas text-[#07261e] flex flex-col justify-center items-center p-4 relative overflow-hidden selection:bg-[#082d23] selection:text-white">
      {/* Hijau Navy Bercorak Geometric Pattern & Ambient Glass Orbs */}
      <div className="fixed inset-0 hws-navy-pattern-overlay opacity-75 pointer-events-none"></div>
      <div className="fixed -top-28 -left-24 w-96 h-96 rounded-full bg-[#083328]/20 blur-3xl pointer-events-none"></div>
      <div className="fixed -bottom-28 -right-24 w-[420px] h-[420px] rounded-full bg-[#0a3d30]/20 blur-3xl pointer-events-none"></div>
      <div className="fixed top-1/3 right-1/4 w-64 h-64 rounded-full bg-amber-400/10 blur-3xl pointer-events-none"></div>

      {/* Container */}
      <div className="w-full max-w-[430px] flex flex-col items-center relative z-10">
        {/* Logo Badge */}
        <div className="w-24 h-24 rounded-3xl p-1.5 bg-white backdrop-blur-xl border border-white shadow-[0_12px_32px_rgba(7,38,30,0.12)] flex items-center justify-center mb-3 overflow-hidden">
          <LogoHws className="w-full h-full" />
        </div>

        {/* Header Typography */}
        <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-[#07261e] text-center drop-shadow-sm">
          KOPERASI HWS
        </h1>
        <p className="text-xs text-slate-600 font-semibold text-center mt-1">
          Koperasi Himpunan Wirausaha Sejahtera
        </p>
        <p className="text-[11px] text-[#0b4233] font-extrabold tracking-wide text-center mt-1">
          Cengkareng • Kalideres • Kembangan • Kebon Jeruk
        </p>

        {/* Tab Switcher (Frosted White Glass Capsule + Hijau Navy Active Tab) */}
        <div className="w-full mt-6 p-1.5 rounded-2xl bg-white/75 backdrop-blur-xl border border-white/95 shadow-[0_8px_24px_rgba(7,38,30,0.08)] flex gap-1.5">
          <button
            type="button"
            onClick={() => {
              setActiveTab('member');
              setErrorMessage('');
            }}
            className={`flex-1 py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
              activeTab === 'member'
                ? 'hws-navy-pattern-header text-white shadow-md border border-white/20'
                : 'text-slate-600 hover:text-[#07261e] hover:bg-white/60'
            }`}
          >
            <User className="w-4 h-4" />
            Aplikasi Anggota
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('admin');
              setErrorMessage('');
            }}
            className={`flex-1 py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
              activeTab === 'admin'
                ? 'hws-navy-pattern-header text-white shadow-md border border-white/20'
                : 'text-slate-600 hover:text-[#07261e] hover:bg-white/60'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            Portal Pengurus / Admin
          </button>
        </div>

        {/* Maintenance Lock Banner */}
        {activeMaintenanceLock?.isLocked && (
          <div className="w-full mt-3 p-3.5 bg-rose-50/90 backdrop-blur-xl border-2 border-rose-500/80 text-rose-950 text-xs rounded-2xl shadow-xl space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-black text-rose-700 uppercase tracking-wide">
                <span className="p-1 bg-rose-500/15 rounded-lg">🔒</span>
                <span>Kunci Maintenance Aktif (Khusus Anggota)</span>
              </div>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-800 border border-emerald-500/40 shrink-0">
                Admin Tetap Aktif
              </span>
            </div>
            <div className="text-[11px] text-slate-800 bg-white/80 p-2.5 rounded-xl border border-rose-300 leading-relaxed">
              <span className="font-bold text-amber-700">Keterangan Pengurus:</span>{' '}
              "{activeMaintenanceLock.note || 'Sistem sedang dalam pemeliharaan server database.'}"
            </div>
            <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-rose-700">
              <span>Hanya login anggota yang dikunci sementara. Portal Admin tetap dapat login normal.</span>
              {activeMaintenanceLock.lockedAt && (
                <span className="font-mono text-rose-800">
                  {new Date(activeMaintenanceLock.lockedAt).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })} WIB
                </span>
              )}
            </div>
          </div>
        )}

        {/* Notification Banners */}
        {errorMessage && (
          <div className="w-full mt-3 p-3 bg-rose-50/90 backdrop-blur-md border border-rose-300 text-rose-800 text-xs rounded-xl flex items-center gap-2 shadow-sm">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span className="whitespace-pre-line font-semibold">{errorMessage}</span>
          </div>
        )}
        {successMessage && (
          <div className="w-full mt-3 p-3 bg-emerald-50/90 backdrop-blur-md border border-emerald-300 text-emerald-900 text-xs rounded-xl flex items-center gap-2 shadow-sm">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="font-semibold">{successMessage}</span>
          </div>
        )}

        {/* Main Frosted White Glassmorphism Card */}
        <div className="w-full mt-4 hws-glass-card rounded-3xl p-6 sm:p-7 text-[#07261e]">
          {activeTab === 'member' ? (
            /* ================= ANGGOTA LOGIN FORM ================= */
            <form onSubmit={handleMemberSubmit} className="space-y-4">
              <div>
                <h2 className="text-base sm:text-lg font-black text-[#07261e]">
                  Masuk Aplikasi Anggota (Android & Web)
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Gunakan No. Rekening / Anggota atau No. HP dan Password terdaftar Anda.
                </p>
              </div>

              {activeMaintenanceLock?.isLocked && (
                <div className="p-3 bg-rose-50/90 border border-rose-300 rounded-2xl text-rose-900 text-xs space-y-1">
                  <div className="font-extrabold flex items-center gap-1.5 text-rose-700">
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span>Login Anggota Sedang Dikunci (Maintenance)</span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-slate-700">
                    <strong className="text-rose-700">Keterangan:</strong>{' '}
                    "{activeMaintenanceLock.note || 'Pemeliharaan sistem berkala.'}"
                  </p>
                </div>
              )}

              {/* Pengingat Password & User ID di Perangkat */}
              {savedMemberAccount && (
                <div className="p-3 bg-[#082d23]/5 border border-[#082d23]/20 rounded-2xl flex items-center justify-between backdrop-blur-sm">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-[#082d23] text-amber-300 flex items-center justify-center font-black text-xs shrink-0 shadow-sm">
                      <Key className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-[11px] font-bold text-slate-800 flex items-center gap-1.5">
                        <span>Akun Tersimpan:</span>
                        <span className="text-[#082d23] font-black">{savedMemberAccount.nama}</span>
                      </div>
                      <div className="text-[10px] text-slate-600 font-mono">
                        {savedMemberAccount.identifier} • Siap Masuk Cepat
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      localStorage.removeItem('hws_saved_member_account');
                      setSavedMemberAccount(null);
                      setMemberIdentifier('');
                      setMemberPassword('');
                    }}
                    className="text-[10px] text-slate-500 hover:text-rose-600 underline font-semibold shrink-0 cursor-pointer"
                  >
                    Lupakan
                  </button>
                </div>
              )}

              <div>
                <label className="block text-xs font-extrabold text-[#082d23] mb-1.5">
                  No. Rekening / Anggota atau No. HP
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <User className="w-4 h-4" />
                  </div>
                  <input
                    type="text"
                    required
                    value={memberIdentifier}
                    onChange={(e) => setMemberIdentifier(e.target.value)}
                    placeholder="Contoh: 0103260001 / 0812..."
                    className="w-full pl-9 pr-3 py-3 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs sm:text-sm text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-[#082d23]/40 focus:border-[#082d23] shadow-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-extrabold text-[#082d23] mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <Lock className="w-4 h-4" />
                  </div>
                  <input
                    type={showMemberPassword ? 'text' : 'password'}
                    required
                    value={memberPassword}
                    onChange={(e) => setMemberPassword(e.target.value)}
                    placeholder="Masukkan password Anda"
                    className="w-full pl-9 pr-10 py-3 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs sm:text-sm text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-[#082d23]/40 focus:border-[#082d23] shadow-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowMemberPassword(!showMemberPassword)}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-500 hover:text-slate-800 cursor-pointer"
                    title={showMemberPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                  >
                    {showMemberPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex justify-between items-center text-[11px] pt-1">
                <button
                  type="button"
                  onClick={() => setShowForgotModal('id')}
                  className="text-[#0a3b2e] hover:text-emerald-700 font-bold cursor-pointer"
                >
                  Lupa No. Rekening?
                </button>
                <button
                  type="button"
                  onClick={() => setShowForgotModal('password')}
                  className="text-sky-700 hover:text-sky-800 font-bold cursor-pointer"
                >
                  Lupa Password?
                </button>
              </div>

              {/* Checkbox Ingat Password & User ID */}
              <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-700 select-none py-1">
                <input
                  type="checkbox"
                  checked={rememberAccount}
                  onChange={(e) => setRememberAccount(e.target.checked)}
                  className="w-4 h-4 rounded text-[#082d23] focus:ring-[#082d23] border-slate-300 bg-white"
                />
                <span className="font-semibold text-[11px] text-slate-700">
                  Ingat Password & User ID (Pengingat Sandi)
                </span>
              </label>

              {/* Biometric Login Button */}
              <button
                type="button"
                onClick={handleBiometricAuth}
                className="w-full py-2.5 px-3 bg-white/80 hover:bg-emerald-50/90 border border-[#082d23]/20 hover:border-[#082d23]/40 text-[#07261e] rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all shadow-sm cursor-pointer"
              >
                <Fingerprint className="w-4 h-4 text-emerald-700" />
                <span>Masuk dengan Sidik Jari (Scan Fingerprint)</span>
              </button>

              <div className="flex justify-center -mt-1">
                <button
                  type="button"
                  onClick={() => setShowBiometricPolicyModal(true)}
                  className="text-[10px] text-emerald-800 hover:text-emerald-950 hover:underline flex items-center gap-1 cursor-pointer font-semibold"
                >
                  <ShieldCheck className="w-3 h-3 text-emerald-700" />
                  <span>Aturan & Standar Keamanan Biometrik (Zero-Server Storage)</span>
                </button>
              </div>

              <button
                type="submit"
                className="w-full py-3 hws-navy-pattern-header hover:brightness-110 active:scale-[0.99] text-white font-extrabold text-sm rounded-xl shadow-[0_8px_24px_rgba(7,38,30,0.28)] border border-white/20 flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                Masuk Sekarang
                <ArrowRight className="w-4 h-4 text-amber-300" />
              </button>

              <div className="pt-2 text-center space-y-1.5">
                <p className="text-[11px] text-slate-600">
                  Belum memiliki akun keanggotaan Koperasi HWS?
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMessage('');
                    setRegError('');
                    setRegSuccessMember(null);
                    setRegForm(INITIAL_REG_FORM);
                    setShowRegisterModal(true);
                  }}
                  className="w-full py-2 text-[#082d23] hover:text-emerald-700 text-xs font-extrabold flex items-center justify-center gap-2 transition-all cursor-pointer underline"
                >
                  <UserPlus className="w-4 h-4 text-amber-600" />
                  <span>Daftar Anggota Baru (Pendaftaran Mandiri Online)</span>
                </button>
              </div>
            </form>
          ) : (
            /* ================= ADMIN LOGIN FORM ================= */
            <form onSubmit={handleAdminSubmit} className="space-y-4">
              <div>
                <h2 className="text-base sm:text-lg font-black text-[#07261e]">
                  Masuk Portal Pengurus & Admin
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Khusus pengurus Koperasi Himpunan Wirausaha Sejahtera.
                </p>
              </div>

              {/* Pengingat Akun Admin di Perangkat */}
              {savedAdminAccount && (
                <div className="p-3 bg-[#082d23]/5 border border-[#082d23]/20 rounded-2xl flex items-center justify-between backdrop-blur-sm">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-[#082d23] text-amber-300 flex items-center justify-center font-black text-xs shrink-0 shadow-sm">
                      <Key className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-[11px] font-bold text-slate-800 flex items-center gap-1.5">
                        <span>Admin Tersimpan:</span>
                        <span className="text-[#082d23] font-black">{savedAdminAccount.nama}</span>
                      </div>
                      <div className="text-[10px] text-slate-600 font-mono">
                        @{savedAdminAccount.username} • Siap Masuk Cepat
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      localStorage.removeItem('hws_saved_admin_account');
                      setSavedAdminAccount(null);
                      setAdminUsername('');
                      setAdminPassword('');
                    }}
                    className="text-[10px] text-slate-500 hover:text-rose-600 underline font-semibold shrink-0 cursor-pointer"
                  >
                    Lupakan
                  </button>
                </div>
              )}

              <div>
                <label className="block text-xs font-extrabold text-[#082d23] mb-1.5">
                  Username / Email Admin
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <User className="w-4 h-4" />
                  </div>
                  <input
                    type="text"
                    required
                    value={adminUsername}
                    onChange={(e) => setAdminUsername(e.target.value)}
                    placeholder="Masukkan username atau email admin"
                    className="w-full pl-9 pr-3 py-3 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs sm:text-sm text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-[#082d23]/40 focus:border-[#082d23] shadow-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-extrabold text-[#082d23] mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <Lock className="w-4 h-4" />
                  </div>
                  <input
                    type={showAdminPassword ? 'text' : 'password'}
                    required
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder="Masukkan password admin"
                    className="w-full pl-9 pr-10 py-3 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs sm:text-sm text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-[#082d23]/40 focus:border-[#082d23] shadow-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAdminPassword(!showAdminPassword)}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-500 hover:text-slate-800 cursor-pointer"
                    title={showAdminPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                  >
                    {showAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex justify-between items-center text-[11px] pt-1">
                <button
                  type="button"
                  onClick={() => setShowForgotModal('id')}
                  className="text-[#0a3b2e] hover:text-emerald-700 font-bold cursor-pointer"
                >
                  Lupa Username?
                </button>
                <button
                  type="button"
                  onClick={() => setShowForgotModal('password')}
                  className="text-sky-700 hover:text-sky-800 font-bold cursor-pointer"
                >
                  Lupa Password?
                </button>
              </div>

              {/* Checkbox Ingat Password & Username Admin */}
              <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-700 select-none py-1">
                <input
                  type="checkbox"
                  checked={rememberAccount}
                  onChange={(e) => setRememberAccount(e.target.checked)}
                  className="w-4 h-4 rounded text-[#082d23] focus:ring-[#082d23] border-slate-300 bg-white"
                />
                <span className="font-semibold text-[11px] text-slate-700">
                  Ingat Password & Username (Pengingat Sandi)
                </span>
              </label>

              {/* Biometric Login Button */}
              <button
                type="button"
                onClick={handleBiometricAuth}
                className="w-full py-2.5 px-3 bg-white/80 hover:bg-emerald-50/90 border border-[#082d23]/20 hover:border-[#082d23]/40 text-[#07261e] rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all shadow-sm cursor-pointer"
              >
                <Fingerprint className="w-4 h-4 text-emerald-700" />
                <span>Masuk dengan Sidik Jari Admin (Scan Fingerprint)</span>
              </button>

              <div className="flex justify-center -mt-1">
                <button
                  type="button"
                  onClick={() => setShowBiometricPolicyModal(true)}
                  className="text-[10px] text-emerald-800 hover:text-emerald-950 hover:underline flex items-center gap-1 cursor-pointer font-semibold"
                >
                  <ShieldCheck className="w-3 h-3 text-emerald-700" />
                  <span>Aturan & Standar Keamanan Biometrik (Zero-Server Storage)</span>
                </button>
              </div>

              <button
                type="submit"
                className="w-full py-3 hws-navy-pattern-header hover:brightness-110 active:scale-[0.99] text-white font-extrabold text-sm rounded-xl shadow-[0_8px_24px_rgba(7,38,30,0.28)] border border-white/20 flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                Masuk Sekarang
                <ArrowRight className="w-4 h-4 text-amber-300" />
              </button>

            </form>
          )}

          {/* Tombol Pasang / Instal Aplikasi (Frosted Glass) */}
          <div className="mt-5 pt-4 border-t border-[#082d23]/15 space-y-2.5">
            <button
              type="button"
              onClick={() => setShowDownloadAppModal(true)}
              className="w-full py-2.5 px-4 bg-white/75 hover:bg-white/95 backdrop-blur-md border border-[#082d23]/15 rounded-2xl flex items-center justify-between text-xs font-bold text-[#07261e] shadow-sm transition-all active:scale-[0.99] group cursor-pointer"
            >
              <div className="flex items-center gap-2.5">
                <span className="text-xl group-hover:scale-110 transition-transform">📲</span>
                <div className="text-left">
                  <div className="text-xs font-black text-[#07261e]">Pasang / Instal Aplikasi Koperasi HWS</div>
                  <div className="text-[10px] text-slate-600">Android (.APK / PWA), Apple iOS, & PC Desktop</div>
                </div>
              </div>
              <span className="text-[10px] hws-navy-pattern-header text-white font-black px-2.5 py-1 rounded-full uppercase tracking-wide shrink-0 shadow-sm">
                Pasang
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* ================= MODAL INSTALASI APLIKASI (Req 1: Pasang Langsung Terinstall) ================= */}
      <InstallAppModal
        isOpen={showDownloadAppModal}
        onClose={() => setShowDownloadAppModal(false)}
      />

      {/* ================= REGISTER MODAL (UPLOAD KTP & FULL ADDRESS) ================= */}
      {showRegisterModal && (
        <div className="fixed inset-0 z-50 bg-[#041d17]/55 backdrop-blur-md flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white/92 backdrop-blur-2xl text-[#07261e] border border-white w-full max-w-2xl rounded-3xl shadow-2xl overflow-hidden my-6">
            <div className="p-4 sm:p-5 hws-navy-pattern-header border-b border-white/15 flex items-center justify-between text-white">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 bg-white/15 border border-white/25 rounded-xl flex items-center justify-center text-amber-300 font-black">
                  <UserPlus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-white">
                    Pendaftaran Anggota Koperasi Baru
                  </h3>
                  <p className="text-xs text-emerald-100/80">
                    Koperasi Himpunan Wirausaha Sejahtera
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowRegisterModal(false);
                  setRegSuccessMember(null);
                  setRegError('');
                }}
                className="w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {regSuccessMember ? (
              /* SELEBRASI PENDAFTARAN MANDIRI BERHASIL (REQ 1) */
              <div className="p-6 space-y-5 text-center">
                <div className="w-16 h-16 mx-auto rounded-3xl bg-emerald-50 border-2 border-emerald-500 flex items-center justify-center text-emerald-700 shadow-lg shadow-emerald-600/15">
                  <CheckCircle2 className="w-10 h-10" />
                </div>

                <div>
                  <h3 className="text-lg font-black text-[#07261e]">Pendaftaran Mandiri Berhasil!</h3>
                  <p className="text-xs text-slate-600 mt-1 max-w-sm mx-auto">
                    Selamat, akun keanggotaan Koperasi HWS Anda telah aktif dan terhubung ke sistem.
                  </p>
                </div>

                <div className="hws-glass-subcard p-4 rounded-2xl text-left space-y-2.5 max-w-md mx-auto text-xs">
                  <div className="flex justify-between items-center pb-2 border-b border-slate-200/80">
                    <span className="text-slate-600">Nama Anggota:</span>
                    <span className="font-extrabold text-[#07261e]">{regSuccessMember.nama}</span>
                  </div>
                  <div className="flex justify-between items-center pb-2 border-b border-slate-200/80">
                    <span className="text-slate-600">No. Rekening / Anggota:</span>
                    <span className="font-mono font-black text-amber-700 text-sm">{regSuccessMember.nomorRekening || regSuccessMember.nomorAnggota}</span>
                  </div>
                  <div className="flex justify-between items-center pb-2 border-b border-slate-200/80">
                    <span className="text-slate-600">Wilayah Keanggotaan:</span>
                    <span className="font-bold text-sky-700">{regSuccessMember.wilayah}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-600">PIN Transaksi:</span>
                    <span className="font-mono font-black text-emerald-700">•••••• (6 Digit Tersimpan)</span>
                  </div>
                </div>

                <div className="space-y-2 max-w-md mx-auto pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowRegisterModal(false);
                      const memberToLogin = regSuccessMember;
                      setRegSuccessMember(null);
                      onLoginMember(memberToLogin);
                    }}
                    className="w-full py-3 hws-navy-pattern-header hover:brightness-110 text-white font-black text-xs rounded-xl shadow-lg flex items-center justify-center gap-2 transition-all cursor-pointer"
                  >
                    <span>Masuk ke Dashboard Anggota Sekarang</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowRegisterModal(false);
                      setRegSuccessMember(null);
                    }}
                    className="w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition-all cursor-pointer"
                  >
                    Kembali ke Halaman Masuk
                  </button>
                </div>
              </div>
            ) : (
            <form onSubmit={handleRegisterSubmit} className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
              {regError && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl flex items-center gap-2 font-semibold">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{regError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Nama Lengkap (Sesuai KTP) *
                  </label>
                  <input
                    type="text"
                    required
                    value={regForm.nama}
                    onChange={(e) => setRegForm({ ...regForm, nama: e.target.value })}
                    className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e] focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Nomor Induk Kependudukan (NIK) *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={16}
                    value={regForm.nik}
                    onChange={(e) => setRegForm({ ...regForm, nik: e.target.value.replace(/\D/g, '') })}
                    className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e] focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Nomor WhatsApp / HP Aktif *
                  </label>
                  <input
                    type="tel"
                    required
                    value={regForm.whatsapp}
                    onChange={(e) => setRegForm({ ...regForm, whatsapp: e.target.value })}
                    className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e] focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Alamat Email Aktif *
                  </label>
                  <input
                    type="email"
                    required
                    value={regForm.email}
                    onChange={(e) => setRegForm({ ...regForm, email: e.target.value })}
                    placeholder="email@anda.com"
                    className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e] focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                  />
                </div>
              </div>

              {/* Dropdown Wilayah: requirement 49 "Pada pendaftaran anggota pemilihan wilayah jangan tampilkan angka kode wilayah 76,77,78,79" */}
              <div className="hws-glass-subcard p-3 rounded-xl">
                <label className="block text-xs font-bold text-[#0a3b2e] mb-1">
                  Pilih Wilayah Keanggotaan Koperasi *
                </label>
                <select
                  value={regForm.wilayah}
                  onChange={(e) =>
                    setRegForm({
                      ...regForm,
                      wilayah: e.target.value as WilayahKoperasi,
                      kecamatan: e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs font-bold text-[#07261e] focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25"
                >
                  <option value="Cengkareng">Cengkareng</option>
                  <option value="Kalideres">Kalideres</option>
                  <option value="Kembangan">Kembangan</option>
                  <option value="Kebon Jeruk">Kebon Jeruk</option>
                </select>
                <p className="text-[10px] text-slate-600 mt-1">
                  * Nomor rekening 10 digit resmi koperasi akan dibuatkan secara otomatis berdasarkan wilayah ini.
                </p>
              </div>

              {/* Data Alamat Lengkap per req 5 */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-[#07261e]">
                  Alamat Domisili Lengkap (Sesuai KTP)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-600 font-semibold">Provinsi</label>
                    <input
                      type="text"
                      value={regForm.provinsi}
                      onChange={(e) => setRegForm({ ...regForm, provinsi: e.target.value })}
                      className="w-full px-2.5 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-lg text-xs text-[#07261e]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-600 font-semibold">Kota</label>
                    <input
                      type="text"
                      value={regForm.kota}
                      onChange={(e) => setRegForm({ ...regForm, kota: e.target.value })}
                      className="w-full px-2.5 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-lg text-xs text-[#07261e]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-600 font-semibold">Kecamatan</label>
                    <input
                      type="text"
                      value={regForm.kecamatan}
                      onChange={(e) => setRegForm({ ...regForm, kecamatan: e.target.value })}
                      className="w-full px-2.5 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-lg text-xs text-[#07261e]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-600 font-semibold">Kelurahan</label>
                    <input
                      type="text"
                      required
                      placeholder="Kelurahan"
                      value={regForm.kelurahan}
                      onChange={(e) => setRegForm({ ...regForm, kelurahan: e.target.value })}
                      className="w-full px-2.5 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-lg text-xs text-[#07261e]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-600 font-semibold">RT</label>
                    <input
                      type="text"
                      placeholder="001"
                      value={regForm.rt}
                      onChange={(e) => setRegForm({ ...regForm, rt: e.target.value })}
                      className="w-full px-2.5 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-lg text-xs text-[#07261e]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-600 font-semibold">RW</label>
                    <input
                      type="text"
                      placeholder="001"
                      value={regForm.rw}
                      onChange={(e) => setRegForm({ ...regForm, rw: e.target.value })}
                      className="w-full px-2.5 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-lg text-xs text-[#07261e]"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[10px] text-slate-600 font-semibold">Kode Pos</label>
                    <input
                      type="text"
                      placeholder="11740"
                      value={regForm.kodePos}
                      onChange={(e) => setRegForm({ ...regForm, kodePos: e.target.value })}
                      className="w-full px-2.5 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-lg text-xs text-[#07261e]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] text-slate-600 font-semibold">Jalan / No. Rumah</label>
                  <input
                    type="text"
                    required
                    value={regForm.alamatLengkap}
                    onChange={(e) => setRegForm({ ...regForm, alamatLengkap: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-lg text-xs text-[#07261e]"
                  />
                </div>
              </div>

              {/* Upload KTP */}
              <div className="bg-emerald-50/60 p-3.5 rounded-xl border border-dashed border-[#0a3b2e]/30">
                <label className="block text-xs font-bold text-[#07261e] mb-1">
                  Upload Foto KTP Asli <span className="text-slate-500 font-normal">(Opsional saat pendaftaran)</span>
                </label>
                <div className="flex flex-col sm:flex-row items-center gap-3">
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleKtpUpload}
                    className="text-xs text-slate-700 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-[#072a21] file:text-white hover:file:bg-[#0a3b2e] cursor-pointer"
                  />
                  {regForm.ktpPhotoUrl && (
                    <div className="relative w-28 h-16 rounded-lg overflow-hidden border border-slate-300 shadow-sm">
                      <img
                        src={regForm.ktpPhotoUrl}
                        alt="Preview KTP"
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute bottom-0 inset-x-0 bg-emerald-800/85 text-[9px] text-center text-white py-0.5 font-bold">
                        ✓ Terunggah
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Rekening Bank Pribadi Anggota */}
              <div className="hws-glass-subcard p-3 rounded-xl border border-amber-400/50 space-y-2">
                <div className="text-xs font-bold text-[#07261e] flex items-center justify-between">
                  <span>Rekening Bank Pribadi (Untuk Penarikan Tabungan) *</span>
                  <span className="text-[10px] text-amber-700 font-bold">Wajib Diisi & Unik</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-600 font-semibold">Nama Bank *</label>
                    <select
                      value={regForm.namaBank}
                      onChange={(e) => setRegForm({ ...regForm, namaBank: e.target.value })}
                      className="w-full px-2.5 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-lg text-xs text-[#07261e]"
                    >
                      <option>Bank Central Asia (BCA)</option>
                      <option>Bank Mandiri</option>
                      <option>Bank Rakyat Indonesia (BRI)</option>
                      <option>Bank Negara Indonesia (BNI)</option>
                      <option>Bank Syariah Indonesia (BSI)</option>
                      <option>Bank Danamon</option>
                      <option>Bank Permata</option>
                      <option>Bank CIMB Niaga</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-600 font-semibold">No. Rekening Pribadi *</label>
                    <input
                      type="text"
                      required
                      placeholder="Contoh: 1234567890"
                      value={regForm.nomorRekeningBank}
                      onChange={(e) => setRegForm({ ...regForm, nomorRekeningBank: e.target.value })}
                      className="w-full px-2.5 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-lg text-xs text-[#07261e]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-600 font-semibold">Pemilik Rekening (Atas Nama) *</label>
                    <input
                      type="text"
                      required
                      placeholder="Nama Pemilik Rekening"
                      value={regForm.atasNamaBank}
                      onChange={(e) => setRegForm({ ...regForm, atasNamaBank: e.target.value })}
                      className="w-full px-2.5 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-lg text-xs text-[#07261e]"
                    />
                  </div>
                </div>
              </div>

              {/* Password & PIN Keamanan (Req 4, 8, 22) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Buat Password *
                  </label>
                  <div className="relative">
                    <input
                      type={showRegPassword ? 'text' : 'password'}
                      required
                      value={regForm.password}
                      onChange={(e) => setRegForm({ ...regForm, password: e.target.value })}
                      placeholder="Minimal 6 karakter"
                      className="w-full pl-3 pr-10 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegPassword(!showRegPassword)}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-500 hover:text-[#07261e]"
                      title={showRegPassword ? 'Sembunyikan' : 'Lihat'}
                    >
                      {showRegPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Konfirmasi Password *
                  </label>
                  <div className="relative">
                    <input
                      type={showRegConfirmPassword ? 'text' : 'password'}
                      required
                      value={regForm.confirmPassword}
                      onChange={(e) => setRegForm({ ...regForm, confirmPassword: e.target.value })}
                      placeholder="Ulangi password"
                      className="w-full pl-3 pr-10 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegConfirmPassword(!showRegConfirmPassword)}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-500 hover:text-[#07261e]"
                      title={showRegConfirmPassword ? 'Sembunyikan' : 'Lihat'}
                    >
                      {showRegConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-amber-700 mb-1">
                    PIN Transaksi (6 Digit Angka) *
                  </label>
                  <div className="relative">
                    <input
                      type={showRegPin ? 'text' : 'password'}
                      required
                      maxLength={6}
                      value={regForm.pinTransaksi}
                      onChange={(e) => setRegForm({ ...regForm, pinTransaksi: e.target.value.replace(/\D/g, '').slice(0, 6) })}
                      placeholder="6 digit angka transfer"
                      className="w-full pl-3 pr-10 py-2 bg-amber-50/70 border border-amber-400/60 rounded-xl text-xs text-amber-900 font-mono tracking-widest"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegPin(!showRegPin)}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-500 hover:text-[#07261e]"
                      title={showRegPin ? 'Sembunyikan' : 'Lihat'}
                    >
                      {showRegPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-amber-700 mb-1">
                    Konfirmasi PIN (6 Digit) *
                  </label>
                  <div className="relative">
                    <input
                      type={showRegPin ? 'text' : 'password'}
                      required
                      maxLength={6}
                      value={regForm.confirmPinTransaksi}
                      onChange={(e) => setRegForm({ ...regForm, confirmPinTransaksi: e.target.value.replace(/\D/g, '').slice(0, 6) })}
                      placeholder="Ulangi 6 digit PIN"
                      className="w-full pl-3 pr-10 py-2 bg-amber-50/70 border border-amber-400/60 rounded-xl text-xs text-amber-900 font-mono tracking-widest"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Pertanyaan Keamanan (Lupa Sandi)
                  </label>
                  <select
                    value={regForm.securityQuestion}
                    onChange={(e) => setRegForm({ ...regForm, securityQuestion: e.target.value })}
                    className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e]"
                  >
                    <option>Nama hewan peliharaan pertama?</option>
                    <option>Nama ibu kandung?</option>
                    <option>Nama sekolah dasar Anda?</option>
                    <option>Kota kelahiran Anda?</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Jawaban Keamanan *
                  </label>
                  <input
                    type="text"
                    required
                    value={regForm.securityAnswer}
                    onChange={(e) => setRegForm({ ...regForm, securityAnswer: e.target.value })}
                    placeholder="Jawaban Anda"
                    className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e]"
                  />
                </div>
              </div>

              {/* Opsional: Setoran Awal via QRIS Dinamis AI Saat Mendaftar */}
              {isRegQrisAvailable && (
                <div className="hws-glass-subcard p-3.5 rounded-2xl border border-emerald-300/80 space-y-3">
                  <label className="flex items-start gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeInitialDeposit}
                      onChange={(e) => {
                        setIncludeInitialDeposit(e.target.checked);
                        setRegError('');
                      }}
                      className="mt-0.5 w-4 h-4 rounded accent-[#0a3b2e] cursor-pointer shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-extrabold text-[#07261e] flex items-center gap-1.5 flex-wrap">
                        <span>Sertakan Setoran Simpanan Awal via QRIS Dinamis (Opsional)</span>
                        {isRegDynamicQrisActive && (
                          <span className="text-[9px] px-2 py-0.5 bg-amber-400 text-[#07261e] font-extrabold rounded-full inline-flex items-center gap-1">
                            <Sparkles className="w-2.5 h-2.5" />
                            QRIS Dinamis AI
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-slate-600 mt-0.5">
                        Tidak wajib saat mendaftar. Anda dapat langsung melakukan setoran awal Simpanan Wajib atau Tabungan Umum via QRIS Dinamis sekarang, atau lewati dan setor setelah masuk.
                      </p>
                    </div>
                  </label>

                  {includeInitialDeposit && (
                    <div className="pt-2 border-t border-slate-200/80 space-y-3">
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setRegDepositJenis('kewajiban')}
                          className={`p-2 rounded-xl border text-left text-[11px] font-bold transition-all cursor-pointer ${
                            regDepositJenis === 'kewajiban'
                              ? 'bg-amber-50 border-amber-500 text-amber-900 ring-1 ring-amber-400'
                              : 'bg-white/90 border-slate-200 text-slate-700'
                          }`}
                        >
                          <div>Simpanan Wajib</div>
                          <div className="text-[9px] font-normal text-slate-500">
                            {formatRupiah(regBiayaWajibHarian)} / hari
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => setRegDepositJenis('umum')}
                          className={`p-2 rounded-xl border text-left text-[11px] font-bold transition-all cursor-pointer ${
                            regDepositJenis === 'umum'
                              ? 'bg-emerald-50 border-emerald-500 text-emerald-900 ring-1 ring-emerald-400'
                              : 'bg-white/90 border-slate-200 text-slate-700'
                          }`}
                        >
                          <div>Tabungan Umum</div>
                          <div className="text-[9px] font-normal text-slate-500">Bebas min. Rp 1.000</div>
                        </button>
                      </div>

                      {regDepositJenis === 'kewajiban' ? (
                        <div className="flex items-center justify-between gap-2 bg-white/90 p-2.5 rounded-xl border border-amber-200">
                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              min={1}
                              max={365}
                              value={regJumlahHari}
                              onChange={(e) => setRegJumlahHari(e.target.value)}
                              className="w-20 px-2 py-1.5 bg-white border border-amber-400 rounded-lg text-center text-xs font-bold text-[#07261e]"
                            />
                            <span className="text-[11px] text-slate-700 font-semibold">Hari</span>
                          </div>
                          <div className="text-right">
                            <div className="text-[9px] text-slate-500">Total QRIS</div>
                            <div className="text-xs font-mono font-black text-amber-700">
                              {formatRupiah(regNominalFinal)}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div>
                          <label className="block text-[10px] font-bold text-slate-600 mb-1">
                            Nominal Tabungan Umum (Rp)
                          </label>
                          <input
                            type="number"
                            min={1000}
                            step={1000}
                            value={regNominalUmum}
                            onChange={(e) => setRegNominalUmum(e.target.value)}
                            className="w-full px-3 py-1.5 bg-white border border-emerald-300 rounded-xl text-xs font-bold text-[#07261e] font-mono"
                          />
                        </div>
                      )}

                      {/* Preview QRIS Dinamis / Statis */}
                      <div className="p-3 bg-white rounded-2xl border border-emerald-200 text-center space-y-2">
                        <div className="text-[11px] font-extrabold text-[#07261e] flex items-center justify-center gap-1">
                          <QrCode className="w-3.5 h-3.5 text-emerald-700" />
                          <span>
                            {isRegDynamicQrisActive
                              ? regQrisDinamisCfg?.customHeaderTitle || 'QRIS Dinamis Resmi Koperasi HWS'
                              : 'QRIS Resmi Koperasi HWS'}
                          </span>
                        </div>

                        {isRegDynamicQrisActive ? (
                          regNominalFinal <= 0 ? (
                            <div className="text-[10px] text-amber-700 bg-amber-50 p-2 rounded-xl">
                              Masukkan jumlah hari atau nominal setoran di atas untuk membuat barcode QRIS Dinamis.
                            </div>
                          ) : isGeneratingRegQr ? (
                            <div className="w-36 h-36 mx-auto bg-slate-50 rounded-xl border border-emerald-200 flex flex-col items-center justify-center gap-1.5">
                              <RefreshCw className="w-6 h-6 text-emerald-600 animate-spin" />
                              <span className="text-[10px] font-bold text-emerald-800">Membuat QRIS Dinamis...</span>
                            </div>
                          ) : regQrError ? (
                            <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-[10px] text-rose-700 space-y-1.5">
                              <div className="font-semibold">{regQrError}</div>
                              <button
                                type="button"
                                onClick={() => setRegQrTrigger((c) => c + 1)}
                                className="px-2.5 py-1 bg-rose-600 text-white rounded-lg text-[10px] font-bold cursor-pointer"
                              >
                                Coba Lagi
                              </button>
                            </div>
                          ) : regDynamicQrData ? (
                            <>
                              <div className="w-36 h-36 mx-auto bg-white p-1.5 rounded-xl border border-emerald-300 shadow-sm flex items-center justify-center">
                                <img
                                  src={regDynamicQrData.qrDataUrl}
                                  alt="QRIS Dinamis Pendaftaran Koperasi HWS"
                                  className="w-full h-full object-contain"
                                />
                              </div>
                              <div className="text-[10px] font-bold text-emerald-700">
                                {regDynamicQrData.merchantName || 'KOPERASI HWS'} • Nominal Otomatis Terkunci
                              </div>
                              <div className="text-[10px] text-slate-600">{regDynamicQrData.aiSummary}</div>
                            </>
                          ) : null
                        ) : (
                          state.profile?.qrisImageUrl && (
                            <div className="w-36 h-36 mx-auto bg-white p-1.5 rounded-xl border border-slate-200 flex items-center justify-center">
                              <img
                                src={state.profile.qrisImageUrl}
                                alt="QRIS Resmi Koperasi HWS"
                                className="w-full h-full object-contain"
                              />
                            </div>
                          )
                        )}

                        <div className="font-mono text-xs font-black text-amber-700">
                          Nominal: {formatRupiah(regNominalFinal)}
                        </div>
                        <div className="flex items-center justify-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={handleDownloadRegQrisJpg}
                            disabled={isRegDynamicQrisActive && (regNominalFinal <= 0 || isGeneratingRegQr || !regDynamicQrData)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-bold rounded-xl cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>{isRegDynamicQrisActive ? 'Unduh QRIS Dinamis (JPG)' : 'Unduh QRIS (JPG)'}</span>
                          </button>
                          {isRegDynamicQrisActive && regNominalFinal > 0 && !isGeneratingRegQr && (
                            <button
                              type="button"
                              onClick={() => setRegQrTrigger((c) => c + 1)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold rounded-xl cursor-pointer"
                            >
                              <RefreshCw className="w-3 h-3" />
                              <span>Refresh</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Upload Bukti Transfer QRIS */}
                      <div className="bg-white/80 p-3 rounded-xl border border-dashed border-emerald-400 space-y-2">
                        <div className="flex items-center justify-between text-[11px] font-bold text-[#07261e]">
                          <span>Upload Bukti Bayar QRIS *</span>
                          <span className="text-[10px] text-emerald-700">
                            {isUploadingRegProof ? 'Memproses...' : regBuktiUrl ? '✓ Foto Terlampir' : 'Wajib jika menyertakan setoran'}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <label className="flex-1 py-2 px-3 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-xl text-[11px] font-bold text-emerald-900 flex items-center justify-center gap-1.5 cursor-pointer">
                            <Upload className="w-3.5 h-3.5" />
                            <span>{regBuktiUrl ? 'Ganti Bukti QRIS' : 'Pilih Foto Bukti QRIS'}</span>
                            <input
                              type="file"
                              accept="image/*"
                              onChange={handleRegProofUpload}
                              className="hidden"
                            />
                          </label>
                          {regBuktiUrl && (
                            <button
                              type="button"
                              onClick={() => setRegBuktiUrl('')}
                              className="py-2 px-2.5 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-xl text-[10px] font-bold border border-rose-200 cursor-pointer"
                            >
                              Hapus
                            </button>
                          )}
                        </div>
                        <input
                          type="text"
                          value={regDepositCatatan}
                          onChange={(e) => setRegDepositCatatan(e.target.value)}
                          placeholder="Catatan setoran awal (opsional)"
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-[11px] text-[#07261e]"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="pt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowRegisterModal(false)}
                  className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isRegistering}
                  className="flex-1 py-2.5 hws-navy-pattern-header hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed text-white font-extrabold text-xs rounded-xl shadow-lg flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isRegistering ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Memproses Pendaftaran...</span>
                    </>
                  ) : (
                    <span>Selesaikan Pendaftaran Mandiri</span>
                  )}
                </button>
              </div>
            </form>
            )}
          </div>
        </div>
      )}

      {/* ================= MODAL LUPA PASSWORD / ID ================= */}
      {showForgotModal && (
        <div className="fixed inset-0 z-50 bg-[#041d17]/55 backdrop-blur-md flex items-center justify-center p-3">
          <div className="bg-white/92 backdrop-blur-2xl text-[#07261e] border border-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden">
            <div className="p-4 hws-navy-pattern-header border-b border-white/15 flex items-center justify-between text-white">
              <h3 className="text-sm font-extrabold text-white">
                {showForgotModal === 'id' ? 'Cari No. Rekening / Username' : 'Pemulihan Password'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowForgotModal(null);
                  setFoundUser(null);
                }}
                className="w-7 h-7 rounded-lg bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5">
            {!foundUser ? (
              <div className="space-y-3">
                <p className="text-xs text-slate-600">
                  Masukkan NIK atau No. WhatsApp / Email yang terdaftar:
                </p>
                <input
                  type="text"
                  value={forgotInput}
                  onChange={(e) => setForgotInput(e.target.value)}
                  placeholder="NIK atau No. WhatsApp atau Email"
                  className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e] focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25"
                />
                <button
                  type="button"
                  onClick={handleForgotSearch}
                  className="w-full py-2.5 hws-navy-pattern-header hover:brightness-110 text-white font-bold text-xs rounded-xl cursor-pointer"
                >
                  Cari Akun
                </button>
              </div>
            ) : showForgotModal === 'id' ? (
              <div className="space-y-3">
                <div className="p-3 hws-glass-subcard rounded-xl text-xs space-y-1">
                  <div className="text-emerald-700 font-bold">✓ Akun Ditemukan:</div>
                  <div>Nama: <b>{foundUser.nama}</b></div>
                  {(foundUser.nomorRekening || foundUser.nomorAnggota) && <div>No. Rekening / Anggota: <b className="text-amber-700 font-mono">{foundUser.nomorRekening || foundUser.nomorAnggota}</b></div>}
                  {foundUser.username && <div>Username: <b className="text-amber-700 font-mono">{foundUser.username}</b></div>}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (foundUser.nomorRekening || foundUser.nomorAnggota) setMemberIdentifier(foundUser.nomorRekening || foundUser.nomorAnggota);
                    if (foundUser.username) setAdminUsername(foundUser.username);
                    setShowForgotModal(null);
                    setFoundUser(null);
                  }}
                  className="w-full py-2.5 hws-navy-pattern-header hover:brightness-110 text-white font-bold text-xs rounded-xl cursor-pointer"
                >
                  Gunakan untuk Masuk
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="text-xs text-slate-700">
                  Akun: <b>{foundUser.nama}</b>
                </div>
                <div>
                  <label className="block text-[11px] text-[#0a3b2e] font-bold mb-1">
                    {foundUser.securityQuestion || 'Pertanyaan Keamanan:'}
                  </label>
                  <input
                    type="text"
                    value={securityAnswerInput}
                    onChange={(e) => setForgotAnswer(e.target.value)}
                    placeholder="Masukkan jawaban Anda"
                    className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-700 font-bold mb-1">
                    Password Baru
                  </label>
                  <div className="relative">
                    <input
                      type={showResetPassword ? 'text' : 'password'}
                      value={newPasswordInput}
                      onChange={(e) => setNewPasswordInput(e.target.value)}
                      placeholder="Ketik password baru"
                      className="w-full pl-3 pr-10 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowResetPassword(!showResetPassword)}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-500 hover:text-[#07261e]"
                      title={showResetPassword ? 'Sembunyikan' : 'Lihat'}
                    >
                      {showResetPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleResetPasswordSubmit}
                  className="w-full py-2.5 hws-navy-pattern-header hover:brightness-110 text-white font-bold text-xs rounded-xl cursor-pointer"
                >
                  Simpan Password Baru
                </button>
              </div>
            )}
            </div>
          </div>
        </div>
      )}

      {/* ================= BIOMETRIC SENSOR MODAL (REQ 7: FINGER SCAN & FACE ID TERHUBUNG KE DEVICE) ================= */}
      {showBiometricModal && (
        <div className="fixed inset-0 z-50 bg-[#041d17]/55 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white/92 backdrop-blur-2xl text-[#07261e] border border-white w-full max-w-sm rounded-3xl p-5 shadow-2xl text-center space-y-4 my-auto relative">
            <button
              onClick={() => setShowBiometricModal(false)}
              className="absolute top-4 right-4 text-slate-500 hover:text-[#07261e] p-1.5 rounded-full hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            {/* Header Device Security */}
            <div className="flex flex-col items-center pt-2">
              <div className="px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-extrabold uppercase tracking-wider mb-2 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-600 animate-ping" />
                <span>Sensor Keamanan Device Terhubung</span>
              </div>
              <h3 className="text-base font-black text-[#07261e]">Autentikasi Biometrik Device</h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {activeTab === 'member' ? 'Login Anggota Koperasi' : 'Login Petugas / Admin Koperasi'}
              </p>
            </div>

            {/* Exclusive Fingerprint Scan Mode */}
            <div className="hws-glass-subcard py-2 px-3 rounded-2xl text-xs font-bold flex items-center justify-center gap-2 text-[#0a3b2e]">
              <Fingerprint className="w-4 h-4 text-amber-600" />
              <span>Biometrik Sidik Jari (Fingerprint Sensor)</span>
            </div>

            {/* Target Account Info */}
            <div className="p-2.5 hws-glass-subcard rounded-xl text-xs text-left">
              <div className="text-[10px] text-slate-500 font-semibold">Tautan Sidik Jari Perangkat:</div>
              <div className="font-extrabold text-[#0a3b2e] truncate">
                {biometricTargetUser || (activeTab === 'member' ? 'Akun Anggota Aktif' : 'Super Admin (Abzqar)')}
              </div>
              <div className="text-[9px] text-slate-500 mt-0.5">
                *Hanya tersimpan di sensor perangkat ini & tidak dapat digunakan oleh perangkat lain
              </div>
            </div>

            {/* Interactive Fingerprint Sensor Scanner (Wajib Scan Finger Sebelum Masuk) */}
            <div className="py-4 flex flex-col items-center justify-center">
              <div className="relative group focus:outline-none">
                {/* Glow rings */}
                <div className={`absolute -inset-4 rounded-full blur-lg opacity-50 transition-all ${
                  biometricStatus === 'scanning'
                    ? 'bg-sky-400 animate-pulse'
                    : biometricStatus === 'success'
                    ? 'bg-emerald-400'
                    : biometricStatus === 'failed'
                    ? 'bg-rose-400/70'
                    : 'bg-emerald-700/25'
                }`} />

                {/* Circular scanner pad with progress ring */}
                <button
                  type="button"
                  onClick={() => {
                    if (biometricMode === 'native_prompt' && biometricStatus !== 'scanning' && biometricStatus !== 'success') {
                      triggerNativeBiometricScan(biometricTargetUser);
                    }
                  }}
                  onPointerDown={handleFingerScanStart}
                  onPointerUp={handleFingerScanCancel}
                  onPointerLeave={handleFingerScanCancel}
                  onPointerCancel={handleFingerScanCancel}
                  onContextMenu={(e) => e.preventDefault()}
                  className={`relative w-28 h-28 rounded-full flex items-center justify-center border-2 transition-all cursor-pointer select-none touch-none ${
                    biometricStatus === 'scanning'
                      ? 'border-sky-500 bg-sky-50 shadow-[0_0_25px_rgba(14,165,233,0.35)] scale-95'
                      : biometricStatus === 'success'
                      ? 'border-emerald-500 bg-emerald-50 shadow-[0_0_25px_rgba(16,185,129,0.35)]'
                      : biometricStatus === 'failed'
                      ? 'border-rose-500 bg-rose-50 shadow-[0_0_20px_rgba(244,63,94,0.25)]'
                      : 'border-[#0a3b2e]/35 bg-white/95 shadow-xl hover:border-amber-500'
                  }`}
                >
                  {/* SVG Progress Ring */}
                  <svg className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none" viewBox="0 0 112 112">
                    <circle
                      cx="56"
                      cy="56"
                      r="52"
                      fill="none"
                      stroke="rgba(8,45,35,0.12)"
                      strokeWidth="4"
                    />
                    <circle
                      cx="56"
                      cy="56"
                      r="52"
                      fill="none"
                      stroke={
                        biometricStatus === 'success'
                          ? '#059669'
                          : biometricStatus === 'failed'
                          ? '#e11d48'
                          : '#0a3b2e'
                      }
                      strokeWidth="4"
                      strokeLinecap="round"
                      strokeDasharray={326.73}
                      strokeDashoffset={326.73 - (326.73 * biometricProgress) / 100}
                      className="transition-[stroke-dashoffset] duration-75"
                    />
                  </svg>

                  <Fingerprint className={`w-14 h-14 transition-colors pointer-events-none ${
                    biometricStatus === 'scanning'
                      ? 'text-sky-600 animate-pulse'
                      : biometricStatus === 'success'
                      ? 'text-emerald-600'
                      : biometricStatus === 'failed'
                      ? 'text-rose-600'
                      : 'text-[#0a3b2e]'
                  }`} />

                  {biometricStatus === 'scanning' && (
                    <div className="absolute inset-x-3 h-0.5 bg-sky-500 shadow-[0_0_8px_#0ea5e9] animate-[bounce_1.2s_infinite] pointer-events-none" />
                  )}
                </button>
              </div>

              {biometricMode === 'sensor_pad' && (
                <div className="mt-3 px-3 py-1 rounded-full hws-glass-subcard text-[10px] font-bold text-[#0a3b2e]">
                  {biometricStatus === 'scanning'
                    ? `Memindai Sidik Jari: ${biometricProgress}%`
                    : biometricStatus === 'success'
                    ? 'Pemindaian Selesai (100%)'
                    : 'Tekan & Tahan Jari di Sensor (0% → 100%)'}
                </div>
              )}

              <div className="mt-3 space-y-1">
                <p className={`text-xs font-bold ${
                  biometricStatus === 'failed'
                    ? 'text-rose-700'
                    : biometricStatus === 'success'
                    ? 'text-emerald-700'
                    : 'text-[#07261e]'
                }`}>
                  {biometricStatus === 'scanning'
                    ? 'Memindai Sensor Sidik Jari Device...'
                    : biometricStatus === 'success'
                    ? '✓ Sidik Jari Terverifikasi! Mengalihkan ke Dashboard...'
                    : biometricStatus === 'failed'
                    ? '✕ Pemindaian Belum Selesai / Gagal'
                    : biometricMode === 'native_prompt'
                    ? 'Sentuh Ikon Sidik Jari untuk Scan Device'
                    : 'Tempel & Tahan Jari Pada Sensor'}
                </p>
                <p className="text-[11px] text-slate-600 px-2">
                  {biometricMsg || 'Pemindaian sidik jari wajib diselesaikan sebelum masuk ke dashboard.'}
                </p>
              </div>
            </div>

            {/* Fallback to Password, Lupa Akun & Putuskan Tautan Biometrik (Rule 5) */}
            <div className="pt-3 border-t border-slate-200 space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  setShowBiometricModal(false);
                  setBiometricStatus('ready');
                }}
                className="w-full py-2.5 px-3 bg-white hover:bg-slate-50 text-[#07261e] font-bold rounded-xl text-xs flex items-center justify-center gap-2 transition-all cursor-pointer border border-[#082d23]/20 hover:border-[#0a3b2e]/40 shadow-sm"
              >
                <KeyRound className="w-3.5 h-3.5 text-amber-600" />
                <span>Masuk dengan No. Rekening + Password (Fallback)</span>
              </button>

              <div className="flex items-center justify-between text-[11px] px-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowBiometricModal(false);
                    setShowForgotModal('password');
                  }}
                  className="text-[#0a3b2e] hover:text-amber-700 underline font-semibold cursor-pointer"
                >
                  Lupa Password? (Verifikasi NIK & WA)
                </button>
                <button
                  type="button"
                  onClick={() => setShowBiometricPolicyModal(true)}
                  className="text-slate-600 hover:text-[#07261e] underline flex items-center gap-1 cursor-pointer"
                >
                  <ShieldCheck className="w-3 h-3 text-amber-600" />
                  <span>Standar Keamanan</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  clearBiometricData();
                  setShowBiometricModal(false);
                  setBiometricStatus('ready');
                  alert('Tautan biometrik dengan perangkat ini telah diputuskan.');
                }}
                className="w-full py-1 text-[10px] text-slate-500 hover:text-rose-600 transition-colors underline cursor-pointer text-center"
              >
                Putuskan Koneksi Biometrik dengan Tautan Device Ini
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Modal Kebijakan & Standar Keamanan Biometrik (5 Ketentuan Resmi) */}
      <BiometricPolicyModal
        isOpen={showBiometricPolicyModal}
        onClose={() => setShowBiometricPolicyModal(false)}
      />
    </div>
  );
};
