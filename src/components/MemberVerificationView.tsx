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
  commitLocalStatePatch,
  scheduleShardedFirestoreSync,
  dismissBrowserNotification,
  findBlockingDoubleDepositClient,
  deduplicateSetoranListPostCutoffClient,
  getDepositDoubleSignature,
} from '../lib/storage';
import { sendRealtimeNotification } from '../lib/fcm';
import { uploadToCloudStorage } from '../lib/cloudStorage';
import { processProofImageFile } from '../lib/imageUpload';
import { LogoHws } from '../lib/logo';
import { downloadExcelCsv, printDocumentHtml } from '../lib/exportPdf';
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
} from 'lucide-react';

interface MemberVerificationViewProps {
  state: AppState;
  updateState: (updater: (prev: AppState) => AppState) => Promise<void>;
  currentMember?: MemberUser;
  currentAdmin?: AdminUser;
  onBackToDashboard?: () => void;
}

export const MemberVerificationView: React.FC<MemberVerificationViewProps> = ({
  state,
  updateState,
  currentMember,
  currentAdmin,
  onBackToDashboard,
}) => {
  const isMember = !!currentMember;
  const [buktiSetorSuccess, setBuktiSetorSuccess] = useState<SetoranVerifikasi | null>(null);

  // Member deposit form state (Req 1: Kolom jumlah hari dikosongkan agar langsung dapat diinput)
  const [jenisSetoran, setJenisSetoran] = useState<'kewajiban' | 'umum'>('kewajiban');
  const [jumlahHari, setJumlahHari] = useState<string>('');
  const [nominalUmum, setNominalUmum] = useState<string>('50000');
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
    if (latest && latest.status !== 'pending') {
      setRejectingDeposit(null);
      setRejectReasonInput('');
      setActionBanner({
        type: 'success',
        text: `Setoran a/n ${latest.memberNama} sudah diproses (${latest.status}) sebelumnya oleh Admin ${latest.verifiedBy || 'lain'}.`,
      });
    }
  }, [state.setoranList, rejectingDeposit]);

  // Calculations for setoran kewajiban (Req 1)
  const daysCount = parseInt(jumlahHari, 10) || 0;
  const nominalKewajiban = daysCount * (state.profile?.biayaWajibHarian || 2000); // 2.000 / hari
  const porsiPokok = daysCount * (state.profile?.pembagianPokokHarian || 1000); // 1.000 / hari
  const porsiZakat = daysCount * (state.profile?.pembagianZakatHarian || 500); // 500 / hari
  const porsiQurban = daysCount * (state.profile?.pembagianQurbanHarian || 500); // 500 / hari

  const nominalFinal = jenisSetoran === 'kewajiban' ? nominalKewajiban : Number(nominalUmum) || 0;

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
    if (jenisSetoran === 'kewajiban' && daysCount <= 0) {
      setMsg({ type: 'error', text: 'Silakan isi jumlah hari setoran kewajiban terlebih dahulu.' });
      return;
    }
    if (nominalFinal <= 0) {
      setMsg({ type: 'error', text: 'Nominal setoran harus lebih dari Rp 0.' });
      return;
    }

    // User Req 3: Bukti setoran wajib di upload saat anggota melakukan setoran tabungan pokok, tabungan umum, dan sedekah
    if (!buktiUrl || !buktiUrl.trim()) {
      setMsg({
        type: 'error',
        text: 'Bukti pembayaran / resi QRIS wajib di-upload saat melakukan setoran tabungan pokok maupun tabungan umum.',
      });
      return;
    }

    const now = new Date();
    const tglWib = getWibDateStr(now);
    const jamWib = getWibTimeStr(now, false);
    const createdAtIso = now.toISOString();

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
      },
      state.setoranList || [],
      state.members || [],
      state.deletedSetoranIds || [],
      state.deletedMemberIds || []
    );
    if (blockingDup) {
      setMsg({
        type: 'error',
        text: `Setoran ganda terdeteksi: pengajuan ${jenisSetoran === 'kewajiban' ? 'Tabungan Kewajiban' : 'Tabungan Umum'} sebesar ${formatRupiah(nominalFinal)} pada tanggal hari ini sudah tercatat (${blockingDup.status === 'disetujui' ? 'Terverifikasi' : 'Menunggu Verifikasi'}). Data double tidak dimasukkan.`,
      });
      return;
    }

    setIsSubmitting(true);
    setMsg(null);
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
      jumlahHari: jenisSetoran === 'kewajiban' ? daysCount : undefined,
      nominal: nominalFinal,
      rekeningTujuan,
      metode,
      buktiTransferUrl: finalBukti,
      catatanAnggota: catatan,
      status: 'pending',
      tanggal: tglWib,
      jam: jamWib,
      createdAt: createdAtIso,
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
            setIsSubmitting(false);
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
      await updateState((prev) => {
        const dupInPrev = findBlockingDoubleDepositClient(
          newDeposit,
          prev.setoranList || [],
          prev.members || [],
          prev.deletedSetoranIds || [],
          prev.deletedMemberIds || []
        );
        if (dupInPrev) return prev;
        return {
          ...prev,
          setoranList: [newDeposit, ...(prev.setoranList || []).filter((s) => s.id !== newDeposit.id)],
        };
      });
    }

    setIsSubmitting(false);
    setBuktiSetorSuccess(savedDeposit);
    setMsg({
      type: 'success',
      text: 'Setoran berhasil diajukan! Menunggu verifikasi admin koperasi.',
    });
    setBuktiUrl('');
    if (proofInputRef.current) proofInputRef.current.value = '';
    setCatatan('');
    setJumlahHari('');
  };

  // Download QRIS as JPG (Req 2: Unduh QRIS sesuai persis dengan yang tampil)
  const handleDownloadQrisJpg = () => {
    const qrisSrc = state.profile?.qrisImageUrl;

    // Jika gambar QRIS resmi tersimpan dalam data profil koperasi
    if (qrisSrc) {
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
        ? 'Kewajiban Pokok Anggota'
        : deposit.jenis === 'sedekah'
        ? 'Setoran Sedekah / Berbagi'
        : 'Tabungan Umum Bebas',
      cursorY
    );
    cursorY += 37;
    if (deposit.jenis === 'kewajiban') {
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
        setTarikError('Tabungan Pokok masih terkunci oleh sistem/admin.');
        return;
      }
      if (amount > currentMember.saldoPokok) {
        setTarikError(`Saldo Tabungan Pokok tidak mencukupi (Tersedia: ${formatRupiah(currentMember.saldoPokok)})`);
        return;
      }
    }

    const now = new Date();
    const tgl = getWibDateStr(now);
    const jam = getWibTimeStr(now, false);
    const refTarikId = `TRK-${Date.now().toString().slice(-6)}`;

    // Keterangan penarikan tabungan umum per req 42: "Tarikan Tunai [nama anggota]"
    const ket = tipeTarik === 'umum' ? `Tarikan Tunai ${currentMember.nama}` : `Tarikan Tabungan Pokok ${currentMember.nama}`;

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
      kategori: tipeTarik === 'umum' ? 'Penarikan Tabungan Umum' : 'Penarikan Tabungan Pokok',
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
        let latestState = verifyData?.state;

        if (verifyData?.alreadyProcessed) {
          if (latestState) {
            applyAuthoritativeServerState(latestState, true);
          } else {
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

        if (latestState) {
          applyAuthoritativeServerState(latestState, true);
        } else {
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
              ? 'Kewajiban Pokok'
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

        if (dep.jenis === 'kewajiban') {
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
            keterangan: `SETORAN KEWAJIBAN ${jlhHari} HARI (POKOK, ZAKAT, QURBAN)`,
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
            // 1. Catat Tabungan Pokok di Buku Kas Anggota (Req 6)
            if (!existingKasSet.has(idP)) {
              newKasList.push({
                id: idP,
                bukuKas: 'anggota',
                tanggal: tgl,
                kategori: 'Tabungan Pokok',
                keterangan: `Setoran Tabungan Pokok ${targetMember.nama} (${jlhHari} Hari)`,
                namaPenerima: targetMember.nama,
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
            ? 'Kewajiban Pokok'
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
        if (data?.state) {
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
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Form Setoran */}
          <div className="lg:col-span-7 bg-[#111c33] border border-slate-700/80 rounded-3xl p-5 sm:p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-700/60 mb-5">
              <div>
                <h3 className="text-base sm:text-lg font-extrabold text-white">
                  Formulir Setoran Simpanan
                </h3>
                <p className="text-xs text-slate-400">
                  Setor tabungan pokok harian atau tabungan umum bebas
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsTarikModalOpen(true);
                }}
                className="py-2 px-3.5 bg-sky-600/20 hover:bg-sky-600/30 text-sky-400 border border-sky-500/30 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5"
              >
                <CreditCard className="w-4 h-4" />
                Tarik Saldo
              </button>
            </div>

            {msg && (
              <div
                className={`p-3 rounded-xl mb-4 text-xs flex items-center gap-2 ${
                  msg.type === 'success'
                    ? 'bg-emerald-950/80 border border-emerald-500/40 text-emerald-200'
                    : 'bg-red-950/80 border border-red-500/40 text-red-200'
                }`}
              >
                {msg.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                )}
                <span>{msg.text}</span>
              </div>
            )}

            <form onSubmit={handleDepositSubmit} className="space-y-4">
              {/* Pilihan Jenis Setoran */}
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">
                  Pilih Jenis Setoran
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setJenisSetoran('kewajiban')}
                    className={`py-3 px-3 rounded-2xl text-left border transition-all ${
                      jenisSetoran === 'kewajiban'
                        ? 'bg-amber-500/10 border-amber-500 text-amber-300 ring-1 ring-amber-500'
                        : 'bg-slate-800/60 border-slate-700 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <div className="text-xs font-extrabold flex items-center gap-1.5">
                      <span>1. Tabungan Kewajiban</span>
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5">
                      Rp 2.000 / hari (Pokok + Zakat + Qurban)
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setJenisSetoran('umum')}
                    className={`py-3 px-3 rounded-2xl text-left border transition-all ${
                      jenisSetoran === 'umum'
                        ? 'bg-sky-500/10 border-sky-500 text-sky-300 ring-1 ring-sky-500'
                        : 'bg-slate-800/60 border-slate-700 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <div className="text-xs font-extrabold flex items-center gap-1.5">
                      <span>2. Tabungan Umum Bebas</span>
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5">
                      Bebas setor & ditarik kapan saja
                    </div>
                  </button>
                </div>
              </div>

              {/* Rincian Input Nominal */}
              {jenisSetoran === 'kewajiban' ? (
                <div className="bg-[#162544] p-4 rounded-2xl border border-amber-500/30 space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-amber-300 mb-1">
                      Jumlah Hari Disetor *
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={1}
                        max={365}
                        placeholder="Ketik hari (misal: 30)"
                        value={jumlahHari}
                        onChange={(e) => setJumlahHari(e.target.value)}
                        className="w-48 px-3 py-2 bg-slate-900 border border-amber-500/50 rounded-xl text-center text-sm font-bold text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                      <span className="text-xs text-slate-300">Hari (x Rp 2.000 / hari)</span>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-700/60 grid grid-cols-3 gap-2 text-center text-[10px]">
                    <div className="bg-slate-900/60 p-2 rounded-xl">
                      <div className="text-slate-400">Tab. Pokok (Rp1rb)</div>
                      <div className="font-bold text-amber-400 text-xs mt-0.5">
                        {formatRupiah(porsiPokok)}
                      </div>
                    </div>
                    <div className="bg-slate-900/60 p-2 rounded-xl">
                      <div className="text-slate-400">Zakat Fitrah (Rp500)</div>
                      <div className="font-bold text-emerald-400 text-xs mt-0.5">
                        {formatRupiah(porsiZakat)}
                      </div>
                    </div>
                    <div className="bg-slate-900/60 p-2 rounded-xl">
                      <div className="text-slate-400">Qurban (Rp500)</div>
                      <div className="font-bold text-emerald-400 text-xs mt-0.5">
                        {formatRupiah(porsiQurban)}
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-between items-center pt-1 font-bold">
                    <span className="text-xs text-slate-300">Total Pembayaran QRIS:</span>
                    <span className="text-base text-amber-400 font-extrabold">
                      {formatRupiah(nominalKewajiban)}
                    </span>
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">
                    Nominal Setoran Tabungan Umum
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-slate-400 font-bold text-xs">
                      Rp
                    </span>
                    <input
                      type="number"
                      min={1000}
                      step={100}
                      required
                      value={nominalUmum}
                      onChange={(e) => setNominalUmum(e.target.value)}
                      className="w-full pl-9 pr-3 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-sm font-bold text-white focus:outline-none focus:ring-1 focus:ring-sky-500"
                    />
                  </div>
                  <div className="flex gap-2 mt-2">
                    {[50000, 100000, 200000, 500000].map((quick) => (
                      <button
                        key={quick}
                        type="button"
                        onClick={() => setNominalUmum(String(quick))}
                        className="py-1 px-2.5 bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-300 rounded-lg font-semibold"
                      >
                        {formatRupiah(quick).replace(',00', '')}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* PILIHAN METODE SETORAN: KHUSUS SCAN QRIS RESMI (User Req: Setoran tabungan pokok & umum hanya menggunakan QRIS) */}
              <div className="p-3.5 bg-gradient-to-r from-emerald-950/60 to-[#0e241e] border-2 border-emerald-500/50 rounded-2xl space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0 border border-emerald-500/30">
                      <QrCode className="w-5 h-5 text-emerald-400" />
                    </div>
                    <div>
                      <div className="text-xs font-black text-white flex items-center gap-1.5">
                        <span>Metode Pembayaran: QRIS Resmi Koperasi</span>
                        <span className="text-[9px] px-2 py-0.5 bg-emerald-500/25 text-emerald-300 font-extrabold rounded-full">
                          Khusus QRIS
                        </span>
                      </div>
                      <div className="text-[10px] text-emerald-300/80">
                        Scan via BCA Mobile, Livin Mandiri, BRImo, BNI, Dana, OVO, Gopay, ShopeePay
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[9px] text-slate-400">Total Setoran</div>
                    <div className="text-xs font-mono font-black text-amber-300">
                      {formatRupiah(nominalFinal)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Tampilkan Barcode QRIS & Tombol Unduh */}
              <div className="bg-emerald-950/30 p-3.5 rounded-2xl border border-emerald-500/40 space-y-2 text-center">
                <div className="font-extrabold text-emerald-300 text-xs flex items-center justify-center gap-1.5">
                  <QrCode className="w-4 h-4 text-emerald-400" />
                  <span>Scan QRIS Resmi Koperasi HWS</span>
                </div>
                <div className="w-36 h-36 mx-auto bg-white p-2 rounded-2xl shadow-md border border-slate-300 flex items-center justify-center">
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
                <div className="text-[10px] text-emerald-200">
                  Scan via <b>BCA Mobile, Livin Mandiri, BRImo, BNI, GoPay, OVO, DANA, ShopeePay</b>
                </div>
                <div className="font-mono text-xs font-black text-amber-300">
                  Nominal QRIS: {formatRupiah(nominalFinal)}
                </div>
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={handleDownloadQrisJpg}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold rounded-xl shadow-md transition-all active:scale-95 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh QRIS (JPG)</span>
                  </button>
                </div>
              </div>

              {/* Upload Bukti Pembayaran QRIS */}
              <div className="bg-slate-800/60 p-3.5 rounded-2xl border border-dashed border-slate-600 space-y-2.5">
                <div className="flex justify-between items-center gap-2">
                  <label className="block text-xs font-bold text-slate-200 flex items-center gap-1.5">
                    <span>Upload Bukti Transaksi / Resi QRIS</span>
                    <span className="text-[10px] text-rose-400 font-extrabold">* Wajib Di-upload</span>
                  </label>
                  <span className="text-[10px] text-amber-400 font-semibold shrink-0">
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
                        ? 'bg-slate-800 border-amber-500/50 text-amber-300'
                        : buktiUrl
                        ? 'bg-slate-900/90 border-emerald-500/60 text-emerald-300 hover:bg-slate-800'
                        : 'bg-amber-500 hover:bg-amber-400 border-amber-400 text-slate-950 shadow-sm'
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
                        <span className="absolute bottom-0 inset-x-0 bg-black/75 text-[9px] text-center text-emerald-400 py-0.5 font-bold">
                          ✓ Terlampir
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPreviewBukti(buktiUrl)}
                        className="py-2 px-2.5 bg-slate-900 hover:bg-slate-700 text-sky-400 rounded-xl text-[11px] font-bold border border-sky-500/30 flex items-center gap-1 cursor-pointer"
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
                        className="py-2 px-2.5 bg-rose-950/70 hover:bg-rose-600 text-rose-300 hover:text-white rounded-xl text-[11px] font-bold border border-rose-500/40 flex items-center gap-1 cursor-pointer"
                        title="Hapus & ganti foto bukti"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="p-2 rounded-xl bg-rose-950/40 border border-rose-500/40 text-[10px] text-rose-300 text-left">
                      Wajib melampirkan foto resi / struk scan QRIS
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">
                  Catatan Tambahan (Opsional)
                </label>
                <input
                  type="text"
                  value={catatan}
                  onChange={(e) => setCatatan(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white"
                />
              </div>

              {msg && msg.type === 'error' && (
                <div className="p-3 rounded-xl text-xs flex items-center gap-2 bg-red-950/80 border border-red-500/40 text-red-200">
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                  <span>{msg.text}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting || isUploadingProof || !buktiUrl}
                className="w-full py-3 bg-[#f59e0b] hover:bg-[#d97706] active:scale-[0.99] disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-extrabold text-sm rounded-xl shadow-lg shadow-amber-500/25 flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                <Send className="w-4 h-4" />
                {isUploadingProof
                  ? 'Memproses Foto Bukti...'
                  : isSubmitting
                  ? 'Mengirim Data...'
                  : !buktiUrl
                  ? '⚠️ Wajib Upload Bukti Setoran Dahulu'
                  : `Kirim Setoran (${formatRupiah(nominalFinal)})`}
              </button>
            </form>
          </div>

          {/* Right Column: QRIS Resmi Koperasi Preview */}
          <div className="lg:col-span-5 space-y-4">
            {/* Dynamic QRIS Card */}
            <div className="bg-[#111c33] border border-slate-700/80 rounded-3xl p-5 shadow-xl text-center">
              <div className="flex items-center justify-center gap-2 mb-2">
                <QrCode className="w-5 h-5 text-amber-400" />
                <h4 className="text-sm font-extrabold text-white">
                  QRIS Resmi Koperasi HWS
                </h4>
              </div>
              <p className="text-[11px] text-slate-400 mb-3">
                Scan menggunakan BCA Mobile, Livin, BRImo, Dana, OVO, Gopay
              </p>

              {/* QR Code Container with Logo Center */}
              <div className="w-48 h-48 mx-auto bg-white p-3 rounded-2xl shadow-inner flex flex-col items-center justify-center relative border-4 border-amber-500/30">
                {state.profile.qrisImageUrl ? (
                  <img
                    src={state.profile.qrisImageUrl}
                    alt="QRIS Koperasi"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  /* SVG QR Mockup with HWS Logo Center */
                  <div className="relative w-full h-full flex items-center justify-center">
                    <svg viewBox="0 0 100 100" className="w-full h-full text-slate-900 fill-current">
                      <rect x="5" y="5" width="25" height="25" fill="#000" />
                      <rect x="8" y="8" width="19" height="19" fill="#fff" />
                      <rect x="12" y="12" width="11" height="11" fill="#000" />

                      <rect x="70" y="5" width="25" height="25" fill="#000" />
                      <rect x="73" y="8" width="19" height="19" fill="#fff" />
                      <rect x="77" y="12" width="11" height="11" fill="#000" />

                      <rect x="5" y="70" width="25" height="25" fill="#000" />
                      <rect x="8" y="73" width="19" height="19" fill="#fff" />
                      <rect x="12" y="77" width="11" height="11" fill="#000" />

                      {/* Pattern dots */}
                      <rect x="35" y="10" width="8" height="8" fill="#000" />
                      <rect x="50" y="15" width="10" height="6" fill="#000" />
                      <rect x="40" y="30" width="20" height="8" fill="#000" />
                      <rect x="65" y="40" width="10" height="10" fill="#000" />
                      <rect x="35" y="55" width="12" height="12" fill="#000" />
                      <rect x="55" y="60" width="10" height="8" fill="#000" />
                      <rect x="75" y="75" width="15" height="15" fill="#000" />
                    </svg>
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="w-10 h-10 bg-white rounded-full p-1 shadow">
                        <LogoHws className="w-full h-full" />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-3 flex flex-col items-center gap-2">
                <div className="py-1.5 px-3 bg-amber-500/10 border border-amber-500/30 rounded-xl inline-block">
                  <span className="text-xs font-mono font-black text-amber-400">
                    Nominal: {formatRupiah(nominalFinal)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadQrisJpg}
                  className="w-full py-2 px-3 bg-slate-800 hover:bg-slate-700 text-amber-300 hover:text-white border border-amber-500/40 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow transition-all"
                  title="Unduh Gambar QRIS Format JPG"
                >
                  <Download className="w-3.5 h-3.5 text-amber-400" />
                  <span>Unduh QRIS (JPG)</span>
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* ================= MODAL PENARIKAN ANGGOTA ================= */}
      {isTarikModalOpen && currentMember && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0f172a] border border-slate-700 w-full max-w-md rounded-3xl p-5 shadow-2xl">
            <div className="flex justify-between items-center pb-3 border-b border-slate-700">
              <h3 className="text-sm font-extrabold text-white">Formulir Penarikan Saldo Simpanan</h3>
              <button
                type="button"
                onClick={() => {
                  setIsTarikModalOpen(false);
                  setTarikError('');
                }}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleTarikSubmit} className="pt-4 space-y-4">
              {tarikError && (
                <div className="p-2.5 bg-red-950/80 border border-red-500/40 text-red-200 rounded-xl text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                  <span>{tarikError}</span>
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Pilih Tabungan</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setTipeTarik('umum')}
                    className={`p-2.5 rounded-xl text-left border text-xs font-bold ${
                      tipeTarik === 'umum'
                        ? 'bg-sky-500/20 border-sky-500 text-sky-300'
                        : 'bg-slate-800 border-slate-700 text-slate-400'
                    }`}
                  >
                    <div>Tabungan Umum</div>
                    <div className="text-[10px] font-normal text-slate-400 mt-0.5">
                      Tersedia: {formatRupiah(currentMember.saldoUmum)}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setTipeTarik('pokok')}
                    className={`p-2.5 rounded-xl text-left border text-xs font-bold ${
                      tipeTarik === 'pokok'
                        ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                        : 'bg-slate-800 border-slate-700 text-slate-400'
                    }`}
                  >
                    <div>Tabungan Pokok</div>
                    <div className="text-[10px] font-normal text-slate-400 mt-0.5">
                      {currentMember.isPokokLocked ? '🔒 Terkunci Admin' : `Tersedia: ${formatRupiah(currentMember.saldoPokok)}`}
                    </div>
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Nominal Penarikan</label>
                <input
                  type="number"
                  required
                  min={10000}
                  step={1000}
                  value={nominalTarik}
                  onChange={(e) => setNominalTarik(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Rekening Tujuan Penarikan</label>
                <input
                  type="text"
                  required
                  value={bankTujuanTarik}
                  onChange={(e) => setBankTujuanTarik(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white"
                />
                <p className="text-[10px] text-slate-400 mt-1">
                  * Otomatis ditransfer ke rekening bank pribadi Anda ({currentMember.bankPribadi.namaBank})
                </p>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold text-xs rounded-xl shadow-lg"
              >
                Proses Penarikan Dana
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ================= ADMIN / HISTORY TABLE ================= */}
      <div className="bg-[#111c33] border border-slate-700/80 rounded-3xl p-5 sm:p-6 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-700/60">
          <div>
            <div className="flex items-center gap-2.5">
              <h3 className="text-base sm:text-lg font-extrabold text-white">
                {isMember ? 'Riwayat Pengajuan Setoran Saya' : 'Antrean Verifikasi Setoran Anggota'}
              </h3>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 flex items-center gap-1.5" title="Sistem tersinkronisasi online secara realtime">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                ONLINE REALTIME
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              {isMember
                ? 'Status verifikasi setoran QRIS simpanan oleh pengurus koperasi realtime'
                : 'Periksa foto bukti resi QRIS dan konfirmasi penambahan saldo anggota secara online'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleManualSync}
              disabled={isSyncing}
              className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-sky-400 border border-sky-500/30 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all"
              title="Sinkronkan data verifikasi setoran terbaru dari server"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              {isSyncing ? 'Sinkron...' : 'Sinkronkan'}
            </button>

            {/* Sort Dropdown */}
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="px-3 py-1.5 bg-slate-800 border border-slate-700 rounded-xl text-xs text-slate-200 font-semibold cursor-pointer"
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
              className="py-1.5 px-3 bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 font-bold rounded-xl flex items-center gap-1.5 cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5 text-amber-400" />
              Unduh PDF
            </button>
            <button
              onClick={() => handleExportDeposits('excel')}
              className="py-1.5 px-3 bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 font-bold rounded-xl flex items-center gap-1.5 cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5 text-emerald-400" />
              Excel
            </button>
          </div>
        </div>

        {actionBanner && (
          <div
            className={`mt-3 px-4 py-2.5 rounded-2xl text-xs font-bold flex items-center justify-between gap-2 border ${
              actionBanner.type === 'success'
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                : 'bg-rose-500/15 text-rose-300 border-rose-500/40'
            }`}
          >
            <span>{actionBanner.text}</span>
            <button
              type="button"
              onClick={() => setActionBanner(null)}
              className="text-slate-300 hover:text-white shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Quick Filter Status Tabs */}
        {(() => {
          const baseList = isMember
            ? deduplicatedSetoranList.filter((s) => isOwnDeposit(s))
            : deduplicatedSetoranList;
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
              <div className="space-y-2 mt-3 pt-3 border-t border-slate-800">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold text-slate-400 mr-1">Filter Status Setoran:</span>
                  <button
                    type="button"
                    onClick={() => setFilterStatus('semua')}
                    className={`py-1 px-3 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                      filterStatus === 'semua'
                        ? 'bg-slate-700 text-white shadow'
                        : 'bg-slate-800/80 text-slate-400 hover:text-white'
                    }`}
                  >
                    Semua ({baseList.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterStatus('pending')}
                    className={`py-1 px-3 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                      filterStatus === 'pending'
                        ? 'bg-amber-500 text-slate-950 shadow-md ring-2 ring-amber-500/50'
                        : 'bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 border border-amber-500/30'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>Pending Verifikasi ({pendingCount})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterStatus('disetujui')}
                    className={`py-1 px-3 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                      filterStatus === 'disetujui'
                        ? 'bg-emerald-500 text-slate-950 shadow-md ring-2 ring-emerald-500/50'
                        : 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 border border-emerald-500/30'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Terverifikasi Setoran ({disetujuiCount})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterStatus('ditolak')}
                    className={`py-1 px-3 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                      filterStatus === 'ditolak'
                        ? 'bg-red-500 text-white shadow-md ring-2 ring-red-500/50'
                        : 'bg-red-500/15 text-red-300 hover:bg-red-500/25 border border-red-500/30'
                    }`}
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Ditolak ({ditolakCount})</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-[11px] font-bold text-slate-400 mr-1">Filter Jenis Setoran:</span>
                  <button
                    type="button"
                    onClick={() => setFilterJenis('semua')}
                    className={`py-1 px-2.5 rounded-xl text-[11px] font-bold transition-all cursor-pointer ${
                      filterJenis === 'semua'
                        ? 'bg-sky-500 text-slate-950 shadow'
                        : 'bg-slate-800/80 text-slate-400 hover:text-white'
                    }`}
                  >
                    Semua Jenis
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterJenis('kewajiban')}
                    className={`py-1 px-2.5 rounded-xl text-[11px] font-bold transition-all cursor-pointer ${
                      filterJenis === 'kewajiban'
                        ? 'bg-amber-500 text-slate-950 shadow'
                        : 'bg-slate-800/80 text-slate-400 hover:text-white'
                    }`}
                  >
                    Kewajiban Pokok
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterJenis('umum')}
                    className={`py-1 px-2.5 rounded-xl text-[11px] font-bold transition-all cursor-pointer ${
                      filterJenis === 'umum'
                        ? 'bg-teal-500 text-slate-950 shadow'
                        : 'bg-slate-800/80 text-slate-400 hover:text-white'
                    }`}
                  >
                    Tabungan Umum
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterJenis('sedekah')}
                    className={`py-1 px-2.5 rounded-xl text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1 ${
                      filterJenis === 'sedekah'
                        ? 'bg-rose-500 text-white shadow'
                        : 'bg-rose-500/15 text-rose-300 border border-rose-500/30 hover:bg-rose-500/25'
                    }`}
                  >
                    <span>Sedekah / Berbagi ({sedekahCount})</span>
                    {pendingSedekahCount > 0 && (
                      <span className="px-1.5 py-0.2 bg-amber-400 text-slate-950 rounded-full text-[10px] font-black">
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
                    <tr className="border-b border-slate-700 bg-slate-800/40 text-slate-400 font-bold uppercase text-[10px]">
                      <th className="py-2.5 px-3">Tanggal & Ref</th>
                      <th className="py-2.5 px-3">Anggota</th>
                      <th className="py-2.5 px-3">Jenis Setoran</th>
                      <th className="py-2.5 px-3">Nominal</th>
                      <th className="py-2.5 px-3">Bukti Setor (Format JPG)</th>
                      <th className="py-2.5 px-3">Status Verifikasi</th>
                      {!isMember && <th className="py-2.5 px-3 text-right">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {filteredDeposits.map((dep) => (
                      <tr key={dep.id} className="hover:bg-slate-800/30 transition-colors">
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-mono font-bold text-slate-200">
                            {dep.createdAt ? formatWibDateShort(dep.createdAt) : '-'}
                          </div>
                          <div className="text-[10px] text-amber-300 font-mono font-bold mt-0.5">
                            Jam: {dep.createdAt ? `${getWibTimeStr(new Date(dep.createdAt), false)} WIB` : '-'}
                          </div>
                          <div className="text-[10px] text-slate-500 font-mono mt-0.5">{dep.nomorReferensi}</div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-bold text-white flex items-center gap-1.5 flex-wrap">
                            <span>{dep.memberNama}</span>
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono">
                            {dep.memberRekening} {dep.memberWilayah ? `• ${dep.memberWilayah}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          {dep.jenis === 'sedekah' ? (
                            <div>
                              <span className="py-0.5 px-2 bg-rose-500/20 text-rose-300 border border-rose-500/30 rounded-lg text-[10px] font-extrabold inline-block">
                                Sedekah / Berbagi
                              </span>
                              {dep.catatanAnggota && (
                                <div className="text-[10px] text-slate-400 mt-0.5">{dep.catatanAnggota}</div>
                              )}
                            </div>
                          ) : (
                            <span className="font-semibold text-slate-200">
                              {dep.jenis === 'kewajiban'
                                ? `Tabungan Kewajiban (${dep.jumlahHari || Math.max(1, Math.round(dep.nominal / 2000))} hari)`
                                : 'Tabungan Umum'}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 font-mono font-bold text-amber-400">
                          {formatRupiah(dep.nominal)}
                        </td>
                        <td className="py-3 px-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {dep.buktiTransferUrl && (
                              <button
                                type="button"
                                onClick={() => setPreviewBukti(dep.buktiTransferUrl || null)}
                                className="py-1 px-2 bg-slate-800 hover:bg-slate-700 text-sky-400 rounded-lg text-[10px] font-bold flex items-center gap-1 border border-sky-500/30 cursor-pointer"
                                title="Lihat foto bukti resi QRIS anggota"
                              >
                                <Eye className="w-3 h-3" />
                                Foto Bukti
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDownloadBuktiSetorJpg(dep)}
                              className="py-1 px-2 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 rounded-lg text-[10px] font-extrabold flex items-center gap-1 border border-amber-500/30 cursor-pointer"
                              title="Unduh slip tanda terima bukti setor resmi format .JPG sesuai status transaksi"
                            >
                              <FileDown className="w-3 h-3 text-amber-400" />
                              <span>Format .JPG</span>
                            </button>
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          {dep.status === 'pending' && (
                            <span className="py-1 px-2.5 bg-amber-500/15 text-amber-400 border border-amber-500/30 rounded-full text-[10px] font-black inline-flex items-center gap-1.5 shadow-sm">
                              <Clock className="w-3.5 h-3.5 shrink-0" />
                              <span>Pending Verifikasi</span>
                            </span>
                          )}
                          {dep.status === 'disetujui' && (
                            <div className="space-y-1">
                              <span className="py-1 px-2.5 bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 rounded-full text-[10px] font-black inline-flex items-center gap-1.5 shadow-sm">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                <span>Terverifikasi Setoran</span>
                              </span>
                              <div className="text-[10px] text-emerald-300 font-bold leading-tight">
                                Admin: <span className="text-white">{dep.verifiedBy || 'Admin Koperasi'}</span>
                              </div>
                              {dep.verifiedAt && (
                                <div className="text-[10px] text-slate-400 font-mono">
                                  {formatWibDateTime(dep.verifiedAt)}
                                </div>
                              )}
                            </div>
                          )}
                          {dep.status === 'ditolak' && (
                            <div className="space-y-1">
                              <span className="py-1 px-2.5 bg-red-500/15 text-red-400 border border-red-500/30 rounded-full text-[10px] font-black inline-flex items-center gap-1.5 shadow-sm">
                                <XCircle className="w-3.5 h-3.5 shrink-0" />
                                <span>Setoran Ditolak</span>
                              </span>
                              <div className="text-[10px] text-rose-300 font-bold leading-tight">
                                Admin: <span className="text-white">{dep.verifiedBy || 'Admin Koperasi'}</span>
                              </div>
                              {dep.verifiedAt && (
                                <div className="text-[10px] text-slate-400 font-mono">
                                  {formatWibDateTime(dep.verifiedAt)}
                                </div>
                              )}
                              {(dep.alasanTolak || dep.catatanAdmin) && (
                                <div className="text-[9px] text-rose-300/80 max-w-[180px] leading-snug">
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
                                    className="py-1 px-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-lg text-[11px] font-bold shadow transition-all flex items-center gap-1 cursor-pointer"
                                  >
                                    {approvingId === dep.id ? 'Memproses...' : '✓ Setujui'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleRejectDeposit(dep)}
                                    className="py-1 px-2 bg-red-900/60 hover:bg-red-800 text-red-300 rounded-lg text-[11px] font-bold cursor-pointer"
                                  >
                                    ✕ Tolak
                                  </button>
                                </>
                              )}
                              {currentAdmin?.role === 'super_admin' && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteDeposit(dep)}
                                  className="py-1 px-2 bg-rose-950/50 hover:bg-rose-900/80 text-rose-300 border border-rose-500/50 rounded-lg text-[11px] font-bold cursor-pointer flex items-center gap-1 transition-all"
                                  title="Super Admin: Hapus Pengajuan Setoran"
                                >
                                  <Trash2 className="w-3.5 h-3.5 text-rose-400" />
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
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#0f172a] border border-slate-700 max-w-lg w-full rounded-2xl overflow-hidden shadow-2xl">
            <div className="p-3 bg-[#162035] border-b border-slate-700 flex justify-between items-center">
              <span className="text-xs font-bold text-white">Foto Bukti Transaksi / Resi QRIS</span>
              <button onClick={() => setPreviewBukti(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 flex items-center justify-center max-h-[75vh] overflow-auto">
              <img src={previewBukti} alt="Bukti Resi QRIS" className="max-w-full rounded-lg object-contain shadow-lg" />
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL BUKTI SETORAN ANGGOTA (Req A.7) ================= */}
      {buktiSetorSuccess && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-[#0f172a] border border-slate-700 text-slate-100 max-w-md w-full rounded-3xl shadow-2xl overflow-hidden my-4">
            <div className="p-4 bg-[#162035] border-b border-slate-700 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                <h3 className="text-sm font-extrabold text-white">
                  Bukti Tanda Terima Setoran Anggota
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setBuktiSetorSuccess(null)}
                className="w-7 h-7 rounded-lg bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Slip Container */}
            <div className="p-4 space-y-3.5 text-xs">
              {/* Slip Card Preview */}
              <div className="bg-white text-slate-900 rounded-2xl p-4 shadow-inner border border-slate-300 space-y-2.5">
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
                        ? `Kewajiban Pokok (${buktiSetorSuccess.jumlahHari || 1} Hari)`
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

              {/* Action Buttons: Unduh JPG & Kembali ke Dashboard (Req A.7) */}
              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleDownloadBuktiSetorJpg(buktiSetorSuccess)}
                  className="w-full py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl shadow-lg flex items-center justify-center gap-2 text-xs transition-all"
                >
                  <Download className="w-4 h-4" />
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
                  className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold rounded-xl border border-slate-700 flex items-center justify-center gap-1.5 text-xs transition-all"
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
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0f172a] border border-slate-700 w-full max-w-md rounded-2xl overflow-hidden shadow-2xl">
            <div className="p-4 bg-[#162035] border-b border-slate-700 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <XCircle className="w-4 h-4 text-rose-400" />
                <h4 className="text-sm font-extrabold text-white">Tolak Pengajuan Setoran</h4>
              </div>
              <button
                type="button"
                onClick={() => setRejectingDeposit(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={confirmRejectDeposit} className="p-4 space-y-3 text-xs">
              <div className="p-3 bg-slate-900 rounded-xl border border-slate-800 space-y-1">
                <div className="font-bold text-white">{rejectingDeposit.memberNama}</div>
                <div className="text-slate-400 font-mono">
                  {rejectingDeposit.nomorReferensi} • {formatRupiah(rejectingDeposit.nominal)}
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Alasan Penolakan Setoran
                </label>
                <textarea
                  rows={3}
                  value={rejectReasonInput}
                  onChange={(e) => setRejectReasonInput(e.target.value)}
                  placeholder="Contoh: Bukti pembayaran QRIS tidak valid / dana belum masuk"
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-xs focus:outline-none focus:border-rose-500"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setRejectingDeposit(null)}
                  className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl font-bold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl font-extrabold"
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
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0f172a] border border-rose-500/40 w-full max-w-md rounded-2xl overflow-hidden shadow-2xl">
            <div className="p-4 bg-[#162035] border-b border-slate-700 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-rose-400" />
                <h4 className="text-sm font-extrabold text-white">Hapus Riwayat Setoran</h4>
              </div>
              <button
                type="button"
                onClick={() => setDeletingDeposit(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-4 text-xs">
              <p className="text-slate-300 leading-relaxed">
                Anda akan menghapus pengajuan setoran berikut secara permanen dari server dan database realtime:
              </p>
              <div className="p-3 bg-slate-900 rounded-xl border border-slate-800 space-y-1">
                <div className="font-bold text-white">{deletingDeposit.memberNama}</div>
                <div className="text-amber-400 font-mono font-bold">{formatRupiah(deletingDeposit.nominal)}</div>
                <div className="text-slate-400 font-mono text-[11px]">{deletingDeposit.nomorReferensi}</div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeletingDeposit(null)}
                  className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl font-bold"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={confirmDeleteDeposit}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl font-extrabold"
                >
                  Ya, Hapus Permanen
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
