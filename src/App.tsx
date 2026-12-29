import React, { useState, useEffect, useCallback } from 'react';
import { apiFetch, setAuthToken, setUnauthorizedHandler } from './api';
import type { AuthUser, CategorySlug, NavPage } from './types';
import { AuthScreen } from './components/AuthScreen';
import { Layout } from './components/Layout';
import { DashboardView } from './components/DashboardView';
import { InventoryModuleView } from './components/InventoryModuleView';
import { StockInView, StockOutView, IssueReturnView, SuppliersView } from './components/OperationsViews';
import { ReportsView } from './components/ReportsView';
import { ImportView, BackupView, StaffView, SettingsView } from './components/AdminViews';
import { ToastBanner } from './components/SharedUI';

const CATEGORY_PAGES: CategorySlug[] = [
  'equipment',
  'chemicals',
  'glassware',
  'specimens',
  'slides',
  'charts',
  'consumables',
  'others',
];

export default function App() {
  const [checking, setChecking] = useState(true);
  const [bootstrapped, setBootstrapped] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [activePage, setActivePage] = useState<NavPage>('dashboard');
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);

  const notify = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    setToast({ type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuthToken(null);
      setUser(null);
      setToast({ type: 'info', message: 'Your session expired. Please sign in again.' });
    });

    apiFetch<{ bootstrapped: boolean }>('/api/auth/status')
      .then((res) => setBootstrapped(res.bootstrapped))
      .catch(() => setBootstrapped(true))
      .finally(() => setChecking(false));
  }, []);

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // clear local session regardless
    }
    setAuthToken(null);
    setUser(null);
    setActivePage('dashboard');
  };

  if (checking) {
    return (
      <div className="min-h-screen bg-[#F4F6F9] flex items-center justify-center">
        <div className="text-center">
          <p className="text-sm font-semibold text-[#0F294A]">Zoology Laboratory Inventory Management System</p>
          <p className="text-xs text-slate-500 mt-1">Connecting to department database...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthScreen
          bootstrapped={bootstrapped}
          onBootstrapped={() => setBootstrapped(true)}
          onAuthenticated={(u) => {
            setUser(u);
            setActivePage('dashboard');
          }}
        />
        <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
      </>
    );
  }

  const renderPage = () => {
    if (activePage === 'dashboard') {
      return <DashboardView userName={user.full_name} onNavigate={setActivePage} />;
    }
    if (CATEGORY_PAGES.includes(activePage as CategorySlug)) {
      return <InventoryModuleView categorySlug={activePage as CategorySlug} user={user} notify={notify} />;
    }
    if (activePage === 'stock_in') return <StockInView notify={notify} />;
    if (activePage === 'stock_out') return <StockOutView notify={notify} />;
    if (activePage === 'issue_return') return <IssueReturnView notify={notify} />;
    if (activePage === 'suppliers') return <SuppliersView user={user} notify={notify} />;
    if (activePage === 'reports') return <ReportsView notify={notify} />;
    if (activePage === 'import') return <ImportView notify={notify} />;
    if (activePage === 'backups' && user.role === 'Administrator') return <BackupView notify={notify} />;
    if (activePage === 'staff' && user.role === 'Administrator') return <StaffView notify={notify} />;
    if (activePage === 'settings') return <SettingsView user={user} notify={notify} />;
    return <DashboardView userName={user.full_name} onNavigate={setActivePage} />;
  };

  return (
    <Layout activePage={activePage} user={user} onNavigate={setActivePage} onLogout={handleLogout}>
      {renderPage()}
      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
    </Layout>
  );
}
