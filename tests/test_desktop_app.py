"""Automated tests for Zoology Lab Inventory lightweight desktop app.

Covers authentication, lockout, session security, RBAC, Recycle Bin,
legacy migration backup safety, inventory CRUD, maintenance sync,
backup/restore validation, CSV export, and pagination.
"""

from __future__ import annotations

import os
import sqlite3
import tempfile
import unittest
from pathlib import Path

from desktop_app.api import LabInventoryAPI
from desktop_app.database import LabDatabase


class TestDesktopInventoryApp(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.data_dir = Path(self._tmp.name)
        os.environ["ZOOLOGY_DATA_DIR"] = str(self.data_dir)
        self.db_path = self.data_dir / "zoology_inventory.db"
        self.backups_dir = self.data_dir / "backups"
        self.db = LabDatabase(db_path=self.db_path, backups_dir=self.backups_dir)
        self.api = LabInventoryAPI(self.db)

        # Complete secure first-run Super Admin setup for tests
        boot = self.api.bootstrap_super_admin("Dr. Admin", "admin", "AdminPass123", True)
        self.assertTrue(boot["ok"], boot)
        self.admin_token = boot["data"]["token"]
        self.admin_user = boot["data"]["user"]

    def tearDown(self) -> None:
        self.db.close()
        os.environ.pop("ZOOLOGY_DATA_DIR", None)
        self._tmp.cleanup()

    def _create_staff(self, username: str = "staff1", password: str = "StaffPass123") -> str:
        res = self.api.create_user(
            self.admin_token,
            {"full_name": "Lab Staff One", "username": username, "password": password, "role": "staff"},
        )
        self.assertTrue(res["ok"], res)
        login = self.api.login(username, password, False)
        self.assertTrue(login["ok"], login)
        return login["data"]["token"]

    # ==================== AUTHENTICATION & SECURITY TESTS ====================
    def test_01_login_success_and_wrong_password_rejection(self) -> None:
        # Cannot re-run first-time setup once claimed
        re_boot = self.api.bootstrap_super_admin("Rogue", "rogue", "RoguePass123", False)
        self.assertFalse(re_boot["ok"])

        # Correct credentials succeed and never leak password_hash
        ok_res = self.api.login("admin", "AdminPass123", True)
        self.assertTrue(ok_res["ok"])
        self.assertNotIn("password_hash", ok_res["data"]["user"])
        self.assertNotIn("password_hash", str(ok_res))

        # Remembered username is stored without password
        status = self.api.get_auth_status()["data"]
        self.assertEqual(status["remembered_username"], "admin")
        self.assertFalse(status["needs_setup"])

        # Wrong password rejected
        bad = self.api.login("admin", "WrongPass999", False)
        self.assertFalse(bad["ok"])
        self.assertIn("attempt(s) remaining", bad["error"])

    def test_02_account_lockout_after_repeated_failed_attempts(self) -> None:
        self._create_staff("lockuser", "ValidPass123")
        for _ in range(4):
            r = self.api.login("lockuser", "BadPass123", False)
            self.assertFalse(r["ok"])
        # 5th failed attempt triggers temporary lockout
        fifth = self.api.login("lockuser", "BadPass123", False)
        self.assertFalse(fifth["ok"])
        self.assertIn("locked", fifth["error"].lower())

        # Even correct password is rejected while locked
        blocked = self.api.login("lockuser", "ValidPass123", False)
        self.assertFalse(blocked["ok"])
        self.assertIn("locked", blocked["error"].lower())

        # Admin password reset clears lockout immediately
        users = self.api.list_users(self.admin_token)["data"]
        uid = next(u["id"] for u in users if u["username"] == "lockuser")
        reset = self.api.reset_user_password(self.admin_token, uid, "NewValidPass456")
        self.assertTrue(reset["ok"])
        unlocked = self.api.login("lockuser", "NewValidPass456", False)
        self.assertTrue(unlocked["ok"])

    def test_03_unauthorized_access_and_logout_protection(self) -> None:
        # Unauthenticated calls fail on backend
        self.assertFalse(self.api.get_dashboard(None)["ok"])
        self.assertFalse(self.api.list_items("", "equipment")["ok"])
        self.assertFalse(self.api.list_recycle_bin("invalid-token")["ok"])
        self.assertFalse(self.api.list_users(None)["ok"])

        # Logout revokes the token immediately
        login = self.api.login("admin", "AdminPass123", False)
        tok = login["data"]["token"]
        self.assertTrue(self.api.get_current_user(tok)["ok"])
        self.assertTrue(self.api.logout(tok)["ok"])
        after = self.api.get_dashboard(tok)
        self.assertFalse(after["ok"])
        self.assertEqual(after["code"], "AUTH_REQUIRED")

    def test_04_admin_and_staff_permission_separation(self) -> None:
        staff_tok = self._create_staff("staff_perm", "StaffPass123")

        # Staff can read dashboard, add & edit inventory, add maintenance
        self.assertTrue(self.api.get_dashboard(staff_tok)["ok"])
        add = self.api.save_item(
            staff_tok,
            {"category_slug": "equipment", "name": "Hand Lens", "quantity": 5, "condition_status": "Good"},
        )
        self.assertTrue(add["ok"])
        item_id = add["data"]["id"]

        maint = self.api.save_maintenance(
            staff_tok,
            {
                "inventory_item_id": item_id,
                "issue_description": "Handle loose",
                "status": "Pending",
            },
        )
        self.assertTrue(maint["ok"])

        # Staff can move record to Recycle Bin, but CANNOT view/restore/purge Recycle Bin
        del_res = self.api.delete_item(staff_tok, item_id)
        self.assertTrue(del_res["ok"])
        self.assertFalse(self.api.list_recycle_bin(staff_tok)["ok"])

        admin_bin = self.api.list_recycle_bin(self.admin_token)["data"]["records"]
        self.assertEqual(len(admin_bin), 1)
        bin_id = admin_bin[0]["id"]

        self.assertFalse(self.api.restore_recycle_item(staff_tok, bin_id)["ok"])
        self.assertFalse(self.api.permanent_delete_recycle_item(staff_tok, bin_id)["ok"])
        self.assertFalse(self.api.empty_recycle_bin(staff_tok)["ok"])

        # Staff cannot manage users, audit logs, backups, exports, or department settings
        self.assertFalse(self.api.list_users(staff_tok)["ok"])
        self.assertFalse(self.api.create_user(staff_tok, {"full_name": "X", "username": "xuser", "password": "Password123", "role": "staff"})["ok"])
        self.assertFalse(self.api.list_audit_logs(staff_tok)["ok"])
        self.assertFalse(self.api.create_backup(staff_tok)["ok"])
        self.assertFalse(self.api.export_csv(staff_tok, "inventory")["ok"])
        self.assertFalse(self.api.save_settings(staff_tok, {"institution_name": "Hacked"})["ok"])

        # Staff CAN change their own theme preference and own password
        self.assertTrue(self.api.save_settings(staff_tok, {"theme": "dark"})["ok"])
        self.assertTrue(self.api.change_own_password(staff_tok, "StaffPass123", "StaffPass999")["ok"])
        self.assertFalse(self.api.login("staff_perm", "StaffPass123", False)["ok"])
        self.assertTrue(self.api.login("staff_perm", "StaffPass999", False)["ok"])

    def test_05_password_hash_is_salted_and_never_plaintext(self) -> None:
        self._create_staff("user_a", "SamePass123")
        self._create_staff("user_b", "SamePass123")
        rows = self.db.conn.execute("SELECT username, password_hash FROM users WHERE username IN ('user_a', 'user_b')").fetchall()
        hashes = {r["username"]: r["password_hash"] for r in rows}
        self.assertTrue(hashes["user_a"].startswith("scrypt$"))
        self.assertNotIn("SamePass123", hashes["user_a"])
        self.assertNotEqual(hashes["user_a"], hashes["user_b"])

    # ==================== RECYCLE BIN TESTS ====================
    def test_06_recycle_bin_delete_filter_restore_and_purge(self) -> None:
        # Create item + linked maintenance record
        eq = self.api.save_item(
            self.admin_token,
            {"category_slug": "equipment", "name": "Compound Microscope", "quantity": 4, "condition_status": "Good"},
        )["data"]
        m = self.api.save_maintenance(
            self.admin_token,
            {
                "inventory_item_id": eq["id"],
                "issue_description": "Mirror dust",
                "action_taken": "Cleaned mirror",
                "status": "Completed",
                "cost": 250,
            },
        )["data"]

        # Delete maintenance first -> appears in Recycle Bin, hidden from active list
        self.assertTrue(self.api.delete_maintenance(self.admin_token, m["id"])["ok"])
        self.assertEqual(self.api.list_maintenance(self.admin_token)["data"]["total"], 0)

        # Delete parent equipment -> both appear in Recycle Bin
        self.assertTrue(self.api.delete_item(self.admin_token, eq["id"])["ok"])
        self.assertEqual(self.api.list_items(self.admin_token, "equipment")["data"]["total"], 0)

        bin_all = self.api.list_recycle_bin(self.admin_token)["data"]
        self.assertEqual(bin_all["total_all"], 2)

        # Filter by category
        bin_eq = self.api.list_recycle_bin(self.admin_token, category="equipment")["data"]
        self.assertEqual(bin_eq["total"], 1)
        eq_bin_id = bin_eq["records"][0]["id"]
        bin_maint = self.api.list_recycle_bin(self.admin_token, category="maintenance")["data"]
        self.assertEqual(bin_maint["total"], 1)
        maint_bin_id = bin_maint["records"][0]["id"]

        # Cannot restore child maintenance while parent item is still deleted
        child_restore = self.api.restore_recycle_item(self.admin_token, maint_bin_id)
        self.assertFalse(child_restore["ok"])
        self.assertIn("parent", child_restore["error"].lower())

        # Restore parent equipment, then restore child maintenance -> full history intact
        self.assertTrue(self.api.restore_recycle_item(self.admin_token, eq_bin_id)["ok"])
        self.assertTrue(self.api.restore_recycle_item(self.admin_token, maint_bin_id)["ok"])
        restored = self.api.get_item(self.admin_token, eq["id"])["data"]
        self.assertEqual(len(restored["maintenance_history"]), 1)
        self.assertEqual(restored["maintenance_history"][0]["issue_description"], "Mirror dust")

        # Duplicate conflict prevents restoring a duplicate
        self.api.delete_item(self.admin_token, eq["id"])
        self.api.save_item(
            self.admin_token,
            {"category_slug": "equipment", "name": "Compound Microscope", "quantity": 1, "condition_status": "Good"},
        )
        dup_bin_id = self.api.list_recycle_bin(self.admin_token, category="equipment")["data"]["records"][0]["id"]
        self.assertFalse(self.api.restore_recycle_item(self.admin_token, dup_bin_id)["ok"])

        # Permanent delete removes record from Recycle Bin & DB while preserving audit log
        self.assertTrue(self.api.permanent_delete_recycle_item(self.admin_token, dup_bin_id)["ok"])
        self.assertEqual(self.api.list_recycle_bin(self.admin_token)["data"]["total_all"], 0)
        logs = self.api.list_audit_logs(self.admin_token, 20)["data"]
        self.assertTrue(any(l["action"] == "permanent_delete" for l in logs))

    def test_07_empty_recycle_bin_and_persistence_across_restart(self) -> None:
        ch = self.api.save_item(
            self.admin_token,
            {"category_slug": "chemicals", "name": "Acetone", "quantity": 500, "unit": "mL"},
        )["data"]
        gl = self.api.save_item(
            self.admin_token,
            {"category_slug": "glassware", "name": "Flask", "capacity": "500 mL", "quantity": 3, "condition_status": "Good"},
        )["data"]
        self.api.delete_item(self.admin_token, ch["id"])
        self.api.delete_item(self.admin_token, gl["id"])

        # Close and reopen DB to simulate full app restart
        self.db.close()
        self.db = LabDatabase(db_path=self.db_path, backups_dir=self.backups_dir)
        self.api = LabInventoryAPI(self.db)

        relogin = self.api.login("admin", "AdminPass123", False)
        self.assertTrue(relogin["ok"])
        tok = relogin["data"]["token"]
        self.assertEqual(self.api.list_recycle_bin(tok)["data"]["total_all"], 2)

        emptied = self.api.empty_recycle_bin(tok)
        self.assertTrue(emptied["ok"])
        self.assertEqual(emptied["data"]["deleted_count"], 2)
        self.assertEqual(self.api.list_recycle_bin(tok)["data"]["total_all"], 0)

    # ==================== EXISTING CORE FUNCTIONALITY TESTS ====================
    def test_08_clean_database_dashboard_has_zero_fake_data(self) -> None:
        res = self.api.get_dashboard(self.admin_token)
        self.assertTrue(res["ok"])
        d = res["data"]
        self.assertEqual(d["total_items"], 0)
        self.assertEqual(d["total_units"], 0)
        self.assertEqual(d["damaged_items"], 0)
        self.assertEqual(d["maintenance"]["total_records"], 0)
        self.assertEqual(len(d["categories"]), 5)

    def test_09_all_five_categories_crud_and_duplicate_prevention(self) -> None:
        samples = [
            {"category_slug": "equipment", "name": "Microscope", "quantity": 8, "condition_status": "Good", "storage_location": "Lab 1"},
            {"category_slug": "chemicals", "name": "Formalin 10%", "quantity": 2500, "unit": "mL", "expiry_date": "2027-06-01", "storage_location": "Rack A"},
            {"category_slug": "glassware", "name": "Beaker", "capacity": "250 mL", "quantity": 20, "condition_status": "Good", "storage_location": "Shelf 2"},
            {"category_slug": "specimens", "name": "Rana hexadactyla", "specimen_type": "Preserved (Wet)", "quantity": 6, "condition_status": "Good"},
            {"category_slug": "charts", "name": "Human Heart", "chart_subject": "Anatomy", "quantity": 2, "storage_location": "Stand 1"},
        ]
        for payload in samples:
            r = self.api.save_item(self.admin_token, payload)
            self.assertTrue(r["ok"], r)
            dup = self.api.save_item(self.admin_token, payload)
            self.assertFalse(dup["ok"])

        # Same glassware name with different size is allowed
        self.assertTrue(
            self.api.save_item(
                self.admin_token,
                {"category_slug": "glassware", "name": "Beaker", "capacity": "500 mL", "quantity": 10, "condition_status": "Good"},
            )["ok"]
        )

    def test_10_maintenance_links_and_syncs_item_condition(self) -> None:
        eq = self.api.save_item(
            self.admin_token,
            {"category_slug": "equipment", "name": "Centrifuge", "quantity": 2, "condition_status": "Good"},
        )["data"]

        bad = self.api.save_maintenance(
            self.admin_token,
            {"inventory_item_id": eq["id"], "issue_description": "Motor vibration", "status": "Completed"},
        )
        self.assertFalse(bad["ok"])

        m = self.api.save_maintenance(
            self.admin_token,
            {"inventory_item_id": eq["id"], "issue_description": "Motor vibration", "status": "Damaged"},
        )
        self.assertTrue(m["ok"])
        self.assertEqual(self.api.get_item(self.admin_token, eq["id"])["data"]["condition_status"], "Damaged")

        done = self.api.save_maintenance(
            self.admin_token,
            {
                "id": m["data"]["id"],
                "inventory_item_id": eq["id"],
                "issue_description": "Motor vibration",
                "action_taken": "Balanced rotor",
                "status": "Completed",
                "cost": 650,
            },
        )
        self.assertTrue(done["ok"])
        self.assertEqual(self.api.get_item(self.admin_token, eq["id"])["data"]["condition_status"], "Good")

    def test_11_migration_backup_preserves_existing_legacy_records(self) -> None:
        legacy_db_path = self.data_dir / "legacy.db"
        legacy_backups = self.data_dir / "legacy_backups"
        conn = sqlite3.connect(str(legacy_db_path))
        conn.executescript(
            """
            CREATE TABLE roles (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE,
                description TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            INSERT INTO roles (name, description) VALUES ('Administrator', 'Legacy admin role');
            CREATE TABLE staff_users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                full_name TEXT NOT NULL,
                username TEXT NOT NULL UNIQUE COLLATE NOCASE,
                password_hash TEXT NOT NULL,
                role_id INTEGER NOT NULL REFERENCES roles(id),
                is_active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE TABLE categories (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                slug TEXT NOT NULL UNIQUE,
                name TEXT NOT NULL UNIQUE,
                short_name TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                sort_order INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            INSERT INTO categories (slug, name, short_name, sort_order) VALUES ('equipment', 'Equipment', 'Equipment', 1);
            CREATE TABLE inventory_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                item_code TEXT NOT NULL UNIQUE,
                category_id INTEGER NOT NULL REFERENCES categories(id),
                name TEXT NOT NULL,
                unit TEXT NOT NULL DEFAULT 'Units',
                total_quantity REAL NOT NULL DEFAULT 0,
                available_quantity REAL NOT NULL DEFAULT 0,
                condition_status TEXT NOT NULL DEFAULT 'Good',
                is_archived INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            INSERT INTO inventory_items (item_code, category_id, name, total_quantity, available_quantity)
            VALUES ('EQP-0001', 1, 'Legacy Analytical Balance', 3, 3);
            CREATE TABLE equipment_maintenance (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                inventory_item_id INTEGER NOT NULL REFERENCES inventory_items(id),
                maintenance_type TEXT NOT NULL,
                maintenance_date TEXT NOT NULL,
                cost REAL NOT NULL DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'Completed',
                remarks TEXT
            );
            INSERT INTO equipment_maintenance (inventory_item_id, maintenance_type, maintenance_date, cost, status, remarks)
            VALUES (1, 'Calibration', '2026-01-10', 500, 'Completed', 'Annual weight check');
            """
        )
        conn.close()

        migrated = LabDatabase(db_path=legacy_db_path, backups_dir=legacy_backups)
        try:
            backups = list(legacy_backups.glob("zoology_inventory_pre_migration_*.db"))
            self.assertGreaterEqual(len(backups), 1)
            self.assertTrue(migrated.needs_initial_setup())
            items = migrated.list_items("equipment")["items"]
            self.assertEqual(len(items), 1)
            self.assertEqual(items[0]["name"], "Legacy Analytical Balance")
            maint = migrated.list_maintenance()["records"]
            self.assertEqual(len(maint), 1)
            self.assertEqual(maint[0]["issue_description"], "Annual weight check")
        finally:
            migrated.close()

    def test_12_backup_restore_csv_and_pagination(self) -> None:
        for i in range(1, 16):
            self.assertTrue(
                self.api.save_item(
                    self.admin_token,
                    {"category_slug": "equipment", "name": f"Unit {i:02d}", "quantity": 1, "condition_status": "Good"},
                )["ok"]
            )
        p1 = self.api.list_items(self.admin_token, "equipment", page=1, page_size=12)["data"]
        p2 = self.api.list_items(self.admin_token, "equipment", page=2, page_size=12)["data"]
        self.assertEqual(len(p1["items"]), 12)
        self.assertEqual(len(p2["items"]), 3)

        b = self.api.create_backup(self.admin_token)
        self.assertTrue(b["ok"])
        bad_file = self.backups_dir / "corrupt.db"
        bad_file.write_bytes(b"not a sqlite file" * 10)
        self.assertFalse(self.api.restore_backup(self.admin_token, "corrupt.db")["ok"])

        csv_res = self.api.export_csv(self.admin_token, "inventory")
        self.assertTrue(csv_res["ok"])
        self.assertTrue(Path(csv_res["data"]["path"]).exists())

    def test_13_repairs_broken_users_fk_from_earlier_build(self) -> None:
        broken_db_path = self.data_dir / "broken_fk.db"
        broken_backups = self.data_dir / "broken_backups"
        conn = sqlite3.connect(str(broken_db_path))
        conn.executescript(
            """
            CREATE TABLE roles (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE,
                description TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE TABLE users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE COLLATE NOCASE,
                full_name TEXT NOT NULL,
                role TEXT NOT NULL REFERENCES roles(role_key),
                password_hash TEXT NOT NULL,
                is_active INTEGER NOT NULL DEFAULT 1,
                failed_login_count INTEGER NOT NULL DEFAULT 0,
                locked_until TEXT,
                last_login_at TEXT,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            """
        )
        conn.close()

        repaired_db = LabDatabase(db_path=broken_db_path, backups_dir=broken_backups)
        try:
            repaired_api = LabInventoryAPI(repaired_db)
            res = repaired_api.bootstrap_super_admin("Periyasamy M", "Samy", "pstvk2122", True)
            self.assertTrue(res["ok"], res)
            self.assertEqual(res["data"]["user"]["username"], "Samy")
            relogin = repaired_api.login("Samy", "pstvk2122", False)
            self.assertTrue(relogin["ok"], relogin)
        finally:
            repaired_db.close()


if __name__ == "__main__":
    unittest.main()
