import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  api,
  getActiveRole,
  setActiveRole as persistActiveRole,
  setSessionToken,
} from './lib/api';
import { NON_STOCK_DOC_TYPES, todayIso } from './lib/billing';
import { applyLanguage, getStoredLanguage } from './lib/i18n';
import {
  DEFAULT_REGISTRATION_CURRENCY,
  DEFAULT_REGISTRATION_STATE,
  type RegistrationDraft,
} from './lib/registrationDraft';
import AICopilotView from './components/AICopilotView';
import AuthScreen from './components/AuthScreen';
import { AutomatedInvoicingView } from './components/AutomatedInvoicingView';
import BillingView from './components/BillingView';
import ManualBillingView from './components/ManualBillingView';
import { CustomersView } from './components/CustomersView';
import DashboardView from './components/DashboardView';
import DiagnosticsView from './components/DiagnosticsView';
import HardwareView from './components/HardwareView';
import { FinanceView } from './components/FinanceView';
import { GstReportsView } from './components/GstReportsView';
import { InventoryView } from './components/InventoryView';
import InvoicePreviewModal from './components/InvoicePreviewModal';
import LayoutShell from './components/LayoutShell';
import OnboardingWizard from './components/OnboardingWizard';
import { PaymentsView } from './components/PaymentsView';
import { PurchasesView } from './components/PurchasesView';
import { QuotationsView } from './components/QuotationsView';
import { SettingsView } from './components/SettingsView';
import type {
  BusinessWorkspace,
  Invoice,
  PublicUser,
  RoleName,
  ViewId,
} from './types';

export default function App() {
  const [dark, setDark] = useState(() => {
    try {
      const stored = window.localStorage.getItem('shopiq.theme');
      if (stored) return stored === 'dark';
    } catch {
      // Ignore storage restrictions
    }
    return true;
  });
  const [language, setLanguage] = useState(() => getStoredLanguage());
  const [user, setUser] = useState<PublicUser | null>(null);
  const [activeRole, setActiveRole] = useState<RoleName>(() => getActiveRole());
  const [businesses, setBusinesses] = useState<BusinessWorkspace[]>([]);
  const [activeBusinessId, setActiveBusinessId] = useState<number | null>(null);
  const [view, setView] = useState<ViewId>('dashboard');
  const [history, setHistory] = useState<ViewId[]>([]);
  const [addBizOpen, setAddBizOpen] = useState(false);
  const [previewInvoice, setPreviewInvoice] = useState<Invoice | null>(null);
  const [toast, setToast] = useState('');
  const [authTab, setAuthTab] = useState<'login' | 'signup'>('login');
  const [registrationDraft, setRegistrationDraft] = useState<RegistrationDraft | null>(null);
  const [preAuthSetup, setPreAuthSetup] = useState(false);

  const toastTimerRef = useRef<number | null>(null);
  const userRef = useRef<PublicUser | null>(null);
  userRef.current = user;

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      window.localStorage.setItem('shopiq.theme', dark ? 'dark' : 'light');
    } catch {
      // Ignore storage restrictions
    }
  }, [dark]);

  useEffect(() => {
    applyLanguage(language);
  }, [language]);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast('');
      toastTimerRef.current = null;
    }, 3600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const activeWorkspace = useMemo(() => {
    if (!businesses.length) return null;
    return (
      businesses.find((b) => b.profile.id === activeBusinessId) || businesses[0]
    );
  }, [businesses, activeBusinessId]);

  const lowStockProducts = useMemo(() => {
    if (!activeWorkspace) return [];
    return activeWorkspace.products.filter((p) => p.stock <= p.reorder);
  }, [activeWorkspace]);

  const overdueInvoices = useMemo(() => {
    if (!activeWorkspace) return [];
    const today = todayIso(0);
    return activeWorkspace.invoices.filter(
      (inv) =>
        !NON_STOCK_DOC_TYPES.includes(inv.type) &&
        inv.total - inv.paid > 0 &&
        (inv.status === 'Overdue' || (inv.dueDate && inv.dueDate < today)),
    );
  }, [activeWorkspace]);

  const handleNavigate = useCallback(
    (next: ViewId) => {
      if (next === view) return;
      setHistory((prev) => [...prev, view]);
      setView(next);
      window.scrollTo({ top: 0 });
    },
    [view],
  );

  const handleGoBack = useCallback(() => {
    if (previewInvoice) {
      setPreviewInvoice(null);
      return;
    }
    if (addBizOpen) {
      setAddBizOpen(false);
      return;
    }
    setHistory((prev) => {
      if (prev.length === 0) {
        setView('dashboard');
        window.scrollTo({ top: 0 });
        return prev;
      }
      const previous = prev[prev.length - 1];
      setView(previous);
      window.scrollTo({ top: 0 });
      return prev.slice(0, -1);
    });
  }, [previewInvoice, addBizOpen]);

  const goBackRef = useRef(handleGoBack);
  goBackRef.current = handleGoBack;

  useEffect(() => {
    if (user) {
      try {
        window.history.pushState({ ledgerflow: true }, '');
      } catch {
        // Ignore history restrictions in sandboxed environments
      }
    }
  }, [user]);

  useEffect(() => {
    const onPopState = () => {
      try {
        window.history.pushState({ ledgerflow: true }, '');
      } catch {
        // Ignore
      }
      if (userRef.current) {
        goBackRef.current();
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const handleAuthenticated = (payload: {
    token: string;
    role: RoleName;
    user: PublicUser;
    businesses: BusinessWorkspace[];
    toast?: string;
  }) => {
    setSessionToken(payload.token);
    persistActiveRole(payload.role);
    setActiveRole(payload.role);
    setUser(payload.user);
    setBusinesses(payload.businesses);
    setActiveBusinessId(payload.businesses[0]?.profile.id ?? null);
    setView('dashboard');
    setHistory([]);
    setPreAuthSetup(false);
    if (payload.toast) {
      notify(payload.toast);
    }
  };

  const handleRegistrationDraft = (draft: RegistrationDraft) => {
    setRegistrationDraft(draft);
  };

  const handleDraftChange = (patch: Partial<RegistrationDraft>) => {
    setRegistrationDraft((prev) => ({
      ...(prev ?? {
        name: '',
        businessName: '',
        mobile: '',
        email: '',
        address: '',
        state: DEFAULT_REGISTRATION_STATE,
        currency: DEFAULT_REGISTRATION_CURRENCY,
      }),
      ...patch,
    }));
  };

  const handleContinueToSetup = () => {
    setPreAuthSetup(true);
  };

  const handleBackToRegistration = () => {
    setSessionToken(null);
    setPreAuthSetup(false);
    setAuthTab('signup');
    setUser(null);
    setBusinesses([]);
    setActiveBusinessId(null);
    setHistory([]);
    setView('dashboard');
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // Clear local state regardless of network result
    }
    setSessionToken(null);
    setUser(null);
    setBusinesses([]);
    setActiveBusinessId(null);
    setPreviewInvoice(null);
    setAddBizOpen(false);
    setHistory([]);
    setView('dashboard');
    setPreAuthSetup(false);
    setAuthTab('login');
    setRegistrationDraft(null);
  };

  const handleRoleChange = (role: RoleName) => {
    persistActiveRole(role);
    setActiveRole(role);
    notify(`Active role switched to ${role}`);
  };

  const handleUpdateWorkspace = (updated: BusinessWorkspace) => {
    setBusinesses((prev) => {
      const exists = prev.some((b) => b.profile.id === updated.profile.id);
      if (!exists) return [...prev, updated];
      return prev.map((b) => (b.profile.id === updated.profile.id ? updated : b));
    });
  };

  const handleSwitchBusiness = async (bizId: number) => {
    setActiveBusinessId(bizId);
    setPreviewInvoice(null);
    window.scrollTo({ top: 0 });
    try {
      const res = await api.getBusiness(bizId);
      handleUpdateWorkspace(res.business);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not refresh workspace');
    }
  };

  const handleBusinessCreated = (biz: BusinessWorkspace) => {
    setBusinesses((prev) => [...prev, biz]);
    setActiveBusinessId(biz.profile.id);
    setAddBizOpen(false);
    setHistory([]);
    setView('dashboard');
  };

  if (!user && preAuthSetup && registrationDraft) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
        <OnboardingWizard
          accountSetup
          initialBrandName={registrationDraft.businessName}
          initialOwner={registrationDraft.name}
          initialPhone={registrationDraft.mobile}
          initialEmail={registrationDraft.email}
          initialAddress={registrationDraft.address}
          initialState={registrationDraft.state}
          initialCurrency={registrationDraft.currency}
          initialPassword={registrationDraft.password || ''}
          initialConfirm={registrationDraft.confirm || ''}
          dark={dark}
          onToggleDark={() => setDark((d) => !d)}
          onBackToRegistration={handleBackToRegistration}
          onDraftChange={handleDraftChange}
          onAuthenticated={handleAuthenticated}
          onCreated={handleBusinessCreated}
          notify={notify}
        />
        {toast && (
          <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-semibold shadow-lg">
            {toast}
          </div>
        )}
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        dark={dark}
        onToggleDark={() => setDark((d) => !d)}
        language={language}
        onLanguageChange={setLanguage}
        initialTab={authTab}
        initialRegistration={registrationDraft ?? undefined}
        onRegistrationDraft={handleRegistrationDraft}
        onContinueToSetup={handleContinueToSetup}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  if (!activeWorkspace) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
        <OnboardingWizard
          initialBrandName={user.businessName}
          initialOwner={user.name}
          initialPhone={user.mobile}
          initialEmail={user.email}
          dark={dark}
          onToggleDark={() => setDark((d) => !d)}
          onCreated={handleBusinessCreated}
          notify={notify}
        />
        {toast && (
          <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-semibold shadow-lg">
            {toast}
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      <LayoutShell
        dark={dark}
        onToggleDark={() => setDark((d) => !d)}
        language={language}
        onLanguageChange={setLanguage}
        user={user}
        activeRole={activeRole}
        onChangeRole={handleRoleChange}
        businesses={businesses}
        activeWorkspace={activeWorkspace}
        onSwitchBusiness={handleSwitchBusiness}
        onOpenAddBusiness={() => setAddBizOpen(true)}
        onLogout={handleLogout}
        view={view}
        canGoBack={history.length > 0 || view !== 'dashboard'}
        onNavigate={handleNavigate}
        onGoBack={handleGoBack}
        onPreviewInvoice={setPreviewInvoice}
        lowStockProducts={lowStockProducts}
        overdueInvoices={overdueInvoices}
        toast={toast}
      >
        {view === 'dashboard' && (
          <DashboardView
            workspace={activeWorkspace}
            onNavigate={handleNavigate}
            onPreviewInvoice={setPreviewInvoice}
          />
        )}

        {view === 'billing' && (
          <BillingView
            workspace={activeWorkspace}
            activeRole={activeRole}
            onUpdateWorkspace={handleUpdateWorkspace}
            onPreviewInvoice={setPreviewInvoice}
            notify={notify}
            cashierName={user.name}
            onNavigate={handleNavigate}
          />
        )}

        {view === 'manual-billing' && (
          <ManualBillingView
            workspace={activeWorkspace}
            activeRole={activeRole}
            onPreviewInvoice={setPreviewInvoice}
            notify={notify}
            cashierName={user.name}
          />
        )}

        {view === 'quotations' && (
          <QuotationsView
            workspace={activeWorkspace}
            activeRole={activeRole}
            onUpdateWorkspace={handleUpdateWorkspace}
            onNavigate={handleNavigate}
            onPreviewInvoice={setPreviewInvoice}
            notify={notify}
          />
        )}

        {view === 'automated' && (
          <AutomatedInvoicingView
            workspace={activeWorkspace}
            activeRole={activeRole}
            onUpdateWorkspace={handleUpdateWorkspace}
            onPreviewInvoice={setPreviewInvoice}
            notify={notify}
          />
        )}

        {view === 'payments' && (
          <PaymentsView
            workspace={activeWorkspace}
            activeRole={activeRole}
            onUpdateWorkspace={handleUpdateWorkspace}
            onPreviewInvoice={setPreviewInvoice}
            notify={notify}
          />
        )}

        {view === 'inventory' && (
          <InventoryView
            workspace={activeWorkspace}
            activeRole={activeRole}
            onUpdateWorkspace={handleUpdateWorkspace}
            notify={notify}
          />
        )}

        {view === 'purchase' && (
          <PurchasesView
            workspace={activeWorkspace}
            activeRole={activeRole}
            onUpdateWorkspace={handleUpdateWorkspace}
            notify={notify}
          />
        )}

        {view === 'customers' && (
          <CustomersView
            workspace={activeWorkspace}
            activeRole={activeRole}
            onUpdateWorkspace={handleUpdateWorkspace}
            notify={notify}
          />
        )}

        {view === 'finance' && (
          <FinanceView
            workspace={activeWorkspace}
            activeRole={activeRole}
            onUpdateWorkspace={handleUpdateWorkspace}
            notify={notify}
          />
        )}

        {view === 'ai' && <AICopilotView workspace={activeWorkspace} />}

        {view === 'hardware' && (
          <HardwareView
            workspace={activeWorkspace}
            activeRole={activeRole}
            onUpdateWorkspace={handleUpdateWorkspace}
            notify={notify}
            onNavigate={handleNavigate}
          />
        )}

        {view === 'diagnostics' && (
          <DiagnosticsView
            workspace={activeWorkspace}
            notify={notify}
            onNavigate={handleNavigate}
          />
        )}

        {view === 'gst' && (
          <GstReportsView workspace={activeWorkspace} activeRole={activeRole} />
        )}

        {view === 'settings' && (
          <SettingsView
            user={user}
            workspace={activeWorkspace}
            activeRole={activeRole}
            onUpdateUser={setUser}
            onUpdateWorkspace={handleUpdateWorkspace}
            onOpenAddBusiness={() => setAddBizOpen(true)}
            notify={notify}
          />
        )}
      </LayoutShell>

      {addBizOpen && (
        <OnboardingWizard
          modal
          initialOwner={user.name}
          initialPhone={user.mobile}
          initialEmail={user.email}
          dark={dark}
          onToggleDark={() => setDark((d) => !d)}
          onClose={() => setAddBizOpen(false)}
          onCreated={handleBusinessCreated}
          notify={notify}
        />
      )}

      {previewInvoice && (
        <InvoicePreviewModal
          invoice={previewInvoice}
          products={activeWorkspace.products}
          business={activeWorkspace.profile}
          cashierName={user.name}
          onClose={() => setPreviewInvoice(null)}
          notify={notify}
        />
      )}
    </>
  );
}
