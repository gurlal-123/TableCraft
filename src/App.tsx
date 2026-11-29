import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Bot,
  ChefHat,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Moon,
  Package,
  Settings,
  Sun,
  UserCheck,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { registerSW } from 'virtual:pwa-register';
import { AuthGate } from './components/AuthGate';
import { CustomersView } from './components/CustomersView';
import { DashboardView } from './components/DashboardView';
import { InventoryView } from './components/InventoryView';
import { LocalAiView } from './components/LocalAiView';
import { MarketingQrView } from './components/MarketingQrView';
import { OrdersKdsView } from './components/OrdersKdsView';
import { PosView } from './components/PosView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { PublicQrMenuView } from './components/PublicQrMenuView';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { StaffView } from './components/StaffView';
import { t, type LangCode } from './i18n';
import { apiFetch, flushOfflineQueue, getAuthToken, getOfflineQueue, setAuthToken } from './lib/api';
import type { AuthUser, Branch, NavTab } from './types';

interface AuthStatusResponse {
  ownerClaimed: boolean;
  restaurantName: string;
  hostId: string;
  staffList: { id: number; username: string; role: string; label: string; shift: string }[];
}

export default function App() {
  const [darkMode, setDarkMode] = useState(false);
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchId, setBranchId] = useState<number>(1);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [lang, setLang] = useState<LangCode>('en');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [publicQrMode, setPublicQrMode] = useState<{ active: boolean; tableId?: string }>({ active: false });
  const [queuedCount, setQueuedCount] = useState(0);
  const [pairedHostId, setPairedHostId] = useState<string>(() => {
    try {
      return localStorage.getItem('tablecraft_paired_host') || '';
    } catch {
      return '';
    }
  });

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [darkMode]);

  // Register PWA Service Worker & handle QR query parameter
  useEffect(() => {
    try {
      registerSW({ immediate: true });
    } catch {
      // ignore in environments without SW
    }
    const params = new URLSearchParams(window.location.search);
    if (params.get('qr') === '1') {
      setPublicQrMode({ active: true, tableId: params.get('table') || '1' });
    }
    setQueuedCount(getOfflineQueue().length);
    const onOnline = async () => {
      const synced = await flushOfflineQueue();
      if (synced > 0) setQueuedCount(getOfflineQueue().length);
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  // Load initial auth status
  useEffect(() => {
    apiFetch<AuthStatusResponse>('/api/auth/status').then(setAuthStatus).catch(() => {});
  }, []);

  const loadWorkspaceMeta = async () => {
    try {
      const [bRes, sRes] = await Promise.all([
        apiFetch<{ branches: Branch[] }>('/api/branches'),
        apiFetch<{ settings: Record<string, string> }>('/api/settings'),
      ]);
      setBranches(bRes.branches);
      setSettings(sRes.settings);
      if (sRes.settings.language) {
        setLang(sRes.settings.language as LangCode);
      }
    } catch {
      // ignore if token invalid
    }
  };

  useEffect(() => {
    if (!user) return;
    loadWorkspaceMeta();
    const token = getAuthToken();
    if (!token) return;
    const es = new EventSource(`/api/sync/stream?token=${encodeURIComponent(token)}`);
    let timer: ReturnType<typeof setTimeout> | null = null;
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data) as { type?: string };
        if (msg.type === 'sync') {
          if (timer) clearTimeout(timer);
          timer = setTimeout(() => {
            window.dispatchEvent(new CustomEvent('tablecraft:sync'));
            loadWorkspaceMeta();
          }, 200);
        }
      } catch {
        // ignore malformed events
      }
    };
    return () => {
      if (timer) clearTimeout(timer);
      es.close();
    };
  }, [user]);

  const handleSignOut = () => {
    setAuthToken(null);
    setUser(null);
    apiFetch<AuthStatusResponse>('/api/auth/status').then(setAuthStatus).catch(() => {});
  };

  if (publicQrMode.active) {
    return (
      <PublicQrMenuView
        branchId={branchId}
        initialTableId={publicQrMode.tableId}
        onExit={() => setPublicQrMode({ active: false })}
      />
    );
  }

  if (!authStatus) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-500 text-sm">
        Starting TableCraft local workspace...
      </div>
    );
  }

  if (!user) {
    const isDevicePaired = Boolean(authStatus.hostId && pairedHostId === authStatus.hostId);
    return (
      <AuthGate
        ownerClaimed={authStatus.ownerClaimed}
        hostId={authStatus.hostId}
        isDevicePaired={isDevicePaired}
        staffList={authStatus.staffList}
        darkMode={darkMode}
        onToggleDark={() => setDarkMode((d) => !d)}
        onDevicePaired={(hid) => {
          try {
            localStorage.setItem('tablecraft_paired_host', hid);
          } catch {
            // ignore storage errors
          }
          setPairedHostId(hid);
          apiFetch<AuthStatusResponse>('/api/auth/status').then(setAuthStatus).catch(() => {});
        }}
        onUnpairDevice={() => {
          try {
            localStorage.removeItem('tablecraft_paired_host');
          } catch {
            // ignore storage errors
          }
          setPairedHostId('');
        }}
        onAuthenticated={(u) => {
          setUser(u);
          setBranchId(u.branch_id || 1);
          setActiveTab(u.role === 'cashier' ? 'customers' : 'dashboard');
        }}
        onOpenPublicQrMenu={() => setPublicQrMode({ active: true })}
      />
    );
  }

  const currency = settings.currency_symbol || '₹';
  const taxRate = Number(settings.tax_rate || 5);
  const upiId = settings.upi_id || 'tablecraft@okaxis';
  const restaurantName = settings.restaurant_name || authStatus.restaurantName || 'TableCraft Bistro';

  const navItems: { id: NavTab; labelKey: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'dashboard', labelKey: 'dashboard', icon: LayoutDashboard },
    { id: 'pos', labelKey: 'pos', icon: CreditCard },
    { id: 'orders', labelKey: 'orders', icon: ChefHat },
    { id: 'customers', labelKey: 'customers', icon: Users },
    { id: 'inventory', labelKey: 'inventory', icon: Package },
    { id: 'staff', labelKey: 'staff', icon: UserCheck },
    { id: 'marketing', labelKey: 'marketing', icon: Megaphone },
    { id: 'reports', labelKey: 'reports', icon: BarChart3 },
    { id: 'ai', labelKey: 'ai', icon: Bot },
    { id: 'settings', labelKey: 'settings', icon: Settings },
  ];

  const allowedTabs = user.permissions.includes('all')
    ? navItems
    : navItems.filter((item) => user.permissions.includes(item.id) || item.id === 'settings');

  const navigateTo = (tab: NavTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 shrink-0 no-print">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-teal-700 text-white flex items-center justify-center shrink-0">
            <UtensilsCrossed className="w-4 h-4" />
          </div>
          <span className="font-display text-lg font-bold tracking-tight whitespace-nowrap">TableCraft</span>
        </div>

        {/* Branch Selector */}
        {branches.length > 0 && (
          <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800">
            <select
              value={branchId}
              onChange={(e) => setBranchId(Number(e.target.value))}
              aria-label="Select Branch"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-medium focus:outline-none"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code})
                </option>
              ))}
            </select>
          </div>
        )}

        <nav className="flex-1 px-3 py-3 space-y-1 overflow-y-auto">
          {allowedTabs.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => navigateTo(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'bg-teal-700 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{t(lang, item.labelKey)}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <div className="min-w-0">
              <div className="font-semibold capitalize truncate">{user.role}</div>
              <div className="text-slate-500 truncate">{restaurantName}</div>
            </div>
            <button
              onClick={() => setDarkMode((d) => !d)}
              aria-label="Toggle theme"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
          <button
            onClick={handleSignOut}
            className="w-full flex items-center justify-center gap-2 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            {t(lang, 'signOut')}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 pb-16 lg:pb-0">
        {/* Top Bar Contract: Breadcrumb/Title — Actions */}
        <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">{restaurantName}</span>
              <span className="text-slate-400">/</span>
              <span className="text-slate-600 dark:text-slate-400 truncate">
                {t(lang, navItems.find((n) => n.id === activeTab)?.labelKey || 'dashboard')}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton />
            {activeTab !== 'pos' && (
              <button
                onClick={() => navigateTo('pos')}
                className="px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {t(lang, 'newOrder')}
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {activeTab === 'dashboard' && (
            <DashboardView branchId={branchId} currency={currency} onNavigate={navigateTo} />
          )}
          {activeTab === 'pos' && (
            <PosView
              branchId={branchId}
              currency={currency}
              taxRate={taxRate}
              upiId={upiId}
              restaurantName={restaurantName}
            />
          )}
          {activeTab === 'orders' && <OrdersKdsView branchId={branchId} currency={currency} />}
          {activeTab === 'customers' && <CustomersView branchId={branchId} currency={currency} />}
          {activeTab === 'inventory' && <InventoryView branchId={branchId} currency={currency} />}
          {activeTab === 'staff' && (
            <StaffView branchId={branchId} currency={currency} currentRole={user.role} />
          )}
          {activeTab === 'marketing' && (
            <MarketingQrView
              branchId={branchId}
              currency={currency}
              onOpenPublicQrMenu={() => setPublicQrMode({ active: true })}
            />
          )}
          {activeTab === 'reports' && <ReportsView branchId={branchId} currency={currency} />}
          {activeTab === 'ai' && <LocalAiView branchId={branchId} onNavigate={navigateTo} />}
          {activeTab === 'settings' && (
            <SettingsView
              branches={branches}
              currentRole={user.role}
              onSettingsUpdated={loadWorkspaceMeta}
              onLanguageChange={setLang}
            />
          )}
        </main>
      </div>

      {/* Mobile Slide-out Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-72 max-w-[80vw] bg-white dark:bg-slate-900 h-full flex flex-col p-4 z-10">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
              <span className="font-display text-lg font-bold">TableCraft</span>
              <button onClick={() => setMobileMenuOpen(false)} className="p-2 rounded-lg cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 py-3 space-y-1 overflow-y-auto">
              {allowedTabs.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    onClick={() => navigateTo(item.id)}
                    className={`w-full flex items-center gap-3 px-3 py-3 rounded-lg text-sm font-medium cursor-pointer ${
                      activeTab === item.id
                        ? 'bg-teal-700 text-white'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {t(lang, item.labelKey)}
                  </button>
                );
              })}
            </nav>
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <button
                onClick={() => setDarkMode((d) => !d)}
                className="flex-1 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer"
              >
                {darkMode ? 'Light Mode' : 'Dark Mode'}
              </button>
              <button
                onClick={handleSignOut}
                className="flex-1 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer"
              >
                {t(lang, 'signOut')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Touch Bottom Bar (compact <10% viewport height) */}
      <nav className="fixed bottom-0 inset-x-0 z-30 lg:hidden bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-around py-1.5 no-print">
        {(
          [
            { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
            { id: 'pos', label: 'POS', icon: CreditCard },
            { id: 'orders', label: 'Kitchen', icon: ChefHat },
            { id: 'customers', label: 'CRM', icon: Users },
            { id: 'ai', label: 'AI', icon: Bot },
          ] as const
        ).map((m) => {
          const Icon = m.icon;
          const active = activeTab === m.id;
          return (
            <button
              key={m.id}
              onClick={() => navigateTo(m.id)}
              className={`flex flex-col items-center justify-center px-3 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                active ? 'text-teal-700 dark:text-teal-400' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-4 h-4 mb-0.5" />
              {m.label}
            </button>
          );
        })}
      </nav>

      <OfflineIndicator queuedCount={queuedCount} />
    </div>
  );
}
