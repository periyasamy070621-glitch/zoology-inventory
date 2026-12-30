"""Runtime paths and application metadata for Zoology Lab Inventory."""

import os
import sys
from pathlib import Path

APP_NAME = "Zoology Lab Inventory"
APP_TITLE = "Zoology Laboratory Inventory Management System"
APP_VERSION = "1.0.0"
INSTITUTION = "Government Arts College, Salem – 7"
DEPARTMENT = "Department of Zoology"
DEVELOPED_BY = "Periyasamy M."
DEVELOPER_DEPT = "Department of Computer Science"
WEBVIEW2_DOWNLOAD_URL = "https://go.microsoft.com/fwlink/p/?LinkId=2124703"

# The 5 primary streamlined inventory sections (plus Maintenance Management)
INVENTORY_CATEGORIES = (
    ("equipment", "Equipment", "Equipment", "Microscopes, centrifuges, balances, kits, and laboratory apparatus.", 1),
    ("chemicals", "Chemicals", "Chemicals", "Reagents, stains, preservatives, acids, and laboratory solutions.", 2),
    ("glassware", "Glassware", "Glassware", "Beakers, flasks, cylinders, test tubes, Petri dishes, and pipettes.", 3),
    ("specimens", "Zoological Specimens", "Specimens", "Preserved, museum, and anatomical zoological specimens.", 4),
    ("charts", "Educational Charts & Models", "Charts", "Physical wall charts, diagrams, and anatomical teaching models.", 6),
)

VALID_CATEGORY_SLUGS = {c[0] for c in INVENTORY_CATEGORIES}

ROLE_SUPER_ADMIN = "super_admin"
ROLE_STAFF = "staff"
VALID_ROLES = {ROLE_SUPER_ADMIN, ROLE_STAFF}
ROLE_LABELS = {
    ROLE_SUPER_ADMIN: "Super Admin",
    ROLE_STAFF: "Staff",
}

SESSION_TTL_HOURS = 12
MAX_FAILED_LOGINS = 5
LOCKOUT_MINUTES = 15
RATE_LIMIT_WINDOW_MINUTES = 5
GLOBAL_FAILED_RATE_LIMIT = 20

DEFAULT_SETTINGS = {
    "institution_name": INSTITUTION,
    "department_name": DEPARTMENT,
    "system_title": APP_TITLE,
    "developed_by": DEVELOPED_BY,
    "developer_department": DEVELOPER_DEPT,
    "near_expiry_days": "60",
    "academic_year": "2026-2027",
    "theme": "light",
}


def get_bundle_root() -> Path:
    """Return directory containing static UI assets and icons."""
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return Path(sys._MEIPASS) / "desktop_app"
    return Path(__file__).resolve().parent


def get_ui_dir() -> Path:
    return get_bundle_root() / "ui"


def get_icon_path() -> Path | None:
    candidates = []
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        meipass = Path(sys._MEIPASS)
        candidates.extend([meipass / "icon.ico", meipass / "desktop_app" / "icon.ico"])
    root = Path(__file__).resolve().parent.parent
    candidates.extend([root / "electron" / "icon.ico", Path(__file__).resolve().parent / "icon.ico"])
    for c in candidates:
        if c.exists():
            return c
    return None


def get_data_dir() -> Path:
    """Persistent user data directory (never inside installation folder)."""
    override = os.environ.get("ZOOLOGY_DATA_DIR")
    if override:
        data_dir = Path(override).resolve()
    elif os.name == "nt":
        appdata = os.environ.get("APPDATA")
        base = Path(appdata) if appdata else Path.home() / "AppData" / "Roaming"
        data_dir = base / APP_NAME / "data"
    else:
        xdg = os.environ.get("XDG_DATA_HOME")
        base = Path(xdg) if xdg else Path.home() / ".local" / "share"
        data_dir = base / "zoology-lab-inventory" / "data"
    data_dir.mkdir(parents=True, exist_ok=True)
    return data_dir


def get_db_path() -> Path:
    return get_data_dir() / "zoology_inventory.db"


def get_backups_dir() -> Path:
    d = get_data_dir() / "backups"
    d.mkdir(parents=True, exist_ok=True)
    return d


def get_exports_dir() -> Path:
    d = get_data_dir() / "exports"
    d.mkdir(parents=True, exist_ok=True)
    return d
