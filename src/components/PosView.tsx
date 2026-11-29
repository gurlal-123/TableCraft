import React, { useEffect, useMemo, useState } from 'react';
import { Barcode, CreditCard, Minus, Plus, Printer, QrCode, Search, Smartphone, Split, Trash2, Utensils, Wallet } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { apiFetch, useLiveSync } from '../lib/api';
import type { Coupon, Customer, DiningTable, MenuItem } from '../types';

interface PosViewProps {
  branchId: number;
  currency: string;
  taxRate: number;
  upiId: string;
  restaurantName: string;
}

interface CartLine {
  item: MenuItem;
  qty: number;
  notes: string;
}

export const PosView: React.FC<PosViewProps> = ({ branchId, currency, taxRate, upiId, restaurantName }) => {
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [category, setCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [orderType, setOrderType] = useState<'dine-in' | 'takeaway' | 'delivery'>('dine-in');
  const [tableId, setTableId] = useState<number | ''>('');
  const [customerId, setCustomerId] = useState<number | ''>('');
  const [couponCode, setCouponCode] = useState('');
  const [manualDiscount, setManualDiscount] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'upi' | 'card' | 'split'>('upi');
  const [splitCash, setSplitCash] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<{
    order_number: string;
    subtotal: number;
    discount_amount: number;
    tax_amount: number;
    total: number;
    payment_method: string;
    items: { name: string; qty: number; price: number }[];
  } | null>(null);
  const [statusMsg, setStatusMsg] = useState('');

  const loadPosData = async () => {
    const [mRes, tRes, cRes, mktRes] = await Promise.all([
      apiFetch<{ items: MenuItem[] }>(`/api/menu?branchId=${branchId}`),
      apiFetch<{ tables: DiningTable[] }>(`/api/tables?branchId=${branchId}`),
      apiFetch<{ customers: Customer[] }>(`/api/customers?branchId=${branchId}`),
      apiFetch<{ coupons: Coupon[] }>('/api/marketing'),
    ]);
    setMenu(mRes.items);
    setTables(tRes.tables);
    setCustomers(cRes.customers);
    setCoupons(mktRes.coupons.filter((c) => c.active === 1));
  };

  useEffect(() => {
    loadPosData();
  }, [branchId]);

  useLiveSync(loadPosData);

  const categories = useMemo(() => {
    const cats = Array.from(new Set(menu.map((m) => m.category)));
    return ['All', ...cats];
  }, [menu]);

  const filteredMenu = useMemo(() => {
    return menu.filter((m) => {
      if (category !== 'All' && m.category !== category) return false;
      if (search.trim()) {
        const s = search.toLowerCase();
        return m.name.toLowerCase().includes(s) || m.barcode.includes(s);
      }
      return true;
    });
  }, [menu, category, search]);

  const addToCart = (item: MenuItem) => {
    if (!item.is_available) return;
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.item.id === item.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], qty: copy[idx].qty + 1 };
        return copy;
      }
      return [...prev, { item, qty: 1, notes: '' }];
    });
  };

  const handleBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = barcodeInput.trim();
    if (!code) return;
    const match = menu.find((m) => m.barcode === code || m.name.toLowerCase() === code.toLowerCase());
    if (match) {
      addToCart(match);
      setBarcodeInput('');
      setStatusMsg(`Added ${match.name} via barcode`);
      setTimeout(() => setStatusMsg(''), 2000);
    } else {
      setStatusMsg(`No item matching barcode "${code}"`);
      setTimeout(() => setStatusMsg(''), 2500);
    }
  };

  const subtotal = useMemo(() => cart.reduce((sum, l) => sum + l.item.price * l.qty, 0), [cart]);

  const activeCoupon = useMemo(() => {
    if (!couponCode.trim()) return null;
    return coupons.find((c) => c.code.toUpperCase() === couponCode.trim().toUpperCase()) || null;
  }, [coupons, couponCode]);

  const couponDiscount = useMemo(() => {
    if (!activeCoupon || subtotal < activeCoupon.min_order) return 0;
    return activeCoupon.discount_type === 'percent'
      ? (subtotal * activeCoupon.discount_value) / 100
      : activeCoupon.discount_value;
  }, [activeCoupon, subtotal]);

  const totalDiscount = Math.min(subtotal, manualDiscount + couponDiscount);
  const taxable = Math.max(0, subtotal - totalDiscount);
  const taxAmount = (taxable * taxRate) / 100;
  const grandTotal = taxable + taxAmount;

  const handleCheckout = async () => {
    if (cart.length === 0) return;
    setSubmitting(true);
    setStatusMsg('');
    try {
      const res = await apiFetch<{
        queuedOffline?: boolean;
        order?: {
          order_number: string;
          subtotal: number;
          discount_amount: number;
          tax_amount: number;
          total: number;
          payment_method: string;
          items: { name: string; qty: number; price: number }[];
        };
      }>('/api/orders', {
        method: 'POST',
        queueIfOffline: true,
        body: {
          type: orderType,
          tableId: orderType === 'dine-in' && tableId ? Number(tableId) : null,
          customerId: customerId ? Number(customerId) : null,
          branchId,
          items: cart.map((l) => ({ menuItemId: l.item.id, qty: l.qty, notes: l.notes })),
          couponCode: activeCoupon ? activeCoupon.code : '',
          manualDiscount,
          paymentMethod,
          paymentDetails: paymentMethod === 'split' ? { cash: splitCash, upiOrCard: Math.max(0, grandTotal - splitCash) } : {},
        },
      });

      if (res.queuedOffline) {
        setStatusMsg('Saved to offline queue — will sync automatically when online.');
      } else if (res.order) {
        setReceipt(res.order);
      }
      setCart([]);
      setManualDiscount(0);
      setCouponCode('');
      loadPosData();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Checkout failed');
    } finally {
      setSubmitting(false);
    }
  };

  const upiUri = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(restaurantName)}&am=${grandTotal.toFixed(2)}&cu=INR`;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left: Menu Catalog & Barcode Scanner */}
      <div className="xl:col-span-7 space-y-4">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search dishes or menu items..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-10 pr-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>
          <form onSubmit={handleBarcodeSubmit} className="relative sm:w-56 flex">
            <Barcode className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={barcodeInput}
              onChange={(e) => setBarcodeInput(e.target.value)}
              placeholder="Barcode (e.g. 890101)"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-9 pr-3 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </form>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setCategory(cat)}
              className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                category === cat
                  ? 'bg-teal-700 text-white'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {statusMsg && (
          <div className="rounded-lg bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 px-3.5 py-2 text-xs font-medium text-teal-800 dark:text-teal-200">
            {statusMsg}
          </div>
        )}

        {/* Touch-friendly Menu Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3.5">
          {filteredMenu.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => addToCart(item)}
              disabled={!item.is_available}
              className="text-left rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden hover:border-teal-600 dark:hover:border-teal-500 transition-colors flex flex-col justify-between min-h-[140px] disabled:opacity-50 cursor-pointer"
            >
              {item.image_url ? (
                <div className="h-28 w-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <img
                    src={item.image_url}
                    alt={item.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              ) : (
                <div className="h-20 w-full bg-slate-100 dark:bg-slate-800/80 flex items-center justify-between px-4">
                  <Utensils className="w-5 h-5 text-slate-400" />
                  <span className="font-mono text-[11px] text-slate-400">{item.barcode}</span>
                </div>
              )}
              <div className="p-3.5 flex-1 flex flex-col justify-between">
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {item.category} · {item.is_veg ? 'Veg' : 'Non-Veg'} · {item.prep_time_mins}m
                  </div>
                  <h3 className="mt-0.5 font-display text-sm font-semibold leading-snug line-clamp-2">
                    {item.name}
                  </h3>
                </div>
                <div className="mt-2.5 flex items-center justify-between">
                  <span className="font-mono text-sm font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                    {currency}{item.price.toFixed(0)}
                  </span>
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">+ Add</span>
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Right: Active Ticket & Multi-Payment Settlement */}
      <div className="xl:col-span-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 sticky top-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold">Current Bill</h2>
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
            {(['dine-in', 'takeaway', 'delivery'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setOrderType(t)}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium capitalize transition-colors cursor-pointer ${
                  orderType === t
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        {/* Table & Customer Selectors */}
        <div className="grid grid-cols-2 gap-3">
          {orderType === 'dine-in' && (
            <select
              value={tableId}
              onChange={(e) => setTableId(e.target.value ? Number(e.target.value) : '')}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs focus:outline-none"
            >
              <option value="">Select Table</option>
              {tables.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.table_number} ({t.zone} · {t.status})
                </option>
              ))}
            </select>
          )}
          <select
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value ? Number(e.target.value) : '')}
            className={`rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs focus:outline-none ${
              orderType !== 'dine-in' ? 'col-span-2' : ''
            }`}
          >
            <option value="">Walk-in Guest (Optional CRM)</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · {c.loyalty_points} pts
              </option>
            ))}
          </select>
        </div>

        {/* Cart Items */}
        <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border-y border-slate-100 dark:border-slate-800">
          {cart.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Tap dishes on the left or scan a barcode to start billing.
            </div>
          ) : (
            cart.map((line) => (
              <div key={line.item.id} className="py-3 flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium truncate">{line.item.name}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    {currency}{line.item.price} each
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setCart((prev) =>
                        prev
                          .map((l) => (l.item.id === line.item.id ? { ...l, qty: l.qty - 1 } : l))
                          .filter((l) => l.qty > 0)
                      )
                    }
                    className="w-8 h-8 rounded-md border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="w-6 text-center font-mono text-sm tabular-nums">{line.qty}</span>
                  <button
                    type="button"
                    onClick={() => addToCart(line.item)}
                    className="w-8 h-8 rounded-md border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setCart((prev) => prev.filter((l) => l.item.id !== line.item.id))}
                    className="w-8 h-8 rounded-md text-slate-400 hover:text-red-600 flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Coupon & Manual Discount */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">Coupon Code</label>
            <input
              type="text"
              value={couponCode}
              onChange={(e) => setCouponCode(e.target.value)}
              placeholder="VIP10 / WELCOME150"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono uppercase focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">Manual Discount ({currency})</label>
            <input
              type="number"
              min={0}
              value={manualDiscount || ''}
              onChange={(e) => setManualDiscount(Math.max(0, Number(e.target.value)))}
              placeholder="0"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono focus:outline-none"
            />
          </div>
        </div>

        {/* Totals Summary */}
        <div className="space-y-1.5 text-sm pt-1">
          <div className="flex justify-between text-slate-600 dark:text-slate-400">
            <span>Subtotal</span>
            <span className="font-mono tabular-nums">{currency}{subtotal.toFixed(2)}</span>
          </div>
          {totalDiscount > 0 && (
            <div className="flex justify-between text-teal-700 dark:text-teal-400">
              <span>Discount {activeCoupon ? `(${activeCoupon.code})` : ''}</span>
              <span className="font-mono tabular-nums">-{currency}{totalDiscount.toFixed(2)}</span>
            </div>
          )}
          <div className="flex justify-between text-slate-600 dark:text-slate-400">
            <span>Tax ({taxRate}%)</span>
            <span className="font-mono tabular-nums">{currency}{taxAmount.toFixed(2)}</span>
          </div>
          <div className="flex justify-between text-base font-bold pt-2 border-t border-slate-200 dark:border-slate-800">
            <span>Total Payable</span>
            <span className="font-mono tabular-nums">{currency}{grandTotal.toFixed(2)}</span>
          </div>
        </div>

        {/* Payment Method Selector */}
        <div className="space-y-3">
          <div className="grid grid-cols-4 gap-2">
            {(
              [
                { id: 'upi', label: 'UPI', icon: Smartphone },
                { id: 'cash', label: 'Cash', icon: Wallet },
                { id: 'card', label: 'Card', icon: CreditCard },
                { id: 'split', label: 'Split', icon: Split },
              ] as const
            ).map((pm) => {
              const Icon = pm.icon;
              return (
                <button
                  key={pm.id}
                  type="button"
                  onClick={() => setPaymentMethod(pm.id)}
                  className={`flex flex-col items-center justify-center gap-1 py-2.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                    paymentMethod === pm.id
                      ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-200'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {pm.label}
                </button>
              );
            })}
          </div>

          {paymentMethod === 'upi' && grandTotal > 0 && (
            <div className="flex items-center gap-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
              <div className="bg-white p-1.5 rounded-md shrink-0">
                <QRCodeSVG value={upiUri} size={72} />
              </div>
              <div className="text-xs space-y-1">
                <div className="font-semibold flex items-center gap-1.5">
                  <QrCode className="w-3.5 h-3.5 text-teal-600" />
                  Scan UPI QR to Pay
                </div>
                <div className="font-mono text-slate-500 dark:text-slate-400">{upiId}</div>
                <div className="font-mono font-semibold text-teal-700 dark:text-teal-400">
                  {currency}{grandTotal.toFixed(2)}
                </div>
              </div>
            </div>
          )}

          {paymentMethod === 'split' && (
            <div className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 text-xs">
              <div>
                <label className="block text-slate-500 mb-1">Cash Part ({currency})</label>
                <input
                  type="number"
                  min={0}
                  max={grandTotal}
                  value={splitCash}
                  onChange={(e) => setSplitCash(Math.min(grandTotal, Math.max(0, Number(e.target.value))))}
                  className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">UPI / Card Balance</label>
                <div className="px-2.5 py-1.5 font-mono font-semibold">
                  {currency}{Math.max(0, grandTotal - splitCash).toFixed(2)}
                </div>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          disabled={cart.length === 0 || submitting}
          onClick={handleCheckout}
          className="w-full rounded-lg bg-teal-700 hover:bg-teal-800 text-white py-3.5 text-sm font-semibold transition-colors disabled:opacity-50 cursor-pointer"
        >
          {submitting ? 'Processing Bill...' : `Complete Order · ${currency}${grandTotal.toFixed(2)}`}
        </button>
      </div>

      {/* Printable Thermal Receipt Modal */}
      {receipt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl space-y-4">
            <div className="text-center border-b border-dashed border-slate-300 dark:border-slate-700 pb-3">
              <h3 className="font-display text-lg font-bold">{restaurantName}</h3>
              <p className="text-xs text-slate-500 font-mono">TAX INVOICE · {receipt.order_number}</p>
              <p className="text-xs text-slate-500">{new Date().toLocaleString()}</p>
            </div>
            <div className="space-y-1.5 text-xs font-mono">
              {receipt.items.map((it, idx) => (
                <div key={idx} className="flex justify-between">
                  <span>{it.qty}x {it.name}</span>
                  <span>{currency}{(it.qty * it.price).toFixed(2)}</span>
                </div>
              ))}
            </div>
            <div className="border-t border-dashed border-slate-300 dark:border-slate-700 pt-3 space-y-1 text-xs font-mono">
              <div className="flex justify-between"><span>Subtotal</span><span>{currency}{receipt.subtotal.toFixed(2)}</span></div>
              {receipt.discount_amount > 0 && (
                <div className="flex justify-between"><span>Discount</span><span>-{currency}{receipt.discount_amount.toFixed(2)}</span></div>
              )}
              <div className="flex justify-between"><span>Tax</span><span>{currency}{receipt.tax_amount.toFixed(2)}</span></div>
              <div className="flex justify-between text-sm font-bold pt-1">
                <span>TOTAL ({receipt.payment_method.toUpperCase()})</span>
                <span>{currency}{receipt.total.toFixed(2)}</span>
              </div>
            </div>
            <div className="flex gap-2.5 no-print">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white py-2.5 text-xs font-semibold cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                Print Receipt
              </button>
              <button
                type="button"
                onClick={() => setReceipt(null)}
                className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 py-2.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
