import type { Product } from '../types';
import { encodeCode128B } from './barcode';

export type LabelSizePreset = '55x25' | '55x30' | '55x38' | '55x50' | 'custom';

export type LabelTemplateId =
  | 'name_barcode_sku'
  | 'name_barcode_price'
  | 'name_barcode_sku_price'
  | 'barcode_only';

export type LabelAlignment = 'left' | 'center' | 'right';

export interface BarcodeLabelSettings {
  sizePreset: LabelSizePreset;
  widthMm: number;
  heightMm: number;
  template: LabelTemplateId;
  showName: boolean;
  showSku: boolean;
  showPrice: boolean;
  showHumanReadable: boolean;
  barcodeHeightMm: number;
  textSizePt: number;
  bold: boolean;
  alignment: LabelAlignment;
  marginMm: number;
}

export interface LabelSizePresetOption {
  id: Exclude<LabelSizePreset, 'custom'>;
  label: string;
  widthMm: number;
  heightMm: number;
}

export const LABEL_SIZE_PRESETS: LabelSizePresetOption[] = [
  { id: '55x25', label: '55 × 25 mm', widthMm: 55, heightMm: 25 },
  { id: '55x30', label: '55 × 30 mm', widthMm: 55, heightMm: 30 },
  { id: '55x38', label: '55 × 38 mm', widthMm: 55, heightMm: 38 },
  { id: '55x50', label: '55 × 50 mm', widthMm: 55, heightMm: 50 },
];

export const LABEL_TEMPLATES: Array<{ id: LabelTemplateId; label: string }> = [
  { id: 'name_barcode_sku', label: 'Product name + barcode + SKU' },
  { id: 'name_barcode_price', label: 'Product name + barcode + price' },
  { id: 'name_barcode_sku_price', label: 'Product name + barcode + SKU + price' },
  { id: 'barcode_only', label: 'Barcode only' },
];

/** Effective printable width of the P58D / SRS58D print head at 203 DPI. */
export const P58D_PRINTABLE_WIDTH_MM = 48;
export const P58D_MAX_WIDTH_MM = 58;
export const P58D_DPI = 203;

export function defaultBarcodeLabelSettings(): BarcodeLabelSettings {
  return {
    sizePreset: '55x30',
    widthMm: 55,
    heightMm: 30,
    template: 'name_barcode_sku',
    showName: true,
    showSku: true,
    showPrice: false,
    showHumanReadable: true,
    barcodeHeightMm: 10,
    textSizePt: 8,
    bold: true,
    alignment: 'center',
    marginMm: 2,
  };
}

export function applyLabelTemplate(
  settings: BarcodeLabelSettings,
  template: LabelTemplateId,
): BarcodeLabelSettings {
  switch (template) {
    case 'name_barcode_sku':
      return {
        ...settings,
        template,
        showName: true,
        showSku: true,
        showPrice: false,
        showHumanReadable: true,
      };
    case 'name_barcode_price':
      return {
        ...settings,
        template,
        showName: true,
        showSku: false,
        showPrice: true,
        showHumanReadable: true,
      };
    case 'name_barcode_sku_price':
      return {
        ...settings,
        template,
        showName: true,
        showSku: true,
        showPrice: true,
        showHumanReadable: true,
      };
    case 'barcode_only':
    default:
      return {
        ...settings,
        template: 'barcode_only',
        showName: false,
        showSku: false,
        showPrice: false,
        showHumanReadable: false,
      };
  }
}

export function applyLabelSizePreset(
  settings: BarcodeLabelSettings,
  preset: LabelSizePreset,
): BarcodeLabelSettings {
  if (preset === 'custom') {
    return { ...settings, sizePreset: 'custom' };
  }
  const found = LABEL_SIZE_PRESETS.find((p) => p.id === preset);
  if (!found) return { ...settings, sizePreset: preset };
  return {
    ...settings,
    sizePreset: preset,
    widthMm: found.widthMm,
    heightMm: found.heightMm,
  };
}

/** Actual saved barcode first (leading zeros preserved), then SKU fallback. */
export function getProductLabelCode(product: Product): string {
  return String(product.barcode || product.sku || '').trim();
}

export function validateLabelSettings(settings: BarcodeLabelSettings): string | null {
  const width = Number(settings.widthMm);
  const height = Number(settings.heightMm);
  if (!Number.isFinite(width) || !Number.isFinite(height)) {
    return 'Enter a valid label width and height.';
  }
  if (width < 20 || width > 100) {
    return 'Label width must be between 20mm and 100mm.';
  }
  if (height < 15 || height > 120) {
    return 'Label height must be between 15mm and 120mm.';
  }
  if (width > P58D_MAX_WIDTH_MM + 0.01) {
    return `P58D maximum paper width is ${P58D_MAX_WIDTH_MM}mm. Reduce the label width.`;
  }
  if (!Number.isFinite(settings.marginMm) || settings.marginMm < 0 || settings.marginMm > 10) {
    return 'Label margin must be between 0mm and 10mm.';
  }
  if (
    !Number.isFinite(settings.barcodeHeightMm) ||
    settings.barcodeHeightMm < 4 ||
    settings.barcodeHeightMm > height
  ) {
    return 'Barcode height must be at least 4mm and fit inside the label height.';
  }
  if (
    !Number.isFinite(settings.textSizePt) ||
    settings.textSizePt < 5 ||
    settings.textSizePt > 20
  ) {
    return 'Text size must be between 5pt and 20pt.';
  }
  if (width - settings.marginMm * 2 < 15) {
    return 'Label margins leave too little printable width.';
  }
  if (settings.showHumanReadable === false && !settings.showName && !settings.showSku && !settings.showPrice && settings.template !== 'barcode_only') {
    return 'Enable at least one label field, or choose the Barcode only template.';
  }
  return null;
}

export function validateLabelProducts(products: Product[]): string | null {
  if (products.length === 0) return 'Select at least one product to print.';
  const missing = products.filter((p) => !getProductLabelCode(p));
  if (missing.length > 0) {
    return `No barcode or SKU for: ${missing
      .slice(0, 4)
      .map((p) => p.name)
      .join(', ')}${missing.length > 4 ? '…' : ''}. Add a barcode in Inventory first.`;
  }
  return null;
}

export interface LabelContentMetrics {
  contentWidthMm: number;
  contentHeightMm: number;
  moduleWidthMm: number;
  moduleDotsAt203Dpi: number;
  totalModules: number;
}

export function getLabelContentMetrics(
  code: string,
  settings: BarcodeLabelSettings,
): LabelContentMetrics {
  const encoded = encodeCode128B(code);
  const contentWidthMm = Math.min(
    P58D_PRINTABLE_WIDTH_MM,
    Math.max(0, settings.widthMm - settings.marginMm * 2),
  );
  const contentHeightMm = Math.max(
    0,
    settings.heightMm - settings.marginMm * 2,
  );
  const totalModulesWithQuiet = encoded.totalModules + 20;
  const moduleWidthMm = contentWidthMm / Math.max(1, totalModulesWithQuiet);
  return {
    contentWidthMm,
    contentHeightMm,
    moduleWidthMm,
    moduleDotsAt203Dpi: moduleWidthMm * (P58D_DPI / 25.4),
    totalModules: totalModulesWithQuiet,
  };
}

const STORAGE_PREFIX = 'shoipq_label_design_';

export function loadLabelSettings(businessId: number | string): BarcodeLabelSettings {
  const fallback = defaultBarcodeLabelSettings();
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${businessId}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<BarcodeLabelSettings>;
    return sanitizeLabelSettings(parsed, fallback);
  } catch {
    return fallback;
  }
}

export function saveLabelSettings(
  businessId: number | string,
  settings: BarcodeLabelSettings,
): void {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${businessId}`, JSON.stringify(settings));
  } catch {
    // Storage may be unavailable (private mode); settings still work for this session.
  }
}

export function sanitizeLabelSettings(
  raw: Partial<BarcodeLabelSettings> | null | undefined,
  fallback = defaultBarcodeLabelSettings(),
): BarcodeLabelSettings {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const number = (value: unknown, fb: number, min: number, max: number) => {
    const n = Number(value);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fb;
  };
  const preset = LABEL_SIZE_PRESETS.some((p) => p.id === obj.sizePreset) ||
    obj.sizePreset === 'custom'
    ? (obj.sizePreset as LabelSizePreset)
    : fallback.sizePreset;
  const template = LABEL_TEMPLATES.some((t) => t.id === obj.template)
    ? (obj.template as LabelTemplateId)
    : fallback.template;
  const alignment: LabelAlignment =
    obj.alignment === 'left' || obj.alignment === 'right' || obj.alignment === 'center'
      ? obj.alignment
      : fallback.alignment;
  return {
    sizePreset: preset,
    widthMm: number(obj.widthMm, fallback.widthMm, 20, 100),
    heightMm: number(obj.heightMm, fallback.heightMm, 15, 120),
    template,
    showName: typeof obj.showName === 'boolean' ? obj.showName : fallback.showName,
    showSku: typeof obj.showSku === 'boolean' ? obj.showSku : fallback.showSku,
    showPrice: typeof obj.showPrice === 'boolean' ? obj.showPrice : fallback.showPrice,
    showHumanReadable:
      typeof obj.showHumanReadable === 'boolean'
        ? obj.showHumanReadable
        : fallback.showHumanReadable,
    barcodeHeightMm: number(obj.barcodeHeightMm, fallback.barcodeHeightMm, 4, 120),
    textSizePt: number(obj.textSizePt, fallback.textSizePt, 5, 20),
    bold: typeof obj.bold === 'boolean' ? obj.bold : fallback.bold,
    alignment,
    marginMm: number(obj.marginMm, fallback.marginMm, 0, 10),
  };
}
