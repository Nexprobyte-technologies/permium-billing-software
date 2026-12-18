import { useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  Bell,
  CalendarClock,
  ChevronDown,
  CreditCard,
  FileText,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Plus,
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
}

export const NAV_ITEMS: NavItemConfig[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'billing', label: 'Smart Billing / POS', icon: ReceiptText },
  { id: 'quotations', label: 'Quotations', icon: FileText },
  { id: 'automated', label: 'Automated Invoicing', icon: CalendarClock },
  { id: 'payments', label: 'Payments & Ledger', icon: CreditCard },
  { id: 'inventory', label: 'Inventory', icon: Package },
  { id: 'purchase', label: 'Purchases', icon: ShoppingCart },
  { id: 'customers', label: 'Customers CRM', icon: Users },
  { id: 'finance', label: 'Finance & Expenses', icon: Wallet },
  { id: 'gst', label: 'GST Reports', icon: Landmark },
  { id: 'settings', label: 'Settings & Roles', icon: Settings },
];

interface LayoutShellProps {
  dark: boolean;
  onToggleDark: () => void;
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
  const perms = profile.rolePermissions?.[activeRole];

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 p-4 overflow-y-auto scrollthin">
      <div className="flex items-center gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
        {profile.logo ? (
          <img
            src={profile.logo}
            alt={`${profile.brandName} logo`}
            className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
          />
        ) : (
          <div className="w-10 h-10 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-base shrink-0">
            {profile.brandName[0]?.toUpperCase() || 'P'}
          </div>
        )}
        <div className="min-w-0">
          <div className="font-bold text-base tracking-tight text-slate-900 dark:text-slate-100 truncate">
            Permium
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 truncate">{profile.brandName}</div>
        </div>
      </div>

      <div className="mt-4 space-y-2">
        <div>
          <label
            htmlFor="sidebar-biz-select"
            className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1"
          >
            Business Workspace
          </label>
          <select
            id="sidebar-biz-select"
            value={profile.id}
            onChange={(e) => {
              onSwitchBusiness(Number(e.target.value));
              setMobileMenuOpen(false);
            }}
            className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium outline-none focus:border-blue-600"
          >
            {businesses.map((b) => (
              <option key={b.profile.id} value={b.profile.id}>
                {b.profile.brandName} ({b.profile.taxMode}){!b.profile.active ? ' · Inactive' : ''}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => {
            setMobileMenuOpen(false);
            onOpenAddBusiness();
          }}
          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <Plus size={14} />
          <span>Add New Business</span>
        </button>

        <div>
          <label
            htmlFor="sidebar-role-select"
            className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1"
          >
            Active Role
          </label>
          <select
            id="sidebar-role-select"
            value={activeRole}
            onChange={(e) => onChangeRole(e.target.value as RoleName)}
            className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium outline-none focus:border-blue-600"
          >
            {ROLE_NAMES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>
      </div>

      <nav className="mt-5 space-y-1 flex-1" aria-label="Primary navigation">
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
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors text-left ${
                active
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Icon size={17} className="shrink-0" />
              <span className="flex-1 truncate">{item.label}</span>
              {item.id === 'inventory' && lowStockProducts.length > 0 && (
                <span
                  className={`text-[11px] font-semibold tabular-nums ${
                    active ? 'text-white' : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {lowStockProducts.length}
                </span>
              )}
              {item.id === 'payments' && overdueInvoices.length > 0 && (
                <span
                  className={`text-[11px] font-semibold tabular-nums ${
                    active ? 'text-white' : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {overdueInvoices.length}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
        <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
          <div>{user.email}</div>
          <div className="truncate">
            Role: <span className="font-semibold text-slate-700 dark:text-slate-200">{activeRole}</span>
            {perms && !perms.createBills ? ' · Read-only billing' : ''}
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <LogOut size={14} />
          <span>Log out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <aside className="hidden lg:block fixed left-0 top-0 bottom-0 w-[260px] z-30">
        {sidebarContent}
      </aside>

      {mobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-slate-950/60 flex"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="w-[280px] max-w-[85vw] h-full relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation"
              className="absolute right-3 top-3 p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <X size={16} />
            </button>
            {sidebarContent}
          </div>
        </div>
      )}

      <div className="lg:pl-[260px] flex flex-col min-h-screen">
        <header className="sticky top-0 z-20 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-3">
          <div className="max-w-[1440px] mx-auto flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu size={18} />
            </button>

            <div className="hidden md:flex items-center gap-2">
              <Store size={16} className="text-blue-600 dark:text-blue-400 shrink-0" />
              <select
                aria-label="Switch business"
                value={profile.id}
                onChange={(e) => onSwitchBusiness(Number(e.target.value))}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium max-w-[180px]"
              >
                {businesses.map((b) => (
                  <option key={b.profile.id} value={b.profile.id}>
                    {b.profile.brandName}
                  </option>
                ))}
              </select>
            </div>

            <div className="relative flex-1 min-w-[200px]">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search products, customers, invoices..."
                aria-label="Global search"
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm outline-none focus:border-blue-600"
              />
              {searchQuery.trim() && (
                <div className="absolute left-0 right-0 top-full mt-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg p-1.5 z-40">
                  {searchResults.length === 0 ? (
                    <div className="p-3 text-xs text-slate-500">No matches for "{searchQuery}".</div>
                  ) : (
                    searchResults.map((res) => (
                      <button
                        key={res.key}
                        type="button"
                        onClick={() => {
                          res.act();
                          setSearchQuery('');
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <span className="font-semibold text-blue-600 dark:text-blue-400 w-16 shrink-0">
                          {res.kind}
                        </span>
                        <span className="truncate text-slate-800 dark:text-slate-200">{res.label}</span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => onNavigate('billing')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
            >
              <Plus size={15} />
              <span>New Bill</span>
            </button>

            <button
              type="button"
              onClick={onToggleDark}
              aria-label="Switch colour theme"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {dark ? <Sun size={16} /> : <Moon size={16} />}
            </button>

            <div className="relative">
              <button
                type="button"
                aria-label="Notifications"
                onClick={() => {
                  setNotifOpen((o) => !o);
                  setProfileOpen(false);
                }}
                className="relative p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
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
                        onNavigate('payments');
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
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <span className="w-6 h-6 rounded bg-blue-600 text-white text-xs font-bold flex items-center justify-center">
                  {user.email[0]?.toUpperCase() || 'U'}
                </span>
                <span className="hidden md:block text-left leading-tight">
                  <span className="block text-xs font-semibold max-w-[130px] truncate">{user.name}</span>
                  <span className="block text-[10px] text-slate-500">{activeRole}</span>
                </span>
                <ChevronDown size={14} className="text-slate-400" />
              </button>

              {profileOpen && (
                <div className="absolute right-0 top-full mt-1.5 w-[210px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg p-1.5 z-40">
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
                      onNavigate('automated');
                      setProfileOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <CalendarClock size={14} />
                    <span>Automated Invoicing</span>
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 mb-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ArrowLeft size={14} />
              <span>Back</span>
            </button>
          )}

          <div className="mb-5">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {activeNav.label}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {profile.brandName} · {profile.state} · GSTIN {profile.gstin} · {activeRole} workspace
            </p>
          </div>

          {children}
        </main>
      </div>

      <nav
        aria-label="Mobile quick navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-2 py-2 flex justify-around"
      >
        {(
          [
            ['dashboard', LayoutDashboard, 'Home'],
            ['billing', ReceiptText, 'Billing'],
            ['automated', CalendarClock, 'Auto'],
            ['payments', CreditCard, 'Payments'],
            ['inventory', Package, 'Stock'],
          ] as const
        ).map(([id, Icon, lbl]) => (
          <button
            key={id}
            type="button"
            onClick={() => onNavigate(id)}
            className={`flex flex-col items-center gap-0.5 px-2 py-1 text-[11px] font-medium ${
              view === id ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Icon size={18} />
            <span>{lbl}</span>
          </button>
        ))}
      </nav>

      {toast && (
        <div
          role="status"
          className="fixed left-1/2 -translate-x-1/2 bottom-20 lg:bottom-6 z-50 px-4 py-2.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold shadow-lg max-w-[92vw] text-center"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
