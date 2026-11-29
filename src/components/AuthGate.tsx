import React, { useState } from 'react';
import { KeyRound, Laptop, Lock, Moon, QrCode, ShieldCheck, Sun, UtensilsCrossed } from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api';
import type { AuthUser } from '../types';

interface RoleAccount {
  id: number;
  username: string;
  role: string;
  label: string;
  shift: string;
}

interface AuthGateProps {
  ownerClaimed: boolean;
  hostId: string;
  isDevicePaired: boolean;
  staffList: RoleAccount[];
  darkMode: boolean;
  onToggleDark: () => void;
  onDevicePaired: (hostId: string) => void;
  onUnpairDevice: () => void;
  onAuthenticated: (user: AuthUser) => void;
  onOpenPublicQrMenu: () => void;
}

function format16LetterInput(value: string): string {
  const letters = value.replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 16);
  return letters.match(/.{1,4}/g)?.join('-') || letters;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  ownerClaimed,
  hostId,
  isDevicePaired,
  staffList,
  darkMode,
  onToggleDark,
  onDevicePaired,
  onUnpairDevice,
  onAuthenticated,
  onOpenPublicQrMenu,
}) => {
  const [activated, setActivated] = useState(ownerClaimed);
  const [licenseKey, setLicenseKey] = useState('');
  const [managerPin, setManagerPin] = useState('');
  const [cashierPin, setCashierPin] = useState('');
  const [startClean, setStartClean] = useState(false);

  const availableRoles =
    staffList.length > 0
      ? staffList
      : [
          { id: 2, username: 'manager', role: 'manager', label: 'Manager', shift: 'Morning' },
          { id: 3, username: 'cashier', role: 'cashier', label: 'Cashier', shift: 'Morning' },
        ];

  const [username, setUsername] = useState(availableRoles[0]?.username || 'manager');
  const [passcode, setPasscode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const cleanLettersCount = licenseKey.replace(/[^A-Za-z]/g, '').length;

  const handleActivateHost = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const normalized = licenseKey.replace(/[^A-Za-z]/g, '').toUpperCase();
    if (!/^[A-Z]{16}$/.test(normalized)) {
      setError('Enter the confidential 16-letter License Key (A-Z only).');
      return;
    }
    if (managerPin.trim().length < 4 || cashierPin.trim().length < 4) {
      setError('Manager and Cashier passwords/PINs must each be at least 4 characters.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser; hostId: string }>(
        '/api/auth/activate-restaurant',
        {
          method: 'POST',
          body: {
            licenseKey: normalized,
            managerPin: managerPin.trim(),
            cashierPin: cashierPin.trim(),
            startClean,
          },
        }
      );
      setAuthToken(res.token);
      setActivated(true);
      onDevicePaired(res.hostId || hostId);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Activation failed');
    } finally {
      setLoading(false);
    }
  };

  const handlePairDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const normalized = licenseKey.replace(/[^A-Za-z]/g, '').toUpperCase();
    if (!/^[A-Z]{16}$/.test(normalized)) {
      setError('Paste the confidential 16-letter License Key for this host.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch<{ paired: boolean; hostId: string }>('/api/auth/pair-device', {
        method: 'POST',
        body: { licenseKey: normalized },
      });
      setLicenseKey('');
      onDevicePaired(res.hostId || hostId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'License key verification failed');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: { username, passcode },
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid role or password');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-between bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-4 py-6">
      <header className="max-w-5xl w-full mx-auto flex items-center justify-between gap-8">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <div className="w-8 h-8 rounded-lg bg-teal-700 text-white flex items-center justify-center">
            <UtensilsCrossed className="w-4 h-4" />
          </div>
          <span className="font-display text-lg font-bold tracking-tight">TableCraft</span>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onOpenPublicQrMenu}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <QrCode className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
            Customer QR Menu
          </button>
          <button
            type="button"
            onClick={onToggleDark}
            aria-label="Toggle color theme"
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors cursor-pointer"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="w-full max-w-md mx-auto my-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-7">
        {!activated ? (
          <form onSubmit={handleActivateHost} className="space-y-4">
            <div>
              <div className="inline-flex items-center gap-2 text-xs font-medium text-teal-700 dark:text-teal-400 mb-2">
                <ShieldCheck className="w-4 h-4" />
                <span>One-Time Setup · Confidential License Key</span>
              </div>
              <h1 className="font-display text-2xl font-bold tracking-tight">Activate Local Host</h1>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Paste the confidential 16-letter key once to activate this host PC. All data stays locally here; other devices only verify this key once to connect.
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Confidential 16-Letter Key
                </label>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">{cleanLettersCount}/16</span>
              </div>
              <input
                type="text"
                value={licenseKey}
                onChange={(e) => {
                  setLicenseKey(format16LetterInput(e.target.value));
                  setError('');
                }}
                placeholder="XXXX-XXXX-XXXX-XXXX"
                required
                autoFocus
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm font-mono uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Manager PIN / Password
                </label>
                <input
                  type="password"
                  value={managerPin}
                  onChange={(e) => setManagerPin(e.target.value)}
                  placeholder="Min 4 chars"
                  minLength={4}
                  required
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Cashier PIN / Password
                </label>
                <input
                  type="password"
                  value={cashierPin}
                  onChange={(e) => setCashierPin(e.target.value)}
                  placeholder="Min 4 chars"
                  minLength={4}
                  required
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
            </div>

            <label className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer select-none pt-1">
              <input
                type="checkbox"
                checked={startClean}
                onChange={(e) => setStartClean(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span>Start with empty orders &amp; customer ledger (recommended for live restaurants)</span>
            </label>

            {error && <p className="text-xs text-red-600 dark:text-red-400 font-medium">{error}</p>}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-teal-700 hover:bg-teal-800 text-white py-3 text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
            >
              {loading ? 'Activating Host...' : 'Activate & Save One-Time Setup'}
            </button>
          </form>
        ) : !isDevicePaired ? (
          <form onSubmit={handlePairDevice} className="space-y-4">
            <div>
              <div className="inline-flex items-center gap-2 text-xs font-medium text-teal-700 dark:text-teal-400 mb-2">
                <Laptop className="w-4 h-4" />
                <span>One-Time Device Pairing</span>
              </div>
              <h1 className="font-display text-2xl font-bold tracking-tight">Connect This Laptop / Device</h1>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Paste the confidential 16-letter License Key once to pair this browser with the host PC. Daily sign-in uses only Manager or Cashier password.
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Confidential 16-Letter Key
                </label>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">{cleanLettersCount}/16</span>
              </div>
              <input
                type="text"
                value={licenseKey}
                onChange={(e) => {
                  setLicenseKey(format16LetterInput(e.target.value));
                  setError('');
                }}
                placeholder="XXXX-XXXX-XXXX-XXXX"
                required
                autoFocus
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm font-mono uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            {error && <p className="text-xs text-red-600 dark:text-red-400 font-medium">{error}</p>}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-teal-700 hover:bg-teal-800 text-white py-3 text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
            >
              {loading ? 'Verifying License Key...' : 'Pair This Device & Continue'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleLogin} className="space-y-5">
            <div>
              <div className="inline-flex items-center gap-2 text-xs font-medium text-teal-700 dark:text-teal-400 mb-2">
                <Lock className="w-4 h-4" />
                <span>Paired Device · Role Access</span>
              </div>
              <h1 className="font-display text-2xl font-bold tracking-tight">Manager & Cashier Sign In</h1>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                Sign in with your role password to record customers, loyalty visits, and billing.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Role
              </label>
              <select
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  setPasscode('');
                  setError('');
                }}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                {availableRoles.map((s) => (
                  <option key={s.id} value={s.username}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Role Password / PIN
              </label>
              <input
                type="password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Enter role password or PIN"
                required
                autoFocus
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            {error && <p className="text-xs text-red-600 dark:text-red-400 font-medium">{error}</p>}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-teal-700 hover:bg-teal-800 text-white py-3 text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
            >
              {loading ? 'Verifying...' : 'Unlock Workspace'}
            </button>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
              <span className="inline-flex items-center gap-1">
                <KeyRound className="w-3.5 h-3.5" />
                Key verified on this device
              </span>
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setPasscode('');
                  onUnpairDevice();
                }}
                className="text-teal-700 dark:text-teal-400 hover:underline font-medium cursor-pointer"
              >
                Re-pair device
              </button>
            </div>
          </form>
        )}
      </main>

      <footer className="max-w-5xl w-full mx-auto text-center text-xs text-slate-500 dark:text-slate-400">
        Runs 100% locally on Host PC · SQLite WAL Storage · Multi-Device LAN Ready
      </footer>
    </div>
  );
};
