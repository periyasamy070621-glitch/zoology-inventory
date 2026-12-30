"""Safe SQLite database layer with automatic backups, migration, indexes, and CRUD."""

from __future__ import annotations

import csv
import io
import shutil
import sqlite3
import threading
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

from .config import (
    DEFAULT_SETTINGS,
    INVENTORY_CATEGORIES,
    VALID_CATEGORY_SLUGS,
    get_backups_dir,
    get_db_path,
)

SCHEMA_VERSION = "2"
SQLITE_MAGIC = b"SQLite format 3\x00"


class DatabaseError(Exception):
    """Domain-safe database error message for UI display."""


def _today_iso() -> str:
    return date.today().isoformat()


def _now_stamp() -> str:
    return datetime.now().strftime("%Y%m%d_%H%M%S")


class LabDatabase:
    """Thread-safe single-connection SQLite repository compatible with existing schema."""

    def __init__(self, db_path: Path | None = None, backups_dir: Path | None = None) -> None:
        self.db_path = Path(db_path) if db_path else get_db_path()
        self.backups_dir = Path(backups_dir) if backups_dir else get_backups_dir()
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.backups_dir.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._conn: sqlite3.Connection | None = None
        self._open_and_migrate()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=10.0, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        conn.execute("PRAGMA journal_mode = WAL")
        conn.execute("PRAGMA synchronous = NORMAL")
        conn.execute("PRAGMA busy_timeout = 5000")
        conn.execute("PRAGMA temp_store = MEMORY")
        conn.execute("PRAGMA cache_size = -8000")  # ~8 MB SQLite page cache for low-RAM PCs
        return conn

    def _open_and_migrate(self) -> None:
        with self._lock:
            existing_has_data = self.db_path.exists() and self.db_path.stat().st_size > 0
            conn = self._connect()
            try:
                needs_backup = False
                if existing_has_data:
                    cur = conn.execute(
                        "SELECT name FROM sqlite_master WHERE type='table' AND name='schema_meta'"
                    )
                    if cur.fetchone() is None:
                        needs_backup = True
                    else:
                        row = conn.execute(
                            "SELECT value FROM schema_meta WHERE key = 'schema_version'"
                        ).fetchone()
                        if row is None or str(row["value"]) != SCHEMA_VERSION:
                            needs_backup = True

                if needs_backup:
                    self._create_backup_file(conn, prefix="pre_migration")

                self._init_schema(conn)
                self._conn = conn
            except Exception:
                conn.close()
                raise

    def close(self) -> None:
        with self._lock:
            if self._conn is not None:
                try:
                    self._conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
                except sqlite3.Error:
                    pass
                try:
                    self._conn.close()
                except sqlite3.Error:
                    pass
                self._conn = None

    @property
    def conn(self) -> sqlite3.Connection:
        with self._lock:
            if self._conn is None:
                self._conn = self._connect()
            return self._conn

    def _create_backup_file(self, conn: sqlite3.Connection, prefix: str = "backup") -> Path:
        self.backups_dir.mkdir(parents=True, exist_ok=True)
        filename = f"zoology_inventory_{prefix}_{_now_stamp()}.db"
        dest = self.backups_dir / filename
        counter = 1
        while dest.exists():
            dest = self.backups_dir / f"zoology_inventory_{prefix}_{_now_stamp()}_{counter}.db"
            counter += 1
        dst_conn = sqlite3.connect(str(dest))
        try:
            conn.backup(dst_conn)
        finally:
            dst_conn.close()
        return dest

    def _existing_columns(self, conn: sqlite3.Connection, table: str) -> set[str]:
        rows = conn.execute(f"PRAGMA table_info({table})").fetchall()
        return {str(r["name"]) for r in rows}

    def _init_schema(self, conn: sqlite3.Connection) -> None:
        with conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS schema_meta (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL,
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
                    created_by INTEGER,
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
                    availability_status TEXT NOT NULL DEFAULT 'Available',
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
                    maintenance_type TEXT NOT NULL DEFAULT 'Maintenance',
                    maintenance_date TEXT NOT NULL,
                    next_due_date TEXT,
                    performed_by TEXT,
                    cost REAL NOT NULL DEFAULT 0 CHECK (cost >= 0),
                    status TEXT NOT NULL DEFAULT 'Completed',
                    remarks TEXT,
                    issue_description TEXT,
                    action_taken TEXT,
                    recorded_by INTEGER,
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

                CREATE TABLE IF NOT EXISTS application_settings (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL,
                    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
                );
                """
            )

            # Safe non-destructive schema upgrades for existing databases
            item_cols = self._existing_columns(conn, "inventory_items")
            item_upgrades = {
                "sub_category": "TEXT",
                "brand": "TEXT",
                "model_number": "TEXT",
                "serial_number": "TEXT",
                "tracking_mode": "TEXT NOT NULL DEFAULT 'quantity'",
                "capacity": "TEXT",
                "issued_quantity": "REAL NOT NULL DEFAULT 0",
                "damaged_quantity": "REAL NOT NULL DEFAULT 0",
                "expired_quantity": "REAL NOT NULL DEFAULT 0",
                "consumed_quantity": "REAL NOT NULL DEFAULT 0",
                "min_stock_level": "REAL NOT NULL DEFAULT 0",
                "storage_location": "TEXT",
                "maintenance_status": "TEXT DEFAULT 'Not Required'",
                "last_maintenance_date": "TEXT",
                "next_maintenance_date": "TEXT",
                "description": "TEXT",
                "created_at": "TEXT",
            }
            for col_name, col_type in item_upgrades.items():
                if col_name not in item_cols:
                    conn.execute(f"ALTER TABLE inventory_items ADD COLUMN {col_name} {col_type}")

            maint_cols = self._existing_columns(conn, "equipment_maintenance")
            maint_upgrades = {
                "equipment_asset_id": "INTEGER",
                "next_due_date": "TEXT",
                "performed_by": "TEXT",
                "remarks": "TEXT",
                "issue_description": "TEXT",
                "action_taken": "TEXT",
                "recorded_by": "INTEGER",
                "created_at": "TEXT",
            }
            for col_name, col_type in maint_upgrades.items():
                if col_name not in maint_cols:
                    conn.execute(f"ALTER TABLE equipment_maintenance ADD COLUMN {col_name} {col_type}")

            # Indexes for fast low-RAM pagination, search & dashboard metrics
            conn.executescript(
                """
                CREATE INDEX IF NOT EXISTS idx_items_cat_arch ON inventory_items(category_id, is_archived, updated_at DESC);
                CREATE INDEX IF NOT EXISTS idx_items_name_nocase ON inventory_items(name COLLATE NOCASE);
                CREATE INDEX IF NOT EXISTS idx_items_code ON inventory_items(item_code);
                CREATE INDEX IF NOT EXISTS idx_items_condition ON inventory_items(condition_status, is_archived);
                CREATE INDEX IF NOT EXISTS idx_batches_item_expiry ON chemical_batches(inventory_item_id, expiry_date);
                CREATE INDEX IF NOT EXISTS idx_maint_item_date ON equipment_maintenance(inventory_item_id, maintenance_date DESC);
                CREATE INDEX IF NOT EXISTS idx_maint_status_due ON equipment_maintenance(status, next_due_date);
                """
            )

            # Seed required categories non-destructively
            for slug, name, short_name, desc, sort_order in INVENTORY_CATEGORIES:
                conn.execute(
                    """
                    INSERT OR IGNORE INTO categories (slug, name, short_name, description, sort_order)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (slug, name, short_name, desc, sort_order),
                )

            # Seed default settings non-destructively
            for k, v in DEFAULT_SETTINGS.items():
                conn.execute(
                    "INSERT OR IGNORE INTO application_settings (key, value) VALUES (?, ?)",
                    (k, v),
                )

            conn.execute(
                """
                INSERT INTO schema_meta (key, value, updated_at) VALUES ('schema_version', ?, datetime('now'))
                ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
                """,
                (SCHEMA_VERSION,),
            )

    def _category_id(self, conn: sqlite3.Connection, slug: str) -> int:
        if slug not in VALID_CATEGORY_SLUGS:
            raise DatabaseError("Invalid inventory category.")
        row = conn.execute("SELECT id FROM categories WHERE slug = ?", (slug,)).fetchone()
        if row is None:
            raise DatabaseError("Category not found.")
        return int(row["id"])

    def _generate_item_code(self, conn: sqlite3.Connection, slug: str) -> str:
        prefixes = {
            "equipment": "EQP",
            "chemicals": "CHM",
            "glassware": "GLS",
            "specimens": "SPC",
            "charts": "CHT",
        }
        prefix = prefixes.get(slug, "ITM")
        row = conn.execute(
            "SELECT COUNT(*) AS cnt FROM inventory_items WHERE item_code LIKE ?",
            (f"{prefix}-%",),
        ).fetchone()
        seq = int(row["cnt"] if row else 0) + 1
        while True:
            candidate = f"{prefix}-{seq:04d}"
            exists = conn.execute(
                "SELECT 1 FROM inventory_items WHERE item_code = ?", (candidate,)
            ).fetchone()
            if exists is None:
                return candidate
            seq += 1

    def get_setting(self, key: str, fallback: str = "") -> str:
        row = self.conn.execute(
            "SELECT value FROM application_settings WHERE key = ?", (key,)
        ).fetchone()
        return str(row["value"]) if row else fallback

    def get_settings(self) -> dict[str, str]:
        rows = self.conn.execute("SELECT key, value FROM application_settings").fetchall()
        out = dict(DEFAULT_SETTINGS)
        for r in rows:
            if str(r["key"]) in DEFAULT_SETTINGS:
                out[str(r["key"])] = str(r["value"])
        return out

    def save_settings(self, payload: dict[str, Any]) -> dict[str, str]:
        allowed = {"institution_name", "department_name", "near_expiry_days", "academic_year", "theme"}
        with self._lock, self.conn:
            for k in allowed:
                if k in payload and payload[k] is not None:
                    val = str(payload[k]).strip()
                    if k == "theme" and val not in ("light", "dark"):
                        raise DatabaseError("Theme must be 'light' or 'dark'.")
                    if k == "near_expiry_days":
                        try:
                            days = int(val)
                            if days < 1 or days > 365:
                                raise ValueError()
                            val = str(days)
                        except ValueError:
                            raise DatabaseError("Near-expiry alert days must be between 1 and 365.")
                    self.conn.execute(
                        """
                        INSERT INTO application_settings (key, value, updated_at)
                        VALUES (?, ?, datetime('now'))
                        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
                        """,
                        (k, val),
                    )
        return self.get_settings()

    # ==================== DASHBOARD ====================
    def get_dashboard(self) -> dict[str, Any]:
        today = _today_iso()
        near_days = int(self.get_setting("near_expiry_days", "60") or "60")
        near_date = (date.today() + timedelta(days=near_days)).isoformat()

        with self._lock:
            conn = self.conn
            cat_rows = conn.execute(
                """
                SELECT c.slug, c.short_name AS label, COUNT(i.id) AS item_count,
                       COALESCE(SUM(i.available_quantity), 0) AS total_qty
                FROM categories c
                LEFT JOIN inventory_items i
                    ON i.category_id = c.id AND i.is_archived = 0
                WHERE c.slug IN ('equipment', 'chemicals', 'glassware', 'specimens', 'charts')
                GROUP BY c.id
                ORDER BY c.sort_order ASC
                """
            ).fetchall()

            categories = [
                {
                    "slug": str(r["slug"]),
                    "label": str(r["label"]),
                    "item_count": int(r["item_count"]),
                    "total_qty": round(float(r["total_qty"]), 2),
                }
                for r in cat_rows
            ]

            totals_row = conn.execute(
                """
                SELECT COUNT(i.id) AS total_items,
                       COALESCE(SUM(i.available_quantity), 0) AS total_units,
                       SUM(CASE WHEN i.condition_status IN ('Damaged', 'Needs Repair') THEN 1 ELSE 0 END) AS damaged_items
                FROM inventory_items i
                JOIN categories c ON c.id = i.category_id
                WHERE i.is_archived = 0
                  AND c.slug IN ('equipment', 'chemicals', 'glassware', 'specimens', 'charts')
                """
            ).fetchone()

            expiring_row = conn.execute(
                """
                SELECT COUNT(DISTINCT b.inventory_item_id) AS cnt
                FROM chemical_batches b
                JOIN inventory_items i ON i.id = b.inventory_item_id
                WHERE i.is_archived = 0 AND b.is_archived = 0
                  AND b.expiry_date IS NOT NULL AND b.expiry_date != ''
                  AND b.expiry_date <= ?
                """,
                (near_date,),
            ).fetchone()

            maint_row = conn.execute(
                """
                SELECT
                    COUNT(*) AS total_records,
                    SUM(CASE WHEN status IN ('Pending', 'In Progress', 'Needs Repair') THEN 1 ELSE 0 END) AS pending_count,
                    SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) AS completed_count,
                    SUM(CASE WHEN status = 'Damaged' THEN 1 ELSE 0 END) AS damaged_count,
                    COALESCE(SUM(cost), 0) AS total_cost,
                    SUM(CASE WHEN next_due_date IS NOT NULL AND next_due_date != '' AND next_due_date <= ? AND status != 'Completed' THEN 1 ELSE 0 END) AS due_soon_count
                FROM equipment_maintenance m
                JOIN inventory_items i ON i.id = m.inventory_item_id
                WHERE i.is_archived = 0
                """,
                (today,),
            ).fetchone()

            recent_maint = conn.execute(
                """
                SELECT m.id, m.maintenance_date, m.status, m.cost,
                       COALESCE(NULLIF(m.issue_description, ''), m.remarks, m.maintenance_type) AS issue_description,
                       i.name AS item_name, i.item_code, c.short_name AS category_label
                FROM equipment_maintenance m
                JOIN inventory_items i ON i.id = m.inventory_item_id
                JOIN categories c ON c.id = i.category_id
                WHERE i.is_archived = 0
                ORDER BY m.maintenance_date DESC, m.id DESC
                LIMIT 6
                """
            ).fetchall()

            attention_items = conn.execute(
                """
                SELECT i.id, i.item_code, i.name, i.condition_status, i.storage_location,
                       c.slug AS category_slug, c.short_name AS category_label,
                       (SELECT MIN(b.expiry_date) FROM chemical_batches b
                        WHERE b.inventory_item_id = i.id AND b.is_archived = 0 AND b.expiry_date IS NOT NULL AND b.expiry_date != '') AS next_expiry
                FROM inventory_items i
                JOIN categories c ON c.id = i.category_id
                WHERE i.is_archived = 0
                  AND (
                    i.condition_status IN ('Damaged', 'Needs Repair')
                    OR EXISTS (
                        SELECT 1 FROM chemical_batches b
                        WHERE b.inventory_item_id = i.id AND b.is_archived = 0
                          AND b.expiry_date IS NOT NULL AND b.expiry_date != ''
                          AND b.expiry_date <= ?
                    )
                  )
                ORDER BY i.updated_at DESC
                LIMIT 6
                """,
                (near_date,),
            ).fetchall()

            return {
                "total_items": int(totals_row["total_items"] or 0),
                "total_units": round(float(totals_row["total_units"] or 0), 2),
                "damaged_items": int(totals_row["damaged_items"] or 0),
                "expiring_chemicals": int(expiring_row["cnt"] or 0),
                "near_expiry_days": near_days,
                "maintenance": {
                    "total_records": int(maint_row["total_records"] or 0),
                    "pending_count": int(maint_row["pending_count"] or 0),
                    "completed_count": int(maint_row["completed_count"] or 0),
                    "damaged_count": int(maint_row["damaged_count"] or 0),
                    "due_soon_count": int(maint_row["due_soon_count"] or 0),
                    "total_cost": round(float(maint_row["total_cost"] or 0), 2),
                },
                "categories": categories,
                "recent_maintenance": [dict(r) for r in recent_maint],
                "attention_items": [dict(r) for r in attention_items],
            }

    # ==================== INVENTORY CRUD ====================
    def list_items(
        self,
        category: str,
        search: str = "",
        status_filter: str = "all",
        page: int = 1,
        page_size: int = 12,
    ) -> dict[str, Any]:
        if category not in VALID_CATEGORY_SLUGS:
            raise DatabaseError("Unknown inventory category.")

        page = max(1, int(page or 1))
        page_size = max(5, min(100, int(page_size or 12)))
        offset = (page - 1) * page_size

        where = ["c.slug = ?", "i.is_archived = 0"]
        params: list[Any] = [category]

        q = (search or "").strip()
        if q:
            like = f"%{q}%"
            where.append(
                "(i.name LIKE ? OR i.item_code LIKE ? OR COALESCE(i.storage_location, '') LIKE ? "
                "OR COALESCE(i.capacity, '') LIKE ? OR COALESCE(s.specimen_type, '') LIKE ? "
                "OR COALESCE(em.subject, '') LIKE ?)"
            )
            params.extend([like, like, like, like, like, like])

        sf = (status_filter or "all").strip()
        if sf and sf != "all":
            if sf == "expiring":
                near_days = int(self.get_setting("near_expiry_days", "60") or "60")
                near_date = (date.today() + timedelta(days=near_days)).isoformat()
                where.append(
                    "EXISTS (SELECT 1 FROM chemical_batches b WHERE b.inventory_item_id = i.id "
                    "AND b.is_archived = 0 AND b.expiry_date IS NOT NULL AND b.expiry_date != '' AND b.expiry_date <= ?)"
                )
                params.append(near_date)
            else:
                where.append("i.condition_status = ?")
                params.append(sf)

        where_sql = " AND ".join(where)
        base_from = """
            FROM inventory_items i
            JOIN categories c ON c.id = i.category_id
            LEFT JOIN specimens s ON s.inventory_item_id = i.id
            LEFT JOIN educational_materials em ON em.inventory_item_id = i.id
        """

        with self._lock:
            total = int(
                self.conn.execute(f"SELECT COUNT(*) AS cnt {base_from} WHERE {where_sql}", params).fetchone()["cnt"]
            )
            rows = self.conn.execute(
                f"""
                SELECT i.id, i.item_code, c.slug AS category_slug, c.short_name AS category_label,
                       i.name, i.available_quantity AS quantity, i.unit, i.capacity,
                       i.storage_location, i.condition_status, i.maintenance_status,
                       i.next_maintenance_date, i.updated_at,
                       s.specimen_type,
                       em.subject AS chart_subject,
                       (SELECT MIN(b.expiry_date) FROM chemical_batches b
                        WHERE b.inventory_item_id = i.id AND b.is_archived = 0
                          AND b.expiry_date IS NOT NULL AND b.expiry_date != '') AS expiry_date,
                       (SELECT COUNT(*) FROM equipment_maintenance m
                        WHERE m.inventory_item_id = i.id) AS maintenance_count
                {base_from}
                WHERE {where_sql}
                ORDER BY i.updated_at DESC, i.id DESC
                LIMIT ? OFFSET ?
                """,
                [*params, page_size, offset],
            ).fetchall()

        total_pages = max(1, (total + page_size - 1) // page_size)
        return {
            "items": [dict(r) for r in rows],
            "total": total,
            "page": min(page, total_pages),
            "page_size": page_size,
            "total_pages": total_pages,
        }

    def get_item(self, item_id: int) -> dict[str, Any]:
        with self._lock:
            row = self.conn.execute(
                """
                SELECT i.id, i.item_code, c.slug AS category_slug, c.short_name AS category_label,
                       i.name, i.available_quantity AS quantity, i.unit, i.capacity,
                       i.storage_location, i.condition_status, i.maintenance_status,
                       i.last_maintenance_date, i.next_maintenance_date,
                       s.specimen_type, em.subject AS chart_subject,
                       (SELECT MIN(b.expiry_date) FROM chemical_batches b
                        WHERE b.inventory_item_id = i.id AND b.is_archived = 0
                          AND b.expiry_date IS NOT NULL AND b.expiry_date != '') AS expiry_date
                FROM inventory_items i
                JOIN categories c ON c.id = i.category_id
                LEFT JOIN specimens s ON s.inventory_item_id = i.id
                LEFT JOIN educational_materials em ON em.inventory_item_id = i.id
                WHERE i.id = ? AND i.is_archived = 0
                """,
                (int(item_id),),
            ).fetchone()
            if row is None:
                raise DatabaseError("Inventory record not found.")

            history = self.conn.execute(
                """
                SELECT id, maintenance_date, next_due_date, status, cost,
                       COALESCE(NULLIF(issue_description, ''), remarks, maintenance_type) AS issue_description,
                       COALESCE(NULLIF(action_taken, ''), remarks, '') AS action_taken
                FROM equipment_maintenance
                WHERE inventory_item_id = ?
                ORDER BY maintenance_date DESC, id DESC
                """,
                (int(item_id),),
            ).fetchall()

        data = dict(row)
        data["maintenance_history"] = [dict(h) for h in history]
        return data

    def save_item(self, payload: dict[str, Any]) -> dict[str, Any]:
        category = str(payload.get("category_slug") or "").strip().lower()
        name = str(payload.get("name") or "").strip()
        item_id = payload.get("id")
        editing_id = int(item_id) if item_id not in (None, "", 0, "0") else None

        if category not in VALID_CATEGORY_SLUGS:
            raise DatabaseError("Please select a valid category.")
        if not name:
            raise DatabaseError("Item name is required.")
        if len(name) > 160:
            raise DatabaseError("Item name is too long (max 160 characters).")

        try:
            qty = float(payload.get("quantity", 0))
            if qty < 0:
                raise ValueError()
        except (TypeError, ValueError):
            raise DatabaseError("Quantity must be a valid non-negative number.")

        default_units = {
            "equipment": "Units",
            "chemicals": "mL",
            "glassware": "Pieces",
            "specimens": "Jars",
            "charts": "Pieces",
        }
        unit = str(payload.get("unit") or default_units[category]).strip() or default_units[category]
        capacity = str(payload.get("capacity") or "").strip() or None
        location = str(payload.get("storage_location") or "").strip() or None
        condition = str(payload.get("condition_status") or "Good").strip() or "Good"
        expiry_date = str(payload.get("expiry_date") or "").strip() or None
        specimen_type = str(payload.get("specimen_type") or "").strip() or None
        chart_subject = str(payload.get("chart_subject") or "").strip() or None

        if category == "glassware" and not capacity:
            raise DatabaseError("Size / capacity is required for glassware.")
        if category == "specimens" and not specimen_type:
            raise DatabaseError("Specimen type is required.")
        if category == "charts" and not chart_subject:
            raise DatabaseError("Subject / category is required for charts.")

        with self._lock, self.conn:
            conn = self.conn
            cat_id = self._category_id(conn, category)

            # Duplicate prevention (case-insensitive within category + distinguishing field)
            dup_query = """
                SELECT i.id FROM inventory_items i
                LEFT JOIN specimens s ON s.inventory_item_id = i.id
                LEFT JOIN educational_materials em ON em.inventory_item_id = i.id
                WHERE i.category_id = ? AND i.is_archived = 0
                  AND LOWER(TRIM(i.name)) = LOWER(TRIM(?))
                  AND COALESCE(LOWER(TRIM(i.capacity)), '') = COALESCE(LOWER(TRIM(?)), '')
                  AND COALESCE(LOWER(TRIM(s.specimen_type)), '') = COALESCE(LOWER(TRIM(?)), '')
                  AND COALESCE(LOWER(TRIM(em.subject)), '') = COALESCE(LOWER(TRIM(?)), '')
            """
            dup_params: list[Any] = [cat_id, name, capacity, specimen_type, chart_subject]
            if editing_id is not None:
                dup_query += " AND i.id != ?"
                dup_params.append(editing_id)
            if conn.execute(dup_query, dup_params).fetchone() is not None:
                raise DatabaseError(f'A record named "{name}" already exists in this category.')

            if editing_id is not None:
                existing = conn.execute(
                    "SELECT id, item_code, total_quantity, issued_quantity, damaged_quantity, consumed_quantity, expired_quantity "
                    "FROM inventory_items WHERE id = ? AND is_archived = 0",
                    (editing_id,),
                ).fetchone()
                if existing is None:
                    raise DatabaseError("Record not found for update.")

                other_qty = (
                    float(existing["issued_quantity"])
                    + float(existing["damaged_quantity"])
                    + float(existing["consumed_quantity"])
                    + float(existing["expired_quantity"])
                )
                new_total = qty + other_qty
                conn.execute(
                    """
                    UPDATE inventory_items
                    SET name = ?, unit = ?, capacity = ?, storage_location = ?,
                        condition_status = ?, available_quantity = ?, total_quantity = ?,
                        updated_at = datetime('now')
                    WHERE id = ?
                    """,
                    (name, unit, capacity, location, condition, qty, new_total, editing_id),
                )
                saved_id = editing_id
            else:
                code = self._generate_item_code(conn, category)
                cur = conn.execute(
                    """
                    INSERT INTO inventory_items (
                        item_code, category_id, name, unit, capacity,
                        total_quantity, available_quantity, storage_location, condition_status
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (code, cat_id, name, unit, capacity, qty, qty, location, condition),
                )
                saved_id = int(cur.lastrowid)

            # Sync category-specific detail tables cleanly
            if category == "chemicals":
                if expiry_date is not None:
                    existing_batch = conn.execute(
                        "SELECT id FROM chemical_batches WHERE inventory_item_id = ? AND is_archived = 0 ORDER BY id ASC LIMIT 1",
                        (saved_id,),
                    ).fetchone()
                    if existing_batch is not None:
                        conn.execute(
                            """
                            UPDATE chemical_batches
                            SET expiry_date = ?, quantity_available = ?, unit = ?, storage_location = ?, updated_at = datetime('now')
                            WHERE id = ?
                            """,
                            (expiry_date, qty, unit, location, int(existing_batch["id"])),
                        )
                    else:
                        conn.execute(
                            """
                            INSERT INTO chemical_batches (
                                inventory_item_id, batch_number, quantity_received, quantity_available,
                                unit, expiry_date, storage_location
                            ) VALUES (?, ?, ?, ?, ?, ?, ?)
                            """,
                            (saved_id, f"BATCH-{_today_iso().replace('-', '')}", qty, qty, unit, expiry_date, location),
                        )
            elif category == "specimens":
                conn.execute(
                    """
                    INSERT INTO specimens (inventory_item_id, specimen_type, updated_at)
                    VALUES (?, ?, datetime('now'))
                    ON CONFLICT(inventory_item_id) DO UPDATE SET
                        specimen_type = excluded.specimen_type,
                        updated_at = datetime('now')
                    """,
                    (saved_id, specimen_type),
                )
            elif category == "charts":
                conn.execute(
                    """
                    INSERT INTO educational_materials (inventory_item_id, subject, material_type, updated_at)
                    VALUES (?, ?, 'Wall Chart', datetime('now'))
                    ON CONFLICT(inventory_item_id) DO UPDATE SET
                        subject = excluded.subject,
                        updated_at = datetime('now')
                    """,
                    (saved_id, chart_subject),
                )

        return self.get_item(saved_id)

    def delete_item(self, item_id: int) -> None:
        with self._lock, self.conn:
            row = self.conn.execute(
                "SELECT id FROM inventory_items WHERE id = ? AND is_archived = 0", (int(item_id),)
            ).fetchone()
            if row is None:
                raise DatabaseError("Inventory record not found.")
            # Soft-archive preserves audit & maintenance history safely
            self.conn.execute(
                "UPDATE inventory_items SET is_archived = 1, updated_at = datetime('now') WHERE id = ?",
                (int(item_id),),
            )

    def list_item_options(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self.conn.execute(
                """
                SELECT i.id, i.item_code, i.name, c.slug AS category_slug, c.short_name AS category_label,
                       i.condition_status
                FROM inventory_items i
                JOIN categories c ON c.id = i.category_id
                WHERE i.is_archived = 0
                  AND c.slug IN ('equipment', 'chemicals', 'glassware', 'specimens', 'charts')
                ORDER BY c.sort_order ASC, i.name COLLATE NOCASE ASC
                """
            ).fetchall()
            return [dict(r) for r in rows]

    # ==================== MAINTENANCE MANAGEMENT ====================
    def list_maintenance(
        self,
        search: str = "",
        status_filter: str = "all",
        item_id: int | None = None,
        page: int = 1,
        page_size: int = 12,
    ) -> dict[str, Any]:
        page = max(1, int(page or 1))
        page_size = max(5, min(100, int(page_size or 12)))
        offset = (page - 1) * page_size

        where = ["i.is_archived = 0"]
        params: list[Any] = []

        if item_id not in (None, "", 0, "0"):
            where.append("m.inventory_item_id = ?")
            params.append(int(item_id))

        sf = (status_filter or "all").strip()
        if sf and sf != "all":
            where.append("m.status = ?")
            params.append(sf)

        q = (search or "").strip()
        if q:
            like = f"%{q}%"
            where.append(
                "(i.name LIKE ? OR i.item_code LIKE ? OR COALESCE(m.issue_description, '') LIKE ? "
                "OR COALESCE(m.action_taken, '') LIKE ? OR COALESCE(m.remarks, '') LIKE ?)"
            )
            params.extend([like, like, like, like, like])

        where_sql = " AND ".join(where)
        base_from = """
            FROM equipment_maintenance m
            JOIN inventory_items i ON i.id = m.inventory_item_id
            JOIN categories c ON c.id = i.category_id
        """

        with self._lock:
            total = int(
                self.conn.execute(f"SELECT COUNT(*) AS cnt {base_from} WHERE {where_sql}", params).fetchone()["cnt"]
            )
            stats_row = self.conn.execute(
                """
                SELECT
                    COUNT(*) AS total_count,
                    SUM(CASE WHEN m.status = 'Pending' THEN 1 ELSE 0 END) AS pending_count,
                    SUM(CASE WHEN m.status = 'In Progress' THEN 1 ELSE 0 END) AS in_progress_count,
                    SUM(CASE WHEN m.status = 'Completed' THEN 1 ELSE 0 END) AS completed_count,
                    SUM(CASE WHEN m.status = 'Damaged' THEN 1 ELSE 0 END) AS damaged_count,
                    COALESCE(SUM(m.cost), 0) AS total_cost
                FROM equipment_maintenance m
                JOIN inventory_items i ON i.id = m.inventory_item_id
                WHERE i.is_archived = 0
                """
            ).fetchone()
            rows = self.conn.execute(
                f"""
                SELECT m.id, m.inventory_item_id, i.item_code, i.name AS item_name,
                       c.short_name AS category_label, c.slug AS category_slug,
                       m.maintenance_date, m.next_due_date, m.status, m.cost,
                       COALESCE(NULLIF(m.issue_description, ''), m.remarks, m.maintenance_type) AS issue_description,
                       COALESCE(NULLIF(m.action_taken, ''), '') AS action_taken
                {base_from}
                WHERE {where_sql}
                ORDER BY m.maintenance_date DESC, m.id DESC
                LIMIT ? OFFSET ?
                """,
                [*params, page_size, offset],
            ).fetchall()

        total_pages = max(1, (total + page_size - 1) // page_size)
        return {
            "records": [dict(r) for r in rows],
            "total": total,
            "page": min(page, total_pages),
            "page_size": page_size,
            "total_pages": total_pages,
            "stats": {
                "total_count": int(stats_row["total_count"] or 0),
                "pending_count": int(stats_row["pending_count"] or 0),
                "in_progress_count": int(stats_row["in_progress_count"] or 0),
                "completed_count": int(stats_row["completed_count"] or 0),
                "damaged_count": int(stats_row["damaged_count"] or 0),
                "total_cost": round(float(stats_row["total_cost"] or 0), 2),
            },
        }

    def save_maintenance(self, payload: dict[str, Any]) -> dict[str, Any]:
        maint_id = payload.get("id")
        editing_id = int(maint_id) if maint_id not in (None, "", 0, "0") else None

        try:
            item_id = int(payload.get("inventory_item_id"))
        except (TypeError, ValueError):
            raise DatabaseError("Please select an inventory item.")

        maint_date = str(payload.get("maintenance_date") or _today_iso()).strip()
        issue_desc = str(payload.get("issue_description") or "").strip()
        action_taken = str(payload.get("action_taken") or "").strip()
        next_due = str(payload.get("next_due_date") or "").strip() or None
        status = str(payload.get("status") or "Pending").strip()
        valid_statuses = {"Pending", "In Progress", "Completed", "Damaged"}
        if status not in valid_statuses:
            raise DatabaseError("Invalid maintenance status.")

        if not issue_desc:
            raise DatabaseError("Issue description is required.")
        if not action_taken and status == "Completed":
            raise DatabaseError("Please describe the action taken for completed maintenance.")

        raw_cost = payload.get("cost", 0)
        try:
            cost = float(raw_cost) if raw_cost not in (None, "") else 0.0
            if cost < 0:
                raise ValueError()
        except (TypeError, ValueError):
            raise DatabaseError("Cost must be a valid non-negative number.")

        with self._lock, self.conn:
            conn = self.conn
            item = conn.execute(
                "SELECT id, condition_status FROM inventory_items WHERE id = ? AND is_archived = 0",
                (item_id,),
            ).fetchone()
            if item is None:
                raise DatabaseError("Selected inventory item does not exist.")

            # Prevent duplicate accidental log on create
            if editing_id is None:
                dup = conn.execute(
                    """
                    SELECT id FROM equipment_maintenance
                    WHERE inventory_item_id = ? AND maintenance_date = ?
                      AND LOWER(TRIM(COALESCE(issue_description, ''))) = LOWER(TRIM(?))
                      AND status = ?
                    """,
                    (item_id, maint_date, issue_desc, status),
                ).fetchone()
                if dup is not None:
                    raise DatabaseError("An identical maintenance record already exists for this item and date.")

                cur = conn.execute(
                    """
                    INSERT INTO equipment_maintenance (
                        inventory_item_id, maintenance_type, maintenance_date, next_due_date,
                        cost, status, remarks, issue_description, action_taken
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (item_id, status, maint_date, next_due, cost, status, issue_desc, issue_desc, action_taken),
                )
                saved_id = int(cur.lastrowid)
            else:
                existing = conn.execute(
                    "SELECT id FROM equipment_maintenance WHERE id = ?", (editing_id,)
                ).fetchone()
                if existing is None:
                    raise DatabaseError("Maintenance record not found.")
                conn.execute(
                    """
                    UPDATE equipment_maintenance
                    SET inventory_item_id = ?, maintenance_type = ?, maintenance_date = ?,
                        next_due_date = ?, cost = ?, status = ?, remarks = ?,
                        issue_description = ?, action_taken = ?
                    WHERE id = ?
                    """,
                    (item_id, status, maint_date, next_due, cost, status, issue_desc, issue_desc, action_taken, editing_id),
                )
                saved_id = editing_id

            # Automatically synchronize item maintenance & condition status
            if status == "Damaged":
                new_cond = "Damaged"
                maint_state = "Needs Repair"
            elif status in ("Pending", "In Progress"):
                new_cond = "Needs Repair" if item["condition_status"] == "Good" else str(item["condition_status"])
                maint_state = status
            else:
                # Completed: check if any other open damaged/pending records exist
                open_row = conn.execute(
                    """
                    SELECT COUNT(*) AS cnt FROM equipment_maintenance
                    WHERE inventory_item_id = ? AND status IN ('Pending', 'In Progress', 'Damaged')
                    """,
                    (item_id,),
                ).fetchone()
                if int(open_row["cnt"]) == 0:
                    new_cond = "Good" if item["condition_status"] in ("Needs Repair", "Damaged") else str(item["condition_status"])
                    maint_state = "Completed"
                else:
                    new_cond = str(item["condition_status"])
                    maint_state = "Pending"

            conn.execute(
                """
                UPDATE inventory_items
                SET condition_status = ?, maintenance_status = ?,
                    last_maintenance_date = ?, next_maintenance_date = COALESCE(?, next_maintenance_date),
                    updated_at = datetime('now')
                WHERE id = ?
                """,
                (new_cond, maint_state, maint_date, next_due, item_id),
            )

            saved = conn.execute(
                """
                SELECT m.id, m.inventory_item_id, i.item_code, i.name AS item_name,
                       c.short_name AS category_label, c.slug AS category_slug,
                       m.maintenance_date, m.next_due_date, m.status, m.cost,
                       m.issue_description, m.action_taken
                FROM equipment_maintenance m
                JOIN inventory_items i ON i.id = m.inventory_item_id
                JOIN categories c ON c.id = i.category_id
                WHERE m.id = ?
                """,
                (saved_id,),
            ).fetchone()
            return dict(saved)

    def delete_maintenance(self, maint_id: int) -> None:
        with self._lock, self.conn:
            cur = self.conn.execute("DELETE FROM equipment_maintenance WHERE id = ?", (int(maint_id),))
            if cur.rowcount == 0:
                raise DatabaseError("Maintenance record not found.")

    # ==================== BACKUP, RESTORE & CSV EXPORT ====================
    def list_backups(self) -> list[dict[str, Any]]:
        self.backups_dir.mkdir(parents=True, exist_ok=True)
        files = []
        for p in sorted(self.backups_dir.glob("*.db"), key=lambda x: x.stat().st_mtime, reverse=True):
            stat = p.stat()
            files.append(
                {
                    "filename": p.name,
                    "size_bytes": stat.st_size,
                    "created_at": datetime.fromtimestamp(stat.st_mtime).isoformat(timespec="seconds"),
                }
            )
        return files

    def create_backup(self) -> dict[str, Any]:
        with self._lock:
            dest = self._create_backup_file(self.conn, prefix="manual")
            stat = dest.stat()
            return {
                "filename": dest.name,
                "size_bytes": stat.st_size,
                "path": str(dest),
                "message": f"Backup created: {dest.name}",
            }

    def validate_backup_file(self, path: Path) -> None:
        if not path.exists() or path.stat().st_size < 100:
            raise DatabaseError("Invalid backup file.")
        with path.open("rb") as f:
            header = f.read(16)
        if header != SQLITE_MAGIC:
            raise DatabaseError("Selected file is not a valid backup database.")
        chk = sqlite3.connect(str(path))
        try:
            tables = {
                str(r[0])
                for r in chk.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
            }
            if "inventory_items" not in tables or "categories" not in tables:
                raise DatabaseError("Backup file does not contain Zoology inventory tables.")
        except sqlite3.Error:
            raise DatabaseError("Backup file appears corrupted and cannot be restored.")
        finally:
            chk.close()

    def restore_backup(self, filename: str) -> dict[str, Any]:
        safe_name = Path(filename).name
        target = (self.backups_dir / safe_name).resolve()
        if not str(target).startswith(str(self.backups_dir.resolve())) or not target.exists():
            raise DatabaseError("Backup file not found.")

        self.validate_backup_file(target)

        with self._lock:
            safety = self._create_backup_file(self.conn, prefix="pre_restore_safety")
            self.close()
            for suffix in ("-wal", "-shm"):
                sidecar = Path(str(self.db_path) + suffix)
                if sidecar.exists():
                    sidecar.unlink()
            shutil.copy2(str(target), str(self.db_path))
            self._open_and_migrate()

        return {
            "message": f"Database restored from {safe_name}. Safety backup saved as {safety.name}.",
            "safety_backup": safety.name,
        }

    def generate_csv(self, scope: str = "inventory") -> tuple[str, str]:
        buf = io.StringIO()
        writer = csv.writer(buf)
        stamp = _now_stamp()

        with self._lock:
            if scope == "maintenance":
                writer.writerow(["ID", "Item Code", "Item Name", "Category", "Date", "Issue Description", "Action Taken", "Cost", "Next Due Date", "Status"])
                rows = self.conn.execute(
                    """
                    SELECT m.id, i.item_code, i.name, c.short_name, m.maintenance_date,
                           COALESCE(NULLIF(m.issue_description, ''), m.remarks, m.maintenance_type),
                           COALESCE(NULLIF(m.action_taken, ''), ''),
                           m.cost, COALESCE(m.next_due_date, ''), m.status
                    FROM equipment_maintenance m
                    JOIN inventory_items i ON i.id = m.inventory_item_id
                    JOIN categories c ON c.id = i.category_id
                    WHERE i.is_archived = 0
                    ORDER BY m.maintenance_date DESC, m.id DESC
                    """
                ).fetchall()
                for r in rows:
                    writer.writerow(list(r))
                filename = f"zoology_maintenance_{stamp}.csv"
            else:
                writer.writerow(["Code", "Category", "Name", "Capacity / Type / Subject", "Quantity", "Unit", "Condition", "Expiry Date", "Location"])
                rows = self.conn.execute(
                    """
                    SELECT i.item_code, c.short_name, i.name,
                           COALESCE(NULLIF(i.capacity, ''), NULLIF(s.specimen_type, ''), NULLIF(em.subject, ''), ''),
                           i.available_quantity, i.unit, i.condition_status,
                           COALESCE((SELECT MIN(b.expiry_date) FROM chemical_batches b WHERE b.inventory_item_id = i.id AND b.is_archived = 0), ''),
                           COALESCE(i.storage_location, '')
                    FROM inventory_items i
                    JOIN categories c ON c.id = i.category_id
                    LEFT JOIN specimens s ON s.inventory_item_id = i.id
                    LEFT JOIN educational_materials em ON em.inventory_item_id = i.id
                    WHERE i.is_archived = 0
                      AND c.slug IN ('equipment', 'chemicals', 'glassware', 'specimens', 'charts')
                    ORDER BY c.sort_order ASC, i.name COLLATE NOCASE ASC
                    """
                ).fetchall()
                for r in rows:
                    writer.writerow(list(r))
                filename = f"zoology_inventory_{stamp}.csv"

        return filename, buf.getvalue()
