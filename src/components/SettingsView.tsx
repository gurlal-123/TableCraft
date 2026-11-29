import React, { useEffect, useState } from 'react';
import { Building2, Check, Copy, Database, Download, FileText, Globe, HardDrive, KeyRound, Laptop, Lock, Plus, Save, Shield, Upload } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { apiFetch, getAuthToken } from '../lib/api';
import type { AuditLog, Branch, UserRole } from '../types';
import type { LangCode } from '../i18n';

interface BackupFile {
  filename: string;
  sizeBytes: number;
  createdAt: string;
  encrypted: boolean;
}

interface HostNetworkInfo {
  port: number;
  lanUrls: string[];
  dbPath: string;
  backupDir: string;
  connectedDevices: number;
  platform: string;
}

interface LicenseSummary {
  hostId: string;
  restaurantName: string;
  keyHint: string;
  activated: boolean;
}

interface SettingsViewProps {
  branches: Branch[];
  currentRole: UserRole;
  onSettingsUpdated: () => void;
  onLanguageChange: (lang: LangCode) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  branches,
  currentRole,
  onSettingsUpdated,
  onLanguageChange,
}) => {
  const [subTab, setSubTab] = useState<'general' | 'license' | 'backups' | 'branches' | 'audit' | 'deploy'>('general');
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [backups, setBackups] = useState<BackupFile[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [licenseInfo, setLicenseInfo] = useState<LicenseSummary | null>(null);
  const [hostNetwork, setHostNetwork] = useState<HostNetworkInfo | null>(null);
  const [pinRole, setPinRole] = useState<'manager' | 'cashier'>('cashier');
  const [newPin, setNewPin] = useState('');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [branchForm, setBranchForm] = useState({ name: '', code: '', address: '', phone: '' });
  const [confirmReset, setConfirmReset] = useState(false);
  const [notice, setNotice] = useState('');

  const canManage = currentRole === 'owner' || currentRole === 'manager';

  const loadAll = async () => {
    const [sRes, netRes] = await Promise.all([
      apiFetch<{ settings: Record<string, string> }>('/api/settings'),
      apiFetch<HostNetworkInfo>('/api/host-network'),
    ]);
    setSettings(sRes.settings);
    setHostNetwork(netRes);
    if (canManage) {
      const [bRes, aRes, licRes] = await Promise.all([
        apiFetch<{ backups: BackupFile[] }>('/api/backups'),
        apiFetch<{ logs: AuditLog[] }>('/api/audit-logs'),
        apiFetch<LicenseSummary>('/api/license-info'),
      ]);
      setBackups(bRes.backups);
      setAuditLogs(aRes.logs);
      setLicenseInfo(licRes);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/settings', { method: 'PUT', body: settings });
    if (settings.language) {
      onLanguageChange(settings.language as LangCode);
    }
    setNotice('Settings saved to local SQLite database.');
    onSettingsUpdated();
    setTimeout(() => setNotice(''), 3000);
  };

  const createBackup = async (encrypt: boolean) => {
    const res = await apiFetch<{ filename: string; content: string; encrypted: boolean }>('/api/backups/create', {
      method: 'POST',
      body: { encrypt },
    });
    const blob = new Blob([res.content], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = res.filename;
    link.click();
    URL.revokeObjectURL(link.href);
    setNotice(`Created ${res.encrypted ? 'AES-256-GCM encrypted' : 'plain JSON'} backup: ${res.filename}`);
    loadAll();
  };

  const downloadBackup = async (filename: string) => {
    const token = getAuthToken();
    const resp = await fetch(`/api/backups/download/${encodeURIComponent(filename)}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!resp.ok) return;
    const blob = await resp.blob();
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    try {
      const res = await apiFetch<{ restoredTables: number }>('/api/backups/restore', {
        method: 'POST',
        body: { content: text },
      });
      setNotice(`Restored ${res.restoredTables} SQLite tables from backup.`);
      onSettingsUpdated();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Restore failed');
    }
  };

  const addBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/branches', { method: 'POST', body: branchForm });
    setBranchForm({ name: '', code: '', address: '', phone: '' });
    onSettingsUpdated();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">System Settings & Architecture</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Restaurant profile, tax & currency, local AI models, encrypted SQLite backups, and multi-platform deployment.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
          {[
            { id: 'general', label: 'Profile & AI' },
            { id: 'license', label: canManage ? 'License & Devices' : 'Multi-Device LAN' },
            ...(canManage ? [{ id: 'backups', label: 'SQLite Backups' }] : []),
            { id: 'branches', label: 'Multi-Branch' },
            ...(canManage ? [{ id: 'audit', label: 'Audit Logs' }] : []),
            { id: 'deploy', label: 'Desktop (.exe / .dmg)' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setSubTab(tab.id as typeof subTab)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === tab.id ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <div className="rounded-lg bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 px-4 py-2.5 text-xs font-medium text-teal-800 dark:text-teal-200">
          {notice}
        </div>
      )}

      {subTab === 'license' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 text-xs">
          <div className="lg:col-span-7 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <h2 className="font-display text-base font-semibold flex items-center gap-2">
              <Laptop className="w-4 h-4 text-teal-600" />
              Host Storage & Multi-Device Access
            </h2>
            <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
              All customers, loyalty visits, orders, and billing live locally on the Host PC/Mac and sync live between Manager and Cashier across every connected device on your network.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-slate-500">Live Synced Devices</div>
                <div className="font-mono text-sm font-bold mt-1 text-teal-700 dark:text-teal-400 tabular-nums">
                  {hostNetwork?.connectedDevices ?? 1} active session(s)
                </div>
              </div>
              {canManage && (
                <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                  <div className="text-slate-500">Confidential Key Hint</div>
                  <div className="font-mono text-sm font-bold mt-1 text-teal-700 dark:text-teal-400">
                    {licenseInfo?.keyHint || '****************'}
                  </div>
                </div>
              )}
              <div className="sm:col-span-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-slate-500">Local SQLite Database Path</div>
                <div className="font-mono text-[11px] font-semibold mt-1 break-all">
                  {hostNetwork?.dbPath || './data/tablecraft.db'}
                </div>
              </div>
            </div>

            {(() => {
              const connectUrl = hostNetwork?.lanUrls?.[0] || window.location.origin;
              return (
                <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="text-slate-500 font-medium">Open on Other Laptops, Tablets & Phones (Same Wi-Fi / LAN)</div>
                    <div className="font-mono font-semibold break-all text-teal-700 dark:text-teal-400">{connectUrl}</div>
                    {hostNetwork?.lanUrls && hostNetwork.lanUrls.length > 1 && (
                      <div className="text-[11px] text-slate-500 font-mono">
                        Alternate: {hostNetwork.lanUrls.slice(1).join(' · ')}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(connectUrl);
                          setCopiedUrl(true);
                          setTimeout(() => setCopiedUrl(false), 2000);
                        } catch {
                          // ignore clipboard restrictions
                        }
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-medium cursor-pointer"
                    >
                      {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedUrl ? 'Copied Host URL' : 'Copy Host URL'}
                    </button>
                  </div>
                  <div className="p-2 bg-white rounded-lg border border-slate-200 shrink-0">
                    <QRCodeSVG value={connectUrl} size={92} />
                  </div>
                </div>
              );
            })()}
          </div>

          {canManage ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiFetch('/api/license-info/rotate-pin', {
                    method: 'POST',
                    body: { role: pinRole, newPin },
                  });
                  setNewPin('');
                  setNotice(`Updated ${pinRole} sign-in password.`);
                  setTimeout(() => setNotice(''), 3000);
                } catch (err) {
                  setNotice(err instanceof Error ? err.message : 'Unable to update role password');
                }
              }}
              className="lg:col-span-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
            >
              <h2 className="font-display text-base font-semibold flex items-center gap-2">
                <Lock className="w-4 h-4 text-teal-600" />
                Update Manager / Cashier PIN
              </h2>
              <p className="text-slate-500 dark:text-slate-400">
                Change daily sign-in passwords without re-entering the confidential 16-letter License Key.
              </p>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">Role</label>
                <select
                  value={pinRole}
                  onChange={(e) => setPinRole(e.target.value as 'manager' | 'cashier')}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
                >
                  <option value="cashier">Cashier</option>
                  <option value="manager">Manager</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">New Password / PIN (min 4 chars)</label>
                <input
                  type="password"
                  minLength={4}
                  required
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value)}
                  placeholder="Enter new PIN or password"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-lg bg-teal-700 hover:bg-teal-800 text-white py-2.5 font-semibold cursor-pointer"
              >
                Update Role Password
              </button>
            </form>
          ) : (
            <div className="lg:col-span-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
              <h2 className="font-display text-base font-semibold flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-teal-600" />
                Shared Live Workspace
              </h2>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                Cashier and Manager read and write to the exact same local SQLite database on the host PC. Any order, customer profile, or loyalty update syncs instantaneously across all connected laptops and tablets.
              </p>
            </div>
          )}
        </div>
      )}

      {subTab === 'general' && (
        <form onSubmit={saveSettings} className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">Restaurant Name</label>
              <input value={settings.restaurant_name || ''} onChange={(e) => setSettings({ ...settings, restaurant_name: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2" />
            </div>
            <div>
              <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">Tax / GST Rate (%)</label>
              <input type="number" step="0.5" value={settings.tax_rate || '5'} onChange={(e) => setSettings({ ...settings, tax_rate: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono" />
            </div>
            <div>
              <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">Currency Symbol</label>
              <select value={settings.currency_symbol || '₹'} onChange={(e) => setSettings({ ...settings, currency_symbol: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2">
                <option value="₹">₹ (INR)</option>
                <option value="$">$ (USD)</option>
                <option value="€">€ (EUR)</option>
                <option value="£">£ (GBP)</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">UPI Merchant ID</label>
              <input value={settings.upi_id || ''} onChange={(e) => setSettings({ ...settings, upi_id: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono" />
            </div>
            <div>
              <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1 flex items-center gap-1">
                <Globe className="w-3.5 h-3.5" /> Language
              </label>
              <select value={settings.language || 'en'} onChange={(e) => setSettings({ ...settings, language: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2">
                <option value="en">English</option>
                <option value="hi">हिन्दी (Hindi)</option>
                <option value="es">Español (Spanish)</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">Local Ollama Model</label>
              <select value={settings.ollama_model || 'phi3:mini'} onChange={(e) => setSettings({ ...settings, ollama_model: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono">
                <option value="phi3:mini">phi3:mini (Microsoft Phi-3 Mini 3.8B)</option>
                <option value="gemma:2b">gemma:2b (Google Gemma 2B)</option>
                <option value="tinyllama">tinyllama (TinyLlama 1.1B — Ultra Low RAM)</option>
                <option value="llama3.2:1b">llama3.2:1b (Llama 3.2 1B)</option>
              </select>
            </div>
          </div>

          {canManage && (
            <button type="submit" className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold cursor-pointer">
              <Save className="w-4 h-4" />
              Save All Settings
            </button>
          )}
        </form>
      )}

      {subTab === 'backups' && canManage && (
        <div className="space-y-4">
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 flex flex-wrap items-center justify-between gap-4 text-xs">
            <div className="space-y-1">
              <h2 className="font-display text-base font-semibold flex items-center gap-2">
                <Database className="w-4 h-4 text-teal-600" />
                Local SQLite Backup & Encrypted Restore
              </h2>
              <p className="text-slate-500">
                Database stored locally at <code className="font-mono">./data/tablecraft.db</code> (WAL mode). Export encrypted <code className="font-mono">.tcbak</code> (AES-256-GCM) or JSON snapshots.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => createBackup(true)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 text-white font-semibold cursor-pointer">
                <Lock className="w-3.5 h-3.5" />
                Create Encrypted Backup
              </button>
              <button onClick={() => createBackup(false)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer">
                <HardDrive className="w-3.5 h-3.5" />
                Export Plain JSON
              </button>
              {canManage && (
                <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
                  <Upload className="w-3.5 h-3.5" />
                  Restore File
                  <input type="file" accept=".tcbak,.json" onChange={handleRestoreFile} className="hidden" />
                </label>
              )}
            </div>
          </div>

          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
            {backups.length === 0 ? (
              <div className="p-6 text-xs text-slate-500 text-center">No manual backup snapshots created yet. Click "Create Encrypted Backup" above.</div>
            ) : (
              backups.map((b) => (
                <div key={b.filename} className="p-4 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-mono font-semibold">{b.filename}</div>
                    <div className="text-slate-500">
                      {(b.sizeBytes / 1024).toFixed(1)} KB · {b.encrypted ? 'AES-256-GCM Encrypted' : 'JSON'} · {new Date(b.createdAt).toLocaleString()}
                    </div>
                  </div>
                  <button onClick={() => downloadBackup(b.filename)} className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 font-semibold hover:underline cursor-pointer">
                    <Download className="w-3.5 h-3.5" />
                    Download
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 flex flex-wrap items-center justify-between gap-4 text-xs">
            <div>
              <div className="font-semibold text-slate-900 dark:text-slate-100">Clear Sample Data &amp; Start Live Store</div>
              <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                Removes starter demo orders, customers, expenses, and campaigns while keeping menu, tables, license, and role PINs.
              </p>
            </div>
            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="px-3.5 py-2 rounded-lg border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 font-semibold hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
              >
                Clear Sample Data
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch('/api/system/reset-demo-data', { method: 'POST' });
                    setConfirmReset(false);
                    setNotice('Sample records cleared. Ready for live restaurant operations.');
                    onSettingsUpdated();
                    loadAll();
                  }}
                  className="px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold cursor-pointer"
                >
                  Confirm Clear
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'branches' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 text-xs">
          {canManage && (
            <form onSubmit={addBranch} className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
              <h2 className="font-display text-base font-semibold flex items-center gap-2">
                <Building2 className="w-4 h-4 text-teal-600" />
                Add Franchise / Branch
              </h2>
              <input placeholder="Branch Name *" value={branchForm.name} onChange={(e) => setBranchForm({ ...branchForm, name: e.target.value })} required className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2" />
              <input placeholder="Branch Code (e.g. WEST-03) *" value={branchForm.code} onChange={(e) => setBranchForm({ ...branchForm, code: e.target.value })} required className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono uppercase" />
              <input placeholder="Address" value={branchForm.address} onChange={(e) => setBranchForm({ ...branchForm, address: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2" />
              <button type="submit" className="w-full inline-flex items-center justify-center gap-1 rounded-lg bg-teal-700 text-white py-2.5 font-semibold cursor-pointer">
                <Plus className="w-3.5 h-3.5" /> Add Branch
              </button>
            </form>
          )}
          <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {branches.map((br) => (
              <div key={br.id} className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-1.5">
                <div className="font-display text-base font-semibold">{br.name}</div>
                <div className="font-mono text-teal-700 dark:text-teal-400">{br.code}</div>
                <div className="text-slate-500">{br.address} · {br.phone}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'audit' && canManage && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="py-3 px-4 font-medium">Timestamp</th>
                <th className="py-3 px-4 font-medium">User</th>
                <th className="py-3 px-4 font-medium">Action</th>
                <th className="py-3 px-4 font-medium">Entity</th>
                <th className="py-3 px-4 font-medium">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {auditLogs.map((l) => (
                <tr key={l.id}>
                  <td className="py-2.5 px-4 font-mono text-slate-500">{new Date(l.created_at).toLocaleString()}</td>
                  <td className="py-2.5 px-4 font-medium">{l.user_name}</td>
                  <td className="py-2.5 px-4 font-mono">{l.action}</td>
                  <td className="py-2.5 px-4">{l.entity}</td>
                  <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">{l.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'deploy' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs leading-relaxed">
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h2 className="font-display text-base font-semibold flex items-center gap-2">
              <FileText className="w-4 h-4 text-teal-600" />
              Windows (.exe), macOS (.dmg) & Multi-Device Deployment
            </h2>
            <p className="text-slate-600 dark:text-slate-400">
              TableCraft packages as a standalone native desktop app for Windows and Apple macOS with an embedded local SQLite database and LAN server so every laptop, phone, and tablet shares live data.
            </p>
            <div className="rounded-lg bg-slate-950 text-slate-100 p-3 font-mono text-[11px] space-y-1.5 overflow-x-auto">
              <div># 1. Build Windows Installer (.exe) & Portable App</div>
              <div>npm install &amp;&amp; npm run dist:win</div>
              <div className="pt-1"># 2. Build Apple macOS Disk Image (.dmg)</div>
              <div>npm install &amp;&amp; npm run dist:mac</div>
              <div className="pt-1"># 3. Connect Extra Laptops / Android / iPad on Same Wi-Fi</div>
              <div>Open {hostNetwork?.lanUrls?.[0] || 'http://<HOST-PC-IP>:3000'} → Paste 16-letter key once</div>
              <div className="pt-1"># 4. Optional Free Local AI (Ollama)</div>
              <div>ollama pull phi3:mini &amp;&amp; ollama serve</div>
            </div>
          </div>

          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h2 className="font-display text-base font-semibold flex items-center gap-2">
              <Shield className="w-4 h-4 text-teal-600" />
              Local Architecture & Multi-Device Highlights
            </h2>
            <ul className="space-y-2 text-slate-600 dark:text-slate-400 list-disc pl-4">
              <li><strong>Host Local SQLite WAL Database:</strong> Saved permanently inside OS userData (<code className="font-mono">{hostNetwork?.dbPath || './data/tablecraft.db'}</code>).</li>
              <li><strong>Shared Manager & Cashier Live Sync:</strong> Real-time SSE sync ensures Manager and Cashier see identical customers, orders, and tables on every device.</li>
              <li><strong>One-Time Confidential Key + Role PINs:</strong> Host activates once with your 16-letter key; new laptops pair once, then sign in with Manager or Cashier PIN.</li>
              <li><strong>AES-256-GCM Backups & Offline Queue:</strong> Encrypted local snapshots plus automatic offline request queueing on mobile/tablets.</li>
            </ul>
          </div>
        </div>
      )}
    </div>
  );
};
