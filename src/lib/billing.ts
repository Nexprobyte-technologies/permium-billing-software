import type { ComputedInvoiceRow, InvoiceLine, PaymentMethod, PermissionKey, Product, RoleName } from '../types';

export const INVOICE_TYPES = [
  'GST Tax Invoice',
  'Non-GST Invoice',
  'GST Quotation',
  'Non-GST Quotation',
  'Quotation / Estimate',
  'Proforma Invoice',
  'Sales Order',
  'Delivery Challan',
  'Credit Note',
  'Debit Note',
  'Cash Memo',
  'Cash Memo Non-GST',
  'Retail POS',
] as const;

export const NON_STOCK_DOC_TYPES = [
  'Quotation / Estimate',
  'Proforma Invoice',
  'Sales Order',
  'Delivery Challan',
];

export const GST_RATES = [0, 5, 12, 18, 28] as const;

export const INDIAN_STATES = [
  'Maharashtra',
  'Delhi',
  'Tamil Nadu',
  'Karnataka',
  'Gujarat',
  'Uttar Pradesh',
  'Rajasthan',
  'Kerala',
  'West Bengal',
  'Madhya Pradesh',
  'Andhra Pradesh',
  'Telangana',
  'Bihar',
  'Odisha',
  'Punjab',
  'Haryana',
  'Assam',
] as const;

export const PRODUCT_CATEGORIES = [
  'Electronics',
  'Grocery',
  'Electrical',
  'Accessories',
  'Home',
  'Services',
  'General',
] as const;

export const EXPENSE_CATEGORIES = [
  'Rent',
  'Payroll',
  'Utilities',
  'Logistics',
  'Operations',
  'Marketing',
] as const;

export const PAYMENT_METHODS: PaymentMethod[] = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Credit'];

export const ROLE_NAMES: RoleName[] = ['Owner', 'Manager', 'Cashier', 'Accountant'];

export const PERMISSION_DEFINITIONS: Array<{ key: PermissionKey; label: string }> = [
  { key: 'createBills', label: 'Create bills' },
  { key: 'editInventory', label: 'Edit inventory' },
  { key: 'viewReports', label: 'View profit & reports' },
  { key: 'managePurchases', label: 'Manage purchases' },
  { key: 'gstReports', label: 'GST reports' },
];

export const INVOICE_TEMPLATES = [
  'Premium Gradient',
  'Classic A4',
  'Minimal',
  'Thermal 80mm',
  'Thermal 58mm',
] as const;

export function formatINR(amount: number): string {
  return `₹${Math.round(Number(amount) || 0).toLocaleString('en-IN')}`;
}

export function todayIso(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

export function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return todayIso();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function formatDisplayDate(isoDate: string): string {
  if (!isoDate) return '—';
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function isNonGstType(docType: string): boolean {
  return docType.includes('Non-GST') || docType === 'Cash Memo Non-GST';
}

export function getBillModeLabel(docType: string): 'GST' | 'NON-GST' {
  return isNonGstType(docType) ? 'NON-GST' : 'GST';
}

export function toGstVariant(docType: string): string {
  return docType.includes('Quotation') ? 'GST Quotation' : 'GST Tax Invoice';
}

export function toNonGstVariant(docType: string): string {
  return docType.includes('Quotation') ? 'Non-GST Quotation' : 'Non-GST Invoice';
}

export function computeInvoiceTotals(
  lines: InvoiceLine[],
  products: Product[],
  opts: {
    inter: boolean;
    inclusive: boolean;
    invDiscPct: number;
    invDiscAmt: number;
    isNonGst?: boolean;
  }
) {
  let taxableSum = 0;
  let taxSum = 0;
  let grossSum = 0;
  let itemDiscSum = 0;

  const rows: ComputedInvoiceRow[] = lines.map((line) => {
    const product = products.find((p) => p.id === line.pid);
    const gross = line.qty * line.rate;
    const discAmt = (gross * (line.disc || 0)) / 100;
    const netLine = gross - discAmt;
    const gst = opts.isNonGst ? 0 : (line.gst ?? (product ? product.gst : 0));
    const taxable = opts.inclusive ? netLine / (1 + gst / 100) : netLine;
    const tax = opts.inclusive ? netLine - taxable : (taxable * gst) / 100;

    grossSum += gross;
    itemDiscSum += discAmt;
    taxableSum += taxable;
    taxSum += tax;

    return {
      ...line,
      name: product ? product.name : 'Item',
      hsn: product ? product.hsn : '—',
      gst,
      gross,
      discAmt,
      taxable,
      tax,
      amount: taxable + tax,
    };
  });

  const invDisc = (taxableSum * (opts.invDiscPct || 0)) / 100 + (opts.invDiscAmt || 0);
  const scale = taxableSum > 0 ? Math.max(0, taxableSum - invDisc) / taxableSum : 1;
  const finalTaxable = taxableSum * scale;
  const finalTax = taxSum * scale;
  const rawTotal = finalTaxable + finalTax;
  const roundedTotal = Math.round(rawTotal);

  return {
    rows,
    gross: grossSum,
    itemDisc: itemDiscSum,
    invDisc,
    taxable: finalTaxable,
    tax: finalTax,
    cgst: opts.inter ? 0 : finalTax / 2,
    sgst: opts.inter ? 0 : finalTax / 2,
    igst: opts.inter ? finalTax : 0,
    roundOff: roundedTotal - rawTotal,
    total: roundedTotal,
  };
}

export function ean13CheckDigit(first12: string): string {
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const digit = Number(first12[i]) || 0;
    sum += digit * (i % 2 === 0 ? 1 : 3);
  }
  return String((10 - (sum % 10)) % 10);
}

export function generateClientBarcode(existingCodes: string[]): string {
  const existing = new Set(existingCodes.filter(Boolean));
  for (let attempt = 0; attempt < 100; attempt += 1) {
    let base = '89';
    for (let i = 0; i < 10; i += 1) {
      base += Math.floor(Math.random() * 10);
    }
    const candidate = base + ean13CheckDigit(base);
    if (!existing.has(candidate)) return candidate;
  }
  const fallback = ('89' + String(Date.now()).slice(-10)).slice(0, 12);
  return fallback + ean13CheckDigit(fallback);
}

export function barcodeBars(code: string): number[] {
  const bars: number[] = [];
  String(code || '')
    .replace(/\D/g, '')
    .split('')
    .forEach((char) => {
      const n = Number(char);
      bars.push(1 + (n % 3), 1 + ((n + 2) % 3), 1 + ((n * 2) % 2), 1 + ((n + 1) % 2));
    });
  return bars.length ? bars : [2, 1, 1, 2];
}

export function sanitizeWhatsAppUrl(phone: string, text: string): string | null {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 7) return null;
  const full = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${full}?text=${encodeURIComponent(text)}`;
}

export function sanitizeMailtoUrl(email: string | undefined, subject: string, body: string): string {
  const cleanEmail =
    email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? email.trim() : '';
  return `mailto:${cleanEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export async function copyTextSafely(text: string): Promise<boolean> {
  if (!text) return false;
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}
