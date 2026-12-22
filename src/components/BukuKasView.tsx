import React, { useState, useEffect } from 'react';
import {
  AppState,
  AdminUser,
  KasEntry,
  MemberTransaction,
  MemberUser,
} from '../types';
import {
  formatRupiah,
  createAuditLog,
  getUnifiedSedekahList,
  sortMembersDesc,
  canApproveByRole,
  getRequiredApproverLabel,
  isApprovalRole,
  compareMemberTransactionsChrono,
  applyAuthoritativeServerState,
} from '../lib/storage';
import {
  downloadExcelCsv,
  printDocumentHtml,
  printTandaTerimaKas,
  exportBukuKasPdf,
  exportBukuKasExcel,
} from '../lib/exportPdf';
import {
  getAnggotaTetapKasTotals,
  buildBackfillAnggotaTetapKasEntries,
  isMemberAnggotaTetapAktif,
} from '../lib/anggotaTetap';
import {
  BookOpen,
  Building,
  Users,
  PlusCircle,
  FileDown,
  Printer,
  Calendar,
  CheckCircle,
  XCircle,
  Trash2,
  Edit,
  TrendingUp,
  TrendingDown,
  Scale,
  ShieldAlert,
  Receipt,
  FileText,
  X,
  Clock,
  ArrowLeftRight,
  Award,
  RefreshCw,
} from 'lucide-react';

interface BukuKasViewProps {
  state: AppState;
  updateState: (updater: (prev: AppState) => AppState) => Promise<void>;
  currentAdmin: AdminUser;
  initialKasTab?: 'koperasi' | 'anggota' | 'anggota_tetap' | 'neraca';
}

export const BukuKasView: React.FC<BukuKasViewProps> = ({
  state,
  updateState,
  currentAdmin,
  initialKasTab,
}) => {
  const [activeKasTab, setActiveKasTab] = useState<'koperasi' | 'anggota' | 'anggota_tetap' | 'neraca'>(
    initialKasTab || 'koperasi'
  );
  useEffect(() => {
    if (initialKasTab) {
      setActiveKasTab(initialKasTab);
    }
  }, [initialKasTab]);
  const [filterStartDate, setFilterStartDate] = useState('');
  const [filterEndDate, setFilterEndDate] = useState('');
  const [filterKategori, setFilterKategori] = useState('semua');

  // Input Kas Form State (Koperasi & Anggota)
  const [isInputModalOpen, setIsInputModalOpen] = useState(false);
  const [formBukuKas, setFormBukuKas] = useState<'koperasi' | 'anggota'>('koperasi');
  const [formTipe, setFormTipe] = useState<'masuk' | 'keluar'>('masuk');
  const [formKategori, setFormKategori] = useState('');
  const [formSubKategoriAnggota, setFormSubKategoriAnggota] = useState<'pokok' | 'umum' | 'sedekah'>('pokok');
  const [formMemberId, setFormMemberId] = useState('');
  const [formJumlahHari, setFormJumlahHari] = useState('1');
  const [formNominal, setFormNominal] = useState('');
  const [formNamaPenerima, setFormNamaPenerima] = useState('');
  const [formKeterangan, setFormKeterangan] = useState('');
  const [formTanggal, setFormTanggal] = useState(new Date().toISOString().split('T')[0]);

  // Modal Detail & Cetak Tanda Terima Kas
  const [selectedReceiptKas, setSelectedReceiptKas] = useState<KasEntry | null>(null);

  // Edit Buku Kas State (Req 6: Buku kas dapat di-edit dan di-hapus)
  const [editingKasEntry, setEditingKasEntry] = useState<KasEntry | null>(null);
  const [editTanggal, setEditTanggal] = useState('');
  const [editBukuKas, setEditBukuKas] = useState<'anggota' | 'anggota_tetap' | 'koperasi'>('koperasi');
  const [editKategori, setEditKategori] = useState('');
  const [editTipe, setEditTipe] = useState<'masuk' | 'keluar'>('masuk');
  const [editNominal, setEditNominal] = useState('');
  const [editKeterangan, setEditKeterangan] = useState('');
  const [editNamaPenerima, setEditNamaPenerima] = useState('');

  // Tambah Kategori Baru State
  const [isAddCatModalOpen, setIsAddCatModalOpen] = useState(false);
  const [newCatTipe, setNewCatTipe] = useState<'pemasukan' | 'pengeluaran'>('pengeluaran');
  const [newCatName, setNewCatName] = useState('');

  // Transfer Antar Buku Kas State (Kas Anggota ⇄ Kas Anggota Tetap ⇄ Kas Koperasi)
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [tfDariKas, setTfDariKas] = useState<'anggota' | 'anggota_tetap' | 'koperasi'>('anggota');
  const [tfKeKas, setTfKeKas] = useState<'anggota' | 'anggota_tetap' | 'koperasi'>('koperasi');
  const [tfJenis, setTfJenis] = useState<'pinjaman_kas' | 'pengembalian_kas'>('pinjaman_kas');
  const [tfNominal, setTfNominal] = useState('');
  const [tfTanggal, setTfTanggal] = useState(new Date().toISOString().split('T')[0]);
  const [tfKeterangan, setTfKeterangan] = useState('');
  const [tfNamaPetugas, setTfNamaPetugas] = useState('');

  // In-app confirmation & toast (replaces browser confirm/alert which can be blocked inside iframe/WebView)
  const [deleteKasConfirm, setDeleteKasConfirm] = useState<{ entry: KasEntry; mode: 'direct' | 'request' } | null>(null);
  const [isDeletingKas, setIsDeletingKas] = useState(false);
  const [deleteCatConfirm, setDeleteCatConfirm] = useState<{ tipe: 'pemasukan' | 'pengeluaran'; catName: string } | null>(null);
  const [kasToast, setKasToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const showKasToast = (type: 'success' | 'error', message: string) => {
    setKasToast({ type, message });
  };

  useEffect(() => {
    if (!kasToast) return;
    const t = setTimeout(() => setKasToast(null), 5000);
    return () => clearTimeout(t);
  }, [kasToast]);

  // Device Back Button: Menutup menu / modal yang telah dibuka (Req 3)
  useEffect(() => {
    const handleDeviceBack = (e: Event) => {
      if (deleteKasConfirm && !isDeletingKas) {
        e.preventDefault();
        setDeleteKasConfirm(null);
      } else if (deleteCatConfirm) {
        e.preventDefault();
        setDeleteCatConfirm(null);
      } else if (selectedReceiptKas) {
        e.preventDefault();
        setSelectedReceiptKas(null);
      } else if (editingKasEntry) {
        e.preventDefault();
        setEditingKasEntry(null);
      } else if (isInputModalOpen) {
        e.preventDefault();
        setIsInputModalOpen(false);
      } else if (isAddCatModalOpen) {
        e.preventDefault();
        setIsAddCatModalOpen(false);
      } else if (isTransferModalOpen) {
        e.preventDefault();
        setIsTransferModalOpen(false);
      }
    };
    window.addEventListener('app:back_press', handleDeviceBack);
    return () => window.removeEventListener('app:back_press', handleDeviceBack);
  }, [deleteKasConfirm, isDeletingKas, deleteCatConfirm, selectedReceiptKas, editingKasEntry, isInputModalOpen, isAddCatModalOpen, isTransferModalOpen]);

  // Check roles
  const isSuperAdmin = currentAdmin.role === 'super_admin';
  const isPembukuan = currentAdmin.role === 'admin_pembukuan';
  const isWriter = currentAdmin.role === 'admin_write';
  const isApproval = currentAdmin.role === 'admin_approval' || currentAdmin.role === 'admin_kelola';
  const isLaporan = currentAdmin.role === 'admin_laporan';

  // Hanya Super Admin yang dapat mengeksekusi langsung tanpa menunggu approval pihak lain
  const isDirectExec = isSuperAdmin;
  // Admin Approval & Super Admin dapat menyetujui pengajuan sesuai tingkatan (Approval -> Write saja; Super Admin -> Semua)
  const canApprovePending = isSuperAdmin || isApproval || isPembukuan;
  // Can input documents: Super Admin, Admin Write, Admin Approval (selain Super Admin -> masuk pending approval)
  const canInput = isSuperAdmin || isWriter || isApproval || isPembukuan;
  // Can edit: Super Admin, Admin Write, Admin Approval
  const canEdit = isSuperAdmin || isWriter || isApproval || isPembukuan;
  // Can delete: Super Admin, Admin Write, Admin Approval
  const canDelete = isSuperAdmin || isWriter || isApproval || isPembukuan;

  // Filter out deleted kas entries permanently (Jangan tampilkan transaksi yang telah dihapus per user instruction)
  const deletedKasSet = new Set(state.deletedKasIds || []);
  const activeKasList = (state.kasList || []).filter(
    (k) => !deletedKasSet.has(k.id) && (k as any).status !== 'deleted'
  );

  // Pending approval list for Buku Kas (Input, Edit, Hapus)
  const pendingKasApprovals = activeKasList.filter((k) => k.status === 'pending_approval');
  const actionablePendingKas = pendingKasApprovals.filter((k) =>
    canApproveByRole(k.requestedByRole || 'admin_write', currentAdmin.role)
  );
  const waitingForHigherKas = pendingKasApprovals.filter(
    (k) => !canApproveByRole(k.requestedByRole || 'admin_write', currentAdmin.role)
  );

  // 1. Calculate Running Saldo Buku Kas Anggota = total transaksi dari setoran anggota yang telah diverifikasi
  const runningSaldoMap = new Map<string, number>();

  const compareKasChrono = (a: KasEntry, b: KasEntry) => {
    const keyCmp = `${a.tanggal || ''} ${a.createdAt || ''}`.localeCompare(`${b.tanggal || ''} ${b.createdAt || ''}`);
    if (keyCmp !== 0) return keyCmp;
    return a.id.localeCompare(b.id);
  };

  let saldoKasAnggota = 0;
  const kasAnggotaList = activeKasList
    .filter((k) => k.bukuKas === 'anggota' && k.status === 'approved')
    .sort(compareKasChrono);

  kasAnggotaList.forEach((k) => {
    if (k.tipe === 'masuk') saldoKasAnggota += k.nominal;
    else saldoKasAnggota -= k.nominal;
    runningSaldoMap.set(k.id, saldoKasAnggota);
  });

  // 1B. Calculate Running Saldo Buku Kas Anggota Tetap
  let runningSaldoTetap = 0;
  const kasAnggotaTetapList = activeKasList
    .filter((k) => k.bukuKas === 'anggota_tetap' && k.status === 'approved')
    .sort(compareKasChrono);

  kasAnggotaTetapList.forEach((k) => {
    if (k.tipe === 'masuk') runningSaldoTetap += k.nominal;
    else runningSaldoTetap -= k.nominal;
    runningSaldoMap.set(k.id, runningSaldoTetap);
  });

  // 2. Calculate Running Saldo Buku Kas Koperasi = total dari seluruh transaksi pada buku kas koperasi
  let saldoKasKoperasi = 0;
  const kasKoperasiList = activeKasList
    .filter((k) => k.bukuKas === 'koperasi' && k.status === 'approved')
    .sort(compareKasChrono);

  kasKoperasiList.forEach((k) => {
    if (k.tipe === 'masuk') saldoKasKoperasi += k.nominal;
    else saldoKasKoperasi -= k.nominal;
    runningSaldoMap.set(k.id, saldoKasKoperasi);
  });

  // Hitung saldo konsolidasi Anggota Reguler vs Anggota Tetap tanpa double counting
  const tetapKasTotals = getAnggotaTetapKasTotals(state.members, activeKasList, state.deletedKasIds);
  const totalSimpananPokok = tetapKasTotals.saldoPokokReguler;
  const totalTabunganUmum = tetapKasTotals.totalUmum;
  const totalDanaZakatQurban = tetapKasTotals.totalDanaZakatQurban;
  const totalSaldoAnggota = tetapKasTotals.saldoKasAnggota;
  const saldoKasAnggotaTetap = tetapKasTotals.saldoKasAnggotaTetap;
  const saldoWajibAnggotaTetap = tetapKasTotals.saldoWajibAnggotaTetap;
  const saldoTabunganPokokTetap = tetapKasTotals.saldoTabunganPokokTetap;
  const jumlahAnggotaTetap = tetapKasTotals.jumlahAnggotaTetap;
  const missingBackfillTetapCount = tetapKasTotals.missingBackfillCount;
  saldoKasAnggota = totalSaldoAnggota;

  // Saldo Kas Berjalan = Kas Anggota (Reguler) + Kas Anggota Tetap + Kas Koperasi
  const saldoKasBerjalan = totalSaldoAnggota + saldoKasAnggotaTetap + saldoKasKoperasi;

  const handleBackfillAnggotaTetapKas = async () => {
    const newEntries = buildBackfillAnggotaTetapKasEntries(
      state.members || [],
      state.kasList || [],
      currentAdmin.nama
    );
    if (newEntries.length === 0) {
      showKasToast('success', 'Seluruh jurnal Buku Kas Anggota Tetap sudah lengkap & tersinkronisasi.');
      return;
    }
    await updateState((prev) => ({
      ...prev,
      kasList: [...newEntries, ...(prev.kasList || [])],
      auditLogs: [
        createAuditLog(
          currentAdmin,
          'Sinkronisasi Jurnal Buku Kas Anggota Tetap',
          `${currentAdmin.nama} membuat ${newEntries.length} catatan jurnal otomatis perpindahan/setoran pokok Anggota Tetap.`
        ),
        ...(prev.auditLogs || []),
      ],
    }));
    showKasToast('success', `Berhasil menyinkronkan ${newEntries.length} jurnal ke Buku Kas Anggota Tetap.`);
  };

  const allSedekah = getUnifiedSedekahList(state);
  const totalSedekahMasuk = allSedekah
    .filter((e) => e.tipe === 'penerimaan' && e.status === 'approved')
    .reduce((acc, e) => acc + e.nominal, 0);
  const totalSedekahSalur = allSedekah
    .filter((e) => e.tipe === 'penyaluran' && e.status === 'approved')
    .reduce((acc, e) => acc + e.nominal, 0);
  const saldoSedekahKoperasi = Math.max(0, totalSedekahMasuk - totalSedekahSalur);

  const formatKasKategoriLabel = (kat?: string) => {
    const k = String(kat || '').trim();
    if (k === 'Tabungan Pokok' || k === 'Simpanan Pokok') return 'Simpanan Wajib';
    if (k === 'Penarikan Tabungan Pokok' || k === 'Penarikan Simpanan Pokok') return 'Penarikan Simpanan Wajib';
    return k;
  };

  // 4. Filter current displayed list (Hanya transaksi aktif, urutan kas terakhir masuk ada di atas)
  const currentList = activeKasList
    .filter((k) => {
      if (activeKasTab !== 'neraca' && k.bukuKas !== activeKasTab) return false;
      if (filterStartDate && k.tanggal < filterStartDate) return false;
      if (filterEndDate && k.tanggal > filterEndDate) return false;
      if (filterKategori !== 'semua' && formatKasKategoriLabel(k.kategori) !== filterKategori && k.kategori !== filterKategori) return false;
      return true;
    })
    .sort((a, b) => {
      // User Req 9: Tanggal lama di bawah, tanggal terbaru di atas
      if (b.tanggal !== a.tanggal) return b.tanggal.localeCompare(a.tanggal);
      const timeA = new Date(a.createdAt || a.tanggal).getTime() || 0;
      const timeB = new Date(b.createdAt || b.tanggal).getTime() || 0;
      if (timeA !== timeB) return timeB - timeA;
      return b.id.localeCompare(a.id);
    });

  // Handle Input Transaksi Kas (Buku Kas Anggota & Buku Kas Koperasi)
  const handleInputKasSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canInput) {
      alert('Admin Approval / Admin Laporan tidak dapat menginput transaksi kas. Admin Write yang menulis dokumen, Admin Approval yang menyetujui.');
      return;
    }

    const nominal = Number(formNominal);
    if (!nominal || nominal <= 0) {
      alert('Nominal harus lebih dari 0.');
      return;
    }

    // Input Buku Kas Anggota (Pokok 50/25/25, Umum, Sedekah)
    if (formBukuKas === 'anggota') {
      const selectedMember = state.members.find((m) => m.id === formMemberId);
      if (!selectedMember) {
        alert('Pilih anggota koperasi terlebih dahulu.');
        return;
      }

      const mName = selectedMember.nama;
      const mId = selectedMember.id;
      const now = new Date();
      const jam = now.toTimeString().slice(0, 5);
      const isApproved = isDirectExec;
      const statusTx = isApproved ? 'approved' : 'pending_approval';
      const refId = `KAS-ANG-${Date.now()}`;

      await updateState((prev) => {
        let updatedPokok = Number(selectedMember.saldoPokok) || 0;
        let updatedUmum = Number(selectedMember.saldoUmum) || 0;
        let updatedZakat = Number(selectedMember.saldoZakatFitrah) || 0;
        let updatedQurban = Number(selectedMember.saldoQurban) || 0;

        const newKasEntries: KasEntry[] = [];
        const newTransactions: MemberTransaction[] = [];
        let updatedSedekahList = prev.sedekahList || [];

        if (formSubKategoriAnggota === 'pokok') {
          const jlhHari = Math.max(1, Math.round(nominal / 2000));
          const pNom = Math.floor(nominal * 0.5);
          const qNom = Math.floor(nominal * 0.25);
          const zNom = nominal - pNom - qNom;

          if (isApproved) {
            if (formTipe === 'masuk') {
              updatedPokok += pNom;
              updatedQurban += qNom;
              updatedZakat += zNom;
            } else {
              updatedPokok = Math.max(0, updatedPokok - pNom);
              updatedQurban = Math.max(0, updatedQurban - qNom);
              updatedZakat = Math.max(0, updatedZakat - zNom);
            }
          }

          const sharedMeta = {
            subKategori: 'pokok' as const,
            memberId: mId,
            memberNama: mName,
            jumlahHari: jlhHari,
            referensiId: refId,
            nominalPokok: pNom,
            nominalQurban: qNom,
            nominalZakat: zNom,
          };

          const isSelectedTetap = isMemberAnggotaTetapAktif(selectedMember);
          const selectedNomorLabel = selectedMember.nomorRekening || selectedMember.nomorAnggota || '-';
          newKasEntries.push(
            {
              id: `kas-ang-p-${Date.now()}`,
              bukuKas: isSelectedTetap ? 'anggota_tetap' : 'anggota',
              tanggal: formTanggal,
              jam,
              kategori: isSelectedTetap ? 'Setoran Kewajiban Anggota Tetap' : 'Simpanan Wajib',
              keterangan: isSelectedTetap
                ? `${formTipe === 'masuk' ? 'Setoran' : 'Penarikan'} Kewajiban Anggota Tetap 50% ${mName} - ${selectedNomorLabel} (${jlhHari} Hari): ${formKeterangan || 'Transaksi Kas Anggota Tetap'}`
                : `${formTipe === 'masuk' ? 'Setoran' : 'Penarikan'} Simpanan Wajib 50% ${mName} (${jlhHari} Hari): ${formKeterangan || 'Transaksi Kas Anggota'}`,
              namaPenerima: mName,
              memberId: mId,
              referensiId: refId,
              jumlahHari: jlhHari,
              tipe: formTipe,
              nominal: pNom,
              saldoKasSetelah: 0,
              inputBy: currentAdmin.nama,
              requestedBy: isApproved ? undefined : currentAdmin.nama,
              requestedByRole: isApproved ? undefined : currentAdmin.role,
              approvedBy: isApproved ? currentAdmin.nama : undefined,
              status: statusTx,
              pendingAction: isApproved ? undefined : 'create',
              pendingAnggotaMeta: isApproved ? undefined : sharedMeta,
              createdAt: now.toISOString(),
            },
            {
              id: `kas-ang-q-${Date.now() + 1}`,
              bukuKas: 'anggota',
              tanggal: formTanggal,
              jam,
              kategori: 'Tabungan Qurban',
              keterangan: `${formTipe === 'masuk' ? 'Setoran' : 'Penarikan'} Tabungan Qurban 25% ${mName} (${jlhHari} Hari): ${formKeterangan || 'Transaksi Kas Anggota'}`,
              namaPenerima: mName,
              memberId: mId,
              referensiId: refId,
              jumlahHari: jlhHari,
              tipe: formTipe,
              nominal: qNom,
              saldoKasSetelah: 0,
              inputBy: currentAdmin.nama,
              requestedBy: isApproved ? undefined : currentAdmin.nama,
              requestedByRole: isApproved ? undefined : currentAdmin.role,
              approvedBy: isApproved ? currentAdmin.nama : undefined,
              status: statusTx,
              pendingAction: isApproved ? undefined : 'create',
              pendingAnggotaMeta: isApproved ? undefined : sharedMeta,
              createdAt: now.toISOString(),
            },
            {
              id: `kas-ang-z-${Date.now() + 2}`,
              bukuKas: 'anggota',
              tanggal: formTanggal,
              jam,
              kategori: 'Tabungan Zakat',
              keterangan: `${formTipe === 'masuk' ? 'Setoran' : 'Penarikan'} Tabungan Zakat 25% ${mName} (${jlhHari} Hari): ${formKeterangan || 'Transaksi Kas Anggota'}`,
              namaPenerima: mName,
              memberId: mId,
              referensiId: refId,
              jumlahHari: jlhHari,
              tipe: formTipe,
              nominal: zNom,
              saldoKasSetelah: 0,
              inputBy: currentAdmin.nama,
              requestedBy: isApproved ? undefined : currentAdmin.nama,
              requestedByRole: isApproved ? undefined : currentAdmin.role,
              approvedBy: isApproved ? currentAdmin.nama : undefined,
              status: statusTx,
              pendingAction: isApproved ? undefined : 'create',
              pendingAnggotaMeta: isApproved ? undefined : sharedMeta,
              createdAt: now.toISOString(),
            }
          );

          if (isApproved) {
            newTransactions.push({
              id: `tx-wajib-${Date.now()}`,
              memberId: mId,
              tanggal: formTanggal,
              jam,
              keterangan: `${formTipe === 'masuk' ? 'SETORAN' : 'PENARIKAN'} SIMPANAN WAJIB (${jlhHari} HARI • 50% WAJIB, 25% QURBAN, 25% ZAKAT): ${formKeterangan || ''}`,
              cbg: `KCP ${(selectedMember.wilayah || 'CENGKARENG').toUpperCase()}`,
              tipe: formTipe,
              nominal,
              saldoSetelah: updatedPokok + updatedUmum,
              kategori: 'pokok',
              referensiId: refId,
              jumlahHari: jlhHari,
            });
          }
        } else if (formSubKategoriAnggota === 'umum') {
          if (isApproved) {
            if (formTipe === 'masuk') {
              updatedUmum += nominal;
            } else {
              updatedUmum = Math.max(0, updatedUmum - nominal);
            }
          }

          newKasEntries.push({
            id: `kas-ang-u-${Date.now()}`,
            bukuKas: 'anggota',
            tanggal: formTanggal,
            jam,
            kategori: 'Tabungan Bebas',
            keterangan: `${formTipe === 'masuk' ? 'Setoran' : 'Penarikan'} Tunai Tabungan Bebas ${mName}: ${formKeterangan || ''}`,
            namaPenerima: mName,
            memberId: mId,
            referensiId: refId,
            tipe: formTipe,
            nominal,
            saldoKasSetelah: 0,
            inputBy: currentAdmin.nama,
            requestedBy: isApproved ? undefined : currentAdmin.nama,
            requestedByRole: isApproved ? undefined : currentAdmin.role,
            approvedBy: isApproved ? currentAdmin.nama : undefined,
            status: statusTx,
            pendingAction: isApproved ? undefined : 'create',
            pendingAnggotaMeta: isApproved
              ? undefined
              : {
                  subKategori: 'umum',
                  memberId: mId,
                  memberNama: mName,
                  referensiId: refId,
                },
            createdAt: now.toISOString(),
          });

          if (isApproved) {
            newTransactions.push({
              id: `tx-umum-${Date.now()}`,
              memberId: mId,
              tanggal: formTanggal,
              jam,
              keterangan: `${formTipe === 'masuk' ? 'SETORAN' : 'PENARIKAN'} TUNAI TABUNGAN BEBAS: ${formKeterangan || ''}`,
              cbg: `KCP ${(selectedMember.wilayah || 'CENGKARENG').toUpperCase()}`,
              tipe: formTipe,
              nominal,
              saldoSetelah: updatedPokok + updatedUmum,
              kategori: 'umum',
              referensiId: refId,
            });
          }
        } else if (formSubKategoriAnggota === 'sedekah') {
          newKasEntries.push({
            id: `kas-kop-sdk-${Date.now()}`,
            bukuKas: 'koperasi',
            tanggal: formTanggal,
            jam,
            kategori: formTipe === 'masuk' ? 'Sedekah Umum' : 'Penyaluran Sedekah Umum',
            keterangan: formTipe === 'masuk'
              ? `Sedekah dari ${mName}${formKeterangan ? ` - ${formKeterangan}` : ''}`
              : `Penyaluran Sedekah a/n ${mName}${formKeterangan ? ` - ${formKeterangan}` : ''}`,
            namaPenerima: mName,
            memberId: mId,
            referensiId: refId,
            tipe: formTipe,
            nominal,
            saldoKasSetelah: 0,
            inputBy: currentAdmin.nama,
            requestedBy: isApproved ? undefined : currentAdmin.nama,
            requestedByRole: isApproved ? undefined : currentAdmin.role,
            approvedBy: isApproved ? currentAdmin.nama : undefined,
            status: statusTx,
            pendingAction: isApproved ? undefined : 'create',
            pendingAnggotaMeta: isApproved
              ? undefined
              : {
                  subKategori: 'lainnya',
                  memberId: mId,
                  memberNama: mName,
                  referensiId: refId,
                  kategori: 'sedekah',
                },
            createdAt: now.toISOString(),
          });

          if (isApproved) {
            newTransactions.push({
              id: `tx-sdk-${Date.now()}`,
              memberId: mId,
              tanggal: formTanggal,
              jam,
              keterangan: `Sedekah Umum dari ${mName}${formKeterangan ? ` - ${formKeterangan}` : ''}`,
              cbg: `KCP ${(selectedMember.wilayah || 'CENGKARENG').toUpperCase()}`,
              tipe: formTipe,
              nominal,
              saldoSetelah: updatedPokok + updatedUmum,
              kategori: 'sedekah',
              referensiId: refId,
            });

            updatedSedekahList = [
              {
                id: refId,
                tanggal: formTanggal,
                jam,
                nominal,
                tipe: formTipe === 'masuk' ? 'penerimaan' : 'penyaluran',
                jenis: 'sedekah_umum',
                donaturMemberId: mId,
                donaturNama: mName,
                keterangan: formKeterangan || 'Sedekah Anggota via Buku Kas',
                status: 'approved',
                inputBy: currentAdmin.nama,
                requestedByRole: currentAdmin.role,
                verifiedAt: now.toISOString(),
                verifiedBy: currentAdmin.nama,
                createdAt: now.toISOString(),
              },
              ...updatedSedekahList,
            ];
          }
        }

        const totalSimpanan = updatedPokok + updatedUmum + updatedZakat + updatedQurban;
        const updatedMembers = isApproved
          ? prev.members.map((m) =>
              m.id === mId
                ? {
                    ...m,
                    saldoPokok: updatedPokok,
                    saldoUmum: updatedUmum,
                    saldoZakatFitrah: updatedZakat,
                    saldoQurban: updatedQurban,
                    totalSimpanan,
                    jumlahHariPokok: Math.floor(updatedPokok / (prev.profile?.pembagianPokokHarian || 1000)),
                  }
                : m
            )
          : prev.members;

        const audit = createAuditLog(
          currentAdmin,
          isApproved ? `Input Kas Anggota [${formSubKategoriAnggota.toUpperCase()}]` : `Pengajuan Kas Anggota [${formSubKategoriAnggota.toUpperCase()}]`,
          `${formTipe === 'masuk' ? 'Pemasukan' : 'Pengeluaran'} ${formatRupiah(nominal)} untuk ${mName} (${formKeterangan || formSubKategoriAnggota}) - ${isApproved ? 'Disetujui Langsung' : `Menunggu Persetujuan ${getRequiredApproverLabel(currentAdmin.role)}`}`,
          refId
        );

        return {
          ...prev,
          members: updatedMembers,
          memberTransactions: [...newTransactions, ...(prev.memberTransactions || [])],
          kasList: [...newKasEntries, ...prev.kasList],
          sedekahList: updatedSedekahList,
          auditLogs: [audit, ...prev.auditLogs],
        };
      });

      setIsInputModalOpen(false);
      setFormNominal('');
      setFormMemberId('');
      setFormNamaPenerima('');
      setFormKeterangan('');
      alert(
        isApproved
          ? `✓ Transaksi Buku Kas Anggota (${formatRupiah(nominal)}) berhasil dibukukan dan saldo anggota telah disinkronkan!`
          : `✓ Pengajuan Buku Kas Anggota (${formatRupiah(nominal)}) masuk status MENUNGGU PERSETUJUAN ${getRequiredApproverLabel(currentAdmin.role)}. Saldo anggota belum berubah sebelum disetujui.`
      );
      return;
    }

    // Input Buku Kas Koperasi
    if (formTipe === 'keluar' && nominal > saldoKasKoperasi) {
      alert(`Transaksi ditolak: Saldo Kas Koperasi tidak mencukupi (Tersedia: ${formatRupiah(saldoKasKoperasi)})`);
      return;
    }

    const newKas: KasEntry = {
      id: `kas-kop-${Date.now()}`,
      bukuKas: 'koperasi',
      tanggal: formTanggal,
      kategori: formKategori || (formTipe === 'masuk' ? 'Pemasukan Lainnya' : 'Pengeluaran Overhead'),
      keterangan: formKeterangan,
      namaPenerima: formNamaPenerima.trim() || (formTipe === 'masuk' ? 'Kasir / Penyetor Koperasi' : 'Pihak Penerima Kas'),
      tipe: formTipe,
      nominal,
      saldoKasSetelah: isDirectExec ? (formTipe === 'masuk' ? saldoKasKoperasi + nominal : saldoKasKoperasi - nominal) : saldoKasKoperasi,
      inputBy: currentAdmin.nama,
      requestedBy: isDirectExec ? undefined : currentAdmin.nama,
      requestedByRole: isDirectExec ? undefined : currentAdmin.role,
      status: isDirectExec ? 'approved' : 'pending_approval',
      pendingAction: isDirectExec ? undefined : 'create',
      approvedBy: isDirectExec ? currentAdmin.nama : undefined,
      createdAt: new Date().toISOString(),
    };

    const audit = createAuditLog(
      currentAdmin,
      isDirectExec ? 'Input Kas Koperasi' : 'Pengajuan Input Kas Koperasi',
      `${formTipe === 'masuk' ? 'Pemasukan' : 'Pengeluaran'} ${formatRupiah(nominal)}: ${formKeterangan} (${newKas.namaPenerima}) - ${newKas.status === 'approved' ? 'Disetujui' : `Menunggu Persetujuan ${getRequiredApproverLabel(currentAdmin.role)}`}`,
      newKas.id
    );

    await updateState((prev) => ({
      ...prev,
      kasList: [newKas, ...prev.kasList],
      auditLogs: [audit, ...prev.auditLogs],
    }));

    setIsInputModalOpen(false);
    setFormNominal('');
    setFormNamaPenerima('');
    setFormKeterangan('');
    alert(
      isDirectExec
        ? '✓ Transaksi kas koperasi berhasil dicatat dan disetujui!'
        : `✓ Pengajuan transaksi kas koperasi berhasil dikirim! Menunggu persetujuan ${getRequiredApproverLabel(currentAdmin.role)}.`
    );
  };

  // Handle Transfer Antar Buku Kas (Req 2: Kas Anggota ⇄ Kas Koperasi)
  const handleTransferBukuKasSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canInput) {
      alert('Akses Ditolak: Anda tidak memiliki wewenang untuk melakukan transfer kas.');
      return;
    }

    const nominal = Number(tfNominal);
    if (!nominal || nominal <= 0) {
      alert('Nominal transfer harus lebih dari Rp 0.');
      return;
    }

    if (tfDariKas === tfKeKas) {
      alert('Buku kas sumber dan buku kas tujuan tidak boleh sama.');
      return;
    }

    const getBukuLabel = (b: 'anggota' | 'anggota_tetap' | 'koperasi') =>
      b === 'anggota'
        ? 'Buku Kas Anggota'
        : b === 'anggota_tetap'
        ? 'Buku Kas Anggota Tetap'
        : 'Buku Kas Koperasi';
    const labelSumber = getBukuLabel(tfDariKas);
    const labelTujuan = getBukuLabel(tfKeKas);

    const isPinjaman = tfJenis === 'pinjaman_kas';
    const now = new Date();
    const idKeluar = `tf-out-${Date.now()}`;
    const idMasuk = `tf-in-${Date.now() + 1}`;

    const kategoriKeluar = isPinjaman ? 'Pinjaman Kas' : 'Pengembalian Kas';
    const kategoriMasuk = isPinjaman ? 'Pinjaman Kas' : 'Pengembalian Buku Kas';

    const ketKeluar = isPinjaman
      ? `Penyaluran Pinjaman Kas ke ${labelTujuan}${tfKeterangan.trim() ? ` - ${tfKeterangan.trim()}` : ''}`
      : `Pengembalian Kas ke ${labelTujuan}${tfKeterangan.trim() ? ` - ${tfKeterangan.trim()}` : ''}`;

    const ketMasuk = isPinjaman
      ? `Penerimaan Pinjaman Kas dari ${labelSumber}${tfKeterangan.trim() ? ` - ${tfKeterangan.trim()}` : ''}`
      : `Penerimaan Pengembalian Kas dari ${labelSumber}${tfKeterangan.trim() ? ` - ${tfKeterangan.trim()}` : ''}`;

    const statusTransaksi = isDirectExec ? 'approved' : 'pending_approval';

    const entryKeluar: KasEntry = {
      id: idKeluar,
      bukuKas: tfDariKas,
      tanggal: tfTanggal,
      kategori: kategoriKeluar,
      keterangan: ketKeluar,
      namaPenerima: labelTujuan,
      tipe: 'keluar',
      nominal,
      saldoKasSetelah: 0,
      inputBy: tfNamaPetugas || currentAdmin.nama,
      requestedBy: isDirectExec ? undefined : currentAdmin.nama,
      requestedByRole: isDirectExec ? undefined : currentAdmin.role,
      approvedBy: isDirectExec ? currentAdmin.nama : undefined,
      status: statusTransaksi,
      pendingAction: isDirectExec ? undefined : 'create',
      createdAt: now.toISOString(),
    };

    const entryMasuk: KasEntry = {
      id: idMasuk,
      bukuKas: tfKeKas,
      tanggal: tfTanggal,
      kategori: kategoriMasuk,
      keterangan: ketMasuk,
      namaPenerima: labelTujuan,
      tipe: 'masuk',
      nominal,
      saldoKasSetelah: 0,
      inputBy: tfNamaPetugas || currentAdmin.nama,
      requestedBy: isDirectExec ? undefined : currentAdmin.nama,
      requestedByRole: isDirectExec ? undefined : currentAdmin.role,
      approvedBy: isDirectExec ? currentAdmin.nama : undefined,
      status: statusTransaksi,
      pendingAction: isDirectExec ? undefined : 'create',
      createdAt: now.toISOString(),
    };

    const audit = createAuditLog(
      currentAdmin,
      isDirectExec ? 'Transfer Antar Buku Kas' : 'Pengajuan Transfer Antar Buku Kas',
      `Transfer ${labelSumber} ➔ ${labelTujuan} sebesar ${formatRupiah(nominal)} (${isPinjaman ? 'Pinjaman Kas' : 'Pengembalian Kas'})${tfKeterangan ? ` - ${tfKeterangan}` : ''}`,
      idKeluar
    );

    await updateState((prev) => ({
      ...prev,
      kasList: [entryKeluar, entryMasuk, ...prev.kasList],
      auditLogs: [audit, ...prev.auditLogs],
    }));

    setIsTransferModalOpen(false);
    setTfNominal('');
    setTfKeterangan('');
    alert(
      statusTransaksi === 'approved'
        ? `✓ Transfer antar buku kas sebesar ${formatRupiah(nominal)} berhasil dibukukan (${labelSumber} ➔ ${labelTujuan})!`
        : `✓ Pengajuan transfer antar buku kas sebesar ${formatRupiah(nominal)} berhasil dibuat! Menunggu persetujuan ${getRequiredApproverLabel(currentAdmin.role)}.`
    );
  };

  // Open Edit Kas Modal (Req 6 & Req 1) - HANYA Buku Kas Koperasi (Buku Kas Anggota / Anggota Tetap otomatis)
  const handleOpenEditKas = (entry: KasEntry) => {
    if (entry.bukuKas === 'anggota' || entry.bukuKas === 'anggota_tetap') {
      alert('Buku Kas Anggota & Anggota Tetap bersifat otomatis dari mutasi dan setoran anggota. Tidak dapat diedit oleh admin.');
      return;
    }
    setEditingKasEntry(entry);
    setEditTanggal(entry.tanggal);
    setEditBukuKas(entry.bukuKas);
    setEditKategori(entry.kategori);
    setEditTipe(entry.tipe);
    setEditNominal(String(entry.nominal));
    setEditKeterangan(entry.keterangan);
    setEditNamaPenerima(entry.namaPenerima || '');
  };

  // Save Edit Kas (Req 1: Admin write dapat mengedit dengan approval, Admin Approval/Superadmin menyetujui)
  const handleSaveEditKas = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingKasEntry) return;

    if (editingKasEntry.bukuKas === 'anggota' || editingKasEntry.bukuKas === 'anggota_tetap') {
      alert('Buku Kas Anggota & Anggota Tetap dilindungi dan tidak dapat diedit oleh admin.');
      setEditingKasEntry(null);
      return;
    }

    const nominalNum = Number(editNominal);
    if (!nominalNum || nominalNum <= 0) {
      alert('Nominal harus lebih dari 0.');
      return;
    }

    const isDirect = isDirectExec;
    const updatedEntry: KasEntry = {
      ...editingKasEntry,
      tanggal: editTanggal,
      bukuKas: 'koperasi',
      kategori: editKategori,
      tipe: editTipe,
      nominal: nominalNum,
      keterangan: editKeterangan.trim(),
      namaPenerima: editNamaPenerima.trim() || undefined,
      status: isDirect ? 'approved' : 'pending_approval',
      pendingAction: isDirect ? undefined : 'update',
      originalData: isDirect ? undefined : {
        tanggal: editingKasEntry.tanggal,
        bukuKas: editingKasEntry.bukuKas,
        kategori: editingKasEntry.kategori,
        tipe: editingKasEntry.tipe,
        nominal: editingKasEntry.nominal,
        keterangan: editingKasEntry.keterangan,
        namaPenerima: editingKasEntry.namaPenerima,
      },
      inputBy: editingKasEntry.inputBy || currentAdmin.nama,
      requestedBy: isDirect ? undefined : currentAdmin.nama,
      requestedByRole: isDirect ? undefined : currentAdmin.role,
      approvedBy: isDirect ? currentAdmin.nama : undefined,
    };

    try {
      const res = await fetch('/api/kas/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entry: updatedEntry,
          adminName: currentAdmin.nama,
          adminRole: currentAdmin.role,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert(data.error || 'Gagal mengedit transaksi kas');
        return;
      }
    } catch {}

    await updateState((prev) => {
      const updatedList = prev.kasList.map((k) =>
        k.id === editingKasEntry.id ? updatedEntry : k
      );
      const audit = createAuditLog(
        currentAdmin,
        isDirect ? 'Edit Transaksi Buku Kas' : 'Pengajuan Edit Buku Kas',
        `Mengubah transaksi kas [${updatedEntry.bukuKas}] ${updatedEntry.keterangan} senilai ${formatRupiah(updatedEntry.nominal)} (${isDirect ? 'Disetujui Langsung' : `Menunggu Persetujuan ${getRequiredApproverLabel(currentAdmin.role)}`})`,
        updatedEntry.id
      );
      return {
        ...prev,
        kasList: updatedList,
        auditLogs: [audit, ...prev.auditLogs],
      };
    });

    setEditingKasEntry(null);
    alert(
      isDirect
        ? '✓ Transaksi buku kas berhasil diperbarui dan disetujui!'
        : `✓ Perubahan transaksi kas berhasil diajukan! Menunggu persetujuan ${getRequiredApproverLabel(currentAdmin.role)}.`
    );
  };

  // Helper: Sinkronisasi otomatis mutasi, saldo anggota & running saldo buku kas saat entri Buku Kas dihapus
  const applyKasDeletionWithMemberSync = (prev: AppState, deletedEntry: KasEntry): AppState => {
    const remainingKas = prev.kasList.filter((k) => k.id !== deletedEntry.id);

    const recomputeKasSaldo = (list: KasEntry[]) => {
      const byType = (type: 'anggota' | 'anggota_tetap' | 'koperasi') => {
        const items = list
          .filter((k) => k.bukuKas === type)
          .slice()
          .sort((a, b) => (a.tanggal + (a.createdAt || '')).localeCompare(b.tanggal + (b.createdAt || '')));
        let run = 0;
        const map = new Map<string, number>();
        items.forEach((it) => {
          if (it.status === 'approved') {
            run = it.tipe === 'masuk' ? run + it.nominal : Math.max(0, run - it.nominal);
          }
          map.set(it.id, run);
        });
        return map;
      };
      const mapAnggota = byType('anggota');
      const mapTetap = byType('anggota_tetap');
      const mapKoperasi = byType('koperasi');
      return list.map((k) => ({
        ...k,
        saldoKasSetelah:
          k.bukuKas === 'anggota'
            ? (mapAnggota.get(k.id) ?? k.saldoKasSetelah)
            : k.bukuKas === 'anggota_tetap'
            ? (mapTetap.get(k.id) ?? k.saldoKasSetelah)
            : (mapKoperasi.get(k.id) ?? k.saldoKasSetelah),
      }));
    };

    const syncedKasList = recomputeKasSaldo(remainingKas);
    const nextDeletedKasIds = Array.from(new Set([...(prev.deletedKasIds || []), deletedEntry.id]));

    if (deletedEntry.bukuKas !== 'anggota') {
      const isSdkKop =
        (deletedEntry.kategori || '').toLowerCase().includes('sedekah') ||
        (deletedEntry.keterangan || '').toLowerCase().includes('sedekah');
      let nextSedekahList = prev.sedekahList || [];
      let nextDeletedSetoran = prev.deletedSetoranIds || [];
      if (isSdkKop && deletedEntry.referensiId) {
        nextSedekahList = nextSedekahList.filter((s) => s.id !== deletedEntry.referensiId && s.id !== deletedEntry.id);
        nextDeletedSetoran = Array.from(new Set([...nextDeletedSetoran, deletedEntry.referensiId]));
      }
      return {
        ...prev,
        kasList: syncedKasList,
        sedekahList: nextSedekahList,
        deletedKasIds: nextDeletedKasIds,
        deletedSetoranIds: nextDeletedSetoran,
      };
    }

    const cleanPenerima = (deletedEntry.namaPenerima || '').trim().toLowerCase();
    const cleanKet = (deletedEntry.keterangan || '').trim().toLowerCase();
    const katLower = (deletedEntry.kategori || '').toLowerCase();
    const isSedekah = katLower.includes('sedekah') || cleanKet.includes('sedekah');

    const delIdStr = String(deletedEntry.id || '');
    const delTsMatch = delIdStr.match(/(\d{10,})/);
    const delRef = deletedEntry.referensiId ? String(deletedEntry.referensiId) : '';

    const hasSiblingKasRef =
      (Boolean(delRef) && remainingKas.some((k) => k.referensiId === delRef)) ||
      (!delRef &&
        Boolean(delTsMatch) &&
        remainingKas.some((k) => {
          if (k.bukuKas !== deletedEntry.bukuKas) return false;
          if (deletedEntry.memberId && k.memberId && k.memberId !== deletedEntry.memberId) return false;
          const km = String(k.id || '').match(/(\d{10,})/);
          return Boolean(km && delTsMatch && Math.abs(Number(km[1]) - Number(delTsMatch[1])) <= 5);
        }));

    const refsToDelete = new Set<string>();
    if (delRef && !hasSiblingKasRef) {
      refsToDelete.add(delRef);
    }

    let matchedMembers: MemberUser[] = [];
    if (deletedEntry.memberId) {
      const directMember = prev.members.find((m) => m.id === deletedEntry.memberId);
      if (directMember) matchedMembers = [directMember];
    }
    if (matchedMembers.length === 0 && delRef) {
      const refTx = (prev.memberTransactions || []).find((t) => t.referensiId === delRef);
      const refSet = (prev.setoranList || []).find((s) => s.id === delRef);
      const targetMid = refTx?.memberId || refSet?.memberId;
      if (targetMid) {
        const refMember = prev.members.find((m) => m.id === targetMid);
        if (refMember) matchedMembers = [refMember];
      }
    }
    if (matchedMembers.length === 0) {
      matchedMembers = prev.members.filter((m) => {
        const mName = (m.nama || '').trim().toLowerCase();
        if (!mName) return false;
        if (cleanPenerima && cleanPenerima === mName) return true;
        if (cleanKet && cleanKet.includes(mName)) return true;
        return false;
      });
    }

    const matchedMemberIds = new Set(matchedMembers.map((m) => m.id));
    const newlyDeletedTxIds: string[] = [];
    const updatedTransactions = [...(prev.memberTransactions || [])];
    let targetTxIdx = -1;

    if (delRef) {
      targetTxIdx = updatedTransactions.findIndex(
        (tx) =>
          tx.referensiId === delRef &&
          (matchedMemberIds.size === 0 || matchedMemberIds.has(tx.memberId))
      );
    }

    if (targetTxIdx === -1 && delTsMatch) {
      const delTsNum = Number(delTsMatch[1]);
      targetTxIdx = updatedTransactions.findIndex((tx) => {
        if (matchedMemberIds.size > 0 && !matchedMemberIds.has(tx.memberId)) return false;
        const tm = String(tx.id || '').match(/(\d{10,})/);
        return Boolean(tm && Math.abs(Number(tm[1]) - delTsNum) <= 5 && tx.tipe === deletedEntry.tipe);
      });
    }

    if (targetTxIdx === -1 && matchedMemberIds.size > 0) {
      const isPokokKat = katLower.includes('pokok') || katLower.includes('wajib') || katLower.includes('qurban') || katLower.includes('zakat');
      targetTxIdx = updatedTransactions.findIndex((tx) => {
        if (!matchedMemberIds.has(tx.memberId)) return false;
        if (tx.tanggal !== deletedEntry.tanggal || tx.tipe !== deletedEntry.tipe) return false;
        if (isSedekah) return tx.kategori === 'sedekah' || String(tx.keterangan || '').toLowerCase().includes('sedekah');
        if (isPokokKat) return tx.kategori === 'pokok' || tx.kategori === 'qurban' || tx.kategori === 'zakat';
        return tx.kategori === 'umum';
      });
    }

    if (targetTxIdx !== -1) {
      const tx = updatedTransactions[targetTxIdx];
      if (tx.memberId) matchedMemberIds.add(tx.memberId);
      const delNominal = Number(deletedEntry.nominal) || 0;
      const txNominal = Number(tx.nominal) || 0;

      if (!hasSiblingKasRef || delNominal >= txNominal) {
        updatedTransactions.splice(targetTxIdx, 1);
        newlyDeletedTxIds.push(tx.id);
        if (tx.referensiId) refsToDelete.add(tx.referensiId);
      } else {
        const remainingNominal = Math.max(0, txNominal - delNominal);
        const baseSplit = tx.splitOverride || {
          pokok: Math.floor(txNominal * 0.5),
          qurban: Math.floor(txNominal * 0.25),
          zakat: txNominal - Math.floor(txNominal * 0.5) - Math.floor(txNominal * 0.25),
        };
        const nextSplit = { ...baseSplit };
        if (katLower.includes('pokok') || katLower.includes('wajib') || delIdStr.startsWith('kas-adj-p-') || delIdStr.startsWith('kas-ang-p-') || delIdStr.startsWith('kas-ang-pokok-')) {
          nextSplit.pokok = Math.max(0, (Number(nextSplit.pokok) || 0) - delNominal);
        } else if (katLower.includes('qurban') || delIdStr.startsWith('kas-adj-q-') || delIdStr.startsWith('kas-ang-q-') || delIdStr.startsWith('kas-ang-qurban-')) {
          nextSplit.qurban = Math.max(0, (Number(nextSplit.qurban) || 0) - delNominal);
        } else if (katLower.includes('zakat') || delIdStr.startsWith('kas-adj-z-') || delIdStr.startsWith('kas-ang-z-') || delIdStr.startsWith('kas-ang-zakat-')) {
          nextSplit.zakat = Math.max(0, (Number(nextSplit.zakat) || 0) - delNominal);
        }
        updatedTransactions[targetTxIdx] = {
          ...tx,
          nominal: remainingNominal,
          splitOverride: nextSplit,
          updatedAt: new Date().toISOString(),
        };
      }
    }

    let updatedSedekahList = prev.sedekahList || [];
    if (isSedekah) {
      let removedSdk = false;
      updatedSedekahList = updatedSedekahList.filter((sdk) => {
        if (removedSdk) return true;
        if (
          (delRef && sdk.id === delRef) ||
          sdk.id === deletedEntry.id ||
          ((sdk.donaturMemberId && matchedMemberIds.has(sdk.donaturMemberId)) && sdk.nominal === deletedEntry.nominal)
        ) {
          removedSdk = true;
          if (sdk.id) refsToDelete.add(sdk.id);
          return false;
        }
        return true;
      });
    }

    const nextDeletedSetoranIds =
      refsToDelete.size > 0
        ? Array.from(new Set([...(prev.deletedSetoranIds || []), ...Array.from(refsToDelete)]))
        : (prev.deletedSetoranIds || []);
    const nextSetoranList =
      refsToDelete.size > 0
        ? (prev.setoranList || []).filter((s) => !refsToDelete.has(s.id))
        : (prev.setoranList || []);

    const syncTimestamp = new Date().toISOString();
    const updatedMembers = prev.members.map((m) => {
      if (!matchedMemberIds.has(m.id)) return m;

      let p = 0;
      let u = 0;
      let z = 0;
      let q = 0;

      if (targetTxIdx !== -1) {
        const mTxs = updatedTransactions
          .map((t, idx) => ({ t, idx }))
          .filter(({ t }) => t.memberId === m.id)
          .sort((a, b) => compareMemberTransactionsChrono(a.t, b.t));
        mTxs.forEach(({ t, idx }) => {
          if (t.kategori === 'sedekah') {
            updatedTransactions[idx] = { ...t, saldoSetelah: p + u + z + q };
            return;
          }
          const nom = Number(t.nominal) || 0;
          const isKewajibanSplit =
            t.kategori === 'pokok' ||
            String(t.id).startsWith('tx-wajib-') ||
            String(t.keterangan || '').toUpperCase().includes('KEWAJIBAN') ||
            String(t.keterangan || '').includes('50% Pokok') ||
            String(t.keterangan || '').includes('50% Wajib');
          if (t.tipe === 'masuk') {
            if (isKewajibanSplit) {
              const pPart = t.splitOverride ? (Number(t.splitOverride.pokok) || 0) : Math.floor(nom * 0.5);
              const qPart = t.splitOverride ? (Number(t.splitOverride.qurban) || 0) : Math.floor(nom * 0.25);
              const zPart = t.splitOverride ? (Number(t.splitOverride.zakat) || 0) : (nom - pPart - qPart);
              p += pPart;
              q += qPart;
              z += zPart;
            } else if (t.kategori === 'qurban') q += nom;
            else if (t.kategori === 'zakat') z += nom;
            else u += nom;
          } else {
            if (isKewajibanSplit) {
              const pPart = t.splitOverride ? (Number(t.splitOverride.pokok) || 0) : Math.floor(nom * 0.5);
              const qPart = t.splitOverride ? (Number(t.splitOverride.qurban) || 0) : Math.floor(nom * 0.25);
              const zPart = t.splitOverride ? (Number(t.splitOverride.zakat) || 0) : (nom - pPart - qPart);
              p = Math.max(0, p - pPart);
              q = Math.max(0, q - qPart);
              z = Math.max(0, z - zPart);
            } else if (t.kategori === 'qurban') q = Math.max(0, q - nom);
            else if (t.kategori === 'zakat') z = Math.max(0, z - nom);
            else u = Math.max(0, u - nom);
          }
          updatedTransactions[idx] = { ...t, saldoSetelah: p + u + z + q };
        });
      } else {
        const perMemberNominal =
          matchedMembers.length > 1
            ? Math.floor(deletedEntry.nominal / matchedMembers.length)
            : deletedEntry.nominal;
        p = Number(m.saldoPokok) || 0;
        u = Number(m.saldoUmum) || 0;
        z = Number(m.saldoZakatFitrah) || 0;
        q = Number(m.saldoQurban) || 0;
        if (deletedEntry.tipe === 'masuk') {
          if (katLower.includes('pokok') || katLower.includes('wajib')) p = Math.max(0, p - perMemberNominal);
          else if (katLower.includes('qurban')) q = Math.max(0, q - perMemberNominal);
          else if (katLower.includes('zakat')) z = Math.max(0, z - perMemberNominal);
          else if (!isSedekah) u = Math.max(0, u - perMemberNominal);
        } else {
          if (katLower.includes('pokok') || katLower.includes('wajib')) p += perMemberNominal;
          else if (katLower.includes('qurban')) q += perMemberNominal;
          else if (katLower.includes('zakat')) z += perMemberNominal;
          else if (!isSedekah) u += perMemberNominal;
        }
      }

      return {
        ...m,
        saldoPokok: p,
        saldoUmum: u,
        saldoZakatFitrah: z,
        saldoQurban: q,
        totalSimpanan: p + u + z + q,
        jumlahHariPokok: Math.floor(p / (prev.profile?.pembagianPokokHarian || 1000)),
        updatedAt: syncTimestamp,
      };
    });

    return {
      ...prev,
      members: updatedMembers,
      memberTransactions: updatedTransactions,
      kasList: syncedKasList,
      sedekahList: updatedSedekahList,
      setoranList: nextSetoranList,
      deletedKasIds: nextDeletedKasIds,
      deletedSetoranIds: nextDeletedSetoranIds,
      deletedTransactionIds: Array.from(new Set([...(prev.deletedTransactionIds || []), ...newlyDeletedTxIds])),
    };
  };

  const deleteLinkedFirestoreDocs = async (kasId: string, refId?: string, txIds: string[] = [], setIds: string[] = []) => {
    try {
      const { db } = await import('../lib/firebase');
      const { doc, deleteDoc } = await import('firebase/firestore');
      const deletions: Promise<any>[] = [deleteDoc(doc(db, 'kas', kasId)).catch(() => {})];
      txIds.forEach((tid) => deletions.push(deleteDoc(doc(db, 'transactions', tid)).catch(() => {})));
      const allSetIds = Array.from(new Set([...(refId ? [refId] : []), ...setIds]));
      allSetIds.forEach((sid) => {
        deletions.push(deleteDoc(doc(db, 'setoran', sid)).catch(() => {}));
        deletions.push(deleteDoc(doc(db, 'sedekah', sid)).catch(() => {}));
      });
      await Promise.all(deletions);
    } catch {}
  };

  // Handle Delete Kas Entry (opens in-app confirmation modal so iframe/WebView never blocks confirm)
  const handleDeleteKas = (entry: KasEntry) => {
    if (!canDelete) {
      showKasToast('error', 'Akses Ditolak: Anda tidak memiliki izin untuk menghapus catatan Buku Kas.');
      return;
    }

    if (entry.status === 'pending_approval') {
      showKasToast('error', 'Transaksi ini sedang menunggu persetujuan. Tidak dapat diajukan hapus ulang.');
      return;
    }

    setDeleteKasConfirm({
      entry,
      mode: isDirectExec ? 'direct' : 'request',
    });
  };

  const executeConfirmedDeleteKas = async () => {
    if (!deleteKasConfirm || isDeletingKas) return;
    const { entry, mode } = deleteKasConfirm;
    const labelBuku =
      entry.bukuKas === 'anggota'
        ? 'Buku Kas Anggota'
        : entry.bukuKas === 'anggota_tetap'
        ? 'Buku Kas Anggota Tetap'
        : 'Buku Kas Koperasi';
    setIsDeletingKas(true);

    try {
      if (mode === 'request') {
        const targetApprover = getRequiredApproverLabel(currentAdmin.role);
        const roleLabel = isWriter ? 'Admin Write' : 'Admin Approval';
        let serverStateApplied = false;
        try {
          const res = await fetch('/api/kas/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: entry.id,
              adminName: currentAdmin.nama,
              adminRole: currentAdmin.role,
              isDirectDelete: false,
            }),
          });
          if (res.ok) {
            const data = await res.json().catch(() => ({}));
            if (data.state) {
              serverStateApplied = true;
              await applyAuthoritativeServerState(data.state);
            }
          }
        } catch {}

        if (!serverStateApplied) {
          const nowIso = new Date().toISOString();
          await updateState((prev) => ({
            ...prev,
            kasList: prev.kasList.map((k) =>
              k.id === entry.id
                ? {
                    ...k,
                    status: 'pending_approval',
                    pendingAction: 'delete',
                    requestedBy: currentAdmin.nama,
                    requestedByRole: currentAdmin.role,
                    updatedAt: nowIso,
                  }
                : k
            ),
            auditLogs: [
              createAuditLog(
                currentAdmin,
                'Pengajuan Hapus Buku Kas',
                `${roleLabel} ${currentAdmin.nama} mengajukan penghapusan transaksi [${entry.bukuKas}] ${entry.keterangan} senilai ${formatRupiah(entry.nominal)} (Menunggu Persetujuan ${targetApprover})`,
                entry.id
              ),
              ...prev.auditLogs,
            ],
          }));
        }

        setDeleteKasConfirm(null);
        showKasToast(
          'success',
          `Pengajuan hapus transaksi ${labelBuku} "${entry.keterangan}" berhasil dikirim ke ${targetApprover}.`
        );
        return;
      }

      // Super Admin direct delete
      const prevTxSet = new Set(state.deletedTransactionIds || []);
      const prevSetSet = new Set(state.deletedSetoranIds || []);
      let serverStateApplied = false;
      let newlyDeletedTxIds: string[] = [];
      let newlyDeletedSetIds: string[] = [];

      try {
        const res = await fetch('/api/kas/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: entry.id,
            adminName: currentAdmin.nama,
            adminRole: currentAdmin.role,
            isDirectDelete: true,
          }),
        });
        if (res.ok) {
          const data = await res.json().catch(() => ({}));
          if (data.state) {
            serverStateApplied = true;
            newlyDeletedTxIds = (data.state.deletedTransactionIds || []).filter((id: string) => !prevTxSet.has(id));
            newlyDeletedSetIds = (data.state.deletedSetoranIds || []).filter((id: string) => !prevSetSet.has(id));
            await applyAuthoritativeServerState(data.state);
          }
        }
      } catch {}

      if (!serverStateApplied) {
        let localSynced = null as AppState | null;
        await updateState((prev) => {
          const nextState = applyKasDeletionWithMemberSync(prev, entry);
          localSynced = nextState;
          const audit = createAuditLog(
            currentAdmin,
            'Hapus Transaksi Kas & Koreksi Saldo',
            `Super Admin ${currentAdmin.nama} menghapus transaksi [${entry.bukuKas}] ${entry.keterangan} senilai ${formatRupiah(entry.nominal)} beserta koreksi saldo otomatis`,
            entry.id
          );
          return {
            ...nextState,
            auditLogs: [audit, ...nextState.auditLogs],
          };
        });
        if (localSynced) {
          newlyDeletedTxIds = ((localSynced as AppState).deletedTransactionIds || []).filter((id) => !prevTxSet.has(id));
          newlyDeletedSetIds = ((localSynced as AppState).deletedSetoranIds || []).filter((id) => !prevSetSet.has(id));
        }
      }

      await deleteLinkedFirestoreDocs(
        entry.id,
        newlyDeletedSetIds.length > 0 ? entry.referensiId : undefined,
        newlyDeletedTxIds,
        newlyDeletedSetIds
      );

      setDeleteKasConfirm(null);
      showKasToast(
        'success',
        `Transaksi "${entry.keterangan}" berhasil dihapus dan saldo Buku Kas${entry.bukuKas === 'anggota' ? ', mutasi rekening, serta saldo daftar anggota' : ''} telah disinkronkan.`
      );
    } finally {
      setIsDeletingKas(false);
    }
  };

  // Handle Approval for pending kas changes (Input, Edit, Hapus)
  const handleApproveKasAction = async (entry: KasEntry, isApproved: boolean) => {
    const reqRole = entry.requestedByRole || 'admin_write';
    if (!canApproveByRole(reqRole, currentAdmin.role)) {
      showKasToast(
        'error',
        `Akses Ditolak: Pengajuan oleh ${isApprovalRole(reqRole) ? 'Admin Approval' : 'Admin'} wajib disetujui oleh ${getRequiredApproverLabel(reqRole)}.`
      );
      return;
    }

    const prevTxSet = new Set(state.deletedTransactionIds || []);
    const prevSetSet = new Set(state.deletedSetoranIds || []);
    let serverStateApplied = false;
    let newlyDeletedTxIds: string[] = [];
    let newlyDeletedSetIds: string[] = [];

    try {
      const res = await fetch('/api/kas/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: entry.id,
          isApproved,
          adminName: currentAdmin.nama,
          adminRole: currentAdmin.role,
        }),
      });
      if (res.status === 403) {
        const errData = await res.json().catch(() => ({}));
        showKasToast(
          'error',
          errData.error || 'Akses Ditolak: Anda tidak memiliki wewenang menyetujui pengajuan pada tingkat admin ini.'
        );
        return;
      }
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data.state) {
          serverStateApplied = true;
          newlyDeletedTxIds = (data.state.deletedTransactionIds || []).filter((id: string) => !prevTxSet.has(id));
          newlyDeletedSetIds = (data.state.deletedSetoranIds || []).filter((id: string) => !prevSetSet.has(id));
          await applyAuthoritativeServerState(data.state);
        }
      }
    } catch {}

    if (!serverStateApplied) {
      let localSynced = null as AppState | null;
      await updateState((prev) => {
        if (isApproved && entry.pendingAction === 'delete') {
          const nextState = applyKasDeletionWithMemberSync(prev, entry);
          localSynced = nextState;
          const audit = createAuditLog(
            currentAdmin,
            'Pengesahan Hapus Transaksi Kas',
            `${currentAdmin.nama} (${isSuperAdmin ? 'Super Admin' : 'Admin Approval'}) menyetujui penghapusan transaksi [${entry.bukuKas}] ${entry.keterangan} senilai ${formatRupiah(entry.nominal)} beserta sinkronisasi saldo`,
            entry.id
          );
          return {
            ...nextState,
            auditLogs: [audit, ...nextState.auditLogs],
          };
        }

        let updatedList = [...prev.kasList];
        let nextMembers = [...prev.members];
        let nextTxs = [...(prev.memberTransactions || [])];
        let nextSedekahList = [...(prev.sedekahList || [])];

        if (isApproved) {
          const isGroupAnggotaCreate =
            entry.pendingAction === 'create' &&
            entry.referensiId &&
            String(entry.referensiId).startsWith('KAS-ANG-');

          const targetEntries = isGroupAnggotaCreate
            ? updatedList.filter((k) => k.referensiId === entry.referensiId && k.status === 'pending_approval')
            : [entry];

          const approvedIds = new Set(targetEntries.map((t) => t.id));
          updatedList = updatedList.map((k) =>
            approvedIds.has(k.id)
              ? { ...k, status: 'approved', approvedBy: currentAdmin.nama, pendingAction: undefined, pendingAnggotaMeta: undefined }
              : k
          );

          // Jika pengajuan input baru untuk Buku Kas Anggota memiliki metadata anggota, terapkan ke saldo & mutasi anggota
          const meta = entry.pendingAnggotaMeta;
          if (entry.pendingAction === 'create' && meta?.memberId) {
            const targetMember = nextMembers.find((m) => m.id === meta.memberId);
            if (targetMember) {
              const nowIso = new Date().toISOString();
              const jamNow = entry.jam || new Date().toTimeString().slice(0, 5);
              if (meta.subKategori === 'pokok') {
                const pNom = Number(meta.nominalPokok) || 0;
                const qNom = Number(meta.nominalQurban) || 0;
                const zNom = Number(meta.nominalZakat) || 0;
                const totalNom = pNom + qNom + zNom || entry.nominal;
                const jlhHari = meta.jumlahHari || Math.max(1, Math.round(totalNom / 2000));
                const sign = entry.tipe === 'masuk' ? 1 : -1;
                const upP = Math.max(0, (Number(targetMember.saldoPokok) || 0) + sign * pNom);
                const upQ = Math.max(0, (Number(targetMember.saldoQurban) || 0) + sign * qNom);
                const upZ = Math.max(0, (Number(targetMember.saldoZakatFitrah) || 0) + sign * zNom);
                const upU = Number(targetMember.saldoUmum) || 0;
                nextMembers = nextMembers.map((m) =>
                  m.id === targetMember.id
                    ? {
                        ...m,
                        saldoPokok: upP,
                        saldoQurban: upQ,
                        saldoZakatFitrah: upZ,
                        totalSimpanan: upP + upU + upQ + upZ,
                        jumlahHariPokok: Math.floor(upP / (prev.profile?.pembagianPokokHarian || 1000)),
                      }
                    : m
                );
                if (!nextTxs.some((t) => t.referensiId === entry.referensiId)) {
                  nextTxs = [
                    {
                      id: `tx-wajib-${Date.now()}`,
                      memberId: targetMember.id,
                      tanggal: entry.tanggal,
                      jam: jamNow,
                      keterangan: `${entry.tipe === 'masuk' ? 'SETORAN' : 'PENARIKAN'} SIMPANAN WAJIB (${jlhHari} HARI • 50% WAJIB, 25% QURBAN, 25% ZAKAT)`,
                      cbg: `KCP ${(targetMember.wilayah || 'CENGKARENG').toUpperCase()}`,
                      tipe: entry.tipe,
                      nominal: totalNom,
                      saldoSetelah: upP + upU,
                      kategori: 'pokok',
                      referensiId: entry.referensiId,
                      jumlahHari: jlhHari,
                    },
                    ...nextTxs,
                  ];
                }
              } else if (meta.subKategori === 'umum') {
                const sign = entry.tipe === 'masuk' ? 1 : -1;
                const upU = Math.max(0, (Number(targetMember.saldoUmum) || 0) + sign * entry.nominal);
                const upP = Number(targetMember.saldoPokok) || 0;
                const upQ = Number(targetMember.saldoQurban) || 0;
                const upZ = Number(targetMember.saldoZakatFitrah) || 0;
                nextMembers = nextMembers.map((m) =>
                  m.id === targetMember.id
                    ? { ...m, saldoUmum: upU, totalSimpanan: upP + upU + upQ + upZ }
                    : m
                );
                if (!nextTxs.some((t) => t.referensiId === entry.referensiId)) {
                  nextTxs = [
                    {
                      id: `tx-umum-${Date.now()}`,
                      memberId: targetMember.id,
                      tanggal: entry.tanggal,
                      jam: jamNow,
                      keterangan: `${entry.tipe === 'masuk' ? 'SETORAN' : 'PENARIKAN'} TUNAI TABUNGAN BEBAS`,
                      cbg: `KCP ${(targetMember.wilayah || 'CENGKARENG').toUpperCase()}`,
                      tipe: entry.tipe,
                      nominal: entry.nominal,
                      saldoSetelah: upP + upU,
                      kategori: 'umum',
                      referensiId: entry.referensiId,
                    },
                    ...nextTxs,
                  ];
                }
              } else if (meta.kategori === 'sedekah') {
                if (!nextTxs.some((t) => t.referensiId === entry.referensiId)) {
                  nextTxs = [
                    {
                      id: `tx-sdk-${Date.now()}`,
                      memberId: targetMember.id,
                      tanggal: entry.tanggal,
                      jam: jamNow,
                      keterangan: entry.keterangan,
                      cbg: `KCP ${(targetMember.wilayah || 'CENGKARENG').toUpperCase()}`,
                      tipe: entry.tipe,
                      nominal: entry.nominal,
                      saldoSetelah: (Number(targetMember.saldoPokok) || 0) + (Number(targetMember.saldoUmum) || 0),
                      kategori: 'sedekah',
                      referensiId: entry.referensiId,
                    },
                    ...nextTxs,
                  ];
                }
                if (entry.referensiId && !nextSedekahList.some((s) => s.id === entry.referensiId)) {
                  nextSedekahList = [
                    {
                      id: entry.referensiId,
                      tanggal: entry.tanggal,
                      jam: jamNow,
                      nominal: entry.nominal,
                      tipe: entry.tipe === 'masuk' ? 'penerimaan' : 'penyaluran',
                      jenis: 'sedekah_umum',
                      donaturMemberId: targetMember.id,
                      donaturNama: targetMember.nama,
                      keterangan: entry.keterangan || 'Sedekah Anggota via Buku Kas',
                      status: 'approved',
                      inputBy: entry.inputBy,
                      requestedByRole: entry.requestedByRole,
                      verifiedAt: nowIso,
                      verifiedBy: currentAdmin.nama,
                      createdAt: nowIso,
                    },
                    ...nextSedekahList,
                  ];
                }
              }
            }
          }
        } else {
          if (entry.pendingAction === 'delete') {
            updatedList = updatedList.map((k) =>
              k.id === entry.id
                ? {
                    ...k,
                    status: 'approved',
                    pendingAction: undefined,
                    requestedBy: undefined,
                    requestedByRole: undefined,
                    updatedAt: new Date().toISOString(),
                  }
                : k
            );
          } else if (entry.pendingAction === 'update' && entry.originalData) {
            updatedList = updatedList.map((k) =>
              k.id === entry.id
                ? {
                    ...k,
                    ...entry.originalData,
                    status: 'approved',
                    pendingAction: undefined,
                    originalData: undefined,
                    requestedBy: undefined,
                    requestedByRole: undefined,
                    updatedAt: new Date().toISOString(),
                  }
                : k
            );
          } else {
            const isGroupAnggotaCreate =
              entry.referensiId && String(entry.referensiId).startsWith('KAS-ANG-');
            updatedList = updatedList.map((k) =>
              k.id === entry.id || (isGroupAnggotaCreate && k.referensiId === entry.referensiId)
                ? { ...k, status: 'rejected', approvedBy: currentAdmin.nama, pendingAction: undefined, updatedAt: new Date().toISOString() }
                : k
            );
          }
        }

        const audit = createAuditLog(
          currentAdmin,
          isApproved ? 'Pengesahan Transaksi Kas' : 'Penolakan Transaksi Kas',
          `${currentAdmin.nama} (${isSuperAdmin ? 'Super Admin' : 'Admin Approval'}) ${isApproved ? 'menyetujui' : 'menolak'} ${
            entry.pendingAction === 'delete' ? 'penghapusan' : entry.pendingAction === 'update' ? 'perubahan' : 'input'
          } transaksi kas ${entry.keterangan}`,
          entry.id
        );

        return {
          ...prev,
          members: nextMembers,
          memberTransactions: nextTxs,
          sedekahList: nextSedekahList,
          kasList: updatedList,
          auditLogs: [audit, ...prev.auditLogs],
        };
      });
      if (isApproved && entry.pendingAction === 'delete') {
        newlyDeletedTxIds = (localSynced?.deletedTransactionIds || []).filter((id: string) => !prevTxSet.has(id));
        newlyDeletedSetIds = (localSynced?.deletedSetoranIds || []).filter((id: string) => !prevSetSet.has(id));
      }
    }

    if (isApproved && entry.pendingAction === 'delete') {
      await deleteLinkedFirestoreDocs(
        entry.id,
        newlyDeletedSetIds.length > 0 ? entry.referensiId : undefined,
        newlyDeletedTxIds,
        newlyDeletedSetIds
      );
    }

    showKasToast(
      'success',
      isApproved
        ? `${entry.pendingAction === 'delete' ? 'Penghapusan transaksi' : 'Perubahan / input transaksi'} berhasil disetujui & disinkronkan!`
        : 'Permohonan transaksi kas telah ditolak.'
    );
  };

  // Add Category Handler
  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;

    await updateState((prev) => ({
      ...prev,
      categoriesKasKoperasi: {
        ...prev.categoriesKasKoperasi,
        [newCatTipe]: [...prev.categoriesKasKoperasi[newCatTipe], newCatName.trim()],
      },
    }));

    setNewCatName('');
  };

  // Delete Category Handler per User Req (uses in-app confirmation modal)
  const handleDeleteCategory = (tipe: 'pemasukan' | 'pengeluaran', catName: string) => {
    setDeleteCatConfirm({ tipe, catName });
  };

  const executeDeleteCategory = async () => {
    if (!deleteCatConfirm) return;
    const { tipe, catName } = deleteCatConfirm;
    await updateState((prev) => ({
      ...prev,
      categoriesKasKoperasi: {
        ...prev.categoriesKasKoperasi,
        [tipe]: prev.categoriesKasKoperasi[tipe].filter((c) => c !== catName),
      },
    }));
    setDeleteCatConfirm(null);
    showKasToast('success', `Kategori "${catName}" berhasil dihapus.`);
  };

  // Export Kas Report to Excel / PDF dengan Jurnal Halaman Depan & Perincian Kategori (Req 1)
  const handleExportKas = (format: 'pdf' | 'excel') => {
    const periodeLabel =
      filterStartDate && filterEndDate
        ? `${filterStartDate} s/d ${filterEndDate}`
        : filterStartDate
        ? `Sejak ${filterStartDate}`
        : filterEndDate
        ? `Sampai ${filterEndDate}`
        : 'Semua Periode';

    // Ambil transaksi yang sesuai dengan tab dan filter aktif
    const exportEntries =
      activeKasTab === 'neraca'
        ? state.kasList.filter((k) => k.status === 'approved')
        : currentList.filter((k) => k.status === 'approved');

    const payload = {
      bukuKasType: activeKasTab,
      kasEntries: exportEntries,
      periodeLabel,
      allMembers: state.members,
      categoriesKoperasi: state.categoriesKasKoperasi,
      saldoKasAnggota,
      saldoKasAnggotaTetap,
      saldoWajibAnggotaTetap,
      saldoTabunganPokokTetap,
      jumlahAnggotaTetap,
      saldoKasKoperasi,
      saldoSedekahKoperasi,
      saldoKasBerjalan,
    };

    if (format === 'excel') {
      exportBukuKasExcel(payload);
    } else {
      exportBukuKasPdf(payload);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Tabs */}
      <div className="hws-glass-card rounded-3xl p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#082d23]/10">
          <div>
            <h3 className="text-base sm:text-lg font-extrabold text-[#07261e] flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-amber-600" />
              Buku Kas & Laporan Neraca Keuangan
            </h3>
            <p className="text-xs text-slate-600">
              Sistem pencatatan ganda Kas Anggota, Kas Koperasi, dan Neraca Laba Rugi
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canInput && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setFormBukuKas(activeKasTab === 'anggota' ? 'anggota' : 'koperasi');
                    setIsInputModalOpen(true);
                  }}
                  className="py-2 px-3.5 hws-navy-pattern-header hover:brightness-110 text-white text-xs font-black rounded-xl shadow-md flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  <PlusCircle className="w-4 h-4 text-amber-300" />
                  + Input Transaksi Kas
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveKasTab('koperasi');
                    setIsAddCatModalOpen(true);
                  }}
                  className="py-2 px-3 bg-white/90 hover:bg-white text-xs text-sky-700 border border-sky-200 rounded-xl font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-sm"
                  title="Tambah atau hapus kategori kas koperasi"
                >
                  <Edit className="w-4 h-4 text-sky-600" />
                  Kelola Kategori
                </button>
                <button
                  type="button"
                  onClick={() => setIsTransferModalOpen(true)}
                  className="py-2 px-3 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black rounded-xl shadow-md flex items-center gap-1.5 transition-all cursor-pointer"
                  title="Transfer dana antar Buku Kas Anggota dan Kas Koperasi"
                >
                  <ArrowLeftRight className="w-4 h-4" />
                  Transfer Antar Kas
                </button>
              </>
            )}

            <button
              onClick={() => handleExportKas('pdf')}
              className="py-2 px-3 bg-white/90 hover:bg-white text-xs text-amber-700 border border-amber-200 rounded-xl font-bold flex items-center gap-1.5 shadow-sm cursor-pointer transition-all"
            >
              <Printer className="w-4 h-4 text-amber-600" />
              Cetak PDF
            </button>
            <button
              onClick={() => handleExportKas('excel')}
              className="py-2 px-3 bg-white/90 hover:bg-white text-xs text-emerald-700 border border-emerald-200 rounded-xl font-bold flex items-center gap-1.5 shadow-sm cursor-pointer transition-all"
            >
              <FileDown className="w-4 h-4 text-emerald-600" />
              Unduh Excel
            </button>
          </div>
        </div>

        {/* Tampilan Saldo Buku Kas Disusun ke Bawah (Req 4) */}
        <div className="flex flex-col gap-3 mt-4">
          {/* Card 1: Buku Kas Anggota */}
          <button
            type="button"
            onClick={() => setActiveKasTab('anggota')}
            className={`w-full p-4 rounded-2xl text-left border transition-all relative overflow-hidden cursor-pointer ${
              activeKasTab === 'anggota'
                ? 'hws-navy-pattern-header text-white border-[#072a21] ring-2 ring-amber-400/50 shadow-lg'
                : 'hws-glass-subcard text-[#07261e] hover:bg-white/90'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className={`p-2 rounded-xl ${activeKasTab === 'anggota' ? 'bg-amber-400 text-[#07261e] font-black' : 'bg-amber-50 text-amber-700 border border-amber-200'}`}>
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <div className={`text-xs font-bold ${activeKasTab === 'anggota' ? 'text-white/80' : 'text-slate-600'}`}>Buku Kas 1: Rekapitulasi Kas Anggota</div>
                  <div className={`text-sm font-extrabold ${activeKasTab === 'anggota' ? 'text-white' : 'text-[#07261e]'}`}>1. Saldo Buku Kas Anggota</div>
                </div>
              </div>
              {activeKasTab === 'anggota' && (
                <span className="text-[10px] font-black uppercase tracking-wider bg-amber-400 text-[#07261e] px-2.5 py-1 rounded-full">
                  Aktif Ditampilkan
                </span>
              )}
            </div>

            <div className={`mt-3 pt-3 border-t flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 ${activeKasTab === 'anggota' ? 'border-white/15' : 'border-[#082d23]/10'}`}>
              <div className={`text-2xl sm:text-3xl font-black font-mono tracking-tight break-all ${activeKasTab === 'anggota' ? 'text-amber-300' : 'text-amber-700'}`}>
                {formatRupiah(saldoKasAnggota)}
              </div>
              <div className={`text-[10px] sm:text-[11px] font-medium break-words leading-tight ${activeKasTab === 'anggota' ? 'text-white/75' : 'text-slate-500'}`} title="Simpanan Wajib Anggota Reguler + Tabungan Umum + Zakat Fitrah + Qurban">
                Wajib Reguler + Tabungan Umum + Zakat Fitrah + Qurban
              </div>
            </div>
          </button>

          {/* Card 2 (BARU): Buku Kas Anggota Tetap */}
          <div
            onClick={() => setActiveKasTab('anggota_tetap')}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setActiveKasTab('anggota_tetap'); }}
            className={`w-full p-4 rounded-2xl text-left border transition-all relative overflow-hidden cursor-pointer ${
              activeKasTab === 'anggota_tetap'
                ? 'bg-emerald-900 text-white border-emerald-950 ring-2 ring-emerald-300/60 shadow-lg'
                : 'hws-glass-subcard text-[#07261e] hover:bg-white/90 border-emerald-200'
            }`}
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <div className={`p-2 rounded-xl ${activeKasTab === 'anggota_tetap' ? 'bg-amber-300 text-[#07261e] font-black' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'}`}>
                  <Award className="w-5 h-5" />
                </div>
                <div>
                  <div className={`text-xs font-bold ${activeKasTab === 'anggota_tetap' ? 'text-emerald-100' : 'text-emerald-700'}`}>
                    Buku Kas 2: Khusus Anggota Tetap ({jumlahAnggotaTetap} Anggota)
                  </div>
                  <div className={`text-sm font-extrabold ${activeKasTab === 'anggota_tetap' ? 'text-white' : 'text-[#07261e]'}`}>
                    2. Saldo Buku Kas Anggota Tetap
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {canInput && missingBackfillTetapCount > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleBackfillAnggotaTetapKas();
                    }}
                    className="px-2.5 py-1 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#07261e] text-[10px] font-black inline-flex items-center gap-1 shadow cursor-pointer"
                    title="Buat jurnal otomatis perpindahan simpanan wajib & setoran pokok bagi Anggota Tetap yang belum tercatat"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Sinkronkan ({missingBackfillTetapCount})
                  </button>
                )}
                {activeKasTab === 'anggota_tetap' && (
                  <span className="text-[10px] font-black uppercase tracking-wider bg-amber-300 text-[#07261e] px-2.5 py-1 rounded-full">
                    Aktif Ditampilkan
                  </span>
                )}
              </div>
            </div>

            <div className={`mt-3 pt-3 border-t space-y-2 ${activeKasTab === 'anggota_tetap' ? 'border-white/15' : 'border-[#082d23]/10'}`}>
              <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
                <div className={`text-2xl sm:text-3xl font-black font-mono tracking-tight break-all ${activeKasTab === 'anggota_tetap' ? 'text-amber-300' : 'text-emerald-700'}`}>
                  {formatRupiah(saldoKasAnggotaTetap)}
                </div>
                <div className={`text-[10px] sm:text-[11px] font-medium ${activeKasTab === 'anggota_tetap' ? 'text-emerald-100' : 'text-slate-500'}`}>
                  Otomatis mencatat setoran pokok, kewajiban & pindahan upgrade
                </div>
              </div>
              <div className={`pt-2 border-t grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs ${activeKasTab === 'anggota_tetap' ? 'border-white/15' : 'border-[#082d23]/10'}`}>
                <div className={`p-2 rounded-xl flex justify-between items-center gap-1.5 border ${activeKasTab === 'anggota_tetap' ? 'bg-white/10 border-white/15' : 'bg-emerald-50/70 border-emerald-200'}`}>
                  <span className={activeKasTab === 'anggota_tetap' ? 'text-emerald-100' : 'text-slate-700'}>Simpanan Wajib (Upgrade):</span>
                  <span className={`font-bold font-mono whitespace-nowrap ${activeKasTab === 'anggota_tetap' ? 'text-white' : 'text-emerald-800'}`}>{formatRupiah(saldoWajibAnggotaTetap)}</span>
                </div>
                <div className={`p-2 rounded-xl flex justify-between items-center gap-1.5 border ${activeKasTab === 'anggota_tetap' ? 'bg-white/10 border-white/15' : 'bg-amber-50/70 border-amber-200'}`}>
                  <span className={activeKasTab === 'anggota_tetap' ? 'text-emerald-100' : 'text-slate-700'}>Tabungan Pokok (Rp 100rb):</span>
                  <span className={`font-bold font-mono whitespace-nowrap ${activeKasTab === 'anggota_tetap' ? 'text-amber-300' : 'text-amber-800'}`}>{formatRupiah(saldoTabunganPokokTetap)}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Card 2: Buku Kas Koperasi (Req 6: Tampilan atas total saldo, tampilan di bawahnya = total bersedekah dan saldo kas berjalan) */}
          <button
            type="button"
            onClick={() => setActiveKasTab('koperasi')}
            className={`w-full p-4 rounded-2xl text-left border transition-all relative overflow-hidden cursor-pointer ${
              activeKasTab === 'koperasi'
                ? 'hws-navy-pattern-header text-white border-[#072a21] ring-2 ring-sky-400/50 shadow-lg'
                : 'hws-glass-subcard text-[#07261e] hover:bg-white/90'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className={`p-2 rounded-xl ${activeKasTab === 'koperasi' ? 'bg-sky-400 text-[#07261e] font-black' : 'bg-sky-50 text-sky-700 border border-sky-200'}`}>
                  <Building className="w-5 h-5" />
                </div>
                <div>
                  <div className={`text-xs font-bold ${activeKasTab === 'koperasi' ? 'text-white/80' : 'text-slate-600'}`}>Buku Kas 3: Operasional & Lembaga</div>
                  <div className={`text-sm font-extrabold ${activeKasTab === 'koperasi' ? 'text-white' : 'text-[#07261e]'}`}>3. Saldo Buku Kas Koperasi</div>
                </div>
              </div>
              {activeKasTab === 'koperasi' && (
                <span className="text-[10px] font-black uppercase tracking-wider bg-sky-400 text-[#07261e] px-2.5 py-1 rounded-full">
                  Aktif Ditampilkan
                </span>
              )}
            </div>

            <div className={`mt-3 pt-3 border-t space-y-2 ${activeKasTab === 'koperasi' ? 'border-white/15' : 'border-[#082d23]/10'}`}>
              <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
                <div>
                  <span className={`text-[10px] uppercase font-bold block ${activeKasTab === 'koperasi' ? 'text-white/75' : 'text-slate-500'}`}>Total Saldo Kas Koperasi:</span>
                  <div className={`text-2xl sm:text-3xl font-black font-mono tracking-tight break-all ${activeKasTab === 'koperasi' ? 'text-sky-300' : 'text-sky-700'}`}>
                    {formatRupiah(saldoKasKoperasi)}
                  </div>
                </div>
              </div>
              <div className={`pt-2 border-t grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs ${activeKasTab === 'koperasi' ? 'border-white/15' : 'border-[#082d23]/10'}`}>
                <div className={`p-2 rounded-xl flex justify-between items-center gap-1.5 min-w-0 border ${activeKasTab === 'koperasi' ? 'bg-white/10 border-white/15' : 'bg-emerald-950/5 border-[#082d23]/10'}`}>
                  <span className={`truncate ${activeKasTab === 'koperasi' ? 'text-white/90' : 'text-slate-700'}`}>Total Bersedekah:</span>
                  <span className={`font-bold font-mono shrink-0 whitespace-nowrap ${activeKasTab === 'koperasi' ? 'text-rose-300' : 'text-rose-700'}`}>{formatRupiah(saldoSedekahKoperasi)}</span>
                </div>
                <div className={`p-2 rounded-xl flex justify-between items-center gap-1.5 min-w-0 border ${activeKasTab === 'koperasi' ? 'bg-white/10 border-white/15' : 'bg-emerald-950/5 border-[#082d23]/10'}`}>
                  <div className="min-w-0 break-words">
                    <div className={`text-xs ${activeKasTab === 'koperasi' ? 'text-white/90' : 'text-slate-700'}`}>Saldo Kas Berjalan:</div>
                    <div className={`text-[9px] leading-tight ${activeKasTab === 'koperasi' ? 'text-white/70' : 'text-slate-500'}`}>Total Saldo - Bersedekah</div>
                  </div>
                  <span className={`font-bold font-mono shrink-0 whitespace-nowrap ${activeKasTab === 'koperasi' ? 'text-emerald-300' : 'text-emerald-700'}`}>
                    {formatRupiah(Math.max(0, saldoKasKoperasi - saldoSedekahKoperasi))}
                  </span>
                </div>
              </div>
            </div>
          </button>

          {/* Card 3: Neraca & Konsolidasi Keuangan */}
          <button
            type="button"
            onClick={() => setActiveKasTab('neraca')}
            className={`w-full p-4 rounded-2xl text-left border transition-all relative overflow-hidden cursor-pointer ${
              activeKasTab === 'neraca'
                ? 'hws-navy-pattern-header text-white border-[#072a21] ring-2 ring-emerald-400/50 shadow-lg'
                : 'hws-glass-subcard text-[#07261e] hover:bg-white/90'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className={`p-2 rounded-xl ${activeKasTab === 'neraca' ? 'bg-emerald-400 text-[#07261e] font-black' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'}`}>
                  <Scale className="w-5 h-5" />
                </div>
                <div>
                  <div className={`text-xs font-bold ${activeKasTab === 'neraca' ? 'text-white/80' : 'text-slate-600'}`}>Buku Kas 4: Neraca & Konsolidasi Kas</div>
                  <div className={`text-sm font-extrabold ${activeKasTab === 'neraca' ? 'text-white' : 'text-[#07261e]'}`}>4. Saldo Kas Berjalan</div>
                </div>
              </div>
              {activeKasTab === 'neraca' && (
                <span className="text-[10px] font-black uppercase tracking-wider bg-emerald-400 text-[#07261e] px-2.5 py-1 rounded-full">
                  Aktif Ditampilkan
                </span>
              )}
            </div>

            <div className={`mt-3 pt-3 border-t flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 ${activeKasTab === 'neraca' ? 'border-white/15' : 'border-[#082d23]/10'}`}>
              <div className={`text-2xl sm:text-3xl font-black font-mono tracking-tight break-all ${activeKasTab === 'neraca' ? 'text-emerald-300' : 'text-emerald-700'}`}>
                {formatRupiah(saldoKasBerjalan)}
              </div>
              <div className={`text-[10px] sm:text-[11px] font-medium break-words leading-tight ${activeKasTab === 'neraca' ? 'text-white/75' : 'text-slate-500'}`} title={`Kas Anggota (${formatRupiah(totalSaldoAnggota)}) + Kas Anggota Tetap (${formatRupiah(saldoKasAnggotaTetap)}) + Kas Koperasi (${formatRupiah(saldoKasKoperasi)}) = ${formatRupiah(saldoKasBerjalan)}`}>
                Kas Anggota + Kas Anggota Tetap + Kas Koperasi
              </div>
            </div>
          </button>
        </div>

        {/* Filter Controls (Hidden for Admin Laporan category per req 46) */}
        {activeKasTab !== 'neraca' && (
          <div className="space-y-3 mt-4 pt-4 border-t border-[#082d23]/10">
            {/* Quick Period Buttons per User Req: Tahunan, Bulanan, Harian, dan Harian Rentang */}
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-slate-600 font-bold mr-1">Filter Periode:</span>
              <button
                type="button"
                onClick={() => {
                  const today = new Date().toISOString().split('T')[0];
                  setFilterStartDate(today);
                  setFilterEndDate(today);
                }}
                className="px-2.5 py-1 bg-white/90 hover:bg-white text-amber-700 rounded-lg font-bold border border-amber-200 shadow-sm cursor-pointer transition-all"
              >
                Hari Ini
              </button>
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  const y = now.getFullYear();
                  const m = String(now.getMonth() + 1).padStart(2, '0');
                  setFilterStartDate(`${y}-${m}-01`);
                  setFilterEndDate(now.toISOString().split('T')[0]);
                }}
                className="px-2.5 py-1 bg-white/90 hover:bg-white text-amber-700 rounded-lg font-bold border border-amber-200 shadow-sm cursor-pointer transition-all"
              >
                Bulan Ini
              </button>
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  const y = now.getFullYear();
                  setFilterStartDate(`${y}-01-01`);
                  setFilterEndDate(now.toISOString().split('T')[0]);
                }}
                className="px-2.5 py-1 bg-white/90 hover:bg-white text-amber-700 rounded-lg font-bold border border-amber-200 shadow-sm cursor-pointer transition-all"
              >
                Tahun Ini
              </button>
              <button
                type="button"
                onClick={() => {
                  setFilterStartDate('');
                  setFilterEndDate('');
                }}
                className="px-2.5 py-1 bg-white/90 hover:bg-white text-slate-700 rounded-lg font-bold border border-[#082d23]/15 shadow-sm cursor-pointer transition-all"
              >
                Semua Periode
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#07261e] mb-1">Dari Tanggal</label>
                <input
                  type="date"
                  value={filterStartDate}
                  onChange={(e) => setFilterStartDate(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e] focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#07261e] mb-1">Sampai Tanggal</label>
                <input
                  type="date"
                  value={filterEndDate}
                  onChange={(e) => setFilterEndDate(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e] focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#07261e] mb-1">Kategori Transaksi</label>
              {isLaporan ? (
                <div className="px-2.5 py-1.5 bg-emerald-950/5 border border-[#082d23]/15 rounded-xl text-xs text-slate-600">
                  Kategori Internal Terproteksi
                </div>
              ) : (
                <select
                  value={filterKategori}
                  onChange={(e) => setFilterKategori(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e] focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                >
                  <option value="semua">Semua Kategori</option>
                  {activeKasTab === 'koperasi' ? (
                    <>
                      {state.categoriesKasKoperasi.pemasukan.map((c) => (
                        <option key={c} value={c}>[+] {c}</option>
                      ))}
                      {state.categoriesKasKoperasi.pengeluaran.map((c) => (
                        <option key={c} value={c}>[-] {c}</option>
                      ))}
                    </>
                  ) : activeKasTab === 'anggota_tetap' ? (
                    <>
                      <option value="Simpanan Wajib (Upgrade)">Simpanan Wajib (Upgrade)</option>
                      <option value="Setoran Pokok Anggota Tetap">Setoran Pokok Anggota Tetap</option>
                      <option value="Setoran Kewajiban Anggota Tetap">Setoran Kewajiban Anggota Tetap</option>
                      <option value="Pinjaman Kas">Pinjaman Kas</option>
                      <option value="Pengembalian Kas">Pengembalian Kas</option>
                      <option value="Pengembalian Buku Kas">Pengembalian Buku Kas</option>
                    </>
                  ) : (
                    <>
                      <option value="Simpanan Wajib">Simpanan Wajib</option>
                      <option value="Tabungan Zakat">Tabungan Zakat</option>
                      <option value="Tabungan Qurban">Tabungan Qurban</option>
                      <option value="Tabungan Bebas">Tabungan Bebas</option>
                      <option value="Setoran Tabungan Umum">Setoran Tabungan Umum</option>
                      <option value="Penarikan Tabungan Umum">Penarikan Tabungan Umum</option>
                      <option value="Penyaluran Zakat Fitrah">Penyaluran Zakat Fitrah</option>
                      <option value="Penyaluran Tabungan Qurban">Penyaluran Tabungan Qurban</option>
                      <option value="Pindah Kas Anggota Tetap">Pindah Kas Anggota Tetap</option>
                    </>
                  )}
                </select>
              )}
            </div>
          </div>
        </div>
      )}
    </div>

      {/* ================= VIEW TABEL ATAU NERACA ================= */}
      {activeKasTab === 'neraca' ? (
        /* Neraca & Laba Rugi Report View */
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Laba Rugi Operasional */}
          <div className="hws-glass-card rounded-3xl p-5 sm:p-6">
            <h4 className="text-sm font-extrabold text-[#07261e] flex items-center gap-2 mb-4 pb-2 border-b border-[#082d23]/10">
              <TrendingUp className="w-4 h-4 text-emerald-700" />
              Laporan Laba / Rugi Koperasi
            </h4>

            <div className="space-y-4 text-xs">
              {/* TAMPILKAN SEMUA KATEGORI PENDAPATAN & PENERIMAAN (Req 1) */}
              <div>
                <div className="font-bold text-emerald-700 mb-1 flex items-center justify-between">
                  <span>PENDAPATAN & PENERIMAAN:</span>
                  <span className="font-mono text-emerald-800">
                    {formatRupiah(
                      Array.from(
                        new Set([
                          ...state.categoriesKasKoperasi.pemasukan,
                          ...state.kasList.filter((k) => k.tipe === 'masuk').map((k) => k.kategori),
                        ])
                      ).reduce((sum, cat) => {
                        return (
                          sum +
                          state.kasList
                            .filter((k) => k.status === 'approved' && k.tipe === 'masuk' && k.kategori === cat)
                            .reduce((s, k) => s + k.nominal, 0)
                        );
                      }, 0)
                    )}
                  </span>
                </div>
                <div className="space-y-1.5 pl-2 max-h-56 overflow-y-auto pr-1">
                  {Array.from(
                    new Set([
                      ...state.categoriesKasKoperasi.pemasukan,
                      ...state.kasList.filter((k) => k.tipe === 'masuk').map((k) => k.kategori),
                    ])
                  ).map((cat) => {
                    const catTotal = state.kasList
                      .filter((k) => k.status === 'approved' && k.tipe === 'masuk' && k.kategori === cat)
                      .reduce((s, k) => s + k.nominal, 0);
                    const txCount = state.kasList.filter(
                      (k) => k.status === 'approved' && k.tipe === 'masuk' && k.kategori === cat
                    ).length;
                    return (
                      <div key={cat} className="flex justify-between items-center text-slate-700 py-0.5 border-b border-slate-200/70">
                        <span className="flex items-center gap-1.5">
                          <span className="text-emerald-700 font-bold">•</span>
                          <span>{cat}</span>
                          {txCount > 0 && (
                            <span className="text-[10px] text-slate-500">({txCount}x)</span>
                          )}
                        </span>
                        <span className="font-mono font-bold text-emerald-700">{formatRupiah(catTotal)}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* TAMPILKAN SEMUA KATEGORI BEBAN & PENGELUARAN OVERHEAD (Req 1) */}
              <div>
                <div className="font-bold text-rose-700 mb-1 flex items-center justify-between">
                  <span>BEBAN & PENGELUARAN OVERHEAD:</span>
                  <span className="font-mono text-rose-800">
                    {formatRupiah(
                      Array.from(
                        new Set([
                          ...state.categoriesKasKoperasi.pengeluaran,
                          ...state.kasList.filter((k) => k.tipe === 'keluar').map((k) => k.kategori),
                        ])
                      ).reduce((sum, cat) => {
                        return (
                          sum +
                          state.kasList
                            .filter((k) => k.status === 'approved' && k.tipe === 'keluar' && k.kategori === cat)
                            .reduce((s, k) => s + k.nominal, 0)
                        );
                      }, 0)
                    )}
                  </span>
                </div>
                <div className="space-y-1.5 pl-2 max-h-56 overflow-y-auto pr-1">
                  {Array.from(
                    new Set([
                      ...state.categoriesKasKoperasi.pengeluaran,
                      ...state.kasList.filter((k) => k.tipe === 'keluar').map((k) => k.kategori),
                    ])
                  ).map((cat) => {
                    const catTotal = state.kasList
                      .filter((k) => k.status === 'approved' && k.tipe === 'keluar' && k.kategori === cat)
                      .reduce((s, k) => s + k.nominal, 0);
                    const txCount = state.kasList.filter(
                      (k) => k.status === 'approved' && k.tipe === 'keluar' && k.kategori === cat
                    ).length;
                    return (
                      <div key={cat} className="flex justify-between items-center text-slate-700 py-0.5 border-b border-slate-200/70">
                        <span className="flex items-center gap-1.5">
                          <span className="text-rose-700 font-bold">•</span>
                          <span>{cat}</span>
                          {txCount > 0 && (
                            <span className="text-[10px] text-slate-500">({txCount}x)</span>
                          )}
                        </span>
                        <span className="font-mono font-bold text-rose-700">{formatRupiah(catTotal)}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* SURPLUS / HASIL USAHA BERJALAN = TOTAL PEMASUKAN - TOTAL PENGELUARAN */}
              {(() => {
                const totMasuk = Array.from(
                  new Set([
                    ...state.categoriesKasKoperasi.pemasukan,
                    ...state.kasList.filter((k) => k.tipe === 'masuk').map((k) => k.kategori),
                  ])
                ).reduce((sum, cat) => {
                  return (
                    sum +
                    state.kasList
                      .filter((k) => k.status === 'approved' && k.tipe === 'masuk' && k.kategori === cat)
                      .reduce((s, k) => s + k.nominal, 0)
                  );
                }, 0);

                const totKeluar = Array.from(
                  new Set([
                    ...state.categoriesKasKoperasi.pengeluaran,
                    ...state.kasList.filter((k) => k.tipe === 'keluar').map((k) => k.kategori),
                  ])
                ).reduce((sum, cat) => {
                  return (
                    sum +
                    state.kasList
                      .filter((k) => k.status === 'approved' && k.tipe === 'keluar' && k.kategori === cat)
                      .reduce((s, k) => s + k.nominal, 0)
                  );
                }, 0);

                const hasilUsaha = totMasuk - totKeluar;

                return (
                  <div className="pt-3 border-t border-[#082d23]/15 flex justify-between font-bold text-sm">
                    <span className="text-[#07261e]">SURPLUS / HASIL USAHA BERJALAN:</span>
                    <span className={`font-mono font-black ${hasilUsaha >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {formatRupiah(hasilUsaha)}
                    </span>
                  </div>
                );
              })()}
            </div>
          </div>

          {/* Neraca Keuangan */}
          <div className="hws-glass-card rounded-3xl p-5 sm:p-6">
            <h4 className="text-sm font-extrabold text-[#07261e] flex items-center gap-2 mb-4 pb-2 border-b border-[#082d23]/10">
              <Scale className="w-4 h-4 text-amber-600" />
              Laporan Posisi Keuangan (Neraca)
            </h4>

            <div className="space-y-4 text-xs">
              <div>
                <div className="font-bold text-amber-700 mb-1">ASET LANCAR (KAS & BANK):</div>
                <div className="space-y-1.5 pl-2">
                  <div className="flex justify-between text-slate-700">
                    <span>Kas di Bank (Kas Anggota Reguler)</span>
                    <span className="font-mono font-semibold text-[#07261e]">{formatRupiah(saldoKasAnggota)}</span>
                  </div>
                  <div className="flex justify-between text-slate-700">
                    <span>Kas di Bank (Kas Anggota Tetap)</span>
                    <span className="font-mono font-semibold text-emerald-700">{formatRupiah(saldoKasAnggotaTetap)}</span>
                  </div>
                  <div className="flex justify-between text-slate-700">
                    <span>Kas di Bank (Kas Koperasi)</span>
                    <span className="font-mono font-semibold text-[#07261e]">{formatRupiah(saldoKasKoperasi)}</span>
                  </div>
                </div>
                <div className="pt-1 flex justify-between font-bold text-[#07261e]">
                  <span>Total Aset Lancar:</span>
                  <span className="font-mono text-amber-700">{formatRupiah(saldoKasAnggota + saldoKasAnggotaTetap + saldoKasKoperasi)}</span>
                </div>
              </div>

              <div>
                <div className="font-bold text-sky-700 mb-1">KOMPONEN SALDO KAS BERJALAN (KEWAJIBAN & EKUITAS):</div>
                <div className="space-y-1.5 pl-2">
                  <div className="flex justify-between text-slate-700">
                    <span>1. Simpanan Wajib Anggota Reguler</span>
                    <span className="font-mono font-semibold text-[#07261e]">{formatRupiah(totalSimpananPokok)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-800">
                    <span>2. Saldo Anggota Tetap (Wajib + Pokok)</span>
                    <span className="font-mono font-bold">{formatRupiah(saldoKasAnggotaTetap)}</span>
                  </div>
                  <div className="flex justify-between text-slate-700">
                    <span>3. Total Tabungan Umum</span>
                    <span className="font-mono font-semibold text-[#07261e]">{formatRupiah(totalTabunganUmum)}</span>
                  </div>
                  <div className="flex justify-between text-slate-700">
                    <span>4. Dana Zakat dan Qurban</span>
                    <span className="font-mono font-semibold text-[#07261e]">{formatRupiah(totalDanaZakatQurban)}</span>
                  </div>
                  <div className="flex justify-between text-rose-700">
                    <span>5. Saldo Sedekah Koperasi</span>
                    <span className="font-mono font-bold">{formatRupiah(saldoSedekahKoperasi)}</span>
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-[#082d23]/15 flex justify-between font-bold text-sm">
                <span className="text-[#07261e]">SALDO KAS BERJALAN:</span>
                <span className="text-emerald-700 font-mono font-black text-base">
                  {formatRupiah(saldoKasBerjalan)}
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Table of Cashbook Transactions */
        <div className="hws-glass-card rounded-3xl p-5 sm:p-6">
          {/* PENDING KAS APPROVALS ALERT BOX FOR AUTHORIZED APPROVERS (Super Admin -> semua; Admin Approval -> pengajuan Admin Write) */}
          {canApprovePending && actionablePendingKas.length > 0 && (
            <div className="mb-5 bg-amber-50/85 border border-amber-300/70 rounded-3xl p-5 shadow-md space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-amber-100 text-amber-700 rounded-xl border border-amber-300">
                    <Clock className="w-5 h-5 text-amber-700" />
                  </div>
                  <div>
                    <h4 className="font-black text-sm text-amber-900">
                      Permintaan Transaksi Buku Kas Menunggu Persetujuan Anda ({actionablePendingKas.length} Transaksi)
                    </h4>
                    <p className="text-[11px] text-amber-800">
                      {isSuperAdmin
                        ? 'Menampilkan seluruh pengajuan Admin Write dan Admin Approval (Kas Anggota & Kas Koperasi).'
                        : 'Admin Approval berwenang mengesahkan pengajuan dari Admin Write.'}
                    </p>
                  </div>
                </div>
                <span className="text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-300 px-2.5 py-1 rounded-full animate-pulse">
                  Persetujuan Kas
                </span>
              </div>

              <div className="space-y-2.5 pt-1">
                {actionablePendingKas.map((k) => {
                  const reqRoleTag = isApprovalRole(k.requestedByRole) ? 'Admin Approval' : 'Admin Write';
                  return (
                    <div
                      key={k.id}
                      className="p-3.5 hws-glass-subcard rounded-2xl border border-amber-200 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-full border ${
                            k.pendingAction === 'delete'
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : k.pendingAction === 'update'
                              ? 'bg-sky-50 text-sky-700 border-sky-200'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          }`}>
                            {k.pendingAction === 'delete' ? '🗑️ Permintaan HAPUS' : k.pendingAction === 'update' ? '✏️ Permintaan EDIT' : '➕ Permintaan INPUT BARU'}
                          </span>
                          <span className="font-extrabold text-[#07261e] text-xs">
                            {k.keterangan}
                          </span>
                          <span className="text-[10px] text-slate-700 font-mono bg-emerald-950/5 px-1.5 py-0.5 rounded border border-[#082d23]/10">
                            [KAS {k.bukuKas.toUpperCase()}]
                          </span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                            {reqRoleTag}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-700">
                          Nominal: <span className="font-mono font-bold text-amber-700">{formatRupiah(k.nominal)}</span> ({k.tipe === 'masuk' ? 'Pemasukan' : 'Pengeluaran'}) • Kategori: {formatKasKategoriLabel(k.kategori)} • Tanggal: {k.tanggal}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          Diajukan oleh: <b className="text-slate-700">{k.requestedBy || k.inputBy}</b> ({reqRoleTag}) pada {new Date(k.createdAt).toLocaleString('id-ID')}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 self-end md:self-center">
                        <button
                          type="button"
                          onClick={() => handleApproveKasAction(k, false)}
                          className="px-3.5 py-1.5 bg-white/90 hover:bg-white border border-[#082d23]/15 text-[#07261e] font-bold rounded-xl text-xs transition-colors cursor-pointer shadow-sm"
                        >
                          Tolak
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApproveKasAction(k, true)}
                          className={`px-4 py-1.5 font-black rounded-xl text-xs shadow-md transition-all cursor-pointer flex items-center gap-1.5 text-white ${
                            k.pendingAction === 'delete'
                              ? 'bg-rose-600 hover:bg-rose-500'
                              : 'bg-emerald-600 hover:bg-emerald-500'
                          }`}
                        >
                          <CheckCircle className="w-3.5 h-3.5" />
                          <span>{k.pendingAction === 'delete' ? 'Setujui Hapus' : 'Setujui'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* PENDING KAS INFO BOX FOR SUBMITTERS WAITING HIGHER APPROVAL */}
          {(isWriter || isApproval || isPembukuan) && waitingForHigherKas.length > 0 && (
            <div className="mb-5 bg-sky-50/85 border border-sky-200 rounded-3xl p-4 shadow-sm space-y-2">
              <div className="flex items-center gap-2 text-sky-800 text-xs font-bold">
                <Clock className="w-4 h-4 text-sky-600 animate-spin" />
                <span>
                  {isWriter
                    ? `Pengajuan Transaksi Buku Kas (${waitingForHigherKas.length} Menunggu Persetujuan Admin Approval / Super Admin)`
                    : `Pengajuan dari Admin Approval (${waitingForHigherKas.length} Wajib Disetujui Super Admin)`}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs">
                {waitingForHigherKas.map((k) => (
                  <div key={k.id} className="p-3 hws-glass-subcard rounded-2xl flex justify-between items-center gap-2">
                    <div className="truncate">
                      <div className="font-extrabold text-[#07261e] text-xs truncate">{k.keterangan}</div>
                      <div className="text-[10px] text-slate-600 font-mono">
                        {formatRupiah(k.nominal)} • [kas {k.bukuKas}] • Oleh {k.requestedBy || k.inputBy}
                      </div>
                    </div>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md shrink-0 border ${
                      k.pendingAction === 'delete' ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-sky-50 text-sky-700 border-sky-200'
                    }`}>
                      {k.pendingAction === 'delete' ? 'Hapus' : k.pendingAction === 'update' ? 'Edit' : 'Input'} ➔ {getRequiredApproverLabel(k.requestedByRole)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between mb-3 text-xs text-slate-600">
            <span>Klik baris mana saja pada riwayat untuk mencetak / melihat <b className="text-[#07261e]">Tanda Terima Pembayaran</b> resmi.</span>
            <span className="text-[11px] text-amber-700 font-bold flex items-center gap-1">
              <Receipt className="w-3.5 h-3.5 text-amber-600" />
              Terintegrasi Tanda Terima
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-emerald-950/5 text-slate-700 font-bold uppercase text-[10px]">
                  <th className="py-2.5 px-3">Tanggal</th>
                  {!isLaporan && <th className="py-2.5 px-3">Kategori</th>}
                  <th className="py-2.5 px-3">Keterangan</th>
                  <th className="py-2.5 px-3">Penerima / Penyetor</th>
                  <th className="py-2.5 px-3 text-right">Mutasi Masuk (CR)</th>
                  <th className="py-2.5 px-3 text-right">Mutasi Keluar (DB)</th>
                  <th className="py-2.5 px-3 text-right text-amber-700">Saldo Berjalan</th>
                  <th className="py-2.5 px-3">Petugas</th>
                  <th className="py-2.5 px-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80">
                {currentList.map((entry) => {
                  const isMasuk = entry.tipe === 'masuk';
                  const namaPihak = entry.namaPenerima || (isMasuk ? 'Kasir / Penyetor' : 'Pihak Penerima');
                  return (
                    <tr
                      key={entry.id}
                      onClick={() => setSelectedReceiptKas(entry)}
                      className="hover:bg-emerald-950/5 cursor-pointer transition-colors group"
                      title="Klik untuk membuka & mencetak Tanda Terima Pembayaran"
                    >
                      <td className="py-3 px-3 font-mono text-slate-700">{entry.tanggal}</td>
                      {!isLaporan && (
                        <td className="py-3 px-3">
                          <span className="font-semibold text-[#07261e] bg-emerald-950/5 px-2 py-0.5 rounded-lg border border-[#082d23]/12">
                            {formatKasKategoriLabel(entry.kategori)}
                          </span>
                        </td>
                      )}
                      <td className="py-3 px-3">
                        <div className="font-bold text-[#07261e] group-hover:text-amber-700 transition-colors">
                          {entry.keterangan}
                        </div>
                        {entry.status === 'pending_approval' && (
                          <span className="text-[10px] text-amber-700 font-semibold">
                            ⏳ Menunggu Persetujuan ({entry.pendingAction || 'create'})
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 font-bold text-sky-700">
                        {namaPihak}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-emerald-700">
                        {isMasuk ? formatRupiah(entry.nominal) : '-'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-rose-700">
                        {!isMasuk ? formatRupiah(entry.nominal) : '-'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-black text-amber-700">
                        {formatRupiah(runningSaldoMap.get(entry.id) ?? (entry.saldoKasSetelah || 0))}
                      </td>
                      <td className="py-3 px-3 text-slate-600">{entry.inputBy}</td>
                      <td className="py-3 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedReceiptKas(entry)}
                            className="px-2 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg flex items-center gap-1 text-[11px] font-bold transition-all cursor-pointer"
                            title="Buka & Cetak Tanda Terima Pembayaran"
                          >
                            <Receipt className="w-3.5 h-3.5 text-amber-600" />
                            Kuitansi
                          </button>

                          {entry.status === 'pending_approval' ? (
                            <>
                              {canApproveByRole(entry.requestedByRole || 'admin_write', currentAdmin.role) ? (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleApproveKasAction(entry, true)}
                                    className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white font-black rounded-lg text-[10px] flex items-center gap-1 shadow-sm transition-all active:scale-95 cursor-pointer"
                                    title={`Setujui ${entry.pendingAction === 'delete' ? 'Penghapusan' : entry.pendingAction === 'update' ? 'Perubahan' : 'Pencatatan'} Kas`}
                                  >
                                    <CheckCircle className="w-3.5 h-3.5" />
                                    <span>Setujui</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleApproveKasAction(entry, false)}
                                    className="px-2.5 py-1 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-lg text-[10px] flex items-center gap-1 shadow-sm transition-all active:scale-95 cursor-pointer"
                                    title={`Tolak ${entry.pendingAction === 'delete' ? 'Penghapusan' : entry.pendingAction === 'update' ? 'Perubahan' : 'Pencatatan'} Kas`}
                                  >
                                    <XCircle className="w-3.5 h-3.5" />
                                    <span>Tolak</span>
                                  </button>
                                </div>
                              ) : (
                                <span
                                  className={`px-2 py-1 rounded-lg text-[10px] font-bold border inline-flex items-center gap-1 ${
                                    entry.pendingAction === 'delete'
                                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                                      : entry.pendingAction === 'update'
                                      ? 'bg-sky-50 text-sky-700 border-sky-200'
                                      : 'bg-amber-50 text-amber-800 border-amber-200'
                                  }`}
                                >
                                  <Clock className="w-3 h-3 animate-spin" />
                                  <span>
                                    Menunggu {getRequiredApproverLabel(entry.requestedByRole)}
                                  </span>
                                </span>
                              )}
                            </>
                          ) : entry.bukuKas === 'anggota' || entry.bukuKas === 'anggota_tetap' ? (
                            canDelete ? (
                              <button
                                type="button"
                                onClick={() => handleDeleteKas(entry)}
                                className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg flex items-center gap-1 text-[11px] font-bold transition-all cursor-pointer"
                                title={
                                  isDirectExec
                                    ? `Super Admin: Hapus Catatan ${entry.bukuKas === 'anggota_tetap' ? 'Buku Kas Anggota Tetap' : 'Buku Kas Anggota'}`
                                    : `Ajukan Penghapusan ke ${getRequiredApproverLabel(currentAdmin.role)}`
                                }
                              >
                                <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                                {isDirectExec ? 'Hapus' : 'Ajukan Hapus'}
                              </button>
                            ) : (
                              <span
                                className="px-2 py-1 bg-emerald-950/5 border border-[#082d23]/12 text-slate-600 rounded-lg text-[10px] font-bold"
                                title="Catatan kas otomatis dilindungi"
                              >
                                {entry.bukuKas === 'anggota_tetap' ? '🔒 Kas Tetap' : '🔒 Kas Anggota'}
                              </span>
                            )
                          ) : (
                            <>
                              {canEdit && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditKas(entry)}
                                  className="px-2 py-1 bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 rounded-lg flex items-center gap-1 text-[11px] font-bold transition-all cursor-pointer"
                                  title={
                                    isDirectExec
                                      ? 'Edit Transaksi Kas Koperasi'
                                      : `Ajukan Edit Transaksi Kas ke ${getRequiredApproverLabel(currentAdmin.role)}`
                                  }
                                >
                                  <Edit className="w-3.5 h-3.5 text-sky-600" />
                                  Edit
                                </button>
                              )}

                              {canDelete && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteKas(entry)}
                                  className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg flex items-center gap-1 text-[11px] font-bold transition-all cursor-pointer"
                                  title={
                                    isDirectExec
                                      ? 'Hapus Transaksi Buku Kas Koperasi'
                                      : `Ajukan Penghapusan Transaksi ke ${getRequiredApproverLabel(currentAdmin.role)}`
                                  }
                                >
                                  <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                                  {isDirectExec ? 'Hapus' : 'Ajukan Hapus'}
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {currentList.length === 0 && (
              <div className="text-center py-8 text-slate-500 text-xs">
                Belum ada transaksi pada buku kas ini.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= MODAL INPUT TRANSAKSI KAS (KOPERASI & ANGGOTA) ================= */}
      {isInputModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#041d17]/55 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white/92 backdrop-blur-2xl border border-white text-[#07261e] w-full max-w-lg rounded-3xl shadow-2xl my-4 max-h-[90vh] flex flex-col overflow-hidden">
            <div className="p-4 sm:p-5 hws-navy-pattern-header border-b border-white/15 flex items-center justify-between text-white shrink-0">
              <div>
                <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                  <PlusCircle className="w-4 h-4 text-emerald-300" />
                  Input Transaksi Buku Kas
                </h3>
                <p className="text-[11px] text-white/75">Pilih buku kas tujuan dan lengkapi rincian transaksi</p>
              </div>
              <button
                type="button"
                onClick={() => setIsInputModalOpen(false)}
                className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1">
              {/* Tab Pilihan: Kas Koperasi vs Kas Anggota */}
              <div className="grid grid-cols-2 gap-2 mb-4 p-1 bg-emerald-950/5 rounded-2xl border border-[#082d23]/12">
                <button
                  type="button"
                  onClick={() => setFormBukuKas('koperasi')}
                  className={`py-2 px-3 rounded-xl text-xs font-black transition-all cursor-pointer ${
                    formBukuKas === 'koperasi'
                      ? 'hws-navy-pattern-header text-white shadow-md'
                      : 'text-slate-600 hover:text-[#07261e]'
                  }`}
                >
                  🏢 Kas Koperasi
                </button>
                <button
                  type="button"
                  onClick={() => setFormBukuKas('anggota')}
                  className={`py-2 px-3 rounded-xl text-xs font-black transition-all cursor-pointer ${
                    formBukuKas === 'anggota'
                      ? 'hws-navy-pattern-header text-white shadow-md'
                      : 'text-slate-600 hover:text-[#07261e]'
                  }`}
                >
                  👥 Kas Anggota
                </button>
              </div>

              <form onSubmit={handleInputKasSubmit} className="space-y-3.5 text-xs">
                {/* Tipe Transaksi */}
                <div>
                  <label className="block text-[11px] font-bold text-[#07261e] mb-1">Jenis Mutasi Transaksi *</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setFormTipe('masuk')}
                      className={`py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                        formTipe === 'masuk'
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-800 shadow-sm'
                          : 'bg-white/90 border-[#082d23]/15 text-slate-600 hover:text-[#07261e]'
                      }`}
                    >
                      + {formBukuKas === 'anggota' ? 'Setoran Masuk (CR)' : 'Pemasukan Kas (CR)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormTipe('keluar')}
                      className={`py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                        formTipe === 'keluar'
                          ? 'bg-rose-50 border-rose-400 text-rose-800 shadow-sm'
                          : 'bg-white/90 border-[#082d23]/15 text-slate-600 hover:text-[#07261e]'
                      }`}
                    >
                      - {formBukuKas === 'anggota' ? 'Penarikan Keluar (DB)' : 'Pengeluaran Kas (DB)'}
                    </button>
                  </div>
                </div>

                {/* Form Khusus Buku Kas Anggota */}
                {formBukuKas === 'anggota' ? (
                  <>
                    <div>
                      <label className="block text-[11px] font-bold text-[#07261e] mb-1">Pilih Anggota *</label>
                      <select
                        required
                        value={formMemberId}
                        onChange={(e) => {
                          const mId = e.target.value;
                          setFormMemberId(mId);
                          const mem = state.members.find((m) => m.id === mId);
                          if (mem) setFormNamaPenerima(mem.nama);
                        }}
                        className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e] focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                      >
                        <option value="">-- Pilih Anggota Koperasi --</option>
                        {sortMembersDesc(state.members).map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.nama} ({m.nomorRekening || m.nomorAnggota || m.id})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-[#07261e] mb-1">Peruntukan Transaksi *</label>
                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setFormSubKategoriAnggota('pokok');
                            const nom = (Number(formJumlahHari) || 1) * 2000;
                            setFormNominal(String(nom));
                          }}
                          className={`py-2 px-1 text-center rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                            formSubKategoriAnggota === 'pokok'
                              ? 'bg-amber-50 border-amber-400 text-amber-800'
                              : 'bg-white/90 border-[#082d23]/15 text-slate-600'
                          }`}
                        >
                          Wajib (50/25/25)
                        </button>
                        <button
                          type="button"
                          onClick={() => setFormSubKategoriAnggota('umum')}
                          className={`py-2 px-1 text-center rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                            formSubKategoriAnggota === 'umum'
                              ? 'bg-sky-50 border-sky-400 text-sky-800'
                              : 'bg-white/90 border-[#082d23]/15 text-slate-600'
                          }`}
                        >
                          Tabungan Bebas
                        </button>
                        <button
                          type="button"
                          onClick={() => setFormSubKategoriAnggota('sedekah')}
                          className={`py-2 px-1 text-center rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                            formSubKategoriAnggota === 'sedekah'
                              ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                              : 'bg-white/90 border-[#082d23]/15 text-slate-600'
                          }`}
                        >
                          Sedekah Berbagi
                        </button>
                      </div>
                    </div>

                    {formSubKategoriAnggota === 'pokok' && (
                      <div className="p-3 bg-amber-50/90 border border-amber-200 rounded-2xl space-y-2">
                        <div className="flex justify-between items-center text-[11px]">
                          <span className="font-bold text-amber-900">Kelipatan Hari (Rp 2.000 / hari):</span>
                          <span className="font-mono text-amber-800 font-extrabold">{formJumlahHari} Hari</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {[1, 5, 10, 15, 30].map((hari) => (
                            <button
                              key={hari}
                              type="button"
                              onClick={() => {
                                setFormJumlahHari(String(hari));
                                setFormNominal(String(hari * 2000));
                              }}
                              className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-all cursor-pointer ${
                                formJumlahHari === String(hari)
                                  ? 'hws-navy-pattern-header text-white border-[#072a21]'
                                  : 'bg-white/90 text-[#07261e] border-amber-200 hover:border-amber-400'
                              }`}
                            >
                              {hari} Hari ({formatRupiah(hari * 2000)})
                            </button>
                          ))}
                        </div>

                        {/* Split Breakdown Preview */}
                        <div className="pt-2 border-t border-amber-200 grid grid-cols-3 gap-1.5 text-[10px] text-center">
                          <div className="p-1.5 rounded-xl bg-white/90 border border-emerald-200">
                            <div className="text-slate-600">50% Wajib</div>
                            <div className="font-mono font-bold text-emerald-700 text-xs">
                              {formatRupiah(Math.floor((Number(formNominal) || 0) * 0.5))}
                            </div>
                          </div>
                          <div className="p-1.5 rounded-xl bg-white/90 border border-amber-200">
                            <div className="text-slate-600">25% Qurban</div>
                            <div className="font-mono font-bold text-amber-700 text-xs">
                              {formatRupiah(Math.floor((Number(formNominal) || 0) * 0.25))}
                            </div>
                          </div>
                          <div className="p-1.5 rounded-xl bg-white/90 border border-sky-200">
                            <div className="text-slate-600">25% Zakat</div>
                            <div className="font-mono font-bold text-sky-700 text-xs">
                              {formatRupiah(
                                (Number(formNominal) || 0) -
                                  Math.floor((Number(formNominal) || 0) * 0.5) -
                                  Math.floor((Number(formNominal) || 0) * 0.25)
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  /* Form Khusus Buku Kas Koperasi */
                  <div>
                    <div className="flex justify-between items-center mb-1">
                      <label className="text-[11px] font-bold text-[#07261e]">Kategori Kas Koperasi *</label>
                      <button
                        type="button"
                        onClick={() => setIsAddCatModalOpen(true)}
                        className="text-[10px] text-amber-700 font-bold hover:underline cursor-pointer"
                      >
                        + Tambah Kategori
                      </button>
                    </div>
                    <select
                      value={formKategori}
                      onChange={(e) => setFormKategori(e.target.value)}
                      className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e] focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                    >
                      <option value="">Pilih Kategori</option>
                      {(formTipe === 'masuk'
                        ? state.categoriesKasKoperasi.pemasukan
                        : state.categoriesKasKoperasi.pengeluaran
                      ).map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Tanggal & Nominal */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-bold text-[#07261e] mb-1">Tanggal Transaksi *</label>
                    <input
                      type="date"
                      required
                      value={formTanggal}
                      onChange={(e) => setFormTanggal(e.target.value)}
                      className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e] font-mono focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#07261e] mb-1">Nominal (Rp) *</label>
                    <input
                      type="number"
                      required
                      min={1}
                      value={formNominal}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFormNominal(val);
                        if (formBukuKas === 'anggota' && formSubKategoriAnggota === 'pokok') {
                          setFormJumlahHari(String(Math.max(1, Math.round((Number(val) || 0) / 2000))));
                        }
                      }}
                      placeholder="Nominal rupiah"
                      className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e] font-mono placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                    />
                  </div>
                </div>

                {/* Penerima / Penyetor */}
                <div>
                  <label className="block text-[11px] font-bold text-[#07261e] mb-1">
                    Nama Penerima / Penyetor *
                  </label>
                  <input
                    type="text"
                    required
                    value={formNamaPenerima}
                    onChange={(e) => setFormNamaPenerima(e.target.value)}
                    placeholder={formTipe === 'masuk' ? 'Nama pihak penyetor' : 'Nama pihak penerima'}
                    className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                  />
                </div>

                {/* Keterangan */}
                <div>
                  <label className="block text-[11px] font-bold text-[#07261e] mb-1">Keterangan Transaksi *</label>
                  <textarea
                    required
                    rows={2}
                    value={formKeterangan}
                    onChange={(e) => setFormKeterangan(e.target.value)}
                    placeholder="Rincian peruntukan transaksi..."
                    className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                  />
                </div>

                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsInputModalOpen(false)}
                    className="flex-1 py-2.5 bg-white/90 hover:bg-white border border-[#082d23]/15 text-[#07261e] rounded-xl text-xs font-bold transition-all cursor-pointer shadow-sm"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-2.5 hws-navy-pattern-header hover:brightness-110 text-white font-black rounded-xl text-xs shadow-lg transition-all cursor-pointer"
                  >
                    {formBukuKas === 'anggota' ? 'Simpan ke Kas Anggota' : 'Simpan Transaksi Kas'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL EDIT BUKU KAS (Req 6) ================= */}
      {editingKasEntry && (
        <div className="fixed inset-0 z-50 bg-[#041d17]/55 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white/92 backdrop-blur-2xl border border-white text-[#07261e] w-full max-w-md rounded-3xl shadow-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="p-4 sm:p-5 hws-navy-pattern-header border-b border-white/15 flex items-center justify-between text-white shrink-0">
              <div>
                <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                  <Edit className="w-4 h-4 text-sky-300" />
                  Edit Transaksi Buku Kas
                </h3>
                <p className="text-[11px] text-white/75">
                  Ubah rincian tanggal, kategori, penerima, atau nominal kas
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingKasEntry(null)}
                className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditKas} className="p-5 space-y-3.5 text-xs overflow-y-auto flex-1">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-bold text-[#07261e] mb-1">Tanggal</label>
                  <input
                    type="date"
                    required
                    value={editTanggal}
                    onChange={(e) => setEditTanggal(e.target.value)}
                    className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] font-mono focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#07261e] mb-1">Buku Kas</label>
                  <select
                    value={editBukuKas}
                    onChange={(e) => setEditBukuKas(e.target.value as any)}
                    className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] font-bold focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                  >
                    <option value="koperasi">Kas Koperasi</option>
                    <option value="anggota">Kas Anggota</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-bold text-[#07261e] mb-1">Tipe Mutasi</label>
                  <select
                    value={editTipe}
                    onChange={(e) => setEditTipe(e.target.value as any)}
                    className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] font-bold focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                  >
                    <option value="masuk">Masuk (CR) - Pemasukan</option>
                    <option value="keluar">Keluar (DB) - Pengeluaran</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#07261e] mb-1">Kategori</label>
                  <input
                    type="text"
                    required
                    value={editKategori}
                    onChange={(e) => setEditKategori(e.target.value)}
                    className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#07261e] mb-1">Nominal (Rp) *</label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-slate-500 font-bold text-xs">
                    Rp
                  </span>
                  <input
                    type="number"
                    min={1}
                    required
                    value={editNominal}
                    onChange={(e) => setEditNominal(e.target.value)}
                    className="w-full pl-9 pr-3 py-2.5 bg-white/90 border border-[#082d23]/20 rounded-xl font-mono text-sm font-bold text-[#07261e] focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#07261e] mb-1">
                  Nama Penerima / Penyetor (Kuitansi) *
                </label>
                <input
                  type="text"
                  required
                  value={editNamaPenerima}
                  onChange={(e) => setEditNamaPenerima(e.target.value)}
                  placeholder="Nama anggota / vendor / pihak penerima"
                  className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#07261e] mb-1">Keterangan Transaksi *</label>
                <textarea
                  required
                  rows={2}
                  value={editKeterangan}
                  onChange={(e) => setEditKeterangan(e.target.value)}
                  className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e] focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingKasEntry(null)}
                  className="flex-1 py-2.5 bg-white/90 hover:bg-white border border-[#082d23]/15 text-[#07261e] rounded-xl text-xs font-bold transition-all cursor-pointer shadow-sm"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 hws-navy-pattern-header hover:brightness-110 text-white font-black rounded-xl text-xs shadow-lg transition-all cursor-pointer"
                >
                  Simpan Perubahan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {isAddCatModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#041d17]/55 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white/92 backdrop-blur-2xl border border-white text-[#07261e] w-full max-w-md rounded-3xl shadow-2xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="p-4 sm:p-5 hws-navy-pattern-header border-b border-white/15 flex items-center justify-between text-white shrink-0">
              <div>
                <h4 className="text-sm font-extrabold text-white">Kelola Kategori Kas Koperasi</h4>
                <p className="text-[11px] text-white/75">Tambah atau kurangi daftar kategori buku kas</p>
              </div>
              <button
                type="button"
                onClick={() => setIsAddCatModalOpen(false)}
                className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1">
              {/* List Kategori Pemasukan */}
              <div className="space-y-2 mb-4">
                <div className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider">
                  Kategori Pemasukan ({state.categoriesKasKoperasi.pemasukan.length})
                </div>
                <div className="space-y-1.5 max-h-36 overflow-y-auto p-1">
                  {state.categoriesKasKoperasi.pemasukan.map((cat) => (
                    <div
                      key={cat}
                      className="flex items-center justify-between p-2 rounded-xl hws-glass-subcard text-xs"
                    >
                      <span className="text-[#07261e] font-medium">{cat}</span>
                      <button
                        type="button"
                        onClick={() => handleDeleteCategory('pemasukan', cat)}
                        className="p-1 rounded-lg text-rose-600 hover:bg-rose-50 hover:text-rose-700 transition-colors cursor-pointer"
                        title="Hapus Kategori"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* List Kategori Pengeluaran */}
              <div className="space-y-2 mb-5">
                <div className="text-[11px] font-bold text-rose-700 uppercase tracking-wider">
                  Kategori Pengeluaran ({state.categoriesKasKoperasi.pengeluaran.length})
                </div>
                <div className="space-y-1.5 max-h-36 overflow-y-auto p-1">
                  {state.categoriesKasKoperasi.pengeluaran.map((cat) => (
                    <div
                      key={cat}
                      className="flex items-center justify-between p-2 rounded-xl hws-glass-subcard text-xs"
                    >
                      <span className="text-[#07261e] font-medium">{cat}</span>
                      <button
                        type="button"
                        onClick={() => handleDeleteCategory('pengeluaran', cat)}
                        className="p-1 rounded-lg text-rose-600 hover:bg-rose-50 hover:text-rose-700 transition-colors cursor-pointer"
                        title="Hapus Kategori"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Form Tambah Kategori Baru */}
              <form onSubmit={handleAddCategory} className="p-3 hws-glass-subcard rounded-2xl space-y-3">
                <div className="text-xs font-black text-amber-700">+ Tambah Kategori Baru</div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-600 font-bold mb-1">Tipe Transaksi</label>
                    <select
                      value={newCatTipe}
                      onChange={(e) => setNewCatTipe(e.target.value as any)}
                      className="w-full px-2.5 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e] focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                    >
                      <option value="pemasukan">Pemasukan (+)</option>
                      <option value="pengeluaran">Pengeluaran (-)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-600 font-bold mb-1">Nama Kategori</label>
                    <input
                      type="text"
                      required
                      value={newCatName}
                      onChange={(e) => setNewCatName(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-white/90 border border-[#082d23]/20 rounded-xl text-xs text-[#07261e] focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  className="w-full py-2 hws-navy-pattern-header hover:brightness-110 text-white font-black text-xs rounded-xl transition-all cursor-pointer shadow"
                >
                  + Simpan Kategori Baru
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL EDIT TRANSAKSI BUKU KAS (REQ 6) ================= */}
      {editingKasEntry && (
        <div className="fixed inset-0 z-50 bg-[#041d17]/55 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white/92 backdrop-blur-2xl border border-white text-[#07261e] w-full max-w-lg rounded-3xl shadow-2xl my-4 flex flex-col overflow-hidden">
            <div className="p-4 sm:p-5 hws-navy-pattern-header border-b border-white/15 flex justify-between items-center text-white shrink-0">
              <div className="flex items-center gap-2">
                <Edit className="w-5 h-5 text-sky-300" />
                <div>
                  <h3 className="text-sm font-extrabold text-white">Edit Transaksi Buku Kas</h3>
                  <p className="text-[11px] text-white/75">ID: {editingKasEntry.id}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingKasEntry(null)}
                className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditKas} className="p-5 space-y-3.5 text-xs overflow-y-auto flex-1">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-[#07261e] mb-1">Tanggal *</label>
                  <input
                    type="date"
                    required
                    value={editTanggal}
                    onChange={(e) => setEditTanggal(e.target.value)}
                    className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] font-mono focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#07261e] mb-1">Buku Kas Tujuan *</label>
                  <select
                    value={editBukuKas}
                    onChange={(e) => setEditBukuKas(e.target.value as any)}
                    className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] font-bold focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                  >
                    <option value="koperasi">Buku Kas Koperasi</option>
                    <option value="anggota">Buku Kas Anggota</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-[#07261e] mb-1">Tipe Mutasi (Masuk / Keluar) *</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setEditTipe('masuk')}
                      className={`py-2 px-2 rounded-xl text-[11px] font-black border transition-all cursor-pointer ${
                        editTipe === 'masuk'
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-800 shadow-sm'
                          : 'bg-white/90 border-[#082d23]/15 text-slate-600 hover:text-[#07261e]'
                      }`}
                    >
                      + Masuk (CR)
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditTipe('keluar')}
                      className={`py-2 px-2 rounded-xl text-[11px] font-black border transition-all cursor-pointer ${
                        editTipe === 'keluar'
                          ? 'bg-rose-50 border-rose-400 text-rose-800 shadow-sm'
                          : 'bg-white/90 border-[#082d23]/15 text-slate-600 hover:text-[#07261e]'
                      }`}
                    >
                      - Keluar (DB)
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#07261e] mb-1">Nominal (Rp) *</label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={editNominal}
                    onChange={(e) => setEditNominal(e.target.value)}
                    className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] font-mono font-bold focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                  />
                </div>
              </div>

              {/* Edit Kategori Transaksi (Pilih Kategori, Tambah / Kurang) */}
              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="block text-[11px] font-bold text-[#07261e]">
                    Kategori Transaksi ({editTipe === 'masuk' ? 'Pemasukan' : 'Pengeluaran'}) *
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setNewCatTipe(editTipe === 'masuk' ? 'pemasukan' : 'pengeluaran');
                      setIsAddCatModalOpen(true);
                    }}
                    className="text-[10px] text-amber-700 hover:underline font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <span>+ Tambah / Kurang Kategori</span>
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    value={
                      (editTipe === 'masuk'
                        ? state.categoriesKasKoperasi.pemasukan
                        : state.categoriesKasKoperasi.pengeluaran
                      ).includes(editKategori)
                        ? editKategori
                        : ''
                    }
                    onChange={(e) => {
                      if (e.target.value) setEditKategori(e.target.value);
                    }}
                    className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] font-bold focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                  >
                    <option value="">-- Pilih dari Daftar --</option>
                    {(editTipe === 'masuk'
                      ? state.categoriesKasKoperasi.pemasukan
                      : state.categoriesKasKoperasi.pengeluaran
                    ).map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    required
                    placeholder="Nama Kategori..."
                    value={editKategori}
                    onChange={(e) => setEditKategori(e.target.value)}
                    className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[#07261e] mb-1">Keterangan Transaksi *</label>
                <input
                  type="text"
                  required
                  value={editKeterangan}
                  onChange={(e) => setEditKeterangan(e.target.value)}
                  className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[#07261e] mb-1">Nama Pihak Penerima / Penyetor</label>
                <input
                  type="text"
                  value={editNamaPenerima}
                  onChange={(e) => setEditNamaPenerima(e.target.value)}
                  placeholder="Contoh: Budi Santoso / PT Mitra"
                  className="w-full px-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                />
              </div>

              <div className="pt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditingKasEntry(null)}
                  className="flex-1 py-2.5 bg-white/90 hover:bg-white border border-[#082d23]/15 text-[#07261e] rounded-xl font-bold transition-all cursor-pointer shadow-sm"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 hws-navy-pattern-header hover:brightness-110 text-white font-black rounded-xl shadow-lg transition-all cursor-pointer"
                >
                  {isDirectExec
                    ? 'Simpan & Setujui Transaksi'
                    : `Ajukan Perubahan (Persetujuan ${getRequiredApproverLabel(currentAdmin.role)})`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL TANDA TERIMA PEMBAYARAN KAS (REQ 1 & REQ 15) ================= */}
      {selectedReceiptKas && (
        <div className="fixed inset-0 z-50 bg-[#041d17]/55 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white/92 backdrop-blur-2xl border border-white text-[#07261e] w-full max-w-lg rounded-3xl shadow-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="p-4 sm:p-5 hws-navy-pattern-header border-b border-white/15 flex justify-between items-center text-white shrink-0">
              <div className="flex items-center gap-2">
                <Receipt className="w-5 h-5 text-amber-300" />
                <div>
                  <h3 className="text-sm font-extrabold text-white">
                    Tanda Terima Kas Koperasi Resmi
                  </h3>
                  <p className="text-[11px] text-white/75">
                    Bukti transaksi sah terintegrasi otomatis dengan sistem pembukuan
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSelectedReceiptKas(null)}
                className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1">
              {/* Preview Kuitansi dengan Watermark Visual */}
              <div className="relative bg-white/95 border border-[#082d23]/15 rounded-2xl p-4 text-xs space-y-3 overflow-hidden shadow-inner">
                {/* Visual Watermark Stamp on Preview Modal */}
                <div className="absolute inset-0 pointer-events-none flex items-center justify-center z-0 opacity-10">
                  <div className="text-3xl font-black text-[#072a21] rotate-[-25deg] uppercase tracking-widest text-center border-4 border-[#072a21] p-4 rounded-2xl">
                    WATERMARK RESMI<br/>KOPERASI HWS
                  </div>
                </div>

                <div className="relative z-10 flex justify-between items-start pb-2 border-b border-slate-200">
                  <div>
                    <div className="font-extrabold text-[#07261e] text-xs">
                      {state.profile.nama}
                    </div>
                    <div className="text-[10px] text-slate-600">
                      {state.profile.badanHukum}
                    </div>
                  </div>
                  <div className="text-right flex flex-col items-end gap-1">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase border ${
                        selectedReceiptKas.tipe === 'masuk'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-rose-50 text-rose-700 border-rose-200'
                      }`}
                    >
                      {selectedReceiptKas.tipe === 'masuk' ? 'Kas Masuk (BKM)' : 'Kas Keluar (BKK)'}
                    </span>
                    <span className="text-[9px] font-bold text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                      🛡️ Ber-Watermark Resmi
                    </span>
                  </div>
                </div>

                <div className="relative z-10 space-y-2 text-slate-700">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Nomor Transaksi:</span>
                    <span className="font-mono font-bold text-[#07261e]">{selectedReceiptKas.id}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Tanggal:</span>
                    <span className="font-bold text-[#07261e]">{selectedReceiptKas.tanggal}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">
                      {selectedReceiptKas.tipe === 'masuk' ? 'Diterima Dari:' : 'Dibayarkan Kepada:'}
                    </span>
                    <span className="font-extrabold text-amber-700">
                      {selectedReceiptKas.namaPenerima || (selectedReceiptKas.tipe === 'masuk' ? 'Penyetor / Anggota' : 'Pihak Penerima Kas')}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Kategori Kas:</span>
                    <span className="text-sky-700 font-semibold">{formatKasKategoriLabel(selectedReceiptKas.kategori)}</span>
                  </div>
                  <div className="flex justify-between items-start">
                    <span className="text-slate-500">Keterangan:</span>
                    <span className="font-semibold text-[#07261e] text-right max-w-[65%]">
                      {selectedReceiptKas.keterangan}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Petugas Input:</span>
                    <span className="text-slate-700 font-medium">{selectedReceiptKas.inputBy}</span>
                  </div>
                </div>

                <div className="relative z-10 p-3 bg-emerald-950/5 rounded-xl border border-[#082d23]/12 flex justify-between items-center">
                  <span className="font-bold text-[#07261e]">Total Nominal:</span>
                  <span className="text-base font-black font-mono text-emerald-700">
                    {formatRupiah(selectedReceiptKas.nominal)}
                  </span>
                </div>
              </div>

              <div className="pt-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedReceiptKas(null)}
                  className="flex-1 py-2.5 bg-white/90 hover:bg-white border border-[#082d23]/15 text-[#07261e] rounded-xl font-bold text-xs transition-all cursor-pointer shadow-sm"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={() => {
                    printTandaTerimaKas(selectedReceiptKas, state.profile);
                  }}
                  className="flex-1 py-2.5 hws-navy-pattern-header hover:brightness-110 text-white font-black rounded-xl text-xs flex items-center justify-center gap-2 shadow-lg transition-all cursor-pointer"
                >
                  <Printer className="w-4 h-4 text-amber-300" />
                  Cetak / Unduh PDF Tanda Terima
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL TRANSFER ANTAR BUKU KAS (REQ 2: KAS ANGGOTA ⇄ KAS KOPERASI) ================= */}
      {isTransferModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#041d17]/55 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white/92 backdrop-blur-2xl border border-white text-[#07261e] w-full max-w-lg rounded-3xl shadow-2xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="p-4 sm:p-5 hws-navy-pattern-header border-b border-white/15 flex justify-between items-center text-white shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-white/15 text-amber-300 border border-white/20">
                  <ArrowLeftRight className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-white">
                    Transfer Antar Buku Kas Koperasi
                  </h3>
                  <p className="text-[11px] text-white/75">
                    Pencatatan Pinjaman Kas & Pengembalian Kas ganda otomatis
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsTransferModalOpen(false)}
                className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleTransferBukuKasSubmit} className="p-5 space-y-3.5 text-xs overflow-y-auto flex-1">
              {/* Petunjuk Sistem */}
              <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-900 text-[11px] space-y-1">
                <div className="font-bold flex items-center gap-1.5 text-indigo-800">
                  <span>ℹ️</span> Ketentuan Pencatatan Transfer Kas:
                </div>
                <div>• <b>Pinjaman Kas:</b> Dicatat dalam kategori <i>Pinjaman Kas</i> pada kas penerima & pengeluaran kas sumber.</div>
                <div>• <b>Pengembalian Kas:</b> Dicatat dalam kategori <i>Pengembalian Kas</i> pada kas yang diambil dan <i>Pengembalian Buku Kas</i> pada kas yang menerima.</div>
              </div>

              {/* Tipe Transfer: Pinjaman Kas vs Pengembalian Kas */}
              <div>
                <label className="block text-[11px] font-bold text-[#07261e] mb-1.5">
                  Jenis Transaksi Antar Kas: *
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setTfJenis('pinjaman_kas')}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      tfJenis === 'pinjaman_kas'
                        ? 'bg-amber-50 border-amber-400 text-amber-900 font-extrabold shadow-sm'
                        : 'bg-white/90 border-[#082d23]/15 text-slate-600 hover:bg-white'
                    }`}
                  >
                    <div className="font-bold text-xs">1. Pinjaman Kas</div>
                    <div className="text-[10px] opacity-80 mt-0.5">Talangan likuiditas antar kas</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTfJenis('pengembalian_kas')}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      tfJenis === 'pengembalian_kas'
                        ? 'bg-emerald-50 border-emerald-400 text-emerald-900 font-extrabold shadow-sm'
                        : 'bg-white/90 border-[#082d23]/15 text-slate-600 hover:bg-white'
                    }`}
                  >
                    <div className="font-bold text-xs">2. Pengembalian Kas</div>
                    <div className="text-[10px] opacity-80 mt-0.5">Pengembalian dana pinjaman kas</div>
                  </button>
                </div>
              </div>

              {/* Pemilihan Sumber dan Tujuan Kas */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 hws-glass-subcard rounded-2xl">
                <div>
                  <label className="block text-[11px] font-bold text-[#07261e] mb-1">
                    Dari Buku Kas (Sumber):
                  </label>
                  <select
                    value={tfDariKas}
                    onChange={(e) => {
                      const val = e.target.value as 'anggota' | 'anggota_tetap' | 'koperasi';
                      setTfDariKas(val);
                      if (val === tfKeKas) {
                        setTfKeKas(val === 'koperasi' ? 'anggota' : 'koperasi');
                      }
                    }}
                    className="w-full py-2 px-2.5 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] font-bold text-xs focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                  >
                    <option value="anggota">Buku Kas Anggota ({formatRupiah(saldoKasAnggota)})</option>
                    <option value="anggota_tetap">Buku Kas Anggota Tetap ({formatRupiah(saldoKasAnggotaTetap)})</option>
                    <option value="koperasi">Buku Kas Koperasi ({formatRupiah(saldoKasKoperasi)})</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#07261e] mb-1">
                    Ke Buku Kas (Tujuan Penerima):
                  </label>
                  <select
                    value={tfKeKas}
                    onChange={(e) => setTfKeKas(e.target.value as 'anggota' | 'anggota_tetap' | 'koperasi')}
                    className="w-full py-2 px-2.5 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 font-bold text-xs focus:outline-none focus:ring-2 focus:ring-amber-300"
                  >
                    <option value="anggota" disabled={tfDariKas === 'anggota'}>Buku Kas Anggota</option>
                    <option value="anggota_tetap" disabled={tfDariKas === 'anggota_tetap'}>Buku Kas Anggota Tetap</option>
                    <option value="koperasi" disabled={tfDariKas === 'koperasi'}>Buku Kas Koperasi</option>
                  </select>
                </div>
              </div>

              {/* Nominal Transfer */}
              <div>
                <label className="block text-[11px] font-bold text-[#07261e] mb-1">
                  Nominal Transfer Kas (Rp): *
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-slate-500 font-bold text-xs">Rp</span>
                  <input
                    type="number"
                    required
                    min="1000"
                    step="1000"
                    placeholder="Contoh: 1000000"
                    value={tfNominal}
                    onChange={(e) => setTfNominal(e.target.value)}
                    className="w-full pl-10 pr-3 py-2 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] font-mono font-bold text-sm placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                  />
                </div>
                {tfNominal && Number(tfNominal) > 0 && (
                  <div className="text-[11px] text-amber-700 font-bold mt-1">
                    Terbilang: {formatRupiah(Number(tfNominal))}
                  </div>
                )}
              </div>

              {/* Tanggal & Petugas */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-[#07261e] mb-1">
                    Tanggal Transaksi: *
                  </label>
                  <input
                    type="date"
                    required
                    value={tfTanggal}
                    onChange={(e) => setTfTanggal(e.target.value)}
                    className="w-full py-2 px-2.5 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] font-bold text-xs focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#07261e] mb-1">
                    Petugas Input:
                  </label>
                  <input
                    type="text"
                    value={tfNamaPetugas || currentAdmin.nama}
                    onChange={(e) => setTfNamaPetugas(e.target.value)}
                    className="w-full py-2 px-2.5 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] font-bold text-xs focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                  />
                </div>
              </div>

              {/* Catatan / Keterangan */}
              <div>
                <label className="block text-[11px] font-bold text-[#07261e] mb-1">
                  Catatan / Berita Transfer Kas:
                </label>
                <input
                  type="text"
                  placeholder="Contoh: Pinjaman kas sementara likuiditas pos operasional koperasi"
                  value={tfKeterangan}
                  onChange={(e) => setTfKeterangan(e.target.value)}
                  className="w-full py-2 px-2.5 bg-white/90 border border-[#082d23]/20 rounded-xl text-[#07261e] text-xs placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0a3b2e]/25 focus:border-[#0a3b2e]"
                />
              </div>

              {/* Action Buttons */}
              <div className="pt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => setIsTransferModalOpen(false)}
                  className="flex-1 py-2.5 bg-white/90 hover:bg-white border border-[#082d23]/15 text-[#07261e] font-bold rounded-xl text-xs transition-all cursor-pointer shadow-sm"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={!tfNominal || Number(tfNominal) <= 0}
                  className="flex-1 py-2.5 hws-navy-pattern-header hover:brightness-110 disabled:opacity-50 text-white font-black rounded-xl text-xs shadow-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5 text-amber-300" />
                  Eksekusi Transfer Antar Kas
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL KONFIRMASI HAPUS BUKU KAS (IN-APP) ================= */}
      {deleteKasConfirm && (
        <div className="fixed inset-0 z-[70] bg-[#041d17]/55 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white/92 backdrop-blur-2xl border border-white text-[#07261e] w-full max-w-md rounded-3xl shadow-2xl overflow-hidden flex flex-col">
            <div className="p-4 sm:p-5 hws-navy-pattern-header border-b border-white/15 flex items-start justify-between gap-3 text-white shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-2xl bg-rose-500/25 border border-rose-300/40 text-rose-200">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-white">
                    {deleteKasConfirm.mode === 'direct' ? 'Konfirmasi Hapus Transaksi Kas' : 'Ajukan Hapus Transaksi Kas'}
                  </h3>
                  <p className="text-[11px] text-white/75">
                    {deleteKasConfirm.entry.bukuKas === 'anggota'
                      ? 'Buku Kas Anggota'
                      : deleteKasConfirm.entry.bukuKas === 'anggota_tetap'
                      ? 'Buku Kas Anggota Tetap'
                      : 'Buku Kas Koperasi'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isDeletingKas}
                onClick={() => setDeleteKasConfirm(null)}
                className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer transition-colors disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="hws-glass-subcard rounded-2xl p-3.5 space-y-1.5 text-xs">
                <div className="font-bold text-[#07261e]">{deleteKasConfirm.entry.keterangan}</div>
                <div className="flex items-center justify-between text-[11px] text-slate-600">
                  <span>Tanggal: <b className="text-[#07261e] font-mono">{deleteKasConfirm.entry.tanggal}</b></span>
                  <span>Nominal: <b className="text-amber-700 font-mono">{formatRupiah(deleteKasConfirm.entry.nominal)}</b></span>
                </div>
                {deleteKasConfirm.entry.namaPenerima && (
                  <div className="text-[11px] text-sky-700 font-semibold">
                    Pihak / Anggota: {deleteKasConfirm.entry.namaPenerima}
                  </div>
                )}
              </div>

              <p className="text-xs text-slate-700 leading-relaxed">
                {deleteKasConfirm.mode === 'direct' ? (
                  deleteKasConfirm.entry.bukuKas === 'anggota'
                    ? 'Transaksi ini akan langsung dihapus dari Buku Kas Anggota, serta otomatis menyesuaikan Mutasi Rekening Anggota dan saldo simpanan pada Daftar Anggota.'
                    : 'Transaksi ini akan langsung dihapus dari Buku Kas Koperasi dan saldo kas berjalan dikoreksi otomatis.'
                ) : (
                  `Pengajuan penghapusan ini akan dikirim ke ${getRequiredApproverLabel(currentAdmin.role)} untuk disetujui sebelum saldo & mutasi disesuaikan.`
                )}
              </p>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  disabled={isDeletingKas}
                  onClick={() => setDeleteKasConfirm(null)}
                  className="flex-1 py-2.5 bg-white/90 hover:bg-white border border-[#082d23]/15 disabled:opacity-50 text-[#07261e] font-bold rounded-xl text-xs transition-all cursor-pointer shadow-sm"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={isDeletingKas}
                  onClick={executeConfirmedDeleteKas}
                  className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white font-black rounded-xl text-xs shadow-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>
                    {isDeletingKas
                      ? 'Memproses...'
                      : deleteKasConfirm.mode === 'direct'
                      ? 'Ya, Hapus & Sinkronkan'
                      : 'Kirim Pengajuan Hapus'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL KONFIRMASI HAPUS KATEGORI (IN-APP) ================= */}
      {deleteCatConfirm && (
        <div className="fixed inset-0 z-[70] bg-[#041d17]/55 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white/92 backdrop-blur-2xl border border-white text-[#07261e] w-full max-w-sm rounded-3xl shadow-2xl overflow-hidden flex flex-col">
            <div className="p-4 hws-navy-pattern-header border-b border-white/15 flex items-center justify-between text-white shrink-0">
              <h3 className="text-sm font-black text-white">Hapus Kategori Kas</h3>
              <button
                type="button"
                onClick={() => setDeleteCatConfirm(null)}
                className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-slate-700">
                Hapus kategori <b className="text-amber-700">"{deleteCatConfirm.catName}"</b> dari daftar kategori kas koperasi?
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteCatConfirm(null)}
                  className="flex-1 py-2 bg-white/90 hover:bg-white border border-[#082d23]/15 text-[#07261e] font-bold rounded-xl text-xs cursor-pointer shadow-sm"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={executeDeleteCategory}
                  className="flex-1 py-2 bg-rose-600 hover:bg-rose-500 text-white font-black rounded-xl text-xs cursor-pointer"
                >
                  Hapus
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= IN-APP TOAST NOTIFICATION ================= */}
      {kasToast && (
        <div className="fixed bottom-4 right-4 left-4 sm:left-auto sm:max-w-md z-[80]">
          <div
            className={`px-4 py-3 rounded-2xl border shadow-2xl backdrop-blur-xl flex items-start gap-2.5 text-xs font-bold ${
              kasToast.type === 'success'
                ? 'bg-emerald-50/95 border-emerald-300 text-emerald-900'
                : 'bg-rose-50/95 border-rose-300 text-rose-900'
            }`}
          >
            {kasToast.type === 'success' ? (
              <CheckCircle className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            ) : (
              <XCircle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
            )}
            <span className="flex-1 leading-relaxed">{kasToast.message}</span>
            <button type="button" onClick={() => setKasToast(null)} className="opacity-70 hover:opacity-100 cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
