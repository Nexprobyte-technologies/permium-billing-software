export type ScannerMode = 'hid' | 'serial';
export type ScannerSuffix = 'enter' | 'tab' | 'none';

export interface ScannerProfile {
  id: string;
  name: string;
  brand: string;
  model: string;
  mode: ScannerMode;
  suffix: ScannerSuffix;
  enabled: boolean;
  minLength: number;
  maxInterKeyMs: number;
  baudRate: number;
}

export type PrinterConnectionType =
  | 'windows-driver'
  | 'network'
  | 'web-serial'
  | 'web-bluetooth'
  | 'browser-print';

export type PrinterRole = 'receipt' | 'label';

export interface PrinterProfile {
  id: string;
  role: PrinterRole;
  displayName: string;
  brand: string;
  model: string;
  windowsDriverName: string;
  connectionType: PrinterConnectionType;
  paperWidthMm: number;
  printableWidthMm: number;
  density: number;
  fontSize: number;
  bold: boolean;
  directPrintEnabled: boolean;
  enabled: boolean;
  bridgeUrl: string;
  windowsPrinterName: string;
  networkHost: string;
  networkPort: number;
  comPort: string;
  baudRate: number;
  bluetoothDeviceNamePrefix: string;
  bluetoothServiceUuid: string;
  bluetoothCharacteristicUuid: string;
}

export interface HardwareSettings {
  scanners: ScannerProfile[];
  printers: PrinterProfile[];
  defaultPrinterId: string;
  defaultLabelPrinterId: string;
  autoPrintAfterSave: boolean;
  autoFocusScanner: boolean;
}

export const SCANNER_IDS = {
  t2600: 'tenkoto-t2600',
  t6900: 'tenkoto-t6900',
} as const;

export const PRINTER_IDS = {
  posiflow: 'posiflow-58',
  second: 'printer-2',
  p58d: 'p58d-label',
} as const;

export function defaultPrinters(): PrinterProfile[] {
  return [
    {
      id: PRINTER_IDS.posiflow,
      role: 'receipt',
      displayName: 'POSIFLOW 58mm Receipt Printer',
      brand: 'POSIFLOW',
      model: '58printer',
      windowsDriverName: 'POS-58',
      connectionType: 'windows-driver',
      paperWidthMm: 58,
      printableWidthMm: 48,
      density: 2,
      fontSize: 2,
      bold: true,
      directPrintEnabled: false,
      enabled: true,
      bridgeUrl: 'http://127.0.0.1:9100',
      windowsPrinterName: 'POS-58',
      networkHost: '192.168.1.100',
      networkPort: 9100,
      comPort: 'COM3',
      baudRate: 9600,
      bluetoothDeviceNamePrefix: '',
      bluetoothServiceUuid: '',
      bluetoothCharacteristicUuid: '',
    },
    {
      id: PRINTER_IDS.p58d,
      role: 'label',
      displayName: 'P58D Barcode Label Printer',
      brand: 'Shreyans',
      model: 'P58D / SRS58D',
      windowsDriverName: '',
      connectionType: 'browser-print',
      paperWidthMm: 58,
      printableWidthMm: 48,
      density: 2,
      fontSize: 2,
      bold: true,
      directPrintEnabled: false,
      enabled: true,
      bridgeUrl: 'http://127.0.0.1:9100',
      windowsPrinterName: '',
      networkHost: '',
      networkPort: 9100,
      comPort: '',
      baudRate: 9600,
      bluetoothDeviceNamePrefix: '',
      bluetoothServiceUuid: '',
      bluetoothCharacteristicUuid: '',
    },
    {
      id: PRINTER_IDS.second,
      role: 'receipt',
      displayName: 'Second Thermal Printer (Configure)',
      brand: '',
      model: '',
      windowsDriverName: '',
      connectionType: 'windows-driver',
      paperWidthMm: 58,
      printableWidthMm: 48,
      density: 2,
      fontSize: 2,
      bold: true,
      directPrintEnabled: false,
      enabled: true,
      bridgeUrl: 'http://127.0.0.1:9100',
      windowsPrinterName: '',
      networkHost: '',
      networkPort: 9100,
      comPort: '',
      baudRate: 9600,
      bluetoothDeviceNamePrefix: '',
      bluetoothServiceUuid: '',
      bluetoothCharacteristicUuid: '',
    },
  ];
}

export function defaultScanners(): ScannerProfile[] {
  return [
    {
      id: SCANNER_IDS.t2600,
      name: 'Orange Scanner - Model: T-2600',
      brand: 'Orange',
      model: 'T-2600',
      mode: 'hid',
      suffix: 'enter',
      enabled: true,
      minLength: 4,
      maxInterKeyMs: 150,
      baudRate: 9600,
    },
    {
      id: SCANNER_IDS.t6900,
      name: 'Blue Scanner - Model: T-6900',
      brand: 'Blue',
      model: 'T-6900',
      mode: 'hid',
      suffix: 'enter',
      enabled: true,
      minLength: 4,
      maxInterKeyMs: 150,
      baudRate: 9600,
    },
  ];
}

export function defaultHardwareSettings(): HardwareSettings {
  return {
    scanners: defaultScanners(),
    printers: defaultPrinters(),
    defaultPrinterId: PRINTER_IDS.posiflow,
    defaultLabelPrinterId: PRINTER_IDS.p58d,
    autoPrintAfterSave: false,
    autoFocusScanner: true,
  };
}

function str(value: unknown, fallback: string, maxLen = 160): string {
  if (value === undefined || value === null) return fallback;
  return String(value).trim().slice(0, maxLen) || fallback;
}

function optStr(value: unknown, maxLen = 200): string {
  if (value === undefined || value === null) return '';
  return String(value).trim().slice(0, maxLen);
}

function num(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  return Math.round(num(value, fallback, min, max));
}

function normalizeUuid(value: unknown): string {
  const s = optStr(value, 64).toLowerCase();
  if (!s) return '';
  return /^[0-9a-f-]{4,36}$/.test(s) ? s : '';
}

function normalizeUrl(value: unknown, fallback: string): string {
  const raw = optStr(value, 200) || fallback;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return fallback;
    return u.origin;
  } catch {
    return fallback;
  }
}

const VALID_SCANNER_MODES: ScannerMode[] = ['hid', 'serial'];
const VALID_SCANNER_SUFFIXES: ScannerSuffix[] = ['enter', 'tab', 'none'];
const VALID_CONNECTION_TYPES: PrinterConnectionType[] = [
  'windows-driver',
  'network',
  'web-serial',
  'web-bluetooth',
  'browser-print',
];

function normalizeScanner(raw: unknown, fallback: ScannerProfile): ScannerProfile {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const mode = VALID_SCANNER_MODES.includes(obj.mode as ScannerMode)
    ? (obj.mode as ScannerMode)
    : fallback.mode;
  const suffix = VALID_SCANNER_SUFFIXES.includes(obj.suffix as ScannerSuffix)
    ? (obj.suffix as ScannerSuffix)
    : fallback.suffix;
  return {
    id: str(obj.id, fallback.id, 48),
    name: str(obj.name, fallback.name, 80),
    brand: optStr(obj.brand, 60),
    model: optStr(obj.model, 60),
    mode,
    suffix,
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : fallback.enabled,
    minLength: clampInt(obj.minLength, fallback.minLength, 1, 64),
    maxInterKeyMs: clampInt(obj.maxInterKeyMs, fallback.maxInterKeyMs, 10, 500),
    baudRate: clampInt(obj.baudRate, fallback.baudRate, 300, 115200),
  };
}

const LEGACY_SCANNER_NAMES: Record<string, string> = {
  'Tenkoto T-2600 Scanner': 'Orange Scanner - Model: T-2600',
  'Tenkoto T-6900 Scanner': 'Blue Scanner - Model: T-6900',
};

function normalizePrinter(raw: unknown, fallback: PrinterProfile): PrinterProfile {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const connectionType = VALID_CONNECTION_TYPES.includes(obj.connectionType as PrinterConnectionType)
    ? (obj.connectionType as PrinterConnectionType)
    : fallback.connectionType;
  return {
    id: str(obj.id, fallback.id, 48),
    role: obj.role === 'label' || obj.role === 'receipt' ? obj.role : fallback.role,
    displayName: str(obj.displayName, fallback.displayName, 80),
    brand: optStr(obj.brand, 60),
    model: optStr(obj.model, 60),
    windowsDriverName: optStr(obj.windowsDriverName, 120),
    connectionType,
    paperWidthMm: num(obj.paperWidthMm, fallback.paperWidthMm, 20, 120),
    printableWidthMm: num(obj.printableWidthMm, fallback.printableWidthMm, 15, 110),
    density: clampInt(obj.density, fallback.density, 0, 3),
    fontSize: clampInt(obj.fontSize, fallback.fontSize, 1, 4),
    bold: typeof obj.bold === 'boolean' ? obj.bold : fallback.bold,
    directPrintEnabled:
      typeof obj.directPrintEnabled === 'boolean'
        ? obj.directPrintEnabled
        : fallback.directPrintEnabled,
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : fallback.enabled,
    bridgeUrl: normalizeUrl(obj.bridgeUrl, fallback.bridgeUrl),
    windowsPrinterName: optStr(obj.windowsPrinterName, 120),
    networkHost: optStr(obj.networkHost, 120),
    networkPort: clampInt(obj.networkPort, fallback.networkPort, 1, 65535),
    comPort: optStr(obj.comPort, 24).toUpperCase(),
    baudRate: clampInt(obj.baudRate, fallback.baudRate, 300, 115200),
    bluetoothDeviceNamePrefix: optStr(obj.bluetoothDeviceNamePrefix, 60),
    bluetoothServiceUuid: normalizeUuid(obj.bluetoothServiceUuid),
    bluetoothCharacteristicUuid: normalizeUuid(obj.bluetoothCharacteristicUuid),
  };
}

/**
 * Validates and fills defaults for hardware settings. Safe for old business
 * profiles that predate the hardware field (acts as a non-destructive migration).
 */
export function normalizeHardwareSettings(raw: unknown): HardwareSettings {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const defaults = defaultHardwareSettings();

  const rawScanners = Array.isArray(obj.scanners) ? (obj.scanners as unknown[]) : [];
  const scanners: ScannerProfile[] = defaults.scanners.map((fallback) => {
    const found = rawScanners.find(
      (item) => item && typeof item === 'object' && (item as Record<string, unknown>).id === fallback.id,
    );
    const normalized = normalizeScanner(found, fallback);
    if (LEGACY_SCANNER_NAMES[normalized.name]) {
      normalized.name = LEGACY_SCANNER_NAMES[normalized.name];
    }
    if (!normalized.brand && fallback.brand) normalized.brand = fallback.brand;
    if (!normalized.model && fallback.model) normalized.model = fallback.model;
    return normalized;
  });
  // Preserve any additional user-defined scanners beyond the two defaults.
  for (const item of rawScanners) {
    if (!item || typeof item !== 'object') continue;
    const id = String((item as Record<string, unknown>).id || '').trim();
    if (!id || scanners.some((s) => s.id === id)) continue;
    if (scanners.length >= 8) break;
    const normalized = normalizeScanner(item, defaults.scanners[0]);
    normalized.id = id.slice(0, 48);
    scanners.push(normalized);
  }

  const rawPrinters = Array.isArray(obj.printers) ? (obj.printers as unknown[]) : [];
  const printers: PrinterProfile[] = defaults.printers.map((fallback) => {
    const found = rawPrinters.find(
      (item) => item && typeof item === 'object' && (item as Record<string, unknown>).id === fallback.id,
    );
    return normalizePrinter(found, fallback);
  });
  for (const item of rawPrinters) {
    if (!item || typeof item !== 'object') continue;
    const id = String((item as Record<string, unknown>).id || '').trim();
    if (!id || printers.some((p) => p.id === id)) continue;
    if (printers.length >= 8) break;
    const normalizedRaw = normalizePrinter(item, defaults.printers[1]);
    normalizedRaw.id = id.slice(0, 48);
    printers.push(normalizedRaw);
  }

  const requestedDefault =
    typeof obj.defaultPrinterId === 'string' ? obj.defaultPrinterId.trim() : '';
  const defaultPrinterId = printers.some((p) => p.id === requestedDefault)
    ? requestedDefault
    : printers[0]?.id || PRINTER_IDS.posiflow;
  const requestedLabelDefault =
    typeof obj.defaultLabelPrinterId === 'string' ? obj.defaultLabelPrinterId.trim() : '';
  const defaultLabelPrinterId =
    printers.find((p) => p.id === requestedLabelDefault && p.role === 'label')?.id ||
    printers.find((p) => p.role === 'label')?.id ||
    printers.find((p) => p.id === PRINTER_IDS.p58d)?.id ||
    '';

  return {
    scanners,
    printers,
    defaultPrinterId,
    defaultLabelPrinterId,
    autoPrintAfterSave:
      typeof obj.autoPrintAfterSave === 'boolean' ? obj.autoPrintAfterSave : false,
    autoFocusScanner:
      typeof obj.autoFocusScanner === 'boolean' ? obj.autoFocusScanner : true,
  };
}

export function normalizeBarcodeValue(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 128);
}

export function normalizeAltBarcodes(raw: unknown): string[] {
  const parts = Array.isArray(raw)
    ? raw.map((v) => String(v ?? ''))
    : String(raw ?? '').split(/[\n,;|]+/);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const code = normalizeBarcodeValue(part);
    if (!code) continue;
    const key = code.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(code);
    if (out.length >= 24) break;
  }
  return out;
}

export function getHardwareSettingsFromProfile(profile: unknown): HardwareSettings {
  const p = (profile && typeof profile === 'object' ? profile : {}) as Record<string, unknown>;
  return normalizeHardwareSettings(p.hardware);
}
