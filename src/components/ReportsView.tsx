import React, { useState, useEffect, useCallback } from 'react';
import { Download, Printer, FileSpreadsheet } from 'lucide-react';
import { apiFetch, downloadFile } from '../api';
import { EmptyState, formatDate } from './SharedUI';

const REPORTS_CATALOG = [
  { group: 'Stock & Financial', id: 'daily_stock', label: 'Daily Stock Report' },
  { group: 'Stock & Financial', id: 'monthly_stock', label: 'Monthly Stock Report' },
  { group: 'Stock & Financial', id: 'yearly_inventory', label: 'Yearly Inventory Report' },
  { group: 'Stock & Financial', id: 'purchases', label: 'Purchase Report' },
  { group: 'Stock & Financial', id: 'stock_in', label: 'Stock In Report' },
  { group: 'Stock & Financial', id: 'stock_out', label: 'Stock Out Report' },
  { group: 'Category Reports', id: 'equipment', label: 'Equipment Report' },
  { group: 'Category Reports', id: 'chemicals', label: 'Chemicals Report' },
  { group: 'Category Reports', id: 'glassware', label: 'Glassware Report' },
  { group: 'Category Reports', id: 'specimens', label: 'Specimen Report' },
  { group: 'Category Reports', id: 'slides', label: 'Prepared Slides Report' },
  { group: 'Category Reports', id: 'charts', label: 'Educational Charts & Models Report' },
  { group: 'Category Reports', id: 'consumables', label: 'Laboratory Consumables Report' },
  { group: 'Category Reports', id: 'others', label: 'Other Materials Report' },
  { group: 'Alerts & Maintenance', id: 'damaged', label: 'Damaged Items Report' },
  { group: 'Alerts & Maintenance', id: 'expired_chemicals', label: 'Expired Chemicals Report' },
  { group: 'Alerts & Maintenance', id: 'near_expiry_chemicals', label: 'Near-Expiry Chemicals Report' },
  { group: 'Alerts & Maintenance', id: 'low_stock', label: 'Low Stock Report' },
  { group: 'Alerts & Maintenance', id: 'equipment_maintenance', label: 'Equipment Maintenance Report' },
  { group: 'Borrowing & Vendors', id: 'issue_return', label: 'Issue and Return Report' },
  { group: 'Borrowing & Vendors', id: 'pending_returns', label: 'Pending Returns Report' },
  { group: 'Borrowing & Vendors', id: 'suppliers', label: 'Supplier Report' },
];

interface ReportResult {
  title: string;
  columns: Array<{ key: string; label: string }>;
  rows: Array<Record<string, unknown>>;
  generatedAt: string;
}

export function ReportsView({
  notify,
}: {
  notify: (type: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [selected, setSelected] = useState('equipment');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<ReportResult | null>(null);
  const [loading, setLoading] = useState(false);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (fromDate) qs.set('from', fromDate);
      if (toDate) qs.set('to', toDate);
      if (search.trim()) qs.set('search', search.trim());
      const res = await apiFetch<ReportResult>(`/api/reports/${selected}?${qs.toString()}`);
      setData(res);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Unable to generate report.');
    } finally {
      setLoading(false);
    }
  }, [selected, fromDate, toDate, search, notify]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const handleExport = async (format: 'csv' | 'xlsx') => {
    try {
      const qs = new URLSearchParams({ format });
      if (fromDate) qs.set('from', fromDate);
      if (toDate) qs.set('to', toDate);
      if (search.trim()) qs.set('search', search.trim());
      await downloadFile(`/api/reports/${selected}/export?${qs.toString()}`, `zoology_${selected}.${format}`);
      notify('success', `Exported ${format.toUpperCase()} report.`);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Export failed.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4 no-print">
        <div>
          <h1 className="text-2xl font-bold text-[#0F294A]">Reports Centre</h1>
          <p className="text-sm text-slate-500 mt-1">All 22 live department reports with date filtering, CSV, Excel (.xlsx), and print/PDF output.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleExport('csv')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => handleExport('xlsx')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Export Excel
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F294A] hover:bg-[#163761] rounded-md cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / Save PDF
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 no-print">
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Report Type (22)</label>
          <select value={selected} onChange={(e) => setSelected(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white">
            {Array.from(new Set(REPORTS_CATALOG.map((r) => r.group))).map((grp) => (
              <optgroup key={grp} label={grp}>
                {REPORTS_CATALOG.filter((r) => r.group === grp).map((r) => (
                  <option key={r.id} value={r.id}>{r.label}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">From Date</label>
          <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md" />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">To Date</label>
          <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md" />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Search Within Report</label>
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Filter rows..." className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md" />
        </div>
      </div>

      {/* Printable Report Sheet */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden print-full">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs text-slate-500">Government Arts College, Salem – 7 · Department of Zoology</p>
            <h2 className="text-lg font-bold text-[#0F294A]">{data?.title || 'Loading...'}</h2>
          </div>
          <div className="text-right text-xs text-slate-500 font-mono-num">
            <div>Generated: {data ? formatDate(data.generatedAt) : '—'}</div>
            <div>Rows: {data?.rows.length ?? 0}</div>
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Generating report from database...</div>
        ) : !data || data.rows.length === 0 ? (
          <EmptyState title="No matching records" description="This report currently has zero rows for the selected filters." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-700">
                <tr>
                  {data.columns.map((c) => (
                    <th key={c.key} className="text-left px-4 py-2.5 font-semibold whitespace-nowrap">{c.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/70">
                    {data.columns.map((c) => {
                      const val = row[c.key];
                      const display = c.key.includes('date') && typeof val === 'string' ? formatDate(val) : String(val ?? '—');
                      return (
                        <td key={c.key} className="px-4 py-2.5 text-slate-700 whitespace-nowrap font-mono-num">
                          {display || '—'}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
