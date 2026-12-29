import React, { useState, useEffect, useRef } from 'react';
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
  SlidersHorizontal,
  Users,
  DatabaseBackup,
  FileSpreadsheet,
  Boxes,
  FolderArchive,
  LayoutGrid,
  ChevronDown,
  ChevronRight,
  Check,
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

const DROPDOWN_PAGES: NavPage[] = ['consumables', 'others', 'import', 'staff', 'backups', 'settings'];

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
  import: 'Import CSV / Excel',
  backups: 'Backup & Restore',
  staff: 'Staff Management',
  settings: 'Settings & Password',
};

interface DropdownItem {
  id: NavPage;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
}

const CATEGORY_DROPDOWN_ITEMS: DropdownItem[] = [
  {
    id: 'consumables',
    label: 'Laboratory Consumables',
    description: 'Gloves, filter paper, stains & disposables',
    icon: Boxes,
  },
  {
    id: 'others',
    label: 'Other Materials',
    description: 'Miscellaneous laboratory supplies',
    icon: FolderArchive,
  },
];

const ADMIN_DROPDOWN_ITEMS: DropdownItem[] = [
  {
    id: 'import',
    label: 'Import CSV / Excel',
    description: 'Bulk upload inventory spreadsheets',
    icon: FileSpreadsheet,
  },
  {
    id: 'staff',
    label: 'Staff Management',
    description: 'Accounts, roles & access activity',
    icon: Users,
    adminOnly: true,
  },
  {
    id: 'backups',
    label: 'Backup & Restore',
    description: 'Create, download & restore backups',
    icon: DatabaseBackup,
    adminOnly: true,
  },
  {
    id: 'settings',
    label: 'Settings & Password',
    description: 'Department details & account security',
    icon: SlidersHorizontal,
  },
];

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
  const dropdownRef = useRef<HTMLDivElement>(null);

  const isDropdownPageActive = DROPDOWN_PAGES.includes(activePage);
  const visibleAdminItems = ADMIN_DROPDOWN_ITEMS.filter(
    (item) => !item.adminOnly || user.role === 'Administrator'
  );

  useEffect(() => {
    if (!toolsOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setToolsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setToolsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [toolsOpen]);

  const handleSelect = (id: NavPage | 'logout') => {
    setMobileOpen(false);
    setToolsOpen(false);
    if (id === 'logout') {
      onLogout();
    } else {
      onNavigate(id);
    }
  };

  const renderDropdownItem = (item: DropdownItem) => {
    const Icon = item.icon;
    const isActive = activePage === item.id;
    return (
      <button
        key={item.id}
        type="button"
        role="menuitem"
        aria-current={isActive ? 'page' : undefined}
        onClick={() => handleSelect(item.id)}
        className={`group w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1D5EA8] ${
          isActive
            ? 'bg-[#0F294A]/[0.06] text-[#0F294A]'
            : 'text-slate-700 hover:bg-slate-50 hover:text-[#0F294A]'
        }`}
      >
        <span
          className={`w-8 h-8 rounded-md flex items-center justify-center shrink-0 border transition-colors ${
            isActive
              ? 'bg-[#1D5EA8] border-[#1D5EA8] text-white'
              : 'bg-slate-50 border-slate-200/80 text-slate-600 group-hover:bg-white group-hover:border-slate-300 group-hover:text-[#1D5EA8]'
          }`}
        >
          <Icon className="w-4 h-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block text-[13px] leading-snug truncate ${isActive ? 'font-semibold text-[#0F294A]' : 'font-medium text-slate-800 group-hover:text-[#0F294A]'}`}>
            {item.label}
          </span>
          <span className="block text-[11px] leading-snug text-slate-500 truncate mt-0.5">
            {item.description}
          </span>
        </span>
        {isActive && (
          <Check className="w-4 h-4 text-[#1D5EA8] shrink-0" aria-hidden="true" />
        )}
      </button>
    );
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
            className={`p-1.5 rounded text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer ${
              collapsed ? 'mx-auto' : ''
            }`}
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        )}
      </div>

      {/* Exact 13-entry sidebar navigation */}
      <nav className="flex-1 overflow-y-auto py-3 px-2.5 space-y-0.5" aria-label="Primary Sidebar Navigation">
        {SIDEBAR_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = item.id !== 'logout' && activePage === item.id;
          const isLogout = item.id === 'logout';
          return (
            <React.Fragment key={item.id}>
              {isLogout && (
                <div className="my-2 mx-1 border-t border-white/10" role="separator" />
              )}
              <button
                type="button"
                onClick={() => handleSelect(item.id)}
                aria-current={isActive ? 'page' : undefined}
                title={collapsed && !isMobile ? item.label : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300/70 ${
                  isLogout
                    ? 'text-slate-300 hover:bg-red-500/20 hover:text-white'
                    : isActive
                      ? 'bg-[#1D5EA8] text-white'
                      : 'text-slate-200 hover:bg-white/10 hover:text-white'
                } ${collapsed && !isMobile ? 'justify-center px-2' : ''}`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {(!collapsed || isMobile) && <span className="truncate whitespace-nowrap">{item.label}</span>}
              </button>
            </React.Fragment>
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
            <div className="min-w-0 flex items-center gap-1.5 text-xs text-slate-500">
              <span className="hidden sm:inline whitespace-nowrap">Department of Zoology</span>
              <ChevronRight className="hidden sm:inline w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
              <span className="text-[13px] font-semibold text-[#0F294A] truncate">{PAGE_LABELS[activePage]}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="relative" ref={dropdownRef}>
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={toolsOpen}
                aria-controls="catalogue-tools-menu"
                onClick={() => setToolsOpen((open) => !open)}
                className={`inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-md border transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D5EA8]/40 ${
                  toolsOpen || isDropdownPageActive
                    ? 'bg-[#0F294A]/[0.05] border-[#0F294A]/30 text-[#0F294A]'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50 hover:border-slate-400 hover:text-[#0F294A]'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5 text-[#1D5EA8] shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Catalogue &amp; Tools</span>
                <span className="sm:hidden">Tools</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-500 shrink-0 transition-transform duration-150 ${
                    toolsOpen ? 'rotate-180 text-[#0F294A]' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {toolsOpen && (
                <div
                  id="catalogue-tools-menu"
                  role="menu"
                  aria-label="Catalogue and Tools"
                  className="absolute right-0 mt-2 w-[296px] max-w-[calc(100vw-1.5rem)] bg-white border border-slate-200 rounded-lg shadow-xl ring-1 ring-[#0F294A]/5 z-50 overflow-hidden"
                >
                  {/* Additional Inventory Categories */}
                  <div className="p-2">
                    <p className="px-2.5 pt-1 pb-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
                      Additional Inventory Categories
                    </p>
                    <div className="space-y-0.5">
                      {CATEGORY_DROPDOWN_ITEMS.map(renderDropdownItem)}
                    </div>
                  </div>

                  <div className="border-t border-slate-200/80" role="separator" />

                  {/* Utilities & Administration */}
                  <div className="p-2">
                    <p className="px-2.5 pt-1 pb-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
                      Utilities &amp; Administration
                    </p>
                    <div className="space-y-0.5">
                      {visibleAdminItems.map(renderDropdownItem)}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="hidden md:flex items-center gap-2 text-xs text-slate-600 whitespace-nowrap pl-3 border-l border-slate-200">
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
