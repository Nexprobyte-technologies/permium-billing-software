import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Barcode,
  CalendarClock,
  CreditCard,
  Landmark,
  Moon,
  Package,
  ReceiptText,
  ShieldCheck,
  ShoppingCart,
  Sun,
  TrendingUp,
  Users,
} from 'lucide-react';
import { api } from '../lib/api';
import type { BusinessWorkspace, PublicUser, RoleName } from '../types';

interface AuthScreenProps {
  dark: boolean;
  onToggleDark: () => void;
  onAuthenticated: (payload: {
    token: string;
    role: RoleName;
    user: PublicUser;
    businesses: BusinessWorkspace[];
    toast?: string;
  }) => void;
}

const FEATURES = [
  {
    icon: ReceiptText,
    name: 'GST & Non-GST Billing',
    desc: 'Generate GST tax invoices, estimates, challans, credit/debit notes, and retail POS bills in seconds.',
  },
  {
    icon: CalendarClock,
    name: 'Automated Invoicing',
    desc: 'Schedule recurring daily, weekly, monthly, quarterly, or yearly invoices with full execution logs.',
  },
  {
    icon: CreditCard,
    name: 'Payment Tracking',
    desc: 'Track inbound collections, partial settlements, overdue receivables, and outbound supplier payments.',
  },
  {
    icon: Landmark,
    name: 'GSTR-1 & GSTR-3B Prep',
    desc: 'Automatic CGST/SGST intra-state and IGST inter-state split with HSN summary tables.',
  },
  {
    icon: Package,
    name: 'Inventory & Stock Control',
    desc: 'Track real-time stock quantities, reorder alerts, slow/dead stock, and purchase orders.',
  },
  {
    icon: Barcode,
    name: 'Barcode Labels & Sheets',
    desc: 'Generate EAN-13 barcodes, print A4/A5/Thermal sheets, and scan products directly into bills.',
  },
  {
    icon: Users,
    name: 'Customers CRM & Credit',
    desc: 'Manage credit limits, outstanding dues, loyalty points, churn risk alerts, and WhatsApp reminders.',
  },
  {
    icon: TrendingUp,
    name: 'P&L, Expenses & Reports',
    desc: 'Live gross/net profit, daily closing, expense tracking, and multi-business workspace isolation.',
  },
];

export default function AuthScreen({ dark, onToggleDark, onAuthenticated }: AuthScreenProps) {
  const [tab, setTab] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [mobile, setMobile] = useState('');
  const [confirm, setConfirm] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!email.trim().includes('@')) {
      setError('Enter a valid email address.');
      return;
    }
    if (password.length < 4) {
      setError('Password must be at least 4 characters.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.login({ email: email.trim(), password });
      onAuthenticated({
        token: res.token,
        role: res.role,
        user: res.user,
        businesses: res.businesses,
        toast: `Signed in as ${res.user.name}`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignup = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!name.trim() || !businessName.trim() || !mobile.trim() || !email.trim() || !password || !confirm) {
      setError('All fields are required.');
      return;
    }
    if (!email.trim().includes('@')) {
      setError('Enter a valid email address.');
      return;
    }
    if (password.length < 4) {
      setError('Password must be at least 4 characters.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    if (!acceptedTerms) {
      setError('Please accept the Terms and Conditions.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.signup({
        name: name.trim(),
        businessName: businessName.trim(),
        mobile: mobile.trim(),
        email: email.trim(),
        password,
      });
      onAuthenticated({
        token: res.token,
        role: res.role,
        user: res.user,
        businesses: res.businesses,
        toast: 'Account created successfully',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-10">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-lg">
              PB
            </div>
            <div>
              <div className="text-lg font-bold tracking-tight">Permium Billing Software</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                GST & Non-GST Invoicing, Automated Schedules & Payment Ledger
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleDark}
            aria-label="Switch colour theme"
            className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {dark ? <Sun size={15} /> : <Moon size={15} />}
            <span>{dark ? 'Light mode' : 'Dark mode'}</span>
          </button>
        </div>

        <div className="mt-8 grid lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <ShieldCheck size={18} className="text-blue-600 dark:text-blue-400" />
                <span>{tab === 'login' ? 'Secure Workspace Login' : 'Create Business Account'}</span>
              </div>

              <div
                role="tablist"
                aria-label="Login or sign up"
                className="grid grid-cols-2 gap-1.5 mt-4 p-1 rounded-lg bg-slate-100 dark:bg-slate-800"
              >
                {(['login', 'signup'] as const).map((item) => (
                  <button
                    key={item}
                    type="button"
                    role="tab"
                    aria-selected={tab === item}
                    onClick={() => {
                      setTab(item);
                      setError('');
                    }}
                    className={`py-2 rounded-md text-sm font-semibold transition-colors ${
                      tab === item
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {item === 'login' ? 'Login' : 'Sign Up'}
                  </button>
                ))}
              </div>

              {tab === 'login' ? (
                <form onSubmit={handleLogin} className="mt-5 space-y-4">
                  <div>
                    <label htmlFor="auth-email" className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                      Email address
                    </label>
                    <input
                      id="auth-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="owner@yourbusiness.in"
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm outline-none focus:border-blue-600"
                      required
                    />
                  </div>
                  <div>
                    <label htmlFor="auth-password" className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                      Password
                    </label>
                    <input
                      id="auth-password"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimum 4 characters"
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm outline-none focus:border-blue-600"
                      required
                    />
                  </div>

                  {error && (
                    <div role="alert" className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold"
                  >
                    <span>{submitting ? 'Signing in...' : 'Login to Workspace'}</span>
                    <ArrowRight size={16} />
                  </button>

                  <p className="text-xs text-slate-500 dark:text-slate-400 text-center">
                    New business?{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setTab('signup');
                        setError('');
                      }}
                      className="text-blue-600 dark:text-blue-400 font-semibold hover:underline"
                    >
                      Create an account
                    </button>
                  </p>
                </form>
              ) : (
                <form onSubmit={handleSignup} className="mt-5 space-y-3.5">
                  <div>
                    <label htmlFor="su-name" className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                      Full Name
                    </label>
                    <input
                      id="su-name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Rajesh Mehta"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm outline-none focus:border-blue-600"
                      required
                    />
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="su-biz" className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                        Business Name
                      </label>
                      <input
                        id="su-biz"
                        value={businessName}
                        onChange={(e) => setBusinessName(e.target.value)}
                        placeholder="e.g. Mehta Traders"
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm outline-none focus:border-blue-600"
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="su-mobile" className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                        Mobile Number
                      </label>
                      <input
                        id="su-mobile"
                        inputMode="tel"
                        value={mobile}
                        onChange={(e) => setMobile(e.target.value)}
                        placeholder="98XXXXXXXX"
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm outline-none focus:border-blue-600"
                        required
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="su-email" className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                      Email address
                    </label>
                    <input
                      id="su-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="owner@yourbusiness.in"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm outline-none focus:border-blue-600"
                      required
                    />
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="su-pass" className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                        Password
                      </label>
                      <input
                        id="su-pass"
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Min 4 characters"
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm outline-none focus:border-blue-600"
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="su-confirm" className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                        Confirm Password
                      </label>
                      <input
                        id="su-confirm"
                        type="password"
                        value={confirm}
                        onChange={(e) => setConfirm(e.target.value)}
                        placeholder="Re-enter password"
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm outline-none focus:border-blue-600"
                        required
                      />
                    </div>
                  </div>
                  <label className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={acceptedTerms}
                      onChange={(e) => setAcceptedTerms(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-slate-300"
                    />
                    <span>I agree to the Terms and Conditions and workspace privacy rules.</span>
                  </label>

                  {error && (
                    <div role="alert" className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold"
                  >
                    <span>{submitting ? 'Creating Account...' : 'Create Account'}</span>
                    <ArrowRight size={16} />
                  </button>
                </form>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 space-y-6">
            <div>
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                One Billing Platform. Complete Business Control.
              </h1>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
                Every business workspace starts completely clean and isolated—built for GST & non-GST invoicing,
                automated recurring schedules, payment reconciliation, barcodes, purchases, and GSTR preparation.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 gap-3.5">
              {FEATURES.map((feat) => {
                const Icon = feat.icon;
                return (
                  <div
                    key={feat.name}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                        <Icon size={17} />
                      </div>
                      <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{feat.name}</h2>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">{feat.desc}</p>
                  </div>
                );
              })}
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
              <ShoppingCart size={16} className="text-blue-600 dark:text-blue-400 shrink-0" />
              <span>
                Includes full POS billing, 5 printable invoice templates (A4, Classic, Minimal, Thermal 80mm/58mm),
                and role-based access control for Owner, Manager, Cashier, and Accountant roles.
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
