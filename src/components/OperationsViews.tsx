import React, { useState, useEffect, useCallback } from 'react';
import { Plus, Printer, Search, Eye, Pencil, Archive } from 'lucide-react';
import { apiFetch } from '../api';
import type {
  AuthUser,
  ChemicalBatch,
  EquipmentAsset,
  InventoryItem,
  IssueLine,
  IssueRecord,
  StockTransaction,
  Supplier,
} from '../types';
import {
  Modal,
  ConfirmDialog,
  StatusText,
  EmptyState,
  OptionalFieldsSection,
  formatCurrency,
  formatDate,
  inputCls,
  labelCls,
} from './SharedUI';

// ==================== STOCK IN ====================
export function StockInView({
  notify,
}: {
  notify: (type: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [txs, setTxs] = useState<StockTransaction[]>([]);
  const [batches, setBatches] = useState<ChemicalBatch[]>([]);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [search, setSearch] = useState('');
  const [receiptTx, setReceiptTx] = useState<StockTransaction | null>(null);

  const [itemId, setItemId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [batchNumber, setBatchNumber] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [qty, setQty] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(new Date().toISOString().slice(0, 10));
  const [receivedDate, setReceivedDate] = useState(new Date().toISOString().slice(0, 10));
  const [invoiceNo, setInvoiceNo] = useState('');
  const [totalCost, setTotalCost] = useState('0');
  const [remarks, setRemarks] = useState('');
  const [saving, setSaving] = useState(false);
  const [showMoreIn, setShowMoreIn] = useState(false);

  const selectedItem = items.find((i) => String(i.id) === itemId);

  const loadData = useCallback(async () => {
    try {
      const [itRes, supRes, txRes] = await Promise.all([
        apiFetch<{ items: InventoryItem[] }>('/api/items?limit=200'),
        apiFetch<{ suppliers: Supplier[] }>('/api/suppliers'),
        apiFetch<{ transactions: StockTransaction[] }>(
          `/api/stock-transactions?type=IN&from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}&search=${encodeURIComponent(search)}`
        ),
      ]);
      setItems(itRes.items);
      setSuppliers(supRes.suppliers);
      setTxs(txRes.transactions);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Unable to load Stock In data.');
    }
  }, [fromDate, toDate, search, notify]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (selectedItem?.category_slug === 'chemicals') {
      apiFetch<{ batches: ChemicalBatch[] }>(`/api/items/${selectedItem.id}`)
        .then((res) => setBatches(res.batches))
        .catch(() => setBatches([]));
    } else {
      setBatches([]);
      setBatchId('');
    }
  }, [selectedItem?.id, selectedItem?.category_slug]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemId || !qty || Number(qty) <= 0) {
      notify('error', 'Select an item and enter a valid received quantity.');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/stock-in', {
        method: 'POST',
        body: JSON.stringify({
          inventory_item_id: Number(itemId),
          chemical_batch_id: batchId ? Number(batchId) : undefined,
          batch_number: batchNumber.trim() || undefined,
          expiry_date: expiryDate || undefined,
          supplier_id: supplierId ? Number(supplierId) : undefined,
          quantity_received: Number(qty),
          purchase_date: purchaseDate,
          received_date: receivedDate,
          invoice_number: invoiceNo.trim() || undefined,
          purchase_cost: Number(totalCost) || 0,
          remarks: remarks.trim() || undefined,
        }),
      });
      notify('success', res.message);
      setQty('');
      setInvoiceNo('');
      setTotalCost('0');
      setBatchNumber('');
      setExpiryDate('');
      setRemarks('');
      loadData();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Stock-in failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#0F294A]">Stock In</h1>
        <p className="text-sm text-slate-500 mt-1">Record incoming laboratory purchases and stock receipts safely with automatic stock updates.</p>
      </div>

      <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <h2 className="text-sm font-semibold text-[#0F294A]">Record New Stock Receipt</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="sm:col-span-2">
            <label className={labelCls}>Inventory Item *</label>
            <select required value={itemId} onChange={(e) => setItemId(e.target.value)} className={inputCls}>
              <option value="">— Select Item —</option>
              {items.map((it) => (
                <option key={it.id} value={it.id}>
                  [{it.category_short_name || it.category_name}] {it.item_code} — {it.name} ({it.available_quantity} {it.unit})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>Quantity {selectedItem ? `(${selectedItem.unit})` : ''} *</label>
            <input type="number" step="any" min="0.01" required value={qty} onChange={(e) => setQty(e.target.value)} className={`${inputCls} font-mono-num`} />
          </div>
          <div>
            <label className={labelCls}>Received Date *</label>
            <input type="date" required value={receivedDate} onChange={(e) => setReceivedDate(e.target.value)} className={inputCls} />
          </div>

          {selectedItem?.category_slug === 'chemicals' && (
            <>
              <div>
                <label className={labelCls}>Existing Batch (optional)</label>
                <select value={batchId} onChange={(e) => setBatchId(e.target.value)} className={inputCls}>
                  <option value="">Create new batch →</option>
                  {batches.map((b) => (
                    <option key={b.id} value={b.id}>{b.batch_number} (Exp: {formatDate(b.expiry_date)})</option>
                  ))}
                </select>
              </div>
              {!batchId && (
                <>
                  <div>
                    <label className={labelCls}>New Batch Number *</label>
                    <input required value={batchNumber} onChange={(e) => setBatchNumber(e.target.value)} placeholder="e.g., B2026-04" className={`${inputCls} font-mono-num`} />
                  </div>
                  <div>
                    <label className={labelCls}>Batch Expiry Date</label>
                    <input type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} className={inputCls} />
                  </div>
                </>
              )}
            </>
          )}
        </div>

        <OptionalFieldsSection open={showMoreIn} onToggle={() => setShowMoreIn((prev) => !prev)} label="Purchase details (optional)">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div>
              <label className={labelCls}>Supplier</label>
              <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className={inputCls}>
                <option value="">— Select —</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div><label className={labelCls}>Invoice Number</label><input type="text" value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} className={inputCls} /></div>
            <div><label className={labelCls}>Cost (INR)</label><input type="number" step="0.01" min="0" value={totalCost} onChange={(e) => setTotalCost(e.target.value)} className={`${inputCls} font-mono-num`} /></div>
            <div><label className={labelCls}>Purchase Date</label><input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} className={inputCls} /></div>
            <div className="sm:col-span-2 lg:col-span-4"><label className={labelCls}>Remarks</label><input type="text" value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Optional delivery note" className={inputCls} /></div>
          </div>
        </OptionalFieldsSection>

        <div className="flex justify-end">
          <button type="submit" disabled={saving} className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-[#1D5EA8] hover:bg-[#174C89] rounded-md cursor-pointer disabled:opacity-60">
            <Plus className="w-4 h-4" />
            {saving ? 'Recording...' : 'Record Stock Receipt'}
          </button>
        </div>
      </form>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-[#0F294A]">Stock-In History</h2>
          <div className="flex flex-wrap items-center gap-2">
            <input type="text" placeholder="Search receipt / item / invoice..." value={search} onChange={(e) => setSearch(e.target.value)} className="px-3 py-1.5 text-xs border border-slate-300 rounded-md" />
            <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md" />
            <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md" />
          </div>
        </div>
        {txs.length === 0 ? (
          <EmptyState title="No stock-in receipts recorded" description="Record incoming laboratory purchases above to build your receipt ledger." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-600">
                <tr>
                  <th className="text-left px-4 py-2.5">Receipt / Tx</th>
                  <th className="text-left px-4 py-2.5">Item</th>
                  <th className="text-right px-4 py-2.5">Quantity</th>
                  <th className="text-left px-4 py-2.5">Supplier / Invoice</th>
                  <th className="text-right px-4 py-2.5">Cost</th>
                  <th className="text-left px-4 py-2.5">Date</th>
                  <th className="text-right px-4 py-2.5">Print</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {txs.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-mono-num text-xs text-slate-700">
                      <div>{t.receipt_number || t.transaction_code}</div>
                      <div className="text-slate-400">{t.transaction_code}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-800">{t.item_name}</div>
                      <div className="text-xs text-slate-500">{t.category_name}{t.batch_number ? ` · Batch ${t.batch_number}` : ''}</div>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-xs text-emerald-700 font-semibold">+{t.quantity} {t.unit}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-600">{t.supplier_name || '—'}{t.invoice_number ? ` · Inv ${t.invoice_number}` : ''}</td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-xs">{formatCurrency(t.total_cost)}</td>
                    <td className="px-4 py-2.5 font-mono-num text-xs text-slate-500">{formatDate(t.transaction_date)}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button type="button" onClick={() => setReceiptTx(t)} title="Print receipt" className="p-1.5 rounded text-slate-600 hover:bg-slate-100 cursor-pointer">
                        <Printer className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal open={Boolean(receiptTx)} title="Stock Receipt Voucher" onClose={() => setReceiptTx(null)} maxWidth="max-w-lg">
        {receiptTx && (
          <div className="space-y-4 text-sm">
            <div className="text-center border-b border-slate-200 pb-3">
              <p className="font-bold text-[#0F294A]">Government Arts College, Salem – 7</p>
              <p className="text-xs text-slate-500">Department of Zoology · Stock Receipt</p>
            </div>
            <dl className="grid grid-cols-2 gap-3 text-xs">
              <div><dt className="text-slate-500">Receipt No.</dt><dd className="font-mono-num font-semibold">{receiptTx.receipt_number || receiptTx.transaction_code}</dd></div>
              <div><dt className="text-slate-500">Date</dt><dd className="font-mono-num">{formatDate(receiptTx.transaction_date)}</dd></div>
              <div><dt className="text-slate-500">Item</dt><dd className="font-semibold">{receiptTx.item_name}</dd></div>
              <div><dt className="text-slate-500">Quantity</dt><dd className="font-mono-num">{receiptTx.quantity} {receiptTx.unit}</dd></div>
              <div><dt className="text-slate-500">Supplier</dt><dd>{receiptTx.supplier_name || '—'}</dd></div>
              <div><dt className="text-slate-500">Invoice</dt><dd>{receiptTx.invoice_number || '—'}</dd></div>
              <div><dt className="text-slate-500">Amount</dt><dd className="font-mono-num">{formatCurrency(receiptTx.total_cost)}</dd></div>
              <div><dt className="text-slate-500">Received By</dt><dd>{receiptTx.processed_by_name || '—'}</dd></div>
            </dl>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 no-print">
              <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F294A] rounded-md cursor-pointer">
                <Printer className="w-3.5 h-3.5" />
                Print Voucher
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

// ==================== STOCK OUT ====================
export function StockOutView({
  notify,
}: {
  notify: (type: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [batches, setBatches] = useState<ChemicalBatch[]>([]);
  const [txs, setTxs] = useState<StockTransaction[]>([]);
  const [itemId, setItemId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('Consumed');
  const [txDate, setTxDate] = useState(new Date().toISOString().slice(0, 10));
  const [remarks, setRemarks] = useState('');
  const [saving, setSaving] = useState(false);

  const selectedItem = items.find((i) => String(i.id) === itemId);

  const loadData = useCallback(async () => {
    try {
      const [itRes, txRes] = await Promise.all([
        apiFetch<{ items: InventoryItem[] }>('/api/items?limit=200'),
        apiFetch<{ transactions: StockTransaction[] }>('/api/stock-transactions?type=OUT'),
      ]);
      setItems(itRes.items);
      setTxs(txRes.transactions);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Unable to load Stock Out data.');
    }
  }, [notify]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (selectedItem?.category_slug === 'chemicals') {
      apiFetch<{ batches: ChemicalBatch[] }>(`/api/items/${selectedItem.id}`)
        .then((res) => setBatches(res.batches.filter((b) => b.quantity_available > 0)))
        .catch(() => setBatches([]));
    } else {
      setBatches([]);
      setBatchId('');
    }
  }, [selectedItem?.id, selectedItem?.category_slug]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemId || !qty || Number(qty) <= 0) {
      notify('error', 'Select an item and enter a valid quantity.');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/stock-out', {
        method: 'POST',
        body: JSON.stringify({
          inventory_item_id: Number(itemId),
          chemical_batch_id: batchId ? Number(batchId) : undefined,
          quantity: Number(qty),
          reason,
          transaction_date: txDate,
          remarks: remarks.trim() || undefined,
        }),
      });
      notify('success', res.message);
      setQty('');
      setRemarks('');
      loadData();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Stock-out failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#0F294A]">Stock Out</h1>
        <p className="text-sm text-slate-500 mt-1">Record permanent removals (consumed, damaged, expired, disposed, lost). Negative stock is blocked automatically. Use Issue &amp; Return for temporary borrowing.</p>
      </div>

      <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="sm:col-span-2">
            <label className={labelCls}>Inventory Item *</label>
            <select required value={itemId} onChange={(e) => setItemId(e.target.value)} className={inputCls}>
              <option value="">— Select Item —</option>
              {items.map((it) => (
                <option key={it.id} value={it.id}>
                  [{it.category_short_name || it.category_name}] {it.item_code} — {it.name} (Avail: {it.available_quantity} {it.unit})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>Quantity Removed *</label>
            <input type="number" step="any" min="0.01" required value={qty} onChange={(e) => setQty(e.target.value)} className={`${inputCls} font-mono-num`} />
          </div>
          <div>
            <label className={labelCls}>Reason *</label>
            <select value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls}>
              <option value="Consumed">Consumed</option>
              <option value="Damaged">Damaged</option>
              <option value="Expired">Expired</option>
              <option value="Disposed">Disposed</option>
              <option value="Lost">Lost</option>
              <option value="Other">Other</option>
            </select>
          </div>

          {selectedItem?.category_slug === 'chemicals' && (
            <div className="sm:col-span-2">
              <label className={labelCls}>Chemical Batch (FIFO recommended if left default)</label>
              <select value={batchId} onChange={(e) => setBatchId(e.target.value)} className={inputCls}>
                <option value="">Auto-select earliest expiry (FIFO)</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.batch_number} · Avail: {b.quantity_available} {b.unit} · Exp: {formatDate(b.expiry_date)}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div><label className={labelCls}>Date *</label><input type="date" required value={txDate} onChange={(e) => setTxDate(e.target.value)} className={inputCls} /></div>
          <div className="sm:col-span-2"><label className={labelCls}>Remarks</label><input type="text" value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Practical session, disposal log, or damage note" className={inputCls} /></div>
        </div>
        <div className="flex justify-end">
          <button type="submit" disabled={saving} className="px-5 py-2 text-sm font-semibold text-white bg-red-700 hover:bg-red-800 rounded-md cursor-pointer disabled:opacity-60">
            {saving ? 'Processing...' : 'Confirm Stock Out'}
          </button>
        </div>
      </form>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-[#0F294A]">Stock-Out History</h2>
        </div>
        {txs.length === 0 ? (
          <EmptyState title="No stock-out transactions yet" description="Permanent consumption, damage, and disposal records will appear here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-600">
                <tr>
                  <th className="text-left px-4 py-2.5">Tx Code</th>
                  <th className="text-left px-4 py-2.5">Item</th>
                  <th className="text-right px-4 py-2.5">Quantity</th>
                  <th className="text-left px-4 py-2.5">Reason</th>
                  <th className="text-left px-4 py-2.5">Date</th>
                  <th className="text-left px-4 py-2.5">Processed By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {txs.map((t) => (
                  <tr key={t.id}>
                    <td className="px-4 py-2.5 font-mono-num text-xs text-slate-600">{t.transaction_code}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-800">{t.item_name}{t.batch_number ? <span className="text-xs text-slate-500"> · Batch {t.batch_number}</span> : null}</td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-xs text-red-700 font-semibold">-{t.quantity} {t.unit}</td>
                    <td className="px-4 py-2.5 text-xs">{t.reason}</td>
                    <td className="px-4 py-2.5 font-mono-num text-xs text-slate-500">{formatDate(t.transaction_date)}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-600">{t.processed_by_name || '—'}</td>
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

// ==================== ISSUE & RETURN ====================
export function IssueReturnView({
  notify,
}: {
  notify: (type: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [issues, setIssues] = useState<IssueRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [issueOpen, setIssueOpen] = useState(false);

  // New issue state
  const [personType, setPersonType] = useState<'Student' | 'Staff'>('Student');
  const [personName, setPersonName] = useState('');
  const [regNo, setRegNo] = useState('');
  const [classYear, setClassYear] = useState('');
  const [staffIdCode, setStaffIdCode] = useState('');
  const [expectedReturnDate, setExpectedReturnDate] = useState(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
  const [purpose, setPurpose] = useState('');
  const [lineItemId, setLineItemId] = useState('');
  const [lineQty, setLineQty] = useState('1');
  const [lineAssetId, setLineAssetId] = useState('');
  const [availableAssets, setAvailableAssets] = useState<EquipmentAsset[]>([]);
  const [saving, setSaving] = useState(false);
  const [showMoreIssue, setShowMoreIssue] = useState(false);

  // Return modal state
  const [returnTarget, setReturnTarget] = useState<{ issue: IssueRecord; line: IssueLine } | null>(null);
  const [retGood, setRetGood] = useState('0');
  const [retDamaged, setRetDamaged] = useState('0');
  const [retCondition, setRetCondition] = useState('Good');
  const [retRemarks, setRetRemarks] = useState('');

  const loadData = useCallback(async () => {
    try {
      const [itRes, issRes] = await Promise.all([
        apiFetch<{ items: InventoryItem[] }>('/api/items?limit=200'),
        apiFetch<{ issues: IssueRecord[] }>(`/api/issues?status=${encodeURIComponent(statusFilter)}&search=${encodeURIComponent(search)}`),
      ]);
      setItems(itRes.items);
      setIssues(issRes.issues);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Unable to load borrowing records.');
    }
  }, [statusFilter, search, notify]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selectedIssueItem = items.find((i) => String(i.id) === lineItemId);

  useEffect(() => {
    if (selectedIssueItem?.tracking_mode === 'asset') {
      apiFetch<{ assets: EquipmentAsset[] }>(`/api/items/${selectedIssueItem.id}`)
        .then((res) => setAvailableAssets(res.assets.filter((a) => a.availability_status === 'Available')))
        .catch(() => setAvailableAssets([]));
    } else {
      setAvailableAssets([]);
      setLineAssetId('');
    }
  }, [selectedIssueItem?.id, selectedIssueItem?.tracking_mode]);

  const handleIssueSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!personName.trim() || !lineItemId) {
      notify('error', 'Borrower name and item are required.');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/issues', {
        method: 'POST',
        body: JSON.stringify({
          person_type: personType,
          person_name: personName.trim(),
          register_number: regNo.trim() || undefined,
          class_and_year: classYear.trim() || undefined,
          staff_id_code: staffIdCode.trim() || undefined,
          expected_return_date: expectedReturnDate,
          purpose: purpose.trim() || undefined,
          items: [
            {
              inventory_item_id: Number(lineItemId),
              equipment_asset_id: lineAssetId ? Number(lineAssetId) : undefined,
              quantity_issued: lineAssetId ? 1 : Number(lineQty),
            },
          ],
        }),
      });
      notify('success', res.message);
      setIssueOpen(false);
      setPersonName('');
      setRegNo('');
      setClassYear('');
      setStaffIdCode('');
      setPurpose('');
      setLineItemId('');
      setLineQty('1');
      loadData();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Unable to issue item.');
    } finally {
      setSaving(false);
    }
  };

  const handleReturnSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnTarget) return;
    try {
      const res = await apiFetch<{ message: string }>(`/api/issues/${returnTarget.issue.id}/return`, {
        method: 'POST',
        body: JSON.stringify({
          issue_item_id: returnTarget.line.id,
          quantity_returned: Number(retGood) || 0,
          damaged_quantity: Number(retDamaged) || 0,
          condition_on_return: retCondition,
          remarks: retRemarks.trim() || undefined,
        }),
      });
      notify('success', res.message);
      setReturnTarget(null);
      loadData();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Return failed.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F294A]">Issue &amp; Return</h1>
          <p className="text-sm text-slate-500 mt-1">Manage temporary student and staff borrowing, partial returns, damaged returns, and overdue alerts.</p>
        </div>
        <button
          type="button"
          onClick={() => { setShowMoreIssue(false); setIssueOpen(true); }}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#1D5EA8] hover:bg-[#174C89] rounded-md cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          New Issue
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search issue ID, student/staff name, register no..." className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md" />
        </div>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white">
          <option value="all">All Statuses</option>
          <option value="pending">Pending Returns</option>
          <option value="overdue">Overdue Only</option>
          <option value="Partially Returned">Partially Returned</option>
          <option value="Returned">Completed Returns</option>
        </select>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {issues.length === 0 ? (
          <EmptyState title="No issue records found" description="Temporary equipment, glassware, slide, or chart loans will appear here." actionLabel="New Issue" onAction={() => setIssueOpen(true)} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-600">
                <tr>
                  <th className="text-left px-4 py-3">Issue ID</th>
                  <th className="text-left px-4 py-3">Borrower</th>
                  <th className="text-left px-4 py-3">Issued Item(s)</th>
                  <th className="text-left px-4 py-3">Due Date</th>
                  <th className="text-left px-4 py-3">Status</th>
                  <th className="text-right px-4 py-3">Return Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {issues.map((iss) => (
                  <tr key={iss.id} className="align-top hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono-num text-xs text-slate-600">
                      <div className="font-semibold text-[#0F294A]">{iss.issue_code}</div>
                      <div>{formatDate(iss.issue_date)}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-800">{iss.person_name}</div>
                      <div className="text-xs text-slate-500">
                        {[iss.person_type, iss.register_number || iss.staff_id_code, iss.class_and_year].filter(Boolean).join(' · ')}
                      </div>
                    </td>
                    <td className="px-4 py-3 space-y-1.5">
                      {iss.items.map((ln) => (
                        <div key={ln.id} className="text-xs text-slate-700">
                          <span className="font-medium">{ln.item_name}</span>
                          {ln.asset_number ? ` (${ln.asset_number})` : ''} · Issued {ln.quantity_issued} · Pending{' '}
                          <span className={ln.quantity_pending > 0 ? 'font-semibold text-amber-700' : 'text-emerald-700'}>
                            {ln.quantity_pending}
                          </span>
                        </div>
                      ))}
                    </td>
                    <td className="px-4 py-3 font-mono-num text-xs">
                      <div className={iss.is_overdue ? 'text-red-700 font-semibold' : 'text-slate-600'}>
                        {formatDate(iss.expected_return_date)}
                      </div>
                      {iss.is_overdue ? <StatusText label="Overdue" tone="danger" /> : null}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText
                        label={iss.status}
                        tone={iss.status === 'Returned' ? 'nominal' : iss.is_overdue ? 'danger' : 'warning'}
                      />
                    </td>
                    <td className="px-4 py-3 text-right space-y-1">
                      {iss.items
                        .filter((ln) => ln.quantity_pending > 0)
                        .map((ln) => (
                          <button
                            key={ln.id}
                            type="button"
                            onClick={() => {
                              setReturnTarget({ issue: iss, line: ln });
                              setRetGood(String(ln.quantity_pending));
                              setRetDamaged('0');
                              setRetCondition('Good');
                              setRetRemarks('');
                            }}
                            className="px-3 py-1.5 text-xs font-medium text-white bg-[#0F294A] hover:bg-[#163761] rounded-md cursor-pointer block ml-auto"
                          >
                            Record Return
                          </button>
                        ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* New Issue Modal */}
      <Modal open={issueOpen} title="Issue Laboratory Item" onClose={() => setIssueOpen(false)} maxWidth="max-w-xl">
        <form onSubmit={handleIssueSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className={labelCls}>Borrower Type</label>
              <select value={personType} onChange={(e) => setPersonType(e.target.value as 'Student' | 'Staff')} className={inputCls}>
                <option value="Student">Student</option>
                <option value="Staff">Staff</option>
              </select>
            </div>
            <div className="sm:col-span-2"><label className={labelCls}>Borrower Name *</label><input required value={personName} onChange={(e) => setPersonName(e.target.value)} className={inputCls} /></div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="sm:col-span-2">
              <label className={labelCls}>Item to Issue *</label>
              <select required value={lineItemId} onChange={(e) => setLineItemId(e.target.value)} className={inputCls}>
                <option value="">— Select Available Item —</option>
                {items.filter((i) => i.available_quantity > 0).map((it) => (
                  <option key={it.id} value={it.id}>{it.item_code} — {it.name} (Avail: {it.available_quantity} {it.unit})</option>
                ))}
              </select>
            </div>
            {selectedIssueItem?.tracking_mode === 'asset' ? (
              <div>
                <label className={labelCls}>Asset ID *</label>
                <select required value={lineAssetId} onChange={(e) => setLineAssetId(e.target.value)} className={inputCls}>
                  <option value="">— Asset —</option>
                  {availableAssets.map((a) => (
                    <option key={a.id} value={a.id}>{a.asset_number}</option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className={labelCls}>Quantity *</label>
                <input type="number" step="any" min="0.01" required value={lineQty} onChange={(e) => setLineQty(e.target.value)} className={`${inputCls} font-mono-num`} />
              </div>
            )}
          </div>

          <div className="max-w-xs">
            <label className={labelCls}>Expected Return Date *</label>
            <input type="date" required value={expectedReturnDate} onChange={(e) => setExpectedReturnDate(e.target.value)} className={inputCls} />
          </div>

          <OptionalFieldsSection open={showMoreIssue} onToggle={() => setShowMoreIssue((prev) => !prev)} label="Borrower & purpose details (optional)">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {personType === 'Student' ? (
                <>
                  <div><label className={labelCls}>Register Number</label><input value={regNo} onChange={(e) => setRegNo(e.target.value)} className={inputCls} /></div>
                  <div><label className={labelCls}>Class &amp; Year</label><input value={classYear} onChange={(e) => setClassYear(e.target.value)} placeholder="e.g., B.Sc Zoology II" className={inputCls} /></div>
                </>
              ) : (
                <div><label className={labelCls}>Staff ID</label><input value={staffIdCode} onChange={(e) => setStaffIdCode(e.target.value)} className={inputCls} /></div>
              )}
              <div className={personType === 'Student' ? 'sm:col-span-2' : ''}>
                <label className={labelCls}>Purpose</label>
                <input value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="Practical lab / demo" className={inputCls} />
              </div>
            </div>
          </OptionalFieldsSection>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setIssueOpen(false)} className="px-4 py-2 text-sm border border-slate-300 rounded-md cursor-pointer">Cancel</button>
            <button type="submit" disabled={saving} className="px-5 py-2 text-sm font-semibold text-white bg-[#1D5EA8] rounded-md cursor-pointer">{saving ? 'Issuing...' : 'Issue Item'}</button>
          </div>
        </form>
      </Modal>

      {/* Return Modal */}
      <Modal
        open={Boolean(returnTarget)}
        title="Record Item Return"
        subtitle={returnTarget ? `${returnTarget.issue.issue_code} · ${returnTarget.line.item_name} · Pending: ${returnTarget.line.quantity_pending}` : ''}
        onClose={() => setReturnTarget(null)}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleReturnSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div><label className={labelCls}>Returned in Good Condition</label><input type="number" min="0" step="any" value={retGood} onChange={(e) => setRetGood(e.target.value)} className={`${inputCls} font-mono-num`} /></div>
            <div><label className={labelCls}>Returned Damaged</label><input type="number" min="0" step="any" value={retDamaged} onChange={(e) => setRetDamaged(e.target.value)} className={`${inputCls} font-mono-num`} /></div>
          </div>
          <div>
            <label className={labelCls}>Condition on Return</label>
            <select value={retCondition} onChange={(e) => setRetCondition(e.target.value)} className={inputCls}>
              <option value="Good">Good</option>
              <option value="Fair">Fair</option>
              <option value="Needs Repair">Needs Repair</option>
              <option value="Damaged">Damaged</option>
            </select>
          </div>
          <div><label className={labelCls}>Remarks</label><input value={retRemarks} onChange={(e) => setRetRemarks(e.target.value)} className={inputCls} /></div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setReturnTarget(null)} className="px-4 py-2 text-sm border border-slate-300 rounded-md cursor-pointer">Cancel</button>
            <button type="submit" className="px-5 py-2 text-sm font-semibold text-white bg-[#0F294A] rounded-md cursor-pointer">Save Return</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

// ==================== SUPPLIERS ====================
export function SuppliersView({
  user,
  notify,
}: {
  user: AuthUser;
  notify: (type: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [showMoreSupplier, setShowMoreSupplier] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<Supplier | null>(null);
  const [detail, setDetail] = useState<{
    supplier: Supplier;
    purchases: Array<{ id: number; receipt_number: string; invoice_number: string | null; received_date: string; total_cost: number }>;
    items: Array<{ id: number; item_code: string; name: string; available_quantity: number; unit: string; category_name: string }>;
  } | null>(null);

  const loadSuppliers = useCallback(async () => {
    try {
      const res = await apiFetch<{ suppliers: Supplier[] }>(`/api/suppliers?search=${encodeURIComponent(search)}`);
      setSuppliers(res.suppliers);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Unable to load suppliers.');
    }
  }, [search, notify]);

  useEffect(() => {
    loadSuppliers();
  }, [loadSuppliers]);

  const openAdd = () => {
    setEditing(null);
    setForm({});
    setShowMoreSupplier(false);
    setFormOpen(true);
  };

  const openEdit = (s: Supplier) => {
    setEditing(s);
    setForm({
      name: s.name,
      contact_person: s.contact_person || '',
      phone: s.phone || '',
      email: s.email || '',
      address: s.address || '',
      gst_number: s.gst_number || '',
      supplier_category: s.supplier_category || '',
      remarks: s.remarks || '',
    });
    setShowMoreSupplier(false);
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        const res = await apiFetch<{ message: string }>(`/api/suppliers/${editing.id}`, { method: 'PUT', body: JSON.stringify(form) });
        notify('success', res.message);
      } else {
        const res = await apiFetch<{ message: string }>('/api/suppliers', { method: 'POST', body: JSON.stringify(form) });
        notify('success', res.message);
      }
      setFormOpen(false);
      loadSuppliers();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to save supplier.');
    }
  };

  const openSupplierDetail = async (id: number) => {
    try {
      const res = await apiFetch<typeof detail>(`/api/suppliers/${id}`);
      setDetail(res);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to load supplier history.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F294A]">Supplier Management</h1>
          <p className="text-sm text-slate-500 mt-1">Directory of laboratory vendors, contacts, optional GST numbers, and purchase history.</p>
        </div>
        <button type="button" onClick={openAdd} className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#1D5EA8] rounded-md cursor-pointer">
          <Plus className="w-4 h-4" />
          Add Supplier
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-4">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search suppliers by name, contact, phone, category..." className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md" />
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {suppliers.length === 0 ? (
          <EmptyState title="No suppliers registered yet" description="Add scientific equipment, chemical, glassware, or chart suppliers here." actionLabel="Add Supplier" onAction={openAdd} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-600">
                <tr>
                  <th className="text-left px-4 py-3">ID</th>
                  <th className="text-left px-4 py-3">Supplier Name</th>
                  <th className="text-left px-4 py-3">Contact</th>
                  <th className="text-left px-4 py-3">Category / GST</th>
                  <th className="text-right px-4 py-3">Purchases</th>
                  <th className="text-right px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {suppliers.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono-num text-xs text-slate-600">{s.supplier_code}</td>
                    <td className="px-4 py-3 font-semibold text-slate-800">{s.name}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{[s.contact_person, s.phone].filter(Boolean).join(' · ') || '—'}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{[s.supplier_category, s.gst_number ? `GST ${s.gst_number}` : null].filter(Boolean).join(' · ') || '—'}</td>
                    <td className="px-4 py-3 text-right font-mono-num text-xs">{s.purchase_count ?? 0} · {formatCurrency(s.total_purchased ?? 0)}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button type="button" onClick={() => openSupplierDetail(s.id)} className="p-1.5 rounded text-slate-600 hover:bg-slate-100 cursor-pointer" title="View history"><Eye className="w-4 h-4" /></button>
                      <button type="button" onClick={() => openEdit(s)} className="p-1.5 rounded text-slate-600 hover:bg-slate-100 cursor-pointer" title="Edit"><Pencil className="w-4 h-4" /></button>
                      {user.role === 'Administrator' && (
                        <button type="button" onClick={() => setArchiveTarget(s)} className="p-1.5 rounded text-slate-600 hover:bg-slate-100 cursor-pointer" title="Archive"><Archive className="w-4 h-4" /></button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal open={formOpen} title={editing ? `Edit ${editing.name}` : 'Add Supplier'} onClose={() => setFormOpen(false)} maxWidth="max-w-lg">
        <form onSubmit={handleSave} className="space-y-4">
          <div><label className={labelCls}>Supplier Name *</label><input required value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputCls} /></div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div><label className={labelCls}>Contact Person</label><input value={form.contact_person || ''} onChange={(e) => setForm({ ...form, contact_person: e.target.value })} className={inputCls} /></div>
            <div><label className={labelCls}>Phone</label><input value={form.phone || ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={inputCls} /></div>
          </div>
          <OptionalFieldsSection open={showMoreSupplier} onToggle={() => setShowMoreSupplier((prev) => !prev)} label="More details (optional)">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div><label className={labelCls}>Email</label><input type="email" value={form.email || ''} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputCls} /></div>
              <div><label className={labelCls}>GST Number</label><input value={form.gst_number || ''} onChange={(e) => setForm({ ...form, gst_number: e.target.value })} className={inputCls} /></div>
            </div>
            <div><label className={labelCls}>Category</label><input value={form.supplier_category || ''} onChange={(e) => setForm({ ...form, supplier_category: e.target.value })} placeholder="Chemicals / Equipment / Glassware" className={inputCls} /></div>
            <div><label className={labelCls}>Address</label><textarea rows={2} value={form.address || ''} onChange={(e) => setForm({ ...form, address: e.target.value })} className={inputCls} /></div>
            <div><label className={labelCls}>Remarks</label><input value={form.remarks || ''} onChange={(e) => setForm({ ...form, remarks: e.target.value })} className={inputCls} /></div>
          </OptionalFieldsSection>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setFormOpen(false)} className="px-4 py-2 text-sm border border-slate-300 rounded-md cursor-pointer">Cancel</button>
            <button type="submit" className="px-5 py-2 text-sm font-semibold text-white bg-[#1D5EA8] rounded-md cursor-pointer">Save Supplier</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(detail)} title={detail?.supplier.name || ''} subtitle={detail?.supplier.supplier_code} onClose={() => setDetail(null)} maxWidth="max-w-2xl">
        {detail && (
          <div className="space-y-4">
            <p className="text-xs text-slate-600">{[detail.supplier.contact_person, detail.supplier.phone, detail.supplier.email, detail.supplier.address].filter(Boolean).join(' · ') || 'No contact info recorded.'}</p>
            <div>
              <h4 className="text-xs font-semibold text-[#0F294A] mb-2">Purchase History ({detail.purchases.length})</h4>
              <div className="border border-slate-200 rounded-md overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50"><tr><th className="text-left px-3 py-2">Receipt</th><th className="text-left px-3 py-2">Invoice</th><th className="text-left px-3 py-2">Date</th><th className="text-right px-3 py-2">Cost</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {detail.purchases.length === 0 ? <tr><td colSpan={4} className="px-3 py-4 text-center text-slate-400">No purchases yet.</td></tr> : detail.purchases.map((p) => (
                      <tr key={p.id}><td className="px-3 py-2 font-mono-num">{p.receipt_number}</td><td className="px-3 py-2">{p.invoice_number || '—'}</td><td className="px-3 py-2 font-mono-num">{formatDate(p.received_date)}</td><td className="px-3 py-2 text-right font-mono-num">{formatCurrency(p.total_cost)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div>
              <h4 className="text-xs font-semibold text-[#0F294A] mb-2">Linked Inventory Items ({detail.items.length})</h4>
              <div className="text-xs text-slate-600 space-y-1">
                {detail.items.length === 0 ? 'No linked items yet.' : detail.items.map((it) => (
                  <div key={it.id}>{it.item_code} — {it.name} ({it.category_name} · {it.available_quantity} {it.unit})</div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title="Archive Supplier"
        message={`Archive "${archiveTarget?.name}"? Existing purchase history will stay preserved.`}
        confirmLabel="Archive"
        destructive
        onConfirm={async () => {
          if (!archiveTarget) return;
          await apiFetch(`/api/suppliers/${archiveTarget.id}/archive`, { method: 'POST' });
          notify('success', 'Supplier archived.');
          setArchiveTarget(null);
          loadSuppliers();
        }}
        onCancel={() => setArchiveTarget(null)}
      />
    </div>
  );
}
