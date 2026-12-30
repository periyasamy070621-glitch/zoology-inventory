import React, { useState, useEffect, useCallback } from 'react';
import { Plus, Search, Eye, Pencil, Archive, RotateCcw, Upload } from 'lucide-react';
import { apiFetch } from '../api';
import type {
  AuthUser,
  CategorySlug,
  ChemicalBatch,
  EquipmentAsset,
  InventoryItem,
  MaintenanceRecord,
  Supplier,
} from '../types';
import {
  Modal,
  ConfirmDialog,
  StatusText,
  EmptyState,
  Pagination,
  OptionalFieldsSection,
  formatCurrency,
  formatDate,
  inputCls,
  labelCls,
} from './SharedUI';

const CATEGORY_META: Record<CategorySlug, { title: string; subtitle: string; addLabel: string; defaultUnit: string }> = {
  equipment: {
    title: 'Equipment Management',
    subtitle: 'Track microscopes, centrifuges, incubators, balances, and kits by bulk quantity or individual asset number.',
    addLabel: 'Add Equipment',
    defaultUnit: 'Units',
  },
  chemicals: {
    title: 'Chemicals Management',
    subtitle: 'Batch-level reagent tracking with independent expiry dates, FIFO issue priority, hazard notes, and SDS references.',
    addLabel: 'Add Chemical',
    defaultUnit: 'mL',
  },
  glassware: {
    title: 'Glassware Management',
    subtitle: 'Manage beakers, test tubes, cylinders, Petri dishes, flasks, pipettes, and breakage quantities.',
    addLabel: 'Add Glassware',
    defaultUnit: 'Pieces',
  },
  specimens: {
    title: 'Specimen Management',
    subtitle: 'Zoological preserved, museum, and anatomical specimen register with scientific classification and container tracking.',
    addLabel: 'Add Specimen',
    defaultUnit: 'Jars',
  },
  slides: {
    title: 'Slide Management',
    subtitle: 'Prepared microscope slide catalogue with staining method, tissue/organ, box number, and shelf location.',
    addLabel: 'Add Slide',
    defaultUnit: 'Slides',
  },
  charts: {
    title: 'Chart Management',
    subtitle: 'Physical educational wall charts and zoological/anatomical teaching models (separate from dashboard analytics).',
    addLabel: 'Add Chart / Model',
    defaultUnit: 'Pieces',
  },
  consumables: {
    title: 'Laboratory Consumables',
    subtitle: 'Gloves, masks, filter paper, cotton, tissues, and disposable supplies with low-stock monitoring.',
    addLabel: 'Add Consumable',
    defaultUnit: 'Packs',
  },
  others: {
    title: 'Other Materials',
    subtitle: 'Custom inventory records for laboratory materials outside the seven primary categories.',
    addLabel: 'Add Material',
    defaultUnit: 'Units',
  },
};

export function InventoryModuleView({
  categorySlug,
  user,
  notify,
}: {
  categorySlug: CategorySlug;
  user: AuthUser;
  notify: (type: 'success' | 'error' | 'info', message: string) => void;
}) {
  const meta = CATEGORY_META[categorySlug];
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [conditionFilter, setConditionFilter] = useState('all');
  const [expiryFilter, setExpiryFilter] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  // Add / Edit modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [formData, setFormData] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [showMoreFields, setShowMoreFields] = useState(false);

  // Archive confirm
  const [archiveTarget, setArchiveTarget] = useState<InventoryItem | null>(null);

  // Detail modal
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailData, setDetailData] = useState<{
    item: InventoryItem;
    assets: EquipmentAsset[];
    maintenance: MaintenanceRecord[];
    batches: ChemicalBatch[];
    transactions: Array<{ id: number; transaction_code: string; transaction_type: string; quantity: number; unit: string; reason: string | null; transaction_date: string; batch_number?: string | null }>;
    borrowing: Array<{ id: number; issue_code: string; person_type: string; person_name: string; quantity_issued: number; quantity_pending: number; issue_date: string; expected_return_date: string; issue_status: string; asset_number?: string | null }>;
  } | null>(null);
  const [detailTab, setDetailTab] = useState<'overview' | 'assets' | 'maintenance' | 'batches' | 'history'>('overview');

  // Sub-forms inside detail modal
  const [newAssetNo, setNewAssetNo] = useState('');
  const [newAssetSerial, setNewAssetSerial] = useState('');
  const [newAssetLoc, setNewAssetLoc] = useState('');
  const [maintType, setMaintType] = useState('Calibration');
  const [maintDate, setMaintDate] = useState(new Date().toISOString().slice(0, 10));
  const [maintNextDue, setMaintNextDue] = useState('');
  const [maintBy, setMaintBy] = useState('');
  const [maintCost, setMaintCost] = useState('0');
  const [batchNo, setBatchNo] = useState('');
  const [batchQty, setBatchQty] = useState('');
  const [batchExpiry, setBatchExpiry] = useState('');
  const [batchMfg, setBatchMfg] = useState('');
  const [batchLoc, setBatchLoc] = useState('');

  const loadSuppliers = useCallback(async () => {
    try {
      const res = await apiFetch<{ suppliers: Supplier[] }>('/api/suppliers');
      setSuppliers(res.suppliers);
    } catch {
      // non-fatal
    }
  }, []);

  const loadItems = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        category: categorySlug,
        page: String(page),
        limit: '15',
        archived: showArchived ? '1' : '0',
      });
      if (search.trim()) qs.set('search', search.trim());
      if (conditionFilter !== 'all') qs.set('condition', conditionFilter);
      if (lowStockOnly) qs.set('low_stock', '1');
      if (expiryFilter) qs.set('expiry', expiryFilter);

      const res = await apiFetch<{
        items: InventoryItem[];
        pagination: { total: number; page: number; totalPages: number };
      }>(`/api/items?${qs.toString()}`);
      setItems(res.items);
      setTotal(res.pagination.total);
      setTotalPages(res.pagination.totalPages);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Unable to load inventory.');
    } finally {
      setLoading(false);
    }
  }, [categorySlug, page, search, conditionFilter, lowStockOnly, expiryFilter, showArchived, notify]);

  useEffect(() => {
    setPage(1);
    setExpiryFilter('');
    setLowStockOnly(false);
    setShowArchived(false);
    setConditionFilter('all');
  }, [categorySlug]);

  useEffect(() => {
    loadItems();
    loadSuppliers();
  }, [loadItems, loadSuppliers]);

  const openAddModal = () => {
    setEditingItem(null);
    setFormData({
      unit: meta.defaultUnit,
      tracking_mode: 'quantity',
      condition_status: 'Good',
      maintenance_status: 'Not Required',
      calibration_status: 'Not Required',
      quantity: '0',
      min_stock_level: '0',
      purchase_cost: '0',
    });
    setShowMoreFields(false);
    setFormOpen(true);
  };

  const openEditModal = (it: InventoryItem) => {
    setEditingItem(it);
    setFormData({
      item_code: it.item_code,
      name: it.name,
      sub_category: it.sub_category || '',
      brand: it.brand || '',
      model_number: it.model_number || '',
      serial_number: it.serial_number || '',
      tracking_mode: it.tracking_mode,
      unit: it.unit,
      capacity: it.capacity || '',
      quantity: String(it.available_quantity),
      damaged_quantity: String(it.damaged_quantity),
      min_stock_level: String(it.min_stock_level),
      purchase_date: it.purchase_date || '',
      purchase_cost: String(it.purchase_cost),
      supplier_id: it.supplier_id ? String(it.supplier_id) : '',
      warranty_details: it.warranty_details || '',
      storage_location: it.storage_location || '',
      condition_status: it.condition_status,
      maintenance_status: it.maintenance_status || 'Not Required',
      calibration_status: it.calibration_status || 'Not Required',
      last_maintenance_date: it.last_maintenance_date || '',
      next_maintenance_date: it.next_maintenance_date || '',
      photo_url: it.photo_url || '',
      description: it.description || '',
      chemical_formula: it.chemical_formula || '',
      cas_number: it.cas_number || '',
      hazard_classification: it.hazard_classification || '',
      safety_precautions: it.safety_precautions || '',
      sds_reference: it.sds_reference || '',
      common_name: it.common_name || '',
      scientific_name: it.sp_scientific_name || it.slide_scientific_name || '',
      kingdom: it.kingdom || '',
      phylum: it.phylum || '',
      tax_class: it.tax_class || '',
      tax_order: it.tax_order || '',
      family: it.family || '',
      genus: it.genus || '',
      species: it.species || '',
      specimen_type: it.specimen_type || '',
      preservation_method: it.preservation_method || '',
      preservative_used: it.preservative_used || '',
      collection_source: it.collection_source || '',
      collection_date: it.collection_date || '',
      container_number: it.container_number || '',
      specimen_name: it.slide_specimen_name || '',
      slide_type: it.slide_type || '',
      preparation_method: it.preparation_method || '',
      staining_method: it.staining_method || '',
      tissue_or_organ: it.tissue_or_organ || '',
      slide_box_number: it.slide_box_number || '',
      shelf_number: it.shelf_number || '',
      preparation_date: it.preparation_date || '',
      prepared_by: it.prepared_by || '',
      subject: it.subject || '',
      material_type: it.material_type || '',
      topic: it.topic || '',
      material_size: it.material_size || '',
      material_composition: it.material_composition || '',
    });
    setShowMoreFields(false);
    setFormOpen(true);
  };

  const handlePhotoUpload = async (file: File) => {
    setUploadingPhoto(true);
    try {
      const fd = new FormData();
      fd.append('photo', file);
      const res = await apiFetch<{ url: string }>('/api/uploads/photo', { method: 'POST', body: fd });
      setFormData((prev) => ({ ...prev, photo_url: res.url }));
      notify('success', 'Photograph uploaded.');
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Photo upload failed.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name?.trim()) {
      notify('error', 'Item name is required.');
      return;
    }
    setSaving(true);
    try {
      const payload = { ...formData, category_slug: categorySlug };
      if (editingItem) {
        const res = await apiFetch<{ message: string }>(`/api/items/${editingItem.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        notify('success', res.message);
      } else {
        const res = await apiFetch<{ message: string }>('/api/items', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        notify('success', res.message);
      }
      setFormOpen(false);
      loadItems();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleArchiveConfirm = async () => {
    if (!archiveTarget) return;
    try {
      const endpoint = archiveTarget.is_archived ? 'restore' : 'archive';
      const res = await apiFetch<{ message: string }>(`/api/items/${archiveTarget.id}/${endpoint}`, {
        method: 'POST',
      });
      notify('success', res.message);
      setArchiveTarget(null);
      loadItems();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const openDetailModal = async (it: InventoryItem, tab: typeof detailTab = 'overview') => {
    try {
      const res = await apiFetch<typeof detailData>(`/api/items/${it.id}`);
      setDetailData(res);
      setDetailTab(tab);
      setDetailOpen(true);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Unable to fetch details.');
    }
  };

  const addEquipmentAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailData || !newAssetNo.trim()) return;
    try {
      const res = await apiFetch<{ message: string }>(`/api/items/${detailData.item.id}/assets`, {
        method: 'POST',
        body: JSON.stringify({
          asset_number: newAssetNo.trim(),
          serial_number: newAssetSerial.trim() || undefined,
          storage_location: newAssetLoc.trim() || detailData.item.storage_location || undefined,
        }),
      });
      notify('success', res.message);
      setNewAssetNo('');
      setNewAssetSerial('');
      setNewAssetLoc('');
      openDetailModal(detailData.item, 'assets');
      loadItems();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to add asset.');
    }
  };

  const addMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailData) return;
    try {
      const res = await apiFetch<{ message: string }>(`/api/items/${detailData.item.id}/maintenance`, {
        method: 'POST',
        body: JSON.stringify({
          maintenance_type: maintType,
          maintenance_date: maintDate,
          next_due_date: maintNextDue || undefined,
          performed_by: maintBy || undefined,
          cost: Number(maintCost) || 0,
        }),
      });
      notify('success', res.message);
      setMaintNextDue('');
      setMaintBy('');
      setMaintCost('0');
      openDetailModal(detailData.item, 'maintenance');
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to log maintenance.');
    }
  };

  const addChemicalBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailData || !batchNo.trim() || !batchQty) return;
    try {
      const res = await apiFetch<{ message: string }>(`/api/items/${detailData.item.id}/batches`, {
        method: 'POST',
        body: JSON.stringify({
          batch_number: batchNo.trim(),
          quantity: Number(batchQty),
          expiry_date: batchExpiry || undefined,
          manufacturer: batchMfg || undefined,
          storage_location: batchLoc || detailData.item.storage_location || undefined,
        }),
      });
      notify('success', res.message);
      setBatchNo('');
      setBatchQty('');
      setBatchExpiry('');
      setBatchMfg('');
      setBatchLoc('');
      openDetailModal(detailData.item, 'batches');
      loadItems();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to add batch.');
    }
  };

  const setField = (k: string, v: string) => setFormData((prev) => ({ ...prev, [k]: v }));
  const todayIso = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-5">
      {/* Page Heading */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F294A]">{meta.title}</h1>
          <p className="text-sm text-slate-500 mt-1 max-w-2xl">{meta.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#1D5EA8] hover:bg-[#174C89] rounded-md cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          {meta.addLabel}
        </button>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder={
              categorySlug === 'specimens'
                ? 'Search by name, scientific name, phylum, family, ID...'
                : categorySlug === 'slides'
                  ? 'Search by slide, specimen, box number, type...'
                  : 'Search by ID, name, brand, formula, location...'
            }
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D5EA8]/30 focus:border-[#1D5EA8]"
          />
        </div>

        <select
          aria-label="Filter by condition"
          value={conditionFilter}
          onChange={(e) => {
            setConditionFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
        >
          <option value="all">All Conditions</option>
          <option value="Good">Good</option>
          <option value="Fair">Fair</option>
          <option value="Needs Repair">Needs Repair</option>
          <option value="Damaged">Damaged</option>
        </select>

        {categorySlug === 'chemicals' && (
          <select
            aria-label="Filter by expiry"
            value={expiryFilter}
            onChange={(e) => {
              setExpiryFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
          >
            <option value="">All Expiry States</option>
            <option value="expiring">Near Expiry</option>
            <option value="expired">Expired Batches</option>
          </select>
        )}

        <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap">
          <input
            type="checkbox"
            checked={lowStockOnly}
            onChange={(e) => {
              setLowStockOnly(e.target.checked);
              setPage(1);
            }}
            className="rounded border-slate-300"
          />
          Low stock only
        </label>

        {user.role === 'Administrator' && (
          <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => {
                setShowArchived(e.target.checked);
                setPage(1);
              }}
              className="rounded border-slate-300"
            />
            View archived
          </label>
        )}
      </div>

      {/* Main Data Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading inventory records...</div>
        ) : items.length === 0 ? (
          <EmptyState
            title={`No ${meta.title.replace(' Management', '').toLowerCase()} records found`}
            description={
              search || conditionFilter !== 'all' || lowStockOnly || expiryFilter
                ? 'Try clearing your search or filters to view all records.'
                : `Start building the official Department of Zoology register by adding your first entry.`
            }
            actionLabel={showArchived ? undefined : meta.addLabel}
            onAction={showArchived ? undefined : openAddModal}
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-3 font-semibold">Item ID</th>
                    <th className="text-left px-4 py-3 font-semibold">Name &amp; Details</th>
                    {categorySlug === 'chemicals' && <th className="text-left px-4 py-3 font-semibold">Batches / Next Expiry</th>}
                    {categorySlug === 'specimens' && <th className="text-left px-4 py-3 font-semibold">Taxonomy / Container</th>}
                    {categorySlug === 'slides' && <th className="text-left px-4 py-3 font-semibold">Box / Shelf</th>}
                    {categorySlug === 'charts' && <th className="text-left px-4 py-3 font-semibold">Type / Subject</th>}
                    <th className="text-right px-4 py-3 font-semibold">Available</th>
                    <th className="text-right px-4 py-3 font-semibold">Total</th>
                    <th className="text-left px-4 py-3 font-semibold">Location</th>
                    <th className="text-left px-4 py-3 font-semibold">Condition</th>
                    <th className="text-right px-4 py-3 font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((it) => {
                    const isLow = it.min_stock_level > 0 && it.available_quantity <= it.min_stock_level;
                    return (
                      <tr key={it.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-mono-num text-xs text-slate-600 whitespace-nowrap">{it.item_code}</td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-800">{it.name}</div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {[
                              it.sub_category,
                              it.brand,
                              it.chemical_formula,
                              it.capacity,
                              categorySlug === 'equipment' && it.tracking_mode === 'asset' ? `Asset-tracked (${it.asset_count ?? 0})` : null,
                            ]
                              .filter(Boolean)
                              .join(' · ') || '—'}
                          </div>
                        </td>

                        {categorySlug === 'chemicals' && (
                          <td className="px-4 py-3 text-xs">
                            <div className="font-mono-num text-slate-700">
                              {it.batch_count ?? 0} batch{(it.batch_count ?? 0) === 1 ? '' : 'es'}
                              {it.next_expiry_date ? ` · ${formatDate(it.next_expiry_date)}` : ''}
                            </div>
                            {(it.expired_batch_count ?? 0) > 0 ? (
                              <StatusText label={`${it.expired_batch_count} expired`} tone="danger" />
                            ) : (it.expiring_batch_count ?? 0) > 0 ? (
                              <StatusText label={`${it.expiring_batch_count} near expiry`} tone="warning" />
                            ) : null}
                          </td>
                        )}

                        {categorySlug === 'specimens' && (
                          <td className="px-4 py-3 text-xs text-slate-600">
                            <div className="italic">{it.sp_scientific_name || it.common_name || '—'}</div>
                            <div className="text-slate-500">
                              {[it.phylum, it.container_number ? `Jar ${it.container_number}` : null].filter(Boolean).join(' · ') || '—'}
                            </div>
                          </td>
                        )}

                        {categorySlug === 'slides' && (
                          <td className="px-4 py-3 text-xs text-slate-600">
                            <div>{it.slide_box_number ? `Box ${it.slide_box_number}` : '—'}{it.shelf_number ? ` · Shelf ${it.shelf_number}` : ''}</div>
                            <div className="text-slate-500">{[it.slide_type, it.staining_method].filter(Boolean).join(' · ') || '—'}</div>
                          </td>
                        )}

                        {categorySlug === 'charts' && (
                          <td className="px-4 py-3 text-xs text-slate-600">
                            <div>{it.material_type || '—'}</div>
                            <div className="text-slate-500">{[it.subject, it.topic].filter(Boolean).join(' · ') || '—'}</div>
                          </td>
                        )}

                        <td className="px-4 py-3 text-right font-mono-num whitespace-nowrap">
                          <span className={isLow ? 'font-semibold text-amber-700' : 'text-slate-800'}>
                            {it.available_quantity}
                          </span>{' '}
                          <span className="text-xs text-slate-500">{it.unit}</span>
                          {isLow && <div className="text-[11px] text-amber-700 font-medium">Low stock</div>}
                        </td>
                        <td className="px-4 py-3 text-right font-mono-num text-xs text-slate-600 whitespace-nowrap">
                          {it.total_quantity} {it.unit}
                          {it.issued_quantity > 0 && <div className="text-[#1D5EA8]">Issued: {it.issued_quantity}</div>}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">{it.storage_location || '—'}</td>
                        <td className="px-4 py-3">
                          <StatusText
                            label={it.condition_status}
                            tone={
                              it.condition_status === 'Good'
                                ? 'nominal'
                                : it.condition_status === 'Fair'
                                  ? 'warning'
                                  : 'danger'
                            }
                          />
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openDetailModal(it)}
                              title="View details & history"
                              className="p-1.5 rounded text-slate-600 hover:bg-slate-100 hover:text-[#0F294A] cursor-pointer"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            {!it.is_archived && (
                              <button
                                type="button"
                                onClick={() => openEditModal(it)}
                                title="Edit record"
                                className="p-1.5 rounded text-slate-600 hover:bg-slate-100 hover:text-[#1D5EA8] cursor-pointer"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                            )}
                            {user.role === 'Administrator' && (
                              <button
                                type="button"
                                onClick={() => setArchiveTarget(it)}
                                title={it.is_archived ? 'Restore record' : 'Archive record'}
                                className="p-1.5 rounded text-slate-600 hover:bg-slate-100 hover:text-amber-700 cursor-pointer"
                              >
                                {it.is_archived ? <RotateCcw className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination page={page} totalPages={totalPages} total={total} onPageChange={setPage} />
          </>
        )}
      </div>

      {/* Add / Edit Item Modal — Essential fields upfront, extra metadata collapsible */}
      <Modal
        open={formOpen}
        title={editingItem ? `Edit ${editingItem.name}` : meta.addLabel}
        subtitle={`Quick entry · ${meta.title}`}
        onClose={() => setFormOpen(false)}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {/* Core essential fields */}
          <div className="grid grid-cols-1 sm:grid-cols-6 gap-3.5">
            <div className={editingItem ? 'sm:col-span-4' : 'sm:col-span-6'}>
              <label className={labelCls}>
                {categorySlug === 'charts' ? 'Title *' : categorySlug === 'specimens' ? 'Specimen Name *' : categorySlug === 'slides' ? 'Slide Name *' : 'Item Name *'}
              </label>
              <input
                type="text"
                required
                value={formData.name || ''}
                onChange={(e) => setField('name', e.target.value)}
                placeholder="Enter official laboratory name"
                className={inputCls}
              />
            </div>

            {!editingItem && (
              <div className="sm:col-span-2">
                <label className={labelCls}>Initial Quantity</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={formData.quantity || '0'}
                  onChange={(e) => setField('quantity', e.target.value)}
                  className={`${inputCls} font-mono-num`}
                />
              </div>
            )}

            <div className="sm:col-span-2">
              <label className={labelCls}>Unit</label>
              <input
                type="text"
                value={formData.unit || meta.defaultUnit}
                onChange={(e) => setField('unit', e.target.value)}
                placeholder="Units / mL / g / Pieces"
                className={inputCls}
              />
            </div>

            <div className="sm:col-span-2">
              <label className={labelCls}>Min Stock Alert</label>
              <input
                type="number"
                min="0"
                step="any"
                value={formData.min_stock_level || '0'}
                onChange={(e) => setField('min_stock_level', e.target.value)}
                className={`${inputCls} font-mono-num`}
              />
            </div>

            <div className="sm:col-span-3">
              <label className={labelCls}>Storage Location</label>
              <input
                type="text"
                value={formData.storage_location || ''}
                onChange={(e) => setField('storage_location', e.target.value)}
                placeholder="Lab room / Cupboard / Rack"
                className={inputCls}
              />
            </div>

            <div className="sm:col-span-3">
              <label className={labelCls}>Condition</label>
              <select value={formData.condition_status || 'Good'} onChange={(e) => setField('condition_status', e.target.value)} className={inputCls}>
                <option value="Good">Good</option>
                <option value="Fair">Fair</option>
                <option value="Needs Repair">Needs Repair</option>
                <option value="Damaged">Damaged</option>
              </select>
            </div>
          </div>

          {/* 1-2 essential category-specific fields */}
          {categorySlug === 'equipment' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className={labelCls}>Tracking Method</label>
                <select
                  disabled={Boolean(editingItem)}
                  value={formData.tracking_mode || 'quantity'}
                  onChange={(e) => setField('tracking_mode', e.target.value)}
                  className={inputCls}
                >
                  <option value="quantity">Quantity-based (e.g., 20 kits)</option>
                  <option value="asset">Individual Asset IDs (MIC-001)</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>Brand</label>
                <input type="text" value={formData.brand || ''} onChange={(e) => setField('brand', e.target.value)} placeholder="Optional" className={inputCls} />
              </div>
            </div>
          )}

          {categorySlug === 'chemicals' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label className={labelCls}>Chemical Formula</label>
                <input type="text" value={formData.chemical_formula || ''} onChange={(e) => setField('chemical_formula', e.target.value)} placeholder="e.g., CH2O" className={inputCls} />
              </div>
              {!editingItem && (
                <>
                  <div>
                    <label className={labelCls}>Batch Number</label>
                    <input type="text" value={formData.batch_number || ''} onChange={(e) => setField('batch_number', e.target.value)} placeholder="e.g., B2026-01" className={`${inputCls} font-mono-num`} />
                  </div>
                  <div>
                    <label className={labelCls}>Expiry Date</label>
                    <input type="date" value={formData.expiry_date || ''} onChange={(e) => setField('expiry_date', e.target.value)} className={inputCls} />
                  </div>
                </>
              )}
            </div>
          )}

          {categorySlug === 'glassware' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className={labelCls}>Capacity</label>
                <input type="text" value={formData.capacity || ''} onChange={(e) => setField('capacity', e.target.value)} placeholder="e.g., 250 mL" className={inputCls} />
              </div>
              {editingItem && (
                <div>
                  <label className={labelCls}>Damaged Quantity</label>
                  <input type="number" min="0" value={formData.damaged_quantity || '0'} onChange={(e) => setField('damaged_quantity', e.target.value)} className={`${inputCls} font-mono-num`} />
                </div>
              )}
            </div>
          )}

          {categorySlug === 'specimens' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className={labelCls}>Scientific Name</label>
                <input type="text" value={formData.scientific_name || ''} onChange={(e) => setField('scientific_name', e.target.value)} placeholder="Optional" className={`${inputCls} italic`} />
              </div>
              <div>
                <label className={labelCls}>Preservation Method</label>
                <input type="text" value={formData.preservation_method || ''} onChange={(e) => setField('preservation_method', e.target.value)} placeholder="e.g., Wet / Dry / Formalin" className={inputCls} />
              </div>
            </div>
          )}

          {categorySlug === 'slides' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className={labelCls}>Scientific Name</label>
                <input type="text" value={formData.scientific_name || ''} onChange={(e) => setField('scientific_name', e.target.value)} placeholder="Optional" className={`${inputCls} italic`} />
              </div>
              <div>
                <label className={labelCls}>Slide Box Number</label>
                <input type="text" value={formData.slide_box_number || ''} onChange={(e) => setField('slide_box_number', e.target.value)} placeholder="e.g., Box 04" className={inputCls} />
              </div>
            </div>
          )}

          {categorySlug === 'charts' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className={labelCls}>Chart or Model Type</label>
                <select value={formData.material_type || 'Wall Chart'} onChange={(e) => setField('material_type', e.target.value)} className={inputCls}>
                  <option value="Wall Chart">Wall Chart</option>
                  <option value="Zoological Model">Zoological Model</option>
                  <option value="Anatomical Model">Anatomical Model</option>
                  <option value="Display Panel">Display Panel</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>Subject</label>
                <input type="text" value={formData.subject || ''} onChange={(e) => setField('subject', e.target.value)} placeholder="e.g., Anatomy / Ecology" className={inputCls} />
              </div>
            </div>
          )}

          {/* Collapsible optional metadata */}
          <OptionalFieldsSection
            open={showMoreFields}
            onToggle={() => setShowMoreFields((prev) => !prev)}
            label="More details (optional)"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className={labelCls}>Item ID (auto if blank)</label>
                <input
                  type="text"
                  disabled={Boolean(editingItem)}
                  value={formData.item_code || ''}
                  onChange={(e) => setField('item_code', e.target.value)}
                  placeholder="Auto-generated"
                  className={`${inputCls} font-mono-num disabled:bg-slate-50`}
                />
              </div>
              <div>
                <label className={labelCls}>Sub-Category / Type</label>
                <input
                  type="text"
                  value={formData.sub_category || ''}
                  onChange={(e) => setField('sub_category', e.target.value)}
                  placeholder={categorySlug === 'others' ? 'Custom category' : 'Optional sub-type'}
                  className={inputCls}
                />
              </div>
            </div>

            {categorySlug === 'equipment' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-3 border-t border-slate-100">
                <div><label className={labelCls}>Model Number</label><input type="text" value={formData.model_number || ''} onChange={(e) => setField('model_number', e.target.value)} className={inputCls} /></div>
                <div><label className={labelCls}>Serial Number</label><input type="text" value={formData.serial_number || ''} onChange={(e) => setField('serial_number', e.target.value)} className={inputCls} /></div>
                <div><label className={labelCls}>Warranty Details</label><input type="text" value={formData.warranty_details || ''} onChange={(e) => setField('warranty_details', e.target.value)} className={inputCls} /></div>
                <div>
                  <label className={labelCls}>Calibration Status</label>
                  <select value={formData.calibration_status || 'Not Required'} onChange={(e) => setField('calibration_status', e.target.value)} className={inputCls}>
                    <option value="Not Required">Not Required</option>
                    <option value="Calibrated">Calibrated</option>
                    <option value="Due Soon">Due Soon</option>
                    <option value="Overdue">Overdue</option>
                  </select>
                </div>
              </div>
            )}

            {categorySlug === 'chemicals' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-3 border-t border-slate-100">
                <div><label className={labelCls}>CAS Number</label><input type="text" value={formData.cas_number || ''} onChange={(e) => setField('cas_number', e.target.value)} className={inputCls} /></div>
                <div><label className={labelCls}>Hazard Classification</label><input type="text" value={formData.hazard_classification || ''} onChange={(e) => setField('hazard_classification', e.target.value)} placeholder="Corrosive / Flammable" className={inputCls} /></div>
                <div><label className={labelCls}>Safety Precautions</label><input type="text" value={formData.safety_precautions || ''} onChange={(e) => setField('safety_precautions', e.target.value)} className={inputCls} /></div>
                <div><label className={labelCls}>SDS Reference</label><input type="text" value={formData.sds_reference || ''} onChange={(e) => setField('sds_reference', e.target.value)} className={inputCls} /></div>
                {!editingItem && (
                  <div className="sm:col-span-2"><label className={labelCls}>Manufacturer</label><input type="text" value={formData.manufacturer || ''} onChange={(e) => setField('manufacturer', e.target.value)} className={inputCls} /></div>
                )}
              </div>
            )}

            {categorySlug === 'specimens' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-3 border-t border-slate-100">
                <div><label className={labelCls}>Common Name</label><input type="text" value={formData.common_name || ''} onChange={(e) => setField('common_name', e.target.value)} className={inputCls} /></div>
                <div><label className={labelCls}>Phylum</label><input type="text" value={formData.phylum || ''} onChange={(e) => setField('phylum', e.target.value)} className={inputCls} /></div>
                <div><label className={labelCls}>Class</label><input type="text" value={formData.tax_class || ''} onChange={(e) => setField('tax_class', e.target.value)} className={inputCls} /></div>
                <div><label className={labelCls}>Order</label><input type="text" value={formData.tax_order || ''} onChange={(e) => setField('tax_order', e.target.value)} className={inputCls} /></div>
                <div><label className={labelCls}>Family</label><input type="text" value={formData.family || ''} onChange={(e) => setField('family', e.target.value)} className={inputCls} /></div>
                <div><label className={labelCls}>Container No.</label><input type="text" value={formData.container_number || ''} onChange={(e) => setField('container_number', e.target.value)} className={inputCls} /></div>
                <div><label className={labelCls}>Preservative</label><input type="text" value={formData.preservative_used || ''} onChange={(e) => setField('preservative_used', e.target.value)} className={inputCls} /></div>
                <div><label className={labelCls}>Collection Source</label><input type="text" value={formData.collection_source || ''} onChange={(e) => setField('collection_source', e.target.value)} className={inputCls} /></div>
                <div><label className={labelCls}>Collection Date</label><input type="date" value={formData.collection_date || ''} onChange={(e) => setField('collection_date', e.target.value)} className={inputCls} /></div>
                <div><label className={labelCls}>Kingdom</label><input type="text" value={formData.kingdom || ''} onChange={(e) => setField('kingdom', e.target.value)} className={inputCls} /></div>
                <div><label className={labelCls}>Genus</label><input type="text" value={formData.genus || ''} onChange={(e) => setField('genus', e.target.value)} className={inputCls} /></div>
                <div><label className={labelCls}>Species</label><input type="text" value={formData.species || ''} onChange={(e) => setField('species', e.target.value)} className={inputCls} /></div>
              </div>
            )}

            {categorySlug === 'slides' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-3 border-t border-slate-100">
                <div><label className={labelCls}>Specimen Name</label><input type="text" value={formData.specimen_name || ''} onChange={(e) => setField('specimen_name', e.target.value)} className={inputCls} /></div>
                <div><label className={labelCls}>Slide Type</label><input type="text" value={formData.slide_type || ''} onChange={(e) => setField('slide_type', e.target.value)} placeholder="Whole Mount / T.S. / L.S." className={inputCls} /></div>
                <div><label className={labelCls}>Preparation Method</label><input type="text" value={formData.preparation_method || ''} onChange={(e) => setField('preparation_method', e.target.value)} className={inputCls} /></div>
                <div><label className={labelCls}>Staining Method</label><input type="text" value={formData.staining_method || ''} onChange={(e) => setField('staining_method', e.target.value)} className={inputCls} /></div>
                <div><label className={labelCls}>Tissue or Organ</label><input type="text" value={formData.tissue_or_organ || ''} onChange={(e) => setField('tissue_or_organ', e.target.value)} className={inputCls} /></div>
                <div><label className={labelCls}>Shelf Number</label><input type="text" value={formData.shelf_number || ''} onChange={(e) => setField('shelf_number', e.target.value)} className={inputCls} /></div>
                <div><label className={labelCls}>Preparation Date</label><input type="date" value={formData.preparation_date || ''} onChange={(e) => setField('preparation_date', e.target.value)} className={inputCls} /></div>
                <div><label className={labelCls}>Prepared By</label><input type="text" value={formData.prepared_by || ''} onChange={(e) => setField('prepared_by', e.target.value)} className={inputCls} /></div>
              </div>
            )}

            {categorySlug === 'charts' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-3 border-t border-slate-100">
                <div><label className={labelCls}>Topic</label><input type="text" value={formData.topic || ''} onChange={(e) => setField('topic', e.target.value)} className={inputCls} /></div>
                <div><label className={labelCls}>Size / Dimensions</label><input type="text" value={formData.material_size || ''} onChange={(e) => setField('material_size', e.target.value)} className={inputCls} /></div>
                <div><label className={labelCls}>Material</label><input type="text" value={formData.material_composition || ''} onChange={(e) => setField('material_composition', e.target.value)} placeholder="Laminated / PVC" className={inputCls} /></div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-3 border-t border-slate-100">
              <div>
                <label className={labelCls}>Supplier</label>
                <select value={formData.supplier_id || ''} onChange={(e) => setField('supplier_id', e.target.value)} className={inputCls}>
                  <option value="">— Select —</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>Purchase Date</label>
                <input type="date" value={formData.purchase_date || ''} onChange={(e) => setField('purchase_date', e.target.value)} className={inputCls} />
              </div>
              <div>
                <label className={labelCls}>Cost (INR)</label>
                <input type="number" min="0" step="0.01" value={formData.purchase_cost || '0'} onChange={(e) => setField('purchase_cost', e.target.value)} className={`${inputCls} font-mono-num`} />
              </div>
            </div>

            {(categorySlug === 'equipment' || categorySlug === 'specimens') && (
              <div>
                <label className={labelCls}>Photograph (JPG/PNG/WebP max 3 MB)</label>
                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    {uploadingPhoto ? 'Uploading...' : 'Choose Photograph'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handlePhotoUpload(f);
                      }}
                    />
                  </label>
                  {formData.photo_url && <span className="text-xs text-emerald-700 font-medium">Photo attached</span>}
                </div>
              </div>
            )}

            <div>
              <label className={labelCls}>Notes / Description</label>
              <textarea
                rows={2}
                value={formData.description || ''}
                onChange={(e) => setField('description', e.target.value)}
                className={inputCls}
                placeholder="Optional handling or placement notes"
              />
            </div>
          </OptionalFieldsSection>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
            <button type="button" onClick={() => setFormOpen(false)} className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="px-5 py-2 text-sm font-semibold text-white bg-[#1D5EA8] hover:bg-[#174C89] rounded-md cursor-pointer disabled:opacity-60">
              {saving ? 'Saving...' : editingItem ? 'Save Changes' : 'Save Record'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Item Detail Modal with Sub-Records & History */}
      <Modal
        open={detailOpen && Boolean(detailData)}
        title={detailData?.item.name || ''}
        subtitle={detailData ? `${detailData.item.item_code} · ${detailData.item.category_name} · ${detailData.item.storage_location || 'Location not set'}` : ''}
        onClose={() => setDetailOpen(false)}
        maxWidth="max-w-4xl"
      >
        {detailData && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 pb-2">
              {(
                [
                  ['overview', 'Overview'],
                  ...(detailData.item.category_slug === 'equipment'
                    ? [
                        ['assets', `Assets (${detailData.assets.length})`],
                        ['maintenance', `Maintenance (${detailData.maintenance.length})`],
                      ]
                    : []),
                  ...(detailData.item.category_slug === 'chemicals' ? [['batches', `Batches & FIFO (${detailData.batches.length})`]] : []),
                  ['history', 'Stock & Borrowing History'],
                ] as Array<[typeof detailTab, string]>
              ).map(([tab, label]) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setDetailTab(tab)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                    detailTab === tab ? 'bg-[#0F294A] text-white' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {detailTab === 'overview' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 bg-slate-50 border border-slate-200 rounded-md p-4">
                  <div><p className="text-[11px] text-slate-500">Total Physical</p><p className="text-lg font-bold font-mono-num text-[#0F294A]">{detailData.item.total_quantity} {detailData.item.unit}</p></div>
                  <div><p className="text-[11px] text-slate-500">Available</p><p className="text-lg font-bold font-mono-num text-emerald-700">{detailData.item.available_quantity}</p></div>
                  <div><p className="text-[11px] text-slate-500">Issued</p><p className="text-lg font-bold font-mono-num text-[#1D5EA8]">{detailData.item.issued_quantity}</p></div>
                  <div><p className="text-[11px] text-slate-500">Damaged</p><p className="text-lg font-bold font-mono-num text-red-700">{detailData.item.damaged_quantity}</p></div>
                  <div><p className="text-[11px] text-slate-500">Consumed / Exp.</p><p className="text-lg font-bold font-mono-num text-slate-700">{detailData.item.consumed_quantity + detailData.item.expired_quantity}</p></div>
                </div>
                {detailData.item.photo_url && (
                  <img
                    src={detailData.item.photo_url}
                    alt={detailData.item.name}
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    className="max-h-56 rounded-md border border-slate-200 object-cover"
                  />
                )}
                <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3 text-sm">
                  <div><dt className="text-xs text-slate-500">Supplier</dt><dd className="font-medium">{detailData.item.supplier_name || '—'}</dd></div>
                  <div><dt className="text-xs text-slate-500">Purchase Date</dt><dd className="font-mono-num">{formatDate(detailData.item.purchase_date)}</dd></div>
                  <div><dt className="text-xs text-slate-500">Purchase Cost</dt><dd className="font-mono-num">{formatCurrency(detailData.item.purchase_cost)}</dd></div>
                  <div><dt className="text-xs text-slate-500">Condition</dt><dd>{detailData.item.condition_status}</dd></div>
                  <div><dt className="text-xs text-slate-500">Min Stock Level</dt><dd className="font-mono-num">{detailData.item.min_stock_level} {detailData.item.unit}</dd></div>
                  {detailData.item.sp_scientific_name && <div><dt className="text-xs text-slate-500">Scientific Name</dt><dd className="italic">{detailData.item.sp_scientific_name}</dd></div>}
                  {detailData.item.phylum && <div><dt className="text-xs text-slate-500">Classification</dt><dd>{[detailData.item.phylum, detailData.item.tax_class, detailData.item.family].filter(Boolean).join(' / ')}</dd></div>}
                  {detailData.item.chemical_formula && <div><dt className="text-xs text-slate-500">Formula / CAS</dt><dd>{detailData.item.chemical_formula} {detailData.item.cas_number ? `· CAS ${detailData.item.cas_number}` : ''}</dd></div>}
                  {detailData.item.hazard_classification && <div><dt className="text-xs text-slate-500">Hazard Class</dt><dd className="text-red-700 font-medium">{detailData.item.hazard_classification}</dd></div>}
                </dl>
                {detailData.item.description && <p className="text-sm text-slate-600 bg-slate-50 p-3 rounded border border-slate-200">{detailData.item.description}</p>}
              </div>
            )}

            {detailTab === 'assets' && (
              <div className="space-y-4">
                <form onSubmit={addEquipmentAsset} className="grid grid-cols-1 sm:grid-cols-4 gap-3 bg-slate-50 p-4 rounded-md border border-slate-200 items-end">
                  <div><label className={labelCls}>Asset Number *</label><input required value={newAssetNo} onChange={(e) => setNewAssetNo(e.target.value)} placeholder="e.g., MIC-001" className={`${inputCls} font-mono-num`} /></div>
                  <div><label className={labelCls}>Serial No.</label><input value={newAssetSerial} onChange={(e) => setNewAssetSerial(e.target.value)} className={inputCls} /></div>
                  <div><label className={labelCls}>Location</label><input value={newAssetLoc} onChange={(e) => setNewAssetLoc(e.target.value)} placeholder={detailData.item.storage_location || 'Lab bench'} className={inputCls} /></div>
                  <button type="submit" className="py-2 px-4 text-sm font-semibold text-white bg-[#1D5EA8] rounded-md cursor-pointer">Add Asset</button>
                </form>
                <div className="overflow-x-auto border border-slate-200 rounded-md">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-600">
                      <tr>
                        <th className="text-left px-3 py-2">Asset No.</th>
                        <th className="text-left px-3 py-2">Serial No.</th>
                        <th className="text-left px-3 py-2">Location</th>
                        <th className="text-left px-3 py-2">Condition</th>
                        <th className="text-left px-3 py-2">Availability</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {detailData.assets.length === 0 ? (
                        <tr><td colSpan={5} className="px-3 py-6 text-center text-xs text-slate-400">No individual assets registered yet.</td></tr>
                      ) : (
                        detailData.assets.map((a) => (
                          <tr key={a.id}>
                            <td className="px-3 py-2 font-mono-num font-semibold text-[#0F294A]">{a.asset_number}</td>
                            <td className="px-3 py-2 font-mono-num text-xs text-slate-600">{a.serial_number || '—'}</td>
                            <td className="px-3 py-2 text-xs">{a.storage_location || '—'}</td>
                            <td className="px-3 py-2 text-xs">{a.condition_status}</td>
                            <td className="px-3 py-2">
                              <StatusText label={a.availability_status} tone={a.availability_status === 'Available' ? 'nominal' : a.availability_status === 'Issued' ? 'warning' : 'danger'} />
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {detailTab === 'maintenance' && (
              <div className="space-y-4">
                <form onSubmit={addMaintenance} className="grid grid-cols-1 sm:grid-cols-5 gap-3 bg-slate-50 p-4 rounded-md border border-slate-200 items-end">
                  <div><label className={labelCls}>Type</label><input required value={maintType} onChange={(e) => setMaintType(e.target.value)} className={inputCls} /></div>
                  <div><label className={labelCls}>Date</label><input type="date" required value={maintDate} onChange={(e) => setMaintDate(e.target.value)} className={inputCls} /></div>
                  <div><label className={labelCls}>Next Due</label><input type="date" value={maintNextDue} onChange={(e) => setMaintNextDue(e.target.value)} className={inputCls} /></div>
                  <div><label className={labelCls}>Performed By</label><input value={maintBy} onChange={(e) => setMaintBy(e.target.value)} className={inputCls} /></div>
                  <button type="submit" className="py-2 px-4 text-sm font-semibold text-white bg-[#1D5EA8] rounded-md cursor-pointer">Log Service</button>
                </form>
                <div className="overflow-x-auto border border-slate-200 rounded-md">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-600">
                      <tr><th className="text-left px-3 py-2">Date</th><th className="text-left px-3 py-2">Type</th><th className="text-left px-3 py-2">Performed By</th><th className="text-left px-3 py-2">Next Due</th><th className="text-right px-3 py-2">Cost</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {detailData.maintenance.length === 0 ? (
                        <tr><td colSpan={5} className="px-3 py-6 text-center text-xs text-slate-400">No maintenance logs recorded.</td></tr>
                      ) : (
                        detailData.maintenance.map((m) => (
                          <tr key={m.id}>
                            <td className="px-3 py-2 font-mono-num text-xs">{formatDate(m.maintenance_date)}</td>
                            <td className="px-3 py-2 text-xs font-medium">{m.maintenance_type}</td>
                            <td className="px-3 py-2 text-xs">{m.performed_by || '—'}</td>
                            <td className="px-3 py-2 font-mono-num text-xs">{formatDate(m.next_due_date)}</td>
                            <td className="px-3 py-2 text-right font-mono-num text-xs">{formatCurrency(m.cost)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {detailTab === 'batches' && (
              <div className="space-y-4">
                <p className="text-xs text-slate-500">
                  Batches are ordered automatically by <strong>FIFO (earliest expiry first)</strong>. Always verify chemical safety beyond expiry date before laboratory use.
                </p>
                <form onSubmit={addChemicalBatch} className="grid grid-cols-1 sm:grid-cols-5 gap-3 bg-slate-50 p-4 rounded-md border border-slate-200 items-end">
                  <div><label className={labelCls}>Batch No. *</label><input required value={batchNo} onChange={(e) => setBatchNo(e.target.value)} className={`${inputCls} font-mono-num`} /></div>
                  <div><label className={labelCls}>Qty ({detailData.item.unit}) *</label><input type="number" step="any" min="0" required value={batchQty} onChange={(e) => setBatchQty(e.target.value)} className={inputCls} /></div>
                  <div><label className={labelCls}>Expiry Date</label><input type="date" value={batchExpiry} onChange={(e) => setBatchExpiry(e.target.value)} className={inputCls} /></div>
                  <div><label className={labelCls}>Manufacturer</label><input value={batchMfg} onChange={(e) => setBatchMfg(e.target.value)} className={inputCls} /></div>
                  <button type="submit" className="py-2 px-4 text-sm font-semibold text-white bg-[#1D5EA8] rounded-md cursor-pointer">Add Batch</button>
                </form>
                <div className="overflow-x-auto border border-slate-200 rounded-md">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-600">
                      <tr><th className="text-left px-3 py-2">Batch No.</th><th className="text-right px-3 py-2">Available</th><th className="text-left px-3 py-2">Expiry</th><th className="text-left px-3 py-2">Manufacturer</th><th className="text-left px-3 py-2">Status</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {detailData.batches.length === 0 ? (
                        <tr><td colSpan={5} className="px-3 py-6 text-center text-xs text-slate-400">No batches recorded yet.</td></tr>
                      ) : (
                        detailData.batches.map((b, idx) => {
                          const expired = b.expiry_date && b.expiry_date < todayIso;
                          return (
                            <tr key={b.id}>
                              <td className="px-3 py-2 font-mono-num font-semibold text-[#0F294A]">
                                {b.batch_number} {idx === 0 && b.quantity_available > 0 && !expired ? <span className="text-[11px] font-normal text-[#1D5EA8]">· FIFO Next</span> : null}
                              </td>
                              <td className="px-3 py-2 text-right font-mono-num text-xs">{b.quantity_available} {b.unit}</td>
                              <td className="px-3 py-2 font-mono-num text-xs">{formatDate(b.expiry_date)}</td>
                              <td className="px-3 py-2 text-xs">{b.manufacturer || '—'}</td>
                              <td className="px-3 py-2">
                                <StatusText
                                  label={b.quantity_available <= 0 ? 'Depleted' : expired ? 'Expired' : 'Active'}
                                  tone={b.quantity_available <= 0 ? 'neutral' : expired ? 'danger' : 'nominal'}
                                />
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {detailTab === 'history' && (
              <div className="space-y-4">
                <div>
                  <h4 className="text-xs font-semibold text-[#0F294A] mb-2">Stock Movements</h4>
                  <div className="overflow-x-auto border border-slate-200 rounded-md">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-slate-600">
                        <tr><th className="text-left px-3 py-2">Code</th><th className="text-left px-3 py-2">Type</th><th className="text-right px-3 py-2">Qty</th><th className="text-left px-3 py-2">Reason</th><th className="text-left px-3 py-2">Date</th></tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {detailData.transactions.length === 0 ? (
                          <tr><td colSpan={5} className="px-3 py-5 text-center text-slate-400">No stock transactions yet.</td></tr>
                        ) : (
                          detailData.transactions.map((t) => (
                            <tr key={t.id}>
                              <td className="px-3 py-2 font-mono-num">{t.transaction_code}</td>
                              <td className="px-3 py-2">{t.transaction_type}</td>
                              <td className="px-3 py-2 text-right font-mono-num">{t.quantity} {t.unit}</td>
                              <td className="px-3 py-2">{t.reason || '—'}{t.batch_number ? ` · Batch ${t.batch_number}` : ''}</td>
                              <td className="px-3 py-2 font-mono-num">{formatDate(t.transaction_date)}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-[#0F294A] mb-2">Borrowing History</h4>
                  <div className="overflow-x-auto border border-slate-200 rounded-md">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-slate-600">
                        <tr><th className="text-left px-3 py-2">Issue ID</th><th className="text-left px-3 py-2">Borrower</th><th className="text-right px-3 py-2">Issued / Pending</th><th className="text-left px-3 py-2">Due</th><th className="text-left px-3 py-2">Status</th></tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {detailData.borrowing.length === 0 ? (
                          <tr><td colSpan={5} className="px-3 py-5 text-center text-slate-400">No borrowing history yet.</td></tr>
                        ) : (
                          detailData.borrowing.map((b) => (
                            <tr key={b.id}>
                              <td className="px-3 py-2 font-mono-num">{b.issue_code}</td>
                              <td className="px-3 py-2">{b.person_name} · {b.person_type}{b.asset_number ? ` · ${b.asset_number}` : ''}</td>
                              <td className="px-3 py-2 text-right font-mono-num">{b.quantity_issued} / {b.quantity_pending}</td>
                              <td className="px-3 py-2 font-mono-num">{formatDate(b.expected_return_date)}</td>
                              <td className="px-3 py-2">{b.issue_status}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title={archiveTarget?.is_archived ? 'Restore Inventory Record' : 'Archive Inventory Record'}
        message={
          archiveTarget?.is_archived
            ? `Restore "${archiveTarget?.name}" back into the active inventory catalogue?`
            : `Archive "${archiveTarget?.name}"? Its historical transactions and borrowing logs will remain preserved safely.`
        }
        confirmLabel={archiveTarget?.is_archived ? 'Restore' : 'Archive'}
        destructive={!archiveTarget?.is_archived}
        onConfirm={handleArchiveConfirm}
        onCancel={() => setArchiveTarget(null)}
      />
    </div>
  );
}
