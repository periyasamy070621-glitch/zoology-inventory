# -*- mode: python ; coding: utf-8 -*-
"""Lean PyInstaller spec for Zoology Laboratory Inventory Management System."""

from pathlib import Path

ROOT = Path(SPECPATH)
ICON_PATH = ROOT / "electron" / "icon.ico"

datas = [
    (str(ROOT / "desktop_app" / "ui"), "desktop_app/ui"),
]
if ICON_PATH.exists():
    datas.append((str(ICON_PATH), "."))

# Exclude heavy / unused packages so bundle stays minimal
excludes = [
    "tkinter",
    "unittest",
    "pydoc",
    "doctest",
    "test",
    "tests",
    "matplotlib",
    "numpy",
    "scipy",
    "pandas",
    "PIL",
    "cv2",
    "torch",
    "pytest",
    "setuptools",
    "pip",
    "wheel",
    "IPython",
    "jupyter",
    "webview.platforms.gtk",
    "webview.platforms.qt",
    "webview.platforms.cocoa",
    "webview.platforms.android",
]

a = Analysis(
    [str(ROOT / "run_desktop.py")],
    pathex=[str(ROOT)],
    binaries=[],
    datas=datas,
    hiddenimports=[
        "webview.platforms.edgechromium",
        "webview.platforms.winforms",
        "clr",
        "pythonnet",
    ],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=excludes,
    noarchive=False,
    optimize=2,
)

pyz = PYZ(a.pure, a.zipped_data)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="ZoologyLabInventory",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=str(ICON_PATH) if ICON_PATH.exists() else None,
)

coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    name="ZoologyLabInventory",
)
