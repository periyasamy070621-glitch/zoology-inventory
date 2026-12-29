import JSZip from 'jszip';

const REQUIREMENTS_TXT = `Flask==3.0.3
Werkzeug==3.0.4
openpyxl==3.1.5
`;

const ENV_EXAMPLE = `FLASK_SECRET_KEY=change-this-to-a-long-random-secret-value
FLASK_HOST=127.0.0.1
FLASK_PORT=5000
SESSION_TIMEOUT_MINUTES=60
`;

const CONFIG_PY = `import os
from datetime import timedelta
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATABASE_DIR = BASE_DIR / "database"
DATABASE_PATH = DATABASE_DIR / "zoology_inventory.db"
SCHEMA_PATH = DATABASE_DIR / "schema.sql"
BACKUPS_DIR = BASE_DIR / "backups"
UPLOADS_DIR = BASE_DIR / "uploads"

class Config:
    SECRET_KEY = os.environ.get("FLASK_SECRET_KEY") or os.urandom(32).hex()
    HOST = os.environ.get("FLASK_HOST", "127.0.0.1")
    PORT = int(os.environ.get("FLASK_PORT", "5000"))
    PERMANENT_SESSION_LIFETIME = timedelta(
        minutes=int(os.environ.get("SESSION_TIMEOUT_MINUTES", "60"))
    )
    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_SAMESITE = "Lax"
    MAX_CONTENT_LENGTH = 10 * 1024 * 1024  # 10 MB upload cap
    ALLOWED_EXTENSIONS = {"jpg", "jpeg", "png", "webp", "csv", "xlsx", "db"}
`;

const SCHEMA_SQL = `-- Zoology Laboratory Inventory Management System
-- Government Arts College, Salem - 7
-- Developed by Periyasamy M. (Computer Science Department)

PRAGMA foreign_keys = ON;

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

CREATE INDEX IF NOT EXISTS idx_items_category ON inventory_items(category_id, is_archived);
CREATE INDEX IF NOT EXISTS idx_items_name ON inventory_items(name);
CREATE INDEX IF NOT EXISTS idx_batches_expiry ON chemical_batches(inventory_item_id, expiry_date);
CREATE INDEX IF NOT EXISTS idx_tx_date_type ON stock_transactions(transaction_date, transaction_type);
CREATE INDEX IF NOT EXISTS idx_issues_status ON issues(status, expected_return_date);
CREATE INDEX IF NOT EXISTS idx_logs_created ON activity_logs(created_at DESC);
`;

const DB_PY = `import sqlite3
from pathlib import Path
from config import DATABASE_PATH, SCHEMA_PATH, DATABASE_DIR, BACKUPS_DIR, UPLOADS_DIR

CATEGORIES_SEED = [
    ("equipment", "Equipment", "Equipment", "Microscopes, centrifuges, incubators, balances, dissection kits.", 1),
    ("chemicals", "Chemicals", "Chemicals", "Reagents, preservatives, stains, and batch-tracked solutions.", 2),
    ("glassware", "Glassware", "Glassware", "Beakers, test tubes, measuring cylinders, Petri dishes, flasks.", 3),
    ("specimens", "Zoological Specimens", "Specimens", "Preserved, museum, and anatomical specimens with taxonomy.", 4),
    ("slides", "Prepared Microscope Slides", "Slides", "Prepared and stained histology and whole-mount slides.", 5),
    ("charts", "Educational Charts & Models", "Charts & Models", "Physical anatomy charts and zoological teaching models.", 6),
    ("consumables", "Laboratory Consumables", "Consumables", "Gloves, masks, filter paper, cotton, tissues, disposables.", 7),
    ("others", "Other Materials", "Other Materials", "Custom materials outside the seven primary categories.", 8),
]

DEFAULT_SETTINGS = {
    "institution_name": "Government Arts College, Salem - 7",
    "department_name": "Department of Zoology",
    "system_title": "Zoology Laboratory Inventory Management System",
    "near_expiry_days": "60",
    "session_timeout_minutes": "60",
}

def ensure_directories():
    for folder in (DATABASE_DIR, BACKUPS_DIR, UPLOADS_DIR, UPLOADS_DIR / "inventory", UPLOADS_DIR / "documents"):
        folder.mkdir(parents=True, exist_ok=True)

def get_connection(db_path: Path | None = None) -> sqlite3.Connection:
    ensure_directories()
    conn = sqlite3.connect(str(db_path or DATABASE_PATH), timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    return conn

def init_db(db_path: Path | None = None):
    conn = get_connection(db_path)
    try:
        schema_sql = SCHEMA_PATH.read_text(encoding="utf-8")
        conn.executescript(schema_sql)
        conn.execute(
            "INSERT OR IGNORE INTO roles (name, description) VALUES (?, ?)",
            ("Administrator", "Full access including staff, backups, settings, and archiving."),
        )
        conn.execute(
            "INSERT OR IGNORE INTO roles (name, description) VALUES (?, ?)",
            ("Staff", "Inventory management, stock transactions, issue/return, and permitted reports."),
        )
        conn.executemany(
            "INSERT OR IGNORE INTO categories (slug, name, short_name, description, sort_order) VALUES (?, ?, ?, ?, ?)",
            CATEGORIES_SEED,
        )
        for key, value in DEFAULT_SETTINGS.items():
            conn.execute(
                "INSERT OR IGNORE INTO application_settings (key, value) VALUES (?, ?)",
                (key, value),
            )
        conn.commit()
    finally:
        conn.close()

def generate_code(conn, prefix: str, table: str, column: str) -> str:
    allowed = {
        "inventory_items": "item_code",
        "suppliers": "supplier_code",
        "purchases": "receipt_number",
        "stock_transactions": "transaction_code",
        "issues": "issue_code",
        "returns": "return_code",
    }
    if allowed.get(table) != column:
        raise ValueError("Unsupported table/column")
    seq = conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] + 1
    while True:
        code = f"{prefix}-{seq:04d}"
        if not conn.execute(f"SELECT 1 FROM {table} WHERE {column} = ?", (code,)).fetchone():
            return code
        seq += 1

def log_activity(conn, user_id, username, action, module, entity_ref=None, details=None):
    conn.execute(
        "INSERT INTO activity_logs (user_id, username, action, module, entity_ref, details) VALUES (?, ?, ?, ?, ?, ?)",
        (user_id, username, action, module, entity_ref, details),
    )

def recompute_chemical_totals(conn, item_id: int):
    row = conn.execute(
        """SELECT COALESCE(SUM(quantity_available),0) AS avail,
                  COALESCE(SUM(quantity_consumed),0) AS consumed,
                  COALESCE(SUM(quantity_expired),0) AS expired,
                  COALESCE(SUM(quantity_damaged),0) AS damaged
           FROM chemical_batches WHERE inventory_item_id = ? AND is_archived = 0""",
        (item_id,),
    ).fetchone()
    issued = conn.execute("SELECT issued_quantity FROM inventory_items WHERE id = ?", (item_id,)).fetchone()[0]
    total = row["avail"] + issued + row["expired"] + row["damaged"]
    conn.execute(
        """UPDATE inventory_items SET available_quantity=?, total_quantity=?, consumed_quantity=?,
           expired_quantity=?, damaged_quantity=?, updated_at=datetime('now') WHERE id=?""",
        (row["avail"], total, row["consumed"], row["expired"], row["damaged"], item_id),
    )

def recompute_asset_totals(conn, item_id: int):
    row = conn.execute(
        """SELECT SUM(CASE WHEN availability_status='Available' THEN 1 ELSE 0 END) AS avail,
                  SUM(CASE WHEN availability_status='Issued' THEN 1 ELSE 0 END) AS issued,
                  SUM(CASE WHEN availability_status IN ('Damaged','Under Maintenance') THEN 1 ELSE 0 END) AS damaged,
                  SUM(CASE WHEN availability_status!='Retired' THEN 1 ELSE 0 END) AS total
           FROM equipment_assets WHERE inventory_item_id = ? AND is_archived = 0""",
        (item_id,),
    ).fetchone()
    conn.execute(
        """UPDATE inventory_items SET available_quantity=?, issued_quantity=?, damaged_quantity=?,
           total_quantity=?, updated_at=datetime('now') WHERE id=?""",
        (row["avail"] or 0, row["issued"] or 0, row["damaged"] or 0, row["total"] or 0, item_id),
    )
`;

const MODELS_STAFF_PY = `from werkzeug.security import generate_password_hash, check_password_hash
from database.db import get_connection, log_activity

def has_admin() -> bool:
    conn = get_connection()
    try:
        cnt = conn.execute(
            """SELECT COUNT(*) FROM staff_users u JOIN roles r ON r.id = u.role_id
               WHERE r.name = 'Administrator' AND u.is_active = 1"""
        ).fetchone()[0]
        return cnt > 0
    finally:
        conn.close()

def create_user(full_name, username, password, role_name="Staff", email=None, phone=None, staff_code=None):
    conn = get_connection()
    try:
        role = conn.execute("SELECT id FROM roles WHERE name = ?", (role_name,)).fetchone()
        if not role:
            raise ValueError("Invalid role")
        pw_hash = generate_password_hash(password)
        conn.execute(
            """INSERT INTO staff_users (full_name, username, email, phone, staff_code, password_hash, role_id)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (full_name, username, email, phone, staff_code, pw_hash, role["id"]),
        )
        log_activity(conn, None, username, "CREATE_USER", "Authentication", username, f"Created {role_name}")
        conn.commit()
    finally:
        conn.close()

def authenticate(username: str, password: str):
    conn = get_connection()
    try:
        user = conn.execute(
            """SELECT u.*, r.name AS role_name FROM staff_users u
               JOIN roles r ON r.id = u.role_id WHERE u.username = ? AND u.is_active = 1""",
            (username,),
        ).fetchone()
        if user and check_password_hash(user["password_hash"], password):
            conn.execute("UPDATE staff_users SET last_login_at = datetime('now') WHERE id = ?", (user["id"],))
            conn.commit()
            return dict(user)
        return None
    finally:
        conn.close()

def list_staff():
    conn = get_connection()
    try:
        rows = conn.execute(
            """SELECT u.id, u.full_name, u.username, u.email, u.phone, u.staff_code, u.is_active,
                      u.last_login_at, r.name AS role_name
               FROM staff_users u JOIN roles r ON r.id = u.role_id ORDER BY u.id ASC"""
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()
`;

const MODELS_INVENTORY_PY = `from database.db import get_connection, generate_code, log_activity, recompute_chemical_totals

PREFIX_MAP = {
    "equipment": "EQP", "chemicals": "CHM", "glassware": "GLS", "specimens": "SPC",
    "slides": "SLD", "charts": "CHT", "consumables": "CON", "others": "OTH",
}

def list_items(category_slug: str, search: str = "", include_archived: bool = False):
    conn = get_connection()
    try:
        params = [1 if include_archived else 0, category_slug]
        sql = """
            SELECT i.*, c.slug AS category_slug, c.name AS category_name, s.name AS supplier_name,
                   sp.scientific_name AS sp_scientific_name, sp.phylum, sp.container_number,
                   ms.slide_box_number, ms.shelf_number, ms.staining_method,
                   em.subject, em.material_type, em.topic,
                   (SELECT MIN(cb.expiry_date) FROM chemical_batches cb
                    WHERE cb.inventory_item_id = i.id AND cb.is_archived = 0 AND cb.quantity_available > 0) AS next_expiry
            FROM inventory_items i
            JOIN categories c ON c.id = i.category_id
            LEFT JOIN suppliers s ON s.id = i.supplier_id
            LEFT JOIN specimens sp ON sp.inventory_item_id = i.id
            LEFT JOIN microscope_slides ms ON ms.inventory_item_id = i.id
            LEFT JOIN educational_materials em ON em.inventory_item_id = i.id
            WHERE i.is_archived = ? AND c.slug = ?
        """
        if search:
            like = f"%{search}%"
            sql += " AND (i.name LIKE ? OR i.item_code LIKE ? OR COALESCE(i.storage_location,'') LIKE ?)"
            params.extend([like, like, like])
        sql += " ORDER BY i.updated_at DESC, i.id DESC"
        return [dict(r) for r in conn.execute(sql, params).fetchall()]
    finally:
        conn.close()

def create_item(category_slug: str, data: dict, user: dict):
    conn = get_connection()
    try:
        cat = conn.execute("SELECT id, name FROM categories WHERE slug = ?", (category_slug,)).fetchone()
        if not cat:
            raise ValueError("Unknown category")
        code = (data.get("item_code") or "").strip() or generate_code(
            conn, PREFIX_MAP.get(category_slug, "ITM"), "inventory_items", "item_code"
        )
        qty = max(0.0, float(data.get("quantity") or 0))
        min_stock = max(0.0, float(data.get("min_stock_level") or 0))
        cost = max(0.0, float(data.get("purchase_cost") or 0))
        cur = conn.execute(
            """INSERT INTO inventory_items (item_code, category_id, name, sub_category, brand, unit,
               total_quantity, available_quantity, min_stock_level, purchase_cost, storage_location,
               condition_status, chemical_formula, cas_number, hazard_classification, description, created_by)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (
                code, cat["id"], data["name"].strip(), data.get("sub_category"),
                data.get("brand"), data.get("unit") or ("mL" if category_slug == "chemicals" else "Units"),
                0 if category_slug == "chemicals" else qty,
                0 if category_slug == "chemicals" else qty,
                min_stock, cost, data.get("storage_location"),
                data.get("condition_status") or "Good",
                data.get("chemical_formula"), data.get("cas_number"),
                data.get("hazard_classification"), data.get("description"), user["id"],
            ),
        )
        item_id = cur.lastrowid
        if category_slug == "chemicals" and qty > 0:
            batch_no = (data.get("batch_number") or "BATCH-001").strip()
            conn.execute(
                """INSERT INTO chemical_batches (inventory_item_id, batch_number, quantity_received,
                   quantity_available, unit, expiry_date, storage_location) VALUES (?,?,?,?,?,?,?)""",
                (item_id, batch_no, qty, qty, data.get("unit") or "mL", data.get("expiry_date") or None, data.get("storage_location")),
            )
            recompute_chemical_totals(conn, item_id)
        elif category_slug == "specimens":
            conn.execute(
                """INSERT INTO specimens (inventory_item_id, common_name, scientific_name, phylum, tax_class,
                   family, preservation_method, preservative_used, container_number) VALUES (?,?,?,?,?,?,?,?,?)""",
                (item_id, data.get("common_name"), data.get("scientific_name"), data.get("phylum"),
                 data.get("tax_class"), data.get("family"), data.get("preservation_method"),
                 data.get("preservative_used"), data.get("container_number")),
            )
        elif category_slug == "slides":
            conn.execute(
                """INSERT INTO microscope_slides (inventory_item_id, specimen_name, scientific_name, slide_type,
                   staining_method, slide_box_number, shelf_number) VALUES (?,?,?,?,?,?,?)""",
                (item_id, data.get("specimen_name"), data.get("scientific_name"), data.get("slide_type"),
                 data.get("staining_method"), data.get("slide_box_number"), data.get("shelf_number")),
            )
        elif category_slug == "charts":
            conn.execute(
                """INSERT INTO educational_materials (inventory_item_id, subject, material_type, topic,
                   material_size, material_composition) VALUES (?,?,?,?,?,?)""",
                (item_id, data.get("subject"), data.get("material_type"), data.get("topic"),
                 data.get("material_size"), data.get("material_composition")),
            )
        log_activity(conn, user["id"], user["username"], "CREATE", cat["name"], code, f"Added {data['name']}")
        conn.commit()
        return code
    finally:
        conn.close()
`;

const MODELS_SUPPLIER_PY = `from database.db import get_connection, generate_code, log_activity

def list_suppliers(search: str = ""):
    conn = get_connection()
    try:
        if search:
            like = f"%{search}%"
            rows = conn.execute(
                "SELECT * FROM suppliers WHERE is_archived=0 AND (name LIKE ? OR supplier_code LIKE ?) ORDER BY name ASC",
                (like, like),
            ).fetchall()
        else:
            rows = conn.execute("SELECT * FROM suppliers WHERE is_archived=0 ORDER BY name ASC").fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()

def create_supplier(data: dict, user: dict):
    conn = get_connection()
    try:
        code = generate_code(conn, "SUP", "suppliers", "supplier_code")
        conn.execute(
            """INSERT INTO suppliers (supplier_code, name, contact_person, phone, email, address, gst_number, supplier_category, remarks)
               VALUES (?,?,?,?,?,?,?,?,?)""",
            (code, data["name"].strip(), data.get("contact_person"), data.get("phone"),
             data.get("email"), data.get("address"), data.get("gst_number"),
             data.get("supplier_category"), data.get("remarks")),
        )
        log_activity(conn, user["id"], user["username"], "CREATE", "Suppliers", code, data["name"])
        conn.commit()
        return code
    finally:
        conn.close()
`;

const MODELS_TRANSACTION_PY = `from datetime import date
from database.db import get_connection, generate_code, log_activity, recompute_chemical_totals

def record_stock_in(item_id: int, qty: float, supplier_id, invoice_no: str, cost: float, batch_number: str, expiry_date: str, user: dict, remarks: str = ""):
    if qty <= 0:
        raise ValueError("Quantity received must be greater than zero.")
    conn = get_connection()
    try:
        item = conn.execute(
            "SELECT i.*, c.slug AS category_slug FROM inventory_items i JOIN categories c ON c.id=i.category_id WHERE i.id=?",
            (item_id,),
        ).fetchone()
        if not item:
            raise ValueError("Item not found.")
        batch_id = None
        if item["category_slug"] == "chemicals":
            if not batch_number:
                raise ValueError("Batch number is required for chemicals.")
            cur = conn.execute(
                """INSERT INTO chemical_batches (inventory_item_id, batch_number, quantity_received, quantity_available,
                   unit, expiry_date, purchase_cost, supplier_id) VALUES (?,?,?,?,?,?,?,?)""",
                (item_id, batch_number.strip(), qty, qty, item["unit"], expiry_date or None, cost, supplier_id or None),
            )
            batch_id = cur.lastrowid
            recompute_chemical_totals(conn, item_id)
        else:
            conn.execute(
                "UPDATE inventory_items SET available_quantity=available_quantity+?, total_quantity=total_quantity+?, updated_at=datetime('now') WHERE id=?",
                (qty, qty, item_id),
            )
        rcp = generate_code(conn, "RCP", "purchases", "receipt_number")
        tx = generate_code(conn, "SIN", "stock_transactions", "transaction_code")
        today = date.today().isoformat()
        p_cur = conn.execute(
            "INSERT INTO purchases (receipt_number, supplier_id, invoice_number, received_date, total_cost, received_by, remarks) VALUES (?,?,?,?,?,?,?)",
            (rcp, supplier_id or None, invoice_no, today, cost, user["id"], remarks),
        )
        conn.execute(
            "INSERT INTO purchase_items (purchase_id, inventory_item_id, chemical_batch_id, quantity_received, unit, unit_cost, line_total) VALUES (?,?,?,?,?,?,?)",
            (p_cur.lastrowid, item_id, batch_id, qty, item["unit"], cost / qty, cost),
        )
        conn.execute(
            """INSERT INTO stock_transactions (transaction_code, transaction_type, inventory_item_id, chemical_batch_id,
               supplier_id, purchase_id, quantity, unit, reason, invoice_number, total_cost, transaction_date, processed_by, remarks)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (tx, "IN", item_id, batch_id, supplier_id or None, p_cur.lastrowid, qty, item["unit"],
             "Stock Receipt", invoice_no, cost, today, user["id"], remarks),
        )
        log_activity(conn, user["id"], user["username"], "STOCK_IN", "Stock In", tx, f"Received {qty} of {item['name']}")
        conn.commit()
        return rcp, tx
    finally:
        conn.close()

def record_stock_out(item_id: int, qty: float, reason: str, user: dict, batch_id=None, remarks: str = ""):
    if qty <= 0:
        raise ValueError("Quantity must be greater than zero.")
    conn = get_connection()
    try:
        item = conn.execute(
            "SELECT i.*, c.slug AS category_slug FROM inventory_items i JOIN categories c ON c.id=i.category_id WHERE i.id=?",
            (item_id,),
        ).fetchone()
        if not item:
            raise ValueError("Item not found.")
        if item["category_slug"] == "chemicals":
            if not batch_id:
                fifo = conn.execute(
                    """SELECT id, quantity_available FROM chemical_batches
                       WHERE inventory_item_id=? AND is_archived=0 AND quantity_available>0
                       ORDER BY CASE WHEN expiry_date IS NULL THEN 1 ELSE 0 END, expiry_date ASC LIMIT 1""",
                    (item_id,),
                ).fetchone()
                if not fifo:
                    raise ValueError("No available chemical batch found.")
                batch_id = fifo["id"]
            b = conn.execute("SELECT quantity_available FROM chemical_batches WHERE id=?", (batch_id,)).fetchone()
            if not b or b["quantity_available"] < qty:
                raise ValueError("Insufficient stock in selected chemical batch.")
            col = "quantity_expired" if reason == "Expired" else ("quantity_damaged" if reason == "Damaged" else "quantity_consumed")
            conn.execute(f"UPDATE chemical_batches SET quantity_available=quantity_available-?, {col}={col}+? WHERE id=?", (qty, qty, batch_id))
            recompute_chemical_totals(conn, item_id)
        else:
            if item["available_quantity"] < qty:
                raise ValueError(f"Insufficient stock. Available: {item['available_quantity']} {item['unit']}.")
            if reason == "Damaged":
                conn.execute("UPDATE inventory_items SET available_quantity=available_quantity-?, damaged_quantity=damaged_quantity+? WHERE id=?", (qty, qty, item_id))
            elif reason == "Expired":
                conn.execute("UPDATE inventory_items SET available_quantity=available_quantity-?, expired_quantity=expired_quantity+? WHERE id=?", (qty, qty, item_id))
            else:
                conn.execute("UPDATE inventory_items SET available_quantity=available_quantity-?, consumed_quantity=consumed_quantity+?, total_quantity=MAX(0, total_quantity-?) WHERE id=?", (qty, qty, qty, item_id))
        tx = generate_code(conn, "SOUT", "stock_transactions", "transaction_code")
        conn.execute(
            """INSERT INTO stock_transactions (transaction_code, transaction_type, inventory_item_id, chemical_batch_id,
               quantity, unit, reason, transaction_date, processed_by, remarks) VALUES (?,?,?,?,?,?,?,?,?,?)""",
            (tx, "OUT", item_id, batch_id, qty, item["unit"], reason, date.today().isoformat(), user["id"], remarks),
        )
        log_activity(conn, user["id"], user["username"], "STOCK_OUT", "Stock Out", tx, f"{reason}: {qty} of {item['name']}")
        conn.commit()
        return tx
    finally:
        conn.close()
`;

const MODELS_REPORTS_PY = `from datetime import date, timedelta
from database.db import get_connection

def get_dashboard_metrics():
    conn = get_connection()
    try:
        today = date.today().isoformat()
        soon = (date.today() + timedelta(days=60)).isoformat()
        cats = [dict(r) for r in conn.execute(
            """SELECT c.slug, c.name, c.short_name, COUNT(i.id) AS count,
                      COALESCE(SUM(i.available_quantity), 0) AS qty
               FROM categories c LEFT JOIN inventory_items i
               ON i.category_id = c.id AND i.is_archived = 0
               GROUP BY c.id ORDER BY c.sort_order ASC"""
        ).fetchall()]
        totals = dict(conn.execute(
            """SELECT COUNT(*) AS records,
                      COALESCE(SUM(available_quantity),0) AS available,
                      SUM(CASE WHEN min_stock_level>0 AND available_quantity<=min_stock_level THEN 1 ELSE 0 END) AS low_stock
               FROM inventory_items WHERE is_archived=0"""
        ).fetchone())
        expiring = conn.execute(
            "SELECT COUNT(*) FROM chemical_batches WHERE is_archived=0 AND quantity_available>0 AND expiry_date BETWEEN ? AND ?",
            (today, soon),
        ).fetchone()[0]
        expired = conn.execute(
            "SELECT COUNT(*) FROM chemical_batches WHERE is_archived=0 AND quantity_available>0 AND expiry_date < ?",
            (today,),
        ).fetchone()[0]
        pending_returns = conn.execute(
            "SELECT COUNT(*) FROM issues WHERE status IN ('Issued','Partially Returned')"
        ).fetchone()[0]
        return {"categories": cats, "totals": totals, "expiring": expiring, "expired": expired, "pending_returns": pending_returns}
    finally:
        conn.close()
`;

const APP_PY = `import secrets
from functools import wraps
from flask import Flask, render_template, redirect, url_for, session, request, flash
from config import Config
from database.db import init_db, ensure_directories
from models.staff import has_admin

def create_app():
    app = Flask(__name__)
    app.config.from_object(Config)
    ensure_directories()
    init_db()

    @app.before_request
    def enforce_csrf_and_setup():
        if "csrf_token" not in session:
            session["csrf_token"] = secrets.token_hex(24)
        if request.method == "POST":
            token = request.form.get("csrf_token", "")
            if not token or not secrets.compare_digest(token, session.get("csrf_token", "")):
                flash("Invalid security token. Please retry.", "danger")
                return redirect(request.referrer or url_for("dashboard.index"))

    @app.context_processor
    def inject_globals():
        return {
            "csrf_token": session.get("csrf_token", ""),
            "current_user": session.get("user"),
            "institution": "Government Arts College, Salem - 7",
            "department": "Department of Zoology",
        }

    from routes.auth import bp as auth_bp
    from routes.dashboard import bp as dash_bp
    from routes.equipment import bp as equipment_bp
    from routes.chemicals import bp as chemicals_bp
    from routes.glassware import bp as glassware_bp
    from routes.specimens import bp as specimens_bp
    from routes.slides import bp as slides_bp
    from routes.charts import bp as charts_bp
    from routes.stock_in import bp as stock_in_bp
    from routes.stock_out import bp as stock_out_bp
    from routes.issue_return import bp as issue_bp
    from routes.suppliers import bp as suppliers_bp
    from routes.reports import bp as reports_bp
    from routes.settings import bp as settings_bp

    for blueprint in (auth_bp, dash_bp, equipment_bp, chemicals_bp, glassware_bp,
                      specimens_bp, slides_bp, charts_bp, stock_in_bp, stock_out_bp,
                      issue_bp, suppliers_bp, reports_bp, settings_bp):
        app.register_blueprint(blueprint)

    return app

app = create_app()

if __name__ == "__main__":
    print("Zoology Laboratory Inventory Management System")
    print("Government Arts College, Salem - 7 | Developed by Periyasamy M.")
    print(f"Open in Chrome: http://{Config.HOST}:{Config.PORT}")
    print("Note: Local development server intended for offline department laptop use.")
    app.run(host=Config.HOST, port=Config.PORT, debug=False)
`;

const makeCategoryRoute = (slug: string, title: string, urlPrefix: string) => `from flask import Blueprint, render_template, request, redirect, url_for, session, flash
from models.inventory import list_items, create_item
from routes.auth import login_required

bp = Blueprint("${slug}", __name__, url_prefix="/${urlPrefix}")

@bp.route("/", methods=["GET"])
@login_required
def index():
    search = request.args.get("q", "").strip()
    items = list_items("${slug}", search=search)
    return render_template("modules/${urlPrefix}/index.html", items=items, search=search, title="${title}", slug="${slug}")

@bp.route("/add", methods=["POST"])
@login_required
def add():
    name = request.form.get("name", "").strip()
    if not name:
        flash("Item name is required.", "danger")
        return redirect(url_for("${slug}.index"))
    try:
        code = create_item("${slug}", dict(request.form), session["user"])
        flash(f"Saved {name} ({code}).", "success")
    except Exception as exc:
        flash(str(exc), "danger")
    return redirect(url_for("${slug}.index"))
`;

const ROUTES_AUTH_PY = `from functools import wraps
from flask import Blueprint, render_template, request, redirect, url_for, session, flash
from models.staff import has_admin, create_user, authenticate

bp = Blueprint("auth", __name__)

def login_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        if "user" not in session:
            return redirect(url_for("auth.login"))
        return fn(*args, **kwargs)
    return wrapper

def admin_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        if "user" not in session:
            return redirect(url_for("auth.login"))
        if session["user"].get("role_name") != "Administrator":
            flash("Administrator permission required.", "danger")
            return redirect(url_for("dashboard.index"))
        return fn(*args, **kwargs)
    return wrapper

@bp.route("/setup", methods=["GET", "POST"])
def setup():
    if has_admin():
        return redirect(url_for("auth.login"))
    if request.method == "POST":
        full_name = request.form.get("full_name", "").strip()
        username = request.form.get("username", "").strip()
        password = request.form.get("password", "")
        if not full_name or not username or len(password) < 6:
            flash("Full name, username, and a password of at least 6 characters are required.", "danger")
            return render_template("setup.html")
        create_user(full_name, username, password, "Administrator", request.form.get("email"))
        flash("Administrator account created. Please sign in.", "success")
        return redirect(url_for("auth.login"))
    return render_template("setup.html")

@bp.route("/login", methods=["GET", "POST"])
def login():
    if not has_admin():
        return redirect(url_for("auth.setup"))
    if request.method == "POST":
        username = request.form.get("username", "").strip()
        password = request.form.get("password", "")
        user = authenticate(username, password)
        if user:
            session.permanent = True
            session["user"] = {
                "id": user["id"],
                "full_name": user["full_name"],
                "username": user["username"],
                "role_name": user["role_name"],
            }
            return redirect(url_for("dashboard.index"))
        flash("Invalid username or password.", "danger")
    return render_template("login.html")

@bp.route("/logout")
def logout():
    session.clear()
    return redirect(url_for("auth.login"))
`;

const ROUTES_DASHBOARD_PY = `from flask import Blueprint, render_template
from models.reports import get_dashboard_metrics
from routes.auth import login_required

bp = Blueprint("dashboard", __name__)

@bp.route("/")
@login_required
def index():
    metrics = get_dashboard_metrics()
    return render_template("dashboard.html", metrics=metrics)
`;

const ROUTES_STOCK_IN_PY = `from flask import Blueprint, render_template, request, redirect, url_for, session, flash
from database.db import get_connection
from models.transaction import record_stock_in
from routes.auth import login_required

bp = Blueprint("stock_in", __name__, url_prefix="/stock-in")

@bp.route("/", methods=["GET", "POST"])
@login_required
def index():
    conn = get_connection()
    if request.method == "POST":
        try:
            rcp, tx = record_stock_in(
                int(request.form["inventory_item_id"]),
                float(request.form["quantity"]),
                request.form.get("supplier_id") or None,
                request.form.get("invoice_number", ""),
                float(request.form.get("purchase_cost") or 0),
                request.form.get("batch_number", ""),
                request.form.get("expiry_date", ""),
                session["user"],
                request.form.get("remarks", ""),
            )
            flash(f"Stock receipt {rcp} recorded ({tx}).", "success")
            return redirect(url_for("stock_in.index"))
        except Exception as exc:
            flash(str(exc), "danger")
    items = conn.execute("SELECT id, item_code, name, unit FROM inventory_items WHERE is_archived=0 ORDER BY name").fetchall()
    suppliers = conn.execute("SELECT id, name FROM suppliers WHERE is_archived=0 ORDER BY name").fetchall()
    txs = conn.execute(
        """SELECT t.*, i.name AS item_name FROM stock_transactions t
           JOIN inventory_items i ON i.id=t.inventory_item_id
           WHERE t.transaction_type='IN' ORDER BY t.id DESC LIMIT 50"""
    ).fetchall()
    conn.close()
    return render_template("modules/stock_in/index.html", items=items, suppliers=suppliers, transactions=txs)
`;

const ROUTES_STOCK_OUT_PY = `from flask import Blueprint, render_template, request, redirect, url_for, session, flash
from database.db import get_connection
from models.transaction import record_stock_out
from routes.auth import login_required

bp = Blueprint("stock_out", __name__, url_prefix="/stock-out")

@bp.route("/", methods=["GET", "POST"])
@login_required
def index():
    conn = get_connection()
    if request.method == "POST":
        try:
            tx = record_stock_out(
                int(request.form["inventory_item_id"]),
                float(request.form["quantity"]),
                request.form.get("reason", "Consumed"),
                session["user"],
                remarks=request.form.get("remarks", ""),
            )
            flash(f"Stock-out {tx} recorded.", "success")
            return redirect(url_for("stock_out.index"))
        except Exception as exc:
            flash(str(exc), "danger")
    items = conn.execute("SELECT id, item_code, name, unit, available_quantity FROM inventory_items WHERE is_archived=0 ORDER BY name").fetchall()
    txs = conn.execute(
        """SELECT t.*, i.name AS item_name FROM stock_transactions t
           JOIN inventory_items i ON i.id=t.inventory_item_id
           WHERE t.transaction_type='OUT' ORDER BY t.id DESC LIMIT 50"""
    ).fetchall()
    conn.close()
    return render_template("modules/stock_out/index.html", items=items, transactions=txs)
`;

const ROUTES_ISSUE_PY = `from datetime import date
from flask import Blueprint, render_template, request, redirect, url_for, session, flash
from database.db import get_connection, generate_code, log_activity
from routes.auth import login_required

bp = Blueprint("issue_return", __name__, url_prefix="/issue-return")

@bp.route("/", methods=["GET", "POST"])
@login_required
def index():
    conn = get_connection()
    if request.method == "POST":
        try:
            item_id = int(request.form["inventory_item_id"])
            qty = float(request.form["quantity"])
            item = conn.execute("SELECT id, name, unit, available_quantity FROM inventory_items WHERE id=?", (item_id,)).fetchone()
            if not item or item["available_quantity"] < qty:
                raise ValueError("Insufficient available quantity to issue.")
            code = generate_code(conn, "ISS", "issues", "issue_code")
            cur = conn.execute(
                """INSERT INTO issues (issue_code, person_type, person_name, register_number, class_and_year,
                   issue_date, expected_return_date, purpose, status, issued_by) VALUES (?,?,?,?,?,?,?,?,'Issued',?)""",
                (code, request.form["person_type"], request.form["person_name"].strip(),
                 request.form.get("register_number"), request.form.get("class_and_year"),
                 date.today().isoformat(), request.form["expected_return_date"],
                 request.form.get("purpose"), session["user"]["id"]),
            )
            conn.execute(
                "INSERT INTO issue_items (issue_id, inventory_item_id, quantity_issued, quantity_pending, unit) VALUES (?,?,?,?,?)",
                (cur.lastrowid, item_id, qty, qty, item["unit"]),
            )
            conn.execute("UPDATE inventory_items SET available_quantity=available_quantity-?, issued_quantity=issued_quantity+? WHERE id=?", (qty, qty, item_id))
            log_activity(conn, session["user"]["id"], session["user"]["username"], "ISSUE", "Issue & Return", code, item["name"])
            conn.commit()
            flash(f"Issue {code} recorded.", "success")
            return redirect(url_for("issue_return.index"))
        except Exception as exc:
            flash(str(exc), "danger")
    items = conn.execute("SELECT id, item_code, name, unit, available_quantity FROM inventory_items WHERE is_archived=0 ORDER BY name").fetchall()
    issues = conn.execute(
        """SELECT iss.*, ii.id AS issue_item_id, ii.quantity_issued, ii.quantity_returned, ii.quantity_pending, i.name AS item_name
           FROM issues iss JOIN issue_items ii ON ii.issue_id=iss.id JOIN inventory_items i ON i.id=ii.inventory_item_id
           ORDER BY iss.id DESC LIMIT 50"""
    ).fetchall()
    conn.close()
    return render_template("modules/issue_return/index.html", items=items, issues=issues)

@bp.route("/return/<int:issue_item_id>", methods=["POST"])
@login_required
def record_return(issue_item_id: int):
    conn = get_connection()
    try:
        good = max(0.0, float(request.form.get("quantity_returned") or 0))
        damaged = max(0.0, float(request.form.get("damaged_quantity") or 0))
        row = conn.execute("SELECT * FROM issue_items WHERE id=?", (issue_item_id,)).fetchone()
        if not row or (good + damaged) <= 0 or (good + damaged) > row["quantity_pending"]:
            raise ValueError("Invalid return quantity.")
        pending = row["quantity_pending"] - (good + damaged)
        conn.execute("UPDATE issue_items SET quantity_returned=quantity_returned+?, quantity_damaged=quantity_damaged+?, quantity_pending=? WHERE id=?", (good, damaged, pending, issue_item_id))
        conn.execute("UPDATE inventory_items SET issued_quantity=MAX(0, issued_quantity-?), available_quantity=available_quantity+?, damaged_quantity=damaged_quantity+? WHERE id=?", (good + damaged, good, damaged, row["inventory_item_id"]))
        ret_code = generate_code(conn, "RET", "returns", "return_code")
        conn.execute("INSERT INTO returns (return_code, issue_id, issue_item_id, return_date, quantity_returned, damaged_quantity, pending_after, received_by) VALUES (?,?,?,?,?,?,?,?)",
                     (ret_code, row["issue_id"], issue_item_id, date.today().isoformat(), good, damaged, pending, session["user"]["id"]))
        rem = conn.execute("SELECT SUM(quantity_pending) FROM issue_items WHERE issue_id=?", (row["issue_id"],)).fetchone()[0]
        conn.execute("UPDATE issues SET status=? WHERE id=?", ("Returned" if (rem or 0) <= 0 else "Partially Returned", row["issue_id"]))
        conn.commit()
        flash(f"Return {ret_code} recorded.", "success")
    except Exception as exc:
        flash(str(exc), "danger")
    finally:
        conn.close()
    return redirect(url_for("issue_return.index"))
`;

const ROUTES_SUPPLIERS_PY = `from flask import Blueprint, render_template, request, redirect, url_for, session, flash
from models.supplier import list_suppliers, create_supplier
from routes.auth import login_required

bp = Blueprint("suppliers", __name__, url_prefix="/suppliers")

@bp.route("/", methods=["GET", "POST"])
@login_required
def index():
    if request.method == "POST":
        try:
            code = create_supplier(dict(request.form), session["user"])
            flash(f"Supplier added ({code}).", "success")
            return redirect(url_for("suppliers.index"))
        except Exception as exc:
            flash(str(exc), "danger")
    return render_template("modules/suppliers/index.html", suppliers=list_suppliers(request.args.get("q", "")))
`;

const ROUTES_REPORTS_PY = `import csv, io
from flask import Blueprint, render_template, Response
from database.db import get_connection
from routes.auth import login_required

bp = Blueprint("reports", __name__, url_prefix="/reports")

@bp.route("/")
@login_required
def index():
    conn = get_connection()
    items = conn.execute(
        """SELECT i.item_code, c.name AS category, i.name, i.total_quantity, i.available_quantity,
                  i.issued_quantity, i.damaged_quantity, i.unit, i.storage_location, i.condition_status
           FROM inventory_items i JOIN categories c ON c.id=i.category_id WHERE i.is_archived=0 ORDER BY c.sort_order, i.name"""
    ).fetchall()
    conn.close()
    return render_template("modules/reports/index.html", items=items)

@bp.route("/export/csv")
@login_required
def export_csv():
    conn = get_connection()
    rows = conn.execute(
        """SELECT i.item_code, c.name AS category, i.name, i.total_quantity, i.available_quantity,
                  i.issued_quantity, i.damaged_quantity, i.unit, i.storage_location
           FROM inventory_items i JOIN categories c ON c.id=i.category_id WHERE i.is_archived=0"""
    ).fetchall()
    conn.close()
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["Item ID", "Category", "Item Name", "Total", "Available", "Issued", "Damaged", "Unit", "Location"])
    for r in rows:
        writer.writerow(list(r))
    return Response(output.getvalue(), mimetype="text/csv", headers={"Content-Disposition": "attachment; filename=zoology_inventory_report.csv"})
`;

const ROUTES_SETTINGS_PY = `import shutil
from datetime import datetime
from flask import Blueprint, render_template, redirect, url_for, flash
from config import DATABASE_PATH, BACKUPS_DIR
from models.staff import list_staff
from routes.auth import admin_required

bp = Blueprint("settings", __name__, url_prefix="/settings")

@bp.route("/")
@admin_required
def index():
    backups = sorted([p.name for p in BACKUPS_DIR.glob("*.db")], reverse=True)
    return render_template("modules/settings/index.html", staff=list_staff(), backups=backups)

@bp.route("/backup", methods=["POST"])
@admin_required
def backup():
    BACKUPS_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    target = BACKUPS_DIR / f"zoology_inventory_backup_{stamp}.db"
    shutil.copy2(DATABASE_PATH, target)
    flash(f"Backup created: {target.name}", "success")
    return redirect(url_for("settings.index"))
`;

const BASE_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>{% block title %}Zoology Lab Inventory{% endblock %} — {{ institution }}</title>
  <link rel="stylesheet" href="{{ url_for('static', filename='css/style.css') }}" />
</head>
<body>
  <div class="app-shell">
    {% include "includes/sidebar.html" %}
    <div class="main-area">
      {% include "includes/header.html" %}
      <main class="content">
        {% with messages = get_flashed_messages(with_categories=true) %}
          {% for cat, msg in messages %}
            <div class="alert alert-{{ cat }}">{{ msg }}</div>
          {% endfor %}
        {% endwith %}
        {% block content %}{% endblock %}
      </main>
      {% include "includes/footer.html" %}
    </div>
  </div>
  <script src="{{ url_for('static', filename='js/app.js') }}"></script>
</body>
</html>
`;

const SIDEBAR_HTML = `<aside class="sidebar">
  <div class="brand">
    <div class="brand-title">Zoology Lab</div>
    <div class="brand-sub">GAC Salem – 7</div>
  </div>
  <nav>
    <a href="{{ url_for('dashboard.index') }}">Dashboard</a>
    <a href="{{ url_for('equipment.index') }}">Equipment Management</a>
    <a href="{{ url_for('chemicals.index') }}">Chemicals Management</a>
    <a href="{{ url_for('glassware.index') }}">Glassware Management</a>
    <a href="{{ url_for('specimens.index') }}">Specimen Management</a>
    <a href="{{ url_for('slides.index') }}">Slide Management</a>
    <a href="{{ url_for('charts.index') }}">Chart Management</a>
    <a href="{{ url_for('stock_in.index') }}">Stock In</a>
    <a href="{{ url_for('stock_out.index') }}">Stock Out</a>
    <a href="{{ url_for('issue_return.index') }}">Issue &amp; Return</a>
    <a href="{{ url_for('suppliers.index') }}">Supplier Management</a>
    <a href="{{ url_for('reports.index') }}">Reports</a>
    <a href="{{ url_for('auth.logout') }}" class="nav-logout">Logout</a>
  </nav>
</aside>
`;

const STYLE_CSS = `:root { --navy: #0f294a; --accent: #1d5ea8; --bg: #f4f6f9; --border: #e2e8f0; }
* { box-sizing: border-box; }
body { margin: 0; font-family: system-ui, -apple-system, Segoe UI, sans-serif; background: var(--bg); color: #1e293b; }
.app-shell { display: flex; min-height: 100vh; }
.sidebar { width: 256px; background: var(--navy); color: #fff; flex-shrink: 0; display: flex; flex-direction: column; }
.brand { padding: 20px; border-bottom: 1px solid rgba(255,255,255,0.12); }
.brand-title { font-weight: 700; font-size: 17px; }
.brand-sub { font-size: 12px; color: #cbd5e1; margin-top: 2px; }
.sidebar nav { display: flex; flex-direction: column; padding: 12px 0; }
.sidebar nav a { color: #e2e8f0; text-decoration: none; padding: 10px 20px; font-size: 13.5px; }
.sidebar nav a:hover { background: rgba(255,255,255,0.1); color: #fff; }
.main-area { flex: 1; display: flex; flex-direction: column; min-width: 0; }
.topbar { background: #fff; border-bottom: 1px solid var(--border); padding: 14px 24px; display: flex; justify-content: space-between; align-items: center; }
.content { padding: 24px; flex: 1; }
.footer { padding: 14px 24px; border-top: 1px solid var(--border); background: #fff; font-size: 12px; color: #64748b; }
.card { background: #fff; border: 1px solid var(--border); border-radius: 8px; padding: 20px; margin-bottom: 20px; }
.grid-4 { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 16px; margin-bottom: 20px; }
.stat-label { font-size: 12.5px; color: #64748b; }
.stat-value { font-size: 26px; font-weight: 700; margin-top: 6px; font-variant-numeric: tabular-nums; }
table { width: 100%; border-collapse: collapse; font-size: 13px; }
th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid var(--border); }
th { background: #f8fafc; font-weight: 600; color: #475569; }
.btn { background: var(--accent); color: #fff; border: none; padding: 8px 16px; border-radius: 6px; cursor: pointer; font-size: 13px; text-decoration: none; display: inline-block; }
.btn:hover { background: #174c89; }
input, select { width: 100%; padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 6px; font-size: 13px; margin-bottom: 10px; }
.alert { padding: 10px 14px; border-radius: 6px; margin-bottom: 16px; font-size: 13px; border: 1px solid var(--border); }
.alert-success { background: #f0fdf4; color: #166534; }
.alert-danger { background: #fef2f2; color: #991b1b; }
.auth-wrap { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px; }
.auth-card { width: 100%; max-width: 420px; background: #fff; border: 1px solid var(--border); border-radius: 10px; padding: 32px; }
@media print { .sidebar, .topbar, .btn { display: none !important; } }
`;

const README_MD = `# Zoology Laboratory Inventory Management System
**Government Arts College, Salem – 7**
**Department of Zoology**
**Developed by:** Periyasamy M. (Computer Science Department)

---

## Windows Installation & Local Startup Guide (Beginner Friendly)

This lightweight Python Flask + SQLite application is built to run offline on a Windows laptop (including 8 GB RAM systems) with minimal memory and CPU usage.

### 1. Install Python 3
1. Download Python 3.11 or newer from https://www.python.org/downloads/windows/
2. During installation, **tick "Add python.exe to PATH"**.

### 2. Open Project in VS Code / Terminal
Extract this ZIP to a folder such as \`C:\\zoology_inventory\` and open PowerShell or Command Prompt inside that folder.

### 3. Create Virtual Environment & Install Packages
**PowerShell:**
\`\`\`powershell
python -m venv .venv
.\\.venv\\Scripts\\Activate.ps1
pip install -r requirements.txt
\`\`\`

**Command Prompt (CMD):**
\`\`\`cmd
python -m venv .venv
.venv\\Scripts\\activate.bat
pip install -r requirements.txt
\`\`\`

### 4. Start the Application
\`\`\`cmd
python app.py
\`\`\`
*(Or simply double-click \`run_windows.bat\` after installing requirements.)*

Open Google Chrome and visit:
**http://127.0.0.1:5000**

### 5. First-Run Administrator Setup
The database starts completely clean with **zero fabricated inventory data** and **no hardcoded credentials**. On your first visit, you will be guided to create the initial Administrator account.

### 6. Backup & Security Notice
- All records are stored locally in \`database/zoology_inventory.db\`.
- Administrators can create timestamped backups from **Settings -> Backup** into \`backups/\`.
- The built-in Flask server binds to \`127.0.0.1:5000\` and is intended strictly for local department laptop operation rather than unrestricted public network access.

### 7. Running Automated Tests
\`\`\`cmd
python -m unittest discover tests
\`\`\`
`;

const TEST_APP_PY = `import tempfile, unittest
from pathlib import Path
from database.db import init_db, get_connection
from models.staff import create_user, authenticate

class ZoologyInventoryTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmp.name) / "test.db"
        init_db(self.db_path)

    def tearDown(self):
        self.tmp.cleanup()

    def test_categories_seeded(self):
        conn = get_connection(self.db_path)
        cnt = conn.execute("SELECT COUNT(*) FROM categories").fetchone()[0]
        conn.close()
        self.assertEqual(cnt, 8)

    def test_foreign_keys_enabled(self):
        conn = get_connection(self.db_path)
        fk = conn.execute("PRAGMA foreign_keys").fetchone()[0]
        conn.close()
        self.assertEqual(fk, 1)

if __name__ == "__main__":
    unittest.main()
`;

const RUN_BAT = `@echo off
echo Starting Zoology Laboratory Inventory Management System...
if exist .venv\\Scripts\\activate.bat call .venv\\Scripts\\activate.bat
start "" http://127.0.0.1:5000
python app.py
pause
`;

export async function buildFlaskBundleZip(): Promise<Buffer> {
  const zip = new JSZip();
  const root = zip.folder('zoology_inventory')!;

  root.file('requirements.txt', REQUIREMENTS_TXT);
  root.file('.env.example', ENV_EXAMPLE);
  root.file('config.py', CONFIG_PY);
  root.file('app.py', APP_PY);
  root.file('README.md', README_MD);
  root.file('run_windows.bat', RUN_BAT);

  root.file('database/schema.sql', SCHEMA_SQL);
  root.file('database/db.py', DB_PY);

  root.file('models/__init__.py', '');
  root.file('models/staff.py', MODELS_STAFF_PY);
  root.file('models/inventory.py', MODELS_INVENTORY_PY);
  root.file('models/supplier.py', MODELS_SUPPLIER_PY);
  root.file('models/transaction.py', MODELS_TRANSACTION_PY);
  root.file('models/reports.py', MODELS_REPORTS_PY);

  root.file('routes/__init__.py', '');
  root.file('routes/auth.py', ROUTES_AUTH_PY);
  root.file('routes/dashboard.py', ROUTES_DASHBOARD_PY);
  root.file('routes/equipment.py', makeCategoryRoute('equipment', 'Equipment Management', 'equipment'));
  root.file('routes/chemicals.py', makeCategoryRoute('chemicals', 'Chemicals Management', 'chemicals'));
  root.file('routes/glassware.py', makeCategoryRoute('glassware', 'Glassware Management', 'glassware'));
  root.file('routes/specimens.py', makeCategoryRoute('specimens', 'Specimen Management', 'specimens'));
  root.file('routes/slides.py', makeCategoryRoute('slides', 'Slide Management', 'slides'));
  root.file('routes/charts.py', makeCategoryRoute('charts', 'Chart Management', 'charts'));
  root.file('routes/stock_in.py', ROUTES_STOCK_IN_PY);
  root.file('routes/stock_out.py', ROUTES_STOCK_OUT_PY);
  root.file('routes/issue_return.py', ROUTES_ISSUE_PY);
  root.file('routes/suppliers.py', ROUTES_SUPPLIERS_PY);
  root.file('routes/reports.py', ROUTES_REPORTS_PY);
  root.file('routes/settings.py', ROUTES_SETTINGS_PY);

  root.file('templates/base.html', BASE_HTML);
  root.file('templates/includes/sidebar.html', SIDEBAR_HTML);
  root.file('templates/includes/header.html', `<header class="topbar"><div><strong>{{ department }}</strong> · {{ institution }}</div><div>{{ current_user.full_name if current_user else '' }} ({{ current_user.role_name if current_user else '' }})</div></header>\n`);
  root.file('templates/includes/footer.html', `<footer class="footer">Developed by Periyasamy M. · Computer Science Department · {{ institution }}</footer>\n`);

  root.file('templates/login.html', `<!doctype html><html><head><meta charset="utf-8"><title>Login — Zoology Lab</title><link rel="stylesheet" href="{{ url_for('static', filename='css/style.css') }}"></head><body><div class="auth-wrap"><div class="auth-card"><h2>Zoology Laboratory Inventory</h2><p>{{ department }} · {{ institution }}</p>{% with msgs = get_flashed_messages(with_categories=true) %}{% for c,m in msgs %}<div class="alert alert-{{ c }}">{{ m }}</div>{% endfor %}{% endwith %}<form method="post"><input type="hidden" name="csrf_token" value="{{ csrf_token }}"><label>Username</label><input name="username" required><label>Password</label><input type="password" name="password" required><button class="btn" type="submit" style="width:100%">Sign In</button></form></div></div></body></html>\n`);
  root.file('templates/setup.html', `<!doctype html><html><head><meta charset="utf-8"><title>Initial Setup — Zoology Lab</title><link rel="stylesheet" href="{{ url_for('static', filename='css/style.css') }}"></head><body><div class="auth-wrap"><div class="auth-card"><h2>Initial Administrator Setup</h2><p>Create the first administrator account for {{ department }}, {{ institution }}.</p>{% with msgs = get_flashed_messages(with_categories=true) %}{% for c,m in msgs %}<div class="alert alert-{{ c }}">{{ m }}</div>{% endfor %}{% endwith %}<form method="post"><input type="hidden" name="csrf_token" value="{{ csrf_token }}"><label>Full Name</label><input name="full_name" required><label>Username</label><input name="username" required><label>Email (optional)</label><input type="email" name="email"><label>Password (min 6 chars)</label><input type="password" name="password" minlength="6" required><button class="btn" type="submit" style="width:100%">Create Administrator</button></form></div></div></body></html>\n`);
  root.file('templates/dashboard.html', `{% extends "base.html" %}{% block title %}Dashboard{% endblock %}{% block content %}<h2>Dashboard</h2><div class="grid-4"><div class="card"><div class="stat-label">Total Inventory Records</div><div class="stat-value">{{ metrics.totals.records }}</div></div><div class="card"><div class="stat-label">Low Stock Items</div><div class="stat-value">{{ metrics.totals.low_stock or 0 }}</div></div><div class="card"><div class="stat-label">Expiring Chemicals</div><div class="stat-value">{{ metrics.expiring }}</div></div><div class="card"><div class="stat-label">Pending Returns</div><div class="stat-value">{{ metrics.pending_returns }}</div></div></div><div class="grid-4">{% for c in metrics.categories %}<div class="card"><div class="stat-label">{{ c.name }}</div><div class="stat-value">{{ c.count }}</div><div class="stat-label">Qty: {{ c.qty }}</div></div>{% endfor %}</div>{% endblock %}\n`);

  const categoryTemplate = `{% extends "base.html" %}{% block title %}{{ title }}{% endblock %}{% block content %}<h2>{{ title }}</h2><div class="card"><form method="post" action="add"><input type="hidden" name="csrf_token" value="{{ csrf_token }}"><div class="grid-4"><input name="name" placeholder="Item Name *" required><input name="unit" placeholder="Unit (Units/mL/pcs)" value="Units"><input name="quantity" type="number" step="0.01" placeholder="Initial Quantity" value="0"><input name="storage_location" placeholder="Storage Location"></div><button class="btn" type="submit">Add Record</button></form></div><div class="card"><table><thead><tr><th>Item ID</th><th>Name</th><th>Available</th><th>Unit</th><th>Location</th><th>Condition</th></tr></thead><tbody>{% for it in items %}<tr><td>{{ it.item_code }}</td><td>{{ it.name }}</td><td>{{ it.available_quantity }}</td><td>{{ it.unit }}</td><td>{{ it.storage_location or '-' }}</td><td>{{ it.condition_status }}</td></tr>{% else %}<tr><td colspan="6">No records yet. Add your first item above.</td></tr>{% endfor %}</tbody></table></div>{% endblock %}\n`;
  for (const mod of ['equipment', 'chemicals', 'glassware', 'specimens', 'slides', 'charts']) {
    root.file(`templates/modules/${mod}/index.html`, categoryTemplate);
  }

  root.file('templates/modules/stock_in/index.html', `{% extends "base.html" %}{% block title %}Stock In{% endblock %}{% block content %}<h2>Stock In</h2><div class="card"><form method="post"><input type="hidden" name="csrf_token" value="{{ csrf_token }}"><select name="inventory_item_id" required>{% for i in items %}<option value="{{ i.id }}">{{ i.item_code }} — {{ i.name }}</option>{% endfor %}</select><input name="quantity" type="number" step="0.01" placeholder="Quantity Received" required><input name="invoice_number" placeholder="Invoice Number"><input name="batch_number" placeholder="Chemical Batch No. (if chemical)"><input name="expiry_date" type="date"><button class="btn" type="submit">Record Stock In</button></form></div><div class="card"><table><thead><tr><th>Code</th><th>Item</th><th>Qty</th><th>Date</th></tr></thead><tbody>{% for t in transactions %}<tr><td>{{ t.transaction_code }}</td><td>{{ t.item_name }}</td><td>{{ t.quantity }} {{ t.unit }}</td><td>{{ t.transaction_date }}</td></tr>{% endfor %}</tbody></table></div>{% endblock %}\n`);
  root.file('templates/modules/stock_out/index.html', `{% extends "base.html" %}{% block title %}Stock Out{% endblock %}{% block content %}<h2>Stock Out</h2><div class="card"><form method="post"><input type="hidden" name="csrf_token" value="{{ csrf_token }}"><select name="inventory_item_id" required>{% for i in items %}<option value="{{ i.id }}">{{ i.item_code }} — {{ i.name }} (Avail: {{ i.available_quantity }})</option>{% endfor %}</select><input name="quantity" type="number" step="0.01" placeholder="Quantity Removed" required><select name="reason"><option>Consumed</option><option>Damaged</option><option>Expired</option><option>Disposed</option><option>Lost</option><option>Other</option></select><button class="btn" type="submit">Record Stock Out</button></form></div><div class="card"><table><thead><tr><th>Code</th><th>Item</th><th>Qty</th><th>Reason</th><th>Date</th></tr></thead><tbody>{% for t in transactions %}<tr><td>{{ t.transaction_code }}</td><td>{{ t.item_name }}</td><td>{{ t.quantity }}</td><td>{{ t.reason }}</td><td>{{ t.transaction_date }}</td></tr>{% endfor %}</tbody></table></div>{% endblock %}\n`);
  root.file('templates/modules/issue_return/index.html', `{% extends "base.html" %}{% block title %}Issue & Return{% endblock %}{% block content %}<h2>Issue &amp; Return</h2><div class="card"><form method="post"><input type="hidden" name="csrf_token" value="{{ csrf_token }}"><select name="person_type"><option>Student</option><option>Staff</option></select><input name="person_name" placeholder="Borrower Name" required><input name="register_number" placeholder="Register Number / Staff ID"><select name="inventory_item_id" required>{% for i in items %}<option value="{{ i.id }}">{{ i.name }} (Avail: {{ i.available_quantity }})</option>{% endfor %}</select><input name="quantity" type="number" step="0.01" value="1" required><input name="expected_return_date" type="date" required><button class="btn" type="submit">Issue Item</button></form></div><div class="card"><table><thead><tr><th>Issue ID</th><th>Borrower</th><th>Item</th><th>Issued</th><th>Pending</th><th>Status</th><th>Return</th></tr></thead><tbody>{% for x in issues %}<tr><td>{{ x.issue_code }}</td><td>{{ x.person_name }}</td><td>{{ x.item_name }}</td><td>{{ x.quantity_issued }}</td><td>{{ x.quantity_pending }}</td><td>{{ x.status }}</td><td>{% if x.quantity_pending > 0 %}<form method="post" action="return/{{ x.issue_item_id }}"><input type="hidden" name="csrf_token" value="{{ csrf_token }}"><input name="quantity_returned" type="number" value="{{ x.quantity_pending }}" style="width:70px"><button class="btn" type="submit">Return</button></form>{% endif %}</td></tr>{% endfor %}</tbody></table></div>{% endblock %}\n`);
  root.file('templates/modules/suppliers/index.html', `{% extends "base.html" %}{% block title %}Supplier Management{% endblock %}{% block content %}<h2>Supplier Management</h2><div class="card"><form method="post"><input type="hidden" name="csrf_token" value="{{ csrf_token }}"><input name="name" placeholder="Supplier Name" required><input name="contact_person" placeholder="Contact Person"><input name="phone" placeholder="Phone"><input name="gst_number" placeholder="GST Number (Optional)"><button class="btn" type="submit">Add Supplier</button></form></div><div class="card"><table><thead><tr><th>ID</th><th>Name</th><th>Contact</th><th>Phone</th><th>GST</th></tr></thead><tbody>{% for s in suppliers %}<tr><td>{{ s.supplier_code }}</td><td>{{ s.name }}</td><td>{{ s.contact_person or '-' }}</td><td>{{ s.phone or '-' }}</td><td>{{ s.gst_number or '-' }}</td></tr>{% endfor %}</tbody></table></div>{% endblock %}\n`);
  root.file('templates/modules/reports/index.html', `{% extends "base.html" %}{% block title %}Reports{% endblock %}{% block content %}<h2>Reports</h2><div class="card"><a class="btn" href="{{ url_for('reports.export_csv') }}">Export CSV</a> <button class="btn" onclick="window.print()">Print Report</button></div><div class="card"><table><thead><tr><th>Item ID</th><th>Category</th><th>Name</th><th>Total</th><th>Available</th><th>Issued</th><th>Damaged</th><th>Location</th></tr></thead><tbody>{% for it in items %}<tr><td>{{ it.item_code }}</td><td>{{ it.category }}</td><td>{{ it.name }}</td><td>{{ it.total_quantity }}</td><td>{{ it.available_quantity }}</td><td>{{ it.issued_quantity }}</td><td>{{ it.damaged_quantity }}</td><td>{{ it.storage_location or '-' }}</td></tr>{% endfor %}</tbody></table></div>{% endblock %}\n`);
  root.file('templates/modules/settings/index.html', `{% extends "base.html" %}{% block title %}Settings & Backup{% endblock %}{% block content %}<h2>Settings, Staff &amp; Backup</h2><div class="card"><form method="post" action="backup"><input type="hidden" name="csrf_token" value="{{ csrf_token }}"><button class="btn" type="submit">Create SQLite Backup</button></form><p>Saved Backups: {{ backups | join(', ') if backups else 'None yet' }}</p></div><div class="card"><table><thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Status</th></tr></thead><tbody>{% for s in staff %}<tr><td>{{ s.full_name }}</td><td>{{ s.username }}</td><td>{{ s.role_name }}</td><td>{{ 'Active' if s.is_active else 'Inactive' }}</td></tr>{% endfor %}</tbody></table></div>{% endblock %}\n`);

  root.file('static/css/style.css', STYLE_CSS);
  root.file('static/js/app.js', '// Zoology Laboratory Inventory Management System helper JS\n');
  root.file('static/js/charts.js', '// Local Chart.js integration hook\n');
  root.file('backups/.gitkeep', '');
  root.file('uploads/inventory/.gitkeep', '');
  root.file('uploads/documents/.gitkeep', '');
  root.file('tests/test_app.py', TEST_APP_PY);

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
