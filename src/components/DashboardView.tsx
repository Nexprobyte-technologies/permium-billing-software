import {
  CalendarClock,
  CreditCard,
  IndianRupee,
  Landmark,
  Package,
  Plus,
  ReceiptText,
  ShoppingCart,
  TrendingUp,
  Truck,
  TriangleAlert,
  Wallet,
} from 'lucide-react';
import { formatDisplayDate, formatINR, NON_STOCK_DOC_TYPES, todayIso } from '../lib/billing';
import type { BusinessWorkspace, Invoice, ViewId } from '../types';

interface DashboardViewProps {
  workspace: BusinessWorkspace;
  onNavigate: (view: ViewId) => void;
  onPreviewInvoice: (inv: Invoice) => void;
}

export default function DashboardView({ workspace, onNavigate, onPreviewInvoice }: DashboardViewProps) {
  const { products, customers, invoices, purchases, expenses, recurringInvoices, payments } = workspace;

  const today = todayIso(0);
  const monthStart = todayIso(29);

  const salesInvoices = invoices.filter((inv) => !NON_STOCK_DOC_TYPES.includes(inv.type));
  const todaySales = salesInvoices
    .filter((inv) => inv.date === today)
    .reduce((sum, inv) => sum + inv.total, 0);
  const monthSales = salesInvoices
    .filter((inv) => inv.date >= monthStart)
    .reduce((sum, inv) => sum + inv.total, 0);

  const purchaseTotal = purchases.reduce((sum, p) => sum + p.amount, 0);
  const expenseTotal = expenses.reduce((sum, e) => sum + e.amount, 0);

  let cogs = 0;
  salesInvoices.forEach((inv) => {
    inv.lines.forEach((line) => {
      const prod = products.find((p) => p.id === line.pid);
      if (prod) cogs += prod.buy * line.qty;
    });
  });

  const grossProfit = salesInvoices.reduce((sum, inv) => sum + inv.taxable, 0) - cogs;
  const netProfit = grossProfit - expenseTotal;
  const outstandingReceivables = invoices.reduce((sum, inv) => sum + Math.max(0, inv.total - inv.paid), 0);
  const invValue = products.reduce((sum, p) => sum + p.stock * p.buy, 0);
  const gstLiability = salesInvoices.reduce((sum, inv) => sum + inv.cgst + inv.sgst + inv.igst, 0);
  const lowStock = products.filter((p) => p.stock <= p.reorder);

  const activeSchedules = recurringInvoices.filter((r) => r.status === 'Active');
  const dueSchedules = activeSchedules.filter((r) => r.nextRunDate <= today);
  const overdueInvoices = invoices.filter((inv) => inv.status === 'Overdue');
  const totalCollected = payments
    .filter((p) => p.direction === 'Inbound')
    .reduce((sum, p) => sum + p.amount, 0);

  const weekBars = Array.from({ length: 7 }, (_, i) => {
    const iso = todayIso(6 - i);
    const total = salesInvoices
      .filter((inv) => inv.date === iso)
      .reduce((sum, inv) => sum + inv.total, 0);
    const label = new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short' });
    return { iso, label, total };
  });
  const maxBar = Math.max(...weekBars.map((b) => b.total), 1);

  const bestSelling = [...products].sort((a, b) => b.sold30 - a.sold30).slice(0, 4);
  const leastSelling = [...products].sort((a, b) => a.sold30 - b.sold30).slice(0, 4);
  const topCustomers = [...customers].sort((a, b) => b.lifetime - a.lifetime).slice(0, 4);

  const kpis = [
    {
      label: "Today's Sales",
      value: formatINR(todaySales),
      sub: `${salesInvoices.filter((i) => i.date === today).length} bills today`,
      icon: TrendingUp,
      color: 'text-sky-600 dark:text-sky-400',
      view: 'billing' as ViewId,
    },
    {
      label: 'Monthly Sales',
      value: formatINR(monthSales),
      sub: 'Last 30 days, all channels',
      icon: ReceiptText,
      color: 'text-blue-600 dark:text-blue-400',
      view: 'gst' as ViewId,
    },
    {
      label: 'Gross / Net Profit',
      value: formatINR(grossProfit),
      sub: `Net profit ${formatINR(netProfit)}`,
      icon: IndianRupee,
      color: 'text-emerald-600 dark:text-emerald-400',
      view: 'finance' as ViewId,
    },
    {
      label: 'Outstanding',
      value: formatINR(outstandingReceivables),
      sub: `${overdueInvoices.length} overdue invoice(s)`,
      icon: CreditCard,
      color: 'text-rose-600 dark:text-rose-400',
      view: 'payments' as ViewId,
    },
    {
      label: 'Purchases',
      value: formatINR(purchaseTotal),
      sub: `${purchases.length} orders & invoices`,
      icon: ShoppingCart,
      color: 'text-amber-600 dark:text-amber-400',
      view: 'purchase' as ViewId,
    },
    {
      label: 'Expenses',
      value: formatINR(expenseTotal),
      sub: `${expenses.length} recorded entries`,
      icon: Wallet,
      color: 'text-slate-600 dark:text-slate-400',
      view: 'finance' as ViewId,
    },
    {
      label: 'Inventory Value',
      value: formatINR(invValue),
      sub: `${products.reduce((s, p) => s + p.stock, 0).toLocaleString('en-IN')} units in stock`,
      icon: Package,
      color: 'text-teal-600 dark:text-teal-400',
      view: 'inventory' as ViewId,
    },
    {
      label: 'GST Liability',
      value: formatINR(gstLiability),
      sub: 'Output GST collected',
      icon: Landmark,
      color: 'text-indigo-600 dark:text-indigo-400',
      view: 'gst' as ViewId,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <button
              key={kpi.label}
              type="button"
              onClick={() => onNavigate(kpi.view)}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-left hover:border-blue-500 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {kpi.label}
                </span>
                <Icon size={16} className={kpi.color} />
              </div>
              <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums mt-1.5 text-slate-900 dark:text-slate-100">
                {kpi.value}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{kpi.sub}</div>
            </button>
          );
        })}
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <section className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Sales — last 7 days</h2>
            <span className="text-xs font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
              {formatINR(weekBars.reduce((s, b) => s + b.total, 0))} this week
            </span>
          </div>

          <div className="flex items-end gap-2 sm:gap-4 h-[180px] mt-5 px-1">
            {weekBars.map((bar, idx) => (
              <div key={bar.iso} className="flex-1 flex flex-col items-center gap-2 h-full justify-end min-w-0">
                <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300 truncate max-w-full">
                  {bar.total > 0 ? formatINR(bar.total) : '—'}
                </div>
                <div
                  className={`w-full max-w-[44px] rounded-t-md ${
                    idx === 6 ? 'bg-blue-600' : 'bg-sky-400/80 dark:bg-sky-500/70'
                  }`}
                  style={{ height: `${Math.max(4, Math.round((bar.total / maxBar) * 120))}px` }}
                />
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{bar.label}</div>
              </div>
            ))}
          </div>

          <div className="grid sm:grid-cols-2 gap-4 mt-5 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 mb-2">
                Best selling (30 days)
              </h3>
              {bestSelling.length === 0 ? (
                <p className="text-xs text-slate-500">No products added yet.</p>
              ) : (
                bestSelling.map((p) => (
                  <div key={p.id} className="flex justify-between gap-2 py-1 text-xs">
                    <span className="truncate">{p.name}</span>
                    <span className="font-mono tabular-nums font-semibold shrink-0">{p.sold30} sold</span>
                  </div>
                ))
              )}
            </div>
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-400 mb-2">
                Least selling (30 days)
              </h3>
              {leastSelling.length === 0 ? (
                <p className="text-xs text-slate-500">No products added yet.</p>
              ) : (
                leastSelling.map((p) => (
                  <div key={p.id} className="flex justify-between gap-2 py-1 text-xs">
                    <span className="truncate">{p.name}</span>
                    <span className="font-mono tabular-nums font-semibold shrink-0">{p.sold30} sold</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <CalendarClock size={16} className="text-blue-600 dark:text-blue-400" />
                <span>Automated Billing & Collections</span>
              </h2>
              <div className="mt-3 space-y-2 text-xs">
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500">Active recurring schedules</span>
                  <span className="font-mono tabular-nums font-semibold">{activeSchedules.length}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500">Due for execution today</span>
                  <span
                    className={`font-mono tabular-nums font-semibold ${
                      dueSchedules.length > 0 ? 'text-amber-600 dark:text-amber-400' : ''
                    }`}
                  >
                    {dueSchedules.length}
                  </span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500">Overdue invoices</span>
                  <span
                    className={`font-mono tabular-nums font-semibold ${
                      overdueInvoices.length > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600'
                    }`}
                  >
                    {overdueInvoices.length}
                  </span>
                </div>
                <div className="flex justify-between py-1.5">
                  <span className="text-slate-500">Payments recorded (inbound)</span>
                  <span className="font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                    {formatINR(totalCollected)}
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 mt-3">
                <button
                  type="button"
                  onClick={() => onNavigate('automated')}
                  className="px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                >
                  Schedules
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('payments')}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Payments
                </button>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                Top customers
              </h3>
              {topCustomers.length === 0 ? (
                <p className="text-xs text-slate-500">No customers added yet.</p>
              ) : (
                topCustomers.map((c) => (
                  <div key={c.id} className="flex justify-between gap-2 py-1 text-xs">
                    <span className="truncate">{c.name}</span>
                    <span className="font-mono tabular-nums font-semibold shrink-0">{formatINR(c.lifetime)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <section className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 overflow-x-auto scrollthin">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Recent invoices</h2>
            <button
              type="button"
              onClick={() => onNavigate('billing')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Plus size={13} />
              <span>New bill</span>
            </button>
          </div>

          <table className="w-full text-xs border-collapse min-w-[540px]">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase tracking-wider text-[11px]">
                <th className="text-left py-2 pr-3 font-semibold">Invoice</th>
                <th className="text-left py-2 pr-3 font-semibold">Customer</th>
                <th className="text-left py-2 pr-3 font-semibold">Date</th>
                <th className="text-right py-2 pr-3 font-semibold">Total</th>
                <th className="text-right py-2 pr-3 font-semibold">Due</th>
                <th className="text-right py-2 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody>
              {invoices.slice(0, 6).map((inv) => {
                const due = Math.max(0, inv.total - inv.paid);
                return (
                  <tr
                    key={inv.id}
                    onClick={() => onPreviewInvoice(inv)}
                    className="border-b border-slate-100 dark:border-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer"
                  >
                    <td className="py-2.5 pr-3">
                      <div className="font-mono font-semibold">{inv.no}</div>
                      <div className="text-[11px] text-slate-500">{inv.type}</div>
                    </td>
                    <td className="py-2.5 pr-3">{inv.customer}</td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">{formatDisplayDate(inv.date)}</td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums font-semibold">
                      {formatINR(inv.total)}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                      {due > 0 ? formatINR(due) : '—'}
                    </td>
                    <td className="py-2.5 text-right font-semibold">
                      <span
                        className={
                          inv.status === 'Paid'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : inv.status === 'Overdue'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }
                      >
                        {inv.status}
                      </span>
                    </td>
                  </tr>
                );
              })}
              {invoices.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-500">
                    No invoices yet. Create your first bill in Smart Billing / POS.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <TriangleAlert size={16} className="text-amber-600" />
              <span>Low-stock alerts</span>
            </h2>
            {lowStock.length === 0 ? (
              <p className="text-xs text-slate-500 mt-3">All inventory items are above reorder level.</p>
            ) : (
              <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
                {lowStock.slice(0, 6).map((p) => (
                  <div key={p.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{p.name}</div>
                      <div className="text-[11px] text-slate-500">
                        Reorder at {p.reorder} · sells {p.sold30}/mo
                      </div>
                    </div>
                    <span className="font-mono tabular-nums font-semibold text-rose-600 dark:text-rose-400 shrink-0">
                      {p.stock} left
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => onNavigate('purchase')}
            className="mt-4 w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Truck size={15} />
            <span>Create purchase order</span>
          </button>
        </section>
      </div>
    </div>
  );
}
