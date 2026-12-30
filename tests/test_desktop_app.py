"""Automated verification suite for Zoology Lab Inventory lightweight Python desktop app."""

from __future__ import annotations

import os
import sqlite3
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path

from desktop_app.api import LabInventoryAPI
from desktop_app.database import DatabaseError, LabDatabase


class TestDesktopInventoryApp(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.data_dir = Path(self.tmp.name)
        os.environ["ZOOLOGY_DATA_DIR"] = str(self.data_dir)
        self.db_path = self.data_dir / "zoology_inventory.db"
        self.backups_dir = self.data_dir / "backups"
        self.db = LabDatabase(db_path=self.db_path, backups_dir=self.backups_dir)
        self.api = LabInventoryAPI(self.db)

    def tearDown(self) -> None:
        self.db.close()
        self.tmp.cleanup()

    def test_clean_database_dashboard_has_zero_fake_data(self) -> None:
        res = self.api.get_dashboard()
        self.assertTrue(res["ok"])
        d = res["data"]
        self.assertEqual(d["total_items"], 0)
        self.assertEqual(d["total_units"], 0)
        self.assertEqual(d["damaged_items"], 0)
        self.assertEqual(d["maintenance"]["total_records"], 0)
        self.assertEqual(len(d["categories"]), 5)

    def test_all_five_categories_crud_and_duplicate_prevention(self) -> None:
        soon = (date.today() + timedelta(days=15)).isoformat()
        samples = [
            {
                "category_slug": "equipment",
                "name": "Compound Microscope",
                "quantity": 10,
                "condition_status": "Good",
                "storage_location": "Lab 1",
            },
            {
                "category_slug": "chemicals",
                "name": "Formalin 10%",
                "quantity": 500,
                "unit": "mL",
                "expiry_date": soon,
                "storage_location": "Rack A",
            },
            {
                "category_slug": "glassware",
                "name": "Beaker",
                "capacity": "250 mL",
                "quantity": 24,
                "condition_status": "Good",
                "storage_location": "Shelf 2",
            },
            {
                "category_slug": "specimens",
                "name": "Rana hexadactyla",
                "specimen_type": "Preserved (Wet)",
                "quantity": 4,
                "condition_status": "Good",
            },
            {
                "category_slug": "charts",
                "name": "Circulatory System",
                "chart_subject": "Anatomy",
                "quantity": 2,
                "storage_location": "Stand 1",
            },
        ]

        saved_ids = []
        for s in samples:
            r = self.api.save_item(s)
            self.assertTrue(r["ok"], msg=f"Failed saving {s['category_slug']}: {r}")
            saved_ids.append(r["data"]["id"])

        # Duplicate blocked cleanly
        dup = self.api.save_item(samples[0])
        self.assertFalse(dup["ok"])

        # Dashboard reflects real counts
        dash = self.api.get_dashboard()["data"]
        self.assertEqual(dash["total_items"], 5)
        self.assertEqual(dash["expiring_chemicals"], 1)

        # Edit quantity & location
        upd = self.api.save_item(
            {
                "id": saved_ids[0],
                "category_slug": "equipment",
                "name": "Compound Microscope",
                "quantity": 12,
                "condition_status": "Good",
                "storage_location": "Lab 2",
            }
        )
        self.assertTrue(upd["ok"])
        self.assertEqual(upd["data"]["quantity"], 12)
        self.assertEqual(upd["data"]["storage_location"], "Lab 2")

        # Search and filter
        search_res = self.api.list_items("glassware", search="250 mL")["data"]
        self.assertEqual(search_res["total"], 1)

        # Delete (soft-archive)
        del_res = self.api.delete_item(saved_ids[4])
        self.assertTrue(del_res["ok"])
        self.assertEqual(self.api.list_items("charts")["data"]["total"], 0)

    def test_maintenance_links_and_syncs_item_condition(self) -> None:
        eq = self.api.save_item(
            {
                "category_slug": "equipment",
                "name": "Bench Centrifuge",
                "quantity": 2,
                "condition_status": "Good",
            }
        )["data"]

        # Log Pending maintenance -> item becomes Needs Repair
        m1 = self.api.save_maintenance(
            {
                "inventory_item_id": eq["id"],
                "issue_description": "Motor vibration during spin",
                "action_taken": "",
                "status": "Pending",
                "cost": 450,
            }
        )
        self.assertTrue(m1["ok"])
        self.assertEqual(self.api.get_item(eq["id"])["data"]["condition_status"], "Needs Repair")

        # Completing without action taken is rejected
        bad = self.api.save_maintenance(
            {
                "id": m1["data"]["id"],
                "inventory_item_id": eq["id"],
                "issue_description": "Motor vibration during spin",
                "action_taken": "",
                "status": "Completed",
            }
        )
        self.assertFalse(bad["ok"])

        # Completing with action taken restores Good condition
        done = self.api.save_maintenance(
            {
                "id": m1["data"]["id"],
                "inventory_item_id": eq["id"],
                "issue_description": "Motor vibration during spin",
                "action_taken": "Balanced rotor and replaced rubber pads",
                "status": "Completed",
                "cost": 650,
            }
        )
        self.assertTrue(done["ok"])
        refreshed = self.api.get_item(eq["id"])["data"]
        self.assertEqual(refreshed["condition_status"], "Good")
        self.assertEqual(len(refreshed["maintenance_history"]), 1)

        # Stats update accurately
        stats = self.api.list_maintenance()["data"]["stats"]
        self.assertEqual(stats["completed_count"], 1)
        self.assertEqual(stats["total_cost"], 650.0)

    def test_migration_backup_preserves_existing_legacy_records(self) -> None:
        self.db.close()
        legacy_db_path = self.data_dir / "legacy.db"
        legacy_backups = self.data_dir / "legacy_backups"

        # Simulate an existing DB created by the earlier schema (no schema_meta, no issue_description column)
        conn = sqlite3.connect(str(legacy_db_path))
        conn.executescript(
            """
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
            # Automatic pre-migration backup created
            backups = list(legacy_backups.glob("zoology_inventory_pre_migration_*.db"))
            self.assertGreaterEqual(len(backups), 1)

            # Existing item & maintenance record preserved intact
            items = migrated.list_items("equipment")["items"]
            self.assertEqual(len(items), 1)
            self.assertEqual(items[0]["name"], "Legacy Analytical Balance")
            maint = migrated.list_maintenance()["records"]
            self.assertEqual(len(maint), 1)
            self.assertEqual(maint[0]["issue_description"], "Annual weight check")
        finally:
            migrated.close()

    def test_backup_restore_and_corruption_rejection(self) -> None:
        self.api.save_item(
            {"category_slug": "equipment", "name": "Incubator", "quantity": 1, "condition_status": "Good"}
        )
        b = self.api.create_backup()
        self.assertTrue(b["ok"])
        backup_name = b["data"]["filename"]

        # Modify DB then restore backup
        self.api.save_item(
            {"category_slug": "equipment", "name": "Hot Air Oven", "quantity": 1, "condition_status": "Good"}
        )
        self.assertEqual(self.api.list_items("equipment")["data"]["total"], 2)

        r = self.api.restore_backup(backup_name)
        self.assertTrue(r["ok"])
        self.assertEqual(self.api.list_items("equipment")["data"]["total"], 1)

        # Reject invalid corrupt file
        bad_file = self.backups_dir / "corrupt.db"
        bad_file.write_bytes(b"not a sqlite file at all")
        with self.assertRaises(DatabaseError):
            self.db.validate_backup_file(bad_file)

    def test_csv_export_and_theme_persistence(self) -> None:
        self.api.save_item(
            {"category_slug": "charts", "name": "Mitosis Chart", "chart_subject": "Genetics", "quantity": 3}
        )
        filename, content = self.db.generate_csv("inventory")
        self.assertTrue(filename.endswith(".csv"))
        self.assertIn("Mitosis Chart", content)

        saved = self.api.save_settings({"theme": "dark"})
        self.assertTrue(saved["ok"])
        self.assertEqual(saved["data"]["theme"], "dark")

        # Persistence across DB reopen
        self.db.close()
        reopened = LabDatabase(db_path=self.db_path, backups_dir=self.backups_dir)
        try:
            self.assertEqual(reopened.get_setting("theme"), "dark")
            self.assertEqual(reopened.list_items("charts")["total"], 1)
        finally:
            reopened.close()

    def test_pagination_limits_loaded_rows(self) -> None:
        for i in range(18):
            self.api.save_item(
                {
                    "category_slug": "equipment",
                    "name": f"Test Apparatus {i:02d}",
                    "quantity": 1,
                    "condition_status": "Good",
                }
            )
        p1 = self.api.list_items("equipment", page=1, page_size=10)["data"]
        p2 = self.api.list_items("equipment", page=2, page_size=10)["data"]
        self.assertEqual(p1["total"], 18)
        self.assertEqual(len(p1["items"]), 10)
        self.assertEqual(len(p2["items"]), 8)
        self.assertEqual(p1["total_pages"], 2)


if __name__ == "__main__":
    unittest.main()
