import { useState } from 'react';
import { Copy, Download, Mail, MessageCircle, Printer, X } from 'lucide-react';
import {
  computeInvoiceTotals,
  copyTextSafely,
  formatDisplayDate,
  formatINR,
  isNonGstType,
  sanitizeMailtoUrl,
  sanitizeWhatsAppUrl,
} from '../lib/billing';
import type { BusinessProfile, Invoice, Product } from '../types';

interface InvoicePreviewModalProps {
  invoice: Invoice;
  products: Product[];
  business: BusinessProfile;
  onClose: () => void;
  notify: (msg: string) => void;
}

export default function InvoicePreviewModal({
  invoice,
  products,
  business,
  onClose,
  notify,
}: InvoicePreviewModalProps) {
  const defaultPaper =
    business.invoiceTemplate === 'Thermal 80mm' || business.invoiceTemplate === 'Thermal 58mm'
      ? 'Thermal'
      : 'A4';
  const [paperSize, setPaperSize] = useState<'A4' | 'A5' | 'Thermal'>(defaultPaper);

  const nonGst = isNonGstType(invoice.type);
  const computed = computeInvoiceTotals(invoice.lines, products, {
    inter: invoice.inter,
    inclusive: Boolean(invoice.inclusive),
    invDiscPct: 0,
    invDiscAmt: 0,
    isNonGst: nonGst,
  });

  const addrLine = [business.address, business.state].filter(Boolean).join(', ');
  const contactLine = [
    business.phone ? `Phone: ${business.phone}` : '',
    business.email ? `Email: ${business.email}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const gstLine = business.gstin && business.gstin !== 'Non-GST' ? `GSTIN ${business.gstin}` : 'Non-GST';
  const balanceDue = Math.max(0, invoice.total - invoice.paid);

  const plainInvoiceText = [
    `${invoice.type} ${invoice.no}`,
    business.brandName,
    [gstLine, addrLine, contactLine].filter(Boolean).join('\n'),
    `Customer: ${invoice.customer}`,
    `Date: ${formatDisplayDate(invoice.date)} | Due Date: ${formatDisplayDate(invoice.dueDate)} | Status: ${invoice.status}`,
    computed.rows.map((r) => `${r.name} x${r.qty} @ ${formatINR(r.rate)} = ${formatINR(r.amount)}`).join('\n'),
    `Taxable: ${formatINR(invoice.taxable)} CGST: ${formatINR(invoice.cgst)} SGST: ${formatINR(invoice.sgst)} IGST: ${formatINR(invoice.igst)}`,
    `Total: ${formatINR(invoice.total)} Paid: ${formatINR(invoice.paid)} Due: ${formatINR(balanceDue)}`,
    invoice.notes ? `Notes: ${invoice.notes}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const handleCopyText = async () => {
    const ok = await copyTextSafely(plainInvoiceText);
    notify(ok ? 'Invoice text copied to clipboard' : 'Clipboard copy unavailable');
  };

  const handleDownloadPng = () => {
    const canvas = document.createElement('canvas');
    const width = 820;
    const height = 340 + computed.rows.length * 34 + 220;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      notify('Canvas PNG download unavailable');
      return;
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#2563EB';
    ctx.fillRect(0, 0, width, 8);

    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 28px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(business.brandName.slice(0, 36), 40, 56);

    ctx.fillStyle = '#475569';
    ctx.font = '500 13px sans-serif';
    ctx.fillText([gstLine, addrLine, contactLine].filter(Boolean).join(' · ').slice(0, 92), 40, 80);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText(invoice.type, 780, 50);
    ctx.fillStyle = '#475569';
    ctx.font = '600 13px sans-serif';
    ctx.fillText(invoice.no, 780, 72);
    ctx.fillText(`${formatDisplayDate(invoice.date)} · Due ${formatDisplayDate(invoice.dueDate)}`, 780, 92);

    ctx.strokeStyle = '#2563EB';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(40, 108);
    ctx.lineTo(780, 108);
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#475569';
    ctx.font = '600 13px sans-serif';
    ctx.fillText('Billed to:', 40, 136);
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(invoice.customer.slice(0, 48), 108, 136);

    let y = 172;
    ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(40, y - 20, 740, 28);
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 12px sans-serif';
    [
      ['Item', 44],
      ['HSN', 380],
      ['Qty', 470],
      ['Rate', 530],
      ['GST', 610],
      ['Amount', 680],
    ].forEach(([lbl, x]) => ctx.fillText(String(lbl), Number(x), y));

    y += 18;
    ctx.font = '500 13px sans-serif';
    computed.rows.forEach((row) => {
      ctx.fillStyle = '#0F172A';
      ctx.fillText(row.name.slice(0, 36), 44, y);
      ctx.fillStyle = '#475569';
      ctx.fillText(row.hsn || '—', 380, y);
      ctx.fillText(String(row.qty), 470, y);
      ctx.fillText(formatINR(row.rate), 530, y);
      ctx.fillText(`${row.gst}%`, 610, y);
      ctx.fillStyle = '#0F172A';
      ctx.fillText(formatINR(row.amount), 680, y);
      y += 32;
      ctx.strokeStyle = '#E2E8F0';
      ctx.beginPath();
      ctx.moveTo(40, y - 10);
      ctx.lineTo(780, y - 10);
      ctx.stroke();
    });

    y += 12;
    const summaryRows: Array<[string, string]> = [
      ['Taxable value', formatINR(invoice.taxable)],
      ...(invoice.igst > 0
        ? [['IGST', formatINR(invoice.igst)] as [string, string]]
        : [
            ['CGST', formatINR(invoice.cgst)] as [string, string],
            ['SGST', formatINR(invoice.sgst)] as [string, string],
          ]),
      ['Grand Total', formatINR(invoice.total)],
      [`Paid (${invoice.method})`, formatINR(invoice.paid)],
      ['Balance Due', formatINR(balanceDue)],
    ];

    summaryRows.forEach(([k, val], idx) => {
      const isTotal = idx === summaryRows.length - 3;
      ctx.font = isTotal ? 'bold 16px sans-serif' : '500 13px sans-serif';
      ctx.fillStyle = '#0F172A';
      ctx.textAlign = 'left';
      ctx.fillText(k, 450, y);
      ctx.textAlign = 'right';
      ctx.fillText(val, 780, y);
      ctx.textAlign = 'left';
      y += 26;
    });

    ctx.fillStyle = '#64748B';
    ctx.font = '500 11px sans-serif';
    ctx.fillText('Thank you for your business. Computer-generated invoice.', 40, height - 28);

    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `invoice-${invoice.no}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    notify('Invoice PNG downloaded');
  };

  const whatsappUrl = sanitizeWhatsAppUrl(invoice.phone, plainInvoiceText);
  const mailtoUrl = sanitizeMailtoUrl('', `${invoice.type} ${invoice.no} - ${business.brandName}`, plainInvoiceText);

  const isGradientHeader = business.invoiceTemplate === 'Premium Gradient';
  const isMinimal = business.invoiceTemplate === 'Minimal';
  const isThermal = paperSize === 'Thermal';

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/70 p-4 flex items-start sm:items-center justify-center"
      onClick={onClose}
    >
      <div className="w-full max-w-[700px]" onClick={(e) => e.stopPropagation()}>
        <div className="no-print flex flex-wrap items-center gap-2 mb-3">
          <label htmlFor="invoice-paper-size" className="text-xs font-semibold uppercase tracking-wider text-white">
            Paper size
          </label>
          <select
            id="invoice-paper-size"
            value={paperSize}
            onChange={(e) => setPaperSize(e.target.value as 'A4' | 'A5' | 'Thermal')}
            className="px-2.5 py-1.5 rounded-lg bg-white text-slate-900 text-xs font-semibold"
          >
            <option value="A4">A4</option>
            <option value="A5">A5</option>
            <option value="Thermal">Thermal 80mm / 58mm</option>
          </select>
          <span className="text-xs text-slate-300">
            Template: {business.invoiceTemplate}
          </span>
        </div>

        <div
          data-paper={paperSize}
          className={`print-area mx-auto bg-white text-slate-900 rounded-xl shadow-xl border border-slate-200 ${
            isThermal ? 'p-4 text-xs' : 'p-6 sm:p-8'
          }`}
        >
          <div
            className={`flex items-start justify-between gap-4 pb-4 ${
              isGradientHeader
                ? 'border-b-2 border-blue-600'
                : isMinimal
                ? 'border-b border-slate-200'
                : 'border-b-2 border-slate-800'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              {business.logo && (
                <img
                  src={business.logo}
                  alt={`${business.brandName} logo`}
                  className="w-11 h-11 rounded-lg object-cover border border-slate-200 shrink-0"
                />
              )}
              <div className="min-w-0">
                <div className="text-lg sm:text-xl font-bold tracking-tight">{business.brandName}</div>
                <div className="text-[11px] text-slate-600 mt-0.5">
                  {[gstLine, addrLine, contactLine].filter(Boolean).join(' · ')}
                </div>
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="font-bold text-sm">{invoice.type}</div>
              <div className="text-xs font-mono text-slate-600 mt-0.5">{invoice.no}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">Date: {formatDisplayDate(invoice.date)}</div>
              <div className="text-[11px] text-slate-500">Due: {formatDisplayDate(invoice.dueDate)}</div>
            </div>
          </div>

          <div className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs border-b border-slate-100">
            <div>
              <span className="text-slate-500">Billed to: </span>
              <span className="font-bold text-slate-900">{invoice.customer}</span>
              {invoice.phone && <span className="text-slate-600"> · +91 {invoice.phone}</span>}
            </div>
            <div className="font-semibold">
              Status:{' '}
              <span
                className={
                  invoice.status === 'Paid'
                    ? 'text-emerald-700'
                    : invoice.status === 'Overdue'
                    ? 'text-rose-700'
                    : 'text-amber-700'
                }
              >
                {invoice.status}
              </span>
            </div>
          </div>

          <div className="overflow-x-auto mt-3">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-100 text-slate-700">
                  <th className="text-left p-2 font-semibold">Item</th>
                  {!isThermal && <th className="text-left p-2 font-semibold">HSN</th>}
                  <th className="text-right p-2 font-semibold">Qty</th>
                  <th className="text-right p-2 font-semibold">Rate</th>
                  {!nonGst && <th className="text-right p-2 font-semibold">GST</th>}
                  <th className="text-right p-2 font-semibold">Amount</th>
                </tr>
              </thead>
              <tbody>
                {computed.rows.map((row, idx) => (
                  <tr key={`${row.pid}-${idx}`} className="border-b border-slate-100">
                    <td className="p-2 font-medium">
                      {row.name}
                      {row.disc > 0 && <span className="text-rose-600 ml-1">(-{row.disc}%)</span>}
                    </td>
                    {!isThermal && <td className="p-2 text-slate-500 font-mono">{row.hsn || '—'}</td>}
                    <td className="p-2 text-right font-mono tabular-nums">{row.qty}</td>
                    <td className="p-2 text-right font-mono tabular-nums">{formatINR(row.rate)}</td>
                    {!nonGst && <td className="p-2 text-right font-mono tabular-nums">{row.gst}%</td>}
                    <td className="p-2 text-right font-mono tabular-nums font-semibold">{formatINR(row.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="ml-auto w-[260px] max-w-full mt-4 space-y-1 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">Taxable value</span>
              <span className="font-mono tabular-nums font-semibold">{formatINR(invoice.taxable)}</span>
            </div>
            {!nonGst &&
              (invoice.inter || invoice.igst > 0 ? (
                <div className="flex justify-between">
                  <span className="text-slate-500">IGST</span>
                  <span className="font-mono tabular-nums font-semibold">{formatINR(invoice.igst)}</span>
                </div>
              ) : (
                <>
                  <div className="flex justify-between">
                    <span className="text-slate-500">CGST</span>
                    <span className="font-mono tabular-nums font-semibold">{formatINR(invoice.cgst)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">SGST</span>
                    <span className="font-mono tabular-nums font-semibold">{formatINR(invoice.sgst)}</span>
                  </div>
                </>
              ))}
            <div className="flex justify-between text-base font-bold pt-2 border-t border-slate-900">
              <span>Grand Total</span>
              <span className="font-mono tabular-nums">{formatINR(invoice.total)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Paid ({invoice.method})</span>
              <span className="font-mono tabular-nums font-semibold text-emerald-700">{formatINR(invoice.paid)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Balance due</span>
              <span
                className={`font-mono tabular-nums font-semibold ${
                  balanceDue > 0 ? 'text-rose-600' : 'text-emerald-700'
                }`}
              >
                {formatINR(balanceDue)}
              </span>
            </div>
          </div>

          {invoice.notes && (
            <div className="mt-4 p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
              <span className="font-semibold text-slate-800">Notes: </span>
              {invoice.notes}
            </div>
          )}

          <div className="mt-5 pt-3 border-t border-dashed border-slate-300 text-[11px] text-slate-500 flex justify-between">
            <span>Thank you for your business. Computer-generated invoice.</span>
            <span>Permium Billing Software</span>
          </div>
        </div>

        <div className="no-print flex flex-wrap gap-2 mt-4 justify-center">
          {whatsappUrl && (
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
            >
              <MessageCircle size={15} />
              <span>WhatsApp share</span>
            </a>
          )}
          <a
            href={mailtoUrl}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white text-slate-900 border border-slate-200 text-xs font-semibold hover:bg-slate-100"
          >
            <Mail size={15} />
            <span>Email</span>
          </a>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white text-slate-900 border border-slate-200 text-xs font-semibold hover:bg-slate-100"
          >
            <Printer size={15} />
            <span>Print</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadPng}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
          >
            <Download size={15} />
            <span>Download PNG</span>
          </button>
          <button
            type="button"
            onClick={handleCopyText}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white text-slate-900 border border-slate-200 text-xs font-semibold hover:bg-slate-100"
          >
            <Copy size={15} />
            <span>Copy text</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold"
          >
            <X size={15} />
            <span>Close</span>
          </button>
        </div>
      </div>
    </div>
  );
}
