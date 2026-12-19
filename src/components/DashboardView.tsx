import { useState } from 'react';
import {
  CalendarClock,
  CreditCard,
  IndianRupee,
  Landmark,
  Package,
  Plus,
  ReceiptText,
  ShoppingCart,
  Sparkles,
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

  const totalSales = salesInvoices.reduce((sum, inv) => sum + inv.total, 0);
  const marginPct = totalSales > 0 ? (grossProfit / totalSales) * 100 : 0;
  const healthScore = Math.max(
    5,
    Math.min(
      98,
      Math.round(
        52 +
          marginPct * 0.7 -
          lowStock.length * 2.2 -
          (outstandingReceivables > 80000 ? 8 : 0) +
          (todaySales > 20000 ? 7 : 0),
      ),
    ),
  );
  const gapFactor = outstandingReceivables > 80000 ? 0.1 : 0.6;
  const clampPct = (n: number) => Math.max(8, Math.min(100, Math.round(n)));
  const healthFactors = [
    {
      label: 'Profit margin',
      value: clampPct(marginPct * 3),
      hint: totalSales > 0 ? `${marginPct.toFixed(1)}% margin` : 'No sales yet',
    },
    {
      label: 'Stock health',
      value: lowStock.length === 0 ? 100 : clampPct(100 - lowStock.length * 18),
      hint: lowStock.length === 0 ? 'All items stocked' : `${lowStock.length} low-stock item(s)`,
    },
    {
      label: 'Collections',
      value: clampPct(100 - (outstandingReceivables / Math.max(totalSales, 1)) * gapFactor * 100),
      hint: `${formatINR(outstandingReceivables)} outstanding`,
    },
    {
      label: 'Sales momentum',
      value: todaySales > 20000 ? 95 : todaySales > 0 ? 70 : monthSales > 0 ? 45 : 15,
      hint: todaySales > 0 ? `${formatINR(todaySales)} today` : 'No bills today',
    },
  ];
  const healthStatus =
    healthScore >= 75
      ? {
          label: 'Healthy',
          text: 'Margins healthy, daily sales strong.',
          dot: 'bg-emerald-500',
          textCls: 'text-emerald-600 dark:text-emerald-400',
          bar: 'from-emerald-400 to-cyan-400',
        }
      : healthScore >= 55
        ? {
            label: 'Stable',
            text: 'Stable — watch receivables and low stock.',
            dot: 'bg-amber-500',
            textCls: 'text-amber-600 dark:text-amber-400',
            bar: 'from-amber-400 to-orange-400',
          }
        : {
            label: 'Needs attention',
            text: 'Needs attention — review pricing, stock and collections.',
            dot: 'bg-rose-500',
            textCls: 'text-rose-600 dark:text-rose-400',
            bar: 'from-rose-400 to-pink-500',
          };
  const healthReasons = [
    marginPct >= 15
      ? `Gross margin is ${marginPct.toFixed(1)}%, which is a healthy level.`
      : marginPct > 0
        ? `Gross margin is only ${marginPct.toFixed(1)}% — consider revisiting pricing or purchase cost.`
        : 'No sales recorded yet, so margin cannot be assessed.',
    lowStock.length === 0
      ? 'All products are above their reorder level.'
      : `${lowStock.length} product(s) are at or below reorder level — restock soon to avoid lost sales.`,
    outstandingReceivables > 0
      ? `${formatINR(outstandingReceivables)} is still outstanding across ${overdueInvoices.length} overdue invoice(s).`
      : 'No outstanding receivables — collections are up to date.',
    todaySales > 0
      ? `Today's sales stand at ${formatINR(todaySales)} so far.`
      : monthSales > 0
        ? 'No bills raised today yet — momentum is slowing.'
        : 'No sales recorded this month yet.',
  ];
  const gaugeRadius = 52;
  const gaugeCirc = 2 * Math.PI * gaugeRadius;
  const [healthOpen, setHealthOpen] = useState(false);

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

  const compactINR = (amount: number) => {
    if (amount >= 10000000) return `₹${(amount / 10000000).toFixed(1)}Cr`;
    if (amount >= 100000) return `₹${(amount / 100000).toFixed(1)}L`;
    if (amount >= 1000) return `₹${(amount / 1000).toFixed(1)}k`;
    return `₹${Math.round(amount)}`;
  };

  return (
    <div className="space-y-3 sm:space-y-4">
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <button
              key={kpi.label}
              type="button"
              onClick={() => onNavigate(kpi.view)}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 sm:p-4 text-left hover:border-blue-500 transition-colors min-w-0"
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[9.5px] sm:text-[11px] font-semibold uppercase tracking-wide sm:tracking-wider text-slate-500 dark:text-slate-400 leading-tight">
                  {kpi.label}
                </span>
                <Icon size={15} className={`${kpi.color} shrink-0`} />
              </div>
              <div className="text-[15px] leading-tight sm:text-2xl font-bold font-mono tabular-nums mt-1.5 text-slate-900 dark:text-slate-100 [overflow-wrap:anywhere]">
                {kpi.value}
              </div>
              <div className="text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 mt-1 leading-snug">
                {kpi.sub}
              </div>
            </button>
          );
        })}
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <section className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Sales — last 7 days</h2>
            <span className="text-[11px] sm:text-xs font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400 text-right shrink-0">
              {formatINR(weekBars.reduce((s, b) => s + b.total, 0))} this week
            </span>
          </div>

          <div className="flex items-stretch gap-1.5 sm:gap-4 h-[160px] sm:h-[190px] mt-4 sm:mt-5 px-0.5 sm:px-1">
            {weekBars.map((bar, idx) => (
              <div key={bar.iso} className="flex-1 flex flex-col items-center gap-1.5 sm:gap-2 min-w-0">
                <div className="text-[9px] sm:text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300 max-w-full truncate">
                  {bar.total > 0 ? compactINR(bar.total) : '—'}
                </div>
                <div className="flex-1 w-full flex items-end justify-center min-h-0">
                  <div
                    className={`w-full max-w-[40px] rounded-t-md ${
                      idx === 6 ? 'bg-blue-600' : 'bg-sky-400/80 dark:bg-sky-500/70'
                    }`}
                    style={{
                      height: `${Math.max(4, Math.round((bar.total / maxBar) * 100))}%`,
                    }}
                  />
                </div>
                <div className="text-[10px] sm:text-[11px] font-medium text-slate-500 dark:text-slate-400">{bar.label}</div>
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

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-4">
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
        <section className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Recent invoices</h2>
            <button
              type="button"
              onClick={() => onNavigate('billing')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] sm:text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Plus size={13} />
              <span>New bill</span>
            </button>
          </div>

          <div className="sm:hidden space-y-2">
            {invoices.slice(0, 6).map((inv) => {
              const due = Math.max(0, inv.total - inv.paid);
              return (
                <button
                  key={inv.id}
                  type="button"
                  onClick={() => onPreviewInvoice(inv)}
                  className="w-full text-left rounded-xl border border-slate-200 dark:border-slate-800 p-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-mono font-semibold">{inv.no}</div>
                      <div className="text-[11px] text-slate-500 truncate">{inv.customer}</div>
                    </div>
                    <span
                      className={`text-[10px] font-bold uppercase tracking-wide shrink-0 ${
                        inv.status === 'Paid'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : inv.status === 'Overdue'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {inv.status}
                    </span>
                  </div>
                  <div className="flex items-end justify-between gap-2 mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <span className="text-[10px] text-slate-500">{formatDisplayDate(inv.date)}</span>
                    <div className="text-right">
                      <div className="text-xs font-mono font-semibold tabular-nums">
                        {formatINR(inv.total)}
                      </div>
                      {due > 0 && (
                        <div className="text-[10px] font-mono tabular-nums text-amber-600 dark:text-amber-400">
                          Due {formatINR(due)}
                        </div>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
            {invoices.length === 0 && (
              <div className="py-4 text-center text-xs text-slate-500">
                No invoices yet. Create your first bill in Smart Billing / POS.
              </div>
            )}
          </div>

          <div className="hidden sm:block overflow-x-auto scrollthin">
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
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col justify-between">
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

      <section className="glass rise p-3.5 sm:p-4 w-full max-w-xl">
        <div className="flex flex-col sm:flex-row items-center gap-3 sm:gap-4">
          <div className="relative w-[84px] h-[84px] sm:w-[92px] sm:h-[92px] shrink-0">
            <svg viewBox="0 0 140 140" className="w-full h-full -rotate-90">
              <defs>
                <linearGradient id="healthGaugeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#06B6D4" />
                  <stop offset="50%" stopColor="#7C3AED" />
                  <stop offset="100%" stopColor="#EC4899" />
                </linearGradient>
                <filter id="healthGaugeGlow" x="-40%" y="-40%" width="180%" height="180%">
                  <feGaussianBlur stdDeviation="2.2" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>
              <circle
                cx="70"
                cy="70"
                r={gaugeRadius}
                fill="none"
                stroke="var(--line)"
                strokeWidth="12"
              />
              <circle
                cx="70"
                cy="70"
                r={gaugeRadius}
                fill="none"
                stroke="url(#healthGaugeGrad)"
                strokeWidth="12"
                strokeLinecap="round"
                strokeDasharray={gaugeCirc}
                strokeDashoffset={gaugeCirc * (1 - healthScore / 100)}
                filter="url(#healthGaugeGlow)"
                style={{ transition: 'stroke-dashoffset 900ms cubic-bezier(0.22,1,0.36,1)' }}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-[22px] sm:text-[26px] leading-none font-bold tracking-tight tabular-nums grad-text">
                {healthScore}
              </span>
              <span className="text-[8px] sm:text-[9px] uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400 mt-1">
                / 100
              </span>
            </div>
          </div>

          <div className="w-full min-w-0 flex-1">
            <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <Sparkles size={14} className="text-violet-600 dark:text-violet-400 shrink-0" />
                <h2 className="text-sm font-bold tracking-tight truncate text-slate-900 dark:text-slate-100">
                  AI Business Health Score
                </h2>
              </div>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] sm:text-[10px] font-semibold border border-slate-200 dark:border-slate-700 bg-slate-50 shrink-0 ${healthStatus.textCls}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${healthStatus.dot}`} />
                {healthStatus.label}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
              {healthStatus.text}
            </p>

            <div className="grid grid-cols-2 gap-x-3 gap-y-2 mt-2.5">
              {healthFactors.map((f) => (
                <div key={f.label} title={f.hint}>
                  <div className="flex items-center justify-between gap-1.5 text-[10px]">
                    <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">{f.label}</span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                      {f.value}%
                    </span>
                  </div>
                  <div className="h-1 mt-1 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full bg-gradient-to-r ${healthStatus.bar}`}
                      style={{
                        width: `${f.value}%`,
                        transition: 'width 800ms cubic-bezier(0.22,1,0.36,1)',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 mt-3">
              <button
                type="button"
                onClick={() => setHealthOpen((o) => !o)}
                className="btn btn-grad flex-1 sm:flex-none !px-2.5 !py-1.5 !text-[10px] sm:!text-[11px]"
              >
                <Sparkles size={11} />
                <span>{healthOpen ? 'Hide explanation' : 'Ask AI Copilot why'}</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('finance')}
                className="btn flex-1 sm:flex-none !px-2.5 !py-1.5 !text-[10px] sm:!text-[11px]"
              >
                <span>Review finances</span>
              </button>
            </div>
          </div>
        </div>

        {healthOpen && (
          <div className="mt-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 p-2.5 space-y-1.5">
            <div className="text-[9.5px] font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
              Why this score
            </div>
            {healthReasons.map((reason) => (
              <div key={reason} className="flex items-start gap-2 text-[10.5px] text-slate-600 dark:text-slate-300">
                <span className="mt-1.5 w-1 h-1 rounded-full bg-violet-500 shrink-0" />
                <span>{reason}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
