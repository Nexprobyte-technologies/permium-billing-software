import { useState, type ReactNode } from 'react';
import {
  Activity,
  ArrowLeft,
  Bell,
  Bot,
  ChevronDown,
  ClipboardList,
  CreditCard,
  FileText,
  Globe,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Plus,
  Printer,
  ReceiptText,
  Search,
  Settings,
  ShoppingCart,
  Store,
  Sun,
  TriangleAlert,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { formatINR, ROLE_NAMES } from '../lib/billing';
import { LANDING_LANGUAGES, SHOPIQ_LOGO } from '../lib/brand';
import type {
  BusinessWorkspace,
  Invoice,
  Product,
  PublicUser,
  RoleName,
  ViewId,
} from '../types';

export interface NavItemConfig {
  id: ViewId;
  label: string;
  icon: typeof LayoutDashboard;
  parent?: ViewId;
}

export const NAV_ITEMS: NavItemConfig[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'billing', label: 'Smart Billing / POS', icon: ReceiptText },
  { id: 'manual-billing', label: 'Manual Billing', icon: ClipboardList, parent: 'billing' },
  { id: 'quotations', label: 'Quotations', icon: FileText },
  { id: 'inventory', label: 'Inventory', icon: Package },
  { id: 'purchase', label: 'Purchases', icon: ShoppingCart },
  { id: 'customers', label: 'Customers CRM', icon: Users },
  { id: 'finance', label: 'Finance & Expenses', icon: Wallet },
  { id: 'gst', label: 'GST Reports', icon: Landmark },
  { id: 'ai', label: 'AI Copilot', icon: Bot },
  { id: 'hardware', label: 'Hardware / Devices', icon: Printer },
  { id: 'diagnostics', label: 'Device Diagnostics', icon: Activity },
  { id: 'settings', label: 'Settings & Roles', icon: Settings },
];

interface LayoutShellProps {
  dark: boolean;
  onToggleDark: () => void;
  language: string;
  onLanguageChange: (language: string) => void;
  user: PublicUser;
  activeRole: RoleName;
  onChangeRole: (role: RoleName) => void;
  businesses: BusinessWorkspace[];
  activeWorkspace: BusinessWorkspace;
  onSwitchBusiness: (bizId: number) => void;
  onOpenAddBusiness: () => void;
  onLogout: () => void;
  view: ViewId;
  canGoBack: boolean;
  onNavigate: (view: ViewId) => void;
  onGoBack: () => void;
  onPreviewInvoice: (inv: Invoice) => void;
  lowStockProducts: Product[];
  overdueInvoices: Invoice[];
  toast: string;
  children: ReactNode;
}

export default function LayoutShell({
  dark,
  onToggleDark,
  language,
  onLanguageChange,
  user,
  activeRole,
  onChangeRole,
  businesses,
  activeWorkspace,
  onSwitchBusiness,
  onOpenAddBusiness,
  onLogout,
  view,
  canGoBack,
  onNavigate,
  onGoBack,
  onPreviewInvoice,
  lowStockProducts,
  overdueInvoices,
  toast,
  children,
}: LayoutShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const profile = activeWorkspace.profile;
  const activeNav = NAV_ITEMS.find((n) => n.id === view) || NAV_ITEMS[0];

  const q = searchQuery.trim().toLowerCase();
  const searchResults = q
    ? [
        ...activeWorkspace.products
          .filter((p) => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q))
          .slice(0, 4)
          .map((p) => ({
            key: `p-${p.id}`,
            kind: 'Product',
            label: `${p.name} · stock ${p.stock}`,
            act: () => onNavigate('inventory'),
          })),
        ...activeWorkspace.customers
          .filter((c) => c.name.toLowerCase().includes(q) || c.phone.includes(q))
          .slice(0, 3)
          .map((c) => ({
            key: `c-${c.id}`,
            kind: 'Customer',
            label: c.name,
            act: () => onNavigate('customers'),
          })),
        ...activeWorkspace.invoices
          .filter((inv) => inv.no.toLowerCase().includes(q) || inv.customer.toLowerCase().includes(q))
          .slice(0, 4)
          .map((inv) => ({
            key: `i-${inv.id}`,
            kind: 'Invoice',
            label: `${inv.no} · ${inv.customer} · ${formatINR(inv.total)}`,
            act: () => onPreviewInvoice(inv),
          })),
      ]
    : [];

  const totalAlerts = lowStockProducts.length + overdueInvoices.length;

  const sidebarContent = (
    <div className="flex flex-col h-full glass p-4 overflow-y-auto scrollthin">
      <div className="flex items-center gap-2.5">
        <img
          src={profile.logo || SHOPIQ_LOGO}
          alt={`${profile.brandName} logo`}
          className="w-10 h-10 rounded-xl object-cover shrink-0"
        />
        <div className="min-w-0">
          <div className="font-black text-[20px] leading-none tracking-tight truncate">
            Shop<span className="grad-text">iQ</span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">Nexprobyte</div>
        </div>
      </div>

      <div className="mt-3">
        <label className="lbl" htmlFor="sidebar-biz-select">
          Business
        </label>
        <select
          id="sidebar-biz-select"
          className="input"
          value={profile.id}
          onChange={(e) => {
            onSwitchBusiness(Number(e.target.value));
            setMobileMenuOpen(false);
          }}
        >
          {businesses.map((b) => (
            <option key={b.profile.id} value={b.profile.id}>
              {b.profile.brandName} · {b.profile.state}
              {!b.profile.active ? ' · Inactive' : ''}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => {
            setMobileMenuOpen(false);
            onOpenAddBusiness();
          }}
          className="btn w-full mt-2 !py-2 text-[13px]"
        >
          <Plus size={15} />
          <span>Add New Business</span>
        </button>
      </div>

      <nav className="mt-4 space-y-1 flex-1" aria-label="Primary navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onNavigate(item.id);
                setMobileMenuOpen(false);
              }}
              className={`navitem ${active ? 'active' : ''}`}
              style={item.parent ? { marginLeft: 18 } : undefined}
            >
              <Icon size={item.parent ? 15 : 18} className="shrink-0" />
              <span className={`flex-1 truncate ${item.parent ? 'text-[13px]' : ''}`}>
                {item.label}
              </span>
              {item.id === 'inventory' && lowStockProducts.length > 0 && (
                <span
                  className="ml-auto badge"
                  style={{ background: '#EC4899', color: '#fff' }}
                >
                  {lowStockProducts.length}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="glass-strong p-3 mt-4">
        <div className="flex items-center gap-2 text-[13px] font-bold">
          <Store size={15} color="#F59E0B" /> Business snapshot
        </div>
        <div className="text-[12px] mt-1" style={{ color: 'var(--muted)' }}>
          {activeWorkspace.products.length} Products · {activeWorkspace.customers.length} Customers ·{' '}
          {activeWorkspace.invoices.length} Invoices · {profile.users} users
        </div>
      </div>

      <button
        type="button"
        onClick={onLogout}
        className="btn w-full mt-3 !py-2 text-[13px]"
      >
        <LogOut size={14} />
        <span>Log out</span>
      </button>
    </div>
  );

  return (
    <div className="shell-page min-h-screen">
      <aside className="hidden lg:block fixed left-0 top-0 bottom-0 w-[264px] z-30 p-3">
        {sidebarContent}
      </aside>

      {mobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 overflow-y-auto pt-[max(1rem,var(--safe-area-inset-top))] pb-6"
          style={{ background: 'rgba(3,6,30,.72)', backdropFilter: 'blur(6px)' }}
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="mx-3 glass p-4"
            style={{ background: 'var(--solid)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2 min-w-0">
                <img
                  src={profile.logo || SHOPIQ_LOGO}
                  alt={`${profile.brandName} logo`}
                  className="w-9 h-9 rounded-lg object-cover shrink-0"
                />
                <div className="font-black text-[17px] truncate">
                  Shop<span className="grad-text">iQ</span> · {profile.brandName}
                </div>
              </div>
              <button
                type="button"
                className="btn !p-2 shrink-0"
                aria-label="Close menu"
                onClick={() => setMobileMenuOpen(false)}
              >
                <X size={17} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 mb-2">
              {businesses.map((b) => (
                <button
                  key={b.profile.id}
                  type="button"
                  className="chip justify-center"
                  style={
                    b.profile.id === profile.id
                      ? { borderColor: '#38BDF8' }
                      : undefined
                  }
                  onClick={() => onSwitchBusiness(b.profile.id)}
                >
                  {b.profile.brandName}
                </button>
              ))}
              <button
                type="button"
                className="chip justify-center"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenAddBusiness();
                }}
              >
                <Plus size={14} /> Add New Business
              </button>
            </div>

            <div className="flex items-center gap-2 mb-2">
              <div className="relative flex-1 min-w-0">
                <Globe
                  size={15}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  color="#8B96C4"
                />
                <select
                  aria-label="Language"
                  title="Language"
                  value={language}
                  onChange={(e) => onLanguageChange(e.target.value)}
                  className="input w-full !py-2.5 !pl-8 !pr-2 text-xs font-bold"
                >
                  {LANDING_LANGUAGES.map((item) => (
                    <option key={item.code} value={item.code}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={onToggleDark}
                aria-label="Switch colour theme"
                className="btn !p-2.5 shrink-0"
              >
                {dark ? <Sun size={17} /> : <Moon size={17} />}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`navitem ${view === item.id ? 'active' : ''}`}
                    onClick={() => {
                      onNavigate(item.id);
                      setMobileMenuOpen(false);
                    }}
                  >
                    <Icon size={17} />
                    <span className="text-[13px]">{item.label}</span>
                  </button>
                );
              })}
            </div>

            <button type="button" className="btn w-full mt-3" onClick={onLogout}>
              Log out
            </button>
          </div>
        </div>
      )}

      <div className="lg:pl-[264px] flex flex-col min-h-screen">
        <header
          className="sticky z-20 px-4 sm:px-6 pt-4"
          style={{ top: 'var(--safe-area-inset-top)' }}
        >
          <div
            className="glass flex items-center gap-1.5 sm:gap-2.5 px-2 sm:px-3 py-2.5 max-w-[1440px] mx-auto"
            style={{ background: 'var(--solid)' }}
          >
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="btn !p-2 sm:!p-2.5 lg:hidden"
            >
              <Menu size={18} />
            </button>

            {profile.logo ? (
              <img
                src={profile.logo}
                alt={`${profile.brandName} logo`}
                className="hidden min-[380px]:block w-9 h-9 rounded-lg object-cover lg:hidden shrink-0"
              />
            ) : (
              <span className="hidden min-[380px]:flex w-9 h-9 rounded-lg grad items-center justify-center text-white font-black lg:hidden shrink-0">
                {profile.brandName?.[0] || 'S'}
              </span>
            )}

            <div className="hidden md:flex items-center gap-2 min-w-0">
              <Store size={16} className="shrink-0" color="#38BDF8" />
              <label className="sr-only" htmlFor="topbar-biz">
                Business switcher
              </label>
              <select
                id="topbar-biz"
                className="input !w-auto !py-2 !pr-2 max-w-[190px] truncate"
                value={profile.id}
                onChange={(e) => onSwitchBusiness(Number(e.target.value))}
              >
                {businesses.map((b) => (
                  <option key={b.profile.id} value={b.profile.id}>
                    {b.profile.brandName} · {b.profile.state}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn !p-2.5 shrink-0"
                aria-label="Add new business"
                title="Add new business"
                onClick={onOpenAddBusiness}
              >
                <Plus size={16} />
              </button>
            </div>

            <div className="relative flex-1 min-w-0">
              <Search
                size={16}
                className="absolute left-3 top-1/2 -translate-y-1/2"
                color="#8B96C4"
              />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search products, customers, invoices…"
                aria-label="Global search"
                className="input !pl-9 !py-2.5"
              />
              {searchQuery.trim() && (
                <div
                  className="absolute left-0 right-0 top-full mt-2 glass p-2 z-30"
                  style={{ background: 'var(--solid)', boxShadow: '0 24px 50px rgba(0,0,0,.4)' }}
                >
                  {searchResults.length === 0 ? (
                    <div className="p-3 text-sm" style={{ color: 'var(--muted)' }}>
                      No matches for “{searchQuery}”.
                    </div>
                  ) : (
                    searchResults.map((res) => (
                      <button
                        key={res.key}
                        type="button"
                        onClick={() => {
                          res.act();
                          setSearchQuery('');
                        }}
                        className="navitem"
                      >
                        <span
                          className="badge"
                          style={{ background: 'rgba(56,189,248,.18)', color: '#38BDF8' }}
                        >
                          {res.kind}
                        </span>
                        <span className="[overflow-wrap:anywhere]">{res.label}</span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => onNavigate('billing')}
              className="btn btn-grad hidden sm:inline-flex !py-2.5"
            >
              <Plus size={16} />
              <span>New Bill</span>
            </button>

            <div className="relative hidden sm:flex items-center">
              <Globe
                size={15}
                className="absolute left-2.5 pointer-events-none"
                color="#8B96C4"
              />
              <select
                aria-label="Language"
                title="Language"
                value={language}
                onChange={(e) => onLanguageChange(e.target.value)}
                className="input !w-auto !py-2.5 !pl-8 !pr-2 text-xs font-bold"
              >
                {LANDING_LANGUAGES.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={onToggleDark}
              aria-label="Switch colour theme"
              className="btn !p-2 sm:!p-2.5"
            >
              {dark ? <Sun size={17} /> : <Moon size={17} />}
            </button>

            <div className="relative">
              <button
                type="button"
                aria-label="Notifications"
                onClick={() => {
                  setNotifOpen((o) => !o);
                  setProfileOpen(false);
                }}
                className="btn !p-2 sm:!p-2.5 relative"
              >
                <Bell size={16} />
                {totalAlerts > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {totalAlerts}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 top-full mt-1.5 w-[310px] max-w-[88vw] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg p-3 z-40 space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Workspace Alerts
                  </div>
                  {lowStockProducts.slice(0, 4).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        onNavigate('inventory');
                        setNotifOpen(false);
                      }}
                      className="w-full flex items-start gap-2 p-2 rounded-lg text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <TriangleAlert size={14} className="text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        Low stock: <b>{p.name}</b> · {p.stock} left (reorder at {p.reorder})
                      </span>
                    </button>
                  ))}
                  {overdueInvoices.slice(0, 4).map((inv) => (
                    <button
                      key={inv.id}
                      type="button"
                      onClick={() => {
                        onNavigate('customers');
                        setNotifOpen(false);
                      }}
                      className="w-full flex items-start gap-2 p-2 rounded-lg text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <CreditCard size={14} className="text-rose-600 shrink-0 mt-0.5" />
                      <span>
                        Overdue: <b>{inv.no}</b> ({inv.customer}) · {formatINR(inv.total - inv.paid)}
                      </span>
                    </button>
                  ))}
                  {totalAlerts === 0 && (
                    <div className="text-xs text-slate-500 py-2">No low-stock or overdue invoice alerts.</div>
                  )}
                </div>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                aria-label="Profile menu"
                onClick={() => {
                  setProfileOpen((o) => !o);
                  setNotifOpen(false);
                }}
                className="btn !py-1.5 !px-1.5 sm:!px-2"
              >
                <span className="w-6 h-6 rounded-lg grad text-white text-xs font-bold flex items-center justify-center">
                  {user.email[0]?.toUpperCase() || 'U'}
                </span>
                <span className="hidden md:block text-left leading-tight">
                  <span className="block text-xs font-semibold max-w-[130px] truncate">{user.name}</span>
                  <span className="block text-[10px] text-slate-500">{activeRole}</span>
                </span>
                <ChevronDown size={14} className="text-slate-400 hidden sm:block" />
              </button>

              {profileOpen && (
                <div className="absolute right-0 top-full mt-1.5 w-[210px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg p-1.5 z-40">
                  <div className="px-2 pt-1.5 pb-2">
                    <label className="lbl" htmlFor="profile-role-select">
                      Active Role
                    </label>
                    <select
                      id="profile-role-select"
                      value={activeRole}
                      onChange={(e) => onChangeRole(e.target.value as RoleName)}
                      className="input !py-1.5 text-xs"
                    >
                      {ROLE_NAMES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onNavigate('settings');
                      setProfileOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Settings size={14} />
                    <span>Settings & Roles</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onNavigate('ai');
                      setProfileOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Bot size={14} />
                    <span>AI Copilot</span>
                  </button>
                  <button
                    type="button"
                    onClick={onLogout}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-rose-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <LogOut size={14} />
                    <span>Log out</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 pt-5 pb-24 lg:pb-10">
          {(canGoBack || view !== 'dashboard') && (
            <button
              type="button"
              onClick={onGoBack}
              className="btn !py-2.5 mb-3"
              aria-label="Go back to previous view"
            >
              <ArrowLeft size={14} />
              <span>Back</span>
            </button>
          )}

          <div className="mb-5">
            <h1 className="text-[clamp(24px,4vw,34px)] font-black tracking-tight rise">
              {view === 'dashboard' ? `Good Morning, ${user.name}` : activeNav.label}
            </h1>
            <p className="shell-subtitle text-[13px] mt-1">
              {profile.brandName} · {profile.state} · GSTIN {profile.gstin} · {activeRole} workspace ·{' '}
              {new Date().toLocaleDateString('en-IN', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
              })}
            </p>
          </div>

          {children}
        </main>
      </div>

      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-30 px-3 pb-3">
        <div
          className="glass flex justify-around py-2"
          style={{ background: 'var(--solid)', borderRadius: 22, boxShadow: '0 16px 40px rgba(0,0,0,.35)' }}
        >
          {(
            [
              ['dashboard', LayoutDashboard, 'Home'],
              ['billing', ReceiptText, 'Billing'],
              ['inventory', Package, 'Stock'],
              ['ai', Bot, 'AI'],
              ['customers', Users, 'Customers'],
            ] as const
          ).map(([id, Icon, lbl]) => (
            <button
              key={id}
              type="button"
              onClick={() => onNavigate(id)}
              className="flex flex-col items-center gap-0.5 px-2 py-1 rounded-xl text-[10.5px] font-bold"
              style={{ color: view === id ? '#38BDF8' : 'var(--muted)' }}
            >
              <Icon size={20} />
              {lbl}
            </button>
          ))}
        </div>
      </nav>

      {toast && (
        <div
          role="status"
          className="fixed left-1/2 z-50 px-5 py-3 rounded-2xl text-white text-sm font-bold shadow-2xl grad"
          style={{ bottom: 96, transform: 'translateX(-50%)', maxWidth: '92vw' }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
