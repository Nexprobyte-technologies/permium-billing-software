import { useEffect, useState } from 'react';
import {
  Check,
  Plus,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  INDIAN_STATES,
  INVOICE_TEMPLATES,
  PERMISSION_DEFINITIONS,
  ROLE_NAMES,
} from '../lib/billing';
import type {
  BusinessWorkspace,
  InvoiceTemplateName,
  PermissionKey,
  PublicUser,
  RoleName,
  RolePermissionsMatrix,
} from '../types';

interface SettingsViewProps {
  user: PublicUser;
  workspace: BusinessWorkspace;
  activeRole: RoleName;
  onUpdateUser: (u: PublicUser) => void;
  onUpdateWorkspace: (biz: BusinessWorkspace) => void;
  onOpenAddBusiness: () => void;
  notify: (msg: string) => void;
}

export function SettingsView({
  user,
  workspace,
  activeRole,
  onUpdateUser,
  onUpdateWorkspace,
  onOpenAddBusiness,
  notify,
}: SettingsViewProps) {
  const { profile } = workspace;

  const [brandName, setBrandName] = useState(profile.brandName);
  const [gstin, setGstin] = useState(profile.gstin);
  const [phone, setPhone] = useState(profile.phone);
  const [email, setEmail] = useState(profile.email);
  const [address, setAddress] = useState(profile.address);
  const [state, setState] = useState(profile.state);
  const [invoicePrefix, setInvoicePrefix] = useState(profile.invoicePrefix);
  const [taxMode, setTaxMode] = useState<'GST' | 'NON-GST'>(profile.taxMode);
  const [active, setActive] = useState(profile.active);
  const [template, setTemplate] = useState<InvoiceTemplateName>(profile.invoiceTemplate);
  const [matrix, setMatrix] = useState<RolePermissionsMatrix>(profile.rolePermissions);
  const [saving, setSaving] = useState(false);
  const [toggling2FA, setToggling2FA] = useState(false);

  useEffect(() => {
    setBrandName(profile.brandName);
    setGstin(profile.gstin);
    setPhone(profile.phone);
    setEmail(profile.email);
    setAddress(profile.address);
    setState(profile.state);
    setInvoicePrefix(profile.invoicePrefix);
    setTaxMode(profile.taxMode);
    setActive(profile.active);
    setTemplate(profile.invoiceTemplate);
    setMatrix(profile.rolePermissions);
  }, [profile]);

  const handleSaveSettings = async () => {
    if (!brandName.trim()) {
      notify('Business name is required');
      return;
    }
    setSaving(true);
    try {
      const res = await api.updateProfile(profile.id, {
        brandName: brandName.trim(),
        gstin: taxMode === 'GST' ? gstin.trim() : 'Non-GST',
        phone: phone.trim(),
        email: email.trim(),
        address: address.trim(),
        state,
        invoicePrefix: (invoicePrefix || 'INV').trim().toUpperCase(),
        taxMode,
        active,
        invoiceTemplate: template,
        rolePermissions: matrix,
      });
      onUpdateWorkspace(res.business);
      notify(`Settings saved · ${res.business.profile.brandName}, template: ${template}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleTwoFactor = async () => {
    setToggling2FA(true);
    try {
      const nextEnabled = !user.twoFactorEnabled;
      const res = await api.setTwoFactor(nextEnabled);
      onUpdateUser(res.user);
      notify(
        nextEnabled
          ? 'Two-factor authentication enabled'
          : 'Two-factor authentication turned off',
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not update 2FA');
    } finally {
      setToggling2FA(false);
    }
  };

  const handleTogglePermission = async (role: RoleName, permKey: PermissionKey) => {
    const nextMatrix: RolePermissionsMatrix = {
      ...matrix,
      [role]: {
        ...matrix[role],
        [permKey]: !matrix[role]?.[permKey],
      },
    };
    setMatrix(nextMatrix);
    try {
      const res = await api.updateProfile(profile.id, {
        rolePermissions: nextMatrix,
      });
      onUpdateWorkspace(res.business);
      const granted = nextMatrix[role][permKey];
      const permLabel =
        PERMISSION_DEFINITIONS.find((p) => p.key === permKey)?.label || permKey;
      notify(`${role}: "${permLabel}" ${granted ? 'granted' : 'revoked'}`);
    } catch (err) {
      setMatrix(profile.rolePermissions);
      notify(err instanceof Error ? err.message : 'Could not update permission');
    }
  };

  return (
    <div className="grid lg:grid-cols-2 gap-5 items-start">
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-bold text-base text-slate-900 dark:text-slate-100">
            Business profile
          </h2>
          <button
            type="button"
            onClick={onOpenAddBusiness}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Plus size={14} /> Add New Business
          </button>
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Business name
            </label>
            <input
              value={brandName}
              onChange={(e) => setBrandName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Tax mode
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              {(['GST', 'NON-GST'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setTaxMode(mode)}
                  className={`py-2 rounded-lg border text-xs font-semibold ${
                    taxMode === mode
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              GSTIN
            </label>
            <input
              value={gstin}
              disabled={taxMode === 'NON-GST'}
              onChange={(e) => setGstin(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono uppercase disabled:opacity-50"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Phone
            </label>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Email
            </label>
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Address
            </label>
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              State
            </label>
            <select
              value={state}
              onChange={(e) => setState(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
            >
              {INDIAN_STATES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Invoice prefix
            </label>
            <input
              value={invoicePrefix}
              onChange={(e) => setInvoicePrefix(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono uppercase"
            />
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
            Invoice template
          </label>
          <div className="flex flex-wrap gap-1.5">
            {INVOICE_TEMPLATES.map((tpl) => (
              <button
                key={tpl}
                type="button"
                onClick={() => setTemplate(tpl)}
                className={`px-3 py-1.5 rounded-md border text-xs font-semibold ${
                  template === tpl
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                }`}
              >
                {tpl}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
            />
            Workspace active
          </label>
        </div>

        <button
          type="button"
          disabled={toggling2FA}
          onClick={handleToggleTwoFactor}
          className="w-full flex items-center justify-between px-4 py-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold text-slate-800 dark:text-slate-100"
        >
          <span className="flex items-center gap-2">
            <ShieldCheck size={16} className="text-indigo-600 dark:text-indigo-400" />
            Two-factor authentication
          </span>
          <span
            className={`px-2 py-0.5 rounded border text-xs font-mono font-bold ${
              user.twoFactorEnabled
                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
            }`}
          >
            {user.twoFactorEnabled ? 'ON' : 'OFF'}
          </span>
        </button>

        <div className="text-xs text-slate-500 dark:text-slate-400">
          Signed in as <b className="text-slate-800 dark:text-slate-200">{user.email}</b> ({activeRole})
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={handleSaveSettings}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold"
        >
          <Check size={16} /> {saving ? 'Saving...' : 'Save settings'}
        </button>
      </section>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 overflow-x-auto">
        <h2 className="font-bold text-base text-slate-900 dark:text-slate-100">
          Roles & permissions
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Tap any cell to grant or revoke permission. Enforced on both UI actions and backend API routes.
        </p>

        <table className="w-full text-sm mt-3 min-w-[520px]">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <th className="py-2 pr-3">Role</th>
              {PERMISSION_DEFINITIONS.map((perm) => (
                <th key={perm.key} className="py-2 pr-2">
                  {perm.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROLE_NAMES.map((role) => (
              <tr
                key={role}
                className="border-b border-slate-100 dark:border-slate-800/80 last:border-b-0"
              >
                <td className="py-3 pr-3 font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                  {role}
                </td>
                {PERMISSION_DEFINITIONS.map((perm) => {
                  const granted = matrix[role]?.[perm.key] ?? false;
                  return (
                    <td key={perm.key} className="py-3 pr-2">
                      <button
                        type="button"
                        aria-label={`${role} ${perm.label}`}
                        onClick={() => handleTogglePermission(role, perm.key)}
                        className={`w-8 h-8 rounded-lg flex items-center justify-center border transition ${
                          granted
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-400'
                        }`}
                      >
                        {granted ? <Check size={15} /> : <X size={14} />}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>

        <div className="flex items-start gap-2 mt-4 text-xs text-slate-500 dark:text-slate-400">
          <RotateCcw size={14} className="shrink-0 mt-0.5" />
          <span>
            Automation: recurring invoice schedules, payment collection, low-stock alerts, and GST compliance follow these role permissions.
          </span>
        </div>
      </section>
    </div>
  );
}
