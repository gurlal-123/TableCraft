export type UserRole = 'owner' | 'manager' | 'cashier' | 'chef' | 'waiter';

export interface AuthUser {
  id: number;
  name: string;
  username: string;
  role: UserRole;
  branch_id: number;
  permissions: string[];
}

export interface Branch {
  id: number;
  name: string;
  code: string;
  address: string;
  phone: string;
  is_active: number;
}

export interface MenuItem {
  id: number;
  name: string;
  category: string;
  price: number;
  cost: number;
  barcode: string;
  image_url: string;
  description: string;
  prep_time_mins: number;
  tax_rate: number;
  is_available: number;
  is_veg: number;
  branch_id: number;
}

export interface DiningTable {
  id: number;
  table_number: string;
  capacity: number;
  zone: string;
  status: 'available' | 'occupied' | 'reserved' | 'cleaning';
  current_order_id: number | null;
  branch_id: number;
}

export interface Reservation {
  id: number;
  customer_id: number | null;
  customer_name: string;
  phone: string;
  table_id: number | null;
  table_number?: string;
  guests: number;
  reserved_at: string;
  status: 'confirmed' | 'seated' | 'completed' | 'cancelled';
  notes: string;
}

export interface OrderItem {
  id: number;
  order_id: number;
  menu_item_id: number;
  name: string;
  qty: number;
  unit_price: number;
  unit_cost: number;
  notes: string;
  kds_status: 'queued' | 'cooking' | 'ready';
}

export interface Order {
  id: number;
  order_number: string;
  type: 'dine-in' | 'takeaway' | 'delivery' | 'qr-order';
  table_id: number | null;
  table_number?: string;
  customer_id: number | null;
  customer_name?: string;
  customer_phone?: string;
  staff_name?: string;
  status: 'pending' | 'preparing' | 'ready' | 'served' | 'completed' | 'refunded' | 'cancelled';
  subtotal: number;
  discount_amount: number;
  coupon_code: string;
  tax_amount: number;
  total: number;
  payment_method: 'cash' | 'upi' | 'card' | 'split' | 'unpaid';
  notes: string;
  created_at: string;
  items: OrderItem[];
}

export interface Customer {
  id: number;
  name: string;
  phone: string;
  email: string;
  birthday: string;
  preferences: string;
  notes: string;
  segment: 'VIP' | 'Regular' | 'At-Risk' | 'New';
  loyalty_points: number;
  total_spent: number;
  visit_count: number;
  last_visit: string;
  referral_code: string;
}

export interface FeedbackItem {
  id: number;
  customer_id: number | null;
  customer_name: string;
  rating: number;
  comment: string;
  channel: string;
  created_at: string;
}

export interface InventoryItem {
  id: number;
  name: string;
  sku: string;
  category: string;
  unit: string;
  current_stock: number;
  min_stock: number;
  daily_usage: number;
  cost_per_unit: number;
  expiry_date: string;
  supplier_id: number | null;
  supplier_name?: string;
}

export interface Supplier {
  id: number;
  name: string;
  contact_person: string;
  phone: string;
  email: string;
  category: string;
  balance_due: number;
}

export interface PurchaseOrder {
  id: number;
  po_number: string;
  supplier_id: number;
  supplier_name?: string;
  status: 'draft' | 'ordered' | 'received' | 'cancelled';
  total_cost: number;
  items_json: string;
  created_at: string;
  received_at: string | null;
}

export interface WasteLog {
  id: number;
  item_name: string;
  quantity: number;
  unit: string;
  reason: string;
  cost_loss: number;
  logged_by: string;
  created_at: string;
}

export interface StaffMember {
  id: number;
  name: string;
  username: string;
  role: UserRole;
  phone: string;
  salary_monthly: number;
  shift: string;
  is_active: number;
}

export interface AttendanceRecord {
  id: number;
  user_id: number;
  name: string;
  role: string;
  date: string;
  clock_in: string;
  clock_out: string | null;
  shift: string;
  status: string;
  orders_handled: number;
}

export interface StaffTask {
  id: number;
  user_id: number;
  assignee_name: string;
  title: string;
  priority: 'low' | 'normal' | 'high';
  status: 'pending' | 'in-progress' | 'done';
  due_date: string;
}

export interface Campaign {
  id: number;
  name: string;
  channel: 'WhatsApp' | 'SMS' | 'Email';
  segment: string;
  message: string;
  coupon_code: string;
  sent_count: number;
  conversion_rate: number;
  status: string;
  created_at: string;
}

export interface Coupon {
  id: number;
  code: string;
  discount_type: 'percent' | 'fixed';
  discount_value: number;
  min_order: number;
  usage_count: number;
  active: number;
  expires_at: string;
}

export interface Expense {
  id: number;
  category: string;
  description: string;
  amount: number;
  date: string;
}

export interface AuditLog {
  id: number;
  user_name: string;
  action: string;
  entity: string;
  details: string;
  created_at: string;
}

export type NavTab =
  | 'dashboard'
  | 'pos'
  | 'orders'
  | 'customers'
  | 'inventory'
  | 'staff'
  | 'marketing'
  | 'reports'
  | 'ai'
  | 'settings';
