import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { getDb, getSetting } from './db.ts';

export interface AuthUser {
  id: number;
  full_name: string;
  username: string;
  email: string | null;
  phone: string | null;
  staff_code: string | null;
  department: string;
  role: 'Administrator' | 'Staff';
  is_active: number;
  last_login_at: string | null;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
  sessionTokenHash?: string;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  if (!stored || !stored.startsWith('scrypt$')) return false;
  const parts = stored.split('$');
  if (parts.length !== 3) return false;
  const [, salt, hexHash] = parts;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hexHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function createSession(userId: number): { token: string; expiresAt: string } {
  const db = getDb();
  const timeoutMinutes = Math.max(5, Math.min(1440, parseInt(getSetting(db, 'session_timeout_minutes', '60'), 10) || 60));
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + timeoutMinutes * 60 * 1000).toISOString();

  // Purge expired sessions opportunistically
  db.prepare(`DELETE FROM sessions WHERE expires_at < ?`).run(new Date().toISOString());
  db.prepare(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)`).run(tokenHash, userId, expiresAt);
  db.prepare(`UPDATE staff_users SET last_login_at = datetime('now') WHERE id = ?`).run(userId);

  return { token, expiresAt };
}

export function deleteSession(tokenHash: string): void {
  const db = getDb();
  db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(tokenHash);
}

export function extractBearerToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    if (token.length >= 20) return token;
  }
  return null;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const db = getDb();
  const tokenHash = hashToken(token);
  const nowIso = new Date().toISOString();

  const row = db
    .prepare(
      `SELECT s.token_hash, s.expires_at,
              u.id, u.full_name, u.username, u.email, u.phone, u.staff_code, u.department, u.is_active, u.last_login_at,
              r.name as role
       FROM sessions s
       JOIN staff_users u ON u.id = s.user_id
       JOIN roles r ON r.id = u.role_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as (AuthUser & { token_hash: string; expires_at: string }) | undefined;

  if (!row || row.expires_at < nowIso || row.is_active !== 1) {
    if (row) {
      db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(tokenHash);
    }
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  // Sliding session refresh
  const timeoutMinutes = Math.max(5, Math.min(1440, parseInt(getSetting(db, 'session_timeout_minutes', '60'), 10) || 60));
  const nextExpires = new Date(Date.now() + timeoutMinutes * 60 * 1000).toISOString();
  db.prepare(`UPDATE sessions SET expires_at = ?, last_seen_at = datetime('now') WHERE token_hash = ?`).run(nextExpires, tokenHash);

  req.user = {
    id: row.id,
    full_name: row.full_name,
    username: row.username,
    email: row.email,
    phone: row.phone,
    staff_code: row.staff_code,
    department: row.department,
    role: row.role,
    is_active: row.is_active,
    last_login_at: row.last_login_at,
  };
  req.sessionTokenHash = tokenHash;
  next();
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (req.user?.role !== 'Administrator') {
      res.status(403).json({ error: 'Administrator privileges are required for this action.' });
      return;
    }
    next();
  });
}

export function logActivity(
  user: AuthUser | null | undefined,
  action: string,
  moduleName: string,
  entityRef?: string | null,
  details?: string | null
): void {
  try {
    const db = getDb();
    db.prepare(
      `INSERT INTO activity_logs (user_id, username, action, module, entity_ref, details) VALUES (?, ?, ?, ?, ?, ?)`
    ).run(user?.id ?? null, user?.username ?? 'system', action, moduleName, entityRef ?? null, details ?? null);
  } catch {
    // Do not interrupt primary transaction if logging fails
  }
}
