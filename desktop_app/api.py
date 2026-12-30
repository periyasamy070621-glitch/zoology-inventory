"""PyWebView JS-API bridge with backend authentication, RBAC, and Recycle Bin."""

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
    ROLE_SUPER_ADMIN,
    WEBVIEW2_DOWNLOAD_URL,
    get_data_dir,
    get_exports_dir,
)
from .database import AuthError, DatabaseError, LabDatabase
from .webview2_check import get_webview2_version


def _ok(data: Any = None, message: str = "") -> dict[str, Any]:
    out: dict[str, Any] = {"ok": True}
    if data is not None:
        out["data"] = data
    if message:
        out["message"] = message
    return out


def _err(message: str, code: str | None = None) -> dict[str, Any]:
    out: dict[str, Any] = {"ok": False, "error": message}
    if code:
        out["code"] = code
    return out


class LabInventoryAPI:
    """Exposed to window.pywebview.api — enforces session & role checks on the backend."""

    def __init__(self, db: LabDatabase) -> None:
        self._db = db
        self._window = None

    def attach_window(self, window: Any) -> None:
        self._window = window

    def _require_auth(self, token: str | None) -> dict[str, Any]:
        return self._db.validate_session(token)

    def _require_admin(self, token: str | None) -> dict[str, Any]:
        user = self._db.validate_session(token)
        if user["role"] != ROLE_SUPER_ADMIN:
            raise AuthError("Super Admin permission is required for this action.")
        return user

    # ==================== PUBLIC / AUTH ENDPOINTS ====================
    def get_app_info(self, token: str | None = None) -> dict[str, Any]:
        settings = self._db.get_settings()
        payload: dict[str, Any] = {
            "app_title": APP_TITLE,
            "version": APP_VERSION,
            "institution": settings.get("institution_name", INSTITUTION),
            "department": settings.get("department_name", "Department of Zoology"),
            "developed_by": DEVELOPED_BY,
            "developer_dept": DEVELOPER_DEPT,
            "theme": settings.get("theme", "light"),
            "webview2_version": get_webview2_version(),
            "webview2_download_url": WEBVIEW2_DOWNLOAD_URL,
            "needs_setup": self._db.needs_initial_setup(),
            "remembered_username": self._db.get_remembered_username(),
        }
        if token:
            try:
                user = self._require_auth(token)
                payload["user"] = user
                if user["role"] == ROLE_SUPER_ADMIN:
                    payload["data_dir"] = str(get_data_dir())
                    payload["recycle_bin_count"] = self._db.get_recycle_bin_count()
            except AuthError:
                pass
        return _ok(payload)

    def get_auth_status(self) -> dict[str, Any]:
        return _ok(
            {
                "needs_setup": self._db.needs_initial_setup(),
                "remembered_username": self._db.get_remembered_username(),
            }
        )

    def bootstrap_super_admin(
        self, full_name: str, username: str, password: str, remember_username: bool = True
    ) -> dict[str, Any]:
        try:
            res = self._db.bootstrap_super_admin(full_name, username, password, bool(remember_username))
            return _ok(res, "Super Admin account created successfully.")
        except AuthError as exc:
            return _err(str(exc), "FORBIDDEN")
        except DatabaseError as exc:
            return _err(str(exc))
        except Exception as exc:
            return _err(f"Unable to complete initial setup ({type(exc).__name__}).")

    def login(self, username: str, password: str, remember_username: bool = False) -> dict[str, Any]:
        try:
            res = self._db.authenticate_user(username, password, bool(remember_username))
            return _ok(res, f"Welcome back, {res['user']['full_name']}.")
        except AuthError as exc:
            return _err(str(exc), "AUTH_FAILED")
        except Exception as exc:
            return _err(f"Unable to sign in right now ({type(exc).__name__}).")

    def logout(self, token: str | None = None) -> dict[str, Any]:
        try:
            self._db.revoke_session(token)
            return _ok(None, "Signed out securely.")
        except Exception:
            return _err("Unable to sign out.")

    def get_current_user(self, token: str | None = None) -> dict[str, Any]:
        try:
            return _ok(self._require_auth(token))
        except AuthError as exc:
            return _err(str(exc), "AUTH_REQUIRED")

    def change_own_password(
        self, token: str | None, current_password: str, new_password: str
    ) -> dict[str, Any]:
        try:
            user = self._require_auth(token)
            self._db.change_own_password(user["id"], current_password, new_password, keep_token=token)
            return _ok(None, "Your password has been updated securely.")
        except AuthError as exc:
            return _err(str(exc), "AUTH_REQUIRED")
        except DatabaseError as exc:
            return _err(str(exc))
        except Exception:
            return _err("Unable to change password.")

    # ==================== ADMIN USER MANAGEMENT & AUDIT LOGS ====================
    def list_users(self, token: str | None = None) -> dict[str, Any]:
        try:
            self._require_admin(token)
            return _ok(self._db.list_users())
        except AuthError as exc:
            return _err(str(exc), "FORBIDDEN")
        except Exception:
            return _err("Unable to load user accounts.")

    def create_user(self, token: str | None, payload: dict[str, Any]) -> dict[str, Any]:
        try:
            actor = self._require_admin(token)
            created = self._db.create_user(payload, actor)
            return _ok(created, f'Account "{created["username"]}" created.')
        except AuthError as exc:
            return _err(str(exc), "FORBIDDEN")
        except DatabaseError as exc:
            return _err(str(exc))
        except Exception:
            return _err("Unable to create user account.")

    def update_user(self, token: str | None, user_id: int, payload: dict[str, Any]) -> dict[str, Any]:
        try:
            actor = self._require_admin(token)
            updated = self._db.update_user(user_id, payload, actor)
            return _ok(updated, f'Account "{updated["username"]}" updated.')
        except AuthError as exc:
            return _err(str(exc), "FORBIDDEN")
        except DatabaseError as exc:
            return _err(str(exc))
        except Exception:
            return _err("Unable to update user account.")

    def set_user_active(self, token: str | None, user_id: int, is_active: bool) -> dict[str, Any]:
        try:
            actor = self._require_admin(token)
            updated = self._db.set_user_active(user_id, bool(is_active), actor)
            label = "activated" if is_active else "deactivated"
            return _ok(updated, f'Account "{updated["username"]}" {label}.')
        except AuthError as exc:
            return _err(str(exc), "FORBIDDEN")
        except DatabaseError as exc:
            return _err(str(exc))
        except Exception:
            return _err("Unable to update account status.")

    def reset_user_password(
        self, token: str | None, user_id: int, new_password: str
    ) -> dict[str, Any]:
        try:
            actor = self._require_admin(token)
            self._db.reset_user_password(user_id, new_password, actor)
            return _ok(None, "Password reset and account unlocked.")
        except AuthError as exc:
            return _err(str(exc), "FORBIDDEN")
        except DatabaseError as exc:
            return _err(str(exc))
        except Exception:
            return _err("Unable to reset password.")

    def list_audit_logs(self, token: str | None = None, limit: int = 60) -> dict[str, Any]:
        try:
            self._require_admin(token)
            return _ok(self._db.list_audit_logs(limit))
        except AuthError as exc:
            return _err(str(exc), "FORBIDDEN")
        except Exception:
            return _err("Unable to load audit log.")

    # ==================== DASHBOARD & INVENTORY ====================
    def get_dashboard(self, token: str | None = None) -> dict[str, Any]:
        try:
            user = self._require_auth(token)
            data = self._db.get_dashboard()
            if user["role"] == ROLE_SUPER_ADMIN:
                data["recycle_bin_count"] = self._db.get_recycle_bin_count()
            return _ok(data)
        except AuthError as exc:
            return _err(str(exc), "AUTH_REQUIRED")
        except Exception:
            return _err("Unable to load dashboard.")

    def list_items(
        self,
        token: str | None,
        category: str,
        search: str = "",
        status_filter: str = "all",
        page: int = 1,
        page_size: int = 12,
    ) -> dict[str, Any]:
        try:
            self._require_auth(token)
            return _ok(self._db.list_items(category, search, status_filter, page, page_size))
        except AuthError as exc:
            return _err(str(exc), "AUTH_REQUIRED")
        except DatabaseError as exc:
            return _err(str(exc))
        except Exception:
            return _err("Unable to load inventory records.")

    def get_item(self, token: str | None, item_id: int) -> dict[str, Any]:
        try:
            self._require_auth(token)
            return _ok(self._db.get_item(item_id))
        except AuthError as exc:
            return _err(str(exc), "AUTH_REQUIRED")
        except DatabaseError as exc:
            return _err(str(exc))
        except Exception:
            return _err("Unable to load record details.")

    def save_item(self, token: str | None, payload: dict[str, Any]) -> dict[str, Any]:
        try:
            self._require_auth(token)
            is_edit = bool(payload.get("id"))
            saved = self._db.save_item(payload)
            msg = "Record updated successfully." if is_edit else "Record added successfully."
            return _ok(saved, msg)
        except AuthError as exc:
            return _err(str(exc), "AUTH_REQUIRED")
        except DatabaseError as exc:
            return _err(str(exc))
        except Exception:
            return _err("Unable to save inventory record.")

    def delete_item(self, token: str | None, item_id: int) -> dict[str, Any]:
        try:
            actor = self._require_auth(token)
            res = self._db.delete_item(item_id, actor=actor)
            return _ok(res, f'"{res["name"]}" moved to Recycle Bin.')
        except AuthError as exc:
            return _err(str(exc), "AUTH_REQUIRED")
        except DatabaseError as exc:
            return _err(str(exc))
        except Exception:
            return _err("Unable to move record to Recycle Bin.")

    def list_item_options(self, token: str | None = None) -> dict[str, Any]:
        try:
            self._require_auth(token)
            return _ok(self._db.list_item_options())
        except AuthError as exc:
            return _err(str(exc), "AUTH_REQUIRED")
        except Exception:
            return _err("Unable to load inventory dropdown.")

    # ==================== MAINTENANCE MANAGEMENT ====================
    def list_maintenance(
        self,
        token: str | None,
        search: str = "",
        status_filter: str = "all",
        item_id: int | None = None,
        page: int = 1,
        page_size: int = 12,
    ) -> dict[str, Any]:
        try:
            self._require_auth(token)
            return _ok(self._db.list_maintenance(search, status_filter, item_id, page, page_size))
        except AuthError as exc:
            return _err(str(exc), "AUTH_REQUIRED")
        except DatabaseError as exc:
            return _err(str(exc))
        except Exception:
            return _err("Unable to load maintenance records.")

    def save_maintenance(self, token: str | None, payload: dict[str, Any]) -> dict[str, Any]:
        try:
            self._require_auth(token)
            is_edit = bool(payload.get("id"))
            saved = self._db.save_maintenance(payload)
            msg = "Maintenance record updated." if is_edit else "Maintenance record saved."
            return _ok(saved, msg)
        except AuthError as exc:
            return _err(str(exc), "AUTH_REQUIRED")
        except DatabaseError as exc:
            return _err(str(exc))
        except Exception:
            return _err("Unable to save maintenance record.")

    def delete_maintenance(self, token: str | None, maint_id: int) -> dict[str, Any]:
        try:
            actor = self._require_auth(token)
            res = self._db.delete_maintenance(maint_id, actor=actor)
            return _ok(res, "Maintenance record moved to Recycle Bin.")
        except AuthError as exc:
            return _err(str(exc), "AUTH_REQUIRED")
        except DatabaseError as exc:
            return _err(str(exc))
        except Exception:
            return _err("Unable to move maintenance record to Recycle Bin.")

    # ==================== RECYCLE BIN (SUPER ADMIN ONLY) ====================
    def list_recycle_bin(
        self,
        token: str | None,
        search: str = "",
        category: str = "all",
        deleted_by: str = "all",
        deleted_date: str = "",
        sort: str = "newest",
        page: int = 1,
        page_size: int = 12,
    ) -> dict[str, Any]:
        try:
            self._require_admin(token)
            return _ok(
                self._db.list_recycle_bin(
                    search=search,
                    category=category,
                    deleted_by=deleted_by,
                    deleted_date=deleted_date,
                    sort=sort,
                    page=page,
                    page_size=page_size,
                )
            )
        except AuthError as exc:
            return _err(str(exc), "FORBIDDEN")
        except Exception:
            return _err("Unable to load Recycle Bin records.")

    def restore_recycle_item(self, token: str | None, bin_id: int) -> dict[str, Any]:
        try:
            actor = self._require_admin(token)
            res = self._db.restore_recycle_item(bin_id, actor)
            return _ok(res, f'Restored "{res["record_name"]}" successfully.')
        except AuthError as exc:
            return _err(str(exc), "FORBIDDEN")
        except DatabaseError as exc:
            return _err(str(exc))
        except Exception:
            return _err("Unable to restore record.")

    def permanent_delete_recycle_item(self, token: str | None, bin_id: int) -> dict[str, Any]:
        try:
            actor = self._require_admin(token)
            res = self._db.permanent_delete_recycle_item(bin_id, actor)
            return _ok(res, f'Permanently deleted "{res["record_name"]}".')
        except AuthError as exc:
            return _err(str(exc), "FORBIDDEN")
        except DatabaseError as exc:
            return _err(str(exc))
        except Exception:
            return _err("Unable to permanently delete record.")

    def empty_recycle_bin(self, token: str | None) -> dict[str, Any]:
        try:
            actor = self._require_admin(token)
            res = self._db.empty_recycle_bin(actor)
            return _ok(res, res["message"])
        except AuthError as exc:
            return _err(str(exc), "FORBIDDEN")
        except Exception:
            return _err("Unable to empty Recycle Bin.")

    # ==================== BACKUPS, EXPORTS & SETTINGS (SUPER ADMIN) ====================
    def list_backups(self, token: str | None = None) -> dict[str, Any]:
        try:
            self._require_admin(token)
            return _ok(self._db.list_backups())
        except AuthError as exc:
            return _err(str(exc), "FORBIDDEN")
        except Exception:
            return _err("Unable to list backups.")

    def create_backup(self, token: str | None = None) -> dict[str, Any]:
        try:
            self._require_admin(token)
            res = self._db.create_backup()
            return _ok(res, res["message"])
        except AuthError as exc:
            return _err(str(exc), "FORBIDDEN")
        except Exception:
            return _err("Unable to create database backup.")

    def restore_backup(self, token: str | None, filename: str) -> dict[str, Any]:
        try:
            self._require_admin(token)
            res = self._db.restore_backup(filename)
            return _ok(res, res["message"])
        except AuthError as exc:
            return _err(str(exc), "FORBIDDEN")
        except DatabaseError as exc:
            return _err(str(exc))
        except Exception:
            return _err("Unable to restore selected backup.")

    def restore_backup_dialog(self, token: str | None = None) -> dict[str, Any]:
        try:
            self._require_admin(token)
        except AuthError as exc:
            return _err(str(exc), "FORBIDDEN")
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

    def export_csv(self, token: str | None, scope: str = "inventory") -> dict[str, Any]:
        try:
            self._require_admin(token)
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
        except AuthError as exc:
            return _err(str(exc), "FORBIDDEN")
        except Exception:
            return _err("Unable to export CSV file.")

    def open_data_folder(self, token: str | None = None) -> dict[str, Any]:
        try:
            self._require_admin(token)
            data_dir = str(get_data_dir())
            if os.name == "nt":
                os.startfile(data_dir)  # type: ignore[attr-defined]
            else:
                subprocess.Popen(["xdg-open", data_dir])
            return _ok({"path": data_dir})
        except AuthError as exc:
            return _err(str(exc), "FORBIDDEN")
        except Exception:
            return _err("Unable to open data folder.")

    def get_settings(self, token: str | None = None) -> dict[str, Any]:
        try:
            self._require_auth(token)
            return _ok(self._db.get_settings())
        except AuthError as exc:
            return _err(str(exc), "AUTH_REQUIRED")
        except Exception:
            return _err("Unable to load settings.")

    def save_settings(self, token: str | None, payload: dict[str, Any]) -> dict[str, Any]:
        try:
            # Allow theme preference toggle for authenticated users; all other settings require Super Admin
            user = self._require_auth(token)
            if set(payload.keys()) - {"theme"} and user["role"] != ROLE_SUPER_ADMIN:
                raise AuthError("Super Admin permission is required to modify department settings.")
            saved = self._db.save_settings(payload)
            return _ok(saved, "Settings saved.")
        except AuthError as exc:
            return _err(str(exc), "FORBIDDEN")
        except DatabaseError as exc:
            return _err(str(exc))
        except Exception:
            return _err("Unable to save settings.")
