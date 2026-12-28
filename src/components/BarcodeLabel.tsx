import { useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import type { Product } from '../types';
import {
  P58D_PRINTABLE_WIDTH_MM,
  getProductLabelCode,
  type BarcodeLabelSettings,
} from '../lib/barcodeLabel';
import { code128SvgRects } from '../lib/barcode';
import { formatINR } from '../lib/billing';
import './BarcodeLabel.css';

export interface BarcodeLabelPrintItem {
  product: Product;
  copies: number;
}

interface BarcodeLabelCardProps {
  product: Product;
  settings: BarcodeLabelSettings;
}

function BarcodeSvg({ code, heightMm }: { code: string; heightMm: number }) {
  const { rects, totalModules } = code128SvgRects(code);
  return (
    <svg
      className="barcode-label-svg"
      viewBox={`0 0 ${totalModules} 1`}
      preserveAspectRatio="none"
      role="img"
      aria-label={`Barcode ${code}`}
      style={{ height: `${heightMm}mm` }}
      shapeRendering="crispEdges"
    >
      {rects.map((rect, idx) => (
        <rect key={idx} x={rect.x} y={0} width={rect.width} height={1} fill="#000000" />
      ))}
    </svg>
  );
}

export function BarcodeLabelCard({ product, settings }: BarcodeLabelCardProps) {
  const code = getProductLabelCode(product);
  const hasName = settings.showName && Boolean(product.name);
  const hasSku = settings.showSku && Boolean(product.sku);
  const hasPrice = settings.showPrice;
  const hasBarcode = Boolean(code);

  return (
    <div
      className="barcode-label-page"
      data-label-width={settings.widthMm}
      data-label-height={settings.heightMm}
      style={{ width: `${settings.widthMm}mm`, height: `${settings.heightMm}mm` }}
    >
      <div
        className="barcode-label"
        style={{ padding: `${settings.marginMm}mm` }}
      >
        <div
          className="barcode-label-inner"
          style={{
            maxWidth: `${Math.min(P58D_PRINTABLE_WIDTH_MM, settings.widthMm - settings.marginMm * 2)}mm`,
            textAlign: settings.alignment,
            fontSize: `${settings.textSizePt}pt`,
            fontWeight: settings.bold ? 700 : 400,
          }}
        >
          {hasName && <div className="barcode-label-name">{product.name}</div>}
          {hasSku && <div className="barcode-label-text">SKU: {product.sku}</div>}
          {hasPrice && (
            <div className="barcode-label-price">{formatINR(product.sell)}</div>
          )}
          {hasBarcode && (
            <div className="barcode-label-barcode">
              <BarcodeSvg code={code} heightMm={settings.barcodeHeightMm} />
            </div>
          )}
          {hasBarcode && settings.showHumanReadable && (
            <div className="barcode-label-code">{code}</div>
          )}
          {!hasBarcode && (
            <div className="barcode-label-error">No barcode / SKU saved</div>
          )}
        </div>
      </div>
    </div>
  );
}

function flattenLabelPages(items: BarcodeLabelPrintItem[]): Product[] {
  const pages: Product[] = [];
  for (const item of items) {
    const copies = Math.max(1, Math.min(500, Math.floor(Number(item.copies) || 1)));
    for (let i = 0; i < copies; i += 1) pages.push(item.product);
  }
  return pages;
}

/**
 * Browser/Windows print portal for barcode labels. Each label is rendered as
 * a vector SVG at the exact selected mm size and each copy goes on its own
 * page using a dynamically injected @page size.
 */
export function BarcodeLabelPrintPortal({
  items,
  settings,
}: {
  items: BarcodeLabelPrintItem[];
  settings: BarcodeLabelSettings;
}) {
  const pages = useMemo(() => flattenLabelPages(items), [items]);

  useEffect(() => {
    document.body.classList.add('shopiq-label-print-open');
    let style = document.getElementById('shopiq-label-page-style') as HTMLStyleElement | null;
    if (!style) {
      style = document.createElement('style');
      style.id = 'shopiq-label-page-style';
      document.head.appendChild(style);
    }
    style.textContent = `@page { size: ${settings.widthMm}mm ${settings.heightMm}mm; margin: 0; }`;
    return () => {
      document.body.classList.remove('shopiq-label-print-open');
      style?.remove();
    };
  }, [settings.widthMm, settings.heightMm]);

  return createPortal(
    <div className="barcode-label-print-portal" aria-hidden="true">
      {pages.map((product, idx) => (
        <BarcodeLabelCard key={`${product.id}-${idx}`} product={product} settings={settings} />
      ))}
    </div>,
    document.body,
  );
}
