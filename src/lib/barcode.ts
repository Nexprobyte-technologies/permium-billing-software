/**
 * Real Code 128 (Code Set B) encoder.
 * Pattern table: 107 standard Code 128 patterns (bar/space module widths).
 * Each pattern alternates bar, space, bar, space... starting with a bar.
 */
const CODE128_PATTERNS: string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312',
  '132212', '221213', '221312', '231212', '112232', '122132', '122231', '113222',
  '123122', '123221', '223211', '221132', '221231', '213212', '223112', '312131',
  '311222', '321122', '321221', '312212', '322112', '322211', '212123', '212321',
  '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121',
  '313121', '211331', '231131', '213113', '213311', '213131', '311123', '311321',
  '331121', '312113', '312311', '332111', '314111', '221411', '431111', '111224',
  '111422', '121124', '121421', '141122', '141221', '112214', '112412', '122114',
  '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112',
  '421211', '212141', '214121', '412121', '111143', '111341', '131141', '114113',
  '114311', '411113', '411311', '113141', '114131', '311141', '411131', '211412',
  '211214', '211232', '2331112',
];

const START_B = 104;
const STOP = 106;

export interface Code128Encoding {
  value: string;
  values: number[];
  checksum: number;
  /** Alternating bar/space module widths (starts with a bar). */
  widths: number[];
  totalModules: number;
}

export function encodeCode128B(input: string): Code128Encoding {
  const clean = Array.from(String(input ?? ''))
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 32 && code <= 126;
    })
    .join('');
  const value = clean || '0';

  const values: number[] = [START_B];
  let checksum = START_B;
  let position = 1;
  for (const ch of value) {
    const v = ch.charCodeAt(0) - 32;
    values.push(v);
    checksum += v * position;
    position += 1;
  }
  checksum %= 103;
  values.push(checksum, STOP);

  const widths: number[] = [];
  for (const v of values) {
    const pattern = CODE128_PATTERNS[v];
    for (const digit of pattern) {
      widths.push(Number(digit));
    }
  }
  const totalModules = widths.reduce((sum, n) => sum + n, 0);
  return { value, values, checksum, widths, totalModules };
}

const EAN_L = [
  '0001101', '0011001', '0010011', '0111101', '0100011',
  '0110001', '0101111', '0111011', '0110111', '0001011',
];
const EAN_G = [
  '0100111', '0110011', '0011011', '0100001', '0011101',
  '0111001', '0000101', '0010001', '0001001', '0010111',
];
const EAN_R = [
  '1110010', '1100110', '1101100', '1000010', '1011100',
  '1001110', '1010000', '1000100', '1001000', '1110100',
];
const EAN_PARITY = [
  'LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG',
  'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL',
];

export function ean13CheckDigit(firstTwelve: string): string {
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const digit = Number(firstTwelve[i]) || 0;
    sum += digit * (i % 2 === 0 ? 1 : 3);
  }
  return String((10 - (sum % 10)) % 10);
}

export function isValidEan13(value: string): boolean {
  if (!/^\d{13}$/.test(value)) return false;
  return ean13CheckDigit(value.slice(0, 12)) === value[12];
}

export interface BarcodeEncoding {
  value: string;
  symbology: 'EAN13' | 'CODE128';
  widths: number[];
  totalModules: number;
}

function ean13Bits(value: string): string {
  const first = Number(value[0]);
  const parity = EAN_PARITY[first];
  let bits = '101';
  for (let i = 0; i < 6; i += 1) {
    const digit = Number(value[i + 1]);
    bits += parity[i] === 'L' ? EAN_L[digit] : EAN_G[digit];
  }
  bits += '01010';
  for (let i = 0; i < 6; i += 1) {
    bits += EAN_R[Number(value[i + 7])];
  }
  bits += '101';
  return bits;
}

function bitsToWidths(bits: string): number[] {
  const widths: number[] = [];
  let current = bits[0];
  let count = 0;
  for (const bit of bits) {
    if (bit === current) {
      count += 1;
    } else {
      widths.push(count);
      current = bit;
      count = 1;
    }
  }
  widths.push(count);
  return widths;
}

/**
 * Encodes a barcode for labels: 13-digit EAN-13 (when the check digit is valid)
 * for maximum scanner compatibility, otherwise Code 128 set B.
 */
export function encodeBarcode(input: string): BarcodeEncoding {
  const clean = Array.from(String(input ?? '').trim())
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 32 && code <= 126;
    })
    .join('');
  if (isValidEan13(clean)) {
    const widths = bitsToWidths(ean13Bits(clean));
    return {
      value: clean,
      symbology: 'EAN13',
      widths,
      totalModules: widths.reduce((sum, n) => sum + n, 0),
    };
  }
  const encoded = encodeCode128B(clean);
  return {
    value: encoded.value,
    symbology: 'CODE128',
    widths: encoded.widths,
    totalModules: encoded.totalModules,
  };
}

/** Returns alternating bar/space module widths for a barcode. */
export function code128Bars(value: string): number[] {
  return encodeBarcode(value).widths;
}

/** SVG path (rect-based) for a barcode, including quiet zones. */
export function code128SvgRects(value: string): {
  rects: Array<{ x: number; width: number }>;
  totalModules: number;
  value: string;
} {
  const { widths, totalModules, value: encoded } = encodeBarcode(value);
  const rects: Array<{ x: number; width: number }> = [];
  let x = 10; // left quiet zone (10 modules)
  for (let i = 0; i < widths.length; i += 1) {
    const w = widths[i];
    if (i % 2 === 0) {
      rects.push({ x, width: w });
    }
    x += w;
  }
  return { rects, totalModules: totalModules + 20, value: encoded };
}
