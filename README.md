# Zoology Laboratory Inventory Management System

**Institution:** Government Arts College, Salem – 7  
**Department:** Department of Zoology  
**Developed By:** Periyasamy M. (Department of Computer Science)

---

## Automatic Lightweight Windows `.exe` Installer via GitHub Actions

Every push to `main` (or `master`) automatically builds a **lightweight Windows `.exe` installer** (`Zoology-Lab-Inventory-Setup-1.0.0.exe`) using a tiny native launcher and LZMA2 compression — no Electron bloat, no Node.js or Python needed on the college laptop, and low RAM usage for low-end PCs.

### How to Get the `.exe` Installer

1. Push this repository to GitHub.
2. Open your repository on GitHub and click the **Actions** tab.
3. Click the latest **Build Lightweight Windows Installer (.exe)** workflow run.
4. Scroll to **Artifacts** and download **Zoology-Lab-Inventory-Windows-Installer**.
5. Extract the ZIP and run `Zoology-Lab-Inventory-Setup-1.0.0.exe` on Windows 10/11 (64-bit). It opens in a dedicated app window using the PC's built-in browser and includes a system tray icon (`Open`, `Open Data Folder`, `Exit`).

*(Optional — Permanent Release Page)*  
To publish the installer on your GitHub **Releases** page, push a version tag:

```bash
git tag v1.0.0
git push origin v1.0.0
```

You can also trigger a build manually anytime via **Actions → Build Lightweight Windows Installer (.exe) → Run workflow**.

### Where Installed App Data Is Stored on Windows

When installed via the `.exe`, your SQLite database, backups, and uploaded photos are safely stored in your user profile folder (preserved across app updates and uninstalls):

```text
%APPDATA%\Zoology Lab Inventory\data\
  ├── zoology_inventory.db
  ├── backups\
  └── uploads\
```

---

## Features Included

- First-run Administrator setup wizard (clean empty database with zero hardcoded credentials)
- Exact 13-entry collapsible sidebar navigation
- All 8 Zoology inventory categories (Equipment with individual asset tracking, Chemicals with batch-level FIFO expiry tracking, Glassware, Specimens with full taxonomy, Prepared Microscope Slides, Physical Educational Charts & Models, Consumables, and Other Materials)
- Atomic Stock In (with printable vouchers) and Stock Out (with negative-stock prevention)
- Student & Staff Issue & Return (partial returns, damaged returns, overdue alerts)
- Suppliers (optional GST and purchase history)
- 22 live reports with date/search filters, CSV, Excel (`.xlsx`), and Print/PDF export
- CSV/XLSX Import with preview, validation, and duplicate detection
- Safe SQLite Backup & Restore with validation
- Staff Management & activity audit log

---

## Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.
