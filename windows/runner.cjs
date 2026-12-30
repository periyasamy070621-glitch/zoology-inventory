'use strict';

const fs = require('fs');
const path = require('path');

const appRoot = path.resolve(__dirname, '..');
const dataDir =
  process.env.ZOOLOGY_DATA_DIR ||
  path.join(process.env.APPDATA || appRoot, 'Zoology Lab Inventory', 'data');
const staticDir =
  process.env.ZOOLOGY_STATIC_DIR || path.join(appRoot, 'dist');

if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

process.env.ZOOLOGY_EMBEDDED = '1';
process.env.ZOOLOGY_DATA_DIR = dataDir;
process.env.ZOOLOGY_STATIC_DIR = staticDir;
process.env.NODE_ENV = 'production';
process.env.HOST = '127.0.0.1';

const { startServer } = require(path.join(__dirname, 'server.cjs'));

let httpServer = null;

function shutdown() {
  if (httpServer) {
    try {
      httpServer.close();
    } catch (_) {
      // ignore close errors
    }
    httpServer = null;
  }
  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

// Exit cleanly if the parent native launcher closes stdin
if (process.stdin) {
  process.stdin.resume();
  process.stdin.on('end', shutdown);
  process.stdin.on('error', shutdown);
}

startServer({
  port: 0,
  host: '127.0.0.1',
  staticDir: staticDir,
  isProduction: true,
})
  .then(function (started) {
    httpServer = started.server;
    var url = 'http://127.0.0.1:' + started.port;
    process.stdout.write('APP_URL=' + url + '\n');
  })
  .catch(function (err) {
    process.stderr.write(
      'STARTUP_ERROR=' + (err && err.message ? err.message : String(err)) + '\n'
    );
    process.exit(1);
  });
