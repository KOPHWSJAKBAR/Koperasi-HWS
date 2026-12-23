import React, { useEffect, useState } from 'react';
import {
  AdminUser,
  AnggotaTetapCicilan,
  AppState,
  KasEntry,
  MemberUser,
} from '../types';
import {
  DEFAULT_PENGATURAN_ANGGOTA_TETAP,
  buildCicilanPokokTetapKasEntry,
  buildSuratPernyataanPrintHtml,
  buildUpgradeAnggotaTetapKasEntries,
  formatWibDateLong,
  getAnggotaTetapPokokSummary,
  getEffectivePengaturanAnggotaTetap,
  getMemberMonthlyKewajibanStatus,
  isAdminCanManageAnggotaTetap,
  isMemberAktifBerkoperasi,
  isMemberAllowedOpenAnggotaTetap,
  isMemberAnggotaTetapAktif,
} from '../lib/anggotaTetap';
import {
  createAuditLog,
  formatRupiah,
} from '../lib/storage';
import { printDocumentHtml } from '../lib/exportPdf';
import { sendRealtimeNotification } from '../lib/fcm';
import {
  AlertTriangle,
  Award,
  Check,
  CheckCircle2,
  Eye,
  FileCheck2,
  FileText,
  Lock,
  Printer,
  RotateCcw,
  Save,
  Search,
  Settings2,
  ShieldCheck,
  Unlock,
  Users,
  X,
  XCircle,
} from 'lucide-react';

interface AnggotaTetapSettingsPanelProps {
  state: AppState;
  updateState: (updater: (prev: AppState) => AppState) => Promise<void>;
  currentAdmin: AdminUser;
  onCloseMobile?: () => void;
  initialTab?: 'dokumen' | 'pengaturan' | 'anggota';
}

const TEMPLATE_VARS = [
  '{{nama}}',
  '{{nik}}',
  '{{nomorAnggota}}',
  '{{wilayah}}',
  '{{alamat}}',
  '{{pokok}}',
  '{{maxBulan}}',
  '{{kewajiban}}',
  '{{tanggal}}',
];

export const AnggotaTetapSettingsPanel: React.FC<AnggotaTetapSettingsPanelProps> = ({
  state,
  updateState,
  currentAdmin,
  onCloseMobile,
  initialTab = 'dokumen',
}) => {
  const canManage = isAdminCanManageAnggotaTetap(currentAdmin);
  const currentCfg = getEffectivePengaturanAnggotaTetap(state);

  const [tab, setTab] = useState<'dokumen' | 'pengaturan' | 'anggota'>(initialTab);
  const [autoOpenForAktif, setAutoOpenForAktif] = useState(currentCfg.autoOpenForAktif);
  const [nominalPokok, setNominalPokok] = useState(String(currentCfg.nominalPokok));
  const [maxBulanCicilanPokok, setMaxBulanCicilanPokok] = useState(String(currentCfg.maxBulanCicilanPokok));
  const [judulSyarat, setJudulSyarat] = useState(currentCfg.judulSyaratKetentuan);
  const [isiSyarat, setIsiSyarat] = useState(currentCfg.isiSyaratKetentuan);
  const [judulPernyataan, setJudulPernyataan] = useState(currentCfg.judulSuratPernyataan);
  const [isiPernyataan, setIsiPernyataan] = useState(currentCfg.isiSuratPernyataan);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [searchMember, setSearchMember] = useState('');
  const [filterMember, setFilterMember] = useState<'semua' | 'pending' | 'tetap' | 'cicilan_pending'>('semua');
  const [reviewMemberId, setReviewMemberId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [previewImg, setPreviewImg] = useState<string | null>(null);

  useEffect(() => {
    setAutoOpenForAktif(currentCfg.autoOpenForAktif);
    setNominalPokok(String(currentCfg.nominalPokok));
    setMaxBulanCicilanPokok(String(currentCfg.maxBulanCicilanPokok));
    setJudulSyarat(currentCfg.judulSyaratKetentuan);
    setIsiSyarat(currentCfg.isiSyaratKetentuan);
    setJudulPernyataan(currentCfg.judulSuratPernyataan);
    setIsiPernyataan(currentCfg.isiSuratPernyataan);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.pengaturanAnggotaTetap?.updatedAt]);

  const isRegPending = (m: MemberUser) =>
    m.anggotaTetap?.status === 'pending' &&
    !m.anggotaTetap?.approvedAt &&
    !m.anggotaTetap?.approvedBy &&
    !m.anggotaTetap?.rejectedAt &&
    !m.anggotaTetap?.rejectedBy;
  const isCicilanPending = (c: AnggotaTetapCicilan) =>
    c.status === 'pending' && !c.verifiedAt && !c.verifiedBy;

  const pendingCount = (state.members || []).filter(isRegPending).length;
  const pendingCicilanCount = (state.members || []).filter((m) =>
    (m.anggotaTetap?.cicilanPokok || []).some(isCicilanPending)
  ).length;
  const tetapAktifCount = (state.members || []).filter((m) =>
    isMemberAnggotaTetapAktif(m)
  ).length;

  const reviewMember = reviewMemberId
    ? (state.members || []).find((m) => m.id === reviewMemberId) || null
    : null;

  const filteredMembers = (state.members || []).filter((m) => {
    const q = searchMember.trim().toLowerCase();
    const matchQ =
      !q ||
      (m.nama || '').toLowerCase().includes(q) ||
      (m.nomorRekening || '').toLowerCase().includes(q) ||
      (m.nik || '').toLowerCase().includes(q) ||
      (m.wilayah || '').toLowerCase().includes(q);
    if (!matchQ) return false;
    if (filterMember === 'pending') return isRegPending(m);
    if (filterMember === 'tetap') return isMemberAnggotaTetapAktif(m);
    if (filterMember === 'cicilan_pending') {
      return (m.anggotaTetap?.cicilanPokok || []).some(isCicilanPending);
    }
    return true;
  });

  const handleSaveSettings = async () => {
    if (!canManage) return;
    setFeedback(null);
    const pokokVal = Math.round(Number(nominalPokok) || 0);
    const bulanVal = Math.round(Number(maxBulanCicilanPokok) || 0);
    if (pokokVal < 10000) {
      setFeedback({ type: 'error', text: 'Nominal Tabungan Pokok minimal Rp 10.000.' });
      return;
    }
    if (bulanVal < 1 || bulanVal > 12) {
      setFeedback({ type: 'error', text: 'Maksimal bulan cicilan harus antara 1 sampai 12 bulan.' });
      return;
    }
    if (!isiSyarat.trim() || !isiPernyataan.trim()) {
      setFeedback({ type: 'error', text: 'Isi Syarat & Ketentuan serta Surat Pernyataan tidak boleh kosong.' });
      return;
    }

    setIsSaving(true);
    try {
      const nowIso = new Date().toISOString();
      await updateState((prev) => ({
        ...prev,
        pengaturanAnggotaTetap: {
          autoOpenForAktif,
          nominalPokok: pokokVal,
          maxBulanCicilanPokok: bulanVal,
          pilihanKewajiban: [60000, 100000],
          judulSyaratKetentuan: judulSyarat.trim() || DEFAULT_PENGATURAN_ANGGOTA_TETAP.judulSyaratKetentuan,
          isiSyaratKetentuan: isiSyarat.trim(),
          judulSuratPernyataan: judulPernyataan.trim() || DEFAULT_PENGATURAN_ANGGOTA_TETAP.judulSuratPernyataan,
          isiSuratPernyataan: isiPernyataan.trim(),
          updatedBy: currentAdmin.nama,
          updatedByRole: currentAdmin.role,
          updatedAt: nowIso,
        },
        auditLogs: [
          createAuditLog(
            currentAdmin,
            'Ubah Setting Anggota Tetap',
            `Admin ${currentAdmin.nama} (${currentAdmin.role}) memperbarui Syarat & Ketentuan / Surat Pernyataan & akses Anggota Tetap`
          ),
          ...(prev.auditLogs || []),
        ],
      }));
      setFeedback({ type: 'success', text: 'Pengaturan Syarat & Ketentuan serta Surat Pernyataan Anggota Tetap berhasil disimpan & disinkronkan!' });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Gagal menyimpan pengaturan Anggota Tetap.' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleMemberAccess = async (member: MemberUser, nextEnabled: boolean) => {
    if (!canManage) return;
    const nowIso = new Date().toISOString();
    await updateState((prev) => ({
      ...prev,
      members: (prev.members || []).map((m) => {
        if (m.id !== member.id) return m;
        return {
          ...m,
          anggotaTetapAccessOverride: nextEnabled,
          anggotaTetap: {
            status: m.anggotaTetap?.status || 'draft',
            skemaPokok: m.anggotaTetap?.skemaPokok || 'lunas',
            targetPokok: m.anggotaTetap?.targetPokok || currentCfg.nominalPokok,
            tabunganPokokTerbayar: m.anggotaTetap?.tabunganPokokTerbayar || 0,
            cicilanPokok: m.anggotaTetap?.cicilanPokok || [],
            kewajibanBulanan: m.anggotaTetap?.kewajibanBulanan || 60000,
            setujuSyarat: m.anggotaTetap?.setujuSyarat || false,
            ...(m.anggotaTetap || {}),
            accessEnabledByAdmin: nextEnabled,
            accessUpdatedBy: currentAdmin.nama,
            accessUpdatedAt: nowIso,
            updatedAt: nowIso,
          },
          updatedAt: nowIso,
        };
      }),
      auditLogs: [
        createAuditLog(
          currentAdmin,
          nextEnabled ? 'Aktifkan Menu Anggota Tetap' : 'Kunci Menu Anggota Tetap',
          `${currentAdmin.nama} ${nextEnabled ? 'mengaktifkan' : 'mengunci'} tombol pendaftaran Anggota Tetap untuk ${member.nama} (${member.nomorRekening})`
        ),
        ...(prev.auditLogs || []),
      ],
    }));
    if (nextEnabled) {
      try {
        await sendRealtimeNotification({
          recipientId: member.id,
          title: '🎉 Pendaftaran Anggota Tetap Dibuka',
          body: `Menu 11 (Pendaftaran Anggota Tetap) telah diaktifkan oleh pengurus ${currentAdmin.nama}. Silakan lengkapi pendaftaran Anda.`,
          type: 'info',
          data: { url: '/?menu=dashboard' },
        });
      } catch {}
    }
    setFeedback({
      type: 'success',
      text: `Tombol pendaftaran Anggota Tetap untuk ${member.nama} berhasil ${nextEnabled ? 'DIAKTIFKAN' : 'DIKUNCI'}.`,
    });
  };

  const handleVerifyCicilan = async (
    member: MemberUser,
    cicilan: AnggotaTetapCicilan,
    approve: boolean
  ) => {
    if (!canManage) return;
    const nowIso = new Date().toISOString();
    await updateState((prev) => {
      const existingKasIds = new Set((prev.kasList || []).map((k) => k.id));
      const newKasEntries: KasEntry[] = [];
      if (approve) {
        const entry = buildCicilanPokokTetapKasEntry(member, cicilan, currentAdmin.nama, nowIso);
        if (!existingKasIds.has(entry.id)) {
          newKasEntries.push(entry);
        }
      }
      return {
        ...prev,
        members: (prev.members || []).map((m) => {
          if (m.id !== member.id || !m.anggotaTetap) return m;
          const updatedCicilan = (m.anggotaTetap.cicilanPokok || []).map((c) => {
            if (c.id !== cicilan.id) return c;
            return {
              ...c,
              status: approve ? ('disetujui' as const) : ('ditolak' as const),
              verifiedBy: currentAdmin.nama,
              verifiedAt: nowIso,
              alasanTolak: approve ? undefined : rejectReason.trim() || 'Bukti pembayaran tidak valid',
            };
          });
          const newTerbayar = updatedCicilan
            .filter((c) => c.status === 'disetujui')
            .reduce((s, c) => s + (Number(c.nominal) || 0), 0);
          return {
            ...m,
            anggotaTetap: {
              ...m.anggotaTetap,
              cicilanPokok: updatedCicilan,
              tabunganPokokTerbayar: newTerbayar,
              updatedAt: nowIso,
            },
            updatedAt: nowIso,
          };
        }),
        kasList: newKasEntries.length > 0 ? [...newKasEntries, ...(prev.kasList || [])] : prev.kasList,
        auditLogs: [
          createAuditLog(
            currentAdmin,
            approve ? 'Setujui Cicilan Pokok Anggota Tetap' : 'Tolak Cicilan Pokok Anggota Tetap',
            `${currentAdmin.nama} ${approve ? 'menyetujui & mencatat ke Buku Kas Anggota Tetap' : 'menolak'} cicilan pokok ${formatRupiah(cicilan.nominal)} dari ${member.nama}`
          ),
          ...(prev.auditLogs || []),
        ],
      };
    });
    sendRealtimeNotification({
      recipientId: member.id,
      title: approve ? '✅ Pembayaran Pokok Anggota Tetap Disetujui' : '⚠️ Pembayaran Pokok Perlu Diperbaiki',
      body: approve
        ? `Pembayaran Tabungan Pokok sebesar ${formatRupiah(cicilan.nominal)} telah disetujui oleh ${currentAdmin.nama}.`
        : `Pembayaran Tabungan Pokok ${formatRupiah(cicilan.nominal)} ditolak. Alasan: ${rejectReason.trim() || 'Cek kembali bukti transfer.'}`,
      type: 'setoran_verified',
      data: { url: '/?menu=dashboard' },
    }).catch(() => {});
    setFeedback({
      type: 'success',
      text: `Cicilan ${formatRupiah(cicilan.nominal)} milik ${member.nama} telah ${approve ? 'DISETUJUI' : 'DITOLAK'}.`,
    });
  };

  const handleDecisionApplication = async (member: MemberUser, approve: boolean) => {
    if (!canManage || !member.anggotaTetap) return;
    if (!approve && !rejectReason.trim()) {
      setFeedback({ type: 'error', text: 'Harap tulis alasan penolakan pengajuan terlebih dahulu.' });
      return;
    }
    const nowIso = new Date().toISOString();
    await updateState((prev) => {
      const existingKasIds = new Set((prev.kasList || []).map((k) => k.id));
      const newKasEntries: KasEntry[] = [];
      const liveMember = (prev.members || []).find((m) => m.id === member.id) || member;

      const updatedMembers = (prev.members || []).map((m) => {
        if (m.id !== member.id || !m.anggotaTetap) return m;
        // Jika disetujui, otomatis setujui cicilan pending pertama bila ada agar terhitung langsung
        const nextCicilan = approve
          ? (m.anggotaTetap.cicilanPokok || []).map((c) =>
              c.status === 'pending'
                ? { ...c, status: 'disetujui' as const, verifiedBy: currentAdmin.nama, verifiedAt: nowIso }
                : c
            )
          : m.anggotaTetap.cicilanPokok || [];
        const newTerbayar = nextCicilan
          .filter((c) => c.status === 'disetujui')
          .reduce((s, c) => s + (Number(c.nominal) || 0), 0);
        return {
          ...m,
          isAnggotaTetap: approve ? true : m.isAnggotaTetap,
          anggotaTetap: {
            ...m.anggotaTetap,
            status: approve ? ('disetujui' as const) : ('ditolak' as const),
            cicilanPokok: nextCicilan,
            tabunganPokokTerbayar: newTerbayar,
            approvedAt: approve ? nowIso : m.anggotaTetap.approvedAt,
            approvedBy: approve ? currentAdmin.nama : m.anggotaTetap.approvedBy,
            rejectedAt: approve ? undefined : nowIso,
            rejectedBy: approve ? undefined : currentAdmin.nama,
            alasanTolak: approve ? undefined : rejectReason.trim(),
            updatedAt: nowIso,
          },
          updatedAt: nowIso,
        };
      });

      if (approve && liveMember.anggotaTetap) {
        // 1. Pindahkan Simpanan Wajib dari Buku Kas Anggota -> Buku Kas Anggota Tetap
        const transferEntries = buildUpgradeAnggotaTetapKasEntries(
          liveMember,
          currentAdmin.nama,
          existingKasIds,
          nowIso
        );
        transferEntries.forEach((e) => {
          existingKasIds.add(e.id);
          newKasEntries.push(e);
        });

        // 2. Catat seluruh setoran Tabungan Pokok Anggota Tetap yang disetujui ke Buku Kas Anggota Tetap
        const approvedMember = updatedMembers.find((m) => m.id === member.id);
        (approvedMember?.anggotaTetap?.cicilanPokok || [])
          .filter((c) => c && c.status === 'disetujui' && Number(c.nominal) > 0)
          .forEach((c) => {
            const kasEntry = buildCicilanPokokTetapKasEntry(
              approvedMember!,
              c,
              currentAdmin.nama,
              nowIso
            );
            if (!existingKasIds.has(kasEntry.id)) {
              existingKasIds.add(kasEntry.id);
              newKasEntries.push(kasEntry);
            }
          });
      }

      return {
        ...prev,
        members: updatedMembers,
        kasList: newKasEntries.length > 0 ? [...newKasEntries, ...(prev.kasList || [])] : prev.kasList,
        auditLogs: [
          createAuditLog(
            currentAdmin,
            approve ? 'Pengesahan Anggota Tetap & Pindah Buku Kas' : 'Penolakan Anggota Tetap',
            `${currentAdmin.nama} ${
              approve
                ? `mengesahkan upgrade Anggota Tetap a/n ${member.nama} (${member.nomorRekening}) dan memindahkan saldo wajib/pokok ke Buku Kas Anggota Tetap`
                : `menolak pengajuan Anggota Tetap a/n ${member.nama} (${member.nomorRekening}) - Alasan: ${rejectReason.trim()}`
            }`
          ),
          ...(prev.auditLogs || []),
        ],
      };
    });
    sendRealtimeNotification({
      recipientId: member.id,
      title: approve ? '🏅 Selamat! Anda Resmi Anggota Tetap HWS' : '📋 Pengajuan Anggota Tetap Ditolak',
      body: approve
        ? `Pengajuan Anda telah disahkan oleh ${currentAdmin.nama}. Notifikasi pengingat kewajiban bulanan kini aktif untuk akun Anda.`
        : `Pengajuan Anda belum dapat disetujui. Alasan: ${rejectReason.trim()}`,
      type: 'info',
      data: { url: '/?menu=dashboard' },
    }).catch(() => {});
    setRejectReason('');
    setReviewMemberId(null);
    setFeedback({
      type: 'success',
      text: `Pengajuan Anggota Tetap a/n ${member.nama} telah ${approve ? 'DISAHKAN' : 'DITOLAK'}.`,
    });
  };

  if (!canManage) {
    return (
      <div className="p-6 bg-white rounded-2xl border border-slate-200 text-center text-xs text-slate-600">
        Hanya <b>Super Admin, Admin Write, dan Admin Approval</b> yang dapat mengubah pengaturan Anggota Tetap.
      </div>
    );
  }

  return (
    <div className="bg-white/95 backdrop-blur-2xl border border-white text-[#07261e] rounded-3xl lg:rounded-2xl lg:border-[#082d23]/12 shadow-2xl lg:shadow-sm overflow-hidden">
      {/* Header */}
      <div className="px-5 py-3.5 hws-navy-pattern-header border-b border-white/15 flex items-center justify-between text-white">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/25 text-amber-300 flex items-center justify-center shrink-0">
            <Award className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-black leading-tight">Pengaturan Anggota Tetap</h3>
            <p className="text-[10px] text-emerald-100/85">
              Syarat & ketentuan, surat pernyataan, aktivasi akses Menu 11 & verifikasi pengajuan
            </p>
          </div>
        </div>
        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            className="lg:hidden w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="p-3 bg-slate-50 border-b border-slate-200 grid grid-cols-3 gap-2 text-[11px] font-extrabold">
        <button
          type="button"
          onClick={() => setTab('dokumen')}
          className={`py-2 px-2 rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
            tab === 'dokumen'
              ? 'hws-navy-pattern-header text-white shadow'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
          }`}
        >
          <FileText className="w-3.5 h-3.5" />
          <span>Syarat & Pernyataan</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('pengaturan')}
          className={`py-2 px-2 rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
            tab === 'pengaturan'
              ? 'hws-navy-pattern-header text-white shadow'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
          }`}
        >
          <Settings2 className="w-3.5 h-3.5" />
          <span>Akses & Nominal</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('anggota')}
          className={`py-2 px-2 rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
            tab === 'anggota'
              ? 'hws-navy-pattern-header text-white shadow'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>Anggota ({pendingCount + pendingCicilanCount > 0 ? `${pendingCount + pendingCicilanCount} Baru` : tetapAktifCount})</span>
        </button>
      </div>

      <div className="p-4 sm:p-5 space-y-4 text-xs">
        {feedback && (
          <div
            className={`p-3 rounded-xl border font-bold flex items-center justify-between gap-2 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : 'bg-rose-50 border-rose-300 text-rose-800'
            }`}
          >
            <span>{feedback.text}</span>
            <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* TAB 1: SYARAT & SURAT PERNYATAAN */}
        {tab === 'dokumen' && (
          <div className="space-y-4">
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 space-y-1.5">
              <div className="font-extrabold">Variabel otomatis yang bisa digunakan di dalam teks:</div>
              <div className="flex flex-wrap gap-1.5">
                {TEMPLATE_VARS.map((v) => (
                  <code key={v} className="px-1.5 py-0.5 rounded bg-white border border-amber-300 text-[10px] font-mono text-amber-900">
                    {v}
                  </code>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label className="block font-extrabold text-[#07261e]">Judul Syarat & Ketentuan</label>
              <input
                value={judulSyarat}
                onChange={(e) => setJudulSyarat(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300 font-bold"
              />
              <label className="block font-extrabold text-[#07261e]">Isi Syarat & Ketentuan Anggota Tetap</label>
              <textarea
                rows={8}
                value={isiSyarat}
                onChange={(e) => setIsiSyarat(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-white border border-slate-300 text-[11px] leading-relaxed font-mono"
              />
            </div>

            <div className="space-y-2">
              <label className="block font-extrabold text-[#07261e]">Judul Surat Pernyataan</label>
              <input
                value={judulPernyataan}
                onChange={(e) => setJudulPernyataan(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300 font-bold"
              />
              <label className="block font-extrabold text-[#07261e]">Isi Surat Pernyataan Anggota Tetap</label>
              <textarea
                rows={10}
                value={isiPernyataan}
                onChange={(e) => setIsiPernyataan(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-white border border-slate-300 text-[11px] leading-relaxed font-mono"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => {
                  setJudulSyarat(DEFAULT_PENGATURAN_ANGGOTA_TETAP.judulSyaratKetentuan);
                  setIsiSyarat(DEFAULT_PENGATURAN_ANGGOTA_TETAP.isiSyaratKetentuan);
                  setJudulPernyataan(DEFAULT_PENGATURAN_ANGGOTA_TETAP.judulSuratPernyataan);
                  setIsiPernyataan(DEFAULT_PENGATURAN_ANGGOTA_TETAP.isiSuratPernyataan);
                }}
                className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Template Default</span>
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={handleSaveSettings}
                className="px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-white font-black inline-flex items-center gap-2 shadow cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>{isSaving ? 'Menyimpan...' : 'Simpan Syarat & Surat Pernyataan'}</span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 2: AKSES & NOMINAL */}
        {tab === 'pengaturan' && (
          <div className="space-y-4">
            <label className="flex items-start justify-between gap-3 p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 cursor-pointer">
              <div>
                <div className="font-extrabold text-[#07261e]">Buka Otomatis bagi Anggota Aktif Berkoperasi</div>
                <div className="text-[11px] text-slate-600 mt-0.5">
                  Jika aktif, tombol Menu 11 otomatis terbuka bagi anggota berstatus aktif yang sudah memiliki simpanan atau setoran disetujui. Pengurus tetap dapat mengaktifkan/mengunci secara manual per anggota.
                </div>
              </div>
              <input
                type="checkbox"
                checked={autoOpenForAktif}
                onChange={(e) => setAutoOpenForAktif(e.target.checked)}
                className="w-5 h-5 mt-0.5 accent-[#072a21] shrink-0"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-[#07261e] mb-1">Nominal Tabungan Pokok (Rp)</label>
                <input
                  type="number"
                  min={10000}
                  value={nominalPokok}
                  onChange={(e) => setNominalPokok(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300 font-mono font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-[#07261e] mb-1">Maksimal Cicilan Pokok (Bulan)</label>
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={maxBulanCicilanPokok}
                  onChange={(e) => setMaxBulanCicilanPokok(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300 font-mono font-bold"
                />
              </div>
            </div>

            <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-[11px] text-sky-900">
              <b>Pilihan Tabungan Kewajiban Bulanan Anggota Tetap:</b> Rp 60.000 / bulan atau Rp 100.000 / bulan. Notifikasi pengingat keterlambatan kewajiban bulanan otomatis aktif <b>hanya untuk Anggota Tetap</b>.
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-200">
              <button
                type="button"
                disabled={isSaving}
                onClick={handleSaveSettings}
                className="px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-white font-black inline-flex items-center gap-2 shadow cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>{isSaving ? 'Menyimpan...' : 'Simpan Pengaturan Akses & Nominal'}</span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 3: KELOLA ANGGOTA, AKTIVASI MENU 11 & VERIFIKASI */}
        {tab === 'anggota' && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-2.5 rounded-2xl bg-emerald-50 border border-emerald-200">
                <div className="text-[10px] font-bold text-emerald-700">Anggota Tetap</div>
                <div className="text-lg font-black text-emerald-900">{tetapAktifCount}</div>
              </div>
              <div className="p-2.5 rounded-2xl bg-amber-50 border border-amber-200">
                <div className="text-[10px] font-bold text-amber-700">Pengajuan Baru</div>
                <div className="text-lg font-black text-amber-900">{pendingCount}</div>
              </div>
              <div className="p-2.5 rounded-2xl bg-sky-50 border border-sky-200">
                <div className="text-[10px] font-bold text-sky-700">Cicilan Pending</div>
                <div className="text-lg font-black text-sky-900">{pendingCicilanCount}</div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={searchMember}
                  onChange={(e) => setSearchMember(e.target.value)}
                  placeholder="Cari nama, rekening, NIK, wilayah..."
                  className="w-full pl-8 pr-3 py-2 rounded-xl bg-white border border-slate-300 text-xs"
                />
              </div>
              <select
                value={filterMember}
                onChange={(e) => setFilterMember(e.target.value as any)}
                className="px-3 py-2 rounded-xl bg-white border border-slate-300 font-bold text-xs"
              >
                <option value="semua">Semua Anggota Terdaftar</option>
                <option value="pending">Pengajuan Menunggu Verifikasi</option>
                <option value="cicilan_pending">Ada Cicilan Menunggu</option>
                <option value="tetap">Anggota Tetap Aktif</option>
              </select>
            </div>

            <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
              {filteredMembers.length === 0 ? (
                <div className="p-6 text-center text-slate-500 bg-slate-50 rounded-2xl border border-slate-200">
                  Tidak ada anggota yang sesuai filter.
                </div>
              ) : (
                filteredMembers.map((m) => {
                  const isTetap = isMemberAnggotaTetapAktif(m);
                  const access = isMemberAllowedOpenAnggotaTetap(m, state);
                  const aktifKoperasi = isMemberAktifBerkoperasi(m, state);
                  const pokok = getAnggotaTetapPokokSummary(m, currentCfg);
                  const kw = getMemberMonthlyKewajibanStatus(m, state);
                  const hasPendingCicil = (m.anggotaTetap?.cicilanPokok || []).some((c) => c.status === 'pending');

                  return (
                    <div
                      key={m.id}
                      className="p-3 rounded-2xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-extrabold text-[#07261e] truncate">{m.nama}</span>
                          {isTetap ? (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[9px] font-black uppercase">
                              ★ Anggota Tetap
                            </span>
                          ) : m.anggotaTetap?.status === 'pending' ? (
                            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[9px] font-black uppercase">
                              ⏳ Pending Verifikasi
                            </span>
                          ) : m.anggotaTetap?.status === 'ditolak' ? (
                            <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[9px] font-black uppercase">
                              Ditolak
                            </span>
                          ) : null}
                          {hasPendingCicil && (
                            <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 text-[9px] font-black uppercase">
                              Cicilan Pending
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono">
                          {m.nomorRekening} • KCP {m.wilayah} • {aktifKoperasi ? 'Aktif Berkoperasi' : 'Belum Aktif Transaksi'}
                        </div>
                        {(isTetap || m.anggotaTetap?.status === 'pending') && (
                          <div className="text-[10px] text-slate-700 font-semibold">
                            Pokok: {formatRupiah(pokok.terbayar)}/{formatRupiah(pokok.target)} ({pokok.isLunas ? 'Lunas' : 'Cicil'}) • Kewajiban: {formatRupiah(m.anggotaTetap?.kewajibanBulanan || 60000)}/bln
                            {isTetap && !kw.isFulfilled && (
                              <span className="text-amber-700 font-bold"> • Kurang bulan ini {formatRupiah(kw.remaining)}</span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {!isTetap && (
                          <button
                            type="button"
                            onClick={() => handleToggleMemberAccess(m, !access.unlocked)}
                            className={`px-2.5 py-1.5 rounded-xl text-[10px] font-extrabold inline-flex items-center gap-1 border cursor-pointer ${
                              access.unlocked
                                ? 'bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-800'
                                : 'bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-emerald-800'
                            }`}
                            title={access.unlocked ? 'Kunci kembali tombol Menu 11' : 'Aktifkan tombol Menu 11 untuk anggota ini'}
                          >
                            {access.unlocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                            <span>{access.unlocked ? 'Kunci Menu 11' : 'Aktifkan Menu 11'}</span>
                          </button>
                        )}
                        {m.anggotaTetap && m.anggotaTetap.status !== 'draft' && (
                          <button
                            type="button"
                            onClick={() => {
                              setReviewMemberId(m.id);
                              setRejectReason('');
                            }}
                            className="px-2.5 py-1.5 rounded-xl bg-[#072a21] hover:brightness-110 text-white text-[10px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Tinjau</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

      {/* Review Modal */}
      {reviewMember && reviewMember.anggotaTetap && (
        <div className="fixed inset-0 z-[150] bg-[#041d17]/60 backdrop-blur-md flex items-center justify-center p-3">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="p-4 hws-navy-pattern-header text-white flex items-center justify-between">
              <div>
                <h4 className="font-black text-sm">Verifikasi Anggota Tetap: {reviewMember.nama}</h4>
                <div className="text-[11px] text-emerald-100/85 font-mono">
                  {reviewMember.nomorRekening} • KCP {reviewMember.wilayah}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReviewMemberId(null)}
                className="w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200">
                <div><b>NIK:</b> <span className="font-mono">{reviewMember.nik}</span></div>
                <div><b>WhatsApp:</b> {reviewMember.whatsapp}</div>
                <div><b>Email:</b> {reviewMember.email || '-'}</div>
                <div><b>Pekerjaan:</b> {reviewMember.pekerjaan || '-'}</div>
                <div className="sm:col-span-2"><b>Alamat:</b> {reviewMember.alamatLengkap}, RT {reviewMember.rt}/RW {reviewMember.rw}, {reviewMember.kelurahan}, {reviewMember.kecamatan}, {reviewMember.kota}</div>
                <div><b>Skema Pokok:</b> {reviewMember.anggotaTetap.skemaPokok === 'lunas' ? 'Lunas Sekaligus' : `Cicil Maks. ${currentCfg.maxBulanCicilanPokok} Bulan`}</div>
                <div><b>Kewajiban Bulanan:</b> <b className="text-sky-700">{formatRupiah(reviewMember.anggotaTetap.kewajibanBulanan)} / bulan</b></div>
                <div><b>Persetujuan S&K:</b> {reviewMember.anggotaTetap.setujuSyarat ? '✓ Dicentang & Disetujui' : 'Belum'}</div>
                <div><b>Waktu Pengajuan:</b> {formatWibDateLong(reviewMember.anggotaTetap.submittedAt)}</div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {reviewMember.anggotaTetap.ktpPhotoUrl && (
                  <div className="p-2.5 rounded-2xl border border-slate-200 space-y-1">
                    <div className="font-bold text-slate-700">Foto KTP (Klik untuk perbesar)</div>
                    <img
                      src={reviewMember.anggotaTetap.ktpPhotoUrl}
                      alt="KTP"
                      onClick={() => setPreviewImg(reviewMember.anggotaTetap!.ktpPhotoUrl!)}
                      className="w-full h-36 object-contain rounded-lg bg-slate-50 cursor-zoom-in"
                    />
                  </div>
                )}
                {reviewMember.anggotaTetap.tandaTanganUrl && (
                  <div className="p-2.5 rounded-2xl border border-slate-200 space-y-1">
                    <div className="font-bold text-slate-700">Tanda Tangan Digital</div>
                    <img
                      src={reviewMember.anggotaTetap.tandaTanganUrl}
                      alt="TTD"
                      className="w-full h-36 object-contain rounded-lg bg-white border border-slate-100"
                    />
                  </div>
                )}
              </div>

              {/* Daftar Cicilan / Bukti Pembayaran Pokok */}
              <div className="space-y-2">
                <div className="font-extrabold text-[#07261e]">Pembayaran Tabungan Pokok</div>
                {(reviewMember.anggotaTetap.cicilanPokok || []).map((c) => (
                  <div key={c.id} className="p-3 rounded-2xl border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      {c.buktiTransferUrl && (
                        <img
                          src={c.buktiTransferUrl}
                          alt="Bukti"
                          onClick={() => setPreviewImg(c.buktiTransferUrl!)}
                          className="w-12 h-12 rounded-lg object-cover border cursor-zoom-in"
                        />
                      )}
                      <div>
                        <div className="font-black font-mono text-[#07261e]">{formatRupiah(c.nominal)}</div>
                        <div className="text-[10px] text-slate-500">{c.tanggal} {c.jam} WIB • {c.catatan}</div>
                      </div>
                    </div>
                    {c.status === 'pending' ? (
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleVerifyCicilan(reviewMember, c, false)}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-[10px] cursor-pointer"
                        >
                          Tolak
                        </button>
                        <button
                          type="button"
                          onClick={() => handleVerifyCicilan(reviewMember, c, true)}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[10px] cursor-pointer"
                        >
                          Setujui
                        </button>
                      </div>
                    ) : (
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${c.status === 'disetujui' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                        {c.status}
                      </span>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex justify-between items-center flex-wrap gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    const html = buildSuratPernyataanPrintHtml(reviewMember, currentCfg, state);
                    printDocumentHtml(`Surat Pernyataan Anggota Tetap - ${reviewMember.nama}`, html);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Cetak Surat Pernyataan</span>
                </button>
              </div>

              {reviewMember.anggotaTetap.status === 'pending' && (
                <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 space-y-2.5">
                  <input
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="Isi alasan jika menolak pengajuan..."
                    className="w-full px-3 py-2 rounded-xl bg-white border border-amber-300 text-xs"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => handleDecisionApplication(reviewMember, false)}
                      className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <XCircle className="w-4 h-4" />
                      <span>Tolak Pengajuan</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDecisionApplication(reviewMember, true)}
                      className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-black inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Sahkan Anggota Tetap</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {previewImg && (
        <div
          className="fixed inset-0 z-[170] bg-black/80 flex items-center justify-center p-4"
          onClick={() => setPreviewImg(null)}
        >
          <img src={previewImg} alt="Preview" className="max-w-full max-h-[90vh] rounded-2xl bg-white p-2" />
        </div>
      )}
    </div>
  );
};
