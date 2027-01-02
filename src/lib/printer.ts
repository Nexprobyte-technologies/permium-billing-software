import type {
  BusinessProfile,
  HardwareSettings,
  Invoice,
  PrinterConnectionType,
  PrinterProfile,
  Product,
} from '../types';
import { buildSimplePdf } from './pdf';
import {
  computeInvoiceTotals,
  formatDisplayDate,
  formatINR,
  isNonGstType,
} from './billing';
import {
  addDeviceLog,
  setLastTestResult,
  setPrinterRuntimeState,
} from './hardwareRuntime.ts';

export interface PrintResult {
  ok: boolean;
  status: 'submitted' | 'failed';
  message: string;
  transport: PrinterConnectionType;
  bytes: number;
  at: number;
}

export interface ReceiptBuildOptions {
  cashierName?: string;
  testLabel?: string;
}

const BRIDGE_TOKEN_KEY = 'shoipq_bridge_token';

function escposText(text: string): string {
  return String(text ?? '')
    .replace(/₹/g, 'Rs.')
    .replace(/[^\x20-\x7e]/g, '?');
}

function money(amount: number): string {
  return `Rs.${Math.round(Number(amount) || 0).toLocaleString('en-IN')}`;
}

function getCharsPerLine(printer: PrinterProfile): number {
  const printable = Number(printer.printableWidthMm) || 48;
  const base = Math.max(20, Math.floor(printable / 1.5));
  if (Number(printer.fontSize) >= 3) return Math.max(16, Math.floor(base / 2));
  return base;
}

/**
 * ESC/POS GS ! n character size byte.
 * Low nibble = width multiplier, high nibble = height multiplier.
 * Matches the Hardware UI labels: 1 normal, 2 double height, 3/4 double both.
 */
function getEscPosFontSizeCode(fontSize: number): number {
  const level = Number(fontSize) || 1;
  if (level >= 3) return 0x11;
  if (level === 2) return 0x10;
  return 0x00;
}

/**
 * Invoices printed on a label-role printer (P58D / SRS58D) must use the same
 * compact 58mm receipt formatting as the POSIFLOW receipt printer. Label-tuned
 * font/paper settings must not make the bill print oversized at the top.
 */
/**
 * Bluetooth receipts use a compact design to save thermal roll paper: normal
 * single-height font (1x) and more characters per line, so lines wrap less.
 */
function asBluetoothCompactPrinter(printer: PrinterProfile): PrinterProfile {
  if (printer.connectionType !== 'web-bluetooth') return printer;
  return {
    ...printer,
    fontSize: 1,
  };
}

function asReceiptPrinter(printer: PrinterProfile): PrinterProfile {
  if (printer.role !== 'label') return printer;
  return {
    ...printer,
    paperWidthMm: Math.min(Number(printer.paperWidthMm) || 58, 58),
    printableWidthMm: Math.min(Number(printer.printableWidthMm) || 48, 48),
    // Bill/receipt text on the P58D label printer stays normal height so it
    // does not waste roll paper; labels are still printed at their own size.
    fontSize: 1,
    bold: true,
  };
}

function wrapText(text: string, width: number): string[] {
  const clean = escposText(text);
  if (clean.length <= width) return [clean];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      if (word.length > width) {
        let rest = word;
        while (rest.length > width) {
          lines.push(rest.slice(0, width));
          rest = rest.slice(width);
        }
        current = rest;
      } else {
        current = word;
      }
      continue;
    }
    if (`${current} ${word}`.length <= width) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word.length > width ? word.slice(0, width) : word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function leftRight(left: string, right: string, width: number): string {
  const l = escposText(left);
  const r = escposText(right);
  if (l.length + r.length + 1 > width) {
    const lines = wrapText(l, width);
    const last = lines.pop() ?? '';
    const pad = Math.max(1, width - last.length - r.length);
    lines.push(`${last}${' '.repeat(pad)}${r}`);
    return lines.join('\n');
  }
  return `${l}${' '.repeat(Math.max(1, width - l.length - r.length))}${r}`;
}

function center(text: string, width: number): string {
  const t = escposText(text).slice(0, width);
  const pad = Math.max(0, Math.floor((width - t.length) / 2));
  return `${' '.repeat(pad)}${t}`;
}

function divider(width: number): string {
  return '-'.repeat(width);
}

/** Human-readable receipt lines (also used for diagnostics and text exports). */
export function buildReceiptLines(
  invoice: Invoice,
  business: BusinessProfile,
  products: Product[],
  printer: PrinterProfile,
  opts: ReceiptBuildOptions = {},
): string[] {
  const width = getCharsPerLine(
    asBluetoothCompactPrinter(asReceiptPrinter(printer)),
  );
  const nonGst = isNonGstType(invoice.type);
  const computed = computeInvoiceTotals(invoice.lines, products, {
    inter: invoice.inter,
    inclusive: Boolean(invoice.inclusive),
    invDiscPct: 0,
    invDiscAmt: 0,
    isNonGst: nonGst,
  });
  const branch = [business.city, business.state].filter(Boolean).join(', ');
  const address = [business.address, branch].filter(Boolean).join(' ');
  const balanceDue = Math.max(0, invoice.total - invoice.paid);
  const lines: string[] = [];

  lines.push(center(business.brandName || 'Shop', width));
  if (opts.testLabel) lines.push(center(opts.testLabel, width));
  if (address) lines.push(...wrapText(address, width).map((l) => center(l, width)));
  const gstLine =
    business.gstin && business.gstin !== 'Non-GST' ? `GSTIN ${business.gstin}` : 'Non-GST';
  lines.push(center(gstLine, width));
  if (business.phone) lines.push(center(`Ph: ${business.phone}`, width));
  lines.push(divider(width));
  lines.push(center(invoice.type, width));
  lines.push(leftRight(`Invoice: ${invoice.no}`, formatDisplayDate(invoice.date), width));
  lines.push(`Cashier: ${opts.cashierName || business.owner || 'Cashier'}`);
  lines.push(`Customer: ${invoice.customer || 'Walk-in Customer'}`);
  if (invoice.phone) lines.push(`Phone: ${invoice.phone}`);
  lines.push(divider(width));

  const compactItems = printer.role === 'label';
  computed.rows.forEach((row, idx) => {
    const product = products.find((p) => p.id === row.pid);
    const sku = product?.sku || product?.barcode || row.sku || `ITEM-${Math.abs(row.pid)}`;
    lines.push(...wrapText(`${idx + 1}. ${row.name}`, width));
    if (!compactItems) lines.push(`   SKU: ${sku}`);
    lines.push(leftRight(`   ${row.qty} x ${money(row.rate)}`, money(row.amount), width));
    if (row.disc > 0) lines.push(`   Discount: ${row.disc}%`);
  });

  lines.push(divider(width));
  lines.push(leftRight('Subtotal', money(computed.gross), width));
  if (computed.itemDisc > 0) lines.push(leftRight('Item discount', `- ${money(computed.itemDisc)}`, width));
  if (computed.invDisc > 0) lines.push(leftRight('Invoice discount', `- ${money(computed.invDisc)}`, width));
  lines.push(leftRight('Taxable', money(invoice.taxable), width));
  if (!nonGst) {
    if (invoice.inter || invoice.igst > 0) {
      lines.push(leftRight('IGST', money(invoice.igst), width));
    } else {
      lines.push(leftRight('CGST', money(invoice.cgst), width));
      lines.push(leftRight('SGST', money(invoice.sgst), width));
    }
    const taxTotal = invoice.cgst + invoice.sgst + invoice.igst;
    lines.push(leftRight('Tax total', money(taxTotal), width));
  } else {
    lines.push(leftRight('Tax', 'Non-GST (Rs.0)', width));
  }
  lines.push(leftRight('GRAND TOTAL', money(invoice.total), width));
  lines.push(leftRight(`Paid (${invoice.method})`, money(invoice.paid), width));
  lines.push(leftRight('Balance', money(balanceDue), width));
  if (invoice.notes) {
    lines.push(divider(width));
    lines.push(...wrapText(`Note: ${invoice.notes}`, width));
  }
  lines.push(divider(width));
  lines.push(center('Thank you for your business!', width));
  lines.push(center('Computer generated receipt', width));
  return lines;
}

/** Full document lines for PDF download (keeps all invoice fields visible). */
export function buildInvoiceDocumentLines(
  invoice: Invoice,
  business: BusinessProfile,
  products: Product[],
  cashierName?: string,
): string[] {
  const nonGst = isNonGstType(invoice.type);
  const computed = computeInvoiceTotals(invoice.lines, products, {
    inter: invoice.inter,
    inclusive: Boolean(invoice.inclusive),
    invDiscPct: 0,
    invDiscAmt: 0,
    isNonGst: nonGst,
  });
  const branch = [business.city, business.state].filter(Boolean).join(', ');
  const balanceDue = Math.max(0, invoice.total - invoice.paid);
  const lines: string[] = [];
  lines.push(business.brandName || 'Shop');
  if (business.address) lines.push(business.address);
  if (branch) lines.push(branch);
  lines.push(
    [
      business.gstin && business.gstin !== 'Non-GST' ? `GSTIN: ${business.gstin}` : 'Non-GST',
      business.phone ? `Phone: ${business.phone}` : '',
      business.email ? `Email: ${business.email}` : '',
    ]
      .filter(Boolean)
      .join(' | '),
  );
  lines.push('');
  lines.push(`${invoice.type}  ${invoice.no}`);
  lines.push(`Date: ${formatDisplayDate(invoice.date)}   Due: ${formatDisplayDate(invoice.dueDate)}`);
  lines.push(`Cashier: ${cashierName || business.owner || 'Cashier'}`);
  lines.push(`Customer: ${invoice.customer || 'Walk-in Customer'}${invoice.phone ? ` (${invoice.phone})` : ''}`);
  lines.push(`Status: ${invoice.status}`);
  lines.push('');
  lines.push('Item / SKU / Qty / Price / Total');
  lines.push('----------------------------------------------------------------------------');
  computed.rows.forEach((row, idx) => {
    const product = products.find((p) => p.id === row.pid);
    const sku = product?.sku || product?.barcode || row.sku || `ITEM-${Math.abs(row.pid)}`;
    lines.push(`${idx + 1}. ${row.name}`);
    lines.push(`   SKU: ${sku}   Qty: ${row.qty}   Price: ${formatINR(row.rate)}   Total: ${formatINR(row.amount)}`);
    if (row.disc > 0) lines.push(`   Item discount: ${row.disc}%`);
  });
  lines.push('----------------------------------------------------------------------------');
  lines.push(`Subtotal: ${formatINR(computed.gross)}`);
  if (computed.itemDisc > 0) lines.push(`Item discount: -${formatINR(computed.itemDisc)}`);
  if (computed.invDisc > 0) lines.push(`Invoice discount: -${formatINR(computed.invDisc)}`);
  lines.push(`Taxable value: ${formatINR(invoice.taxable)}`);
  if (!nonGst) {
    if (invoice.inter || invoice.igst > 0) {
      lines.push(`IGST: ${formatINR(invoice.igst)}`);
    } else {
      lines.push(`CGST: ${formatINR(invoice.cgst)}   SGST: ${formatINR(invoice.sgst)}`);
    }
    lines.push(`Tax total: ${formatINR(invoice.cgst + invoice.sgst + invoice.igst)}`);
  } else {
    lines.push('Tax: Non-GST (Rs.0)');
  }
  lines.push(`Grand total: ${formatINR(invoice.total)}`);
  lines.push(`Payment method: ${invoice.method}`);
  lines.push(`Amount received: ${formatINR(invoice.paid)}`);
  lines.push(`Balance: ${formatINR(balanceDue)}`);
  if (invoice.notes) lines.push(`Notes: ${invoice.notes}`);
  lines.push('');
  lines.push('Thank you for your business. Computer-generated invoice.');
  return lines;
}

function encodeEscPos(lines: string[], printer: PrinterProfile): Uint8Array {
  const bytes: number[] = [];
  const push = (...values: number[]) => bytes.push(...values);
  const pushText = (text: string) => {
    bytes.push(...Array.from(new TextEncoder().encode(escposText(text))));
  };
  const setAlign = (align: 0 | 1 | 2) => push(0x1b, 0x61, align);
  const setBold = (on: boolean) => push(0x1b, 0x45, on ? 1 : 0);
  const setSize = (n: number) => push(0x1d, 0x21, n);

  push(0x1b, 0x40); // initialize
  // Density command used by many 58mm ESC/POS clones (ignored safely otherwise).
  push(0x12, 0x23, Math.min(3, Math.max(0, Number(printer.density) || 0)));
  const effectivePrinter = asBluetoothCompactPrinter(asReceiptPrinter(printer));
  if (printer.connectionType === 'web-bluetooth') {
    // Tighter line spacing (default is ~30 dots) to save roll paper.
    push(0x1b, 0x33, 28);
  }
  const bodySize = getEscPosFontSizeCode(effectivePrinter.fontSize);
  const headerSize = bodySize;
  const totalSize = bodySize;

  lines.forEach((line, idx) => {
    if (idx === 0) {
      setAlign(1);
      setBold(true);
      setSize(headerSize);
      pushText(line.trim());
      push(0x0a);
      setSize(bodySize);
      setBold(effectivePrinter.bold);
      return;
    }
    if (line.startsWith('---')) {
      setAlign(0);
      setBold(false);
      pushText(line);
      push(0x0a);
      setBold(effectivePrinter.bold);
      return;
    }
    if (line.includes('GRAND TOTAL')) {
      setAlign(0);
      setBold(true);
      setSize(totalSize);
      pushText(line);
      push(0x0a);
      setSize(bodySize);
      setBold(effectivePrinter.bold);
      return;
    }
    const trimmed = line.trim();
    const centered =
      trimmed.length > 0 &&
      Math.abs(line.length - trimmed.length) >= 4 &&
      !line.includes('  ');
    setAlign(centered ? 1 : 0);
    pushText(centered ? trimmed : line);
    push(0x0a);
  });

  setAlign(0);
  setBold(false);
  setSize(0x00);
  push(0x0a);
  if (printer.connectionType !== 'web-bluetooth') push(0x0a);
  push(0x1d, 0x56, 0x42, 0x00); // partial cut if supported; harmless on printers without cutter
  return new Uint8Array(bytes);
}

export function buildReceiptEscPos(
  invoice: Invoice,
  business: BusinessProfile,
  products: Product[],
  printer: PrinterProfile,
  opts: ReceiptBuildOptions = {},
): Uint8Array {
  return encodeEscPos(
    buildReceiptLines(invoice, business, products, printer, opts),
    printer,
  );
}

export function buildTestReceiptEscPos(printer: PrinterProfile, shopName?: string): Uint8Array {
  const width = getCharsPerLine(asBluetoothCompactPrinter(printer));
  const lines = [
    center(shopName || printer.displayName || 'Printer Test', width),
    divider(width),
    center('THERMAL PRINTER TEST', width),
    divider(width),
    `Device: ${printer.displayName}`,
    `Brand/Model: ${printer.brand || '-'} ${printer.model || ''}`.trim(),
    `Driver: ${printer.windowsDriverName || '-'}`,
    `Connection: ${printer.connectionType}`,
    `Paper: ${printer.paperWidthMm}mm / printable ${printer.printableWidthMm}mm`,
    `Density: ${printer.density}  Font: ${printer.fontSize}  Bold: ${printer.bold ? 'Yes' : 'No'}`,
    `Time: ${new Date().toLocaleString('en-IN')}`,
    divider(width),
    center('If this text is readable,', width),
    center('printing is configured correctly.', width),
    '',
  ];
  return encodeEscPos(lines, printer);
}

export function getReceiptPrinters(settings: HardwareSettings): PrinterProfile[] {
  return settings.printers.filter((p) => p.enabled && p.role === 'receipt');
}

export function getDefaultReceiptPrinter(settings: HardwareSettings): PrinterProfile | undefined {
  const receiptPrinters = getReceiptPrinters(settings);
  const receiptPrinter =
    receiptPrinters.find((p) => p.id === settings.defaultPrinterId) ||
    receiptPrinters.find((p) => p.id === settings.printers.find((x) => x.role === 'receipt')?.id) ||
    receiptPrinters[0];
  if (receiptPrinter) return receiptPrinter;
  // No receipt-role printer available: fall back to the enabled P58D / label
  // printer so manual billing and Smart Billing/POS can still print the bill
  // with the same compact 58mm receipt layout.
  const labelPrinters = getLabelPrinters(settings);
  return (
    labelPrinters.find((p) => p.id === settings.defaultLabelPrinterId) ||
    labelPrinters[0]
  );
}

export function getLabelPrinters(settings: HardwareSettings): PrinterProfile[] {
  return settings.printers.filter((p) => p.enabled && p.role === 'label');
}

export function getDefaultLabelPrinter(settings: HardwareSettings): PrinterProfile | undefined {
  const labelPrinters = getLabelPrinters(settings);
  return (
    labelPrinters.find((p) => p.id === settings.defaultLabelPrinterId) || labelPrinters[0]
  );
}

/**
 * Printers that should receive the invoice bill when "Print Both Printers" is
 * used: the default receipt printer (POSIFLOW 58mm) and the default barcode
 * label printer (P58D).
 */
export function getDualInvoicePrinters(settings: HardwareSettings): PrinterProfile[] {
  const targets: PrinterProfile[] = [];
  for (const printer of [getDefaultReceiptPrinter(settings), getDefaultLabelPrinter(settings)]) {
    if (printer && printer.enabled && !targets.some((t) => t.id === printer.id)) {
      targets.push(printer);
    }
  }
  return targets;
}

export function isDirectPrintAvailable(printer: PrinterProfile): boolean {
  if (!printer.enabled || !printer.directPrintEnabled) return false;
  if (printer.connectionType === 'browser-print') return false;
  if (printer.connectionType === 'windows-driver' && !printer.windowsPrinterName) return false;
  if (printer.connectionType === 'network' && !printer.networkHost) return false;
  return true;
}

export interface DualPrintOutcome {
  directResults: Array<{ printer: PrinterProfile; result: PrintResult }>;
  browserPrinters: PrinterProfile[];
}

/**
 * Sends the invoice bill (ESC/POS receipt text) to every target printer. Any
 * printer that cannot be reached directly (browser-print, direct print off, or
 * a failed direct attempt) is returned in browserPrinters so the caller can
 * fall back to the browser/Windows print dialog for it.
 */
export async function printInvoiceToPrinters(
  invoice: Invoice,
  business: BusinessProfile,
  products: Product[],
  printers: PrinterProfile[],
  cashierName?: string,
): Promise<DualPrintOutcome> {
  const directResults: Array<{ printer: PrinterProfile; result: PrintResult }> = [];
  const browserPrinters: PrinterProfile[] = [];
  for (const printer of printers) {
    if (!isDirectPrintAvailable(printer)) {
      browserPrinters.push(printer);
      continue;
    }
    const result = await printInvoiceDirect(invoice, business, products, printer, cashierName);
    directResults.push({ printer, result });
    if (!result.ok) browserPrinters.push(printer);
  }
  return { directResults, browserPrinters };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function getBridgeToken(): string {
  try {
    return localStorage.getItem(BRIDGE_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setBridgeToken(token: string): void {
  try {
    if (token) localStorage.setItem(BRIDGE_TOKEN_KEY, token);
    else localStorage.removeItem(BRIDGE_TOKEN_KEY);
  } catch {
    // Ignore storage restrictions
  }
}

function normalizeBridgeUrl(printer: PrinterProfile): string {
  const url = String(printer.bridgeUrl || '').trim().replace(/\/+$/, '');
  if (!url) throw new Error('Local print bridge URL is not configured for this printer.');
  return url;
}

async function bridgeFetch(
  printer: PrinterProfile,
  path: string,
  init: RequestInit = {},
): Promise<Record<string, unknown>> {
  const base = normalizeBridgeUrl(printer);
  const headers = new Headers(init.headers);
  if (init.body) headers.set('Content-Type', 'application/json');
  const token = getBridgeToken();
  if (token) headers.set('x-bridge-token', token);
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 10000);
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, { ...init, headers, signal: controller.signal });
  } catch (err) {
    throw new Error(
      `Cannot reach local print bridge at ${base}. Start the bridge on this computer and verify its URL. (${err instanceof Error ? err.message : 'network error'})`,
    );
  } finally {
    window.clearTimeout(timeout);
  }
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }
  if (!res.ok || data.ok === false) {
    const message =
      typeof data.error === 'string'
        ? data.error
        : typeof data.message === 'string'
          ? data.message
          : `Print bridge request failed (${res.status})`;
    throw new Error(message);
  }
  return data;
}

interface SerialPrinterLike {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  writable: WritableStream<Uint8Array> | null;
  readable: ReadableStream<Uint8Array> | null;
}

type PrinterSerialNavigator = Navigator & {
  serial?: {
    requestPort: (opts?: unknown) => Promise<SerialPrinterLike>;
    getPorts: () => Promise<SerialPrinterLike[]>;
  };
};

interface BleCharacteristicLike {
  uuid?: string;
  properties?: {
    write?: boolean;
    writeWithoutResponse?: boolean;
  };
  writeValue: (value: Uint8Array) => Promise<void>;
  writeValueWithoutResponse?: (value: Uint8Array) => Promise<void>;
}

interface BleServiceLike {
  uuid?: string;
  getCharacteristic: (uuid: string) => Promise<BleCharacteristicLike>;
  getCharacteristics?: () => Promise<BleCharacteristicLike[]>;
}

interface BleGattLike {
  connected: boolean;
  connect: () => Promise<unknown>;
  disconnect: () => void;
  getPrimaryService: (uuid: string) => Promise<BleServiceLike>;
  getPrimaryServices?: () => Promise<BleServiceLike[]>;
}

interface BleDeviceLike {
  name?: string;
  gatt?: BleGattLike;
}

type BluetoothNavigator = Navigator & {
  bluetooth?: {
    requestDevice: (opts: unknown) => Promise<BleDeviceLike>;
  };
};

interface BleConnection {
  device: BleDeviceLike;
  serviceUuid: string;
  characteristicUuid: string;
  characteristic: BleCharacteristicLike;
}

const COMMON_BLE_PRINTER_SERVICES = [
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000fff0-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000ff10-0000-1000-8000-00805f9b34fb',
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
];

const COMMON_BLE_WRITE_CHARACTERISTICS = [
  '0000ff02-0000-1000-8000-00805f9b34fb',
  '0000fff2-0000-1000-8000-00805f9b34fb',
  '0000ffe1-0000-1000-8000-00805f9b34fb',
  '0000ff01-0000-1000-8000-00805f9b34fb',
  '0000ffe9-0000-1000-8000-00805f9b34fb',
  '00002af1-0000-1000-8000-00805f9b34fb',
  '0000ae01-0000-1000-8000-00805f9b34fb',
  '49535343-8841-43f4-a8d4-ecbe34729bb3',
  '6e400002-b5a3-f393-e0a9-e50e24dcca9e',
];

function isWritableCharacteristic(characteristic: BleCharacteristicLike): boolean {
  if (characteristic.properties) {
    return Boolean(
      characteristic.properties.write || characteristic.properties.writeWithoutResponse,
    );
  }
  return Boolean(
    characteristic.uuid &&
      (characteristic.writeValue || characteristic.writeValueWithoutResponse),
  );
}

async function discoverBleWriteCharacteristic(
  gatt: BleGattLike,
): Promise<{ serviceUuid: string; characteristicUuid: string; characteristic: BleCharacteristicLike } | null> {
  const services: BleServiceLike[] = [];
  const seen = new Set<string>();
  if (gatt.getPrimaryServices) {
    try {
      const all = await gatt.getPrimaryServices();
      for (const service of all) services.push(service);
    } catch {
      // Ignore; fall back to known service UUIDs below.
    }
  }
  for (const serviceUuid of COMMON_BLE_PRINTER_SERVICES) {
    try {
      const service = await gatt.getPrimaryService(serviceUuid);
      if (service) {
        const key = String(service.uuid || serviceUuid).toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          services.push(service);
        }
      }
    } catch {
      // Service not present on this device; try the next candidate.
    }
  }

  for (const service of services) {
    let characteristics: BleCharacteristicLike[] = [];
    if (service.getCharacteristics) {
      try {
        characteristics = await service.getCharacteristics();
      } catch {
        characteristics = [];
      }
    }
    if (characteristics.length === 0) {
      for (const cUuid of COMMON_BLE_WRITE_CHARACTERISTICS) {
        try {
          const c = await service.getCharacteristic(cUuid);
          if (c) characteristics.push(c);
        } catch {
          // Characteristic not on this service; try the next candidate.
        }
      }
    }
    const writable = characteristics.find(isWritableCharacteristic);
    if (writable) {
      return {
        serviceUuid: String(service.uuid || 'unknown-service'),
        characteristicUuid:
          String(writable.uuid || 'unknown-characteristic'),
        characteristic: writable,
      };
    }
  }
  return null;
}

const serialPrinterPorts = new Map<string, SerialPrinterLike>();
const bleConnections = new Map<string, BleConnection>();

export function isWebSerialPrinterSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator;
}

export function isWebBluetoothSupported(): boolean {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
}

export function isBluetoothPrinterConnected(printerId: string): boolean {
  const conn = bleConnections.get(printerId);
  return Boolean(conn?.device.gatt?.connected);
}

function setState(
  printer: PrinterProfile,
  status: 'idle' | 'verifying' | 'connected' | 'error',
  detail: string,
  transport?: string,
) {
  setPrinterRuntimeState(printer.id, { status, detail, transport: transport || printer.connectionType });
}

export async function verifyPrinterConnection(printer: PrinterProfile): Promise<string> {
  setState(printer, 'verifying', `Checking ${printer.connectionType} connection...`);
  try {
    if (printer.connectionType === 'browser-print') {
      throw new Error(
        'Browser printing uses the Windows/browser print dialog. Use Print Preview for that; direct thermal printing requires a supported direct connection.',
      );
    }
    if (printer.connectionType === 'windows-driver') {
      if (!printer.windowsPrinterName) {
        throw new Error('Windows printer name is not configured for this profile.');
      }
      const data = await bridgeFetch(printer, '/health');
      const printers = Array.isArray(data.printers) ? (data.printers as string[]) : [];
      const matched = printers.some(
        (name) => name.toLowerCase() === printer.windowsPrinterName.toLowerCase(),
      );
      if (printers.length > 0 && !matched) {
        throw new Error(
          `Print bridge is reachable, but Windows printer "${printer.windowsPrinterName}" was not found. Installed printers: ${printers.join(', ')}`,
        );
      }
      const detail = matched
        ? `Bridge reachable and Windows printer "${printer.windowsPrinterName}" matched.`
        : `Print bridge reachable at ${printer.bridgeUrl}. Printer name "${printer.windowsPrinterName}" will be used with the Windows driver.`;
      setState(printer, 'connected', detail);
      addDeviceLog(printer.id, 'info', 'Bridge and printer verified');
      return detail;
    }
    if (printer.connectionType === 'network') {
      if (!printer.networkHost) throw new Error('Network printer host/IP is not configured.');
      const data = await bridgeFetch(printer, '/health');
      const detail = `Print bridge reachable at ${printer.bridgeUrl}. Network target ${printer.networkHost}:${printer.networkPort}.`;
      setState(printer, 'connected', detail);
      addDeviceLog(printer.id, 'info', `Network bridge verified for ${printer.networkHost}:${printer.networkPort}`);
      return detail;
    }
    if (printer.connectionType === 'web-serial') {
      const existing = serialPrinterPorts.get(printer.id);
      if (existing?.writable) {
        const detail = `Web Serial printer port is open at ${printer.baudRate} baud.`;
        setState(printer, 'connected', detail);
        return detail;
      }
      const nav = navigator as PrinterSerialNavigator;
      if (!nav.serial) {
        throw new Error(
          'Web Serial API is not available in this browser. Use Chrome/Edge over HTTPS or localhost.',
        );
      }
      const port = await nav.serial.requestPort();
      await port.open({ baudRate: Number(printer.baudRate) || 9600 });
      if (!port.writable) {
        try {
          await port.close();
        } catch {
          // ignore
        }
        throw new Error('Serial printer port opened without a writable stream.');
      }
      serialPrinterPorts.set(printer.id, port);
      const detail = `Web Serial printer port open at ${Number(printer.baudRate) || 9600} baud.`;
      setState(printer, 'connected', detail);
      addDeviceLog(printer.id, 'info', 'Web Serial printer port opened');
      return detail;
    }
    if (printer.connectionType === 'web-bluetooth') {
      const existing = bleConnections.get(printer.id);
      if (existing?.device.gatt?.connected) {
        const detail = `Bluetooth GATT device is connected${
          existing.device.name ? `: ${existing.device.name}` : ''
        }.`;
        setState(printer, 'connected', detail);
        return detail;
      }
      const nav = navigator as BluetoothNavigator;
      if (!nav.bluetooth) {
        throw new Error(
          'Web Bluetooth is not available in this browser. Use Chrome/Edge over HTTPS or localhost, or use a local bridge / Windows driver.',
        );
      }
      const configuredServiceUuid = String(printer.bluetoothServiceUuid || '')
        .trim()
        .toLowerCase();
      const configuredCharacteristicUuid = String(
        printer.bluetoothCharacteristicUuid || '',
      )
        .trim()
        .toLowerCase();
      const optionalServices = Array.from(
        new Set(
          [
            ...(configuredServiceUuid ? [configuredServiceUuid] : []),
            ...COMMON_BLE_PRINTER_SERVICES,
          ].filter(Boolean),
        ),
      );
      let device: BleDeviceLike;
      try {
        device = await nav.bluetooth.requestDevice({
          ...(printer.bluetoothDeviceNamePrefix
            ? { filters: [{ namePrefix: printer.bluetoothDeviceNamePrefix }] }
            : { acceptAllDevices: true }),
          optionalServices,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (/User cancelled/i.test(message) || /chooser/i.test(message)) {
          throw new Error('Bluetooth device selection was cancelled.');
        }
        throw new Error(`Bluetooth device selection failed: ${message}`);
      }
      if (!device.gatt) throw new Error('Selected Bluetooth device has no GATT interface.');
      await device.gatt.connect();
      let serviceUuid = configuredServiceUuid;
      let characteristicUuid = configuredCharacteristicUuid;
      let characteristic: BleCharacteristicLike | null = null;
      try {
        if (serviceUuid && characteristicUuid) {
          const service = await device.gatt.getPrimaryService(serviceUuid);
          characteristic = await service.getCharacteristic(characteristicUuid);
        } else {
          const discovered = await discoverBleWriteCharacteristic(device.gatt);
          if (discovered) {
            serviceUuid = discovered.serviceUuid;
            characteristicUuid = discovered.characteristicUuid;
            characteristic = discovered.characteristic;
          }
        }
      } catch (err) {
        try {
          device.gatt.disconnect();
        } catch {
          // ignore cleanup failure
        }
        const message = err instanceof Error ? err.message : String(err);
        throw new Error(
          `Connected to Bluetooth device "${device.name || 'Unknown'}", but the configured BLE service/characteristic could not be used: ${message}`,
        );
      }
      if (!characteristic || !serviceUuid || !characteristicUuid) {
        try {
          device.gatt.disconnect();
        } catch {
          // ignore cleanup failure
        }
        throw new Error(
          `Connected to Bluetooth device "${device.name || 'Unknown'}", but no writable BLE GATT characteristic was found. Many 58mm label printers use Bluetooth Classic SPP/COM port instead of BLE GATT. For SPP, pair in Windows and use Print Label (browser/Windows dialog) or a Windows driver + print bridge; or enter the printer's BLE service and write characteristic UUIDs in Hardware / Devices.`,
        );
      }
      bleConnections.set(printer.id, {
        device,
        serviceUuid,
        characteristicUuid,
        characteristic,
      });
      if (printer.bluetoothServiceUuid || printer.bluetoothCharacteristicUuid) {
        addDeviceLog(printer.id, 'info', 'Bluetooth GATT connected with configured UUIDs');
      } else {
        addDeviceLog(
          printer.id,
          'info',
          `Bluetooth GATT connected using discovered service ${serviceUuid} / characteristic ${characteristicUuid}`,
        );
      }
      const detail = `Bluetooth GATT connected to ${device.name || 'selected device'} (service ${serviceUuid}, characteristic ${characteristicUuid}).`;
      setState(printer, 'connected', detail);
      return detail;
    }
    throw new Error(`Unsupported connection type: ${printer.connectionType}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Connection verification failed.';
    setState(printer, 'error', message);
    addDeviceLog(printer.id, 'error', message);
    throw err instanceof Error ? err : new Error(message);
  }
}

export async function disconnectPrinter(printer: PrinterProfile): Promise<void> {
  try {
    if (printer.connectionType === 'web-serial') {
      const port = serialPrinterPorts.get(printer.id);
      if (port) {
        try {
          await port.close();
        } catch {
          // ignore
        }
        serialPrinterPorts.delete(printer.id);
      }
    } else if (printer.connectionType === 'web-bluetooth') {
      const conn = bleConnections.get(printer.id);
      try {
        conn?.device.gatt?.disconnect();
      } catch {
        // ignore
      }
      bleConnections.delete(printer.id);
    }
  } finally {
    setState(printer, 'idle', 'Disconnected.');
  }
}

export async function sendEscPosBytes(
  printer: PrinterProfile,
  bytes: Uint8Array,
): Promise<PrintResult> {
  const fail = (message: string): PrintResult => {
    addDeviceLog(printer.id, 'error', message);
    return {
      ok: false,
      status: 'failed',
      message,
      transport: printer.connectionType,
      bytes: bytes.length,
      at: Date.now(),
    };
  };

  try {
    if (printer.connectionType === 'windows-driver' || printer.connectionType === 'network') {
      if (printer.connectionType === 'windows-driver' && !printer.windowsPrinterName) {
        return fail('Windows printer name is not configured for this profile.');
      }
      if (printer.connectionType === 'network' && !printer.networkHost) {
        return fail('Network printer host/IP is not configured for this profile.');
      }
      const payload = {
        transport: printer.connectionType === 'network' ? 'network' : 'windows',
        printerName: printer.windowsPrinterName,
        host: printer.networkHost,
        port: printer.networkPort,
        dataBase64: bytesToBase64(bytes),
      };
      const data = await bridgeFetch(printer, '/print', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const message =
        typeof data.message === 'string'
          ? data.message
          : `Print job submitted to ${printer.connectionType === 'network' ? `network printer ${printer.networkHost}:${printer.networkPort}` : `Windows print spooler for "${printer.windowsPrinterName}"`}. Check paper output — submission does not confirm physical printing.`;
      addDeviceLog(printer.id, 'info', `Print job submitted (${bytes.length} bytes)`);
      return {
        ok: true,
        status: 'submitted',
        message,
        transport: printer.connectionType,
        bytes: bytes.length,
        at: Date.now(),
      };
    }
    if (printer.connectionType === 'web-serial') {
      const port = serialPrinterPorts.get(printer.id);
      if (!port?.writable) {
        return fail('Web Serial printer is not connected. Click Connect first.');
      }
      const writer = port.writable.getWriter();
      try {
        await writer.write(bytes);
      } finally {
        writer.releaseLock();
      }
      const message =
        'Bytes written to the serial printer port. Check paper output — writing to a port does not confirm physical printing.';
      addDeviceLog(printer.id, 'info', `Bytes written to serial printer (${bytes.length})`);
      return {
        ok: true,
        status: 'submitted',
        message,
        transport: printer.connectionType,
        bytes: bytes.length,
        at: Date.now(),
      };
    }
    if (printer.connectionType === 'web-bluetooth') {
      const conn = bleConnections.get(printer.id);
      if (!conn || !conn.device.gatt?.connected) {
        return fail('Bluetooth GATT printer is not connected. Click Connect first.');
      }
      const writeChunk = async (chunk: Uint8Array) => {
        if (conn.characteristic.writeValueWithoutResponse) {
          try {
            await conn.characteristic.writeValueWithoutResponse(chunk);
            return;
          } catch (err) {
            if (chunk.length <= 20) throw err;
          }
        }
        await conn.characteristic.writeValue(chunk);
      };
      let chunkSize = 180;
      let offset = 0;
      while (offset < bytes.length) {
        const chunk = bytes.slice(offset, offset + chunkSize);
        try {
          await writeChunk(chunk);
          offset += chunk.length;
          await new Promise((resolve) =>
            window.setTimeout(resolve, chunkSize > 20 ? 12 : 18),
          );
        } catch (err) {
          if (chunkSize > 20) {
            chunkSize = Math.max(20, Math.floor(chunkSize / 2));
            await new Promise((resolve) => window.setTimeout(resolve, 20));
            continue;
          }
          throw err;
        }
      }
      const message =
        'Bytes written to the Bluetooth GATT characteristic. Check paper output — GATT write does not confirm physical printing.';
      addDeviceLog(printer.id, 'info', `Bytes written to Bluetooth printer (${bytes.length})`);
      return {
        ok: true,
        status: 'submitted',
        message,
        transport: printer.connectionType,
        bytes: bytes.length,
        at: Date.now(),
      };
    }
    if (printer.connectionType === 'browser-print') {
      return fail(
        'Direct thermal printing is not available for Browser Print. Use Print Preview / Browser Print instead.',
      );
    }
    return fail(`Unsupported connection type: ${printer.connectionType}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Print failed.';
    setState(printer, 'error', message);
    return fail(message);
  }
}

export async function printInvoiceDirect(
  invoice: Invoice,
  business: BusinessProfile,
  products: Product[],
  printer: PrinterProfile,
  cashierName?: string,
): Promise<PrintResult> {
  if (!printer.directPrintEnabled) {
    const message =
      'Direct thermal printing is disabled for this printer. Enable it in Hardware Settings first.';
    addDeviceLog(printer.id, 'error', message);
    return {
      ok: false,
      status: 'failed',
      message,
      transport: printer.connectionType,
      bytes: 0,
      at: Date.now(),
    };
  }
  const bytes = buildReceiptEscPos(invoice, business, products, printer, { cashierName });
  return sendEscPosBytes(printer, bytes);
}

/**
 * Prints the invoice over the target printer's connection (for example the
 * P58D Bluetooth printer) while using another printer profile's design
 * settings (font size, density, bold, 58mm receipt layout) so the paper output
 * matches the POSIFLOW receipt design exactly.
 */
export async function printInvoiceWithDesign(
  invoice: Invoice,
  business: BusinessProfile,
  products: Product[],
  targetPrinter: PrinterProfile,
  designPrinter: PrinterProfile,
  cashierName?: string,
): Promise<PrintResult> {
  if (!targetPrinter.directPrintEnabled) {
    const message =
      'Direct thermal printing is disabled for this printer. Enable it in Hardware Settings first.';
    addDeviceLog(targetPrinter.id, 'error', message);
    return {
      ok: false,
      status: 'failed',
      message,
      transport: targetPrinter.connectionType,
      bytes: 0,
      at: Date.now(),
    };
  }
  const design: PrinterProfile = {
    ...designPrinter,
    role: 'receipt',
    connectionType: targetPrinter.connectionType,
  };
  const bytes = buildReceiptEscPos(invoice, business, products, design, { cashierName });
  return sendEscPosBytes(targetPrinter, bytes);
}

export async function printTestPage(
  printer: PrinterProfile,
  shopName?: string,
): Promise<PrintResult> {
  const bytes = buildTestReceiptEscPos(printer, shopName);
  const result = await sendEscPosBytes(printer, bytes);
  setLastTestResult({
    printerId: printer.id,
    ok: result.ok,
    message: result.message,
  });
  return result;
}

function buildPdfBytes(
  lines: string[],
  opts: { paperWidthMm?: number; fontSize?: number; title?: string },
): Uint8Array {
  const widthMm = opts.paperWidthMm || 210;
  const pageWidth = Math.max(164, (widthMm / 25.4) * 72);
  const fontSize = opts.fontSize || Math.max(7, Math.min(11, pageWidth / 48));
  const lineHeight = fontSize * 1.35;
  const pageHeight =
    widthMm <= 80
      ? Math.max(300, 48 + lines.length * lineHeight + 48)
      : 841.89;
  return buildSimplePdf(lines, {
    pageWidth: widthMm <= 80 ? pageWidth : 595.28,
    pageHeight,
    fontSize,
    lineHeight,
    margin: widthMm <= 80 ? 12 : 32,
    title: opts.title,
  });
}

export function downloadBytesFile(bytes: Uint8Array, filename: string, mime: string): void {
  const blob = new Blob([bytes as unknown as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadInvoicePdf(
  invoice: Invoice,
  business: BusinessProfile,
  products: Product[],
  cashierName?: string,
  paperWidthMm = 58,
): void {
  const lines = buildInvoiceDocumentLines(invoice, business, products, cashierName);
  const bytes = buildPdfBytes(lines, {
    paperWidthMm,
    title: `${invoice.type} ${invoice.no}`,
  });
  const safeNo = String(invoice.no || 'invoice').replace(/[^A-Za-z0-9._-]+/g, '-');
  downloadBytesFile(bytes, `invoice-${safeNo}.pdf`, 'application/pdf');
}

export function formatPrintResult(result: PrintResult): string {
  return result.ok
    ? `Submitted (${result.bytes} bytes): ${result.message}`
    : `Failed: ${result.message}`;
}

export function formatCurrencyForDisplay(amount: number): string {
  return formatINR(amount);
}
