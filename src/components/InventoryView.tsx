import React, { useEffect, useState } from 'react';
import { AlertCircle, Check, PackagePlus, Plus, Trash2, Truck } from 'lucide-react';
import { apiFetch, useLiveSync } from '../lib/api';
import type { InventoryItem, PurchaseOrder, Supplier, WasteLog } from '../types';

interface InventoryViewProps {
  branchId: number;
  currency: string;
}

export const InventoryView: React.FC<InventoryViewProps> = ({ branchId, currency }) => {
  const [subTab, setSubTab] = useState<'stock' | 'po' | 'waste' | 'suppliers'>('stock');
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [waste, setWaste] = useState<WasteLog[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [newItem, setNewItem] = useState({ name: '', sku: '', category: 'Ingredients', unit: 'kg', current_stock: 10, min_stock: 5, daily_usage: 2, cost_per_unit: 250, expiry_date: '', supplier_id: '' });
  const [wasteForm, setWasteForm] = useState({ inventory_item_id: '', quantity: 1, reason: 'Spoilage' });
  const [supplierForm, setSupplierForm] = useState({ name: '', contact_person: '', phone: '', email: '', category: 'Produce' });

  const loadAll = async () => {
    const res = await apiFetch<{
      items: InventoryItem[];
      suppliers: Supplier[];
      purchaseOrders: PurchaseOrder[];
      wasteLogs: WasteLog[];
    }>(`/api/inventory?branchId=${branchId}`);
    setItems(res.items);
    setSuppliers(res.suppliers);
    setPos(res.purchaseOrders);
    setWaste(res.wasteLogs);
  };

  useEffect(() => {
    loadAll();
  }, [branchId]);

  useLiveSync(loadAll);

  const adjustStock = async (id: number, current: number, delta: number) => {
    await apiFetch(`/api/inventory/${id}`, {
      method: 'PATCH',
      body: { current_stock: Math.max(0, Number((current + delta).toFixed(2))) },
    });
    loadAll();
  };

  const quickCreatePo = async (item: InventoryItem) => {
    const supId = item.supplier_id || suppliers[0]?.id;
    if (!supId) return;
    const reorderQty = Math.max(5, Math.ceil(item.daily_usage * 7 - item.current_stock));
    await apiFetch('/api/purchase-orders', {
      method: 'POST',
      body: {
        supplier_id: supId,
        branch_id: branchId,
        items: [{ inventoryItemId: item.id, name: item.name, qty: reorderQty, unit: item.unit, unitCost: item.cost_per_unit }],
      },
    });
    setSubTab('po');
    loadAll();
  };

  const receivePo = async (poId: number) => {
    await apiFetch(`/api/purchase-orders/${poId}/receive`, { method: 'PATCH' });
    loadAll();
  };

  const addInventoryItem = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/inventory', {
      method: 'POST',
      body: { ...newItem, supplier_id: newItem.supplier_id ? Number(newItem.supplier_id) : null, branch_id: branchId },
    });
    setShowAdd(false);
    setNewItem({ name: '', sku: '', category: 'Ingredients', unit: 'kg', current_stock: 10, min_stock: 5, daily_usage: 2, cost_per_unit: 250, expiry_date: '', supplier_id: '' });
    loadAll();
  };

  const submitWaste = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wasteForm.inventory_item_id) return;
    await apiFetch('/api/waste', { method: 'POST', body: { ...wasteForm, branch_id: branchId } });
    setWasteForm({ inventory_item_id: '', quantity: 1, reason: 'Spoilage' });
    loadAll();
  };

  const addSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/suppliers', { method: 'POST', body: { ...supplierForm, branch_id: branchId } });
    setSupplierForm({ name: '', contact_person: '', phone: '', email: '', category: 'Produce' });
    loadAll();
  };

  const totalValuation = items.reduce((s, i) => s + i.current_stock * i.cost_per_unit, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Inventory & Supply Chain</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Stock valuation {currency}{totalValuation.toLocaleString(undefined, { maximumFractionDigits: 0 })} · Forecasting, expiry alerts, purchase orders, and waste logs.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
            {[
              { id: 'stock', label: 'Stock & Forecast' },
              { id: 'po', label: `Purchase Orders (${pos.length})` },
              { id: 'waste', label: 'Waste Logs' },
              { id: 'suppliers', label: 'Suppliers' },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setSubTab(t.id as 'stock' | 'po' | 'waste' | 'suppliers')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  subTab === t.id ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <button
            onClick={() => setShowAdd(!showAdd)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 text-white text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Ingredient
          </button>
        </div>
      </div>

      {showAdd && (
        <form onSubmit={addInventoryItem} className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <input placeholder="Ingredient Name *" value={newItem.name} onChange={(e) => setNewItem({ ...newItem, name: e.target.value })} required className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2" />
          <input placeholder="SKU (e.g. INV-109) *" value={newItem.sku} onChange={(e) => setNewItem({ ...newItem, sku: e.target.value })} required className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono" />
          <input placeholder="Unit (kg, L, tin)" value={newItem.unit} onChange={(e) => setNewItem({ ...newItem, unit: e.target.value })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2" />
          <input type="number" placeholder="Current Stock" value={newItem.current_stock} onChange={(e) => setNewItem({ ...newItem, current_stock: Number(e.target.value) })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono" />
          <input type="number" placeholder="Min Alert Stock" value={newItem.min_stock} onChange={(e) => setNewItem({ ...newItem, min_stock: Number(e.target.value) })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono" />
          <input type="number" step="0.1" placeholder="Daily Usage" value={newItem.daily_usage} onChange={(e) => setNewItem({ ...newItem, daily_usage: Number(e.target.value) })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono" />
          <input type="number" placeholder="Unit Cost" value={newItem.cost_per_unit} onChange={(e) => setNewItem({ ...newItem, cost_per_unit: Number(e.target.value) })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono" />
          <button type="submit" className="rounded-lg bg-teal-700 text-white font-semibold py-2 cursor-pointer">Save Ingredient</button>
        </form>
      )}

      {subTab === 'stock' && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-3 px-4 font-medium">Ingredient / SKU</th>
                <th className="py-3 px-4 font-medium">Supplier</th>
                <th className="py-3 px-4 font-medium text-right">Stock Level</th>
                <th className="py-3 px-4 font-medium text-right">Forecast (Days Left)</th>
                <th className="py-3 px-4 font-medium">Expiry</th>
                <th className="py-3 px-4 font-medium text-right">Unit Cost</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {items.map((item) => {
                const isLow = item.current_stock <= item.min_stock;
                const daysLeft = item.current_stock / Math.max(item.daily_usage, 0.1);
                return (
                  <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4">
                      <div className="font-semibold flex items-center gap-1.5">
                        {isLow && <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />}
                        {item.name}
                      </div>
                      <div className="text-slate-500 font-mono">{item.sku} · {item.category}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{item.supplier_name || '—'}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      <span className={isLow ? 'text-red-600 dark:text-red-400 font-bold' : 'font-semibold'}>
                        {item.current_stock} {item.unit}
                      </span>
                      <div className="text-[11px] text-slate-400">Min {item.min_stock}</div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      <span className={daysLeft < 2 ? 'text-amber-600 font-semibold' : ''}>
                        {daysLeft.toFixed(1)} d
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-500">{item.expiry_date || '—'}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{currency}{item.cost_per_unit}</td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        onClick={() => adjustStock(item.id, item.current_stock, -1)}
                        className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 mr-1 cursor-pointer"
                      >
                        -1
                      </button>
                      <button
                        onClick={() => adjustStock(item.id, item.current_stock, 1)}
                        className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 mr-2 cursor-pointer"
                      >
                        +1
                      </button>
                      <button
                        onClick={() => quickCreatePo(item)}
                        className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 font-semibold hover:underline cursor-pointer"
                      >
                        <PackagePlus className="w-3.5 h-3.5" />
                        Restock PO
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'po' && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
          {pos.map((po) => (
            <div key={po.id} className="p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
              <div>
                <div className="font-mono font-bold text-sm">{po.po_number} · {po.supplier_name}</div>
                <div className="text-slate-500 mt-0.5">
                  Created {new Date(po.created_at).toLocaleDateString()} · Status: <strong className="uppercase">{po.status}</strong>
                </div>
              </div>
              <div className="flex items-center gap-4">
                <span className="font-mono text-sm font-semibold tabular-nums">{currency}{po.total_cost.toLocaleString()}</span>
                {po.status !== 'received' && (
                  <button
                    onClick={() => receivePo(po.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-teal-700 text-white font-semibold cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Receive Stock
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {subTab === 'waste' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={submitWaste} className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3 text-xs">
            <h2 className="font-display text-base font-semibold flex items-center gap-2">
              <Trash2 className="w-4 h-4 text-red-600" />
              Log Kitchen Waste
            </h2>
            <select
              value={wasteForm.inventory_item_id}
              onChange={(e) => setWasteForm({ ...wasteForm, inventory_item_id: e.target.value })}
              required
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
            >
              <option value="">Select Ingredient</option>
              {items.map((i) => (
                <option key={i.id} value={i.id}>{i.name} ({i.current_stock} {i.unit})</option>
              ))}
            </select>
            <input
              type="number"
              step="0.1"
              min="0.1"
              value={wasteForm.quantity}
              onChange={(e) => setWasteForm({ ...wasteForm, quantity: Number(e.target.value) })}
              placeholder="Quantity wasted"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono"
            />
            <select
              value={wasteForm.reason}
              onChange={(e) => setWasteForm({ ...wasteForm, reason: e.target.value })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
            >
              <option value="Spoilage">Spoilage / Expired</option>
              <option value="Prep Trim">Prep Trim</option>
              <option value="Kitchen Spill">Kitchen Spill / Burn</option>
            </select>
            <button type="submit" className="w-full rounded-lg bg-red-600 hover:bg-red-700 text-white py-2.5 font-semibold cursor-pointer">
              Deduct & Log Loss
            </button>
          </form>

          <div className="lg:col-span-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
            {waste.map((w) => (
              <div key={w.id} className="p-4 flex items-center justify-between text-xs">
                <div>
                  <div className="font-semibold">{w.item_name} — -{w.quantity} {w.unit}</div>
                  <div className="text-slate-500">{w.reason} · Logged by {w.logged_by} · {new Date(w.created_at).toLocaleDateString()}</div>
                </div>
                <span className="font-mono font-semibold text-red-600 dark:text-red-400 tabular-nums">
                  -{currency}{w.cost_loss.toFixed(2)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'suppliers' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={addSupplier} className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3 text-xs">
            <h2 className="font-display text-base font-semibold flex items-center gap-2">
              <Truck className="w-4 h-4 text-teal-600" />
              Add Supplier Portal Entry
            </h2>
            <input placeholder="Supplier Company *" value={supplierForm.name} onChange={(e) => setSupplierForm({ ...supplierForm, name: e.target.value })} required className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2" />
            <input placeholder="Contact Person" value={supplierForm.contact_person} onChange={(e) => setSupplierForm({ ...supplierForm, contact_person: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2" />
            <input placeholder="Phone" value={supplierForm.phone} onChange={(e) => setSupplierForm({ ...supplierForm, phone: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2" />
            <input placeholder="Email" value={supplierForm.email} onChange={(e) => setSupplierForm({ ...supplierForm, email: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2" />
            <button type="submit" className="w-full rounded-lg bg-teal-700 text-white py-2.5 font-semibold cursor-pointer">Save Supplier</button>
          </form>

          <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {suppliers.map((s) => (
              <div key={s.id} className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-2 text-xs">
                <div className="font-display text-base font-semibold">{s.name}</div>
                <div className="text-slate-500">{s.category} · {s.contact_person}</div>
                <div className="font-mono text-slate-600 dark:text-slate-400">{s.phone} · {s.email}</div>
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-between font-mono">
                  <span>Balance Due</span>
                  <span className="font-semibold">{currency}{s.balance_due.toLocaleString()}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
