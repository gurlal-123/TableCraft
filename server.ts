import express, { type Response } from 'express';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import {
  BACKUP_DIR,
  DATA_DIR,
  DB_PATH,
  clearSampleTransactionsAndCustomers,
  db,
  exportFullBackup,
  hashSecret,
  initSchema,
  listBackupFiles,
  logAudit,
  restoreFromBackupContent,
  seedInitialData,
} from './src/server/db.ts';
import {
  activateRestaurant,
  authenticateUser,
  getHostInstallationId,
  getLicenseSummary,
  isRestaurantActivated,
  requireAuth,
  requireRole,
  signSessionToken,
  updateRolePin,
  verifyDevicePairingKey,
  verifySessionToken,
} from './src/server/auth.ts';
import { checkOllamaStatus, queryLocalAi } from './src/server/localAi.ts';

initSchema();
seedInitialData();

const app = express();
app.use(express.json({ limit: '10mb' }));

const sseClients = new Set<Response>();

function broadcastSync(sourcePath: string) {
  const payload = JSON.stringify({ type: 'sync', path: sourcePath, timestamp: Date.now() });
  for (const client of sseClients) {
    try {
      client.write(`data: ${payload}\n\n`);
    } catch {
      sseClients.delete(client);
    }
  }
}

function getLanHostUrls(port: number): string[] {
  const urls: string[] = [];
  const nets = os.networkInterfaces();
  for (const ifaces of Object.values(nets)) {
    if (!ifaces) continue;
    for (const iface of ifaces) {
      if (iface.family === 'IPv4' && !iface.internal) {
        urls.push(`http://${iface.address}:${port}`);
      }
    }
  }
  return Array.from(new Set(urls));
}

app.use('/api', (req, res, next) => {
  const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);
  const skipSync = req.path.startsWith('/auth/') || req.path === '/ai/chat';
  if (isMutation && !skipSync) {
    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 400) {
        broadcastSync(req.path);
      }
    });
  }
  next();
});

// Automatic background backup check every 6 hours if enabled
setInterval(() => {
  try {
    const enabled = db.prepare("SELECT value FROM settings WHERE key = 'auto_backup_enabled'").get() as { value: string } | undefined;
    if (enabled?.value === 'true') {
      const enc = (db.prepare("SELECT value FROM settings WHERE key = 'backup_encryption'").get() as { value: string } | undefined)?.value !== 'false';
      exportFullBackup(enc);
    }
  } catch {
    // non-fatal
  }
}, 6 * 60 * 60 * 1000);

// ---------- PUBLIC ROUTES ----------
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, mode: 'local-sqlite', timestamp: new Date().toISOString() });
});

app.get('/api/sync/stream', (req, res) => {
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  const user = token ? verifySessionToken(token) : null;
  if (!user) {
    res.status(401).json({ error: 'Authentication required for live sync' });
    return;
  }
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(`data: ${JSON.stringify({ type: 'connected', role: user.role, timestamp: Date.now() })}\n\n`);
  sseClients.add(res);
  const keepAlive = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(keepAlive);
      sseClients.delete(res);
    }
  }, 25000);
  req.on('close', () => {
    clearInterval(keepAlive);
    sseClients.delete(res);
  });
});

app.get('/api/auth/status', (_req, res) => {
  const activated = isRestaurantActivated();
  const hostId = getHostInstallationId();
  const restaurantName = (db.prepare("SELECT value FROM settings WHERE key = 'restaurant_name'").get() as { value: string } | undefined)?.value || 'TableCraft Bistro';
  const rows = db
    .prepare("SELECT id, username, role, shift FROM users WHERE is_active = 1 AND role IN ('manager', 'cashier') ORDER BY id ASC")
    .all() as { id: number; username: string; role: string; shift: string }[];
  const staffList = rows.map((r) => ({
    id: r.id,
    username: r.username,
    role: r.role,
    label: r.role.charAt(0).toUpperCase() + r.role.slice(1),
    shift: r.shift,
  }));
  res.json({ ownerClaimed: activated, restaurantName, hostId, staffList });
});

app.post('/api/auth/activate-restaurant', (req, res) => {
  try {
    const { licenseKey, passcode, restaurantName, managerPin, cashierPin, startClean } = req.body as {
      licenseKey?: string;
      passcode?: string;
      restaurantName?: string;
      managerPin?: string;
      cashierPin?: string;
      startClean?: boolean;
    };
    const { user, hostId } = activateRestaurant({
      licenseKey: licenseKey || passcode || '',
      restaurantName: restaurantName || 'TableCraft Bistro',
      managerPin: managerPin || '',
      cashierPin: cashierPin || '',
      startClean: Boolean(startClean),
    });
    const token = signSessionToken(user);
    res.json({ token, user, hostId });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to activate restaurant' });
  }
});

app.post('/api/auth/pair-device', (req, res) => {
  const { licenseKey } = req.body as { licenseKey?: string };
  if (!licenseKey || !licenseKey.trim()) {
    res.status(400).json({ error: 'Confidential 16-letter Restaurant License Key is required' });
    return;
  }
  const ok = verifyDevicePairingKey(licenseKey);
  if (!ok) {
    res.status(401).json({ error: 'License key does not match this restaurant host.' });
    return;
  }
  const hostId = getHostInstallationId();
  const restaurantName = (db.prepare("SELECT value FROM settings WHERE key = 'restaurant_name'").get() as { value: string } | undefined)?.value || 'TableCraft Bistro';
  logAudit('System', 'PAIR_DEVICE', 'Security', `Authorized new device session for ${restaurantName}`);
  res.json({ paired: true, hostId, restaurantName });
});

app.post('/api/auth/login', (req, res) => {
  const { username, passcode } = req.body as { username?: string; passcode?: string };
  if (!username || !passcode) {
    res.status(400).json({ error: 'Username and passcode are required' });
    return;
  }
  const user = authenticateUser(username, passcode);
  if (!user) {
    res.status(401).json({ error: 'Invalid username or passcode' });
    return;
  }
  logAudit(user.name, 'LOGIN', 'Auth', `Signed in as ${user.role}`);
  const token = signSessionToken(user);
  res.json({ token, user });
});

app.get('/api/public/qr-menu', (req, res) => {
  const branchId = Number(req.query.branchId || 1);
  const items = db
    .prepare('SELECT id, name, category, price, image_url, description, prep_time_mins, is_veg FROM menu_items WHERE branch_id = ? AND is_available = 1 ORDER BY category, name')
    .all(branchId);
  const restaurantName = (db.prepare("SELECT value FROM settings WHERE key = 'restaurant_name'").get() as { value: string } | undefined)?.value || 'TableCraft Bistro';
  const currency = (db.prepare("SELECT value FROM settings WHERE key = 'currency_symbol'").get() as { value: string } | undefined)?.value || '₹';
  const taxRate = Number((db.prepare("SELECT value FROM settings WHERE key = 'tax_rate'").get() as { value: string } | undefined)?.value || 5);
  const upiId = (db.prepare("SELECT value FROM settings WHERE key = 'upi_id'").get() as { value: string } | undefined)?.value || 'tablecraft@okaxis';
  const tables = db.prepare('SELECT id, table_number, zone FROM tables WHERE branch_id = ? ORDER BY id').all(branchId);
  res.json({ restaurantName, currency, taxRate, upiId, items, tables });
});

app.post('/api/public/qr-order', (req, res) => {
  const { tableId, customerName, customerPhone, items, notes, branchId = 1 } = req.body as {
    tableId?: number;
    customerName?: string;
    customerPhone?: string;
    items?: { menuItemId: number; qty: number; notes?: string }[];
    notes?: string;
    branchId?: number;
  };
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'At least one menu item is required' });
    return;
  }

  const taxRate = Number((db.prepare("SELECT value FROM settings WHERE key = 'tax_rate'").get() as { value: string } | undefined)?.value || 5);
  let subtotal = 0;
  const resolvedItems: { id: number; name: string; qty: number; price: number; cost: number; notes: string }[] = [];

  for (const item of items) {
    const qty = Math.max(1, Math.min(50, Math.floor(Number(item.qty) || 1)));
    const menuRow = db.prepare('SELECT id, name, price, cost FROM menu_items WHERE id = ? AND is_available = 1').get(item.menuItemId) as
      | { id: number; name: string; price: number; cost: number }
      | undefined;
    if (!menuRow) continue;
    subtotal += menuRow.price * qty;
    resolvedItems.push({ id: menuRow.id, name: menuRow.name, qty, price: menuRow.price, cost: menuRow.cost, notes: String(item.notes || '') });
  }

  if (resolvedItems.length === 0) {
    res.status(400).json({ error: 'No valid menu items selected' });
    return;
  }

  const taxAmount = Number(((subtotal * taxRate) / 100).toFixed(2));
  const total = Number((subtotal + taxAmount).toFixed(2));
  const orderNum = `QR-${Date.now().toString().slice(-5)}`;

  let customerId: number | null = null;
  if (customerPhone && customerPhone.trim().length >= 6) {
    const existing = db.prepare('SELECT id FROM customers WHERE phone = ?').get(customerPhone.trim()) as { id: number } | undefined;
    if (existing) {
      customerId = existing.id;
    } else if (customerName && customerName.trim()) {
      const cRes = db
        .prepare('INSERT INTO customers (name, phone, segment, branch_id) VALUES (?, ?, ?, ?)')
        .run(customerName.trim(), customerPhone.trim(), 'New', branchId);
      customerId = Number(cRes.lastInsertRowid);
    }
  }

  const oRes = db
    .prepare(
      'INSERT INTO orders (order_number, type, table_id, customer_id, branch_id, status, subtotal, discount_amount, tax_amount, total, payment_method, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .run(orderNum, 'qr-order', tableId || null, customerId, branchId, 'pending', subtotal, 0, taxAmount, total, 'unpaid', String(notes || 'QR Self-Order'));
  const orderId = Number(oRes.lastInsertRowid);

  const insertOi = db.prepare('INSERT INTO order_items (order_id, menu_item_id, name, qty, unit_price, unit_cost, notes, kds_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  for (const ri of resolvedItems) {
    insertOi.run(orderId, ri.id, ri.name, ri.qty, ri.price, ri.cost, ri.notes, 'queued');
  }

  if (tableId) {
    db.prepare("UPDATE tables SET status = 'occupied', current_order_id = ? WHERE id = ?").run(orderId, tableId);
  }
  logAudit(customerName || 'QR Guest', 'CREATE_QR_ORDER', 'Orders', `${orderNum} (${total})`);
  res.status(201).json({ orderId, orderNumber: orderNum, total });
});

// ---------- PROTECTED ROUTES ----------
app.use('/api', requireAuth);

app.get('/api/auth/me', (req, res) => {
  res.json({ user: req.user });
});

app.get('/api/branches', (_req, res) => {
  const branches = db.prepare('SELECT * FROM branches ORDER BY id ASC').all();
  res.json({ branches });
});

app.post('/api/branches', requireRole(['owner', 'manager']), (req, res) => {
  const { name, code, address, phone } = req.body as { name?: string; code?: string; address?: string; phone?: string };
  if (!name || !code) {
    res.status(400).json({ error: 'Branch name and code are required' });
    return;
  }
  const result = db.prepare('INSERT INTO branches (name, code, address, phone) VALUES (?, ?, ?, ?)').run(name.trim(), code.trim().toUpperCase(), address || '', phone || '');
  logAudit(req.user!.name, 'CREATE_BRANCH', 'Branches', `${name} (${code})`);
  res.status(201).json({ id: Number(result.lastInsertRowid) });
});

app.get('/api/dashboard', (req, res) => {
  const branchId = Number(req.query.branchId || 1);
  const todayStr = new Date().toISOString().slice(0, 10);

  const todaySales = db
    .prepare(
      `SELECT COUNT(*) as ordersToday,
              COALESCE(SUM(CASE WHEN status NOT IN ('cancelled','refunded') THEN total ELSE 0 END), 0) as salesToday
       FROM orders
       WHERE branch_id = ? AND date(created_at) = date(?)`
    )
    .get(branchId, todayStr) as { ordersToday: number; salesToday: number };

  const activeCustomers = (db.prepare('SELECT COUNT(*) as c FROM customers WHERE branch_id = ?').get(branchId) as { c: number }).c;
  const vipCustomers = (db.prepare("SELECT COUNT(*) as c FROM customers WHERE branch_id = ? AND segment = 'VIP'").get(branchId) as { c: number }).c;

  const topItems = db
    .prepare(
      `SELECT oi.name, SUM(oi.qty) as qty, SUM(oi.qty * oi.unit_price) as revenue
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE o.branch_id = ? AND o.status NOT IN ('cancelled','refunded')
       GROUP BY oi.name
       ORDER BY qty DESC
       LIMIT 5`
    )
    .all(branchId);

  const chartSeries: { label: string; revenue: number; expenses: number }[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000);
    const iso = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString('en-US', { weekday: 'short' });
    const revRow = db
      .prepare("SELECT COALESCE(SUM(total), 0) as r FROM orders WHERE branch_id = ? AND date(created_at) = date(?) AND status NOT IN ('cancelled','refunded')")
      .get(branchId, iso) as { r: number };
    const expRow = db
      .prepare('SELECT COALESCE(SUM(amount), 0) as e FROM expenses WHERE branch_id = ? AND date = ?')
      .get(branchId, iso) as { e: number };
    chartSeries.push({ label, revenue: Number(revRow.r.toFixed(2)), expenses: Number(expRow.e.toFixed(2)) });
  }

  const inventoryAlerts = db
    .prepare(
      `SELECT id, name, current_stock, min_stock, unit, expiry_date
       FROM inventory_items
       WHERE branch_id = ? AND (current_stock <= min_stock OR (expiry_date != '' AND date(expiry_date) <= date('now', '+3 days')))
       ORDER BY current_stock ASC`
    )
    .all(branchId);

  const feedbackSummary = db
    .prepare('SELECT COUNT(*) as count, COALESCE(AVG(rating), 0) as avgRating FROM customer_feedback')
    .get() as { count: number; avgRating: number };
  const recentFeedback = db.prepare('SELECT * FROM customer_feedback ORDER BY id DESC LIMIT 4').all();

  const staffPerf = db
    .prepare(
      `SELECT u.id, u.name, u.role, COALESCE(sa.orders_handled, 0) as ordersHandled, COALESCE(sa.status, 'off') as attendanceStatus
       FROM users u
       LEFT JOIN staff_attendance sa ON sa.user_id = u.id AND sa.date = ?
       WHERE u.branch_id = ? AND u.is_active = 1 AND u.role != 'owner'`
    )
    .all(todayStr, branchId);

  const activeKitchenOrders = (
    db
      .prepare("SELECT COUNT(*) as c FROM orders WHERE branch_id = ? AND status IN ('pending','preparing','ready')")
      .get(branchId) as { c: number }
  ).c;

  res.json({
    todaySales,
    activeCustomers,
    vipCustomers,
    activeKitchenOrders,
    topItems,
    chartSeries,
    inventoryAlerts,
    feedbackSummary,
    recentFeedback,
    staffPerf,
  });
});

// ---------- MENU & TABLES & RESERVATIONS ----------
app.get('/api/menu', (req, res) => {
  const branchId = Number(req.query.branchId || 1);
  const items = db.prepare('SELECT * FROM menu_items WHERE branch_id = ? ORDER BY category, name').all(branchId);
  res.json({ items });
});

app.post('/api/menu', requireRole(['owner', 'manager']), (req, res) => {
  const { name, category, price, cost, barcode, prep_time_mins, is_veg, description, branch_id = 1 } = req.body;
  if (!name || !category || price === undefined) {
    res.status(400).json({ error: 'Name, category, and price are required' });
    return;
  }
  const result = db
    .prepare(
      'INSERT INTO menu_items (name, category, price, cost, barcode, description, prep_time_mins, is_veg, branch_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .run(name, category, Number(price), Number(cost || 0), barcode || '', description || '', Number(prep_time_mins || 12), is_veg ? 1 : 0, branch_id);
  logAudit(req.user!.name, 'ADD_MENU_ITEM', 'Menu', name);
  res.status(201).json({ id: Number(result.lastInsertRowid) });
});

app.patch('/api/menu/:id', requireRole(['owner', 'manager', 'chef']), (req, res) => {
  const id = Number(req.params.id);
  const { is_available, price } = req.body as { is_available?: boolean; price?: number };
  if (is_available !== undefined) {
    db.prepare('UPDATE menu_items SET is_available = ? WHERE id = ?').run(is_available ? 1 : 0, id);
  }
  if (price !== undefined) {
    db.prepare('UPDATE menu_items SET price = ? WHERE id = ?').run(Number(price), id);
  }
  res.json({ ok: true });
});

app.get('/api/tables', (req, res) => {
  const branchId = Number(req.query.branchId || 1);
  const tables = db.prepare('SELECT * FROM tables WHERE branch_id = ? ORDER BY id ASC').all(branchId);
  res.json({ tables });
});

app.patch('/api/tables/:id', (req, res) => {
  const id = Number(req.params.id);
  const { status } = req.body as { status: string };
  if (!['available', 'occupied', 'reserved', 'cleaning'].includes(status)) {
    res.status(400).json({ error: 'Invalid table status' });
    return;
  }
  if (status === 'available' || status === 'cleaning') {
    db.prepare('UPDATE tables SET status = ?, current_order_id = NULL WHERE id = ?').run(status, id);
  } else {
    db.prepare('UPDATE tables SET status = ? WHERE id = ?').run(status, id);
  }
  res.json({ ok: true });
});

app.get('/api/reservations', (req, res) => {
  const branchId = Number(req.query.branchId || 1);
  const reservations = db
    .prepare(
      `SELECT r.*, t.table_number
       FROM reservations r
       LEFT JOIN tables t ON t.id = r.table_id
       WHERE r.branch_id = ?
       ORDER BY r.reserved_at ASC`
    )
    .all(branchId);
  res.json({ reservations });
});

app.post('/api/reservations', (req, res) => {
  const { customer_name, phone, table_id, guests, reserved_at, notes, branch_id = 1 } = req.body;
  if (!customer_name || !phone || !reserved_at) {
    res.status(400).json({ error: 'Guest name, phone, and time are required' });
    return;
  }
  const result = db
    .prepare('INSERT INTO reservations (customer_name, phone, table_id, guests, reserved_at, notes, branch_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(customer_name, phone, table_id || null, Number(guests || 2), reserved_at, notes || '', branch_id);
  if (table_id) {
    db.prepare("UPDATE tables SET status = 'reserved' WHERE id = ? AND status = 'available'").run(table_id);
  }
  logAudit(req.user!.name, 'CREATE_RESERVATION', 'Reservations', `${customer_name} (${guests} guests)`);
  res.status(201).json({ id: Number(result.lastInsertRowid) });
});

app.patch('/api/reservations/:id', (req, res) => {
  const id = Number(req.params.id);
  const { status } = req.body as { status: string };
  db.prepare('UPDATE reservations SET status = ? WHERE id = ?').run(status, id);
  res.json({ ok: true });
});

// ---------- ORDERS & POS & KDS ----------
app.get('/api/orders', (req, res) => {
  const branchId = Number(req.query.branchId || 1);
  const orders = db
    .prepare(
      `SELECT o.*, c.name as customer_name, c.phone as customer_phone, t.table_number, u.name as staff_name
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       LEFT JOIN tables t ON t.id = o.table_id
       LEFT JOIN users u ON u.id = o.staff_id
       WHERE o.branch_id = ?
       ORDER BY o.id DESC
       LIMIT 100`
    )
    .all(branchId) as Record<string, unknown>[];

  const itemStmt = db.prepare('SELECT * FROM order_items WHERE order_id = ?');
  const hydrated = orders.map((o) => ({
    ...o,
    items: itemStmt.all(o.id),
  }));
  res.json({ orders: hydrated });
});

app.post('/api/orders', (req, res) => {
  const {
    type = 'dine-in',
    tableId = null,
    customerId = null,
    branchId = 1,
    items,
    couponCode = '',
    manualDiscount = 0,
    paymentMethod = 'cash',
    paymentDetails = {},
    notes = '',
  } = req.body as {
    type?: 'dine-in' | 'takeaway' | 'delivery' | 'qr-order';
    tableId?: number | null;
    customerId?: number | null;
    branchId?: number;
    items?: { menuItemId: number; qty: number; notes?: string }[];
    couponCode?: string;
    manualDiscount?: number;
    paymentMethod?: 'cash' | 'upi' | 'card' | 'split' | 'unpaid';
    paymentDetails?: Record<string, unknown>;
    notes?: string;
  };

  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'Order must contain at least one item' });
    return;
  }

  const taxRate = Number((db.prepare("SELECT value FROM settings WHERE key = 'tax_rate'").get() as { value: string } | undefined)?.value || 5);
  const ptsPer100 = Number((db.prepare("SELECT value FROM settings WHERE key = 'loyalty_points_per_100'").get() as { value: string } | undefined)?.value || 5);

  let subtotal = 0;
  const resolvedItems: { id: number; name: string; qty: number; price: number; cost: number; notes: string }[] = [];

  for (const item of items) {
    const qty = Math.max(1, Math.floor(Number(item.qty) || 1));
    const menuRow = db.prepare('SELECT id, name, price, cost FROM menu_items WHERE id = ?').get(item.menuItemId) as
      | { id: number; name: string; price: number; cost: number }
      | undefined;
    if (!menuRow) continue;
    subtotal += menuRow.price * qty;
    resolvedItems.push({ id: menuRow.id, name: menuRow.name, qty, price: menuRow.price, cost: menuRow.cost, notes: String(item.notes || '') });
  }

  if (resolvedItems.length === 0) {
    res.status(400).json({ error: 'Invalid menu items' });
    return;
  }

  let discountAmount = Math.max(0, Number(manualDiscount) || 0);
  let appliedCoupon = '';
  if (couponCode && couponCode.trim()) {
    const coupon = db
      .prepare('SELECT * FROM coupons WHERE UPPER(code) = UPPER(?) AND active = 1')
      .get(couponCode.trim()) as
      | { id: number; code: string; discount_type: 'percent' | 'fixed'; discount_value: number; min_order: number }
      | undefined;
    if (coupon && subtotal >= coupon.min_order) {
      const couponDisc = coupon.discount_type === 'percent' ? (subtotal * coupon.discount_value) / 100 : coupon.discount_value;
      discountAmount += couponDisc;
      appliedCoupon = coupon.code;
      db.prepare('UPDATE coupons SET usage_count = usage_count + 1 WHERE id = ?').run(coupon.id);
    }
  }
  discountAmount = Math.min(subtotal, Number(discountAmount.toFixed(2)));
  const taxable = Math.max(0, subtotal - discountAmount);
  const taxAmount = Number(((taxable * taxRate) / 100).toFixed(2));
  const total = Number((taxable + taxAmount).toFixed(2));
  const orderNumber = `ORD-${Math.floor(1050 + Math.random() * 8900)}`;

  const initialStatus = paymentMethod === 'unpaid' ? 'pending' : 'preparing';

  const result = db
    .prepare(
      'INSERT INTO orders (order_number, type, table_id, customer_id, staff_id, branch_id, status, subtotal, discount_amount, coupon_code, tax_amount, total, payment_method, payment_details_json, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .run(
      orderNumber,
      type,
      tableId,
      customerId,
      req.user!.id,
      branchId,
      initialStatus,
      subtotal,
      discountAmount,
      appliedCoupon,
      taxAmount,
      total,
      paymentMethod,
      JSON.stringify(paymentDetails),
      notes
    );
  const orderId = Number(result.lastInsertRowid);

  const insertOi = db.prepare('INSERT INTO order_items (order_id, menu_item_id, name, qty, unit_price, unit_cost, notes, kds_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  for (const ri of resolvedItems) {
    insertOi.run(orderId, ri.id, ri.name, ri.qty, ri.price, ri.cost, ri.notes, 'queued');
  }

  if (tableId) {
    db.prepare("UPDATE tables SET status = 'occupied', current_order_id = ? WHERE id = ?").run(orderId, tableId);
  }

  if (customerId) {
    const earnedPoints = Math.floor((total / 100) * ptsPer100);
    db.prepare(
      `UPDATE customers
       SET total_spent = total_spent + ?,
           visit_count = visit_count + 1,
           loyalty_points = loyalty_points + ?,
           last_visit = datetime('now'),
           segment = CASE WHEN total_spent + ? >= 15000 THEN 'VIP' WHEN visit_count + 1 >= 3 THEN 'Regular' ELSE segment END
       WHERE id = ?`
    ).run(total, earnedPoints, total, customerId);
  }

  // Update staff handled count
  const todayStr = new Date().toISOString().slice(0, 10);
  db.prepare('UPDATE staff_attendance SET orders_handled = orders_handled + 1 WHERE user_id = ? AND date = ?').run(req.user!.id, todayStr);

  logAudit(req.user!.name, 'CREATE_ORDER', 'Orders', `${orderNumber} · ${paymentMethod} · ${total}`);
  res.status(201).json({
    order: {
      id: orderId,
      order_number: orderNumber,
      subtotal,
      discount_amount: discountAmount,
      tax_amount: taxAmount,
      total,
      payment_method: paymentMethod,
      items: resolvedItems,
    },
  });
});

app.patch('/api/orders/:id', (req, res) => {
  const id = Number(req.params.id);
  const { status, payment_method, discount_amount, refund_reason, kds_item_id, kds_status } = req.body as {
    status?: string;
    payment_method?: string;
    discount_amount?: number;
    refund_reason?: string;
    kds_item_id?: number;
    kds_status?: string;
  };

  const existing = db.prepare('SELECT * FROM orders WHERE id = ?').get(id) as
    | { id: number; order_number: string; table_id: number | null; subtotal: number; discount_amount: number; total: number }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }

  if (kds_item_id && kds_status) {
    db.prepare('UPDATE order_items SET kds_status = ? WHERE id = ? AND order_id = ?').run(kds_status, kds_item_id, id);
  }

  if (discount_amount !== undefined) {
    const taxRate = Number((db.prepare("SELECT value FROM settings WHERE key = 'tax_rate'").get() as { value: string } | undefined)?.value || 5);
    const disc = Math.min(existing.subtotal, Math.max(0, Number(discount_amount)));
    const taxable = existing.subtotal - disc;
    const tax = Number(((taxable * taxRate) / 100).toFixed(2));
    const total = Number((taxable + tax).toFixed(2));
    db.prepare("UPDATE orders SET discount_amount = ?, tax_amount = ?, total = ?, updated_at = datetime('now') WHERE id = ?").run(disc, tax, total, id);
  }

  if (payment_method) {
    db.prepare("UPDATE orders SET payment_method = ?, updated_at = datetime('now') WHERE id = ?").run(payment_method, id);
  }

  if (status) {
    db.prepare("UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, id);
    if (status === 'ready') {
      db.prepare("UPDATE order_items SET kds_status = 'ready' WHERE order_id = ?").run(id);
    }
    if (['completed', 'refunded', 'cancelled'].includes(status) && existing.table_id) {
      db.prepare("UPDATE tables SET status = 'available', current_order_id = NULL WHERE id = ?").run(existing.table_id);
    }
    if (status === 'refunded') {
      logAudit(req.user!.name, 'REFUND_ORDER', 'Orders', `${existing.order_number}: ${refund_reason || 'Customer refund'}`);
    } else {
      logAudit(req.user!.name, 'UPDATE_ORDER', 'Orders', `${existing.order_number} -> ${status}`);
    }
  }

  res.json({ ok: true });
});

// ---------- CUSTOMERS & FEEDBACK ----------
app.get('/api/customers', (req, res) => {
  const branchId = Number(req.query.branchId || 1);
  const customers = db.prepare('SELECT * FROM customers WHERE branch_id = ? ORDER BY total_spent DESC').all(branchId);
  res.json({ customers });
});

app.post('/api/customers', (req, res) => {
  const { name, phone, email = '', birthday = '', preferences = '', notes = '', segment = 'New', branch_id = 1 } = req.body;
  if (!name || !phone) {
    res.status(400).json({ error: 'Customer name and phone are required' });
    return;
  }
  const refCode = `TC-${name.trim().slice(0, 4).toUpperCase()}${Math.floor(10 + Math.random() * 89)}`;
  const result = db
    .prepare('INSERT INTO customers (name, phone, email, birthday, preferences, notes, segment, referral_code, branch_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(name.trim(), phone.trim(), email, birthday, preferences, notes, segment, refCode, branch_id);
  logAudit(req.user!.name, 'ADD_CUSTOMER', 'CRM', `${name} (${phone})`);
  res.status(201).json({ id: Number(result.lastInsertRowid) });
});

app.patch('/api/customers/:id', (req, res) => {
  const id = Number(req.params.id);
  const { notes, preferences, segment, loyalty_points } = req.body;
  if (notes !== undefined) db.prepare('UPDATE customers SET notes = ? WHERE id = ?').run(String(notes), id);
  if (preferences !== undefined) db.prepare('UPDATE customers SET preferences = ? WHERE id = ?').run(String(preferences), id);
  if (segment !== undefined) db.prepare('UPDATE customers SET segment = ? WHERE id = ?').run(String(segment), id);
  if (loyalty_points !== undefined) db.prepare('UPDATE customers SET loyalty_points = ? WHERE id = ?').run(Number(loyalty_points), id);
  res.json({ ok: true });
});

app.get('/api/customers/:id/history', (req, res) => {
  const id = Number(req.params.id);
  const orders = db.prepare('SELECT * FROM orders WHERE customer_id = ? ORDER BY id DESC LIMIT 25').all(id);
  const feedback = db.prepare('SELECT * FROM customer_feedback WHERE customer_id = ? ORDER BY id DESC').all(id);
  res.json({ orders, feedback });
});

app.get('/api/feedback', (_req, res) => {
  const feedback = db.prepare('SELECT * FROM customer_feedback ORDER BY id DESC LIMIT 50').all();
  res.json({ feedback });
});

app.post('/api/feedback', (req, res) => {
  const { customer_id = null, customer_name = 'Guest', rating, comment = '', channel = 'POS' } = req.body;
  if (!rating || rating < 1 || rating > 5) {
    res.status(400).json({ error: 'Rating must be between 1 and 5' });
    return;
  }
  const result = db
    .prepare('INSERT INTO customer_feedback (customer_id, customer_name, rating, comment, channel) VALUES (?, ?, ?, ?, ?)')
    .run(customer_id, customer_name, Number(rating), comment, channel);
  res.status(201).json({ id: Number(result.lastInsertRowid) });
});

// ---------- INVENTORY, SUPPLIERS, POs & WASTE ----------
app.get('/api/inventory', (req, res) => {
  const branchId = Number(req.query.branchId || 1);
  const items = db
    .prepare(
      `SELECT i.*, s.name as supplier_name
       FROM inventory_items i
       LEFT JOIN suppliers s ON s.id = i.supplier_id
       WHERE i.branch_id = ?
       ORDER BY (i.current_stock <= i.min_stock) DESC, i.name ASC`
    )
    .all(branchId);
  const suppliers = db.prepare('SELECT * FROM suppliers ORDER BY name ASC').all();
  const purchaseOrders = db
    .prepare(
      `SELECT po.*, s.name as supplier_name
       FROM purchase_orders po
       LEFT JOIN suppliers s ON s.id = po.supplier_id
       WHERE po.branch_id = ?
       ORDER BY po.id DESC`
    )
    .all(branchId);
  const wasteLogs = db.prepare('SELECT * FROM waste_logs WHERE branch_id = ? ORDER BY id DESC LIMIT 30').all(branchId);
  res.json({ items, suppliers, purchaseOrders, wasteLogs });
});

app.post('/api/inventory', requireRole(['owner', 'manager', 'chef']), (req, res) => {
  const { name, sku, category, unit, current_stock, min_stock, daily_usage, cost_per_unit, expiry_date, supplier_id, branch_id = 1 } = req.body;
  if (!name || !sku) {
    res.status(400).json({ error: 'Item name and SKU are required' });
    return;
  }
  const result = db
    .prepare(
      'INSERT INTO inventory_items (name, sku, category, unit, current_stock, min_stock, daily_usage, cost_per_unit, expiry_date, supplier_id, branch_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .run(name, sku, category || 'Ingredients', unit || 'kg', Number(current_stock || 0), Number(min_stock || 5), Number(daily_usage || 1), Number(cost_per_unit || 0), expiry_date || '', supplier_id || null, branch_id);
  logAudit(req.user!.name, 'ADD_INVENTORY', 'Inventory', `${name} (${sku})`);
  res.status(201).json({ id: Number(result.lastInsertRowid) });
});

app.patch('/api/inventory/:id', (req, res) => {
  const id = Number(req.params.id);
  const { current_stock } = req.body;
  if (current_stock !== undefined) {
    db.prepare("UPDATE inventory_items SET current_stock = ?, updated_at = datetime('now') WHERE id = ?").run(Math.max(0, Number(current_stock)), id);
  }
  res.json({ ok: true });
});

app.post('/api/suppliers', requireRole(['owner', 'manager']), (req, res) => {
  const { name, contact_person = '', phone = '', email = '', category = 'Produce', branch_id = 1 } = req.body;
  if (!name) {
    res.status(400).json({ error: 'Supplier name required' });
    return;
  }
  const result = db
    .prepare('INSERT INTO suppliers (name, contact_person, phone, email, category, branch_id) VALUES (?, ?, ?, ?, ?, ?)')
    .run(name, contact_person, phone, email, category, branch_id);
  res.status(201).json({ id: Number(result.lastInsertRowid) });
});

app.post('/api/purchase-orders', requireRole(['owner', 'manager', 'chef']), (req, res) => {
  const { supplier_id, items, branch_id = 1 } = req.body as {
    supplier_id: number;
    items: { inventoryItemId?: number; name: string; qty: number; unit: string; unitCost: number }[];
    branch_id?: number;
  };
  if (!supplier_id || !Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'Supplier and items required' });
    return;
  }
  const totalCost = items.reduce((s, i) => s + Number(i.qty) * Number(i.unitCost), 0);
  const poNumber = `PO-2026-${Math.floor(100 + Math.random() * 899)}`;
  const result = db
    .prepare('INSERT INTO purchase_orders (po_number, supplier_id, status, total_cost, items_json, branch_id) VALUES (?, ?, ?, ?, ?, ?)')
    .run(poNumber, supplier_id, 'ordered', totalCost, JSON.stringify(items), branch_id);
  logAudit(req.user!.name, 'CREATE_PO', 'Inventory', `${poNumber} · ${totalCost}`);
  res.status(201).json({ id: Number(result.lastInsertRowid), po_number: poNumber });
});

app.patch('/api/purchase-orders/:id/receive', requireRole(['owner', 'manager', 'chef']), (req, res) => {
  const id = Number(req.params.id);
  const po = db.prepare('SELECT * FROM purchase_orders WHERE id = ?').get(id) as
    | { id: number; po_number: string; status: string; items_json: string }
    | undefined;
  if (!po || po.status === 'received') {
    res.status(400).json({ error: 'PO not found or already received' });
    return;
  }
  const items = JSON.parse(po.items_json) as { inventoryItemId?: number; name: string; qty: number }[];
  for (const item of items) {
    if (item.inventoryItemId) {
      db.prepare("UPDATE inventory_items SET current_stock = current_stock + ?, updated_at = datetime('now') WHERE id = ?").run(Number(item.qty), item.inventoryItemId);
    } else {
      db.prepare("UPDATE inventory_items SET current_stock = current_stock + ?, updated_at = datetime('now') WHERE name = ?").run(Number(item.qty), item.name);
    }
  }
  db.prepare("UPDATE purchase_orders SET status = 'received', received_at = datetime('now') WHERE id = ?").run(id);
  logAudit(req.user!.name, 'RECEIVE_PO', 'Inventory', po.po_number);
  res.json({ ok: true });
});

app.post('/api/waste', (req, res) => {
  const { inventory_item_id, quantity, reason = 'Spoilage', branch_id = 1 } = req.body;
  const inv = db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(Number(inventory_item_id)) as
    | { id: number; name: string; unit: string; current_stock: number; cost_per_unit: number }
    | undefined;
  if (!inv) {
    res.status(404).json({ error: 'Inventory item not found' });
    return;
  }
  const qty = Math.max(0.01, Number(quantity));
  const costLoss = Number((qty * inv.cost_per_unit).toFixed(2));
  db.prepare('UPDATE inventory_items SET current_stock = MAX(0, current_stock - ?) WHERE id = ?').run(qty, inv.id);
  db.prepare('INSERT INTO waste_logs (inventory_item_id, item_name, quantity, unit, reason, cost_loss, logged_by, branch_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(inv.id, inv.name, qty, inv.unit, reason, costLoss, req.user!.name, branch_id);
  logAudit(req.user!.name, 'LOG_WASTE', 'Inventory', `${inv.name} -${qty}${inv.unit} (${reason})`);
  res.status(201).json({ ok: true });
});

// ---------- STAFF MANAGEMENT ----------
app.get('/api/staff', (req, res) => {
  const branchId = Number(req.query.branchId || 1);
  const staff = db
    .prepare('SELECT id, name, username, role, phone, salary_monthly, shift, permissions_json, branch_id, is_active FROM users WHERE branch_id = ? AND is_active = 1 ORDER BY id ASC')
    .all(branchId);
  const attendance = db
    .prepare(
      `SELECT sa.*, u.name, u.role
       FROM staff_attendance sa
       JOIN users u ON u.id = sa.user_id
       ORDER BY sa.id DESC LIMIT 40`
    )
    .all();
  const tasks = db
    .prepare(
      `SELECT st.*, u.name as assignee_name
       FROM staff_tasks st
       JOIN users u ON u.id = st.user_id
       ORDER BY st.id DESC`
    )
    .all();
  res.json({ staff, attendance, tasks });
});

app.post('/api/staff', requireRole(['owner', 'manager']), (req, res) => {
  const { name, username, role = 'cashier', pin = '1234', phone = '', salary_monthly = 20000, shift = 'Morning', branch_id = 1 } = req.body;
  if (!name || !username || !pin) {
    res.status(400).json({ error: 'Name, username, and PIN are required' });
    return;
  }
  const hash = hashSecret(String(pin));
  const perms =
    role === 'owner' || role === 'manager'
      ? '["all"]'
      : '["dashboard","pos","orders","customers","marketing","ai"]';
  const result = db
    .prepare('INSERT INTO users (name, username, role, pin_hash, phone, salary_monthly, shift, permissions_json, branch_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(name, username.trim().toLowerCase(), role, hash, phone, Number(salary_monthly), shift, perms, branch_id);
  logAudit(req.user!.name, 'ADD_STAFF', 'Staff', `${name} (${role})`);
  res.status(201).json({ id: Number(result.lastInsertRowid) });
});

app.patch('/api/staff/:id', requireRole(['owner', 'manager']), (req, res) => {
  const id = Number(req.params.id);
  const { role, shift, salary_monthly, is_active, new_pin } = req.body;
  if (role) db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
  if (shift) db.prepare('UPDATE users SET shift = ? WHERE id = ?').run(shift, id);
  if (salary_monthly !== undefined) db.prepare('UPDATE users SET salary_monthly = ? WHERE id = ?').run(Number(salary_monthly), id);
  if (is_active !== undefined) db.prepare('UPDATE users SET is_active = ? WHERE id = ?').run(is_active ? 1 : 0, id);
  if (new_pin && String(new_pin).length >= 4) db.prepare('UPDATE users SET pin_hash = ? WHERE id = ?').run(hashSecret(String(new_pin)), id);
  res.json({ ok: true });
});

app.post('/api/staff/attendance', (req, res) => {
  const { user_id, shift = 'Morning', status = 'present' } = req.body;
  const uid = Number(user_id || req.user!.id);
  const dateStr = new Date().toISOString().slice(0, 10);
  const timeStr = new Date().toTimeString().slice(0, 5);
  const result = db
    .prepare('INSERT INTO staff_attendance (user_id, date, clock_in, shift, status) VALUES (?, ?, ?, ?, ?)')
    .run(uid, dateStr, timeStr, shift, status);
  res.status(201).json({ id: Number(result.lastInsertRowid) });
});

app.patch('/api/staff/attendance/:id/clockout', (req, res) => {
  const id = Number(req.params.id);
  const timeStr = new Date().toTimeString().slice(0, 5);
  db.prepare('UPDATE staff_attendance SET clock_out = ? WHERE id = ?').run(timeStr, id);
  res.json({ ok: true });
});

app.post('/api/staff/tasks', (req, res) => {
  const { user_id, title, priority = 'normal', due_date = '' } = req.body;
  if (!user_id || !title) {
    res.status(400).json({ error: 'Assignee and task title required' });
    return;
  }
  const result = db
    .prepare('INSERT INTO staff_tasks (user_id, title, priority, due_date) VALUES (?, ?, ?, ?)')
    .run(Number(user_id), title, priority, due_date || new Date().toISOString().slice(0, 10));
  res.status(201).json({ id: Number(result.lastInsertRowid) });
});

app.patch('/api/staff/tasks/:id', (req, res) => {
  const id = Number(req.params.id);
  const { status } = req.body;
  db.prepare('UPDATE staff_tasks SET status = ? WHERE id = ?').run(status, id);
  res.json({ ok: true });
});

// ---------- MARKETING & COUPONS ----------
app.get('/api/marketing', (_req, res) => {
  const campaigns = db.prepare('SELECT * FROM campaigns ORDER BY id DESC').all();
  const coupons = db.prepare('SELECT * FROM coupons ORDER BY id DESC').all();
  res.json({ campaigns, coupons });
});

app.post('/api/marketing/campaigns', requireRole(['owner', 'manager', 'cashier']), (req, res) => {
  const { name, channel = 'WhatsApp', segment = 'All', message, coupon_code = '' } = req.body;
  if (!name || !message) {
    res.status(400).json({ error: 'Campaign name and message are required' });
    return;
  }
  const audienceCount =
    segment === 'All'
      ? (db.prepare('SELECT COUNT(*) as c FROM customers').get() as { c: number }).c
      : (db.prepare('SELECT COUNT(*) as c FROM customers WHERE segment = ?').get(segment) as { c: number }).c;

  const result = db
    .prepare('INSERT INTO campaigns (name, channel, segment, message, coupon_code, sent_count, status) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(name, channel, segment, message, coupon_code, audienceCount, 'active');
  logAudit(req.user!.name, 'LAUNCH_CAMPAIGN', 'Marketing', `${name} via ${channel} (${audienceCount} recipients)`);
  res.status(201).json({ id: Number(result.lastInsertRowid), sent_count: audienceCount });
});

app.post('/api/marketing/coupons', requireRole(['owner', 'manager']), (req, res) => {
  const { code, discount_type = 'percent', discount_value, min_order = 0, expires_at = '' } = req.body;
  if (!code || !discount_value) {
    res.status(400).json({ error: 'Coupon code and discount value required' });
    return;
  }
  const result = db
    .prepare('INSERT INTO coupons (code, discount_type, discount_value, min_order, expires_at) VALUES (?, ?, ?, ?, ?)')
    .run(code.trim().toUpperCase(), discount_type, Number(discount_value), Number(min_order), expires_at);
  res.status(201).json({ id: Number(result.lastInsertRowid) });
});

app.patch('/api/marketing/coupons/:id', requireRole(['owner', 'manager']), (req, res) => {
  const id = Number(req.params.id);
  const { active } = req.body;
  db.prepare('UPDATE coupons SET active = ? WHERE id = ?').run(active ? 1 : 0, id);
  res.json({ ok: true });
});

// ---------- REPORTS & EXPENSES ----------
app.get('/api/reports', (req, res) => {
  const branchId = Number(req.query.branchId || 1);
  const orders = db
    .prepare(
      `SELECT o.*, c.name as customer_name
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       WHERE o.branch_id = ?
       ORDER BY o.created_at DESC`
    )
    .all(branchId);
  const expenses = db.prepare('SELECT * FROM expenses WHERE branch_id = ? ORDER BY date DESC').all(branchId);
  const categoryBreakdown = db
    .prepare(
      `SELECT mi.category, SUM(oi.qty) as units, SUM(oi.qty * oi.unit_price) as revenue, SUM(oi.qty * oi.unit_cost) as cost
       FROM order_items oi
       JOIN menu_items mi ON mi.id = oi.menu_item_id
       JOIN orders o ON o.id = oi.order_id
       WHERE o.branch_id = ? AND o.status NOT IN ('cancelled','refunded')
       GROUP BY mi.category`
    )
    .all(branchId);
  const paymentBreakdown = db
    .prepare(
      `SELECT payment_method, COUNT(*) as count, COALESCE(SUM(total), 0) as total
       FROM orders
       WHERE branch_id = ? AND status NOT IN ('cancelled','refunded')
       GROUP BY payment_method`
    )
    .all(branchId);
  res.json({ orders, expenses, categoryBreakdown, paymentBreakdown });
});

app.post('/api/expenses', requireRole(['owner', 'manager']), (req, res) => {
  const { category, description, amount, date, branch_id = 1 } = req.body;
  if (!category || !description || !amount) {
    res.status(400).json({ error: 'Category, description, and amount required' });
    return;
  }
  const result = db
    .prepare('INSERT INTO expenses (category, description, amount, date, branch_id) VALUES (?, ?, ?, ?, ?)')
    .run(category, description, Number(amount), date || new Date().toISOString().slice(0, 10), branch_id);
  logAudit(req.user!.name, 'LOG_EXPENSE', 'Finance', `${category}: ${amount}`);
  res.status(201).json({ id: Number(result.lastInsertRowid) });
});

// ---------- LOCAL AI ASSISTANT ----------
app.get('/api/ai/status', async (_req, res) => {
  const status = await checkOllamaStatus();
  res.json(status);
});

app.post('/api/ai/chat', async (req, res) => {
  const { prompt, branchId = 1 } = req.body as { prompt?: string; branchId?: number };
  if (!prompt || !prompt.trim()) {
    res.status(400).json({ error: 'Prompt is required' });
    return;
  }
  const result = await queryLocalAi(prompt.trim(), Number(branchId));
  res.json(result);
});

// ---------- SETTINGS, BACKUPS & AUDIT ----------
app.get('/api/settings', (_req, res) => {
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
  const map: Record<string, string> = {};
  for (const r of rows) map[r.key] = r.value;
  res.json({ settings: map });
});

app.put('/api/settings', requireRole(['owner', 'manager']), (req, res) => {
  const updates = req.body as Record<string, string>;
  const forbidden = new Set(['owner_claimed', 'restaurant_license_hash', 'restaurant_license_hint', 'host_installation_id']);
  const stmt = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(updates)) {
    if (forbidden.has(k)) continue;
    stmt.run(k, String(v));
  }
  logAudit(req.user!.name, 'UPDATE_SETTINGS', 'Settings', Object.keys(updates).join(', '));
  res.json({ ok: true });
});

app.get('/api/backups', requireRole(['owner', 'manager']), (_req, res) => {
  res.json({ backups: listBackupFiles() });
});

app.post('/api/backups/create', requireRole(['owner', 'manager']), (req, res) => {
  const { encrypt = true } = req.body as { encrypt?: boolean };
  const result = exportFullBackup(Boolean(encrypt));
  logAudit(req.user!.name, 'CREATE_BACKUP', 'Database', result.filename);
  res.json({ filename: result.filename, encrypted: result.encrypted, content: result.content });
});

app.get('/api/backups/download/:filename', requireRole(['owner', 'manager']), (req, res) => {
  const rawName = path.basename(String(req.params.filename));
  const resolved = path.resolve(BACKUP_DIR, rawName);
  if (!resolved.startsWith(BACKUP_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Backup file not found' });
    return;
  }
  res.download(resolved, rawName);
});

app.post('/api/backups/restore', requireRole(['owner', 'manager']), (req, res) => {
  try {
    const { content } = req.body as { content?: string };
    if (!content) {
      res.status(400).json({ error: 'Backup content is required' });
      return;
    }
    const result = restoreFromBackupContent(content);
    logAudit(req.user!.name, 'RESTORE_BACKUP', 'Database', `Restored ${result.restoredTables} tables`);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Restore failed' });
  }
});

app.post('/api/system/reset-demo-data', requireRole(['owner', 'manager']), (req, res) => {
  clearSampleTransactionsAndCustomers(req.user!.name);
  res.json({ ok: true });
});

app.get('/api/audit-logs', requireRole(['owner', 'manager']), (_req, res) => {
  const logs = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100').all();
  res.json({ logs });
});

// ---------- CONFIDENTIAL LICENSE, LAN ACCESS & ROLE PIN MANAGEMENT ----------
app.get('/api/host-network', (_req, res) => {
  const port = Number(process.env.PORT || 3000);
  res.json({
    port,
    lanUrls: getLanHostUrls(port),
    dbPath: DB_PATH,
    dataDir: DATA_DIR,
    backupDir: BACKUP_DIR,
    connectedDevices: Math.max(1, sseClients.size),
    platform: process.platform,
  });
});

app.get('/api/license-info', requireRole(['owner', 'manager']), (_req, res) => {
  const port = Number(process.env.PORT || 3000);
  res.json({
    ...getLicenseSummary(),
    port,
    lanUrls: getLanHostUrls(port),
    dbPath: DB_PATH,
    connectedDevices: Math.max(1, sseClients.size),
  });
});

app.post('/api/license-info/rotate-pin', requireRole(['owner', 'manager']), (req, res) => {
  try {
    const { role, newPin } = req.body as { role?: 'manager' | 'cashier'; newPin?: string };
    if (role !== 'manager' && role !== 'cashier') {
      res.status(400).json({ error: 'Role must be manager or cashier' });
      return;
    }
    updateRolePin(role, newPin || '', req.user!.name);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to update role PIN' });
  }
});

// ---------- VITE / STATIC SERVER ----------
let activeServerPromise: Promise<{ server: http.Server; port: number }> | null = null;

export async function startServer(customPort?: number): Promise<{ server: http.Server; port: number }> {
  if (activeServerPromise) return activeServerPromise;
  activeServerPromise = (async () => {
    const PORT = Number(customPort || process.env.PORT || 3000);
    const httpServer = http.createServer(app);
    const hmrDisabled =
      process.env.DISABLE_HMR === 'true' ||
      Boolean(process.env.APP_URL && process.env.APP_URL.includes('.run.app'));

    if (process.env.NODE_ENV !== 'production') {
      if (hmrDisabled) {
        app.get('/@vite/client', (_req, res) => {
          res.setHeader('Content-Type', 'application/javascript');
          res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  const noop = () => {};
  return { data: {}, accept: noop, prune: noop, dispose: noop, decline: noop, invalidate: noop, on: noop, off: noop, send: noop };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`);
        });
      }

      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          hmr: hmrDisabled ? false : undefined,
          ws: hmrDisabled ? false : { server: httpServer },
        },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distPath = path.resolve(process.env.TABLECRAFT_DIST_DIR || path.resolve(process.cwd(), 'dist'));
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }

    return await new Promise<{ server: http.Server; port: number }>((resolve) => {
      httpServer.listen(PORT, '0.0.0.0', () => {
        console.log(`TableCraft Local Server running on http://0.0.0.0:${PORT}`);
        resolve({ server: httpServer, port: PORT });
      });
    });
  })();
  return activeServerPromise;
}

if (process.env.TABLECRAFT_NO_AUTOSTART !== '1') {
  startServer();
}
