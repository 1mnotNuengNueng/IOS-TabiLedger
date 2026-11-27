import React, { useEffect, useState } from 'react';
import { ArrowLeftRight, Plus, RefreshCw } from 'lucide-react';
import { AppDialog } from './AppDialog';
import { updateSettingsPatch } from '../db/database';
import { useApp } from '../store/AppContext';
import { fetchLiveJpyThbRate, formatCurrency, roundMoney } from '../services/fxService';

const YEN_PRESETS = [100, 500, 1000, 3000, 5000, 10000];

export const FxQuickConverter: React.FC = () => {
  const {
    t,
    settings,
    activeTrip,
    fxConverterOpen,
    closeFxConverter,
    openQuickAdd,
    notify,
  } = useApp();

  const [jpyStr, setJpyStr] = useState('1000');
  const [rateStr, setRateStr] = useState(String(settings.defaultFxRateJpyToThb));
  const [taxMode, setTaxMode] = useState<'none' | 'plus10' | 'taxfree'>('none');
  const [fetching, setFetching] = useState(false);

  useEffect(() => {
    if (fxConverterOpen) {
      setRateStr(String(settings.defaultFxRateJpyToThb));
    }
  }, [fxConverterOpen, settings.defaultFxRateJpyToThb]);

  const rate = Number.parseFloat(rateStr) || settings.defaultFxRateJpyToThb || 0.23;
  const rawJpy = Number.parseFloat(jpyStr) || 0;
  const effectiveJpy =
    taxMode === 'plus10'
      ? Math.round(rawJpy * 1.1)
      : taxMode === 'taxfree'
        ? Math.round(rawJpy / 1.1)
        : Math.round(rawJpy);
  const computedThb = roundMoney(effectiveJpy * rate, 2);

  const handleThbInput = (nextThbStr: string) => {
    const cleaned = nextThbStr.replace(/[^0-9.]/g, '');
    const thbVal = Number.parseFloat(cleaned) || 0;
    const baseJpy = rate > 0 ? Math.round(thbVal / rate) : 0;
    setTaxMode('none');
    setJpyStr(baseJpy > 0 ? String(baseJpy) : '');
  };

  const handleRefresh = async () => {
    setFetching(true);
    try {
      const res = await fetchLiveJpyThbRate();
      setRateStr(String(res.rate));
      await updateSettingsPatch({
        defaultFxRateJpyToThb: res.rate,
        lastFxUpdatedAt: res.updatedAt,
      });
      notify(`1 ¥ = ฿${res.rate} (${res.source})`, 'success');
    } catch {
      notify(
        settings.language === 'th'
          ? 'ไม่สามารถดึงเรทออนไลน์ได้ ใช้เรทที่บันทึกไว้'
          : 'Offline — using saved rate',
        'warning',
      );
    } finally {
      setFetching(false);
    }
  };

  const handleLogThisExpense = () => {
    const amountToLog = effectiveJpy > 0 ? effectiveJpy : 1000;
    closeFxConverter();
    openQuickAdd({
      type: 'expense',
      amount: amountToLog,
      currency: 'JPY',
      tripId: activeTrip?.id ?? '',
    });
  };

  return (
    <AppDialog
      open={fxConverterOpen}
      onClose={closeFxConverter}
      title={t.fxModal.title}
      subtitle={t.fxModal.subtitle}
      maxWidthClass="max-w-md"
    >
      <div className="space-y-4 p-5">
        {/* Preset Chips */}
        <div className="flex flex-wrap gap-1.5">
          {YEN_PRESETS.map((amt) => (
            <button
              key={amt}
              type="button"
              onClick={() => setJpyStr(String(amt))}
              className={`tabular-nums rounded-full px-3 py-1 text-xs font-bold transition ${
                Number(jpyStr) === amt
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              ¥{amt.toLocaleString('en-US')}
            </button>
          ))}
        </div>

        {/* JPY & THB Cards */}
        <div className="space-y-2.5">
          <div className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-3.5 dark:border-indigo-500/30 dark:bg-indigo-500/10">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300">
                🇯🇵 JPY (¥)
              </span>
              <input
                type="text"
                inputMode="numeric"
                aria-label="JPY Amount"
                value={jpyStr}
                onChange={(e) => setJpyStr(e.target.value.replace(/[^0-9]/g, ''))}
                placeholder="0"
                className="tabular-nums w-44 bg-transparent text-right text-2xl font-bold text-slate-900 outline-none dark:text-white"
              />
            </div>
            {taxMode !== 'none' && (
              <div className="tabular-nums mt-1 text-right text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                {taxMode === 'plus10' ? '+10% → ' : 'Tax-Free → '}
                {formatCurrency(effectiveJpy, 'JPY')}
              </div>
            )}
          </div>

          <div className="flex justify-center">
            <span className="flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 shadow-2xs dark:border-slate-700 dark:bg-slate-800">
              <ArrowLeftRight className="h-3.5 w-3.5" />
            </span>
          </div>

          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3.5 dark:border-emerald-500/30 dark:bg-emerald-500/10">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
                🇹🇭 THB (฿)
              </span>
              <input
                type="text"
                inputMode="decimal"
                aria-label="THB Amount"
                value={computedThb > 0 ? String(computedThb) : ''}
                onChange={(e) => handleThbInput(e.target.value)}
                placeholder="0"
                className="tabular-nums w-44 bg-transparent text-right text-2xl font-bold text-slate-900 outline-none dark:text-white"
              />
            </div>
          </div>
        </div>

        {/* Japan Consumption Tax Toggle */}
        <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1 dark:bg-slate-800/80">
          {(
            [
              { id: 'none', label: t.fxModal.taxNone },
              { id: 'plus10', label: t.fxModal.taxPlus10 },
              { id: 'taxfree', label: t.fxModal.taxFree },
            ] as const
          ).map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => setTaxMode(mode.id)}
              className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold transition ${
                taxMode === mode.id
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>

        {/* FX Rate + Refresh */}
        <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 px-3 py-2 text-xs dark:border-slate-800">
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500 dark:text-slate-400">1 ¥ = ฿</span>
            <input
              type="number"
              step="0.0001"
              value={rateStr}
              onChange={(e) => setRateStr(e.target.value)}
              className="tabular-nums w-20 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-bold dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
          <button
            type="button"
            disabled={fetching}
            onClick={() => void handleRefresh()}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
          >
            <RefreshCw className={`h-3 w-3 ${fetching ? 'animate-spin' : ''}`} />
            <span>{t.actions.refreshRate}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={handleLogThisExpense}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
        >
          <Plus className="h-4 w-4" />
          <span>
            {t.fxModal.logExpense} ({formatCurrency(effectiveJpy, 'JPY')})
          </span>
        </button>
      </div>
    </AppDialog>
  );
};
