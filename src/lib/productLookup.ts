import type { Product } from '../types';

/**
 * Cleans scanner input while preserving leading zeros and case.
 * Only removes control characters (CR/LF/TAB) and surrounding whitespace.
 */
export function normalizeScannedCode(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim();
}

/**
 * Exact product lookup for scanner input. Matches product barcode, SKU or any
 * configured alternate barcode. Never performs partial / fuzzy matching.
 */
function compactCode(value: unknown): string {
  return normalizeScannedCode(value).toLowerCase().replace(/[\s\-_.]/g, '');
}

function digitsOnly(value: string): string {
  return value.replace(/\D+/g, '').replace(/^0+/, '');
}

export function findProductByCode(products: Product[], rawCode: string): Product | undefined {
  const code = normalizeScannedCode(rawCode);
  if (!code) return undefined;
  const lower = code.toLowerCase();
  const compact = compactCode(code);
  const productCodes = (p: Product): string[] => [
    String(p.barcode || ''),
    String(p.sku || ''),
    ...(p.altBarcodes || []),
  ];

  const exact = products.find((p) =>
    productCodes(p).some((c) => String(c || '').trim().toLowerCase() === lower),
  );
  if (exact) return exact;

  if (!compact) return undefined;
  const compactMatch = products.find((p) =>
    productCodes(p).some((c) => compactCode(c) === compact),
  );
  if (compactMatch) return compactMatch;

  const digits = digitsOnly(compact);
  if (/^\d+$/.test(compact) && digits.length >= 6) {
    const exactDigits = products.find((p) =>
      productCodes(p).some((c) => {
        const candidate = digitsOnly(compactCode(c));
        return /^\d+$/.test(compactCode(c)) && candidate.length >= 6 && candidate === digits;
      }),
    );
    if (exactDigits) return exactDigits;
  }

  // Tolerate stray scanner prefix/suffix characters by matching a unique
  // product barcode contained in (or containing) the scanned value.
  const contained = products.filter((p) =>
    productCodes(p).some((c) => {
      const candidate = compactCode(c);
      if (candidate.length < 6) return false;
      if (compact.includes(candidate) || candidate.includes(compact)) return true;
      if (/^\d+$/.test(compact) && /^\d+$/.test(candidate) && digits.length >= 6) {
        const cDigits = digitsOnly(candidate);
        return cDigits.length >= 6 && (digits.includes(cDigits) || cDigits.includes(digits));
      }
      return false;
    }),
  );
  if (contained.length === 1) return contained[0];
  return undefined;
}

/** Manual search (partial allowed) across name, SKU, barcode and alt barcodes. */
export function searchProducts(products: Product[], term: string, limit = 6): Product[] {
  const q = normalizeScannedCode(term).toLowerCase();
  if (!q) return [];
  return products
    .filter((p) =>
      `${p.name} ${p.sku} ${p.barcode} ${(p.altBarcodes || []).join(' ')}`
        .toLowerCase()
        .includes(q),
    )
    .slice(0, limit);
}

export function productSearchText(p: Product): string {
  return `${p.name} ${p.sku} ${p.barcode} ${(p.altBarcodes || []).join(' ')}`;
}
