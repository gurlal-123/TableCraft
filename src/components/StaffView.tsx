import React, { useEffect, useState } from 'react';
import { CheckSquare, Clock, Plus, UserCheck } from 'lucide-react';
import { apiFetch, useLiveSync } from '../lib/api';
import type { AttendanceRecord, StaffMember, StaffTask, UserRole } from '../types';

interface StaffViewProps {
  branchId: number;
  currency: string;
  currentRole: UserRole;
}

export const StaffView: React.FC<StaffViewProps> = ({ branchId, currency, currentRole }) => {
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [tasks, setTasks] = useState<StaffTask[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [newStaff, setNewStaff] = useState({ name: '', username: '', role: 'cashier', pin: '', phone: '', salary_monthly: 22000, shift: 'Morning' });
  const [taskForm, setTaskForm] = useState({ user_id: '', title: '', priority: 'normal' });
  const [errorMsg, setErrorMsg] = useState('');

  const canManage = currentRole === 'owner' || currentRole === 'manager';

  const loadAll = async () => {
    const res = await apiFetch<{ staff: StaffMember[]; attendance: AttendanceRecord[]; tasks: StaffTask[] }>(
      `/api/staff?branchId=${branchId}`
    );
    setStaff(res.staff);
    setAttendance(res.attendance);
    setTasks(res.tasks);
    if (!taskForm.user_id && res.staff.length > 0) {
      setTaskForm((prev) => ({ ...prev, user_id: String(res.staff[0].id) }));
    }
  };

  useEffect(() => {
    loadAll();
  }, [branchId]);

  useLiveSync(loadAll);

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      await apiFetch('/api/staff', { method: 'POST', body: { ...newStaff, branch_id: branchId } });
      setNewStaff({ name: '', username: '', role: 'cashier', pin: '', phone: '', salary_monthly: 22000, shift: 'Morning' });
      setShowAdd(false);
      loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to add staff');
    }
  };

  const clockIn = async (userId: number, shift: string) => {
    await apiFetch('/api/staff/attendance', { method: 'POST', body: { user_id: userId, shift, status: 'present' } });
    loadAll();
  };

  const clockOut = async (attId: number) => {
    await apiFetch(`/api/staff/attendance/${attId}/clockout`, { method: 'PATCH' });
    loadAll();
  };

  const createTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskForm.title.trim() || !taskForm.user_id) return;
    await apiFetch('/api/staff/tasks', { method: 'POST', body: taskForm });
    setTaskForm({ ...taskForm, title: '' });
    loadAll();
  };

  const toggleTask = async (task: StaffTask) => {
    const next = task.status === 'pending' ? 'in-progress' : task.status === 'in-progress' ? 'done' : 'pending';
    await apiFetch(`/api/staff/tasks/${task.id}`, { method: 'PATCH', body: { status: next } });
    loadAll();
  };

  const totalPayroll = staff.reduce((sum, s) => sum + (s.salary_monthly || 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Staff, Shifts & Payroll</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Monthly payroll {currency}{totalPayroll.toLocaleString()} · Role-based permissions, attendance, and shift tasks.
          </p>
        </div>
        {canManage && (
          <button
            onClick={() => setShowAdd(!showAdd)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Employee
          </button>
        )}
      </div>

      {errorMsg && <div className="text-xs text-red-600 font-medium">{errorMsg}</div>}

      {showAdd && canManage && (
        <form onSubmit={handleAddStaff} className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <input placeholder="Full Name *" value={newStaff.name} onChange={(e) => setNewStaff({ ...newStaff, name: e.target.value })} required className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2" />
          <input placeholder="Username *" value={newStaff.username} onChange={(e) => setNewStaff({ ...newStaff, username: e.target.value })} required className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono" />
          <input type="password" placeholder="4+ digit PIN *" value={newStaff.pin} onChange={(e) => setNewStaff({ ...newStaff, pin: e.target.value })} required className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono" />
          <select value={newStaff.role} onChange={(e) => setNewStaff({ ...newStaff, role: e.target.value })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2">
            <option value="cashier">Cashier</option>
            <option value="waiter">Waiter</option>
            <option value="chef">Chef</option>
            <option value="manager">Manager</option>
          </select>
          <input type="number" placeholder="Monthly Salary" value={newStaff.salary_monthly} onChange={(e) => setNewStaff({ ...newStaff, salary_monthly: Number(e.target.value) })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono" />
          <button type="submit" className="rounded-lg bg-teal-700 text-white font-semibold py-2 cursor-pointer">Save Staff Account</button>
        </form>
      )}

      {/* Employee Roster */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
            <tr>
              <th className="py-3 px-4 font-medium">Employee</th>
              <th className="py-3 px-4 font-medium">Role</th>
              <th className="py-3 px-4 font-medium">Shift</th>
              <th className="py-3 px-4 font-medium text-right">Monthly Salary</th>
              <th className="py-3 px-4 font-medium text-right">Attendance</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {staff.map((s) => (
              <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <td className="py-3 px-4">
                  <div className="font-semibold">{s.name}</div>
                  <div className="font-mono text-slate-500">@{s.username} · {s.phone || '—'}</div>
                </td>
                <td className="py-3 px-4 capitalize font-medium">{s.role}</td>
                <td className="py-3 px-4">{s.shift}</td>
                <td className="py-3 px-4 text-right font-mono tabular-nums">{currency}{s.salary_monthly.toLocaleString()}</td>
                <td className="py-3 px-4 text-right">
                  <button
                    onClick={() => clockIn(s.id, s.shift)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium cursor-pointer"
                  >
                    <UserCheck className="w-3.5 h-3.5 text-teal-600" />
                    Clock In
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Attendance Log & Task Board */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <h2 className="font-display text-base font-semibold flex items-center gap-2">
            <Clock className="w-4 h-4 text-teal-600" />
            Attendance & Performance Log
          </h2>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
            {attendance.map((a) => (
              <div key={a.id} className="py-2.5 flex items-center justify-between text-xs">
                <div>
                  <div className="font-semibold">{a.name} ({a.role})</div>
                  <div className="text-slate-500 font-mono">
                    {a.date} · In {a.clock_in} {a.clock_out ? `· Out ${a.clock_out}` : ''} · {a.orders_handled} orders
                  </div>
                </div>
                {!a.clock_out && (
                  <button
                    onClick={() => clockOut(a.id)}
                    className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium cursor-pointer"
                  >
                    Clock Out
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <h2 className="font-display text-base font-semibold flex items-center gap-2">
            <CheckSquare className="w-4 h-4 text-teal-600" />
            Shift Task Assignments
          </h2>
          <form onSubmit={createTask} className="flex flex-wrap gap-2 text-xs">
            <select
              value={taskForm.user_id}
              onChange={(e) => setTaskForm({ ...taskForm, user_id: e.target.value })}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2"
            >
              {staff.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
            <input
              placeholder="Assign task..."
              value={taskForm.title}
              onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })}
              className="flex-1 min-w-[140px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
            />
            <button type="submit" className="px-3.5 py-2 rounded-lg bg-teal-700 text-white font-semibold cursor-pointer">
              Assign
            </button>
          </form>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-60 overflow-y-auto">
            {tasks.map((tk) => (
              <button
                key={tk.id}
                type="button"
                onClick={() => toggleTask(tk)}
                className="w-full py-2.5 flex items-center justify-between text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800/40 px-1 rounded cursor-pointer"
              >
                <div>
                  <div className={tk.status === 'done' ? 'line-through text-slate-400 font-medium' : 'font-medium'}>
                    {tk.title}
                  </div>
                  <div className="text-slate-500">{tk.assignee_name} · {tk.priority} priority</div>
                </div>
                <span className="font-mono uppercase text-[11px] font-semibold text-teal-700 dark:text-teal-400">
                  {tk.status}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
