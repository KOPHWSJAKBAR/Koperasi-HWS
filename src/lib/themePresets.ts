import { UserThemePreference } from '../types';

export interface ThemePresetItem {
  id: string;
  number: number;
  name: string;
  shortName: string;
  mood: string;
  description: string;
  color60: string;
  name60: string;
  usage60: string;
  color30: string;
  name30: string;
  usage30: string;
  color10: string;
  name10: string;
  usage10: string;
  isDark: boolean;
}

export const DEFAULT_THEME_PREFERENCE: UserThemePreference = {
  presetId: 'default',
  color60: '#F4F8F6',
  color30: '#FFFFFF',
  color10: '#072A21',
  backgroundImageUrl: '',
  backgroundOpacity: 35,
};

export const THEME_PRESETS: ThemePresetItem[] = [
  {
    id: 'theme-1',
    number: 1,
    name: 'Oat Milk & Warm Pewter',
    shortName: 'Oat Milk',
    mood: 'Terang, Hangat & Minimalis',
    description: 'Cocok untuk catatan, jurnal, atau tampilan hangat minimalis.',
    color60: '#F6F4EF',
    name60: 'Oat Cream',
    usage60: 'Latar belakang utama layar',
    color30: '#E4DFD7',
    name30: 'Warm Pewter',
    usage30: 'Kartu konten & panel',
    color10: '#9E6352',
    name10: 'Muted Terracotta',
    usage10: 'Tombol utama & ikon aktif',
    isDark: false,
  },
  {
    id: 'theme-2',
    number: 2,
    name: 'Pale Linen & Soft Olive',
    shortName: 'Pale Linen',
    mood: 'Terang, Alami & Tenang',
    description: 'Nuansa lembut alami yang menenangkan saat mengelola data.',
    color60: '#F5F6F2',
    name60: 'Pale Linen',
    usage60: 'Kanvas utama aplikasi',
    color30: '#E0E5DC',
    name30: 'Misty Sage',
    usage30: 'Panel pengaturan & kartu ringkasan',
    color10: '#4F6A52',
    name10: 'Deep Moss Slate',
    usage10: 'Tombol submit & indikator progress',
    isDark: false,
  },
  {
    id: 'theme-3',
    number: 3,
    name: 'Frost Gray & Steel Indigo',
    shortName: 'Frost Gray',
    mood: 'Terang, Bersih & Terstruktur',
    description: 'Bersih dan rapi untuk manajemen operasional & dashboard tim.',
    color60: '#F3F5F8',
    name60: 'Frost Gray',
    usage60: 'Latar belakang halaman',
    color30: '#DCE2EA',
    name30: 'Cool Mist',
    usage30: 'Kolom papan tugas & header kartu',
    color10: '#4A5D82',
    name10: 'Soft Indigo',
    usage10: 'Tombol aksi & badge prioritas',
    isDark: false,
  },
  {
    id: 'theme-4',
    number: 4,
    name: 'Warm Sand & Soft Espresso',
    shortName: 'Warm Sand',
    mood: 'Terang, Berwibawa & Lembut',
    description: 'Elegan dan berwibawa untuk membaca laporan dan mengelola profil.',
    color60: '#F7F3EC',
    name60: 'Warm Sand',
    usage60: 'Latar belakang utama',
    color30: '#E6DEC8',
    name30: 'Latte Mist',
    usage30: 'Kartu profil & area ringkasan',
    color10: '#5C4738',
    name10: 'Soft Espresso',
    usage10: 'Tombol aksi & tab terpilih',
    isDark: false,
  },
  {
    id: 'theme-5',
    number: 5,
    name: 'Powder Mist & Muted Plum',
    shortName: 'Powder Mist',
    mood: 'Terang, Halus & Berkelas',
    description: 'Halus namun tetap profesional untuk kotak informasi & layanan.',
    color60: '#F8F5F7',
    name60: 'Powder Mist',
    usage60: 'Latar belakang utama',
    color30: '#E7E0E6',
    name30: 'Soft Mauve Gray',
    usage30: 'Kartu kategori & kotak informasi',
    color10: '#73546B',
    name10: 'Muted Plum',
    usage10: 'Tombol utama & sorotan',
    isDark: false,
  },
  {
    id: 'theme-6',
    number: 6,
    name: 'Ice Blue Mist & Slate Teal',
    shortName: 'Ice Mist',
    mood: 'Terang, Segar & Profesional',
    description: 'Segar dan terpercaya untuk pencatatan keuangan & statistik.',
    color60: '#F2F6F7',
    name60: 'Ice Mist',
    usage60: 'Latar belakang kanvas',
    color30: '#D9E4E8',
    name30: 'Pale Aqua Gray',
    usage30: 'Kartu jadwal & container metrik',
    color10: '#386973',
    name10: 'Slate Teal',
    usage10: 'Tombol konfirmasi & grafik utama',
    isDark: false,
  },
  {
    id: 'theme-7',
    number: 7,
    name: 'Soft Slate Dark & Muted Copper',
    shortName: 'Slate Copper',
    mood: 'Gelap, Hangat & Mewah',
    description: 'Dark mode eksekutif dengan sentuhan tembaga yang tidak kaku.',
    color60: '#17191E',
    name60: 'Soft Slate Dark',
    usage60: 'Latar belakang utama dark mode',
    color30: '#232730',
    name30: 'Charcoal Surface',
    usage30: 'Kartu aset & panel navigasi',
    color10: '#C48B69',
    name10: 'Muted Copper',
    usage10: 'Tombol CTA & nilai sorotan',
    isDark: true,
  },
  {
    id: 'theme-8',
    number: 8,
    name: 'Midnight Gray & Dusty Lavender',
    shortName: 'Midnight',
    mood: 'Gelap, Tenang & Modern',
    description: 'Suasana malam yang kalem, modern, dan nyaman di mata.',
    color60: '#16171D',
    name60: 'Midnight Gray',
    usage60: 'Latar belakang layar',
    color30: '#22252E',
    name30: 'Deep Ash',
    usage30: 'Card proyek & menu samping',
    color10: '#9A8FB8',
    name10: 'Dusty Lavender',
    usage10: 'Tombol aksi & indikator aktif',
    isDark: true,
  },
  {
    id: 'theme-9',
    number: 9,
    name: 'Warm Carbon & Sage Mist',
    shortName: 'Warm Carbon',
    mood: 'Gelap, Seimbang & Nyaman',
    description: 'Nyaman untuk membaca dokumen dan transaksi jangka panjang.',
    color60: '#191A18',
    name60: 'Warm Carbon',
    usage60: 'Latar belakang utama',
    color30: '#252824',
    name30: 'Olive Charcoal',
    usage30: 'Kartu tugas & modal',
    color10: '#86A88E',
    name10: 'Soft Sage',
    usage10: 'Tombol selesai/aksi & progress',
    isDark: true,
  },
  {
    id: 'theme-10',
    number: 10,
    name: 'Deep Navy Slate & Soft Sand',
    shortName: 'Navy Slate',
    mood: 'Gelap, Klasik & Profesional',
    description: 'Nuansa analitik enterprise dan dashboard pelaporan yang elegan.',
    color60: '#141A24',
    name60: 'Deep Navy Slate',
    usage60: 'Latar belakang utama dark mode',
    color30: '#1F2836',
    name30: 'Muted Slate Blue',
    usage30: 'Kartu statistik & tabel data',
    color10: '#CBB68A',
    name10: 'Soft Sand Gold',
    usage10: 'Tombol utama & sorotan metrik',
    isDark: true,
  },
  {
    id: 'theme-11',
    number: 11,
    name: 'Soft Rose & Muted Berry',
    shortName: 'Soft Rose',
    mood: 'Romantis & Feminin Elegan',
    description: 'Hangat dan dewasa dengan aksen berry yang lembut.',
    color60: '#FAF4F5',
    name60: 'Soft Blush Ivory',
    usage60: 'Latar belakang utama aplikasi',
    color30: '#EEDCE0',
    name30: 'Dusty Rose Mist',
    usage30: 'Kartu profil & bar navigasi',
    color10: '#8F4F63',
    name10: 'Muted Berry Wine',
    usage10: 'Tombol utama & ikon favorit',
    isDark: false,
  },
  {
    id: 'theme-12',
    number: 12,
    name: 'Peach Cream & Sweet Coral',
    shortName: 'Peach Cream',
    mood: 'Lucu, Ceria & Lembut',
    description: 'Ramah, cerah, dan menyenangkan untuk aktivitas harian.',
    color60: '#FCF6F2',
    name60: 'Warm Peach Milk',
    usage60: 'Kanvas utama layar',
    color30: '#F2E2D8',
    name30: 'Soft Apricot Gray',
    usage30: 'Kartu tugas & container',
    color10: '#C97362',
    name10: 'Soft Coral Clay',
    usage10: 'Tombol aksi & badge pencapaian',
    isDark: false,
  },
  {
    id: 'theme-13',
    number: 13,
    name: 'Lavender Cloud & Dusty Lilac',
    shortName: 'Lavender',
    mood: 'Romantis Tenang & Feminin',
    description: 'Nuansa lavender lembut yang menenangkan fokus kerja.',
    color60: '#F7F5FA',
    name60: 'Lavender Cream',
    usage60: 'Latar belakang utama',
    color30: '#E4DFEE',
    name30: 'Misty Lilac Gray',
    usage30: 'Kartu konten & panel menu',
    color10: '#6E588A',
    name10: 'Muted Orchid Slate',
    usage10: 'Tombol CTA & tab aktif',
    isDark: false,
  },
  {
    id: 'theme-14',
    number: 14,
    name: 'Vanilla Milk & Caramel Rose',
    shortName: 'Vanilla Milk',
    mood: 'Lucu Manis & Profesional',
    description: 'Krem vanila hangat berpadu manis dengan aksen karamel rose.',
    color60: '#FAF6F0',
    name60: 'Vanilla Cream',
    usage60: 'Latar belakang utama',
    color30: '#EDE2D5',
    name30: 'Almond Bisque',
    usage30: 'Kartu katalog & kotak detail',
    color10: '#A8645B',
    name10: 'Warm Rose Clay',
    usage10: 'Tombol simpan & sorotan angka',
    isDark: false,
  },
  {
    id: 'theme-15',
    number: 15,
    name: 'Cotton Pink & Mauve Taupe',
    shortName: 'Cotton Pink',
    mood: 'Feminin Lembut & Berkelas',
    description: 'Sentuhan pastel lembut yang tetap terlihat berkelas.',
    color60: '#FAF5F6',
    name60: 'Porcelain Petal',
    usage60: 'Kanvas utama aplikasi',
    color30: '#E8DCDF',
    name30: 'Soft Taupe Pink',
    usage30: 'Card jadwal & info panel',
    color10: '#7D5668',
    name10: 'Mauve Plum',
    usage10: 'Tombol utama & status terpilih',
    isDark: false,
  },
  {
    id: 'theme-16',
    number: 16,
    name: 'Mint Dew & Soft Strawberry',
    shortName: 'Mint Dew',
    mood: 'Lucu Segar & Ramah',
    description: 'Perpaduan segar daun mint dan strawberry lembut.',
    color60: '#F5F8F6',
    name60: 'Dewy Cream',
    usage60: 'Latar belakang halaman',
    color30: '#DFECE5',
    name30: 'Pale Mint Mist',
    usage30: 'Kartu progres & kotak tips',
    color10: '#BD6476',
    name10: 'Soft Berry Rose',
    usage10: 'Tombol sorotan & ikon notifikasi',
    isDark: false,
  },
  {
    id: 'theme-17',
    number: 17,
    name: 'Velvet Plum & Champagne Rose',
    shortName: 'Velvet Plum',
    mood: 'Gelap Romantis & Mewah',
    description: 'Soft dark mode mewah dengan aksen rose gold champagne.',
    color60: '#1C171B',
    name60: 'Velvet Night Plum',
    usage60: 'Latar belakang utama dark mode',
    color30: '#2B2229',
    name30: 'Deep Wine Charcoal',
    usage30: 'Kartu & menu navigasi',
    color10: '#D49A9A',
    name10: 'Soft Rose Gold',
    usage10: 'Tombol utama & ikon sorotan',
    isDark: true,
  },
  {
    id: 'theme-18',
    number: 18,
    name: 'Twilight Mauve & Soft Peach',
    shortName: 'Twilight',
    mood: 'Gelap Lucu & Hangat',
    description: 'Tema gelap bernuansa manis-tenang yang ramah di mata malam hari.',
    color60: '#1A1718',
    name60: 'Twilight Cocoa',
    usage60: 'Latar belakang kanvas dark mode',
    color30: '#292325',
    name30: 'Muted Cocoa Gray',
    usage30: 'Card aktivitas & panel modal',
    color10: '#DBA084',
    name10: 'Warm Peach Glow',
    usage10: 'Tombol aksi & indikator aktif',
    isDark: true,
  },
  {
    id: 'theme-19',
    number: 19,
    name: 'Nocturne Berry & Dusty Lilac',
    shortName: 'Nocturne',
    mood: 'Gelap Feminin & Misterius Lembut',
    description: 'Gelap plum anggun dengan sorotan lilac yang kalem.',
    color60: '#17141C',
    name60: 'Nocturne Eggplant',
    usage60: 'Latar belakang utama dark mode',
    color30: '#241F2E',
    name30: 'Deep Violet Slate',
    usage30: 'Kartu catatan & sidebar',
    color10: '#B89ED6',
    name10: 'Soft Lilac Mist',
    usage10: 'Tombol CTA & sorotan pilihan',
    isDark: true,
  },
  {
    id: 'theme-20',
    number: 20,
    name: 'Espresso Rose & Cream Blush',
    shortName: 'Espresso Rose',
    mood: 'Gelap Romantis Klasik',
    description: 'Nuansa espresso gelap klasik dengan bingkai cream blush gold.',
    color60: '#1A1615',
    name60: 'Dark Espresso Ink',
    usage60: 'Latar belakang utama dark mode',
    color30: '#292220',
    name30: 'Roasted Umber',
    usage30: 'Kartu momen & container detail',
    color10: '#CFA092',
    name10: 'Soft Blush Gold',
    usage10: 'Tombol utama & aksen bingkai/ikon',
    isDark: true,
  },
];

export function normalizeHex(hex: string | undefined, fallback = '#F4F8F6'): string {
  const cleaned = String(hex || '').trim().toUpperCase();
  if (/^#[0-9A-F]{6}$/.test(cleaned)) return cleaned;
  if (/^[0-9A-F]{6}$/.test(cleaned)) return `#${cleaned}`;
  if (/^#[0-9A-F]{3}$/.test(cleaned)) {
    return `#${cleaned[1]}${cleaned[1]}${cleaned[2]}${cleaned[2]}${cleaned[3]}${cleaned[3]}`;
  }
  return fallback;
}

export function hexToRgbString(hex: string): string {
  const h = normalizeHex(hex);
  const r = parseInt(h.slice(1, 3), 16);
  const g = parseInt(h.slice(3, 5), 16);
  const b = parseInt(h.slice(5, 7), 16);
  return `rgb(${r}, ${g}, ${b})`;
}

export function getRelativeLuminance(hex: string): number {
  const h = normalizeHex(hex);
  const toLinear = (val: number) => {
    const c = val / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const r = toLinear(parseInt(h.slice(1, 3), 16));
  const g = toLinear(parseInt(h.slice(3, 5), 16));
  const b = toLinear(parseInt(h.slice(5, 7), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function isDarkColor(hex: string): boolean {
  return getRelativeLuminance(hex) < 0.32;
}

export function getContrastTextColor(bgHex: string): '#FFFFFF' | '#0F172A' {
  return getRelativeLuminance(bgHex) > 0.36 ? '#0F172A' : '#FFFFFF';
}

export function getThemeStorageKey(userType: 'admin' | 'member', userId: string): string {
  return `hws_user_theme_${userType}_${userId}`;
}

export function getUserThemeLocal(
  userType: 'admin' | 'member',
  userId?: string
): UserThemePreference | null {
  if (!userId || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(getThemeStorageKey(userType, userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && parsed.presetId) {
      return parsed as UserThemePreference;
    }
  } catch {}
  return null;
}

export function saveUserThemeLocal(
  userType: 'admin' | 'member',
  userId: string,
  pref: UserThemePreference | null
): void {
  if (!userId || typeof localStorage === 'undefined') return;
  try {
    const key = getThemeStorageKey(userType, userId);
    if (!pref || (pref.presetId === 'default' && !pref.backgroundImageUrl)) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(pref));
    }
  } catch {}
}

export function resolveEffectiveTheme(
  serverPref?: UserThemePreference | null,
  localPref?: UserThemePreference | null
): UserThemePreference | null {
  if (serverPref && serverPref.updatedAt && localPref && localPref.updatedAt) {
    return serverPref.updatedAt >= localPref.updatedAt ? serverPref : localPref;
  }
  return serverPref || localPref || null;
}

export function applyDashboardThemeToDocument(pref?: UserThemePreference | null): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;

  const isDefaultNoPhoto =
    !pref || (pref.presetId === 'default' && !pref.backgroundImageUrl);

  if (isDefaultNoPhoto) {
    root.removeAttribute('data-hws-themed');
    root.removeAttribute('data-hws-dark');
    root.removeAttribute('data-hws-has-photo');
    root.removeAttribute('data-hws-accent-dark');
    root.style.removeProperty('--hws-bg-60');
    root.style.removeProperty('--hws-surface-30');
    root.style.removeProperty('--hws-accent-10');
    root.style.removeProperty('--hws-accent-fg');
    root.style.removeProperty('--hws-fg');
    root.style.removeProperty('--hws-fg-muted');
    root.style.removeProperty('--hws-bg-photo');
    root.style.removeProperty('--hws-bg-photo-opacity');
    return;
  }

  const preset = THEME_PRESETS.find((p) => p.id === pref.presetId);
  const color60 = normalizeHex(pref.color60, preset?.color60 || DEFAULT_THEME_PREFERENCE.color60);
  const color30 = normalizeHex(pref.color30, preset?.color30 || DEFAULT_THEME_PREFERENCE.color30);
  const color10 = normalizeHex(pref.color10, preset?.color10 || DEFAULT_THEME_PREFERENCE.color10);

  const isDark = isDarkColor(color30) || (isDarkColor(color60) && getRelativeLuminance(color30) < 0.45);
  const accentFg = getContrastTextColor(color10);
  const hasPhoto = Boolean(pref.backgroundImageUrl && pref.backgroundImageUrl.trim());
  const opacityPct =
    typeof pref.backgroundOpacity === 'number' && !Number.isNaN(pref.backgroundOpacity)
      ? Math.max(0, Math.min(100, pref.backgroundOpacity))
      : 35;

  root.setAttribute('data-hws-themed', 'true');
  root.setAttribute('data-hws-dark', isDark ? 'true' : 'false');
  root.setAttribute('data-hws-has-photo', hasPhoto ? 'true' : 'false');
  root.setAttribute('data-hws-accent-dark', accentFg === '#FFFFFF' ? 'true' : 'false');

  root.style.setProperty('--hws-bg-60', color60);
  root.style.setProperty('--hws-surface-30', color30);
  root.style.setProperty('--hws-accent-10', color10);
  root.style.setProperty('--hws-accent-fg', accentFg);
  root.style.setProperty('--hws-fg', isDark ? '#F3F4F6' : '#0F172A');
  root.style.setProperty('--hws-fg-muted', isDark ? '#9CA3AF' : '#475569');

  if (hasPhoto && pref.backgroundImageUrl) {
    const safeUrl = pref.backgroundImageUrl.replace(/"/g, '%22');
    root.style.setProperty('--hws-bg-photo', `url("${safeUrl}")`);
    root.style.setProperty('--hws-bg-photo-opacity', (opacityPct / 100).toFixed(2));
  } else {
    root.style.setProperty('--hws-bg-photo', 'none');
    root.style.setProperty('--hws-bg-photo-opacity', '0');
  }
}
