import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { getDb, isDatabaseBootstrapped } from './server/db.ts';
import {
  hashPassword,
  verifyPassword,
  createSession,
  deleteSession,
  requireAuth,
  logActivity,
  type AuthedRequest,
} from './server/auth.ts';
import inventoryRoutes from './server/routes/inventory.ts';
import operationsRoutes from './server/routes/operations.ts';
import adminRoutes from './server/routes/admin.ts';

export interface ServerOptions {
  port?: number;
  host?: string;
  staticDir?: string;
  isProduction?: boolean;
}

export async function startServer(options: ServerOptions = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true, limit: '5mb' }));

  // Initialize SQLite schema and static seed data (roles, 8 categories, defaults)
  getDb();

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // ==================== AUTH & FIRST-RUN SETUP ROUTES ====================
  app.get('/api/auth/status', (_req, res) => {
    const db = getDb();
    res.json({
      bootstrapped: isDatabaseBootstrapped(db),
      institution: 'Government Arts College, Salem – 7',
      department: 'Department of Zoology',
      systemTitle: 'Zoology Laboratory Inventory Management System',
    });
  });

  app.post('/api/auth/setup', (req, res) => {
    const db = getDb();
    if (isDatabaseBootstrapped(db)) {
      res.status(409).json({ error: 'System administrator has already been configured. Please sign in.' });
      return;
    }

    const fullName = String(req.body?.full_name || '').trim();
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    const email = String(req.body?.email || '').trim() || null;

    if (!fullName || !username || username.length < 3 || password.length < 6) {
      res.status(400).json({ error: 'Full name, username (3+ chars), and password (6+ chars) are required.' });
      return;
    }

    const role = db.prepare(`SELECT id FROM roles WHERE name = 'Administrator'`).get() as { id: number };
    try {
      const info = db
        .prepare(
          `INSERT INTO staff_users (full_name, username, email, password_hash, role_id, department)
           VALUES (?, ?, ?, ?, ?, 'Department of Zoology')`
        )
        .run(fullName, username, email, hashPassword(password), role.id);

      const userId = Number(info.lastInsertRowid);
      const { token, expiresAt } = createSession(userId);
      const user = db
        .prepare(
          `SELECT u.id, u.full_name, u.username, u.email, u.phone, u.staff_code, u.department, u.is_active, u.last_login_at, r.name AS role
           FROM staff_users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?`
        )
        .get(userId);

      logActivity(
        { id: userId, full_name: fullName, username, email, phone: null, staff_code: null, department: 'Department of Zoology', role: 'Administrator', is_active: 1, last_login_at: null },
        'INITIAL_SETUP',
        'Authentication',
        username,
        'Created initial Administrator account via setup wizard'
      );

      res.status(201).json({ token, expiresAt, user, message: 'Administrator account created successfully.' });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error && err.message.includes('UNIQUE') ? 'Username is already taken.' : 'Setup failed.' });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    const db = getDb();
    if (!isDatabaseBootstrapped(db)) {
      res.status(400).json({ error: 'No administrator account exists yet. Complete initial setup first.' });
      return;
    }
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');

    if (!username || !password) {
      res.status(400).json({ error: 'Username and password are required.' });
      return;
    }

    const row = db
      .prepare(
        `SELECT u.id, u.full_name, u.username, u.email, u.phone, u.staff_code, u.department, u.password_hash, u.is_active, u.last_login_at, r.name AS role
         FROM staff_users u JOIN roles r ON r.id = u.role_id
         WHERE u.username = ?`
      )
      .get(username) as
      | {
          id: number;
          full_name: string;
          username: string;
          email: string | null;
          phone: string | null;
          staff_code: string | null;
          department: string;
          password_hash: string;
          is_active: number;
          last_login_at: string | null;
          role: 'Administrator' | 'Staff';
        }
      | undefined;

    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: 'Invalid username or password.' });
      return;
    }
    if (row.is_active !== 1) {
      res.status(403).json({ error: 'This staff account has been deactivated. Contact the Administrator.' });
      return;
    }

    const { token, expiresAt } = createSession(row.id);
    const { password_hash: _ignored, ...safeUser } = row;
    logActivity(safeUser, 'LOGIN', 'Authentication', safeUser.username, 'Staff signed in');
    res.json({ token, expiresAt, user: safeUser });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: req.user });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    if (req.sessionTokenHash) {
      deleteSession(req.sessionTokenHash);
    }
    logActivity(req.user, 'LOGOUT', 'Authentication', req.user?.username, 'Staff signed out');
    res.json({ message: 'Signed out successfully.' });
  });

  // Mount domain API routes
  app.use('/api', inventoryRoutes);
  app.use('/api', operationsRoutes);
  app.use('/api', adminRoutes);

  // Unknown API routes -> JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Vite middleware (dev) or static dist (prod)
  const isProd = options.isProduction ?? process.env.NODE_ENV === 'production';
  if (isProd) {
    const distPath = path.resolve(options.staticDir || process.env.ZOOLOGY_STATIC_DIR || path.resolve(process.cwd(), 'dist'));
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexHtml = path.resolve(distPath, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  // Error handler (never leak raw stack traces)
  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[Server Error]', err.message);
    res.status(500).json({ error: 'An unexpected server error occurred. Please try again.' });
  });

  const PORT = options.port ?? (Number(process.env.PORT) || 3000);
  const HOST = options.host || process.env.HOST || '0.0.0.0';

  return new Promise<{ server: ReturnType<typeof app.listen>; port: number }>((resolve, reject) => {
    const server = app.listen(PORT, HOST, () => {
      const addr = server.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : PORT;
      console.log(`Zoology Laboratory Inventory Management System running on http://${HOST}:${boundPort}`);
      resolve({ server, port: boundPort });
    });
    server.on('error', reject);
  });
}

if (process.env.ZOOLOGY_EMBEDDED !== '1') {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
