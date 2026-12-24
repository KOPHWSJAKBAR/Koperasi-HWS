import React, { useState, useEffect, useRef } from 'react';
import {
  AppState,
  MemberUser,
  AdminUser,
  SetoranVerifikasi,
  MemberTransaction,
  KasEntry,
} from '../types';
import {
  formatRupiah,
  createAuditLog,
  fetchStateFromServer,
  formatWibDateShort,
  formatWibDateTime,
  getWibDateStr,
  getWibTimeStr,
  applyAuthoritativeServerState,
  applyServerVerifyPatch,
  commitLocalStatePatch,
  scheduleShardedFirestoreSync,
  dismissBrowserNotification,
  findBlockingDoubleDepositClient,
  deduplicateSetoranListPostCutoffClient,
  getDepositDoubleSignature,
  QRIS_EXPIRY_MS,
  isQrisExpired,
  findExistingQrisRefUsageClient,
  normalizeQrisRefId,
} from '../lib/storage';
import { sendRealtimeNotification } from '../lib/fcm';
import { uploadToCloudStorage } from '../lib/cloudStorage';
import { processProofImageFile } from '../lib/imageUpload';
import { downloadExcelCsv, printDocumentHtml } from '../lib/exportPdf';
import {
  getMemberMonthlyKewajibanStatus,
  isMemberAnggotaTetapAktif,
} from '../lib/anggotaTetap';
import {
  Upload,
  CheckCircle2,
  XCircle,
  Clock,
  QrCode,
  Calendar,
  Eye,
  FileDown,
  X,
  CreditCard,
  Send,
  AlertTriangle,
  RefreshCw,
  Radio,
  Download,
  ArrowRight,
  Trash2,
  Sparkles,
  Award,
} from 'lucide-react';
import { convertStaticToDynamicQris, generateSingleUseQrisRef } from '../lib/qris';
import {
  decodeQrisFromImageClient,
  generateDynamicQrisPosterJpg,
  generateStaticQrisPosterJpg,
  generateQrCodeDataUrl,
} from '../lib/qrisClient';

interface MemberVerificationViewProps {
  state: AppState;
  updateState: (updater: (prev: AppState) => AppState) => Promise<void>;
  currentMember?: MemberUser;
  currentAdmin?: AdminUser;
  onBackToDashboard?: () => void;
  pendingAnggotaTetapCount?: number;
  onOpenAnggotaTetapVerification?: () => void;
}

export const MemberVerificationView: React.FC<MemberVerificationViewProps> = ({
  state,
  updateState,
  currentMember,
  currentAdmin,
  onBackToDashboard,
  pendingAnggotaTetapCount = 0,
  onOpenAnggotaTetapVerification,
}) => {
  const isMember = !!currentMember;
  const [buktiSetorSuccess, setBuktiSetorSuccess] = useState<SetoranVerifikasi | null>(null);

  // Member deposit form state (Req 1: Kolom jumlah hari dikosongkan agar langsung dapat diinput)
  const isMemberTetapAktif = Boolean(currentMember && isMemberAnggotaTetapAktif(currentMember));
  const monthlyKewajibanInfo = isMemberTetapAktif
    ? getMemberMonthlyKewajibanStatus(currentMember, state)
    : null;
  const [jenisSetoran, setJenisSetoran] = useState<'kewajiban' | 'umum' | 'zakat' | 'qurban'>('kewajiban');
  const [kewajibanIncludeZq, setKewajibanIncludeZq] = useState<boolean>(false);
  const [nominalKewajibanTetap, setNominalKewajibanTetap] = useState<string>(() => {
    if (!currentMember || !isMemberAnggotaTetapAktif(currentMember)) return '';
    const info = getMemberMonthlyKewajibanStatus(currentMember, state);
    return String(info.remaining > 0 ? info.remaining : info.target);
  });
  const [jumlahHari, setJumlahHari] = useState<string>('');
  const [nominalUmum, setNominalUmum] = useState<string>('50000');
  const [nominalZakatTerpisah, setNominalZakatTerpisah] = useState<string>('10000');
  const [nominalQurbanTerpisah, setNominalQurbanTerpisah] = useState<string>('10000');
  const [rekeningTujuan] = useState<string>('QRIS Resmi Koperasi HWS');
  const [metode] = useState<'qris'>('qris');
  const [buktiUrl, setBuktiUrl] = useState<string>('');
  const [catatan, setCatatan] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploadingProof, setIsUploadingProof] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const proofInputRef = useRef<HTMLInputElement | null>(null);

  // Penarikan Tabungan Umum State
  const [isTarikModalOpen, setIsTarikModalOpen] = useState(false);
  const [tipeTarik, setTipeTarik] = useState<'umum' | 'pokok'>('umum');
  const [nominalTarik, setNominalTarik] = useState<string>('');
  const [tarikError, setTarikError] = useState<string>('');
  const [bankTujuanTarik, setBankTujuanTarik] = useState<string>(
    currentMember ? `${currentMember.bankPribadi.namaBank} - ${currentMember.bankPribadi.nomorRekening}` : ''
  );

  useEffect(() => {
    if (currentMember) {
      setBankTujuanTarik(`${currentMember.bankPribadi.namaBank} - ${currentMember.bankPribadi.nomorRekening}`);
    }
  }, [currentMember?.id, currentMember?.bankPribadi?.namaBank, currentMember?.bankPribadi?.nomorRekening]);

  // Admin Verification & Member Filter State
  const [filterStatus, setFilterStatus] = useState<'semua' | 'pending' | 'disetujui' | 'ditolak'>(
    isMember ? 'semua' : 'pending'
  );
  const [filterJenis, setFilterJenis] = useState<'semua' | 'kewajiban' | 'umum' | 'sedekah'>('semua');
  const [sortBy, setSortBy] = useState<
    | 'pending_first'
    | 'approved_first'
    | 'rejected_first'
    | 'terbaru'
    | 'terlama'
    | 'nominal_besar'
    | 'nominal_kecil'
  >(isMember ? 'terbaru' : 'pending_first');
  const [previewBukti, setPreviewBukti] = useState<string | null>(null);
  const [filterStartDate, setFilterStartDate] = useState<string>('');
  const [filterEndDate, setFilterEndDate] = useState<string>('');
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [rejectingDeposit, setRejectingDeposit] = useState<SetoranVerifikasi | null>(null);
  const [rejectReasonInput, setRejectReasonInput] = useState<string>('');
  const [deletingDeposit, setDeletingDeposit] = useState<SetoranVerifikasi | null>(null);

  // Deteksi Data Double (Berlaku mulai tanggal 24/11/2026 WIB): jangan tampilkan data double
  const deduplicatedSetoranList = React.useMemo(
    () =>
      deduplicateSetoranListPostCutoffClient(
        state.setoranList || [],
        state.members || [],
        new Set(state.deletedMemberIds || [])
      ).list,
    [state.setoranList, state.members, state.deletedMemberIds]
  );

  // Device Back Button: Menutup menu / modal yang telah dibuka (Req 3)
  useEffect(() => {
    const handleDeviceBack = (e: Event) => {
      if (previewBukti) {
        e.preventDefault();
        setPreviewBukti(null);
      } else if (rejectingDeposit) {
        e.preventDefault();
        setRejectingDeposit(null);
      } else if (deletingDeposit) {
        e.preventDefault();
        setDeletingDeposit(null);
      } else if (buktiSetorSuccess) {
        e.preventDefault();
        setBuktiSetorSuccess(null);
      } else if (isTarikModalOpen) {
        e.preventDefault();
        setIsTarikModalOpen(false);
      }
    };
    window.addEventListener('app:back_press', handleDeviceBack);
    return () => window.removeEventListener('app:back_press', handleDeviceBack);
  }, [previewBukti, rejectingDeposit, deletingDeposit, buktiSetorSuccess, isTarikModalOpen]);

  // Tutup otomatis modal penolakan jika setoran sudah diverifikasi/ditolak oleh admin lain secara realtime
  useEffect(() => {
    if (!rejectingDeposit) return;
    const latest = (state.setoranList || []).find((s) => s.id === rejectingDeposit.id);
    if (latest && (latest.status !== 'pending' || latest.verifiedBy || latest.verifiedAt)) {
      setRejectingDeposit(null);
      setRejectReasonInput('');
      setActionBanner({
        type: 'success',
        text: `Setoran a/n ${latest.memberNama} sudah diproses (${latest.status}) sebelumnya oleh Admin ${latest.verifiedBy || 'lain'}.`,
      });
    }
  }, [state.setoranList, rejectingDeposit]);

  // Calculations for setoran kewajiban (Req 1 & ketentuan Anggota Tetap)
  const isKewajibanTerpisah = isMemberTetapAktif && !kewajibanIncludeZq;
  const daysCount = parseInt(jumlahHari, 10) || 0;
  const nominalKewajibanHarian = daysCount * (state.profile?.biayaWajibHarian || 2000); // 2.000 / hari
  const nominalKewajiban = isKewajibanTerpisah
    ? Math.max(0, Number(nominalKewajibanTetap) || 0)
    : nominalKewajibanHarian;
  const porsiPokok = isKewajibanTerpisah
    ? nominalKewajiban
    : daysCount * (state.profile?.pembagianPokokHarian || 1000); // 1.000 / hari
  const porsiZakat = isKewajibanTerpisah
    ? 0
    : daysCount * (state.profile?.pembagianZakatHarian || 500); // 500 / hari
  const porsiQurban = isKewajibanTerpisah
    ? 0
    : daysCount * (state.profile?.pembagianQurbanHarian || 500); // 500 / hari

  const nominalFinal =
    jenisSetoran === 'kewajiban'
      ? nominalKewajiban
      : jenisSetoran === 'zakat'
      ? Math.max(0, Number(nominalZakatTerpisah) || 0)
      : jenisSetoran === 'qurban'
      ? Math.max(0, Number(nominalQurbanTerpisah) || 0)
      : Math.max(0, Number(nominalUmum) || 0);

  // Dynamic QRIS AI state (hanya merubah QRIS menjadi dinamis sesuai nominal tanpa merubah ketentuan setoran lainnya)
  const qrisDinamisCfg = state.profile?.qrisDinamisConfig;
  const isDynamicQrisActive = Boolean(
    qrisDinamisCfg?.enabled && (qrisDinamisCfg?.staticPayload || state.profile?.qrisImageUrl)
  );
  const [dynamicQrData, setDynamicQrData] = useState<{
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
  const [isGeneratingDynamicQris, setIsGeneratingDynamicQris] = useState(false);
  const [dynamicQrisError, setDynamicQrisError] = useState<string>('');
  const [dynamicQrisTrigger, setDynamicQrisTrigger] = useState(0);

  // Panel QRIS hanya tampil setelah anggota mengisi jumlah hari/nominal & klik tombol "Pembayaran QRIS"
  const [isQrisPanelOpen, setIsQrisPanelOpen] = useState(false);

  // Single-use QRIS Reference ID (1 QRIS hanya untuk 1x transaksi) & berlaku 1 jam (tanpa batasan kuota harian)
  const [qrisSessionRef, setQrisSessionRef] = useState<string>(() =>
    generateSingleUseQrisRef(qrisDinamisCfg?.refPrefix || 'HWS')
  );
  const [qrisCreatedAtMs, setQrisCreatedAtMs] = useState<number>(() => Date.now());
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const qrisExpiresAtMs = qrisCreatedAtMs + QRIS_EXPIRY_MS;

  const rotateQrisSessionRef = () => {
    const freshNow = Date.now();
    setQrisSessionRef(generateSingleUseQrisRef(qrisDinamisCfg?.refPrefix || 'HWS'));
    setQrisCreatedAtMs(freshNow);
    setNowMs(freshNow);
    setDynamicQrData(null);
    setDynamicQrisTrigger((c) => c + 1);
  };

  const handleOpenQrisPayment = () => {
    if (jenisSetoran === 'kewajiban' && !isKewajibanTerpisah && daysCount <= 0) {
      setMsg({
        type: 'error',
        text: 'Silakan masukkan jumlah hari setoran terlebih dahulu sebelum menekan tombol Pembayaran QRIS.',
      });
      return;
    }
    if (nominalFinal <= 0) {
      setMsg({
        type: 'error',
        text: 'Nominal setoran harus lebih dari Rp 0 untuk menampilkan QRIS.',
      });
      return;
    }
    setMsg(null);
    const freshNow = Date.now();
    setQrisSessionRef(generateSingleUseQrisRef(qrisDinamisCfg?.refPrefix || 'HWS'));
    setQrisCreatedAtMs(freshNow);
    setNowMs(freshNow);
    setDynamicQrData(null);
    setDynamicQrisError('');
    setIsQrisPanelOpen(true);
    setDynamicQrisTrigger((c) => c + 1);
  };

  useEffect(() => {
    if (!isMember || !isQrisPanelOpen) return;
    const interval = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [isMember, isQrisPanelOpen]);

  const qrisRemainingMs = Math.max(0, qrisExpiresAtMs - nowMs);
  const isQrisExpiredNow = isMember && isQrisPanelOpen && isQrisExpired(qrisExpiresAtMs, qrisCreatedAtMs, nowMs);
  const qrisCountdownText = (() => {
    const totalSec = Math.floor(qrisRemainingMs / 1000);
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
  })();
  const qrisCreatedClockWib = (() => {
    try {
      const timeStr = new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(new Date(qrisCreatedAtMs));
      return `${timeStr.replace('.', ':')} WIB`;
    } catch {
      return getWibTimeStr(new Date(qrisCreatedAtMs), false) + ' WIB';
    }
  })();
  const qrisExpiredClockWib = (() => {
    try {
      const timeStr = new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(new Date(qrisExpiresAtMs));
      return `${timeStr.replace('.', ':')} WIB`;
    } catch {
      return getWibTimeStr(new Date(qrisExpiresAtMs), false) + ' WIB';
    }
  })();

  const isCurrentRefAlreadyUsed = Boolean(
    isMember &&
      qrisSessionRef &&
      findExistingQrisRefUsageClient(
        qrisSessionRef,
        state.setoranList || [],
        state.deletedSetoranIds || []
      )
  );

  // Jika ref aktif ternyata sudah terpakai (mis. sinkronisasi dari tab/perangkat lain), otomatis buat ref baru
  useEffect(() => {
    if (isMember && isCurrentRefAlreadyUsed && !isSubmitting) {
      const freshNow = Date.now();
      setQrisSessionRef(generateSingleUseQrisRef(qrisDinamisCfg?.refPrefix || 'HWS'));
      setQrisCreatedAtMs(freshNow);
      setNowMs(freshNow);
    }
  }, [isMember, isCurrentRefAlreadyUsed, isSubmitting, qrisDinamisCfg?.refPrefix]);

  useEffect(() => {
    if (!isMember || !isQrisPanelOpen || !isDynamicQrisActive || nominalFinal <= 0 || isQrisExpiredNow) {
      setDynamicQrData(null);
      setDynamicQrisError('');
      setIsGeneratingDynamicQris(false);
      return;
    }

    let cancelled = false;
    setIsGeneratingDynamicQris(true);
    setDynamicQrisError('');

    const timer = setTimeout(async () => {
      const refId = normalizeQrisRefId(qrisSessionRef) || generateSingleUseQrisRef(qrisDinamisCfg?.refPrefix || 'HWS');
      try {
        const res = await fetch('/api/qris/ai-convert-dynamic', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            nominal: nominalFinal,
            referenceId: refId,
            singleUse: true,
            staticPayload: qrisDinamisCfg?.staticPayload || undefined,
            feeType: qrisDinamisCfg?.feeType,
            feeValue: qrisDinamisCfg?.feeValue,
            customMerchantName: qrisDinamisCfg?.merchantName || undefined,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) {
          throw new Error(data?.error || 'Gagal mengonversi QRIS statis ke QRIS dinamis.');
        }
        setDynamicQrData({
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
        try {
          let localStatic = String(qrisDinamisCfg?.staticPayload || '').trim();
          if (!localStatic && state.profile?.qrisImageUrl) {
            localStatic = (await decodeQrisFromImageClient(state.profile.qrisImageUrl)) || '';
          }
          if (!localStatic) {
            throw new Error(err?.message || 'Payload QRIS statis belum tersedia.');
          }
          const converted = convertStaticToDynamicQris(localStatic, nominalFinal, {
            feeType: qrisDinamisCfg?.feeType || 'none',
            feeValue: qrisDinamisCfg?.feeValue || 0,
            referenceId: refId || undefined,
            customMerchantName: qrisDinamisCfg?.merchantName || undefined,
          });
          const qrDataUrl = await generateQrCodeDataUrl(converted.dynamicPayload);
          if (cancelled) return;
          setDynamicQrData({
            qrDataUrl,
            dynamicPayload: converted.dynamicPayload,
            crc: converted.crc,
            nominal: converted.nominal,
            merchantName: converted.merchantName,
            merchantCity: converted.merchantCity,
            nmid: converted.nmid,
            acquirerName: qrisDinamisCfg?.acquirerName || 'QRIS Nasional',
            aiSummary: `QRIS Dinamis 1x pakai aktif untuk nominal ${formatRupiah(converted.nominal)} (Ref: ${refId}, berlaku 1 jam, CRC ${converted.crc}).`,
          });
          setDynamicQrisError('');
        } catch (fallbackErr: any) {
          if (!cancelled) {
            setDynamicQrData(null);
            setDynamicQrisError(fallbackErr?.message || err?.message || 'Gagal memproses QRIS Dinamis.');
          }
        }
      } finally {
        if (!cancelled) {
          setIsGeneratingDynamicQris(false);
        }
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    isMember,
    isDynamicQrisActive,
    nominalFinal,
    qrisDinamisCfg?.staticPayload,
    qrisDinamisCfg?.feeType,
    qrisDinamisCfg?.feeValue,
    qrisDinamisCfg?.includeRefTag62,
    qrisDinamisCfg?.refPrefix,
    qrisDinamisCfg?.merchantName,
    qrisDinamisCfg?.updatedAt,
    currentMember?.nomorAnggota,
    currentMember?.id,
    qrisSessionRef,
    isQrisPanelOpen,
    isQrisExpiredNow,
    dynamicQrisTrigger,
  ]);

  // State Sinkronisasi Online Realtime
  const [isSyncing, setIsSyncing] = useState(false);
  const handleManualSync = async () => {
    setIsSyncing(true);
    await fetchStateFromServer(true);
    setTimeout(() => setIsSyncing(false), 400);
  };

  // Handle image upload for proof (Kompresi EXIF-aware otomatis agar upload Android/iOS/Web/PC lancar)
  const handleProofUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsUploadingProof(true);
    setMsg(null);
    try {
      const compressedDataUrl = await processProofImageFile(file);
      setBuktiUrl(compressedDataUrl);
      setMsg(null);
    } catch (err: any) {
      setMsg({
        type: 'error',
        text: err?.message || 'Gagal memproses foto bukti setoran. Silakan pilih foto lain atau screenshot resi.',
      });
    } finally {
      setIsUploadingProof(false);
    }
  };

  // Submit deposit
  const handleDepositSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentMember) return;
    if (isSubmitting) return;

    if (currentMember.status === 'dibekukan') {
      setMsg({
        type: 'error',
        text: 'Akun Anda sedang dibekukan oleh pengurus koperasi. Pengajuan setoran tidak dapat diproses.',
      });
      return;
    }
    if (jenisSetoran === 'kewajiban' && !isKewajibanTerpisah && daysCount <= 0) {
      setMsg({ type: 'error', text: 'Silakan isi jumlah hari setoran kewajiban terlebih dahulu.' });
      return;
    }
    if (nominalFinal <= 0) {
      setMsg({ type: 'error', text: 'Nominal setoran harus lebih dari Rp 0.' });
      return;
    }

    // User Req 3: Bukti setoran wajib di upload saat anggota melakukan setoran simpanan wajib, tabungan umum, dan sedekah
    if (!buktiUrl || !buktiUrl.trim()) {
      setMsg({
        type: 'error',
        text: 'Bukti pembayaran / resi QRIS wajib di-upload saat melakukan setoran simpanan wajib maupun tabungan umum.',
      });
      return;
    }

    const now = new Date();
    const tglWib = getWibDateStr(now);
    const jamWib = getWibTimeStr(now, false);
    const createdAtIso = now.toISOString();

    // Validasi masa berlaku QRIS: 1 jam setelah QRIS baru dibuat (tanpa batasan kuota harian)
    if (isQrisExpired(qrisExpiresAtMs, qrisCreatedAtMs, now.getTime())) {
      setMsg({
        type: 'error',
        text: 'QRIS ini sudah kedaluwarsa (melebihi masa berlaku 1 jam). Silakan klik "Buat QRIS Baru" untuk melanjutkan setoran.',
      });
      return;
    }

    const activeQrisRef = normalizeQrisRefId(qrisSessionRef);
    if (!activeQrisRef) {
      rotateQrisSessionRef();
      setMsg({
        type: 'error',
        text: 'ID QRIS transaksi belum siap. QRIS baru telah dibuat, silakan ulangi pengiriman.',
      });
      return;
    }

    // Validasi 1x pakai: QRIS yang sudah digunakan tidak dapat dikirim ulang
    const usedQris = findExistingQrisRefUsageClient(
      activeQrisRef,
      state.setoranList || [],
      state.deletedSetoranIds || []
    );
    if (usedQris) {
      rotateQrisSessionRef();
      setMsg({
        type: 'error',
        text: 'QRIS ini sudah pernah digunakan untuk 1 transaksi. QRIS baru telah dibuat otomatis, silakan scan ulang jika ingin menyetor lagi.',
      });
      return;
    }

    const blockingDup = findBlockingDoubleDepositClient(
      {
        memberId: currentMember.id,
        memberNama: currentMember.nama,
        memberRekening: currentMember.nomorRekening,
        jenis: jenisSetoran,
        metode,
        nominal: nominalFinal,
        tanggal: tglWib,
        createdAt: createdAtIso,
        qrisRefId: activeQrisRef,
        qrisSingleUse: true,
      },
      state.setoranList || [],
      state.members || [],
      state.deletedSetoranIds || [],
      state.deletedMemberIds || []
    );
    if (blockingDup) {
      setMsg({
        type: 'error',
        text: `Setoran ganda terdeteksi: pengajuan ${
          jenisSetoran === 'kewajiban'
            ? isKewajibanTerpisah
              ? 'Kewajiban Anggota Tetap'
              : 'Tabungan Kewajiban'
            : jenisSetoran === 'zakat'
            ? 'Zakat Fitrah'
            : jenisSetoran === 'qurban'
            ? 'Tabungan Qurban'
            : 'Tabungan Umum'
        } sebesar ${formatRupiah(nominalFinal)} pada tanggal hari ini sudah tercatat (${blockingDup.status === 'disetujui' ? 'Terverifikasi' : 'Menunggu Verifikasi'}). Data double tidak dimasukkan.`,
      });
      return;
    }

    setIsSubmitting(true);
    setMsg(null);
    try {
      let finalBukti = buktiUrl;
      if (finalBukti && finalBukti.startsWith('data:image') && finalBukti.length > 280_000) {
        try {
          const cloudUrl = await uploadToCloudStorage(finalBukti, {
            folder: 'bukti_transfer',
            customFileName: `dep_${currentMember.id}_${Date.now()}.jpg`,
          });
          if (cloudUrl && cloudUrl.startsWith('http')) {
            finalBukti = cloudUrl;
          }
        } catch {}
      }

      const depId = `dep-${Date.now()}`;
      const newDeposit: SetoranVerifikasi & { memberWhatsapp?: string; memberEmail?: string } = {
        id: depId,
        nomorReferensi: `REF-HWS-${Date.now().toString().slice(-6)}`,
        memberId: currentMember.id,
        memberNama: currentMember.nama,
        memberRekening: currentMember.nomorRekening,
        memberNomorAnggota: currentMember.nomorAnggota,
        memberWilayah: currentMember.wilayah,
        memberWhatsapp: currentMember.whatsapp,
        memberEmail: currentMember.email,
        jenis: jenisSetoran,
        jumlahHari: jenisSetoran === 'kewajiban' && !isKewajibanTerpisah ? daysCount : undefined,
        tanpaZakatQurban: jenisSetoran === 'kewajiban' && isKewajibanTerpisah ? true : undefined,
        nominal: nominalFinal,
        rekeningTujuan,
        metode,
        buktiTransferUrl: finalBukti,
        catatanAnggota: catatan,
        status: 'pending',
        tanggal: tglWib,
        jam: jamWib,
        createdAt: createdAtIso,
        qrisRefId: activeQrisRef,
        qrisCrc: dynamicQrData?.crc || undefined,
        qrisSingleUse: true,
        qrisCreatedAt: new Date(qrisCreatedAtMs).toISOString(),
        qrisExpiresAt: new Date(qrisExpiresAtMs).toISOString(),
      };

      // Online submission to server (Req 2 & 4) dengan timeout & resilient Firestore fallback
      let submittedToServer = false;
      let savedDeposit: SetoranVerifikasi = newDeposit;
      let savedAudit: any = null;
      try {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timeoutId = controller ? setTimeout(() => controller.abort(), 15000) : null;
        try {
          const submitRes = await fetch('/api/setoran/submit', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ deposit: newDeposit }),
            signal: controller?.signal,
          });
          const rawText = await submitRes.text().catch(() => '');
          let resData: any = null;
          try {
            resData = rawText ? JSON.parse(rawText) : null;
          } catch {
            resData = null;
          }

          if (!submitRes.ok) {
            // Hanya hentikan pengajuan jika server secara eksplisit menolak validasi bisnis (4xx + JSON error)
            if (submitRes.status >= 400 && submitRes.status < 500 && resData?.error) {
              if (resData?.qrisAlreadyUsed || resData?.qrisExpired) {
                rotateQrisSessionRef();
              }
              setMsg({
                type: 'error',
                text: resData.error,
              });
              await fetchStateFromServer(true);
              return;
            }
            // Untuk 5xx / proxy timeout / HTML fallback, lanjutkan simpan & sinkronkan via Cloud Firestore
            submittedToServer = false;
          } else {
            submittedToServer = true;
            if (resData?.deposit) savedDeposit = resData.deposit;
            if (resData?.auditLog) savedAudit = resData.auditLog;
          }
        } finally {
          if (timeoutId) clearTimeout(timeoutId);
        }
      } catch {
        submittedToServer = false;
      }

      if (submittedToServer) {
        const nextLocalState = commitLocalStatePatch((prev) => ({
          ...prev,
          setoranList: [savedDeposit, ...(prev.setoranList || []).filter((s) => s.id !== savedDeposit.id)],
          ...(savedAudit ? { auditLogs: [savedAudit, ...(prev.auditLogs || [])] } : {}),
        }));
        scheduleShardedFirestoreSync(nextLocalState, 10);
      } else {
        let offlineBlockReason = '';
        await updateState((prev) => {
          if (isQrisExpired(newDeposit.qrisExpiresAt, newDeposit.qrisCreatedAt, Date.now())) {
            offlineBlockReason = 'qris_expired';
            return prev;
          }
          const usedInPrev = findExistingQrisRefUsageClient(
            newDeposit.qrisRefId,
            prev.setoranList || [],
            prev.deletedSetoranIds || [],
            newDeposit.id
          );
          if (usedInPrev) {
            offlineBlockReason = 'qris_used';
            return prev;
          }
          const dupInPrev = findBlockingDoubleDepositClient(
            newDeposit,
            prev.setoranList || [],
            prev.members || [],
            prev.deletedSetoranIds || [],
            prev.deletedMemberIds || []
          );
          if (dupInPrev) {
            offlineBlockReason = 'duplicate';
            return prev;
          }
          return {
            ...prev,
            setoranList: [newDeposit, ...(prev.setoranList || []).filter((s) => s.id !== newDeposit.id)],
          };
        });
        if (offlineBlockReason === 'qris_expired') {
          rotateQrisSessionRef();
          setMsg({
            type: 'error',
            text: 'QRIS ini sudah kedaluwarsa (melebihi 1 jam). QRIS baru telah dibuat otomatis.',
          });
          return;
        }
        if (offlineBlockReason === 'qris_used') {
          rotateQrisSessionRef();
          setMsg({
            type: 'error',
            text: 'QRIS ini sudah pernah digunakan untuk 1 transaksi. Silakan gunakan QRIS baru yang telah dibuat.',
          });
          return;
        }
        if (offlineBlockReason === 'duplicate') {
          setMsg({
            type: 'error',
            text: 'Setoran ganda terdeteksi. Data double tidak dimasukkan.',
          });
          return;
        }
      }

      setBuktiSetorSuccess(savedDeposit);
      setMsg({
        type: 'success',
        text: 'Setoran berhasil diajukan! QRIS sebelumnya telah dinonaktifkan (1x pakai) dan QRIS baru (berlaku 1 jam) siap digunakan. Menunggu verifikasi admin koperasi.',
      });
      setBuktiUrl('');
      if (proofInputRef.current) proofInputRef.current.value = '';
      setCatatan('');
      setJumlahHari('');
      // Tutup panel QRIS lama & hanguskan QRIS yang barusan dipakai
      setIsQrisPanelOpen(false);
      rotateQrisSessionRef();
    } catch {
      setMsg({
        type: 'error',
        text: 'Terjadi kendala saat mengirim setoran. Silakan coba beberapa saat lagi.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Download QRIS as JPG (termasuk jumlah nominal & expired dari jam s/d sampai jam)
  const handleDownloadQrisJpg = async () => {
    if (isDynamicQrisActive && dynamicQrData && nominalFinal > 0) {
      try {
        const dynamicJpgUrl = await generateDynamicQrisPosterJpg({
          dynamicPayload: dynamicQrData.dynamicPayload,
          merchantName: dynamicQrData.merchantName || qrisDinamisCfg?.merchantName || state.profile?.nama || 'KOPERASI HWS',
          merchantCity: dynamicQrData.merchantCity || qrisDinamisCfg?.merchantCity,
          nmid: dynamicQrData.nmid || qrisDinamisCfg?.nmid,
          nominal: dynamicQrData.nominal,
          headerTitle: qrisDinamisCfg?.customHeaderTitle || 'QRIS DINAMIS RESMI KOPERASI HWS',
          validFromMs: qrisCreatedAtMs,
          validUntilMs: qrisExpiresAtMs,
          qrisRefId: qrisSessionRef,
        });
        const link = document.createElement('a');
        link.href = dynamicJpgUrl;
        link.download = `QRIS_Dinamis_Koperasi_HWS_${dynamicQrData.nominal}_${Date.now()}.jpg`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        return;
      } catch {
        // Fallback below if canvas fails
      }
    }

    const qrisSrc = state.profile?.qrisImageUrl;

    // Jika gambar QRIS resmi tersimpan dalam data profil koperasi, cetak poster JPG lengkap nominal & jam expired
    if (qrisSrc) {
      try {
        const staticPosterUrl = await generateStaticQrisPosterJpg({
          imageUrl: qrisSrc,
          merchantName: state.profile?.nama || 'KOPERASI HWS',
          nominal: nominalFinal,
          headerTitle: 'QRIS RESMI KOPERASI HWS',
          validFromMs: qrisCreatedAtMs,
          validUntilMs: qrisExpiresAtMs,
          qrisRefId: qrisSessionRef,
        });
        const link = document.createElement('a');
        link.href = staticPosterUrl;
        link.download = `QRIS_Koperasi_HWS_${nominalFinal}_${Date.now()}.jpg`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        return;
      } catch {
        // Jika CORS menghalangi canvas, lanjutkan unduh file aslinya di bawah
      }

      // Jika berupa data URL base64 atau direct image link, unduh langsung berkas aslinya
      if (qrisSrc.startsWith('data:image') || qrisSrc.startsWith('blob:')) {
        const link = document.createElement('a');
        link.href = qrisSrc;
        link.download = `QRIS_Resmi_Koperasi_HWS_${Date.now()}.jpg`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        return;
      }

      // Jika berupa image URL / path, gambar ke canvas untuk konversi ke JPG murni
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || 800;
        canvas.height = img.naturalHeight || 800;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.98);
          const link = document.createElement('a');
          link.href = dataUrl;
          link.download = `QRIS_Resmi_Koperasi_HWS_${Date.now()}.jpg`;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
        }
      };
      img.onerror = () => {
        const link = document.createElement('a');
        link.href = qrisSrc;
        link.download = `QRIS_Resmi_Koperasi_HWS_${Date.now()}.jpg`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      };
      img.src = qrisSrc;
      return;
    }

    // Fallback jika belum di-upload oleh pengurus
    const canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 1000;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 800, 1000);

    const grad = ctx.createLinearGradient(0, 0, 800, 180);
    grad.addColorStop(0, '#0f172a');
    grad.addColorStop(1, '#1e293b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 800, 180);

    ctx.fillStyle = '#f59e0b';
    ctx.font = 'bold 32px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('KOPERASI HWS SYARIAH', 400, 70);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText('QRIS STANDAR PEMBAYARAN NASIONAL', 400, 115);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '16px sans-serif';
    ctx.fillText('NMID: ID1020038849201 • KCP CENGKARENG & SEKITARNYA', 400, 150);

    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 4;
    ctx.strokeRect(100, 220, 600, 600);

    ctx.fillStyle = '#0f172a';
    const drawFinder = (x: number, y: number) => {
      ctx.fillRect(x, y, 100, 100);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x + 16, y + 16, 68, 68);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(x + 32, y + 32, 36, 36);
    };
    drawFinder(140, 260);
    drawFinder(560, 260);
    drawFinder(140, 680);

    for (let r = 0; r < 14; r++) {
      for (let c = 0; c < 14; c++) {
        if ((r < 4 && c < 4) || (r < 4 && c > 9) || (r > 9 && c < 4)) continue;
        if ((r * 7 + c * 13) % 3 === 0 || (r + c) % 2 === 0) {
          ctx.fillRect(260 + c * 20, 380 + r * 20, 16, 16);
        }
      }
    }

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(400, 520, 50, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 5;
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText('HWS', 400, 526);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText(`Nominal: ${formatRupiah(nominalFinal)}`, 400, 870);

    ctx.fillStyle = '#64748b';
    ctx.font = '16px sans-serif';
    ctx.fillText('BCA, Mandiri, BRI, BNI, BSI, DANA, OVO, GoPay, ShopeePay', 400, 915);
    ctx.fillText('Dicetak Resmi oleh Aplikasi Koperasi HWS', 400, 945);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.95);
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `QRIS_Koperasi_HWS_${Date.now()}.jpg`;
    link.click();
  };

  // Download Bukti Setor as JPG (Req A.7)
  const handleDownloadBuktiSetorJpg = (deposit: SetoranVerifikasi) => {
    const canvas = document.createElement('canvas');
    canvas.width = 900;
    canvas.height = 1100;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 900, 1100);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(40, 40, 820, 1020);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.strokeRect(40, 40, 820, 1020);

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(40, 40, 820, 160);

    ctx.fillStyle = '#f59e0b';
    ctx.font = 'bold 34px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('KOPERASI HWS SYARIAH', 450, 100);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText('SLIP TANDA TERIMA BUKTI SETORAN ANGGOTA', 450, 140);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '14px sans-serif';
    ctx.fillText('Sistem Administrasi Digital & Buku Tabungan Realtime', 450, 170);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText('INFORMASI TRANSAKSI', 80, 240);

    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(80, 255);
    ctx.lineTo(820, 255);
    ctx.stroke();

    const drawRow = (label: string, value: string, y: number, isHighlight = false) => {
      ctx.fillStyle = '#64748b';
      ctx.font = '16px sans-serif';
      ctx.fillText(label, 80, y);

      ctx.fillStyle = isHighlight ? '#059669' : '#0f172a';
      ctx.font = isHighlight ? 'bold 22px monospace' : 'bold 16px sans-serif';
      ctx.fillText(value, 360, y);
    };

    const waktuStr = deposit.createdAt ? formatWibDateTime(deposit.createdAt) : formatWibDateTime(new Date());
    let cursorY = 285;
    drawRow('No. Referensi / Transaksi:', deposit.nomorReferensi || deposit.id, cursorY);
    cursorY += 37;
    drawRow('Waktu Pengajuan (WIB):', waktuStr, cursorY);
    cursorY += 37;
    drawRow('Nama Lengkap Anggota:', deposit.memberNama, cursorY);
    cursorY += 37;
    drawRow('No. Rekening Anggota:', deposit.memberRekening, cursorY);
    cursorY += 37;
    drawRow(
      'Jenis Setoran:',
      deposit.jenis === 'kewajiban'
        ? deposit.tanpaZakatQurban
          ? 'Kewajiban Anggota Tetap (Terpisah Z&Q)'
          : 'Kewajiban Simpanan Wajib Anggota'
        : deposit.jenis === 'zakat'
        ? 'Tabungan Zakat Fitrah (Terpisah)'
        : deposit.jenis === 'qurban'
        ? 'Tabungan Qurban (Terpisah)'
        : deposit.jenis === 'sedekah'
        ? 'Setoran Sedekah / Berbagi'
        : 'Tabungan Umum Bebas',
      cursorY
    );
    cursorY += 37;
    if (deposit.jenis === 'kewajiban' && !deposit.tanpaZakatQurban) {
      drawRow('Jumlah Hari Kewajiban:', `${deposit.jumlahHari || Math.max(1, Math.round(deposit.nominal / 2000))} Hari`, cursorY);
      cursorY += 37;
    }
    const isApproved = deposit.status === 'disetujui';
    const isRejected = deposit.status === 'ditolak';
    const statusLabel = isApproved
      ? 'TERVERIFIKASI SETORAN'
      : isRejected
      ? 'SETORAN DITOLAK'
      : 'PENDING VERIFIKASI SETORAN';

    const metodeSlipLabel =
      deposit.metode === 'tabungan_umum'
        ? 'Tabungan Umum (TFTU)'
        : `${deposit.rekeningTujuan || 'QRIS Resmi Koperasi HWS'} (${(deposit.metode || 'QRIS').toUpperCase()})`;
    drawRow('Metode Pembayaran:', metodeSlipLabel, cursorY);
    cursorY += 37;
    drawRow('Status Verifikasi:', statusLabel, cursorY, true);
    cursorY += 32;
    if (isApproved || isRejected) {
      drawRow('Diverifikasi Oleh:', deposit.verifiedBy || 'Admin Koperasi', cursorY);
      cursorY += 28;
      drawRow('Waktu Verifikasi (WIB):', deposit.verifiedAt ? formatWibDateTime(deposit.verifiedAt) : '-', cursorY);
    }

    ctx.fillStyle = isApproved ? '#ecfdf5' : isRejected ? '#fef2f2' : '#fffbeb';
    ctx.fillRect(80, 620, 740, 90);
    ctx.strokeStyle = isApproved ? '#10b981' : isRejected ? '#ef4444' : '#f59e0b';
    ctx.lineWidth = 2;
    ctx.strokeRect(80, 620, 740, 90);

    ctx.fillStyle = isApproved ? '#065f46' : isRejected ? '#991b1b' : '#92400e';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText('TOTAL NOMINAL SETORAN:', 110, 675);

    ctx.fillStyle = isApproved ? '#047857' : isRejected ? '#dc2626' : '#d97706';
    ctx.font = 'bold 32px monospace';
    ctx.fillText(formatRupiah(deposit.nominal), 420, 678);

    ctx.fillStyle = '#64748b';
    ctx.font = '14px sans-serif';
    ctx.fillText(`Catatan: ${deposit.catatanAnggota || '-'}`, 80, 750);

    const stampBorderColor = isApproved ? '#059669' : isRejected ? '#dc2626' : '#d97706';
    ctx.strokeStyle = stampBorderColor;
    ctx.lineWidth = 3;
    ctx.strokeRect(520, 800, 300, 105);
    ctx.fillStyle = stampBorderColor;
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('KOPERASI HWS SYARIAH', 670, 835);
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(statusLabel, 670, 860);
    ctx.font = '11px sans-serif';
    ctx.fillText(isApproved ? 'TERVERIFIKASI SISTEM RESMI' : isRejected ? 'TRANSAKSI TIDAK SAH' : 'MENUNGGU VERIFIKASI ADMIN', 670, 882);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '13px sans-serif';
    ctx.fillText('Bukti setoran ini sah dan diterbitkan secara digital dalam format JPG oleh Koperasi HWS Syariah.', 450, 950);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.95);
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `Bukti_Setoran_${deposit.memberRekening}_${statusLabel.replace(/\s+/g, '_')}_${deposit.nomorReferensi || deposit.id}.jpg`;
    link.click();
  };

  // Submit Penarikan
  const handleTarikSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentMember) return;
    setTarikError('');

    if (currentMember.status === 'dibekukan') {
      setTarikError('Akun Anda sedang dibekukan oleh pengurus koperasi. Penarikan saldo tidak diizinkan.');
      return;
    }

    const amount = Number(nominalTarik);
    if (!amount || amount <= 0) {
      setTarikError('Masukkan nominal penarikan yang valid.');
      return;
    }

    if (tipeTarik === 'umum') {
      if (amount > currentMember.saldoUmum) {
        setTarikError(`Saldo Tabungan Umum tidak mencukupi (Tersedia: ${formatRupiah(currentMember.saldoUmum)})`);
        return;
      }
    } else {
      if (currentMember.isPokokLocked) {
        setTarikError('Simpanan Wajib masih terkunci oleh sistem/admin.');
        return;
      }
      if (amount > currentMember.saldoPokok) {
        setTarikError(`Saldo Simpanan Wajib tidak mencukupi (Tersedia: ${formatRupiah(currentMember.saldoPokok)})`);
        return;
      }
    }

    const now = new Date();
    const tgl = getWibDateStr(now);
    const jam = getWibTimeStr(now, false);
    const refTarikId = `TRK-${Date.now().toString().slice(-6)}`;

    // Keterangan penarikan tabungan umum per req 42: "Tarikan Tunai [nama anggota]"
    const ket = tipeTarik === 'umum' ? `Tarikan Tunai ${currentMember.nama}` : `Tarikan Simpanan Wajib ${currentMember.nama}`;

    const newPokok = tipeTarik === 'pokok' ? Math.max(0, currentMember.saldoPokok - amount) : currentMember.saldoPokok;
    const newUmum = tipeTarik === 'umum' ? Math.max(0, currentMember.saldoUmum - amount) : currentMember.saldoUmum;

    // New member transaction
    const newTx: MemberTransaction = {
      id: `tx-tarik-${Date.now()}`,
      memberId: currentMember.id,
      tanggal: tgl,
      jam,
      keterangan: ket,
      cbg: `KCP ${currentMember.wilayah.toUpperCase()}`,
      tipe: 'keluar',
      nominal: amount,
      saldoSetelah: newPokok + newUmum + currentMember.saldoZakatFitrah + currentMember.saldoQurban,
      kategori: tipeTarik === 'umum' ? 'umum' : 'pokok',
      referensiId: refTarikId,
    };

    // Entry in Buku Kas Anggota (Keluar)
    const newKas: KasEntry = {
      id: `kas-tarik-${Date.now()}`,
      bukuKas: 'anggota',
      tanggal: tgl,
      jam,
      kategori: tipeTarik === 'umum' ? 'Penarikan Tabungan Umum' : 'Penarikan Simpanan Wajib',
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
        if (m.id === currentMember.id) {
          const mUmum = tipeTarik === 'umum' ? Math.max(0, m.saldoUmum - amount) : m.saldoUmum;
          const mPokok = tipeTarik === 'pokok' ? Math.max(0, m.saldoPokok - amount) : m.saldoPokok;
          return {
            ...m,
            saldoUmum: mUmum,
            saldoPokok: mPokok,
            totalSimpanan: mPokok + mUmum + (Number(m.saldoZakatFitrah) || 0) + (Number(m.saldoQurban) || 0),
            jumlahHariPokok: Math.floor(mPokok / (prev.profile?.pembagianPokokHarian || 1000)),
          };
        }
        return m;
      });

      return {
        ...prev,
        members: updatedMembers,
        memberTransactions: [newTx, ...prev.memberTransactions],
        kasList: [newKas, ...prev.kasList],
      };
    });

    setIsTarikModalOpen(false);
    setNominalTarik('');
    setTarikError('');
    setMsg({
      type: 'success',
      text: `✓ Penarikan ${formatRupiah(amount)} berhasil diproses ke ${bankTujuanTarik}!`,
    });
  };

  // ADMIN: Approve Deposit (Online Realtime Server Sync - ANTI-DUPLIKASI Req 4 & 10)
  const handleApproveDeposit = async (dep: SetoranVerifikasi) => {
    if (!currentAdmin) return;
    if (approvingId) return; // Mencegah double click secara bersamaan

    if (dep.status === 'disetujui') {
      setActionBanner({ type: 'success', text: `Setoran a/n ${dep.memberNama} sudah disetujui sebelumnya.` });
      return;
    }

    setApprovingId(dep.id);
    const now = new Date();
    const tgl = getWibDateStr(now);
    const jam = getWibTimeStr(now);

    let verifySuccess = false;

    // 1. Panggil API server terlebih dahulu secara atomik
    try {
      const res = await fetch('/api/setoran/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          depositId: dep.id,
          isApproved: true,
          adminName: currentAdmin.nama,
        }),
      });

      if (res.ok) {
        verifySuccess = true;
        const verifyData = await res.json().catch(() => null);
        const applyVerifyPayload = (payload: any) => {
          if (payload?.patch) {
            applyServerVerifyPatch(payload.patch);
            return true;
          }
          if (payload?.state) {
            applyAuthoritativeServerState(payload.state, true);
            return true;
          }
          return false;
        };

        if (verifyData?.alreadyProcessed) {
          if (!applyVerifyPayload(verifyData)) {
            await fetchStateFromServer(true);
          }
          dismissBrowserNotification(`hws-setoran-${dep.id}`);
          window.dispatchEvent(new CustomEvent('hws:setoran_processed', { detail: { depositId: dep.id } }));
          setActionBanner({
            type: 'success',
            text: verifyData?.duplicateSuppressed
              ? `Setoran ganda a/n ${dep.memberNama} tidak dimasukkan lagi karena setoran sah sudah disetujui sebelumnya.`
              : `Setoran a/n ${dep.memberNama} sudah diproses (${verifyData.status || 'selesai'}) sebelumnya oleh Admin ${verifyData.verifiedBy || 'lain'}.`,
          });
          setApprovingId(null);
          return;
        }

        if (!applyVerifyPayload(verifyData)) {
          await fetchStateFromServer(true);
        }

        dismissBrowserNotification(`hws-setoran-${dep.id}`);
        window.dispatchEvent(new CustomEvent('hws:setoran_processed', { detail: { depositId: dep.id } }));

        // Kirim FCM & Realtime Push Notifikasi ke Anggota (Hanya ke member pemilik setoran)
        sendRealtimeNotification({
          recipientId: dep.memberId,
          recipientNama: dep.memberNama,
          title: '✅ Verifikasi Setoran Disetujui',
          body: `Setoran ${
            dep.jenis === 'kewajiban'
              ? 'Kewajiban Simpanan Wajib'
              : dep.jenis === 'sedekah'
              ? 'Sedekah / Berbagi'
              : 'Tabungan Umum'
          } sebesar ${formatRupiah(dep.nominal)} telah disetujui & diverifikasi oleh Admin ${currentAdmin.nama}.`,
          type: 'setoran_verified',
          data: { depositId: dep.id, nominal: dep.nominal },
        }).catch(() => {});

        setActionBanner({
          type: 'success',
          text: `✓ Setoran a/n ${dep.memberNama} (${formatRupiah(dep.nominal)}) berhasil diverifikasi oleh ${currentAdmin.nama} pada ${getWibTimeStr(now)} WIB.`,
        });
        setApprovingId(null);
        return;
      }
    } catch (e) {
      console.warn('Backend verify call offline fallback:', e);
    } finally {
      setApprovingId(null);
    }

    // 2. Hanya jika server offline, lakukan pembaruan lokal satu kali (mencegah double)
    if (!verifySuccess) {
      await updateState((prev) => {
        // Cek jika sudah disetujui atau mutasi untuk setoran ini sudah ada (mencegah double mutasi)
        const existingDep = prev.setoranList.find((s) => s.id === dep.id);
        if (existingDep && existingDep.status === 'disetujui') return prev;
        const alreadyHasTx = (prev.memberTransactions || []).some(
          (t) => t.referensiId === dep.id || t.id === `tx-dep-${dep.id}` || t.id === `tx-sdk-${dep.id}`
        );
        if (alreadyHasTx) return prev;

        // Guard Double >= 2026-11-24: Jika ada setoran kembar yang sudah disetujui, tolak/hapus duplikat ini tanpa menambah saldo
        const delMemSet = new Set(prev.deletedMemberIds || []);
        const depSig = getDepositDoubleSignature(dep, prev.members || [], delMemSet);
        if (depSig) {
          const alreadyApprovedSibling = (prev.setoranList || []).find(
            (s) =>
              s &&
              s.id !== dep.id &&
              (s.status === 'disetujui' || (s as any).status === 'approved') &&
              getDepositDoubleSignature(s, prev.members || [], delMemSet) === depSig
          );
          if (alreadyApprovedSibling) {
            return {
              ...prev,
              setoranList: prev.setoranList.filter((s) => s.id !== dep.id),
              sedekahList: (prev.sedekahList || []).filter((sdk) => sdk.id !== dep.id),
              deletedSetoranIds: Array.from(new Set([...(prev.deletedSetoranIds || []), dep.id])),
            };
          }
        }

        const targetMember = prev.members.find((m) => {
          if (dep.memberId && m.id === dep.memberId) return true;
          if (dep.memberRekening && m.nomorRekening && String(m.nomorRekening).trim().toLowerCase() === String(dep.memberRekening).trim().toLowerCase()) return true;
          if (dep.memberNama && m.nama && String(m.nama).trim().toLowerCase() === String(dep.memberNama).trim().toLowerCase()) return true;
          if (dep.memberNomorAnggota && m.nomorAnggota && String(m.nomorAnggota).trim().toLowerCase() === String(dep.memberNomorAnggota).trim().toLowerCase()) return true;
          return false;
        });
        if (!targetMember) return prev;

        const newTxs: MemberTransaction[] = [];
        const newKasList: KasEntry[] = [];
        const existingKasSet = new Set((prev.kasList || []).map((k) => k.id));

        let updatedSaldoPokok = Number(targetMember.saldoPokok) || 0;
        let updatedSaldoZakat = Number(targetMember.saldoZakatFitrah) || 0;
        let updatedSaldoQurban = Number(targetMember.saldoQurban) || 0;
        let updatedSaldoUmum = Number(targetMember.saldoUmum) || 0;

        if (dep.jenis === 'kewajiban' && dep.tanpaZakatQurban) {
          const isTetap = isMemberAnggotaTetapAktif(targetMember);
          const nomorLabel = targetMember.nomorRekening || targetMember.nomorAnggota || '-';
          const nomVal = Number(dep.nominal) || 0;

          updatedSaldoPokok += nomVal;

          newTxs.push({
            id: `tx-dep-${dep.id}`,
            memberId: targetMember.id,
            tanggal: tgl,
            jam,
            keterangan: `SETORAN KEWAJIBAN ANGGOTA TETAP (TERPISAH ZAKAT & QURBAN)`,
            cbg: '53732',
            tipe: 'masuk',
            nominal: nomVal,
            saldoSetelah: updatedSaldoPokok + updatedSaldoUmum,
            kategori: 'pokok',
            referensiId: dep.id,
            splitOverride: { pokok: nomVal, zakat: 0, qurban: 0 },
          });

          const hasKasForDep = (prev.kasList || []).some((k) => k.referensiId === dep.id);
          const idP = `kas-ang-pokok-${dep.id}`;
          if (!hasKasForDep && !existingKasSet.has(idP)) {
            newKasList.push({
              id: idP,
              bukuKas: isTetap ? 'anggota_tetap' : 'anggota',
              tanggal: tgl,
              kategori: isTetap ? 'Setoran Kewajiban Anggota Tetap' : 'Simpanan Wajib',
              keterangan: isTetap
                ? `Setoran Kewajiban Anggota Tetap ${targetMember.nama} - ${nomorLabel} (Terpisah Zakat & Qurban)`
                : `Setoran Simpanan Wajib ${targetMember.nama} (Terpisah Zakat & Qurban)`,
              namaPenerima: targetMember.nama,
              memberId: targetMember.id,
              referensiId: dep.id,
              tipe: 'masuk',
              nominal: nomVal,
              saldoKasSetelah: 0,
              inputBy: currentAdmin.nama,
              status: 'approved',
              createdAt: now.toISOString(),
            });
          }
        } else if (dep.jenis === 'zakat' || dep.jenis === 'qurban') {
          const isZakat = dep.jenis === 'zakat';
          const nomVal = Number(dep.nominal) || 0;
          if (isZakat) updatedSaldoZakat += nomVal;
          else updatedSaldoQurban += nomVal;

          newTxs.push({
            id: `tx-dep-${dep.id}`,
            memberId: targetMember.id,
            tanggal: tgl,
            jam,
            keterangan: isZakat
              ? `SETORAN TABUNGAN ZAKAT FITRAH (TERPISAH) ${targetMember.nama}`
              : `SETORAN TABUNGAN QURBAN (TERPISAH) ${targetMember.nama}`,
            cbg: isZakat ? '53736' : '53738',
            tipe: 'masuk',
            nominal: nomVal,
            saldoSetelah: updatedSaldoPokok + updatedSaldoUmum,
            kategori: isZakat ? 'zakat' : 'qurban',
            referensiId: dep.id,
          });

          const hasKasForDep = (prev.kasList || []).some((k) => k.referensiId === dep.id);
          const idZq = isZakat ? `kas-ang-zakat-${dep.id}` : `kas-ang-qurban-${dep.id}`;
          if (!hasKasForDep && !existingKasSet.has(idZq)) {
            newKasList.push({
              id: idZq,
              bukuKas: 'anggota',
              tanggal: tgl,
              kategori: isZakat ? 'Tabungan Zakat' : 'Tabungan Qurban',
              keterangan: isZakat
                ? `Setoran Tabungan Zakat Fitrah ${targetMember.nama} (Terpisah)`
                : `Setoran Tabungan Qurban ${targetMember.nama} (Terpisah)`,
              namaPenerima: targetMember.nama,
              memberId: targetMember.id,
              referensiId: dep.id,
              tipe: 'masuk',
              nominal: nomVal,
              saldoKasSetelah: 0,
              inputBy: currentAdmin.nama,
              status: 'approved',
              createdAt: now.toISOString(),
            });
          }
        } else if (dep.jenis === 'kewajiban') {
          const jlhHari = dep.jumlahHari || 1;
          const pokokNominal = jlhHari * (prev.profile.pembagianPokokHarian || 1000);
          const zakatNominal = jlhHari * (prev.profile.pembagianZakatHarian || 500);
          const qurbanNominal = jlhHari * (prev.profile.pembagianQurbanHarian || 500);

          updatedSaldoPokok += pokokNominal;
          updatedSaldoZakat += zakatNominal;
          updatedSaldoQurban += qurbanNominal;

          newTxs.push({
            id: `tx-dep-${dep.id}`,
            memberId: targetMember.id,
            tanggal: tgl,
            jam,
            keterangan: `SETORAN KEWAJIBAN ${jlhHari} HARI (WAJIB, ZAKAT, QURBAN)`,
            cbg: '53732',
            tipe: 'masuk',
            nominal: dep.nominal,
            saldoSetelah: updatedSaldoPokok + updatedSaldoUmum,
            kategori: 'pokok',
            referensiId: dep.id,
          });

          const hasKasForDep = (prev.kasList || []).some((k) => k.referensiId === dep.id);
          if (!hasKasForDep) {
            const idP = `kas-ang-pokok-${dep.id}`;
            const idZ = `kas-ang-zakat-${dep.id}`;
            const idQ = `kas-ang-qurban-${dep.id}`;
            // 1. Catat Simpanan Wajib di Buku Kas Anggota Tetap (bila anggota tetap) atau Buku Kas Anggota (reguler)
            const isTetap = isMemberAnggotaTetapAktif(targetMember);
            const nomorLabel = targetMember.nomorRekening || targetMember.nomorAnggota || '-';
            if (!existingKasSet.has(idP)) {
              newKasList.push({
                id: idP,
                bukuKas: isTetap ? 'anggota_tetap' : 'anggota',
                tanggal: tgl,
                kategori: isTetap ? 'Setoran Kewajiban Anggota Tetap' : 'Simpanan Wajib',
                keterangan: isTetap
                  ? `Setoran Kewajiban Anggota Tetap ${targetMember.nama} - ${nomorLabel} (${jlhHari} Hari)`
                  : `Setoran Simpanan Wajib ${targetMember.nama} (${jlhHari} Hari)`,
                namaPenerima: targetMember.nama,
                memberId: targetMember.id,
                referensiId: dep.id,
                tipe: 'masuk',
                nominal: pokokNominal,
                saldoKasSetelah: 0,
                inputBy: currentAdmin.nama,
                status: 'approved',
                createdAt: now.toISOString(),
              });
            }

            // 2. Catat Tabungan Zakat di Buku Kas Anggota
            if (!existingKasSet.has(idZ)) {
              newKasList.push({
                id: idZ,
                bukuKas: 'anggota',
                tanggal: tgl,
                kategori: 'Tabungan Zakat',
                keterangan: `Setoran Tabungan Zakat ${targetMember.nama} (${jlhHari} Hari)`,
                namaPenerima: targetMember.nama,
                referensiId: dep.id,
                tipe: 'masuk',
                nominal: zakatNominal,
                saldoKasSetelah: 0,
                inputBy: currentAdmin.nama,
                status: 'approved',
                createdAt: now.toISOString(),
              });
            }

            // 3. Catat Tabungan Qurban di Buku Kas Anggota
            if (!existingKasSet.has(idQ)) {
              newKasList.push({
                id: idQ,
                bukuKas: 'anggota',
                tanggal: tgl,
                kategori: 'Tabungan Qurban',
                keterangan: `Setoran Tabungan Qurban ${targetMember.nama} (${jlhHari} Hari)`,
                namaPenerima: targetMember.nama,
                referensiId: dep.id,
                tipe: 'masuk',
                nominal: qurbanNominal,
                saldoKasSetelah: 0,
                inputBy: currentAdmin.nama,
                status: 'approved',
                createdAt: now.toISOString(),
              });
            }
          }
        } else if (dep.jenis === 'sedekah') {
          const linkedSdk = (prev.sedekahList || []).find((sdk) => sdk.id === dep.id);
          const pb = prev.pengaturanBerbagi;
          const rawUmum = pb?.namaUmum || 'Sedekah Umum';
          const safeUmum = rawUmum === 'Sedekah' ? 'Sedekah Umum' : rawUmum;
          const ketLower = String(dep.catatanAnggota || linkedSdk?.keterangan || '').toLowerCase();
          const jenisLabel =
            (linkedSdk?.namaBerbagiKustom && linkedSdk.namaBerbagiKustom !== 'Sedekah'
              ? linkedSdk.namaBerbagiKustom
              : undefined) ||
            (linkedSdk?.jenis === 'sedekah_jumat' || ketLower.includes('jumat')
              ? pb?.namaJumat || 'Sedekah Jumat'
              : linkedSdk?.jenis === 'sedekah_subuh' || ketLower.includes('subuh')
              ? pb?.namaSubuh || 'Sedekah Subuh'
              : safeUmum);
          const memberNama = targetMember?.nama || dep.memberNama || 'Anggota Koperasi';
          const isTftu = dep.metode === 'tabungan_umum' || linkedSdk?.sumberDana === 'tabungan_umum';
          const kasKopId = linkedSdk?.kasKoperasiId || `kas-sedekah-${dep.id}`;
          const kasAngId = `kas-ang-tftu-${dep.id}`;
          const txId = `tx-sdk-${dep.id}`;

          if (isTftu && targetMember) {
            updatedSaldoUmum = Math.max(0, updatedSaldoUmum - dep.nominal);
            if (!existingKasSet.has(kasAngId)) {
              newKasList.push({
                id: kasAngId,
                bukuKas: 'anggota',
                tanggal: tgl,
                jam,
                kategori: 'Tabungan Bebas',
                keterangan: `TFTU Sedekah ${jenisLabel} dari ${memberNama}`,
                namaPenerima: memberNama,
                memberId: targetMember.id,
                referensiId: dep.id,
                tipe: 'keluar',
                nominal: dep.nominal,
                saldoKasSetelah: 0,
                inputBy: currentAdmin.nama,
                status: 'approved',
                createdAt: now.toISOString(),
              });
            }
            newTxs.push({
              id: txId,
              memberId: targetMember.id,
              tanggal: tgl,
              jam,
              keterangan: `TFTU Sedekah ${jenisLabel} dari ${memberNama}`,
              cbg: '53532',
              tipe: 'keluar',
              nominal: dep.nominal,
              saldoSetelah: updatedSaldoPokok + updatedSaldoUmum,
              kategori: 'umum',
              referensiId: dep.id,
            });
          } else if (targetMember) {
            newTxs.push({
              id: txId,
              memberId: targetMember.id,
              tanggal: tgl,
              jam,
              keterangan: `Sedekah ${jenisLabel} dari ${memberNama} (QRIS)`,
              cbg: '53532',
              tipe: 'masuk',
              nominal: dep.nominal,
              saldoSetelah: updatedSaldoPokok + updatedSaldoUmum,
              kategori: 'sedekah',
              referensiId: dep.id,
            });
          }

          if (!existingKasSet.has(kasKopId)) {
            newKasList.push({
              id: kasKopId,
              bukuKas: 'koperasi',
              tanggal: tgl,
              jam,
              kategori: jenisLabel,
              keterangan: isTftu ? `TFTU Sedekah dari ${memberNama}` : `Sedekah dari ${memberNama}`,
              namaPenerima: memberNama,
              memberId: targetMember?.id || dep.memberId,
              referensiId: dep.id,
              tipe: 'masuk',
              nominal: dep.nominal,
              saldoKasSetelah: 0,
              inputBy: currentAdmin.nama,
              status: 'approved',
              createdAt: now.toISOString(),
            });
          }
        } else if (targetMember) {
          updatedSaldoUmum += dep.nominal;

          newTxs.push({
            id: `tx-dep-${dep.id}`,
            memberId: targetMember.id,
            tanggal: tgl,
            jam,
            keterangan: `Setoran Tunai ${targetMember.nama}`,
            cbg: '53745',
            tipe: 'masuk',
            nominal: dep.nominal,
            saldoSetelah: updatedSaldoPokok + updatedSaldoUmum,
            kategori: 'umum',
            referensiId: dep.id,
          });

          const idU = `kas-ang-umum-${dep.id}`;
          const hasKasForDep = (prev.kasList || []).some((k) => k.referensiId === dep.id);
          if (!hasKasForDep && !existingKasSet.has(idU)) {
            newKasList.push({
              id: idU,
              bukuKas: 'anggota',
              tanggal: tgl,
              kategori: 'Tabungan Bebas',
              keterangan: `Setoran Tunai ${targetMember.nama}`,
              namaPenerima: targetMember.nama,
              referensiId: dep.id,
              tipe: 'masuk',
              nominal: dep.nominal,
              saldoKasSetelah: 0,
              inputBy: currentAdmin.nama,
              status: 'approved',
              createdAt: now.toISOString(),
            });
          }
        }

        const updatedMembers = targetMember
          ? prev.members.map((m) =>
              m.id === targetMember.id
                ? {
                    ...m,
                    saldoPokok: updatedSaldoPokok,
                    saldoZakatFitrah: updatedSaldoZakat,
                    saldoQurban: updatedSaldoQurban,
                    saldoUmum: updatedSaldoUmum,
                    totalSimpanan: updatedSaldoPokok + updatedSaldoUmum + updatedSaldoZakat + updatedSaldoQurban,
                    jumlahHariPokok: Math.floor(updatedSaldoPokok / (prev.profile?.pembagianPokokHarian || 1000)),
                  }
                : m
            )
          : prev.members;

        const updatedSetoran = prev.setoranList.map((s) =>
          s.id === dep.id
            ? {
                ...s,
                status: 'disetujui' as const,
                verifiedBy: currentAdmin.nama,
                verifiedAt: now.toISOString(),
              }
            : s
        );

        const updatedSedekahList =
          dep.jenis === 'sedekah'
            ? (prev.sedekahList || []).map((sdk) =>
                sdk.id === dep.id ||
                (sdk.donaturMemberId === dep.memberId && sdk.nominal === dep.nominal && sdk.status === 'pending')
                  ? {
                      ...sdk,
                      status: 'approved' as const,
                      kasKoperasiId: sdk.kasKoperasiId || `kas-sedekah-${dep.id}`,
                      ...(dep.metode === 'tabungan_umum' ? { kasAnggotaId: `kas-ang-tftu-${dep.id}` } : {}),
                      verifiedBy: currentAdmin.nama,
                      verifiedAt: now.toISOString(),
                    }
                  : sdk
              )
            : prev.sedekahList;

        const audit = createAuditLog(
          currentAdmin,
          'Verifikasi Setoran Berhasil (Online)',
          `Menyetujui setoran ${dep.jenis} sebesar ${formatRupiah(dep.nominal)} dari ${dep.memberNama}`,
          dep.id
        );

        return {
          ...prev,
          members: updatedMembers,
          setoranList: updatedSetoran,
          sedekahList: updatedSedekahList,
          memberTransactions: [...prev.memberTransactions, ...newTxs],
          kasList: [...newKasList, ...prev.kasList],
          auditLogs: [audit, ...prev.auditLogs],
        };
      });

      // Kirim FCM & Realtime Push Notifikasi ke Anggota (Fallback Mode)
      sendRealtimeNotification({
        recipientId: dep.memberId,
        recipientNama: dep.memberNama,
        title: '✅ Verifikasi Setoran Disetujui',
        body: `Setoran ${
          dep.jenis === 'kewajiban'
            ? dep.tanpaZakatQurban
              ? 'Kewajiban Anggota Tetap (Terpisah Zakat & Qurban)'
              : 'Kewajiban Simpanan Wajib'
            : dep.jenis === 'zakat'
            ? 'Tabungan Zakat Fitrah (Terpisah)'
            : dep.jenis === 'qurban'
            ? 'Tabungan Qurban (Terpisah)'
            : dep.jenis === 'sedekah'
            ? 'Sedekah / Berbagi'
            : 'Tabungan Umum'
        } sebesar ${formatRupiah(dep.nominal)} telah disetujui & diverifikasi oleh Admin.`,
        type: 'setoran_verified',
        data: { depositId: dep.id, nominal: dep.nominal },
      }).catch(() => {});

      setActionBanner({
        type: 'success',
        text: `✓ Setoran a/n ${dep.memberNama} (${formatRupiah(dep.nominal)}) berhasil diverifikasi oleh ${currentAdmin.nama} pada ${getWibTimeStr(now)} WIB.`,
      });
    }
  };

  // ADMIN: Reject Deposit (Open modal -> Confirm)
  const handleRejectDeposit = (dep: SetoranVerifikasi) => {
    if (!currentAdmin) return;
    setRejectReasonInput('');
    setRejectingDeposit(dep);
  };

  const confirmRejectDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentAdmin || !rejectingDeposit) return;
    const dep = rejectingDeposit;
    const reason = rejectReasonInput.trim() || 'Bukti pembayaran QRIS tidak valid/dana belum masuk';
    setRejectingDeposit(null);
    setRejectReasonInput('');

    let serverUpdated = false;
    try {
      const res = await fetch('/api/setoran/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          depositId: dep.id,
          isApproved: false,
          adminName: currentAdmin.nama,
          alasan: reason,
        }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data?.patch) {
          applyServerVerifyPatch(data.patch);
          serverUpdated = true;
        } else if (data?.state) {
          applyAuthoritativeServerState(data.state, true);
          serverUpdated = true;
        }
        dismissBrowserNotification(`hws-setoran-${dep.id}`);
        window.dispatchEvent(new CustomEvent('hws:setoran_processed', { detail: { depositId: dep.id } }));
        if (data?.alreadyProcessed) {
          setActionBanner({
            type: 'success',
            text: `Setoran a/n ${dep.memberNama} sudah diproses (${data.status || 'selesai'}) sebelumnya oleh Admin ${data.verifiedBy || 'lain'}.`,
          });
          return;
        }
      }
    } catch {}

    if (!serverUpdated) {
      await updateState((prev) => {
        const nowIso = new Date().toISOString();
        const updatedSetoran = prev.setoranList.map((s) =>
          s.id === dep.id
            ? {
                ...s,
                status: 'ditolak' as const,
                alasanTolak: reason,
                catatanAdmin: reason,
                verifiedBy: currentAdmin.nama,
                verifiedAt: nowIso,
              }
            : s
        );

        const updatedSedekahList =
          dep.jenis === 'sedekah'
            ? (prev.sedekahList || []).map((sdk) =>
                sdk.id === dep.id
                  ? {
                      ...sdk,
                      status: 'rejected' as const,
                      rejectionReason: reason,
                      verifiedBy: currentAdmin.nama,
                      verifiedAt: nowIso,
                    }
                  : sdk
              )
            : prev.sedekahList;

        const audit = createAuditLog(
          currentAdmin,
          'Tolak Setoran',
          `Menolak setoran ${formatRupiah(dep.nominal)} dari ${dep.memberNama}. Alasan: ${reason}`,
          dep.id
        );

        return {
          ...prev,
          setoranList: updatedSetoran,
          sedekahList: updatedSedekahList,
          auditLogs: [audit, ...prev.auditLogs],
        };
      });
    }

    setActionBanner({
      type: 'error',
      text: `Setoran a/n ${dep.memberNama} (${formatRupiah(dep.nominal)}) ditolak oleh ${currentAdmin.nama} pada ${getWibTimeStr(new Date())} WIB.`,
    });

    // Kirim notifikasi realtime ke anggota
    sendRealtimeNotification({
      recipientId: dep.memberId,
      recipientNama: dep.memberNama,
      title: '⚠️ Pengajuan Setoran Belum Disetujui',
      body: `Pengajuan setoran ${formatRupiah(dep.nominal)} belum disetujui. Catatan pengurus: ${reason}`,
      type: 'info',
      data: { depositId: dep.id, nominal: dep.nominal },
    }).catch(() => {});
  };

  // ADMIN: Delete Deposit Submission (Khusus Super Admin)
  const handleDeleteDeposit = (dep: SetoranVerifikasi) => {
    if (!currentAdmin || currentAdmin.role !== 'super_admin') {
      setActionBanner({ type: 'error', text: 'Hanya Super Admin yang berhak menghapus riwayat verifikasi setoran.' });
      return;
    }
    setDeletingDeposit(dep);
  };

  const confirmDeleteDeposit = async () => {
    if (!currentAdmin || currentAdmin.role !== 'super_admin' || !deletingDeposit) return;
    const dep = deletingDeposit;
    setDeletingDeposit(null);

    try {
      await fetch('/api/setoran/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ depositId: dep.id, adminName: currentAdmin.nama }),
      });
    } catch {}

    await updateState((prev) => {
      const filtered = prev.setoranList.filter((s) => s.id !== dep.id);
      const audit = createAuditLog(
        currentAdmin,
        'Hapus Riwayat Setoran (Super Admin)',
        `Super Admin ${currentAdmin.nama} menghapus pengajuan setoran ${dep.nomorReferensi} (${dep.memberNama} - ${formatRupiah(dep.nominal)})`,
        dep.id
      );
      return {
        ...prev,
        setoranList: filtered,
        deletedSetoranIds: [...(prev.deletedSetoranIds || []), dep.id],
        auditLogs: [audit, ...prev.auditLogs],
      };
    });

    setActionBanner({
      type: 'success',
      text: `✓ Riwayat setoran ${dep.nomorReferensi} berhasil dihapus oleh ${currentAdmin.nama}.`,
    });
  };

  const isOwnDeposit = (s: SetoranVerifikasi) => {
    if (!currentMember) return true;
    return (
      s.memberId === currentMember.id ||
      (!!currentMember.nomorRekening && s.memberRekening === currentMember.nomorRekening) ||
      (!!currentMember.nomorAnggota && s.memberNomorAnggota === currentMember.nomorAnggota)
    );
  };

  // Export deposits table to CSV or printable PDF
  const handleExportDeposits = (format: 'pdf' | 'excel') => {
    const listToExport = deduplicatedSetoranList.filter((s) => {
      if (isMember && !isOwnDeposit(s)) return false;
      if (filterStatus !== 'semua' && s.status !== filterStatus) return false;
      if (filterJenis !== 'semua' && s.jenis !== filterJenis) return false;
      if (filterStartDate && getWibDateStr(new Date(s.createdAt)) < filterStartDate) return false;
      if (filterEndDate && getWibDateStr(new Date(s.createdAt)) > filterEndDate) return false;
      return true;
    });

    if (format === 'excel') {
      const rows = listToExport.map((s) => ({
        'No Referensi': s.nomorReferensi,
        'Tanggal (WIB)': s.createdAt ? formatWibDateShort(s.createdAt) : '-',
        'Jam (WIB)': s.createdAt ? `${getWibTimeStr(new Date(s.createdAt))} WIB` : '-',
        'Nama Anggota': s.memberNama,
        'No Rekening': s.memberRekening,
        Wilayah: s.memberWilayah,
        'Jenis Setoran':
          s.jenis === 'kewajiban'
            ? `Kewajiban (${s.jumlahHari} hari)`
            : s.jenis === 'sedekah'
            ? 'Sedekah / Berbagi'
            : 'Tabungan Umum',
        Nominal: s.nominal,
        Metode: s.metode,
        Status: s.status,
        'Diverifikasi Oleh': s.verifiedBy || '-',
        'Waktu Verifikasi (WIB)': s.verifiedAt ? formatWibDateTime(s.verifiedAt) : '-',
      }));
      downloadExcelCsv(rows, `Rekap_Verifikasi_Setoran_${Date.now()}`);
    } else {
      const tableRows = listToExport
        .map(
          (s) => `
        <tr style="border-bottom: 1px solid #ddd; font-size: 11px;">
          <td style="padding: 6px;">${s.createdAt ? formatWibDateShort(s.createdAt) : '-'}<br/><span style="color:#64748b;font-size:10px;">${s.createdAt ? getWibTimeStr(new Date(s.createdAt)) + ' WIB' : '-'}</span></td>
          <td style="padding: 6px;">${s.nomorReferensi}</td>
          <td style="padding: 6px; font-weight: 700;">${s.memberNama}</td>
          <td style="padding: 6px;">${s.memberRekening}</td>
          <td style="padding: 6px;">${s.jenis === 'kewajiban' ? `Kewajiban (${s.jumlahHari} hari)` : s.jenis === 'sedekah' ? 'Sedekah' : 'Umum'}</td>
          <td style="padding: 6px; text-align: right; font-weight: 700;">${formatRupiah(s.nominal)}</td>
          <td style="padding: 6px; text-transform: uppercase;">${s.status}</td>
          <td style="padding: 6px;">${s.verifiedBy || '-'}<br/><span style="color:#64748b;font-size:10px;">${s.verifiedAt ? formatWibDateTime(s.verifiedAt) : '-'}</span></td>
        </tr>
      `
        )
        .join('');

      const html = `
        <div style="padding: 10px;">
          <div style="display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #000; padding-bottom: 8px;">
            <div>
              <h2 style="font-size: 16px; font-weight: 900;">KOPERASI HIMPUNAN WIRAUSAHA SEJAHTERA</h2>
              <div style="font-size: 11px;">Laporan Rekapitulasi Verifikasi Setoran Anggota</div>
            </div>
            <div style="font-size: 10px; text-align: right;">Dicetak: ${formatWibDateTime(new Date())}</div>
          </div>
          <table style="width: 100%; border-collapse: collapse; margin-top: 14px;">
            <thead>
              <tr style="background: #f3f4f6; font-size: 11px; text-align: left;">
                <th style="padding: 6px;">Tanggal & Jam</th>
                <th style="padding: 6px;">No Ref</th>
                <th style="padding: 6px;">Nama</th>
                <th style="padding: 6px;">Rekening</th>
                <th style="padding: 6px;">Jenis</th>
                <th style="padding: 6px; text-align: right;">Nominal</th>
                <th style="padding: 6px;">Status</th>
                <th style="padding: 6px;">Admin & Waktu Verifikasi</th>
              </tr>
            </thead>
            <tbody>${tableRows}</tbody>
          </table>
        </div>
      `;
      printDocumentHtml(html, 'Laporan_Verifikasi_Setoran');
    }
  };

  return (
    <div className="space-y-6">
      {/* ================= MEMBER SIDE ================= */}
      {isMember && (
        <div className="w-full">
          {/* Form Setoran */}
          <div className="hws-glass-card rounded-3xl p-5 sm:p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200/80 mb-5">
              <div>
                <h3 className="text-base sm:text-lg font-extrabold text-[#07261e]">
                  Formulir Setoran Simpanan
                </h3>
                <p className="text-xs text-slate-600">
                  Setor simpanan wajib harian atau tabungan umum bebas
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsTarikModalOpen(true);
                }}
                className="py-2 px-3.5 bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
              >
                <CreditCard className="w-4 h-4" />
                Tarik Saldo
              </button>
            </div>

            {msg && (
              <div
                className={`p-3 rounded-xl mb-4 text-xs flex items-center gap-2 border ${
                  msg.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                {msg.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                )}
                <span className="font-semibold">{msg.text}</span>
              </div>
            )}

            <form onSubmit={handleDepositSubmit} className="space-y-4">
              {/* Pilihan Jenis Setoran */}
              <div>
                <label className="block text-xs font-bold text-[#07261e] mb-1.5">
                  Pilih Jenis Setoran
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setJenisSetoran('kewajiban');
                      setIsQrisPanelOpen(false);
                    }}
                    className={`py-3 px-3 rounded-2xl text-left border transition-all cursor-pointer ${
                      jenisSetoran === 'kewajiban'
                        ? 'hws-navy-pattern-header border-[#07261e] text-white shadow-md'
                        : 'bg-white/85 border-[#082d23]/15 text-slate-700 hover:bg-white'
                    }`}
                  >
                    <div className="text-xs font-extrabold flex items-center gap-1.5">
                      <span>{isMemberTetapAktif ? '1. Kewajiban Tetap' : '1. Tabungan Kewajiban'}</span>
                    </div>
                    <div className={`text-[10px] mt-0.5 ${jenisSetoran === 'kewajiban' ? 'text-emerald-100/90' : 'text-slate-500'}`}>
                      {isMemberTetapAktif
                        ? `${formatRupiah(monthlyKewajibanInfo?.target || 60000)}/bln • Bisa terpisah Z&Q`
                        : 'Rp 2.000 / hari (Wajib + Zakat + Qurban)'}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setJenisSetoran('umum');
                      setIsQrisPanelOpen(false);
                    }}
                    className={`py-3 px-3 rounded-2xl text-left border transition-all cursor-pointer ${
                      jenisSetoran === 'umum'
                        ? 'hws-navy-pattern-header border-[#07261e] text-white shadow-md'
                        : 'bg-white/85 border-[#082d23]/15 text-slate-700 hover:bg-white'
                    }`}
                  >
                    <div className="text-xs font-extrabold flex items-center gap-1.5">
                      <span>2. Tabungan Umum Bebas</span>
                    </div>
                    <div className={`text-[10px] mt-0.5 ${jenisSetoran === 'umum' ? 'text-emerald-100/90' : 'text-slate-500'}`}>
                      Bebas setor & ditarik kapan saja
                    </div>
                  </button>

                  {isMemberTetapAktif && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setJenisSetoran('zakat');
                          setIsQrisPanelOpen(false);
                        }}
                        className={`py-3 px-3 rounded-2xl text-left border transition-all cursor-pointer ${
                          jenisSetoran === 'zakat'
                            ? 'bg-emerald-700 border-emerald-800 text-white shadow-md'
                            : 'bg-white/85 border-emerald-200 text-slate-700 hover:bg-emerald-50/60'
                        }`}
                      >
                        <div className="text-xs font-extrabold flex items-center gap-1.5">
                          <span>3. Zakat Fitrah</span>
                        </div>
                        <div className={`text-[10px] mt-0.5 ${jenisSetoran === 'zakat' ? 'text-emerald-100' : 'text-emerald-700'}`}>
                          Setor terpisah dari kewajiban
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setJenisSetoran('qurban');
                          setIsQrisPanelOpen(false);
                        }}
                        className={`py-3 px-3 rounded-2xl text-left border transition-all cursor-pointer ${
                          jenisSetoran === 'qurban'
                            ? 'bg-teal-700 border-teal-800 text-white shadow-md'
                            : 'bg-white/85 border-teal-200 text-slate-700 hover:bg-teal-50/60'
                        }`}
                      >
                        <div className="text-xs font-extrabold flex items-center gap-1.5">
                          <span>4. Tabungan Qurban</span>
                        </div>
                        <div className={`text-[10px] mt-0.5 ${jenisSetoran === 'qurban' ? 'text-teal-100' : 'text-teal-700'}`}>
                          Setor terpisah dari kewajiban
                        </div>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Rincian Input Nominal */}
              {jenisSetoran === 'kewajiban' ? (
                <div className="hws-glass-subcard p-4 rounded-2xl border border-amber-300/80 space-y-3">
                  {isMemberTetapAktif && monthlyKewajibanInfo && (
                    <div className="space-y-2.5">
                      <div className="p-3 rounded-xl bg-white/90 border border-teal-200 text-[11px] space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-1 font-extrabold text-[#07261e]">
                          <span>Target Kewajiban ({monthlyKewajibanInfo.monthLabel})</span>
                          <span className="font-mono text-teal-800">{formatRupiah(monthlyKewajibanInfo.target)} / bulan</span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-1 text-slate-600">
                          <span>Terbayar: <b className="text-emerald-700 font-mono">{formatRupiah(monthlyKewajibanInfo.paid)}</b></span>
                          <span>
                            Kekurangan:{' '}
                            <b className={`font-mono ${monthlyKewajibanInfo.isFulfilled ? 'text-emerald-700' : 'text-amber-700'}`}>
                              {monthlyKewajibanInfo.isFulfilled ? 'Rp 0 (Lunas)' : formatRupiah(monthlyKewajibanInfo.remaining)}
                            </b>
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5 text-[10px] font-bold">
                        <button
                          type="button"
                          onClick={() => {
                            setKewajibanIncludeZq(false);
                            setIsQrisPanelOpen(false);
                          }}
                          className={`py-2 px-2 rounded-xl border transition-all cursor-pointer ${
                            !kewajibanIncludeZq
                              ? 'bg-teal-700 border-teal-800 text-white shadow-sm'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          Terpisah dari Zakat & Qurban
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setKewajibanIncludeZq(true);
                            setIsQrisPanelOpen(false);
                          }}
                          className={`py-2 px-2 rounded-xl border transition-all cursor-pointer ${
                            kewajibanIncludeZq
                              ? 'bg-amber-600 border-amber-700 text-white shadow-sm'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          Paket (+ Zakat & Qurban)
                        </button>
                      </div>
                    </div>
                  )}

                  {isKewajibanTerpisah && monthlyKewajibanInfo ? (
                    <div className="space-y-2.5">
                      <div>
                        <label className="block text-xs font-bold text-teal-900 mb-1">
                          Nominal Kewajiban Anggota Tetap (Rp) *
                        </label>
                        <div className="relative">
                          <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-slate-500 font-bold text-xs">
                            Rp
                          </span>
                          <input
                            type="number"
                            min={1000}
                            step={500}
                            value={nominalKewajibanTetap}
                            onChange={(e) => {
                              setNominalKewajibanTetap(e.target.value);
                              if (isQrisPanelOpen) setIsQrisPanelOpen(false);
                            }}
                            placeholder={`Sesuai kesepakatan ${monthlyKewajibanInfo.target.toLocaleString('id-ID')}`}
                            className="w-full pl-9 pr-3 py-2.5 bg-white/95 border border-teal-400 rounded-xl text-sm font-bold text-[#07261e] font-mono focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                          />
                        </div>
                        <div className="flex gap-1.5 mt-2 flex-wrap">
                          {monthlyKewajibanInfo.remaining > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setNominalKewajibanTetap(String(monthlyKewajibanInfo.remaining));
                                if (isQrisPanelOpen) setIsQrisPanelOpen(false);
                              }}
                              className="py-1 px-2.5 bg-amber-100 hover:bg-amber-200 border border-amber-300 text-[10px] text-amber-900 rounded-lg font-extrabold cursor-pointer"
                            >
                              Sisa Kekurangan ({formatRupiah(monthlyKewajibanInfo.remaining).replace(',00', '')})
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setNominalKewajibanTetap(String(monthlyKewajibanInfo.target));
                              if (isQrisPanelOpen) setIsQrisPanelOpen(false);
                            }}
                            className="py-1 px-2.5 bg-teal-100 hover:bg-teal-200 border border-teal-300 text-[10px] text-teal-900 rounded-lg font-extrabold cursor-pointer"
                          >
                            1 Bulan ({formatRupiah(monthlyKewajibanInfo.target).replace(',00', '')})
                          </button>
                          {[20000, 30000, 50000].map((quick) => (
                            <button
                              key={quick}
                              type="button"
                              onClick={() => {
                                setNominalKewajibanTetap(String(quick));
                                if (isQrisPanelOpen) setIsQrisPanelOpen(false);
                              }}
                              className="py-1 px-2.5 bg-white/90 hover:bg-teal-50 border border-slate-200 text-[10px] text-slate-700 rounded-lg font-semibold cursor-pointer"
                            >
                              {formatRupiah(quick).replace(',00', '')}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-bold text-amber-800 mb-1">
                        Jumlah Hari Disetor *
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={1}
                          max={365}
                          placeholder="Ketik hari (misal: 30)"
                          value={jumlahHari}
                          onChange={(e) => {
                            setJumlahHari(e.target.value);
                            if (isQrisPanelOpen) setIsQrisPanelOpen(false);
                          }}
                          className="w-48 px-3 py-2 bg-white/95 border border-amber-400 rounded-xl text-center text-sm font-bold text-[#07261e] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                        />
                        <span className="text-xs text-slate-700 font-medium">Hari (x Rp 2.000 / hari)</span>
                      </div>
                    </div>
                  )}

                  <div className="pt-2 border-t border-slate-200/80 grid grid-cols-3 gap-2 text-center text-[10px]">
                    <div className="bg-white/90 border border-slate-200 p-2 rounded-xl">
                      <div className="text-slate-500">{isKewajibanTerpisah ? 'Kewajiban (100%)' : 'Simp. Wajib (Rp1rb)'}</div>
                      <div className="font-bold text-amber-700 text-xs mt-0.5 font-mono">
                        {formatRupiah(porsiPokok)}
                      </div>
                    </div>
                    <div className="bg-white/90 border border-slate-200 p-2 rounded-xl">
                      <div className="text-slate-500">{isKewajibanTerpisah ? 'Zakat Fitrah' : 'Zakat Fitrah (Rp500)'}</div>
                      <div className={`font-bold text-xs mt-0.5 font-mono ${isKewajibanTerpisah ? 'text-slate-400' : 'text-emerald-700'}`}>
                        {isKewajibanTerpisah ? 'Rp 0 (Terpisah)' : formatRupiah(porsiZakat)}
                      </div>
                    </div>
                    <div className="bg-white/90 border border-slate-200 p-2 rounded-xl">
                      <div className="text-slate-500">{isKewajibanTerpisah ? 'Qurban' : 'Qurban (Rp500)'}</div>
                      <div className={`font-bold text-xs mt-0.5 font-mono ${isKewajibanTerpisah ? 'text-slate-400' : 'text-emerald-700'}`}>
                        {isKewajibanTerpisah ? 'Rp 0 (Terpisah)' : formatRupiah(porsiQurban)}
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-between items-center pt-1 font-bold">
                    <span className="text-xs text-slate-700">Total Pembayaran QRIS:</span>
                    <span className="text-base text-amber-700 font-extrabold font-mono">
                      {formatRupiah(nominalKewajiban)}
                    </span>
                  </div>
                </div>
              ) : jenisSetoran === 'zakat' || jenisSetoran === 'qurban' ? (
                <div className={`p-4 rounded-2xl border space-y-2 ${jenisSetoran === 'zakat' ? 'bg-emerald-50/70 border-emerald-200' : 'bg-teal-50/70 border-teal-200'}`}>
                  <label className="block text-xs font-bold text-[#07261e]">
                    Nominal {jenisSetoran === 'zakat' ? 'Zakat Fitrah (Terpisah)' : 'Tabungan Qurban (Terpisah)'}
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-slate-500 font-bold text-xs">
                      Rp
                    </span>
                    <input
                      type="number"
                      min={1000}
                      step={500}
                      required
                      value={jenisSetoran === 'zakat' ? nominalZakatTerpisah : nominalQurbanTerpisah}
                      onChange={(e) => {
                        if (jenisSetoran === 'zakat') setNominalZakatTerpisah(e.target.value);
                        else setNominalQurbanTerpisah(e.target.value);
                        if (isQrisPanelOpen) setIsQrisPanelOpen(false);
                      }}
                      className="w-full pl-9 pr-3 py-2.5 bg-white/95 border border-emerald-300 rounded-xl text-sm font-bold text-[#07261e] font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                    />
                  </div>
                  <div className="flex gap-2 mt-1 flex-wrap">
                    {[10000, 25000, 50000, 100000].map((quick) => (
                      <button
                        key={quick}
                        type="button"
                        onClick={() => {
                          if (jenisSetoran === 'zakat') setNominalZakatTerpisah(String(quick));
                          else setNominalQurbanTerpisah(String(quick));
                          if (isQrisPanelOpen) setIsQrisPanelOpen(false);
                        }}
                        className="py-1 px-2.5 bg-white/90 hover:bg-emerald-50 border border-emerald-200 text-[10px] text-[#07261e] rounded-lg font-semibold cursor-pointer"
                      >
                        {formatRupiah(quick).replace(',00', '')}
                      </button>
                    ))}
                  </div>
                  <p className="text-[10px] text-slate-600 pt-1">
                    100% masuk ke {jenisSetoran === 'zakat' ? 'Tabungan Zakat Fitrah' : 'Tabungan Qurban'} Anda (tidak memengaruhi target Kewajiban Bulanan Anggota Tetap).
                  </p>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-bold text-[#07261e] mb-1">
                    Nominal Setoran Tabungan Umum
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-slate-500 font-bold text-xs">
                      Rp
                    </span>
                    <input
                      type="number"
                      min={1000}
                      step={100}
                      required
                      value={nominalUmum}
                      onChange={(e) => {
                        setNominalUmum(e.target.value);
                        if (isQrisPanelOpen) setIsQrisPanelOpen(false);
                      }}
                      className="w-full pl-9 pr-3 py-2.5 bg-white/90 border border-[#082d23]/20 rounded-xl text-sm font-bold text-[#07261e] focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25"
                    />
                  </div>
                  <div className="flex gap-2 mt-2 flex-wrap">
                    {[50000, 100000, 200000, 500000].map((quick) => (
                      <button
                        key={quick}
                        type="button"
                        onClick={() => {
                          setNominalUmum(String(quick));
                          if (isQrisPanelOpen) setIsQrisPanelOpen(false);
                        }}
                        className="py-1 px-2.5 bg-white/90 hover:bg-emerald-50 border border-[#082d23]/15 text-[10px] text-[#07261e] rounded-lg font-semibold cursor-pointer"
                      >
                        {formatRupiah(quick).replace(',00', '')}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* TOMBOL PEMBAYARAN QRIS (klik untuk memunculkan logo QRIS, nominal, countdown expired & tombol unduhan) */}
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={handleOpenQrisPayment}
                  className="w-full p-3.5 hws-navy-pattern-header hover:brightness-110 active:scale-[0.99] border border-white/25 rounded-2xl text-white shadow-lg flex items-center justify-between gap-3 transition-all cursor-pointer"
                >
                  <div className="flex items-center gap-3 text-left">
                    <div className="w-10 h-10 rounded-xl bg-amber-400 text-[#07261e] flex items-center justify-center shrink-0 shadow">
                      <QrCode className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-sm font-black text-white flex items-center gap-1.5 flex-wrap">
                        <span>Tampilkan QRIS</span>
                        <span className="text-[9px] px-2 py-0.5 bg-emerald-400/25 border border-emerald-300/50 text-emerald-100 font-bold rounded-full">
                          1x Pakai
                        </span>
                      </div>
                      <div className="text-[10px] text-emerald-100/90">
                        {isQrisPanelOpen
                          ? 'Klik untuk membuat ulang barcode QRIS baru (berlaku 1 jam)'
                          : 'Klik untuk menampilkan barcode QRIS & tombol unduhan'}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[9px] text-emerald-100/80">Total</div>
                    <div className="text-xs sm:text-sm font-mono font-black text-amber-300">
                      {formatRupiah(nominalFinal)}
                    </div>
                  </div>
                </button>

                {/* MENU LOGO QRIS (muncul setelah tombol Tampilkan QRIS diklik) */}
                {isQrisPanelOpen && (
                  <div className="hws-glass-subcard p-4 rounded-2xl border border-emerald-300/90 space-y-3 text-center shadow-md">
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
                      <div className="font-extrabold text-[#07261e] text-xs flex items-center gap-1.5">
                        <QrCode className="w-4 h-4 text-emerald-700" />
                        <span>
                          {isDynamicQrisActive
                            ? qrisDinamisCfg?.customHeaderTitle || 'QRIS Dinamis Resmi Koperasi HWS'
                            : 'Scan QRIS Resmi Koperasi HWS'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsQrisPanelOpen(false)}
                        className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center cursor-pointer"
                        title="Tutup panel QRIS"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Jumlah Nominal & Keterangan Jam Menghitung Mundur (Expired QRIS) */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-left">
                      <div className="p-2.5 rounded-xl bg-amber-50/90 border border-amber-300/80">
                        <div className="text-[10px] font-bold text-amber-800 uppercase tracking-wide">
                          Jumlah Nominal
                        </div>
                        <div className="font-mono text-base font-black text-amber-700 mt-0.5">
                          {formatRupiah(nominalFinal)}
                        </div>
                      </div>
                      <div
                        className={`p-2.5 rounded-xl border ${
                          isQrisExpiredNow
                            ? 'bg-rose-50 border-rose-300 text-rose-800'
                            : qrisRemainingMs <= 10 * 60 * 1000
                            ? 'bg-amber-50 border-amber-300 text-amber-900'
                            : 'bg-emerald-50 border-emerald-300 text-emerald-900'
                        }`}
                      >
                        <div className="text-[10px] font-bold uppercase tracking-wide flex items-center gap-1">
                          <Clock className="w-3 h-3 shrink-0" />
                          <span>{isQrisExpiredNow ? 'QRIS Kedaluwarsa' : 'Sisa Waktu Berlaku'}</span>
                        </div>
                        <div className="flex items-baseline justify-between gap-2 mt-0.5 flex-wrap">
                          <span className="font-mono text-base font-black">
                            {isQrisExpiredNow ? '00:00' : qrisCountdownText}
                          </span>
                          <span className="text-[10px] font-semibold opacity-90">
                            {qrisCreatedClockWib} s/d {qrisExpiredClockWib}
                          </span>
                        </div>
                      </div>
                    </div>

                    {isQrisExpiredNow ? (
                      <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-800 space-y-2.5">
                        <div className="font-extrabold flex items-center justify-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                          <span>QRIS Kedaluwarsa (Lewat 1 Jam)</span>
                        </div>
                        <p className="text-[11px] text-rose-700">
                          Barcode QRIS hanya berlaku 1 jam sejak dibuat (habis pukul {qrisExpiredClockWib}). Silakan buat QRIS baru untuk melanjutkan transaksi setoran Anda.
                        </p>
                        <button
                          type="button"
                          onClick={rotateQrisSessionRef}
                          className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-extrabold cursor-pointer shadow"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Buat QRIS Baru</span>
                        </button>
                      </div>
                    ) : isDynamicQrisActive ? (
                      isGeneratingDynamicQris ? (
                        <div className="w-44 h-44 mx-auto bg-white p-3 rounded-2xl shadow-md border border-emerald-200 flex flex-col items-center justify-center gap-2.5">
                          <div className="hws-dual-ring-md" role="status" aria-label="Membuat QRIS Dinamis" />
                          <span className="text-[10px] font-bold text-emerald-800">
                            Membuat QRIS Dinamis...
                          </span>
                        </div>
                      ) : dynamicQrisError ? (
                        <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-[11px] text-rose-800 space-y-2">
                          <div className="font-bold flex items-center justify-center gap-1">
                            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                            <span>{dynamicQrisError}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setDynamicQrisTrigger((c) => c + 1)}
                            className="px-3 py-1 bg-rose-600 text-white rounded-lg text-[10px] font-bold cursor-pointer"
                          >
                            Coba Konversi Ulang
                          </button>
                        </div>
                      ) : dynamicQrData ? (
                        <>
                          <div className="w-44 h-44 mx-auto bg-white p-2 rounded-2xl shadow-md border border-emerald-300 flex items-center justify-center">
                            <img
                              src={dynamicQrData.qrDataUrl}
                              alt="QRIS Dinamis Resmi Koperasi HWS"
                              className="w-full h-full object-contain"
                            />
                          </div>
                          <div className="text-[10px] font-bold text-emerald-700 flex items-center justify-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span>
                              {dynamicQrData.merchantName || 'KOPERASI HWS'} • Nominal Otomatis Terkunci
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-600 max-w-md mx-auto">
                            {dynamicQrData.aiSummary}
                          </div>
                        </>
                      ) : null
                    ) : (
                      <div className="w-40 h-40 mx-auto bg-white p-2 rounded-2xl shadow-md border border-slate-200 flex items-center justify-center">
                        {state.profile.qrisImageUrl ? (
                          <img
                            src={state.profile.qrisImageUrl}
                            alt="QRIS Resmi Koperasi HWS"
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <div className="flex flex-col items-center justify-center text-slate-900">
                            <QrCode className="w-20 h-20 text-slate-900" />
                            <span className="text-[8px] font-black tracking-widest mt-0.5">QRIS NASIONAL</span>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="text-[10px] text-slate-600 font-mono">
                      ID QRIS: <b className="text-[#07261e]">{qrisSessionRef}</b> • 1x Pakai
                    </div>

                    <div className="text-[10px] text-slate-700">
                      Scan via <b>BCA Mobile, Livin Mandiri, BRImo, BNI, GoPay, OVO, DANA, ShopeePay</b>
                    </div>

                    {/* Tombol Unduhan QRIS */}
                    <div className="pt-1 flex items-center justify-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={handleDownloadQrisJpg}
                        disabled={isQrisExpiredNow || (isDynamicQrisActive && (nominalFinal <= 0 || isGeneratingDynamicQris || !dynamicQrData))}
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold rounded-xl shadow-md transition-all active:scale-95 cursor-pointer disabled:opacity-50"
                      >
                        <Download className="w-4 h-4" />
                        <span>{isDynamicQrisActive ? 'Unduh QRIS Dinamis (JPG)' : 'Unduh QRIS (JPG)'}</span>
                      </button>
                      {!isGeneratingDynamicQris && (
                        <button
                          type="button"
                          onClick={rotateQrisSessionRef}
                          className="inline-flex items-center gap-1 px-3 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-[#07261e] text-xs font-bold rounded-xl cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Buat QRIS Baru</span>
                        </button>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Tanpa batasan kuota harian • Setiap QRIS hanya berlaku 1x transaksi &amp; aktif selama 1 jam sejak dibuat.
                    </div>
                  </div>
                )}
              </div>

              {/* Upload Bukti Pembayaran QRIS */}
              <div className="bg-white/75 p-3.5 rounded-2xl border border-dashed border-[#082d23]/25 space-y-2.5">
                <div className="flex justify-between items-center gap-2">
                  <label className="block text-xs font-bold text-[#07261e] flex items-center gap-1.5">
                    <span>Upload Bukti Transaksi / Resi QRIS</span>
                    <span className="text-[10px] text-rose-700 font-extrabold">* Wajib Di-upload</span>
                  </label>
                  <span className="text-[10px] text-amber-700 font-semibold shrink-0">
                    {isUploadingProof
                      ? 'Memproses...'
                      : buktiUrl
                      ? '✓ Foto Terlampir'
                      : 'JPG / PNG / WebP'}
                  </span>
                </div>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  <label
                    className={`flex-1 py-2.5 px-3.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 border cursor-pointer transition-all ${
                      isUploadingProof
                        ? 'bg-amber-50 border-amber-400 text-amber-800'
                        : buktiUrl
                        ? 'bg-emerald-50 border-emerald-400 text-emerald-800 hover:bg-emerald-100'
                        : 'hws-navy-pattern-header border-[#07261e] text-white shadow-sm'
                    }`}
                  >
                    <Upload className="w-4 h-4 shrink-0" />
                    <span>
                      {isUploadingProof
                        ? 'Memproses foto bukti...'
                        : buktiUrl
                        ? 'Ganti Foto Bukti Setoran'
                        : 'Pilih / Foto Bukti Resi QRIS'}
                    </span>
                    <input
                      ref={proofInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleProofUpload}
                      className="hidden"
                    />
                  </label>
                  {buktiUrl ? (
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="relative w-24 h-16 rounded-xl overflow-hidden border border-emerald-500 shadow-md shrink-0">
                        <img src={buktiUrl} alt="Preview Bukti" className="w-full h-full object-cover" />
                        <span className="absolute bottom-0 inset-x-0 bg-[#07261e]/85 text-[9px] text-center text-emerald-300 py-0.5 font-bold">
                          ✓ Terlampir
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPreviewBukti(buktiUrl)}
                        className="py-2 px-2.5 bg-sky-50 hover:bg-sky-100 text-sky-700 rounded-xl text-[11px] font-bold border border-sky-200 flex items-center gap-1 cursor-pointer"
                        title="Lihat ukuran penuh"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Pratinjau</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setBuktiUrl('');
                          if (proofInputRef.current) proofInputRef.current.value = '';
                        }}
                        className="py-2 px-2.5 bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white rounded-xl text-[11px] font-bold border border-rose-200 flex items-center gap-1 cursor-pointer transition-colors"
                        title="Hapus & ganti foto bukti"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-[10px] text-rose-700 font-semibold text-left">
                      Wajib melampirkan foto resi / struk scan QRIS
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#07261e] mb-1">
                  Catatan Tambahan (Opsional)
                </label>
                <input
                  type="text"
                  value={catatan}
                  onChange={(e) => setCatatan(e.target.value)}
                  className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e] focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25"
                />
              </div>

              {msg && msg.type === 'error' && (
                <div className="p-3 rounded-xl text-xs flex items-center gap-2 bg-rose-50 border border-rose-200 text-rose-800">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span className="font-semibold">{msg.text}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting || isUploadingProof || !buktiUrl || isQrisExpiredNow}
                className="w-full py-3 hws-navy-pattern-header hover:brightness-110 active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed text-white font-extrabold text-sm rounded-xl shadow-lg flex items-center justify-center gap-2.5 transition-all cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <span className="hws-dual-ring-sm" aria-hidden="true" />
                    <span>Mengirim Setoran...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4 text-amber-300" />
                    {isQrisExpiredNow
                      ? 'QRIS Kedaluwarsa — Klik "Buat QRIS Baru"'
                      : isUploadingProof
                      ? 'Memproses Foto Bukti...'
                      : !buktiUrl
                      ? '⚠️ Wajib Upload Bukti Setoran Dahulu'
                      : `Kirim Setoran (${formatRupiah(nominalFinal)})`}
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL PENARIKAN ANGGOTA ================= */}
      {isTarikModalOpen && currentMember && (
        <div className="fixed inset-0 z-50 bg-[#041d17]/55 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white/92 backdrop-blur-2xl border border-white text-[#07261e] w-full max-w-md rounded-3xl overflow-hidden shadow-2xl">
            <div className="flex justify-between items-center p-4 sm:p-5 hws-navy-pattern-header border-b border-white/15 text-white">
              <h3 className="text-sm font-extrabold text-white">Formulir Penarikan Saldo Simpanan</h3>
              <button
                type="button"
                onClick={() => {
                  setIsTarikModalOpen(false);
                  setTarikError('');
                }}
                className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleTarikSubmit} className="p-5 space-y-4">
              {tarikError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span className="font-semibold">{tarikError}</span>
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-[#07261e] mb-1">Pilih Tabungan</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setTipeTarik('umum')}
                    className={`p-2.5 rounded-xl text-left border text-xs font-bold cursor-pointer transition-all ${
                      tipeTarik === 'umum'
                        ? 'bg-sky-50 border-sky-500 text-sky-900 ring-1 ring-sky-500'
                        : 'bg-white/90 border-[#082d23]/15 text-slate-600'
                    }`}
                  >
                    <div>Tabungan Umum</div>
                    <div className="text-[10px] font-normal text-slate-500 mt-0.5">
                      Tersedia: {formatRupiah(currentMember.saldoUmum)}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setTipeTarik('pokok')}
                    className={`p-2.5 rounded-xl text-left border text-xs font-bold cursor-pointer transition-all ${
                      tipeTarik === 'pokok'
                        ? 'bg-amber-50 border-amber-500 text-amber-900 ring-1 ring-amber-500'
                        : 'bg-white/90 border-[#082d23]/15 text-slate-600'
                    }`}
                  >
                    <div>Simpanan Wajib</div>
                    <div className="text-[10px] font-normal text-slate-500 mt-0.5">
                      {currentMember.isPokokLocked ? '🔒 Terkunci Admin' : `Tersedia: ${formatRupiah(currentMember.saldoPokok)}`}
                    </div>
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#07261e] mb-1">Nominal Penarikan</label>
                <input
                  type="number"
                  required
                  min={10000}
                  step={1000}
                  value={nominalTarik}
                  onChange={(e) => setNominalTarik(e.target.value)}
                  className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e] focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#07261e] mb-1">Rekening Tujuan Penarikan</label>
                <input
                  type="text"
                  required
                  value={bankTujuanTarik}
                  onChange={(e) => setBankTujuanTarik(e.target.value)}
                  className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e] focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25"
                />
                <p className="text-[10px] text-slate-500 mt-1">
                  * Otomatis ditransfer ke rekening bank pribadi Anda ({currentMember.bankPribadi.namaBank})
                </p>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 hws-navy-pattern-header hover:brightness-110 text-white font-extrabold text-xs rounded-xl shadow-lg cursor-pointer transition-all"
              >
                Proses Penarikan Dana
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ================= ADMIN: PENDING ANGGOTA TETAP ALERT ================= */}
      {!isMember && pendingAnggotaTetapCount > 0 && onOpenAnggotaTetapVerification && (
        <div
          onClick={onOpenAnggotaTetapVerification}
          className="bg-teal-50/95 border border-teal-300 rounded-2xl p-4 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer hover:bg-teal-50 transition-all"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-teal-100 border border-teal-200 text-teal-700 flex items-center justify-center shrink-0">
              <Award className="w-5 h-5" />
            </div>
            <div className="text-xs">
              <div className="font-extrabold text-teal-950 flex flex-wrap items-center gap-1.5">
                <span>Ada {pendingAnggotaTetapCount} Pendaftaran / Cicilan Anggota Tetap Menunggu Verifikasi</span>
                <span className="px-2 py-0.5 rounded-full bg-teal-600 text-white text-[9px] font-black animate-pulse">
                  Baru
                </span>
              </div>
              <div className="text-[11px] text-teal-800 mt-0.5">
                Klik untuk memeriksa biodata, foto KTP, tanda tangan digital & bukti Tabungan Pokok.
              </div>
            </div>
          </div>
          <button
            type="button"
            className="px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white font-black rounded-xl text-xs shrink-0 cursor-pointer self-end sm:self-center"
          >
            Verifikasi Anggota Tetap →
          </button>
        </div>
      )}

      {/* ================= ADMIN / HISTORY TABLE ================= */}
      <div className="hws-glass-card rounded-3xl p-5 sm:p-6 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200/80">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h3 className="text-base sm:text-lg font-extrabold text-[#07261e]">
                {isMember ? 'Riwayat Pengajuan Setoran Saya' : 'Antrean Verifikasi Setoran Anggota'}
              </h3>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1.5" title="Sistem tersinkronisasi online secara realtime">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                ONLINE REALTIME
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-0.5">
              {isMember
                ? 'Status verifikasi setoran QRIS simpanan oleh pengurus koperasi realtime'
                : 'Periksa foto bukti resi QRIS dan konfirmasi penambahan saldo anggota secara online'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isMember && (
              <button
                type="button"
                onClick={handleManualSync}
                disabled={isSyncing}
                className="px-2.5 py-1.5 bg-white/90 hover:bg-white text-sky-700 border border-sky-300 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-sm"
                title="Sinkronkan data verifikasi setoran terbaru dari server"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                {isSyncing ? 'Sinkron...' : 'Sinkronkan'}
              </button>
            )}

            {/* Sort Dropdown */}
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="px-3 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e] font-semibold cursor-pointer"
            >
              <option value="pending_first">Urutkan: Status Pending Verifikasi Dahulu</option>
              <option value="approved_first">Urutkan: Status Terverifikasi Setoran Dahulu</option>
              <option value="rejected_first">Urutkan: Status Setoran Ditolak Dahulu</option>
              <option value="terbaru">Urutkan: Waktu Pengajuan Terbaru</option>
              <option value="terlama">Urutkan: Waktu Pengajuan Terlama</option>
              <option value="nominal_besar">Urutkan: Nominal Terbesar</option>
              <option value="nominal_kecil">Urutkan: Nominal Terkecil</option>
            </select>

            <button
              onClick={() => handleExportDeposits('pdf')}
              className="py-1.5 px-3 bg-white/90 hover:bg-white border border-amber-300 text-xs text-amber-800 font-bold rounded-xl flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              <FileDown className="w-3.5 h-3.5 text-amber-600" />
              Unduh PDF
            </button>
            <button
              onClick={() => handleExportDeposits('excel')}
              className="py-1.5 px-3 bg-white/90 hover:bg-white border border-emerald-300 text-xs text-emerald-800 font-bold rounded-xl flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              <FileDown className="w-3.5 h-3.5 text-emerald-600" />
              Excel
            </button>
          </div>
        </div>

        {actionBanner && (
          <div
            className={`mt-3 px-4 py-2.5 rounded-2xl text-xs font-bold flex items-center justify-between gap-2 border ${
              actionBanner.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-rose-50 text-rose-800 border-rose-200'
            }`}
          >
            <span>{actionBanner.text}</span>
            <button
              type="button"
              onClick={() => setActionBanner(null)}
              className="text-slate-500 hover:text-[#07261e] shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Quick Filter Status Tabs */}
        {(() => {
          const sedekahStatusById = new Map((state.sedekahList || []).map((sdk) => [sdk.id, sdk.status]));
          const verifiedTxRefs = new Set<string>();
          (state.memberTransactions || []).forEach((tx) => {
            if (!tx) return;
            if (tx.referensiId) verifiedTxRefs.add(tx.referensiId);
            const m = String(tx.id || '').match(/^tx-(?:dep|sdk)-(.+)$/);
            if (m) verifiedTxRefs.add(m[1]);
          });
          const getEffectiveStatus = (s: SetoranVerifikasi): 'pending' | 'disetujui' | 'ditolak' => {
            if (s.status === 'disetujui' || (s as any).status === 'approved') return 'disetujui';
            if (s.status === 'ditolak' || (s as any).status === 'rejected') return 'ditolak';
            if (verifiedTxRefs.has(s.id)) return 'disetujui';
            if (s.jenis === 'sedekah') {
              const sdkSt = sedekahStatusById.get(s.id);
              if (sdkSt === 'approved') return 'disetujui';
              if (sdkSt === 'rejected') return 'ditolak';
            }
            if (s.verifiedBy || s.verifiedAt) return 'ditolak';
            return 'pending';
          };

          const baseList = (isMember
            ? deduplicatedSetoranList.filter((s) => isOwnDeposit(s))
            : deduplicatedSetoranList
          ).map((s) => {
            const eff = getEffectiveStatus(s);
            return eff === s.status ? s : { ...s, status: eff };
          });
          const pendingCount = baseList.filter((s) => s.status === 'pending').length;
          const disetujuiCount = baseList.filter((s) => s.status === 'disetujui').length;
          const ditolakCount = baseList.filter((s) => s.status === 'ditolak').length;

          const sedekahCount = baseList.filter((s) => s.jenis === 'sedekah').length;
          const pendingSedekahCount = baseList.filter((s) => s.jenis === 'sedekah' && s.status === 'pending').length;

          const filteredDeposits = baseList
            .filter((s) => {
              if (filterStatus !== 'semua' && s.status !== filterStatus) return false;
              if (filterJenis !== 'semua' && s.jenis !== filterJenis) return false;
              return true;
            })
            .sort((a, b) => {
              if (sortBy === 'pending_first') {
                if (a.status === 'pending' && b.status !== 'pending') return -1;
                if (a.status !== 'pending' && b.status === 'pending') return 1;
                return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
              }
              if (sortBy === 'approved_first') {
                if (a.status === 'disetujui' && b.status !== 'disetujui') return -1;
                if (a.status !== 'disetujui' && b.status === 'disetujui') return 1;
                return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
              }
              if (sortBy === 'rejected_first') {
                if (a.status === 'ditolak' && b.status !== 'ditolak') return -1;
                if (a.status !== 'ditolak' && b.status === 'ditolak') return 1;
                return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
              }
              if (sortBy === 'terbaru') return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
              if (sortBy === 'terlama') return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
              if (sortBy === 'nominal_besar') return b.nominal - a.nominal;
              if (sortBy === 'nominal_kecil') return a.nominal - b.nominal;
              return 0;
            });

          return (
            <>
              <div className="space-y-2 mt-3 pt-3 border-t border-slate-200/80">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold text-slate-600 mr-1">Filter Status Setoran:</span>
                  <button
                    type="button"
                    onClick={() => setFilterStatus('semua')}
                    className={`py-1 px-3 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                      filterStatus === 'semua'
                        ? 'hws-navy-pattern-header text-white border-[#07261e] shadow'
                        : 'bg-white/85 text-slate-600 border-[#082d23]/15 hover:text-[#07261e]'
                    }`}
                  >
                    Semua ({baseList.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterStatus('pending')}
                    className={`py-1 px-3 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 border ${
                      filterStatus === 'pending'
                        ? 'bg-amber-600 text-white border-amber-700 shadow-md ring-2 ring-amber-400/50'
                        : 'bg-amber-50 text-amber-800 hover:bg-amber-100 border-amber-200'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>Pending Verifikasi ({pendingCount})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterStatus('disetujui')}
                    className={`py-1 px-3 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 border ${
                      filterStatus === 'disetujui'
                        ? 'bg-emerald-600 text-white border-emerald-700 shadow-md ring-2 ring-emerald-400/50'
                        : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border-emerald-200'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Terverifikasi Setoran ({disetujuiCount})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterStatus('ditolak')}
                    className={`py-1 px-3 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 border ${
                      filterStatus === 'ditolak'
                        ? 'bg-rose-600 text-white border-rose-700 shadow-md ring-2 ring-rose-400/50'
                        : 'bg-rose-50 text-rose-700 hover:bg-rose-100 border-rose-200'
                    }`}
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Ditolak ({ditolakCount})</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-[11px] font-bold text-slate-600 mr-1">Filter Jenis Setoran:</span>
                  <button
                    type="button"
                    onClick={() => setFilterJenis('semua')}
                    className={`py-1 px-2.5 rounded-xl text-[11px] font-bold transition-all cursor-pointer border ${
                      filterJenis === 'semua'
                        ? 'hws-navy-pattern-header text-white border-[#07261e] shadow'
                        : 'bg-white/85 text-slate-600 border-[#082d23]/15 hover:text-[#07261e]'
                    }`}
                  >
                    Semua Jenis
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterJenis('kewajiban')}
                    className={`py-1 px-2.5 rounded-xl text-[11px] font-bold transition-all cursor-pointer border ${
                      filterJenis === 'kewajiban'
                        ? 'hws-navy-pattern-header text-white border-[#07261e] shadow'
                        : 'bg-white/85 text-slate-600 border-[#082d23]/15 hover:text-[#07261e]'
                    }`}
                  >
                    Kewajiban Simpanan Wajib
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterJenis('umum')}
                    className={`py-1 px-2.5 rounded-xl text-[11px] font-bold transition-all cursor-pointer border ${
                      filterJenis === 'umum'
                        ? 'hws-navy-pattern-header text-white border-[#07261e] shadow'
                        : 'bg-white/85 text-slate-600 border-[#082d23]/15 hover:text-[#07261e]'
                    }`}
                  >
                    Tabungan Umum
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterJenis('sedekah')}
                    className={`py-1 px-2.5 rounded-xl text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1 border ${
                      filterJenis === 'sedekah'
                        ? 'bg-rose-600 text-white border-rose-700 shadow'
                        : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                    }`}
                  >
                    <span>Sedekah / Berbagi ({sedekahCount})</span>
                    {pendingSedekahCount > 0 && (
                      <span className="px-1.5 py-0.2 bg-amber-400 text-[#07261e] rounded-full text-[10px] font-black">
                        {pendingSedekahCount} Baru
                      </span>
                    )}
                  </button>
                </div>
              </div>

              {/* List / Table */}
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-emerald-950/5 text-slate-700 font-bold uppercase text-[10px]">
                      <th className="py-2.5 px-3">Tanggal & Ref</th>
                      <th className="py-2.5 px-3">Anggota</th>
                      <th className="py-2.5 px-3">Jenis Setoran</th>
                      <th className="py-2.5 px-3">Nominal</th>
                      <th className="py-2.5 px-3">Bukti Setor (Format JPG)</th>
                      <th className="py-2.5 px-3">Status Verifikasi</th>
                      {!isMember && <th className="py-2.5 px-3 text-right">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80">
                    {filteredDeposits.map((dep) => (
                      <tr key={dep.id} className="hover:bg-emerald-950/5 transition-colors">
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-mono font-bold text-[#07261e]">
                            {dep.createdAt ? formatWibDateShort(dep.createdAt) : '-'}
                          </div>
                          <div className="text-[10px] text-amber-700 font-mono font-bold mt-0.5">
                            Jam: {dep.createdAt ? `${getWibTimeStr(new Date(dep.createdAt), false)} WIB` : '-'}
                          </div>
                          <div className="text-[10px] text-slate-500 font-mono mt-0.5">{dep.nomorReferensi}</div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-bold text-[#07261e] flex items-center gap-1.5 flex-wrap">
                            <span>{dep.memberNama}</span>
                          </div>
                          <div className="text-[10px] text-slate-500 font-mono">
                            {dep.memberRekening} {dep.memberWilayah ? `• ${dep.memberWilayah}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          {dep.jenis === 'sedekah' ? (
                            <div>
                              <span className="py-0.5 px-2 bg-rose-50 text-rose-700 border border-rose-200 rounded-lg text-[10px] font-extrabold inline-block">
                                Sedekah / Berbagi
                              </span>
                              {dep.catatanAnggota && (
                                <div className="text-[10px] text-slate-600 mt-0.5">{dep.catatanAnggota}</div>
                              )}
                            </div>
                          ) : (
                            <span className="font-semibold text-[#07261e]">
                              {dep.jenis === 'kewajiban'
                                ? dep.tanpaZakatQurban
                                  ? 'Kewajiban Anggota Tetap (Terpisah Z&Q)'
                                  : `Tabungan Kewajiban (${dep.jumlahHari || Math.max(1, Math.round(dep.nominal / 2000))} hari)`
                                : dep.jenis === 'zakat'
                                ? 'Zakat Fitrah (Terpisah)'
                                : dep.jenis === 'qurban'
                                ? 'Tabungan Qurban (Terpisah)'
                                : 'Tabungan Umum'}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 font-mono font-bold text-amber-700">
                          {formatRupiah(dep.nominal)}
                        </td>
                        <td className="py-3 px-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {dep.buktiTransferUrl && (
                              <button
                                type="button"
                                onClick={() => setPreviewBukti(dep.buktiTransferUrl || null)}
                                className="py-1 px-2 bg-sky-50 hover:bg-sky-100 text-sky-700 rounded-lg text-[10px] font-bold flex items-center gap-1 border border-sky-200 cursor-pointer"
                                title="Lihat foto bukti resi QRIS anggota"
                              >
                                <Eye className="w-3 h-3" />
                                Foto Bukti
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDownloadBuktiSetorJpg(dep)}
                              className="py-1 px-2 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-lg text-[10px] font-extrabold flex items-center gap-1 border border-amber-200 cursor-pointer"
                              title="Unduh slip tanda terima bukti setor resmi format .JPG sesuai status transaksi"
                            >
                              <FileDown className="w-3 h-3 text-amber-700" />
                              <span>Format .JPG</span>
                            </button>
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          {dep.status === 'pending' && (
                            <span className="py-1 px-2.5 bg-amber-50 text-amber-800 border border-amber-300 rounded-full text-[10px] font-black inline-flex items-center gap-1.5 shadow-sm">
                              <Clock className="w-3.5 h-3.5 shrink-0" />
                              <span>Pending Verifikasi</span>
                            </span>
                          )}
                          {dep.status === 'disetujui' && (
                            <div className="space-y-1">
                              <span className="py-1 px-2.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full text-[10px] font-black inline-flex items-center gap-1.5 shadow-sm">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                <span>Terverifikasi Setoran</span>
                              </span>
                              <div className="text-[10px] text-emerald-700 font-bold leading-tight">
                                Admin: <span className="text-[#07261e]">{dep.verifiedBy || 'Admin Koperasi'}</span>
                              </div>
                              {dep.verifiedAt && (
                                <div className="text-[10px] text-slate-500 font-mono">
                                  {formatWibDateTime(dep.verifiedAt)}
                                </div>
                              )}
                            </div>
                          )}
                          {dep.status === 'ditolak' && (
                            <div className="space-y-1">
                              <span className="py-1 px-2.5 bg-rose-50 text-rose-700 border border-rose-200 rounded-full text-[10px] font-black inline-flex items-center gap-1.5 shadow-sm">
                                <XCircle className="w-3.5 h-3.5 shrink-0" />
                                <span>Setoran Ditolak</span>
                              </span>
                              <div className="text-[10px] text-rose-700 font-bold leading-tight">
                                Admin: <span className="text-[#07261e]">{dep.verifiedBy || 'Admin Koperasi'}</span>
                              </div>
                              {dep.verifiedAt && (
                                <div className="text-[10px] text-slate-500 font-mono">
                                  {formatWibDateTime(dep.verifiedAt)}
                                </div>
                              )}
                              {(dep.alasanTolak || dep.catatanAdmin) && (
                                <div className="text-[9px] text-rose-700 max-w-[180px] leading-snug">
                                  Alasan: {dep.alasanTolak || dep.catatanAdmin}
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                        {!isMember && (
                          <td className="py-3 px-3 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {dep.status === 'pending' && (
                                <>
                                  <button
                                    type="button"
                                    disabled={approvingId === dep.id}
                                    onClick={() => handleApproveDeposit(dep)}
                                    className="py-1 px-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-70 disabled:cursor-not-allowed text-white rounded-lg text-[11px] font-bold shadow transition-all flex items-center gap-1.5 cursor-pointer"
                                  >
                                    {approvingId === dep.id ? (
                                      <>
                                        <span className="hws-dual-ring-sm" aria-hidden="true" />
                                        <span>Memproses...</span>
                                      </>
                                    ) : (
                                      '✓ Setujui'
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleRejectDeposit(dep)}
                                    className="py-1 px-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-[11px] font-bold cursor-pointer"
                                  >
                                    ✕ Tolak
                                  </button>
                                </>
                              )}
                              {currentAdmin?.role === 'super_admin' && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteDeposit(dep)}
                                  className="py-1 px-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-[11px] font-bold cursor-pointer flex items-center gap-1 transition-all"
                                  title="Super Admin: Hapus Pengajuan Setoran"
                                >
                                  <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                                  <span className="hidden sm:inline">Hapus</span>
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>

                {filteredDeposits.length === 0 && (
                  <div className="text-center py-8 text-slate-500 text-xs">
                    {baseList.length === 0
                      ? 'Belum ada riwayat setoran simpanan yang diajukan.'
                      : 'Tidak ada data setoran yang sesuai dengan filter status atau jenis yang dipilih.'}
                  </div>
                )}
              </div>
            </>
          );
        })()}
      </div>

      {/* ================= MODAL PREVIEW BUKTI TRANSFER ================= */}
      {previewBukti && (
        <div className="fixed inset-0 z-50 bg-[#041d17]/60 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white/92 backdrop-blur-2xl border border-white max-w-lg w-full rounded-3xl overflow-hidden shadow-2xl">
            <div className="p-4 hws-navy-pattern-header border-b border-white/15 flex justify-between items-center text-white">
              <span className="text-xs font-bold text-white">Foto Bukti Transaksi / Resi QRIS</span>
              <button
                type="button"
                onClick={() => setPreviewBukti(null)}
                className="w-7 h-7 rounded-lg bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 flex items-center justify-center max-h-[75vh] overflow-auto">
              <img src={previewBukti} alt="Bukti Resi QRIS" className="max-w-full rounded-xl object-contain shadow-lg" />
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL BUKTI SETORAN ANGGOTA (Req A.7) ================= */}
      {buktiSetorSuccess && (
        <div className="fixed inset-0 z-50 bg-[#041d17]/55 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white/92 backdrop-blur-2xl border border-white text-[#07261e] max-w-md w-full rounded-3xl shadow-2xl overflow-hidden my-4">
            <div className="p-4 hws-navy-pattern-header border-b border-white/15 flex items-center justify-between text-white">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-300" />
                <h3 className="text-sm font-extrabold text-white">
                  Bukti Tanda Terima Setoran Anggota
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setBuktiSetorSuccess(null)}
                className="w-7 h-7 rounded-lg bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Slip Container */}
            <div className="p-4 space-y-3.5 text-xs">
              {/* Slip Card Preview */}
              <div className="bg-white text-slate-900 rounded-2xl p-4 shadow-inner border border-slate-200 space-y-2.5">
                <div className="text-center pb-2 border-b border-slate-200">
                  <div className="font-black text-sm text-slate-900 uppercase tracking-wide">
                    KOPERASI HWS SYARIAH
                  </div>
                  <div className="text-[10px] text-slate-500 font-bold uppercase">
                    SLIP BUKTI PENGAJUAN SETORAN
                  </div>
                  <div className="text-[9px] font-mono text-slate-400 mt-0.5">
                    No. Ref: {buktiSetorSuccess.id}
                  </div>
                </div>

                <div className="space-y-1 text-[11px]">
                  <div className="flex justify-between py-0.5 border-b border-slate-100">
                    <span className="text-slate-500">Waktu Transaksi:</span>
                    <span className="font-semibold text-slate-800">
                      {buktiSetorSuccess.createdAt ? new Date(buktiSetorSuccess.createdAt).toLocaleString('id-ID') : 'Hari ini'}
                    </span>
                  </div>
                  <div className="flex justify-between py-0.5 border-b border-slate-100">
                    <span className="text-slate-500">Nama Anggota:</span>
                    <span className="font-bold text-slate-900">{buktiSetorSuccess.memberNama}</span>
                  </div>
                  <div className="flex justify-between py-0.5 border-b border-slate-100">
                    <span className="text-slate-500">No. Rekening:</span>
                    <span className="font-mono font-bold text-slate-900">{buktiSetorSuccess.memberRekening}</span>
                  </div>
                  <div className="flex justify-between py-0.5 border-b border-slate-100">
                    <span className="text-slate-500">Jenis Setoran:</span>
                    <span className="font-semibold text-slate-800">
                      {buktiSetorSuccess.jenis === 'kewajiban'
                        ? `Kewajiban Simpanan Wajib (${buktiSetorSuccess.jumlahHari || 1} Hari)`
                        : buktiSetorSuccess.jenis === 'sedekah'
                        ? 'Setoran Sedekah / Berbagi'
                        : 'Tabungan Umum Bebas'}
                    </span>
                  </div>
                  <div className="flex justify-between py-0.5 border-b border-slate-100">
                    <span className="text-slate-500">Metode Pembayaran:</span>
                    <span className="font-semibold text-slate-800 truncate max-w-[200px]">
                      {buktiSetorSuccess.metode === 'tabungan_umum'
                        ? 'Tabungan Umum (TFTU)'
                        : `${buktiSetorSuccess.rekeningTujuan || 'QRIS Resmi Koperasi HWS'} (${(buktiSetorSuccess.metode || 'QRIS').toUpperCase()})`}
                    </span>
                  </div>
                </div>

                <div className="p-2.5 bg-emerald-50 rounded-xl border border-emerald-200 flex justify-between items-center">
                  <span className="font-black text-emerald-900 text-xs">TOTAL SETORAN:</span>
                  <span className="font-mono font-black text-emerald-700 text-base">
                    {formatRupiah(buktiSetorSuccess.nominal)}
                  </span>
                </div>

                <div className="text-[10px] text-center text-slate-500 italic">
                  Status: Menunggu konfirmasi verifikasi admin koperasi
                </div>
              </div>

              {/* Action Buttons: Unduh JPG & Kembali ke Dashboard */}
              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleDownloadBuktiSetorJpg(buktiSetorSuccess)}
                  className="w-full py-2.5 hws-navy-pattern-header hover:brightness-110 text-white font-black rounded-xl shadow-lg flex items-center justify-center gap-2 text-xs transition-all cursor-pointer"
                >
                  <Download className="w-4 h-4 text-amber-300" />
                  <span>Unduh Bukti Setor (JPG)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBuktiSetorSuccess(null);
                    if (onBackToDashboard) {
                      onBackToDashboard();
                    }
                  }}
                  className="w-full py-2.5 bg-white/90 hover:bg-white text-[#07261e] font-bold rounded-xl border border-[#082d23]/15 flex items-center justify-center gap-1.5 text-xs transition-all cursor-pointer"
                >
                  <ArrowRight className="w-4 h-4 rotate-180" />
                  <span>Kembali ke Dashboard Anggota</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL TOLAK SETORAN (NON-BLOCKING) ================= */}
      {rejectingDeposit && (
        <div className="fixed inset-0 z-50 bg-[#041d17]/55 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white/92 backdrop-blur-2xl border border-white text-[#07261e] w-full max-w-md rounded-3xl overflow-hidden shadow-2xl">
            <div className="p-4 hws-navy-pattern-header border-b border-white/15 flex items-center justify-between text-white">
              <div className="flex items-center gap-2">
                <XCircle className="w-4 h-4 text-rose-300" />
                <h4 className="text-sm font-extrabold text-white">Tolak Pengajuan Setoran</h4>
              </div>
              <button
                type="button"
                onClick={() => setRejectingDeposit(null)}
                className="w-7 h-7 rounded-lg bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={confirmRejectDeposit} className="p-4 space-y-3 text-xs">
              <div className="p-3 hws-glass-subcard rounded-xl space-y-1">
                <div className="font-bold text-[#07261e]">{rejectingDeposit.memberNama}</div>
                <div className="text-slate-600 font-mono">
                  {rejectingDeposit.nomorReferensi} • {formatRupiah(rejectingDeposit.nominal)}
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#07261e] mb-1">
                  Alasan Penolakan Setoran
                </label>
                <textarea
                  rows={3}
                  value={rejectReasonInput}
                  onChange={(e) => setRejectReasonInput(e.target.value)}
                  placeholder="Contoh: Bukti pembayaran QRIS tidak valid / dana belum masuk"
                  className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] text-xs focus:outline-none focus:ring-2 focus:ring-rose-500/30"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setRejectingDeposit(null)}
                  className="px-3 py-2 bg-white/90 hover:bg-white border border-[#082d23]/15 text-[#07261e] rounded-xl font-bold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl font-extrabold cursor-pointer shadow"
                >
                  Konfirmasi Tolak Setoran
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL HAPUS SETORAN (SUPER ADMIN) ================= */}
      {deletingDeposit && (
        <div className="fixed inset-0 z-50 bg-[#041d17]/55 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white/92 backdrop-blur-2xl border border-white text-[#07261e] w-full max-w-md rounded-3xl overflow-hidden shadow-2xl">
            <div className="p-4 hws-navy-pattern-header border-b border-white/15 flex items-center justify-between text-white">
              <div className="flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-rose-300" />
                <h4 className="text-sm font-extrabold text-white">Hapus Riwayat Setoran</h4>
              </div>
              <button
                type="button"
                onClick={() => setDeletingDeposit(null)}
                className="w-7 h-7 rounded-lg bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-4 text-xs">
              <p className="text-slate-700 leading-relaxed">
                Anda akan menghapus pengajuan setoran berikut secara permanen dari server dan database realtime:
              </p>
              <div className="p-3 hws-glass-subcard rounded-xl space-y-1">
                <div className="font-bold text-[#07261e]">{deletingDeposit.memberNama}</div>
                <div className="text-amber-700 font-mono font-bold">{formatRupiah(deletingDeposit.nominal)}</div>
                <div className="text-slate-500 font-mono text-[11px]">{deletingDeposit.nomorReferensi}</div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeletingDeposit(null)}
                  className="px-3 py-2 bg-white/90 hover:bg-white border border-[#082d23]/15 text-[#07261e] rounded-xl font-bold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={confirmDeleteDeposit}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl font-extrabold cursor-pointer shadow"
                >
                  Ya, Hapus Permanen
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* ================= OVERLAY LOADING DUAL RING KIRIM SETORAN ================= */}
      {isSubmitting && (
        <div
          role="status"
          aria-live="polite"
          aria-label="Mengirim setoran"
          className="fixed inset-0 z-[70] bg-[#041d17]/55 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="bg-white/95 backdrop-blur-2xl border border-white text-[#07261e] rounded-3xl px-8 py-7 shadow-2xl flex flex-col items-center text-center gap-4 max-w-xs w-full">
            <div className="hws-dual-ring" aria-hidden="true" />
            <div className="space-y-1">
              <div className="text-sm font-extrabold text-[#07261e]">
                Mengirim Setoran...
              </div>
              <div className="text-xs text-slate-600 leading-relaxed">
                Mohon tunggu, data setoran dan bukti transfer sedang diproses.
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
