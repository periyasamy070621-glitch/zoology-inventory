import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

export const DATA_DIR = path.resolve(process.env.ZOOLOGY_DATA_DIR || path.resolve(process.cwd(), 'data'));
export const DB_PATH = path.resolve(DATA_DIR, 'zoology_inventory.db');
export const BACKUPS_DIR = path.resolve(DATA_DIR, 'backups');
export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');

function ensureDirs() {
  for (const dir of [DATA_DIR, BACKUPS_DIR, UPLOADS_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

let dbInstance: Database.Database | null = null;

export function getDb(): Database.Database {
  if (!dbInstance) {
    ensureDirs();
    dbInstance = new Database(DB_PATH);
    dbInstance.pragma('foreign_keys = ON');
    dbInstance.pragma('journal_mode = WAL');
    dbInstance.pragma('busy_timeout = 5000');
    initSchema(dbInstance);
  }
  return dbInstance;
}

export function closeAndReopenDb(): Database.Database {
  if (dbInstance) {
    try {
      dbInstance.pragma('wal_checkpoint(TRUNCATE)');
      dbInstance.close();
    } catch {
      // ignore close error
    }
    dbInstance = null;
  }
  return getDb();
}

export function initSchema(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS staff_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      email TEXT,
      phone TEXT,
      staff_code TEXT,
      department TEXT NOT NULL DEFAULT 'Department of Zoology',
      password_hash TEXT NOT NULL,
      role_id INTEGER NOT NULL REFERENCES roles(id),
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      last_login_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES staff_users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_seen_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL UNIQUE,
      short_name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      supplier_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      contact_person TEXT,
      phone TEXT,
      email TEXT,
      address TEXT,
      gst_number TEXT,
      supplier_category TEXT,
      remarks TEXT,
      is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS inventory_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_code TEXT NOT NULL UNIQUE,
      category_id INTEGER NOT NULL REFERENCES categories(id),
      name TEXT NOT NULL,
      sub_category TEXT,
      brand TEXT,
      model_number TEXT,
      serial_number TEXT,
      tracking_mode TEXT NOT NULL DEFAULT 'quantity' CHECK (tracking_mode IN ('quantity', 'asset')),
      unit TEXT NOT NULL DEFAULT 'Units',
      capacity TEXT,
      total_quantity REAL NOT NULL DEFAULT 0 CHECK (total_quantity >= 0),
      available_quantity REAL NOT NULL DEFAULT 0 CHECK (available_quantity >= 0),
      issued_quantity REAL NOT NULL DEFAULT 0 CHECK (issued_quantity >= 0),
      damaged_quantity REAL NOT NULL DEFAULT 0 CHECK (damaged_quantity >= 0),
      expired_quantity REAL NOT NULL DEFAULT 0 CHECK (expired_quantity >= 0),
      consumed_quantity REAL NOT NULL DEFAULT 0 CHECK (consumed_quantity >= 0),
      min_stock_level REAL NOT NULL DEFAULT 0 CHECK (min_stock_level >= 0),
      purchase_date TEXT,
      purchase_cost REAL NOT NULL DEFAULT 0 CHECK (purchase_cost >= 0),
      supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
      warranty_details TEXT,
      storage_location TEXT,
      condition_status TEXT NOT NULL DEFAULT 'Good',
      maintenance_status TEXT DEFAULT 'Not Required',
      calibration_status TEXT DEFAULT 'Not Required',
      last_maintenance_date TEXT,
      next_maintenance_date TEXT,
      photo_url TEXT,
      description TEXT,
      -- Chemical metadata stored at item level; batch expiry/qty lives in chemical_batches
      chemical_formula TEXT,
      cas_number TEXT,
      hazard_classification TEXT,
      safety_precautions TEXT,
      sds_reference TEXT,
      is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
      created_by INTEGER REFERENCES staff_users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS equipment_assets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      inventory_item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
      asset_number TEXT NOT NULL UNIQUE,
      serial_number TEXT,
      brand TEXT,
      model_number TEXT,
      purchase_date TEXT,
      purchase_cost REAL NOT NULL DEFAULT 0 CHECK (purchase_cost >= 0),
      warranty_expiry TEXT,
      storage_location TEXT,
      condition_status TEXT NOT NULL DEFAULT 'Good',
      availability_status TEXT NOT NULL DEFAULT 'Available' CHECK (availability_status IN ('Available', 'Issued', 'Damaged', 'Under Maintenance', 'Retired')),
      maintenance_status TEXT NOT NULL DEFAULT 'Nominal',
      calibration_status TEXT NOT NULL DEFAULT 'Not Required',
      last_maintenance_date TEXT,
      next_maintenance_date TEXT,
      remarks TEXT,
      is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS equipment_maintenance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      inventory_item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
      equipment_asset_id INTEGER REFERENCES equipment_assets(id) ON DELETE SET NULL,
      maintenance_type TEXT NOT NULL,
      maintenance_date TEXT NOT NULL,
      next_due_date TEXT,
      performed_by TEXT,
      cost REAL NOT NULL DEFAULT 0 CHECK (cost >= 0),
      status TEXT NOT NULL DEFAULT 'Completed',
      remarks TEXT,
      recorded_by INTEGER REFERENCES staff_users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS chemical_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      inventory_item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
      batch_number TEXT NOT NULL,
      manufacturer TEXT,
      quantity_received REAL NOT NULL DEFAULT 0 CHECK (quantity_received >= 0),
      quantity_available REAL NOT NULL DEFAULT 0 CHECK (quantity_available >= 0),
      quantity_consumed REAL NOT NULL DEFAULT 0 CHECK (quantity_consumed >= 0),
      quantity_expired REAL NOT NULL DEFAULT 0 CHECK (quantity_expired >= 0),
      quantity_damaged REAL NOT NULL DEFAULT 0 CHECK (quantity_damaged >= 0),
      unit TEXT NOT NULL DEFAULT 'mL',
      purchase_date TEXT,
      expiry_date TEXT,
      purchase_cost REAL NOT NULL DEFAULT 0 CHECK (purchase_cost >= 0),
      supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
      storage_location TEXT,
      safety_note TEXT,
      is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (inventory_item_id, batch_number)
    );

    CREATE TABLE IF NOT EXISTS specimens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      inventory_item_id INTEGER NOT NULL UNIQUE REFERENCES inventory_items(id) ON DELETE CASCADE,
      common_name TEXT,
      scientific_name TEXT,
      kingdom TEXT,
      phylum TEXT,
      tax_class TEXT,
      tax_order TEXT,
      family TEXT,
      genus TEXT,
      species TEXT,
      specimen_type TEXT,
      preservation_method TEXT,
      preservative_used TEXT,
      collection_source TEXT,
      collection_date TEXT,
      container_number TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS microscope_slides (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      inventory_item_id INTEGER NOT NULL UNIQUE REFERENCES inventory_items(id) ON DELETE CASCADE,
      specimen_name TEXT,
      scientific_name TEXT,
      slide_type TEXT,
      preparation_method TEXT,
      staining_method TEXT,
      tissue_or_organ TEXT,
      slide_box_number TEXT,
      shelf_number TEXT,
      preparation_date TEXT,
      prepared_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS educational_materials (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      inventory_item_id INTEGER NOT NULL UNIQUE REFERENCES inventory_items(id) ON DELETE CASCADE,
      subject TEXT,
      material_type TEXT,
      topic TEXT,
      material_size TEXT,
      material_composition TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS purchases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_number TEXT NOT NULL UNIQUE,
      supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
      invoice_number TEXT,
      purchase_date TEXT,
      received_date TEXT NOT NULL,
      total_cost REAL NOT NULL DEFAULT 0 CHECK (total_cost >= 0),
      received_by INTEGER REFERENCES staff_users(id) ON DELETE SET NULL,
      remarks TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS purchase_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
      inventory_item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
      chemical_batch_id INTEGER REFERENCES chemical_batches(id) ON DELETE SET NULL,
      quantity_received REAL NOT NULL CHECK (quantity_received > 0),
      unit TEXT NOT NULL,
      unit_cost REAL NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
      line_total REAL NOT NULL DEFAULT 0 CHECK (line_total >= 0)
    );

    CREATE TABLE IF NOT EXISTS stock_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_code TEXT NOT NULL UNIQUE,
      transaction_type TEXT NOT NULL CHECK (transaction_type IN ('IN', 'OUT')),
      inventory_item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
      chemical_batch_id INTEGER REFERENCES chemical_batches(id) ON DELETE SET NULL,
      supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
      purchase_id INTEGER REFERENCES purchases(id) ON DELETE SET NULL,
      quantity REAL NOT NULL CHECK (quantity > 0),
      unit TEXT NOT NULL,
      reason TEXT,
      invoice_number TEXT,
      unit_cost REAL NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
      total_cost REAL NOT NULL DEFAULT 0 CHECK (total_cost >= 0),
      purchase_date TEXT,
      transaction_date TEXT NOT NULL,
      processed_by INTEGER REFERENCES staff_users(id) ON DELETE SET NULL,
      remarks TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS issues (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      issue_code TEXT NOT NULL UNIQUE,
      person_type TEXT NOT NULL CHECK (person_type IN ('Student', 'Staff')),
      person_name TEXT NOT NULL,
      register_number TEXT,
      class_and_year TEXT,
      department TEXT NOT NULL DEFAULT 'Department of Zoology',
      staff_id_code TEXT,
      issue_date TEXT NOT NULL,
      expected_return_date TEXT NOT NULL,
      purpose TEXT,
      remarks TEXT,
      status TEXT NOT NULL DEFAULT 'Issued' CHECK (status IN ('Issued', 'Partially Returned', 'Returned')),
      issued_by INTEGER REFERENCES staff_users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS issue_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      issue_id INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
      inventory_item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
      equipment_asset_id INTEGER REFERENCES equipment_assets(id) ON DELETE SET NULL,
      chemical_batch_id INTEGER REFERENCES chemical_batches(id) ON DELETE SET NULL,
      quantity_issued REAL NOT NULL CHECK (quantity_issued > 0),
      quantity_returned REAL NOT NULL DEFAULT 0 CHECK (quantity_returned >= 0),
      quantity_damaged REAL NOT NULL DEFAULT 0 CHECK (quantity_damaged >= 0),
      quantity_pending REAL NOT NULL CHECK (quantity_pending >= 0),
      unit TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS returns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      return_code TEXT NOT NULL UNIQUE,
      issue_id INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
      issue_item_id INTEGER NOT NULL REFERENCES issue_items(id) ON DELETE CASCADE,
      return_date TEXT NOT NULL,
      quantity_returned REAL NOT NULL CHECK (quantity_returned >= 0),
      damaged_quantity REAL NOT NULL DEFAULT 0 CHECK (damaged_quantity >= 0),
      pending_after REAL NOT NULL CHECK (pending_after >= 0),
      condition_on_return TEXT NOT NULL DEFAULT 'Good',
      received_by INTEGER REFERENCES staff_users(id) ON DELETE SET NULL,
      remarks TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES staff_users(id) ON DELETE SET NULL,
      username TEXT,
      action TEXT NOT NULL,
      module TEXT NOT NULL,
      entity_ref TEXT,
      details TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS application_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Indexes for fast searching & reporting on low-end laptops
    CREATE INDEX IF NOT EXISTS idx_items_category ON inventory_items(category_id, is_archived);
    CREATE INDEX IF NOT EXISTS idx_items_name ON inventory_items(name);
    CREATE INDEX IF NOT EXISTS idx_items_code ON inventory_items(item_code);
    CREATE INDEX IF NOT EXISTS idx_assets_item ON equipment_assets(inventory_item_id, availability_status);
    CREATE INDEX IF NOT EXISTS idx_batches_item_expiry ON chemical_batches(inventory_item_id, expiry_date);
    CREATE INDEX IF NOT EXISTS idx_tx_date_type ON stock_transactions(transaction_date, transaction_type);
    CREATE INDEX IF NOT EXISTS idx_tx_item ON stock_transactions(inventory_item_id);
    CREATE INDEX IF NOT EXISTS idx_issues_status ON issues(status, expected_return_date);
    CREATE INDEX IF NOT EXISTS idx_issue_items_issue ON issue_items(issue_id);
    CREATE INDEX IF NOT EXISTS idx_logs_created ON activity_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  `);

  // Seed static reference roles (no users/passwords!)
  const insertRole = db.prepare(`INSERT OR IGNORE INTO roles (name, description) VALUES (?, ?)`);
  insertRole.run('Administrator', 'Full system access including staff management, backups, reports, settings, and archiving.');
  insertRole.run('Staff', 'Daily laboratory operations including viewing/updating inventory, stock movements, borrowing, and reports.');

  // Seed the 8 mandatory inventory categories
  const insertCategory = db.prepare(
    `INSERT OR IGNORE INTO categories (slug, name, short_name, description, sort_order) VALUES (?, ?, ?, ?, ?)`
  );
  const categories = [
    ['equipment', 'Equipment', 'Equipment', 'Microscopes, centrifuges, incubators, balances, dissection kits, and apparatus.', 1],
    ['chemicals', 'Chemicals', 'Chemicals', 'Reagents, stains, preservatives, acids, and batch-tracked laboratory solutions.', 2],
    ['glassware', 'Glassware', 'Glassware', 'Beakers, test tubes, measuring cylinders, Petri dishes, flasks, and pipettes.', 3],
    ['specimens', 'Zoological Specimens', 'Specimens', 'Preserved, museum, and anatomical zoological collections with taxonomy.', 4],
    ['slides', 'Prepared Microscope Slides', 'Slides', 'Stained histology, embryology, and whole-mount microscope slides.', 5],
    ['charts', 'Educational Charts & Models', 'Charts & Models', 'Physical anatomy wall charts, classification charts, and zoological models.', 6],
    ['consumables', 'Laboratory Consumables', 'Consumables', 'Gloves, masks, filter paper, cotton, tissues, and disposable supplies.', 7],
    ['others', 'Other Materials', 'Other Materials', 'Custom laboratory items that do not fall into the seven primary categories.', 8],
  ];
  for (const c of categories) {
    insertCategory.run(...c);
  }

  // Seed default institutional settings
  const insertSetting = db.prepare(`INSERT OR IGNORE INTO application_settings (key, value) VALUES (?, ?)`);
  const defaults: Record<string, string> = {
    institution_name: 'Government Arts College, Salem – 7',
    department_name: 'Department of Zoology',
    system_title: 'Zoology Laboratory Inventory Management System',
    developed_by: 'Periyasamy M.',
    developer_department: 'Computer Science Department',
    near_expiry_days: '60',
    session_timeout_minutes: '60',
    low_stock_alert_enabled: '1',
    academic_year: '2026-2027',
    flask_port: '5000',
  };
  for (const [k, v] of Object.entries(defaults)) {
    insertSetting.run(k, v);
  }
}

export function generateCode(db: Database.Database, prefix: string, table: string, column: string): string {
  const allowed: Record<string, string[]> = {
    inventory_items: ['item_code'],
    suppliers: ['supplier_code'],
    purchases: ['receipt_number'],
    stock_transactions: ['transaction_code'],
    issues: ['issue_code'],
    returns: ['return_code'],
  };
  if (!allowed[table]?.includes(column)) {
    throw new Error('Invalid code table');
  }
  const row = db
    .prepare(`SELECT COUNT(*) as cnt FROM ${table}`)
    .get() as { cnt: number };
  let seq = (row?.cnt ?? 0) + 1;
  while (true) {
    const candidate = `${prefix}-${String(seq).padStart(4, '0')}`;
    const exists = db
      .prepare(`SELECT 1 FROM ${table} WHERE ${column} = ?`)
      .get(candidate);
    if (!exists) return candidate;
    seq += 1;
  }
}

export function getSetting(db: Database.Database, key: string, fallback = ''): string {
  const row = db
    .prepare(`SELECT value FROM application_settings WHERE key = ?`)
    .get(key) as { value: string } | undefined;
  return row ? row.value : fallback;
}

export function isDatabaseBootstrapped(db: Database.Database): boolean {
  const row = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM staff_users u
       JOIN roles r ON r.id = u.role_id
       WHERE r.name = 'Administrator' AND u.is_active = 1`
    )
    .get() as { cnt: number };
  return (row?.cnt ?? 0) > 0;
}
