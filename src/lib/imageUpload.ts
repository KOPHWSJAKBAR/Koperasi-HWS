/**
 * Resilient client-side image compression for deposit proofs (Android, iOS, Web, PC).
 * Ensures mobile camera photos (including high-res & EXIF-rotated photos) are
 * cleanly downscaled to a compact JPEG data URL (< 260 KB) without memory spikes.
 */

const IMAGE_EXTENSIONS = /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif)$/i;
const MAX_INPUT_BYTES = 25 * 1024 * 1024; // 25 MB
const TARGET_MAX_DATA_URL_LEN = 260_000; // ~195 KB binary, safe for Firestore 1MB & reverse proxy

async function decodeImageToSource(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  // 1. Prefer createImageBitmap (native EXIF orientation & low RAM on Android/iOS)
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => {
          try {
            bitmap.close();
          } catch {}
        },
      };
    } catch {
      // Fallback to <img> below (e.g., certain codecs or older WebViews)
    }
  }

  // 2. Try Object URL (avoids holding huge base64 strings in memory)
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('objectUrl image load failed'));
        el.src = objectUrl;
      });
      return {
        source: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        cleanup: () => {
          try {
            URL.revokeObjectURL(objectUrl);
          } catch {}
        },
      };
    } catch {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {}
    }
  }

  // 3. Final fallback via FileReader Data URL
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file foto bukti. Silakan pilih ulang foto.'));
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      if (!res) reject(new Error('File gambar kosong atau tidak terbaca.'));
      else resolve(res);
    };
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Format foto bukti tidak didukung oleh browser. Gunakan screenshot atau foto JPG/PNG.'));
    el.src = dataUrl;
  });

  return {
    source: img,
    width: img.naturalWidth || img.width,
    height: img.naturalHeight || img.height,
    cleanup: () => {},
  };
}

export async function processProofImageFile(file: File): Promise<string> {
  if (!file) {
    throw new Error('Tidak ada file yang dipilih.');
  }

  const mime = String(file.type || '').toLowerCase();
  const hasImageMime = mime.startsWith('image/');
  const hasImageExt = IMAGE_EXTENSIONS.test(file.name || '');

  if (mime && !hasImageMime && !hasImageExt) {
    throw new Error('File bukti setoran harus berupa foto/gambar (JPG, PNG, WebP).');
  }

  if (file.size <= 0) {
    throw new Error('File gambar kosong atau rusak. Silakan pilih ulang foto bukti.');
  }

  if (file.size > MAX_INPUT_BYTES) {
    throw new Error('Ukuran foto bukti maksimal 25 MB.');
  }

  const decoded = await decodeImageToSource(file);
  try {
    const srcW = Math.max(1, decoded.width || 1);
    const srcH = Math.max(1, decoded.height || 1);

    const attempts: Array<{ maxDim: number; quality: number }> = [
      { maxDim: 960, quality: 0.78 },
      { maxDim: 840, quality: 0.65 },
      { maxDim: 720, quality: 0.52 },
      { maxDim: 600, quality: 0.42 },
    ];

    let bestDataUrl = '';
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Gagal memproses kanvas gambar pada perangkat ini.');
    }

    for (const { maxDim, quality } of attempts) {
      let w = srcW;
      let h = srcH;
      if (w >= h && w > maxDim) {
        h = Math.max(1, Math.round((h * maxDim) / w));
        w = maxDim;
      } else if (h > w && h > maxDim) {
        w = Math.max(1, Math.round((w * maxDim) / h));
        h = maxDim;
      }

      canvas.width = w;
      canvas.height = h;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(decoded.source, 0, 0, w, h);

      const candidate = canvas.toDataURL('image/jpeg', quality);
      if (candidate && candidate.startsWith('data:image')) {
        bestDataUrl = candidate;
        if (candidate.length <= TARGET_MAX_DATA_URL_LEN) {
          return candidate;
        }
      }
    }

    if (bestDataUrl) {
      return bestDataUrl;
    }
    throw new Error('Gagal mengompresi foto bukti. Silakan coba foto atau screenshot lain.');
  } finally {
    decoded.cleanup();
  }
}

export async function processThemeBackgroundImageFile(file: File): Promise<string> {
  if (!file) {
    throw new Error('Tidak ada file gambar yang dipilih.');
  }

  const mime = String(file.type || '').toLowerCase();
  const hasImageMime = mime.startsWith('image/');
  const hasImageExt = IMAGE_EXTENSIONS.test(file.name || '');

  if (mime && !hasImageMime && !hasImageExt) {
    throw new Error('Background harus berupa file foto/gambar (JPG, PNG, WebP).');
  }

  if (file.size <= 0) {
    throw new Error('File gambar kosong atau rusak. Silakan pilih ulang foto.');
  }

  if (file.size > MAX_INPUT_BYTES) {
    throw new Error('Ukuran foto background maksimal 25 MB.');
  }

  const decoded = await decodeImageToSource(file);
  try {
    const srcW = Math.max(1, decoded.width || 1);
    const srcH = Math.max(1, decoded.height || 1);

    const attempts: Array<{ maxDim: number; quality: number }> = [
      { maxDim: 1280, quality: 0.78 },
      { maxDim: 1080, quality: 0.68 },
      { maxDim: 900, quality: 0.56 },
      { maxDim: 720, quality: 0.45 },
    ];

    let bestDataUrl = '';
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Gagal memproses kanvas gambar pada perangkat ini.');
    }

    for (const { maxDim, quality } of attempts) {
      let w = srcW;
      let h = srcH;
      if (w >= h && w > maxDim) {
        h = Math.max(1, Math.round((h * maxDim) / w));
        w = maxDim;
      } else if (h > w && h > maxDim) {
        w = Math.max(1, Math.round((w * maxDim) / h));
        h = maxDim;
      }

      canvas.width = w;
      canvas.height = h;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(decoded.source, 0, 0, w, h);

      const candidate = canvas.toDataURL('image/jpeg', quality);
      if (candidate && candidate.startsWith('data:image')) {
        bestDataUrl = candidate;
        if (candidate.length <= 180_000) {
          return candidate;
        }
      }
    }

    if (bestDataUrl) {
      return bestDataUrl;
    }
    throw new Error('Gagal memproses foto background. Silakan coba gambar lain.');
  } finally {
    decoded.cleanup();
  }
}
