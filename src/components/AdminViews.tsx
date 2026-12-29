import React, { useState, useEffect, useCallback } from 'react';
import { Download, Upload, DatabaseBackup, RotateCcw, Plus, Shield, KeyRound, FileSpreadsheet } from 'lucide-react';
import { apiFetch, downloadFile } from '../api';
import type { AuthUser } from '../types';
import { Modal, ConfirmDialog, StatusText, formatDate, inputCls, labelCls } from './SharedUI';

// ==================== CSV / XLSX IMPORT ====================
export function ImportView({
  notify,
}: {
  notify: (type: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [preview, setPreview] = useState<{
    totalRows: number;
    validCount: number;
    invalidCount: number;
    rows: Array<{
      rowNumber: number;
      data: Record<string, unknown>;
      errors: string[];
      valid: boolean;
    }>;
  } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [committing, setCommitting] = useState(false);

  const handleFile = async (file: File) => {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiFetch<typeof preview>('/api/import/preview', { method: 'POST', body: fd });
      setPreview(res);
      notify('info', `Parsed ${res?.totalRows ?? 0} row(s). Review validation below before importing.`);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Unable to preview spreadsheet.');
    } finally {
      setUploading(false);
    }
  };

  const handleCommit = async () => {
    if (!preview) return;
    const validRows = preview.rows.filter((r) => r.valid).map((r) => r.data);
    if (validRows.length === 0) {
      notify('error', 'No valid rows are available to import.');
      return;
    }
    setCommitting(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/import/commit', {
        method: 'POST',
        body: JSON.stringify({ rows: validRows }),
      });
      notify('success', res.message);
      setPreview(null);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setCommitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F294A]">Data Import &amp; Migration</h1>
          <p className="text-sm text-slate-500 mt-1">
            Migrate paper registers via CSV or Excel (.xlsx). Existing inventory records are never overwritten automatically.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => downloadFile('/api/import/template?format=csv', 'zoology_import_template.csv')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            CSV Template
          </button>
          <button
            type="button"
            onClick={() => downloadFile('/api/import/template?format=xlsx', 'zoology_import_template.xlsx')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Excel Template
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-6">
        <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 rounded-lg py-10 px-6 cursor-pointer hover:border-[#1D5EA8] hover:bg-slate-50 transition-colors">
          <Upload className="w-7 h-7 text-[#1D5EA8] mb-2" />
          <span className="text-sm font-semibold text-[#0F294A]">
            {uploading ? 'Validating spreadsheet...' : 'Select CSV or Excel (.xlsx) file to preview'}
          </span>
          <span className="text-xs text-slate-500 mt-1">
            Columns validated · Duplicate item IDs flagged · Safe non-overwriting import
          </span>
          <input
            type="file"
            accept=".csv,.xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFile(f);
            }}
          />
        </label>
      </div>

      {preview && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm">
              <span className="font-semibold text-[#0F294A]">Import Preview</span>
              <span className="text-slate-500 ml-2">
                {preview.validCount} valid · {preview.invalidCount} invalid (total {preview.totalRows})
              </span>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setPreview(null)} className="px-3 py-1.5 text-xs border border-slate-300 rounded-md cursor-pointer">
                Clear
              </button>
              <button
                type="button"
                disabled={committing || preview.validCount === 0}
                onClick={handleCommit}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-[#1D5EA8] hover:bg-[#174C89] rounded-md cursor-pointer disabled:opacity-50"
              >
                {committing ? 'Importing...' : `Import ${preview.validCount} Valid Row(s)`}
              </button>
            </div>
          </div>
          <div className="overflow-x-auto max-h-96">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 sticky top-0 border-b border-slate-200">
                <tr>
                  <th className="text-left px-3 py-2">Row</th>
                  <th className="text-left px-3 py-2">Item ID</th>
                  <th className="text-left px-3 py-2">Category</th>
                  <th className="text-left px-3 py-2">Name</th>
                  <th className="text-right px-3 py-2">Qty</th>
                  <th className="text-left px-3 py-2">Validation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {preview.rows.map((r) => (
                  <tr key={r.rowNumber} className={r.valid ? '' : 'bg-red-50/40'}>
                    <td className="px-3 py-2 font-mono-num">{r.rowNumber}</td>
                    <td className="px-3 py-2 font-mono-num">{String(r.data.item_code || 'Auto')}</td>
                    <td className="px-3 py-2">{String(r.data.category_slug)}</td>
                    <td className="px-3 py-2 font-medium">{String(r.data.name)}</td>
                    <td className="px-3 py-2 text-right font-mono-num">{String(r.data.quantity)}</td>
                    <td className="px-3 py-2">
                      {r.valid ? (
                        <StatusText label="Ready" tone="nominal" />
                      ) : (
                        <StatusText label={r.errors.join('; ')} tone="danger" />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

// ==================== BACKUP & RESTORE ====================
export function BackupView({
  notify,
}: {
  notify: (type: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [backups, setBackups] = useState<Array<{ filename: string; sizeBytes: number; createdAt: string }>>([]);
  const [creating, setCreating] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<string | null>(null);

  const loadBackups = useCallback(async () => {
    try {
      const res = await apiFetch<{ backups: typeof backups }>('/api/backups');
      setBackups(res.backups);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Unable to list backups.');
    }
  }, [notify]);

  useEffect(() => {
    loadBackups();
  }, [loadBackups]);

  const handleCreateBackup = async () => {
    setCreating(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/backups/create', { method: 'POST' });
      notify('success', res.message);
      loadBackups();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Backup failed.');
    } finally {
      setCreating(false);
    }
  };

  const handleRestoreFile = async (file: File) => {
    try {
      const fd = new FormData();
      fd.append('backup', file);
      const res = await apiFetch<{ message: string }>('/api/backups/restore', { method: 'POST', body: fd });
      notify('success', res.message);
      loadBackups();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Restore failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F294A]">Backup &amp; Restore</h1>
          <p className="text-sm text-slate-500 mt-1">Safely snapshot and restore the local SQLite database (`zoology_inventory.db`). Every restore saves a safety copy first.</p>
        </div>
        <button
          type="button"
          disabled={creating}
          onClick={handleCreateBackup}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#0F294A] hover:bg-[#163761] rounded-md cursor-pointer disabled:opacity-60"
        >
          <DatabaseBackup className="w-4 h-4" />
          {creating ? 'Creating Backup...' : 'Create Backup Now'}
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#0F294A]">Restore from Local .db File</h2>
          <p className="text-xs text-slate-500 mt-0.5">Backup files are verified against the SQLite 3 format header before restoring.</p>
        </div>
        <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer">
          <Upload className="w-3.5 h-3.5" />
          Upload .db Backup
          <input
            type="file"
            accept=".db,.sqlite,.sqlite3"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleRestoreFile(f);
            }}
          />
        </label>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200"><h2 className="text-sm font-semibold text-[#0F294A]">Saved Backup History</h2></div>
        {backups.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">No backups created yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-600">
              <tr><th className="text-left px-4 py-2.5">Filename</th><th className="text-right px-4 py-2.5">Size</th><th className="text-left px-4 py-2.5">Created</th><th className="text-right px-4 py-2.5">Actions</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {backups.map((b) => (
                <tr key={b.filename}>
                  <td className="px-4 py-2.5 font-mono-num text-xs font-medium">{b.filename}</td>
                  <td className="px-4 py-2.5 text-right font-mono-num text-xs">{(b.sizeBytes / 1024).toFixed(1)} KB</td>
                  <td className="px-4 py-2.5 font-mono-num text-xs text-slate-500">{formatDate(b.createdAt)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-2">
                    <button
                      type="button"
                      onClick={() => downloadFile(`/api/backups/download/${encodeURIComponent(b.filename)}`, b.filename)}
                      className="text-xs font-medium text-[#1D5EA8] hover:underline cursor-pointer"
                    >
                      Download
                    </button>
                    <button
                      type="button"
                      onClick={() => setRestoreTarget(b.filename)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 hover:underline cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Restore
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(restoreTarget)}
        title="Confirm Database Restore"
        message={`Restore the active database from "${restoreTarget}"? A pre-restore safety snapshot will be created automatically before overwriting.`}
        confirmLabel="Restore Database"
        destructive
        onConfirm={async () => {
          if (!restoreTarget) return;
          try {
            const res = await apiFetch<{ message: string }>('/api/backups/restore', {
              method: 'POST',
              body: JSON.stringify({ filename: restoreTarget }),
            });
            notify('success', res.message);
            loadBackups();
          } catch (err: unknown) {
            notify('error', err instanceof Error ? err.message : 'Restore failed.');
          } finally {
            setRestoreTarget(null);
          }
        }}
        onCancel={() => setRestoreTarget(null)}
      />
    </div>
  );
}

// ==================== STAFF MANAGEMENT ====================
export function StaffView({
  notify,
}: {
  notify: (type: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [staff, setStaff] = useState<AuthUser[]>([]);
  const [logs, setLogs] = useState<Array<{ id: number; username: string; action: string; module: string; entity_ref: string | null; details: string | null; created_at: string }>>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ full_name: '', username: '', email: '', phone: '', staff_code: '', password: '', role: 'Staff' });

  const loadData = useCallback(async () => {
    try {
      const [sRes, lRes] = await Promise.all([
        apiFetch<{ staff: AuthUser[] }>('/api/staff'),
        apiFetch<{ logs: typeof logs }>('/api/activity-logs'),
      ]);
      setStaff(sRes.staff);
      setLogs(lRes.logs);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Unable to load staff records.');
    }
  }, [notify]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ message: string }>('/api/staff', { method: 'POST', body: JSON.stringify(form) });
      notify('success', res.message);
      setOpen(false);
      setForm({ full_name: '', username: '', email: '', phone: '', staff_code: '', password: '', role: 'Staff' });
      loadData();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to create staff account.');
    }
  };

  const toggleActive = async (u: AuthUser) => {
    try {
      const res = await apiFetch<{ message: string }>(`/api/staff/${u.id}`, {
        method: 'PUT',
        body: JSON.stringify({ ...u, is_active: u.is_active ? 0 : 1 }),
      });
      notify('success', res.message);
      loadData();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to update staff account.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F294A]">Staff Management</h1>
          <p className="text-sm text-slate-500 mt-1">Manage Zoology Department staff accounts, roles, account status, and audit activity logs.</p>
        </div>
        <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#1D5EA8] rounded-md cursor-pointer">
          <Plus className="w-4 h-4" />
          Add Staff Account
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs text-slate-600">
            <tr><th className="text-left px-4 py-3">Name</th><th className="text-left px-4 py-3">Username</th><th className="text-left px-4 py-3">Role</th><th className="text-left px-4 py-3">Last Login</th><th className="text-left px-4 py-3">Status</th><th className="text-right px-4 py-3">Action</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {staff.map((u) => (
              <tr key={u.id}>
                <td className="px-4 py-3 font-semibold text-slate-800">{u.full_name}</td>
                <td className="px-4 py-3 font-mono-num text-xs text-slate-600">{u.username}</td>
                <td className="px-4 py-3 text-xs">{u.role}</td>
                <td className="px-4 py-3 font-mono-num text-xs text-slate-500">{formatDate(u.last_login_at)}</td>
                <td className="px-4 py-3"><StatusText label={u.is_active ? 'Active' : 'Inactive'} tone={u.is_active ? 'nominal' : 'danger'} /></td>
                <td className="px-4 py-3 text-right">
                  <button type="button" onClick={() => toggleActive(u)} className="text-xs font-medium text-[#1D5EA8] hover:underline cursor-pointer">
                    {u.is_active ? 'Deactivate' : 'Reactivate'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2">
          <Shield className="w-4 h-4 text-[#0F294A]" />
          <h2 className="text-sm font-semibold text-[#0F294A]">Recent Staff Activity Log</h2>
        </div>
        <div className="overflow-x-auto max-h-80">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 sticky top-0 text-slate-600">
              <tr><th className="text-left px-4 py-2">User</th><th className="text-left px-4 py-2">Action</th><th className="text-left px-4 py-2">Module</th><th className="text-left px-4 py-2">Details</th><th className="text-left px-4 py-2">Date</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-2 font-mono-num">{l.username}</td>
                  <td className="px-4 py-2 font-semibold">{l.action}</td>
                  <td className="px-4 py-2">{l.module}</td>
                  <td className="px-4 py-2 text-slate-600">{l.details || l.entity_ref || '—'}</td>
                  <td className="px-4 py-2 font-mono-num text-slate-500">{formatDate(l.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={open} title="Add Staff Account" onClose={() => setOpen(false)} maxWidth="max-w-lg">
        <form onSubmit={handleCreate} className="space-y-4">
          <div><label className={labelCls}>Full Name *</label><input required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className={inputCls} /></div>
          <div className="grid grid-cols-2 gap-4">
            <div><label className={labelCls}>Username *</label><input required value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} className={inputCls} /></div>
            <div>
              <label className={labelCls}>Role</label>
              <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className={inputCls}>
                <option value="Staff">Staff</option>
                <option value="Administrator">Administrator</option>
              </select>
            </div>
            <div><label className={labelCls}>Email</label><input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputCls} /></div>
            <div><label className={labelCls}>Staff Code</label><input value={form.staff_code} onChange={(e) => setForm({ ...form, staff_code: e.target.value })} className={inputCls} /></div>
          </div>
          <div><label className={labelCls}>Temporary Password (min 6 chars) *</label><input type="password" required minLength={6} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className={inputCls} /></div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="px-4 py-2 text-sm border border-slate-300 rounded-md cursor-pointer">Cancel</button>
            <button type="submit" className="px-5 py-2 text-sm font-semibold text-white bg-[#1D5EA8] rounded-md cursor-pointer">Create Account</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

// ==================== SETTINGS, PASSWORD & FLASK BUNDLE ====================
export function SettingsView({
  user,
  notify,
}: {
  user: AuthUser;
  notify: (type: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  useEffect(() => {
    apiFetch<{ settings: Record<string, string> }>('/api/settings')
      .then((res) => setSettings(res.settings))
      .catch(() => {});
  }, []);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ message: string }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      notify('success', res.message);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Unable to save settings.');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
      });
      notify('success', res.message);
      setCurrentPassword('');
      setNewPassword('');
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Password change failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#0F294A]">Settings &amp; Desktop Bundle</h1>
        <p className="text-sm text-slate-500 mt-1">Manage your account password, laboratory configuration, and download the offline Windows Python Flask project.</p>
      </div>

      {/* Downloadable Python Flask Desktop App Card */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <h2 className="text-base font-bold text-[#0F294A]">Download Python 3 + Flask + SQLite Desktop Bundle</h2>
          <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
            Complete modular Python project structured for a low-end Windows laptop (8 GB RAM, offline capable). Includes <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">app.py</code>, <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">database/schema.sql</code>, models, routes, templates, <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">requirements.txt</code>, <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">run_windows.bat</code>, unit tests, and a beginner-friendly Windows installation guide.
          </p>
          <p className="text-xs text-slate-500 mt-2 font-mono-num">
            Local command: python app.py &nbsp;·&nbsp; Browser URL: http://127.0.0.1:5000
          </p>
        </div>
        <a
          href="/api/export/python-bundle"
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F294A] hover:bg-[#163761] rounded-md shrink-0 whitespace-nowrap"
        >
          <Download className="w-4 h-4" />
          Download zoology_inventory_flask.zip
        </a>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Change Password */}
        <form onSubmit={handleChangePassword} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#1D5EA8]" />
            <h2 className="text-sm font-semibold text-[#0F294A]">Change Account Password</h2>
          </div>
          <div>
            <label className={labelCls}>Current Password</label>
            <input type="password" required value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>New Password (minimum 6 characters)</label>
            <input type="password" required minLength={6} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className={inputCls} />
          </div>
          <button type="submit" className="px-4 py-2 text-sm font-semibold text-white bg-[#1D5EA8] rounded-md cursor-pointer">
            Update Password
          </button>
        </form>

        {/* System Settings (Admin) */}
        {user.role === 'Administrator' && (
          <form onSubmit={handleSaveSettings} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <h2 className="text-sm font-semibold text-[#0F294A]">Institutional Configuration</h2>
            <div>
              <label className={labelCls}>Institution Name</label>
              <input value={settings.institution_name || ''} onChange={(e) => setSettings({ ...settings, institution_name: e.target.value })} className={inputCls} />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={labelCls}>Near-Expiry Alert Window (Days)</label>
                <input type="number" min="7" max="365" value={settings.near_expiry_days || '60'} onChange={(e) => setSettings({ ...settings, near_expiry_days: e.target.value })} className={`${inputCls} font-mono-num`} />
              </div>
              <div>
                <label className={labelCls}>Session Timeout (Minutes)</label>
                <input type="number" min="5" max="1440" value={settings.session_timeout_minutes || '60'} onChange={(e) => setSettings({ ...settings, session_timeout_minutes: e.target.value })} className={`${inputCls} font-mono-num`} />
              </div>
            </div>
            <div>
              <label className={labelCls}>Academic Year</label>
              <input value={settings.academic_year || ''} onChange={(e) => setSettings({ ...settings, academic_year: e.target.value })} className={inputCls} />
            </div>
            <button type="submit" className="px-4 py-2 text-sm font-semibold text-white bg-[#0F294A] rounded-md cursor-pointer">
              Save Settings
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
