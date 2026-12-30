"""Detect Microsoft Edge WebView2 Evergreen Runtime on Windows."""

from __future__ import annotations

import os
import webbrowser

from .config import APP_TITLE, WEBVIEW2_DOWNLOAD_URL

_WEBVIEW2_CLIENT_GUID = "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"


def get_webview2_version() -> str | None:
    """Return installed WebView2 Runtime version string on Windows, or None."""
    if os.name != "nt":
        return None
    try:
        import winreg  # type: ignore[import-not-found]
    except ImportError:
        return None

    locations = [
        (winreg.HKEY_LOCAL_MACHINE, rf"SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{_WEBVIEW2_CLIENT_GUID}"),
        (winreg.HKEY_LOCAL_MACHINE, rf"SOFTWARE\Microsoft\EdgeUpdate\Clients\{_WEBVIEW2_CLIENT_GUID}"),
        (winreg.HKEY_CURRENT_USER, rf"Software\Microsoft\EdgeUpdate\Clients\{_WEBVIEW2_CLIENT_GUID}"),
    ]

    for hive, subkey in locations:
        try:
            with winreg.OpenKey(hive, subkey) as key:
                value, _ = winreg.QueryValueEx(key, "pv")
                ver = str(value).strip()
                if ver and ver != "0.0.0.0":
                    return ver
        except OSError:
            continue
    return None


def show_missing_webview2_prompt() -> None:
    """Display a native Windows dialog explaining how to install WebView2 Runtime."""
    message = (
        f"{APP_TITLE} uses Microsoft Edge WebView2 Runtime to run smoothly "
        "with minimal RAM and disk usage.\n\n"
        "WebView2 Runtime was not detected on this computer.\n\n"
        "Click OK to open the official Microsoft WebView2 download page "
        "and install the Evergreen Runtime (free, ~2 MB bootstrapper), "
        "then reopen this application."
    )
    if os.name == "nt":
        try:
            import ctypes

            MB_OKCANCEL = 0x01
            MB_ICONINFORMATION = 0x40
            IDOK = 1
            result = ctypes.windll.user32.MessageBoxW(
                0, message, "Prerequisite Required — WebView2 Runtime", MB_OKCANCEL | MB_ICONINFORMATION
            )
            if result == IDOK:
                webbrowser.open(WEBVIEW2_DOWNLOAD_URL)
            return
        except Exception:
            pass
    print(message)
    print(f"Download URL: {WEBVIEW2_DOWNLOAD_URL}")
