import { useState, type ChangeEvent } from 'react';
import { ArrowRight, Check, X } from 'lucide-react';
import { api } from '../lib/api';
import { SHOPIQ_LOGO } from '../lib/brand';
import { GST_RATES, INDIAN_STATES } from '../lib/billing';
import type { BusinessWorkspace, TaxMode } from '../types';

interface OnboardingWizardProps {
  modal?: boolean;
  initialBrandName?: string;
  initialOwner?: string;
  initialPhone?: string;
  initialEmail?: string;
  onClose?: () => void;
  onCreated: (business: BusinessWorkspace) => void;
  notify: (msg: string) => void;
}

export default function OnboardingWizard({
  modal = false,
  initialBrandName = '',
  initialOwner = '',
  initialPhone = '',
  initialEmail = '',
  onClose,
  onCreated,
  notify,
}: OnboardingWizardProps) {
  const [step, setStep] = useState(1);
  const [brandName, setBrandName] = useState(initialBrandName);
  const [owner, setOwner] = useState(initialOwner);
  const [logo, setLogo] = useState('');

  const [taxMode, setTaxMode] = useState<TaxMode>('GST');
  const [gstin, setGstin] = useState('');
  const [phone, setPhone] = useState(initialPhone);
  const [email, setEmail] = useState(initialEmail);
  const [address, setAddress] = useState('');
  const [state, setState] = useState('Maharashtra');
  const [invoicePrefix, setInvoicePrefix] = useState('INV');
  const [currency, setCurrency] = useState('₹');

  const [prodName, setProdName] = useState('');
  const [prodSku, setProdSku] = useState('');
  const [prodHsn, setProdHsn] = useState('');
  const [prodBuy, setProdBuy] = useState('');
  const [prodSell, setProdSell] = useState('');
  const [prodGst, setProdGst] = useState('18');
  const [prodStock, setProdStock] = useState('');

  const [saving, setSaving] = useState(false);

  const handleLogoUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setLogo(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const handleContinue = () => {
    if (step === 1 && !brandName.trim()) {
      notify('Brand name is required.');
      return;
    }
    if (step === 2 && taxMode === 'GST' && !gstin.trim()) {
      notify('Enter GSTIN or switch tax mode to Non-GST.');
      return;
    }
    setStep((s) => Math.min(3, s + 1));
  };

  const submitWizard = async (skipFirstProduct: boolean) => {
    if (!brandName.trim()) {
      notify('Brand name is required.');
      return;
    }
    setSaving(true);
    try {
      const firstProduct =
        !skipFirstProduct && prodName.trim()
          ? {
              name: prodName.trim(),
              sku: prodSku.trim(),
              hsn: prodHsn.trim(),
              buy: Number(prodBuy) || 0,
              sell: Number(prodSell) || 0,
              gst: taxMode === 'GST' ? Number(prodGst) || 0 : 0,
              stock: Number(prodStock) || 0,
            }
          : null;

      const { business } = await api.createBusiness({
        brandName: brandName.trim(),
        owner: owner.trim(),
        logo,
        taxMode,
        gstin: taxMode === 'GST' ? gstin.trim() : 'Non-GST',
        phone: phone.trim(),
        email: email.trim(),
        address: address.trim(),
        state,
        invoicePrefix: (invoicePrefix || 'INV').trim().toUpperCase(),
        currency: currency || '₹',
        firstProduct,
      });

      onCreated(business);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not create business.');
    } finally {
      setSaving(false);
    }
  };

  const cardContent = (
    <div className="w-full max-w-[680px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold tracking-tight grad-text">
            {modal ? 'Add New Business' : 'Set up your business workspace'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Step {step} of 3 · Each business starts empty and stays isolated.
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close setup"
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={16} />
          </button>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2 mt-4">
        {[1, 2, 3].map((idx) => (
          <div
            key={idx}
            className={`h-1.5 rounded-sm ${idx <= step ? 'bg-blue-600' : 'bg-slate-200 dark:bg-slate-800'}`}
          />
        ))}
      </div>

      {step === 1 && (
        <div className="grid sm:grid-cols-2 gap-4 mt-5">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Brand name *
            </label>
            <input
              value={brandName}
              onChange={(e) => setBrandName(e.target.value)}
              placeholder="e.g. Mehta General Stores"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm outline-none focus:border-blue-600"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Owner name
            </label>
            <input
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
              placeholder="Full name"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm outline-none focus:border-blue-600"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Logo upload
            </label>
            <input
              type="file"
              accept="image/*"
              onChange={handleLogoUpload}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
            {logo && (
              <img
                src={logo}
                alt="Business logo preview"
                className="w-14 h-14 rounded-lg object-cover mt-2 border border-slate-200 dark:border-slate-700"
              />
            )}
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="grid sm:grid-cols-2 gap-4 mt-5">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Tax mode
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(['GST', 'NON-GST'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setTaxMode(mode)}
                  className={`py-2 px-3 rounded-lg border text-sm font-semibold ${
                    taxMode === mode
                      ? 'bg-blue-600 border-blue-600 text-white'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {mode === 'GST' ? 'GST Registered' : 'Non-GST'}
                </button>
              ))}
            </div>
          </div>

          {taxMode === 'GST' && (
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                GSTIN *
              </label>
              <input
                value={gstin}
                onChange={(e) => setGstin(e.target.value.toUpperCase())}
                placeholder="15-character GSTIN"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono outline-none focus:border-blue-600"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Phone
            </label>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm outline-none focus:border-blue-600"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Email
            </label>
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm outline-none focus:border-blue-600"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Address
            </label>
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Shop/office address"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm outline-none focus:border-blue-600"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              State
            </label>
            <select
              value={state}
              onChange={(e) => setState(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm outline-none focus:border-blue-600"
            >
              {INDIAN_STATES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                Invoice prefix
              </label>
              <input
                value={invoicePrefix}
                onChange={(e) => setInvoicePrefix(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm uppercase outline-none focus:border-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                Currency
              </label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm outline-none focus:border-blue-600"
              >
                <option value="₹">₹ Rupee</option>
              </select>
            </div>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="grid sm:grid-cols-2 gap-4 mt-5">
          <p className="sm:col-span-2 text-xs text-slate-500 dark:text-slate-400">
            Optional: add your first catalog product now, or skip and add products later.
          </p>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Product name
            </label>
            <input
              value={prodName}
              onChange={(e) => setProdName(e.target.value)}
              placeholder="Leave blank to skip"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm outline-none focus:border-blue-600"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              SKU
            </label>
            <input
              value={prodSku}
              onChange={(e) => setProdSku(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm outline-none focus:border-blue-600"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              HSN
            </label>
            <input
              value={prodHsn}
              onChange={(e) => setProdHsn(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm outline-none focus:border-blue-600"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Purchase price ₹
            </label>
            <input
              type="number"
              min={0}
              value={prodBuy}
              onChange={(e) => setProdBuy(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums outline-none focus:border-blue-600"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Sale price ₹
            </label>
            <input
              type="number"
              min={0}
              value={prodSell}
              onChange={(e) => setProdSell(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums outline-none focus:border-blue-600"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              GST %
            </label>
            <select
              value={prodGst}
              onChange={(e) => setProdGst(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm outline-none focus:border-blue-600"
            >
              {GST_RATES.map((rate) => (
                <option key={rate} value={rate}>
                  {rate}%
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Opening stock
            </label>
            <input
              type="number"
              min={0}
              value={prodStock}
              onChange={(e) => setProdStock(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums outline-none focus:border-blue-600"
            />
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 mt-6">
        {step > 1 && (
          <button
            type="button"
            onClick={() => setStep((s) => s - 1)}
            className="px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Back
          </button>
        )}
        {step < 3 ? (
          <button
            type="button"
            onClick={handleContinue}
            className="ml-auto inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"
          >
            <span>Continue</span>
            <ArrowRight size={15} />
          </button>
        ) : (
          <div className="flex flex-wrap gap-2 ml-auto">
            <button
              type="button"
              disabled={saving}
              onClick={() => submitWizard(true)}
              className="px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Skip product
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => submitWizard(false)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold"
            >
              <Check size={15} />
              <span>{saving ? 'Creating...' : 'Finish & open dashboard'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );

  if (modal) {
    return (
      <div
        className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/60 p-4 flex items-center justify-center"
        onClick={onClose}
      >
        <div onClick={(e) => e.stopPropagation()} className="w-full max-w-[680px]">
          {cardContent}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-4 py-10 flex flex-col items-center">
      <div className="w-full max-w-[680px] mb-5 flex items-center gap-3">
        <img
          src={SHOPIQ_LOGO}
          alt="ShopiQ logo"
          className="w-12 h-12 rounded-2xl object-cover"
        />
        <div className="font-black text-2xl">
          Shop<span className="grad-text">iQ</span>
        </div>
      </div>
      {cardContent}
    </div>
  );
}
