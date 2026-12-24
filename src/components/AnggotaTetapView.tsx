import React, { useEffect, useState } from 'react';
import {
  AnggotaTetapCicilan,
  AppState,
  MemberUser,
  WilayahKoperasi,
} from '../types';
import {
  addMonthsIso,
  buildSuratPernyataanPrintHtml,
  formatWibDateLong,
  getAnggotaTetapPokokSummary,
  getEffectivePengaturanAnggotaTetap,
  getMemberMonthlyKewajibanStatus,
  isMemberAllowedOpenAnggotaTetap,
  isMemberAnggotaTetapAktif,
  renderAnggotaTetapTemplate,
} from '../lib/anggotaTetap';
import {
  QRIS_EXPIRY_MS,
  createAuditLog,
  formatRupiah,
  getWibDateStr,
  getWibTimeStr,
  isQrisExpired,
} from '../lib/storage';
import { processProofImageFile } from '../lib/imageUpload';
import { uploadToCloudStorage } from '../lib/cloudStorage';
import { convertStaticToDynamicQris, generateSingleUseQrisRef } from '../lib/qris';
import {
  decodeQrisFromImageClient,
  generateDynamicQrisPosterJpg,
  generateQrCodeDataUrl,
  generateStaticQrisPosterJpg,
} from '../lib/qrisClient';
import { printDocumentHtml } from '../lib/exportPdf';
import { sendRealtimeNotification } from '../lib/fcm';
import { SignaturePad } from './SignaturePad';
import {
  AlertCircle,
  AlertTriangle,
  Award,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileCheck2,
  FileText,
  Lock,
  Printer,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Upload,
  UserCheck,
  Wallet,
} from 'lucide-react';

interface AnggotaTetapViewProps {
  state: AppState;
  updateState: (updater: (prev: AppState) => AppState) => Promise<void>;
  currentMember: MemberUser;
  onBackToDashboard: () => void;
  onGoToSetoran: () => void;
}

const WILAYAH_LIST: WilayahKoperasi[] = [
  'Cengkareng',
  'Kalideres',
  'Kembangan',
  'Kebon Jeruk',
  'Grogol Petamburan',
  'Palmerah',
  'Taman Sari',
  'Tambora',
];

export const AnggotaTetapView: React.FC<AnggotaTetapViewProps> = ({
  state,
  updateState,
  currentMember,
  onBackToDashboard,
  onGoToSetoran,
}) => {
  const cfg = getEffectivePengaturanAnggotaTetap(state);
  const accessInfo = isMemberAllowedOpenAnggotaTetap(currentMember, state);
  const isTetapAktif = isMemberAnggotaTetapAktif(currentMember);
  const existingData = currentMember.anggotaTetap;
  const pokokSummary = getAnggotaTetapPokokSummary(currentMember, cfg);
  const monthlyKewajiban = getMemberMonthlyKewajibanStatus(currentMember, state);

  const [isReapplying, setIsReapplying] = useState(false);
  const showForm =
    accessInfo.unlocked &&
    (!existingData ||
      existingData.status === 'draft' ||
      (existingData.status === 'ditolak' && isReapplying));

  // Step wizard state
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Step 1: Biodata & KTP
  const [nama, setNama] = useState(currentMember.nama || '');
  const [nik, setNik] = useState(currentMember.nik || '');
  const [whatsapp, setWhatsapp] = useState(currentMember.whatsapp || '');
  const [email, setEmail] = useState(currentMember.email || '');
  const [jenisKelamin, setJenisKelamin] = useState(currentMember.jenisKelamin || 'Laki-laki');
  const [tanggalLahir, setTanggalLahir] = useState(currentMember.tanggalLahir || '');
  const [pekerjaan, setPekerjaan] = useState(currentMember.pekerjaan || '');
  const [wilayah, setWilayah] = useState<WilayahKoperasi>(currentMember.wilayah || 'Cengkareng');
  const [alamatLengkap, setAlamatLengkap] = useState(currentMember.alamatLengkap || '');
  const [rt, setRt] = useState(currentMember.rt || '');
  const [rw, setRw] = useState(currentMember.rw || '');
  const [kelurahan, setKelurahan] = useState(currentMember.kelurahan || '');
  const [kecamatan, setKecamatan] = useState(currentMember.kecamatan || '');
  const [kota, setKota] = useState(currentMember.kota || 'Jakarta Barat');
  const [provinsi, setProvinsi] = useState(currentMember.provinsi || 'DKI Jakarta');
  const [kodePos, setKodePos] = useState(currentMember.kodePos || '');
  const [namaBank, setNamaBank] = useState(currentMember.bankPribadi?.namaBank || 'Bank Central Asia (BCA)');
  const [nomorRekeningBank, setNomorRekeningBank] = useState(
    currentMember.bankPribadi?.nomorRekening && currentMember.bankPribadi.nomorRekening !== '-'
      ? currentMember.bankPribadi.nomorRekening
      : ''
  );
  const [atasNamaBank, setAtasNamaBank] = useState(
    currentMember.bankPribadi?.atasNama && currentMember.bankPribadi.atasNama !== '-'
      ? currentMember.bankPribadi.atasNama
      : currentMember.nama || ''
  );
  const [ktpPhotoUrl, setKtpPhotoUrl] = useState(
    existingData?.ktpPhotoUrl || currentMember.ktpPhotoUrl || ''
  );
  const [isUploadingKtp, setIsUploadingKtp] = useState(false);

  // Step 2: Tabungan Pokok & Kewajiban Bulanan
  const [skemaPokok, setSkemaPokok] = useState<'lunas' | 'cicil'>(
    existingData?.skemaPokok || 'lunas'
  );
  const [nominalCicilanAwal, setNominalCicilanAwal] = useState<string>(
    String(Math.round(cfg.nominalPokok / 2))
  );
  const [kewajibanBulanan, setKewajibanBulanan] = useState<60000 | 100000>(
    existingData?.kewajibanBulanan === 100000 ? 100000 : 60000
  );
  const [buktiPokokUrl, setBuktiPokokUrl] = useState('');
  const [catatanPokok, setCatatanPokok] = useState('');
  const [isUploadingBukti, setIsUploadingBukti] = useState(false);

  // Step 3: Persetujuan & Tanda Tangan Digital
  const [setujuSyarat, setSetujuSyarat] = useState(false);
  const [tandaTanganUrl, setTandaTanganUrl] = useState('');

  // Form feedback
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Cicilan lanjutan (setelah terdaftar, jika sisa pokok > 0)
  const [nextCicilanNominal, setNextCicilanNominal] = useState<string>('');
  const [nextCicilanBuktiUrl, setNextCicilanBuktiUrl] = useState('');
  const [nextCicilanCatatan, setNextCicilanCatatan] = useState('');
  const [isUploadingNextBukti, setIsUploadingNextBukti] = useState(false);
  const [isSubmittingNextCicilan, setIsSubmittingNextCicilan] = useState(false);

  // QRIS reveal & dynamic generator state (mengikuti pola tombol "Tampilkan QRIS")
  const [isQrisOpen, setIsQrisOpen] = useState(false);
  const [qrisContextNominal, setQrisContextNominal] = useState(0);
  const [qrisRef, setQrisRef] = useState(() =>
    generateSingleUseQrisRef(state.profile?.qrisDinamisConfig?.refPrefix || 'HWS')
  );
  const [qrisCreatedAtMs, setQrisCreatedAtMs] = useState(() => Date.now());
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [dynamicQrData, setDynamicQrData] = useState<{
    qrDataUrl: string;
    dynamicPayload: string;
    merchantName: string;
    merchantCity: string;
    nmid: string;
    nominal: number;
  } | null>(null);
  const [isGeneratingQr, setIsGeneratingQr] = useState(false);
  const [qrError, setQrError] = useState('');
  const [qrTrigger, setQrTrigger] = useState(0);

  const qrisDinamisCfg = state.profile?.qrisDinamisConfig;
  const staticQrisImage = state.profile?.qrisImageUrl || '';
  const isDynamicQrisActive = Boolean(
    qrisDinamisCfg?.enabled && (qrisDinamisCfg?.staticPayload || staticQrisImage)
  );
  const qrisExpiresAtMs = qrisCreatedAtMs + QRIS_EXPIRY_MS;
  const qrisRemainingMs = Math.max(0, qrisExpiresAtMs - nowMs);
  const isQrisExpiredNow = isQrisOpen && isQrisExpired(qrisExpiresAtMs, qrisCreatedAtMs, nowMs);

  const formatClockWib = (ms: number) => {
    try {
      const t = new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(new Date(ms));
      return `${t.replace('.', ':')} WIB`;
    } catch {
      return getWibTimeStr(new Date(ms), false) + ' WIB';
    }
  };
  const countdownText = (() => {
    const totalSec = Math.floor(qrisRemainingMs / 1000);
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const p = (n: number) => String(n).padStart(2, '0');
    return hrs > 0 ? `${p(hrs)}:${p(mins)}:${p(secs)}` : `${p(mins)}:${p(secs)}`;
  })();

  const nominalBayarAwal =
    skemaPokok === 'lunas'
      ? cfg.nominalPokok
      : Math.round(Number(nominalCicilanAwal) || 0);

  const handleOpenQrisForNominal = (amount: number) => {
    if (!amount || amount < 1000) {
      setQrError('Masukkan nominal pembayaran minimal Rp 1.000 terlebih dahulu.');
      return;
    }
    const freshNow = Date.now();
    setQrError('');
    setQrisContextNominal(amount);
    setQrisRef(generateSingleUseQrisRef(qrisDinamisCfg?.refPrefix || 'HWS'));
    setQrisCreatedAtMs(freshNow);
    setNowMs(freshNow);
    setDynamicQrData(null);
    setIsQrisOpen(true);
    setQrTrigger((c) => c + 1);
  };

  useEffect(() => {
    if (!isQrisOpen) return;
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [isQrisOpen]);

  useEffect(() => {
    if (!isQrisOpen || !isDynamicQrisActive || qrisContextNominal < 1000 || isQrisExpiredNow) {
      setDynamicQrData(null);
      setIsGeneratingQr(false);
      return;
    }
    let cancelled = false;
    setIsGeneratingQr(true);
    setQrError('');
    const timer = setTimeout(async () => {
      try {
        const res = await fetch('/api/qris/ai-convert-dynamic', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            target: 'setoran',
            nominal: qrisContextNominal,
            referenceId: qrisRef,
            singleUse: true,
            staticPayload: qrisDinamisCfg?.staticPayload || undefined,
            feeType: qrisDinamisCfg?.feeType,
            feeValue: qrisDinamisCfg?.feeValue,
            customMerchantName: qrisDinamisCfg?.merchantName || undefined,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) throw new Error(data?.error || 'Gagal membuat QRIS dinamis.');
        setDynamicQrData({
          qrDataUrl: data.qrDataUrl,
          dynamicPayload: data.dynamicPayload,
          merchantName: data.merchantName || state.profile.nama,
          merchantCity: data.merchantCity || '',
          nmid: data.nmid || '',
          nominal: data.nominal || qrisContextNominal,
        });
      } catch {
        if (cancelled) return;
        try {
          let localStatic = qrisDinamisCfg?.staticPayload || '';
          if (!localStatic && staticQrisImage) {
            localStatic = (await decodeQrisFromImageClient(staticQrisImage)) || '';
          }
          if (!localStatic) throw new Error('QRIS belum tersedia.');
          const converted = convertStaticToDynamicQris(localStatic, qrisContextNominal, {
            feeType: qrisDinamisCfg?.feeType || 'none',
            feeValue: qrisDinamisCfg?.feeValue || 0,
            referenceId: qrisRef,
            customMerchantName: qrisDinamisCfg?.merchantName || undefined,
          });
          const qrDataUrl = await generateQrCodeDataUrl(converted.dynamicPayload);
          if (cancelled) return;
          setDynamicQrData({
            qrDataUrl,
            dynamicPayload: converted.dynamicPayload,
            merchantName: converted.merchantName || state.profile.nama,
            merchantCity: converted.merchantCity || '',
            nmid: converted.nmid || '',
            nominal: converted.nominal,
          });
        } catch (err: any) {
          if (!cancelled) {
            setDynamicQrData(null);
            setQrError(err?.message || 'Gagal menyiapkan QRIS dinamis.');
          }
        }
      } finally {
        if (!cancelled) setIsGeneratingQr(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isQrisOpen, isDynamicQrisActive, qrisContextNominal, qrisRef, qrTrigger, isQrisExpiredNow]);

  const handleDownloadQris = async () => {
    try {
      let url = '';
      if (dynamicQrData && qrisContextNominal > 0) {
        url = await generateDynamicQrisPosterJpg({
          dynamicPayload: dynamicQrData.dynamicPayload,
          merchantName: dynamicQrData.merchantName || state.profile.nama,
          merchantCity: dynamicQrData.merchantCity,
          nmid: dynamicQrData.nmid,
          nominal: dynamicQrData.nominal,
          headerTitle: 'QRIS TABUNGAN POKOK ANGGOTA TETAP',
          validFromMs: qrisCreatedAtMs,
          validUntilMs: qrisExpiresAtMs,
          qrisRefId: qrisRef,
        });
      } else if (staticQrisImage) {
        url = await generateStaticQrisPosterJpg({
          imageUrl: staticQrisImage,
          merchantName: state.profile.nama || 'KOPERASI HWS',
          nominal: qrisContextNominal,
          headerTitle: 'QRIS TABUNGAN POKOK ANGGOTA TETAP',
          validFromMs: qrisCreatedAtMs,
          validUntilMs: qrisExpiresAtMs,
          qrisRefId: qrisRef,
        });
      }
      if (!url) return;
      const a = document.createElement('a');
      a.href = url;
      a.download = `QRIS-Pokok-Anggota-Tetap-${qrisContextNominal}.jpg`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch {
      if (staticQrisImage) {
        const a = document.createElement('a');
        a.href = staticQrisImage;
        a.download = `QRIS-Koperasi-HWS.jpg`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }
    }
  };

  const handleUploadImage = async (
    file: File | undefined,
    folder: string,
    setBusy: (b: boolean) => void,
    onDone: (url: string) => void
  ) => {
    if (!file) return;
    setErrorMsg('');
    setBusy(true);
    try {
      const compressed = await processProofImageFile(file);
      const url = await uploadToCloudStorage(compressed, { folder });
      onDone(url || compressed);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal mengunggah file gambar.');
    } finally {
      setBusy(false);
    }
  };

  const renderedSyarat = renderAnggotaTetapTemplate(cfg.isiSyaratKetentuan, {
    ...currentMember,
    nama,
    nik,
    whatsapp,
    email,
    wilayah,
    alamatLengkap,
    rt,
    rw,
    kelurahan,
    kecamatan,
    kota,
    provinsi,
    kodePos,
  }, {
    nominalPokok: cfg.nominalPokok,
    maxBulanCicilanPokok: cfg.maxBulanCicilanPokok,
    kewajibanBulanan,
  });

  const renderedPernyataan = renderAnggotaTetapTemplate(cfg.isiSuratPernyataan, {
    ...currentMember,
    nama,
    nik,
    whatsapp,
    email,
    wilayah,
    alamatLengkap,
    rt,
    rw,
    kelurahan,
    kecamatan,
    kota,
    provinsi,
    kodePos,
  }, {
    nominalPokok: cfg.nominalPokok,
    maxBulanCicilanPokok: cfg.maxBulanCicilanPokok,
    kewajibanBulanan,
  });

  const validateStep1 = () => {
    if (!nama.trim() || nama.trim().length < 3) return 'Nama lengkap wajib diisi minimal 3 karakter.';
    if (!/^\d{16}$/.test(nik.trim())) return 'NIK wajib 16 digit angka sesuai KTP.';
    if (!whatsapp.trim() || whatsapp.replace(/\D/g, '').length < 9) return 'Nomor WhatsApp wajib diisi dengan benar.';
    if (!alamatLengkap.trim()) return 'Alamat lengkap domisili wajib diisi.';
    if (!kelurahan.trim() || !kecamatan.trim()) return 'Kelurahan dan Kecamatan wajib diisi.';
    if (!ktpPhotoUrl) return 'Foto KTP wajib diunggah sebelum melanjutkan ke langkah berikutnya.';
    return '';
  };

  const validateStep2 = () => {
    if (skemaPokok === 'cicil') {
      if (nominalBayarAwal < 20000 || nominalBayarAwal >= cfg.nominalPokok) {
        return `Nominal cicilan pertama harus antara Rp 20.000 sampai ${formatRupiah(cfg.nominalPokok - 1000)}.`;
      }
    }
    if (!buktiPokokUrl) {
      return 'Bukti pembayaran Tabungan Pokok wajib diunggah sebelum melanjutkan.';
    }
    return '';
  };

  const handleNextStep = () => {
    setErrorMsg('');
    if (step === 1) {
      const err = validateStep1();
      if (err) {
        setErrorMsg(err);
        return;
      }
      setStep(2);
      setIsQrisOpen(false);
    } else if (step === 2) {
      const err = validateStep2();
      if (err) {
        setErrorMsg(err);
        return;
      }
      setStep(3);
    }
  };

  const handleSubmitRegistration = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    const err1 = validateStep1();
    if (err1) {
      setStep(1);
      setErrorMsg(err1);
      return;
    }
    const err2 = validateStep2();
    if (err2) {
      setStep(2);
      setErrorMsg(err2);
      return;
    }
    if (!setujuSyarat) {
      setErrorMsg('Anda wajib mencentang kotak persetujuan Syarat & Ketentuan serta Surat Pernyataan.');
      return;
    }
    if (!tandaTanganUrl) {
      setErrorMsg('Anda wajib menandatangani secara digital pada kotak tanda tangan.');
      return;
    }

    setIsSubmitting(true);
    try {
      const now = new Date();
      const nowIso = now.toISOString();
      const tgl = getWibDateStr(now);
      const jam = getWibTimeStr(now, false);
      const uploadedSignature = await uploadToCloudStorage(tandaTanganUrl, {
        folder: 'anggota_tetap_ttd',
      });

      const firstCicilan: AnggotaTetapCicilan = {
        id: `atp-cicil-${Date.now()}`,
        tanggal: tgl,
        jam,
        nominal: nominalBayarAwal,
        metode: 'qris',
        buktiTransferUrl: buktiPokokUrl,
        catatan:
          catatanPokok.trim() ||
          (skemaPokok === 'lunas'
            ? 'Pelunasan Tabungan Pokok Anggota Tetap'
            : `Cicilan ke-1 Tabungan Pokok Anggota Tetap (Maks. ${cfg.maxBulanCicilanPokok} bulan)`),
        status: 'pending',
        createdAt: nowIso,
      };

      const deadlineIso = addMonthsIso(nowIso, cfg.maxBulanCicilanPokok);

      await updateState((prev) => ({
        ...prev,
        members: (prev.members || []).map((m) => {
          if (m.id !== currentMember.id) return m;
          return {
            ...m,
            nama: nama.trim(),
            nik: nik.trim(),
            whatsapp: whatsapp.trim(),
            email: email.trim(),
            jenisKelamin,
            tanggalLahir,
            pekerjaan: pekerjaan.trim(),
            wilayah,
            alamatLengkap: alamatLengkap.trim(),
            rt: rt.trim(),
            rw: rw.trim(),
            kelurahan: kelurahan.trim(),
            kecamatan: kecamatan.trim(),
            kota: kota.trim(),
            provinsi: provinsi.trim(),
            kodePos: kodePos.trim(),
            ktpPhotoUrl,
            bankPribadi: {
              namaBank: namaBank.trim() || m.bankPribadi?.namaBank || 'Bank Central Asia (BCA)',
              nomorRekening: nomorRekeningBank.trim() || m.bankPribadi?.nomorRekening || '-',
              atasNama: atasNamaBank.trim() || nama.trim(),
            },
            anggotaTetap: {
              status: 'pending',
              accessEnabledByAdmin: m.anggotaTetap?.accessEnabledByAdmin,
              accessUpdatedBy: m.anggotaTetap?.accessUpdatedBy,
              accessUpdatedAt: m.anggotaTetap?.accessUpdatedAt,
              skemaPokok,
              targetPokok: cfg.nominalPokok,
              tabunganPokokTerbayar: m.anggotaTetap?.tabunganPokokTerbayar || 0,
              cicilanDeadlineAt: deadlineIso,
              cicilanPokok: [firstCicilan, ...(m.anggotaTetap?.cicilanPokok || [])],
              kewajibanBulanan,
              ktpPhotoUrl,
              setujuSyarat: true,
              setujuPada: nowIso,
              tandaTanganUrl: uploadedSignature || tandaTanganUrl,
              syaratSnapshot: renderedSyarat,
              pernyataanSnapshot: renderedPernyataan,
              submittedAt: nowIso,
              alasanTolak: undefined,
              updatedAt: nowIso,
            },
            updatedAt: nowIso,
          };
        }),
        auditLogs: [
          createAuditLog(
            { id: currentMember.id, nama: nama.trim(), role: 'admin_read' } as any,
            'Pengajuan Anggota Tetap',
            `Anggota ${nama.trim()} (${currentMember.nomorRekening}) mengajukan pendaftaran Anggota Tetap • Pokok ${skemaPokok === 'lunas' ? 'Lunas' : 'Cicil'} ${formatRupiah(nominalBayarAwal)} • Kewajiban ${formatRupiah(kewajibanBulanan)}/bln`
          ),
          ...(prev.auditLogs || []),
        ],
      }));

      try {
        await sendRealtimeNotification({
          recipientId: 'admin',
          title: '📋 Pengajuan Anggota Tetap Baru',
          body: `${nama.trim()} mengajukan menjadi Anggota Tetap (Pokok ${formatRupiah(nominalBayarAwal)}, Kewajiban ${formatRupiah(kewajibanBulanan)}/bln).`,
          type: 'info',
          data: { url: '/?setting=anggota_tetap', subModal: 'anggota_tetap', memberId: currentMember.id },
        });
      } catch {}

      setIsReapplying(false);
      setIsQrisOpen(false);
      setSuccessMsg(
        'Pengajuan Anggota Tetap berhasil dikirim! Pengurus Koperasi akan segera memverifikasi biodata, foto KTP, tanda tangan digital, dan bukti pembayaran Tabungan Pokok Anda.'
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal mengirim pengajuan Anggota Tetap.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmitNextCicilan = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    const amt = Math.round(Number(nextCicilanNominal) || 0);
    if (amt < 10000) {
      setErrorMsg('Nominal cicilan minimal Rp 10.000.');
      return;
    }
    if (amt > pokokSummary.sisa) {
      setErrorMsg(`Nominal melebihi sisa Tabungan Pokok (${formatRupiah(pokokSummary.sisa)}).`);
      return;
    }
    if (!nextCicilanBuktiUrl) {
      setErrorMsg('Silakan upload bukti pembayaran cicilan terlebih dahulu.');
      return;
    }
    setIsSubmittingNextCicilan(true);
    try {
      const now = new Date();
      const nowIso = now.toISOString();
      const newCicil: AnggotaTetapCicilan = {
        id: `atp-cicil-${Date.now()}`,
        tanggal: getWibDateStr(now),
        jam: getWibTimeStr(now, false),
        nominal: amt,
        metode: 'qris',
        buktiTransferUrl: nextCicilanBuktiUrl,
        catatan: nextCicilanCatatan.trim() || 'Cicilan lanjutan Tabungan Pokok Anggota Tetap',
        status: 'pending',
        createdAt: nowIso,
      };
      await updateState((prev) => ({
        ...prev,
        members: (prev.members || []).map((m) => {
          if (m.id !== currentMember.id || !m.anggotaTetap) return m;
          return {
            ...m,
            anggotaTetap: {
              ...m.anggotaTetap,
              cicilanPokok: [newCicil, ...(m.anggotaTetap.cicilanPokok || [])],
              updatedAt: nowIso,
            },
            updatedAt: nowIso,
          };
        }),
        auditLogs: [
          createAuditLog(
            { id: currentMember.id, nama: currentMember.nama, role: 'admin_read' } as any,
            'Cicilan Pokok Anggota Tetap',
            `${currentMember.nama} mengirim bukti cicilan Tabungan Pokok sebesar ${formatRupiah(amt)}`
          ),
          ...(prev.auditLogs || []),
        ],
      }));
      try {
        await sendRealtimeNotification({
          recipientId: 'admin',
          title: '💰 Cicilan Pokok Anggota Tetap',
          body: `${currentMember.nama} mengirim bukti cicilan Tabungan Pokok sebesar ${formatRupiah(amt)}.`,
          type: 'setoran_baru',
          data: { url: '/?setting=anggota_tetap', subModal: 'anggota_tetap', memberId: currentMember.id },
        });
      } catch {}
      setNextCicilanNominal('');
      setNextCicilanBuktiUrl('');
      setNextCicilanCatatan('');
      setIsQrisOpen(false);
      setSuccessMsg('Bukti cicilan Tabungan Pokok berhasil dikirim dan menunggu verifikasi pengurus.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal mengirim cicilan Tabungan Pokok.');
    } finally {
      setIsSubmittingNextCicilan(false);
    }
  };

  const handlePrintSuratPernyataan = () => {
    const html = buildSuratPernyataanPrintHtml(currentMember, cfg, state);
    printDocumentHtml(`Surat Pernyataan Anggota Tetap - ${currentMember.nama}`, html);
  };

  const renderQrisSection = (amount: number) => (
    <div className="space-y-3">
      <button
        type="button"
        onClick={() => (isQrisOpen && qrisContextNominal === amount ? setIsQrisOpen(false) : handleOpenQrisForNominal(amount))}
        className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-[#06382b] to-[#0b5642] hover:brightness-110 text-white font-extrabold text-xs sm:text-sm flex items-center justify-between gap-3 shadow-md transition-all cursor-pointer"
      >
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
            <QrCode className="w-4 h-4 text-amber-300" />
          </div>
          <div className="text-left">
            <div>Tampilkan QRIS</div>
            <div className="text-[10px] font-normal text-emerald-100/85">
              Klik untuk menampilkan barcode QRIS nominal {formatRupiah(amount)} & unduhan
            </div>
          </div>
        </div>
        <span className="text-[11px] bg-amber-300 text-[#07261e] font-black px-2.5 py-1 rounded-xl shrink-0">
          {isQrisOpen && qrisContextNominal === amount ? 'Tutup' : 'Buka QRIS'}
        </span>
      </button>

      {qrError && (
        <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-semibold">
          {qrError}
        </div>
      )}

      {isQrisOpen && (
        <div className="p-4 rounded-2xl bg-white border border-[#082d23]/20 shadow-sm space-y-3 text-center">
          <div className="flex flex-wrap items-center justify-between gap-2 text-left bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
            <div>
              <div className="text-[10px] font-bold uppercase text-amber-800">Nominal Pembayaran QRIS</div>
              <div className="text-base font-black font-mono text-[#07261e]">{formatRupiah(qrisContextNominal)}</div>
            </div>
            <div className="text-right">
              <div className="text-[10px] font-bold uppercase text-amber-800">
                {isQrisExpiredNow ? 'QRIS Kedaluwarsa' : 'Sisa Waktu Berlaku'}
              </div>
              <div className={`text-sm font-mono font-black ${isQrisExpiredNow ? 'text-rose-600' : 'text-amber-900'}`}>
                {isQrisExpiredNow ? '00:00' : countdownText}
              </div>
              <div className="text-[10px] text-amber-700 font-semibold">
                {formatClockWib(qrisCreatedAtMs)} s/d {formatClockWib(qrisExpiresAtMs)}
              </div>
            </div>
          </div>

          {isQrisExpiredNow ? (
            <button
              type="button"
              onClick={() => handleOpenQrisForNominal(amount)}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Buat QRIS Baru
            </button>
          ) : isGeneratingQr ? (
            <div className="py-8 flex flex-col items-center gap-2 text-xs text-slate-600">
              <div className="hws-dual-ring-sm" />
              <span>Menyiapkan barcode QRIS...</span>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3">
              {dynamicQrData?.qrDataUrl ? (
                <img
                  src={dynamicQrData.qrDataUrl}
                  alt="QRIS Pembayaran Anggota Tetap"
                  className="w-56 h-56 object-contain rounded-xl border border-slate-200 p-2 bg-white"
                />
              ) : staticQrisImage ? (
                <img
                  src={staticQrisImage}
                  alt="QRIS Koperasi HWS"
                  className="w-56 h-56 object-contain rounded-xl border border-slate-200 p-2 bg-white"
                />
              ) : (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
                  Gambar QRIS koperasi belum diatur oleh pengurus.
                </div>
              )}

              {(dynamicQrData?.qrDataUrl || staticQrisImage) && (
                <button
                  type="button"
                  onClick={handleDownloadQris}
                  className="px-4 py-2 rounded-xl bg-[#072a21] hover:brightness-110 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{dynamicQrData ? 'Unduh QRIS Dinamis (JPG)' : 'Unduh QRIS (JPG)'}</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );

  // ================= VIEW 1: LOCKED =================
  if (!accessInfo.unlocked) {
    return (
      <div className="max-w-2xl mx-auto space-y-4">
        <div className="hws-glass-card rounded-3xl p-6 sm:p-8 text-center space-y-4 border border-amber-200">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-amber-100 border border-amber-300 text-amber-700 flex items-center justify-center shadow-inner">
            <Lock className="w-8 h-8" />
          </div>
          <h2 className="text-lg sm:text-xl font-black text-[#07261e]">
            Pendaftaran Anggota Tetap Belum Terbuka
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed max-w-md mx-auto">
            {accessInfo.label}
          </p>
          <div className="p-4 rounded-2xl bg-emerald-50/80 border border-emerald-200 text-left text-xs text-emerald-900 space-y-1.5">
            <div className="font-extrabold">Syarat Membuka Akses Menu 11:</div>
            <div>• Anda sudah terdaftar sebagai anggota Koperasi HWS.</div>
            <div>• Aktif berkoperasi (memiliki simpanan / setoran disetujui), <b>atau</b></div>
            <div>• Tombol diaktifkan langsung oleh <b>Super Admin, Admin Write, atau Admin Approval</b>.</div>
          </div>
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={onBackToDashboard}
              className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
            >
              Kembali ke Dashboard
            </button>
            <button
              type="button"
              onClick={onGoToSetoran}
              className="px-4 py-2.5 rounded-xl hws-navy-pattern-header text-white font-extrabold text-xs cursor-pointer"
            >
              Mulai Setor Tabungan
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-4">
      {/* Header Banner */}
      <div className="hws-navy-pattern-header rounded-3xl p-4 sm:p-5 text-white shadow-xl border border-white/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-white/15 border border-white/25 text-amber-300 flex items-center justify-center shrink-0">
            <Award className="w-6 h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-lg font-black">Anggota Tetap Koperasi HWS</h2>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                  isTetapAktif
                    ? 'bg-emerald-400 text-[#07261e]'
                    : existingData?.status === 'pending'
                    ? 'bg-amber-300 text-[#07261e]'
                    : existingData?.status === 'ditolak'
                    ? 'bg-rose-400 text-white'
                    : 'bg-white/20 text-white'
                }`}
              >
                {isTetapAktif
                  ? 'Aktif Anggota Tetap'
                  : existingData?.status === 'pending'
                  ? 'Menunggu Verifikasi'
                  : existingData?.status === 'ditolak'
                  ? 'Ditolak'
                  : 'Pendaftaran Terbuka'}
              </span>
            </div>
            <p className="text-[11px] sm:text-xs text-emerald-100/85 mt-0.5">
              Tabungan Pokok {formatRupiah(cfg.nominalPokok)} (maks. cicil {cfg.maxBulanCicilanPokok} bulan) •{' '}
              {isTetapAktif || existingData?.kewajibanBulanan
                ? `Kewajiban disepakati: ${formatRupiah(existingData?.kewajibanBulanan || 60000)} / bulan`
                : 'Kewajiban Rp 60.000 / Rp 100.000 per bulan'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onBackToDashboard}
          className="self-start sm:self-auto px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center gap-1.5 border border-white/20 cursor-pointer shrink-0"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Dashboard</span>
        </button>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-2xl bg-rose-50 border border-rose-300 text-rose-800 text-xs font-bold flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs font-bold flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* ================= VIEW 2: FORM PENDAFTARAN 3 LANGKAH ================= */}
      {showForm ? (
        <div className="hws-glass-card rounded-3xl p-4 sm:p-6 space-y-5">
          {/* Stepper */}
          <div className="grid grid-cols-3 gap-2">
            {[
              { n: 1, label: 'Biodata & KTP' },
              { n: 2, label: 'Pokok & Kewajiban' },
              { n: 3, label: 'Syarat & Tanda Tangan' },
            ].map((s) => (
              <button
                key={s.n}
                type="button"
                onClick={() => {
                  if (s.n < step) setStep(s.n as 1 | 2 | 3);
                }}
                className={`p-2.5 rounded-2xl border text-left transition-all flex items-center gap-2 ${
                  step === s.n
                    ? 'hws-navy-pattern-header text-white border-white/20 shadow-md'
                    : step > s.n
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-900 cursor-pointer'
                    : 'bg-white/70 border-slate-200 text-slate-500'
                }`}
              >
                <span
                  className={`w-6 h-6 rounded-full text-[11px] font-black flex items-center justify-center shrink-0 ${
                    step === s.n
                      ? 'bg-amber-300 text-[#07261e]'
                      : step > s.n
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {step > s.n ? '✓' : s.n}
                </span>
                <span className="text-[11px] sm:text-xs font-extrabold leading-tight truncate">
                  {s.label}
                </span>
              </button>
            ))}
          </div>

          {/* STEP 1 */}
          {step === 1 && (
            <div className="space-y-4 text-xs">
              <div className="border-b border-slate-200 pb-2">
                <h3 className="text-sm font-black text-[#07261e]">
                  Langkah 1: Lengkapi Biodata & Upload Foto KTP
                </h3>
                <p className="text-[11px] text-slate-600">
                  Data otomatis diambil dari akun terdaftar Anda. Mohon periksa & lengkapi seluruh kolom bertanda *.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[#07261e] mb-1">Nama Lengkap (Sesuai KTP) *</label>
                  <input value={nama} onChange={(e) => setNama(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#082d23]/30" />
                </div>
                <div>
                  <label className="block font-bold text-[#07261e] mb-1">NIK (16 Digit) *</label>
                  <input value={nik} maxLength={16} onChange={(e) => setNik(e.target.value.replace(/\D/g, ''))} className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300 font-mono focus:outline-none focus:ring-2 focus:ring-[#082d23]/30" />
                </div>
                <div>
                  <label className="block font-bold text-[#07261e] mb-1">No. WhatsApp Aktif *</label>
                  <input value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#082d23]/30" />
                </div>
                <div>
                  <label className="block font-bold text-[#07261e] mb-1">Email</label>
                  <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#082d23]/30" />
                </div>
                <div>
                  <label className="block font-bold text-[#07261e] mb-1">Jenis Kelamin</label>
                  <select value={jenisKelamin} onChange={(e) => setJenisKelamin(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300">
                    <option value="Laki-laki">Laki-laki</option>
                    <option value="Perempuan">Perempuan</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-[#07261e] mb-1">Tanggal Lahir</label>
                  <input type="date" value={tanggalLahir} onChange={(e) => setTanggalLahir(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-[#07261e] mb-1">Pekerjaan / Usaha</label>
                  <input value={pekerjaan} onChange={(e) => setPekerjaan(e.target.value)} placeholder="Contoh: Wirausaha" className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-[#07261e] mb-1">Wilayah / KCP *</label>
                  <select value={wilayah} onChange={(e) => setWilayah(e.target.value as WilayahKoperasi)} className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300">
                    {WILAYAH_LIST.map((w) => (
                      <option key={w} value={w}>{w}</option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-bold text-[#07261e] mb-1">Alamat Lengkap Domisili *</label>
                  <textarea rows={2} value={alamatLengkap} onChange={(e) => setAlamatLengkap(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300" />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block font-bold text-[#07261e] mb-1">RT</label>
                    <input value={rt} onChange={(e) => setRt(e.target.value)} className="w-full px-2.5 py-2 rounded-xl bg-white border border-slate-300" />
                  </div>
                  <div>
                    <label className="block font-bold text-[#07261e] mb-1">RW</label>
                    <input value={rw} onChange={(e) => setRw(e.target.value)} className="w-full px-2.5 py-2 rounded-xl bg-white border border-slate-300" />
                  </div>
                  <div>
                    <label className="block font-bold text-[#07261e] mb-1">Kode Pos</label>
                    <input value={kodePos} onChange={(e) => setKodePos(e.target.value)} className="w-full px-2.5 py-2 rounded-xl bg-white border border-slate-300" />
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-[#07261e] mb-1">Kelurahan *</label>
                  <input value={kelurahan} onChange={(e) => setKelurahan(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-[#07261e] mb-1">Kecamatan *</label>
                  <input value={kecamatan} onChange={(e) => setKecamatan(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-[#07261e] mb-1">Kota / Kabupaten</label>
                  <input value={kota} onChange={(e) => setKota(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-[#07261e] mb-1">Provinsi</label>
                  <input value={provinsi} onChange={(e) => setProvinsi(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-[#07261e] mb-1">Nama Bank Pribadi</label>
                  <input value={namaBank} onChange={(e) => setNamaBank(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-[#07261e] mb-1">No. Rekening Bank</label>
                  <input value={nomorRekeningBank} onChange={(e) => setNomorRekeningBank(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300 font-mono" />
                </div>
                <div>
                  <label className="block font-bold text-[#07261e] mb-1">Atas Nama Rekening</label>
                  <input value={atasNamaBank} onChange={(e) => setAtasNamaBank(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300" />
                </div>
              </div>

              {/* Upload Foto KTP */}
              <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <div className="font-extrabold text-[#07261e] text-xs">Upload Foto KTP Asli *</div>
                    <div className="text-[11px] text-slate-600">Pastikan foto KTP jelas, tidak terpotong, dan mudah terbaca.</div>
                  </div>
                  <label className="px-3.5 py-2 rounded-xl bg-[#072a21] hover:brightness-110 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer">
                    {isUploadingKtp ? <span className="hws-dual-ring-sm" aria-hidden="true" /> : <Upload className="w-3.5 h-3.5" />}
                    <span>{isUploadingKtp ? 'Mengunggah...' : ktpPhotoUrl ? 'Ganti Foto KTP' : 'Pilih Foto KTP'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleUploadImage(e.target.files?.[0], 'ktp_anggota_tetap', setIsUploadingKtp, setKtpPhotoUrl)}
                    />
                  </label>
                </div>
                {ktpPhotoUrl && (
                  <div className="rounded-xl overflow-hidden border border-emerald-300 bg-white p-2 max-w-sm">
                    <img src={ktpPhotoUrl} alt="Foto KTP" className="w-full h-44 object-contain rounded-lg" />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 2 */}
          {step === 2 && (
            <div className="space-y-4 text-xs">
              <div className="border-b border-slate-200 pb-2">
                <h3 className="text-sm font-black text-[#07261e]">
                  Langkah 2: Tabungan Pokok & Pilihan Tabungan Kewajiban Bulanan
                </h3>
                <p className="text-[11px] text-slate-600">
                  Pilih skema pembayaran Tabungan Pokok dan nominal Tabungan Kewajiban per bulan.
                </p>
              </div>

              {/* Tabungan Pokok */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="font-extrabold text-[#07261e] flex items-center gap-1.5">
                  <Wallet className="w-4 h-4 text-emerald-700" />
                  <span>Tabungan Pokok Anggota Tetap ({formatRupiah(cfg.nominalPokok)})</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSkemaPokok('lunas');
                      setIsQrisOpen(false);
                    }}
                    className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                      skemaPokok === 'lunas'
                        ? 'bg-emerald-50 border-emerald-500 ring-2 ring-emerald-200'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="font-extrabold text-[#07261e]">Lunas Sekaligus</div>
                    <div className="text-sm font-black font-mono text-emerald-700 mt-0.5">
                      {formatRupiah(cfg.nominalPokok)}
                    </div>
                    <div className="text-[10px] text-slate-600 mt-0.5">Langsung lunas dalam 1x pembayaran</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSkemaPokok('cicil');
                      setIsQrisOpen(false);
                    }}
                    className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                      skemaPokok === 'cicil'
                        ? 'bg-amber-50 border-amber-500 ring-2 ring-amber-200'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="font-extrabold text-[#07261e]">Cicil Maksimal {cfg.maxBulanCicilanPokok} Bulan</div>
                    <div className="text-sm font-black font-mono text-amber-700 mt-0.5">
                      Min. Rp 20.000
                    </div>
                    <div className="text-[10px] text-slate-600 mt-0.5">
                      Sisa wajib dilunasi maks. {cfg.maxBulanCicilanPokok} bulan sejak pendaftaran
                    </div>
                  </button>
                </div>

                {skemaPokok === 'cicil' && (
                  <div className="space-y-1.5 pt-1">
                    <label className="block font-bold text-[#07261e]">Nominal Cicilan Pertama (Rp) *</label>
                    <input
                      type="number"
                      min={20000}
                      max={cfg.nominalPokok - 1000}
                      value={nominalCicilanAwal}
                      onChange={(e) => {
                        setNominalCicilanAwal(e.target.value);
                        setIsQrisOpen(false);
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-white border border-amber-300 font-mono text-sm font-bold"
                    />
                    <div className="text-[11px] text-amber-800 font-semibold">
                      Sisa yang perlu dilunasi: <b>{formatRupiah(Math.max(0, cfg.nominalPokok - nominalBayarAwal))}</b> • Batas waktu: <b>{formatWibDateLong(addMonthsIso(new Date().toISOString(), cfg.maxBulanCicilanPokok))}</b>
                    </div>
                  </div>
                )}
              </div>

              {/* Pilihan Kewajiban Bulanan */}
              <div className="p-4 rounded-2xl bg-sky-50/70 border border-sky-200 space-y-3">
                <div className="font-extrabold text-[#07261e] flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-sky-700" />
                  <span>Pilih Tabungan Kewajiban Per Bulan *</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {[60000, 100000].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setKewajibanBulanan(val as 60000 | 100000)}
                      className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                        kewajibanBulanan === val
                          ? 'bg-sky-100 border-sky-500 ring-2 ring-sky-200'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="font-extrabold text-[#07261e]">Paket {val === 60000 ? 'Reguler' : 'Utama'}</div>
                      <div className="text-base font-black font-mono text-sky-800 mt-0.5">
                        {formatRupiah(val)} / bulan
                      </div>
                      <div className="text-[10px] text-slate-600 mt-0.5">
                        Notifikasi pengingat otomatis aktif khusus Anggota Tetap jika belum terpenuhi per bulan.
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* QRIS & Bukti Pembayaran Pokok */}
              {renderQrisSection(nominalBayarAwal)}

              <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <div className="font-extrabold text-[#07261e]">Upload Bukti Pembayaran Tabungan Pokok *</div>
                    <div className="text-[11px] text-slate-600">Screenshot/foto resi pembayaran QRIS sebesar {formatRupiah(nominalBayarAwal)}.</div>
                  </div>
                  <label className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer">
                    {isUploadingBukti ? <span className="hws-dual-ring-sm" aria-hidden="true" /> : <Upload className="w-3.5 h-3.5" />}
                    <span>{isUploadingBukti ? 'Mengunggah...' : buktiPokokUrl ? 'Ganti Bukti' : 'Upload Bukti'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleUploadImage(e.target.files?.[0], 'anggota_tetap_bukti', setIsUploadingBukti, setBuktiPokokUrl)}
                    />
                  </label>
                </div>
                {buktiPokokUrl && (
                  <img src={buktiPokokUrl} alt="Bukti Transfer Pokok" className="w-48 h-48 object-contain rounded-xl border border-slate-200 bg-slate-50 p-1" />
                )}
                <input
                  value={catatanPokok}
                  onChange={(e) => setCatatanPokok(e.target.value)}
                  placeholder="Catatan tambahan (opsional)"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs"
                />
              </div>
            </div>
          )}

          {/* STEP 3 */}
          {step === 3 && (
            <div className="space-y-4 text-xs">
              <div className="border-b border-slate-200 pb-2">
                <h3 className="text-sm font-black text-[#07261e]">
                  Langkah 3: Syarat & Ketentuan, Surat Pernyataan & Tanda Tangan Digital
                </h3>
                <p className="text-[11px] text-slate-600">
                  Baca dengan saksama, centang kotak persetujuan, lalu bubuhkan tanda tangan digital Anda.
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="font-extrabold text-[#07261e] flex items-center gap-1.5">
                  <FileText className="w-4 h-4 text-[#0b4233]" />
                  <span>{cfg.judulSyaratKetentuan}</span>
                </div>
                <div className="max-h-48 overflow-y-auto whitespace-pre-wrap text-[11px] leading-relaxed text-slate-700 bg-white p-3 rounded-xl border border-slate-200">
                  {renderedSyarat}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-emerald-50/50 border border-emerald-200 space-y-2">
                <div className="font-extrabold text-[#07261e] flex items-center gap-1.5">
                  <FileCheck2 className="w-4 h-4 text-emerald-700" />
                  <span>{cfg.judulSuratPernyataan}</span>
                </div>
                <div className="max-h-56 overflow-y-auto whitespace-pre-wrap text-[11px] leading-relaxed text-slate-800 bg-white p-3 rounded-xl border border-emerald-200 font-medium">
                  {renderedPernyataan}
                </div>
              </div>

              <label className="flex items-start gap-3 p-3.5 rounded-2xl bg-amber-50 border border-amber-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={setujuSyarat}
                  onChange={(e) => setSetujuSyarat(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#072a21] shrink-0"
                />
                <span className="text-xs font-bold text-amber-950 leading-snug">
                  Saya telah membaca, memahami, dan menyetujui seluruh Syarat & Ketentuan serta isi Surat Pernyataan Anggota Tetap Koperasi HWS di atas secara sadar dan tanpa paksaan.
                </span>
              </label>

              <SignaturePad value={tandaTanganUrl} onChange={setTandaTanganUrl} />
            </div>
          )}

          {/* Footer Navigation */}
          <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => (step === 1 ? onBackToDashboard() : setStep((step - 1) as 1 | 2 | 3))}
              className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>{step === 1 ? 'Batal' : 'Sebelumnya'}</span>
            </button>

            {step < 3 ? (
              <button
                type="button"
                onClick={handleNextStep}
                className="px-5 py-2.5 rounded-xl hws-navy-pattern-header hover:brightness-110 text-white font-black text-xs flex items-center gap-1.5 shadow-md cursor-pointer"
              >
                <span>Lanjut Langkah {step + 1}</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleSubmitRegistration}
                className="px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-white font-black text-xs flex items-center gap-2 shadow-lg cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <span className="hws-dual-ring-sm" />
                    <span>Mengirim Pengajuan...</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4" />
                    <span>Kirim Pendaftaran Anggota Tetap</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      ) : (
        /* ================= VIEW 3: STATUS / ANGGOTA TETAP AKTIF ================= */
        <div className="space-y-4">
          {existingData?.status === 'ditolak' && (
            <div className="hws-glass-card rounded-3xl p-4 sm:p-5 border border-rose-300 bg-rose-50/90 space-y-2.5">
              <div className="flex items-center gap-2 text-rose-800 font-black text-sm">
                <AlertTriangle className="w-5 h-5" />
                <span>Pengajuan Anggota Tetap Ditolak</span>
              </div>
              <p className="text-xs text-rose-800">
                Alasan: <b>{existingData.alasanTolak || 'Mohon perbaiki data / dokumen / bukti pembayaran dan ajukan kembali.'}</b>
              </p>
              <button
                type="button"
                onClick={() => {
                  setIsReapplying(true);
                  setStep(1);
                }}
                className="px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-600 text-white text-xs font-extrabold cursor-pointer"
              >
                Perbaiki & Ajukan Ulang
              </button>
            </div>
          )}

          {/* Monthly Obligation Status (Khusus Anggota Tetap Aktif) */}
          {isTetapAktif && (
            <div
              className={`hws-glass-card rounded-3xl p-4 sm:p-5 border ${
                monthlyKewajiban.isFulfilled
                  ? 'border-emerald-300 bg-emerald-50/70'
                  : 'border-amber-300 bg-amber-50/85'
              } space-y-3`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                      monthlyKewajiban.isFulfilled
                        ? 'bg-emerald-600 text-white'
                        : 'bg-amber-500 text-white'
                    }`}
                  >
                    {monthlyKewajiban.isFulfilled ? (
                      <CheckCircle2 className="w-5 h-5" />
                    ) : (
                      <AlertTriangle className="w-5 h-5" />
                    )}
                  </div>
                  <div>
                    <div className="text-xs sm:text-sm font-black text-[#07261e]">
                      Tabungan Kewajiban Bulan {monthlyKewajiban.monthLabel}
                    </div>
                    <div className="text-[11px] text-slate-700">
                      Sesuai kesepakatan pendaftaran: <b>{formatRupiah(monthlyKewajiban.target)} / bulan</b> (bisa disetor terpisah dari Zakat & Qurban)
                    </div>
                  </div>
                </div>
                {!monthlyKewajiban.isFulfilled && (
                  <button
                    type="button"
                    onClick={onGoToSetoran}
                    className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-extrabold cursor-pointer"
                  >
                    Setor Kewajiban Sekarang
                  </button>
                )}
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-xs font-bold">
                  <span className="text-slate-700">Terbayar Bulan Ini: {formatRupiah(monthlyKewajiban.paid)}</span>
                  <span className={monthlyKewajiban.isFulfilled ? 'text-emerald-700' : 'text-rose-700'}>
                    {monthlyKewajiban.isFulfilled
                      ? '✓ Lunas Bulan Ini (Kurang: Rp 0)'
                      : `Kekurangan Kewajiban Perbulan: ${formatRupiah(monthlyKewajiban.remaining)}`}
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-white/80 overflow-hidden border border-slate-200">
                  <div
                    className={`h-full transition-all ${
                      monthlyKewajiban.isFulfilled ? 'bg-emerald-500' : 'bg-amber-500'
                    }`}
                    style={{
                      width: `${Math.min(100, Math.round((monthlyKewajiban.paid / Math.max(1, monthlyKewajiban.target)) * 100))}%`,
                    }}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Tabungan Pokok Progress Card */}
          <div className="hws-glass-card rounded-3xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-sm font-black text-[#07261e]">
                  Progres Tabungan Pokok Anggota Tetap
                </h3>
                <p className="text-[11px] text-slate-600">
                  Total Wajib: {formatRupiah(pokokSummary.target)} • Skema: {existingData?.skemaPokok === 'lunas' ? 'Lunas Sekaligus' : `Cicil Maks. ${cfg.maxBulanCicilanPokok} Bulan`}
                </p>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-black ${
                  pokokSummary.isLunas
                    ? 'bg-emerald-100 text-emerald-800'
                    : pokokSummary.isOverdue
                    ? 'bg-rose-100 text-rose-800'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {pokokSummary.isLunas
                  ? '✓ LUNAS'
                  : pokokSummary.isOverdue
                  ? 'Melewati Batas 2 Bulan'
                  : `Sisa ${formatRupiah(pokokSummary.sisa)}`}
              </span>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between font-bold">
                <span>Disetujui: {formatRupiah(pokokSummary.terbayar)}</span>
                {pokokSummary.pending > 0 && (
                  <span className="text-amber-700">Menunggu Verifikasi: {formatRupiah(pokokSummary.pending)}</span>
                )}
              </div>
              <div className="h-3 w-full rounded-full bg-slate-100 overflow-hidden border border-slate-200">
                <div
                  className="h-full bg-emerald-600 transition-all"
                  style={{
                    width: `${Math.min(100, Math.round((pokokSummary.terbayar / Math.max(1, pokokSummary.target)) * 100))}%`,
                  }}
                />
              </div>
              {!pokokSummary.isLunas && pokokSummary.deadlineIso && (
                <div className="text-[11px] text-slate-600 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-amber-600" />
                  <span>
                    Batas pelunasan cicilan: <b>{formatWibDateLong(pokokSummary.deadlineIso)}</b>
                    {pokokSummary.daysLeft !== null && (
                      pokokSummary.daysLeft >= 0
                        ? ` (${pokokSummary.daysLeft} hari lagi)`
                        : ` (terlambat ${Math.abs(pokokSummary.daysLeft)} hari)`
                    )}
                  </span>
                </div>
              )}
            </div>

            {/* Riwayat Cicilan */}
            {pokokSummary.cicilanList.length > 0 && (
              <div className="space-y-2">
                <div className="text-[11px] font-black uppercase text-slate-500">
                  Riwayat Pembayaran Tabungan Pokok
                </div>
                <div className="space-y-2">
                  {pokokSummary.cicilanList.map((c) => (
                    <div
                      key={c.id}
                      className="p-3 rounded-2xl bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="font-extrabold text-[#07261e] font-mono">
                          {formatRupiah(c.nominal)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {c.tanggal} {c.jam} WIB • {c.catatan || 'Pembayaran Tabungan Pokok'}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                          c.status === 'disetujui'
                            ? 'bg-emerald-100 text-emerald-800'
                            : c.status === 'ditolak'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {c.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Form Cicilan Lanjutan */}
            {!pokokSummary.isLunas && existingData?.status !== 'ditolak' && (
              <form onSubmit={handleSubmitNextCicilan} className="pt-3 border-t border-slate-200 space-y-3 text-xs">
                <div className="font-extrabold text-[#07261e]">
                  Bayar Cicilan Lanjutan Tabungan Pokok
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-bold mb-1">Nominal Cicilan (Rp) *</label>
                    <input
                      type="number"
                      min={10000}
                      max={pokokSummary.sisa}
                      value={nextCicilanNominal}
                      onChange={(e) => {
                        setNextCicilanNominal(e.target.value);
                        setIsQrisOpen(false);
                      }}
                      placeholder={`Maks. ${pokokSummary.sisa}`}
                      className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300 font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold mb-1">Catatan (Opsional)</label>
                    <input
                      value={nextCicilanCatatan}
                      onChange={(e) => setNextCicilanCatatan(e.target.value)}
                      placeholder="Cicilan ke-2 / Pelunasan"
                      className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300"
                    />
                  </div>
                </div>

                {Number(nextCicilanNominal) >= 10000 && renderQrisSection(Math.round(Number(nextCicilanNominal)))}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{isUploadingNextBukti ? 'Mengunggah...' : nextCicilanBuktiUrl ? 'Ganti Bukti Transfer' : 'Upload Bukti Transfer *'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleUploadImage(e.target.files?.[0], 'anggota_tetap_bukti', setIsUploadingNextBukti, setNextCicilanBuktiUrl)}
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={isSubmittingNextCicilan}
                    className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-white font-extrabold text-xs inline-flex items-center gap-2 cursor-pointer"
                  >
                    {isSubmittingNextCicilan && <span className="hws-dual-ring-sm" />}
                    <span>Kirim Cicilan</span>
                  </button>
                </div>
                {nextCicilanBuktiUrl && (
                  <img src={nextCicilanBuktiUrl} alt="Bukti Cicilan" className="w-40 h-40 object-contain rounded-xl border border-slate-200 bg-white p-1" />
                )}
              </form>
            )}
          </div>

          {/* Dokumen KTP & Surat Pernyataan */}
          <div className="hws-glass-card rounded-3xl p-4 sm:p-5 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-black text-[#07261e] flex items-center gap-1.5">
                <UserCheck className="w-4 h-4 text-emerald-700" />
                <span>Dokumen & Tanda Tangan Digital Terverifikasi</span>
              </div>
              <button
                type="button"
                onClick={handlePrintSuratPernyataan}
                className="px-3.5 py-2 rounded-xl hws-navy-pattern-header text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Cetak / Unduh Surat Pernyataan</span>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {existingData?.ktpPhotoUrl && (
                <div className="p-2.5 rounded-2xl bg-white border border-slate-200 space-y-1">
                  <div className="font-bold text-slate-600">Foto KTP</div>
                  <img src={existingData.ktpPhotoUrl} alt="Foto KTP" className="w-full h-36 object-contain rounded-lg bg-slate-50" />
                </div>
              )}
              {existingData?.tandaTanganUrl && (
                <div className="p-2.5 rounded-2xl bg-white border border-slate-200 space-y-1">
                  <div className="font-bold text-slate-600">Tanda Tangan Digital</div>
                  <img src={existingData.tandaTanganUrl} alt="Tanda Tangan Digital" className="w-full h-36 object-contain rounded-lg bg-slate-50" />
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
