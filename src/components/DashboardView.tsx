import React, { useEffect, useState, useCallback } from 'react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  LineChart,
  Line,
  Legend,
} from 'recharts';
import { Download, RefreshCw, Plus } from 'lucide-react';
import { apiFetch } from '../api';
import type { DashboardData, NavPage, CategorySlug } from '../types';
import { StatusText, formatDate, inputCls } from './SharedUI';

const PIE_COLORS = ['#0F294A', '#1D5EA8', '#3B82F6', '#0E7490', '#16A34A', '#D97706', '#64748B', '#94A3B8'];

export function DashboardView({
  userName,
  onNavigate,
}: {
  userName: string;
  onNavigate: (page: NavPage) => void;
}) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [activityTab, setActivityTab] = useState<'recent' | 'stockin' | 'stockout' | 'issues' | 'returns'>('recent');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (fromDate) qs.set('from', fromDate);
      if (toDate) qs.set('to', toDate);
      const res = await apiFetch<DashboardData>(`/api/dashboard?${qs.toString()}`);
      setData(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard data.');
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="h-10 w-72 bg-slate-200 rounded animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-lg animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-lg p-6 text-sm text-red-800">
        {error}
        <button type="button" onClick={loadDashboard} className="ml-3 underline font-medium cursor-pointer">
          Retry
        </button>
      </div>
    );
  }

  if (!data) return null;

  const pieData = data.categoryStats
    .filter((c) => c.record_count > 0)
    .map((c) => ({ name: c.short_name, value: c.record_count }));

  const barQtyData = data.categoryStats.map((c) => ({
    name: c.short_name,
    Available: Number(c.available_qty.toFixed(2)),
    Issued: Number(c.issued_qty.toFixed(2)),
  }));

  const isEmpty = data.summary.totalRecords === 0;

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F294A] leading-tight">Dashboard</h1>
          <p className="text-sm text-slate-500 mt-1">
            Welcome, {userName} · Live inventory figures from the Department of Zoology database
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            aria-label="Filter from date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
          />
          <input
            type="date"
            aria-label="Filter to date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
          />
          <button
            type="button"
            onClick={loadDashboard}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <a
            href="/api/export/python-bundle"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#0F294A] hover:bg-[#163761] rounded-md whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Download Flask App
          </a>
        </div>
      </div>

      {/* Empty database onboarding prompt */}
      {isEmpty && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-[#0F294A]">Your inventory database is clean and ready</h2>
            <p className="text-sm text-slate-500 mt-1">
              No placeholder data has been added. Begin recording real laboratory equipment, chemicals, specimens, or import your existing Excel/CSV register.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('equipment')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#1D5EA8] hover:bg-[#174C89] rounded-md cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add First Equipment
            </button>
            <button
              type="button"
              onClick={() => onNavigate('import')}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              Import CSV / Excel
            </button>
          </div>
        </div>
      )}

      {/* 8 Inventory Category Statistic Cards */}
      <section aria-label="Inventory Categories Summary">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {data.categoryStats.map((cat) => (
            <button
              key={cat.slug}
              type="button"
              onClick={() => onNavigate(cat.slug as CategorySlug)}
              className="text-left bg-white border border-slate-200 rounded-lg p-4 hover:border-[#1D5EA8] transition-colors cursor-pointer"
            >
              <p className="text-xs font-medium text-slate-500 truncate">{cat.name}</p>
              <p className="text-2xl font-bold text-[#0F294A] mt-1.5 font-mono-num">{cat.record_count}</p>
              <p className="text-xs text-slate-500 mt-1 font-mono-num">
                Avail: {Number(cat.available_qty.toFixed(2))}
                {cat.issued_qty > 0 ? ` · Issued: ${Number(cat.issued_qty.toFixed(2))}` : ''}
              </p>
            </button>
          ))}
        </div>
      </section>

      {/* Operational Health Counters */}
      <section className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3" aria-label="Operational Counters">
        {[
          { label: 'Total Records', value: data.summary.totalRecords, tone: 'neutral' as const },
          { label: 'Available Qty', value: Number(data.summary.totalAvailable.toFixed(2)), tone: 'nominal' as const },
          { label: 'Low Stock', value: data.summary.lowStockItems, tone: data.summary.lowStockItems > 0 ? ('warning' as const) : ('neutral' as const) },
          { label: 'Expiring Chemicals', value: data.summary.expiringChemicals, tone: data.summary.expiringChemicals > 0 ? ('warning' as const) : ('neutral' as const) },
          { label: 'Expired Chemicals', value: data.summary.expiredChemicals, tone: data.summary.expiredChemicals > 0 ? ('danger' as const) : ('neutral' as const) },
          { label: 'Damaged Equipment', value: data.summary.damagedEquipment, tone: data.summary.damagedEquipment > 0 ? ('danger' as const) : ('neutral' as const) },
          { label: 'Pending Returns', value: data.summary.pendingReturns, tone: data.summary.overdueReturns > 0 ? ('danger' as const) : data.summary.pendingReturns > 0 ? ('warning' as const) : ('neutral' as const) },
        ].map((metric) => (
          <div key={metric.label} className="bg-white border border-slate-200 rounded-lg px-4 py-3.5">
            <p className="text-[11px] font-medium text-slate-500">{metric.label}</p>
            <p
              className={`text-xl font-bold mt-1 font-mono-num ${
                metric.tone === 'danger'
                  ? 'text-red-700'
                  : metric.tone === 'warning'
                    ? 'text-amber-700'
                    : metric.tone === 'nominal'
                      ? 'text-emerald-700'
                      : 'text-[#0F294A]'
              }`}
            >
              {metric.value}
            </p>
          </div>
        ))}
      </section>

      {/* 4 Live Database Charts */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-sm font-semibold text-[#0F294A]">Inventory Category Distribution</h2>
          <p className="text-xs text-slate-500 mb-4">Active records grouped across the 8 laboratory categories</p>
          <div className="h-64">
            {pieData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                Add inventory items to populate category distribution chart
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={pieData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={52} outerRadius={86} paddingAngle={2}>
                    {pieData.map((_, idx) => (
                      <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-sm font-semibold text-[#0F294A]">Category-wise Quantity</h2>
          <p className="text-xs text-slate-500 mb-4">Available vs. currently issued quantities by category</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={barQtyData} margin={{ top: 8, right: 12, left: -12, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} angle={-18} textAnchor="end" interval={0} />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} allowDecimals={false} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12, paddingTop: 12 }} />
                <Bar dataKey="Available" fill="#0F294A" radius={[3, 3, 0, 0]} />
                <Bar dataKey="Issued" fill="#1D5EA8" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-sm font-semibold text-[#0F294A]">Monthly Stock In &amp; Stock Out</h2>
          <p className="text-xs text-slate-500 mb-4">Recorded receipts and permanent removals by month</p>
          <div className="h-64">
            {data.charts.monthlyStock.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                Record Stock In or Stock Out transactions to view monthly trends
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.charts.monthlyStock} margin={{ top: 8, right: 12, left: -12, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line type="monotone" dataKey="stock_in" name="Stock In" stroke="#16A34A" strokeWidth={2} />
                  <Line type="monotone" dataKey="stock_out" name="Stock Out" stroke="#DC2626" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-sm font-semibold text-[#0F294A]">Issue &amp; Return Statistics</h2>
          <p className="text-xs text-slate-500 mb-4">Monthly student and staff borrowing summary</p>
          <div className="h-64">
            {data.charts.issueStats.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                Issue laboratory items to track borrowing and return statistics
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.charts.issueStats} margin={{ top: 8, right: 12, left: -12, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#475569' }} allowDecimals={false} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="returned_count" name="Returned" fill="#16A34A" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="pending_count" name="Pending" fill="#D97706" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </section>

      {/* Alerts & Activity Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Recent activity panel */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg flex flex-col">
          <div className="px-5 pt-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#0F294A] pb-3">Laboratory Activity</h2>
            <div className="flex items-center gap-1 overflow-x-auto pb-2">
              {(
                [
                  ['recent', 'Recently Added'],
                  ['stockin', 'Stock In'],
                  ['stockout', 'Stock Out'],
                  ['issues', 'Issued'],
                  ['returns', 'Pending Returns'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActivityTab(key)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                    activityTab === key ? 'bg-[#0F294A] text-white' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto flex-1">
            {activityTab === 'recent' && (
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">Item ID</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Name</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Category</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Available</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.activity.recentItems.length === 0 ? (
                    <tr><td colSpan={4} className="px-4 py-8 text-center text-xs text-slate-400">No items added yet.</td></tr>
                  ) : (
                    data.activity.recentItems.map((it) => (
                      <tr key={it.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-mono-num text-xs text-slate-600">{it.item_code}</td>
                        <td className="px-4 py-2.5 font-medium text-slate-800">{it.name}</td>
                        <td className="px-4 py-2.5 text-xs text-slate-500">{it.category_name}</td>
                        <td className="px-4 py-2.5 text-right font-mono-num text-xs">{it.available_quantity} {it.unit}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
            {activityTab === 'stockin' && (
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">Code</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Item</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Qty</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.activity.recentStockIn.length === 0 ? (
                    <tr><td colSpan={4} className="px-4 py-8 text-center text-xs text-slate-400">No stock-in receipts recorded yet.</td></tr>
                  ) : (
                    data.activity.recentStockIn.map((tx) => (
                      <tr key={tx.id}>
                        <td className="px-4 py-2.5 font-mono-num text-xs text-slate-600">{tx.transaction_code}</td>
                        <td className="px-4 py-2.5 font-medium text-slate-800">{tx.item_name}</td>
                        <td className="px-4 py-2.5 text-right font-mono-num text-xs text-emerald-700">+{tx.quantity} {tx.unit}</td>
                        <td className="px-4 py-2.5 font-mono-num text-xs text-slate-500">{formatDate(tx.transaction_date)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
            {activityTab === 'stockout' && (
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">Code</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Item</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Reason</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Qty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.activity.recentStockOut.length === 0 ? (
                    <tr><td colSpan={4} className="px-4 py-8 text-center text-xs text-slate-400">No stock-out transactions recorded yet.</td></tr>
                  ) : (
                    data.activity.recentStockOut.map((tx) => (
                      <tr key={tx.id}>
                        <td className="px-4 py-2.5 font-mono-num text-xs text-slate-600">{tx.transaction_code}</td>
                        <td className="px-4 py-2.5 font-medium text-slate-800">{tx.item_name}</td>
                        <td className="px-4 py-2.5 text-xs text-slate-600">{tx.reason}</td>
                        <td className="px-4 py-2.5 text-right font-mono-num text-xs text-red-700">-{tx.quantity} {tx.unit}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
            {activityTab === 'issues' && (
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">Issue ID</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Borrower</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Due Date</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.activity.recentIssues.length === 0 ? (
                    <tr><td colSpan={4} className="px-4 py-8 text-center text-xs text-slate-400">No borrowing records yet.</td></tr>
                  ) : (
                    data.activity.recentIssues.map((iss) => (
                      <tr key={iss.id}>
                        <td className="px-4 py-2.5 font-mono-num text-xs text-slate-600">{iss.issue_code}</td>
                        <td className="px-4 py-2.5 text-slate-800">{iss.person_name} <span className="text-xs text-slate-400">· {iss.person_type}</span></td>
                        <td className="px-4 py-2.5 font-mono-num text-xs text-slate-500">{formatDate(iss.expected_return_date)}</td>
                        <td className="px-4 py-2.5">
                          <StatusText
                            label={iss.status}
                            tone={iss.status === 'Returned' ? 'nominal' : 'warning'}
                          />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
            {activityTab === 'returns' && (
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">Issue ID</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Borrower</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Pending Qty</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Expected</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.activity.pendingReturnsList.length === 0 ? (
                    <tr><td colSpan={4} className="px-4 py-8 text-center text-xs text-slate-400">No pending returns.</td></tr>
                  ) : (
                    data.activity.pendingReturnsList.map((pr) => (
                      <tr key={pr.id}>
                        <td className="px-4 py-2.5 font-mono-num text-xs text-slate-600">{pr.issue_code}</td>
                        <td className="px-4 py-2.5 text-slate-800">{pr.person_name}</td>
                        <td className="px-4 py-2.5 text-right font-mono-num text-xs font-semibold text-amber-700">{pr.pending_qty}</td>
                        <td className="px-4 py-2.5 font-mono-num text-xs text-slate-500">{formatDate(pr.expected_return_date)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Alerts panel */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 flex flex-col gap-5">
          <div>
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-sm font-semibold text-[#0F294A]">Low-Stock Alerts</h2>
              <button type="button" onClick={() => onNavigate('reports')} className="text-xs font-medium text-[#1D5EA8] hover:underline cursor-pointer">
                View Report
              </button>
            </div>
            {data.activity.lowStockAlerts.length === 0 ? (
              <p className="text-xs text-slate-500 py-2">No items are currently below their minimum stock threshold.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-xs">
                {data.activity.lowStockAlerts.map((a) => (
                  <li key={a.id} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-800 truncate">{a.name}</p>
                      <p className="text-slate-500">{a.category_name} · Min {a.min_stock_level} {a.unit}</p>
                    </div>
                    <StatusText label={`${a.available_quantity} ${a.unit}`} tone="warning" />
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="border-t border-slate-200 pt-4">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-sm font-semibold text-[#0F294A]">Chemical Expiry Notifications</h2>
              <span className="text-xs text-slate-500">Window: {data.summary.nearExpiryDays} days</span>
            </div>
            {data.activity.expiryAlerts.length === 0 ? (
              <p className="text-xs text-slate-500 py-2">No expired or near-expiry chemical batches.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-xs">
                {data.activity.expiryAlerts.map((ex) => (
                  <li key={ex.id} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-800 truncate">{ex.item_name} <span className="text-slate-500">· {ex.batch_number}</span></p>
                      <p className="text-slate-500 font-mono-num">Exp: {formatDate(ex.expiry_date)} · {ex.quantity_available} {ex.unit}</p>
                    </div>
                    <StatusText label={ex.alert_status} tone={ex.alert_status === 'Expired' ? 'danger' : 'warning'} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>
      <div className="hidden">{inputCls}</div>
    </div>
  );
}
