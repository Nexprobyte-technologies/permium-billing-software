import type { BusinessProfile, Invoice, Product } from '../types';
import {
  computeInvoiceTotals,
  formatDisplayDate,
  formatINR,
  isNonGstType,
} from '../lib/billing';

interface ThermalReceiptProps {
  invoice: Invoice;
  business: BusinessProfile;
  products: Product[];
  cashierName?: string;
}

/**
 * Dedicated 58mm thermal receipt template (48mm printable width).
 * Never renders the A4 GST invoice layout. Styled by ThermalReceipt.css.
 */
export default function ThermalReceipt({
  invoice,
  business,
  products,
  cashierName,
}: ThermalReceiptProps) {
  const nonGst = isNonGstType(invoice.type);
  const computed = computeInvoiceTotals(invoice.lines, products, {
    inter: invoice.inter,
    inclusive: Boolean(invoice.inclusive),
    invDiscPct: 0,
    invDiscAmt: 0,
    isNonGst: nonGst,
  });
  const balanceDue = Math.max(0, invoice.total - invoice.paid);
  const address = [business.address, business.city, business.state].filter(Boolean).join(', ');
  const gstText =
    business.gstin && business.gstin !== 'Non-GST'
      ? `GSTIN: ${business.gstin}`
      : 'GSTIN: Non-GST';
  const cashier = cashierName || business.owner || 'Cashier';

  return (
    <div className="thermal-receipt">
      <header className="thermal-header">
        <div className="thermal-shop-name">{business.brandName || 'Shop'}</div>
        <div className="thermal-invoice-title">{invoice.type || 'GST Tax Invoice'}</div>
        <div className="thermal-contact-line">{gstText}</div>
        {address && <div className="thermal-contact-line">{address}</div>}
        {business.phone && (
          <div className="thermal-contact-line">Phone: {business.phone}</div>
        )}
        {business.email && (
          <div className="thermal-contact-line">Email: {business.email}</div>
        )}
      </header>

      <div className="thermal-divider" />

      <section className="thermal-meta">
        <div className="thermal-row">
          <span className="thermal-label">Bill No</span>
          <span className="thermal-value">{invoice.no}</span>
        </div>
        <div className="thermal-row">
          <span className="thermal-label">Date</span>
          <span className="thermal-value">{formatDisplayDate(invoice.date)}</span>
        </div>
        {invoice.dueDate && (
          <div className="thermal-row">
            <span className="thermal-label">Due Date</span>
            <span className="thermal-value">{formatDisplayDate(invoice.dueDate)}</span>
          </div>
        )}
        <div className="thermal-row">
          <span className="thermal-label">Cashier</span>
          <span className="thermal-value">{cashier}</span>
        </div>
        <div className="thermal-row">
          <span className="thermal-label">Customer</span>
          <span className="thermal-value">{invoice.customer || 'Walk-in Customer'}</span>
        </div>
      </section>

      <div className="thermal-divider" />

      <table className="thermal-items">
        <colgroup>
          <col className="thermal-col-item" />
          <col className="thermal-col-qty" />
          <col className="thermal-col-rate" />
          <col className="thermal-col-amt" />
        </colgroup>
        <thead>
          <tr>
            <th className="thermal-item-cell">Item</th>
            <th className="thermal-num-cell">Qty</th>
            <th className="thermal-num-cell">Rate</th>
            <th className="thermal-num-cell">Amt</th>
          </tr>
        </thead>
        <tbody>
          {computed.rows.map((row, idx) => (
            <tr key={`${row.pid}-${idx}`}>
              <td className="thermal-item-cell">
                <div className="thermal-item-name">{row.name}</div>
                {row.hsn && <div className="thermal-item-sub">HSN: {row.hsn}</div>}
                {row.disc > 0 && (
                  <div className="thermal-item-sub">Disc: -{row.disc}%</div>
                )}
              </td>
              <td className="thermal-num-cell">{row.qty}</td>
              <td className="thermal-num-cell">{formatINR(row.rate)}</td>
              <td className="thermal-num-cell thermal-amt-cell">{formatINR(row.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="thermal-divider" />

      <section className="thermal-summary">
        <div className="thermal-summary-row">
          <span>Taxable value</span>
          <span>{formatINR(invoice.taxable)}</span>
        </div>
        {!nonGst &&
          (invoice.inter || invoice.igst > 0 ? (
            <div className="thermal-summary-row">
              <span>IGST</span>
              <span>{formatINR(invoice.igst)}</span>
            </div>
          ) : (
            <>
              <div className="thermal-summary-row">
                <span>CGST</span>
                <span>{formatINR(invoice.cgst)}</span>
              </div>
              <div className="thermal-summary-row">
                <span>SGST</span>
                <span>{formatINR(invoice.sgst)}</span>
              </div>
            </>
          ))}
        <div className="thermal-summary-row thermal-grand-total">
          <span>Grand Total</span>
          <span>{formatINR(invoice.total)}</span>
        </div>
        <div className="thermal-summary-row">
          <span>Paid ({invoice.method})</span>
          <span>{formatINR(invoice.paid)}</span>
        </div>
        <div className="thermal-summary-row">
          <span>Balance Due</span>
          <span>{formatINR(balanceDue)}</span>
        </div>
      </section>

      {invoice.notes && (
        <div className="thermal-notes">
          <span className="thermal-label">Notes: </span>
          {invoice.notes}
        </div>
      )}

      <div className="thermal-divider" />

      <footer className="thermal-footer">
        <div>Thank you for your business!</div>
        <div>Computer generated receipt</div>
      </footer>
    </div>
  );
}
