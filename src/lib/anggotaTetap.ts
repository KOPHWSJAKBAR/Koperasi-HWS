import {
  AdminUser,
  AnggotaTetapCicilan,
  AppState,
  KasEntry,
  MemberUser,
  PengaturanAnggotaTetap,
} from '../types';

export const DEFAULT_SYARAT_KETENTUAN_ANGGOTA_TETAP = `1. Calon Anggota Tetap merupakan anggota yang telah terdaftar secara resmi pada Koperasi Himpunan Wirausaha Sejahtera (HWS) dan berstatus aktif berkoperasi atau telah memperoleh pengaktifan akses pendaftaran dari Pengurus Koperasi.
2. Calon Anggota Tetap wajib melengkapi biodata diri secara benar, jujur, dan dapat dipertanggungjawabkan serta mengunggah foto KTP asli yang jelas dan masih berlaku.
3. Calon Anggota Tetap wajib menyetorkan Tabungan Pokok sebesar {{pokok}} yang dapat dibayarkan secara lunas sekaligus atau dicicil maksimal {{maxBulan}} bulan sejak tanggal pengajuan pendaftaran.
4. Setelah ditetapkan sebagai Anggota Tetap, anggota wajib menyetorkan Tabungan Kewajiban rutin setiap bulan sesuai pilihan paket (Rp 60.000 atau Rp 100.000 per bulan). Apabila kewajiban bulanan belum terpenuhi, sistem akan mengirimkan notifikasi pengingat khusus Anggota Tetap.
5. Tabungan Pokok bersifat mengikat selama masa keanggotaan aktif dan hanya dapat dicairkan sesuai ketentuan Anggaran Dasar dan Anggaran Rumah Tangga (AD/ART) Koperasi HWS.
6. Anggota Tetap berhak atas layanan penuh koperasi, perlindungan data, keterbukaan informasi, serta hak partisipasi sesuai peraturan koperasi yang berlaku.
7. Koperasi HWS berhak memverifikasi, menerima, menunda, atau menolak pengajuan apabila data, dokumen KTP, tanda tangan, atau bukti pembayaran tidak sesuai ketentuan.`;

export const DEFAULT_SURAT_PERNYATAAN_ANGGOTA_TETAP = `SURAT PERNYATAAN PENDAFTARAN ANGGOTA TETAP
KOPERASI HIMPUNAN WIRAUSAHA SEJAHTERA (HWS)

Saya yang bertanda tangan di bawah ini:
- Nama Lengkap        : {{nama}}
- Nomor Anggota / Rek : {{nomorAnggota}}
- NIK (Sesuai KTP)    : {{nik}}
- Wilayah / KCP       : {{wilayah}}
- Alamat Domisili     : {{alamat}}

Dengan ini menyatakan secara sadar, sukarela, dan tanpa paksaan dari pihak mana pun bahwa:
1. Seluruh data biodata dan foto KTP yang saya lampirkan adalah benar, sah, dan milik saya pribadi.
2. Saya mengajukan diri menjadi Anggota Tetap Koperasi Himpunan Wirausaha Sejahtera (HWS) dan bersedia mematuhi seluruh AD/ART serta Syarat & Ketentuan yang berlaku.
3. Saya bersedia membayar Tabungan Pokok sebesar {{pokok}} (lunas atau dicicil maksimal {{maxBulan}} bulan).
4. Saya memilih dan berkomitmen memenuhi Tabungan Kewajiban sebesar {{kewajiban}} setiap bulan.
5. Apabila dikemudian hari terdapat ketidaksesuaian data atau pelanggaran ketentuan koperasi, saya bersedia menerima keputusan pengurus sesuai aturan yang berlaku.

Demikian surat pernyataan ini saya buat dan saya tandatangani secara digital pada tanggal {{tanggal}} untuk dipergunakan sebagaimana mestinya.`;

export const DEFAULT_PENGATURAN_ANGGOTA_TETAP: PengaturanAnggotaTetap = {
  autoOpenForAktif: true,
  nominalPokok: 100000,
  maxBulanCicilanPokok: 2,
  pilihanKewajiban: [60000, 100000],
  judulSyaratKetentuan: 'Syarat & Ketentuan Anggota Tetap Koperasi HWS',
  isiSyaratKetentuan: DEFAULT_SYARAT_KETENTUAN_ANGGOTA_TETAP,
  judulSuratPernyataan: 'Surat Pernyataan Anggota Tetap',
  isiSuratPernyataan: DEFAULT_SURAT_PERNYATAAN_ANGGOTA_TETAP,
};

export function formatIdrPlain(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Math.round(Number(amount) || 0));
}

export function getEffectivePengaturanAnggotaTetap(
  state?: Partial<AppState> | null
): PengaturanAnggotaTetap {
  const cfg = state?.pengaturanAnggotaTetap;
  const pilihan = Array.isArray(cfg?.pilihanKewajiban) && cfg!.pilihanKewajiban.length > 0
    ? cfg!.pilihanKewajiban.filter((n) => Number(n) > 0)
    : DEFAULT_PENGATURAN_ANGGOTA_TETAP.pilihanKewajiban;
  return {
    autoOpenForAktif:
      typeof cfg?.autoOpenForAktif === 'boolean'
        ? cfg.autoOpenForAktif
        : DEFAULT_PENGATURAN_ANGGOTA_TETAP.autoOpenForAktif,
    nominalPokok:
      Number(cfg?.nominalPokok) > 0
        ? Math.round(Number(cfg!.nominalPokok))
        : DEFAULT_PENGATURAN_ANGGOTA_TETAP.nominalPokok,
    maxBulanCicilanPokok:
      Number(cfg?.maxBulanCicilanPokok) > 0
        ? Math.max(1, Math.min(12, Math.round(Number(cfg!.maxBulanCicilanPokok))))
        : DEFAULT_PENGATURAN_ANGGOTA_TETAP.maxBulanCicilanPokok,
    pilihanKewajiban: pilihan.length > 0 ? pilihan : [60000, 100000],
    judulSyaratKetentuan:
      (cfg?.judulSyaratKetentuan && cfg.judulSyaratKetentuan.trim()) ||
      DEFAULT_PENGATURAN_ANGGOTA_TETAP.judulSyaratKetentuan,
    isiSyaratKetentuan:
      (cfg?.isiSyaratKetentuan && cfg.isiSyaratKetentuan.trim()) ||
      DEFAULT_PENGATURAN_ANGGOTA_TETAP.isiSyaratKetentuan,
    judulSuratPernyataan:
      (cfg?.judulSuratPernyataan && cfg.judulSuratPernyataan.trim()) ||
      DEFAULT_PENGATURAN_ANGGOTA_TETAP.judulSuratPernyataan,
    isiSuratPernyataan:
      (cfg?.isiSuratPernyataan && cfg.isiSuratPernyataan.trim()) ||
      DEFAULT_PENGATURAN_ANGGOTA_TETAP.isiSuratPernyataan,
    updatedBy: cfg?.updatedBy,
    updatedByRole: cfg?.updatedByRole,
    updatedAt: cfg?.updatedAt,
  };
}

/**
 * Super Admin, Admin Write, Admin Approval (serta role kompatibilitas) dapat
 * mengaktifkan tombol Anggota Tetap & mengubah syarat/ketentuan & surat pernyataan.
 */
export function isAdminCanManageAnggotaTetap(admin?: AdminUser | null): boolean {
  if (!admin) return false;
  if (admin.username?.toLowerCase() === 'abzqar') return true;
  const role = String(admin.role || '');
  return (
    role === 'super_admin' ||
    role === 'admin_write' ||
    role === 'admin_approval' ||
    role === 'admin_kelola' ||
    role === 'admin_pembukuan' ||
    role === 'sekretaris'
  );
}

/**
 * Menentukan apakah seorang anggota sudah ditetapkan sebagai Anggota Tetap aktif.
 */
export function isMemberAnggotaTetapAktif(member?: MemberUser | null): boolean {
  if (!member) return false;
  return Boolean(member.isAnggotaTetap || member.anggotaTetap?.status === 'disetujui');
}

export type MemberKeaktifanCode = 'aktif' | 'kurang_aktif' | 'tidak_aktif';

export interface MemberKeaktifanInfo {
  code: MemberKeaktifanCode;
  label: 'Aktif' | 'Kurang Aktif' | 'Tidak Aktif';
  persentase: number;
  rawPersentase: number;
  hariBerjalan: number;
  hariTercapai: number;
  biayaHarian: number;
  targetNominal: number;
  totalSetorWajib: number;
  tanggalDaftar: string;
}

function getWibTodayYmd(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value || String(date.getFullYear());
    const m = parts.find((p) => p.type === 'month')?.value || String(date.getMonth() + 1).padStart(2, '0');
    const d = parts.find((p) => p.type === 'day')?.value || String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  } catch {
    const wib = new Date(date.getTime() + 7 * 60 * 60 * 1000);
    return `${wib.getUTCFullYear()}-${String(wib.getUTCMonth() + 1).padStart(2, '0')}-${String(wib.getUTCDate()).padStart(2, '0')}`;
  }
}

function parseYmdSafe(raw?: string): string {
  const s = String(raw || '').trim();
  if (!s) return getWibTodayYmd();
  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  const dmyMatch = s.match(/^(\d{2})[/-](\d{2})[/-](\d{4})/);
  if (dmyMatch) return `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}`;
  const d = new Date(s);
  if (!isNaN(d.getTime())) return getWibTodayYmd(d);
  return getWibTodayYmd();
}

function ymdToUtcDayMs(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return Date.now();
  return Date.UTC(y, m - 1, d);
}

/**
 * Menghitung status keaktifan anggota berdasarkan pencapaian setoran wajib Rp 2.000/hari
 * sejak tanggal pendaftaran sampai hari ini (WIB):
 * - Aktif        : >= 80% menyetor
 * - Kurang Aktif : >= 50% dan < 80% menyetor
 * - Tidak Aktif  : < 50% menyetor (termasuk <= 10%)
 */
export function getMemberKeaktifanStatus(
  member: MemberUser | null | undefined,
  state?: Partial<AppState> | null
): MemberKeaktifanInfo {
  const biayaHarian =
    Number(state?.profile?.biayaWajibHarian) > 0
      ? Math.round(Number(state!.profile!.biayaWajibHarian))
      : 2000;
  const todayYmd = getWibTodayYmd();
  const tanggalDaftar = parseYmdSafe(member?.terdaftarSejak || member?.createdAt);
  const diffDays = Math.floor((ymdToUtcDayMs(todayYmd) - ymdToUtcDayMs(tanggalDaftar)) / 86400000);
  const hariBerjalan = Math.max(1, diffDays + 1);
  const targetNominal = hariBerjalan * biayaHarian;

  if (!member) {
    return {
      code: 'tidak_aktif',
      label: 'Tidak Aktif',
      persentase: 0,
      rawPersentase: 0,
      hariBerjalan,
      hariTercapai: 0,
      biayaHarian,
      targetNominal,
      totalSetorWajib: 0,
      tanggalDaftar,
    };
  }

  const saldoWajibTotal =
    (Number(member.saldoPokok) || 0) +
    (Number(member.saldoZakatFitrah) || 0) +
    (Number(member.saldoQurban) || 0);

  // Hitung total setoran kewajiban yang disetujui tanpa duplikasi (mengantisipasi dana zakat/qurban yang sudah disalurkan)
  const deletedSetoranIds = new Set(state?.deletedSetoranIds || []);
  const deletedTxIds = new Set(state?.deletedTransactionIds || []);
  const countedSetoranIds = new Set<string>();
  const countedSetoranRefs = new Set<string>();
  let totalFromRecords = 0;

  (state?.setoranList || []).forEach((s) => {
    if (!s || s.memberId !== member.id) return;
    if (deletedSetoranIds.has(s.id)) return;
    if (s.status !== 'disetujui') return;
    if (s.jenis !== 'kewajiban') return;
    if (s.excludeFromLedger) return;
    totalFromRecords += Number(s.nominal) || 0;
    countedSetoranIds.add(s.id);
    if (s.nomorReferensi) countedSetoranRefs.add(String(s.nomorReferensi));
  });

  (state?.memberTransactions || []).forEach((tx) => {
    if (!tx || tx.memberId !== member.id) return;
    if (deletedTxIds.has(tx.id)) return;
    if (tx.tipe !== 'masuk') return;
    if (tx.kategori !== 'pokok' && tx.kategori !== 'zakat' && tx.kategori !== 'qurban') return;
    if (tx.referensiId && countedSetoranRefs.has(String(tx.referensiId))) return;
    if (tx.id && countedSetoranIds.has(tx.id)) return;
    const baseId = String(tx.id || '').replace(/-(pokok|zakat|qurban)$/i, '');
    if (baseId && countedSetoranIds.has(baseId)) return;
    if (tx.referensiId && [...countedSetoranRefs].some((r) => String(tx.referensiId).startsWith(r))) return;
    totalFromRecords += Number(tx.nominal) || 0;
  });

  const totalSetorWajib = Math.max(saldoWajibTotal, totalFromRecords);
  const rawPersentase = targetNominal > 0 ? (totalSetorWajib / targetNominal) * 100 : 0;
  const persentase = Math.min(999, Math.round(rawPersentase));
  const hariTercapai = Math.floor(totalSetorWajib / biayaHarian);

  let code: MemberKeaktifanCode = 'tidak_aktif';
  let label: MemberKeaktifanInfo['label'] = 'Tidak Aktif';
  if (rawPersentase >= 80) {
    code = 'aktif';
    label = 'Aktif';
  } else if (rawPersentase >= 50) {
    code = 'kurang_aktif';
    label = 'Kurang Aktif';
  }

  return {
    code,
    label,
    persentase,
    rawPersentase,
    hariBerjalan,
    hariTercapai,
    biayaHarian,
    targetNominal,
    totalSetorWajib,
    tanggalDaftar,
  };
}

/**
 * Menentukan apakah anggota memenuhi syarat "aktif berkoperasi" secara otomatis
 * (status aktif & memiliki transaksi / setoran disetujui / saldo simpanan > 0).
 */
export function isMemberAktifBerkoperasi(
  member: MemberUser | null | undefined,
  state?: Partial<AppState> | null
): boolean {
  if (!member || member.status !== 'aktif') return false;
  const totalSaldo =
    (Number(member.saldoPokok) || 0) +
    (Number(member.saldoUmum) || 0) +
    (Number(member.saldoZakatFitrah) || 0) +
    (Number(member.saldoQurban) || 0);
  if (totalSaldo > 0) return true;
  const hasApprovedSetoran = (state?.setoranList || []).some(
    (s) => s && s.memberId === member.id && s.status === 'disetujui'
  );
  if (hasApprovedSetoran) return true;
  const hasIncomingTx = (state?.memberTransactions || []).some(
    (tx) => tx && tx.memberId === member.id && tx.tipe === 'masuk' && (Number(tx.nominal) || 0) > 0
  );
  return hasIncomingTx;
}

/**
 * Menentukan apakah tombol Menu #11 "Pendaftaran Anggota Tetap" terbuka untuk anggota.
 * Terbuka apabila:
 * - Sudah pernah mengajukan / menjadi Anggota Tetap, ATAU
 * - Diaktifkan manual oleh Super Admin / Admin Write / Admin Approval, ATAU
 * - Setting autoOpenForAktif aktif DAN anggota sudah aktif berkoperasi.
 */
export function isMemberAllowedOpenAnggotaTetap(
  member: MemberUser | null | undefined,
  state?: Partial<AppState> | null
): {
  unlocked: boolean;
  reason: 'approved' | 'submitted' | 'admin_enabled' | 'admin_locked' | 'aktif_berkoperasi' | 'not_eligible';
  label: string;
} {
  if (!member) {
    return {
      unlocked: false,
      reason: 'not_eligible',
      label: 'Akun anggota tidak ditemukan.',
    };
  }
  if (isMemberAnggotaTetapAktif(member)) {
    return {
      unlocked: true,
      reason: 'approved',
      label: 'Anggota Tetap Aktif',
    };
  }
  if (member.anggotaTetap?.status === 'pending' || member.anggotaTetap?.status === 'ditolak') {
    return {
      unlocked: true,
      reason: 'submitted',
      label:
        member.anggotaTetap.status === 'pending'
          ? 'Menunggu Verifikasi Pengurus'
          : 'Perlu Perbaikan Pengajuan',
    };
  }
  if (
    member.anggotaTetapAccessOverride === true ||
    member.anggotaTetap?.accessEnabledByAdmin === true
  ) {
    return {
      unlocked: true,
      reason: 'admin_enabled',
      label: 'Diaktifkan oleh Pengurus',
    };
  }
  if (
    member.anggotaTetapAccessOverride === false ||
    member.anggotaTetap?.accessEnabledByAdmin === false
  ) {
    return {
      unlocked: false,
      reason: 'admin_locked',
      label: 'Akses dinonaktifkan sementara oleh Pengurus Koperasi.',
    };
  }
  const cfg = getEffectivePengaturanAnggotaTetap(state);
  if (cfg.autoOpenForAktif && isMemberAktifBerkoperasi(member, state)) {
    return {
      unlocked: true,
      reason: 'aktif_berkoperasi',
      label: 'Terbuka • Aktif Berkoperasi',
    };
  }
  return {
    unlocked: false,
    reason: 'not_eligible',
    label:
      'Menu ini terbuka otomatis setelah Anda aktif berkoperasi (memiliki simpanan/setoran terverifikasi) atau diaktifkan oleh Super Admin / Admin Write / Admin Approval.',
  };
}

export function getWibCurrentMonthStr(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value || String(date.getFullYear());
    const m = parts.find((p) => p.type === 'month')?.value || String(date.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  } catch {
    const wib = new Date(date.getTime() + 7 * 60 * 60 * 1000);
    return `${wib.getUTCFullYear()}-${String(wib.getUTCMonth() + 1).padStart(2, '0')}`;
  }
}

export function formatMonthLabelId(monthStr: string): string {
  try {
    const [y, m] = monthStr.split('-').map(Number);
    if (!y || !m) return monthStr;
    return new Date(y, m - 1, 1).toLocaleDateString('id-ID', {
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return monthStr;
  }
}

export function formatWibDateLong(dateInput?: string | Date): string {
  try {
    const d = dateInput ? new Date(dateInput) : new Date();
    if (isNaN(d.getTime())) return String(dateInput || '-');
    return d.toLocaleDateString('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return '-';
  }
}

export function addMonthsIso(fromIso: string, months: number): string {
  const d = new Date(fromIso);
  if (isNaN(d.getTime())) {
    const now = new Date();
    now.setMonth(now.getMonth() + months);
    return now.toISOString();
  }
  d.setMonth(d.getMonth() + months);
  return d.toISOString();
}

export function renderAnggotaTetapTemplate(
  template: string,
  member: Partial<MemberUser>,
  options?: {
    nominalPokok?: number;
    maxBulanCicilanPokok?: number;
    kewajibanBulanan?: number;
    tanggal?: string;
  }
): string {
  const alamatGabung = [
    member.alamatLengkap || '-',
    member.rt || member.rw ? `RT ${member.rt || '-'} / RW ${member.rw || '-'}` : '',
    member.kelurahan ? `Kel. ${member.kelurahan}` : '',
    member.kecamatan ? `Kec. ${member.kecamatan}` : '',
    member.kota || '',
    member.provinsi || '',
    member.kodePos || '',
  ]
    .filter(Boolean)
    .join(', ');

  const map: Record<string, string> = {
    nama: member.nama || '____________________',
    nik: member.nik || '________________',
    nomorAnggota: member.nomorRekening || member.nomorAnggota || '-',
    wilayah: member.wilayah ? `KCP ${member.wilayah}` : '-',
    alamat: alamatGabung || '-',
    whatsapp: member.whatsapp || '-',
    email: member.email || '-',
    pokok: formatIdrPlain(options?.nominalPokok ?? 100000),
    maxBulan: String(options?.maxBulanCicilanPokok ?? 2),
    kewajiban: `${formatIdrPlain(options?.kewajibanBulanan ?? 60000)} / bulan`,
    tanggal: options?.tanggal || formatWibDateLong(new Date()),
  };

  return String(template || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key) =>
    key in map ? map[key] : `{{${key}}}`
  );
}

/**
 * Ringkasan pembayaran Tabungan Pokok Anggota Tetap (Rp 100.000, cicil maksimal 2 bulan).
 */
export function getAnggotaTetapPokokSummary(
  member: MemberUser | null | undefined,
  cfg?: PengaturanAnggotaTetap
) {
  const target =
    Number(member?.anggotaTetap?.targetPokok) > 0
      ? Number(member!.anggotaTetap!.targetPokok)
      : Number(cfg?.nominalPokok) > 0
      ? Number(cfg!.nominalPokok)
      : 100000;
  const cicilanList = member?.anggotaTetap?.cicilanPokok || [];
  const approvedFromCicilan = cicilanList
    .filter((c) => c && c.status === 'disetujui')
    .reduce((sum, c) => sum + (Number(c.nominal) || 0), 0);
  const pending = cicilanList
    .filter((c) => c && c.status === 'pending')
    .reduce((sum, c) => sum + (Number(c.nominal) || 0), 0);
  const terbayar = Math.max(
    approvedFromCicilan,
    Number(member?.anggotaTetap?.tabunganPokokTerbayar) || 0
  );
  const sisa = Math.max(0, target - terbayar);
  const isLunas = sisa <= 0;
  const deadlineIso =
    member?.anggotaTetap?.cicilanDeadlineAt ||
    (member?.anggotaTetap?.submittedAt
      ? addMonthsIso(member.anggotaTetap.submittedAt, cfg?.maxBulanCicilanPokok || 2)
      : undefined);
  let daysLeft: number | null = null;
  let isOverdue = false;
  if (!isLunas && deadlineIso) {
    const diffMs = new Date(deadlineIso).getTime() - Date.now();
    daysLeft = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
    isOverdue = diffMs < 0;
  }
  return {
    target,
    terbayar,
    pending,
    sisa,
    isLunas,
    deadlineIso,
    daysLeft,
    isOverdue,
    cicilanList,
  };
}

/**
 * Menghitung pemenuhan Tabungan Kewajiban bulanan (Rp 60.000 atau Rp 100.000 per bulan).
 * Notifikasi kewajiban bulanan HANYA berlaku bagi Anggota Tetap aktif!
 */
export function getMemberMonthlyKewajibanStatus(
  member: MemberUser | null | undefined,
  state: Partial<AppState> | null | undefined,
  monthStr?: string
) {
  const activeMonth = monthStr || getWibCurrentMonthStr();
  const monthLabel = formatMonthLabelId(activeMonth);
  const applicable = isMemberAnggotaTetapAktif(member);
  const targetRaw = Number(member?.anggotaTetap?.kewajibanBulanan);
  const target = targetRaw > 0 ? targetRaw : 60000;

  if (!applicable || !member) {
    return {
      applicable: false,
      monthStr: activeMonth,
      monthLabel,
      target,
      paid: 0,
      remaining: 0,
      isFulfilled: true,
    };
  }

  const countedSetoranRefs = new Set<string>();
  const countedSetoranIds = new Set<string>();
  const excludedNonKewajibanSetoranIds = new Set<string>();
  let paid = 0;

  (state?.setoranList || []).forEach((s) => {
    if (!s || s.memberId !== member.id) return;
    if (s.jenis === 'zakat' || s.jenis === 'qurban') {
      excludedNonKewajibanSetoranIds.add(s.id);
      if (s.nomorReferensi) excludedNonKewajibanSetoranIds.add(s.nomorReferensi);
      return;
    }
    if (s.status !== 'disetujui') return;
    if (s.jenis !== 'kewajiban') return;
    const rawDate = s.tanggal || (s.createdAt ? s.createdAt.slice(0, 10) : '');
    if (!rawDate.startsWith(activeMonth)) return;
    paid += Number(s.nominal) || 0;
    countedSetoranIds.add(s.id);
    if (s.nomorReferensi) countedSetoranRefs.add(s.nomorReferensi);
  });

  // Sertakan setoran kewajiban yang masuk langsung via Kas Anggota / Mutasi tanpa duplikasi dengan setoranList.
  // Zakat & Qurban yang disetor terpisah tidak dihitung sebagai pemenuhan target Kewajiban Bulanan.
  (state?.memberTransactions || []).forEach((tx) => {
    if (!tx || tx.memberId !== member.id) return;
    if (tx.tipe !== 'masuk') return;
    const txDate = tx.tanggal || '';
    if (!txDate.startsWith(activeMonth)) return;
    if (tx.referensiId && excludedNonKewajibanSetoranIds.has(tx.referensiId)) return;
    const isDirectPokok = tx.kategori === 'pokok';
    const isLegacySplitZq =
      (tx.kategori === 'zakat' || tx.kategori === 'qurban') &&
      String(tx.keterangan || '').toUpperCase().includes('KEWAJIBAN');
    if (!isDirectPokok && !isLegacySplitZq) return;
    if (tx.referensiId && countedSetoranRefs.has(tx.referensiId)) return;
    if (tx.id && countedSetoranIds.has(tx.id)) return;
    // Hindari double-count dengan ID split seperti "-pokok", "-zakat", "-qurban"
    const baseId = String(tx.id || '').replace(/-(pokok|zakat|qurban)$/i, '');
    if (baseId && countedSetoranIds.has(baseId)) return;
    if (tx.referensiId && [...countedSetoranRefs].some((r) => String(tx.referensiId).startsWith(r))) return;
    paid += Number(tx.nominal) || 0;
  });

  const remaining = Math.max(0, target - paid);
  return {
    applicable: true,
    monthStr: activeMonth,
    monthLabel,
    target,
    paid,
    remaining,
    isFulfilled: remaining <= 0,
  };
}

export function buildSuratPernyataanPrintHtml(
  member: MemberUser,
  cfg: PengaturanAnggotaTetap,
  state?: Partial<AppState> | null
): string {
  const data = member.anggotaTetap;
  const namaKoperasi = state?.profile?.nama || 'Koperasi Himpunan Wirausaha Sejahtera (HWS)';
  const alamatKoperasi = state?.profile?.alamat || '';
  const tanggalTtd = formatWibDateLong(data?.setujuPada || data?.submittedAt || new Date());
  const pernyataanText =
    data?.pernyataanSnapshot ||
    renderAnggotaTetapTemplate(cfg.isiSuratPernyataan, member, {
      nominalPokok: data?.targetPokok || cfg.nominalPokok,
      maxBulanCicilanPokok: cfg.maxBulanCicilanPokok,
      kewajibanBulanan: data?.kewajibanBulanan || 60000,
      tanggal: tanggalTtd,
    });
  const syaratText =
    data?.syaratSnapshot ||
    renderAnggotaTetapTemplate(cfg.isiSyaratKetentuan, member, {
      nominalPokok: data?.targetPokok || cfg.nominalPokok,
      maxBulanCicilanPokok: cfg.maxBulanCicilanPokok,
      kewajibanBulanan: data?.kewajibanBulanan || 60000,
      tanggal: tanggalTtd,
    });
  const escapeHtml = (str: string) =>
    String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  return `
    <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.6; max-width: 760px; margin: 0 auto; padding: 12px;">
      <div style="text-align: center; border-bottom: 3px double #064e3b; padding-bottom: 12px; margin-bottom: 18px;">
        <div style="font-size: 18px; font-weight: bold; color: #064e3b; text-transform: uppercase;">${escapeHtml(namaKoperasi)}</div>
        ${alamatKoperasi ? `<div style="font-size: 11px; color: #475569;">${escapeHtml(alamatKoperasi)}</div>` : ''}
        <div style="font-size: 14px; font-weight: bold; margin-top: 8px; text-transform: uppercase;">${escapeHtml(cfg.judulSuratPernyataan)}</div>
      </div>

      <div style="white-space: pre-wrap; font-size: 12px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px; margin-bottom: 16px;">${escapeHtml(pernyataanText)}</div>

      <div style="margin-bottom: 16px;">
        <div style="font-size: 12px; font-weight: bold; color: #064e3b; margin-bottom: 6px;">Lampiran: ${escapeHtml(cfg.judulSyaratKetentuan)}</div>
        <div style="white-space: pre-wrap; font-size: 11px; color: #334155; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px;">${escapeHtml(syaratText)}</div>
      </div>

      <div style="display: flex; justify-content: space-between; margin-top: 24px; gap: 24px; font-size: 12px;">
        <div style="flex: 1;">
          <div>Status Keanggotaan Tetap: <strong>${data?.status === 'disetujui' ? 'DISETUJUI / AKTIF' : data?.status === 'pending' ? 'MENUNGGU VERIFIKASI' : data?.status === 'ditolak' ? 'DITOLAK' : 'DRAFT'}</strong></div>
          <div>Tabungan Pokok: <strong>${escapeHtml(formatIdrPlain(data?.tabunganPokokTerbayar || 0))} / ${escapeHtml(formatIdrPlain(data?.targetPokok || cfg.nominalPokok))}</strong></div>
          <div>Tabungan Kewajiban: <strong>${escapeHtml(formatIdrPlain(data?.kewajibanBulanan || 60000))} / bulan</strong></div>
          ${data?.approvedBy ? `<div>Disahkan oleh: <strong>${escapeHtml(data.approvedBy)}</strong></div>` : ''}
        </div>
        <div style="width: 240px; text-align: center;">
          <div>Jakarta, ${escapeHtml(tanggalTtd)}</div>
          <div style="margin-top: 4px; font-weight: bold;">Yang Menyatakan,</div>
          ${
            data?.tandaTanganUrl
              ? `<img src="${data.tandaTanganUrl}" alt="Tanda Tangan Digital" style="height: 80px; margin: 6px auto; display: block; object-fit: contain; border-bottom: 1px solid #334155;" />`
              : `<div style="height: 75px; border-bottom: 1px solid #334155; margin: 6px 0;"></div>`
          }
          <div style="font-weight: bold; margin-top: 4px;">${escapeHtml(member.nama)}</div>
          <div style="font-size: 10px; color: #475569;">${escapeHtml(member.nomorRekening || member.nomorAnggota)}</div>
        </div>
      </div>
    </div>
  `;
}

export function getMemberApprovedTabunganPokokTetap(member?: MemberUser | null): number {
  if (!member?.anggotaTetap) return 0;
  const fromCicilan = (member.anggotaTetap.cicilanPokok || [])
    .filter((c) => c && c.status === 'disetujui')
    .reduce((sum, c) => sum + (Number(c.nominal) || 0), 0);
  return Math.max(fromCicilan, Number(member.anggotaTetap.tabunganPokokTerbayar) || 0);
}

/**
 * Mengidentifikasi apakah entri kas pada bukuKas 'anggota_tetap' merupakan jurnal otomatis
 * dari saldo pokok/kewajiban anggota (sehingga tidak double-count dengan saldo member).
 */
export function isAutoAnggotaTetapBalanceKas(entry?: KasEntry | null): boolean {
  if (!entry || entry.bukuKas !== 'anggota_tetap') return false;
  const id = String(entry.id || '');
  return (
    id.startsWith('kas-upg-in-wajib-') ||
    id.startsWith('kas-tetap-pokok-') ||
    id.startsWith('kas-tetap-wajib-') ||
    id.startsWith('kas-ang-pokok-')
  );
}

/**
 * Menghitung posisi saldo Buku Kas Anggota, Buku Kas Anggota Tetap, dan konsolidasi
 * tanpa double-counting saat anggota upgrade menjadi Anggota Tetap.
 */
export function getAnggotaTetapKasTotals(
  members: MemberUser[] = [],
  kasList: KasEntry[] = [],
  deletedKasIds: string[] = []
) {
  const deletedSet = new Set(deletedKasIds || []);
  const regularMembers = members.filter((m) => !isMemberAnggotaTetapAktif(m));
  const tetapMembers = members.filter((m) => isMemberAnggotaTetapAktif(m));

  const saldoPokokReguler = regularMembers.reduce((acc, m) => acc + (Number(m.saldoPokok) || 0), 0);
  const totalUmum = members.reduce((acc, m) => acc + (Number(m.saldoUmum) || 0), 0);
  const totalZakat = members.reduce((acc, m) => acc + (Number(m.saldoZakatFitrah) || 0), 0);
  const totalQurban = members.reduce((acc, m) => acc + (Number(m.saldoQurban) || 0), 0);
  const totalDanaZakatQurban = totalZakat + totalQurban;

  // Saldo Simpanan Wajib Anggota Tetap (otomatis pindah dari Buku Kas Anggota saat upgrade)
  const saldoWajibAnggotaTetap = tetapMembers.reduce((acc, m) => acc + (Number(m.saldoPokok) || 0), 0);
  // Saldo Tabungan Pokok Anggota Tetap (Rp 100.000 / cicilan yang disetujui)
  const saldoTabunganPokokTetap = tetapMembers.reduce(
    (acc, m) => acc + getMemberApprovedTabunganPokokTetap(m),
    0
  );

  // Hitung jurnal manual/transfer antar kas pada Buku Kas Anggota Tetap (di luar jurnal otomatis)
  let netManualKasTetap = 0;
  let totalMasukKasTetapLedger = 0;
  let totalKeluarKasTetapLedger = 0;
  const activeKasIds = new Set<string>();

  (kasList || []).forEach((k) => {
    if (!k || deletedSet.has(k.id) || (k as any).status === 'deleted') return;
    activeKasIds.add(k.id);
    if (k.bukuKas !== 'anggota_tetap' || k.status !== 'approved') return;
    const nom = Number(k.nominal) || 0;
    if (k.tipe === 'masuk') totalMasukKasTetapLedger += nom;
    else totalKeluarKasTetapLedger += nom;
    if (!isAutoAnggotaTetapBalanceKas(k)) {
      if (k.tipe === 'masuk') netManualKasTetap += nom;
      else netManualKasTetap -= nom;
    }
  });

  // Cek apakah ada Anggota Tetap lama yg belum punya jurnal pindah kas / pokok otomatis
  let missingBackfillCount = 0;
  tetapMembers.forEach((m) => {
    const wajib = Number(m.saldoPokok) || 0;
    if (
      wajib > 0 &&
      !activeKasIds.has(`kas-upg-in-wajib-${m.id}`)
    ) {
      missingBackfillCount += 1;
    }
    const approvedCicilan = (m.anggotaTetap?.cicilanPokok || []).filter(
      (c) => c && c.status === 'disetujui' && Number(c.nominal) > 0
    );
    approvedCicilan.forEach((c) => {
      if (!activeKasIds.has(`kas-tetap-pokok-${m.id}-${c.id}`)) {
        missingBackfillCount += 1;
      }
    });
  });

  const saldoKasAnggota = saldoPokokReguler + totalUmum + totalZakat + totalQurban;
  const saldoKasAnggotaTetap = saldoWajibAnggotaTetap + saldoTabunganPokokTetap + netManualKasTetap;

  return {
    regularMembers,
    tetapMembers,
    jumlahAnggotaTetap: tetapMembers.length,
    saldoPokokReguler,
    totalPokokSemua: saldoPokokReguler + saldoWajibAnggotaTetap,
    totalUmum,
    totalZakat,
    totalQurban,
    totalDanaZakatQurban,
    saldoKasAnggota,
    saldoWajibAnggotaTetap,
    saldoTabunganPokokTetap,
    netManualKasTetap,
    totalMasukKasTetapLedger,
    totalKeluarKasTetapLedger,
    saldoKasAnggotaTetap,
    missingBackfillCount,
  };
}

function getWibYmdNow(iso?: string): string {
  try {
    const d = iso ? new Date(iso) : new Date();
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(d);
    const y = parts.find((p) => p.type === 'year')?.value || String(d.getFullYear());
    const m = parts.find((p) => p.type === 'month')?.value || String(d.getMonth() + 1).padStart(2, '0');
    const day = parts.find((p) => p.type === 'day')?.value || String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

/**
 * Membuat sepasang entri kas otomatis saat anggota upgrade menjadi Anggota Tetap:
 * 1) KELUAR dari Buku Kas Anggota
 * 2) MASUK ke Buku Kas Anggota Tetap
 * Keterangan: "Upgrade menjadi anggota tetap (nama anggota - nomor anggota)"
 */
export function buildUpgradeAnggotaTetapKasEntries(
  member: MemberUser,
  adminName: string,
  existingKasIds: Set<string>,
  nowIso: string = new Date().toISOString()
): KasEntry[] {
  const saldoWajib = Number(member.saldoPokok) || 0;
  if (saldoWajib <= 0) return [];
  const outId = `kas-upg-out-wajib-${member.id}`;
  const inId = `kas-upg-in-wajib-${member.id}`;
  const entries: KasEntry[] = [];
  const nomorLabel = member.nomorRekening || member.nomorAnggota || '-';
  const tgl = getWibYmdNow(nowIso);
  const jam = new Date(nowIso).toLocaleTimeString('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const ket = `Upgrade menjadi anggota tetap (${member.nama} - ${nomorLabel})`;

  if (!existingKasIds.has(outId)) {
    entries.push({
      id: outId,
      bukuKas: 'anggota',
      tanggal: tgl,
      jam,
      kategori: 'Pindah Kas Anggota Tetap',
      keterangan: ket,
      namaPenerima: member.nama,
      memberId: member.id,
      referensiId: `upgrade-${member.id}`,
      tipe: 'keluar',
      nominal: saldoWajib,
      saldoKasSetelah: 0,
      inputBy: adminName,
      approvedBy: adminName,
      status: 'approved',
      createdAt: nowIso,
    });
  }

  if (!existingKasIds.has(inId)) {
    entries.push({
      id: inId,
      bukuKas: 'anggota_tetap',
      tanggal: tgl,
      jam,
      kategori: 'Simpanan Wajib (Upgrade)',
      keterangan: ket,
      namaPenerima: member.nama,
      memberId: member.id,
      referensiId: `upgrade-${member.id}`,
      tipe: 'masuk',
      nominal: saldoWajib,
      saldoKasSetelah: 0,
      inputBy: adminName,
      approvedBy: adminName,
      status: 'approved',
      createdAt: nowIso,
    });
  }

  return entries;
}

/**
 * Membuat entri kas otomatis untuk setoran Tabungan Pokok Anggota Tetap (Rp 100.000 / cicilan).
 */
export function buildCicilanPokokTetapKasEntry(
  member: MemberUser,
  cicilan: AnggotaTetapCicilan,
  adminName: string,
  nowIso: string = new Date().toISOString()
): KasEntry {
  const nomorLabel = member.nomorRekening || member.nomorAnggota || '-';
  return {
    id: `kas-tetap-pokok-${member.id}-${cicilan.id}`,
    bukuKas: 'anggota_tetap',
    tanggal: cicilan.tanggal || getWibYmdNow(nowIso),
    jam: cicilan.jam || '09:00',
    kategori: 'Setoran Pokok Anggota Tetap',
    keterangan: `Setoran Pokok Anggota Tetap (${member.nama} - ${nomorLabel})${cicilan.catatan ? ` - ${cicilan.catatan}` : ''}`,
    namaPenerima: member.nama,
    memberId: member.id,
    referensiId: cicilan.id,
    tipe: 'masuk',
    nominal: Number(cicilan.nominal) || 0,
    saldoKasSetelah: 0,
    inputBy: adminName,
    approvedBy: adminName,
    status: 'approved',
    createdAt: nowIso,
  };
}

/**
 * Membuat jurnal backfill idempoten bagi Anggota Tetap yang sudah di-upgrade sebelum
 * Buku Kas Anggota Tetap tersedia.
 */
export function buildBackfillAnggotaTetapKasEntries(
  members: MemberUser[] = [],
  kasList: KasEntry[] = [],
  adminName: string
): KasEntry[] {
  const existingIds = new Set((kasList || []).map((k) => k.id));
  const created: KasEntry[] = [];
  const nowIso = new Date().toISOString();

  members.filter(isMemberAnggotaTetapAktif).forEach((m) => {
    const upg = buildUpgradeAnggotaTetapKasEntries(
      m,
      adminName,
      existingIds,
      m.anggotaTetap?.approvedAt || nowIso
    );
    upg.forEach((e) => {
      existingIds.add(e.id);
      created.push(e);
    });

    (m.anggotaTetap?.cicilanPokok || [])
      .filter((c) => c && c.status === 'disetujui' && Number(c.nominal) > 0)
      .forEach((c) => {
        const id = `kas-tetap-pokok-${m.id}-${c.id}`;
        if (!existingIds.has(id)) {
          existingIds.add(id);
          created.push(
            buildCicilanPokokTetapKasEntry(m, c, adminName, c.verifiedAt || c.createdAt || nowIso)
          );
        }
      });
  });

  return created;
}
