import React, { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, Printer, Plus } from 'lucide-react';
import { apiFetch, exportToCsv, exportToExcelXml, useLiveSync } from '../lib/api';
import type { Expense, Order } from '../types';

interface ReportsViewProps {
  branchId: number;
  currency: string;
}

interface CategoryStat {
  category: string;
  units: number;
  revenue: number;
  cost: number;
}

interface PaymentStat {
  payment_method: string;
  count: number;
  total: number;
}

export const ReportsView: React.FC<ReportsViewProps> = ({ branchId, currency }) => {
  const [orders, setOrders] = useState<Order[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [categories, setCategories] = useState<CategoryStat[]>([]);
  const [payments, setPayments] = useState<PaymentStat[]>([]);
  const [dataset, setDataset] = useState<'orders' | 'expenses' | 'categories'>('orders');
  const [expForm, setExpForm] = useState({ category: 'Ingredients', description: '', amount: '' });

  const loadAll = async () => {
    const res = await apiFetch<{
      orders: Order[];
      expenses: Expense[];
      categoryBreakdown: CategoryStat[];
      paymentBreakdown: PaymentStat[];
    }>(`/api/reports?branchId=${branchId}`);
    setOrders(res.orders);
    setExpenses(res.expenses);
    setCategories(res.categoryBreakdown);
    setPayments(res.paymentBreakdown);
  };

  useEffect(() => {
    loadAll();
  }, [branchId]);

  useLiveSync(loadAll);

  const validOrders = orders.filter((o) => !['cancelled', 'refunded'].includes(o.status));
  const totalRevenue = validOrders.reduce((s, o) => s + o.total, 0);
  const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0);
  const totalCogs = categories.reduce((s, c) => s + c.cost, 0);
  const netProfit = totalRevenue - totalCogs - totalExpenses;

  const getExportRows = (): Record<string, unknown>[] => {
    if (dataset === 'expenses') {
      return expenses.map((e) => ({ Date: e.date, Category: e.category, Description: e.description, Amount: e.amount }));
    }
    if (dataset === 'categories') {
      return categories.map((c) => ({
        Category: c.category,
        UnitsSold: c.units,
        Revenue: c.revenue,
        FoodCost: c.cost,
        GrossProfit: c.revenue - c.cost,
      }));
    }
    return orders.map((o) => ({
      OrderNumber: o.order_number,
      Type: o.type,
      Customer: o.customer_name || 'Walk-in',
      Status: o.status,
      Payment: o.payment_method,
      Subtotal: o.subtotal,
      Discount: o.discount_amount,
      Tax: o.tax_amount,
      Total: o.total,
      Date: o.created_at,
    }));
  };

  const addExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expForm.description || !expForm.amount) return;
    await apiFetch('/api/expenses', {
      method: 'POST',
      body: { ...expForm, amount: Number(expForm.amount), branch_id: branchId },
    });
    setExpForm({ category: 'Ingredients', description: '', amount: '' });
    loadAll();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Reports, Profit & Exports</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Custom report builder with real CSV, Excel (.xls), and Printable PDF export.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 no-print">
          <select
            value={dataset}
            onChange={(e) => setDataset(e.target.value as 'orders' | 'expenses' | 'categories')}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium"
          >
            <option value="orders">Dataset: Sales Orders</option>
            <option value="categories">Dataset: Menu Category P&L</option>
            <option value="expenses">Dataset: Operating Expenses</option>
          </select>
          <button
            onClick={() => exportToCsv(`tablecraft-${dataset}.csv`, getExportRows())}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
          <button
            onClick={() => exportToExcelXml(`tablecraft-${dataset}.xls`, dataset, getExportRows())}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
            Excel
          </button>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / PDF
          </button>
        </div>
      </div>

      {/* P&L Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="text-xs text-slate-500">Gross Revenue</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums">{currency}{totalRevenue.toLocaleString(undefined, { maximumFractionDigits: 2 })}</div>
        </div>
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="text-xs text-slate-500">Food Cost (COGS)</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums">{currency}{totalCogs.toLocaleString(undefined, { maximumFractionDigits: 2 })}</div>
        </div>
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="text-xs text-slate-500">Operating Expenses</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums">{currency}{totalExpenses.toLocaleString(undefined, { maximumFractionDigits: 2 })}</div>
        </div>
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="text-xs text-slate-500">Net Operating Profit</div>
          <div className={`mt-1 font-mono text-2xl font-bold tabular-nums ${netProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600'}`}>
            {currency}{netProfit.toLocaleString(undefined, { maximumFractionDigits: 2 })}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Category Margin Breakdown */}
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <h2 className="font-display text-base font-semibold mb-4">Category Sales & Margin</h2>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="py-2 font-medium">Category</th>
                <th className="py-2 font-medium text-right">Units</th>
                <th className="py-2 font-medium text-right">Revenue</th>
                <th className="py-2 font-medium text-right">Gross Margin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {categories.map((c) => {
                const margin = c.revenue > 0 ? (((c.revenue - c.cost) / c.revenue) * 100).toFixed(1) : '0.0';
                return (
                  <tr key={c.category}>
                    <td className="py-2.5 font-medium">{c.category}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums">{c.units}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums">{currency}{c.revenue.toFixed(0)}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-teal-700 dark:text-teal-400">{margin}%</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Payment Split & Expense Logger */}
        <div className="space-y-6">
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
            <h2 className="font-display text-base font-semibold mb-3">Payment Channel Breakdown</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              {payments.map((p) => (
                <div key={p.payment_method} className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                  <div className="uppercase font-mono text-slate-500">{p.payment_method}</div>
                  <div className="mt-1 font-mono text-sm font-bold tabular-nums">{currency}{p.total.toFixed(0)}</div>
                  <div className="text-[11px] text-slate-500">{p.count} orders</div>
                </div>
              ))}
            </div>
          </div>

          <form onSubmit={addExpense} className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3 text-xs no-print">
            <h2 className="font-display text-base font-semibold">Record Operating Expense</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <select value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2">
                <option value="Ingredients">Ingredients</option>
                <option value="Utilities">Utilities</option>
                <option value="Payroll">Payroll</option>
                <option value="Packaging">Packaging</option>
                <option value="Rent">Rent & Maintenance</option>
              </select>
              <input placeholder="Description" value={expForm.description} onChange={(e) => setExpForm({ ...expForm, description: e.target.value })} required className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2" />
              <div className="flex gap-2">
                <input type="number" placeholder="Amount" value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })} required className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono" />
                <button type="submit" className="px-3 py-2 rounded-lg bg-teal-700 text-white font-semibold cursor-pointer">
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
