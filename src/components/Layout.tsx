import React, { useState } from 'react';
import {
  LayoutDashboard,
  Microscope,
  FlaskConical,
  TestTubes,
  Bug,
  Layers,
  BookOpenCheck,
  PackagePlus,
  PackageMinus,
  ArrowLeftRight,
  Truck,
  FileBarChart2,
  LogOut,
  Menu,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  Download,
  SlidersHorizontal,
  Users,
  DatabaseBackup,
  FileSpreadsheet,
  Boxes,
  FolderArchive,
} from 'lucide-react';
import type { AuthUser, NavPage } from '../types';

// Exact 13 required sidebar entries in exact order
const SIDEBAR_ITEMS: Array<{ id: NavPage | 'logout'; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'equipment', label: 'Equipment Management', icon: Microscope },
  { id: 'chemicals', label: 'Chemicals Management', icon: FlaskConical },
  { id: 'glassware', label: 'Glassware Management', icon: TestTubes },
  { id: 'specimens', label: 'Specimen Management', icon: Bug },
  { id: 'slides', label: 'Slide Management', icon: Layers },
  { id: 'charts', label: 'Chart Management', icon: BookOpenCheck },
  { id: 'stock_in', label: 'Stock In', icon: PackagePlus },
  { id: 'stock_out', label: 'Stock Out', icon: PackageMinus },
  { id: 'issue_return', label: 'Issue & Return', icon: ArrowLeftRight },
  { id: 'suppliers', label: 'Supplier Management', icon: Truck },
  { id: 'reports', label: 'Reports', icon: FileBarChart2 },
  { id: 'logout', label: 'Logout', icon: LogOut },
];

const PAGE_LABELS: Record<NavPage, string> = {
  dashboard: 'Dashboard',
  equipment: 'Equipment Management',
  chemicals: 'Chemicals Management',
  glassware: 'Glassware Management',
  specimens: 'Specimen Management',
  slides: 'Slide Management',
  charts: 'Chart Management',
  consumables: 'Laboratory Consumables',
  others: 'Other Materials',
  stock_in: 'Stock In',
  stock_out: 'Stock Out',
  issue_return: 'Issue & Return',
  suppliers: 'Supplier Management',
  reports: 'Reports',
  import: 'Data Import & Migration',
  backups: 'Backup & Restore',
  staff: 'Staff Management',
  settings: 'System Settings',
};

export function Layout({
  activePage,
  user,
  onNavigate,
  onLogout,
  children,
}: {
  activePage: NavPage;
  user: AuthUser;
  onNavigate: (page: NavPage) => void;
  onLogout: () => void;
  children: React.ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);

  const handleSelect = (id: NavPage | 'logout') => {
    setMobileOpen(false);
    setToolsOpen(false);
    if (id === 'logout') {
      onLogout();
    } else {
      onNavigate(id);
    }
  };

  const renderNavContent = (isMobile: boolean) => (
    <div className="flex flex-col h-full">
      {/* Brand header */}
      <div className="flex items-center justify-between gap-2 px-4 h-16 border-b border-white/10 shrink-0">
        {(!collapsed || isMobile) && (
          <div className="min-w-0">
            <p className="text-sm font-bold text-white truncate">Zoology Lab</p>
            <p className="text-[11px] text-slate-300 truncate">GAC Salem – 7</p>
          </div>
        )}
        {isMobile ? (
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
            className="p-1.5 rounded text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-1.5 rounded text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer mx-auto"
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        )}
      </div>

      {/* Exact 13-entry sidebar navigation */}
      <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-0.5" aria-label="Primary Sidebar Navigation">
        {SIDEBAR_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = item.id !== 'logout' && activePage === item.id;
          const isLogout = item.id === 'logout';
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              title={collapsed && !isMobile ? item.label : undefined}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors cursor-pointer ${
                isLogout
                  ? 'text-slate-300 hover:bg-red-500/20 hover:text-white mt-2 border-t border-white/10 pt-3 rounded-none'
                  : isActive
                    ? 'bg-[#1D5EA8] text-white'
                    : 'text-slate-200 hover:bg-white/10 hover:text-white'
              } ${collapsed && !isMobile ? 'justify-center px-2' : ''}`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {(!collapsed || isMobile) && <span className="truncate whitespace-nowrap">{item.label}</span>}
            </button>
          );
        })}
      </nav>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F4F6F9]">
      {/* Desktop sidebar */}
      <aside
        className={`hidden lg:flex flex-col bg-[#0F294A] text-white shrink-0 transition-[width] duration-150 no-print ${
          collapsed ? 'w-[68px]' : 'w-64'
        }`}
      >
        <div className="sticky top-0 h-screen flex flex-col">{renderNavContent(false)}</div>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden no-print">
          <div className="fixed inset-0 bg-slate-900/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-64 max-w-[82vw] bg-[#0F294A] text-white h-full shadow-xl">
            {renderNavContent(true)}
          </aside>
        </div>
      )}

      {/* Main area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean single-row top header */}
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-2 -ml-2 rounded-md text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-500 truncate">
                <span className="hidden sm:inline">Department of Zoology</span>
                <span className="hidden sm:inline" aria-hidden="true">/</span>
                <span className="font-semibold text-[#0F294A] truncate">{PAGE_LABELS[activePage]}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="relative">
              <button
                type="button"
                onClick={() => setToolsOpen(!toolsOpen)}
                className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Boxes className="w-3.5 h-3.5 text-[#1D5EA8]" />
                <span className="hidden sm:inline">Catalogue &amp; Tools</span>
                <span className="sm:hidden">Tools</span>
              </button>

              {toolsOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setToolsOpen(false)} />
                  <div className="absolute right-0 mt-2 w-64 bg-white border border-slate-200 rounded-lg shadow-lg z-50 py-1.5">
                    <p className="px-3 py-1 text-[11px] font-semibold text-slate-400">Additional Categories</p>
                    <button
                      type="button"
                      onClick={() => handleSelect('consumables')}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 cursor-pointer text-left"
                    >
                      <Boxes className="w-4 h-4 text-slate-500" />
                      Laboratory Consumables
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelect('others')}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 cursor-pointer text-left"
                    >
                      <FolderArchive className="w-4 h-4 text-slate-500" />
                      Other Materials
                    </button>
                    <div className="my-1 border-t border-slate-100" />
                    <p className="px-3 py-1 text-[11px] font-semibold text-slate-400">Utilities &amp; Administration</p>
                    <button
                      type="button"
                      onClick={() => handleSelect('import')}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 cursor-pointer text-left"
                    >
                      <FileSpreadsheet className="w-4 h-4 text-slate-500" />
                      Import CSV / Excel
                    </button>
                    {user.role === 'Administrator' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleSelect('staff')}
                          className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 cursor-pointer text-left"
                        >
                          <Users className="w-4 h-4 text-slate-500" />
                          Staff Management
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSelect('backups')}
                          className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 cursor-pointer text-left"
                        >
                          <DatabaseBackup className="w-4 h-4 text-slate-500" />
                          Backup &amp; Restore
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => handleSelect('settings')}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 cursor-pointer text-left"
                    >
                      <SlidersHorizontal className="w-4 h-4 text-slate-500" />
                      Settings &amp; Password
                    </button>
                    <div className="my-1 border-t border-slate-100" />
                    <a
                      href="/api/export/python-bundle"
                      onClick={() => setToolsOpen(false)}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium text-[#1D5EA8] hover:bg-blue-50 text-left"
                    >
                      <Download className="w-4 h-4" />
                      Download Flask Desktop ZIP
                    </a>
                  </div>
                </>
              )}
            </div>

            <div className="hidden md:flex items-center gap-2 text-xs text-slate-600 whitespace-nowrap pl-2 border-l border-slate-200">
              <span className="font-semibold text-[#0F294A]">{user.full_name}</span>
              <span aria-hidden="true">·</span>
              <span>{user.role}</span>
            </div>
          </div>
        </header>

        {/* Page body */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto print-full">{children}</main>

        {/* Footer */}
        <footer className="bg-white border-t border-slate-200 px-4 sm:px-6 py-3.5 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2 no-print">
          <span>
            Developed by <strong className="text-slate-700">Periyasamy M.</strong> · Computer Science Department · Government Arts College, Salem – 7
          </span>
          <span>Department of Zoology</span>
        </footer>
      </div>
    </div>
  );
}
