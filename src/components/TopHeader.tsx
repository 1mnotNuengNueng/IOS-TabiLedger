import React from 'react';
import {
  ArrowLeftRight,
  Download,
  Eye,
  EyeOff,
  Globe,
  Lock,
  Moon,
  Settings,
  Sparkles,
  Sun,
} from 'lucide-react';
import { useApp } from '../store/AppContext';
import { resetToCleanSlate } from '../db/seed';

export const TopHeader: React.FC = () => {
  const {
    t,
    settings,
    trips,
    setActiveContext,
    setLanguage,
    setTheme,
    setActiveTab,
    openExportModal,
    openFxConverter,
    toggleHideBalances,
    lockNow,
    notify,
  } = useApp();

  const isDark =
    settings.theme === 'dark' ||
    (settings.theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  const handleClearDemo = async () => {
    await resetToCleanSlate();
    notify(
      settings.language === 'th'
        ? 'ล้างข้อมูลตัวอย่างเรียบร้อย พร้อมบันทึกใช้งานจริง!'
        : 'Demo data cleared. Ready for live tracking!',
      'success',
    );
  };

  return (
    <div className="no-print sticky top-0 z-20 border-b border-slate-200/80 bg-white/90 backdrop-blur-md dark:border-slate-800 dark:bg-[#131924]/90 pt-safe">
      {settings.isDemoMode && (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-indigo-600 px-4 py-1.5 text-xs text-white dark:bg-indigo-600/90">
          <div className="flex items-center gap-1.5 font-medium">
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            <span>{t.demoBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => void handleClearDemo()}
            className="rounded-md bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-white transition hover:bg-white/25"
          >
            {t.actions.clearDemo}
          </button>
        </div>
      )}

      <div className="flex items-center justify-between gap-2 px-3 py-2 sm:px-4 lg:px-6 lg:py-2.5">
        {/* Left: Mobile Logo & Context Switcher */}
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <div className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-600 to-sky-500 text-sm font-bold text-white min-[410px]:flex lg:hidden">
            ¥
          </div>
          <select
            aria-label="Mobile Context Switcher"
            value={settings.activeContextId}
            onChange={(e) => void setActiveContext(e.target.value)}
            className="w-full min-w-0 truncate rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-800 outline-none sm:max-w-[260px] lg:hidden dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <option value="all">{t.context.all}</option>
            <option value="personal">{t.context.personal}</option>
            {trips.map((tr) => (
              <option key={tr.id} value={tr.id}>
                🇯🇵 {tr.name}
              </option>
            ))}
          </select>

          <div className="hidden items-center gap-2 text-xs text-slate-500 lg:flex dark:text-slate-400">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              {settings.activeContextId === 'all'
                ? t.context.all
                : settings.activeContextId === 'personal'
                  ? t.context.personal
                  : trips.find((tr) => tr.id === settings.activeContextId)?.name ?? t.context.all}
            </span>
            <span>•</span>
            <span className="tabular-nums">
              1 ¥ ≈ ฿{settings.defaultFxRateJpyToThb.toFixed(4)}
            </span>
          </div>
        </div>

        {/* Right Controls */}
        <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            onClick={() => void toggleHideBalances()}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            title={settings.hideBalances ? t.security.privacyShow : t.security.privacyHide}
            aria-label={settings.hideBalances ? t.security.privacyShow : t.security.privacyHide}
          >
            {settings.hideBalances ? (
              <EyeOff className="h-3.5 w-3.5 text-amber-500" />
            ) : (
              <Eye className="h-3.5 w-3.5" />
            )}
          </button>

          {settings.pinHash && (
            <button
              type="button"
              onClick={lockNow}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-indigo-600 transition hover:bg-indigo-50 dark:border-slate-700 dark:bg-slate-800 dark:text-indigo-400"
              title={t.security.lockNowBtn}
              aria-label={t.security.lockNowBtn}
            >
              <Lock className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={openFxConverter}
            className="flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 sm:px-2.5 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            title={t.actions.fxConverter}
          >
            <ArrowLeftRight className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            <span className="hidden sm:inline">¥⇄฿</span>
          </button>

          <button
            type="button"
            onClick={openExportModal}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 sm:px-2.5 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            title={t.actions.export}
          >
            <Download className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
            <span className="hidden sm:inline">{t.actions.export}</span>
          </button>

          <button
            type="button"
            onClick={() => void setLanguage(settings.language === 'th' ? 'en' : 'th')}
            className="flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 sm:px-2.5 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            aria-label="Toggle Language"
          >
            <Globe className="hidden h-3.5 w-3.5 text-slate-500 sm:block" />
            <span>{settings.language.toUpperCase()}</span>
          </button>

          <button
            type="button"
            onClick={() => void setTheme(isDark ? 'light' : 'dark')}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            aria-label="Toggle Dark Mode"
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 lg:hidden dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            aria-label={t.nav.settings}
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
