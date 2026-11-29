import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  ChefHat,
  Plus,
  ShoppingBag,
  Star,
  TrendingUp,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiFetch, useLiveSync } from '../lib/api';
import type { NavTab } from '../types';

interface DashboardData {
  todaySales: { ordersToday: number; salesToday: number };
  activeCustomers: number;
  vipCustomers: number;
  activeKitchenOrders: number;
  topItems: { name: string; qty: number; revenue: number }[];
  chartSeries: { label: string; revenue: number; expenses: number }[];
  inventoryAlerts: { id: number; name: string; current_stock: number; min_stock: number; unit: string; expiry_date: string }[];
  feedbackSummary: { count: number; avgRating: number };
  recentFeedback: { id: number; customer_name: string; rating: number; comment: string; channel: string }[];
  staffPerf: { id: number; name: string; role: string; ordersHandled: number; attendanceStatus: string }[];
}

interface DashboardViewProps {
  branchId: number;
  currency: string;
  onNavigate: (tab: NavTab) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ branchId, currency, onNavigate }) => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [hoveredDay, setHoveredDay] = useState<number | null>(null);

  const loadDashboard = (showLoader = false) => {
    if (showLoader) setLoading(true);
    apiFetch<DashboardData>(`/api/dashboard?branchId=${branchId}`)
      .then((res) => {
        setData(res);
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    loadDashboard(true);
  }, [branchId]);

  useLiveSync(() => {
    loadDashboard(false);
  });

  if (loading || !data) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800" />
          ))}
        </div>
        <div className="h-72 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800" />
      </div>
    );
  }

  const maxChartVal = Math.max(
    100,
    ...data.chartSeries.flatMap((d) => [d.revenue, d.expenses])
  );

  return (
    <div className="space-y-6">
      {/* Quick Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Operations Overview</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Live kitchen, billing, customer retention, and stock health from your local database.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => onNavigate('pos')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            New POS Order
          </button>
          <button
            onClick={() => onNavigate('orders')}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ChefHat className="w-4 h-4 text-slate-500" />
            Kitchen Board
          </button>
          <button
            onClick={() => onNavigate('customers')}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UserPlus className="w-4 h-4 text-slate-500" />
            Add Guest
          </button>
          <button
            onClick={() => onNavigate('ai')}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Bot className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            Ask Local AI
          </button>
        </div>
      </div>

      {/* 4 Primary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Daily Sales Summary</span>
            <TrendingUp className="w-4 h-4 text-teal-600 dark:text-teal-400" />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums">
            {currency}{data.todaySales.salesToday.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            Avg ticket {currency}{data.todaySales.ordersToday > 0 ? (data.todaySales.salesToday / data.todaySales.ordersToday).toFixed(0) : '0'} · Net of discounts
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Orders Today</span>
            <ShoppingBag className="w-4 h-4 text-teal-600 dark:text-teal-400" />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums">
            {data.todaySales.ordersToday}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            {data.activeKitchenOrders} currently active in kitchen
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Active Customers</span>
            <Users className="w-4 h-4 text-teal-600 dark:text-teal-400" />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums">
            {data.activeCustomers}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            {data.vipCustomers} VIP guests · Loyalty enabled
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Guest Satisfaction</span>
            <Star className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums">
            {data.feedbackSummary.avgRating.toFixed(1)} / 5.0
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            Based on {data.feedbackSummary.count} verified reviews
          </div>
        </div>
      </div>

      {/* Revenue & Expenses Chart + Top Selling Items */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
            <div>
              <h2 className="font-display text-base font-semibold">7-Day Revenue vs. Operating Expenses</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">Hover or tap any day to inspect daily cashflow</p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-teal-600" /> Revenue
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" /> Expenses
              </span>
            </div>
          </div>

          <div className="h-56 flex items-end justify-between gap-2 sm:gap-4 pt-6 pb-2 border-b border-slate-100 dark:border-slate-800">
            {data.chartSeries.map((day, idx) => {
              const revH = Math.max(4, Math.round((day.revenue / maxChartVal) * 100));
              const expH = Math.max(4, Math.round((day.expenses / maxChartVal) * 100));
              const isHover = hoveredDay === idx;
              return (
                <div
                  key={day.label}
                  onMouseEnter={() => setHoveredDay(idx)}
                  onMouseLeave={() => setHoveredDay(null)}
                  className="relative flex-1 flex flex-col items-center h-full justify-end group"
                >
                  {isHover && (
                    <div className="absolute -top-6 z-10 whitespace-nowrap rounded-md bg-slate-900 dark:bg-slate-800 text-white px-2.5 py-1 text-[11px] font-mono tabular-nums shadow-md">
                      Rev {currency}{day.revenue.toFixed(0)} · Exp {currency}{day.expenses.toFixed(0)}
                    </div>
                  )}
                  <div className="w-full flex items-end justify-center gap-1.5 h-44">
                    <div
                      style={{ height: `${revH}%` }}
                      className="w-4 sm:w-6 rounded-t-md bg-teal-600 dark:bg-teal-500 transition-opacity group-hover:opacity-90"
                    />
                    <div
                      style={{ height: `${expH}%` }}
                      className="w-4 sm:w-6 rounded-t-md bg-amber-500/85 dark:bg-amber-400/85 transition-opacity group-hover:opacity-90"
                    />
                  </div>
                  <span className="mt-2 text-xs text-slate-500 dark:text-slate-400 font-medium">{day.label}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold">Top-Selling Items</h2>
            <button
              onClick={() => onNavigate('pos')}
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
            >
              Open Menu
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.topItems.map((item, idx) => (
              <div key={item.name} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate">
                    {idx + 1}. {item.name}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {item.qty} orders
                  </div>
                </div>
                <div className="font-mono text-sm font-semibold tabular-nums shrink-0">
                  {currency}{item.revenue.toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Bottom 3-Column Operations Grid: Inventory Alerts, Feedback, Staff Performance */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Inventory Alerts */}
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              Inventory Alerts
            </h2>
            <button
              onClick={() => onNavigate('inventory')}
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
            >
              Manage Stock
            </button>
          </div>
          {data.inventoryAlerts.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">All ingredients are above reorder thresholds.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.inventoryAlerts.map((alert) => {
                const isCritical = alert.current_stock <= alert.min_stock;
                return (
                  <div key={alert.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                    <div className="min-w-0">
                      <div className="font-medium truncate">{alert.name}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {isCritical ? 'Low stock' : 'Expiring soon'} · Min {alert.min_stock} {alert.unit}
                      </div>
                    </div>
                    <span
                      className={`font-mono text-xs font-semibold tabular-nums shrink-0 ${
                        isCritical ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {alert.current_stock} {alert.unit}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Customer Feedback */}
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold">Recent Guest Feedback</h2>
            <button
              onClick={() => onNavigate('customers')}
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
            >
              View CRM
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.recentFeedback.map((fb) => (
              <div key={fb.id} className="py-2.5 space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-900 dark:text-slate-100">{fb.customer_name}</span>
                  <span className="font-mono text-amber-600 dark:text-amber-400 tabular-nums">
                    {fb.rating}.0 ★ · {fb.channel}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">{fb.comment}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Staff Performance */}
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold">Staff Shift Activity</h2>
            <button
              onClick={() => onNavigate('staff')}
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
            >
              Roster
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.staffPerf.map((st) => (
              <div key={st.id} className="py-2.5 flex items-center justify-between text-sm">
                <div>
                  <div className="font-medium">{st.name}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 capitalize">
                    {st.role} · {st.attendanceStatus === 'off' ? 'Not clocked in' : st.attendanceStatus}
                  </div>
                </div>
                <div className="text-right font-mono text-xs tabular-nums">
                  <div className="font-semibold">{st.ordersHandled}</div>
                  <div className="text-slate-500 dark:text-slate-400">orders</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
