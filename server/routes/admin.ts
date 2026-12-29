import express from 'express';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import * as XLSX from 'xlsx';
import { getDb, getSetting, DB_PATH, BACKUPS_DIR, closeAndReopenDb, generateCode } from '../db.ts';
import { requireAuth, requireAdmin, hashPassword, verifyPassword, logActivity, type AuthedRequest } from '../auth.ts';
import { buildFlaskBundleZip } from '../flaskBundle.ts';

const router = express.Router();

const uploadMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

// ==================== 22 REPORT DEFINITIONS ====================
const CATEGORY_REPORT_MAP: Record<string, string> = {
  equipment: 'equipment',
  chemicals: 'chemicals',
  glassware: 'glassware',
  specimens: 'specimens',
  slides: 'slides',
  charts: 'charts',
  consumables: 'consumables',
  others: 'others',
};

function runReportQuery(reportType: string, params: { from?: string; to?: string; category?: string; search?: string }) {
  const db = getDb();
  const nearExpiryDays = Math.max(1, parseInt(getSetting(db, 'near_expiry_days', '60'), 10) || 60);
  const todayStr = new Date().toISOString().slice(0, 10);
  const soonDate = new Date(Date.now() + nearExpiryDays * 86400000).toISOString().slice(0, 10);
  const from = params.from || '';
  const to = params.to || '';
  const search = (params.search || '').trim().toLowerCase();

  let title = 'Inventory Report';
  let columns: Array<{ key: string; label: string }> = [];
  let rows: Array<Record<string, unknown>> = [];

  if (reportType === 'daily_stock' || reportType === 'monthly_stock' || reportType === 'yearly_inventory') {
    title =
      reportType === 'daily_stock'
        ? 'Daily Stock Report'
        : reportType === 'monthly_stock'
          ? 'Monthly Stock Report'
          : 'Yearly Inventory Report';
    columns = [
      { key: 'transaction_date', label: 'Date' },
      { key: 'transaction_code', label: 'Transaction ID' },
      { key: 'transaction_type', label: 'Type' },
      { key: 'category_name', label: 'Category' },
      { key: 'item_code', label: 'Item ID' },
      { key: 'item_name', label: 'Item Name' },
      { key: 'quantity', label: 'Quantity' },
      { key: 'unit', label: 'Unit' },
      { key: 'reason', label: 'Reason' },
      { key: 'total_cost', label: 'Cost (INR)' },
    ];
    const conds: string[] = ['1=1'];
    const qParams: string[] = [];
    if (from) {
      conds.push('t.transaction_date >= ?');
      qParams.push(from);
    }
    if (to) {
      conds.push('t.transaction_date <= ?');
      qParams.push(to);
    }
    if (params.category && params.category !== 'all') {
      conds.push('c.slug = ?');
      qParams.push(params.category);
    }
    rows = db
      .prepare(
        `SELECT t.transaction_date, t.transaction_code, t.transaction_type, c.short_name AS category_name,
                i.item_code, i.name AS item_name, t.quantity, t.unit, COALESCE(t.reason, '') AS reason, t.total_cost
         FROM stock_transactions t
         JOIN inventory_items i ON i.id = t.inventory_item_id
         JOIN categories c ON c.id = i.category_id
         WHERE ${conds.join(' AND ')}
         ORDER BY t.transaction_date DESC, t.id DESC`
      )
      .all(...qParams) as Array<Record<string, unknown>>;
  } else if (reportType === 'purchases') {
    title = 'Purchase Report';
    columns = [
      { key: 'received_date', label: 'Received Date' },
      { key: 'receipt_number', label: 'Receipt No.' },
      { key: 'invoice_number', label: 'Invoice No.' },
      { key: 'supplier_name', label: 'Supplier' },
      { key: 'item_name', label: 'Item' },
      { key: 'quantity_received', label: 'Qty Received' },
      { key: 'unit', label: 'Unit' },
      { key: 'line_total', label: 'Cost (INR)' },
    ];
    const conds: string[] = ['1=1'];
    const qParams: string[] = [];
    if (from) {
      conds.push('p.received_date >= ?');
      qParams.push(from);
    }
    if (to) {
      conds.push('p.received_date <= ?');
      qParams.push(to);
    }
    rows = db
      .prepare(
        `SELECT p.received_date, p.receipt_number, COALESCE(p.invoice_number, '') AS invoice_number,
                COALESCE(s.name, 'Direct') AS supplier_name, i.name AS item_name,
                pi.quantity_received, pi.unit, pi.line_total
         FROM purchase_items pi
         JOIN purchases p ON p.id = pi.purchase_id
         JOIN inventory_items i ON i.id = pi.inventory_item_id
         LEFT JOIN suppliers s ON s.id = p.supplier_id
         WHERE ${conds.join(' AND ')}
         ORDER BY p.received_date DESC, p.id DESC`
      )
      .all(...qParams) as Array<Record<string, unknown>>;
  } else if (CATEGORY_REPORT_MAP[reportType]) {
    const slug = CATEGORY_REPORT_MAP[reportType];
    const cat = db.prepare(`SELECT name FROM categories WHERE slug = ?`).get(slug) as { name: string } | undefined;
    title = `${cat?.name || slug} Report`;
    columns = [
      { key: 'item_code', label: 'Item ID' },
      { key: 'name', label: 'Name' },
      { key: 'sub_category', label: 'Sub-Category / Type' },
      { key: 'total_quantity', label: 'Total' },
      { key: 'available_quantity', label: 'Available' },
      { key: 'issued_quantity', label: 'Issued' },
      { key: 'damaged_quantity', label: 'Damaged' },
      { key: 'unit', label: 'Unit' },
      { key: 'storage_location', label: 'Location' },
      { key: 'condition_status', label: 'Condition' },
      { key: 'supplier_name', label: 'Supplier' },
    ];
    rows = db
      .prepare(
        `SELECT i.item_code, i.name, COALESCE(i.sub_category,'') AS sub_category,
                i.total_quantity, i.available_quantity, i.issued_quantity, i.damaged_quantity,
                i.unit, COALESCE(i.storage_location,'') AS storage_location, i.condition_status,
                COALESCE(s.name,'') AS supplier_name
         FROM inventory_items i
         JOIN categories c ON c.id = i.category_id
         LEFT JOIN suppliers s ON s.id = i.supplier_id
         WHERE i.is_archived = 0 AND c.slug = ?
         ORDER BY i.name ASC`
      )
      .all(slug) as Array<Record<string, unknown>>;
  } else if (reportType === 'damaged') {
    title = 'Damaged Items Report';
    columns = [
      { key: 'item_code', label: 'Item ID' },
      { key: 'category_name', label: 'Category' },
      { key: 'name', label: 'Item Name' },
      { key: 'damaged_quantity', label: 'Damaged Qty' },
      { key: 'unit', label: 'Unit' },
      { key: 'storage_location', label: 'Location' },
      { key: 'condition_status', label: 'Condition' },
    ];
    rows = db
      .prepare(
        `SELECT i.item_code, c.short_name AS category_name, i.name, i.damaged_quantity, i.unit,
                COALESCE(i.storage_location,'') AS storage_location, i.condition_status
         FROM inventory_items i JOIN categories c ON c.id = i.category_id
         WHERE i.is_archived = 0 AND (i.damaged_quantity > 0 OR i.condition_status IN ('Damaged', 'Needs Repair'))
         ORDER BY i.damaged_quantity DESC, i.name ASC`
      )
      .all() as Array<Record<string, unknown>>;
  } else if (reportType === 'expired_chemicals' || reportType === 'near_expiry_chemicals') {
    const isExpired = reportType === 'expired_chemicals';
    title = isExpired ? 'Expired Chemicals Report' : `Near-Expiry Chemicals Report (${nearExpiryDays} Days)`;
    columns = [
      { key: 'item_code', label: 'Chemical ID' },
      { key: 'name', label: 'Chemical Name' },
      { key: 'batch_number', label: 'Batch No.' },
      { key: 'quantity_available', label: 'Qty Remaining' },
      { key: 'unit', label: 'Unit' },
      { key: 'expiry_date', label: 'Expiry Date' },
      { key: 'storage_location', label: 'Location' },
      { key: 'hazard_classification', label: 'Hazard Class' },
    ];
    rows = db
      .prepare(
        isExpired
          ? `SELECT i.item_code, i.name, cb.batch_number, cb.quantity_available, cb.unit, cb.expiry_date,
                    COALESCE(cb.storage_location, i.storage_location, '') AS storage_location,
                    COALESCE(i.hazard_classification, '') AS hazard_classification
             FROM chemical_batches cb JOIN inventory_items i ON i.id = cb.inventory_item_id
             WHERE cb.is_archived = 0 AND i.is_archived = 0 AND cb.quantity_available > 0 AND cb.expiry_date IS NOT NULL AND cb.expiry_date < ?
             ORDER BY cb.expiry_date ASC`
          : `SELECT i.item_code, i.name, cb.batch_number, cb.quantity_available, cb.unit, cb.expiry_date,
                    COALESCE(cb.storage_location, i.storage_location, '') AS storage_location,
                    COALESCE(i.hazard_classification, '') AS hazard_classification
             FROM chemical_batches cb JOIN inventory_items i ON i.id = cb.inventory_item_id
             WHERE cb.is_archived = 0 AND i.is_archived = 0 AND cb.quantity_available > 0 AND cb.expiry_date IS NOT NULL AND cb.expiry_date >= ? AND cb.expiry_date <= ?
             ORDER BY cb.expiry_date ASC`
      )
      .all(...(isExpired ? [todayStr] : [todayStr, soonDate])) as Array<Record<string, unknown>>;
  } else if (reportType === 'low_stock') {
    title = 'Low Stock Report';
    columns = [
      { key: 'item_code', label: 'Item ID' },
      { key: 'category_name', label: 'Category' },
      { key: 'name', label: 'Item Name' },
      { key: 'available_quantity', label: 'Available' },
      { key: 'min_stock_level', label: 'Min Level' },
      { key: 'unit', label: 'Unit' },
      { key: 'supplier_name', label: 'Preferred Supplier' },
    ];
    rows = db
      .prepare(
        `SELECT i.item_code, c.short_name AS category_name, i.name, i.available_quantity, i.min_stock_level,
                i.unit, COALESCE(s.name, '') AS supplier_name
         FROM inventory_items i
         JOIN categories c ON c.id = i.category_id
         LEFT JOIN suppliers s ON s.id = i.supplier_id
         WHERE i.is_archived = 0 AND i.min_stock_level > 0 AND i.available_quantity <= i.min_stock_level
         ORDER BY i.available_quantity ASC`
      )
      .all() as Array<Record<string, unknown>>;
  } else if (reportType === 'stock_in' || reportType === 'stock_out') {
    const tType = reportType === 'stock_in' ? 'IN' : 'OUT';
    title = tType === 'IN' ? 'Stock In Report' : 'Stock Out Report';
    columns = [
      { key: 'transaction_date', label: 'Date' },
      { key: 'transaction_code', label: 'Transaction ID' },
      { key: 'category_name', label: 'Category' },
      { key: 'item_name', label: 'Item' },
      { key: 'quantity', label: 'Quantity' },
      { key: 'unit', label: 'Unit' },
      { key: tType === 'IN' ? 'invoice_number' : 'reason', label: tType === 'IN' ? 'Invoice No.' : 'Reason' },
      { key: 'processed_by_name', label: 'Processed By' },
    ];
    const conds = ['t.transaction_type = ?'];
    const qParams: string[] = [tType];
    if (from) {
      conds.push('t.transaction_date >= ?');
      qParams.push(from);
    }
    if (to) {
      conds.push('t.transaction_date <= ?');
      qParams.push(to);
    }
    rows = db
      .prepare(
        `SELECT t.transaction_date, t.transaction_code, c.short_name AS category_name, i.name AS item_name,
                t.quantity, t.unit, COALESCE(t.invoice_number,'') AS invoice_number, COALESCE(t.reason,'') AS reason,
                COALESCE(u.full_name,'') AS processed_by_name
         FROM stock_transactions t
         JOIN inventory_items i ON i.id = t.inventory_item_id
         JOIN categories c ON c.id = i.category_id
         LEFT JOIN staff_users u ON u.id = t.processed_by
         WHERE ${conds.join(' AND ')}
         ORDER BY t.transaction_date DESC, t.id DESC`
      )
      .all(...qParams) as Array<Record<string, unknown>>;
  } else if (reportType === 'issue_return' || reportType === 'pending_returns') {
    const onlyPending = reportType === 'pending_returns';
    title = onlyPending ? 'Pending Returns Report' : 'Issue and Return Report';
    columns = [
      { key: 'issue_code', label: 'Issue ID' },
      { key: 'issue_date', label: 'Issue Date' },
      { key: 'expected_return_date', label: 'Due Date' },
      { key: 'person_type', label: 'Type' },
      { key: 'person_name', label: 'Borrower' },
      { key: 'item_name', label: 'Item' },
      { key: 'quantity_issued', label: 'Issued' },
      { key: 'quantity_returned', label: 'Returned' },
      { key: 'quantity_pending', label: 'Pending' },
      { key: 'status', label: 'Status' },
    ];
    const conds = [onlyPending ? `iss.status IN ('Issued','Partially Returned') AND ii.quantity_pending > 0` : '1=1'];
    const qParams: string[] = [];
    if (from) {
      conds.push('iss.issue_date >= ?');
      qParams.push(from);
    }
    if (to) {
      conds.push('iss.issue_date <= ?');
      qParams.push(to);
    }
    rows = db
      .prepare(
        `SELECT iss.issue_code, iss.issue_date, iss.expected_return_date, iss.person_type, iss.person_name,
                i.name AS item_name, ii.quantity_issued, ii.quantity_returned, ii.quantity_pending, iss.status
         FROM issue_items ii
         JOIN issues iss ON iss.id = ii.issue_id
         JOIN inventory_items i ON i.id = ii.inventory_item_id
         WHERE ${conds.join(' AND ')}
         ORDER BY iss.issue_date DESC, iss.id DESC`
      )
      .all(...qParams) as Array<Record<string, unknown>>;
  } else if (reportType === 'suppliers') {
    title = 'Supplier Report';
    columns = [
      { key: 'supplier_code', label: 'Supplier ID' },
      { key: 'name', label: 'Supplier Name' },
      { key: 'contact_person', label: 'Contact Person' },
      { key: 'phone', label: 'Phone' },
      { key: 'supplier_category', label: 'Category' },
      { key: 'gst_number', label: 'GST No.' },
      { key: 'purchase_count', label: 'Purchases' },
      { key: 'total_spent', label: 'Total Purchase (INR)' },
    ];
    rows = db
      .prepare(
        `SELECT s.supplier_code, s.name, COALESCE(s.contact_person,'') AS contact_person,
                COALESCE(s.phone,'') AS phone, COALESCE(s.supplier_category,'') AS supplier_category,
                COALESCE(s.gst_number,'') AS gst_number,
                (SELECT COUNT(*) FROM purchases p WHERE p.supplier_id = s.id) AS purchase_count,
                (SELECT COALESCE(SUM(p.total_cost),0) FROM purchases p WHERE p.supplier_id = s.id) AS total_spent
         FROM suppliers s WHERE s.is_archived = 0 ORDER BY s.name ASC`
      )
      .all() as Array<Record<string, unknown>>;
  } else if (reportType === 'equipment_maintenance') {
    title = 'Equipment Maintenance Report';
    columns = [
      { key: 'maintenance_date', label: 'Date' },
      { key: 'item_code', label: 'Equipment ID' },
      { key: 'item_name', label: 'Equipment' },
      { key: 'asset_number', label: 'Asset No.' },
      { key: 'maintenance_type', label: 'Type' },
      { key: 'performed_by', label: 'Performed By' },
      { key: 'next_due_date', label: 'Next Due' },
      { key: 'cost', label: 'Cost (INR)' },
      { key: 'status', label: 'Status' },
    ];
    rows = db
      .prepare(
        `SELECT m.maintenance_date, i.item_code, i.name AS item_name, COALESCE(ea.asset_number,'') AS asset_number,
                m.maintenance_type, COALESCE(m.performed_by,'') AS performed_by,
                COALESCE(m.next_due_date,'') AS next_due_date, m.cost, m.status
         FROM equipment_maintenance m
         JOIN inventory_items i ON i.id = m.inventory_item_id
         LEFT JOIN equipment_assets ea ON ea.id = m.equipment_asset_id
         ORDER BY m.maintenance_date DESC, m.id DESC`
      )
      .all() as Array<Record<string, unknown>>;
  }

  if (search) {
    rows = rows.filter((r) => Object.values(r).some((v) => String(v ?? '').toLowerCase().includes(search)));
  }

  return { title, columns, rows, generatedAt: new Date().toISOString() };
}

router.get('/reports/:type', requireAuth, (req, res) => {
  const report = runReportQuery(req.params.type, {
    from: typeof req.query.from === 'string' ? req.query.from : '',
    to: typeof req.query.to === 'string' ? req.query.to : '',
    category: typeof req.query.category === 'string' ? req.query.category : '',
    search: typeof req.query.search === 'string' ? req.query.search : '',
  });
  res.json(report);
});

router.get('/reports/:type/export', requireAuth, (req, res) => {
  const format = req.query.format === 'xlsx' ? 'xlsx' : 'csv';
  const report = runReportQuery(req.params.type, {
    from: typeof req.query.from === 'string' ? req.query.from : '',
    to: typeof req.query.to === 'string' ? req.query.to : '',
    category: typeof req.query.category === 'string' ? req.query.category : '',
    search: typeof req.query.search === 'string' ? req.query.search : '',
  });

  const exportData = report.rows.map((row) => {
    const out: Record<string, unknown> = {};
    for (const col of report.columns) out[col.label] = row[col.key] ?? '';
    return out;
  });

  const ws = XLSX.utils.json_to_sheet(exportData.length ? exportData : [Object.fromEntries(report.columns.map((c) => [c.label, '']))]);
  const safeName = req.params.type.replace(/[^a-z0-9_]/gi, '_');

  if (format === 'xlsx') {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Report');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="zoology_${safeName}.xlsx"`);
    res.send(buf);
  } else {
    const csv = XLSX.utils.sheet_to_csv(ws);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="zoology_${safeName}.csv"`);
    res.send(csv);
  }
});

// ==================== CSV / XLSX IMPORT ====================
router.get('/import/template', requireAuth, (req, res) => {
  const format = req.query.format === 'xlsx' ? 'xlsx' : 'csv';
  const headers = [
    'item_code',
    'category_slug',
    'name',
    'sub_category',
    'brand',
    'quantity',
    'unit',
    'min_stock_level',
    'storage_location',
    'condition_status',
    'purchase_date',
    'purchase_cost',
    'batch_number',
    'expiry_date',
    'scientific_name',
    'description',
  ];
  const sampleRow = [
    'GLS-SAMPLE',
    'glassware',
    'Borosilicate Beaker 250mL',
    'Beaker',
    'Borosil',
    '10',
    'Pieces',
    '3',
    'Glassware Rack A',
    'Good',
    '2026-07-01',
    '1200',
    '',
    '',
    '',
    'Sample format row — replace with real department data before import',
  ];
  const ws = XLSX.utils.aoa_to_sheet([headers, sampleRow]);
  if (format === 'xlsx') {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'ImportTemplate');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="zoology_inventory_import_template.xlsx"');
    res.send(buf);
  } else {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="zoology_inventory_import_template.csv"');
    res.send(XLSX.utils.sheet_to_csv(ws));
  }
});

router.post('/import/preview', requireAuth, uploadMemory.single('file'), (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'Please upload a CSV or Excel (.xlsx) file.' });
    return;
  }
  try {
    const wb = XLSX.read(req.file.buffer, { type: 'buffer' });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
    if (rawRows.length === 0) {
      res.status(400).json({ error: 'The uploaded file has no data rows.' });
      return;
    }

    const db = getDb();
    const validCategories = new Set(
      (db.prepare(`SELECT slug FROM categories`).all() as Array<{ slug: string }>).map((c) => c.slug)
    );
    const existingCodes = new Set(
      (db.prepare(`SELECT item_code FROM inventory_items`).all() as Array<{ item_code: string }>).map((i) => i.item_code.toUpperCase())
    );
    const seenInFile = new Set<string>();

    const preview = rawRows.slice(0, 200).map((row, idx) => {
      const code = String(row.item_code ?? '').trim();
      const cat = String(row.category_slug ?? '').trim().toLowerCase();
      const name = String(row.name ?? '').trim();
      const qtyRaw = String(row.quantity ?? '0').trim();
      const qty = Number(qtyRaw);
      const errors: string[] = [];

      if (!name) errors.push('Missing item name');
      if (!cat || !validCategories.has(cat)) errors.push(`Invalid category_slug "${cat}"`);
      if (Number.isNaN(qty) || qty < 0) errors.push('Invalid quantity');
      if (code && existingCodes.has(code.toUpperCase())) errors.push(`Duplicate: "${code}" already exists in database`);
      if (code && seenInFile.has(code.toUpperCase())) errors.push(`Duplicate ID inside file: "${code}"`);
      if (code) seenInFile.add(code.toUpperCase());

      return {
        rowNumber: idx + 2,
        data: {
          item_code: code,
          category_slug: cat,
          name,
          sub_category: String(row.sub_category ?? '').trim(),
          brand: String(row.brand ?? '').trim(),
          quantity: Number.isNaN(qty) ? 0 : qty,
          unit: String(row.unit ?? 'Units').trim() || 'Units',
          min_stock_level: Math.max(0, Number(row.min_stock_level ?? 0) || 0),
          storage_location: String(row.storage_location ?? '').trim(),
          condition_status: String(row.condition_status ?? 'Good').trim() || 'Good',
          purchase_date: String(row.purchase_date ?? '').trim(),
          purchase_cost: Math.max(0, Number(row.purchase_cost ?? 0) || 0),
          batch_number: String(row.batch_number ?? '').trim(),
          expiry_date: String(row.expiry_date ?? '').trim(),
          scientific_name: String(row.scientific_name ?? '').trim(),
          description: String(row.description ?? '').trim(),
        },
        errors,
        valid: errors.length === 0,
      };
    });

    res.json({
      totalRows: rawRows.length,
      validCount: preview.filter((p) => p.valid).length,
      invalidCount: preview.filter((p) => !p.valid).length,
      rows: preview,
    });
  } catch {
    res.status(400).json({ error: 'Could not read the spreadsheet. Ensure it is a valid CSV or XLSX file.' });
  }
});

router.post('/import/commit', requireAuth, (req: AuthedRequest, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (rows.length === 0) {
    res.status(400).json({ error: 'No validated rows provided for import.' });
    return;
  }

  const db = getDb();
  const catMap = new Map<string, number>();
  for (const c of db.prepare(`SELECT id, slug FROM categories`).all() as Array<{ id: number; slug: string }>) {
    catMap.set(c.slug, c.id);
  }

  let imported = 0;
  let skipped = 0;
  const skippedReasons: string[] = [];

  db.transaction(() => {
    for (const r of rows) {
      const catSlug = String(r.category_slug || '').trim().toLowerCase();
      const catId = catMap.get(catSlug);
      const name = String(r.name || '').trim();
      if (!catId || !name) {
        skipped += 1;
        skippedReasons.push(`Skipped row with missing name or invalid category`);
        continue;
      }
      const code = String(r.item_code || '').trim() || generateCode(db, catSlug.slice(0, 3).toUpperCase(), 'inventory_items', 'item_code');
      const dup = db.prepare(`SELECT id FROM inventory_items WHERE item_code = ?`).get(code);
      if (dup) {
        skipped += 1;
        skippedReasons.push(`Skipped duplicate ${code}`);
        continue;
      }
      const qty = Math.max(0, Number(r.quantity) || 0);
      const info = db
        .prepare(
          `INSERT INTO inventory_items (
             item_code, category_id, name, sub_category, brand, unit, total_quantity, available_quantity,
             min_stock_level, purchase_date, purchase_cost, storage_location, condition_status, description, created_by
           ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
        )
        .run(
          code,
          catId,
          name,
          r.sub_category || null,
          r.brand || null,
          r.unit || 'Units',
          catSlug === 'chemicals' ? 0 : qty,
          catSlug === 'chemicals' ? 0 : qty,
          Math.max(0, Number(r.min_stock_level) || 0),
          r.purchase_date || null,
          Math.max(0, Number(r.purchase_cost) || 0),
          r.storage_location || null,
          r.condition_status || 'Good',
          r.description || null,
          req.user?.id ?? null
        );
      const newId = Number(info.lastInsertRowid);
      if (catSlug === 'chemicals' && qty > 0) {
        db.prepare(
          `INSERT INTO chemical_batches (inventory_item_id, batch_number, quantity_received, quantity_available, unit, expiry_date)
           VALUES (?,?,?,?,?,?)`
        ).run(newId, r.batch_number || 'IMPORT-001', qty, qty, r.unit || 'mL', r.expiry_date || null);
        db.prepare(`UPDATE inventory_items SET total_quantity = ?, available_quantity = ? WHERE id = ?`).run(qty, qty, newId);
      } else if (catSlug === 'specimens' && r.scientific_name) {
        db.prepare(`INSERT INTO specimens (inventory_item_id, scientific_name) VALUES (?, ?)`).run(newId, r.scientific_name);
      } else if (catSlug === 'slides' && r.scientific_name) {
        db.prepare(`INSERT INTO microscope_slides (inventory_item_id, scientific_name) VALUES (?, ?)`).run(newId, r.scientific_name);
      }
      imported += 1;
    }
  })();

  logActivity(req.user, 'IMPORT', 'Data Migration', `BATCH-${imported}`, `Imported ${imported} records, skipped ${skipped}`);
  res.json({ imported, skipped, skippedReasons, message: `Imported ${imported} record(s). Skipped ${skipped}.` });
});

// ==================== BACKUP & RESTORE ====================
router.get('/backups', requireAdmin, (_req, res) => {
  if (!fs.existsSync(BACKUPS_DIR)) fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  const files = fs
    .readdirSync(BACKUPS_DIR)
    .filter((f) => f.endsWith('.db'))
    .map((f) => {
      const stat = fs.statSync(path.resolve(BACKUPS_DIR, f));
      return { filename: f, sizeBytes: stat.size, createdAt: stat.mtime.toISOString() };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ backups: files });
});

router.post('/backups/create', requireAdmin, async (req: AuthedRequest, res) => {
  try {
    const db = getDb();
    const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `zoology_inventory_backup_${ts}.db`;
    const dest = path.resolve(BACKUPS_DIR, filename);
    if (!dest.startsWith(BACKUPS_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid backup destination.' });
      return;
    }
    await db.backup(dest);
    const stat = fs.statSync(dest);
    logActivity(req.user, 'BACKUP', 'Backup & Restore', filename, 'Created manual SQLite database backup');
    res.status(201).json({ filename, sizeBytes: stat.size, message: `Backup "${filename}" created.` });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Backup failed.' });
  }
});

router.get('/backups/download/:filename', requireAdmin, (req, res) => {
  const filename = path.basename(req.params.filename);
  const resolved = path.resolve(BACKUPS_DIR, filename);
  if (!resolved.startsWith(BACKUPS_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Backup file not found.' });
    return;
  }
  res.download(resolved, filename);
});

router.post('/backups/restore', requireAdmin, uploadMemory.single('backup'), (req: AuthedRequest, res) => {
  const SQLITE_MAGIC = Buffer.from('SQLite format 3\0', 'utf8');
  let bufferToRestore: Buffer | null = null;
  let sourceName = '';

  if (req.file) {
    bufferToRestore = req.file.buffer;
    sourceName = req.file.originalname;
  } else if (req.body?.filename) {
    const filename = path.basename(String(req.body.filename));
    const resolved = path.resolve(BACKUPS_DIR, filename);
    if (!resolved.startsWith(BACKUPS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Backup file not found.' });
      return;
    }
    bufferToRestore = fs.readFileSync(resolved);
    sourceName = filename;
  }

  if (!bufferToRestore || bufferToRestore.length < 100 || !bufferToRestore.subarray(0, 16).equals(SQLITE_MAGIC)) {
    res.status(400).json({ error: 'Invalid backup file. Must be a valid SQLite 3 database (.db).' });
    return;
  }

  // Save a safety copy before overwriting
  const safetyName = `pre_restore_safety_${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.db`;
  if (fs.existsSync(DB_PATH)) {
    fs.copyFileSync(DB_PATH, path.resolve(BACKUPS_DIR, safetyName));
  }

  fs.writeFileSync(DB_PATH, bufferToRestore);
  // Remove stale WAL/SHM if present
  for (const suffix of ['-wal', '-shm']) {
    if (fs.existsSync(DB_PATH + suffix)) fs.unlinkSync(DB_PATH + suffix);
  }
  closeAndReopenDb();
  logActivity(req.user, 'RESTORE', 'Backup & Restore', sourceName, `Restored database from ${sourceName}`);
  res.json({ message: `Database restored from "${sourceName}". Safety copy saved as "${safetyName}".` });
});

// ==================== STAFF MANAGEMENT & ACTIVITY LOGS ====================
router.get('/staff', requireAdmin, (_req, res) => {
  const db = getDb();
  const users = db
    .prepare(
      `SELECT u.id, u.full_name, u.username, u.email, u.phone, u.staff_code, u.department, u.is_active, u.last_login_at, u.created_at, r.name AS role
       FROM staff_users u JOIN roles r ON r.id = u.role_id
       ORDER BY u.id ASC`
    )
    .all();
  res.json({ staff: users });
});

router.post('/staff', requireAdmin, (req: AuthedRequest, res) => {
  const db = getDb();
  const fullName = String(req.body?.full_name || '').trim();
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  const roleName = req.body?.role === 'Administrator' ? 'Administrator' : 'Staff';

  if (!fullName || !username || password.length < 6) {
    res.status(400).json({ error: 'Full name, username, and a password of at least 6 characters are required.' });
    return;
  }

  const role = db.prepare(`SELECT id FROM roles WHERE name = ?`).get(roleName) as { id: number };
  try {
    db.prepare(
      `INSERT INTO staff_users (full_name, username, email, phone, staff_code, department, password_hash, role_id)
       VALUES (?,?,?,?,?,?,?,?)`
    ).run(
      fullName,
      username,
      req.body.email?.trim() || null,
      req.body.phone?.trim() || null,
      req.body.staff_code?.trim() || null,
      req.body.department?.trim() || 'Department of Zoology',
      hashPassword(password),
      role.id
    );
    logActivity(req.user, 'CREATE_STAFF', 'Staff Management', username, `Added ${roleName} account for ${fullName}`);
    res.status(201).json({ message: `Staff account "${username}" created.` });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error && err.message.includes('UNIQUE') ? 'Username already exists.' : 'Could not create staff account.' });
  }
});

router.put('/staff/:id', requireAdmin, (req: AuthedRequest, res) => {
  const db = getDb();
  const id = parseInt(req.params.id, 10);
  const roleName = req.body?.role === 'Administrator' ? 'Administrator' : 'Staff';
  const role = db.prepare(`SELECT id FROM roles WHERE name = ?`).get(roleName) as { id: number };
  const isActive = req.body?.is_active === 0 || req.body?.is_active === false ? 0 : 1;

  if (req.user?.id === id && isActive === 0) {
    res.status(400).json({ error: 'You cannot deactivate your own active administrator account.' });
    return;
  }

  db.prepare(
    `UPDATE staff_users SET full_name=?, email=?, phone=?, staff_code=?, department=?, role_id=?, is_active=?, updated_at=datetime('now') WHERE id=?`
  ).run(
    String(req.body.full_name || '').trim(),
    req.body.email?.trim() || null,
    req.body.phone?.trim() || null,
    req.body.staff_code?.trim() || null,
    req.body.department?.trim() || 'Department of Zoology',
    role.id,
    isActive,
    id
  );
  if (req.body.new_password && String(req.body.new_password).length >= 6) {
    db.prepare(`UPDATE staff_users SET password_hash = ? WHERE id = ?`).run(hashPassword(String(req.body.new_password)), id);
  }
  logActivity(req.user, 'UPDATE_STAFF', 'Staff Management', `USER-${id}`, `Updated staff record (Active: ${isActive === 1})`);
  res.json({ message: 'Staff account updated.' });
});

router.post('/auth/change-password', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const current = String(req.body?.current_password || '');
  const next = String(req.body?.new_password || '');
  if (next.length < 6) {
    res.status(400).json({ error: 'New password must be at least 6 characters.' });
    return;
  }
  const row = db.prepare(`SELECT password_hash FROM staff_users WHERE id = ?`).get(req.user?.id) as { password_hash: string } | undefined;
  if (!row || !verifyPassword(current, row.password_hash)) {
    res.status(400).json({ error: 'Current password is incorrect.' });
    return;
  }
  db.prepare(`UPDATE staff_users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(hashPassword(next), req.user?.id);
  logActivity(req.user, 'CHANGE_PASSWORD', 'Authentication', req.user?.username, 'User changed account password');
  res.json({ message: 'Password updated successfully.' });
});

router.get('/activity-logs', requireAdmin, (_req, res) => {
  const db = getDb();
  const logs = db.prepare(`SELECT * FROM activity_logs ORDER BY id DESC LIMIT 150`).all();
  res.json({ logs });
});

// ==================== SETTINGS ====================
router.get('/settings', requireAuth, (_req, res) => {
  const db = getDb();
  const rows = db.prepare(`SELECT key, value FROM application_settings`).all() as Array<{ key: string; value: string }>;
  const settings: Record<string, string> = {};
  for (const r of rows) settings[r.key] = r.value;
  res.json({ settings });
});

router.put('/settings', requireAdmin, (req: AuthedRequest, res) => {
  const db = getDb();
  const allowedKeys = [
    'institution_name',
    'department_name',
    'system_title',
    'near_expiry_days',
    'session_timeout_minutes',
    'low_stock_alert_enabled',
    'academic_year',
  ];
  const stmt = db.prepare(
    `INSERT INTO application_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
  );
  db.transaction(() => {
    for (const k of allowedKeys) {
      if (req.body?.[k] !== undefined) stmt.run(k, String(req.body[k]).trim());
    }
  })();
  logActivity(req.user, 'UPDATE_SETTINGS', 'Settings', 'application_settings', 'Updated system settings');
  res.json({ message: 'Settings saved.' });
});

// ==================== DOWNLOADABLE PYTHON FLASK + SQLITE BUNDLE ====================
router.get('/export/python-bundle', async (_req, res) => {
  try {
    const zipBuffer = await buildFlaskBundleZip();
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="zoology_inventory_flask.zip"');
    res.send(zipBuffer);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to package Python Flask bundle.' });
  }
});

export default router;
