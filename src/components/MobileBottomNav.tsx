import React from 'react';
import { BarChart3, Briefcase, Home, Plus, ReceiptText } from 'lucide-react';
import { useApp } from '../store/AppContext';
import type { NavTab } from '../types/models';

export const MobileBottomNav: React.FC = () => {
  const { t, activeTab, setActiveTab, openQuickAdd } = useApp();

  const leftItems: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'home', label: t.nav.home, icon: Home },
    { id: 'trips', label: t.nav.trips, icon: Briefcase },
  ];

  const rightItems: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'receipts', label: t.nav.receipts, icon: ReceiptText },
    { id: 'analytics', label: t.nav.analytics, icon: BarChart3 },
  ];

  const renderItem = (item: {
    id: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }) => {
    const Icon = item.icon;
    const active = activeTab === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => setActiveTab(item.id)}
        className={`flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold transition ${
          active
            ? 'text-indigo-600 dark:text-indigo-400'
            : 'text-slate-500 dark:text-slate-400'
        }`}
      >
        <Icon className="h-5 w-5" />
        <span className="truncate max-w-[72px]">{item.label}</span>
      </button>
    );
  };

  return (
    <nav
      className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/90 bg-white/95 backdrop-blur-md lg:hidden dark:border-slate-800 dark:bg-[#131924]/95"
      style={{
        paddingBottom: 'max(0.625rem, calc(0.5rem + var(--tl-safe-bottom)))',
        paddingLeft: 'calc(0.5rem + var(--tl-safe-left))',
        paddingRight: 'calc(0.5rem + var(--tl-safe-right))',
      }}
    >
      <div className="mx-auto flex max-w-lg items-center justify-around px-2">
        {leftItems.map(renderItem)}

        <div className="flex flex-1 items-center justify-center">
          <button
            type="button"
            onClick={() => openQuickAdd()}
            aria-label={t.actions.quickAdd}
            className="-mt-5 flex h-13 w-13 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-lg shadow-indigo-600/30 ring-4 ring-white transition active:scale-95 dark:bg-indigo-500 dark:ring-[#131924]"
          >
            <Plus className="h-6 w-6" />
          </button>
        </div>

        {rightItems.map(renderItem)}
      </div>
    </nav>
  );
};
