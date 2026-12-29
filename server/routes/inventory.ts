import express from 'express';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import crypto from 'crypto';
import { getDb, generateCode, getSetting, UPLOADS_DIR } from '../db.ts';
import { requireAuth, requireAdmin, logActivity, type AuthedRequest } from '../auth.ts';

const router = express.Router();

const photoStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : '.jpg';
    cb(null, `item_${crypto.randomBytes(10).toString('hex')}${safeExt}`);
  },
});

const photoUpload = multer({
  storage: photoStorage,
  limits: { fileSize: 3 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.mimetype)) {
      cb(new Error('Only JPG, PNG, and WebP photographs are allowed (max 3 MB).'));
      return;
    }
    cb(null, true);
  },
});

function recomputeChemicalItemTotals(db: ReturnType<typeof getDb>, itemId: number) {
  const sums = db
    .prepare(
      `SELECT
         COALESCE(SUM(quantity_available), 0) AS avail,
         COALESCE(SUM(quantity_consumed), 0) AS consumed,
         COALESCE(SUM(quantity_expired), 0) AS expired,
         COALESCE(SUM(quantity_damaged), 0) AS damaged
       FROM chemical_batches
       WHERE inventory_item_id = ? AND is_archived = 0`
    )
    .get(itemId) as { avail: number; consumed: number; expired: number; damaged: number };

  const item = db
    .prepare(`SELECT issued_quantity FROM inventory_items WHERE id = ?`)
    .get(itemId) as { issued_quantity: number } | undefined;
  const issued = item?.issued_quantity ?? 0;
  const total = Math.max(0, sums.avail + issued + sums.damaged + sums.expired);

  db.prepare(
    `UPDATE inventory_items
     SET available_quantity = ?, total_quantity = ?, consumed_quantity = ?, expired_quantity = ?, damaged_quantity = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(sums.avail, total, sums.consumed, sums.expired, sums.damaged, itemId);
}

function recomputeAssetItemTotals(db: ReturnType<typeof getDb>, itemId: number) {
  const counts = db
    .prepare(
      `SELECT
         SUM(CASE WHEN availability_status = 'Available' THEN 1 ELSE 0 END) AS avail,
         SUM(CASE WHEN availability_status = 'Issued' THEN 1 ELSE 0 END) AS issued,
         SUM(CASE WHEN availability_status IN ('Damaged', 'Under Maintenance') THEN 1 ELSE 0 END) AS damaged,
         SUM(CASE WHEN availability_status != 'Retired' THEN 1 ELSE 0 END) AS active_total
       FROM equipment_assets
       WHERE inventory_item_id = ? AND is_archived = 0`
    )
    .get(itemId) as { avail: number | null; issued: number | null; damaged: number | null; active_total: number | null };

  const avail = counts?.avail ?? 0;
  const issued = counts?.issued ?? 0;
  const damaged = counts?.damaged ?? 0;
  const total = counts?.active_total ?? 0;

  db.prepare(
    `UPDATE inventory_items
     SET total_quantity = ?, available_quantity = ?, issued_quantity = ?, damaged_quantity = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(total, avail, issued, damaged, itemId);
}

const PREFIX_MAP: Record<string, string> = {
  equipment: 'EQP',
  chemicals: 'CHM',
  glassware: 'GLS',
  specimens: 'SPC',
  slides: 'SLD',
  charts: 'CHT',
  consumables: 'CON',
  others: 'OTH',
};

// Categories list
router.get('/categories', requireAuth, (_req, res) => {
  const db = getDb();
  const rows = db.prepare(`SELECT * FROM categories ORDER BY sort_order ASC`).all();
  res.json({ categories: rows });
});

// Upload optional photo
router.post('/uploads/photo', requireAuth, (req, res) => {
  photoUpload.single('photo')(req, res, (err) => {
    if (err) {
      res.status(400).json({ error: err.message || 'Image upload failed.' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'Please select an image file to upload.' });
      return;
    }
    res.json({ url: `/api/uploads/${req.file.filename}` });
  });
});

// Serve uploaded photo with strict path confinement
router.get('/uploads/:filename', (req, res) => {
  const filename = path.basename(req.params.filename);
  const resolved = path.resolve(UPLOADS_DIR, filename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }
  res.sendFile(resolved);
});

// List inventory items across any/all categories
router.get('/items', requireAuth, (req, res) => {
  const db = getDb();
  const categorySlug = typeof req.query.category === 'string' ? req.query.category.trim() : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const condition = typeof req.query.condition === 'string' ? req.query.condition.trim() : '';
  const subCategory = typeof req.query.sub_category === 'string' ? req.query.sub_category.trim() : '';
  const archived = req.query.archived === '1' ? 1 : 0;
  const lowStock = req.query.low_stock === '1';
  const expiryFilter = typeof req.query.expiry === 'string' ? req.query.expiry.trim() : '';
  const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
  const limit = Math.min(200, Math.max(5, parseInt(String(req.query.limit || '20'), 10) || 20));
  const offset = (page - 1) * limit;

  const nearExpiryDays = Math.max(1, parseInt(getSetting(db, 'near_expiry_days', '60'), 10) || 60);
  const todayStr = new Date().toISOString().slice(0, 10);
  const soonDate = new Date(Date.now() + nearExpiryDays * 86400000).toISOString().slice(0, 10);

  const conditions: string[] = ['i.is_archived = ?'];
  const params: (string | number)[] = [archived];

  if (categorySlug && categorySlug !== 'all') {
    conditions.push('c.slug = ?');
    params.push(categorySlug);
  }
  if (condition && condition !== 'all') {
    conditions.push('i.condition_status = ?');
    params.push(condition);
  }
  if (subCategory && subCategory !== 'all') {
    conditions.push('i.sub_category = ?');
    params.push(subCategory);
  }
  if (lowStock) {
    conditions.push('i.min_stock_level > 0 AND i.available_quantity <= i.min_stock_level');
  }
  if (expiryFilter === 'expired') {
    conditions.push(
      `EXISTS (SELECT 1 FROM chemical_batches b WHERE b.inventory_item_id = i.id AND b.is_archived = 0 AND b.quantity_available > 0 AND b.expiry_date IS NOT NULL AND b.expiry_date < ?)`
    );
    params.push(todayStr);
  } else if (expiryFilter === 'expiring') {
    conditions.push(
      `EXISTS (SELECT 1 FROM chemical_batches b WHERE b.inventory_item_id = i.id AND b.is_archived = 0 AND b.quantity_available > 0 AND b.expiry_date IS NOT NULL AND b.expiry_date >= ? AND b.expiry_date <= ?)`
    );
    params.push(todayStr, soonDate);
  }
  if (search) {
    const like = `%${search}%`;
    conditions.push(`(
      i.name LIKE ? OR i.item_code LIKE ? OR COALESCE(i.sub_category,'') LIKE ? OR
      COALESCE(i.brand,'') LIKE ? OR COALESCE(i.storage_location,'') LIKE ? OR
      COALESCE(i.chemical_formula,'') LIKE ? OR COALESCE(i.cas_number,'') LIKE ? OR
      COALESCE(sp.common_name,'') LIKE ? OR COALESCE(sp.scientific_name,'') LIKE ? OR
      COALESCE(sp.phylum,'') LIKE ? OR COALESCE(sp.family,'') LIKE ? OR
      COALESCE(ms.specimen_name,'') LIKE ? OR COALESCE(ms.scientific_name,'') LIKE ? OR
      COALESCE(ms.slide_box_number,'') LIKE ? OR COALESCE(ms.slide_type,'') LIKE ? OR
      COALESCE(em.topic,'') LIKE ? OR COALESCE(em.subject,'') LIKE ?
    )`);
    for (let k = 0; k < 17; k++) params.push(like);
  }

  const whereSql = conditions.join(' AND ');

  const countRow = db
    .prepare(
      `SELECT COUNT(*) AS total
       FROM inventory_items i
       JOIN categories c ON c.id = i.category_id
       LEFT JOIN specimens sp ON sp.inventory_item_id = i.id
       LEFT JOIN microscope_slides ms ON ms.inventory_item_id = i.id
       LEFT JOIN educational_materials em ON em.inventory_item_id = i.id
       WHERE ${whereSql}`
    )
    .get(...params) as { total: number };

  const rows = db
    .prepare(
      `SELECT
         i.*,
         c.slug AS category_slug, c.name AS category_name, c.short_name AS category_short_name,
         s.name AS supplier_name,
         sp.common_name, sp.scientific_name AS sp_scientific_name, sp.kingdom, sp.phylum,
         sp.tax_class, sp.tax_order, sp.family, sp.genus, sp.species, sp.specimen_type,
         sp.preservation_method, sp.preservative_used, sp.collection_source, sp.collection_date, sp.container_number,
         ms.specimen_name AS slide_specimen_name, ms.scientific_name AS slide_scientific_name,
         ms.slide_type, ms.preparation_method, ms.staining_method, ms.tissue_or_organ,
         ms.slide_box_number, ms.shelf_number, ms.preparation_date, ms.prepared_by,
         em.subject, em.material_type, em.topic, em.material_size, em.material_composition,
         (SELECT COUNT(*) FROM equipment_assets ea WHERE ea.inventory_item_id = i.id AND ea.is_archived = 0) AS asset_count,
         (SELECT COUNT(*) FROM chemical_batches cb WHERE cb.inventory_item_id = i.id AND cb.is_archived = 0) AS batch_count,
         (SELECT MIN(cb.expiry_date) FROM chemical_batches cb WHERE cb.inventory_item_id = i.id AND cb.is_archived = 0 AND cb.quantity_available > 0 AND cb.expiry_date IS NOT NULL) AS next_expiry_date,
         (SELECT COUNT(*) FROM chemical_batches cb WHERE cb.inventory_item_id = i.id AND cb.is_archived = 0 AND cb.quantity_available > 0 AND cb.expiry_date IS NOT NULL AND cb.expiry_date < ?) AS expired_batch_count,
         (SELECT COUNT(*) FROM chemical_batches cb WHERE cb.inventory_item_id = i.id AND cb.is_archived = 0 AND cb.quantity_available > 0 AND cb.expiry_date IS NOT NULL AND cb.expiry_date >= ? AND cb.expiry_date <= ?) AS expiring_batch_count
       FROM inventory_items i
       JOIN categories c ON c.id = i.category_id
       LEFT JOIN suppliers s ON s.id = i.supplier_id
       LEFT JOIN specimens sp ON sp.inventory_item_id = i.id
       LEFT JOIN microscope_slides ms ON ms.inventory_item_id = i.id
       LEFT JOIN educational_materials em ON em.inventory_item_id = i.id
       WHERE ${whereSql}
       ORDER BY i.updated_at DESC, i.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(todayStr, todayStr, soonDate, ...params, limit, offset);

  res.json({
    items: rows,
    pagination: {
      total: countRow.total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(countRow.total / limit)),
    },
    nearExpiryDays,
  });
});

// Single item full detail + sub-records + history
router.get('/items/:id', requireAuth, (req, res) => {
  const db = getDb();
  const itemId = parseInt(req.params.id, 10);
  if (!Number.isFinite(itemId)) {
    res.status(400).json({ error: 'Invalid item ID.' });
    return;
  }

  const item = db
    .prepare(
      `SELECT i.*, c.slug AS category_slug, c.name AS category_name, s.name AS supplier_name,
              sp.common_name, sp.scientific_name AS sp_scientific_name, sp.kingdom, sp.phylum,
              sp.tax_class, sp.tax_order, sp.family, sp.genus, sp.species, sp.specimen_type,
              sp.preservation_method, sp.preservative_used, sp.collection_source, sp.collection_date, sp.container_number,
              ms.specimen_name AS slide_specimen_name, ms.scientific_name AS slide_scientific_name,
              ms.slide_type, ms.preparation_method, ms.staining_method, ms.tissue_or_organ,
              ms.slide_box_number, ms.shelf_number, ms.preparation_date, ms.prepared_by,
              em.subject, em.material_type, em.topic, em.material_size, em.material_composition
       FROM inventory_items i
       JOIN categories c ON c.id = i.category_id
       LEFT JOIN suppliers s ON s.id = i.supplier_id
       LEFT JOIN specimens sp ON sp.inventory_item_id = i.id
       LEFT JOIN microscope_slides ms ON ms.inventory_item_id = i.id
       LEFT JOIN educational_materials em ON em.inventory_item_id = i.id
       WHERE i.id = ?`
    )
    .get(itemId);

  if (!item) {
    res.status(404).json({ error: 'Inventory record not found.' });
    return;
  }

  const assets = db
    .prepare(`SELECT * FROM equipment_assets WHERE inventory_item_id = ? AND is_archived = 0 ORDER BY asset_number ASC`)
    .all(itemId);

  const maintenance = db
    .prepare(
      `SELECT m.*, a.asset_number, u.full_name AS recorded_by_name
       FROM equipment_maintenance m
       LEFT JOIN equipment_assets a ON a.id = m.equipment_asset_id
       LEFT JOIN staff_users u ON u.id = m.recorded_by
       WHERE m.inventory_item_id = ?
       ORDER BY m.maintenance_date DESC, m.id DESC`
    )
    .all(itemId);

  // FIFO ordered chemical batches (earliest expiry first, nulls last)
  const batches = db
    .prepare(
      `SELECT cb.*, s.name AS supplier_name
       FROM chemical_batches cb
       LEFT JOIN suppliers s ON s.id = cb.supplier_id
       WHERE cb.inventory_item_id = ? AND cb.is_archived = 0
       ORDER BY CASE WHEN cb.expiry_date IS NULL OR cb.expiry_date = '' THEN 1 ELSE 0 END, cb.expiry_date ASC, cb.id ASC`
    )
    .all(itemId);

  const transactions = db
    .prepare(
      `SELECT t.*, s.name AS supplier_name, cb.batch_number, u.full_name AS processed_by_name
       FROM stock_transactions t
       LEFT JOIN suppliers s ON s.id = t.supplier_id
       LEFT JOIN chemical_batches cb ON cb.id = t.chemical_batch_id
       LEFT JOIN staff_users u ON u.id = t.processed_by
       WHERE t.inventory_item_id = ?
       ORDER BY t.transaction_date DESC, t.id DESC
       LIMIT 30`
    )
    .all(itemId);

  const borrowing = db
    .prepare(
      `SELECT ii.*, iss.issue_code, iss.person_type, iss.person_name, iss.register_number, iss.class_and_year,
              iss.issue_date, iss.expected_return_date, iss.status AS issue_status, ea.asset_number
       FROM issue_items ii
       JOIN issues iss ON iss.id = ii.issue_id
       LEFT JOIN equipment_assets ea ON ea.id = ii.equipment_asset_id
       WHERE ii.inventory_item_id = ?
       ORDER BY iss.issue_date DESC, ii.id DESC
       LIMIT 30`
    )
    .all(itemId);

  res.json({ item, assets, maintenance, batches, transactions, borrowing });
});

// Create new inventory item
router.post('/items', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const body = req.body || {};
  const categorySlug = String(body.category_slug || '').trim();
  const name = String(body.name || '').trim();

  if (!categorySlug || !name) {
    res.status(400).json({ error: 'Category and item name are required.' });
    return;
  }

  const category = db.prepare(`SELECT id, slug, name FROM categories WHERE slug = ?`).get(categorySlug) as
    | { id: number; slug: string; name: string }
    | undefined;
  if (!category) {
    res.status(400).json({ error: 'Selected inventory category does not exist.' });
    return;
  }

  const initialQty = Math.max(0, Number(body.quantity ?? body.available_quantity ?? 0) || 0);
  const minStock = Math.max(0, Number(body.min_stock_level ?? 0) || 0);
  const purchaseCost = Math.max(0, Number(body.purchase_cost ?? 0) || 0);
  const trackingMode = categorySlug === 'equipment' && body.tracking_mode === 'asset' ? 'asset' : 'quantity';
  const itemCode = String(body.item_code || '').trim() || generateCode(db, PREFIX_MAP[categorySlug] || 'ITM', 'inventory_items', 'item_code');
  const supplierId = body.supplier_id ? parseInt(String(body.supplier_id), 10) || null : null;

  const existing = db.prepare(`SELECT id FROM inventory_items WHERE item_code = ?`).get(itemCode);
  if (existing) {
    res.status(409).json({ error: `Item ID "${itemCode}" already exists. Please use a unique ID.` });
    return;
  }

  try {
    const createTx = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO inventory_items (
             item_code, category_id, name, sub_category, brand, model_number, serial_number,
             tracking_mode, unit, capacity, total_quantity, available_quantity, issued_quantity,
             damaged_quantity, expired_quantity, consumed_quantity, min_stock_level,
             purchase_date, purchase_cost, supplier_id, warranty_details, storage_location,
             condition_status, maintenance_status, calibration_status, last_maintenance_date,
             next_maintenance_date, photo_url, description, chemical_formula, cas_number,
             hazard_classification, safety_precautions, sds_reference, created_by
           ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,0,0,0,0,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
        )
        .run(
          itemCode,
          category.id,
          name,
          body.sub_category?.trim() || null,
          body.brand?.trim() || null,
          body.model_number?.trim() || null,
          body.serial_number?.trim() || null,
          trackingMode,
          String(body.unit || (categorySlug === 'chemicals' ? 'mL' : 'Units')).trim(),
          body.capacity?.trim() || null,
          categorySlug === 'chemicals' ? 0 : trackingMode === 'asset' ? 0 : initialQty,
          categorySlug === 'chemicals' ? 0 : trackingMode === 'asset' ? 0 : initialQty,
          minStock,
          body.purchase_date || null,
          purchaseCost,
          supplierId,
          body.warranty_details?.trim() || null,
          body.storage_location?.trim() || null,
          String(body.condition_status || 'Good').trim(),
          body.maintenance_status?.trim() || 'Not Required',
          body.calibration_status?.trim() || 'Not Required',
          body.last_maintenance_date || null,
          body.next_maintenance_date || null,
          body.photo_url?.trim() || null,
          body.description?.trim() || null,
          body.chemical_formula?.trim() || null,
          body.cas_number?.trim() || null,
          body.hazard_classification?.trim() || null,
          body.safety_precautions?.trim() || null,
          body.sds_reference?.trim() || null,
          req.user?.id ?? null
        );

      const newId = Number(info.lastInsertRowid);

      // Category-specific companion table inserts
      if (categorySlug === 'specimens') {
        db.prepare(
          `INSERT INTO specimens (
             inventory_item_id, common_name, scientific_name, kingdom, phylum, tax_class,
             tax_order, family, genus, species, specimen_type, preservation_method,
             preservative_used, collection_source, collection_date, container_number
           ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
        ).run(
          newId,
          body.common_name?.trim() || null,
          body.scientific_name?.trim() || null,
          body.kingdom?.trim() || null,
          body.phylum?.trim() || null,
          body.tax_class?.trim() || null,
          body.tax_order?.trim() || null,
          body.family?.trim() || null,
          body.genus?.trim() || null,
          body.species?.trim() || null,
          body.specimen_type?.trim() || null,
          body.preservation_method?.trim() || null,
          body.preservative_used?.trim() || null,
          body.collection_source?.trim() || null,
          body.collection_date || null,
          body.container_number?.trim() || null
        );
      } else if (categorySlug === 'slides') {
        db.prepare(
          `INSERT INTO microscope_slides (
             inventory_item_id, specimen_name, scientific_name, slide_type, preparation_method,
             staining_method, tissue_or_organ, slide_box_number, shelf_number, preparation_date, prepared_by
           ) VALUES (?,?,?,?,?,?,?,?,?,?,?)`
        ).run(
          newId,
          body.specimen_name?.trim() || null,
          body.scientific_name?.trim() || null,
          body.slide_type?.trim() || null,
          body.preparation_method?.trim() || null,
          body.staining_method?.trim() || null,
          body.tissue_or_organ?.trim() || null,
          body.slide_box_number?.trim() || null,
          body.shelf_number?.trim() || null,
          body.preparation_date || null,
          body.prepared_by?.trim() || null
        );
      } else if (categorySlug === 'charts') {
        db.prepare(
          `INSERT INTO educational_materials (
             inventory_item_id, subject, material_type, topic, material_size, material_composition
           ) VALUES (?,?,?,?,?,?)`
        ).run(
          newId,
          body.subject?.trim() || null,
          body.material_type?.trim() || null,
          body.topic?.trim() || null,
          body.material_size?.trim() || null,
          body.material_composition?.trim() || null
        );
      } else if (categorySlug === 'chemicals' && (body.batch_number || initialQty > 0)) {
        const batchNo = String(body.batch_number || 'BATCH-001').trim();
        db.prepare(
          `INSERT INTO chemical_batches (
             inventory_item_id, batch_number, manufacturer, quantity_received, quantity_available,
             unit, purchase_date, expiry_date, purchase_cost, supplier_id, storage_location, safety_note
           ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
        ).run(
          newId,
          batchNo,
          body.manufacturer?.trim() || body.brand?.trim() || null,
          initialQty,
          initialQty,
          String(body.unit || 'mL').trim(),
          body.purchase_date || null,
          body.expiry_date || null,
          purchaseCost,
          supplierId,
          body.storage_location?.trim() || null,
          body.safety_precautions?.trim() || null
        );
        recomputeChemicalItemTotals(db, newId);
      } else if (categorySlug === 'equipment' && trackingMode === 'asset' && Array.isArray(body.initial_assets) && body.initial_assets.length > 0) {
        const insAsset = db.prepare(
          `INSERT INTO equipment_assets (
             inventory_item_id, asset_number, serial_number, brand, model_number,
             purchase_date, purchase_cost, storage_location, condition_status, availability_status
           ) VALUES (?,?,?,?,?,?,?,?,?, 'Available')`
        );
        for (const a of body.initial_assets) {
          const assetNo = String(a.asset_number || '').trim();
          if (!assetNo) continue;
          insAsset.run(
            newId,
            assetNo,
            a.serial_number?.trim() || null,
            body.brand?.trim() || null,
            body.model_number?.trim() || null,
            body.purchase_date || null,
            purchaseCost,
            body.storage_location?.trim() || null,
            String(body.condition_status || 'Good')
          );
        }
        recomputeAssetItemTotals(db, newId);
      }

      logActivity(req.user, 'CREATE', category.name, itemCode, `Added ${name}`);
      return newId;
    });

    const newId = createTx();
    const created = db.prepare(`SELECT * FROM inventory_items WHERE id = ?`).get(newId);
    res.status(201).json({ item: created, message: `${name} added successfully.` });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unable to save inventory record.';
    res.status(400).json({ error: msg.includes('UNIQUE') ? 'Duplicate item code or asset number detected.' : msg });
  }
});

// Update inventory item
router.put('/items/:id', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const itemId = parseInt(req.params.id, 10);
  const existing = db
    .prepare(`SELECT i.*, c.slug AS category_slug, c.name AS category_name FROM inventory_items i JOIN categories c ON c.id = i.category_id WHERE i.id = ?`)
    .get(itemId) as { id: number; item_code: string; category_slug: string; category_name: string; tracking_mode: string; available_quantity: number; issued_quantity: number; damaged_quantity: number; expired_quantity: number } | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Inventory record not found.' });
    return;
  }

  const body = req.body || {};
  const name = String(body.name ?? '').trim();
  if (!name) {
    res.status(400).json({ error: 'Item name is required.' });
    return;
  }

  try {
    db.transaction(() => {
      const damagedQty = body.damaged_quantity !== undefined ? Math.max(0, Number(body.damaged_quantity) || 0) : existing.damaged_quantity;
      const supplierId = body.supplier_id ? parseInt(String(body.supplier_id), 10) || null : null;

      db.prepare(
        `UPDATE inventory_items
         SET name = ?, sub_category = ?, brand = ?, model_number = ?, serial_number = ?,
             unit = ?, capacity = ?, min_stock_level = ?, purchase_date = ?, purchase_cost = ?,
             supplier_id = ?, warranty_details = ?, storage_location = ?, condition_status = ?,
             maintenance_status = ?, calibration_status = ?, last_maintenance_date = ?,
             next_maintenance_date = ?, photo_url = ?, description = ?,
             chemical_formula = ?, cas_number = ?, hazard_classification = ?,
             safety_precautions = ?, sds_reference = ?,
             damaged_quantity = CASE WHEN ? IN ('chemicals') OR ? = 'asset' THEN damaged_quantity ELSE ? END,
             total_quantity = CASE WHEN ? IN ('chemicals') OR ? = 'asset' THEN total_quantity ELSE available_quantity + issued_quantity + ? + expired_quantity END,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        name,
        body.sub_category?.trim() || null,
        body.brand?.trim() || null,
        body.model_number?.trim() || null,
        body.serial_number?.trim() || null,
        String(body.unit || 'Units').trim(),
        body.capacity?.trim() || null,
        Math.max(0, Number(body.min_stock_level ?? 0) || 0),
        body.purchase_date || null,
        Math.max(0, Number(body.purchase_cost ?? 0) || 0),
        supplierId,
        body.warranty_details?.trim() || null,
        body.storage_location?.trim() || null,
        String(body.condition_status || 'Good').trim(),
        body.maintenance_status?.trim() || 'Not Required',
        body.calibration_status?.trim() || 'Not Required',
        body.last_maintenance_date || null,
        body.next_maintenance_date || null,
        body.photo_url?.trim() || null,
        body.description?.trim() || null,
        body.chemical_formula?.trim() || null,
        body.cas_number?.trim() || null,
        body.hazard_classification?.trim() || null,
        body.safety_precautions?.trim() || null,
        body.sds_reference?.trim() || null,
        existing.category_slug,
        existing.tracking_mode,
        damagedQty,
        existing.category_slug,
        existing.tracking_mode,
        damagedQty,
        itemId
      );

      if (existing.category_slug === 'specimens') {
        db.prepare(
          `INSERT INTO specimens (
             inventory_item_id, common_name, scientific_name, kingdom, phylum, tax_class,
             tax_order, family, genus, species, specimen_type, preservation_method,
             preservative_used, collection_source, collection_date, container_number
           ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(inventory_item_id) DO UPDATE SET
             common_name=excluded.common_name, scientific_name=excluded.scientific_name,
             kingdom=excluded.kingdom, phylum=excluded.phylum, tax_class=excluded.tax_class,
             tax_order=excluded.tax_order, family=excluded.family, genus=excluded.genus,
             species=excluded.species, specimen_type=excluded.specimen_type,
             preservation_method=excluded.preservation_method, preservative_used=excluded.preservative_used,
             collection_source=excluded.collection_source, collection_date=excluded.collection_date,
             container_number=excluded.container_number, updated_at=datetime('now')`
        ).run(
          itemId,
          body.common_name?.trim() || null,
          body.scientific_name?.trim() || null,
          body.kingdom?.trim() || null,
          body.phylum?.trim() || null,
          body.tax_class?.trim() || null,
          body.tax_order?.trim() || null,
          body.family?.trim() || null,
          body.genus?.trim() || null,
          body.species?.trim() || null,
          body.specimen_type?.trim() || null,
          body.preservation_method?.trim() || null,
          body.preservative_used?.trim() || null,
          body.collection_source?.trim() || null,
          body.collection_date || null,
          body.container_number?.trim() || null
        );
      } else if (existing.category_slug === 'slides') {
        db.prepare(
          `INSERT INTO microscope_slides (
             inventory_item_id, specimen_name, scientific_name, slide_type, preparation_method,
             staining_method, tissue_or_organ, slide_box_number, shelf_number, preparation_date, prepared_by
           ) VALUES (?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(inventory_item_id) DO UPDATE SET
             specimen_name=excluded.specimen_name, scientific_name=excluded.scientific_name,
             slide_type=excluded.slide_type, preparation_method=excluded.preparation_method,
             staining_method=excluded.staining_method, tissue_or_organ=excluded.tissue_or_organ,
             slide_box_number=excluded.slide_box_number, shelf_number=excluded.shelf_number,
             preparation_date=excluded.preparation_date, prepared_by=excluded.prepared_by,
             updated_at=datetime('now')`
        ).run(
          itemId,
          body.specimen_name?.trim() || null,
          body.scientific_name?.trim() || null,
          body.slide_type?.trim() || null,
          body.preparation_method?.trim() || null,
          body.staining_method?.trim() || null,
          body.tissue_or_organ?.trim() || null,
          body.slide_box_number?.trim() || null,
          body.shelf_number?.trim() || null,
          body.preparation_date || null,
          body.prepared_by?.trim() || null
        );
      } else if (existing.category_slug === 'charts') {
        db.prepare(
          `INSERT INTO educational_materials (
             inventory_item_id, subject, material_type, topic, material_size, material_composition
           ) VALUES (?,?,?,?,?,?)
           ON CONFLICT(inventory_item_id) DO UPDATE SET
             subject=excluded.subject, material_type=excluded.material_type, topic=excluded.topic,
             material_size=excluded.material_size, material_composition=excluded.material_composition,
             updated_at=datetime('now')`
        ).run(
          itemId,
          body.subject?.trim() || null,
          body.material_type?.trim() || null,
          body.topic?.trim() || null,
          body.material_size?.trim() || null,
          body.material_composition?.trim() || null
        );
      }

      logActivity(req.user, 'UPDATE', existing.category_name, existing.item_code, `Updated ${name}`);
    })();

    const updated = db.prepare(`SELECT * FROM inventory_items WHERE id = ?`).get(itemId);
    res.json({ item: updated, message: 'Record updated successfully.' });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Update failed.' });
  }
});

// Archive (soft delete) item — admin only
router.post('/items/:id/archive', requireAdmin, (req: AuthedRequest, res) => {
  const db = getDb();
  const itemId = parseInt(req.params.id, 10);
  const item = db
    .prepare(`SELECT id, name, item_code, issued_quantity FROM inventory_items WHERE id = ?`)
    .get(itemId) as { id: number; name: string; item_code: string; issued_quantity: number } | undefined;
  if (!item) {
    res.status(404).json({ error: 'Record not found.' });
    return;
  }
  if (item.issued_quantity > 0) {
    res.status(409).json({ error: 'Cannot archive an item that currently has borrowed/pending return quantities.' });
    return;
  }
  db.prepare(`UPDATE inventory_items SET is_archived = 1, updated_at = datetime('now') WHERE id = ?`).run(itemId);
  logActivity(req.user, 'ARCHIVE', 'Inventory', item.item_code, `Archived ${item.name}`);
  res.json({ message: `${item.name} moved to archive.` });
});

// Restore archived item — admin only
router.post('/items/:id/restore', requireAdmin, (req: AuthedRequest, res) => {
  const db = getDb();
  const itemId = parseInt(req.params.id, 10);
  const item = db.prepare(`SELECT id, name, item_code FROM inventory_items WHERE id = ?`).get(itemId) as
    | { id: number; name: string; item_code: string }
    | undefined;
  if (!item) {
    res.status(404).json({ error: 'Record not found.' });
    return;
  }
  db.prepare(`UPDATE inventory_items SET is_archived = 0, updated_at = datetime('now') WHERE id = ?`).run(itemId);
  logActivity(req.user, 'RESTORE', 'Inventory', item.item_code, `Restored ${item.name}`);
  res.json({ message: `${item.name} restored to active inventory.` });
});

// Equipment individual asset management
router.post('/items/:id/assets', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const itemId = parseInt(req.params.id, 10);
  const item = db
    .prepare(`SELECT id, item_code, name, tracking_mode FROM inventory_items WHERE id = ?`)
    .get(itemId) as { id: number; item_code: string; name: string; tracking_mode: string } | undefined;
  if (!item) {
    res.status(404).json({ error: 'Equipment item not found.' });
    return;
  }

  const assetNumber = String(req.body?.asset_number || '').trim();
  if (!assetNumber) {
    res.status(400).json({ error: 'Asset number (e.g., MIC-001) is required.' });
    return;
  }

  try {
    db.transaction(() => {
      db.prepare(`UPDATE inventory_items SET tracking_mode = 'asset' WHERE id = ?`).run(itemId);
      db.prepare(
        `INSERT INTO equipment_assets (
           inventory_item_id, asset_number, serial_number, brand, model_number,
           purchase_date, purchase_cost, warranty_expiry, storage_location,
           condition_status, availability_status, maintenance_status, calibration_status,
           last_maintenance_date, next_maintenance_date, remarks
         ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      ).run(
        itemId,
        assetNumber,
        req.body.serial_number?.trim() || null,
        req.body.brand?.trim() || null,
        req.body.model_number?.trim() || null,
        req.body.purchase_date || null,
        Math.max(0, Number(req.body.purchase_cost ?? 0) || 0),
        req.body.warranty_expiry || null,
        req.body.storage_location?.trim() || null,
        String(req.body.condition_status || 'Good'),
        String(req.body.availability_status || 'Available'),
        String(req.body.maintenance_status || 'Nominal'),
        String(req.body.calibration_status || 'Not Required'),
        req.body.last_maintenance_date || null,
        req.body.next_maintenance_date || null,
        req.body.remarks?.trim() || null
      );
      recomputeAssetItemTotals(db, itemId);
      logActivity(req.user, 'ADD_ASSET', 'Equipment', assetNumber, `Added asset to ${item.name}`);
    })();
    res.status(201).json({ message: `Asset ${assetNumber} added.` });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unable to add asset.';
    res.status(400).json({ error: msg.includes('UNIQUE') ? `Asset number "${assetNumber}" already exists.` : msg });
  }
});

router.put('/assets/:assetId', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const assetId = parseInt(req.params.assetId, 10);
  const existing = db.prepare(`SELECT * FROM equipment_assets WHERE id = ?`).get(assetId) as
    | { id: number; inventory_item_id: number; asset_number: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Asset not found.' });
    return;
  }

  db.transaction(() => {
    db.prepare(
      `UPDATE equipment_assets
       SET serial_number = ?, brand = ?, model_number = ?, storage_location = ?,
           condition_status = ?, availability_status = ?, maintenance_status = ?,
           calibration_status = ?, last_maintenance_date = ?, next_maintenance_date = ?,
           remarks = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      req.body.serial_number?.trim() || null,
      req.body.brand?.trim() || null,
      req.body.model_number?.trim() || null,
      req.body.storage_location?.trim() || null,
      String(req.body.condition_status || 'Good'),
      String(req.body.availability_status || 'Available'),
      String(req.body.maintenance_status || 'Nominal'),
      String(req.body.calibration_status || 'Not Required'),
      req.body.last_maintenance_date || null,
      req.body.next_maintenance_date || null,
      req.body.remarks?.trim() || null,
      assetId
    );
    recomputeAssetItemTotals(db, existing.inventory_item_id);
    logActivity(req.user, 'UPDATE_ASSET', 'Equipment', existing.asset_number, 'Updated asset status');
  })();
  res.json({ message: 'Asset updated.' });
});

// Equipment maintenance record
router.post('/items/:id/maintenance', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const itemId = parseInt(req.params.id, 10);
  const maintenanceType = String(req.body?.maintenance_type || '').trim();
  const maintenanceDate = String(req.body?.maintenance_date || '').trim();
  if (!maintenanceType || !maintenanceDate) {
    res.status(400).json({ error: 'Maintenance type and date are required.' });
    return;
  }
  const assetId = req.body.equipment_asset_id ? parseInt(String(req.body.equipment_asset_id), 10) || null : null;
  const nextDue = req.body.next_due_date || null;

  db.transaction(() => {
    db.prepare(
      `INSERT INTO equipment_maintenance (
         inventory_item_id, equipment_asset_id, maintenance_type, maintenance_date,
         next_due_date, performed_by, cost, status, remarks, recorded_by
       ) VALUES (?,?,?,?,?,?,?,?,?,?)`
    ).run(
      itemId,
      assetId,
      maintenanceType,
      maintenanceDate,
      nextDue,
      req.body.performed_by?.trim() || null,
      Math.max(0, Number(req.body.cost ?? 0) || 0),
      String(req.body.status || 'Completed'),
      req.body.remarks?.trim() || null,
      req.user?.id ?? null
    );
    db.prepare(
      `UPDATE inventory_items SET last_maintenance_date = ?, next_maintenance_date = COALESCE(?, next_maintenance_date), maintenance_status = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(maintenanceDate, nextDue, req.body.status || 'Completed', itemId);
    if (assetId) {
      db.prepare(
        `UPDATE equipment_assets SET last_maintenance_date = ?, next_maintenance_date = COALESCE(?, next_maintenance_date), maintenance_status = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(maintenanceDate, nextDue, req.body.status || 'Completed', assetId);
    }
    logActivity(req.user, 'MAINTENANCE', 'Equipment', `ITEM-${itemId}`, `${maintenanceType} on ${maintenanceDate}`);
  })();
  res.status(201).json({ message: 'Maintenance record saved.' });
});

// Chemical batch management
router.post('/items/:id/batches', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const itemId = parseInt(req.params.id, 10);
  const item = db.prepare(`SELECT id, item_code, name, unit FROM inventory_items WHERE id = ?`).get(itemId) as
    | { id: number; item_code: string; name: string; unit: string }
    | undefined;
  if (!item) {
    res.status(404).json({ error: 'Chemical record not found.' });
    return;
  }

  const batchNo = String(req.body?.batch_number || '').trim();
  const qty = Number(req.body?.quantity ?? req.body?.quantity_received ?? 0);
  if (!batchNo || !Number.isFinite(qty) || qty < 0) {
    res.status(400).json({ error: 'Batch number and a valid non-negative quantity are required.' });
    return;
  }

  try {
    db.transaction(() => {
      db.prepare(
        `INSERT INTO chemical_batches (
           inventory_item_id, batch_number, manufacturer, quantity_received, quantity_available,
           unit, purchase_date, expiry_date, purchase_cost, supplier_id, storage_location, safety_note
         ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
      ).run(
        itemId,
        batchNo,
        req.body.manufacturer?.trim() || null,
        qty,
        qty,
        String(req.body.unit || item.unit || 'mL').trim(),
        req.body.purchase_date || null,
        req.body.expiry_date || null,
        Math.max(0, Number(req.body.purchase_cost ?? 0) || 0),
        req.body.supplier_id ? parseInt(String(req.body.supplier_id), 10) || null : null,
        req.body.storage_location?.trim() || null,
        req.body.safety_note?.trim() || null
      );
      recomputeChemicalItemTotals(db, itemId);
      logActivity(req.user, 'ADD_BATCH', 'Chemicals', `${item.item_code}/${batchNo}`, `Added batch ${batchNo} (${qty})`);
    })();
    res.status(201).json({ message: `Batch ${batchNo} added.` });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unable to add batch.';
    res.status(400).json({ error: msg.includes('UNIQUE') ? `Batch "${batchNo}" already exists for this chemical.` : msg });
  }
});

router.put('/batches/:batchId', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const batchId = parseInt(req.params.batchId, 10);
  const batch = db.prepare(`SELECT * FROM chemical_batches WHERE id = ?`).get(batchId) as
    | { id: number; inventory_item_id: number; batch_number: string }
    | undefined;
  if (!batch) {
    res.status(404).json({ error: 'Chemical batch not found.' });
    return;
  }

  const avail = Math.max(0, Number(req.body.quantity_available ?? 0) || 0);
  const expired = Math.max(0, Number(req.body.quantity_expired ?? 0) || 0);
  const damaged = Math.max(0, Number(req.body.quantity_damaged ?? 0) || 0);

  db.transaction(() => {
    db.prepare(
      `UPDATE chemical_batches
       SET manufacturer = ?, quantity_available = ?, quantity_expired = ?, quantity_damaged = ?,
           expiry_date = ?, storage_location = ?, safety_note = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      req.body.manufacturer?.trim() || null,
      avail,
      expired,
      damaged,
      req.body.expiry_date || null,
      req.body.storage_location?.trim() || null,
      req.body.safety_note?.trim() || null,
      batchId
    );
    recomputeChemicalItemTotals(db, batch.inventory_item_id);
    logActivity(req.user, 'UPDATE_BATCH', 'Chemicals', batch.batch_number, 'Updated batch details/quantities');
  })();
  res.json({ message: 'Chemical batch updated.' });
});

export { recomputeChemicalItemTotals, recomputeAssetItemTotals };
export default router;
