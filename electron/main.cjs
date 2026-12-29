const { app, BrowserWindow, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');

let mainWindow = null;
let httpServer = null;
let boundPort = null;

// Prevent multiple instances from opening the same SQLite database simultaneously
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function getIconPath() {
  const ico = path.join(__dirname, 'icon.ico');
  if (fs.existsSync(ico)) return ico;
  const png = path.join(__dirname, 'icon.png');
  if (fs.existsSync(png)) return png;
  return undefined;
}

async function createAppWindow() {
  const appRoot = path.resolve(__dirname, '..');
  const dataDir = path.join(app.getPath('userData'), 'data');
  const staticDir = path.join(appRoot, 'dist');
  const serverBundle = path.join(appRoot, 'dist-server', 'server.cjs');

  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  process.env.ZOOLOGY_EMBEDDED = '1';
  process.env.ZOOLOGY_DATA_DIR = dataDir;
  process.env.ZOOLOGY_STATIC_DIR = staticDir;
  process.env.NODE_ENV = 'production';
  process.env.HOST = '127.0.0.1';

  // Require the bundled Express + SQLite server after setting ZOOLOGY_DATA_DIR
  const { startServer } = require(serverBundle);
  const started = await startServer({
    port: 0, // Bind to an available loopback port automatically
    host: '127.0.0.1',
    staticDir,
    isProduction: true,
  });

  httpServer = started.server;
  boundPort = started.port;
  const appOrigin = `http://127.0.0.1:${boundPort}`;

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 840,
    minWidth: 1024,
    minHeight: 680,
    title: 'Zoology Laboratory Inventory Management System — Government Arts College, Salem – 7',
    backgroundColor: '#F4F6F9',
    autoHideMenuBar: true,
    icon: getIconPath(),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Allow downloads & internal app navigation; open external http(s) links safely in default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(appOrigin)) {
      return { action: 'allow' };
    }
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(appOrigin) && !url.startsWith('blob:') && !url.startsWith('data:')) {
      event.preventDefault();
      if (url.startsWith('https://') || url.startsWith('http://')) {
        shell.openExternal(url);
      }
    }
  });

  await mainWindow.loadURL(appOrigin);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  if (!gotLock) return;
  try {
    await createAppWindow();
  } catch (err) {
    dialog.showErrorBox(
      'Startup Error — Zoology Lab Inventory',
      `The application could not start its local database server.\n\n${err && err.message ? err.message : String(err)}`
    );
    app.quit();
  }

  app.on('activate', async () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      await createAppWindow();
    }
  });
});

app.on('before-quit', () => {
  if (httpServer) {
    try {
      httpServer.close();
    } catch {
      // ignore close errors on exit
    }
    httpServer = null;
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
