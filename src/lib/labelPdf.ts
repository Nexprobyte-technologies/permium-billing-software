import type { Product } from '../types';
import { encodeCode128B } from './barcode';
import {
  P58D_PRINTABLE_WIDTH_MM,
  validateLabelProducts,
  validateLabelSettings,
  type BarcodeLabelSettings,
} from './barcodeLabel';

const MM_TO_PT = 72 / 25.4;

export interface BarcodeLabelPrintItem {
  product: Product;
  copies: number;
}

interface DrawText {
  kind: 'text';
  text: string;
  x: number;
  y: number;
  size: number;
  bold: boolean;
}

interface DrawRect {
  kind: 'rect';
  x: number;
  y: number;
  w: number;
  h: number;
}

type DrawOp = DrawText | DrawRect;

function asciiSafe(text: string): string {
  return String(text ?? '')
    .replace(/₹/g, 'Rs.')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[^\x20-\x7e]/g, '?');
}

function escapePdfText(text: string): string {
  return asciiSafe(text).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function estimateTextWidth(text: string, fontSize: number, bold: boolean): number {
  return asciiSafe(text).length * fontSize * (bold ? 0.56 : 0.52);
}

function fitText(text: string, maxWidth: number, fontSize: number, bold: boolean): string {
  const clean = asciiSafe(text);
  if (estimateTextWidth(clean, fontSize, bold) <= maxWidth) return clean;
  let out = clean;
  while (out.length > 1 && estimateTextWidth(`${out}...`, fontSize, bold) > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}...`;
}

function wrapTextLines(
  text: string,
  maxWidth: number,
  fontSize: number,
  bold: boolean,
  maxLines: number,
): string[] {
  const words = asciiSafe(text).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (estimateTextWidth(candidate, fontSize, bold) <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  if (lines.length <= maxLines) return lines.map((line) => fitText(line, maxWidth, fontSize, bold));
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = fitText(`${kept[maxLines - 1]}...`, maxWidth, fontSize, bold);
  return kept;
}

function formatPriceForLabel(price: number): string {
  return `Rs.${Number(price || 0).toFixed(2)}`;
}

function buildPageOps(product: Product, settings: BarcodeLabelSettings): DrawOp[] {
  const code = String(product.barcode || product.sku || '').trim();
  const pageW = settings.widthMm * MM_TO_PT;
  const pageH = settings.heightMm * MM_TO_PT;
  const marginPt = settings.marginMm * MM_TO_PT;
  const contentW =
    Math.min(P58D_PRINTABLE_WIDTH_MM, Math.max(1, settings.widthMm - settings.marginMm * 2)) *
    MM_TO_PT;
  const contentH = Math.max(1, settings.heightMm - settings.marginMm * 2) * MM_TO_PT;
  const contentX = (pageW - contentW) / 2;
  const fontSize = settings.textSizePt;
  const lineHeight = fontSize * 1.2;
  const gap = 0.8 * MM_TO_PT;
  const barcodeH = Math.min(settings.barcodeHeightMm, settings.heightMm) * MM_TO_PT;

  interface Block {
    draw: (topY: number) => DrawOp[];
    height: number;
  }

  const blocks: Block[] = [];
  const alignX = (text: string, size: number, bold: boolean): number => {
    const w = estimateTextWidth(text, size, bold);
    if (settings.alignment === 'left') return contentX;
    if (settings.alignment === 'right') return contentX + contentW - w;
    return contentX + (contentW - w) / 2;
  };

  if (settings.showName) {
    const lines = wrapTextLines(product.name || 'Product', contentW, fontSize, settings.bold, 2);
    blocks.push({
      height: lines.length * lineHeight,
      draw: (topY) =>
        lines.map((line, idx) => ({
          kind: 'text' as const,
          text: line,
          x: alignX(line, fontSize, settings.bold),
          y: topY - (idx + 1) * lineHeight + fontSize * 0.25,
          size: fontSize,
          bold: settings.bold,
        })),
    });
  }

  if (settings.showSku) {
    const sku = product.sku ? `SKU: ${product.sku}` : '';
    if (sku) {
      const text = fitText(sku, contentW, fontSize, settings.bold);
      blocks.push({
        height: lineHeight,
        draw: (topY) => [
          {
            kind: 'text',
            text,
            x: alignX(text, fontSize, settings.bold),
            y: topY - lineHeight + fontSize * 0.25,
            size: fontSize,
            bold: settings.bold,
          },
        ],
      });
    }
  }

  if (settings.showPrice) {
    const price = formatPriceForLabel(product.sell);
    const text = fitText(price, contentW, fontSize, true);
    blocks.push({
      height: lineHeight,
      draw: (topY) => [
        {
          kind: 'text',
          text,
          x: alignX(text, fontSize, true),
          y: topY - lineHeight + fontSize * 0.25,
          size: fontSize,
          bold: true,
        },
      ],
    });
  }

  const encoded = encodeCode128B(code);
  const quietModules = 10;
  const totalWithQuiet = encoded.widths.reduce((sum, n) => sum + n, 0) + quietModules * 2;
  const moduleW = contentW / Math.max(1, totalWithQuiet);
  blocks.push({
    height: barcodeH,
    draw: (topY) => {
      const ops: DrawOp[] = [];
      let cursor = contentX + quietModules * moduleW;
      const y = topY - barcodeH;
      encoded.widths.forEach((width, idx) => {
        const w = width * moduleW;
        if (idx % 2 === 0) {
          ops.push({ kind: 'rect', x: cursor, y, w, h: barcodeH });
        }
        cursor += w;
      });
      return ops;
    },
  });

  if (settings.showHumanReadable) {
    const size = Math.min(
      fontSize,
      Math.max(5, contentW / Math.max(1, code.length * 0.62)),
    );
    const text = fitText(code, contentW, size, settings.bold);
    blocks.push({
      height: size * 1.2,
      draw: (topY) => [
        {
          kind: 'text',
          text,
          x: alignX(text, size, settings.bold),
          y: topY - size * 1.2 + size * 0.25,
          size,
          bold: settings.bold,
        },
      ],
    });
  }

  const gapTotal = Math.max(0, blocks.length - 1) * gap;
  const totalH = blocks.reduce((sum, b) => sum + b.height, 0) + gapTotal;
  let cursorTop = contentH / 2 + totalH / 2 + marginPt;
  const ops: DrawOp[] = [];
  blocks.forEach((block) => {
    ops.push(...block.draw(cursorTop));
    cursorTop -= block.height + gap;
  });
  return ops;
}

export function buildBarcodeLabelsPdf(
  items: BarcodeLabelPrintItem[],
  settings: BarcodeLabelSettings,
): Uint8Array {
  const settingsError = validateLabelSettings(settings);
  if (settingsError) throw new Error(settingsError);
  const products = items.map((item) => item.product);
  const productError = validateLabelProducts(products);
  if (productError) throw new Error(productError);

  const pageW = settings.widthMm * MM_TO_PT;
  const pageH = settings.heightMm * MM_TO_PT;
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let byteLength = 0;

  const pushChunk = (text: string) => {
    const bytes = encoder.encode(text);
    chunks.push(bytes);
    byteLength += bytes.length;
  };
  const pushObject = (id: number, body: string) => {
    offsets[id] = byteLength;
    pushChunk(`${id} 0 obj\n${body}\nendobj\n`);
  };

  const pageStreams: string[] = [];
  for (const item of items) {
    const copies = Math.max(1, Math.min(500, Math.floor(Number(item.copies) || 1)));
    for (let copy = 0; copy < copies; copy += 1) {
      const ops = buildPageOps(item.product, settings);
      const lines: string[] = ['q', '0 g'];
      for (const op of ops) {
        if (op.kind === 'text') {
          lines.push(
            `BT /${op.bold ? 'F2' : 'F1'} ${op.size.toFixed(2)} Tf 1 0 0 1 ${op.x.toFixed(2)} ${op.y.toFixed(2)} Tm (${escapePdfText(op.text)}) Tj ET`,
          );
        } else {
          lines.push(
            `${op.x.toFixed(2)} ${op.y.toFixed(2)} ${op.w.toFixed(2)} ${op.h.toFixed(2)} re f`,
          );
        }
      }
      lines.push('Q');
      pageStreams.push(lines.join('\n'));
    }
  }
  if (pageStreams.length === 0) throw new Error('No labels selected to generate PDF.');

  pushChunk('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  let nextId = 1;
  const catalogId = nextId++;
  const pagesId = nextId++;
  const fontRegularId = nextId++;
  const fontBoldId = nextId++;
  const pageIds: number[] = [];
  for (let i = 0; i < pageStreams.length; i += 1) pageIds.push(nextId++);
  const contentIds: number[] = [];
  for (let i = 0; i < pageStreams.length; i += 1) contentIds.push(nextId++);

  pushObject(catalogId, `<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  pushObject(
    pagesId,
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`,
  );
  pushObject(
    fontRegularId,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  );
  pushObject(
    fontBoldId,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  );

  pageStreams.forEach((stream, idx) => {
    pushObject(
      pageIds[idx],
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] ` +
        `/Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentIds[idx]} 0 R >>`,
    );
    pushObject(
      contentIds[idx],
      `<< /Length ${encoder.encode(stream).length} >>\nstream\n${stream}\nendstream`,
    );
  });

  const xrefOffset = byteLength;
  const totalObjects = nextId;
  let xref = `xref\n0 ${totalObjects}\n0000000000 65535 f \n`;
  for (let id = 1; id < totalObjects; id += 1) {
    xref += `${String(offsets[id] ?? 0).padStart(10, '0')} 00000 n \n`;
  }
  pushChunk(xref);
  pushChunk(
    `trailer\n<< /Size ${totalObjects} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );

  const out = new Uint8Array(byteLength);
  let cursor = 0;
  for (const chunk of chunks) {
    out.set(chunk, cursor);
    cursor += chunk.length;
  }
  return out;
}
