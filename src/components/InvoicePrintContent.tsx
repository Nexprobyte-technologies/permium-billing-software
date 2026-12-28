import type { BusinessProfile, Invoice, Product } from '../types';
import {
  computeInvoiceTotals,
  formatDisplayDate,
  formatINR,
  isNonGstType,
} from '../lib/billing';
import ThermalReceipt from './ThermalReceipt';
import './ThermalReceipt.css';

export type InvoicePrintMode = 'A4' | 'Thermal58';

interface InvoicePrintContentProps {
  invoice: Invoice;
  products: Product[];
  business: BusinessProfile;
  cashierName?: string;
  mode: InvoicePrintMode;
}

/**
 * Renders either the original A4 GST invoice template or the dedicated 58mm
 * thermal receipt template. The A4 markup is intentionally unchanged.
 */
export default function InvoicePrintContent({
  invoice,
  products,
  business,
  cashierName,
  mode,
}: InvoicePrintContentProps) {
  if (mode === 'Thermal58') {
    return (
      <div className="print-area thermal-print-area" data-paper="Thermal58">
        <ThermalReceipt
          invoice={invoice}
          business={business}
          products={products}
          cashierName={cashierName}
        />
      </div>
    );
  }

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
  const isGradientHeader = business.invoiceTemplate === 'Premium Gradient';
  const isMinimal = business.invoiceTemplate === 'Minimal';
  const isThermal = false;

  return (
    <div
      data-paper="A4"
      className="print-area mx-auto bg-white text-slate-900 rounded-xl shadow-xl border border-slate-200 p-6 sm:p-8"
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
          <span className="text-slate-500"> · Cashier: </span>
          <span className="font-semibold">{cashierName || business.owner || 'Cashier'}</span>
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
        <span>ShopiQ</span>
      </div>
    </div>
  );
}
