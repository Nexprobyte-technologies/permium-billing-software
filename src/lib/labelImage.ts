import type { Product } from '../types';
import { encodeCode128B } from './barcode';
import {
  P58D_PRINTABLE_WIDTH_MM,
  getProductLabelCode,
  validateLabelProducts,
  validateLabelSettings,
  type BarcodeLabelSettings,
} from './barcodeLabel';
import type { BarcodeLabelPrintItem } from './labelPdf';
import { formatINR } from './billing';

const DOTS_PER_MM = 8; // 203 DPI ≈ 8 dots/mm
const PT_TO_DOTS = (DOTS_PER_MM * 25.4) / 72;

interface TextBlock {
  kind: 'text';
  lines: string[];
  sizePx: number;
  lineHeight: number;
  align: BarcodeLabelSettings['alignment'];
  weight: number;
}

interface BarcodeBlock {
  kind: 'barcode';
  widths: number[];
  heightPx: number;
}

type LabelBlock = TextBlock | BarcodeBlock;

const FONT_FAMILY = 'Arial, Helvetica, sans-serif';

function setFont(ctx: CanvasRenderingContext2D, sizePx: number, weight: number): void {
  ctx.font = `${weight} ${sizePx}px ${FONT_FAMILY}`;
}

function measure(ctx: CanvasRenderingContext2D, text: string): number {
  return ctx.measureText(text).width;
}

function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (measure(ctx, text) <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && measure(ctx, `${out}...`) > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}...`;
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = String(text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';
  const flush = () => {
    if (current) {
      lines.push(current);
      current = '';
    }
  };
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (measure(ctx, candidate) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current) {
      flush();
    }
    if (measure(ctx, word) <= maxWidth) {
      current = word;
      continue;
    }
    let rest = word;
    while (rest.length > 0) {
      let chunk = rest;
      while (chunk.length > 1 && measure(ctx, chunk) > maxWidth) {
        chunk = chunk.slice(0, -1);
      }
      lines.push(chunk);
      rest = rest.slice(chunk.length);
    }
  }
  flush();
  if (lines.length <= maxLines) {
    return lines.map((line) => fitText(ctx, line, maxWidth));
  }
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = fitText(ctx, `${kept[maxLines - 1]}...`, maxWidth);
  return kept;
}

export interface LabelCanvasOptions {
  /** Render at the 48mm / 384-dot P58D print-head width for direct thermal printing. */
  printerHead?: boolean;
}

export function renderBarcodeLabelCanvas(
  product: Product,
  settings: BarcodeLabelSettings,
  opts: LabelCanvasOptions = {},
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const pageWidthMm = opts.printerHead
    ? P58D_PRINTABLE_WIDTH_MM
    : settings.widthMm;
  canvas.width = Math.max(1, Math.round(pageWidthMm * DOTS_PER_MM));
  canvas.height = Math.max(1, Math.round(settings.heightMm * DOTS_PER_MM));

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is unavailable in this browser.');

  const pageW = canvas.width;
  const pageH = canvas.height;
  const marginPx = settings.marginMm * DOTS_PER_MM;
  const maxContentW =
    Math.min(P58D_PRINTABLE_WIDTH_MM, Math.max(1, settings.widthMm - settings.marginMm * 2)) *
    DOTS_PER_MM;
  const contentW = Math.min(pageW, maxContentW);
  const contentX = (pageW - contentW) / 2;
  const contentAreaH = Math.max(1, pageH - marginPx * 2);
  const fontSize = settings.textSizePt * PT_TO_DOTS;
  const lineHeight = fontSize * 1.2;
  const gap = 0.8 * DOTS_PER_MM;
  const weight = settings.bold ? 700 : 400;
  const barcodeH = Math.min(settings.barcodeHeightMm, settings.heightMm) * DOTS_PER_MM;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, pageW, pageH);
  ctx.fillStyle = '#000000';
  ctx.textBaseline = 'alphabetic';

  const code = getProductLabelCode(product);
  const blocks: LabelBlock[] = [];

  if (settings.showName && product.name) {
    setFont(ctx, fontSize, weight);
    const lines = wrapTextLines(ctx, product.name, contentW, 2);
    if (lines.length > 0) {
      blocks.push({
        kind: 'text',
        lines,
        sizePx: fontSize,
        lineHeight,
        align: settings.alignment,
        weight,
      });
    }
  }

  if (settings.showSku && product.sku) {
    setFont(ctx, fontSize, weight);
    blocks.push({
      kind: 'text',
      lines: [fitText(ctx, `SKU: ${product.sku}`, contentW)],
      sizePx: fontSize,
      lineHeight,
      align: settings.alignment,
      weight,
    });
  }

  if (settings.showPrice) {
    setFont(ctx, fontSize, 700);
    blocks.push({
      kind: 'text',
      lines: [fitText(ctx, formatINR(product.sell), contentW)],
      sizePx: fontSize,
      lineHeight,
      align: settings.alignment,
      weight: 700,
    });
  }

  if (code) {
    const encoded = encodeCode128B(code);
    blocks.push({
      kind: 'barcode',
      widths: encoded.widths,
      heightPx: barcodeH,
    });

    if (settings.showHumanReadable) {
      const humanSize = Math.min(
        fontSize,
        Math.max(5 * PT_TO_DOTS, contentW / Math.max(1, code.length * 0.62)),
      );
      setFont(ctx, humanSize, weight);
      blocks.push({
        kind: 'text',
        lines: [fitText(ctx, code, contentW)],
        sizePx: humanSize,
        lineHeight: humanSize * 1.2,
        align: settings.alignment,
        weight,
      });
    }
  }

  const blockHeight = (block: LabelBlock): number =>
    block.kind === 'barcode' ? block.heightPx : block.lines.length * block.lineHeight;

  const totalH =
    blocks.reduce((sum, block) => sum + blockHeight(block), 0) +
    Math.max(0, blocks.length - 1) * gap;
  let cursorTop = marginPx + (contentAreaH - totalH) / 2;

  const textX = (align: BarcodeLabelSettings['alignment']): number => {
    if (align === 'left') return contentX;
    if (align === 'right') return contentX + contentW;
    return contentX + contentW / 2;
  };

  blocks.forEach((block, blockIndex) => {
    if (block.kind === 'barcode') {
      const quietModules = 10;
      const totalModules =
        block.widths.reduce((sum, w) => sum + w, 0) + quietModules * 2;
      const moduleW = contentW / Math.max(1, totalModules);
      let moduleCursor = quietModules;
      block.widths.forEach((width, idx) => {
        if (idx % 2 === 0) {
          const x0 = Math.round(contentX + moduleCursor * moduleW);
          const x1 = Math.round(contentX + (moduleCursor + width) * moduleW);
          ctx.fillRect(x0, Math.round(cursorTop), Math.max(1, x1 - x0), block.heightPx);
        }
        moduleCursor += width;
      });
    } else {
      setFont(ctx, block.sizePx, block.weight);
      ctx.textAlign = block.align === 'center' ? 'center' : block.align;
      ctx.fillStyle = '#000000';
      const x = textX(block.align);
      block.lines.forEach((line, lineIndex) => {
        const baseline =
          cursorTop +
          lineIndex * block.lineHeight +
          block.lineHeight -
          block.sizePx * 0.25;
        ctx.fillText(line, x, baseline);
      });
    }
    cursorTop -= blockHeight(block) + (blockIndex < blocks.length - 1 ? gap : 0);
  });

  return canvas;
}

function safeFilePart(text: string): string {
  return String(text || 'label').replace(/[^A-Za-z0-9._-]+/g, '-');
}

export function downloadBarcodeLabelPng(
  product: Product,
  settings: BarcodeLabelSettings,
): Promise<void> {
  const settingsError = validateLabelSettings(settings);
  if (settingsError) throw new Error(settingsError);
  const productError = validateLabelProducts([product]);
  if (productError) throw new Error(productError);

  const canvas = renderBarcodeLabelCanvas(product, settings);
  const filename = `label-${safeFilePart(getProductLabelCode(product) || product.sku || 'barcode')}.png`;

  return new Promise((resolve, reject) => {
    const triggerDownload = (href: string, revoke: boolean) => {
      const anchor = document.createElement('a');
      anchor.href = href;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      if (revoke) window.setTimeout(() => URL.revokeObjectURL(href), 1000);
      resolve();
    };
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error('Label image could not be rendered.'));
          return;
        }
        triggerDownload(URL.createObjectURL(blob), true);
      }, 'image/png');
    } else {
      triggerDownload(canvas.toDataURL('image/png'), false);
    }
  });
}

function pushEscPosRaster(out: number[], canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is unavailable in this browser.');
  const { width, height } = canvas;
  const image = ctx.getImageData(0, 0, width, height).data;
  const widthBytes = Math.ceil(width / 8);
  out.push(
    0x1d,
    0x76,
    0x30,
    0x00, // GS v 0, normal density
    widthBytes & 0xff,
    (widthBytes >> 8) & 0xff,
    height & 0xff,
    (height >> 8) & 0xff,
  );
  const row = new Uint8Array(widthBytes);
  for (let y = 0; y < height; y += 1) {
    row.fill(0);
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      const r = image[offset];
      const g = image[offset + 1];
      const b = image[offset + 2];
      const alpha = image[offset + 3];
      const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
      if (alpha > 32 && luminance < 128) {
        row[x >> 3] |= 0x80 >> (x & 7);
      }
    }
    for (let i = 0; i < widthBytes; i += 1) out.push(row[i]);
  }
}

/**
 * Builds an ESC/POS raster label job for a BLE-connected P58D-compatible
 * thermal printer (384 dots / 48mm printable width, 203 DPI).
 */
export function buildBarcodeLabelsEscPos(
  items: BarcodeLabelPrintItem[],
  settings: BarcodeLabelSettings,
): Uint8Array {
  const settingsError = validateLabelSettings(settings);
  if (settingsError) throw new Error(settingsError);
  const productError = validateLabelProducts(items.map((item) => item.product));
  if (productError) throw new Error(productError);

  const out: number[] = [];
  out.push(0x1b, 0x40); // ESC @ initialize printer

  let pageCount = 0;
  for (const item of items) {
    const copies = Math.max(1, Math.min(500, Math.floor(Number(item.copies) || 1)));
    for (let copy = 0; copy < copies; copy += 1) {
      const canvas = renderBarcodeLabelCanvas(item.product, settings, {
        printerHead: true,
      });
      pushEscPosRaster(out, canvas);
      out.push(0x1b, 0x64, 0x02); // ESC d 2: feed 2 lines before next label/tear
      pageCount += 1;
    }
  }
  if (pageCount === 0) throw new Error('No labels selected to print.');
  return Uint8Array.from(out);
}
