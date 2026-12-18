import { useMemo, useState } from 'react';
import { Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import {
  EXPENSE_CATEGORIES,
  NON_STOCK_DOC_TYPES,
  formatDisplayDate,
  formatINR,
  todayIso,
} from '../lib/billing';
import type { BusinessWorkspace, RoleName } from '../types';

interface FinanceViewProps {
  workspace: BusinessWorkspace;
  activeRole: RoleName;
  onUpdateWorkspace: (biz: BusinessWorkspace) => void;
  notify: (msg: string) => void;
}

export function FinanceView({
  workspace,
  activeRole,
  onUpdateWorkspace,
  notify,
}: FinanceViewProps) {
  const { profile, invoices, products, purchases, expenses, customers, suppliers } = workspace;
  const canViewReports = profile.rolePermissions[activeRole]?.viewReports ?? false;

  const [label, setLabel] = useState('');
  const [cat, setCat] = useState<string>('Operations');
  const [amount, setAmount] = useState('');
  const [saving, setSaving] = useState(false);

  const summary = useMemo(() => {
    const today = todayIso(0);
    const salesInvoices = invoices.filter((inv) => !NON_STOCK_DOC_TYPES.includes(inv.type));
    const cashCollected = salesInvoices.reduce((s, inv) => s + inv.paid, 0);
    const receivables = invoices.reduce((s, inv) => s + Math.max(0, inv.total - inv.paid), 0);
    const payables = purchases.reduce((s, p) => s + Math.max(0, p.amount - p.paid), 0);

    const taxableSales = salesInvoices.reduce((s, inv) => s + inv.taxable, 0);
    let cogs = 0;
    salesInvoices.forEach((inv) =>
      inv.lines.forEach((line) => {
        const prod = products.find((p) => p.id === line.pid);
        if (prod) cogs += prod.buy * line.qty;
      }),
    );
    const grossProfit = taxableSales - cogs;
    const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0);
    const netProfit = grossProfit - totalExpenses;
    const gstLiability = salesInvoices.reduce(
      (s, inv) => s + inv.cgst + inv.sgst + inv.igst,
      0,
    );
    const inventoryValue = products.reduce((s, p) => s + p.stock * p.buy, 0);
    const todaySales = salesInvoices
      .filter((inv) => inv.date === today)
      .reduce((s, inv) => s + inv.total, 0);
    const todayBills = salesInvoices.filter((inv) => inv.date === today).length;

    const topReceivable = [...customers].sort((a, b) => b.due - a.due)[0];
    const topPayable = [...suppliers].sort((a, b) => b.due - a.due)[0];

    return {
      cashCollected,
      receivables,
      payables,
      taxableSales,
      cogs,
      grossProfit,
      totalExpenses,
      netProfit,
      gstLiability,
      inventoryValue,
      todaySales,
      todayBills,
      topReceivable,
      topPayable,
    };
  }, [invoices, purchases, products, expenses, customers, suppliers]);

  if (!canViewReports) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center">
        <ShieldAlert size={28} className="mx-auto text-amber-500" />
        <div className="font-bold text-slate-900 dark:text-slate-100 mt-3">
          Access restricted by role matrix
        </div>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Role <b>{activeRole}</b> does not have permission to view profit & financial reports. Update permissions in Settings & Roles.
        </p>
      </div>
    );
  }

  const handleAddExpense = async () => {
    if (!label.trim() || !(Number(amount) > 0)) {
      notify('Enter expense label and amount');
      return;
    }
    setSaving(true);
    try {
      const res = await api.addExpense(profile.id, {
        label: label.trim(),
        cat,
        amount: Number(amount),
      });
      onUpdateWorkspace(res.business);
      notify(`Expense recorded: ${label.trim()} ${formatINR(Number(amount))}`);
      setLabel('');
      setAmount('');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to record expense');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteExpense = async (eid: number) => {
    try {
      const res = await api.deleteExpense(profile.id, eid);
      onUpdateWorkspace(res.business);
      notify('Expense removed');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not delete expense');
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Cash collected
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">
            {formatINR(summary.cashCollected)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Receivables
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-sky-600 dark:text-sky-400 mt-1">
            {formatINR(summary.receivables)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Payables
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-1">
            {formatINR(summary.payables)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Net profit
          </div>
          <div
            className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
              summary.netProfit >= 0
                ? 'text-indigo-600 dark:text-indigo-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formatINR(summary.netProfit)}
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-5 items-start">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h2 className="font-bold text-base text-slate-900 dark:text-slate-100">
            Profit & Loss summary
          </h2>
          <div className="mt-3 space-y-2 text-sm">
            {[
              ['Sales (taxable)', formatINR(summary.taxableSales)],
              ['Cost of goods sold', `− ${formatINR(summary.cogs)}`],
              ['Gross profit', formatINR(summary.grossProfit)],
              ['Operating expenses', `− ${formatINR(summary.totalExpenses)}`],
              ['Net profit', formatINR(summary.netProfit)],
              ['GST collected (liability)', formatINR(summary.gstLiability)],
              ['Inventory value', formatINR(summary.inventoryValue)],
            ].map(([name, value], idx) => (
              <div
                key={name}
                className={`flex justify-between py-2 ${
                  idx === 4
                    ? 'border-t-2 border-slate-300 dark:border-slate-700 font-bold text-base text-slate-900 dark:text-slate-100'
                    : 'border-b border-slate-100 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                <span>{name}</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                  {value}
                </span>
              </div>
            ))}
          </div>

          <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100 mt-5 mb-1.5">
            Daily closing
          </h3>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Today:{' '}
            <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
              {formatINR(summary.todaySales)}
            </span>{' '}
            billed across {summary.todayBills} bill(s). Cash, UPI, card, and bank transfers are tracked in Payments.
          </p>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h2 className="font-bold text-base text-slate-900 dark:text-slate-100">
            Expenses
          </h2>

          <div className="grid grid-cols-2 gap-3 mt-3">
            <div className="col-span-2 sm:col-span-1">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                Expense
              </label>
              <input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g. Courier charges"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                Category
              </label>
              <select
                value={cat}
                onChange={(e) => setCat(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                Amount ₹
              </label>
              <input
                type="number"
                min={1}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono"
              />
            </div>
            <div className="flex items-end">
              <button
                type="button"
                disabled={saving}
                onClick={handleAddExpense}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold"
              >
                <Plus size={15} /> {saving ? 'Adding...' : 'Add expense'}
              </button>
            </div>
          </div>

          <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
            {expenses.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-2">
                No operating expenses logged yet.
              </p>
            ) : (
              expenses.map((exp) => (
                <div
                  key={exp.id}
                  className="flex items-center justify-between gap-2 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                      {exp.label}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {exp.cat} · {formatDisplayDate(exp.date)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono tabular-nums font-bold text-sm text-slate-900 dark:text-slate-100">
                      {formatINR(exp.amount)}
                    </span>
                    <button
                      type="button"
                      aria-label={`Delete ${exp.label}`}
                      onClick={() => handleDeleteExpense(exp.id)}
                      className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 mt-4 text-xs">
            <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg p-3">
              <div className="font-semibold text-slate-800 dark:text-slate-100">Top receivable</div>
              <div className="text-slate-500 dark:text-slate-400 mt-1 font-mono">
                {summary.topReceivable
                  ? `${summary.topReceivable.name} · ${formatINR(summary.topReceivable.due)}`
                  : 'None · ₹0'}
              </div>
            </div>
            <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg p-3">
              <div className="font-semibold text-slate-800 dark:text-slate-100">Top payable</div>
              <div className="text-slate-500 dark:text-slate-400 mt-1 font-mono">
                {summary.topPayable
                  ? `${summary.topPayable.name} · ${formatINR(summary.topPayable.due)}`
                  : 'None · ₹0'}
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
