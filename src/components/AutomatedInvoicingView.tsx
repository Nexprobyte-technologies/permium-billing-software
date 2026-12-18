import { useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Zap,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  INVOICE_TYPES,
  computeInvoiceTotals,
  formatDisplayDate,
  formatINR,
  isNonGstType,
  todayIso,
} from '../lib/billing';
import type {
  BillLine,
  BusinessWorkspace,
  Invoice,
  RecurringFrequency,
  RecurringInvoice,
  RoleName,
} from '../types';

interface AutomatedInvoicingViewProps {
  workspace: BusinessWorkspace;
  activeRole: RoleName;
  onUpdateWorkspace: (biz: BusinessWorkspace) => void;
  onPreviewInvoice: (inv: Invoice) => void;
  notify: (msg: string) => void;
}

const FREQUENCIES: RecurringFrequency[] = [
  'Daily',
  'Weekly',
  'Monthly',
  'Quarterly',
  'Yearly',
];

const RECURRING_DOC_TYPES = INVOICE_TYPES.filter(
  (t) =>
    t === 'GST Tax Invoice' ||
    t === 'Non-GST Invoice' ||
    t === 'Proforma Invoice' ||
    t === 'Cash Memo' ||
    t === 'Cash Memo Non-GST',
);

export function AutomatedInvoicingView({
  workspace,
  activeRole,
  onUpdateWorkspace,
  onPreviewInvoice,
  notify,
}: AutomatedInvoicingViewProps) {
  const { profile, products, customers, recurringInvoices, recurringLogs, invoices } = workspace;
  const canCreateBills = profile.rolePermissions[activeRole]?.createBills ?? false;

  const [title, setTitle] = useState('');
  const [customerId, setCustomerId] = useState<number>(customers[0]?.id ?? 0);
  const [invoiceType, setInvoiceType] = useState<string>(
    profile.taxMode === 'NON-GST' ? 'Non-GST Invoice' : 'GST Tax Invoice',
  );
  const [frequency, setFrequency] = useState<RecurringFrequency>('Monthly');
  const [startDate, setStartDate] = useState(todayIso(0));
  const [nextRunDate, setNextRunDate] = useState(todayIso(0));
  const [dueDays, setDueDays] = useState('7');
  const [inter, setInter] = useState(false);
  const [inclusive, setInclusive] = useState(false);
  const [autoIssue, setAutoIssue] = useState(true);
  const [lines, setLines] = useState<BillLine[]>(() =>
    products[0]
      ? [{ pid: products[0].id, qty: 1, rate: products[0].sell, disc: 0, gst: products[0].gst }]
      : [],
  );
  const [selectedPid, setSelectedPid] = useState<number>(products[0]?.id ?? 0);
  const [saving, setSaving] = useState(false);
  const [processingAll, setProcessingAll] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  const today = todayIso(0);

  const stats = useMemo(() => {
    const activeCount = recurringInvoices.filter((s) => s.status === 'Active').length;
    const dueCount = recurringInvoices.filter(
      (s) => s.status === 'Active' && s.nextRunDate <= today,
    ).length;
    const totalRuns = recurringLogs.length;
    const autoVolume = recurringLogs.reduce((sum, l) => sum + l.amount, 0);
    return { activeCount, dueCount, totalRuns, autoVolume };
  }, [recurringInvoices, recurringLogs, today]);

  const draftTotals = useMemo(
    () =>
      computeInvoiceTotals(lines, products, {
        inter,
        inclusive,
        invDiscPct: 0,
        invDiscAmt: 0,
        isNonGst: isNonGstType(invoiceType),
      }),
    [lines, products, inter, inclusive, invoiceType],
  );

  const addLineProduct = (pid: number) => {
    const product = products.find((p) => p.id === pid);
    if (!product) return;
    setLines((prev) => {
      const existing = prev.find((l) => l.pid === product.id);
      if (existing) {
        return prev.map((l) => (l.pid === product.id ? { ...l, qty: l.qty + 1 } : l));
      }
      return [
        ...prev,
        {
          pid: product.id,
          qty: 1,
          rate: product.sell,
          disc: 0,
          gst: product.gst,
        },
      ];
    });
  };

  const handleCreateSchedule = async () => {
    if (!canCreateBills) {
      notify('Current role cannot create automated schedules');
      return;
    }
    if (!title.trim()) {
      notify('Schedule title is required');
      return;
    }
    if (lines.length === 0) {
      notify('Add at least one item to the recurring template');
      return;
    }
    setSaving(true);
    try {
      const res = await api.createRecurring(profile.id, {
        title: title.trim(),
        customerId: customerId || undefined,
        invoiceType,
        lines,
        inter,
        inclusive,
        frequency,
        startDate,
        nextRunDate,
        dueDays: Math.max(0, Number(dueDays) || 0),
        autoIssue,
      });
      onUpdateWorkspace(res.business);
      notify(`Schedule "${res.schedule.title}" created`);
      setTitle('');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not create schedule');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (sched: RecurringInvoice) => {
    if (!canCreateBills) {
      notify('Current role cannot modify schedules');
      return;
    }
    const nextStatus = sched.status === 'Active' ? 'Paused' : 'Active';
    setBusyId(sched.id);
    try {
      const res = await api.updateRecurring(profile.id, sched.id, { status: nextStatus });
      onUpdateWorkspace(res.business);
      notify(`${sched.title} ${nextStatus.toLowerCase()}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not update schedule');
    } finally {
      setBusyId(null);
    }
  };

  const handleRunNow = async (sched: RecurringInvoice) => {
    if (!canCreateBills) {
      notify('Current role cannot execute automated billing');
      return;
    }
    setBusyId(sched.id);
    try {
      const res = await api.runRecurringNow(profile.id, sched.id);
      onUpdateWorkspace(res.business);
      notify(`Generated ${res.invoice.no} from "${sched.title}"`);
      onPreviewInvoice(res.invoice);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to run schedule');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (sched: RecurringInvoice) => {
    if (!canCreateBills) {
      notify('Current role cannot delete schedules');
      return;
    }
    setBusyId(sched.id);
    try {
      const res = await api.deleteRecurring(profile.id, sched.id);
      onUpdateWorkspace(res.business);
      notify(`Schedule "${sched.title}" removed`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not delete schedule');
    } finally {
      setBusyId(null);
    }
  };

  const handleProcessDue = async () => {
    if (!canCreateBills) {
      notify('Current role cannot process automated schedules');
      return;
    }
    setProcessingAll(true);
    try {
      const res = await api.processDueRecurring(profile.id);
      onUpdateWorkspace(res.business);
      notify(
        res.executed > 0
          ? `Executed ${res.executed} due recurring schedule(s)`
          : 'No active schedules are due today',
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not process due schedules');
    } finally {
      setProcessingAll(false);
    }
  };

  return (
    <div className="space-y-5">
      {!canCreateBills && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl p-3.5 text-sm text-amber-800 dark:text-amber-300 flex items-center gap-2">
          <ShieldAlert size={16} className="shrink-0" />
          <span>
            Role <b>{activeRole}</b> can view recurring schedules but cannot create or run invoices.
          </span>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Active Schedules
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {stats.activeCount}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Due Today / Overdue
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-1">
            {stats.dueCount}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Total Runs Executed
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {stats.totalRuns}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Auto-Billed Volume
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">
            {formatINR(stats.autoVolume)}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
        <div className="flex items-center gap-2.5">
          <CalendarClock size={18} className="text-indigo-600 dark:text-indigo-400 shrink-0" />
          <span className="text-sm text-slate-700 dark:text-slate-300">
            Automated invoicing creates real numbered invoices, deducts inventory, and updates customer credit dues.
          </span>
        </div>
        <button
          type="button"
          disabled={processingAll || !canCreateBills}
          onClick={handleProcessDue}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold transition"
        >
          <RefreshCw size={15} className={processingAll ? 'animate-spin' : ''} />
          {processingAll ? 'Processing...' : 'Process All Due Now'}
        </button>
      </div>

      <div className="grid xl:grid-cols-3 gap-5 items-start">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <h2 className="font-bold text-base text-slate-900 dark:text-slate-100">
            Create Recurring Schedule
          </h2>

          <div className="space-y-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                Schedule title *
              </label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Monthly Retainer Billing"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                  Customer
                </label>
                <select
                  value={customerId}
                  onChange={(e) => setCustomerId(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value={0}>Walk-in Customer</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                  Invoice type
                </label>
                <select
                  value={invoiceType}
                  onChange={(e) => setInvoiceType(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                >
                  {RECURRING_DOC_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                  Frequency
                </label>
                <select
                  value={frequency}
                  onChange={(e) => setFrequency(e.target.value as RecurringFrequency)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                >
                  {FREQUENCIES.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                  Due days
                </label>
                <input
                  type="number"
                  min={0}
                  value={dueDays}
                  onChange={(e) => setDueDays(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                  Start date
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                  Next run date
                </label>
                <input
                  type="date"
                  value={nextRunDate}
                  onChange={(e) => setNextRunDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-3 text-xs font-medium text-slate-700 dark:text-slate-300 pt-1">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={inter}
                  onChange={(e) => setInter(e.target.checked)}
                />
                Inter-state (IGST)
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={inclusive}
                  onChange={(e) => setInclusive(e.target.checked)}
                />
                Tax inclusive
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoIssue}
                  onChange={(e) => setAutoIssue(e.target.checked)}
                />
                Auto-issue on run
              </label>
            </div>

            <div className="border-t border-slate-100 dark:border-slate-800 pt-3">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                Template line items
              </label>
              <div className="flex gap-2">
                <select
                  value={selectedPid}
                  onChange={(e) => setSelectedPid(Number(e.target.value))}
                  className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                >
                  {products.length === 0 && <option value={0}>No products in inventory</option>}
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({formatINR(p.sell)})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!products.length}
                  onClick={() => addLineProduct(selectedPid || products[0]?.id || 0)}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200"
                >
                  <Plus size={15} />
                </button>
              </div>

              {lines.length > 0 && (
                <div className="mt-2.5 space-y-2">
                  {lines.map((line, idx) => {
                    const p = products.find((item) => item.id === line.pid);
                    return (
                      <div
                        key={`${line.pid}-${idx}`}
                        className="flex items-center justify-between gap-2 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                            {p?.name || 'Item'}
                          </div>
                          <div className="text-slate-500 dark:text-slate-400 font-mono">
                            {formatINR(line.rate)}
                          </div>
                        </div>
                        <input
                          type="number"
                          min={1}
                          aria-label="Quantity"
                          value={line.qty}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? { ...row, qty: Math.max(1, Number(e.target.value) || 1) }
                                  : row,
                              ),
                            )
                          }
                          className="w-14 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-xs"
                        />
                        <button
                          type="button"
                          aria-label="Remove item"
                          onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1 text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex items-center justify-between text-sm font-semibold mt-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Per-cycle estimate</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {formatINR(draftTotals.total)}
                </span>
              </div>
            </div>

            <button
              type="button"
              disabled={saving || !canCreateBills}
              onClick={handleCreateSchedule}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold transition"
            >
              <CheckCircle2 size={16} />
              {saving ? 'Saving schedule...' : 'Create Recurring Schedule'}
            </button>
          </div>
        </section>

        <div className="xl:col-span-2 space-y-5">
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <h2 className="font-bold text-base text-slate-900 dark:text-slate-100">
              Configured Schedules ({recurringInvoices.length})
            </h2>

            {recurringInvoices.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-3">
                No automated billing schedules configured yet. Add your first recurring schedule on the left.
              </p>
            ) : (
              <div className="mt-4 space-y-3">
                {recurringInvoices.map((sched) => {
                  const est = computeInvoiceTotals(sched.lines, products, {
                    inter: sched.inter,
                    inclusive: sched.inclusive,
                    invDiscPct: 0,
                    invDiscAmt: 0,
                    isNonGst: isNonGstType(sched.invoiceType),
                  });
                  const isDue = sched.status === 'Active' && sched.nextRunDate <= today;
                  return (
                    <div
                      key={sched.id}
                      className="border border-slate-200 dark:border-slate-800 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-slate-900 dark:text-slate-100">
                            {sched.title}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${
                              sched.status === 'Active'
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            {sched.status}
                          </span>
                          {isDue && (
                            <span className="px-2 py-0.5 rounded border text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800">
                              Due
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                          {sched.customerName} · {sched.invoiceType} · {sched.frequency} · Next run{' '}
                          <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                            {formatDisplayDate(sched.nextRunDate)}
                          </span>{' '}
                          · {sched.runsCompleted} run(s)
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <div className="font-mono tabular-nums font-bold text-sm text-slate-900 dark:text-slate-100 mr-2">
                          {formatINR(est.total)}
                        </div>
                        <button
                          type="button"
                          disabled={busyId === sched.id || !canCreateBills}
                          onClick={() => handleRunNow(sched)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold"
                        >
                          <Zap size={13} /> Run Now
                        </button>
                        <button
                          type="button"
                          disabled={busyId === sched.id || !canCreateBills}
                          onClick={() => handleToggleStatus(sched)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          {sched.status === 'Active' ? (
                            <>
                              <Pause size={13} /> Pause
                            </>
                          ) : (
                            <>
                              <Play size={13} /> Resume
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === sched.id || !canCreateBills}
                          aria-label={`Delete ${sched.title}`}
                          onClick={() => handleDelete(sched)}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 overflow-x-auto">
            <h2 className="font-bold text-base text-slate-900 dark:text-slate-100">
              Execution Run History ({recurringLogs.length})
            </h2>
            {recurringLogs.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-3">
                No automated invoices generated yet. Trigger a schedule manually or click Process All Due Now.
              </p>
            ) : (
              <table className="w-full text-sm mt-3 min-w-[600px]">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-3">Schedule</th>
                    <th className="py-2 pr-3">Invoice</th>
                    <th className="py-2 pr-3">Customer</th>
                    <th className="py-2 pr-3">Run Date</th>
                    <th className="py-2 pr-3">Trigger</th>
                    <th className="py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {recurringLogs.map((log) => {
                    const inv = invoices.find((item) => item.id === log.invoiceId);
                    return (
                      <tr
                        key={log.id}
                        className="border-b border-slate-100 dark:border-slate-800/80 last:border-b-0"
                      >
                        <td className="py-2.5 pr-3 font-semibold text-slate-800 dark:text-slate-100">
                          {log.scheduleTitle}
                        </td>
                        <td className="py-2.5 pr-3">
                          {inv ? (
                            <button
                              type="button"
                              onClick={() => onPreviewInvoice(inv)}
                              className="font-mono font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                            >
                              {log.invoiceNo}
                            </button>
                          ) : (
                            <span className="font-mono">{log.invoiceNo}</span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300">
                          {log.customerName}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-xs text-slate-500 dark:text-slate-400">
                          {formatDisplayDate(log.runDate)}
                        </td>
                        <td className="py-2.5 pr-3">
                          <span className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300">
                            {log.trigger}
                          </span>
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                          {formatINR(log.amount)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
