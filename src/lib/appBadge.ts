// Utility lintas platform untuk sinkronisasi Badge Notifikasi pada Ikon Aplikasi Device
// Mendukung W3C App Badging API (Android PWA, iOS 16.4+ PWA, Windows/macOS Desktop PWA)
// serta fallback Favicon & Judul Tab pada browser desktop/mobile.

const DEFAULT_DOCUMENT_TITLE = 'Koperasi Himpunan Wirausaha Sejahtera';
const DEFAULT_ICON_PATH = '/icon-192.png';

type BadgeNavigator = Navigator & {
  setAppBadge?: (contents?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
};

let currentAppBadgeCount = 0;
let baseIconImagePromise: Promise<HTMLImageElement | null> | null = null;
const badgedFaviconCache = new Map<string, string>();
let lastAppliedFaviconKey = '';

function loadBaseIconImage(): Promise<HTMLImageElement | null> {
  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve(null);
  }
  if (baseIconImagePromise) return baseIconImagePromise;

  baseIconImagePromise = new Promise((resolve) => {
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => {
        baseIconImagePromise = null;
        resolve(null);
      };
      img.src = DEFAULT_ICON_PATH;
    } catch {
      baseIconImagePromise = null;
      resolve(null);
    }
  });
  return baseIconImagePromise;
}

function applyFaviconHref(href: string) {
  if (typeof document === 'undefined') return;
  try {
    const selectors = ['link[rel="icon"]', 'link[rel="shortcut icon"]'];
    let updated = false;
    selectors.forEach((sel) => {
      const links = document.querySelectorAll<HTMLLinkElement>(sel);
      links.forEach((link) => {
        if (link.getAttribute('href') !== href) {
          link.href = href;
        }
        updated = true;
      });
    });
    if (!updated && document.head) {
      const link = document.createElement('link');
      link.rel = 'icon';
      link.type = 'image/png';
      link.href = href;
      document.head.appendChild(link);
    }
  } catch {}
}

async function updateFaviconWithBadge(count: number) {
  if (typeof document === 'undefined') return;

  if (count <= 0) {
    if (lastAppliedFaviconKey !== 'clean') {
      lastAppliedFaviconKey = 'clean';
      applyFaviconHref(DEFAULT_ICON_PATH);
    }
    return;
  }

  const label = count > 99 ? '99+' : String(count);
  if (lastAppliedFaviconKey === label) return;

  const cached = badgedFaviconCache.get(label);
  if (cached) {
    lastAppliedFaviconKey = label;
    applyFaviconHref(cached);
    return;
  }

  const baseImg = await loadBaseIconImage();
  if (!baseImg || typeof document === 'undefined') return;

  try {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(baseImg, 0, 0, size, size);

    // Gambar lingkaran badge merah kontras di pojok kanan atas ikon aplikasi
    const radius = label.length >= 3 ? 17 : label.length === 2 ? 15 : 13;
    const cx = size - radius - 1;
    const cy = radius + 1;

    ctx.beginPath();
    ctx.arc(cx, cy, radius + 2, 0, Math.PI * 2);
    ctx.fillStyle = '#0b1120';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = '#ef4444';
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${label.length >= 3 ? 13 : label.length === 2 ? 15 : 17}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, cy + 1);

    const dataUrl = canvas.toDataURL('image/png');
    if (badgedFaviconCache.size > 30) {
      badgedFaviconCache.clear();
    }
    badgedFaviconCache.set(label, dataUrl);

    // Pastikan count masih > 0 sebelum menerapkan hasil render async
    if (currentAppBadgeCount > 0 && lastAppliedFaviconKey !== label) {
      lastAppliedFaviconKey = label;
      applyFaviconHref(dataUrl);
    }
  } catch {}
}

function broadcastBadgeToServiceWorkers(safeCount: number) {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;

  const payload =
    safeCount > 0
      ? { type: 'SET_APP_BADGE', count: safeCount }
      : { type: 'CLEAR_APP_BADGE', count: 0 };

  try {
    navigator.serviceWorker.controller?.postMessage(payload);
  } catch {}

  try {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => {
        regs.forEach((reg) => {
          try {
            reg.active?.postMessage(payload);
            reg.waiting?.postMessage(payload);
          } catch {}
        });
      })
      .catch(() => {});
  } catch {}
}

export function getCurrentAppBadgeCount(): number {
  return currentAppBadgeCount;
}

export function syncDeviceAppBadge(count: number): void {
  if (typeof window === 'undefined') return;

  const safeCount = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  currentAppBadgeCount = safeCount;

  // 1. Update Document Title untuk browser desktop / shortcut tab
  try {
    const nextTitle =
      safeCount > 0
        ? `(${safeCount > 99 ? '99+' : safeCount}) ${DEFAULT_DOCUMENT_TITLE}`
        : DEFAULT_DOCUMENT_TITLE;
    if (document.title !== nextTitle) {
      document.title = nextTitle;
    }
  } catch {}

  // 2. Update Favicon dengan badge angka merah (terlihat di tab browser & pintasan)
  updateFaviconWithBadge(safeCount).catch(() => {});

  // 3. W3C App Badging API langsung pada Window Navigator (Android PWA, iOS 16.4+ PWA, Desktop PWA)
  try {
    const nav = navigator as BadgeNavigator;
    if (safeCount > 0) {
      if (typeof nav.setAppBadge === 'function') {
        nav.setAppBadge(safeCount).catch(() => {
          try {
            nav.setAppBadge?.().catch(() => {});
          } catch {}
        });
      }
    } else {
      if (typeof nav.clearAppBadge === 'function') {
        nav.clearAppBadge().catch(() => {});
      } else if (typeof nav.setAppBadge === 'function') {
        nav.setAppBadge(0).catch(() => {});
      }
    }
  } catch {}

  // 4. Sinkronkan ke semua Service Worker aktif (sw.js & firebase-messaging-sw.js)
  broadcastBadgeToServiceWorkers(safeCount);
}

export function bumpDeviceAppBadge(delta = 1): void {
  syncDeviceAppBadge(currentAppBadgeCount + delta);
}
