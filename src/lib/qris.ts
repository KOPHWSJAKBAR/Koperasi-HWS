/**
 * Pure EMVCo QRIS (Indonesian Standard) Parser, Validator, and Dynamic Converter.
 * Safe for both Node.js server and browser environments.
 */

export interface EmvTag {
  tag: string;
  value: string;
}

export interface ParsedQrisMetadata {
  isValidQris: boolean;
  crcValid: boolean;
  qrisType: 'statis' | 'dinamis';
  pointOfInitiation: string;
  merchantName: string;
  merchantCity: string;
  nmid: string;
  acquirerName: string;
  amount: number | null;
  currencyCode: string;
  countryCode: string;
  errorReason?: string;
}

export interface DynamicQrisOptions {
  feeType?: 'none' | 'fixed' | 'percent';
  feeValue?: number;
  referenceId?: string;
  customMerchantName?: string;
}

export interface DynamicQrisResult {
  dynamicPayload: string;
  crc: string;
  nominal: number;
  merchantName: string;
  merchantCity: string;
  nmid: string;
  tagsCount: number;
}

/**
 * Standard CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF, no xorOut)
 * Required by EMVCo MPM / QRIS Tag 63.
 */
export function crc16CcittFalse(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    crc ^= (input.charCodeAt(i) & 0xff) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function parseEmvTlv(payload: string): EmvTag[] {
  const clean = String(payload || '').trim();
  const tags: EmvTag[] = [];
  let idx = 0;
  while (idx + 4 <= clean.length) {
    const tag = clean.slice(idx, idx + 2);
    const lenStr = clean.slice(idx + 2, idx + 4);
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lenStr)) {
      break;
    }
    const len = parseInt(lenStr, 10);
    if (Number.isNaN(len) || idx + 4 + len > clean.length) {
      break;
    }
    const value = clean.slice(idx + 4, idx + 4 + len);
    tags.push({ tag, value });
    idx += 4 + len;
  }
  return tags;
}

export function serializeEmvTagsWithoutCrc(tags: EmvTag[]): string {
  return tags
    .filter((t) => t.tag !== '63')
    .map((t) => {
      const val = String(t.value ?? '');
      const len = String(val.length).padStart(2, '0');
      return `${t.tag}${len}${val}`;
    })
    .join('');
}

function inferAcquirerFromDomain(domain: string): string {
  const d = domain.toUpperCase();
  if (d.includes('BCA')) return 'BCA';
  if (d.includes('MANDIRI')) return 'Bank Mandiri';
  if (d.includes('BRI')) return 'BRI';
  if (d.includes('BNI')) return 'BNI';
  if (d.includes('BSI')) return 'Bank Syariah Indonesia (BSI)';
  if (d.includes('CIMB')) return 'CIMB Niaga';
  if (d.includes('PERMATA')) return 'Bank Permata';
  if (d.includes('DANAMON')) return 'Bank Danamon';
  if (d.includes('GOPAY') || d.includes('GOJEK')) return 'GoPay';
  if (d.includes('OVO')) return 'OVO';
  if (d.includes('DANA')) return 'DANA';
  if (d.includes('SHOPEE') || d.includes('AIRPAY')) return 'ShopeePay';
  if (d.includes('LINKAJA')) return 'LinkAja';
  if (d.includes('NOBU')) return 'Nobu Bank';
  if (d.includes('MIDTRANS')) return 'Midtrans';
  if (d.includes('XENDIT')) return 'Xendit';
  if (d.includes('QRIS.WWW')) return 'QRIS Nasional';
  return domain;
}

export function parseQrisMetadata(rawPayload: string): ParsedQrisMetadata {
  const payload = String(rawPayload || '').trim();
  if (!payload || payload.length < 20) {
    return {
      isValidQris: false,
      crcValid: false,
      qrisType: 'statis',
      pointOfInitiation: '',
      merchantName: '',
      merchantCity: '',
      nmid: '',
      acquirerName: '',
      amount: null,
      currencyCode: '',
      countryCode: '',
      errorReason: 'Payload QRIS terlalu pendek atau kosong.',
    };
  }

  const tags = parseEmvTlv(payload);
  if (tags.length === 0) {
    return {
      isValidQris: false,
      crcValid: false,
      qrisType: 'statis',
      pointOfInitiation: '',
      merchantName: '',
      merchantCity: '',
      nmid: '',
      acquirerName: '',
      amount: null,
      currencyCode: '',
      countryCode: '',
      errorReason: 'Format EMVCo TLV tidak valid.',
    };
  }

  const map = new Map<string, string>();
  tags.forEach((t) => map.set(t.tag, t.value));

  const formatIndicator = map.get('00') || '';
  const poi = map.get('01') || '11';
  const currencyCode = map.get('53') || '';
  const countryCode = map.get('58') || '';
  const merchantName = map.get('59') || '';
  const merchantCity = map.get('60') || '';
  const amountRaw = map.get('54');
  const amount = amountRaw && /^\d+(\.\d+)?$/.test(amountRaw) ? Number(amountRaw) : null;

  let nmid = '';
  let acquirerName = '';
  let hasQrisAccountTag = false;

  for (const t of tags) {
    const num = Number(t.tag);
    if (num >= 26 && num <= 51) {
      const subTags = parseEmvTlv(t.value);
      const subMap = new Map<string, string>();
      subTags.forEach((st) => subMap.set(st.tag, st.value));
      const domain = subMap.get('00') || '';
      if (domain.toUpperCase().includes('QRIS') || domain.toUpperCase().startsWith('ID.') || domain.toUpperCase().startsWith('COM.')) {
        hasQrisAccountTag = true;
      }
      if (t.tag === '51') {
        nmid = subMap.get('02') || subMap.get('01') || nmid;
      } else if (!nmid && subMap.get('02')) {
        nmid = subMap.get('02') || '';
      }
      if (!acquirerName && domain && t.tag !== '51') {
        acquirerName = inferAcquirerFromDomain(domain);
      }
    }
  }
  if (!acquirerName) {
    const t51 = map.get('51');
    if (t51) {
      const sub51 = parseEmvTlv(t51);
      const d51 = sub51.find((s) => s.tag === '00')?.value || '';
      if (d51) acquirerName = inferAcquirerFromDomain(d51);
    }
  }

  // Verify CRC-16
  let crcValid = false;
  const crcIdx = payload.lastIndexOf('6304');
  if (crcIdx !== -1 && crcIdx + 8 === payload.length) {
    const bodyWithPrefix = payload.slice(0, crcIdx + 4);
    const providedCrc = payload.slice(crcIdx + 4).toUpperCase();
    const expectedCrc = crc16CcittFalse(bodyWithPrefix);
    crcValid = providedCrc === expectedCrc;
  }

  const isValidQris =
    formatIndicator === '01' &&
    (hasQrisAccountTag || countryCode.toUpperCase() === 'ID' || currencyCode === '360') &&
    Boolean(merchantName);

  return {
    isValidQris,
    crcValid,
    qrisType: poi === '12' ? 'dinamis' : 'statis',
    pointOfInitiation: poi,
    merchantName,
    merchantCity,
    nmid,
    acquirerName,
    amount,
    currencyCode,
    countryCode,
    errorReason: isValidQris ? undefined : 'Struktur tag QRIS Indonesia (EMVCo MPM) tidak lengkap.',
  };
}

/**
 * Converts a Static QRIS EMVCo string (Tag 01 = "11") into a Dynamic QRIS EMVCo string
 * (Tag 01 = "12") with the exact transaction amount in Tag 54 and valid CRC-16 in Tag 63.
 */
export function convertStaticToDynamicQris(
  staticPayload: string,
  nominal: number,
  options?: DynamicQrisOptions
): DynamicQrisResult {
  const cleanStatic = String(staticPayload || '').trim();
  const parsed = parseQrisMetadata(cleanStatic);
  if (!parsed.isValidQris) {
    throw new Error(parsed.errorReason || 'Payload QRIS statis tidak valid.');
  }

  const roundedAmount = Math.max(0, Math.round(Number(nominal) || 0));
  if (roundedAmount <= 0) {
    throw new Error('Nominal setoran harus lebih dari Rp 0 untuk membuat QRIS dinamis.');
  }

  const rawTags = parseEmvTlv(cleanStatic);
  const feeType = options?.feeType || 'none';
  const feeVal = Number(options?.feeValue) || 0;

  // Strip CRC (63), existing amount (54), and existing convenience fee tags (55, 56, 57) if overriding
  const filteredTags = rawTags
    .filter((t) => t.tag !== '63' && t.tag !== '54' && t.tag !== '55' && t.tag !== '56' && t.tag !== '57')
    .map((t) => {
      if (t.tag === '01') {
        return { tag: '01', value: '12' }; // Dynamic QRIS Point of Initiation Method
      }
      if (t.tag === '59' && options?.customMerchantName?.trim()) {
        return { tag: '59', value: options.customMerchantName.trim().slice(0, 25) };
      }
      return { ...t };
    });

  // Ensure Tag 01 exists right after Tag 00
  if (!filteredTags.some((t) => t.tag === '01')) {
    const idx00 = filteredTags.findIndex((t) => t.tag === '00');
    filteredTags.splice(idx00 >= 0 ? idx00 + 1 : 0, 0, { tag: '01', value: '12' });
  }

  // Insert Tag 54 (Amount) in canonical numerical tag order (right before tag >= 55, typically after 53)
  const amountTag: EmvTag = { tag: '54', value: String(roundedAmount) };
  const tagsToInsert: EmvTag[] = [amountTag];

  if (feeType === 'fixed' && feeVal > 0) {
    tagsToInsert.push({ tag: '55', value: '02' });
    tagsToInsert.push({ tag: '56', value: String(Math.round(feeVal)) });
  } else if (feeType === 'percent' && feeVal > 0) {
    const pctStr = Number(feeVal.toFixed(2)).toString();
    tagsToInsert.push({ tag: '55', value: '03' });
    tagsToInsert.push({ tag: '57', value: pctStr });
  }

  // Insert amount & fee tags before first tag >= 58 (e.g. Country Code 58)
  const insertPos = filteredTags.findIndex((t) => Number(t.tag) >= 58);
  if (insertPos === -1) {
    filteredTags.push(...tagsToInsert);
  } else {
    filteredTags.splice(insertPos, 0, ...tagsToInsert);
  }

  // Optional Reference ID inside Tag 62 (Additional Data Field Template -> subtag 05)
  const cleanRef = String(options?.referenceId || '')
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .slice(0, 25);
  if (cleanRef) {
    const idx62 = filteredTags.findIndex((t) => t.tag === '62');
    if (idx62 >= 0) {
      const subTags = parseEmvTlv(filteredTags[idx62].value).filter((st) => st.tag !== '05');
      subTags.push({ tag: '05', value: cleanRef });
      subTags.sort((a, b) => Number(a.tag) - Number(b.tag));
      filteredTags[idx62] = {
        tag: '62',
        value: serializeEmvTagsWithoutCrc(subTags),
      };
    } else {
      filteredTags.push({
        tag: '62',
        value: serializeEmvTagsWithoutCrc([{ tag: '05', value: cleanRef }]),
      });
    }
  }

  // Sort top-level tags numerically so EMVCo ordering is strictly canonical
  filteredTags.sort((a, b) => Number(a.tag) - Number(b.tag));

  const bodyWithoutCrc = serializeEmvTagsWithoutCrc(filteredTags) + '6304';
  const crc = crc16CcittFalse(bodyWithoutCrc);
  const dynamicPayload = bodyWithoutCrc + crc;

  return {
    dynamicPayload,
    crc,
    nominal: roundedAmount,
    merchantName: options?.customMerchantName?.trim() || parsed.merchantName,
    merchantCity: parsed.merchantCity,
    nmid: parsed.nmid,
    tagsCount: filteredTags.length + 1,
  };
}

/**
 * Generates a unique single-use QRIS reference ID (max 25 chars, EMVCo Tag 62 subtag 05 safe).
 * Ensures every generated dynamic QRIS payload is distinct and bound to 1 transaction only.
 */
export function generateSingleUseQrisRef(prefix: string = 'HWS'): string {
  const cleanPrefix = String(prefix || 'HWS')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6) || 'HWS';
  const timePart = Date.now().toString(36).toUpperCase().slice(-6);
  let randPart = '';
  try {
    const gCrypto = typeof globalThis !== 'undefined' ? (globalThis as any).crypto : undefined;
    if (gCrypto && typeof gCrypto.getRandomValues === 'function') {
      const buf = new Uint8Array(4);
      gCrypto.getRandomValues(buf);
      randPart = Array.from(buf)
        .map((b) => (b % 36).toString(36).toUpperCase())
        .join('');
    }
  } catch {}
  if (!randPart) {
    randPart = Math.random().toString(36).toUpperCase().slice(2, 6).padEnd(4, 'X');
  }
  return `${cleanPrefix}-${timePart}-${randPart}`.slice(0, 25);
}

