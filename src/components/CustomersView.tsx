import React, { useEffect, useMemo, useState } from 'react';
import { Cake, Mail, MessageSquare, Phone, Plus, Search, Star, User } from 'lucide-react';
import { apiFetch, useLiveSync } from '../lib/api';
import type { Customer, FeedbackItem, Order } from '../types';

interface CustomersViewProps {
  branchId: number;
  currency: string;
}

export const CustomersView: React.FC<CustomersViewProps> = ({ branchId, currency }) => {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [feedback, setFeedback] = useState<FeedbackItem[]>([]);
  const [segment, setSegment] = useState<'All' | 'VIP' | 'Regular' | 'At-Risk' | 'New'>('All');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Customer | null>(null);
  const [history, setHistory] = useState<Order[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [newCust, setNewCust] = useState({ name: '', phone: '', email: '', birthday: '', preferences: '', notes: '', segment: 'New' });
  const [msgForm, setMsgForm] = useState({ channel: 'WhatsApp' as 'WhatsApp' | 'SMS' | 'Email', body: '' });
  const [msgNotice, setMsgNotice] = useState('');
  const [fbForm, setFbForm] = useState({ rating: 5, comment: '' });

  const loadData = async () => {
    const [cRes, fRes] = await Promise.all([
      apiFetch<{ customers: Customer[] }>(`/api/customers?branchId=${branchId}`),
      apiFetch<{ feedback: FeedbackItem[] }>('/api/feedback'),
    ]);
    setCustomers(cRes.customers);
    setFeedback(fRes.feedback);
    if (!selected && cRes.customers.length > 0) {
      selectCustomer(cRes.customers[0]);
    } else if (selected) {
      const updated = cRes.customers.find((c) => c.id === selected.id);
      if (updated) {
        setSelected(updated);
      }
    }
  };

  useEffect(() => {
    loadData();
  }, [branchId]);

  useLiveSync(loadData);

  const selectCustomer = async (c: Customer) => {
    setSelected(c);
    setMsgForm({
      channel: 'WhatsApp',
      body: `Hi ${c.name}, thank you for dining with us! You currently have ${c.loyalty_points} loyalty points ready to redeem.`,
    });
    const res = await apiFetch<{ orders: Order[] }>(`/api/customers/${c.id}/history`);
    setHistory(res.orders);
  };

  const todayMd = new Date().toISOString().slice(5, 10);
  const birthdayMatches = useMemo(
    () => customers.filter((c) => c.birthday && c.birthday.slice(5, 10) === todayMd),
    [customers, todayMd]
  );

  const filtered = useMemo(() => {
    return customers.filter((c) => {
      if (segment !== 'All' && c.segment !== segment) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return c.name.toLowerCase().includes(q) || c.phone.includes(q) || c.email.toLowerCase().includes(q);
      }
      return true;
    });
  }, [customers, segment, search]);

  const handleAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/customers', { method: 'POST', body: { ...newCust, branch_id: branchId } });
    setNewCust({ name: '', phone: '', email: '', birthday: '', preferences: '', notes: '', segment: 'New' });
    setShowAdd(false);
    loadData();
  };

  const updateCustomerNote = async (notes: string, seg: Customer['segment']) => {
    if (!selected) return;
    await apiFetch(`/api/customers/${selected.id}`, { method: 'PATCH', body: { notes, segment: seg } });
    setSelected({ ...selected, notes, segment: seg });
    loadData();
  };

  const handleSendDirectMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !msgForm.body.trim()) return;
    await apiFetch('/api/marketing/campaigns', {
      method: 'POST',
      body: {
        name: `Direct ${msgForm.channel} to ${selected.name}`,
        channel: msgForm.channel,
        segment: selected.segment,
        message: msgForm.body,
      },
    });
    setMsgNotice(`Queued ${msgForm.channel} message for ${selected.name} (${selected.phone || selected.email})`);
    setTimeout(() => setMsgNotice(''), 3500);
  };

  const handleAddFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fbForm.comment.trim()) return;
    await apiFetch('/api/feedback', {
      method: 'POST',
      body: {
        customer_id: selected?.id || null,
        customer_name: selected?.name || 'Guest',
        rating: fbForm.rating,
        comment: fbForm.comment,
        channel: 'CRM',
      },
    });
    setFbForm({ rating: 5, comment: '' });
    loadData();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Customer CRM & Loyalty</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Guest profiles, visit history, dietary preferences, VIP segmentation, and direct outreach.
          </p>
        </div>
        <button
          onClick={() => setShowAdd(!showAdd)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Add Customer
        </button>
      </div>

      {birthdayMatches.length > 0 && (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-4 py-3 flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200 font-medium">
            <Cake className="w-4 h-4 shrink-0" />
            <span>
              Birthday Reminder Today: {birthdayMatches.map((b) => b.name).join(', ')} — send a complimentary dessert invite!
            </span>
          </div>
          <button
            onClick={() => selectCustomer(birthdayMatches[0])}
            className="text-amber-900 dark:text-amber-200 underline font-semibold shrink-0 cursor-pointer"
          >
            Open Profile
          </button>
        </div>
      )}

      {showAdd && (
        <form onSubmit={handleAddCustomer} className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            placeholder="Full Name *"
            value={newCust.name}
            onChange={(e) => setNewCust({ ...newCust, name: e.target.value })}
            required
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
          />
          <input
            type="text"
            placeholder="Phone Number *"
            value={newCust.phone}
            onChange={(e) => setNewCust({ ...newCust, phone: e.target.value })}
            required
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
          />
          <input
            type="email"
            placeholder="Email"
            value={newCust.email}
            onChange={(e) => setNewCust({ ...newCust, email: e.target.value })}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
          />
          <input
            type="date"
            value={newCust.birthday}
            onChange={(e) => setNewCust({ ...newCust, birthday: e.target.value })}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
          />
          <input
            type="text"
            placeholder="Dietary Preferences (e.g. Nut-free, Vegan)"
            value={newCust.preferences}
            onChange={(e) => setNewCust({ ...newCust, preferences: e.target.value })}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
          />
          <div className="flex gap-2">
            <select
              value={newCust.segment}
              onChange={(e) => setNewCust({ ...newCust, segment: e.target.value })}
              className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
            >
              <option value="New">New</option>
              <option value="Regular">Regular</option>
              <option value="VIP">VIP</option>
            </select>
            <button type="submit" className="px-4 py-2 rounded-lg bg-teal-700 text-white text-xs font-semibold cursor-pointer">
              Save
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Customer Directory */}
        <div className="lg:col-span-7 space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name, phone, or email..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-10 pr-3.5 py-2.5 text-xs focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg overflow-x-auto">
              {(['All', 'VIP', 'Regular', 'At-Risk', 'New'] as const).map((seg) => (
                <button
                  key={seg}
                  onClick={() => setSegment(seg)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                    segment === seg
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {seg}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-medium">Guest</th>
                  <th className="py-3 px-4 font-medium">Segment</th>
                  <th className="py-3 px-4 font-medium text-right">Visits</th>
                  <th className="py-3 px-4 font-medium text-right">Points</th>
                  <th className="py-3 px-4 font-medium text-right">Lifetime Spend</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => selectCustomer(c)}
                    className={`cursor-pointer transition-colors ${
                      selected?.id === c.id
                        ? 'bg-teal-50/70 dark:bg-teal-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{c.name}</div>
                      <div className="text-slate-500 dark:text-slate-400 font-mono">{c.phone}</div>
                    </td>
                    <td className="py-3 px-4 font-medium">{c.segment}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{c.visit_count}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-teal-700 dark:text-teal-400">{c.loyalty_points}</td>
                    <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums">
                      {currency}{c.total_spent.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Selected Customer Profile & Outreach */}
        <div className="lg:col-span-5 space-y-4">
          {selected && (
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg bg-teal-100 dark:bg-teal-950 text-teal-700 dark:text-teal-300 flex items-center justify-center">
                    <User className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="font-display text-lg font-bold">{selected.name}</h2>
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                      {selected.phone} {selected.email ? `· ${selected.email}` : ''}
                    </div>
                  </div>
                </div>
                <select
                  value={selected.segment}
                  onChange={(e) => updateCustomerNote(selected.notes, e.target.value as Customer['segment'])}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs font-medium"
                >
                  <option value="VIP">VIP</option>
                  <option value="Regular">Regular</option>
                  <option value="At-Risk">At-Risk</option>
                  <option value="New">New</option>
                </select>
              </div>

              <div className="grid grid-cols-3 gap-2 py-3 border-y border-slate-100 dark:border-slate-800 text-center">
                <div>
                  <div className="text-[11px] text-slate-500">Loyalty Pts</div>
                  <div className="font-mono text-sm font-bold text-teal-700 dark:text-teal-400 tabular-nums">{selected.loyalty_points}</div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Visits</div>
                  <div className="font-mono text-sm font-bold tabular-nums">{selected.visit_count}</div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Referral Code</div>
                  <div className="font-mono text-xs font-semibold">{selected.referral_code}</div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {selected.phone && (
                  <>
                    <a
                      href={`https://wa.me/${selected.phone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(msgForm.body)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      WhatsApp
                    </a>
                    <a
                      href={`tel:${selected.phone.replace(/[^0-9+]/g, '')}`}
                      className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      Call
                    </a>
                  </>
                )}
                {selected.email && (
                  <a
                    href={`mailto:${encodeURIComponent(selected.email)}?subject=${encodeURIComponent('Greetings from TableCraft')}&body=${encodeURIComponent(msgForm.body)}`}
                    className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    Email
                  </a>
                )}
              </div>

              <div className="space-y-2 text-xs">
                <div>
                  <span className="font-semibold text-slate-700 dark:text-slate-300">Preferences: </span>
                  <span className="text-slate-600 dark:text-slate-400">{selected.preferences || 'None recorded'}</span>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Staff Notes</label>
                  <textarea
                    rows={2}
                    value={selected.notes}
                    onChange={(e) => setSelected({ ...selected, notes: e.target.value })}
                    onBlur={(e) => updateCustomerNote(e.target.value, selected.segment)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
                  />
                </div>
              </div>

              {/* SMS / Email / WhatsApp Outreach */}
              <form onSubmit={handleSendDirectMessage} className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold flex items-center gap-1.5">
                    <MessageSquare className="w-3.5 h-3.5 text-teal-600" />
                    Direct SMS / Email / WhatsApp
                  </span>
                  <div className="flex gap-1">
                    {(['WhatsApp', 'SMS', 'Email'] as const).map((ch) => (
                      <button
                        key={ch}
                        type="button"
                        onClick={() => setMsgForm({ ...msgForm, channel: ch })}
                        className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer ${
                          msgForm.channel === ch ? 'bg-teal-700 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {ch}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  rows={2}
                  value={msgForm.body}
                  onChange={(e) => setMsgForm({ ...msgForm, body: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
                />
                {msgNotice && <div className="text-xs text-teal-700 dark:text-teal-400 font-medium">{msgNotice}</div>}
                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 dark:bg-teal-700 text-white py-2 text-xs font-semibold hover:opacity-90 cursor-pointer"
                >
                  <Mail className="w-3.5 h-3.5" />
                  Send via {msgForm.channel}
                </button>
              </form>

              {/* Visit History */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                <h3 className="text-xs font-semibold mb-2">Recent Visit History</h3>
                {history.length === 0 ? (
                  <p className="text-xs text-slate-500">No orders recorded yet.</p>
                ) : (
                  <div className="space-y-1.5 max-h-36 overflow-y-auto">
                    {history.map((h) => (
                      <div key={h.id} className="flex justify-between text-xs py-1 border-b border-slate-100 dark:border-slate-800/60">
                        <span className="font-mono">{h.order_number} · {new Date(h.created_at).toLocaleDateString()}</span>
                        <span className="font-mono font-semibold tabular-nums">{currency}{h.total.toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Feedback Collection */}
          <form onSubmit={handleAddFeedback} className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h3 className="font-display text-sm font-semibold flex items-center gap-2">
              <Star className="w-4 h-4 text-amber-500" />
              Log Guest Feedback ({feedback.length} total)
            </h3>
            <div className="flex gap-2">
              {[1, 2, 3, 4, 5].map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setFbForm({ ...fbForm, rating: r })}
                  className={`flex-1 py-1.5 rounded-md border text-xs font-mono cursor-pointer ${
                    fbForm.rating >= r
                      ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-400'
                  }`}
                >
                  {r}★
                </button>
              ))}
            </div>
            <input
              type="text"
              placeholder="Guest comment..."
              value={fbForm.comment}
              onChange={(e) => setFbForm({ ...fbForm, comment: e.target.value })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
            />
            <button type="submit" className="w-full rounded-lg border border-slate-200 dark:border-slate-700 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
              Save Feedback
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
