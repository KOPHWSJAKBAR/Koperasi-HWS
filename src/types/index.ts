export type WilayahKoperasi =
  | 'Cengkareng'
  | 'Kalideres'
  | 'Kembangan'
  | 'Kebon Jeruk'
  | 'Grogol Petamburan'
  | 'Palmerah'
  | 'Taman Sari'
  | 'Tambora';

export const WILAYAH_CODE_MAP: Record<WilayahKoperasi, string> = {
  Cengkareng: '77',
  Kalideres: '76',
  Kembangan: '78',
  'Kebon Jeruk': '79',
  'Grogol Petamburan': '75',
  Palmerah: '74',
  'Taman Sari': '73',
  Tambora: '72',
};

export const WILAYAH_ABBR_MAP: Record<WilayahKoperasi, string> = {
  Cengkareng: 'CKR',
  Kalideres: 'KLD',
  Kembangan: 'KMB',
  'Kebon Jeruk': 'KBJ',
  'Grogol Petamburan': 'GPT',
  Palmerah: 'PLM',
  'Taman Sari': 'TMS',
  Tambora: 'TMB',
};

export interface BankAccount {
  id: string;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  isPrimary?: boolean;
}

export interface PengurusItem {
  id: string;
  jabatan: string;
  nama: string;
  kontak?: string;
  nik?: string;
}

export interface FreezeRequest {
  requestedByRole: 'admin_write' | 'admin_kelola' | 'super_admin' | string;
  requestedByName: string;
  reason: string;
  requestedAt: string;
  approvedByKelola?: boolean;
  approvedByKelolaName?: string;
  approvedBySuperAdmin?: boolean;
  approvedBySuperAdminName?: string;
}

export interface LockPokokRequest {
  action: 'lock' | 'unlock'; // lock = kunci penarikan pokok, unlock = buka penarikan pokok
  requestedByRole: 'admin_write' | 'admin_approval' | 'super_admin' | string;
  requestedByName: string;
  reason: string;
  requestedAt: string;
  approvedByApproval?: boolean;
  approvedByApprovalName?: string;
  approvedBySuperAdmin?: boolean;
  approvedBySuperAdminName?: string;
}

export interface QrisDinamisConfig {
  enabled: boolean;
  staticPayload: string; // String EMVCo QRIS statis hasil scan/ekstraksi AI (mis. 000201010211...)
  merchantName?: string;
  merchantCity?: string;
  nmid?: string;
  acquirerName?: string;
  feeType?: 'none' | 'fixed' | 'percent';
  feeValue?: number;
  includeRefTag62?: boolean;
  refPrefix?: string;
  customHeaderTitle?: string;
  applyToSedekah?: boolean;
  aiLastVerifiedAt?: string;
  aiSummary?: string;
  updatedBy?: string;
  updatedByRole?: string;
  updatedAt?: string;
}

export interface KoperasiProfile {
  nama: string;
  badanHukum: string;
  npwpKoperasi?: string;
  nikKoperasi?: string;
  tanggalPendirian?: string;
  visi?: string;
  misi?: string;
  ketuaPengurus?: string;
  wakilKetua?: string;
  sekretaris?: string;
  bendahara?: string;
  pengawas?: string;
  alamat: string;
  telepon: string;
  email: string;
  website: string;
  daftarPengurus?: PengurusItem[];
  rekeningPenampungan: BankAccount[];
  qrisImageUrl: string;
  qrisDinamisConfig?: QrisDinamisConfig;
  biayaWajibHarian: number; // Rp 2.000
  pembagianPokokHarian: number; // Rp 1.000
  pembagianZakatHarian: number; // Rp 500
  pembagianQurbanHarian: number; // Rp 500
  periodeAktifPokok?: string;
}

export type AdminRole = 
  | 'super_admin'       // 1. Super Admin: Akses penuh semuanya
  | 'admin_write'       // 2. Admin Write: Input dan unduh laporan, keluar kas, qurban, zakat dan edit anggota persetujuan admin approval, download laporan
  | 'admin_approval'    // 3. Admin Approval: Tidak dapat input kas; input anggota edit anggota bisa, laporan bisa, qurban zakat hanya approval
  | 'admin_laporan'     // 4. Admin Laporan: Hanya unduh laporan anggota, laporan zakat qurban, dan laporan kas
  | 'sekretaris'        // Kompatibilitas
  | 'admin_kelola'      // Kompatibilitas admin_approval
  | 'admin_pembukuan';  // Kompatibilitas admin_approval

export interface AdminUser {
  id: string;
  username: string;
  nama: string;
  email: string;
  whatsapp: string;
  nik: string;
  wilayahKantor: WilayahKoperasi;
  role: AdminRole;
  password?: string;
  avatarUrl?: string;
  securityQuestion?: string;
  securityAnswer?: string;
  createdAt: string;
  // Data diri lengkap sesuai pendaftaran anggota (Req 1)
  alamatLengkap?: string;
  rt?: string;
  rw?: string;
  kelurahan?: string;
  kecamatan?: string;
  kota?: string;
  provinsi?: string;
  kodePos?: string;
  bankPribadi?: {
    namaBank: string;
    nomorRekening: string;
    atasNama: string;
  };
  status?: 'aktif' | 'nonaktif' | 'dibekukan' | 'pending_freeze';
  freezeRequest?: FreezeRequest;
  themePreference?: UserThemePreference;
}

export interface UserThemePreference {
  presetId: string; // 'default' | 'theme-1' .. 'theme-20' | 'custom'
  color60: string; // 60% Latar belakang utama
  color30: string; // 30% Kartu konten & panel
  color10: string; // 10% Tombol utama, header & ikon aktif
  backgroundImageUrl?: string; // URL atau data URL terkompresi foto background
  backgroundOpacity?: number; // 0 - 100 transparansi foto background
  updatedAt?: string;
}

export interface MemberNotificationPreferences {
  transaksiPenting: boolean; // Approval setoran, mutasi rekening, & transaksi penting
  chatAdmin: boolean;        // Pesan chat masuk dari pengurus/admin
  suratMasuk: boolean;       // Surat resmi & pengumuman masuk
  infoUmum: boolean;         // Informasi umum & pembaruan koperasi
  updatedAt?: string;
}

export interface MemberUser {
  id: string;
  nomorAnggota: string; // Disamakan otoritatif dengan nomorRekening (KV + DD + HP2 + YY + 770..)
  nomorRekening: string; // Rekening tunggal anggota: KW(2) + DD(2) + HP2(2) + YY(2) + Urutan(>=770)
  nama: string;
  nik: string;
  whatsapp: string;
  email: string;
  wilayah: WilayahKoperasi;
  alamatLengkap: string;
  provinsi: string;
  kota: string;
  kecamatan: string;
  kelurahan: string;
  rt: string;
  rw: string;
  kodePos: string;
  ktpPhotoUrl?: string;
  avatarUrl?: string;
  jenisKelamin?: string;
  tanggalLahir?: string;
  pekerjaan?: string;
  bankPribadi: {
    namaBank: string;
    nomorRekening: string;
    atasNama: string;
  };
  password?: string;
  pinTransaksi?: string; // 6 digit PIN untuk transfer sesama anggota
  securityQuestion?: string;
  securityAnswer?: string;
  
  // Saldo-saldo terpisah
  saldoPokok: number; // Rp 1.000/hari, terkunci sistem
  isPokokLocked: boolean; // default true
  saldoZakatFitrah: number; // Rp 500/hari, dikelola pengurus
  saldoQurban: number; // Rp 500/hari, dikelola pengurus
  saldoUmum: number; // Bebas setor & tarik kapan saja
  totalSimpanan?: number; // Total akumulasi seluruh simpanan
  periodeTabunganPokok?: string; // Periode tabungan pokok yang dipilih untuk ditampilkan di dashboard
  periodeMulaiPokok?: string;
  periodeAkhirPokok?: string;
  jumlahHariPokok?: number;
  
  status: 'aktif' | 'nonaktif' | 'pending' | 'pending_deletion' | 'dibekukan' | 'pending_freeze';
  freezeRequest?: FreezeRequest;
  lockPokokRequest?: LockPokokRequest;
  deleteRequest?: {
    requestedByName: string;
    requestedByRole: AdminRole | string;
    requestedAt: string;
  };
  notificationPreferences?: MemberNotificationPreferences;
  themePreference?: UserThemePreference;
  terdaftarSejak: string;
  createdAt?: string;
  updatedAt?: string;
  legacyNomorAnggota?: string;
  isAnggotaTetap?: boolean;
  anggotaTetapAccessOverride?: boolean;
  anggotaTetap?: AnggotaTetapData;
}

export interface AnggotaTetapCicilan {
  id: string;
  tanggal: string;
  jam: string;
  nominal: number;
  metode: 'qris' | 'transfer_bank';
  buktiTransferUrl?: string;
  catatan?: string;
  status: 'pending' | 'disetujui' | 'ditolak';
  verifiedBy?: string;
  verifiedAt?: string;
  alasanTolak?: string;
  createdAt: string;
}

export interface AnggotaTetapData {
  status: 'draft' | 'pending' | 'disetujui' | 'ditolak';
  accessEnabledByAdmin?: boolean;
  accessUpdatedBy?: string;
  accessUpdatedAt?: string;
  skemaPokok: 'lunas' | 'cicil';
  targetPokok: number; // default Rp 100.000
  tabunganPokokTerbayar: number; // total cicilan/pembayaran pokok yg sudah disetujui
  cicilanDeadlineAt?: string; // maksimal 2 bulan sejak pengajuan/cicilan pertama
  cicilanPokok: AnggotaTetapCicilan[];
  kewajibanBulanan: 60000 | 100000; // pilihan tabungan kewajiban per bulan
  ktpPhotoUrl?: string;
  setujuSyarat: boolean;
  setujuPada?: string;
  tandaTanganUrl?: string;
  syaratSnapshot?: string;
  pernyataanSnapshot?: string;
  submittedAt?: string;
  approvedAt?: string;
  approvedBy?: string;
  rejectedAt?: string;
  rejectedBy?: string;
  alasanTolak?: string;
  updatedAt?: string;
}

export interface PengaturanAnggotaTetap {
  autoOpenForAktif: boolean; // otomatis terbuka bila anggota aktif berkoperasi
  nominalPokok: number; // default 100000
  maxBulanCicilanPokok: number; // default 2
  pilihanKewajiban: number[]; // default [60000, 100000]
  judulSyaratKetentuan: string;
  isiSyaratKetentuan: string;
  judulSuratPernyataan: string;
  isiSuratPernyataan: string;
  updatedBy?: string;
  updatedByRole?: string;
  updatedAt?: string;
}

export type JenisSetoran = 'kewajiban' | 'umum' | 'sedekah' | 'zakat' | 'qurban';

export interface SetoranVerifikasi {
  id: string;
  nomorReferensi: string;
  memberId: string;
  memberNama: string;
  memberRekening: string;
  memberNomorAnggota?: string;
  memberWilayah?: WilayahKoperasi;
  jenis: JenisSetoran;
  jumlahHari?: number; // untuk setoran kewajiban
  tanpaZakatQurban?: boolean; // khusus anggota tetap: setoran kewajiban terpisah dari zakat & qurban
  periode?: string; // periode setoran kewajiban / pokok
  nominal: number;
  rekeningTujuan: string;
  metode: 'transfer_bank' | 'qris' | 'tabungan_umum';
  buktiTransferUrl?: string;
  catatanAnggota?: string;
  catatanAdmin?: string;
  status: 'pending' | 'disetujui' | 'ditolak';
  verifiedBy?: string;
  verifiedAt?: string;
  alasanTolak?: string;
  createdAt: string;
  tanggal?: string;
  jam?: string;
  excludeFromLedger?: boolean;
  doubleRefId?: string;
  qrisRefId?: string;
  qrisCrc?: string;
  qrisSingleUse?: boolean;
  qrisCreatedAt?: string;
  qrisExpiresAt?: string;
}

export type TipeMutasi = 'masuk' | 'keluar'; // Kredit = masuk, Debit = keluar
export type KategoriTabunganMutasi = 'pokok' | 'umum' | 'zakat' | 'qurban' | 'sedekah' | 'semua';

export interface MemberTransaction {
  id: string;
  memberId: string;
  tanggal: string; // YYYY-MM-DD
  jam: string;
  keterangan: string;
  cbg: string; // e.g. KCP Cengkareng
  tipe: TipeMutasi; // masuk (CR) atau keluar (DB)
  nominal: number;
  saldoSetelah: number;
  kategori: KategoriTabunganMutasi;
  referensiId?: string;
  nomorRekening?: string;
  periode?: string;
  jumlahHari?: number;
  splitOverride?: {
    pokok: number;
    qurban: number;
    zakat: number;
  };
  updatedAt?: string;
}

export interface RedMutasiEntry {
  id: string;
  memberId: string;
  setoranId?: string;
  txId?: string;
  tanggal: string;
  jam: string;
  keterangan: string;
  kategori: KategoriTabunganMutasi;
  tipe: TipeMutasi;
  nominal: number;
  nomorReferensi?: string;
  reason: string;
}

export interface KasEntry {
  id: string;
  bukuKas: 'anggota' | 'anggota_tetap' | 'koperasi';
  tanggal: string;
  jam?: string;
  kategori: string;
  keterangan: string;
  namaPenerima?: string; // Nama pihak penerima / penyetor (Req 1)
  memberId?: string; // ID anggota terkait untuk sinkronisasi otomatis
  referensiId?: string; // ID referensi setoran / mutasi terkait
  periode?: string;
  jumlahHari?: number;
  tipe: 'masuk' | 'keluar';
  nominal: number;
  saldoKasSetelah: number;
  inputBy: string;
  approvedBy?: string;
  requestedBy?: string;
  requestedByRole?: AdminRole | string;
  status: 'approved' | 'pending_approval' | 'rejected';
  pendingAction?: 'create' | 'update' | 'delete';
  originalData?: Partial<KasEntry>;
  pendingAnggotaMeta?: {
    subKategori?: 'pokok' | 'umum' | 'bebas' | 'lainnya';
    memberId?: string;
    memberNama?: string;
    periode?: string;
    jumlahHari?: number;
    referensiId?: string;
    nominalPokok?: number;
    nominalZakat?: number;
    nominalQurban?: number;
    metode?: string;
    kategori?: string;
  };
  createdAt: string;
  updatedAt?: string;
}

export interface PenyaluranZakatQurban {
  id: string;
  tanggal: string;
  jenis: 'zakat_fitrah' | 'qurban';
  wilayah?: WilayahKoperasi | 'Semua Wilayah';
  totalPenyaluran: number;
  nominalPerAnggota: number;
  jumlahPenerima: number;
  penerimaIds: string[];
  keterangan: string;
  diajukanOleh: string;
  diajukanOlehRole?: AdminRole | string;
  disetujuiOleh?: string;
  status: 'pending_approval' | 'disetujui' | 'ditolak';
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  memberId: string;
  senderType: 'member' | 'admin';
  senderNama: string;
  pesan: string;
  lampiranUrl?: string;
  timestamp: string;
  isReadByAdmin: boolean;
  isReadByMember: boolean;
}

export interface SuratResmi {
  id: string;
  nomorSurat: string;
  perihal: string;
  tanggal: string;
  tujuanTipe: 'perorangan' | 'semua';
  targetMemberId?: string;
  targetMemberNama?: string;
  isiSurat: string;
  lampiranTeks?: string;
  diterbitkanOleh: string;
  senderAdminId?: string;
  senderRole?: AdminRole | string;
  statusTerkirimWa: boolean;
  statusTerkirimEmail: boolean;
  readByMemberIds?: string[];
  readByAdminIds?: string[];
  createdAt: string;
}

export interface AuditLog {
  id: string;
  timestamp: string;
  adminId: string;
  adminNama: string;
  adminRole: AdminRole;
  action: string;
  detail: string;
  ipAddress?: string;
  targetId?: string;
}

export interface MaintenanceLock {
  isLocked: boolean;
  lockedAt?: string;
  lockedByName?: string;
  note?: string; // Catatan alasan pembekuan sistem
  unlockedAt?: string;
  unlockedByName?: string;
}

// Req 2: Menu Berbagi (Sedekah Subuh, Sedekah Jumat, Sedekah Umum)
export type JenisSedekahBerbagi = 'sedekah_subuh' | 'sedekah_jumat' | 'sedekah_umum';

export interface PengaturanBerbagi {
  namaSubuh: string;
  namaJumat: string;
  namaUmum: string;
  noRekening: string;
  bankName: string;
  namaPemilikRekening: string;
  qrisImageUrl?: string;
  qrisStaticPayload?: string;
  qrisDinamisEnabled?: boolean;
  qrisMerchantName?: string;
}

export interface SedekahBerbagiEntry {
  id: string;
  tanggal: string; // YYYY-MM-DD
  jam: string;
  jenis: JenisSedekahBerbagi; // 'sedekah_subuh' | 'sedekah_jumat' | 'sedekah_umum'
  namaBerbagiKustom?: string;
  tipe: 'penerimaan' | 'penyaluran'; // penerimaan = dari anggota/donatur, penyaluran = oleh admin
  nominal: number;
  status?: 'pending' | 'approved' | 'rejected'; // konfirmasi admin
  donaturNama?: string;
  donaturWilayah?: string; // wilayah anggota / donatur
  donaturMemberId?: string;
  donaturRekening?: string;
  donaturNomorAnggota?: string;
  buktiTransferUrl?: string; // foto / bukti transfer jpg
  penerimaManfaat?: string; // pihak penerima manfaat saat disalurkan oleh admin
  keterangan: string;
  sumberDana?: 'tabungan_umum' | 'transfer_bank' | 'qris';
  kasKoperasiId?: string; // id transaksi pencatatan di Buku Kas Koperasi
  kasAnggotaId?: string; // id transaksi pencatatan pindah saldo keluar di Buku Kas Anggota (TFTU)
  inputBy: string;
  requestedByRole?: AdminRole | string;
  verifiedBy?: string;
  verifiedAt?: string;
  rejectionReason?: string;
  catatanAdmin?: string;
  createdAt: string;
}

export interface PendingMutasiActionRequest {
  id: string;
  actionType: 'delete_tx' | 'adjust_balance' | 'bagi_hasil';
  status: 'pending' | 'approved' | 'rejected';
  requestedBy: string;
  requestedByRole: AdminRole | string;
  requestedAt: string;
  approvedBy?: string;
  approvedByRole?: AdminRole | string;
  approvedAt?: string;
  rejectionReason?: string;
  alasan: string;
  memberId?: string;
  memberNama?: string;
  memberRekening?: string;
  wilayah?: string;
  transactionIds?: string[];
  resetBalance?: boolean;
  txCount?: number;
  totalNominalSummary?: number;
  targetIds?: string[];
  targetNames?: string[];
  nominal?: number;
  tipe?: 'masuk' | 'keluar';
  jenisTabungan?: 'umum' | 'pokok' | 'zakat' | 'qurban';
  jumlahHari?: number;
  persen?: number;
  bukuKasSumber?: 'anggota' | 'koperasi';
  tujuanKredit?: 'umum' | 'pokok';
  keterangan?: string;
  tanggal?: string;
  totalDana?: number;
}

export interface AppState {
  profile: KoperasiProfile;
  admins: AdminUser[];
  members: MemberUser[];
  setoranList: SetoranVerifikasi[];
  memberTransactions: MemberTransaction[];
  kasList: KasEntry[];
  penyaluranList: PenyaluranZakatQurban[];
  sedekahList?: SedekahBerbagiEntry[]; // Daftar mutasi sedekah/berbagi
  pengaturanBerbagi?: PengaturanBerbagi; // Nama berbagi & rekening kas berbagi
  pengaturanAnggotaTetap?: PengaturanAnggotaTetap; // Pengaturan syarat, surat pernyataan & akses anggota tetap
  pendingMutasiRequests?: PendingMutasiActionRequest[];
  chatMessages: ChatMessage[];
  suratList: SuratResmi[];
  auditLogs: AuditLog[];
  categoriesKasKoperasi: {
    pemasukan: string[];
    pengeluaran: string[];
  };
  lastRunningNumber: number; // Urutan rekening tertinggi (mulai dari 769 -> pertama 770)
  accountNumberSchemaVersion?: number;
  serverSyncStatus: {
    online: boolean;
    lastSynced: string;
    googleCloudBackup: boolean;
    firestoreActive: boolean;
    firebaseStorageActive?: boolean;
    analyticsActive?: boolean;
    filesProtected?: boolean;
    permanentStorage?: boolean;
  };
  maintenanceLock?: MaintenanceLock;
  deletedMemberIds?: string[];
  deletedTransactionIds?: string[];
  deletedAdminIds?: string[];
  deletedKasIds?: string[];
  deletedSetoranIds?: string[];
  deletedSuratIds?: string[];
  deletedChatIds?: string[];
  suratResetAt?: string;
  chatClearedAt?: string;
  chatClearedBeforeByMember?: Record<string, string>;
  usedAccountNumbers?: string[]; // Rekening yang pernah dipakai tidak dapat digunakan kembali (termasuk anggota dihapus)
  usedMemberNumbers?: string[];  // Disamakan dengan usedAccountNumbers untuk kompatibilitas sinkronisasi
  notifications?: Array<{
    id: string;
    recipientId?: string;
    recipientRole?: string;
    title?: string;
    body?: string;
    type?: string;
    read?: boolean;
    isRead?: boolean;
    createdAt?: string;
  }>;
  pendingTransactions?: Array<{
    id: string;
    status?: string;
    memberId?: string;
  }>;
}



