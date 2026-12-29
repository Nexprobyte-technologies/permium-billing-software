import { useState, type ChangeEvent } from 'react';
import { ArrowRight, Check, Moon, Store, Sun, X } from 'lucide-react';
import { api, setActiveRole, setSessionToken } from '../lib/api';
import { SHOPIQ_LOGO } from '../lib/brand';
import { GST_RATES, INDIAN_STATES } from '../lib/billing';
import type { RegistrationDraft } from '../lib/registrationDraft';
import type { BusinessWorkspace, PublicUser, RoleName, TaxMode } from '../types';

interface OnboardingWizardProps {
  modal?: boolean;
  accountSetup?: boolean;
  initialBrandName?: string;
  initialOwner?: string;
  initialPhone?: string;
  initialEmail?: string;
  initialAddress?: string;
  initialState?: string;
  initialCurrency?: string;
  initialPassword?: string;
  initialConfirm?: string;
  dark?: boolean;
  onToggleDark?: () => void;
  onClose?: () => void;
  onBackToRegistration?: () => void;
  onDraftChange?: (patch: Partial<RegistrationDraft>) => void;
  onAuthenticated?: (payload: {
    token: string;
    role: RoleName;
    user: PublicUser;
    businesses: BusinessWorkspace[];
    toast?: string;
  }) => void;
  onCreated: (business: BusinessWorkspace) => void;
  notify: (msg: string) => void;
}

export default function OnboardingWizard({
  modal = false,
  accountSetup = false,
  initialBrandName = '',
  initialOwner = '',
  initialPhone = '',
  initialEmail = '',
  initialAddress = '',
  initialState = 'Maharashtra',
  initialCurrency = '₹',
  initialPassword = '',
  initialConfirm = '',
  dark = true,
  onToggleDark,
  onClose,
  onBackToRegistration,
  onDraftChange,
  onAuthenticated,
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
  const [address, setAddress] = useState(initialAddress);
  const [state, setState] = useState(initialState);
  const [invoicePrefix, setInvoicePrefix] = useState('INV-');
  const [currency, setCurrency] = useState(initialCurrency);
  const [password, setPassword] = useState(initialPassword);
  const [confirm, setConfirm] = useState(initialConfirm);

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

  const submitAccountSetup = async () => {
    if (!brandName.trim()) {
      notify('Brand name is required.');
      return;
    }
    if (taxMode === 'GST' && !gstin.trim()) {
      notify('Enter GSTIN or switch tax mode to Non-GST.');
      return;
    }
    if (!invoicePrefix.trim()) {
      notify('Invoice prefix is required.');
      return;
    }
    if (!password || !confirm) {
      notify('All fields are required');
      return;
    }
    if (password.length < 4) {
      notify('Password must be at least 4 characters');
      return;
    }
    if (password !== confirm) {
      notify('Passwords do not match');
      return;
    }

    setSaving(true);
    let tokenIssued = false;
    try {
      const signup = await api.signup({
        name: owner.trim(),
        businessName: brandName.trim(),
        mobile: phone.trim(),
        email: email.trim(),
        password,
      });
      setSessionToken(signup.token);
      setActiveRole(signup.role);
      tokenIssued = true;

      const { business } = await api.createBusiness({
        brandName: brandName.trim(),
        owner: owner.trim(),
        logo: '',
        taxMode,
        gstin: taxMode === 'GST' ? gstin.trim() : 'Non-GST',
        phone: phone.trim(),
        email: email.trim(),
        address: address.trim(),
        state,
        invoicePrefix: invoicePrefix.trim().toUpperCase(),
        currency: currency || '₹',
        firstProduct: null,
      });

      onDraftChange?.({
        name: owner,
        businessName: brandName,
        mobile: phone,
        email,
        address,
        state,
        currency,
        password,
        confirm,
      });

      if (onAuthenticated) {
        onAuthenticated({
          token: signup.token,
          role: signup.role,
          user: signup.user,
          businesses: [business],
          toast: 'Account created successfully',
        });
      } else {
        onCreated(business);
      }
    } catch (err) {
      if (tokenIssued) {
        setSessionToken(null);
      }
      notify(err instanceof Error ? err.message : 'Could not create account.');
    } finally {
      setSaving(false);
    }
  };

  const handleAccountSetupBack = () => {
    onDraftChange?.({
      name: owner,
      businessName: brandName,
      mobile: phone,
      email,
      address,
      state,
      currency,
      password,
      confirm,
    });
    onBackToRegistration?.();
  };

  if (accountSetup) {
    const heroFeatures = [
      { name: 'Smart Billing', desc: 'Create GST and non-GST bills in seconds.' },
      { name: 'GST & Non-GST', desc: 'GST and non-GST billing with correct tax split.' },
      { name: 'Inventory', desc: 'Track stock, low stock and reorder levels.' },
      { name: 'POS', desc: 'Fast counter billing for walk-in customers.' },
    ];

    return (
      <div
        className={`${dark ? 'app-dark' : 'app-light'} auth-page`}
        style={{
          minHeight: '100dvh',
          paddingTop: 'var(--safe-area-inset-top)',
        }}
      >
        <div className="max-w-6xl mx-auto px-4 py-6 sm:py-10">
          <div className="auth-layout">
            <aside className="auth-hero rise">
              <div
                className="text-[34px] sm:text-[40px] font-bold leading-none"
                style={{ fontFamily: 'Poppins, Inter, sans-serif' }}
              >
                Shop<span className="grad-text">iQ</span>
              </div>

              <h1 className="text-[clamp(28px,4.4vw,44px)] leading-[1.08] mt-6">
                One Platform.
                <br />
                <span className="grad-text">Complete Business Control.</span>
              </h1>

              <p className="mt-4 text-sm leading-relaxed max-w-md" style={{ color: '#C7D2FE' }}>
                Smart billing, inventory, customers and growth — all in one place.
              </p>

              <div className="mt-7 space-y-1">
                {heroFeatures.map((feature) => (
                  <div key={feature.name} className="auth-feature-row">
                    <span className="auth-feature-check">
                      <Check size={14} />
                    </span>
                    <span className="min-w-0">
                      <span className="block font-semibold text-white">{feature.name}</span>
                      <span className="block text-[13px]" style={{ color: '#A5B4FC' }}>
                        {feature.desc}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </aside>

            <section className="auth-card p-6 sm:p-8 rise" style={{ animationDelay: '.08s' }}>
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div
                  className="flex items-center gap-2 font-bold text-lg"
                  style={{ color: 'var(--auth-text, #111827)' }}
                >
                  <Store size={20} color="#7C3AED" /> Business Setup
                </div>
                {onToggleDark && (
                  <button
                    type="button"
                    onClick={onToggleDark}
                    aria-label="Switch colour theme"
                    title="Switch colour theme"
                    className="auth-lang-btn btn !p-2.5 flex items-center justify-center"
                  >
                    {dark ? <Sun size={16} /> : <Moon size={16} />}
                  </button>
                )}
              </div>

              <div
                className="mt-5 rounded-2xl px-4 py-3 text-[13.5px] font-bold text-white"
                style={{ background: 'linear-gradient(90deg,#7C3AED,#2563EB,#06B6D4)' }}
              >
                Tax &amp; Invoice Details
              </div>

              <div className="auth-pagination" aria-label="Page 3 of 3">
                {[0, 1, 2].map((idx) => (
                  <span key={idx} className={`auth-page-dot ${idx === 2 ? 'active' : ''}`} />
                ))}
              </div>

              <div className="auth-setup-grid">
                <div className="auth-span-2">
                  <label className="lbl">Tax Mode</label>
                  <div className="grid grid-cols-2 gap-2">
                    {(['GST', 'NON-GST'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setTaxMode(mode)}
                        className="py-3 rounded-xl text-[14px] font-bold border"
                        style={
                          taxMode === mode
                            ? {
                                background: 'linear-gradient(90deg,#7C3AED,#2563EB)',
                                color: '#ffffff',
                                borderColor: 'transparent',
                              }
                            : {
                                background: '#f8fafc',
                                color: '#6B7280',
                                borderColor: '#e5e7eb',
                              }
                        }
                      >
                        {mode === 'GST' ? 'GST' : 'Non-GST'}
                      </button>
                    ))}
                  </div>
                </div>

                {taxMode === 'GST' && (
                  <div className="auth-span-2">
                    <label className="lbl" htmlFor="setup-gstin">
                      GSTIN *
                    </label>
                    <input
                      id="setup-gstin"
                      className="input font-mono"
                      value={gstin}
                      onChange={(e) => setGstin(e.target.value.toUpperCase())}
                      placeholder="15-character GSTIN"
                    />
                  </div>
                )}

                <div>
                  <label className="lbl" htmlFor="setup-prefix">
                    Invoice Prefix
                  </label>
                  <input
                    id="setup-prefix"
                    className="input uppercase"
                    value={invoicePrefix}
                    onChange={(e) => setInvoicePrefix(e.target.value)}
                    placeholder="INV-"
                  />
                </div>
                <div>
                  <label className="lbl" htmlFor="setup-currency">
                    Currency
                  </label>
                  <select
                    id="setup-currency"
                    className="input"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                  >
                    <option value="₹">₹ Rupee (INR)</option>
                    <option value="$">$ Dollar (USD)</option>
                  </select>
                </div>

                <div>
                  <label className="lbl" htmlFor="setup-password">
                    Password *
                  </label>
                  <input
                    id="setup-password"
                    type="password"
                    className="input"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 4 characters"
                  />
                </div>
                <div>
                  <label className="lbl" htmlFor="setup-confirm">
                    Confirm Password *
                  </label>
                  <input
                    id="setup-confirm"
                    type="password"
                    className="input"
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    placeholder="Re-enter password"
                  />
                </div>
              </div>

              <div className="auth-setup-actions">
                <button
                  type="button"
                  onClick={handleAccountSetupBack}
                  className="btn !py-3 flex-1 justify-center"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={submitAccountSetup}
                  className="btn btn-grad !py-3 flex-1 justify-center disabled:opacity-60"
                >
                  <span>{saving ? 'Creating Account...' : 'Create Account'}</span>
                  <ArrowRight size={17} />
                </button>
              </div>
            </section>
          </div>
        </div>
      </div>
    );
  }

  const cardContent = (
    <div className="onboarding-card w-full max-w-[680px] p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold tracking-tight grad-text">
            {modal ? 'Add New Business' : 'Set up your business workspace'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Each business starts empty and stays isolated.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {onToggleDark && (
            <button
              type="button"
              onClick={onToggleDark}
              aria-label="Switch colour theme"
              title="Switch colour theme"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {dark ? <Sun size={16} /> : <Moon size={16} />}
            </button>
          )}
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
            className="onboarding-ghost-btn px-4 py-2.5 rounded-lg border border-slate-200 text-sm font-semibold"
          >
            Back
          </button>
        )}
        {step < 3 ? (
          <button
            type="button"
            onClick={handleContinue}
            className="onboarding-primary-btn ml-auto inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-white text-sm font-semibold"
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
              className="onboarding-ghost-btn px-4 py-2.5 rounded-lg border border-slate-200 text-sm font-semibold"
            >
              Skip product
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => submitWizard(false)}
              className="onboarding-primary-btn inline-flex items-center gap-2 px-5 py-2.5 rounded-lg disabled:opacity-60 text-white text-sm font-semibold"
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
        className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/60 p-4 flex items-start sm:items-center justify-center"
        onClick={onClose}
      >
        <div onClick={(e) => e.stopPropagation()} className="w-full max-w-[680px]">
          {cardContent}
        </div>
      </div>
    );
  }

  return (
    <div className="onboarding-page min-h-screen px-4 py-10 flex flex-col items-center">
      <div className="onboarding-wrap w-full max-w-6xl">
        <aside className="onboarding-art">
          <div className="flex items-center gap-3">
            <img
              src={SHOPIQ_LOGO}
              alt="ShopiQ logo"
              className="w-12 h-12 rounded-2xl object-cover"
            />
            <div
              className="font-bold text-2xl"
              style={{ fontFamily: 'Poppins, Inter, sans-serif' }}
            >
              Shop<span className="grad-text">iQ</span>
            </div>
          </div>

          <div className="mt-8 flex items-center gap-3">
            <span
              className="w-14 h-14 rounded-2xl flex items-center justify-center"
              style={{ background: 'rgba(0,194,255,.16)', border: '1px solid rgba(34,211,238,.35)' }}
            >
              <Store size={26} color="#22D3EE" />
            </span>
            <h1 className="text-[clamp(24px,3.4vw,34px)] leading-tight">
              Set up your <span className="grad-text">business workspace</span>
            </h1>
          </div>

          <p className="mt-4 text-sm leading-relaxed max-w-md" style={{ color: '#C7D2FE' }}>
            Add your business details, tax mode and first product. Each business starts
            empty and stays isolated.
          </p>

          <div className="mt-7">
            {[
              'Business details & logo',
              'Tax mode, GSTIN & address',
              'First catalog product',
            ].map((label, idx) => (
              <div key={label} className="onboarding-step-chip">
                <span className="auth-feature-check" style={{
                  width: 26,
                  height: 26,
                  borderRadius: 999,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#4ADE80',
                  background: 'rgba(34,197,94,.18)',
                  border: '1px solid rgba(74,222,128,.35)',
                  fontSize: 12,
                  fontWeight: 700,
                }}>
                  {idx + 1}
                </span>
                <span>{label}</span>
              </div>
            ))}
          </div>
        </aside>

        <div className="flex justify-center lg:justify-start">{cardContent}</div>
      </div>
    </div>
  );
}
