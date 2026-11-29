import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export const DATA_DIR = path.resolve(process.env.TABLECRAFT_DATA_DIR || path.resolve(process.cwd(), 'data'));
export const BACKUP_DIR = path.resolve(DATA_DIR, 'backups');
export const DB_PATH = path.resolve(DATA_DIR, 'tablecraft.db');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(BACKUP_DIR, { recursive: true });

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function hashSecret(secret: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(secret, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifySecret(secret: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, hashHex] = parts;
  const derived = crypto.scryptSync(secret, salt, 64);
  const storedBuf = Buffer.from(hashHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS branches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      address TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL CHECK(role IN ('owner', 'manager', 'cashier', 'chef', 'waiter')),
      pin_hash TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      salary_monthly REAL NOT NULL DEFAULT 0,
      shift TEXT NOT NULL DEFAULT 'Morning',
      permissions_json TEXT NOT NULL DEFAULT '["all"]',
      branch_id INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (branch_id) REFERENCES branches(id)
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL DEFAULT '',
      birthday TEXT NOT NULL DEFAULT '',
      preferences TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      segment TEXT NOT NULL DEFAULT 'New' CHECK(segment IN ('VIP', 'Regular', 'At-Risk', 'New')),
      loyalty_points INTEGER NOT NULL DEFAULT 0,
      total_spent REAL NOT NULL DEFAULT 0,
      visit_count INTEGER NOT NULL DEFAULT 0,
      last_visit TEXT NOT NULL DEFAULT (datetime('now')),
      referral_code TEXT NOT NULL DEFAULT '',
      branch_id INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS menu_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      price REAL NOT NULL,
      cost REAL NOT NULL DEFAULT 0,
      barcode TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      prep_time_mins INTEGER NOT NULL DEFAULT 12,
      tax_rate REAL NOT NULL DEFAULT 5,
      is_available INTEGER NOT NULL DEFAULT 1,
      is_veg INTEGER NOT NULL DEFAULT 1,
      branch_id INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS tables (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      table_number TEXT NOT NULL,
      capacity INTEGER NOT NULL DEFAULT 4,
      zone TEXT NOT NULL DEFAULT 'Main Hall',
      status TEXT NOT NULL DEFAULT 'available' CHECK(status IN ('available', 'occupied', 'reserved', 'cleaning')),
      current_order_id INTEGER,
      branch_id INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS reservations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER,
      customer_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      table_id INTEGER,
      guests INTEGER NOT NULL DEFAULT 2,
      reserved_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'confirmed' CHECK(status IN ('confirmed', 'seated', 'completed', 'cancelled')),
      notes TEXT NOT NULL DEFAULT '',
      branch_id INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_number TEXT NOT NULL UNIQUE,
      type TEXT NOT NULL CHECK(type IN ('dine-in', 'takeaway', 'delivery', 'qr-order')),
      table_id INTEGER,
      customer_id INTEGER,
      staff_id INTEGER,
      branch_id INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'preparing', 'ready', 'served', 'completed', 'refunded', 'cancelled')),
      subtotal REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      coupon_code TEXT NOT NULL DEFAULT '',
      tax_amount REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL DEFAULT 'cash' CHECK(payment_method IN ('cash', 'upi', 'card', 'split', 'unpaid')),
      payment_details_json TEXT NOT NULL DEFAULT '{}',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      menu_item_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      qty INTEGER NOT NULL DEFAULT 1,
      unit_price REAL NOT NULL,
      unit_cost REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      kds_status TEXT NOT NULL DEFAULT 'queued' CHECK(kds_status IN ('queued', 'cooking', 'ready')),
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS customer_feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER,
      order_id INTEGER,
      customer_name TEXT NOT NULL DEFAULT 'Guest',
      rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
      comment TEXT NOT NULL DEFAULT '',
      channel TEXT NOT NULL DEFAULT 'POS',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      contact_person TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Produce',
      balance_due REAL NOT NULL DEFAULT 0,
      branch_id INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS inventory_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      sku TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL DEFAULT 'Ingredients',
      unit TEXT NOT NULL DEFAULT 'kg',
      current_stock REAL NOT NULL DEFAULT 0,
      min_stock REAL NOT NULL DEFAULT 5,
      daily_usage REAL NOT NULL DEFAULT 1,
      cost_per_unit REAL NOT NULL DEFAULT 0,
      expiry_date TEXT NOT NULL DEFAULT '',
      supplier_id INTEGER,
      branch_id INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS purchase_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      po_number TEXT NOT NULL UNIQUE,
      supplier_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'ordered' CHECK(status IN ('draft', 'ordered', 'received', 'cancelled')),
      total_cost REAL NOT NULL DEFAULT 0,
      items_json TEXT NOT NULL DEFAULT '[]',
      branch_id INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      received_at TEXT
    );

    CREATE TABLE IF NOT EXISTS waste_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      inventory_item_id INTEGER NOT NULL,
      item_name TEXT NOT NULL,
      quantity REAL NOT NULL,
      unit TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT 'Spoilage',
      cost_loss REAL NOT NULL DEFAULT 0,
      logged_by TEXT NOT NULL DEFAULT 'Staff',
      branch_id INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS staff_attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      clock_in TEXT NOT NULL,
      clock_out TEXT,
      shift TEXT NOT NULL DEFAULT 'Morning',
      status TEXT NOT NULL DEFAULT 'present' CHECK(status IN ('present', 'late', 'absent', 'half-day')),
      orders_handled INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS staff_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('low', 'normal', 'high')),
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'in-progress', 'done')),
      due_date TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS coupons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      discount_type TEXT NOT NULL CHECK(discount_type IN ('percent', 'fixed')),
      discount_value REAL NOT NULL,
      min_order REAL NOT NULL DEFAULT 0,
      usage_count INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      expires_at TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS campaigns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      channel TEXT NOT NULL CHECK(channel IN ('WhatsApp', 'SMS', 'Email')),
      segment TEXT NOT NULL DEFAULT 'All',
      message TEXT NOT NULL,
      coupon_code TEXT NOT NULL DEFAULT '',
      sent_count INTEGER NOT NULL DEFAULT 0,
      conversion_rate REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('draft', 'active', 'completed')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      amount REAL NOT NULL,
      date TEXT NOT NULL,
      branch_id INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_name TEXT NOT NULL,
      action TEXT NOT NULL,
      entity TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS owner_keys (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_name TEXT NOT NULL,
      key_label TEXT NOT NULL DEFAULT 'Owner Key',
      key_hint TEXT NOT NULL,
      passkey_hash TEXT NOT NULL,
      branch_id INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_used_at TEXT,
      FOREIGN KEY (branch_id) REFERENCES branches(id)
    );
  `);

  // Ensure manager and cashier roles always have the corrected 'customers' permission key and role-only labels
  db.prepare("UPDATE users SET is_active = 0 WHERE username IN ('owner', 'chef', 'waiter')").run();
  db.prepare("UPDATE users SET name = 'Manager', permissions_json = '[\"all\"]' WHERE role = 'manager'").run();
  db.prepare("UPDATE users SET name = 'Cashier', permissions_json = '[\"dashboard\",\"pos\",\"orders\",\"customers\",\"inventory\",\"staff\",\"marketing\",\"reports\",\"ai\"]' WHERE role = 'cashier'").run();

  // Ensure each host PC SQLite database has a stable installation ID for one-time device pairing
  const existingHostId = db.prepare("SELECT value FROM settings WHERE key = 'host_installation_id'").get() as { value: string } | undefined;
  if (!existingHostId) {
    db.prepare("INSERT INTO settings (key, value) VALUES ('host_installation_id', ?)").run(crypto.randomUUID());
  }

  // If upgrading from pre-license setup with no restaurant_license_hash yet, prompt one-time activation
  const licRow = db.prepare("SELECT value FROM settings WHERE key = 'restaurant_license_hash'").get() as { value: string } | undefined;
  if (!licRow) {
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('owner_claimed', 'false')").run();
  }
}

const VENDOR_LICENSE_SECRET = process.env.VENDOR_LICENSE_SECRET || 'TableCraft-Vendor-Offline-Verifier-2026';

export function normalize16LetterPasskey(raw: string): string {
  return raw.replace(/[\s-]+/g, '').toUpperCase();
}

export function isValid16LetterPasskey(raw: string): boolean {
  const clean = normalize16LetterPasskey(raw);
  return /^[A-Z]{16}$/.test(clean);
}

export function formatPasskey16(clean: string): string {
  return clean.match(/.{1,4}/g)?.join('-') || clean;
}

export function maskPasskey16(clean: string): string {
  if (clean.length < 6) return '****************';
  return `${clean.slice(0, 2)}••••••••••••${clean.slice(-2)}`;
}

function compute6LetterTag(payload10: string): string {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const digest = crypto.createHmac('sha256', VENDOR_LICENSE_SECRET).update(payload10).digest();
  let tag = '';
  for (let i = 0; i < 6; i++) {
    tag += letters[digest[i] % letters.length];
  }
  return tag;
}

export function issueVendorLicenseKey(): string {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let payload = '';
  for (let i = 0; i < 10; i++) {
    payload += letters[crypto.randomInt(0, letters.length)];
  }
  return payload + compute6LetterTag(payload);
}

export function isValidVendorLicenseKey(raw: string): boolean {
  const clean = normalize16LetterPasskey(raw);
  if (process.env.RESTAURANT_LICENSE_KEY) {
    const envClean = normalize16LetterPasskey(process.env.RESTAURANT_LICENSE_KEY);
    if (envClean.length > 0 && clean === envClean) return true;
  }
  if (!/^[A-Z]{16}$/.test(clean)) return false;
  const payload = clean.slice(0, 10);
  const tag = clean.slice(10, 16);
  const expected = compute6LetterTag(payload);
  return crypto.timingSafeEqual(Buffer.from(tag), Buffer.from(expected));
}

export function generate16LetterPasskey(): string {
  return issueVendorLicenseKey();
}

export function seedInitialData(): void {
  const branchCount = (db.prepare('SELECT COUNT(*) as count FROM branches').get() as { count: number }).count;
  if (branchCount > 0) return;

  const insertBranch = db.prepare('INSERT INTO branches (name, code, address, phone) VALUES (?, ?, ?, ?)');
  insertBranch.run('TableCraft Flagship', 'MAIN-01', '42 Culinary Avenue, Indiranagar', '+91 98765 43210');
  insertBranch.run('Downtown Express', 'DT-02', '18 Market Street, Central Plaza', '+91 98765 43211');

  const defaultSettings: [string, string][] = [
    ['restaurant_name', 'TableCraft Bistro'],
    ['tagline', 'Artisanal Kitchen & Wood-Fired Grill'],
    ['address', '42 Culinary Avenue, Indiranagar'],
    ['phone', '+91 98765 43210'],
    ['gst_number', '29AABCT1332L1Z5'],
    ['currency_symbol', '₹'],
    ['currency_code', 'INR'],
    ['tax_rate', '5'],
    ['upi_id', 'tablecraft@okaxis'],
    ['language', 'en'],
    ['ai_provider', 'ollama-local'],
    ['ollama_url', 'http://127.0.0.1:11434'],
    ['ollama_model', 'phi3:mini'],
    ['auto_backup_enabled', 'true'],
    ['backup_encryption', 'true'],
    ['loyalty_points_per_100', '5'],
    ['owner_claimed', 'false'],
  ];
  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of defaultSettings) {
    insertSetting.run(k, v);
  }

  // Seed non-owner staff with temporary placeholder hashes; owner is claimed via first-run setup or env
  const tempSeedHash = hashSecret(crypto.randomBytes(16).toString('hex'));
  const insertUser = db.prepare(
    'INSERT INTO users (name, username, role, pin_hash, phone, salary_monthly, shift, permissions_json, branch_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insertUser.run('Aarav Mehta', 'owner', 'owner', tempSeedHash, '+91 98100 11223', 0, 'All Day', '["all"]', 1);
  insertUser.run('Priya Nair', 'manager', 'manager', hashSecret('2222'), '+91 98100 44556', 42000, 'Morning', '["all"]', 1);
  insertUser.run('Rohan Kapoor', 'cashier', 'cashier', hashSecret('3333'), '+91 98100 77889', 24000, 'Morning', '["dashboard","pos","orders","customers","inventory","staff","marketing","reports","ai"]', 1);

  const insertCustomer = db.prepare(
    'INSERT INTO customers (name, phone, email, birthday, preferences, notes, segment, loyalty_points, total_spent, visit_count, last_visit, referral_code, branch_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const todayMd = new Date().toISOString().slice(5, 10);
  insertCustomer.run('Kabir Malhotra', '+91 99001 11223', 'kabir.m@example.com', `1992-${todayMd}`, 'Extra spicy, window table', 'Prefers sourdough pizza & craft coffee', 'VIP', 840, 28450, 22, new Date(Date.now() - 86400000).toISOString(), 'TC-KABIR', 1);
  insertCustomer.run('Meera Iyer', '+91 99002 22334', 'meera.iyer@example.com', '1995-11-30', 'Vegetarian, nut allergy', 'Regular weekend brunch guest', 'VIP', 620, 19200, 16, new Date(Date.now() - 2 * 86400000).toISOString(), 'TC-MEERA', 1);
  insertCustomer.run('Siddharth Rao', '+91 99003 33445', 'sid.rao@example.com', '1989-04-12', 'Low oil, gluten-sensitive', 'Orders takeaway often', 'Regular', 290, 9450, 9, new Date(Date.now() - 5 * 86400000).toISOString(), 'TC-SID', 1);
  insertCustomer.run('Neha Verma', '+91 99004 44556', 'neha.v@example.com', '1998-08-22', 'Oat milk for coffee', 'Has not visited in 35 days', 'At-Risk', 180, 6800, 6, new Date(Date.now() - 35 * 86400000).toISOString(), 'TC-NEHA', 1);
  insertCustomer.run('Arjun Kulkarni', '+91 99005 55667', 'arjun.k@example.com', '1991-02-19', 'No cilantro', 'Missed last month after frequent visits', 'At-Risk', 210, 7400, 7, new Date(Date.now() - 42 * 86400000).toISOString(), 'TC-ARJUN', 1);
  insertCustomer.run('Zoya Khan', '+91 99006 66778', 'zoya.k@example.com', '2000-06-09', 'Dessert lover', 'First-time guest via QR menu', 'New', 65, 1320, 1, new Date().toISOString(), 'TC-ZOYA', 1);

  const insertMenu = db.prepare(
    'INSERT INTO menu_items (name, category, price, cost, barcode, image_url, description, prep_time_mins, tax_rate, is_available, is_veg, branch_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insertMenu.run('Signature Butter Chicken', 'Mains', 440, 145, '890101', '/src/assets/images/dish_butter_chicken_1795934400991.jpg', 'Slow-simmered tomato makhani gravy with char-grilled chicken and garlic butter naan.', 18, 5, 1, 0, 1);
  insertMenu.run('Truffle Mushroom Sourdough Pizza', 'Wood-Fired', 520, 160, '890102', '/src/assets/images/dish_truffle_pizza_1795934400467.jpg', '48-hour fermented sourdough crust topped with wild mushrooms, fior di latte, and truffle oil.', 15, 5, 1, 1, 1);
  insertMenu.run('Char-Grilled Paneer Tikka', 'Starters', 360, 110, '890103', '/src/assets/images/dish_paneer_tikka_1795934401501.jpg', 'Smoked cottage cheese skewers with roasted bell peppers and fresh mint chutney.', 14, 5, 1, 1, 1);
  insertMenu.run('Rosemary Espresso Tonic', 'Beverages', 220, 45, '890104', '/src/assets/images/dish_cold_brew_tonic_1795934402124.jpg', 'Double-origin espresso poured over botanical tonic, blood orange, and crushed ice.', 4, 5, 1, 1, 1);
  insertMenu.run('Sea Salt Dark Chocolate Tart', 'Desserts', 290, 82, '890105', '/src/assets/images/dish_chocolate_tart_1795934401814.jpg', '70% single-origin dark ganache in crisp almond sablé crust with flaky sea salt.', 6, 5, 1, 1, 1);
  insertMenu.run('Dal Makhani & Jeera Rice Bowl', 'Mains', 340, 95, '890106', '', '24-hour black lentil stew finished with cultured butter and fragrant cumin basmati.', 12, 5, 1, 1, 1);
  insertMenu.run('Crispy Calamari & Aioli', 'Starters', 390, 135, '890107', '', 'Light semolina-dusted rings with roasted garlic lemon aioli.', 10, 5, 1, 0, 1);
  insertMenu.run('Classic Margherita Sourdough', 'Wood-Fired', 420, 115, '890108', '', 'San Marzano tomatoes, buffalo mozzarella, and torn sweet basil.', 14, 5, 1, 1, 1);
  insertMenu.run('Masala Chai Crème Brûlée', 'Desserts', 260, 68, '890109', '', 'Cardamom-infused custard with caramelized demerara sugar crust.', 8, 5, 1, 1, 1);
  insertMenu.run('Fresh Ginger Mint Cooler', 'Beverages', 160, 28, '890110', '', 'Pressed ginger, garden mint, lime, and sparkling mineral water.', 3, 5, 1, 1, 1);

  const insertTable = db.prepare('INSERT INTO tables (table_number, capacity, zone, status, branch_id) VALUES (?, ?, ?, ?, ?)');
  insertTable.run('T1', 2, 'Window', 'occupied', 1);
  insertTable.run('T2', 4, 'Main Hall', 'available', 1);
  insertTable.run('T3', 4, 'Main Hall', 'occupied', 1);
  insertTable.run('T4', 6, 'Main Hall', 'reserved', 1);
  insertTable.run('T5', 2, 'Patio', 'available', 1);
  insertTable.run('T6', 4, 'Patio', 'cleaning', 1);
  insertTable.run('T7', 8, 'Private Lounge', 'available', 1);
  insertTable.run('T8', 4, 'Window', 'available', 1);

  const insertRes = db.prepare(
    'INSERT INTO reservations (customer_id, customer_name, phone, table_id, guests, reserved_at, status, notes, branch_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const tonight = new Date();
  tonight.setHours(20, 0, 0, 0);
  insertRes.run(2, 'Meera Iyer', '+91 99002 22334', 4, 5, tonight.toISOString(), 'confirmed', 'Anniversary dinner, nut-free table', 1);

  // Seed historical & today's orders so charts and reports are immediately rich
  const insertOrder = db.prepare(
    'INSERT INTO orders (order_number, type, table_id, customer_id, staff_id, branch_id, status, subtotal, discount_amount, coupon_code, tax_amount, total, payment_method, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const insertOrderItem = db.prepare(
    'INSERT INTO order_items (order_id, menu_item_id, name, qty, unit_price, unit_cost, notes, kds_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );

  const now = Date.now();
  const sampleOrders = [
    { num: 'ORD-1041', type: 'dine-in', table: 1, cust: 1, staff: 3, status: 'preparing', sub: 1180, disc: 0, tax: 59, total: 1239, pay: 'unpaid', agoHrs: 0.3, items: [[1, 'Signature Butter Chicken', 2, 440, 145, 'cooking'], [4, 'Rosemary Espresso Tonic', 1, 220, 45, 'ready'], [10, 'Fresh Ginger Mint Cooler', 1, 160, 28, 'ready']] },
    { num: 'ORD-1042', type: 'qr-order', table: 3, cust: 6, staff: 5, status: 'pending', sub: 810, disc: 0, tax: 40.5, total: 850.5, pay: 'upi', agoHrs: 0.1, items: [[2, 'Truffle Mushroom Sourdough Pizza', 1, 520, 160, 'queued'], [5, 'Sea Salt Dark Chocolate Tart', 1, 290, 82, 'queued']] },
    { num: 'ORD-1040', type: 'dine-in', table: 2, cust: 2, staff: 3, status: 'completed', sub: 1300, disc: 130, tax: 58.5, total: 1228.5, pay: 'upi', agoHrs: 2.5, items: [[2, 'Truffle Mushroom Sourdough Pizza', 1, 520, 160, 'ready'], [3, 'Char-Grilled Paneer Tikka', 2, 360, 110, 'ready'], [10, 'Fresh Ginger Mint Cooler', 1, 160, 28, 'ready']] },
    { num: 'ORD-1039', type: 'takeaway', table: null, cust: 3, staff: 3, status: 'completed', sub: 880, disc: 0, tax: 44, total: 924, pay: 'card', agoHrs: 4.1, items: [[1, 'Signature Butter Chicken', 2, 440, 145, 'ready']] },
    { num: 'ORD-1038', type: 'delivery', table: null, cust: 1, staff: 5, status: 'completed', sub: 1580, disc: 0, tax: 79, total: 1659, pay: 'cash', agoHrs: 5.8, items: [[2, 'Truffle Mushroom Sourdough Pizza', 2, 520, 160, 'ready'], [5, 'Sea Salt Dark Chocolate Tart', 1, 290, 82, 'ready'], [9, 'Masala Chai Crème Brûlée', 1, 260, 68, 'ready']] },
    { num: 'ORD-1035', type: 'dine-in', table: 4, cust: 2, staff: 2, status: 'completed', sub: 2450, disc: 200, tax: 112.5, total: 2362.5, pay: 'split', agoHrs: 27, items: [[1, 'Signature Butter Chicken', 3, 440, 145, 'ready'], [3, 'Char-Grilled Paneer Tikka', 2, 360, 110, 'ready'], [4, 'Rosemary Espresso Tonic', 2, 220, 45, 'ready']] },
    { num: 'ORD-1032', type: 'dine-in', table: 5, cust: 4, staff: 3, status: 'completed', sub: 1640, disc: 0, tax: 82, total: 1722, pay: 'upi', agoHrs: 51, items: [[2, 'Truffle Mushroom Sourdough Pizza', 2, 520, 160, 'ready'], [3, 'Char-Grilled Paneer Tikka', 1, 360, 110, 'ready'], [9, 'Masala Chai Crème Brûlée', 1, 260, 68, 'ready']] },
    { num: 'ORD-1029', type: 'takeaway', table: null, cust: 5, staff: 3, status: 'completed', sub: 1920, disc: 0, tax: 96, total: 2016, pay: 'card', agoHrs: 76, items: [[1, 'Signature Butter Chicken', 3, 440, 145, 'ready'], [6, 'Dal Makhani & Jeera Rice Bowl', 2, 340, 95, 'ready']] },
    { num: 'ORD-1024', type: 'dine-in', table: 7, cust: 1, staff: 2, status: 'completed', sub: 3200, disc: 320, tax: 144, total: 3024, pay: 'card', agoHrs: 102, items: [[2, 'Truffle Mushroom Sourdough Pizza', 3, 520, 160, 'ready'], [1, 'Signature Butter Chicken', 2, 440, 145, 'ready'], [4, 'Rosemary Espresso Tonic', 3, 220, 45, 'ready']] },
    { num: 'ORD-1019', type: 'delivery', table: null, cust: 3, staff: 5, status: 'completed', sub: 2150, disc: 0, tax: 107.5, total: 2257.5, pay: 'upi', agoHrs: 126, items: [[3, 'Char-Grilled Paneer Tikka', 3, 360, 110, 'ready'], [8, 'Classic Margherita Sourdough', 2, 420, 115, 'ready'], [5, 'Sea Salt Dark Chocolate Tart', 1, 290, 82, 'ready']] },
  ];

  for (const o of sampleOrders) {
    const ts = new Date(now - o.agoHrs * 3600 * 1000).toISOString();
    const res = insertOrder.run(o.num, o.type, o.table, o.cust, o.staff, 1, o.status, o.sub, o.disc, o.disc > 0 ? 'VIP10' : '', o.tax, o.total, o.pay, '', ts, ts);
    const orderId = Number(res.lastInsertRowid);
    if (o.table && (o.status === 'preparing' || o.status === 'pending')) {
      db.prepare('UPDATE tables SET current_order_id = ? WHERE id = ?').run(orderId, o.table);
    }
    for (const it of o.items) {
      insertOrderItem.run(orderId, it[0], it[1], it[2], it[3], it[4], '', it[5]);
    }
  }

  const insertFeedback = db.prepare('INSERT INTO customer_feedback (customer_id, order_id, customer_name, rating, comment, channel) VALUES (?, ?, ?, ?, ?, ?)');
  insertFeedback.run(1, 3, 'Kabir Malhotra', 5, 'Truffle mushroom pizza crust was unreal. Fast service.', 'QR Menu');
  insertFeedback.run(2, 6, 'Meera Iyer', 5, 'Loved the paneer tikka and nut-free care.', 'POS');
  insertFeedback.run(3, 4, 'Siddharth Rao', 4, 'Butter chicken was rich, takeaway box stayed crisp.', 'SMS');

  const insertSupplier = db.prepare('INSERT INTO suppliers (name, contact_person, phone, email, category, balance_due, branch_id) VALUES (?, ?, ?, ?, ?, ?, ?)');
  insertSupplier.run('Sahyadri Fresh Farms', 'Ramesh Gowda', '+91 98450 11220', 'orders@sahyadrifresh.in', 'Produce & Dairy', 4800, 1);
  insertSupplier.run('Artisan Mill & Pantry', 'Elena Fernandes', '+91 98450 33440', 'supply@artisanmill.in', 'Flour & Dry Goods', 0, 1);
  insertSupplier.run('Deccan Poultry & Meats', 'Imran Pasha', '+91 98450 55660', 'dispatch@deccanmeats.in', 'Proteins', 6200, 1);

  const nextWeek = new Date(now + 4 * 86400000).toISOString().slice(0, 10);
  const nextMonth = new Date(now + 28 * 86400000).toISOString().slice(0, 10);
  const soonDate = new Date(now + 2 * 86400000).toISOString().slice(0, 10);

  const insertInv = db.prepare(
    'INSERT INTO inventory_items (name, sku, category, unit, current_stock, min_stock, daily_usage, cost_per_unit, expiry_date, supplier_id, branch_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insertInv.run('Fresh Paneer (Cottage Cheese)', 'INV-101', 'Dairy', 'kg', 3.5, 6, 2.8, 320, soonDate, 1, 1);
  insertInv.run('Boneless Chicken Thigh', 'INV-102', 'Proteins', 'kg', 14, 8, 4.5, 290, nextWeek, 3, 1);
  insertInv.run('Tipo 00 Sourdough Flour', 'INV-103', 'Dry Goods', 'kg', 42, 15, 5.2, 88, nextMonth, 2, 1);
  insertInv.run('Fior di Latte Mozzarella', 'INV-104', 'Dairy', 'kg', 2.4, 5, 2.1, 640, soonDate, 1, 1);
  insertInv.run('San Marzano Crushed Tomatoes', 'INV-105', 'Pantry', 'tin', 18, 10, 3.0, 210, nextMonth, 2, 1);
  insertInv.run('Single-Origin Espresso Beans', 'INV-106', 'Beverages', 'kg', 4.2, 5, 1.4, 1150, nextMonth, 2, 1);
  insertInv.run('70% Valrhona Dark Chocolate', 'INV-107', 'Pastry', 'kg', 6.5, 3, 0.9, 1450, nextMonth, 2, 1);
  insertInv.run('Black Truffle Oil', 'INV-108', 'Condiments', 'L', 0.8, 1.5, 0.25, 2800, nextMonth, 2, 1);

  db.prepare('INSERT INTO purchase_orders (po_number, supplier_id, status, total_cost, items_json, branch_id) VALUES (?, ?, ?, ?, ?, ?)')
    .run('PO-2026-019', 1, 'ordered', 5120, JSON.stringify([{ name: 'Fresh Paneer', qty: 10, unit: 'kg', unitCost: 320 }, { name: 'Fior di Latte Mozzarella', qty: 3, unit: 'kg', unitCost: 640 }]), 1);

  db.prepare('INSERT INTO waste_logs (inventory_item_id, item_name, quantity, unit, reason, cost_loss, logged_by, branch_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(1, 'Fresh Paneer (Cottage Cheese)', 0.8, 'kg', 'Prep trim & expiry buffer', 256, 'Chef Vikram', 1);

  const todayStr = new Date().toISOString().slice(0, 10);
  const insertAtt = db.prepare('INSERT INTO staff_attendance (user_id, date, clock_in, shift, status, orders_handled) VALUES (?, ?, ?, ?, ?, ?)');
  insertAtt.run(2, todayStr, '09:00', 'Morning', 'present', 14);
  insertAtt.run(3, todayStr, '09:15', 'Morning', 'present', 28);
  insertAtt.run(4, todayStr, '11:00', 'Evening', 'present', 31);
  insertAtt.run(5, todayStr, '11:30', 'Evening', 'late', 19);

  const insertTask = db.prepare('INSERT INTO staff_tasks (user_id, title, priority, status, due_date) VALUES (?, ?, ?, ?, ?)');
  insertTask.run(4, 'Prep sourdough fermentation batch (24h)', 'high', 'in-progress', todayStr);
  insertTask.run(3, 'Reconcile UPI & Cash drawer before evening shift', 'normal', 'pending', todayStr);
  insertTask.run(2, 'Approve dairy restock PO from Sahyadri Farms', 'high', 'pending', todayStr);

  const insertCoupon = db.prepare('INSERT INTO coupons (code, discount_type, discount_value, min_order, usage_count, active, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  insertCoupon.run('VIP10', 'percent', 10, 500, 18, 1, nextMonth);
  insertCoupon.run('WELCOME150', 'fixed', 150, 750, 9, 1, nextMonth);
  insertCoupon.run('FESTIVE20', 'percent', 20, 1200, 4, 1, nextMonth);

  const insertCamp = db.prepare('INSERT INTO campaigns (name, channel, segment, message, coupon_code, sent_count, conversion_rate, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  insertCamp.run('VIP Weekend Wood-Fired Tasting', 'WhatsApp', 'VIP', 'Hi {{name}}, enjoy 10% off our new Truffle Mushroom Sourdough this weekend with code VIP10.', 'VIP10', 48, 31.2, 'active');
  insertCamp.run('Win-Back 30 Days Guests', 'SMS', 'At-Risk', 'We miss you at TableCraft! Show WELCOME150 for ₹150 off your next dine-in or takeaway.', 'WELCOME150', 22, 18.5, 'active');

  const insertExp = db.prepare('INSERT INTO expenses (category, description, amount, date, branch_id) VALUES (?, ?, ?, ?, ?)');
  insertExp.run('Ingredients', 'Weekly Fresh Produce & Dairy', 14200, todayStr, 1);
  insertExp.run('Utilities', 'Electricity & Wood-Fired Oven Gas', 4800, todayStr, 1);
  insertExp.run('Payroll', 'Daily Pro-Rated Staff Payroll', 4100, todayStr, 1);
  insertExp.run('Packaging', 'Eco Kraft Takeaway Boxes', 1950, new Date(now - 2 * 86400000).toISOString().slice(0, 10), 1);

  db.prepare('INSERT INTO audit_logs (user_name, action, entity, details) VALUES (?, ?, ?, ?)')
    .run('System', 'INITIALIZE', 'Database', 'Local SQLite database initialized with WAL mode and starter catalog.');
}

export function clearSampleTransactionsAndCustomers(actorName = 'Manager'): void {
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM order_items').run();
    db.prepare('DELETE FROM orders').run();
    db.prepare('DELETE FROM customer_feedback').run();
    db.prepare('DELETE FROM reservations').run();
    db.prepare('DELETE FROM customers').run();
    db.prepare('DELETE FROM expenses').run();
    db.prepare('DELETE FROM waste_logs').run();
    db.prepare('DELETE FROM purchase_orders').run();
    db.prepare('DELETE FROM campaigns').run();
    db.prepare("UPDATE tables SET status = 'available', current_order_id = NULL").run();
    db.prepare('UPDATE staff_attendance SET orders_handled = 0').run();
    db.prepare('INSERT INTO audit_logs (user_name, action, entity, details) VALUES (?, ?, ?, ?)').run(
      actorName,
      'RESET_DEMO_DATA',
      'Database',
      'Cleared sample orders, customers, expenses, and campaigns for live restaurant use.'
    );
  });
  tx();
}

export function logAudit(userName: string, action: string, entity: string, details = ''): void {
  db.prepare('INSERT INTO audit_logs (user_name, action, entity, details) VALUES (?, ?, ?, ?)').run(
    userName,
    action,
    entity,
    details
  );
}

function getBackupEncryptionKey(passphrase?: string): Buffer {
  const secret = passphrase || process.env.BACKUP_ENCRYPTION_KEY || 'tablecraft-local-device-key';
  return crypto.scryptSync(secret, 'tablecraft-salt-v1', 32);
}

export function exportFullBackup(encrypt = true): { filename: string; content: string; encrypted: boolean } {
  const tables = [
    'branches',
    'customers',
    'menu_items',
    'tables',
    'reservations',
    'orders',
    'order_items',
    'customer_feedback',
    'suppliers',
    'inventory_items',
    'purchase_orders',
    'waste_logs',
    'staff_attendance',
    'staff_tasks',
    'coupons',
    'campaigns',
    'expenses',
    'settings',
  ];
  const snapshot: Record<string, unknown[]> = {};
  for (const t of tables) {
    snapshot[t] = db.prepare(`SELECT * FROM ${t}`).all();
  }
  const payload = JSON.stringify({
    app: 'TableCraft',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: snapshot,
  });

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  if (!encrypt) {
    const filename = `tablecraft-backup-${stamp}.json`;
    fs.writeFileSync(path.join(BACKUP_DIR, filename), payload, 'utf8');
    return { filename, content: payload, encrypted: false };
  }

  const key = getBackupEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(payload, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const envelope = JSON.stringify({
    encrypted: true,
    alg: 'aes-256-gcm',
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    ciphertext: encrypted.toString('hex'),
  });
  const filename = `tablecraft-backup-${stamp}.tcbak`;
  fs.writeFileSync(path.join(BACKUP_DIR, filename), envelope, 'utf8');
  return { filename, content: envelope, encrypted: true };
}

export function listBackupFiles(): { filename: string; sizeBytes: number; createdAt: string; encrypted: boolean }[] {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => f.endsWith('.json') || f.endsWith('.tcbak'))
    .map((f) => {
      const fullPath = path.resolve(BACKUP_DIR, f);
      const stat = fs.statSync(fullPath);
      return {
        filename: f,
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
        encrypted: f.endsWith('.tcbak'),
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function restoreFromBackupContent(raw: string): { restoredTables: number } {
  let parsed: { data?: Record<string, Record<string, unknown>[]> };
  const maybeEnvelope = JSON.parse(raw);
  if (maybeEnvelope.encrypted && maybeEnvelope.ciphertext) {
    const key = getBackupEncryptionKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(maybeEnvelope.iv, 'hex'));
    decipher.setAuthTag(Buffer.from(maybeEnvelope.tag, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(maybeEnvelope.ciphertext, 'hex')),
      decipher.final(),
    ]).toString('utf8');
    parsed = JSON.parse(decrypted);
  } else {
    parsed = maybeEnvelope;
  }

  if (!parsed.data || typeof parsed.data !== 'object') {
    throw new Error('Invalid backup format');
  }

  const allowedTables = new Set([
    'branches',
    'customers',
    'menu_items',
    'tables',
    'reservations',
    'orders',
    'order_items',
    'customer_feedback',
    'suppliers',
    'inventory_items',
    'purchase_orders',
    'waste_logs',
    'staff_attendance',
    'staff_tasks',
    'coupons',
    'campaigns',
    'expenses',
    'settings',
  ]);

  let count = 0;
  const tx = db.transaction(() => {
    for (const [table, rows] of Object.entries(parsed.data!)) {
      if (!allowedTables.has(table) || !Array.isArray(rows)) continue;
      db.prepare(`DELETE FROM ${table}`).run();
      if (rows.length > 0) {
        const cols = Object.keys(rows[0]).filter((c) => /^[a-zA-Z0-9_]+$/.test(c));
        const placeholders = cols.map(() => '?').join(', ');
        const stmt = db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`);
        for (const row of rows) {
          stmt.run(...cols.map((c) => row[c] ?? null));
        }
      }
      count++;
    }
  });
  tx();
  return { restoredTables: count };
}
