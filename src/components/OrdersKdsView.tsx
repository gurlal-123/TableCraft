import React, { useEffect, useState } from 'react';
import { Calendar, CheckCircle2, ChefHat, Clock, RotateCcw, UtensilsCrossed } from 'lucide-react';
import { apiFetch, useLiveSync } from '../lib/api';
import type { DiningTable, Order, Reservation } from '../types';

interface OrdersKdsViewProps {
  branchId: number;
  currency: string;
}

export const OrdersKdsView: React.FC<OrdersKdsViewProps> = ({ branchId, currency }) => {
  const [subTab, setSubTab] = useState<'kds' | 'tables' | 'history'>('kds');
  const [orders, setOrders] = useState<Order[]>([]);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [resForm, setResForm] = useState({ customer_name: '', phone: '', table_id: '', guests: 2, reserved_at: '', notes: '' });
  const [loading, setLoading] = useState(true);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [oRes, tRes, rRes] = await Promise.all([
        apiFetch<{ orders: Order[] }>(`/api/orders?branchId=${branchId}`),
        apiFetch<{ tables: DiningTable[] }>(`/api/tables?branchId=${branchId}`),
        apiFetch<{ reservations: Reservation[] }>(`/api/reservations?branchId=${branchId}`),
      ]);
      setOrders(oRes.orders);
      setTables(tRes.tables);
      setReservations(rRes.reservations);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [branchId]);

  useLiveSync(loadAll);

  const updateOrderStatus = async (orderId: number, status: Order['status']) => {
    await apiFetch(`/api/orders/${orderId}`, { method: 'PATCH', body: { status } });
    loadAll();
  };

  const settlePayment = async (orderId: number, payment_method: string) => {
    await apiFetch(`/api/orders/${orderId}`, { method: 'PATCH', body: { payment_method, status: 'completed' } });
    loadAll();
  };

  const toggleKdsItem = async (orderId: number, itemId: number, current: string) => {
    const next = current === 'queued' ? 'cooking' : current === 'cooking' ? 'ready' : 'queued';
    await apiFetch(`/api/orders/${orderId}`, {
      method: 'PATCH',
      body: { kds_item_id: itemId, kds_status: next },
    });
    loadAll();
  };

  const updateTableStatus = async (tableId: number, status: DiningTable['status']) => {
    await apiFetch(`/api/tables/${tableId}`, { method: 'PATCH', body: { status } });
    loadAll();
  };

  const createReservation = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/reservations', {
      method: 'POST',
      body: {
        ...resForm,
        table_id: resForm.table_id ? Number(resForm.table_id) : null,
        branch_id: branchId,
      },
    });
    setResForm({ customer_name: '', phone: '', table_id: '', guests: 2, reserved_at: '', notes: '' });
    loadAll();
  };

  const activeKdsOrders = orders.filter((o) => ['pending', 'preparing', 'ready', 'served'].includes(o.status));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Orders, Kitchen & Floor Plan</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Real-time Kitchen Display System, table management, reservations, and refunds.
          </p>
        </div>
        <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
          {[
            { id: 'kds', label: `Kitchen Board (${activeKdsOrders.length})` },
            { id: 'tables', label: `Tables & Bookings (${tables.length})` },
            { id: 'history', label: `Order History (${orders.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setSubTab(tab.id as 'kds' | 'tables' | 'history')}
              className={`px-3.5 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === tab.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {loading && orders.length === 0 ? (
        <div className="h-64 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
      ) : null}

      {subTab === 'kds' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {activeKdsOrders.length === 0 ? (
            <div className="col-span-full rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500">
              Kitchen queue is clear. New POS and QR table orders appear here instantly.
            </div>
          ) : (
            activeKdsOrders.map((order) => (
              <div
                key={order.id}
                className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                    <div>
                      <div className="font-mono text-sm font-bold">{order.order_number}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 capitalize">
                        {order.type} {order.table_number ? `· ${order.table_number}` : ''} · {order.status}
                      </div>
                    </div>
                    <div className="text-right text-xs text-slate-500 font-mono tabular-nums flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      {new Date(order.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </div>
                  </div>

                  <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
                    {order.items.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => toggleKdsItem(order.id, item.id, item.kds_status)}
                        className="w-full py-2.5 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded px-1.5 cursor-pointer"
                      >
                        <span className={`text-sm ${item.kds_status === 'ready' ? 'line-through text-slate-400' : 'font-medium'}`}>
                          {item.qty}x {item.name}
                        </span>
                        <span
                          className={`font-mono text-[11px] uppercase font-semibold ${
                            item.kds_status === 'ready'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : item.kds_status === 'cooking'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-slate-500'
                          }`}
                        >
                          {item.kds_status}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pt-2 flex flex-wrap gap-2">
                  {order.status === 'pending' && (
                    <button
                      onClick={() => updateOrderStatus(order.id, 'preparing')}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      <ChefHat className="w-3.5 h-3.5" />
                      Start Prep
                    </button>
                  )}
                  {order.status === 'preparing' && (
                    <button
                      onClick={() => updateOrderStatus(order.id, 'ready')}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Mark Ready
                    </button>
                  )}
                  {(order.status === 'ready' || order.status === 'served') && (
                    <button
                      onClick={() =>
                        order.payment_method === 'unpaid'
                          ? settlePayment(order.id, 'upi')
                          : updateOrderStatus(order.id, 'completed')
                      }
                      className="flex-1 py-2.5 px-3 rounded-lg bg-slate-900 dark:bg-teal-700 text-white text-xs font-semibold hover:opacity-90 cursor-pointer"
                    >
                      {order.payment_method === 'unpaid' ? `Settle ${currency}${order.total.toFixed(0)} & Complete` : 'Complete Order'}
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {subTab === 'tables' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 grid grid-cols-2 sm:grid-cols-4 gap-4">
            {tables.map((t) => (
              <div
                key={t.id}
                className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <div className="font-display text-lg font-bold">{t.table_number}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {t.zone} · {t.capacity} seats
                    </div>
                  </div>
                  <UtensilsCrossed
                    className={`w-4 h-4 ${
                      t.status === 'occupied'
                        ? 'text-red-600'
                        : t.status === 'reserved'
                        ? 'text-amber-600'
                        : t.status === 'cleaning'
                        ? 'text-slate-400'
                        : 'text-emerald-600'
                    }`}
                  />
                </div>
                <div className="text-xs font-semibold uppercase tracking-wide">
                  {t.status}
                </div>
                <select
                  value={t.status}
                  onChange={(e) => updateTableStatus(t.id, e.target.value as DiningTable['status'])}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                >
                  <option value="available">Available</option>
                  <option value="occupied">Occupied</option>
                  <option value="reserved">Reserved</option>
                  <option value="cleaning">Cleaning</option>
                </select>
              </div>
            ))}
          </div>

          {/* Reservations Sidebar */}
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <h2 className="font-display text-base font-semibold flex items-center gap-2">
              <Calendar className="w-4 h-4 text-teal-600" />
              Table Reservations
            </h2>
            <form onSubmit={createReservation} className="space-y-2.5">
              <input
                type="text"
                placeholder="Guest Name"
                value={resForm.customer_name}
                onChange={(e) => setResForm({ ...resForm, customer_name: e.target.value })}
                required
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Phone"
                  value={resForm.phone}
                  onChange={(e) => setResForm({ ...resForm, phone: e.target.value })}
                  required
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
                />
                <input
                  type="number"
                  min={1}
                  placeholder="Guests"
                  value={resForm.guests}
                  onChange={(e) => setResForm({ ...resForm, guests: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={resForm.table_id}
                  onChange={(e) => setResForm({ ...resForm, table_id: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
                >
                  <option value="">Any Table</option>
                  {tables.map((t) => (
                    <option key={t.id} value={t.id}>{t.table_number} ({t.capacity}p)</option>
                  ))}
                </select>
                <input
                  type="datetime-local"
                  value={resForm.reserved_at}
                  onChange={(e) => setResForm({ ...resForm, reserved_at: e.target.value })}
                  required
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-lg bg-teal-700 hover:bg-teal-800 text-white py-2 text-xs font-semibold cursor-pointer"
              >
                Book Reservation
              </button>
            </form>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 pt-2">
              {reservations.map((r) => (
                <div key={r.id} className="py-2.5 text-xs space-y-1">
                  <div className="flex justify-between font-medium">
                    <span>{r.customer_name} ({r.guests}p)</span>
                    <span className="font-mono text-teal-700 dark:text-teal-400">{r.table_number || 'Unassigned'}</span>
                  </div>
                  <div className="text-slate-500">
                    {new Date(r.reserved_at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} · {r.status}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {subTab === 'history' && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-3 px-4 font-medium">Order</th>
                <th className="py-3 px-4 font-medium">Type / Table</th>
                <th className="py-3 px-4 font-medium">Guest</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium">Payment</th>
                <th className="py-3 px-4 font-medium text-right">Total</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {orders.map((o) => (
                <tr key={o.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4 font-mono font-semibold">{o.order_number}</td>
                  <td className="py-3 px-4 capitalize">{o.type}{o.table_number ? ` · ${o.table_number}` : ''}</td>
                  <td className="py-3 px-4">{o.customer_name || 'Walk-in'}</td>
                  <td className="py-3 px-4 capitalize font-medium">{o.status}</td>
                  <td className="py-3 px-4 uppercase font-mono">{o.payment_method}</td>
                  <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums">
                    {currency}{o.total.toFixed(2)}
                  </td>
                  <td className="py-3 px-4 text-right">
                    {o.status !== 'refunded' && (
                      <button
                        onClick={() => updateOrderStatus(o.id, 'refunded')}
                        className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 hover:underline font-medium cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Refund
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
