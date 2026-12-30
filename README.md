# Zoology Laboratory Inventory Management System

**Institution:** Government Arts College, Salem – 7  
**Department:** Department of Zoology  
**Developed By:** Periyasamy M. (Department of Computer Science)

---

## Automatic Lightweight Windows `.exe` Installer via GitHub Actions

Every push to `main` (or `master`) automatically builds a **lightweight Windows `.exe` installer** (`Zoology-Lab-Inventory-Setup-1.0.0.exe`) using **Python 3 + PyWebView + native Windows WebView2 + SQLite + PyInstaller + Inno Setup (LZMA2/ultra64)**.

No Electron, no bundled Chromium, no Node.js runtime, and no background HTTP server are shipped in the desktop app.

### Prerequisite on Windows
- **Windows 10 / 11 (64-bit)** with **Microsoft Edge WebView2 Runtime** (already built into Windows 11 and most updated Windows 10 PCs).
- If WebView2 is missing, both the installer and the app show a clear prompt with the official Microsoft download link (`https://go.microsoft.com/fwlink/p/?LinkId=2124703`).

### How to Get the `.exe` Installer

1. Push this repository to GitHub.
2. Open your repository on GitHub and click the **Actions** tab.
3. Click the latest **Build Lightweight Python Windows Installer (.exe)** workflow run.
4. Check the job summary / logs for the actual measured `.exe` installer and unpacked folder sizes reported on `windows-latest`.
5. Scroll to **Artifacts** and download **Zoology-Lab-Inventory-Windows-Installer**.
6. Extract the ZIP and run `Zoology-Lab-Inventory-Setup-1.0.0.exe`.

*(Optional — Permanent Release Page)*  
To publish the installer on your GitHub **Releases** page, push a version tag:

```bash
git tag v1.0.0
git push origin v1.0.0
```

You can also trigger a build manually anytime via **Actions → Build Lightweight Python Windows Installer (.exe) → Run workflow**.

> **Benchmark Note:** Final Windows `.exe` installer size, startup time, and RAM usage must be measured on Windows (GitHub Actions logs the actual build sizes on `windows-latest`). No unverified Windows benchmark numbers are claimed in this repository.

### Where Installed App Data Is Stored on Windows

Your SQLite database and backups are stored in your user profile folder (preserved across updates and uninstalls):

```text
%APPDATA%\Zoology Lab Inventory\data\
  ├── zoology_inventory.db
  └── backups\
```

Before migrating any existing database schema, the app automatically writes a timestamped safety copy (`pre_migration_*.db`) into `backups\`.

---

## Desktop Application Features (`desktop_app/`)

- **6 Core Inventory Sections:** Dashboard, Equipment, Chemicals, Glassware, Specimens, and Charts
- **Dedicated Maintenance Management:** Links to any inventory item, records issue description, action taken (required when Completed), status (`Pending`, `In Progress`, `Completed`, `Damaged`), optional cost & next maintenance date, syncs item condition automatically, and provides per-item maintenance history
- **Simplified Essential Forms:** Required fields kept minimal with clear inline validation and duplicate prevention
- **Offline-First Modern Navy Blue & White UI:** Light & Dark themes (persisted in SQLite), zero external CDNs, inline SVG icons, fast search/filtering, pagination, toast notifications, and confirmation dialogs
- **Safe SQLite Layer:** WAL mode, foreign keys, automatic pre-migration backups, indexed queries, parameterized SQL, transactional writes, backup/restore with corruption validation, and CSV export

---

## Local Development & Verification

### Run Desktop App Tests (Python 3 stdlib only)
```bash
python3 -m unittest discover -s tests -v
```

### Run Desktop App Locally (requires Windows/desktop + `pywebview`)
```bash
pip install -r requirements.txt
python run_desktop.py
```

### Run Live Web Preview
```bash
npm install
npm run dev
```

Open `http://localhost:3000`.
