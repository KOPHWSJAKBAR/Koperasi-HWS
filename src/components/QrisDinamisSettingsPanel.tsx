import React, { useState, useEffect } from 'react';
import { AppState, AdminUser, QrisDinamisConfig } from '../types';
import { applyAuthoritativeServerState, formatRupiah } from '../lib/storage';
import { parseQrisMetadata } from '../lib/qris';
import {
  decodeQrisFromImageClient,
  fileToDataUrl,
  generateDynamicQrisPosterJpg,
} from '../lib/qrisClient';
import {
  QrCode,
  Sparkles,
  Upload,
  Check,
  AlertTriangle,
  RefreshCw,
  Download,
  ShieldCheck,
  X,
  CheckCircle2,
  Sliders,
} from 'lucide-react';

interface QrisDinamisSettingsPanelProps {
  state: AppState;
  updateState: (updater: (prev: AppState) => AppState) => Promise<void>;
  currentAdmin: AdminUser;
  onCloseMobile?: () => void;
}

export const QrisDinamisSettingsPanel: React.FC<QrisDinamisSettingsPanelProps> = ({
  state,
  updateState,
  currentAdmin,
  onCloseMobile,
}) => {
  const existingCfg = state.profile?.qrisDinamisConfig;

  const [enabled, setEnabled] = useState<boolean>(Boolean(existingCfg?.enabled));
  const [staticPayload, setStaticPayload] = useState<string>(existingCfg?.staticPayload || '');
  const [qrisPreviewImage, setQrisPreviewImage] = useState<string>(state.profile?.qrisImageUrl || '');
  const [merchantName, setMerchantName] = useState<string>(
    existingCfg?.merchantName || state.profile?.nama || 'KOPERASI HWS'
  );
  const [merchantCity, setMerchantCity] = useState<string>(existingCfg?.merchantCity || 'JAKARTA');
  const [nmid, setNmid] = useState<string>(existingCfg?.nmid || '');
  const [acquirerName, setAcquirerName] = useState<string>(existingCfg?.acquirerName || '');
  const [customHeaderTitle, setCustomHeaderTitle] = useState<string>(
    existingCfg?.customHeaderTitle || 'QRIS DINAMIS RESMI KOPERASI HWS'
  );
  const [feeType, setFeeType] = useState<'none' | 'fixed' | 'percent'>(existingCfg?.feeType || 'none');
  const [feeValue, setFeeValue] = useState<string>(String(existingCfg?.feeValue || 0));
  const [includeRefTag62, setIncludeRefTag62] = useState<boolean>(Boolean(existingCfg?.includeRefTag62));
  const [refPrefix, setRefPrefix] = useState<string>(existingCfg?.refPrefix || 'HWS');
  const [applyToSedekah, setApplyToSedekah] = useState<boolean>(existingCfg?.applyToSedekah !== false);
  const [aiSummary, setAiSummary] = useState<string>(existingCfg?.aiSummary || '');
  const [aiLastVerifiedAt, setAiLastVerifiedAt] = useState<string>(existingCfg?.aiLastVerifiedAt || '');

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Test Simulation State
  const [testNominal, setTestNominal] = useState<string>('60000');
  const [testResult, setTestResult] = useState<{
    qrDataUrl: string;
    dynamicPayload: string;
    crc: string;
    nominal: number;
    aiSummary: string;
    merchantName: string;
    merchantCity: string;
    nmid: string;
  } | null>(null);

  useEffect(() => {
    const cfg = state.profile?.qrisDinamisConfig;
    if (cfg) {
      setEnabled(Boolean(cfg.enabled));
      setStaticPayload(cfg.staticPayload || '');
      setMerchantName(cfg.merchantName || state.profile?.nama || 'KOPERASI HWS');
      setMerchantCity(cfg.merchantCity || 'JAKARTA');
      setNmid(cfg.nmid || '');
      setAcquirerName(cfg.acquirerName || '');
      setCustomHeaderTitle(cfg.customHeaderTitle || 'QRIS DINAMIS RESMI KOPERASI HWS');
      setFeeType(cfg.feeType || 'none');
      setFeeValue(String(cfg.feeValue || 0));
      setIncludeRefTag62(Boolean(cfg.includeRefTag62));
      setRefPrefix(cfg.refPrefix || 'HWS');
      setApplyToSedekah(cfg.applyToSedekah !== false);
      setAiSummary(cfg.aiSummary || '');
      setAiLastVerifiedAt(cfg.aiLastVerifiedAt || '');
    }
    if (state.profile?.qrisImageUrl) {
      setQrisPreviewImage(state.profile.qrisImageUrl);
    }
  }, [state.profile?.qrisDinamisConfig, state.profile?.qrisImageUrl, state.profile?.nama]);

  const roleLabel =
    currentAdmin.role === 'super_admin'
      ? 'Super Admin'
      : currentAdmin.role === 'admin_write'
      ? 'Admin Write'
      : currentAdmin.role === 'admin_approval'
      ? 'Admin Approval'
      : currentAdmin.role;

  const runAiAnalyzeStatic = async (opts: { imageDataUrl?: string; rawPayload?: string }) => {
    setIsAnalyzing(true);
    setStatusMsg(null);
    try {
      let decodedFromClient = opts.rawPayload?.trim() || '';
      if (!decodedFromClient && opts.imageDataUrl) {
        const clientDecoded = await decodeQrisFromImageClient(opts.imageDataUrl);
        if (clientDecoded) decodedFromClient = clientDecoded;
      }

      const res = await fetch('/api/qris/ai-analyze-static', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageDataUrl: opts.imageDataUrl || undefined,
          rawPayload: decodedFromClient || undefined,
          adminId: currentAdmin.id,
          adminUsername: currentAdmin.username,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Gagal menganalisa QRIS statis dengan AI.');
      }

      const nextPayload = data.staticPayload || decodedFromClient;
      setStaticPayload(nextPayload);
      if (data.aiAnalysis?.merchantName) setMerchantName(data.aiAnalysis.merchantName);
      if (data.aiAnalysis?.merchantCity) setMerchantCity(data.aiAnalysis.merchantCity);
      if (data.aiAnalysis?.nmid) setNmid(data.aiAnalysis.nmid);
      if (data.aiAnalysis?.acquirerName) setAcquirerName(data.aiAnalysis.acquirerName);
      if (data.aiAnalysis?.recommendedHeaderTitle && !existingCfg?.customHeaderTitle) {
        setCustomHeaderTitle(data.aiAnalysis.recommendedHeaderTitle);
      }
      setAiSummary(data.aiAnalysis?.aiVerificationSummary || 'QRIS statis terverifikasi AI.');
      setAiLastVerifiedAt(new Date().toISOString());
      setEnabled(true);

      setStatusMsg({
        type: 'success',
        text: `✓ AI berhasil mengekstrak & memverifikasi QRIS statis (${data.aiAnalysis?.merchantName || 'Merchant QRIS'}). Klik "Simpan Pengaturan QRIS Dinamis" untuk mengaktifkan bagi anggota.`,
      });
    } catch (err: any) {
      setStatusMsg({
        type: 'error',
        text: err?.message || 'Gagal memproses gambar QRIS statis.',
      });
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleUploadStaticQrisFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setStatusMsg({ type: 'error', text: 'Pilih file gambar QRIS (JPG, PNG, atau WEBP).' });
      return;
    }
    try {
      const dataUrl = await fileToDataUrl(file);
      setQrisPreviewImage(dataUrl);
      await runAiAnalyzeStatic({ imageDataUrl: dataUrl });
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err?.message || 'Gagal membaca file QRIS.' });
    }
  };

  const handleTestDynamicConversion = async () => {
    const nominalNum = Math.round(Number(testNominal) || 0);
    if (nominalNum <= 0) {
      setStatusMsg({ type: 'error', text: 'Masukkan nominal simulasi lebih dari Rp 0.' });
      return;
    }
    if (!staticPayload.trim() && !qrisPreviewImage) {
      setStatusMsg({
        type: 'error',
        text: 'Upload gambar QRIS statis atau isi payload QRIS statis terlebih dahulu.',
      });
      return;
    }

    setIsTesting(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/qris/ai-convert-dynamic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          staticPayload: staticPayload.trim(),
          nominal: nominalNum,
          feeType,
          feeValue: Number(feeValue) || 0,
          referenceId: includeRefTag62 ? `${refPrefix || 'HWS'}0001` : '',
          customMerchantName: merchantName.trim(),
          adminTest: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Gagal mengonversi ke QRIS dinamis.');
      }
      setTestResult({
        qrDataUrl: data.qrDataUrl,
        dynamicPayload: data.dynamicPayload,
        crc: data.crc,
        nominal: data.nominal,
        aiSummary: data.aiSummary,
        merchantName: data.merchantName,
        merchantCity: data.merchantCity,
        nmid: data.nmid,
      });
    } catch (err: any) {
      setStatusMsg({
        type: 'error',
        text: err?.message || 'Gagal menjalankan uji konversi QRIS dinamis AI.',
      });
    } finally {
      setIsTesting(false);
    }
  };

  const handleDownloadTestPoster = async () => {
    if (!testResult) return;
    try {
      const jpg = await generateDynamicQrisPosterJpg({
        dynamicPayload: testResult.dynamicPayload,
        merchantName: testResult.merchantName || merchantName,
        merchantCity: testResult.merchantCity || merchantCity,
        nmid: testResult.nmid || nmid,
        nominal: testResult.nominal,
        headerTitle: customHeaderTitle,
      });
      const link = document.createElement('a');
      link.href = jpg;
      link.download = `Preview_QRIS_Dinamis_${testResult.nominal}.jpg`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {}
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);

    if (enabled && !staticPayload.trim()) {
      setStatusMsg({
        type: 'error',
        text: 'Untuk mengaktifkan QRIS Dinamis, upload gambar QRIS statis atau tempel payload EMVCo lalu analisa dengan AI terlebih dahulu.',
      });
      return;
    }

    if (staticPayload.trim()) {
      const check = parseQrisMetadata(staticPayload.trim());
      if (!check.isValidQris) {
        setStatusMsg({
          type: 'error',
          text: check.errorReason || 'Payload QRIS statis belum valid. Periksa kembali kode QRIS.',
        });
        return;
      }
    }

    setIsSaving(true);
    try {
      const payloadConfig: QrisDinamisConfig = {
        enabled,
        staticPayload: staticPayload.trim(),
        merchantName: merchantName.trim(),
        merchantCity: merchantCity.trim(),
        nmid: nmid.trim(),
        acquirerName: acquirerName.trim(),
        feeType,
        feeValue: Math.max(0, Number(feeValue) || 0),
        includeRefTag62,
        refPrefix: refPrefix.trim() || 'HWS',
        applyToSedekah,
        customHeaderTitle: customHeaderTitle.trim() || 'QRIS DINAMIS RESMI KOPERASI HWS',
        aiLastVerifiedAt: aiLastVerifiedAt || new Date().toISOString(),
        aiSummary: aiSummary.trim(),
      };

      const res = await fetch('/api/profile/qris-dinamis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          qrisDinamisConfig: payloadConfig,
          qrisImageUrl: qrisPreviewImage || undefined,
          adminId: currentAdmin.id,
          adminUsername: currentAdmin.username,
          adminName: currentAdmin.nama,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Gagal menyimpan pengaturan QRIS Dinamis.');
      }

      if (data?.state) {
        applyAuthoritativeServerState(data.state, true);
      } else {
        await updateState((prev) => ({
          ...prev,
          profile: {
            ...prev.profile,
            qrisImageUrl: qrisPreviewImage || prev.profile.qrisImageUrl,
            qrisDinamisConfig: data.qrisDinamisConfig || payloadConfig,
          },
        }));
      }

      setStatusMsg({
        type: 'success',
        text: `✓ Pengaturan QRIS Dinamis AI berhasil disimpan oleh ${currentAdmin.nama} (${roleLabel}) dan langsung aktif pada menu Setoran Anggota${applyToSedekah ? ' & Berbagi Sedekah' : ''}!`,
      });
    } catch (err: any) {
      setStatusMsg({
        type: 'error',
        text: err?.message || 'Gagal menyimpan pengaturan QRIS Dinamis.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const parsedPreview = staticPayload.trim() ? parseQrisMetadata(staticPayload.trim()) : null;

  return (
    <div className="bg-white/95 backdrop-blur-2xl border border-white text-[#07261e] w-full max-w-2xl rounded-3xl shadow-2xl max-h-[90vh] flex flex-col overflow-hidden lg:max-w-none lg:rounded-2xl lg:border-[#082d23]/12 lg:shadow-sm lg:max-h-none">
      {/* Header */}
      <div className="px-5 py-4 hws-navy-pattern-header border-b border-white/15 flex items-center justify-between shrink-0 text-white">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-white/15 text-amber-300 border border-white/25 flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-black text-white">
              Pengaturan QRIS Dinamis AI (Setoran & Berbagi Sedekah)
            </h3>
            <p className="text-[11px] text-emerald-100/85">
              Otoritas Penuh: Super Admin, Admin Write & Admin Approval • Login: {currentAdmin.nama} ({roleLabel})
            </p>
          </div>
        </div>
        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            className="lg:hidden w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Body */}
      <form onSubmit={handleSaveConfig} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs custom-scrollbar">
        {statusMsg && (
          <div
            className={`p-3 rounded-xl border flex items-start gap-2 font-semibold ${
              statusMsg.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {statusMsg.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            )}
            <span>{statusMsg.text}</span>
          </div>
        )}

        {/* 1. Toggle Aktifkan QRIS Dinamis AI */}
        <div className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50/70 flex items-center justify-between gap-3">
          <div>
            <div className="font-extrabold text-[#07261e] text-xs flex items-center gap-1.5">
              <QrCode className="w-4 h-4 text-emerald-700" />
              <span>Aktifkan Konversi QRIS Dinamis Otomatis (AI)</span>
            </div>
            <p className="text-[10px] text-slate-600 mt-0.5">
              Saat aktif, barcode QRIS di menu Setoran Anggota &amp; Berbagi Sedekah otomatis berisi nominal tepat sesuai transaksi tanpa merubah ketentuan lainnya.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setEnabled((v) => !v)}
            className={`px-3.5 py-2 rounded-xl font-black text-xs transition-all cursor-pointer shrink-0 border ${
              enabled
                ? 'bg-emerald-600 text-white border-emerald-700 shadow-sm'
                : 'bg-white text-slate-600 border-slate-300'
            }`}
          >
            {enabled ? '✓ AKTIF' : 'NONAKTIF'}
          </button>
        </div>

        {/* 2. Sumber QRIS Statis & Analisa AI */}
        <div className="hws-glass-subcard p-4 rounded-2xl border border-amber-200 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="font-extrabold text-amber-800 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-amber-600" />
              <span>1. Sumber QRIS Statis & Ekstraksi AI</span>
            </div>
            {parsedPreview?.isValidQris && (
              <span className="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-bold">
                ✓ EMVCo Valid ({parsedPreview.qrisType === 'statis' ? 'Statis' : 'Dinamis'})
              </span>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
            {qrisPreviewImage ? (
              <img
                src={qrisPreviewImage}
                alt="QRIS Statis"
                className="w-20 h-20 object-contain rounded-xl border border-slate-300 bg-white p-1 shrink-0"
              />
            ) : (
              <div className="w-20 h-20 rounded-xl border border-dashed border-slate-300 bg-white flex items-center justify-center text-slate-400 shrink-0">
                <QrCode className="w-8 h-8" />
              </div>
            )}
            <div className="flex-1 space-y-2 w-full">
              <div className="flex flex-wrap gap-2">
                <label className="py-2 px-3 bg-[#072a21] hover:bg-[#0a3b2e] text-white font-bold rounded-xl text-[11px] cursor-pointer inline-flex items-center gap-1.5 shadow-sm">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Gambar QRIS Statis & Ekstrak AI</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleUploadStaticQrisFile}
                    disabled={isAnalyzing}
                    className="hidden"
                  />
                </label>
                {qrisPreviewImage && (
                  <button
                    type="button"
                    disabled={isAnalyzing}
                    onClick={() => runAiAnalyzeStatic({ imageDataUrl: qrisPreviewImage })}
                    className="py-2 px-3 bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 font-bold rounded-xl text-[11px] cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isAnalyzing ? 'animate-spin' : ''}`} />
                    <span>{isAnalyzing ? 'Menganalisa AI...' : 'Analisa Ulang QRIS Terpasang'}</span>
                  </button>
                )}
              </div>
              <p className="text-[10px] text-slate-600">
                AI akan membaca payload QRIS statis dari poster QRIS koperasi dan memverifikasi Merchant Name, NMID, serta struktur tag EMVCo.
              </p>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-bold text-slate-700">
                Payload String QRIS Statis (EMVCo Tag `000201...`)
              </label>
              {staticPayload.trim() && (
                <button
                  type="button"
                  disabled={isAnalyzing}
                  onClick={() => runAiAnalyzeStatic({ rawPayload: staticPayload })}
                  className="text-[10px] font-bold text-emerald-700 hover:underline cursor-pointer"
                >
                  Validasi Payload dengan AI
                </button>
              )}
            </div>
            <textarea
              rows={3}
              value={staticPayload}
              onChange={(e) => setStaticPayload(e.target.value)}
              placeholder="Otomatis terisi saat upload gambar QRIS statis, atau tempel string payload QRIS (000201010211...)"
              className="w-full p-2.5 bg-white border border-[#082d23]/20 rounded-xl font-mono text-[11px] text-[#07261e] focus:border-[#0a3b2e] focus:outline-none"
            />
          </div>

          {aiSummary && (
            <div className="p-2.5 rounded-xl bg-white border border-emerald-200 text-[11px] text-emerald-800 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold">Analisa AI: </span>
                <span>{aiSummary}</span>
              </div>
            </div>
          )}
        </div>

        {/* 3. Informasi Merchant & Opsi QRIS Dinamis */}
        <div className="hws-glass-subcard p-4 rounded-2xl border border-slate-200 space-y-3">
          <div className="font-extrabold text-[#07261e] flex items-center gap-1.5">
            <Sliders className="w-4 h-4 text-emerald-700" />
            <span>2. Pengaturan Parameter QRIS Dinamis</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[10px] font-bold text-slate-600 mb-1">Nama Merchant QRIS</label>
              <input
                type="text"
                value={merchantName}
                onChange={(e) => setMerchantName(e.target.value)}
                placeholder="KOPERASI HWS"
                className="w-full px-3 py-2 bg-white border border-[#082d23]/20 rounded-xl text-[#07261e] font-bold"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-600 mb-1">Kota Merchant</label>
              <input
                type="text"
                value={merchantCity}
                onChange={(e) => setMerchantCity(e.target.value)}
                placeholder="JAKARTA"
                className="w-full px-3 py-2 bg-white border border-[#082d23]/20 rounded-xl text-[#07261e] font-bold"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-600 mb-1">NMID Merchant</label>
              <input
                type="text"
                value={nmid}
                onChange={(e) => setNmid(e.target.value)}
                placeholder="ID10200..."
                className="w-full px-3 py-2 bg-white border border-[#082d23]/20 rounded-xl text-[#07261e] font-mono"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-600 mb-1">PJSP / Penyelenggara</label>
              <input
                type="text"
                value={acquirerName}
                onChange={(e) => setAcquirerName(e.target.value)}
                placeholder="QRIS Nasional / Bank"
                className="w-full px-3 py-2 bg-white border border-[#082d23]/20 rounded-xl text-[#07261e] font-bold"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[10px] font-bold text-slate-600 mb-1">Judul Tampilan QRIS Dinamis</label>
              <input
                type="text"
                value={customHeaderTitle}
                onChange={(e) => setCustomHeaderTitle(e.target.value)}
                placeholder="QRIS DINAMIS RESMI KOPERASI HWS"
                className="w-full px-3 py-2 bg-white border border-[#082d23]/20 rounded-xl text-[#07261e] font-bold"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <div>
              <label className="block text-[10px] font-bold text-slate-600 mb-1">Biaya Layanan QRIS (Tag 55)</label>
              <select
                value={feeType}
                onChange={(e) => setFeeType(e.target.value as 'none' | 'fixed' | 'percent')}
                className="w-full px-3 py-2 bg-white border border-[#082d23]/20 rounded-xl text-[#07261e] font-bold"
              >
                <option value="none">Tanpa Biaya Tambahan (Rp 0)</option>
                <option value="fixed">Biaya Tetap (Nominal Rp)</option>
                <option value="percent">Biaya Persentase (%)</option>
              </select>
            </div>
            {feeType !== 'none' && (
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">
                  {feeType === 'fixed' ? 'Nominal Biaya (Rp)' : 'Persentase Biaya (%)'}
                </label>
                <input
                  type="number"
                  min={0}
                  step={feeType === 'percent' ? '0.1' : '100'}
                  value={feeValue}
                  onChange={(e) => setFeeValue(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-[#082d23]/20 rounded-xl text-[#07261e] font-bold"
                />
              </div>
            )}
          </div>

          <div className="p-3 bg-white rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeRefTag62}
                onChange={(e) => setIncludeRefTag62(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span className="font-bold text-[#07261e] text-[11px]">
                Sertakan Referensi Nomor Anggota (Tag 62) di QRIS Dinamis
              </span>
            </label>
            {includeRefTag62 && (
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] text-slate-500">Prefix:</span>
                <input
                  type="text"
                  maxLength={10}
                  value={refPrefix}
                  onChange={(e) => setRefPrefix(e.target.value.toUpperCase())}
                  className="w-20 px-2 py-1 bg-slate-50 border border-slate-300 rounded-lg font-mono text-[11px] font-bold"
                />
              </div>
            )}
          </div>

          <div className="p-3 bg-rose-50/70 rounded-xl border border-rose-200 space-y-1">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={applyToSedekah}
                onChange={(e) => setApplyToSedekah(e.target.checked)}
                className="rounded border-rose-300"
              />
              <span className="font-bold text-[#07261e] text-[11px]">
                Gunakan juga QRIS Dinamis AI di Menu Berbagi / Sedekah
              </span>
            </label>
            <p className="text-[10px] text-slate-600 pl-6">
              Jika Menu Berbagi memiliki QRIS khusus sendiri pada Pengaturan Menu Berbagi, AI akan mengonversi QRIS khusus tersebut; jika belum diisi, sistem otomatis menggunakan QRIS statis utama di atas.
            </p>
          </div>
        </div>

        {/* 4. Simulasi & Uji Konversi AI */}
        <div className="hws-glass-subcard p-4 rounded-2xl border border-sky-200 space-y-3">
          <div className="font-extrabold text-sky-800 flex items-center gap-1.5">
            <QrCode className="w-4 h-4 text-sky-600" />
            <span>3. Simulasi Konversi QRIS Dinamis AI</span>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <span className="absolute inset-y-0 left-3 flex items-center text-slate-500 font-bold">Rp</span>
              <input
                type="number"
                min={1000}
                step={1000}
                value={testNominal}
                onChange={(e) => setTestNominal(e.target.value)}
                className="w-full pl-9 pr-3 py-2 bg-white border border-sky-300 rounded-xl font-bold text-[#07261e]"
                placeholder="60000"
              />
            </div>
            <button
              type="button"
              disabled={isTesting}
              onClick={handleTestDynamicConversion}
              className="py-2 px-4 bg-sky-600 hover:bg-sky-500 text-white font-extrabold rounded-xl shadow-sm inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Sparkles className={`w-3.5 h-3.5 ${isTesting ? 'animate-spin' : ''}`} />
              <span>{isTesting ? 'Mengonversi AI...' : 'Uji Konversi AI'}</span>
            </button>
          </div>

          {testResult && (
            <div className="p-3 bg-white rounded-2xl border border-sky-200 flex flex-col sm:flex-row items-center gap-3">
              <img
                src={testResult.qrDataUrl}
                alt="Preview QRIS Dinamis AI"
                className="w-32 h-32 object-contain border border-slate-200 rounded-xl p-1 shrink-0"
              />
              <div className="flex-1 space-y-1.5 min-w-0 w-full">
                <div className="font-extrabold text-emerald-700 text-xs">
                  ✓ QRIS Dinamis Siap Scan ({formatRupiah(testResult.nominal)})
                </div>
                <div className="text-[10px] text-slate-600">{testResult.aiSummary}</div>
                <div className="text-[10px] font-mono bg-slate-50 p-1.5 rounded-lg border border-slate-200 break-all text-slate-700">
                  CRC-16: <b>{testResult.crc}</b> • Tag 01=12 • Tag 54={testResult.nominal}
                </div>
                <button
                  type="button"
                  onClick={handleDownloadTestPoster}
                  className="py-1.5 px-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-lg text-[10px] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  <span>Unduh Contoh QRIS Dinamis (JPG)</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer Info + Submit */}
        {existingCfg?.updatedAt && (
          <div className="text-[10px] text-slate-500">
            Terakhir diperbarui oleh <b>{existingCfg.updatedBy || 'Admin'}</b> ({existingCfg.updatedByRole || '-'}) pada{' '}
            {new Date(existingCfg.updatedAt).toLocaleString('id-ID')}
          </div>
        )}

        <button
          type="submit"
          disabled={isSaving}
          className="w-full py-3 hws-navy-pattern-header hover:brightness-110 text-white font-black rounded-xl shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
        >
          <Check className="w-4 h-4" />
          <span>{isSaving ? 'Menyimpan Pengaturan...' : 'Simpan Pengaturan QRIS Dinamis AI'}</span>
        </button>
      </form>
    </div>
  );
};
