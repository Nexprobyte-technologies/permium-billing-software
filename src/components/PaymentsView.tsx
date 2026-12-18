import { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  CreditCard,
  Search,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  NON_STOCK_DOC_TYPES,
  PAYMENT_METHODS,
  formatDisplayDate,
  formatINR,
  todayIso,
} from '../lib/billing';
import type {
  BusinessWorkspace,
  Invoice,
  PaymentDirection,
  PaymentMethod,
  RoleName,
} from '../types';

interface PaymentsViewProps {
  workspace: BusinessWorkspace;
  activeRole: RoleName;
  onUpdateWorkspace: (biz: BusinessWorkspace) => void;
  onPreviewInvoice: (inv: Invoice) => void;
  notify: (msg: string) => void;
}

export function PaymentsView({
  workspace,
  activeRole,
  onUpdateWorkspace,
  onPreviewInvoice,
  notify,
}: PaymentsViewProps) {
  const { profile, invoices, purchases, customers, suppliers, payments } = workspace;
  const canTransact =
    (profile.rolePermissions[activeRole]?.createBills ?? false) ||
    (profile.rolePermissions[activeRole]?.managePurchases ?? false);

  const [direction, setDirection] = useState<PaymentDirection>('Inbound');
  const [invoiceId, setInvoiceId] = useState<number>(0);
  const [purchaseId, setPurchaseId] = useState<number>(0);
  const [partyId, setPartyId] = useState<number>(0);
  const [partyName, setPartyName] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('UPI');
  const [reference, setReference] = useState('');
  const [paidAt, setPaidAt] = useState(todayIso(0));
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [filterDir, setFilterDir] = useState<'All' | PaymentDirection>('All');
  const [search, setSearch] = useState('');

  const openInvoices = useMemo(
    () =>
      invoices.filter(
        (inv) =>
          !NON_STOCK_DOC_TYPES.includes(inv.type) && inv.total - inv.paid > 0,
      ),
    [invoices],
  );

  const openPurchases = useMemo(
    () => purchases.filter((p) => p.amount - p.paid > 0),
    [purchases],
  );

  const metrics = useMemo(() => {
    const collected = invoices
      .filter((inv) => !NON_STOCK_DOC_TYPES.includes(inv.type))
      .reduce((sum, inv) => sum + inv.paid, 0);
    const receivables = openInvoices.reduce(
      (sum, inv) => sum + Math.max(0, inv.total - inv.paid),
      0,
    );
    const payables = openPurchases.reduce(
      (sum, p) => sum + Math.max(0, p.amount - p.paid),
      0,
    );
    const today = todayIso(0);
    const overdueCount = openInvoices.filter(
      (inv) => inv.status === 'Overdue' || (inv.dueDate && inv.dueDate < today),
    ).length;
    return { collected, receivables, payables, overdueCount };
  }, [invoices, openInvoices, openPurchases]);

  const filteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter((p) => {
      if (filterDir !== 'All' && p.direction !== filterDir) return false;
      if (!q) return true;
      return `${p.partyName} ${p.invoiceNo || ''} ${p.purchaseNo || ''} ${p.reference} ${p.method}`
        .toLowerCase()
        .includes(q);
    });
  }, [payments, filterDir, search]);

  const handleSelectInvoice = (id: number) => {
    setInvoiceId(id);
    const inv = invoices.find((item) => item.id === id);
    if (inv) {
      setPartyId(inv.customerId || 0);
      setPartyName(inv.customer);
      setAmount(String(Math.max(0, inv.total - inv.paid)));
    }
  };

  const handleSelectPurchase = (id: number) => {
    setPurchaseId(id);
    const p = purchases.find((item) => item.id === id);
    if (p) {
      setPartyId(p.supplierId || 0);
      setPartyName(p.supplier);
      setAmount(String(Math.max(0, p.amount - p.paid)));
    }
  };

  const handleRecordPayment = async () => {
    if (!canTransact) {
      notify('Current role cannot record payments');
      return;
    }
    const amt = Number(amount);
    if (!(amt > 0)) {
      notify('Enter a valid payment amount');
      return;
    }
    setSaving(true);
    try {
      const res = await api.recordPayment(profile.id, {
        direction,
        invoiceId: direction === 'Inbound' && invoiceId ? invoiceId : undefined,
        purchaseId: direction === 'Outbound' && purchaseId ? purchaseId : undefined,
        partyId: partyId || undefined,
        partyName: partyName.trim() || undefined,
        amount: amt,
        method,
        reference: reference.trim(),
        notes: notes.trim(),
        paidAt,
      });
      onUpdateWorkspace(res.business);
      notify(`${direction} payment of ${formatINR(amt)} recorded`);
      setAmount('');
      setReference('');
      setNotes('');
      setInvoiceId(0);
      setPurchaseId(0);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not record payment');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickCollectInvoice = async (inv: Invoice) => {
    const due = Math.max(0, inv.total - inv.paid);
    if (due <= 0) return;
    setSaving(true);
    try {
      const res = await api.recordPayment(profile.id, {
        direction: 'Inbound',
        invoiceId: inv.id,
        partyId: inv.customerId,
        partyName: inv.customer,
        amount: due,
        method: 'UPI',
        reference: `Quick settlement ${inv.no}`,
        notes: 'Settled from overdue queue',
        paidAt: todayIso(0),
      });
      onUpdateWorkspace(res.business);
      notify(`Collected ${formatINR(due)} against ${inv.no}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not settle invoice');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Cash Collected
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">
            {formatINR(metrics.collected)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Receivables
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-sky-600 dark:text-sky-400 mt-1">
            {formatINR(metrics.receivables)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Payables
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-1">
            {formatINR(metrics.payables)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Overdue Invoices
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-1">
            {metrics.overdueCount}
          </div>
        </div>
      </div>

      <div className="grid xl:grid-cols-3 gap-5 items-start">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-base text-slate-900 dark:text-slate-100">
              Record Payment
            </h2>
            <CreditCard size={18} className="text-indigo-600 dark:text-indigo-400" />
          </div>

          <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
            {(['Inbound', 'Outbound'] as PaymentDirection[]).map((dir) => (
              <button
                key={dir}
                type="button"
                onClick={() => {
                  setDirection(dir);
                  setInvoiceId(0);
                  setPurchaseId(0);
                  setPartyId(0);
                  setPartyName('');
                  setAmount('');
                }}
                className={`py-2 rounded-md text-xs font-semibold transition ${
                  direction === dir
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {dir === 'Inbound' ? 'Inbound (Receipt)' : 'Outbound (Payout)'}
              </button>
            ))}
          </div>

          {direction === 'Inbound' ? (
            <>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                  Link open invoice (optional)
                </label>
                <select
                  value={invoiceId}
                  onChange={(e) => handleSelectInvoice(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value={0}>General customer receipt</option>
                  {openInvoices.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.no} · {inv.customer} (Due {formatINR(inv.total - inv.paid)})
                    </option>
                  ))}
                </select>
              </div>
              {!invoiceId && (
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    Customer
                  </label>
                  <select
                    value={partyId}
                    onChange={(e) => {
                      const cid = Number(e.target.value);
                      setPartyId(cid);
                      const c = customers.find((item) => item.id === cid);
                      setPartyName(c?.name || '');
                      if (c && c.due > 0) setAmount(String(c.due));
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                  >
                    <option value={0}>Select customer or type below</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} (Due {formatINR(c.due)})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </>
          ) : (
            <>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                  Link open purchase (optional)
                </label>
                <select
                  value={purchaseId}
                  onChange={(e) => handleSelectPurchase(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value={0}>General supplier settlement</option>
                  {openPurchases.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.no} · {p.supplier} (Due {formatINR(p.amount - p.paid)})
                    </option>
                  ))}
                </select>
              </div>
              {!purchaseId && (
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    Supplier
                  </label>
                  <select
                    value={partyId}
                    onChange={(e) => {
                      const sid = Number(e.target.value);
                      setPartyId(sid);
                      const s = suppliers.find((item) => item.id === sid);
                      setPartyName(s?.name || '');
                      if (s && s.due > 0) setAmount(String(s.due));
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                  >
                    <option value={0}>Select supplier or type below</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} (Payable {formatINR(s.due)})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </>
          )}

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Party name
            </label>
            <input
              value={partyName}
              onChange={(e) => setPartyName(e.target.value)}
              placeholder={direction === 'Inbound' ? 'Customer name' : 'Supplier name'}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                Amount ₹ *
              </label>
              <input
                type="number"
                min={1}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                Method
              </label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                Payment date
              </label>
              <input
                type="date"
                value={paidAt}
                onChange={(e) => setPaidAt(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                Reference / UTR
              </label>
              <input
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="UTR / Cheque #"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Notes
            </label>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional settlement note"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <button
            type="button"
            disabled={saving || !canTransact}
            onClick={handleRecordPayment}
            className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold transition"
          >
            <CheckCircle2 size={16} />
            {saving ? 'Recording...' : 'Record Payment'}
          </button>
        </section>

        <div className="xl:col-span-2 space-y-5">
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center gap-2">
              <Clock size={17} className="text-amber-500" />
              <h2 className="font-bold text-base text-slate-900 dark:text-slate-100">
                Receivables Queue ({openInvoices.length})
              </h2>
            </div>

            {openInvoices.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-3">
                All issued invoices are fully settled.
              </p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {openInvoices.slice(0, 8).map((inv) => {
                  const balance = Math.max(0, inv.total - inv.paid);
                  const isOverdue =
                    inv.status === 'Overdue' || (inv.dueDate && inv.dueDate < todayIso(0));
                  return (
                    <div
                      key={inv.id}
                      className="border border-slate-200 dark:border-slate-800 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onPreviewInvoice(inv)}
                            className="font-mono font-bold text-sm text-indigo-600 dark:text-indigo-400 hover:underline"
                          >
                            {inv.no}
                          </button>
                          <span className="font-semibold text-sm text-slate-800 dark:text-slate-100 truncate">
                            {inv.customer}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${
                              isOverdue
                                ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                                : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                            }`}
                          >
                            {isOverdue ? 'Overdue' : inv.status}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          Due date: <span className="font-mono">{formatDisplayDate(inv.dueDate)}</span> · Paid{' '}
                          <span className="font-mono">{formatINR(inv.paid)}</span> of{' '}
                          <span className="font-mono">{formatINR(inv.total)}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono tabular-nums font-bold text-sm text-rose-600 dark:text-rose-400">
                          {formatINR(balance)}
                        </span>
                        <button
                          type="button"
                          disabled={saving || !canTransact}
                          onClick={() => handleQuickCollectInvoice(inv)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold"
                        >
                          Collect Full
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 overflow-x-auto">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-bold text-base text-slate-900 dark:text-slate-100">
                Payment Ledger ({filteredPayments.length})
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                {(['All', 'Inbound', 'Outbound'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setFilterDir(tab)}
                    className={`px-3 py-1.5 rounded-md border text-xs font-semibold ${
                      filterDir === tab
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {tab}
                  </button>
                ))}
                <div className="relative">
                  <Search
                    size={14}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                  />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter party / ref..."
                    className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>

            {filteredPayments.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-4">
                No payment records match this filter.
              </p>
            ) : (
              <table className="w-full text-sm mt-3 min-w-[660px]">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Type</th>
                    <th className="py-2 pr-3">Party</th>
                    <th className="py-2 pr-3">Document</th>
                    <th className="py-2 pr-3">Method / Ref</th>
                    <th className="py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPayments.map((p) => (
                    <tr
                      key={p.id}
                      className="border-b border-slate-100 dark:border-slate-800/80 last:border-b-0"
                    >
                      <td className="py-2.5 pr-3 font-mono text-xs text-slate-500 dark:text-slate-400">
                        {formatDisplayDate(p.paidAt)}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-xs font-semibold ${
                            p.direction === 'Inbound'
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                              : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                          }`}
                        >
                          {p.direction === 'Inbound' ? (
                            <ArrowDownLeft size={12} />
                          ) : (
                            <ArrowUpRight size={12} />
                          )}
                          {p.direction}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 font-semibold text-slate-800 dark:text-slate-100">
                        {p.partyName}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-xs text-slate-600 dark:text-slate-300">
                        {p.invoiceNo || p.purchaseNo || p.partyType}
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-slate-600 dark:text-slate-300">
                        <span className="font-semibold">{p.method}</span>
                        {p.reference ? ` · ${p.reference}` : ''}
                      </td>
                      <td
                        className={`py-2.5 text-right font-mono tabular-nums font-bold ${
                          p.direction === 'Inbound'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {p.direction === 'Inbound' ? '+' : '-'}
                        {formatINR(p.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
