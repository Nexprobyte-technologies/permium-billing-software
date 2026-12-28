/**
 * Minimal pure-TypeScript PDF writer used for "Download PDF" receipts/invoices.
 * Produces a valid PDF 1.4 document with Helvetica text (ASCII-safe).
 */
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

export interface PdfOptions {
  pageWidth?: number;
  pageHeight?: number;
  fontSize?: number;
  lineHeight?: number;
  margin?: number;
  title?: string;
}

export function buildSimplePdf(lines: string[], opts: PdfOptions = {}): Uint8Array {
  const pageWidth = opts.pageWidth ?? 595.28;
  const pageHeight = opts.pageHeight ?? 841.89;
  const fontSize = opts.fontSize ?? 9;
  const lineHeight = opts.lineHeight ?? fontSize * 1.35;
  const margin = opts.margin ?? 24;
  const usableWidth = pageWidth - margin * 2;
  const maxChars = Math.max(16, Math.floor(usableWidth / (fontSize * 0.52)));
  const usableHeight = pageHeight - margin * 2;
  const linesPerPage = Math.max(1, Math.floor(usableHeight / lineHeight));

  const wrapped: string[] = [];
  for (const rawLine of lines) {
    const line = asciiSafe(rawLine);
    if (line.length <= maxChars) {
      wrapped.push(line);
      continue;
    }
    const words = line.split(/\s+/);
    let current = '';
    for (const word of words) {
      if (!current) {
        if (word.length > maxChars) {
          let rest = word;
          while (rest.length > maxChars) {
            wrapped.push(rest.slice(0, maxChars));
            rest = rest.slice(maxChars);
          }
          current = rest;
        } else {
          current = word;
        }
        continue;
      }
      if (`${current} ${word}`.length <= maxChars) {
        current = `${current} ${word}`;
      } else {
        wrapped.push(current);
        current = word.length > maxChars ? word.slice(0, maxChars) : word;
      }
    }
    if (current) wrapped.push(current);
  }

  const pages: string[][] = [];
  for (let i = 0; i < wrapped.length; i += linesPerPage) {
    pages.push(wrapped.slice(i, i + linesPerPage));
  }
  if (pages.length === 0) pages.push(['']);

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

  pushChunk('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  const pageObjectIds: number[] = [];
  let nextId = 1;
  const catalogId = nextId++;
  const pagesId = nextId++;
  const fontId = nextId++;
  for (let i = 0; i < pages.length; i += 1) {
    pageObjectIds.push(nextId++);
  }
  const contentIds: number[] = [];
  for (let i = 0; i < pages.length; i += 1) {
    contentIds.push(nextId++);
  }

  pushObject(catalogId, `<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  pushObject(
    pagesId,
    `<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`,
  );
  pushObject(fontId, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');

  pages.forEach((pageLines, pageIdx) => {
    const pageId = pageObjectIds[pageIdx];
    const contentId = contentIds[pageIdx];
    pushObject(
      pageId,
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pageWidth.toFixed(2)} ${pageHeight.toFixed(2)}] ` +
        `/Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    let y = pageHeight - margin;
    const ops: string[] = ['BT', `/F1 ${fontSize} Tf`, `${margin.toFixed(2)} ${(y).toFixed(2)} Td`];
    pageLines.forEach((line, idx) => {
      if (idx > 0) {
        ops.push(`0 -${lineHeight.toFixed(2)} Td`);
        y -= lineHeight;
      }
      ops.push(`(${escapePdfText(line)}) Tj`);
    });
    ops.push('ET');
    const stream = ops.join('\n');
    pushObject(
      contentId,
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
