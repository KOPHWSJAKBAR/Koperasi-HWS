import jsQR from 'jsqr';
import QRCode from 'qrcode';

/**
 * Loads an image URL or base64 Data URL into an HTMLImageElement.
 */
function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gagal memuat gambar QRIS. Pastikan file gambar valid.'));
    img.src = src;
  });
}

function tryDecodeCanvas(canvas: HTMLCanvasElement): string | null {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const { width, height } = canvas;
  if (width <= 0 || height <= 0) return null;

  const imgData = ctx.getImageData(0, 0, width, height);
  const res = jsQR(imgData.data, width, height, { inversionAttempts: 'attemptBoth' });
  if (res?.data) return res.data.trim();

  // Retry with high-contrast monochrome thresholding (helpful for tinted/photo QRIS posters)
  const data = new Uint8ClampedArray(imgData.data);
  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const bw = lum < 145 ? 0 : 255;
    data[i] = bw;
    data[i + 1] = bw;
    data[i + 2] = bw;
    data[i + 3] = 255;
  }
  const bwRes = jsQR(data, width, height, { inversionAttempts: 'attemptBoth' });
  return bwRes?.data ? bwRes.data.trim() : null;
}

/**
 * Decodes an EMVCo QRIS string from any uploaded image File or Data URL / image path
 * using multi-pass canvas scanning + jsQR.
 */
export async function decodeQrisFromImageClient(src: string): Promise<string | null> {
  if (!src || typeof document === 'undefined') return null;
  try {
    const img = await loadImageElement(src);
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (!natW || !natH) return null;

    // Pass 1: Normalized resolution (up to 1200px max dim)
    const maxDim = 1200;
    const scale = Math.min(1, maxDim / Math.max(natW, natH));
    const w1 = Math.max(120, Math.round(natW * scale));
    const h1 = Math.max(120, Math.round(natH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w1;
    canvas.height = h1;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w1, h1);
    ctx.drawImage(img, 0, 0, w1, h1);

    const pass1 = tryDecodeCanvas(canvas);
    if (pass1) return pass1;

    // Pass 2: Center square crop (posters often have headers/footers above/below the QR)
    const cropSize = Math.round(Math.min(natW, natH) * 0.78);
    const sx = Math.max(0, Math.round((natW - cropSize) / 2));
    const sy = Math.max(0, Math.round((natH - cropSize) / 2));
    canvas.width = 900;
    canvas.height = 900;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 900, 900);
    ctx.drawImage(img, sx, sy, cropSize, cropSize, 0, 0, 900, 900);

    const pass2 = tryDecodeCanvas(canvas);
    if (pass2) return pass2;

    // Pass 3: Slightly lower crop (QRIS posters place logo at top 25%, QR code lower-center)
    const syLow = Math.max(0, Math.min(natH - cropSize, Math.round(natH * 0.2)));
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 900, 900);
    ctx.drawImage(img, sx, syLow, cropSize, cropSize, 0, 0, 900, 900);
    return tryDecodeCanvas(canvas);
  } catch {
    return null;
  }
}

export async function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar QRIS.'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });
}

/**
 * Generates a pure scannable QR code PNG Data URL from a QRIS payload string.
 */
export async function generateQrCodeDataUrl(payload: string, width = 520): Promise<string> {
  return QRCode.toDataURL(payload, {
    width,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
}

/**
 * Generates a high-resolution, print-ready Dynamic QRIS JPG poster Data URL
 * suitable for downloading (`Unduh QRIS (JPG)`) and direct scanning by all Indonesian banks & e-wallets.
 */
export async function generateDynamicQrisPosterJpg(params: {
  dynamicPayload: string;
  merchantName: string;
  merchantCity?: string;
  nmid?: string;
  nominal: number;
  headerTitle?: string;
}): Promise<string> {
  const { dynamicPayload, merchantName, merchantCity, nmid, nominal, headerTitle } = params;
  const canvas = document.createElement('canvas');
  canvas.width = 800;
  canvas.height = 1040;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas tidak tersedia');

  // Outer white background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 800, 1040);

  // Header band
  const grad = ctx.createLinearGradient(0, 0, 800, 195);
  grad.addColorStop(0, '#042f24');
  grad.addColorStop(1, '#0b4f3d');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 800, 195);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#fcd34d';
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText((headerTitle || 'QRIS DINAMIS RESMI KOPERASI HWS').toUpperCase(), 400, 62);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText((merchantName || 'KOPERASI HWS').toUpperCase().slice(0, 34), 400, 112);

  ctx.fillStyle = '#a7f3d0';
  ctx.font = '18px sans-serif';
  const subLine = [nmid ? `NMID: ${nmid}` : null, merchantCity || null].filter(Boolean).join(' • ');
  ctx.fillText(subLine || 'QRIS STANDAR PEMBAYARAN NASIONAL', 400, 152);

  // Generate QR canvas
  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, dynamicPayload, {
    width: 560,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: { dark: '#000000', light: '#ffffff' },
  });

  // Card border around QR
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 3;
  ctx.strokeRect(95, 225, 610, 610);
  ctx.drawImage(qrCanvas, 120, 250, 560, 560);

  // Dynamic Nominal Pill
  const nominalFormatted = new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(nominal);

  ctx.fillStyle = '#ecfdf5';
  ctx.fillRect(100, 858, 600, 74);
  ctx.strokeStyle = '#10b981';
  ctx.lineWidth = 2;
  ctx.strokeRect(100, 858, 600, 74);

  ctx.fillStyle = '#065f46';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText('NOMINAL QRIS DINAMIS OTOMATIS', 400, 886);

  ctx.fillStyle = '#042f24';
  ctx.font = 'bold 30px sans-serif';
  ctx.fillText(nominalFormatted, 400, 920);

  // Footer
  ctx.fillStyle = '#475569';
  ctx.font = '16px sans-serif';
  ctx.fillText('Mendukung BCA Mobile, Livin Mandiri, BRImo, BNI, BSI, GoPay, OVO, DANA, ShopeePay', 400, 972);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '14px sans-serif';
  ctx.fillText('QRIS Dinamis Otomatis • Koperasi Himpunan Wirausaha Sejahtera', 400, 1004);

  return canvas.toDataURL('image/jpeg', 0.96);
}
