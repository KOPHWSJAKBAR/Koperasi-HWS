import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  AppState,
  MemberUser,
  AdminUser,
  WilayahKoperasi,
  LockPokokRequest,
  MemberTransaction,
  PendingMutasiActionRequest,
} from '../types';
import { formatRupiah, generateNomorRekening, createAuditLog, registerMemberOnline, fetchStateFromServer, validateMemberBiodata, sortMembersDesc, getWibDateStr, formatWibDateShort, formatWibDate, canApproveByRole, getRequiredApproverLabel, filterAndDeduplicateMemberTransactions, compareMemberTransactionsDesc, getRedUnpostedMutasiEntries } from '../lib/storage';
import { downloadExcelCsv, printDocumentHtml, exportAnggotaExcel, exportAnggotaPdf } from '../lib/exportPdf';
import { KtaDigitalModal } from './KtaDigitalModal';
import { HapusTransaksiAnggotaModal } from './HapusTransaksiAnggotaModal';
import { MutasiRekeningView } from './MutasiRekeningView';
import {
  getEffectivePengaturanAnggotaTetap,
  isAdminCanManageAnggotaTetap,
  isMemberAllowedOpenAnggotaTetap,
  isMemberAnggotaTetapAktif,
  getMemberKeaktifanStatus,
  getAnggotaTetapPokokSummary,
  MemberKeaktifanCode,
  MemberKeaktifanInfo,
} from '../lib/anggotaTetap';
import {
  Users,
  UserPlus,
  Search,
  Filter,
  FileDown,
  Printer,
  ShieldAlert,
  Trash2,
  Edit,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  CheckCircle,
  X,
  CreditCard,
  AlertTriangle,
  Snowflake,
  ShieldCheck,
  Clock,
  Check,
  Send,
  KeyRound,
  FileText,
  RefreshCw,
  Receipt,
  Award,
} from 'lucide-react';

interface MemberListViewProps {
  state: AppState;
  updateState: (updater: (prev: AppState) => AppState) => Promise<void>;
  currentAdmin: AdminUser;
  onBackToDashboard?: () => void;
}

export const MemberListView: React.FC<MemberListViewProps> = ({
  state,
  updateState,
  currentAdmin,
  onBackToDashboard,
}) => {
  const [activeMemberTab, setActiveMemberTab] = useState<'terdaftar' | 'tetap'>('terdaftar');
  const [selectedKeaktifan, setSelectedKeaktifan] = useState<'semua' | MemberKeaktifanCode>('semua');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedWilayah, setSelectedWilayah] = useState<string>('semua');
  const [selectedMemberForKta, setSelectedMemberForKta] = useState<MemberUser | null>(null);
  const [editingMember, setEditingMember] = useState<MemberUser | null>(null);
  const [viewingMemberProfile, setViewingMemberProfile] = useState<MemberUser | null>(null);
  const [mutasiMember, setMutasiMember] = useState<MemberUser | null>(null);
  const [memberToFreeze, setMemberToFreeze] = useState<MemberUser | null>(null);
  const [freezeReasonInput, setFreezeReasonInput] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);
  const [lockPokokModalMember, setLockPokokModalMember] = useState<MemberUser | null>(null);
  const [showHapusTxModal, setShowHapusTxModal] = useState(false);
  const [hapusTxInitialMemberId, setHapusTxInitialMemberId] = useState<string>('semua');
  const [hapusTxInitialWilayah, setHapusTxInitialWilayah] = useState<WilayahKoperasi | 'semua'>('semua');
  const [hapusTxInitialTxId, setHapusTxInitialTxId] = useState<string | undefined>(undefined);
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const [isAddingMember, setIsAddingMember] = useState(false);
  const isAddingMemberRef = useRef(false);

  // Device Back Button: Menutup menu / modal yang telah dibuka (Req 3)
  useEffect(() => {
    const handleDeviceBack = (e: Event) => {
      if (mutasiMember) {
        e.preventDefault();
        setMutasiMember(null);
      } else if (selectedMemberForKta) {
        e.preventDefault();
        setSelectedMemberForKta(null);
      } else if (viewingMemberProfile) {
        e.preventDefault();
        setViewingMemberProfile(null);
      } else if (editingMember) {
        e.preventDefault();
        setEditingMember(null);
      } else if (memberToFreeze) {
        e.preventDefault();
        setMemberToFreeze(null);
      } else if (lockPokokModalMember) {
        e.preventDefault();
        setLockPokokModalMember(null);
      } else if (showHapusTxModal) {
        e.preventDefault();
        setShowHapusTxModal(false);
      } else if (showAddModal) {
        e.preventDefault();
        setShowAddModal(false);
      }
    };
    window.addEventListener('app:back_press', handleDeviceBack);
    return () => window.removeEventListener('app:back_press', handleDeviceBack);
  }, [mutasiMember, selectedMemberForKta, viewingMemberProfile, editingMember, memberToFreeze, lockPokokModalMember, showHapusTxModal, showAddModal]);

  // Period filter states for reports
  const [periodeTipe, setPeriodeTipe] = useState<'semua' | 'harian' | 'bulanan' | 'tahunan'>('semua');
  const [filterStartDate, setFilterStartDate] = useState('');
  const [filterEndDate, setFilterEndDate] = useState('');
  const [filterMonth, setFilterMonth] = useState(new Date().toISOString().slice(0, 7));
  const [filterYear, setFilterYear] = useState(String(new Date().getFullYear()));

  // New Member Form State (Req 2: Ditiadakan setoran awal tabungan umum & pokok)
  const [formNama, setFormNama] = useState('');
  const [formNik, setFormNik] = useState('');
  const [formWhatsapp, setFormWhatsapp] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formWilayah, setFormWilayah] = useState<WilayahKoperasi>('Cengkareng');
  const [formAlamat, setFormAlamat] = useState('');
  const [formProvinsi, setFormProvinsi] = useState('DKI Jakarta');
  const [formKota, setFormKota] = useState('Jakarta Barat');
  const [formKecamatan, setFormKecamatan] = useState('Cengkareng');
  const [formKelurahan, setFormKelurahan] = useState('');
  const [formRt, setFormRt] = useState('001');
  const [formRw, setFormRw] = useState('001');
  const [formKodePos, setFormKodePos] = useState('11740');
  const [formBank, setFormBank] = useState('Bank Central Asia (BCA)');
  const [formRekPribadi, setFormRekPribadi] = useState('');
  const [formAtasNama, setFormAtasNama] = useState('');
  const [formPassword, setFormPassword] = useState('user123');
  const [formJenisKelamin, setFormJenisKelamin] = useState('Laki-laki');
  const [formTanggalLahir, setFormTanggalLahir] = useState('1990-01-01');
  const [formPekerjaan, setFormPekerjaan] = useState('Wirausaha');
  const [formPinTransaksi, setFormPinTransaksi] = useState('123456');
  
  // Visibility toggles
  const [showFormPassword, setShowFormPassword] = useState(false);
  const [showFormPin, setShowFormPin] = useState(false);

  const resetAddMemberForm = () => {
    setFormNama('');
    setFormNik('');
    setFormWhatsapp('');
    setFormEmail('');
    setFormWilayah('Cengkareng');
    setFormAlamat('');
    setFormProvinsi('DKI Jakarta');
    setFormKota('Jakarta Barat');
    setFormKecamatan('Cengkareng');
    setFormKelurahan('');
    setFormRt('001');
    setFormRw('001');
    setFormKodePos('11740');
    setFormBank('Bank Central Asia (BCA)');
    setFormRekPribadi('');
    setFormAtasNama('');
    setFormPassword('user123');
    setFormJenisKelamin('Laki-laki');
    setFormTanggalLahir('1990-01-01');
    setFormPekerjaan('Wirausaha');
    setFormPinTransaksi('123456');
  };
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [showEditPin, setShowEditPin] = useState(false);

  const isSuperAdmin = currentAdmin.role === 'super_admin';
  const isWriter = currentAdmin.role === 'admin_write';
  const isApproval = currentAdmin.role === 'admin_approval' || currentAdmin.role === 'admin_kelola' || currentAdmin.role === 'admin_pembukuan';
  const isKelola = isApproval;
  const canViewMutasi = isSuperAdmin || isApproval || isWriter;
  const canManageAnggotaTetap = isAdminCanManageAnggotaTetap(currentAdmin);

  const handleToggleAnggotaTetapAccess = async (member: MemberUser) => {
    if (!canManageAnggotaTetap) return;
    const access = isMemberAllowedOpenAnggotaTetap(member, state);
    const nextEnabled = !access.unlocked;
    const cfg = getEffectivePengaturanAnggotaTetap(state);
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
            targetPokok: m.anggotaTetap?.targetPokok || cfg.nominalPokok,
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
          `${currentAdmin.nama} ${nextEnabled ? 'mengaktifkan' : 'mengunci'} tombol Menu 11 (Anggota Tetap) untuk ${member.nama} (${member.nomorRekening})`
        ),
        ...(prev.auditLogs || []),
      ],
    }));
  };

  // Lock/Unlock Tabungan Pokok State (Req 7)
  const [lockPokokTargetAction, setLockPokokTargetAction] = useState<'lock' | 'unlock'>('unlock');
  const [lockPokokReason, setLockPokokReason] = useState('');
  const [lockPokokError, setLockPokokError] = useState('');

  // Members pending lock/unlock approval (Req 7: diajukan admin write, disetujui admin approval)
  const pendingLockPokokMembers = state.members.filter(
    (m) => !!m.lockPokokRequest
  );

  // Members pending deletion approval
  const pendingDeleteMembers = state.members.filter(
    (m) => m.status === 'pending_deletion' || m.status === 'pending'
  );

  // Members pending freeze approval (Req 4)
  const pendingFreezeMembers = state.members.filter(
    (m) => m.status === 'pending_freeze'
  );

  // Propose account freeze (Req 4: diajukan oleh admin write)
  const handleProposeFreeze = async (member: MemberUser, reason: string) => {
    if (!reason.trim()) {
      alert('Harap masukkan alasan pembekuan akun.');
      return;
    }

    const freezeReq = {
      requestedByRole: currentAdmin.role,
      requestedByName: currentAdmin.nama,
      reason: reason.trim(),
      requestedAt: new Date().toISOString(),
      approvedByKelola: false,
      approvedByKelolaName: undefined,
      approvedBySuperAdmin: isSuperAdmin,
      approvedBySuperAdminName: isSuperAdmin ? currentAdmin.nama : undefined,
    };

    const isDirectlyFrozen = isSuperAdmin;

    await updateState((prev) => ({
      ...prev,
      members: prev.members.map((m) =>
        m.id === member.id
          ? {
              ...m,
              status: isDirectlyFrozen ? 'dibekukan' : 'pending_freeze',
              freezeRequest: freezeReq,
            }
          : m
      ),
      auditLogs: [
        createAuditLog(
          currentAdmin,
          isDirectlyFrozen ? 'Bekukan Akun Anggota' : 'Pengajuan Pembekuan Akun',
          `${currentAdmin.nama} (${currentAdmin.role}) ${isDirectlyFrozen ? 'langsung membekukan' : 'mengajukan pembekuan'} akun ${member.nama} (${member.nomorAnggota}). Alasan: ${reason}`,
          member.id
        ),
        ...prev.auditLogs,
      ],
    }));

    setMemberToFreeze(null);
    setFreezeReasonInput('');
    alert(
      isDirectlyFrozen
        ? `Akun ${member.nama} berhasil DIBEKUKAN.`
        : `Pengajuan pembekuan akun ${member.nama} berhasil dikirim! Menunggu persetujuan ${getRequiredApproverLabel(currentAdmin.role)}.`
    );
  };

  // Approve account freeze by Admin Approval (for Admin Write) or Super Admin (for Admin Write & Admin Approval)
  const handleApproveFreeze = async (member: MemberUser) => {
    const existingReq = member.freezeRequest || {
      requestedByRole: 'admin_write',
      requestedByName: 'Admin',
      reason: 'Pelanggaran ketentuan koperasi',
      requestedAt: new Date().toISOString(),
    };

    if (!canApproveByRole(existingReq.requestedByRole, currentAdmin.role)) {
      alert(`Akses Ditolak: Pengajuan pembekuan akun dari ${existingReq.requestedByName} hanya dapat disetujui oleh ${getRequiredApproverLabel(existingReq.requestedByRole)}.`);
      return;
    }

    const updatedKelola = isKelola ? true : !!existingReq.approvedByKelola;
    const updatedSuperAdmin = isSuperAdmin ? true : !!existingReq.approvedBySuperAdmin;
    const isFinalized = true;

    await updateState((prev) => ({
      ...prev,
      members: prev.members.map((m) =>
        m.id === member.id
          ? {
              ...m,
              status: 'dibekukan',
              freezeRequest: {
                ...existingReq,
                approvedByKelola: updatedKelola,
                approvedByKelolaName: isKelola ? currentAdmin.nama : existingReq.approvedByKelolaName,
                approvedBySuperAdmin: updatedSuperAdmin,
                approvedBySuperAdminName: isSuperAdmin ? currentAdmin.nama : existingReq.approvedBySuperAdminName,
              },
            }
          : m
      ),
      auditLogs: [
        createAuditLog(
          currentAdmin,
          'Persetujuan Pembekuan Akun (Final)',
          `${currentAdmin.nama} (${currentAdmin.role}) menyetujui pembekuan akun ${member.nama}`,
          member.id
        ),
        ...prev.auditLogs,
      ],
    }));

    alert(`Akun anggota ${member.nama} telah resmi DIBEKUKAN.`);
  };

  // Reject account freeze
  const handleRejectFreeze = async (member: MemberUser) => {
    await updateState((prev) => ({
      ...prev,
      members: prev.members.map((m) =>
        m.id === member.id
          ? {
              ...m,
              status: 'aktif',
              freezeRequest: undefined,
            }
          : m
      ),
      auditLogs: [
        createAuditLog(
          currentAdmin,
          'Tolak Pembekuan Akun',
          `Menolak permohonan pembekuan akun ${member.nama}`,
          member.id
        ),
        ...prev.auditLogs,
      ],
    }));
    alert(`Pengajuan pembekuan akun ${member.nama} telah dibatalkan.`);
  };

  // Unfreeze account
  const handleUnfreeze = async (member: MemberUser) => {
    if (!isSuperAdmin && !isKelola) {
      alert('Hanya Super Admin atau Admin Kelola yang dapat membuka status pembekuan akun.');
      return;
    }

    const confirmUnfreeze = confirm(`Buka pembekuan akun anggota ${member.nama} (${member.nomorAnggota})?`);
    if (!confirmUnfreeze) return;

    await updateState((prev) => ({
      ...prev,
      members: prev.members.map((m) =>
        m.id === member.id
          ? {
              ...m,
              status: 'aktif',
              freezeRequest: undefined,
            }
          : m
      ),
      auditLogs: [
        createAuditLog(
          currentAdmin,
          'Buka Pembekuan Akun (Unfreeze)',
          `Membuka status pembekuan akun ${member.nama} (${member.nomorAnggota}) kembali aktif`,
          member.id
        ),
        ...prev.auditLogs,
      ],
    }));
    alert(`Status akun ${member.nama} telah aktif kembali.`);
  };

  // Hitung status keaktifan setoran wajib Rp 2.000/hari untuk seluruh anggota
  const keaktifanMap = useMemo(() => {
    const map: Record<string, MemberKeaktifanInfo> = {};
    (state.members || []).forEach((m) => {
      map[m.id] = getMemberKeaktifanStatus(m, state);
    });
    return map;
  }, [
    state.members,
    state.setoranList,
    state.memberTransactions,
    state.deletedSetoranIds,
    state.deletedTransactionIds,
    state.profile?.biayaWajibHarian,
  ]);

  // Pisahkan daftar anggota menjadi dua:
  // 1. Daftar Anggota (belum upgrade menjadi Anggota Tetap)
  // 2. Daftar Anggota Tetap (telah upgrade / disetujui menjadi Anggota Tetap — otomatis berpindah ke sini)
  const regularMembers = useMemo(
    () => (state.members || []).filter((m) => !isMemberAnggotaTetapAktif(m)),
    [state.members]
  );
  const tetapMembers = useMemo(
    () => (state.members || []).filter((m) => isMemberAnggotaTetapAktif(m)),
    [state.members]
  );

  const tabBaseMembers = activeMemberTab === 'tetap' ? tetapMembers : regularMembers;

  // Filter berdasarkan wilayah, pencarian, dan periode terlebih dahulu agar ringkasan status akurat
  const tabFilteredBeforeStatus = tabBaseMembers.filter((m) => {
    if (selectedWilayah !== 'semua' && m.wilayah !== selectedWilayah) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const match =
        m.nama.toLowerCase().includes(q) ||
        (m.nomorRekening || '').toLowerCase().includes(q) ||
        (m.nomorAnggota || '').toLowerCase().includes(q) ||
        m.whatsapp.includes(q) ||
        m.nik.includes(q);
      if (!match) return false;
    }
    // Period filter
    const joinDate = m.terdaftarSejak || '2026-01-01';
    if (periodeTipe === 'harian') {
      if (filterStartDate && joinDate < filterStartDate) return false;
      if (filterEndDate && joinDate > filterEndDate) return false;
    } else if (periodeTipe === 'bulanan' && filterMonth) {
      if (!joinDate.startsWith(filterMonth)) return false;
    } else if (periodeTipe === 'tahunan' && filterYear) {
      if (!joinDate.startsWith(filterYear)) return false;
    }
    return true;
  });

  const keaktifanCounts = useMemo(() => {
    let aktif = 0;
    let kurang_aktif = 0;
    let tidak_aktif = 0;
    tabFilteredBeforeStatus.forEach((m) => {
      const code = keaktifanMap[m.id]?.code || 'tidak_aktif';
      if (code === 'aktif') aktif += 1;
      else if (code === 'kurang_aktif') kurang_aktif += 1;
      else tidak_aktif += 1;
    });
    return {
      semua: tabFilteredBeforeStatus.length,
      aktif,
      kurang_aktif,
      tidak_aktif,
    };
  }, [tabFilteredBeforeStatus, keaktifanMap]);

  // Filter and sort members: largest member number on top, smallest at bottom
  const filteredMembers = sortMembersDesc(
    tabFilteredBeforeStatus.filter((m) => {
      if (selectedKeaktifan !== 'semua') {
        const code = keaktifanMap[m.id]?.code || 'tidak_aktif';
        if (code !== selectedKeaktifan) return false;
      }
      return true;
    })
  );

  const renderKeaktifanBadge = (info?: MemberKeaktifanInfo, compact: boolean = false) => {
    if (!info) return null;
    const styleCls =
      info.code === 'aktif'
        ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
        : info.code === 'kurang_aktif'
        ? 'bg-amber-50 text-amber-800 border-amber-300'
        : 'bg-rose-50 text-rose-700 border-rose-300';
    const dotCls =
      info.code === 'aktif'
        ? 'bg-emerald-500'
        : info.code === 'kurang_aktif'
        ? 'bg-amber-500'
        : 'bg-rose-500';
    return (
      <div
        className="inline-flex flex-col items-center gap-0.5"
        title={`Setoran wajib: ${formatRupiah(info.totalSetorWajib)} / Target ${formatRupiah(info.targetNominal)} (${info.hariBerjalan} hari × ${formatRupiah(info.biayaHarian)}/hari sejak ${formatWibDateShort(info.tanggalDaftar)})`}
      >
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border font-black uppercase whitespace-nowrap ${
            compact ? 'text-[9px]' : 'text-[10px]'
          } ${styleCls}`}
        >
          <span className={`w-1.5 h-1.5 rounded-full ${dotCls}`} />
          {info.label}
        </span>
        <span className="text-[9px] font-mono font-bold text-slate-600 whitespace-nowrap">
          {info.persentase}% • {info.hariTercapai}/{info.hariBerjalan} hr
        </span>
      </div>
    );
  };

  // Open Lock/Unlock Tabungan Pokok Modal (Req 7)
  const handleOpenLockPokok = (member: MemberUser) => {
    setLockPokokError('');
    setLockPokokModalMember(member);
    if (member.lockPokokRequest) {
      setLockPokokTargetAction(member.lockPokokRequest.action);
      setLockPokokReason(member.lockPokokRequest.reason || '');
    } else {
      setLockPokokTargetAction(member.isPokokLocked ? 'unlock' : 'lock');
      setLockPokokReason('');
    }
  };

  // Approve lock/unlock request (by Admin Approval for Admin Write, or Super Admin for All)
  const handleApproveLockPokok = async (member: MemberUser) => {
    if (!member.lockPokokRequest) return;
    const req = member.lockPokokRequest;
    if (!canApproveByRole(req.requestedByRole, currentAdmin.role)) {
      alert(`Akses Ditolak: Pengajuan dari ${req.requestedByName} wajib disetujui oleh ${getRequiredApproverLabel(req.requestedByRole)}.`);
      return;
    }
    const newLockedStatus = req.action === 'lock';

    await updateState((prev) => ({
      ...prev,
      members: prev.members.map((m) =>
        m.id === member.id
          ? {
              ...m,
              isPokokLocked: newLockedStatus,
              lockPokokRequest: undefined,
            }
          : m
      ),
      auditLogs: [
        createAuditLog(
          currentAdmin,
          newLockedStatus ? 'Persetujuan Kunci Simpanan Wajib' : 'Persetujuan Buka Kunci Simpanan Wajib',
          `${currentAdmin.nama} (${currentAdmin.role}) menyetujui ${newLockedStatus ? 'penguncian' : 'pembukaan kunci'} simpanan wajib untuk ${member.nama} (${member.nomorAnggota}). Alasan pengajuan: ${req.reason}`,
          member.id
        ),
        ...prev.auditLogs,
      ],
    }));

    alert(`✓ Permintaan ${newLockedStatus ? 'Kunci' : 'Buka Kunci'} Simpanan Wajib untuk ${member.nama} berhasil disetujui!`);
    if (lockPokokModalMember?.id === member.id) {
      setLockPokokModalMember(null);
    }
  };

  // Reject lock/unlock request
  const handleRejectLockPokok = async (member: MemberUser) => {
    if (!member.lockPokokRequest) return;
    const req = member.lockPokokRequest;
    if (!canApproveByRole(req.requestedByRole, currentAdmin.role)) {
      alert(`Akses Ditolak: Pengajuan dari ${req.requestedByName} wajib ditolak/disetujui oleh ${getRequiredApproverLabel(req.requestedByRole)}.`);
      return;
    }

    await updateState((prev) => ({
      ...prev,
      members: prev.members.map((m) =>
        m.id === member.id
          ? {
              ...m,
              lockPokokRequest: undefined,
            }
          : m
      ),
      auditLogs: [
        createAuditLog(
          currentAdmin,
          'Penolakan Kunci/Buka Simpanan Wajib',
          `${currentAdmin.nama} (${currentAdmin.role}) menolak pengajuan ${req.action === 'lock' ? 'kunci' : 'buka kunci'} simpanan wajib untuk ${member.nama} (${member.nomorAnggota})`,
          member.id
        ),
        ...prev.auditLogs,
      ],
    }));

    alert(`Pengajuan untuk ${member.nama} telah ditolak.`);
    if (lockPokokModalMember?.id === member.id) {
      setLockPokokModalMember(null);
    }
  };

  // Submit proposal or direct execution of Lock/Unlock Tabungan Pokok
  const handleSubmitLockPokokForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setLockPokokError('');

    if (!lockPokokModalMember) return;
    if (!lockPokokReason.trim()) {
      setLockPokokError('Alasan pengajuan wajib diisi.');
      return;
    }

    const member = lockPokokModalMember;
    const targetAction = lockPokokTargetAction;

    // Hanya Super Admin yang eksekusi langsung; Admin Approval & Admin Write mengajukan persetujuan berjenjang
    if (isSuperAdmin) {
      const newLockedStatus = targetAction === 'lock';
      await updateState((prev) => ({
        ...prev,
        members: prev.members.map((m) =>
          m.id === member.id
            ? {
                ...m,
                isPokokLocked: newLockedStatus,
                lockPokokRequest: undefined,
              }
            : m
        ),
        auditLogs: [
          createAuditLog(
            currentAdmin,
            newLockedStatus ? 'Kunci Simpanan Wajib' : 'Buka Kunci Simpanan Wajib',
            `Super Admin ${currentAdmin.nama} langsung ${newLockedStatus ? 'mengunci' : 'membuka kunci'} simpanan wajib untuk ${member.nama} (${member.nomorAnggota}). Alasan: ${lockPokokReason.trim()}`,
            member.id
          ),
          ...prev.auditLogs,
        ],
      }));

      alert(`✓ Status Simpanan Wajib untuk ${member.nama} berhasil diubah menjadi ${newLockedStatus ? 'Terkunci' : 'Terbuka'}!`);
      setLockPokokModalMember(null);
      setLockPokokReason('');
      return;
    }

    // Admin Write -> disetujui Admin Approval / Super Admin; Admin Approval -> disetujui Super Admin
    const newReq: LockPokokRequest = {
      action: targetAction,
      requestedByRole: currentAdmin.role,
      requestedByName: currentAdmin.nama,
      reason: lockPokokReason.trim(),
      requestedAt: new Date().toISOString(),
    };

    await updateState((prev) => ({
      ...prev,
      members: prev.members.map((m) =>
        m.id === member.id
          ? {
              ...m,
              lockPokokRequest: newReq,
            }
          : m
      ),
      auditLogs: [
        createAuditLog(
          currentAdmin,
          'Pengajuan Kunci/Buka Simpanan Wajib',
          `${currentAdmin.nama} (${currentAdmin.role}) mengajukan ${targetAction === 'lock' ? 'kunci' : 'buka kunci'} simpanan wajib untuk ${member.nama} (${member.nomorAnggota}). Alasan: ${lockPokokReason.trim()}`,
          member.id
        ),
        ...prev.auditLogs,
      ],
    }));

    alert(`✓ Pengajuan ${targetAction === 'lock' ? 'penguncian' : 'pembukaan'} simpanan wajib untuk ${member.nama} berhasil dikirim ke ${getRequiredApproverLabel(currentAdmin.role)}!`);
    setLockPokokModalMember(null);
    setLockPokokReason('');
  };

  // Delete Member (Admin write -> Approval/Super Admin; Admin approval -> Super Admin; Super Admin -> Langsung)
  const handleDeleteMember = async (member: MemberUser) => {
    if (!isSuperAdmin && !isKelola && !isWriter) {
      alert('Anda tidak memiliki hak untuk menghapus anggota.');
      return;
    }

    if (!isSuperAdmin) {
      const targetApprover = getRequiredApproverLabel(currentAdmin.role);
      const confirmReq = confirm(
        `Ajukan penghapusan anggota ${member.nama} (${member.nomorAnggota}) ke ${targetApprover}?`
      );
      if (!confirmReq) return;

      const deleteRequest = {
        requestedByName: currentAdmin.nama,
        requestedByRole: currentAdmin.role,
        requestedAt: new Date().toISOString(),
      };

      await updateState((prev) => ({
        ...prev,
        members: prev.members.map((m) =>
          m.id === member.id ? { ...m, status: 'pending_deletion', deleteRequest } : m
        ),
        auditLogs: [
          createAuditLog(
            currentAdmin,
            'Pengajuan Hapus Anggota',
            `${currentAdmin.nama} (${currentAdmin.role}) mengajukan penghapusan anggota ${member.nama} (${member.nomorAnggota})`,
            member.id
          ),
          ...prev.auditLogs,
        ],
      }));
      alert(`Pengajuan hapus anggota berhasil dikirim. Menunggu persetujuan ${targetApprover}.`);
      return;
    }

    // Super Admin directly executes delete
    await executeApprovedDelete(member);
  };

  // Execute deletion and record to Cash Books per User Req 1
  const executeApprovedDelete = async (member: MemberUser) => {
    const reqRole = member.deleteRequest?.requestedByRole || 'admin_write';
    if (!canApproveByRole(reqRole, currentAdmin.role)) {
      alert(`Akses Ditolak: Pengajuan hapus anggota dari ${member.deleteRequest?.requestedByName || 'Admin'} hanya dapat disetujui oleh ${getRequiredApproverLabel(reqRole)}.`);
      return;
    }

    const totalSaldo = member.saldoPokok + member.saldoUmum + member.saldoZakatFitrah + member.saldoQurban;
    const confirmDelete = confirm(
      `Setujui & hapus data anggota ${member.nama} (${member.nomorAnggota})?\n` +
      `Sisa Saldo: ${formatRupiah(totalSaldo)}.\n` +
      `Saldo akan otomatis dicatat keluar dari Buku Kas Anggota dan masuk ke Buku Kas Koperasi sebagai Tutup Account.`
    );

    if (!confirmDelete) return;

    // Panggil server delete endpoint agar anggota terhapus permanen dari server (Req 8)
    try {
      await fetch('/api/members/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: member.id, adminName: currentAdmin.nama }),
      });
    } catch (e) {
      console.warn('Server delete call error fallback to state sync:', e);
    }

    const now = new Date();
    const tgl = now.toISOString().split('T')[0];

    await updateState((prev) => {
      let updatedKasList = [...prev.kasList];

      if (totalSaldo > 0) {
        // Keluar dari Buku Kas Anggota
        updatedKasList.unshift({
          id: `kas-del-ang-${Date.now()}`,
          bukuKas: 'anggota',
          tanggal: tgl,
          kategori: 'Pindah Kas Hapus Akun',
          keterangan: `pindah kas hapus account ${member.nama}`,
          tipe: 'keluar',
          nominal: totalSaldo,
          saldoKasSetelah: 0,
          inputBy: currentAdmin.nama,
          status: 'approved',
          createdAt: now.toISOString(),
        });

        // Masuk ke Buku Kas Koperasi
        updatedKasList.unshift({
          id: `kas-del-kop-${Date.now() + 1}`,
          bukuKas: 'koperasi',
          tanggal: tgl,
          kategori: 'Pindah Kas Tutup Akun',
          keterangan: `Tutup acoount ${member.nama} dan sisa saldo ${formatRupiah(totalSaldo)}`,
          tipe: 'masuk',
          nominal: totalSaldo,
          saldoKasSetelah: 0,
          inputBy: currentAdmin.nama,
          status: 'approved',
          createdAt: now.toISOString(),
        });
      }

      // Recompute running saldoKasSetelah pada buku kas
      let runAnggota = 0;
      let runKoperasi = 0;
      const sortedKas = [...updatedKasList].sort((a, b) => a.tanggal.localeCompare(b.tanggal));
      sortedKas.forEach((k) => {
        const nom = Number(k.nominal) || 0;
        if (k.bukuKas === 'anggota') {
          if (k.tipe === 'masuk') runAnggota += nom;
          else runAnggota -= nom;
          k.saldoKasSetelah = Math.max(0, runAnggota);
        } else {
          if (k.tipe === 'masuk') runKoperasi += nom;
          else runKoperasi -= nom;
          k.saldoKasSetelah = Math.max(0, runKoperasi);
        }
      });

      // Hapus seluruh mutasi transaksi anggota & catat ke deletedTransactionIds
      const memberTxIds: string[] = [];
      const remainingTx = (prev.memberTransactions || []).filter((tx) => {
        if (tx.memberId === member.id || (member.nomorRekening && tx.nomorRekening === member.nomorRekening)) {
          memberTxIds.push(tx.id);
          return false;
        }
        return true;
      });

      // Permanen kunci nomor rekening agar tidak dapat didaftarkan ulang
      const updatedUsedAccountNumbers = Array.from(
        new Set([...(prev.usedAccountNumbers || []), ...(member.nomorRekening ? [member.nomorRekening] : [])])
      );

      const audit = createAuditLog(
        currentAdmin,
        'Hapus Anggota Koperasi',
        `Menyetujui penghapusan anggota ${member.nama} (${member.nomorAnggota}). Nomor rekening dikunci, mutasi dibersihkan, saldo dialihkan ke Kas Koperasi: ${formatRupiah(totalSaldo)}`,
        member.id
      );

      return {
        ...prev,
        members: prev.members.filter((m) => m.id !== member.id),
        deletedMemberIds: Array.from(new Set([...(prev.deletedMemberIds || []), member.id])),
        deletedTransactionIds: Array.from(new Set([...(prev.deletedTransactionIds || []), ...memberTxIds])),
        usedAccountNumbers: updatedUsedAccountNumbers,
        memberTransactions: remainingTx,
        kasList: updatedKasList,
        auditLogs: [audit, ...prev.auditLogs],
      };
    });

    alert(`Anggota ${member.nama} berhasil dihapus, rekening dikunci permanen, mutasi dibersihkan, dan saldo dicatat di buku kas!`);
  };

  // Reject Deletion Request
  const handleRejectDelete = async (member: MemberUser) => {
    const reqRole = member.deleteRequest?.requestedByRole || 'admin_write';
    if (!canApproveByRole(reqRole, currentAdmin.role)) {
      alert(`Akses Ditolak: Pengajuan hapus anggota dari ${member.deleteRequest?.requestedByName || 'Admin'} hanya dapat ditolak/disetujui oleh ${getRequiredApproverLabel(reqRole)}.`);
      return;
    }
    await updateState((prev) => ({
      ...prev,
      members: prev.members.map((m) =>
        m.id === member.id ? { ...m, status: 'aktif', deleteRequest: undefined } : m
      ),
      auditLogs: [
        createAuditLog(
          currentAdmin,
          'Tolak Hapus Anggota',
          `Menolak permohonan hapus anggota ${member.nama} (${member.nomorAnggota})`,
          member.id
        ),
        ...prev.auditLogs,
      ],
    }));
    alert(`Pengajuan hapus anggota ${member.nama} ditolak.`);
  };

  // Add Member by Admin
  const handleAddMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isAddingMemberRef.current || isAddingMember) return;

    // Validasi biodata wajib & unik: Nama, NIK, Email, NO HP, No. Rekening Bank, Pemilik Rekening tidak boleh sama dengan anggota lain
    const biodataErr = validateMemberBiodata(
      {
        nama: formNama.trim(),
        nik: formNik.trim(),
        email: formEmail.trim(),
        whatsapp: formWhatsapp.trim(),
        bankPribadi: {
          namaBank: formBank,
          nomorRekening: formRekPribadi.trim(),
          atasNama: formAtasNama.trim(),
        },
      },
      state.members
    );
    if (biodataErr) {
      alert(biodataErr);
      return;
    }

    isAddingMemberRef.current = true;
    setIsAddingMember(true);

    try {
      const regDateStr = getWibDateStr();
      const { nomorRekening, nextRunningNumber } = generateNomorRekening(
        formWilayah,
        formWhatsapp,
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
        nama: formNama.trim(),
        nik: formNik.trim(),
        whatsapp: formWhatsapp.trim(),
        email: formEmail.trim(),
        wilayah: formWilayah,
        jenisKelamin: formJenisKelamin,
        tanggalLahir: formTanggalLahir,
        pekerjaan: formPekerjaan,
        alamatLengkap: formAlamat.trim(),
        provinsi: formProvinsi,
        kota: formKota,
        kecamatan: formKecamatan,
        kelurahan: formKelurahan || 'Cengkareng Barat',
        rt: formRt || '001',
        rw: formRw || '001',
        kodePos: formKodePos || '11740',
        bankPribadi: {
          namaBank: formBank,
          nomorRekening: formRekPribadi.trim(),
          atasNama: formAtasNama.trim(),
        },
        password: formPassword || 'user123',
        pinTransaksi: formPinTransaksi || '123456',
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
      const regResult = await registerMemberOnline(
        candidateMember,
        nextRunningNumber,
        currentAdmin.nama
      );

      if (!regResult.success || !regResult.member) {
        alert(regResult.error || 'Gagal menambahkan anggota baru ke server.');
        return;
      }

      const confirmedMember = regResult.member;
      resetAddMemberForm();
      setShowAddModal(false);
      alert(`✓ Anggota ${confirmedMember.nama} berhasil ditambahkan secara realtime online!\nNo. Rekening / Anggota: ${confirmedMember.nomorRekening || confirmedMember.nomorAnggota}`);
      onBackToDashboard?.();
    } finally {
      isAddingMemberRef.current = false;
      setIsAddingMember(false);
    }
  };

  // Edit Member Profile Save (Wajib isi & unik: Nama, NIK, Email, No HP, No Rek, Pemilik Rek)
  const handleSaveEditMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember) return;

    const biodataErr = validateMemberBiodata(editingMember, state.members, editingMember.id);
    if (biodataErr) {
      alert(biodataErr);
      return;
    }

    const prevTarget = state.members.find((m) => m.id === editingMember.id);
    const lockedNo = (
      prevTarget?.nomorRekening ||
      prevTarget?.nomorAnggota ||
      editingMember.nomorRekening ||
      editingMember.nomorAnggota ||
      ''
    ).trim();
    const isWilayahChanged = prevTarget && prevTarget.wilayah !== editingMember.wilayah;
    const nowIso = new Date().toISOString();

    await updateState((prev) => ({
      ...prev,
      members: prev.members.map((m) => {
        if (m.id !== editingMember.id) return m;
        const authoritativeNo = (m.nomorRekening || m.nomorAnggota || lockedNo).trim();
        return {
          ...editingMember,
          nomorRekening: authoritativeNo,
          nomorAnggota: authoritativeNo,
          updatedAt: nowIso,
        };
      }),
      auditLogs: [
        createAuditLog(
          currentAdmin,
          'Edit Profil Anggota',
          `Memperbarui profil anggota ${editingMember.nama} (No. Rekening tetap: ${lockedNo}${
            isWilayahChanged ? `, Wilayah diubah: ${prevTarget?.wilayah} → ${editingMember.wilayah}` : ''
          })`,
          editingMember.id
        ),
        ...prev.auditLogs,
      ],
    }));

    setEditingMember(null);
    alert('Data anggota berhasil diperbarui! Nomor rekening awal tetap dipertahankan.');
  };

  // Hapus 1 Mutasi Anggota (Super Admin langsung; Admin Approval/Write melalui pengajuan approval berjenjang)
  const handleDeleteSingleTx = async (tx: MemberTransaction) => {
    if (!isSuperAdmin && !isApproval && !isWriter) {
      alert('Akses Ditolak: Anda tidak memiliki hak untuk menghapus mutasi transaksi anggota.');
      return;
    }

    const member = state.members.find((m) => m.id === tx.memberId);
    setHapusTxInitialMemberId(tx.memberId);
    setHapusTxInitialWilayah(member?.wilayah || 'semua');
    setHapusTxInitialTxId(tx.id);
    setShowHapusTxModal(true);
    setViewingMemberProfile(null);
  };

  // Approval / Penolakan Mutasi Anggota (Penghapusan Mutasi, Koreksi Saldo, Bagi Hasil)
  const pendingMutasiActionRequests = (state.pendingMutasiRequests || []).filter(
    (r) => r.status === 'pending'
  );
  const actionableMutasiRequests = pendingMutasiActionRequests.filter((r) =>
    canApproveByRole(r.requestedByRole, currentAdmin.role)
  );
  const waitingMutasiRequests = pendingMutasiActionRequests.filter(
    (r) => !canApproveByRole(r.requestedByRole, currentAdmin.role)
  );

  const actionableLockPokokMembers = pendingLockPokokMembers.filter((m) =>
    canApproveByRole(m.lockPokokRequest?.requestedByRole, currentAdmin.role)
  );
  const waitingLockPokokMembers = pendingLockPokokMembers.filter(
    (m) => !canApproveByRole(m.lockPokokRequest?.requestedByRole, currentAdmin.role)
  );

  const actionableFreezeMembers = pendingFreezeMembers.filter((m) =>
    canApproveByRole(m.freezeRequest?.requestedByRole || 'admin_write', currentAdmin.role)
  );
  const waitingFreezeMembers = pendingFreezeMembers.filter(
    (m) => !canApproveByRole(m.freezeRequest?.requestedByRole || 'admin_write', currentAdmin.role)
  );

  const actionableDeleteMembers = pendingDeleteMembers.filter((m) =>
    canApproveByRole(m.deleteRequest?.requestedByRole || 'admin_write', currentAdmin.role)
  );
  const waitingDeleteMembers = pendingDeleteMembers.filter(
    (m) => !canApproveByRole(m.deleteRequest?.requestedByRole || 'admin_write', currentAdmin.role)
  );

  const handleApproveMutasiRequest = async (reqItem: PendingMutasiActionRequest, isApproved: boolean) => {
    if (!canApproveByRole(reqItem.requestedByRole, currentAdmin.role)) {
      alert(`Akses Ditolak: Pengajuan dari ${reqItem.requestedBy} wajib disetujui oleh ${getRequiredApproverLabel(reqItem.requestedByRole)}.`);
      return;
    }

    const actionLabel =
      reqItem.actionType === 'delete_tx'
        ? `Penghapusan Mutasi Anggota (${reqItem.memberNama || reqItem.wilayah || 'Semua'})`
        : reqItem.actionType === 'bagi_hasil'
        ? 'Pembagian Hasil Usaha (SHU)'
        : 'Koreksi Saldo Anggota';

    if (!confirm(`${isApproved ? 'Setujui & jalankan' : 'Tolak'} pengajuan ${actionLabel} dari ${reqItem.requestedBy}?`)) {
      return;
    }

    try {
      const res = await fetch('/api/mutasi-requests/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: reqItem.id,
          isApproved,
          adminName: currentAdmin.nama,
          adminRole: currentAdmin.role,
        }),
      });
      if (res.status === 403) {
        const err = await res.json().catch(() => ({}));
        alert(err.error || 'Akses Ditolak.');
        return;
      }
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data.state) {
          await updateState(() => data.state);
          alert(
            isApproved
              ? `✓ Pengajuan ${actionLabel} berhasil DISETUJUI dan diterapkan!`
              : `Pengajuan ${actionLabel} telah ditolak.`
          );
          return;
        }
      }
    } catch {}

    // Offline fallback untuk penolakan atau pembaruan status
    await updateState((prev) => ({
      ...prev,
      pendingMutasiRequests: (prev.pendingMutasiRequests || []).map((r) =>
        r.id === reqItem.id
          ? {
              ...r,
              status: isApproved ? 'approved' : 'rejected',
              approvedBy: currentAdmin.nama,
              approvedByRole: currentAdmin.role,
              approvedAt: new Date().toISOString(),
            }
          : r
      ),
      auditLogs: [
        createAuditLog(
          currentAdmin,
          isApproved ? `Persetujuan ${actionLabel}` : `Penolakan ${actionLabel}`,
          `${currentAdmin.nama} (${currentAdmin.role}) ${isApproved ? 'menyetujui' : 'menolak'} pengajuan dari ${reqItem.requestedBy}: "${reqItem.alasan}"`,
          reqItem.id
        ),
        ...prev.auditLogs,
      ],
    }));
    alert(isApproved ? `✓ Pengajuan ${actionLabel} disetujui.` : `Pengajuan ${actionLabel} ditolak.`);
  };

  // Export Rekap Anggota (User Req 12 & 13)
  const handleExportMembers = (format: 'pdf' | 'excel') => {
    const periodeStr =
      periodeTipe === 'semua'
        ? 'Semua Periode'
        : periodeTipe === 'harian'
        ? `${filterStartDate || 'Awal'} s/d ${filterEndDate || 'Akhir'}`
        : periodeTipe === 'bulanan'
        ? `Bulan ${filterMonth}`
        : `Tahun ${filterYear}`;

    const tabLabel = activeMemberTab === 'tetap' ? 'ANGGOTA TETAP' : 'ANGGOTA TERDAFTAR';
    const statusLabel =
      selectedKeaktifan === 'semua'
        ? ''
        : ` - STATUS ${selectedKeaktifan.replace('_', ' ').toUpperCase()}`;
    const judulLaporan = `LAPORAN DATA & TABUNGAN ${tabLabel} (${selectedWilayah.toUpperCase()})${statusLabel}`;

    const statusExportMap: Record<string, { label: string; persentase: number }> = {};
    filteredMembers.forEach((m) => {
      const info = keaktifanMap[m.id];
      if (info) {
        statusExportMap[m.id] = { label: info.label, persentase: info.persentase };
      }
    });

    if (format === 'excel') {
      // User Req 13: Kolom Nama, Wilayah, Status, Tabungan Pokok, Tabungan Qurban, Tabungan Zakat, dan Jumlah, Judul & Periode di atas, Total keseluruhan kebawah (Req 12)
      exportAnggotaExcel(filteredMembers, periodeStr, judulLaporan, statusExportMap);
    } else {
      // User Req 12: PDF dengan total keseluruhan anggota kebawah & watermark anti-pemalsuan (Req 10)
      exportAnggotaPdf(
        filteredMembers,
        periodeStr,
        selectedWilayah,
        judulLaporan,
        statusExportMap
      );
    }
  };

  // Sinkronisasi realtime data anggota dari Cloud Firestore (khusus pendaftaran dari device smartphone/PC lain)
  const handleSyncDeviceMembers = async () => {
    try {
      setIsSyncingCloud(true);
      const res = await fetch('/api/sync/firestore', { method: 'POST' });
      const data = await res.json();
      await fetchStateFromServer();
      const count = data?.totalMembers || data?.membersCount || state.members.length;
      const newAdded = data?.newMembersCount ? ` (${data.newMembersCount} anggota baru ditambahkan)` : '';
      alert(`✓ Sinkronisasi Cloud Berhasil!\nTotal ${count} anggota aktif terdaftar${newAdded}.\nSemua data pendaftaran anggota baru dari perangkat smartphone/PC lain telah tersinkronkan ke dalam sistem.`);
    } catch (err) {
      console.error('Error syncing with cloud:', err);
      await fetchStateFromServer();
      alert('✓ Data anggota telah dimuat ulang dari server.');
    } finally {
      setIsSyncingCloud(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* PENDING MUTASI ANGGOTA (HAPUS MUTASI / KOREKSI SALDO / BAGI HASIL) APPROVAL BANNER */}
      {actionableMutasiRequests.length > 0 && (
        <div className="hws-glass-card border border-rose-300 rounded-3xl p-5 shadow-xl space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-rose-50 text-rose-700 rounded-xl border border-rose-200">
                <ShieldAlert className="w-5 h-5 text-rose-600" />
              </div>
              <div>
                <h4 className="font-black text-sm text-rose-800">
                  Pengajuan Mutasi / Penghapusan Mutasi Anggota Menunggu Persetujuan Anda ({actionableMutasiRequests.length})
                </h4>
                <p className="text-[11px] text-rose-700">
                  Pengajuan dari Admin Write disetujui oleh Admin Approval / Super Admin; pengajuan dari Admin Approval disetujui oleh Super Admin.
                </p>
              </div>
            </div>
            <span className="text-[10px] font-black bg-rose-50 text-rose-700 border border-rose-200 px-2.5 py-1 rounded-full animate-pulse">
              Perlu Persetujuan
            </span>
          </div>

          <div className="space-y-2.5 pt-1">
            {actionableMutasiRequests.map((req) => (
              <div
                key={req.id}
                className="p-3.5 hws-glass-subcard rounded-2xl border border-rose-200 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-black text-xs px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                      {req.actionType === 'delete_tx'
                        ? 'Hapus Mutasi Anggota'
                        : req.actionType === 'bagi_hasil'
                        ? 'Bagi Hasil (SHU)'
                        : 'Koreksi Saldo'}
                    </span>
                    <span className="font-extrabold text-[#07261e] text-sm">
                      {req.memberNama || (req.wilayah && req.wilayah !== 'semua' ? `Wilayah ${req.wilayah}` : 'Seluruh Anggota')}
                    </span>
                    {req.memberRekening && (
                      <span className="font-mono text-slate-500 text-[11px]">({req.memberRekening})</span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-700">
                    {req.actionType === 'delete_tx' ? (
                      <>
                        Jumlah Transaksi Dihapus: <b className="text-rose-700">{req.txCount ?? (req.transactionIds?.length || 0)} Mutasi</b>
                        {typeof req.totalNominalSummary === 'number' && req.totalNominalSummary > 0 && (
                          <> • Total Nominal: <b className="font-mono text-amber-700">{formatRupiah(req.totalNominalSummary)}</b></>
                        )}
                        {req.resetBalance && (
                          <> • <span className="text-rose-700 font-bold">Reset Saldo ke Rp 0</span></>
                        )}
                      </>
                    ) : req.actionType === 'adjust_balance' ? (
                      <>
                        {req.tipe === 'masuk' ? 'Penambahan (+)' : 'Pengurangan (-)'} {req.jenisTabungan === 'pokok' ? 'Simpanan Wajib' : 'Tabungan Umum'} • Nominal: <b className="font-mono text-amber-700">{formatRupiah(req.nominal || 0)}</b> • {(req.targetIds || []).length} Anggota
                      </>
                    ) : (
                      <>
                        Bagi Hasil {req.persen}% • Tujuan: {req.tujuanKredit === 'pokok' ? 'Simpanan Wajib' : 'Tabungan Umum'} • Sumber: Kas {req.bukuKasSumber} • Estimasi: <b className="font-mono text-emerald-700">{formatRupiah(req.nominal || 0)}</b>
                      </>
                    )}
                  </div>
                  <div className="p-2 bg-white/80 rounded-xl border border-slate-200 text-[11px] text-slate-700 space-y-0.5">
                    <div>
                      <span className="text-slate-500 font-bold">Alasan:</span> <span className="italic">"{req.alasan}"</span>
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Diajukan oleh: <b className="text-[#07261e]">{req.requestedBy}</b> ({req.requestedByRole}) • {new Date(req.requestedAt).toLocaleString('id-ID')}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 self-end md:self-center">
                  <button
                    type="button"
                    onClick={() => handleApproveMutasiRequest(req, false)}
                    className="px-3.5 py-2 bg-white/90 hover:bg-white border border-[#082d23]/15 text-[#07261e] font-bold rounded-xl text-xs cursor-pointer shadow-sm"
                  >
                    Tolak
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApproveMutasiRequest(req, true)}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-black rounded-xl text-xs shadow-lg flex items-center gap-1.5 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Setujui & Terapkan</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* INFO PENGAJUAN MUTASI MENUNGGU OTORITAS LEBIH TINGGI (ADMIN WRITE / ADMIN APPROVAL) */}
      {(isWriter || isApproval) && waitingMutasiRequests.length > 0 && (
        <div className="hws-glass-card border border-amber-300 rounded-3xl p-4 shadow-xl space-y-2">
          <div className="flex items-center gap-2 text-amber-800 text-xs font-bold">
            <Clock className="w-4 h-4 text-amber-600 animate-spin" />
            <span>Pengajuan Mutasi / Penghapusan Mutasi Menunggu Persetujuan Lebih Tinggi ({waitingMutasiRequests.length})</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            {waitingMutasiRequests.map((req) => (
              <div key={req.id} className="p-3 hws-glass-subcard rounded-2xl flex justify-between items-center gap-2">
                <div className="min-w-0">
                  <div className="font-extrabold text-[#07261e] text-xs truncate">
                    {req.actionType === 'delete_tx' ? 'Hapus Mutasi' : req.actionType === 'bagi_hasil' ? 'Bagi Hasil' : 'Koreksi Saldo'} — {req.memberNama || req.wilayah || 'Anggota'}
                  </div>
                  <div className="text-[10px] text-slate-600 truncate">
                    Oleh: {req.requestedBy} ({req.requestedByRole}) • "{req.alasan}"
                  </div>
                </div>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                  Menunggu {getRequiredApproverLabel(req.requestedByRole)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PENDING LOCK / BUKA TABUNGAN POKOK APPROVAL ALERT BOX (Sesuai Hierarki Role) */}
      {actionableLockPokokMembers.length > 0 && (
        <div className="hws-glass-card border border-sky-300 rounded-3xl p-5 shadow-xl space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-sky-50 text-sky-700 rounded-xl border border-sky-200">
                <KeyRound className="w-5 h-5 text-sky-600" />
              </div>
              <div>
                <h4 className="font-black text-sm text-[#07261e]">
                  Permintaan Kunci / Buka Simpanan Wajib Menunggu Persetujuan Anda ({actionableLockPokokMembers.length} Anggota)
                </h4>
                <p className="text-[11px] text-slate-600">
                  Pengajuan dari Admin Write disetujui Admin Approval / Super Admin; pengajuan dari Admin Approval disetujui Super Admin.
                </p>
              </div>
            </div>
            <span className="text-[10px] font-black bg-sky-50 text-sky-700 border border-sky-200 px-2.5 py-1 rounded-full animate-pulse">
              Persetujuan Berjenjang
            </span>
          </div>

          <div className="space-y-2.5 pt-1">
            {actionableLockPokokMembers.map((m) => {
              const req = m.lockPokokRequest!;
              const isToLock = req.action === 'lock';
              return (
                <div
                  key={m.id}
                  className="p-3.5 hws-glass-subcard rounded-2xl border border-sky-200 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-extrabold text-[#07261e] text-sm">
                        {m.nama}
                      </span>
                      <span className="font-mono text-slate-500 text-[11px]">
                        ({m.nomorRekening || m.nomorAnggota})
                      </span>
                      <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-full border inline-flex items-center gap-1 ${
                        isToLock
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}>
                        {isToLock ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                        {isToLock ? 'Diajukan KUNCI' : 'Diajukan BUKA KUNCI'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600">
                      Saldo Simpanan Wajib: <span className="font-mono font-bold text-amber-700">{formatRupiah(m.saldoPokok)}</span> • Status Saat Ini: <span className={m.isPokokLocked ? 'text-rose-700 font-bold' : 'text-emerald-700 font-bold'}>{m.isPokokLocked ? 'Terkunci' : 'Terbuka'}</span> • Wilayah: <span className="text-[#07261e] font-semibold">{m.wilayah}</span>
                    </div>
                    <div className="p-2.5 bg-white/85 rounded-xl border border-slate-200 text-[11px] text-slate-700 mt-1 space-y-1">
                      <div>
                        <span className="text-slate-500 font-bold">Alasan Pengajuan:</span> <span className="italic font-medium text-[#07261e]">"{req.reason}"</span>
                      </div>
                      <div className="text-[10px] text-slate-500">
                        Diajukan oleh: <b className="text-[#07261e]">{req.requestedByName}</b> ({req.requestedByRole}) • {new Date(req.requestedAt).toLocaleString('id-ID')}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 self-end md:self-center">
                    <button
                      type="button"
                      onClick={() => handleRejectLockPokok(m)}
                      className="px-3.5 py-2 bg-white/90 hover:bg-white border border-[#082d23]/15 text-[#07261e] font-bold rounded-xl text-xs transition-colors cursor-pointer shadow-sm"
                    >
                      Tolak
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApproveLockPokok(m)}
                      className={`px-4 py-2 font-black rounded-xl text-xs shadow-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                        isToLock
                          ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-rose-600/20'
                          : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-600/20'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{isToLock ? 'Setujui Penguncian' : 'Setujui Buka Kunci'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* PENDING LOCK / BUKA TABUNGAN POKOK INFO BOX FOR WAITING REQUESTS */}
      {(isWriter || isApproval) && waitingLockPokokMembers.length > 0 && (
        <div className="hws-glass-card border border-sky-300 rounded-3xl p-4 shadow-xl space-y-2">
          <div className="flex items-center gap-2 text-sky-800 text-xs font-bold">
            <Clock className="w-4 h-4 text-sky-600 animate-spin" />
            <span>Pengajuan Kunci / Buka Simpanan Wajib Menunggu Otoritas Lebih Tinggi ({waitingLockPokokMembers.length})</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs">
            {waitingLockPokokMembers.map((m) => (
              <div key={m.id} className="p-3 hws-glass-subcard rounded-2xl flex justify-between items-center gap-2">
                <div>
                  <div className="font-extrabold text-[#07261e] text-xs">{m.nama}</div>
                  <div className="text-[11px] text-slate-600 italic truncate max-w-xs">"{m.lockPokokRequest?.reason}"</div>
                </div>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md shrink-0 ${
                  m.lockPokokRequest?.action === 'lock' ? 'bg-rose-50 text-rose-700 border border-rose-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                }`}>
                  Menunggu {getRequiredApproverLabel(m.lockPokokRequest?.requestedByRole)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PENDING FREEZE APPROVAL ALERT BOX */}
      {actionableFreezeMembers.length > 0 && (
        <div className="hws-glass-card border border-amber-300 rounded-3xl p-5 shadow-xl space-y-3">
          <div className="flex items-center gap-2.5">
            <Snowflake className="w-5 h-5 text-amber-600" />
            <h4 className="font-black text-sm text-amber-800">
              Permintaan Pembekuan Akun Anggota Menunggu Persetujuan ({actionableFreezeMembers.length} Akun)
            </h4>
          </div>
          <p className="text-xs text-amber-800">
            Pengajuan dari Admin Write disetujui oleh Admin Approval / Super Admin; pengajuan dari Admin Approval disetujui oleh Super Admin.
          </p>
          <div className="space-y-2 pt-1">
            {actionableFreezeMembers.map((m) => {
              const req = m.freezeRequest;
              return (
                <div
                  key={m.id}
                  className="p-3 hws-glass-subcard rounded-2xl border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <div className="font-extrabold text-[#07261e]">
                      {m.nama}
                    </div>
                    <div className="text-[11px] text-slate-600">
                      No. Rekening / Anggota: <span className="font-mono text-amber-700 font-bold">{m.nomorRekening || m.nomorAnggota}</span> • Wilayah: {m.wilayah}
                    </div>
                    <div className="text-[11px] text-amber-800 mt-1">
                      Alasan: <span className="italic font-medium">"{req?.reason || 'Pelanggaran ketentuan'}"</span> • Diajukan oleh: <b>{req?.requestedByName || 'Admin'}</b> ({req?.requestedByRole || 'admin_write'})
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleRejectFreeze(m)}
                      className="px-3 py-1.5 bg-white/90 hover:bg-white border border-[#082d23]/15 text-[#07261e] font-bold rounded-xl cursor-pointer shadow-sm"
                    >
                      Tolak
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApproveFreeze(m)}
                      className="px-3 py-1.5 hws-navy-pattern-header hover:brightness-110 text-white font-black rounded-xl shadow cursor-pointer"
                    >
                      Setujui Pembekuan
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* PENDING DELETION APPROVAL ALERT BOX */}
      {actionableDeleteMembers.length > 0 && (
        <div className="hws-glass-card border border-rose-300 rounded-3xl p-5 shadow-xl space-y-3">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-5 h-5 text-rose-600" />
            <h4 className="font-black text-sm text-rose-800">
              Permintaan Hapus Anggota Menunggu Persetujuan Anda ({actionableDeleteMembers.length} Anggota)
            </h4>
          </div>
          <p className="text-xs text-rose-700">
            Jika disetujui, saldo terakhir anggota akan dicatat keluar dari Buku Kas Anggota dan masuk ke Kas Koperasi sebagai Tutup Account.
          </p>
          <div className="space-y-2 pt-1">
            {actionableDeleteMembers.map((m) => {
              const total = m.saldoPokok + m.saldoUmum + m.saldoZakatFitrah + m.saldoQurban;
              return (
                <div
                  key={m.id}
                  className="p-3 hws-glass-subcard rounded-2xl border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <div className="font-extrabold text-[#07261e]">
                      {m.nama}
                    </div>
                    <div className="text-[11px] text-slate-600">
                      No. Rekening / Anggota: <span className="font-mono text-amber-700 font-bold">{m.nomorRekening || m.nomorAnggota}</span> • Wilayah: {m.wilayah}
                    </div>
                    <div className="text-[11px] text-amber-800 font-bold mt-0.5">
                      Sisa Saldo Terakhir: {formatRupiah(total)}
                      {m.deleteRequest && (
                        <span className="text-slate-600 font-normal ml-2">
                          • Diajukan oleh: <b className="text-[#07261e]">{m.deleteRequest.requestedByName}</b> ({m.deleteRequest.requestedByRole})
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleRejectDelete(m)}
                      className="px-3 py-1.5 bg-white/90 hover:bg-white border border-[#082d23]/15 text-[#07261e] rounded-xl font-bold cursor-pointer shadow-sm"
                    >
                      Tolak
                    </button>
                    <button
                      type="button"
                      onClick={() => executeApprovedDelete(m)}
                      className="px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white font-black rounded-xl shadow cursor-pointer"
                    >
                      Setujui Hapus & Catat ke Buku Kas
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {(isWriter || isApproval) && (waitingFreezeMembers.length > 0 || waitingDeleteMembers.length > 0) && (
        <div className="hws-glass-card border border-amber-300 rounded-3xl p-4 shadow-xl space-y-2 text-xs">
          <div className="flex items-center gap-2 text-amber-800 font-bold">
            <Clock className="w-4 h-4 text-amber-600 animate-spin" />
            <span>Pengajuan Pembekuan / Hapus Anggota Menunggu Persetujuan Lebih Tinggi ({waitingFreezeMembers.length + waitingDeleteMembers.length})</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {waitingFreezeMembers.map((m) => (
              <div key={`wait-frz-${m.id}`} className="p-2.5 hws-glass-subcard rounded-xl flex justify-between items-center gap-2">
                <span className="font-bold text-[#07261e] truncate">Bekukan: {m.nama}</span>
                <span className="text-[10px] text-amber-700 font-bold shrink-0">Menunggu {getRequiredApproverLabel(m.freezeRequest?.requestedByRole)}</span>
              </div>
            ))}
            {waitingDeleteMembers.map((m) => (
              <div key={`wait-del-${m.id}`} className="p-2.5 hws-glass-subcard rounded-xl flex justify-between items-center gap-2">
                <span className="font-bold text-[#07261e] truncate">Hapus Akun: {m.nama}</span>
                <span className="text-[10px] text-rose-700 font-bold shrink-0">Menunggu {getRequiredApproverLabel(m.deleteRequest?.requestedByRole)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Header Card */}
      <div className="hws-glass-card rounded-3xl p-5 sm:p-6 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h3 className="text-base sm:text-lg font-extrabold text-[#07261e] flex items-center gap-2">
              <Users className="w-5 h-5 text-amber-600" />
              Kelola & Rekapitulasi Data Anggota Koperasi
            </h3>
            <p className="text-xs text-slate-600">
              Total {state.members.length} anggota ({regularMembers.length} Anggota Terdaftar • {tetapMembers.length} Anggota Tetap) • Urutan terbaru di atas
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(isSuperAdmin || isWriter) && (
              <button
                type="button"
                onClick={() => {
                  resetAddMemberForm();
                  setShowAddModal(true);
                }}
                className="py-2 px-3.5 hws-navy-pattern-header hover:brightness-110 text-white text-xs font-black rounded-xl shadow-lg flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <UserPlus className="w-4 h-4 text-amber-300" />
                + Tambah Anggota Baru
              </button>
            )}

            <button
              type="button"
              onClick={handleSyncDeviceMembers}
              disabled={isSyncingCloud}
              className={`py-2 px-3 text-xs rounded-xl font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                isSyncingCloud
                  ? 'bg-sky-50 text-sky-700 border border-sky-200 cursor-wait'
                  : 'bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 shadow-sm'
              }`}
              title="Sinkronkan data pendaftaran anggota baru dari perangkat smartphone/PC lain melalui Cloud Firestore"
            >
              <RefreshCw className={`w-4 h-4 ${isSyncingCloud ? 'animate-spin text-sky-600' : 'text-sky-600'}`} />
              {isSyncingCloud ? 'Menyinkronkan...' : 'Sinkronkan Anggota Device'}
            </button>

            <button
              onClick={() => handleExportMembers('pdf')}
              className="py-2 px-3 bg-white/90 hover:bg-white text-xs text-amber-700 border border-amber-300 rounded-xl font-bold flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              <Printer className="w-4 h-4" />
              Cetak PDF
            </button>
            <button
              onClick={() => handleExportMembers('excel')}
              className="py-2 px-3 bg-white/90 hover:bg-white text-xs text-emerald-700 border border-emerald-300 rounded-xl font-bold flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              <FileDown className="w-4 h-4" />
              Unduh Excel
            </button>
          </div>
        </div>

        {/* Dua Tab Daftar Anggota: 1. Anggota Terdaftar & 2. Anggota Tetap */}
        <div className="mt-4 flex flex-col gap-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setActiveMemberTab('terdaftar');
                setSelectedKeaktifan('semua');
              }}
              className={`p-3 rounded-2xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                activeMemberTab === 'terdaftar'
                  ? 'hws-navy-pattern-header text-white border-[#082d23] shadow-lg'
                  : 'bg-white/85 hover:bg-white text-[#07261e] border-[#082d23]/15'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    activeMemberTab === 'terdaftar'
                      ? 'bg-white/15 text-amber-300 border border-white/25'
                      : 'bg-amber-50 text-amber-700 border border-amber-200'
                  }`}
                >
                  <Users className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-black truncate">1. Daftar Anggota</div>
                  <div
                    className={`text-[10px] truncate ${
                      activeMemberTab === 'terdaftar' ? 'text-white/75' : 'text-slate-500'
                    }`}
                  >
                    Anggota terdaftar reguler (belum upgrade)
                  </div>
                </div>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-xs font-black font-mono shrink-0 ${
                  activeMemberTab === 'terdaftar'
                    ? 'bg-amber-300 text-[#07261e]'
                    : 'bg-slate-100 text-[#07261e]'
                }`}
              >
                {regularMembers.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveMemberTab('tetap');
                setSelectedKeaktifan('semua');
              }}
              className={`p-3 rounded-2xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                activeMemberTab === 'tetap'
                  ? 'bg-emerald-800 text-white border-emerald-900 shadow-lg'
                  : 'bg-white/85 hover:bg-white text-[#07261e] border-[#082d23]/15'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    activeMemberTab === 'tetap'
                      ? 'bg-white/15 text-emerald-200 border border-white/25'
                      : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  }`}
                >
                  <Award className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-black truncate">2. Daftar Anggota Tetap</div>
                  <div
                    className={`text-[10px] truncate ${
                      activeMemberTab === 'tetap' ? 'text-emerald-100' : 'text-slate-500'
                    }`}
                  >
                    Otomatis pindah setelah upgrade disetujui
                  </div>
                </div>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-xs font-black font-mono shrink-0 ${
                  activeMemberTab === 'tetap'
                    ? 'bg-amber-300 text-[#07261e]'
                    : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                {tetapMembers.length}
              </span>
            </button>
          </div>

          {/* Filter & Ringkasan Status Setoran Wajib Rp 2.000/hari */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => setSelectedKeaktifan('semua')}
                className={`px-2.5 py-1 rounded-full border font-bold transition-all cursor-pointer ${
                  selectedKeaktifan === 'semua'
                    ? 'bg-[#07261e] text-white border-[#07261e]'
                    : 'bg-white/85 text-slate-700 border-slate-200 hover:bg-white'
                }`}
              >
                Semua ({keaktifanCounts.semua})
              </button>
              <button
                type="button"
                onClick={() => setSelectedKeaktifan('aktif')}
                className={`px-2.5 py-1 rounded-full border font-bold transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                  selectedKeaktifan === 'aktif'
                    ? 'bg-emerald-600 text-white border-emerald-700'
                    : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${selectedKeaktifan === 'aktif' ? 'bg-white' : 'bg-emerald-500'}`} />
                Aktif ≥80% ({keaktifanCounts.aktif})
              </button>
              <button
                type="button"
                onClick={() => setSelectedKeaktifan('kurang_aktif')}
                className={`px-2.5 py-1 rounded-full border font-bold transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                  selectedKeaktifan === 'kurang_aktif'
                    ? 'bg-amber-600 text-white border-amber-700'
                    : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${selectedKeaktifan === 'kurang_aktif' ? 'bg-white' : 'bg-amber-500'}`} />
                Kurang Aktif ≥50% ({keaktifanCounts.kurang_aktif})
              </button>
              <button
                type="button"
                onClick={() => setSelectedKeaktifan('tidak_aktif')}
                className={`px-2.5 py-1 rounded-full border font-bold transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                  selectedKeaktifan === 'tidak_aktif'
                    ? 'bg-rose-600 text-white border-rose-700'
                    : 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${selectedKeaktifan === 'tidak_aktif' ? 'bg-white' : 'bg-rose-500'}`} />
                Tidak Aktif &lt;50% ({keaktifanCounts.tidak_aktif})
              </button>
            </div>
            <div className="text-[10px] text-slate-500 font-medium">
              Basis status: setoran {formatRupiah(state.profile?.biayaWajibHarian || 2000)}/hari sejak tanggal daftar
            </div>
          </div>
        </div>

        {/* Search & Region Filter */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4">
          <div className="sm:col-span-2 relative">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama, NIK, No. Rekening / Anggota, No. HP..."
              className="w-full pl-9 pr-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
            />
          </div>

          <div>
            <select
              value={selectedWilayah}
              onChange={(e) => setSelectedWilayah(e.target.value)}
              className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e] font-semibold focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
            >
              <option value="semua">Semua Wilayah</option>
              <option value="Cengkareng">Wilayah Cengkareng</option>
              <option value="Kalideres">Wilayah Kalideres</option>
              <option value="Kembangan">Wilayah Kembangan</option>
              <option value="Kebon Jeruk">Wilayah Kebon Jeruk</option>
            </select>
          </div>
        </div>

        {/* Filter Periode Laporan per req 2 */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 mt-3 pt-3 border-t border-slate-200 text-xs">
          <div>
            <label className="block text-[10px] font-bold text-slate-600 mb-1">Periode Rekap</label>
            <select
              value={periodeTipe}
              onChange={(e) => setPeriodeTipe(e.target.value as any)}
              className="w-full px-2.5 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-lg text-[#07261e]"
            >
              <option value="semua">Semua Periode</option>
              <option value="harian">Harian (Rentang Tanggal)</option>
              <option value="bulanan">Bulanan</option>
              <option value="tahunan">Tahunan</option>
            </select>
          </div>

          {periodeTipe === 'harian' && (
            <>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">Dari Tanggal</label>
                <input
                  type="date"
                  value={filterStartDate}
                  onChange={(e) => setFilterStartDate(e.target.value)}
                  className="w-full px-2 py-1 bg-white/90 border border-[#082d23]/20 rounded-lg text-[#07261e]"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">Sampai Tanggal</label>
                <input
                  type="date"
                  value={filterEndDate}
                  onChange={(e) => setFilterEndDate(e.target.value)}
                  className="w-full px-2 py-1 bg-white/90 border border-[#082d23]/20 rounded-lg text-[#07261e]"
                />
              </div>
            </>
          )}

          {periodeTipe === 'bulanan' && (
            <div>
              <label className="block text-[10px] font-bold text-slate-600 mb-1">Pilih Bulan</label>
              <input
                type="month"
                value={filterMonth}
                onChange={(e) => setFilterMonth(e.target.value)}
                className="w-full px-2 py-1 bg-white/90 border border-[#082d23]/20 rounded-lg text-[#07261e]"
              />
            </div>
          )}

          {periodeTipe === 'tahunan' && (
            <div>
              <label className="block text-[10px] font-bold text-slate-600 mb-1">Pilih Tahun</label>
              <input
                type="number"
                min="2020"
                max="2035"
                value={filterYear}
                onChange={(e) => setFilterYear(e.target.value)}
                className="w-full px-2 py-1 bg-white/90 border border-[#082d23]/20 rounded-lg text-[#07261e]"
              />
            </div>
          )}
        </div>
      </div>

      {/* Members Table */}
      <div className="hws-glass-card rounded-3xl p-5 sm:p-6 shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-emerald-950/5 text-slate-700 font-bold uppercase text-[10px]">
                <th className="py-2.5 px-2 text-center w-10">No</th>
                <th className="py-2.5 px-3">No. Rekening / Anggota</th>
                <th className="py-2.5 px-3">Nama & Kontak</th>
                <th className="py-2.5 px-3">Wilayah</th>
                <th className="py-2.5 px-3 text-center">Status Setoran</th>
                <th className="py-2.5 px-3 text-right">Simp. Wajib</th>
                <th className="py-2.5 px-3 text-right">Tab. Umum</th>
                <th className="py-2.5 px-3 text-right">Zakat & Qurban</th>
                <th className="py-2.5 px-3 text-center">Lock Wajib</th>
                <th className="py-2.5 px-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80">
              {filteredMembers.map((member, index) => (
                <tr key={member.id} className="hover:bg-emerald-950/5 transition-colors">
                  <td className="py-3 px-2 text-center font-mono text-[11px] font-bold text-slate-500">
                    {index + 1}
                  </td>
                  <td className="py-3 px-3">
                    <div className="font-mono font-bold text-amber-700">{member.nomorRekening || member.nomorAnggota}</div>
                    <div className="text-[10px] text-slate-500 mt-0.5 whitespace-nowrap">
                      Daftar: {formatWibDateShort(member.terdaftarSejak)}
                    </div>
                  </td>
                  <td className="py-3 px-3">
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold text-[#07261e] uppercase">{member.nama}</span>
                      {member.status === 'dibekukan' && (
                        <span className="inline-flex items-center gap-1 text-[9px] px-1.5 py-0.2 rounded-full bg-rose-50 text-rose-700 border border-rose-200 font-black uppercase">
                          <Snowflake className="w-2.5 h-2.5" /> DIBEKUKAN
                        </span>
                      )}
                      {member.status === 'pending_freeze' && (
                        <span className="inline-flex items-center gap-1 text-[9px] px-1.5 py-0.2 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-black uppercase">
                          ⏳ PENDING BEKU
                        </span>
                      )}
                      {member.status === 'pending_deletion' && (
                        <span className="inline-flex items-center gap-1 text-[9px] px-1.5 py-0.2 rounded-full bg-rose-50 text-rose-700 border border-rose-200 font-black uppercase">
                          ⚠️ PENDING HAPUS
                        </span>
                      )}
                      {isMemberAnggotaTetapAktif(member) && (
                        <span className="inline-flex items-center gap-1 text-[9px] px-1.5 py-0.2 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 font-black uppercase">
                          <Award className="w-2.5 h-2.5" /> TETAP
                        </span>
                      )}
                      {!isMemberAnggotaTetapAktif(member) && member.anggotaTetap?.status === 'pending' && (
                        <span className="inline-flex items-center gap-1 text-[9px] px-1.5 py-0.2 rounded-full bg-sky-100 text-sky-800 border border-sky-300 font-black uppercase">
                          ⏳ CALON TETAP
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-600">
                      WA: {member.whatsapp} • NIK: {member.nik}
                    </div>
                    {activeMemberTab === 'tetap' && member.anggotaTetap && (() => {
                      const pokokSum = getAnggotaTetapPokokSummary(
                        member,
                        getEffectivePengaturanAnggotaTetap(state)
                      );
                      return (
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                            Wajib: {formatRupiah(member.anggotaTetap.kewajibanBulanan || 60000)}/bln
                          </span>
                          <span
                            className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${
                              pokokSum.isLunas
                                ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                : 'bg-amber-50 text-amber-800 border-amber-300'
                            }`}
                          >
                            {pokokSum.isLunas
                              ? 'Pokok Lunas'
                              : `Pokok: ${formatRupiah(pokokSum.terbayar)} / ${formatRupiah(pokokSum.target)}`}
                          </span>
                        </div>
                      );
                    })()}
                  </td>
                  <td className="py-3 px-3">
                    <span className="py-0.5 px-2 bg-white/90 border border-[#082d23]/15 rounded-lg text-[#07261e] text-[10px] font-bold">
                      {member.wilayah}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-center">
                    {renderKeaktifanBadge(keaktifanMap[member.id], true)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono font-bold text-amber-700">
                    {formatRupiah(member.saldoPokok)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono font-bold text-sky-700">
                    {formatRupiah(member.saldoUmum)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono font-bold text-emerald-700">
                    {formatRupiah(member.saldoZakatFitrah + member.saldoQurban)}
                  </td>
                  <td className="py-3 px-3 text-center">
                    {member.lockPokokRequest ? (
                      <button
                        type="button"
                        onClick={() => handleOpenLockPokok(member)}
                        title={`Menunggu Approval: ${member.lockPokokRequest.action === 'lock' ? 'Kunci' : 'Buka Kunci'}. Alasan: "${member.lockPokokRequest.reason}"`}
                        className="p-1.5 rounded-lg border text-[10px] font-extrabold inline-flex items-center gap-1 bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-800 transition-all cursor-pointer shadow-sm animate-pulse"
                      >
                        <Clock className="w-3 h-3 text-amber-600" />
                        <span>⏳ Pending {member.lockPokokRequest.action === 'lock' ? 'Lock' : 'Buka'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleOpenLockPokok(member)}
                        title={member.isPokokLocked ? 'Terkunci (Klik untuk ajukan buka kunci)' : 'Terbuka (Klik untuk ajukan kunci)'}
                        className={`p-1.5 rounded-lg border text-[10px] font-bold inline-flex items-center gap-1 transition-all cursor-pointer ${
                          member.isPokokLocked
                            ? 'bg-rose-50 hover:bg-rose-100 border-rose-200 text-rose-700'
                            : 'bg-emerald-50 hover:bg-emerald-100 border-emerald-200 text-emerald-700'
                        }`}
                      >
                        {member.isPokokLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                        {member.isPokokLocked ? 'Locked' : 'Open'}
                      </button>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right">
                    <div className="flex justify-end gap-1.5">
                      {/* Super Admin, Admin Approval, dan Admin Write dapat melihat Mutasi Rekening Anggota */}
                      {canViewMutasi && (
                        <button
                          type="button"
                          onClick={() => setMutasiMember(member)}
                          className="px-2 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-[10px] font-bold inline-flex items-center gap-1 transition-all cursor-pointer"
                          title={`Lihat Mutasi Rekening ${member.nama}`}
                        >
                          <Receipt className="w-3.5 h-3.5 text-indigo-600" />
                          <span className="hidden lg:inline">Mutasi</span>
                        </button>
                      )}

                      {/* Req 14: Admin Super, Admin Write, dan Admin Approval dapat melihat profile anggota */}
                      <button
                        onClick={() => setViewingMemberProfile(member)}
                        className="p-1.5 bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-700 rounded-lg cursor-pointer"
                        title="Lihat Profil Lengkap Anggota"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>

                      <button
                        onClick={() => setSelectedMemberForKta(member)}
                        className="p-1.5 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 rounded-lg cursor-pointer"
                        title="Lihat KTA Digital"
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                      </button>

                      {/* Req 14: Admin Super, Admin Write, dan Admin Approval dapat mengganti profile anggota */}
                      <button
                        onClick={() => setEditingMember({ ...member })}
                        className="p-1.5 bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 rounded-lg cursor-pointer"
                        title="Edit Profil & Data Anggota"
                      >
                        <Edit className="w-3.5 h-3.5" />
                      </button>

                      {/* Req 4: Akun anggota dapat dibekukan dengan pengajuan admin write dan disetujui admin kelola & super admin */}
                      {member.status === 'dibekukan' ? (
                        (isSuperAdmin || isKelola) && (
                          <button
                            onClick={() => handleUnfreeze(member)}
                            className="p-1.5 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 rounded-lg cursor-pointer"
                            title="Buka Pembekuan Akun (Aktifkan)"
                          >
                            <CheckCircle className="w-3.5 h-3.5" />
                          </button>
                        )
                      ) : (
                        <button
                          onClick={() => {
                            setMemberToFreeze(member);
                            setFreezeReasonInput('');
                          }}
                          className="p-1.5 bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-700 rounded-lg cursor-pointer"
                          title="Ajukan Pembekuan Akun (Freeze)"
                        >
                          <Snowflake className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {(isSuperAdmin || isWriter || isApproval) && (
                        <button
                          onClick={() => handleDeleteMember(member)}
                          className="p-1.5 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 rounded-lg cursor-pointer"
                          title={isSuperAdmin ? 'Hapus Anggota (Pindah Saldo ke Koperasi)' : `Ajukan Hapus Anggota ke ${getRequiredApproverLabel(currentAdmin.role)}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {(isSuperAdmin || isApproval || isWriter) && (
                        <button
                          type="button"
                          onClick={() => {
                            setHapusTxInitialMemberId(member.id);
                            setHapusTxInitialWilayah(member.wilayah);
                            setShowHapusTxModal(true);
                          }}
                          className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-300 rounded-lg transition-colors cursor-pointer"
                          title={isSuperAdmin ? `Hapus Transaksi ${member.nama}` : `Ajukan Hapus Mutasi ${member.nama} ke ${getRequiredApproverLabel(currentAdmin.role)}`}
                        >
                          <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                        </button>
                      )}

                      {canManageAnggotaTetap && !isMemberAnggotaTetapAktif(member) && (() => {
                        const acc = isMemberAllowedOpenAnggotaTetap(member, state);
                        return (
                          <button
                            type="button"
                            onClick={() => handleToggleAnggotaTetapAccess(member)}
                            className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                              acc.unlocked
                                ? 'bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-emerald-700'
                                : 'bg-slate-50 hover:bg-amber-50 border-slate-300 text-slate-600'
                            }`}
                            title={
                              acc.unlocked
                                ? `Menu 11 Anggota Tetap Terbuka untuk ${member.nama} (Klik untuk mengunci)`
                                : `Aktifkan Menu 11 Anggota Tetap untuk ${member.nama}`
                            }
                          >
                            <Award className="w-3.5 h-3.5" />
                          </button>
                        );
                      })()}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {filteredMembers.length === 0 && (
            <div className="text-center py-8 text-slate-500 text-xs">
              {activeMemberTab === 'tetap'
                ? 'Belum ada data Anggota Tetap yang sesuai filter. Anggota yang telah disetujui upgrade akan otomatis berpindah ke daftar ini.'
                : 'Tidak ada data anggota terdaftar yang sesuai filter.'}
            </div>
          )}
        </div>
      </div>

      {/* Modal KTA Digital */}
      {selectedMemberForKta && (
        <KtaDigitalModal
          member={selectedMemberForKta}
          onClose={() => setSelectedMemberForKta(null)}
        />
      )}

      {/* Modal Edit Member */}
      {editingMember && (
        <div className="fixed inset-0 z-50 bg-[#041d17]/55 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white/92 backdrop-blur-2xl border border-white text-[#07261e] w-full max-w-lg rounded-3xl shadow-2xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="p-4 sm:p-5 hws-navy-pattern-header border-b border-white/15 flex justify-between items-center text-white shrink-0">
              <h3 className="text-sm font-extrabold text-white">
                Edit Profil Anggota: {editingMember.nama}
              </h3>
              <button onClick={() => setEditingMember(null)} className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer transition-colors">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditMember} className="p-5 space-y-3 text-xs overflow-y-auto flex-1">
              <div className="p-3 hws-glass-subcard border border-amber-300 rounded-2xl">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-[#07261e]">No. Rekening Koperasi (= No. Anggota)</span>
                  <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-bold text-amber-800">
                    Tetap / Terkunci
                  </span>
                </div>
                <div className="mt-1 font-mono font-black text-sm text-amber-700 tracking-wide">
                  {editingMember.nomorRekening || editingMember.nomorAnggota}
                </div>
                <p className="mt-1 text-[10px] text-slate-600 leading-relaxed">
                  Nomor rekening pendaftaran awal bersifat permanen dan tidak berubah meskipun wilayah koperasi atau biodata anggota diubah.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-[#07261e] mb-1">Nama Lengkap *</label>
                  <input
                    type="text"
                    required
                    value={editingMember.nama}
                    onChange={(e) => setEditingMember({ ...editingMember, nama: e.target.value })}
                    className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e]"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#07261e] mb-1">NIK (16 Digit) *</label>
                  <input
                    type="text"
                    required
                    maxLength={16}
                    value={editingMember.nik}
                    onChange={(e) => setEditingMember({ ...editingMember, nik: e.target.value })}
                    className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-[#07261e] mb-1">Nomor WhatsApp *</label>
                  <input
                    type="tel"
                    required
                    value={editingMember.whatsapp}
                    onChange={(e) => setEditingMember({ ...editingMember, whatsapp: e.target.value })}
                    className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e]"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#07261e] mb-1">Email *</label>
                  <input
                    type="email"
                    required
                    value={editingMember.email || ''}
                    onChange={(e) => setEditingMember({ ...editingMember, email: e.target.value })}
                    className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e]"
                  />
                </div>
              </div>

              {/* Wilayah Koperasi & Status Akun (Req 18: Admin dapat merubah wilayah anggota) */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-amber-700 mb-1">Wilayah Koperasi *</label>
                  <select
                    value={editingMember.wilayah}
                    onChange={(e) => setEditingMember({ ...editingMember, wilayah: e.target.value as WilayahKoperasi })}
                    className="w-full px-3 py-2 bg-white/90 border border-amber-300 rounded-xl text-[#07261e] font-bold"
                  >
                    <option value="Cengkareng">Cengkareng</option>
                    <option value="Kalideres">Kalideres</option>
                    <option value="Kembangan">Kembangan</option>
                    <option value="Kebon Jeruk">Kebon Jeruk</option>
                    <option value="Grogol Petamburan">Grogol Petamburan</option>
                    <option value="Palmerah">Palmerah</option>
                    <option value="Taman Sari">Taman Sari</option>
                    <option value="Tambora">Tambora</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-[#07261e] mb-1">Status Keanggotaan</label>
                  <select
                    value={editingMember.status}
                    onChange={(e) => setEditingMember({ ...editingMember, status: e.target.value as any })}
                    className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] font-semibold"
                  >
                    <option value="aktif">Aktif</option>
                    <option value="nonaktif">Non-Aktif</option>
                    <option value="dibekukan">Dibekukan</option>
                    <option value="pending">Pending Verifikasi</option>
                  </select>
                </div>
              </div>

              {/* Password & PIN Transaksi (Req 13 & 22) */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-[#07261e] mb-1">Password Anggota</label>
                  <div className="relative">
                    <input
                      type={showEditPassword ? 'text' : 'password'}
                      placeholder="Ketik password baru jika diubah"
                      value={editingMember.password || ''}
                      onChange={(e) => setEditingMember({ ...editingMember, password: e.target.value })}
                      className="w-full pl-3 pr-8 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowEditPassword(!showEditPassword)}
                      className="absolute inset-y-0 right-0 pr-2 flex items-center text-slate-500 hover:text-[#07261e] cursor-pointer"
                      title={showEditPassword ? 'Sembunyikan' : 'Tampilkan'}
                    >
                      {showEditPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-[#07261e] mb-1">PIN Transaksi (6 Digit)</label>
                  <div className="relative">
                    <input
                      type={showEditPin ? 'text' : 'password'}
                      maxLength={6}
                      value={editingMember.pinTransaksi || '123456'}
                      onChange={(e) => setEditingMember({ ...editingMember, pinTransaksi: e.target.value.replace(/\D/g, '').slice(0, 6) })}
                      className="w-full pl-3 pr-8 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] font-mono text-center tracking-widest"
                    />
                    <button
                      type="button"
                      onClick={() => setShowEditPin(!showEditPin)}
                      className="absolute inset-y-0 right-0 pr-2 flex items-center text-slate-500 hover:text-[#07261e] cursor-pointer"
                      title={showEditPin ? 'Sembunyikan' : 'Tampilkan'}
                    >
                      {showEditPin ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              </div>

              {/* Rekening Bank Pribadi */}
              <div className="p-3 hws-glass-subcard rounded-2xl space-y-2">
                <div className="text-[11px] font-bold text-amber-700">Rekening Bank Pribadi Anggota (Wajib & Unik):</div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-600">Bank *</label>
                    <input
                      type="text"
                      required
                      value={editingMember.bankPribadi?.namaBank || ''}
                      onChange={(e) => setEditingMember({
                        ...editingMember,
                        bankPribadi: { ...editingMember.bankPribadi, namaBank: e.target.value }
                      })}
                      className="w-full px-2 py-1 bg-white/90 border border-[#082d23]/20 rounded-lg text-[#07261e]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-600">No. Rekening *</label>
                    <input
                      type="text"
                      required
                      value={editingMember.bankPribadi?.nomorRekening || ''}
                      onChange={(e) => setEditingMember({
                        ...editingMember,
                        bankPribadi: { ...editingMember.bankPribadi, nomorRekening: e.target.value }
                      })}
                      className="w-full px-2 py-1 bg-white/90 border border-[#082d23]/20 rounded-lg text-[#07261e] font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-600">Pemilik Rekening *</label>
                    <input
                      type="text"
                      required
                      value={editingMember.bankPribadi?.atasNama || ''}
                      onChange={(e) => setEditingMember({
                        ...editingMember,
                        bankPribadi: { ...editingMember.bankPribadi, atasNama: e.target.value }
                      })}
                      className="w-full px-2 py-1 bg-white/90 border border-[#082d23]/20 rounded-lg text-[#07261e]"
                    />
                  </div>
                </div>
              </div>

              {/* Super Admin Penyesuaian Saldo Profil (Req 13) */}
              {isSuperAdmin && (
                <div className="p-3 bg-amber-50 rounded-2xl border border-amber-200 space-y-2">
                  <div className="text-[11px] font-bold text-amber-800">
                    Penyesuaian Saldo Tabungan (Khusus Super Admin):
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] text-slate-600">Simpanan Wajib (Rp)</label>
                      <input
                        type="number"
                        value={editingMember.saldoPokok}
                        onChange={(e) => setEditingMember({ ...editingMember, saldoPokok: Number(e.target.value) || 0 })}
                        className="w-full px-2.5 py-1.5 bg-white/90 border border-amber-300 rounded-lg text-amber-700 font-mono font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-600">Saldo Umum (Rp)</label>
                      <input
                        type="number"
                        value={editingMember.saldoUmum}
                        onChange={(e) => setEditingMember({ ...editingMember, saldoUmum: Number(e.target.value) || 0 })}
                        className="w-full px-2.5 py-1.5 bg-white/90 border border-sky-300 rounded-lg text-sky-700 font-mono font-bold"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="block font-bold text-[#07261e] mb-1">Alamat Lengkap</label>
                <textarea
                  rows={2}
                  value={editingMember.alamatLengkap}
                  onChange={(e) => setEditingMember({ ...editingMember, alamatLengkap: e.target.value })}
                  className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e]"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingMember(null)}
                  className="flex-1 py-2.5 bg-white/90 hover:bg-white border border-[#082d23]/15 text-[#07261e] font-bold rounded-xl cursor-pointer shadow-sm"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 hws-navy-pattern-header hover:brightness-110 text-white font-black rounded-xl shadow cursor-pointer"
                >
                  Simpan Perubahan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Add Member (Req 17: Pendaftaran anggota oleh admin lengkap sesuai anggota) */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-[#041d17]/55 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white/92 backdrop-blur-2xl border border-white text-[#07261e] w-full max-w-xl rounded-3xl shadow-2xl max-h-[88vh] flex flex-col overflow-hidden my-4">
            <div className="p-4 sm:p-5 hws-navy-pattern-header border-b border-white/15 flex justify-between items-center text-white shrink-0">
              <div>
                <h3 className="text-sm font-extrabold text-white">
                  Formulir Lengkap Pendaftaran Anggota Baru
                </h3>
                <p className="text-[11px] text-white/75">
                  Data lengkap terdaftar resmi di Koperasi HWS Syariah
                </p>
              </div>
              <button onClick={() => setShowAddModal(false)} className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer transition-colors">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddMemberSubmit} className="p-5 space-y-3.5 text-xs overflow-y-auto flex-1">
              {/* 1. Data Diri Pokok */}
              <div className="p-3 hws-glass-subcard rounded-2xl space-y-2.5">
                <div className="font-bold text-[#07261e] text-xs">1. Identitas Anggota</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-slate-700 font-semibold mb-1">Nama Lengkap (Sesuai KTP) *</label>
                    <input
                      type="text"
                      required
                      value={formNama}
                      onChange={(e) => setFormNama(e.target.value)}
                      placeholder="Nama lengkap"
                      className="w-full px-3 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e]"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 font-semibold mb-1">NIK (16 Digit KTP) *</label>
                    <input
                      type="text"
                      required
                      maxLength={16}
                      value={formNik}
                      onChange={(e) => setFormNik(e.target.value.replace(/\D/g, ''))}
                      placeholder="16 digit angka"
                      className="w-full px-3 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-slate-700 font-semibold mb-1">No. WhatsApp *</label>
                    <input
                      type="tel"
                      required
                      value={formWhatsapp}
                      onChange={(e) => setFormWhatsapp(e.target.value)}
                      placeholder="0812xxxx"
                      className="w-full px-2.5 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 font-semibold mb-1">Email *</label>
                    <input
                      type="email"
                      required
                      value={formEmail}
                      onChange={(e) => setFormEmail(e.target.value)}
                      placeholder="email@example.com"
                      className="w-full px-2.5 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e]"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 font-semibold mb-1">Wilayah Koperasi *</label>
                    <select
                      value={formWilayah}
                      onChange={(e) => setFormWilayah(e.target.value as any)}
                      className="w-full px-2.5 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] font-bold"
                    >
                      <option value="Cengkareng">Cengkareng</option>
                      <option value="Kalideres">Kalideres</option>
                      <option value="Kembangan">Kembangan</option>
                      <option value="Kebon Jeruk">Kebon Jeruk</option>
                      <option value="Grogol Petamburan">Grogol Petamburan</option>
                      <option value="Palmerah">Palmerah</option>
                      <option value="Taman Sari">Taman Sari</option>
                      <option value="Tambora">Tambora</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-slate-700 font-semibold mb-1">Jenis Kelamin</label>
                    <select
                      value={formJenisKelamin}
                      onChange={(e) => setFormJenisKelamin(e.target.value)}
                      className="w-full px-2 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e]"
                    >
                      <option value="Laki-laki">Laki-laki</option>
                      <option value="Perempuan">Perempuan</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-700 font-semibold mb-1">Tanggal Lahir</label>
                    <input
                      type="date"
                      value={formTanggalLahir}
                      onChange={(e) => setFormTanggalLahir(e.target.value)}
                      className="w-full px-2 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] text-[11px]"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 font-semibold mb-1">Pekerjaan</label>
                    <input
                      type="text"
                      value={formPekerjaan}
                      onChange={(e) => setFormPekerjaan(e.target.value)}
                      placeholder="Pedagang / Usaha"
                      className="w-full px-2 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e]"
                    />
                  </div>
                </div>
              </div>

              {/* 2. Alamat Lengkap Sesuai KTP */}
              <div className="p-3 hws-glass-subcard rounded-2xl space-y-2">
                <div className="font-bold text-[#07261e] text-xs">2. Alamat Domisili & Sesuai KTP</div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-600">RT / RW</label>
                    <div className="flex gap-1">
                      <input
                        type="text"
                        placeholder="RT"
                        value={formRt}
                        onChange={(e) => setFormRt(e.target.value)}
                        className="w-1/2 px-2 py-1 bg-white/90 border border-[#082d23]/20 rounded-lg text-[#07261e]"
                      />
                      <input
                        type="text"
                        placeholder="RW"
                        value={formRw}
                        onChange={(e) => setFormRw(e.target.value)}
                        className="w-1/2 px-2 py-1 bg-white/90 border border-[#082d23]/20 rounded-lg text-[#07261e]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-600">Kelurahan</label>
                    <input
                      type="text"
                      value={formKelurahan}
                      onChange={(e) => setFormKelurahan(e.target.value)}
                      placeholder="Kelurahan"
                      className="w-full px-2 py-1 bg-white/90 border border-[#082d23]/20 rounded-lg text-[#07261e]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-600">Kecamatan</label>
                    <input
                      type="text"
                      value={formKecamatan}
                      onChange={(e) => setFormKecamatan(e.target.value)}
                      placeholder="Kecamatan"
                      className="w-full px-2 py-1 bg-white/90 border border-[#082d23]/20 rounded-lg text-[#07261e]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] text-slate-600">Jalan / No. Rumah</label>
                  <input
                    type="text"
                    required
                    value={formAlamat}
                    onChange={(e) => setFormAlamat(e.target.value)}
                    placeholder="Jl. Raya No..."
                    className="w-full px-3 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e]"
                  />
                </div>
              </div>

              {/* 3. Rekening Bank Pribadi */}
              <div className="p-3 hws-glass-subcard border border-amber-300 rounded-2xl space-y-2">
                <div className="font-bold text-amber-700 text-xs">3. Rekening Bank Pribadi Anggota (Wajib & Unik)</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-700">Bank Pribadi *</label>
                    <select
                      value={formBank}
                      onChange={(e) => setFormBank(e.target.value)}
                      className="w-full px-2 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-lg text-[#07261e]"
                    >
                      <option>Bank Central Asia (BCA)</option>
                      <option>Bank Mandiri</option>
                      <option>Bank Rakyat Indonesia (BRI)</option>
                      <option>Bank Negara Indonesia (BNI)</option>
                      <option>Bank Syariah Indonesia (BSI)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-700">Nomor Rekening *</label>
                    <input
                      type="text"
                      required
                      value={formRekPribadi}
                      onChange={(e) => setFormRekPribadi(e.target.value)}
                      placeholder="No. Rekening Unik"
                      className="w-full px-2 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-lg text-[#07261e] font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-700">Pemilik Rekening *</label>
                    <input
                      type="text"
                      required
                      value={formAtasNama}
                      onChange={(e) => setFormAtasNama(e.target.value)}
                      placeholder="Nama Pemilik Rekening"
                      className="w-full px-2 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-lg text-[#07261e]"
                    />
                  </div>
                </div>
              </div>

              {/* 4. Keamanan Akun */}
              <div className="p-3 hws-glass-subcard rounded-2xl space-y-2">
                <div className="font-bold text-[#07261e] text-xs">4. Password & PIN Transaksi</div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-slate-700 font-semibold mb-1">Buat Password Masuk *</label>
                    <div className="relative">
                      <input
                        type={showFormPassword ? 'text' : 'password'}
                        required
                        value={formPassword}
                        onChange={(e) => setFormPassword(e.target.value)}
                        className="w-full pl-3 pr-8 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowFormPassword(!showFormPassword)}
                        className="absolute inset-y-0 right-0 pr-2 flex items-center text-slate-500 hover:text-[#07261e] cursor-pointer"
                        title={showFormPassword ? 'Sembunyikan' : 'Tampilkan'}
                      >
                        {showFormPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-slate-700 font-semibold mb-1">PIN Transaksi (6 Digit) *</label>
                    <div className="relative">
                      <input
                        type={showFormPin ? 'text' : 'password'}
                        required
                        maxLength={6}
                        value={formPinTransaksi}
                        onChange={(e) => setFormPinTransaksi(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        className="w-full pl-3 pr-8 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] font-mono text-center tracking-widest"
                      />
                      <button
                        type="button"
                        onClick={() => setShowFormPin(!showFormPin)}
                        className="absolute inset-y-0 right-0 pr-2 flex items-center text-slate-500 hover:text-[#07261e] cursor-pointer"
                        title={showFormPin ? 'Sembunyikan' : 'Tampilkan'}
                      >
                        {showFormPin ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  disabled={isAddingMember}
                  onClick={() => setShowAddModal(false)}
                  className="flex-1 py-2.5 bg-white/90 hover:bg-white border border-[#082d23]/15 disabled:opacity-50 text-[#07261e] font-bold rounded-xl cursor-pointer shadow-sm"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isAddingMember}
                  className="flex-1 py-2.5 hws-navy-pattern-header hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed text-white font-black rounded-xl shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isAddingMember ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Menyimpan Anggota...</span>
                    </>
                  ) : (
                    <span>Daftarkan Anggota Baru</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL LIHAT DETAIL PROFIL ANGGOTA (Req 14) ================= */}
      {viewingMemberProfile && (
        <div className="fixed inset-0 z-50 bg-[#041d17]/55 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white/92 backdrop-blur-2xl border border-white text-[#07261e] w-full max-w-lg rounded-3xl shadow-2xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="p-4 sm:p-5 hws-navy-pattern-header border-b border-white/15 flex justify-between items-center text-white shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/25 text-amber-300 flex items-center justify-center font-bold">
                  <Eye className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-white">
                    Detail Profil Anggota: {viewingMemberProfile.nama}
                  </h3>
                  <p className="text-[11px] text-white/75 font-mono">
                    No. Rekening / Anggota: {viewingMemberProfile.nomorRekening || viewingMemberProfile.nomorAnggota}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewingMemberProfile(null)}
                className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-4 text-xs overflow-y-auto flex-1">
              {/* Status Badge */}
              <div className="p-3 hws-glass-subcard rounded-2xl space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-slate-600 font-bold">Status Akun & Keanggotaan:</span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className={`px-2.5 py-1 rounded-full font-black uppercase text-[10px] ${
                      viewingMemberProfile.status === 'dibekukan'
                        ? 'bg-rose-50 text-rose-700 border border-rose-200'
                        : viewingMemberProfile.status === 'pending_freeze'
                        ? 'bg-amber-50 text-amber-800 border border-amber-200'
                        : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    }`}>
                      {viewingMemberProfile.status}
                    </span>
                    {isMemberAnggotaTetapAktif(viewingMemberProfile) && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 font-black uppercase text-[10px]">
                        <Award className="w-3 h-3" /> ANGGOTA TETAP
                      </span>
                    )}
                  </div>
                </div>
                {(() => {
                  const info = keaktifanMap[viewingMemberProfile.id] || getMemberKeaktifanStatus(viewingMemberProfile, state);
                  const barColor =
                    info.code === 'aktif'
                      ? 'bg-emerald-500'
                      : info.code === 'kurang_aktif'
                      ? 'bg-amber-500'
                      : 'bg-rose-500';
                  return (
                    <div className="pt-2 border-t border-slate-200 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-slate-600">
                          Status Keaktifan Setoran ({formatRupiah(info.biayaHarian)}/hari):
                        </span>
                        {renderKeaktifanBadge(info)}
                      </div>
                      <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all ${barColor}`}
                          style={{ width: `${Math.min(100, info.persentase)}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-slate-600 font-mono">
                        <span>Tersetor: <b className="text-[#07261e]">{formatRupiah(info.totalSetorWajib)}</b></span>
                        <span>Target: <b className="text-[#07261e]">{formatRupiah(info.targetNominal)}</b> ({info.hariBerjalan} hari)</span>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Data Pribadi */}
              <div className="hws-glass-subcard p-4 rounded-2xl space-y-2">
                <div className="font-black text-[#07261e] text-xs uppercase tracking-wide">
                  Identitas & Kontak Anggota
                </div>
                <div className="grid grid-cols-2 gap-2 text-slate-700">
                  <div>
                    <span className="text-[10px] text-slate-500 block">NIK KTP</span>
                    <span className="font-mono font-bold text-[#07261e]">{viewingMemberProfile.nik}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 block">WhatsApp / HP</span>
                    <span className="font-mono font-bold text-[#07261e]">{viewingMemberProfile.whatsapp}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 block">Email</span>
                    <span className="font-bold text-[#07261e] truncate block">{viewingMemberProfile.email || '-'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 block">Wilayah</span>
                    <span className="font-bold text-amber-700">{viewingMemberProfile.wilayah}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 block">Tanggal Terdaftar</span>
                    <span className="font-bold text-emerald-700">{formatWibDate(viewingMemberProfile.terdaftarSejak)}</span>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200">
                  <span className="text-[10px] text-slate-500 block">Alamat Lengkap</span>
                  <div className="text-[#07261e] mt-0.5">
                    {viewingMemberProfile.alamatLengkap || '-'}, RT {viewingMemberProfile.rt || '001'} / RW {viewingMemberProfile.rw || '001'}, Kel. {viewingMemberProfile.kelurahan || '-'}, Kec. {viewingMemberProfile.kecamatan || '-'}, {viewingMemberProfile.kota || 'Jakarta Barat'} {viewingMemberProfile.kodePos || '11740'}
                  </div>
                </div>
              </div>

              {/* Rekening Pribadi & Tabungan */}
              <div className="hws-glass-subcard p-4 rounded-2xl space-y-2">
                <div className="font-black text-sky-800 text-xs uppercase tracking-wide">
                  Rekening Bank & Saldo Tabungan
                </div>
                <div className="grid grid-cols-2 gap-2 text-slate-700">
                  <div>
                    <span className="text-[10px] text-slate-500 block">Bank Pencairan Pribadi</span>
                    <span className="font-bold text-[#07261e]">{viewingMemberProfile.bankPribadi?.namaBank}</span>
                    <span className="font-mono text-[11px] text-slate-600 block">
                      {viewingMemberProfile.bankPribadi?.nomorRekening} (a.n {viewingMemberProfile.bankPribadi?.atasNama})
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 block">Total Semua Tabungan</span>
                    <span className="font-mono font-black text-amber-700 text-sm block">
                      {formatRupiah(
                        viewingMemberProfile.saldoPokok +
                        viewingMemberProfile.saldoUmum +
                        viewingMemberProfile.saldoZakatFitrah +
                        viewingMemberProfile.saldoQurban
                      )}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200 text-[11px]">
                  <div>
                    <span className="text-[10px] text-slate-500 block">Simpanan Wajib</span>
                    <span className="font-mono font-bold text-amber-700">{formatRupiah(viewingMemberProfile.saldoPokok)}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 block">Tabungan Qurban</span>
                    <span className="font-mono font-bold text-emerald-700">{formatRupiah(viewingMemberProfile.saldoQurban)}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 block">Zakat Fitrah</span>
                    <span className="font-mono font-bold text-emerald-700">{formatRupiah(viewingMemberProfile.saldoZakatFitrah)}</span>
                  </div>
                </div>
              </div>

              {/* Riwayat Mutasi & Hapus Mutasi Transaksi Anggota (Super Admin, Admin Approval, Admin Write) */}
              {canViewMutasi && (() => {
                const { transactions: cleanAllMemberTxs } = filterAndDeduplicateMemberTransactions({
                  transactions: state.memberTransactions || [],
                  setoranList: state.setoranList || [],
                  deletedTransactionIds: state.deletedTransactionIds || [],
                  deletedSetoranIds: state.deletedSetoranIds || [],
                  kasList: state.kasList || [],
                  deletedKasIds: state.deletedKasIds || [],
                  members: state.members || [],
                  deletedMemberIds: state.deletedMemberIds || [],
                });
                const viewingMemberTxs = cleanAllMemberTxs
                  .filter((t) => t.memberId === viewingMemberProfile.id)
                  .sort(compareMemberTransactionsDesc);

                const redMemberEntries = getRedUnpostedMutasiEntries(state, viewingMemberProfile.id);
                const mergedRows: Array<
                  | { kind: 'clean'; tx: MemberTransaction }
                  | { kind: 'red'; red: (typeof redMemberEntries)[number] }
                > = [
                  ...viewingMemberTxs.map((tx) => ({ kind: 'clean' as const, tx })),
                  ...redMemberEntries.map((red) => ({ kind: 'red' as const, red })),
                ].sort((a, b) => {
                  const itemA = a.kind === 'clean' ? a.tx : a.red;
                  const itemB = b.kind === 'clean' ? b.tx : b.red;
                  return compareMemberTransactionsDesc(itemA, itemB);
                });

                return (
              <div className="p-3 hws-glass-subcard rounded-2xl space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-[#07261e] text-xs flex items-center gap-2">
                    <FileText className="w-4 h-4 text-amber-600" />
                    <span>
                      Riwayat Mutasi Transaksi ({viewingMemberTxs.length})
                    </span>
                    {redMemberEntries.length > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-300 text-[10px] font-black">
                        {redMemberEntries.length} Mutasi Merah
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setMutasiMember(viewingMemberProfile);
                        setViewingMemberProfile(null);
                      }}
                      className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-bold rounded-lg border border-indigo-200 flex items-center gap-1 transition-all cursor-pointer"
                      title="Buka tampilan Mutasi Rekening Lengkap (Filter Periode, PDF & Excel)"
                    >
                      <Receipt className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Mutasi Rekening Lengkap</span>
                    </button>

                    {(isSuperAdmin || isApproval || isWriter) && (
                      <button
                        type="button"
                        onClick={() => {
                          setHapusTxInitialMemberId(viewingMemberProfile.id);
                          setHapusTxInitialWilayah(viewingMemberProfile.wilayah);
                          setShowHapusTxModal(true);
                          setViewingMemberProfile(null);
                        }}
                        className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold rounded-lg border border-rose-200 flex items-center gap-1 transition-all cursor-pointer"
                        title={isSuperAdmin ? 'Buka form seleksi dan hapus mutasi anggota ini' : `Ajukan penghapusan mutasi anggota ke ${getRequiredApproverLabel(currentAdmin.role)}`}
                      >
                        <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                        <span>{isSuperAdmin ? 'Hapus Semua Mutasi' : 'Ajukan Hapus Mutasi'}</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                  {mergedRows.length === 0 ? (
                    <div className="text-center py-4 text-slate-500 text-xs italic">
                      Belum ada catatan mutasi transaksi untuk anggota ini.
                    </div>
                  ) : (
                    mergedRows.map((row) => {
                      if (row.kind === 'red') {
                        const red = row.red;
                        const syntheticTx: MemberTransaction = {
                          id: red.id,
                          memberId: red.memberId,
                          tanggal: red.tanggal,
                          jam: red.jam,
                          keterangan: red.keterangan,
                          cbg: '-',
                          tipe: red.tipe,
                          nominal: red.nominal,
                          saldoSetelah: 0,
                          kategori: red.kategori,
                          referensiId: red.setoranId,
                        };
                        return (
                          <div
                            key={red.id}
                            className="p-2 bg-rose-50 border border-rose-300 rounded-xl flex items-center justify-between text-xs text-rose-800"
                          >
                            <div className="space-y-0.5 min-w-0 pr-2">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono text-[10px] text-rose-700 font-bold">
                                  {red.tanggal} {red.jam || ''}
                                </span>
                                <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-300">
                                  MUTASI MERAH • TIDAK MASUK SALDO & BUKU KAS
                                </span>
                              </div>
                              <div className="font-bold text-rose-900 text-[11px]">
                                {red.keterangan}
                              </div>
                              <div className="text-[10px] text-rose-700">
                                {red.reason}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 pl-2 shrink-0">
                              <div className="text-right">
                                <div className="font-mono font-bold text-xs text-rose-700">
                                  {formatRupiah(red.nominal)}
                                </div>
                                <div className="font-mono text-[10px] text-rose-600">
                                  Tidak dihitung saldo
                                </div>
                              </div>

                              {(isSuperAdmin || isApproval || isWriter) && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteSingleTx(syntheticTx)}
                                  className="p-1.5 bg-rose-100 hover:bg-rose-200 text-rose-700 border border-rose-300 rounded-lg transition-colors cursor-pointer"
                                  title="Hapus mutasi merah di Menu Penghapusan Mutasi Rekening"
                                >
                                  <Trash2 className="w-3.5 h-3.5 text-rose-700" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      }

                      const tx = row.tx;
                      return (
                        <div
                          key={tx.id}
                          className="p-2 bg-white/90 border border-[#082d23]/12 rounded-xl flex items-center justify-between text-xs hover:bg-white transition-all"
                        >
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[10px] text-slate-500">
                                {tx.tanggal} {tx.jam || ''}
                              </span>
                              <span
                                className={`text-[10px] font-black uppercase px-1.5 py-0.5 rounded ${
                                  tx.tipe === 'masuk'
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : 'bg-rose-50 text-rose-700 border border-rose-200'
                                }`}
                              >
                                {tx.tipe === 'masuk' ? 'CR (Masuk)' : 'DB (Keluar)'}
                              </span>
                              <span className="text-[10px] text-amber-700 font-semibold">
                                [{tx.kategori}]
                              </span>
                            </div>
                            <div className="font-medium text-[#07261e] text-[11px]">
                              {tx.keterangan || '-'}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 pl-2 shrink-0">
                            <div className="text-right">
                              <div
                                className={`font-mono font-bold text-xs ${
                                  tx.tipe === 'masuk' ? 'text-emerald-700' : 'text-rose-700'
                                }`}
                              >
                                {tx.tipe === 'masuk' ? '+' : '-'} {formatRupiah(tx.nominal)}
                              </div>
                              <div className="font-mono text-[10px] text-slate-500">
                                Saldo: {formatRupiah(tx.saldoSetelah)}
                              </div>
                            </div>

                            {(isSuperAdmin || isApproval || isWriter) && (
                              <button
                                type="button"
                                onClick={() => handleDeleteSingleTx(tx)}
                                className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg transition-colors cursor-pointer"
                                title={isSuperAdmin ? 'Hapus mutasi ini' : `Ajukan hapus mutasi ini ke ${getRequiredApproverLabel(currentAdmin.role)}`}
                              >
                                <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
                );
              })()}

              {/* Actions from within View Profile Modal */}
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditingMember({ ...viewingMemberProfile });
                    setViewingMemberProfile(null);
                  }}
                  className="flex-1 py-2.5 hws-navy-pattern-header hover:brightness-110 text-white font-bold rounded-xl flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Edit className="w-4 h-4 text-amber-300" />
                  Edit Data Anggota Ini
                </button>
                <button
                  type="button"
                  onClick={() => setViewingMemberProfile(null)}
                  className="px-5 py-2.5 bg-white/90 hover:bg-white border border-[#082d23]/15 text-[#07261e] font-bold rounded-xl cursor-pointer shadow-sm"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL MUTASI REKENING ANGGOTA (KHUSUS SUPER ADMIN, ADMIN APPROVAL, ADMIN WRITE) ================= */}
      {mutasiMember && canViewMutasi && (() => {
        const liveMutasiMember = state.members.find((m) => m.id === mutasiMember.id) || mutasiMember;
        return (
          <div className="fixed inset-0 z-50 bg-[#041d17]/55 backdrop-blur-md flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
            <div className="bg-white/92 backdrop-blur-2xl border border-white text-[#07261e] w-full max-w-5xl rounded-3xl shadow-2xl max-h-[92vh] overflow-y-auto my-auto flex flex-col">
              <div className="flex items-center justify-between gap-3 p-4 sm:p-5 hws-navy-pattern-header border-b border-white/15 sticky top-0 z-20 text-white">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-2xl bg-white/15 border border-white/25 text-amber-300 flex items-center justify-center shrink-0">
                    <Receipt className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm sm:text-base font-black text-white truncate">
                      Mutasi Rekening Anggota: {liveMutasiMember.nama}
                    </h3>
                    <p className="text-[11px] text-white/75 font-mono truncate">
                      No. Rek / Anggota: {liveMutasiMember.nomorRekening || liveMutasiMember.nomorAnggota} • Wilayah: {liveMutasiMember.wilayah}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMutasiMember(null)}
                  className="p-2 rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center gap-1.5 text-xs font-bold shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                  <span className="hidden sm:inline">Tutup</span>
                </button>
              </div>

              <div className="p-4 sm:p-6">
                <MutasiRekeningView state={state} member={liveMutasiMember} />
              </div>
            </div>
          </div>
        );
      })()}

      {/* ================= MODAL PENGAJUAN PEMBEKUAN AKUN (Req 4) ================= */}
      {memberToFreeze && (
        <div className="fixed inset-0 z-50 bg-[#041d17]/55 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white/92 backdrop-blur-2xl border border-white text-[#07261e] w-full max-w-md rounded-3xl shadow-2xl overflow-hidden">
            <div className="p-4 sm:p-5 hws-navy-pattern-header border-b border-white/15 flex justify-between items-center text-white">
              <div className="flex items-center gap-2">
                <Snowflake className="w-5 h-5 text-amber-300" />
                <h3 className="text-sm font-black text-white">
                  Ajukan Pembekuan Akun
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setMemberToFreeze(null)}
                className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs">
              <div className="p-3 hws-glass-subcard rounded-2xl">
                <div className="font-bold text-[#07261e]">{memberToFreeze.nama}</div>
                <div className="text-[11px] text-slate-600 font-mono">
                  No. Rekening / Anggota: {memberToFreeze.nomorRekening || memberToFreeze.nomorAnggota}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[#07261e] mb-1">
                  Alasan Pembekuan Akun *
                </label>
                <textarea
                  required
                  rows={3}
                  value={freezeReasonInput}
                  onChange={(e) => setFreezeReasonInput(e.target.value)}
                  className="w-full p-2.5 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] text-xs focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                />
              </div>

              <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-[10px] text-amber-800">
                ℹ️ Alur Pembekuan: Diajukan oleh Admin Write / Pengurus, lalu disetujui oleh Admin Kelola dan Super Admin sebelum akun dibekukan secara penuh.
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setMemberToFreeze(null)}
                  className="flex-1 py-2.5 bg-white/90 hover:bg-white border border-[#082d23]/15 text-[#07261e] font-bold rounded-xl cursor-pointer shadow-sm"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => handleProposeFreeze(memberToFreeze, freezeReasonInput)}
                  className="flex-1 py-2.5 hws-navy-pattern-header hover:brightness-110 text-white font-black rounded-xl shadow cursor-pointer"
                >
                  Kirim Pengajuan
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL PENGAJUAN / PENGESAHAN KUNCI TABUNGAN POKOK (Req 7) ================= */}
      {lockPokokModalMember && (
        <div className="fixed inset-0 z-50 bg-[#041d17]/55 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white/92 backdrop-blur-2xl border border-white text-[#07261e] w-full max-w-md rounded-3xl shadow-2xl my-6 overflow-hidden">
            <div className="p-4 sm:p-5 hws-navy-pattern-header border-b border-white/15 flex justify-between items-center text-white">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-white/15 text-amber-300 rounded-xl border border-white/25">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-white">
                    {lockPokokModalMember.lockPokokRequest
                      ? 'Persetujuan Kunci / Buka Simpanan Wajib'
                      : isWriter
                      ? 'Pengajuan Kunci / Buka Simpanan Wajib'
                      : 'Kelola Status Simpanan Wajib'}
                  </h3>
                  <p className="text-[11px] text-white/75">
                    Otoritas Penarikan Saldo Simpanan Wajib Anggota
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLockPokokModalMember(null)}
                className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5">
              {/* Member info card */}
              <div className="p-3.5 hws-glass-subcard rounded-2xl space-y-2 mb-4 text-xs">
                <div className="flex justify-between items-center">
                  <div>
                    <div className="font-extrabold text-[#07261e] text-sm">{lockPokokModalMember.nama}</div>
                    <div className="text-[11px] font-mono text-slate-600">
                      No. Rekening / Anggota: <span className="text-amber-700 font-bold">{lockPokokModalMember.nomorRekening || lockPokokModalMember.nomorAnggota}</span>
                    </div>
                  </div>
                  <span className={`text-[10px] font-black px-2.5 py-1 rounded-full border flex items-center gap-1 ${
                    lockPokokModalMember.isPokokLocked
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  }`}>
                    {lockPokokModalMember.isPokokLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                    {lockPokokModalMember.isPokokLocked ? 'Status: Terkunci' : 'Status: Terbuka'}
                  </span>
                </div>
                <div className="pt-2 border-t border-slate-200 flex justify-between text-[11px]">
                  <span className="text-slate-600">Saldo Simpanan Wajib:</span>
                  <span className="font-mono font-extrabold text-amber-700">{formatRupiah(lockPokokModalMember.saldoPokok)}</span>
                </div>
              </div>

              {/* Case 1: Member already has a pending request */}
              {lockPokokModalMember.lockPokokRequest ? (
                <div className="space-y-4 text-xs">
                  <div className="p-3.5 bg-sky-50 border border-sky-200 rounded-2xl space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] uppercase font-black tracking-wider text-sky-700">
                        Permintaan Sedang Aktif
                      </span>
                      <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                        lockPokokModalMember.lockPokokRequest.action === 'lock'
                          ? 'bg-rose-50 text-rose-700 border border-rose-200'
                          : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      }`}>
                        {lockPokokModalMember.lockPokokRequest.action === 'lock' ? '🔒 Kunci Wajib' : '🔓 Buka Kunci Wajib'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-600 text-[11px] block">Alasan Pengajuan:</span>
                      <p className="text-[#07261e] italic bg-white/90 p-2.5 rounded-xl border border-slate-200 text-xs mt-1">
                        "{lockPokokModalMember.lockPokokRequest.reason}"
                      </p>
                    </div>
                    <div className="text-[10px] text-slate-600 pt-1">
                      Diajukan oleh: <b className="text-[#07261e]">{lockPokokModalMember.lockPokokRequest.requestedByName}</b> ({lockPokokModalMember.lockPokokRequest.requestedByRole}) • {new Date(lockPokokModalMember.lockPokokRequest.requestedAt).toLocaleString('id-ID')}
                    </div>
                  </div>

                  {canApproveByRole(lockPokokModalMember.lockPokokRequest.requestedByRole, currentAdmin.role) ? (
                    <div className="space-y-2 pt-2">
                      <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-[10px] text-amber-800">
                        ℹ️ Sebagai <b>{isSuperAdmin ? 'Super Admin' : 'Admin Approval'}</b>, Anda berwenang mengesahkan atau menolak permohonan pembukaan/penguncian simpanan wajib ini.
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleRejectLockPokok(lockPokokModalMember)}
                          className="flex-1 py-2.5 bg-white/90 hover:bg-white border border-[#082d23]/15 text-[#07261e] font-bold rounded-xl text-xs transition-colors cursor-pointer shadow-sm"
                        >
                          Tolak Pengajuan
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApproveLockPokok(lockPokokModalMember)}
                          className={`flex-1 py-2.5 font-black rounded-xl text-xs shadow-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                            lockPokokModalMember.lockPokokRequest.action === 'lock'
                              ? 'bg-rose-600 hover:bg-rose-500 text-white'
                              : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                          }`}
                        >
                          <Check className="w-4 h-4" />
                          <span>{lockPokokModalMember.lockPokokRequest.action === 'lock' ? 'Setujui Penguncian' : 'Setujui Buka Kunci'}</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2 pt-1">
                      <div className="p-3 hws-glass-subcard rounded-2xl text-xs text-slate-700 space-y-1">
                        <div className="font-bold text-amber-700 flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-amber-600" />
                          Menunggu Persetujuan
                        </div>
                        <p className="text-[11px] text-slate-600">
                          Pengajuan ini sedang menunggu pengesahan dari {getRequiredApproverLabel(lockPokokModalMember.lockPokokRequest.requestedByRole)}.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setLockPokokModalMember(null)}
                        className="w-full py-2.5 bg-white/90 hover:bg-white border border-[#082d23]/15 text-[#07261e] font-bold rounded-xl text-xs cursor-pointer shadow-sm"
                      >
                        Tutup
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                /* Case 2: No pending request, form to submit request or directly change */
                <form onSubmit={handleSubmitLockPokokForm} className="space-y-3.5 text-xs">
                  {lockPokokError && (
                    <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>{lockPokokError}</span>
                    </div>
                  )}

                  <div>
                    <label className="block font-bold text-[#07261e] mb-1.5 text-xs">
                      Pilih Tindakan yang Ingin Diterapkan:
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setLockPokokTargetAction('unlock')}
                        className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                          lockPokokTargetAction === 'unlock'
                            ? 'bg-emerald-50 border-emerald-500 text-emerald-900 shadow-md ring-1 ring-emerald-400'
                            : 'hws-glass-subcard text-slate-600 hover:text-[#07261e]'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-extrabold text-xs">
                          <Unlock className="w-3.5 h-3.5 text-emerald-600" />
                          Buka Kunci (Unlock)
                        </div>
                        <div className="text-[10px] text-slate-500 mt-1">
                          Izinkan anggota menarik simpanan wajib
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setLockPokokTargetAction('lock')}
                        className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                          lockPokokTargetAction === 'lock'
                            ? 'bg-rose-50 border-rose-500 text-rose-900 shadow-md ring-1 ring-rose-400'
                            : 'hws-glass-subcard text-slate-600 hover:text-[#07261e]'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-extrabold text-xs">
                          <Lock className="w-3.5 h-3.5 text-rose-600" />
                          Kunci (Lock)
                        </div>
                        <div className="text-[10px] text-slate-500 mt-1">
                          Kunci penarikan simpanan wajib
                        </div>
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-[#07261e] mb-1 text-xs">
                      Alasan {isWriter ? 'Pengajuan' : 'Perubahan'} *
                    </label>
                    <textarea
                      required
                      rows={3}
                      value={lockPokokReason}
                      onChange={(e) => setLockPokokReason(e.target.value)}
                      placeholder="Ketik alasan mengapa penarikan simpanan wajib ini dibuka atau dikunci..."
                      className="w-full p-2.5 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] text-xs focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e] placeholder:text-slate-400"
                    />
                    <p className="text-[10px] text-slate-500 mt-1">
                      * Wajib diisi sebagai catatan pertimbangan pengurus koperasi.
                    </p>
                  </div>

                  <div className="p-2.5 bg-sky-50 border border-sky-200 rounded-xl text-[10px] text-sky-800">
                    {!isSuperAdmin
                      ? `ℹ️ Alur Persetujuan: Pengajuan Anda akan diteruskan ke ${getRequiredApproverLabel(currentAdmin.role)} untuk disahkan sebelum status simpanan wajib berubah.`
                      : 'ℹ️ Eksekusi: Sebagai Super Admin, tindakan ini akan langsung mengubah status kunci simpanan wajib anggota.'}
                  </div>

                  <div className="flex gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setLockPokokModalMember(null)}
                      className="flex-1 py-2.5 bg-white/90 hover:bg-white border border-[#082d23]/15 text-[#07261e] font-bold rounded-xl text-xs transition-colors cursor-pointer shadow-sm"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      className="flex-1 py-2.5 hws-navy-pattern-header hover:brightness-110 text-white font-black rounded-xl text-xs shadow-lg transition-all cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <Send className="w-3.5 h-3.5 text-amber-300" />
                      <span>{!isSuperAdmin ? 'Kirim Pengajuan' : 'Terapkan Sekarang'}</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: HAPUS TRANSAKSI ANGGOTA ================= */}
      {showHapusTxModal && (isSuperAdmin || isApproval || isWriter) && (
        <HapusTransaksiAnggotaModal
          state={state}
          updateState={updateState}
          currentAdmin={currentAdmin}
          initialWilayah={hapusTxInitialWilayah}
          initialMemberId={hapusTxInitialMemberId}
          initialTxId={hapusTxInitialTxId}
          onClose={() => {
            setShowHapusTxModal(false);
            setHapusTxInitialTxId(undefined);
          }}
        />
      )}

      {/* Tombol Hapus Mutasi Anggota di Bawah Kanan */}
      {(isSuperAdmin || isApproval || isWriter) && (
        <div className="fixed bottom-6 right-6 z-40">
          <button
            type="button"
            onClick={() => {
              setHapusTxInitialMemberId('semua');
              setHapusTxInitialWilayah((selectedWilayah as any) || 'semua');
              setShowHapusTxModal(true);
            }}
            className="py-3 px-4.5 bg-rose-600 hover:bg-rose-500 text-white text-xs font-black rounded-2xl shadow-2xl border border-white/60 flex items-center gap-2 transition-all hover:scale-105 active:scale-95 cursor-pointer backdrop-blur-md"
            title={isSuperAdmin ? 'Hapus Mutasi / Reset Rekening Anggota' : `Ajukan Hapus Mutasi Anggota (Disetujui ${getRequiredApproverLabel(currentAdmin.role)})`}
          >
            <Trash2 className="w-4 h-4 text-white animate-pulse" />
            <span>{isSuperAdmin ? 'Hapus Mutasi Anggota' : 'Ajukan Hapus Mutasi'}</span>
          </button>
        </div>
      )}
    </div>
  );
};
