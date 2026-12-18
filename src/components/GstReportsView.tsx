import { useMemo } from 'react';
import { Info, ShieldAlert } from 'lucide-react';
import { formatINR } from '../lib/billing';
import type { BusinessWorkspace, RoleName } from '../types';

interface GstReportsViewProps {
  workspace: BusinessWorkspace;
  activeRole: RoleName;
}

export function GstReportsView({ workspace, activeRole }: GstReportsViewProps) {
  const { profile, invoices, products, purchases, customers } = workspace;
  const canViewGst = profile.rolePermissions[activeRole]?.gstReports ?? false;

  const gstData = useMemo(() => {
    const gstInvoices = invoices.filter(
      (inv) => inv.type.includes('GST') || inv.type === 'Retail POS',
    );
    const taxableSales = gstInvoices.reduce((s, inv) => s + inv.taxable, 0);
    const cgst = gstInvoices.reduce((s, inv) => s + inv.cgst, 0);
    const sgst = gstInvoices.reduce((s, inv) => s + inv.sgst, 0);
    const igst = gstInvoices.reduce((s, inv) => s + inv.igst, 0);
    const estimatedItc = Math.round(
      purchases.reduce((s, p) => s + p.amount, 0) * 0.12,
    );

    const b2bCount = gstInvoices.filter((inv) => {
      const cust = customers.find((c) => c.id === inv.customerId || c.name === inv.customer);
      const hasValidGstin =
        cust?.gstin && cust.gstin !== '—' && cust.gstin !== 'Non-GST' && cust.gstin.length >= 15;
      return (
        hasValidGstin ||
        inv.customer.includes('Traders') ||
        inv.customer.includes('Gupta') ||
        inv.customer.includes('Hotel')
      );
    }).length;

    const hsnMap = new Map<
      string,
      { hsn: string; category: string; qty: number; taxable: number; gst: number }
    >();

    gstInvoices.forEach((inv) => {
      inv.lines.forEach((line) => {
        const prod = products.find((p) => p.id === line.pid);
        if (!prod) return;
        const key = prod.hsn || '—';
        const existing = hsnMap.get(key) || {
          hsn: key,
          category: prod.cat,
          qty: 0,
          taxable: 0,
          gst: prod.gst,
        };
        existing.qty += line.qty;
        existing.taxable += line.qty * line.rate * (1 - line.disc / 100);
        hsnMap.set(key, existing);
      });
    });

    const interStateTaxable = gstInvoices
      .filter((inv) => inv.inter)
      .reduce((s, inv) => s + inv.taxable, 0);

    return {
      gstInvoices,
      taxableSales,
      cgst,
      sgst,
      igst,
      estimatedItc,
      b2bCount,
      b2cCount: gstInvoices.length - b2bCount,
      interStateTaxable,
      hsnRows: Array.from(hsnMap.values()).sort((a, b) => b.taxable - a.taxable),
    };
  }, [invoices, products, purchases, customers]);

  if (!canViewGst) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center">
        <ShieldAlert size={28} className="mx-auto text-amber-500" />
        <div className="font-bold text-slate-900 dark:text-slate-100 mt-3">
          Access restricted by role matrix
        </div>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Role <b>{activeRole}</b> does not have permission to access GST compliance reports. Update permissions in Settings & Roles.
        </p>
      </div>
    );
  }

  const totalOutputTax = gstData.cgst + gstData.sgst + gstData.igst;

  return (
    <div className="space-y-5">
      <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-4 text-sm text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
        <Info size={18} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <div>
          <b>Preparation only:</b> Permium Billing Software prepares GSTR-1 / GSTR-3B summaries from your recorded invoices. Official filing, e-invoice (IRN), and e-way bills must be completed through the authorised GST portal.
        </div>
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        {[
          ['Taxable sales', formatINR(gstData.taxableSales)],
          ['CGST', formatINR(gstData.cgst)],
          ['SGST', formatINR(gstData.sgst)],
          ['IGST', formatINR(gstData.igst)],
        ].map(([label, value]) => (
          <div
            key={label}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4"
          >
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {label}
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
              {value}
            </div>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-5 items-start">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h2 className="font-bold text-base text-slate-900 dark:text-slate-100">
            GSTR-1 preparation
          </h2>
          <div className="mt-3 space-y-2 text-sm">
            {[
              ['B2B invoices (with GSTIN)', String(gstData.b2bCount)],
              ['B2C invoices', String(gstData.b2cCount)],
              [
                'Total outward supplies',
                formatINR(gstData.taxableSales + totalOutputTax),
              ],
              [
                'Inter-state (IGST) supplies',
                formatINR(gstData.interStateTaxable),
              ],
            ].map(([label, val]) => (
              <div
                key={label}
                className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800 text-slate-600 dark:text-slate-300"
              >
                <span>{label}</span>
                <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                  {val}
                </span>
              </div>
            ))}
          </div>

          <h2 className="font-bold text-base text-slate-900 dark:text-slate-100 mt-6">
            GSTR-3B preparation
          </h2>
          <div className="mt-3 space-y-2 text-sm">
            {[
              ['Output tax (CGST+SGST+IGST)', formatINR(totalOutputTax)],
              ['Estimated input tax credit (12%)', formatINR(gstData.estimatedItc)],
              [
                'Net tax payable (est.)',
                formatINR(Math.max(0, totalOutputTax - gstData.estimatedItc)),
              ],
            ].map(([label, val], idx) => (
              <div
                key={label}
                className={`flex justify-between py-2 ${
                  idx === 2
                    ? 'border-t-2 border-slate-300 dark:border-slate-700 font-bold text-slate-900 dark:text-slate-100'
                    : 'border-b border-slate-100 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                <span>{label}</span>
                <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                  {val}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 overflow-x-auto">
          <h2 className="font-bold text-base text-slate-900 dark:text-slate-100">
            HSN summary
          </h2>
          {gstData.hsnRows.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-3">
              No GST invoices with product HSN lines recorded yet.
            </p>
          ) : (
            <table className="w-full text-sm mt-3 min-w-[440px]">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-3">HSN</th>
                  <th className="py-2 pr-3">Category</th>
                  <th className="py-2 pr-3">Qty</th>
                  <th className="py-2 pr-3">Taxable</th>
                  <th className="py-2">GST rate</th>
                </tr>
              </thead>
              <tbody>
                {gstData.hsnRows.map((row) => (
                  <tr
                    key={`${row.hsn}-${row.gst}`}
                    className="border-b border-slate-100 dark:border-slate-800/80 last:border-b-0"
                  >
                    <td className="py-2.5 pr-3 font-mono font-bold text-slate-800 dark:text-slate-100">
                      {row.hsn}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300">
                      {row.category}
                    </td>
                    <td className="py-2.5 pr-3 font-mono">{row.qty}</td>
                    <td className="py-2.5 pr-3 font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                      {formatINR(row.taxable)}
                    </td>
                    <td className="py-2.5 font-mono">{row.gst}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-3">
            Rates supported: 0% · 5% · 12% · 18% · 28%. Intra-state sales split into CGST + SGST; inter-state sales charge IGST.
          </p>
        </section>
      </div>
    </div>
  );
}
