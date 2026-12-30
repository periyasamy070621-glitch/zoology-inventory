"""Lightweight PyWebView entry point for Zoology Laboratory Inventory Management System."""

from __future__ import annotations

import os
import sys

from .api import LabInventoryAPI
from .config import APP_TITLE, get_icon_path, get_ui_dir
from .database import LabDatabase
from .webview2_check import get_webview2_version, show_missing_webview2_prompt


def _acquire_single_instance_lock():
    """Prevent two desktop instances from opening the same SQLite DB simultaneously."""
    if os.name == "nt":
        try:
            import ctypes

            mutex = ctypes.windll.kernel32.CreateMutexW(
                None, False, "Global\\ZoologyLabInventory_PyWebView_GACSalem7"
            )
            if ctypes.windll.kernel32.GetLastError() == 183:  # ERROR_ALREADY_EXISTS
                ctypes.windll.user32.MessageBoxW(
                    0,
                    f"{APP_TITLE} is already running.",
                    APP_TITLE,
                    0x40,
                )
                return None
            return mutex
        except Exception:
            return True
    return True


def main() -> int:
    lock = _acquire_single_instance_lock()
    if lock is None:
        return 0

    if os.name == "nt" and get_webview2_version() is None:
        show_missing_webview2_prompt()
        return 1

    import webview  # Imported after WebView2 check for fast failure messaging

    db = LabDatabase()
    api = LabInventoryAPI(db)
    ui_index = get_ui_dir() / "index.html"
    icon_path = get_icon_path()

    if not ui_index.exists():
        raise FileNotFoundError(f"UI entry file missing: {ui_index}")

    initial_theme = db.get_setting("theme", "light")
    bg_color = "#0B192C" if initial_theme == "dark" else "#F4F6F9"

    window = webview.create_window(
        title=APP_TITLE,
        url=ui_index.as_uri(),
        js_api=api,
        width=1260,
        height=780,
        min_size=(920, 620),
        background_color=bg_color,
        confirm_close=False,
    )
    api.attach_window(window)

    def _on_closed() -> None:
        db.close()

    window.events.closed += _on_closed

    try:
        kwargs = {
            "debug": False,
            "http_server": False,
        }
        if os.name == "nt":
            kwargs["gui"] = "edgechromium"
        if icon_path is not None and os.name != "nt":
            kwargs["icon"] = str(icon_path)
        webview.start(**kwargs)
    finally:
        db.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
