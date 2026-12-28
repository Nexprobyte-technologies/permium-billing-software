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
export function findProductByCode(products: Product[], rawCode: string): Product | undefined {
  const code = normalizeScannedCode(rawCode);
  if (!code) return undefined;
  const lower = code.toLowerCase();
  return products.find((p) => {
    if (String(p.barcode || '').trim().toLowerCase() === lower) return true;
    if (String(p.sku || '').trim().toLowerCase() === lower) return true;
    return (p.altBarcodes || []).some((alt) => String(alt || '').trim().toLowerCase() === lower);
  });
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
