import React from 'react';
import {
  BarChart3,
  Briefcase,
  Cloud,
  CloudOff,
  Download,
  Home,
  Plus,
  ReceiptText,
  Settings,
} from 'lucide-react';
import { useApp } from '../store/AppContext';
import type { NavTab } from '../types/models';

export const DesktopSidebar: React.FC = () => {
  const {
    t,
    trips,
    settings,
    activeTab,
    setActiveTab,
    setActiveContext,
    openQuickAdd,
    openExportModal,
    transactions,
  } = useApp();

  const pendingSyncCount = transactions.filter((tx) => tx.syncStatus === 'pending').length;
  const isSupabaseConfigured = Boolean(settings.supabaseUrl && settings.supabaseAnonKey);

  const navItems: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'home', label: t.nav.home, icon: Home },
    { id: 'trips', label: t.nav.trips, icon: Briefcase },
    { id: 'receipts', label: t.nav.receipts, icon: ReceiptText },
    { id: 'analytics', label: t.nav.analytics, icon: BarChart3 },
    { id: 'settings', label: t.nav.settings, icon: Settings },
  ];

  return (
    <aside className="no-print hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:max-h-screen lg:self-start lg:w-64 lg:shrink-0 lg:flex-col lg:overflow-y-auto lg:border-r lg:border-slate-200/80 lg:bg-white dark:lg:border-slate-800 dark:lg:bg-[#131924]">
      <div className="flex items-center gap-3 px-5 py-5">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-sky-500 text-white shadow-sm">
          <span className="text-lg font-bold tracking-tight">¥</span>
        </div>
        <div className="min-w-0">
          <div className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {t.appName}
          </div>
          <div className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {t.appSubtitle}
          </div>
        </div>
      </div>

      {/* Workspace / Context Switcher */}
      <div className="px-4 pb-3">
        <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          {t.context.label}
        </label>
        <select
          aria-label="Workspace Context"
          value={settings.activeContextId}
          onChange={(e) => void setActiveContext(e.target.value)}
          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 outline-none transition focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        >
          <option value="all">{t.context.all}</option>
          <option value="personal">{t.context.personal}</option>
          {trips.map((tr) => (
            <option key={tr.id} value={tr.id}>
              🇯🇵 {tr.name}
            </option>
          ))}
        </select>
      </div>

      {/* Primary Quick-Add CTA */}
      <div className="px-4 pb-4">
        <button
          type="button"
          onClick={() => openQuickAdd()}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 active:scale-[0.99] dark:bg-indigo-500 dark:hover:bg-indigo-600"
        >
          <Plus className="h-4 w-4" />
          <span>{t.actions.quickAdd}</span>
          <kbd className="ml-auto rounded bg-white/20 px-1.5 py-0.5 text-[10px] font-medium">
            N
          </kbd>
        </button>
      </div>

      {/* Main Nav */}
      <nav className="flex-1 space-y-1 px-3">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                active
                  ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Export + Sync Footer */}
      <div className="space-y-2.5 border-t border-slate-200/80 p-4 dark:border-slate-800">
        <button
          type="button"
          onClick={openExportModal}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-300 dark:hover:bg-indigo-500/20"
        >
          <Download className="h-3.5 w-3.5" />
          <span>{t.actions.export}</span>
        </button>

        <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-500 dark:bg-slate-900 dark:text-slate-400">
          <span className="flex items-center gap-1.5 font-medium">
            {isSupabaseConfigured ? (
              <Cloud className="h-3.5 w-3.5 text-emerald-500" />
            ) : (
              <CloudOff className="h-3.5 w-3.5 text-slate-400" />
            )}
            {isSupabaseConfigured ? t.common.cloudConnected : t.common.offlineLocal}
          </span>
          <span className="tabular-nums font-semibold">
            {pendingSyncCount > 0
              ? `${pendingSyncCount} ${t.common.pendingSync}`
              : t.common.saved}
          </span>
        </div>
      </div>
    </aside>
  );
};
