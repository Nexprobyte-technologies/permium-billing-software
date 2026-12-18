import { useState } from 'react';
import { Check, Plus, ShieldAlert, Truck } from 'lucide-react';
import { api } from '../lib/api';
import { formatDisplayDate, formatINR } from '../lib/billing';
import type { BusinessWorkspace, PurchaseKind, RoleName } from '../types';

interface PurchasesViewProps {
  workspace: BusinessWorkspace;
  activeRole: RoleName;
  onUpdateWorkspace: (biz: BusinessWorkspace) => void;
  notify: (msg: string) => void;
}

const PURCHASE_KINDS: PurchaseKind[] = [
  'Purchase Invoice',
  'Purchase Order',
  'Purchase Return',
];

export function PurchasesView({
  workspace,
  activeRole,
  onUpdateWorkspace,
  notify,
}: PurchasesViewProps) {
  const { profile, purchases, suppliers, products } = workspace;
  const canManage = profile.rolePermissions[activeRole]?.managePurchases ?? false;

  const [supplierId, setSupplierId] = useState<number>(suppliers[0]?.id ?? 0);
  const [productId, setProductId] = useState<number>(products[0]?.id ?? 0);
  const [qty, setQty] = useState('50');
  const [rate, setRate] = useState('');
  const [kind, setKind] = useState<PurchaseKind>('Purchase Invoice');
  const [paid, setPaid] = useState('');
  const [savingPurchase, setSavingPurchase] = useState(false);

  const [showAddSupplier, setShowAddSupplier] = useState(suppliers.length === 0);
  const [supForm, setSupForm] = useState({ name: '', phone: '', city: '', gstin: '' });
  const [savingSupplier, setSavingSupplier] = useState(false);
  const [settlingId, setSettlingId] = useState<number | null>(null);

  const activeSupplier = suppliers.find((s) => s.id === supplierId) || suppliers[0];
  const activeProduct = products.find((p) => p.id === productId) || products[0];
  const unitRate = rate === '' ? activeProduct?.buy ?? 0 : Number(rate) || 0;
  const computedTotal = Math.max(0, (Number(qty) || 0) * unitRate);

  const handleAddSupplier = async () => {
    if (!canManage) {
      notify('Current role cannot add suppliers');
      return;
    }
    if (!supForm.name.trim()) {
      notify('Supplier name is required');
      return;
    }
    setSavingSupplier(true);
    try {
      const res = await api.addSupplier(profile.id, supForm);
      onUpdateWorkspace(res.business);
      setSupplierId(res.supplier.id);
      setSupForm({ name: '', phone: '', city: '', gstin: '' });
      setShowAddSupplier(false);
      notify(`${res.supplier.name} added`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not add supplier');
    } finally {
      setSavingSupplier(false);
    }
  };

  const handleSavePurchase = async () => {
    if (!canManage) {
      notify('Current role cannot create purchase entries');
      return;
    }
    if (!activeSupplier || !activeProduct || computedTotal <= 0) {
      notify('Select supplier, product and valid quantity');
      return;
    }
    setSavingPurchase(true);
    try {
      const res = await api.addPurchase(profile.id, {
        supplierId: activeSupplier.id,
        productId: activeProduct.id,
        qty: Number(qty) || 0,
        rate,
        kind,
        paid,
      });
      onUpdateWorkspace(res.business);
      setRate('');
      setPaid('');
      notify(
        kind === 'Purchase Order'
          ? `Purchase order created for ${activeProduct.name}`
          : `Purchase saved · ${activeProduct.name} stock updated`,
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save purchase');
    } finally {
      setSavingPurchase(false);
    }
  };

  const handleSettleSupplier = async (sid: number, name: string) => {
    if (!canManage) {
      notify('Current role cannot settle supplier payables');
      return;
    }
    setSettlingId(sid);
    try {
      const res = await api.settleSupplierDue(profile.id, sid, {
        method: 'Bank Transfer',
        notes: 'Settled from Suppliers & payables',
      });
      onUpdateWorkspace(res.business);
      notify(`Payment recorded · ${name} outstanding cleared`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not clear payable');
    } finally {
      setSettlingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {!canManage && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl p-3.5 text-sm text-amber-800 dark:text-amber-300 flex items-center gap-2">
          <ShieldAlert size={16} className="shrink-0" />
          <span>
            Role <b>{activeRole}</b> has read-only access to purchases and supplier payables.
          </span>
        </div>
      )}

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold text-base text-slate-900 dark:text-slate-100">
            New Purchase
          </h2>
          <button
            type="button"
            onClick={() => setShowAddSupplier((v) => !v)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Plus size={14} /> {showAddSupplier ? 'Hide supplier form' : 'Add Supplier'}
          </button>
        </div>

        {showAddSupplier && (
          <div className="mt-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                Supplier name *
              </label>
              <input
                value={supForm.name}
                onChange={(e) => setSupForm({ ...supForm, name: e.target.value })}
                placeholder="e.g. Apex Distributors"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                Phone
              </label>
              <input
                value={supForm.phone}
                onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })}
                placeholder="98XXXXXXXX"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                City
              </label>
              <input
                value={supForm.city}
                onChange={(e) => setSupForm({ ...supForm, city: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                GSTIN
              </label>
              <input
                value={supForm.gstin}
                onChange={(e) => setSupForm({ ...supForm, gstin: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono uppercase"
              />
            </div>
            <div className="flex items-end">
              <button
                type="button"
                disabled={savingSupplier || !canManage}
                onClick={handleAddSupplier}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold"
              >
                <Plus size={15} /> {savingSupplier ? 'Adding...' : 'Save Supplier'}
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 mt-4">
          <div className="col-span-2">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Supplier
            </label>
            <select
              value={activeSupplier?.id ?? 0}
              onChange={(e) => setSupplierId(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            >
              {suppliers.length === 0 && <option value={0}>Add a supplier first</option>}
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="col-span-2">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Product
            </label>
            <select
              value={activeProduct?.id ?? 0}
              onChange={(e) => setProductId(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            >
              {products.length === 0 && <option value={0}>Add a product in Inventory</option>}
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (stock {p.stock})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Qty
            </label>
            <input
              type="number"
              min={1}
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Rate ₹ {activeProduct ? `(blank = ${formatINR(activeProduct.buy)})` : ''}
            </label>
            <input
              type="number"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Type
            </label>
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as PurchaseKind)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
            >
              {PURCHASE_KINDS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Paid ₹ (blank = full)
            </label>
            <input
              type="number"
              value={paid}
              onChange={(e) => setPaid(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono"
            />
          </div>
          <div className="col-span-2 lg:col-span-4 flex items-end gap-3 flex-wrap">
            <div className="text-sm text-slate-600 dark:text-slate-300">
              Total{' '}
              <span className="font-mono tabular-nums font-bold text-lg text-slate-900 dark:text-slate-100 ml-1">
                {formatINR(computedTotal)}
              </span>
            </div>
            <button
              type="button"
              disabled={savingPurchase || !canManage}
              onClick={handleSavePurchase}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold"
            >
              <Plus size={15} /> {savingPurchase ? 'Saving...' : 'Save purchase'}
            </button>
          </div>
        </div>
      </section>

      <div className="grid lg:grid-cols-3 gap-5 items-start">
        <section className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 overflow-x-auto">
          <h2 className="font-bold text-base text-slate-900 dark:text-slate-100">
            Purchase orders & invoices ({purchases.length})
          </h2>
          {purchases.length === 0 ? (
            <div className="py-6 text-sm text-slate-500 dark:text-slate-400 flex items-center gap-2">
              <Truck size={16} /> No purchase entries recorded yet.
            </div>
          ) : (
            <table className="w-full text-sm mt-3 min-w-[620px]">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-3">No.</th>
                  <th className="py-2 pr-3">Supplier / Item</th>
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Qty</th>
                  <th className="py-2 pr-3">Amount</th>
                  <th className="py-2 pr-3">Due</th>
                  <th className="py-2">Type</th>
                </tr>
              </thead>
              <tbody>
                {purchases.map((p) => {
                  const due = Math.max(0, p.amount - p.paid);
                  return (
                    <tr
                      key={p.id}
                      className="border-b border-slate-100 dark:border-slate-800/80 last:border-b-0"
                    >
                      <td className="py-2.5 pr-3 font-mono font-bold text-slate-800 dark:text-slate-100">
                        {p.no}
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-slate-800 dark:text-slate-100">
                          {p.supplier}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">{p.item}</div>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-xs text-slate-500 dark:text-slate-400">
                        {formatDisplayDate(p.date)}
                      </td>
                      <td className="py-2.5 pr-3 font-mono">{p.qty}</td>
                      <td className="py-2.5 pr-3 font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                        {formatINR(p.amount)}
                      </td>
                      <td
                        className={`py-2.5 pr-3 font-mono tabular-nums font-semibold ${
                          due > 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {due > 0 ? formatINR(due) : 'Paid'}
                      </td>
                      <td className="py-2.5">
                        <span className="px-2 py-0.5 rounded border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 text-xs font-semibold">
                          {p.kind}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h2 className="font-bold text-base text-slate-900 dark:text-slate-100">
            Suppliers & payables ({suppliers.length})
          </h2>
          {suppliers.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-3">
              No suppliers added yet.
            </p>
          ) : (
            <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
              {suppliers.map((s) => (
                <div key={s.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                      {s.name}
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded border text-xs font-mono font-semibold shrink-0 ${
                        s.due > 0
                          ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                          : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                      }`}
                    >
                      {s.due > 0 ? `${formatINR(s.due)} due` : 'Clear'}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {s.city} · {s.orders} order(s) {s.phone ? `· +91 ${s.phone}` : ''}
                  </div>
                  {s.due > 0 && (
                    <button
                      type="button"
                      disabled={settlingId === s.id || !canManage}
                      onClick={() => handleSettleSupplier(s.id, s.name)}
                      className="mt-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Check size={13} />
                      {settlingId === s.id ? 'Recording...' : 'Record full payment'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
