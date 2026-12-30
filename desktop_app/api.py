"""PyWebView JS-API bridge connecting Vanilla JS UI directly to SQLite."""

from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path
from typing import Any

from .config import (
    APP_TITLE,
    APP_VERSION,
    DEVELOPED_BY,
    DEVELOPER_DEPT,
    INSTITUTION,
    WEBVIEW2_DOWNLOAD_URL,
    get_data_dir,
    get_exports_dir,
)
from .database import DatabaseError, LabDatabase
from .webview2_check import get_webview2_version


def _ok(data: Any = None, message: str = "") -> dict[str, Any]:
    out: dict[str, Any] = {"ok": True}
    if data is not None:
        out["data"] = data
    if message:
        out["message"] = message
    return out


def _err(message: str) -> dict[str, Any]:
    return {"ok": False, "error": message}


class LabInventoryAPI:
    """Exposed to window.pywebview.api — no HTTP server or extra background process required."""

    def __init__(self, db: LabDatabase) -> None:
        self._db = db
        self._window = None

    def attach_window(self, window: Any) -> None:
        self._window = window

    def get_app_info(self) -> dict[str, Any]:
        settings = self._db.get_settings()
        return _ok(
            {
                "app_title": APP_TITLE,
                "version": APP_VERSION,
                "institution": settings.get("institution_name", INSTITUTION),
                "department": settings.get("department_name", "Department of Zoology"),
                "developed_by": DEVELOPED_BY,
                "developer_dept": DEVELOPER_DEPT,
                "theme": settings.get("theme", "light"),
                "data_dir": str(get_data_dir()),
                "webview2_version": get_webview2_version(),
                "webview2_download_url": WEBVIEW2_DOWNLOAD_URL,
            }
        )

    def get_dashboard(self) -> dict[str, Any]:
        try:
            return _ok(self._db.get_dashboard())
        except Exception as exc:
            return _err(f"Unable to load dashboard: {exc}")

    def list_items(
        self,
        category: str,
        search: str = "",
        status_filter: str = "all",
        page: int = 1,
        page_size: int = 12,
    ) -> dict[str, Any]:
        try:
            return _ok(self._db.list_items(category, search, status_filter, page, page_size))
        except DatabaseError as exc:
            return _err(str(exc))
        except Exception:
            return _err("Unable to load inventory records.")

    def get_item(self, item_id: int) -> dict[str, Any]:
        try:
            return _ok(self._db.get_item(item_id))
        except DatabaseError as exc:
            return _err(str(exc))
        except Exception:
            return _err("Unable to load record details.")

    def save_item(self, payload: dict[str, Any]) -> dict[str, Any]:
        try:
            is_edit = bool(payload.get("id"))
            saved = self._db.save_item(payload)
            msg = "Record updated successfully." if is_edit else "Record added successfully."
            return _ok(saved, msg)
        except DatabaseError as exc:
            return _err(str(exc))
        except Exception:
            return _err("Unable to save inventory record.")

    def delete_item(self, item_id: int) -> dict[str, Any]:
        try:
            self._db.delete_item(item_id)
            return _ok(None, "Record removed safely (history preserved).")
        except DatabaseError as exc:
            return _err(str(exc))
        except Exception:
            return _err("Unable to remove record.")

    def list_item_options(self) -> dict[str, Any]:
        try:
            return _ok(self._db.list_item_options())
        except Exception:
            return _err("Unable to load inventory dropdown.")

    def list_maintenance(
        self,
        search: str = "",
        status_filter: str = "all",
        item_id: int | None = None,
        page: int = 1,
        page_size: int = 12,
    ) -> dict[str, Any]:
        try:
            return _ok(self._db.list_maintenance(search, status_filter, item_id, page, page_size))
        except DatabaseError as exc:
            return _err(str(exc))
        except Exception:
            return _err("Unable to load maintenance records.")

    def save_maintenance(self, payload: dict[str, Any]) -> dict[str, Any]:
        try:
            is_edit = bool(payload.get("id"))
            saved = self._db.save_maintenance(payload)
            msg = "Maintenance record updated." if is_edit else "Maintenance record saved."
            return _ok(saved, msg)
        except DatabaseError as exc:
            return _err(str(exc))
        except Exception:
            return _err("Unable to save maintenance record.")

    def delete_maintenance(self, maint_id: int) -> dict[str, Any]:
        try:
            self._db.delete_maintenance(maint_id)
            return _ok(None, "Maintenance record deleted.")
        except DatabaseError as exc:
            return _err(str(exc))
        except Exception:
            return _err("Unable to delete maintenance record.")

    def list_backups(self) -> dict[str, Any]:
        try:
            return _ok(self._db.list_backups())
        except Exception:
            return _err("Unable to list backups.")

    def create_backup(self) -> dict[str, Any]:
        try:
            res = self._db.create_backup()
            return _ok(res, res["message"])
        except Exception:
            return _err("Unable to create database backup.")

    def restore_backup(self, filename: str) -> dict[str, Any]:
        try:
            res = self._db.restore_backup(filename)
            return _ok(res, res["message"])
        except DatabaseError as exc:
            return _err(str(exc))
        except Exception:
            return _err("Unable to restore selected backup.")

    def restore_backup_dialog(self) -> dict[str, Any]:
        if self._window is None:
            return _err("File dialog unavailable.")
        try:
            import webview

            selected = self._window.create_file_dialog(
                webview.OPEN_DIALOG,
                allow_multiple=False,
                file_types=("Database Backup (*.db)", "All files (*.*)"),
            )
            if not selected:
                return _ok({"cancelled": True})
            src = Path(selected[0])
            self._db.validate_backup_file(src)
            copied = self._db.backups_dir / src.name
            if src.resolve() != copied.resolve():
                shutil.copy2(str(src), str(copied))
            res = self._db.restore_backup(copied.name)
            return _ok(res, res["message"])
        except DatabaseError as exc:
            return _err(str(exc))
        except Exception:
            return _err("Unable to restore selected backup file.")

    def export_csv(self, scope: str = "inventory") -> dict[str, Any]:
        try:
            filename, content = self._db.generate_csv(scope)
            dest = get_exports_dir() / filename
            if self._window is not None:
                import webview

                selected = self._window.create_file_dialog(
                    webview.SAVE_DIALOG,
                    save_filename=filename,
                    file_types=("CSV Files (*.csv)",),
                )
                if not selected:
                    return _ok({"cancelled": True})
                dest = Path(selected if isinstance(selected, str) else selected[0])
            dest.write_text(content, encoding="utf-8-sig")
            return _ok({"path": str(dest), "filename": dest.name}, f"Exported to {dest.name}")
        except Exception:
            return _err("Unable to export CSV file.")

    def open_data_folder(self) -> dict[str, Any]:
        try:
            data_dir = str(get_data_dir())
            if os.name == "nt":
                os.startfile(data_dir)  # type: ignore[attr-defined]
            else:
                subprocess.Popen(["xdg-open", data_dir])
            return _ok({"path": data_dir})
        except Exception:
            return _err("Unable to open data folder.")

    def get_settings(self) -> dict[str, Any]:
        try:
            return _ok(self._db.get_settings())
        except Exception:
            return _err("Unable to load settings.")

    def save_settings(self, payload: dict[str, Any]) -> dict[str, Any]:
        try:
            saved = self._db.save_settings(payload)
            return _ok(saved, "Settings saved.")
        except DatabaseError as exc:
            return _err(str(exc))
        except Exception:
            return _err("Unable to save settings.")
