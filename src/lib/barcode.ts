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

/** Returns alternating bar/space module widths for a Code 128 barcode. */
export function code128Bars(value: string): number[] {
  return encodeCode128B(value).widths;
}

/** SVG path (rect-based) for a Code 128 barcode, including quiet zones. */
export function code128SvgRects(value: string): {
  rects: Array<{ x: number; width: number }>;
  totalModules: number;
  value: string;
} {
  const { widths, totalModules, value: encoded } = encodeCode128B(value);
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
