import express from 'express';
import { getDb, generateCode, getSetting } from '../db.ts';
import { requireAuth, requireAdmin, logActivity, type AuthedRequest } from '../auth.ts';
import { recomputeChemicalItemTotals, recomputeAssetItemTotals } from './inventory.ts';

const router = express.Router();

// ==================== DASHBOARD STATS & CHARTS ====================
router.get('/dashboard', requireAuth, (req, res) => {
  const db = getDb();
  const nearExpiryDays = Math.max(1, parseInt(getSetting(db, 'near_expiry_days', '60'), 10) || 60);
  const todayStr = new Date().toISOString().slice(0, 10);
  const soonDate = new Date(Date.now() + nearExpiryDays * 86400000).toISOString().slice(0, 10);
  const fromDate = typeof req.query.from === 'string' && req.query.from ? req.query.from : '';
  const toDate = typeof req.query.to === 'string' && req.query.to ? req.query.to : '';

  const categoryStats = db
    .prepare(
      `SELECT
         c.id, c.slug, c.name, c.short_name, c.sort_order,
         COUNT(i.id) AS record_count,
         COALESCE(SUM(i.total_quantity), 0) AS total_qty,
         COALESCE(SUM(i.available_quantity), 0) AS available_qty,
         COALESCE(SUM(i.issued_quantity), 0) AS issued_qty,
         COALESCE(SUM(i.damaged_quantity), 0) AS damaged_qty
       FROM categories c
       LEFT JOIN inventory_items i ON i.category_id = c.id AND i.is_archived = 0
       GROUP BY c.id
       ORDER BY c.sort_order ASC`
    )
    .all() as Array<{
    id: number;
    slug: string;
    name: string;
    short_name: string;
    record_count: number;
    total_qty: number;
    available_qty: number;
    issued_qty: number;
    damaged_qty: number;
  }>;

  const totals = db
    .prepare(
      `SELECT
         COUNT(*) AS total_records,
         COALESCE(SUM(available_quantity), 0) AS total_available,
         COALESCE(SUM(total_quantity), 0) AS total_physical,
         COALESCE(SUM(issued_quantity), 0) AS total_issued,
         SUM(CASE WHEN min_stock_level > 0 AND available_quantity <= min_stock_level THEN 1 ELSE 0 END) AS low_stock_count
       FROM inventory_items
       WHERE is_archived = 0`
    )
    .get() as { total_records: number; total_available: number; total_physical: number; total_issued: number; low_stock_count: number };

  const expiringRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM chemical_batches cb
       JOIN inventory_items i ON i.id = cb.inventory_item_id
       WHERE cb.is_archived = 0 AND i.is_archived = 0 AND cb.quantity_available > 0
         AND cb.expiry_date IS NOT NULL AND cb.expiry_date >= ? AND cb.expiry_date <= ?`
    )
    .get(todayStr, soonDate) as { cnt: number };

  const expiredRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM chemical_batches cb
       JOIN inventory_items i ON i.id = cb.inventory_item_id
       WHERE cb.is_archived = 0 AND i.is_archived = 0 AND cb.quantity_available > 0
         AND cb.expiry_date IS NOT NULL AND cb.expiry_date < ?`
    )
    .get(todayStr) as { cnt: number };

  const damagedEquipRow = db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM equipment_assets WHERE is_archived = 0 AND availability_status IN ('Damaged', 'Under Maintenance')) +
         (SELECT COALESCE(SUM(CASE WHEN i.tracking_mode = 'quantity' AND i.damaged_quantity > 0 THEN i.damaged_quantity ELSE 0 END), 0)
          FROM inventory_items i JOIN categories c ON c.id = i.category_id
          WHERE i.is_archived = 0 AND c.slug = 'equipment') AS cnt`
    )
    .get() as { cnt: number };

  const pendingReturnsRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM issues WHERE status IN ('Issued', 'Partially Returned')`
    )
    .get() as { cnt: number };

  const overdueReturnsRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM issues WHERE status IN ('Issued', 'Partially Returned') AND expected_return_date < ?`
    )
    .get(todayStr) as { cnt: number };

  // Monthly Stock In & Out (optional date range filter)
  const txWhere: string[] = [];
  const txParams: string[] = [];
  if (fromDate) {
    txWhere.push('transaction_date >= ?');
    txParams.push(fromDate);
  }
  if (toDate) {
    txWhere.push('transaction_date <= ?');
    txParams.push(toDate);
  }
  const txWhereSql = txWhere.length ? `WHERE ${txWhere.join(' AND ')}` : '';

  const monthlyStock = db
    .prepare(
      `SELECT
         substr(transaction_date, 1, 7) AS month,
         SUM(CASE WHEN transaction_type = 'IN' THEN quantity ELSE 0 END) AS stock_in,
         SUM(CASE WHEN transaction_type = 'OUT' THEN quantity ELSE 0 END) AS stock_out
       FROM stock_transactions
       ${txWhereSql}
       GROUP BY substr(transaction_date, 1, 7)
       ORDER BY month ASC
       LIMIT 12`
    )
    .all(...txParams);

  // Issue vs Return statistics by month
  const issueStats = db
    .prepare(
      `SELECT
         substr(issue_date, 1, 7) AS month,
         COUNT(*) AS issues_count,
         SUM(CASE WHEN status = 'Returned' THEN 1 ELSE 0 END) AS returned_count,
         SUM(CASE WHEN status IN ('Issued', 'Partially Returned') THEN 1 ELSE 0 END) AS pending_count
       FROM issues
       GROUP BY substr(issue_date, 1, 7)
       ORDER BY month ASC
       LIMIT 12`
    )
    .all();

  const recentItems = db
    .prepare(
      `SELECT i.id, i.item_code, i.name, i.available_quantity, i.unit, i.created_at, c.name AS category_name, c.slug AS category_slug
       FROM inventory_items i JOIN categories c ON c.id = i.category_id
       WHERE i.is_archived = 0
       ORDER BY i.id DESC LIMIT 6`
    )
    .all();

  const recentStockIn = db
    .prepare(
      `SELECT t.id, t.transaction_code, t.quantity, t.unit, t.transaction_date, t.invoice_number, i.name AS item_name, c.short_name AS category_name
       FROM stock_transactions t
       JOIN inventory_items i ON i.id = t.inventory_item_id
       JOIN categories c ON c.id = i.category_id
       WHERE t.transaction_type = 'IN'
       ORDER BY t.transaction_date DESC, t.id DESC LIMIT 6`
    )
    .all();

  const recentStockOut = db
    .prepare(
      `SELECT t.id, t.transaction_code, t.quantity, t.unit, t.reason, t.transaction_date, i.name AS item_name, c.short_name AS category_name
       FROM stock_transactions t
       JOIN inventory_items i ON i.id = t.inventory_item_id
       JOIN categories c ON c.id = i.category_id
       WHERE t.transaction_type = 'OUT'
       ORDER BY t.transaction_date DESC, t.id DESC LIMIT 6`
    )
    .all();

  const recentIssues = db
    .prepare(
      `SELECT iss.id, iss.issue_code, iss.person_type, iss.person_name, iss.issue_date, iss.expected_return_date, iss.status,
              (SELECT COUNT(*) FROM issue_items ii WHERE ii.issue_id = iss.id) AS item_count
       FROM issues iss
       ORDER BY iss.issue_date DESC, iss.id DESC LIMIT 6`
    )
    .all();

  const pendingReturnsList = db
    .prepare(
      `SELECT iss.id, iss.issue_code, iss.person_type, iss.person_name, iss.register_number, iss.expected_return_date, iss.status,
              SUM(ii.quantity_pending) AS pending_qty
       FROM issues iss
       JOIN issue_items ii ON ii.issue_id = iss.id
       WHERE iss.status IN ('Issued', 'Partially Returned')
       GROUP BY iss.id
       ORDER BY iss.expected_return_date ASC LIMIT 8`
    )
    .all();

  const lowStockAlerts = db
    .prepare(
      `SELECT i.id, i.item_code, i.name, i.available_quantity, i.min_stock_level, i.unit, c.short_name AS category_name
       FROM inventory_items i JOIN categories c ON c.id = i.category_id
       WHERE i.is_archived = 0 AND i.min_stock_level > 0 AND i.available_quantity <= i.min_stock_level
       ORDER BY (i.available_quantity / NULLIF(i.min_stock_level, 0)) ASC LIMIT 8`
    )
    .all();

  const expiryAlerts = db
    .prepare(
      `SELECT cb.id, cb.batch_number, cb.quantity_available, cb.unit, cb.expiry_date,
              i.id AS item_id, i.item_code, i.name AS item_name,
              CASE WHEN cb.expiry_date < ? THEN 'Expired' ELSE 'Near Expiry' END AS alert_status
       FROM chemical_batches cb
       JOIN inventory_items i ON i.id = cb.inventory_item_id
       WHERE cb.is_archived = 0 AND i.is_archived = 0 AND cb.quantity_available > 0
         AND cb.expiry_date IS NOT NULL AND cb.expiry_date <= ?
       ORDER BY cb.expiry_date ASC LIMIT 10`
    )
    .all(todayStr, soonDate);

  res.json({
    categoryStats,
    summary: {
      totalRecords: totals.total_records || 0,
      totalAvailable: totals.total_available || 0,
      totalPhysical: totals.total_physical || 0,
      totalIssued: totals.total_issued || 0,
      lowStockItems: totals.low_stock_count || 0,
      expiringChemicals: expiringRow.cnt || 0,
      expiredChemicals: expiredRow.cnt || 0,
      damagedEquipment: damagedEquipRow.cnt || 0,
      pendingReturns: pendingReturnsRow.cnt || 0,
      overdueReturns: overdueReturnsRow.cnt || 0,
      nearExpiryDays,
    },
    charts: {
      monthlyStock,
      issueStats,
    },
    activity: {
      recentItems,
      recentStockIn,
      recentStockOut,
      recentIssues,
      pendingReturnsList,
      lowStockAlerts,
      expiryAlerts,
    },
  });
});

// ==================== SUPPLIERS ====================
router.get('/suppliers', requireAuth, (req, res) => {
  const db = getDb();
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const archived = req.query.archived === '1' ? 1 : 0;

  let where = 's.is_archived = ?';
  const params: (string | number)[] = [archived];
  if (search) {
    const like = `%${search}%`;
    where += ` AND (s.name LIKE ? OR s.supplier_code LIKE ? OR COALESCE(s.contact_person,'') LIKE ? OR COALESCE(s.supplier_category,'') LIKE ? OR COALESCE(s.phone,'') LIKE ?)`;
    params.push(like, like, like, like, like);
  }

  const suppliers = db
    .prepare(
      `SELECT s.*,
              (SELECT COUNT(*) FROM inventory_items i WHERE i.supplier_id = s.id AND i.is_archived = 0) AS linked_items_count,
              (SELECT COUNT(*) FROM purchases p WHERE p.supplier_id = s.id) AS purchase_count,
              (SELECT COALESCE(SUM(p.total_cost), 0) FROM purchases p WHERE p.supplier_id = s.id) AS total_purchased
       FROM suppliers s
       WHERE ${where}
       ORDER BY s.name ASC`
    )
    .all(...params);
  res.json({ suppliers });
});

router.get('/suppliers/:id', requireAuth, (req, res) => {
  const db = getDb();
  const id = parseInt(req.params.id, 10);
  const supplier = db.prepare(`SELECT * FROM suppliers WHERE id = ?`).get(id);
  if (!supplier) {
    res.status(404).json({ error: 'Supplier not found.' });
    return;
  }
  const purchases = db
    .prepare(
      `SELECT p.*, u.full_name AS received_by_name
       FROM purchases p LEFT JOIN staff_users u ON u.id = p.received_by
       WHERE p.supplier_id = ? ORDER BY p.received_date DESC, p.id DESC`
    )
    .all(id);
  const items = db
    .prepare(
      `SELECT i.id, i.item_code, i.name, i.available_quantity, i.unit, c.short_name AS category_name
       FROM inventory_items i JOIN categories c ON c.id = i.category_id
       WHERE i.supplier_id = ? AND i.is_archived = 0 ORDER BY i.name ASC`
    )
    .all(id);
  res.json({ supplier, purchases, items });
});

router.post('/suppliers', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const name = String(req.body?.name || '').trim();
  if (!name) {
    res.status(400).json({ error: 'Supplier name is required.' });
    return;
  }
  const code = String(req.body?.supplier_code || '').trim() || generateCode(db, 'SUP', 'suppliers', 'supplier_code');
  try {
    const info = db
      .prepare(
        `INSERT INTO suppliers (supplier_code, name, contact_person, phone, email, address, gst_number, supplier_category, remarks)
         VALUES (?,?,?,?,?,?,?,?,?)`
      )
      .run(
        code,
        name,
        req.body.contact_person?.trim() || null,
        req.body.phone?.trim() || null,
        req.body.email?.trim() || null,
        req.body.address?.trim() || null,
        req.body.gst_number?.trim() || null,
        req.body.supplier_category?.trim() || null,
        req.body.remarks?.trim() || null
      );
    logActivity(req.user, 'CREATE', 'Suppliers', code, `Added supplier ${name}`);
    const supplier = db.prepare(`SELECT * FROM suppliers WHERE id = ?`).get(info.lastInsertRowid);
    res.status(201).json({ supplier, message: 'Supplier saved.' });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error && err.message.includes('UNIQUE') ? 'Supplier ID already exists.' : 'Could not save supplier.' });
  }
});

router.put('/suppliers/:id', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const id = parseInt(req.params.id, 10);
  const name = String(req.body?.name || '').trim();
  if (!name) {
    res.status(400).json({ error: 'Supplier name is required.' });
    return;
  }
  const existing = db.prepare(`SELECT supplier_code FROM suppliers WHERE id = ?`).get(id) as { supplier_code: string } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Supplier not found.' });
    return;
  }
  db.prepare(
    `UPDATE suppliers SET name=?, contact_person=?, phone=?, email=?, address=?, gst_number=?, supplier_category=?, remarks=?, updated_at=datetime('now') WHERE id=?`
  ).run(
    name,
    req.body.contact_person?.trim() || null,
    req.body.phone?.trim() || null,
    req.body.email?.trim() || null,
    req.body.address?.trim() || null,
    req.body.gst_number?.trim() || null,
    req.body.supplier_category?.trim() || null,
    req.body.remarks?.trim() || null,
    id
  );
  logActivity(req.user, 'UPDATE', 'Suppliers', existing.supplier_code, `Updated supplier ${name}`);
  res.json({ message: 'Supplier updated.' });
});

router.post('/suppliers/:id/archive', requireAdmin, (req: AuthedRequest, res) => {
  const db = getDb();
  const id = parseInt(req.params.id, 10);
  db.prepare(`UPDATE suppliers SET is_archived = 1, updated_at = datetime('now') WHERE id = ?`).run(id);
  logActivity(req.user, 'ARCHIVE', 'Suppliers', `SUP-${id}`, 'Archived supplier');
  res.json({ message: 'Supplier archived.' });
});

// ==================== STOCK IN ====================
router.get('/stock-transactions', requireAuth, (req, res) => {
  const db = getDb();
  const type = req.query.type === 'IN' || req.query.type === 'OUT' ? req.query.type : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const fromDate = typeof req.query.from === 'string' ? req.query.from.trim() : '';
  const toDate = typeof req.query.to === 'string' ? req.query.to.trim() : '';
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';

  const conds: string[] = ['1=1'];
  const params: (string | number)[] = [];
  if (type) {
    conds.push('t.transaction_type = ?');
    params.push(type);
  }
  if (category && category !== 'all') {
    conds.push('c.slug = ?');
    params.push(category);
  }
  if (fromDate) {
    conds.push('t.transaction_date >= ?');
    params.push(fromDate);
  }
  if (toDate) {
    conds.push('t.transaction_date <= ?');
    params.push(toDate);
  }
  if (search) {
    const like = `%${search}%`;
    conds.push(`(t.transaction_code LIKE ? OR i.name LIKE ? OR i.item_code LIKE ? OR COALESCE(t.invoice_number,'') LIKE ? OR COALESCE(t.reason,'') LIKE ? OR COALESCE(s.name,'') LIKE ?)`);
    params.push(like, like, like, like, like, like);
  }

  const rows = db
    .prepare(
      `SELECT t.*, i.item_code, i.name AS item_name, c.slug AS category_slug, c.short_name AS category_name,
              s.name AS supplier_name, cb.batch_number, u.full_name AS processed_by_name, p.receipt_number
       FROM stock_transactions t
       JOIN inventory_items i ON i.id = t.inventory_item_id
       JOIN categories c ON c.id = i.category_id
       LEFT JOIN suppliers s ON s.id = t.supplier_id
       LEFT JOIN chemical_batches cb ON cb.id = t.chemical_batch_id
       LEFT JOIN purchases p ON p.id = t.purchase_id
       LEFT JOIN staff_users u ON u.id = t.processed_by
       WHERE ${conds.join(' AND ')}
       ORDER BY t.transaction_date DESC, t.id DESC
       LIMIT 300`
    )
    .all(...params);

  res.json({ transactions: rows });
});

router.post('/stock-in', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const body = req.body || {};
  const itemId = parseInt(String(body.inventory_item_id), 10);
  const qty = Number(body.quantity_received ?? body.quantity ?? 0);
  const receivedDate = String(body.received_date || new Date().toISOString().slice(0, 10)).trim();
  const totalCost = Math.max(0, Number(body.purchase_cost ?? body.total_cost ?? 0) || 0);
  const unitCost = qty > 0 ? totalCost / qty : 0;

  if (!Number.isFinite(itemId) || !Number.isFinite(qty) || qty <= 0) {
    res.status(400).json({ error: 'Select an inventory item and enter a quantity greater than zero.' });
    return;
  }

  const item = db
    .prepare(
      `SELECT i.*, c.slug AS category_slug FROM inventory_items i JOIN categories c ON c.id = i.category_id WHERE i.id = ? AND i.is_archived = 0`
    )
    .get(itemId) as { id: number; item_code: string; name: string; unit: string; category_slug: string; tracking_mode: string } | undefined;

  if (!item) {
    res.status(404).json({ error: 'Selected inventory item was not found or is archived.' });
    return;
  }

  const supplierId = body.supplier_id ? parseInt(String(body.supplier_id), 10) || null : null;

  try {
    const result = db.transaction(() => {
      let batchId: number | null = body.chemical_batch_id ? parseInt(String(body.chemical_batch_id), 10) || null : null;

      if (item.category_slug === 'chemicals') {
        if (batchId) {
          const existingBatch = db.prepare(`SELECT id FROM chemical_batches WHERE id = ? AND inventory_item_id = ?`).get(batchId, itemId);
          if (!existingBatch) throw new Error('Selected chemical batch does not belong to this chemical.');
          db.prepare(
            `UPDATE chemical_batches SET quantity_received = quantity_received + ?, quantity_available = quantity_available + ?, updated_at = datetime('now') WHERE id = ?`
          ).run(qty, qty, batchId);
        } else {
          const batchNumber = String(body.batch_number || '').trim();
          if (!batchNumber) throw new Error('Please select an existing batch or enter a new chemical batch number.');
          const infoB = db
            .prepare(
              `INSERT INTO chemical_batches (inventory_item_id, batch_number, manufacturer, quantity_received, quantity_available, unit, purchase_date, expiry_date, purchase_cost, supplier_id, storage_location)
               VALUES (?,?,?,?,?,?,?,?,?,?,?)`
            )
            .run(
              itemId,
              batchNumber,
              body.manufacturer?.trim() || null,
              qty,
              qty,
              String(body.unit || item.unit).trim(),
              body.purchase_date || receivedDate,
              body.expiry_date || null,
              totalCost,
              supplierId,
              body.storage_location?.trim() || null
            );
          batchId = Number(infoB.lastInsertRowid);
        }
        recomputeChemicalItemTotals(db, itemId);
      } else {
        db.prepare(
          `UPDATE inventory_items
           SET available_quantity = available_quantity + ?,
               total_quantity = total_quantity + ?,
               purchase_cost = CASE WHEN ? > 0 THEN ? ELSE purchase_cost END,
               purchase_date = COALESCE(?, purchase_date),
               supplier_id = COALESCE(?, supplier_id),
               updated_at = datetime('now')
           WHERE id = ?`
        ).run(qty, qty, totalCost, totalCost, body.purchase_date || null, supplierId, itemId);
      }

      const receiptNumber = generateCode(db, 'RCP', 'purchases', 'receipt_number');
      const txCode = generateCode(db, 'SIN', 'stock_transactions', 'transaction_code');

      const purchaseInfo = db
        .prepare(
          `INSERT INTO purchases (receipt_number, supplier_id, invoice_number, purchase_date, received_date, total_cost, received_by, remarks)
           VALUES (?,?,?,?,?,?,?,?)`
        )
        .run(
          receiptNumber,
          supplierId,
          body.invoice_number?.trim() || null,
          body.purchase_date || null,
          receivedDate,
          totalCost,
          req.user?.id ?? null,
          body.remarks?.trim() || null
        );
      const purchaseId = Number(purchaseInfo.lastInsertRowid);

      db.prepare(
        `INSERT INTO purchase_items (purchase_id, inventory_item_id, chemical_batch_id, quantity_received, unit, unit_cost, line_total)
         VALUES (?,?,?,?,?,?,?)`
      ).run(purchaseId, itemId, batchId, qty, String(body.unit || item.unit), unitCost, totalCost);

      db.prepare(
        `INSERT INTO stock_transactions (
           transaction_code, transaction_type, inventory_item_id, chemical_batch_id, supplier_id,
           purchase_id, quantity, unit, reason, invoice_number, unit_cost, total_cost,
           purchase_date, transaction_date, processed_by, remarks
         ) VALUES (?,?,?,?,?,?,?,?,'Stock Receipt',?,?,?,?,?,?,?)`
      ).run(
        txCode,
        'IN',
        itemId,
        batchId,
        supplierId,
        purchaseId,
        qty,
        String(body.unit || item.unit),
        body.invoice_number?.trim() || null,
        unitCost,
        totalCost,
        body.purchase_date || null,
        receivedDate,
        req.user?.id ?? null,
        body.remarks?.trim() || null
      );

      logActivity(req.user, 'STOCK_IN', 'Stock In', txCode, `Received ${qty} ${item.unit} of ${item.name} (Receipt ${receiptNumber})`);
      return { receiptNumber, txCode, purchaseId };
    })();

    res.status(201).json({
      ...result,
      message: `Stock receipt ${result.receiptNumber} recorded successfully.`,
    });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Stock-in transaction failed.' });
  }
});

// ==================== STOCK OUT ====================
const STOCK_OUT_REASONS = ['Consumed', 'Damaged', 'Expired', 'Disposed', 'Lost', 'Other'];

router.post('/stock-out', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const body = req.body || {};
  const itemId = parseInt(String(body.inventory_item_id), 10);
  const qty = Number(body.quantity ?? 0);
  const reason = STOCK_OUT_REASONS.includes(body.reason) ? body.reason : 'Consumed';
  const txDate = String(body.transaction_date || new Date().toISOString().slice(0, 10)).trim();

  if (!Number.isFinite(itemId) || !Number.isFinite(qty) || qty <= 0) {
    res.status(400).json({ error: 'Select an item and enter a quantity greater than zero.' });
    return;
  }

  const item = db
    .prepare(
      `SELECT i.*, c.slug AS category_slug FROM inventory_items i JOIN categories c ON c.id = i.category_id WHERE i.id = ? AND i.is_archived = 0`
    )
    .get(itemId) as { id: number; item_code: string; name: string; unit: string; available_quantity: number; category_slug: string } | undefined;

  if (!item) {
    res.status(404).json({ error: 'Selected item not found.' });
    return;
  }

  try {
    const result = db.transaction(() => {
      let batchId: number | null = body.chemical_batch_id ? parseInt(String(body.chemical_batch_id), 10) || null : null;

      if (item.category_slug === 'chemicals') {
        if (!batchId) {
          // Default to FIFO batch if not specified
          const fifo = db
            .prepare(
              `SELECT id, quantity_available FROM chemical_batches
               WHERE inventory_item_id = ? AND is_archived = 0 AND quantity_available > 0
               ORDER BY CASE WHEN expiry_date IS NULL OR expiry_date = '' THEN 1 ELSE 0 END, expiry_date ASC, id ASC
               LIMIT 1`
            )
            .get(itemId) as { id: number; quantity_available: number } | undefined;
          if (!fifo) throw new Error('No available chemical batch found to deduct stock from.');
          batchId = fifo.id;
        }
        const batch = db
          .prepare(`SELECT id, batch_number, quantity_available FROM chemical_batches WHERE id = ? AND inventory_item_id = ? AND is_archived = 0`)
          .get(batchId, itemId) as { id: number; batch_number: string; quantity_available: number } | undefined;
        if (!batch) throw new Error('Selected chemical batch not found.');
        if (batch.quantity_available < qty) {
          throw new Error(`Insufficient stock in batch ${batch.batch_number}. Available: ${batch.quantity_available} ${item.unit}.`);
        }

        if (reason === 'Expired') {
          db.prepare(`UPDATE chemical_batches SET quantity_available = quantity_available - ?, quantity_expired = quantity_expired + ?, updated_at = datetime('now') WHERE id = ?`).run(qty, qty, batchId);
        } else if (reason === 'Damaged') {
          db.prepare(`UPDATE chemical_batches SET quantity_available = quantity_available - ?, quantity_damaged = quantity_damaged + ?, updated_at = datetime('now') WHERE id = ?`).run(qty, qty, batchId);
        } else {
          db.prepare(`UPDATE chemical_batches SET quantity_available = quantity_available - ?, quantity_consumed = quantity_consumed + ?, updated_at = datetime('now') WHERE id = ?`).run(qty, qty, batchId);
        }
        recomputeChemicalItemTotals(db, itemId);
      } else {
        if (item.available_quantity < qty) {
          throw new Error(`Insufficient available stock for ${item.name}. Available: ${item.available_quantity} ${item.unit}.`);
        }
        if (reason === 'Damaged') {
          db.prepare(
            `UPDATE inventory_items SET available_quantity = available_quantity - ?, damaged_quantity = damaged_quantity + ?, updated_at = datetime('now') WHERE id = ?`
          ).run(qty, qty, itemId);
        } else if (reason === 'Expired') {
          db.prepare(
            `UPDATE inventory_items SET available_quantity = available_quantity - ?, expired_quantity = expired_quantity + ?, updated_at = datetime('now') WHERE id = ?`
          ).run(qty, qty, itemId);
        } else {
          db.prepare(
            `UPDATE inventory_items SET available_quantity = available_quantity - ?, consumed_quantity = consumed_quantity + ?, total_quantity = MAX(0, total_quantity - ?), updated_at = datetime('now') WHERE id = ?`
          ).run(qty, qty, qty, itemId);
        }
      }

      const txCode = generateCode(db, 'SOUT', 'stock_transactions', 'transaction_code');
      db.prepare(
        `INSERT INTO stock_transactions (
           transaction_code, transaction_type, inventory_item_id, chemical_batch_id,
           quantity, unit, reason, transaction_date, processed_by, remarks
         ) VALUES (?,?,?,?,?,?,?,?,?,?)`
      ).run(txCode, 'OUT', itemId, batchId, qty, item.unit, reason, txDate, req.user?.id ?? null, body.remarks?.trim() || null);

      logActivity(req.user, 'STOCK_OUT', 'Stock Out', txCode, `Removed ${qty} ${item.unit} of ${item.name} (${reason})`);
      return { txCode };
    })();

    res.status(201).json({ ...result, message: `Stock-out ${result.txCode} recorded.` });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Stock-out transaction failed.' });
  }
});

// ==================== ISSUE & RETURN ====================
router.get('/issues', requireAuth, (req, res) => {
  const db = getDb();
  const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const personType = typeof req.query.person_type === 'string' ? req.query.person_type.trim() : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const todayStr = new Date().toISOString().slice(0, 10);

  const conds: string[] = ['1=1'];
  const params: string[] = [];

  if (statusFilter === 'pending') {
    conds.push(`iss.status IN ('Issued', 'Partially Returned')`);
  } else if (statusFilter === 'overdue') {
    conds.push(`iss.status IN ('Issued', 'Partially Returned') AND iss.expected_return_date < ?`);
    params.push(todayStr);
  } else if (statusFilter && statusFilter !== 'all') {
    conds.push('iss.status = ?');
    params.push(statusFilter);
  }

  if (personType && personType !== 'all') {
    conds.push('iss.person_type = ?');
    params.push(personType);
  }

  if (search) {
    const like = `%${search}%`;
    conds.push(`(iss.issue_code LIKE ? OR iss.person_name LIKE ? OR COALESCE(iss.register_number,'') LIKE ? OR COALESCE(iss.staff_id_code,'') LIKE ? OR COALESCE(iss.class_and_year,'') LIKE ?)`);
    params.push(like, like, like, like, like);
  }

  const issues = db
    .prepare(
      `SELECT iss.*, u.full_name AS issued_by_name,
              CASE WHEN iss.status IN ('Issued', 'Partially Returned') AND iss.expected_return_date < ? THEN 1 ELSE 0 END AS is_overdue
       FROM issues iss
       LEFT JOIN staff_users u ON u.id = iss.issued_by
       WHERE ${conds.join(' AND ')}
       ORDER BY iss.issue_date DESC, iss.id DESC`
    )
    .all(todayStr, ...params) as Array<{ id: number }>;

  const getItems = db.prepare(
    `SELECT ii.*, i.item_code, i.name AS item_name, c.short_name AS category_name, ea.asset_number, cb.batch_number
     FROM issue_items ii
     JOIN inventory_items i ON i.id = ii.inventory_item_id
     JOIN categories c ON c.id = i.category_id
     LEFT JOIN equipment_assets ea ON ea.id = ii.equipment_asset_id
     LEFT JOIN chemical_batches cb ON cb.id = ii.chemical_batch_id
     WHERE ii.issue_id = ?`
  );

  const enriched = issues.map((iss) => ({
    ...iss,
    items: getItems.all(iss.id),
  }));

  res.json({ issues: enriched });
});

router.get('/issues/:id/returns', requireAuth, (req, res) => {
  const db = getDb();
  const issueId = parseInt(req.params.id, 10);
  const returns = db
    .prepare(
      `SELECT r.*, i.name AS item_name, i.item_code, u.full_name AS received_by_name
       FROM returns r
       JOIN issue_items ii ON ii.id = r.issue_item_id
       JOIN inventory_items i ON i.id = ii.inventory_item_id
       LEFT JOIN staff_users u ON u.id = r.received_by
       WHERE r.issue_id = ?
       ORDER BY r.return_date DESC, r.id DESC`
    )
    .all(issueId);
  res.json({ returns });
});

router.post('/issues', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const body = req.body || {};
  const personType = body.person_type === 'Staff' ? 'Staff' : 'Student';
  const personName = String(body.person_name || '').trim();
  const issueDate = String(body.issue_date || new Date().toISOString().slice(0, 10)).trim();
  const expectedReturnDate = String(body.expected_return_date || '').trim();
  const lineItems = Array.isArray(body.items) ? body.items : [];

  if (!personName || !expectedReturnDate || lineItems.length === 0) {
    res.status(400).json({ error: 'Borrower name, expected return date, and at least one item are required.' });
    return;
  }

  try {
    const result = db.transaction(() => {
      const issueCode = generateCode(db, 'ISS', 'issues', 'issue_code');
      const issInfo = db
        .prepare(
          `INSERT INTO issues (issue_code, person_type, person_name, register_number, class_and_year, department, staff_id_code, issue_date, expected_return_date, purpose, remarks, status, issued_by)
           VALUES (?,?,?,?,?,?,?,?,?,?,?, 'Issued', ?)`
        )
        .run(
          issueCode,
          personType,
          personName,
          body.register_number?.trim() || null,
          body.class_and_year?.trim() || null,
          body.department?.trim() || 'Department of Zoology',
          body.staff_id_code?.trim() || null,
          issueDate,
          expectedReturnDate,
          body.purpose?.trim() || null,
          body.remarks?.trim() || null,
          req.user?.id ?? null
        );
      const issueId = Number(issInfo.lastInsertRowid);

      for (const line of lineItems) {
        const itemId = parseInt(String(line.inventory_item_id), 10);
        const qty = Number(line.quantity_issued ?? 0);
        const assetId = line.equipment_asset_id ? parseInt(String(line.equipment_asset_id), 10) || null : null;
        const batchId = line.chemical_batch_id ? parseInt(String(line.chemical_batch_id), 10) || null : null;

        if (!Number.isFinite(itemId) || !Number.isFinite(qty) || qty <= 0) {
          throw new Error('Each issued line must have a valid item and quantity > 0.');
        }

        const item = db
          .prepare(`SELECT id, name, unit, available_quantity, tracking_mode FROM inventory_items WHERE id = ? AND is_archived = 0`)
          .get(itemId) as { id: number; name: string; unit: string; available_quantity: number; tracking_mode: string } | undefined;

        if (!item) throw new Error('One of the selected items could not be found.');

        if (assetId) {
          const asset = db
            .prepare(`SELECT id, asset_number, availability_status FROM equipment_assets WHERE id = ? AND inventory_item_id = ? AND is_archived = 0`)
            .get(assetId, itemId) as { id: number; asset_number: string; availability_status: string } | undefined;
          if (!asset || asset.availability_status !== 'Available') {
            throw new Error(`Equipment asset ${asset?.asset_number || assetId} is not currently available for issuing.`);
          }
          db.prepare(`UPDATE equipment_assets SET availability_status = 'Issued', updated_at = datetime('now') WHERE id = ?`).run(assetId);
          recomputeAssetItemTotals(db, itemId);
          db.prepare(
            `INSERT INTO issue_items (issue_id, inventory_item_id, equipment_asset_id, quantity_issued, quantity_pending, unit)
             VALUES (?,?,?,1,1,'Unit')`
          ).run(issueId, itemId, assetId);
        } else {
          if (item.available_quantity < qty) {
            throw new Error(`Insufficient available stock for ${item.name}. Available: ${item.available_quantity} ${item.unit}.`);
          }
          if (batchId) {
            const batch = db.prepare(`SELECT id, batch_number, quantity_available FROM chemical_batches WHERE id = ?`).get(batchId) as { id: number; batch_number: string; quantity_available: number } | undefined;
            if (!batch || batch.quantity_available < qty) {
              throw new Error(`Insufficient stock in selected chemical batch.`);
            }
            db.prepare(`UPDATE chemical_batches SET quantity_available = quantity_available - ?, updated_at = datetime('now') WHERE id = ?`).run(qty, batchId);
          }
          db.prepare(
            `UPDATE inventory_items SET available_quantity = available_quantity - ?, issued_quantity = issued_quantity + ?, updated_at = datetime('now') WHERE id = ?`
          ).run(qty, qty, itemId);
          db.prepare(
            `INSERT INTO issue_items (issue_id, inventory_item_id, chemical_batch_id, quantity_issued, quantity_pending, unit)
             VALUES (?,?,?,?,?,?)`
          ).run(issueId, itemId, batchId, qty, qty, item.unit);
        }
      }

      logActivity(req.user, 'ISSUE', 'Issue & Return', issueCode, `Issued ${lineItems.length} item line(s) to ${personName} (${personType})`);
      return { issueCode, issueId };
    })();

    res.status(201).json({ ...result, message: `Issue record ${result.issueCode} created.` });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create issue record.' });
  }
});

// Return (partial or complete, supports damaged returns)
router.post('/issues/:issueId/return', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const issueId = parseInt(req.params.issueId, 10);
  const issueItemId = parseInt(String(req.body?.issue_item_id), 10);
  const qtyGood = Math.max(0, Number(req.body?.quantity_returned ?? 0) || 0);
  const qtyDamaged = Math.max(0, Number(req.body?.damaged_quantity ?? 0) || 0);
  const returnDate = String(req.body?.return_date || new Date().toISOString().slice(0, 10)).trim();
  const condition = String(req.body?.condition_on_return || (qtyDamaged > 0 ? 'Damaged' : 'Good')).trim();

  if (qtyGood + qtyDamaged <= 0) {
    res.status(400).json({ error: 'Enter at least one unit returned (good or damaged).' });
    return;
  }

  try {
    const result = db.transaction(() => {
      const issItem = db
        .prepare(
          `SELECT ii.*, i.name AS item_name, i.item_code, iss.issue_code
           FROM issue_items ii
           JOIN inventory_items i ON i.id = ii.inventory_item_id
           JOIN issues iss ON iss.id = ii.issue_id
           WHERE ii.id = ? AND ii.issue_id = ?`
        )
        .get(issueItemId, issueId) as
        | {
            id: number;
            inventory_item_id: number;
            equipment_asset_id: number | null;
            chemical_batch_id: number | null;
            quantity_pending: number;
            item_name: string;
            issue_code: string;
          }
        | undefined;

      if (!issItem) throw new Error('Issue line item not found.');
      const totalReturning = qtyGood + qtyDamaged;
      if (totalReturning > issItem.quantity_pending) {
        throw new Error(`Return quantity (${totalReturning}) exceeds pending quantity (${issItem.quantity_pending}).`);
      }

      const pendingAfter = issItem.quantity_pending - totalReturning;
      db.prepare(
        `UPDATE issue_items
         SET quantity_returned = quantity_returned + ?, quantity_damaged = quantity_damaged + ?, quantity_pending = ?
         WHERE id = ?`
      ).run(qtyGood, qtyDamaged, pendingAfter, issueItemId);

      if (issItem.equipment_asset_id) {
        const nextStatus = qtyDamaged > 0 ? 'Damaged' : 'Available';
        db.prepare(`UPDATE equipment_assets SET availability_status = ?, condition_status = ?, updated_at = datetime('now') WHERE id = ?`).run(
          nextStatus,
          condition,
          issItem.equipment_asset_id
        );
        recomputeAssetItemTotals(db, issItem.inventory_item_id);
      } else {
        if (issItem.chemical_batch_id) {
          db.prepare(
            `UPDATE chemical_batches SET quantity_available = quantity_available + ?, quantity_damaged = quantity_damaged + ?, updated_at = datetime('now') WHERE id = ?`
          ).run(qtyGood, qtyDamaged, issItem.chemical_batch_id);
        }
        db.prepare(
          `UPDATE inventory_items
           SET issued_quantity = MAX(0, issued_quantity - ?),
               available_quantity = available_quantity + ?,
               damaged_quantity = damaged_quantity + ?,
               updated_at = datetime('now')
           WHERE id = ?`
        ).run(totalReturning, qtyGood, qtyDamaged, issItem.inventory_item_id);
      }

      const returnCode = generateCode(db, 'RET', 'returns', 'return_code');
      db.prepare(
        `INSERT INTO returns (return_code, issue_id, issue_item_id, return_date, quantity_returned, damaged_quantity, pending_after, condition_on_return, received_by, remarks)
         VALUES (?,?,?,?,?,?,?,?,?,?)`
      ).run(
        returnCode,
        issueId,
        issueItemId,
        returnDate,
        qtyGood,
        qtyDamaged,
        pendingAfter,
        condition,
        req.user?.id ?? null,
        req.body.remarks?.trim() || null
      );

      // Update parent issue status
      const remaining = db
        .prepare(`SELECT COALESCE(SUM(quantity_pending), 0) AS rem, COALESCE(SUM(quantity_returned + quantity_damaged), 0) AS ret FROM issue_items WHERE issue_id = ?`)
        .get(issueId) as { rem: number; ret: number };
      const newStatus = remaining.rem <= 0 ? 'Returned' : remaining.ret > 0 ? 'Partially Returned' : 'Issued';
      db.prepare(`UPDATE issues SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(newStatus, issueId);

      logActivity(req.user, 'RETURN', 'Issue & Return', returnCode, `Returned ${qtyGood} good, ${qtyDamaged} damaged for ${issItem.issue_code}`);
      return { returnCode, newStatus };
    })();

    res.status(201).json({ ...result, message: `Return ${result.returnCode} recorded (${result.newStatus}).` });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Return failed.' });
  }
});

export default router;
