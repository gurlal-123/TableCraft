import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import {
  clearSampleTransactionsAndCustomers,
  db,
  hashSecret,
  isValidVendorLicenseKey,
  logAudit,
  maskPasskey16,
  normalize16LetterPasskey,
  verifySecret,
} from './db.ts';

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export interface AuthUser {
  id: number;
  name: string;
  username: string;
  role: 'owner' | 'manager' | 'cashier' | 'chef' | 'waiter';
  branch_id: number;
  permissions: string[];
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signSessionToken(user: AuthUser): string {
  const payload = Buffer.from(
    JSON.stringify({
      id: user.id,
      name: user.name,
      username: user.username,
      role: user.role,
      branch_id: user.branch_id,
      permissions: user.permissions,
      exp: Date.now() + 24 * 60 * 60 * 1000,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string): AuthUser | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!decoded.exp || decoded.exp < Date.now()) return null;
    return {
      id: decoded.id,
      name: decoded.name,
      username: decoded.username,
      role: decoded.role,
      branch_id: decoded.branch_id,
      permissions: decoded.permissions || ['all'],
    };
  } catch {
    return null;
  }
}

export function getHostInstallationId(): string {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'host_installation_id'").get() as { value: string } | undefined;
  if (row?.value) return row.value;
  const generated = crypto.randomUUID();
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('host_installation_id', ?)").run(generated);
  return generated;
}

export function isRestaurantActivated(): boolean {
  if (process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0) {
    return true;
  }
  const claimed = db.prepare("SELECT value FROM settings WHERE key = 'owner_claimed'").get() as { value: string } | undefined;
  const licHash = db.prepare("SELECT value FROM settings WHERE key = 'restaurant_license_hash'").get() as { value: string } | undefined;
  return claimed?.value === 'true' && Boolean(licHash?.value);
}

export function getLicenseSummary(): {
  hostId: string;
  restaurantName: string;
  keyHint: string;
  activated: boolean;
} {
  const hostId = getHostInstallationId();
  const restaurantName =
    (db.prepare("SELECT value FROM settings WHERE key = 'restaurant_name'").get() as { value: string } | undefined)?.value ||
    'TableCraft Bistro';
  const keyHint =
    (db.prepare("SELECT value FROM settings WHERE key = 'restaurant_license_hint'").get() as { value: string } | undefined)?.value ||
    '****************';
  return {
    hostId,
    restaurantName,
    keyHint,
    activated: isRestaurantActivated(),
  };
}

export function activateRestaurant(params: {
  licenseKey: string;
  restaurantName: string;
  managerPin: string;
  cashierPin: string;
  startClean?: boolean;
}): { user: AuthUser; hostId: string } {
  if (isRestaurantActivated()) {
    throw new Error('This restaurant installation is already activated.');
  }

  const cleanKey = normalize16LetterPasskey(params.licenseKey || '');
  if (!isValidVendorLicenseKey(cleanKey)) {
    throw new Error('Invalid confidential 16-letter Restaurant License Key. Contact your software provider.');
  }

  const managerPin = (params.managerPin || '').trim();
  const cashierPin = (params.cashierPin || '').trim();
  if (managerPin.length < 4 || cashierPin.length < 4) {
    throw new Error('Manager and Cashier passwords/PINs must each be at least 4 characters.');
  }

  const cleanName = (params.restaurantName || '').trim() || 'TableCraft Bistro';
  const licHash = hashSecret(cleanKey);
  const licHint = maskPasskey16(cleanKey);
  const hostId = getHostInstallationId();

  const tx = db.transaction(() => {
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('restaurant_license_hash', ?)").run(licHash);
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('restaurant_license_hint', ?)").run(licHint);
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('owner_claimed', 'true')").run();
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('restaurant_name', ?)").run(cleanName);
    db.prepare('UPDATE branches SET name = ? WHERE id = 1').run(cleanName);

    db.prepare("UPDATE users SET pin_hash = ?, name = 'Manager', is_active = 1, permissions_json = '[\"all\"]' WHERE role = 'manager'").run(
      hashSecret(managerPin)
    );
    db.prepare(
      "UPDATE users SET pin_hash = ?, name = 'Cashier', is_active = 1, permissions_json = '[\"dashboard\",\"pos\",\"orders\",\"customers\",\"inventory\",\"staff\",\"marketing\",\"reports\",\"ai\"]' WHERE role = 'cashier'"
    ).run(hashSecret(cashierPin));
  });
  tx();

  if (params.startClean) {
    clearSampleTransactionsAndCustomers('Manager');
  }

  const managerRow = db.prepare("SELECT * FROM users WHERE role = 'manager' AND is_active = 1 ORDER BY id ASC LIMIT 1").get() as
    | {
        id: number;
        name: string;
        username: string;
        role: AuthUser['role'];
        branch_id: number;
        permissions_json: string;
      }
    | undefined;

  if (!managerRow) {
    throw new Error('Manager role record is missing.');
  }

  logAudit('Manager', 'ACTIVATE_RESTAURANT', 'Security', `Activated "${cleanName}" with confidential key ${licHint}`);

  return {
    hostId,
    user: {
      id: managerRow.id,
      name: 'Manager',
      username: managerRow.username,
      role: 'manager',
      branch_id: managerRow.branch_id,
      permissions: JSON.parse(managerRow.permissions_json),
    },
  };
}

export function verifyDevicePairingKey(licenseKey: string): boolean {
  if (!isRestaurantActivated()) return false;
  const cleanKey = normalize16LetterPasskey(licenseKey || '');
  if (!cleanKey) return false;
  const licRow = db.prepare("SELECT value FROM settings WHERE key = 'restaurant_license_hash'").get() as { value: string } | undefined;
  if (!licRow?.value) return false;
  return verifySecret(cleanKey, licRow.value);
}

export function updateRolePin(role: 'manager' | 'cashier', newPin: string, actorName: string): void {
  const cleanPin = newPin.trim();
  if (cleanPin.length < 4) {
    throw new Error('Password / PIN must be at least 4 characters.');
  }
  const result = db.prepare('UPDATE users SET pin_hash = ? WHERE role = ? AND is_active = 1').run(hashSecret(cleanPin), role);
  if (result.changes === 0) {
    throw new Error(`Active ${role} account not found.`);
  }
  logAudit(actorName, 'ROTATE_ROLE_PIN', 'Security', `Updated password/PIN for ${role}`);
}

export function authenticateUser(username: string, passcode: string): AuthUser | null {
  const normalizedRole = username.trim().toLowerCase();
  const userRow = db
    .prepare('SELECT * FROM users WHERE username = ? AND is_active = 1')
    .get(normalizedRole) as
    | {
        id: number;
        name: string;
        username: string;
        role: AuthUser['role'];
        pin_hash: string;
        branch_id: number;
        permissions_json: string;
      }
    | undefined;

  if (!userRow) return null;

  if (userRow.role === 'manager' && process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0) {
    const expected = Buffer.from(process.env.ADMIN_PASSCODE.trim());
    const actual = Buffer.from(passcode.trim());
    if (expected.length === actual.length && crypto.timingSafeEqual(expected, actual)) {
      return {
        id: userRow.id,
        name: 'Manager',
        username: userRow.username,
        role: userRow.role,
        branch_id: userRow.branch_id,
        permissions: JSON.parse(userRow.permissions_json),
      };
    }
  }

  if (!verifySecret(passcode.trim(), userRow.pin_hash)) {
    return null;
  }

  const roleTitle = userRow.role.charAt(0).toUpperCase() + userRow.role.slice(1);
  return {
    id: userRow.id,
    name: roleTitle,
    username: userRow.username,
    role: userRow.role,
    branch_id: userRow.branch_id,
    permissions: JSON.parse(userRow.permissions_json),
  };
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = header.slice(7);
  const user = verifySessionToken(token);
  if (!user) {
    res.status(401).json({ error: 'Session expired or invalid' });
    return;
  }
  req.user = user;
  next();
}

export function requireRole(allowedRoles: AuthUser['role'][]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({ error: 'Insufficient role permissions for this action' });
      return;
    }
    next();
  };
}
