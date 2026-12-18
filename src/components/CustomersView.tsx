import { useMemo, useState } from 'react';
import { Check, MessageCircle, Plus, Search, Users } from 'lucide-react';
import { api } from '../lib/api';
import { formatINR, sanitizeWhatsAppUrl } from '../lib/billing';
import type { BusinessWorkspace, RoleName } from '../types';

interface CustomersViewProps {
  workspace: BusinessWorkspace;
  activeRole: RoleName;
  onUpdateWorkspace: (biz: BusinessWorkspace) => void;
  notify: (msg: string) => void;
}

export function CustomersView({
  workspace,
  activeRole,
  onUpdateWorkspace,
  notify,
}: CustomersViewProps) {
  const { profile, customers, invoices } = workspace;
  const canCreateBills = profile.rolePermissions[activeRole]?.createBills ?? false;

  const [form, setForm] = useState({
    name: '',
    phone: '',
    city: '',
    gstin: '',
    credit: '20000',
  });
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [collectingId, setCollectingId] = useState<number | null>(null);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter((c) =>
      `${c.name} ${c.city} ${c.phone} ${c.gstin}`.toLowerCase().includes(q),
    );
  }, [customers, search]);

  const handleAddCustomer = async () => {
    if (!form.name.trim()) {
      notify('Customer name is required');
      return;
    }
    setSaving(true);
    try {
      const res = await api.addCustomer(profile.id, {
        name: form.name.trim(),
        phone: form.phone.trim(),
        city: form.city.trim(),
        gstin: form.gstin.trim(),
        credit: Number(form.credit) || 0,
      });
      onUpdateWorkspace(res.business);
      notify(`${res.customer.name} added to CRM`);
      setForm({ name: '', phone: '', city: '', gstin: '', credit: '20000' });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to add customer');
    } finally {
      setSaving(false);
    }
  };

  const handleCollectDue = async (cid: number, name: string) => {
    if (!canCreateBills) {
      notify('Current role cannot collect customer payments');
      return;
    }
    setCollectingId(cid);
    try {
      const res = await api.collectCustomerDue(profile.id, cid, {
        method: 'UPI',
        notes: 'Collected from Customers CRM',
      });
      onUpdateWorkspace(res.business);
      notify(`Payment received · ${name} balance cleared`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not collect balance');
    } finally {
      setCollectingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <h2 className="font-bold text-base text-slate-900 dark:text-slate-100">
          Add customer
        </h2>
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 mt-3">
          <div className="col-span-2">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Name / business *
            </label>
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. Mehta Stores"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              WhatsApp number
            </label>
            <input
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder="98XXXXXXXX"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              City
            </label>
            <input
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              GSTIN
            </label>
            <input
              value={form.gstin}
              onChange={(e) => setForm({ ...form, gstin: e.target.value })}
              placeholder="Optional 15-char GSTIN"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono uppercase"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Credit limit ₹
            </label>
            <input
              type="number"
              min={0}
              value={form.credit}
              onChange={(e) => setForm({ ...form, credit: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono"
            />
          </div>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={handleAddCustomer}
          className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold"
        >
          <Plus size={15} /> {saving ? 'Adding...' : 'Add customer'}
        </button>
      </section>

      <div className="relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search customers by name, city, phone, GSTIN..."
          aria-label="Search customers"
          className="w-full pl-9 pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100"
        />
      </div>

      {filteredCustomers.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center">
          <Users size={26} className="mx-auto text-slate-400" />
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-2">
            No customers match your search.
          </p>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredCustomers.map((c) => {
            const invoiceCount = invoices.filter(
              (inv) => inv.customerId === c.id || inv.customer === c.name,
            ).length;
            const overLimit = c.credit > 0 && c.due > c.credit;
            const utilPct = c.credit > 0 ? Math.min(100, (c.due / c.credit) * 100) : 0;
            const waText =
              c.due > 0
                ? `Hello ${c.name}, a gentle reminder from ${profile.brandName}: ${formatINR(c.due)} is outstanding on your account. Please pay at your convenience. Thank you!`
                : `Hello ${c.name}, thank you for shopping with ${profile.brandName}! You have ${c.points} loyalty points.`;

            return (
              <section
                key={c.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start gap-3">
                    <div className="w-11 h-11 rounded-xl bg-indigo-600 text-white font-bold flex items-center justify-center shrink-0">
                      {c.name[0]?.toUpperCase() || 'C'}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-slate-900 dark:text-slate-100 break-words">
                        {c.name}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {c.city}
                        {c.phone && c.phone !== '—' ? ` · +91 ${c.phone}` : ''}
                        <br />
                        GSTIN <span className="font-mono">{c.gstin}</span>
                      </div>
                    </div>
                    {c.lastBuyDays >= 45 && (
                      <span className="px-2 py-0.5 rounded border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 text-[11px] font-semibold shrink-0">
                        Churn risk
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2 mt-4">
                    <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-center">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Lifetime
                      </div>
                      <div className="font-mono tabular-nums font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100 mt-0.5">
                        {formatINR(c.lifetime)}
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-center">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Outstanding
                      </div>
                      <div className="font-mono tabular-nums font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100 mt-0.5">
                        {formatINR(c.due)}
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-center">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Loyalty
                      </div>
                      <div className="font-mono tabular-nums font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100 mt-0.5">
                        {c.points} pts
                      </div>
                    </div>
                  </div>

                  <div className="mt-3">
                    <div className="flex justify-between text-xs font-semibold">
                      <span className="text-slate-500 dark:text-slate-400">Credit used</span>
                      <span
                        className={`font-mono tabular-nums ${
                          overLimit
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {formatINR(c.due)} / {formatINR(c.credit)}
                      </span>
                    </div>
                    <div className="h-2 rounded-sm bg-slate-200 dark:bg-slate-800 mt-1.5 overflow-hidden">
                      <div
                        className={`h-2 rounded-sm ${
                          overLimit ? 'bg-rose-600' : 'bg-indigo-600'
                        }`}
                        style={{ width: `${utilPct}%` }}
                      />
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
                      {invoiceCount} invoice(s) · last purchase{' '}
                      {c.lastBuyDays === 0 ? 'today' : `${c.lastBuyDays} days ago`}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <a
                    href={sanitizeWhatsAppUrl(c.phone, waText) ?? undefined}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    <MessageCircle size={14} /> WhatsApp {c.due > 0 ? 'reminder' : 'message'}
                  </a>
                  {c.due > 0 && (
                    <button
                      type="button"
                      disabled={collectingId === c.id || !canCreateBills}
                      onClick={() => handleCollectDue(c.id, c.name)}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold"
                    >
                      <Check size={14} />
                      {collectingId === c.id ? 'Collecting...' : 'Collect'}
                    </button>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
