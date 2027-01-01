import { useMemo, useRef, useState } from 'react';
import { Check, Plus, Printer, Trash2, X } from 'lucide-react';
import { normalizeHardwareSettings } from '../../server/hardware.ts';
import {
  computeInvoiceTotals,
  formatDisplayDate,
  formatINR,
  getBillModeLabel,
  GST_RATES,
  INVOICE_TYPES,
  isNonGstType,
  PAYMENT_METHODS,
  todayIso,
  toGstVariant,
  toNonGstVariant,
} from '../lib/billing';
import {
  formatPrintResult,
  getDefaultReceiptPrinter,
  isDirectPrintAvailable,
  printInvoiceDirect,
} from '../lib/printer';
import type {
  BusinessWorkspace,
  Invoice,
  InvoiceLine,
  PaymentMethod,
  RoleName,
  TaxMode,
} from '../types';

interface ManualBillingViewProps {
  workspace: BusinessWorkspace;
  activeRole: RoleName;
  onPreviewInvoice: (inv: Invoice) => void;
  notify: (msg: string) => void;
  cashierName?: string;
}

interface ManualLine {
  key: number;
  name: string;
  hsn: string;
  sku: string;
  qty: number;
  rate: number;
  disc: number;
  gst: number;
}

function makeBlankLine(key: number, gst: number): ManualLine {
  return { key, name: '', hsn: '', sku: '', qty: 1, rate: 0, disc: 0, gst };
}

export default function ManualBillingView({
  workspace,
  activeRole,
  onPreviewInvoice,
  notify,
  cashierName,
}: ManualBillingViewProps) {
  const { profile, products } = workspace;
  const canCreateBills = profile.rolePermissions?.[activeRole]?.createBills ?? true;
  const nextKeyRef = useRef(2);

  const [docType, setDocType] = useState<string>(
    profile.taxMode === 'NON-GST' ? 'Non-GST Invoice' : 'GST Tax Invoice'
  );
  const [billNo, setBillNo] = useState(
    () => `MAN-${String(Date.now()).slice(-6)}`
  );
  const [billDate, setBillDate] = useState(todayIso(0));
  const [dueDate, setDueDate] = useState(todayIso(0));
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [interState, setInterState] = useState(false);
  const [taxInclusive, setTaxInclusive] = useState(false);
  const [invDiscPct, setInvDiscPct] = useState(0);
  const [invDiscAmt, setInvDiscAmt] = useState(0);
  const [method, setMethod] = useState<PaymentMethod>('Cash');
  const [paidInput, setPaidInput] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<ManualLine[]>(() => [makeBlankLine(1, 0)]);
  const [printing, setPrinting] = useState(false);

  const isNonGst = isNonGstType(docType);

  const invoiceLines = useMemo<InvoiceLine[]>(
    () =>
      lines.map((line, idx) => ({
        pid: -(idx + 1),
        qty: Math.max(0, line.qty),
        rate: Math.max(0, line.rate),
        disc: line.disc,
        gst: isNonGst ? 0 : line.gst,
        name: line.name.trim() || `Item ${idx + 1}`,
        hsn: line.hsn.trim(),
        sku: line.sku.trim(),
      })),
    [lines, isNonGst]
  );

  const totals = useMemo(
    () =>
      computeInvoiceTotals(invoiceLines, [], {
        inter: interState,
        inclusive: taxInclusive,
        invDiscPct,
        invDiscAmt,
        isNonGst,
      }),
    [invoiceLines, interState, taxInclusive, invDiscPct, invDiscAmt, isNonGst]
  );

  const paidAmount =
    paidInput === '' ? totals.total : Math.max(0, Number(paidInput) || 0);
  const balanceDue = Math.max(0, totals.total - paidAmount);

  const addLine = () => {
    const key = nextKeyRef.current;
    nextKeyRef.current += 1;
    setLines((prev) => [...prev, makeBlankLine(key, 0)]);
  };

  const removeLine = (key: number) => {
    setLines((prev) => (prev.length > 1 ? prev.filter((l) => l.key !== key) : prev));
  };

  const updateLine = (key: number, patch: Partial<ManualLine>) => {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };

  const handleToggleBillMode = (mode: TaxMode) => {
    setDocType((curr) => (mode === 'GST' ? toGstVariant(curr) : toNonGstVariant(curr)));
  };

  const validate = (): boolean => {
    if (lines.every((l) => !l.name.trim())) {
      notify('Enter at least one item name before printing.');
      return false;
    }
    if (lines.some((l) => !l.name.trim() && (l.rate > 0 || l.qty > 1))) {
      notify('Every item with quantity or rate needs a name.');
      return false;
    }
    return true;
  };

  const buildInvoice = (): Invoice => {
    const status =
      paidAmount >= totals.total && totals.total > 0
        ? 'Paid'
        : paidAmount > 0
          ? 'Partial'
          : dueDate && dueDate < todayIso(0)
            ? 'Overdue'
            : 'Due';
    return {
      id: -Date.now(),
      no: billNo.trim() || `MAN-${String(Date.now()).slice(-6)}`,
      type: docType,
      customer: customerName.trim() || 'Walk-in Customer',
      phone: phone.trim(),
      date: billDate || todayIso(0),
      dueDate: dueDate || billDate || todayIso(0),
      lines: invoiceLines,
      taxable: totals.taxable,
      cgst: totals.cgst,
      sgst: totals.sgst,
      igst: totals.igst,
      total: totals.total,
      paid: paidAmount,
      method,
      inter: interState,
      inclusive: taxInclusive,
      status,
      notes: [address.trim() ? `Address: ${address.trim()}` : '', notes.trim()]
        .filter(Boolean)
        .join(' · '),
    };
  };

  const handlePreview = () => {
    if (!canCreateBills) {
      notify(`Role ${activeRole} does not have permission to create bills.`);
      return;
    }
    if (!validate()) return;
    const invoice = buildInvoice();
    onPreviewInvoice(invoice);
    notify(`${invoice.no} ready to print`);
  };

  const handleDirectPrint = async () => {
    if (!canCreateBills) {
      notify(`Role ${activeRole} does not have permission to create bills.`);
      return;
    }
    if (!validate()) return;
    const invoice = buildInvoice();
    const hardware = normalizeHardwareSettings(profile.hardware);
    const printer = getDefaultReceiptPrinter(hardware);
    if (!printer || !isDirectPrintAvailable(printer)) {
      onPreviewInvoice(invoice);
      notify(
        printer
          ? 'Direct print not enabled for receipt printer — opening preview to print.'
          : 'No receipt printer configured — opening preview to print.'
      );
      return;
    }
    setPrinting(true);
    try {
      const result = await printInvoiceDirect(
        invoice,
        profile,
        products,
        printer,
        cashierName
      );
      notify(
        result.ok
          ? `${invoice.no} receipt: ${formatPrintResult(result)}`
          : `Print failed: ${result.message}`
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Direct print failed.');
    } finally {
      setPrinting(false);
    }
  };

  const handleReset = () => {
    setLines([makeBlankLine(nextKeyRef.current++, 0)]);
    setCustomerName('');
    setPhone('');
    setAddress('');
    setNotes('');
    setPaidInput('');
    setInvDiscPct(0);
    setInvDiscAmt(0);
    setBillNo(`MAN-${String(Date.now()).slice(-6)}`);
    notify('Manual bill cleared');
  };

  return (
    <div className="billing-page grid xl:grid-cols-3 gap-4 items-start">
      <section className="xl:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-5 min-w-0">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 mb-4">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Bill mode:
          </span>
          <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-800 gap-1">
            {(['GST', 'NON-GST'] as const).map((mode) => {
              const active = getBillModeLabel(docType) === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleToggleBillMode(mode)}
                  className={`px-3 py-1.5 min-h-[38px] rounded-md text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                  }`}
                >
                  {mode}
                </button>
              );
            })}
          </div>
          <span
            className={`text-xs font-semibold ${
              isNonGst
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-sky-600 dark:text-sky-400'
            }`}
          >
            {isNonGst ? 'Tax = 0 · No Tax Applicable' : 'GST applies · CGST/SGST or IGST'}
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {INVOICE_TYPES.map((typeName) => (
            <button
              key={typeName}
              type="button"
              onClick={() => setDocType(typeName)}
              className={`px-2.5 py-2 rounded-lg border text-[11px] sm:text-xs font-medium transition-colors ${
                docType === typeName
                  ? 'bg-blue-600 border-blue-600 text-white'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {typeName}
            </button>
          ))}
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 mt-5">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Bill / Invoice no
            </label>
            <input
              value={billNo}
              onChange={(e) => setBillNo(e.target.value)}
              placeholder="Bill number"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm outline-none focus:border-blue-600"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Bill date
            </label>
            <input
              type="date"
              value={billDate}
              onChange={(e) => setBillDate(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm outline-none focus:border-blue-600"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Due date
            </label>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm outline-none focus:border-blue-600"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Customer name
            </label>
            <input
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Walk-in Customer"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm outline-none focus:border-blue-600"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Customer phone
            </label>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Mobile number"
              inputMode="tel"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm outline-none focus:border-blue-600"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Customer address
            </label>
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Optional address"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm outline-none focus:border-blue-600"
            />
          </div>
        </div>

        <div className="flex items-center justify-between mt-5 mb-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Bill items (manual entry)
          </div>
          <button
            type="button"
            onClick={addLine}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Plus size={14} />
            <span>Add item</span>
          </button>
        </div>

        <div className="sm:hidden space-y-2.5">
          {lines.map((line) => (
            <div
              key={line.key}
              className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2"
            >
              <div className="flex items-center gap-2">
                <input
                  value={line.name}
                  onChange={(e) => updateLine(line.key, { name: e.target.value })}
                  placeholder="Item name"
                  className="flex-1 min-w-0 px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
                <button
                  type="button"
                  aria-label="Remove item"
                  onClick={() => removeLine(line.key)}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600"
                >
                  <Trash2 size={14} />
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  value={line.hsn}
                  onChange={(e) => updateLine(line.key, { hsn: e.target.value })}
                  placeholder="HSN"
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
                />
                <input
                  value={line.sku}
                  onChange={(e) => updateLine(line.key, { sku: e.target.value })}
                  placeholder="SKU"
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
                />
                <select
                  value={line.gst}
                  disabled={isNonGst}
                  onChange={(e) => updateLine(line.key, { gst: Number(e.target.value) })}
                  className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono disabled:opacity-50"
                >
                  {GST_RATES.map((r) => (
                    <option key={r} value={r}>
                      GST {r}%
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-4 gap-2">
                <label className="block">
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                    Qty
                  </span>
                  <input
                    type="number"
                    min={0}
                    value={line.qty}
                    onChange={(e) =>
                      updateLine(line.key, { qty: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-right font-mono tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                    Rate ₹
                  </span>
                  <input
                    type="number"
                    min={0}
                    value={line.rate}
                    onChange={(e) =>
                      updateLine(line.key, { rate: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-right font-mono tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                    Disc %
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={line.disc}
                    onChange={(e) =>
                      updateLine(line.key, {
                        disc: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                      })
                    }
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-right font-mono tabular-nums"
                  />
                </label>
                <div className="block">
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                    Amount
                  </span>
                  <div className="px-2.5 py-2 text-right font-mono tabular-nums text-sm font-semibold">
                    {formatINR(
                      (() => {
                        const row = totals.rows[lines.findIndex((l) => l.key === line.key)];
                        return row ? row.amount : 0;
                      })()
                    )}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="hidden sm:block overflow-x-auto scrollthin mt-2">
          <table className="w-full text-xs border-collapse min-w-[760px]">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase tracking-wider text-[11px]">
                <th className="text-left py-2 pr-2 font-semibold">Item name</th>
                <th className="text-left py-2 px-2 font-semibold">HSN</th>
                <th className="text-left py-2 px-2 font-semibold">SKU</th>
                <th className="text-right py-2 px-2 font-semibold">Qty</th>
                <th className="text-right py-2 px-2 font-semibold">Rate ₹</th>
                <th className="text-right py-2 px-2 font-semibold">Disc %</th>
                {!isNonGst && <th className="text-right py-2 px-2 font-semibold">GST %</th>}
                <th className="text-right py-2 px-2 font-semibold">Amount</th>
                <th className="py-2 pl-2"></th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line, idx) => (
                <tr key={line.key} className="border-b border-slate-100 dark:border-slate-800">
                  <td className="py-2 pr-2">
                    <input
                      value={line.name}
                      onChange={(e) => updateLine(line.key, { name: e.target.value })}
                      placeholder="Item name"
                      className="w-full min-w-[150px] px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </td>
                  <td className="py-2 px-2">
                    <input
                      value={line.hsn}
                      onChange={(e) => updateLine(line.key, { hsn: e.target.value })}
                      placeholder="HSN"
                      className="w-[76px] px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                    />
                  </td>
                  <td className="py-2 px-2">
                    <input
                      value={line.sku}
                      onChange={(e) => updateLine(line.key, { sku: e.target.value })}
                      placeholder="SKU"
                      className="w-[84px] px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                    />
                  </td>
                  <td className="py-2 px-2 text-right">
                    <input
                      type="number"
                      min={0}
                      value={line.qty}
                      onChange={(e) =>
                        updateLine(line.key, { qty: Math.max(0, Number(e.target.value) || 0) })
                      }
                      className="w-[70px] px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-right font-mono tabular-nums"
                    />
                  </td>
                  <td className="py-2 px-2 text-right">
                    <input
                      type="number"
                      min={0}
                      value={line.rate}
                      onChange={(e) =>
                        updateLine(line.key, { rate: Math.max(0, Number(e.target.value) || 0) })
                      }
                      className="w-[90px] px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-right font-mono tabular-nums"
                    />
                  </td>
                  <td className="py-2 px-2 text-right">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={line.disc}
                      onChange={(e) =>
                        updateLine(line.key, {
                          disc: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                        })
                      }
                      className="w-[68px] px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-right font-mono tabular-nums"
                    />
                  </td>
                  {!isNonGst && (
                    <td className="py-2 px-2 text-right">
                      <select
                        value={line.gst}
                        onChange={(e) => updateLine(line.key, { gst: Number(e.target.value) })}
                        className="w-[74px] px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                      >
                        {GST_RATES.map((r) => (
                          <option key={r} value={r}>
                            {r}%
                          </option>
                        ))}
                      </select>
                    </td>
                  )}
                  <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold">
                    {formatINR(totals.rows[idx]?.amount ?? 0)}
                  </td>
                  <td className="py-2 pl-2 text-right">
                    <button
                      type="button"
                      aria-label="Remove item"
                      onClick={() => removeLine(line.key)}
                      className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600"
                    >
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="text-[11px] text-slate-500 mt-3 leading-relaxed">
          Manual billing is for custom / non-inventory items. Stock is not affected and the bill is
          not stored in reports — it is formatted and sent to the same printer configured in
          Smart Billing.
        </p>
      </section>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-5 xl:sticky xl:top-20 min-w-0">
        <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{docType}</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Manual bill · {formatDisplayDate(billDate)}
        </p>

        {!isNonGst ? (
          <div className="grid grid-cols-2 gap-2 mt-4">
            <button
              type="button"
              onClick={() => setInterState(false)}
              className={`py-1.5 px-2 rounded-lg border text-xs font-semibold ${
                !interState
                  ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-600 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              CGST + SGST
            </button>
            <button
              type="button"
              onClick={() => setInterState(true)}
              className={`py-1.5 px-2 rounded-lg border text-xs font-semibold ${
                interState
                  ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-600 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              IGST (inter-state)
            </button>
            <button
              type="button"
              onClick={() => setTaxInclusive(false)}
              className={`py-1.5 px-2 rounded-lg border text-xs font-semibold ${
                !taxInclusive
                  ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-600 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              Tax exclusive
            </button>
            <button
              type="button"
              onClick={() => setTaxInclusive(true)}
              className={`py-1.5 px-2 rounded-lg border text-xs font-semibold ${
                taxInclusive
                  ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-600 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              Tax inclusive
            </button>
          </div>
        ) : (
          <div className="mt-4 p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-medium text-emerald-700 dark:text-emerald-300">
            No Tax Applicable · GST, CGST, SGST, and IGST are all ₹0 on this bill.
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 mt-4">
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Invoice disc %
            </label>
            <input
              type="number"
              min={0}
              max={100}
              value={invDiscPct}
              onChange={(e) => setInvDiscPct(Math.max(0, Number(e.target.value) || 0))}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Invoice disc ₹
            </label>
            <input
              type="number"
              min={0}
              value={invDiscAmt}
              onChange={(e) => setInvDiscAmt(Math.max(0, Number(e.target.value) || 0))}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Payment method
            </label>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as PaymentMethod)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Amount paid ₹
            </label>
            <input
              type="number"
              min={0}
              placeholder={String(totals.total)}
              value={paidInput}
              onChange={(e) => setPaidInput(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono tabular-nums"
            />
          </div>
          <div className="col-span-2">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Notes
            </label>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional note"
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
          </div>
        </div>

        <div className="mt-4 space-y-1.5 text-xs">
          <div className="flex justify-between">
            <span className="text-slate-500">Subtotal</span>
            <span className="font-mono tabular-nums font-semibold">{formatINR(totals.gross)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Item discount</span>
            <span className="font-mono tabular-nums font-semibold">- {formatINR(totals.itemDisc)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Invoice discount</span>
            <span className="font-mono tabular-nums font-semibold">- {formatINR(totals.invDisc)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Taxable value</span>
            <span className="font-mono tabular-nums font-semibold">{formatINR(totals.taxable)}</span>
          </div>
          {!isNonGst &&
            (interState ? (
              <div className="flex justify-between">
                <span className="text-slate-500">IGST</span>
                <span className="font-mono tabular-nums font-semibold">{formatINR(totals.igst)}</span>
              </div>
            ) : (
              <>
                <div className="flex justify-between">
                  <span className="text-slate-500">CGST</span>
                  <span className="font-mono tabular-nums font-semibold">{formatINR(totals.cgst)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">SGST</span>
                  <span className="font-mono tabular-nums font-semibold">{formatINR(totals.sgst)}</span>
                </div>
              </>
            ))}
          <div className="flex justify-between">
            <span className="text-slate-500">GST total</span>
            <span className="font-mono tabular-nums font-semibold">
              {isNonGst ? '₹0 · Non-GST' : formatINR(totals.tax)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Round-off</span>
            <span className="font-mono tabular-nums font-semibold">
              {totals.roundOff >= 0 ? '+ ' : '- '}
              {formatINR(Math.abs(totals.roundOff))}
            </span>
          </div>
          <div className="bill-grand-total flex justify-between items-baseline pt-2.5 mt-2 border-t border-slate-200 dark:border-slate-800">
            <span className="font-bold text-sm">Grand total</span>
            <span className="text-xl font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400">
              {formatINR(totals.total)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Balance due</span>
            <span
              className={`font-mono tabular-nums font-semibold ${
                balanceDue > 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {formatINR(balanceDue)}
            </span>
          </div>
        </div>

        <button
          type="button"
          disabled={printing || !canCreateBills}
          onClick={handlePreview}
          className="bill-pay-btn w-full mt-4 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold"
        >
          <Check size={16} />
          <span>Preview &amp; Print</span>
        </button>

        <button
          type="button"
          disabled={printing || !canCreateBills}
          onClick={handleDirectPrint}
          className="w-full mt-2 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 text-sm font-semibold"
        >
          <Printer size={16} />
          <span>{printing ? 'Printing...' : 'Direct Print (Receipt Printer)'}</span>
        </button>

        <button
          type="button"
          onClick={handleReset}
          className="w-full mt-2 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X size={14} />
          <span>Clear bill</span>
        </button>

        <p className="text-[11px] text-slate-500 mt-3 leading-relaxed">
          Printing uses the same receipt printer / print preview as Smart Billing / POS.
        </p>
      </section>
    </div>
  );
}
