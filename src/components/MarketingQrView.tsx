import React, { useEffect, useState } from 'react';
import { Megaphone, Plus, QrCode, Tag } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { apiFetch, useLiveSync } from '../lib/api';
import type { Campaign, Coupon, DiningTable } from '../types';

interface MarketingQrViewProps {
  branchId: number;
  currency: string;
  onOpenPublicQrMenu: () => void;
}

export const MarketingQrView: React.FC<MarketingQrViewProps> = ({ branchId, currency, onOpenPublicQrMenu }) => {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [selectedTable, setSelectedTable] = useState('1');
  const [campForm, setCampForm] = useState({ name: '', channel: 'WhatsApp' as 'WhatsApp' | 'SMS' | 'Email', segment: 'VIP', message: '', coupon_code: 'VIP10' });
  const [couponForm, setCouponForm] = useState({ code: '', discount_type: 'percent' as 'percent' | 'fixed', discount_value: 15, min_order: 600 });
  const [notice, setNotice] = useState('');

  const loadAll = async () => {
    const [mRes, tRes] = await Promise.all([
      apiFetch<{ campaigns: Campaign[]; coupons: Coupon[] }>('/api/marketing'),
      apiFetch<{ tables: DiningTable[] }>(`/api/tables?branchId=${branchId}`),
    ]);
    setCampaigns(mRes.campaigns);
    setCoupons(mRes.coupons);
    setTables(tRes.tables);
  };

  useEffect(() => {
    loadAll();
  }, [branchId]);

  useLiveSync(loadAll);

  const launchCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch<{ sent_count: number }>('/api/marketing/campaigns', {
      method: 'POST',
      body: campForm,
    });
    setNotice(`Campaign "${campForm.name}" queued for ${res.sent_count} ${campForm.segment} guests via ${campForm.channel}.`);
    setCampForm({ name: '', channel: 'WhatsApp', segment: 'VIP', message: '', coupon_code: 'VIP10' });
    loadAll();
  };

  const createCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/marketing/coupons', { method: 'POST', body: couponForm });
    setCouponForm({ code: '', discount_type: 'percent', discount_value: 15, min_order: 600 });
    loadAll();
  };

  const toggleCoupon = async (c: Coupon) => {
    await apiFetch(`/api/marketing/coupons/${c.id}`, { method: 'PATCH', body: { active: c.active === 1 ? false : true } });
    loadAll();
  };

  const qrUrl = `${typeof window !== 'undefined' ? window.location.origin : ''}/?qr=1&branch=${branchId}&table=${selectedTable}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Marketing, Coupons & QR Table Menu</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            WhatsApp, SMS, and Email campaigns, promotional coupons, and contactless self-order QR menus.
          </p>
        </div>
        <button
          onClick={onOpenPublicQrMenu}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
        >
          <QrCode className="w-4 h-4" />
          Preview Guest QR Ordering Portal
        </button>
      </div>

      {notice && (
        <div className="rounded-lg bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 px-4 py-2.5 text-xs font-medium text-teal-800 dark:text-teal-200">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Campaign Builder */}
        <div className="lg:col-span-7 space-y-6">
          <form onSubmit={launchCampaign} className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3 text-xs">
            <h2 className="font-display text-base font-semibold flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-teal-600" />
              Create Multi-Channel Campaign
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                placeholder="Campaign Name *"
                value={campForm.name}
                onChange={(e) => setCampForm({ ...campForm, name: e.target.value })}
                required
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
              />
              <select
                value={campForm.channel}
                onChange={(e) => setCampForm({ ...campForm, channel: e.target.value as 'WhatsApp' | 'SMS' | 'Email' })}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
              >
                <option value="WhatsApp">WhatsApp</option>
                <option value="SMS">SMS</option>
                <option value="Email">Email</option>
              </select>
              <select
                value={campForm.segment}
                onChange={(e) => setCampForm({ ...campForm, segment: e.target.value })}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
              >
                <option value="All">All Customers</option>
                <option value="VIP">VIP Guests</option>
                <option value="Regular">Regular Guests</option>
                <option value="At-Risk">At-Risk (Win-Back)</option>
              </select>
            </div>
            <textarea
              rows={3}
              placeholder="Message copy (use {{name}} for personalization)..."
              value={campForm.message}
              onChange={(e) => setCampForm({ ...campForm, message: e.target.value })}
              required
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
            />
            <div className="flex items-center justify-between gap-3">
              <input
                placeholder="Attach Coupon Code"
                value={campForm.coupon_code}
                onChange={(e) => setCampForm({ ...campForm, coupon_code: e.target.value.toUpperCase() })}
                className="w-44 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono uppercase"
              />
              <button type="submit" className="px-4 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold cursor-pointer">
                Launch Campaign
              </button>
            </div>
          </form>

          {/* Active Campaigns */}
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
            {campaigns.map((c) => (
              <div key={c.id} className="p-4 space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm">{c.name}</span>
                  <span className="font-mono text-teal-700 dark:text-teal-400">
                    {c.channel} · {c.segment} · {c.sent_count} sent
                  </span>
                </div>
                <p className="text-slate-600 dark:text-slate-400">{c.message}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Right: Coupons & Table QR Code Generator */}
        <div className="lg:col-span-5 space-y-6">
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <h2 className="font-display text-base font-semibold flex items-center gap-2">
              <QrCode className="w-4 h-4 text-teal-600" />
              Table QR Code Menu Generator
            </h2>
            <div className="flex items-center gap-4">
              <div className="bg-white p-2.5 rounded-lg border border-slate-200 shrink-0">
                <QRCodeSVG value={qrUrl} size={112} />
              </div>
              <div className="space-y-2.5 flex-1 text-xs">
                <label className="block font-medium text-slate-600 dark:text-slate-400">Select Table</label>
                <select
                  value={selectedTable}
                  onChange={(e) => setSelectedTable(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
                >
                  {tables.map((t) => (
                    <option key={t.id} value={t.id}>{t.table_number} ({t.zone})</option>
                  ))}
                </select>
                <p className="text-slate-500 dark:text-slate-400">
                  Print and place on tables. Guests scan on local Wi-Fi to order directly into the Kitchen Display.
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 text-xs">
            <h2 className="font-display text-base font-semibold flex items-center gap-2">
              <Tag className="w-4 h-4 text-teal-600" />
              Coupon & Referral Codes
            </h2>
            <form onSubmit={createCoupon} className="grid grid-cols-2 gap-2">
              <input placeholder="CODE (e.g. LUNCH15)" value={couponForm.code} onChange={(e) => setCouponForm({ ...couponForm, code: e.target.value.toUpperCase() })} required className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono uppercase" />
              <select value={couponForm.discount_type} onChange={(e) => setCouponForm({ ...couponForm, discount_type: e.target.value as 'percent' | 'fixed' })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2">
                <option value="percent">% Percent</option>
                <option value="fixed">Fixed ({currency})</option>
              </select>
              <input type="number" placeholder="Value" value={couponForm.discount_value} onChange={(e) => setCouponForm({ ...couponForm, discount_value: Number(e.target.value) })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono" />
              <button type="submit" className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 dark:bg-teal-700 text-white font-semibold py-2 cursor-pointer">
                <Plus className="w-3.5 h-3.5" /> Add Coupon
              </button>
            </form>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {coupons.map((cp) => (
                <div key={cp.id} className="py-2.5 flex items-center justify-between">
                  <div>
                    <div className="font-mono font-bold">{cp.code}</div>
                    <div className="text-slate-500">
                      {cp.discount_type === 'percent' ? `${cp.discount_value}% off` : `${currency}${cp.discount_value} off`} · Min {currency}{cp.min_order} · {cp.usage_count} uses
                    </div>
                  </div>
                  <button
                    onClick={() => toggleCoupon(cp)}
                    className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                      cp.active ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400'
                    }`}
                  >
                    {cp.active ? 'Active' : 'Paused'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
