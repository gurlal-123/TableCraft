import React, { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Minus, Plus, ShoppingBag } from 'lucide-react';
import { apiFetch } from '../lib/api';

interface PublicMenuItem {
  id: number;
  name: string;
  category: string;
  price: number;
  image_url: string;
  description: string;
  prep_time_mins: number;
  is_veg: number;
}

interface PublicQrMenuViewProps {
  branchId: number;
  initialTableId?: string;
  onExit: () => void;
}

export const PublicQrMenuView: React.FC<PublicQrMenuViewProps> = ({ branchId, initialTableId, onExit }) => {
  const [restaurantName, setRestaurantName] = useState('TableCraft Bistro');
  const [currency, setCurrency] = useState('₹');
  const [taxRate, setTaxRate] = useState(5);
  const [items, setItems] = useState<PublicMenuItem[]>([]);
  const [tables, setTables] = useState<{ id: number; table_number: string; zone: string }[]>([]);
  const [tableId, setTableId] = useState(initialTableId || '1');
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [cart, setCart] = useState<Record<number, number>>({});
  const [submittedOrder, setSubmittedOrder] = useState<{ orderNumber: string; total: number } | null>(null);

  useEffect(() => {
    apiFetch<{
      restaurantName: string;
      currency: string;
      taxRate: number;
      items: PublicMenuItem[];
      tables: { id: number; table_number: string; zone: string }[];
    }>(`/api/public/qr-menu?branchId=${branchId}`).then((res) => {
      setRestaurantName(res.restaurantName);
      setCurrency(res.currency);
      setTaxRate(res.taxRate);
      setItems(res.items);
      setTables(res.tables);
    });
  }, [branchId]);

  const updateQty = (id: number, delta: number) => {
    setCart((prev) => {
      const next = (prev[id] || 0) + delta;
      if (next <= 0) {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      }
      return { ...prev, [id]: next };
    });
  };

  const subtotal = items.reduce((sum, it) => sum + (cart[it.id] || 0) * it.price, 0);
  const total = subtotal + (subtotal * taxRate) / 100;

  const placeOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const orderItems = Object.entries(cart).map(([id, qty]) => ({ menuItemId: Number(id), qty }));
    if (orderItems.length === 0) return;
    const res = await apiFetch<{ orderNumber: string; total: number }>('/api/public/qr-order', {
      method: 'POST',
      body: {
        branchId,
        tableId: Number(tableId),
        customerName: guestName,
        customerPhone: guestPhone,
        items: orderItems,
      },
    });
    setSubmittedOrder(res);
    setCart({});
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-24">
      <header className="sticky top-0 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 py-3.5">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button onClick={onExit} className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 cursor-pointer">
              <ArrowLeft className="w-4 h-4" />
              Back to Staff App
            </button>
          </div>
          <div className="font-display font-bold text-base">{restaurantName} · QR Menu</div>
          <select
            value={tableId}
            onChange={(e) => setTableId(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono"
          >
            {tables.map((t) => (
              <option key={t.id} value={t.id}>{t.table_number}</option>
            ))}
          </select>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-6 space-y-6">
        {submittedOrder && (
          <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 p-5 flex items-center gap-3">
            <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
            <div>
              <div className="font-display font-bold text-base">Order Sent to Kitchen ({submittedOrder.orderNumber})</div>
              <div className="text-xs text-slate-600 dark:text-slate-300">
                Total {currency}{submittedOrder.total.toFixed(2)} · Preparing fresh now for your table.
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {items.map((item) => {
            const qty = cart[item.id] || 0;
            return (
              <div key={item.id} className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden flex">
                {item.image_url && (
                  <img src={item.image_url} alt={item.name} referrerPolicy="no-referrer" className="w-28 h-full object-cover shrink-0" />
                )}
                <div className="p-4 flex-1 flex flex-col justify-between gap-2">
                  <div>
                    <div className="text-[11px] text-slate-500">{item.category} · {item.is_veg ? 'Veg' : 'Non-Veg'}</div>
                    <h3 className="font-display text-sm font-bold">{item.name}</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">{item.description}</p>
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <span className="font-mono text-sm font-bold text-teal-700 dark:text-teal-400">{currency}{item.price}</span>
                    <div className="flex items-center gap-1.5">
                      {qty > 0 && (
                        <>
                          <button onClick={() => updateQty(item.id, -1)} className="w-7 h-7 rounded border border-slate-200 dark:border-slate-700 flex items-center justify-center cursor-pointer">
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="w-5 text-center font-mono text-xs font-bold">{qty}</span>
                        </>
                      )}
                      <button onClick={() => updateQty(item.id, 1)} className="px-2.5 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer">
                        <Plus className="w-3.5 h-3.5" /> Add
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {subtotal > 0 && (
          <form onSubmit={placeOrder} className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h2 className="font-display text-base font-semibold flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-teal-600" />
              Confirm Table Order ({currency}{total.toFixed(2)} incl. {taxRate}% tax)
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <input placeholder="Your Name (optional)" value={guestName} onChange={(e) => setGuestName(e.target.value)} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2" />
              <input placeholder="Phone for Loyalty Points (optional)" value={guestPhone} onChange={(e) => setGuestPhone(e.target.value)} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2" />
            </div>
            <button type="submit" className="w-full rounded-lg bg-teal-700 hover:bg-teal-800 text-white py-3 text-sm font-semibold cursor-pointer">
              Place Order to Kitchen
            </button>
          </form>
        )}
      </main>
    </div>
  );
};
