import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  ArrowRightCircle,
  Check,
  CheckCircle2,
  Coins,
  Edit3,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { AppDialog } from './AppDialog';
import { CategoryIcon } from './CategoryIcon';
import { createId, db } from '../db/database';
import { useApp } from '../store/AppContext';
import { formatCurrency, roundMoney } from '../services/fxService';
import {
  calculateTripScenarioSimulation,
  getItemScenarioAmount,
} from '../services/scenarioService';
import type {
  CurrencyCode,
  ExpensePhase,
  PlannedExpenseItem,
  PlanPriority,
  ScenarioMode,
  Trip,
} from '../types/models';

interface TripScenarioPlannerProps {
  trip: Trip;
}

type PlanFilter = 'all' | 'draft' | 'essential' | 'optional' | 'converted';

const BUFFER_OPTIONS = [0, 5, 10, 15];

export const TripScenarioPlanner: React.FC<TripScenarioPlannerProps> = ({ trip }) => {
  const { t, settings, categories, transactions, plannedItems, openQuickAdd, notify } =
    useApp();

  const planFormId = useId();
  const defaultFx = trip.defaultFxRate > 0 ? trip.defaultFxRate : 0.23;

  const [activeMode, setActiveMode] = useState<ScenarioMode>('base');
  const [includeActualSpent, setIncludeActualSpent] = useState(true);
  const [includeOptionalInBest, setIncludeOptionalInBest] = useState(false);
  const [contingencyPct, setContingencyPct] = useState(10);
  const [bestFxStr, setBestFxStr] = useState(String(roundMoney(defaultFx * 0.92, 4)));
  const [baseFxStr, setBaseFxStr] = useState(String(roundMoney(defaultFx, 4)));
  const [worstFxStr, setWorstFxStr] = useState(String(roundMoney(defaultFx * 1.12, 4)));
  const [filterMode, setFilterMode] = useState<PlanFilter>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Modal state for creating / editing a draft item
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<PlannedExpenseItem | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formCatId, setFormCatId] = useState('cat_food');
  const [formPhase, setFormPhase] = useState<ExpensePhase>('in_trip');
  const [formCur, setFormCur] = useState<CurrencyCode>(trip.targetCurrency);
  const [formQtyStr, setFormQtyStr] = useState('1');
  const [formUnitLabel, setFormUnitLabel] = useState('');
  const [formBaseStr, setFormBaseStr] = useState('');
  const [formBestStr, setFormBestStr] = useState('');
  const [formWorstStr, setFormWorstStr] = useState('');
  const [formPriority, setFormPriority] = useState<PlanPriority>('essential');
  const [formTagsStr, setFormTagsStr] = useState('');
  const [formNote, setFormNote] = useState('');

  useEffect(() => {
    setBestFxStr(String(roundMoney(defaultFx * 0.92, 4)));
    setBaseFxStr(String(roundMoney(defaultFx, 4)));
    setWorstFxStr(String(roundMoney(defaultFx * 1.12, 4)));
    setConfirmDeleteId(null);
  }, [trip.id, defaultFx]);

  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const expenseCats = useMemo(
    () => categories.filter((c) => c.type === 'expense'),
    [categories],
  );

  const fxOverrides = useMemo(
    () => ({
      best: Number.parseFloat(bestFxStr) || defaultFx,
      base: Number.parseFloat(baseFxStr) || defaultFx,
      worst: Number.parseFloat(worstFxStr) || defaultFx,
    }),
    [bestFxStr, baseFxStr, worstFxStr, defaultFx],
  );

  const simulation = useMemo(
    () =>
      calculateTripScenarioSimulation({
        trip,
        transactions,
        plannedItems,
        includeActualSpent,
        includeOptionalInBest,
        fxOverrides,
        contingencyPct,
      }),
    [
      trip,
      transactions,
      plannedItems,
      includeActualSpent,
      includeOptionalInBest,
      fxOverrides,
      contingencyPct,
    ],
  );

  const tripItems = useMemo(
    () =>
      plannedItems
        .filter((p) => p.tripId === trip.id)
        .sort((a, b) => {
          if (a.status !== b.status) return a.status === 'draft' ? -1 : 1;
          if (a.priority !== b.priority) return a.priority === 'essential' ? -1 : 1;
          return b.updatedAt.localeCompare(a.updatedAt);
        }),
    [plannedItems, trip.id],
  );

  const filteredItems = useMemo(() => {
    return tripItems.filter((item) => {
      if (filterMode === 'draft') return item.status === 'draft';
      if (filterMode === 'essential') return item.status === 'draft' && item.priority === 'essential';
      if (filterMode === 'optional') return item.status === 'draft' && item.priority === 'optional';
      if (filterMode === 'converted') return item.status === 'converted';
      return true;
    });
  }, [tripItems, filterMode]);

  const resetFxPresets = () => {
    setBestFxStr(String(roundMoney(defaultFx * 0.92, 4)));
    setBaseFxStr(String(roundMoney(defaultFx, 4)));
    setWorstFxStr(String(roundMoney(defaultFx * 1.12, 4)));
  };

  const openCreateModal = () => {
    setEditingItem(null);
    setFormTitle('');
    setFormCatId(expenseCats[0]?.id ?? 'cat_food');
    setFormPhase('in_trip');
    setFormCur(trip.targetCurrency);
    setFormQtyStr('1');
    setFormUnitLabel(settings.language === 'th' ? 'รายการ' : 'item');
    setFormBaseStr('');
    setFormBestStr('');
    setFormWorstStr('');
    setFormPriority('essential');
    setFormTagsStr('');
    setFormNote('');
    setModalOpen(true);
  };

  const openEditModal = (item: PlannedExpenseItem) => {
    setEditingItem(item);
    setFormTitle(item.title);
    setFormCatId(item.categoryId ?? expenseCats[0]?.id ?? 'cat_food');
    setFormPhase(item.expensePhase);
    setFormCur(item.currency);
    setFormQtyStr(String(item.quantity));
    setFormUnitLabel(item.unitLabel ?? '');
    setFormBaseStr(String(item.baseUnitAmount));
    setFormBestStr(String(item.bestUnitAmount));
    setFormWorstStr(String(item.worstUnitAmount));
    setFormPriority(item.priority);
    setFormTagsStr((item.tags ?? []).map((tg) => `#${tg}`).join(' '));
    setFormNote(item.note ?? '');
    setModalOpen(true);
  };

  const applyRangeHelper = (mode: 'spread' | 'equal') => {
    const baseVal = Number.parseFloat(formBaseStr) || 0;
    if (baseVal <= 0) return;
    if (mode === 'equal') {
      setFormBestStr(String(baseVal));
      setFormWorstStr(String(baseVal));
      return;
    }
    const decimals = formCur === 'JPY' ? 0 : 2;
    setFormBestStr(String(roundMoney(baseVal * 0.85, decimals)));
    setFormWorstStr(String(roundMoney(baseVal * 1.25, decimals)));
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (formTitle.trim().length < 2) {
      notify(t.planner.fieldTitle, 'warning');
      return;
    }
    const baseUnit = Math.max(0, Number.parseFloat(formBaseStr) || 0);
    const bestRaw = formBestStr.trim() === '' ? baseUnit : Number.parseFloat(formBestStr) || 0;
    const worstRaw = formWorstStr.trim() === '' ? baseUnit : Number.parseFloat(formWorstStr) || 0;
    const qty = Math.max(1, Number.parseFloat(formQtyStr) || 1);
    const parsedTags = formTagsStr
      .split(/[\s,]+/)
      .map((s) => s.replace(/^#/, '').trim())
      .filter(Boolean);
    const now = new Date().toISOString();

    const payload: PlannedExpenseItem = {
      id: editingItem?.id ?? createId('plan'),
      tripId: trip.id,
      title: formTitle.trim(),
      categoryId: formCatId || undefined,
      expensePhase: formPhase,
      currency: formCur,
      quantity: qty,
      unitLabel: formUnitLabel.trim() || undefined,
      bestUnitAmount: Math.max(0, bestRaw),
      baseUnitAmount: baseUnit,
      worstUnitAmount: Math.max(0, worstRaw),
      priority: formPriority,
      included: editingItem?.included ?? true,
      status: editingItem?.status ?? 'draft',
      convertedTransactionId: editingItem?.convertedTransactionId,
      tags: parsedTags,
      note: formNote.trim() || undefined,
      createdAt: editingItem?.createdAt ?? now,
      updatedAt: now,
      syncStatus: 'pending',
    };

    await db.plannedItems.put(payload);
    setModalOpen(false);
    notify(t.planner.savedToast, 'success');
  };

  const toggleItemIncluded = async (item: PlannedExpenseItem) => {
    if (item.status === 'converted') return;
    await db.plannedItems.put({
      ...item,
      included: !item.included,
      updatedAt: new Date().toISOString(),
      syncStatus: 'pending',
    });
  };

  const handleDeleteItem = async (id: string) => {
    if (confirmDeleteId !== id) {
      setConfirmDeleteId(id);
      return;
    }
    await db.plannedItems.delete(id);
    setConfirmDeleteId(null);
    notify(t.planner.deletedToast, 'info');
  };

  const handleConvertToExpense = (item: PlannedExpenseItem) => {
    const scenarioAmt = getItemScenarioAmount(item, activeMode);
    const cat = item.categoryId ? catMap.get(item.categoryId) : undefined;
    openQuickAdd({
      type: 'expense',
      amount: scenarioAmt > 0 ? scenarioAmt : item.baseUnitAmount,
      currency: item.currency,
      tripId: trip.id,
      categoryId: item.categoryId,
      merchant: item.title,
      note: item.note ?? '',
      tags: item.tags ?? [],
      reimbursementStatus: cat?.defaultReimbursable ? 'claimable' : 'personal',
      sourcePlannedItemId: item.id,
    });
  };

  const maxChartScale = Math.max(
    trip.totalBudgetTarget,
    simulation.scenarios.worst.projectedTotalTarget,
    simulation.scenarios.base.projectedTotalTarget,
    1,
  );

  const scenarioCards: Array<{
    mode: ScenarioMode;
    label: string;
    shortTag: string;
    accentCls: string;
    ringCls: string;
    barCls: string;
  }> = [
    {
      mode: 'best',
      label: t.planner.bestLabel,
      shortTag: t.planner.bestTag,
      accentCls: 'text-emerald-700 dark:text-emerald-300',
      ringCls:
        activeMode === 'best'
          ? 'border-emerald-500 bg-emerald-50/70 ring-2 ring-emerald-500/25 dark:border-emerald-400 dark:bg-emerald-500/15'
          : 'border-slate-200/80 bg-white hover:border-emerald-300 dark:border-slate-800 dark:bg-[#131924]',
      barCls: 'bg-emerald-500',
    },
    {
      mode: 'base',
      label: t.planner.baseLabel,
      shortTag: t.planner.baseTag,
      accentCls: 'text-indigo-700 dark:text-indigo-300',
      ringCls:
        activeMode === 'base'
          ? 'border-indigo-500 bg-indigo-50/70 ring-2 ring-indigo-500/25 dark:border-indigo-400 dark:bg-indigo-500/15'
          : 'border-slate-200/80 bg-white hover:border-indigo-300 dark:border-slate-800 dark:bg-[#131924]',
      barCls: 'bg-indigo-600',
    },
    {
      mode: 'worst',
      label: t.planner.worstLabel,
      shortTag: t.planner.worstTag,
      accentCls: 'text-rose-700 dark:text-rose-300',
      ringCls:
        activeMode === 'worst'
          ? 'border-rose-500 bg-rose-50/70 ring-2 ring-rose-500/25 dark:border-rose-400 dark:bg-rose-500/15'
          : 'border-slate-200/80 bg-white hover:border-rose-300 dark:border-slate-800 dark:bg-[#131924]',
      barCls: 'bg-rose-500',
    },
  ];

  const formQtyNum = Math.max(1, Number.parseFloat(formQtyStr) || 1);
  const formBaseNum = Math.max(0, Number.parseFloat(formBaseStr) || 0);
  const formBestNum =
    formBestStr.trim() === '' ? formBaseNum : Math.max(0, Number.parseFloat(formBestStr) || 0);
  const formWorstNum =
    formWorstStr.trim() === '' ? formBaseNum : Math.max(0, Number.parseFloat(formWorstStr) || 0);

  return (
    <div role="tabpanel" aria-labelledby="trip-tab-planner" className="space-y-4">
      {/* Draft Simulation Info Strip + CTA */}
      <div className="flex flex-col gap-3 rounded-2xl border border-amber-200/90 bg-gradient-to-r from-amber-50/90 via-white to-indigo-50/80 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-amber-500/30 dark:from-amber-500/10 dark:via-[#131924] dark:to-indigo-500/10">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {t.planner.bannerTitle}
            </h3>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {t.planner.bannerDesc}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700"
        >
          <Plus className="h-4 w-4" />
          <span>{t.planner.addItemBtn}</span>
        </button>
      </div>

      {/* 3 Selectable Scenario Summary Cards (Best / Base / Worst) */}
      <div className="grid gap-3 md:grid-cols-3">
        {scenarioCards.map((card) => {
          const outcome = simulation.scenarios[card.mode];
          const underBudget = outcome.vsBudgetDiffTarget >= 0;
          const secondaryCur: CurrencyCode =
            trip.targetCurrency === 'JPY' ? 'THB' : 'JPY';
          const secondaryProjected =
            trip.targetCurrency === 'JPY'
              ? outcome.projectedTotalThb
              : Math.round(outcome.projectedTotalTarget / Math.max(0.05, outcome.fxRate));

          return (
            <button
              key={card.mode}
              type="button"
              onClick={() => setActiveMode(card.mode)}
              aria-pressed={activeMode === card.mode}
              className={`flex flex-col justify-between rounded-2xl border p-4 text-left transition ${card.ringCls}`}
            >
              <div className="w-full space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-xs font-bold ${card.accentCls}`}>{card.label}</span>
                  <span className="tabular-nums rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    1¥ = ฿{outcome.fxRate.toFixed(4)}
                  </span>
                </div>

                <div>
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {t.planner.projectedTotal}
                  </div>
                  <div className="tabular-nums mt-0.5 text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                    {formatCurrency(outcome.projectedTotalTarget, trip.targetCurrency)}
                  </div>
                  <div className="tabular-nums text-xs font-semibold text-slate-500 dark:text-slate-400">
                    ≈ {formatCurrency(secondaryProjected, secondaryCur)}
                  </div>
                </div>

                <div className="tabular-nums flex flex-wrap gap-1.5 pt-1 text-[11px] font-semibold">
                  {includeActualSpent && (
                    <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      {t.planner.paidLabel}:{' '}
                      {formatCurrency(simulation.actualSpentTarget, trip.targetCurrency)}
                    </span>
                  )}
                  <span className="rounded-lg bg-amber-50 px-2 py-0.5 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                    {t.planner.draftLabel}:{' '}
                    {formatCurrency(outcome.draftTarget, trip.targetCurrency)}
                  </span>
                  {outcome.contingencyTarget > 0 && (
                    <span className="rounded-lg bg-rose-50 px-2 py-0.5 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
                      +{contingencyPct}%:{' '}
                      {formatCurrency(outcome.contingencyTarget, trip.targetCurrency)}
                    </span>
                  )}
                </div>
              </div>

              <div className="mt-3 w-full space-y-1 border-t border-slate-200/70 pt-2.5 dark:border-slate-800">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span className="text-slate-500 dark:text-slate-400">
                    {underBudget ? t.planner.vsBudgetUnder : t.planner.vsBudgetOver}
                  </span>
                  <span
                    className={`tabular-nums ${
                      underBudget
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {underBudget ? '+' : '-'}
                    {formatCurrency(
                      Math.abs(outcome.vsBudgetDiffTarget),
                      trip.targetCurrency,
                    )}
                  </span>
                </div>

                {simulation.fundingTotalThb > 0 && (
                  <div className="flex items-center justify-between text-[11px] font-semibold">
                    <span className="text-slate-400">
                      {outcome.vsFundingDiffThb >= 0
                        ? t.planner.vsFundingSurplus
                        : t.planner.vsFundingShort}
                    </span>
                    <span
                      className={`tabular-nums ${
                        outcome.vsFundingDiffThb >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {formatCurrency(Math.abs(outcome.vsFundingDiffThb), 'THB')}
                    </span>
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* What-If Controls & Visual Budget Comparison */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Controls Panel */}
        <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-[#131924]">
          <div className="flex items-center justify-between gap-2">
            <h4 className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
              <SlidersHorizontal className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <span>{t.planner.controlsTitle}</span>
            </h4>
            <button
              type="button"
              onClick={resetFxPresets}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
            >
              <RotateCcw className="h-3 w-3" />
              <span>{t.planner.resetFxBtn}</span>
            </button>
          </div>

          <div className="space-y-2">
            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 dark:bg-slate-900/60 dark:text-slate-200">
              <input
                type="checkbox"
                checked={includeActualSpent}
                onChange={(e) => setIncludeActualSpent(e.target.checked)}
                className="h-4 w-4 rounded"
              />
              <span>{t.planner.includeActualLabel}</span>
            </label>

            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 dark:bg-slate-900/60 dark:text-slate-200">
              <input
                type="checkbox"
                checked={includeOptionalInBest}
                onChange={(e) => setIncludeOptionalInBest(e.target.checked)}
                className="h-4 w-4 rounded"
              />
              <span>{t.planner.includeOptionalInBestLabel}</span>
            </label>
          </div>

          {/* FX Stress Test */}
          <div>
            <div className="mb-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {t.planner.fxStressLabel}
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label
                  htmlFor="fx-best-input"
                  className="mb-0.5 block text-[10px] font-bold text-emerald-600 dark:text-emerald-400"
                >
                  {t.planner.bestTag}
                </label>
                <input
                  id="fx-best-input"
                  type="number"
                  step="0.0001"
                  min="0.05"
                  max="2"
                  value={bestFxStr}
                  onChange={(e) => setBestFxStr(e.target.value)}
                  className="tabular-nums w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <div>
                <label
                  htmlFor="fx-base-input"
                  className="mb-0.5 block text-[10px] font-bold text-indigo-600 dark:text-indigo-400"
                >
                  {t.planner.baseTag}
                </label>
                <input
                  id="fx-base-input"
                  type="number"
                  step="0.0001"
                  min="0.05"
                  max="2"
                  value={baseFxStr}
                  onChange={(e) => setBaseFxStr(e.target.value)}
                  className="tabular-nums w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <div>
                <label
                  htmlFor="fx-worst-input"
                  className="mb-0.5 block text-[10px] font-bold text-rose-600 dark:text-rose-400"
                >
                  {t.planner.worstTag}
                </label>
                <input
                  id="fx-worst-input"
                  type="number"
                  step="0.0001"
                  min="0.05"
                  max="2"
                  value={worstFxStr}
                  onChange={(e) => setWorstFxStr(e.target.value)}
                  className="tabular-nums w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
            </div>
          </div>

          {/* Worst-Case Contingency Buffer */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              {t.planner.worstBufferLabel}
            </span>
            <div className="flex gap-1">
              {BUFFER_OPTIONS.map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => setContingencyPct(pct)}
                  className={`tabular-nums rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                    contingencyPct === pct
                      ? 'bg-rose-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  +{pct}%
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Comparison Chart Card */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-[#131924]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-slate-900 dark:text-white">
              {t.planner.comparisonTitle}
            </h4>
            <span className="tabular-nums rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              {t.planner.budgetLineLabel}:{' '}
              {formatCurrency(trip.totalBudgetTarget, trip.targetCurrency)}
            </span>
          </div>

          <div className="my-3 space-y-3">
            {scenarioCards.map((card) => {
              const outcome = simulation.scenarios[card.mode];
              const pct = Math.min(
                100,
                Math.round((outcome.projectedTotalTarget / maxChartScale) * 100),
              );
              const budgetPct = Math.min(
                100,
                Math.round((trip.totalBudgetTarget / maxChartScale) * 100),
              );
              return (
                <div key={card.mode} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className={`font-bold ${card.accentCls}`}>{card.shortTag}</span>
                    <span className="tabular-nums font-bold text-slate-900 dark:text-white">
                      {formatCurrency(outcome.projectedTotalTarget, trip.targetCurrency)} (
                      {formatCurrency(outcome.projectedTotalThb, 'THB')})
                    </span>
                  </div>
                  <div className="relative h-3 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${card.barCls}`}
                      style={{ width: `${pct}%` }}
                    />
                    {trip.totalBudgetTarget > 0 && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-0 w-0.5 bg-slate-900/70 dark:bg-white/80"
                        style={{ left: `${budgetPct}%` }}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-2.5 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <span>
              {t.planner.filterDraft}: {simulation.includedDraftItemsCount}/
              {simulation.totalDraftItemsCount}
            </span>
            <span>
              {t.planner.filterConverted}: {simulation.convertedItemsCount}
            </span>
          </div>
        </div>
      </div>

      {/* Filter Strip */}
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            { id: 'all', label: t.planner.filterAll },
            { id: 'draft', label: t.planner.filterDraft },
            { id: 'essential', label: t.planner.filterEssential },
            { id: 'optional', label: t.planner.filterOptional },
            { id: 'converted', label: t.planner.filterConverted },
          ] as Array<{ id: PlanFilter; label: string }>
        ).map((pill) => (
          <button
            key={pill.id}
            type="button"
            onClick={() => setFilterMode(pill.id)}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
              filterMode === pill.id
                ? 'bg-indigo-600 text-white'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#131924] dark:text-slate-300'
            }`}
          >
            {pill.label}
          </button>
        ))}
      </div>

      {/* Draft Plan Items List */}
      {filteredItems.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-[#131924]">
          <Coins className="h-8 w-8 text-amber-500" />
          <h4 className="text-sm font-bold text-slate-900 dark:text-white">
            {t.planner.emptyTitle}
          </h4>
          <p className="max-w-md text-xs text-slate-500 dark:text-slate-400">
            {t.planner.emptyDesc}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredItems.map((item) => {
            const cat = item.categoryId ? catMap.get(item.categoryId) : undefined;
            const bestTotal = getItemScenarioAmount(item, 'best');
            const baseTotal = getItemScenarioAmount(item, 'base');
            const worstTotal = getItemScenarioAmount(item, 'worst');
            const isConverted = item.status === 'converted';
            const skippedInBest =
              activeMode === 'best' && !includeOptionalInBest && item.priority === 'optional';

            return (
              <div
                key={item.id}
                className={`rounded-2xl border p-4 transition ${
                  isConverted
                    ? 'border-emerald-200/80 bg-emerald-50/40 dark:border-emerald-500/30 dark:bg-emerald-500/5'
                    : item.included
                      ? 'border-slate-200/80 bg-white dark:border-slate-800 dark:bg-[#131924]'
                      : 'border-slate-200/60 bg-slate-50/80 opacity-65 dark:border-slate-800/60 dark:bg-slate-900/40'
                }`}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex min-w-0 items-start gap-3">
                    <label
                      className="mt-0.5 flex shrink-0 cursor-pointer items-center"
                      title={item.title}
                    >
                      <input
                        type="checkbox"
                        checked={isConverted ? true : item.included}
                        disabled={isConverted}
                        onChange={() => void toggleItemIncluded(item)}
                        aria-label={`Include ${item.title} in simulation`}
                        className="h-4.5 w-4.5 rounded"
                      />
                    </label>

                    <div
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white"
                      style={{ backgroundColor: cat?.color ?? '#64748B' }}
                    >
                      <CategoryIcon name={cat?.icon ?? 'Coins'} className="h-4 w-4" />
                    </div>

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-bold text-slate-900 dark:text-white">
                          {item.title}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            isConverted
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                          }`}
                        >
                          {isConverted ? (
                            <>
                              <CheckCircle2 className="h-3 w-3" />
                              {t.planner.badgeConverted}
                            </>
                          ) : (
                            t.planner.badgeDraft
                          )}
                        </span>

                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            item.priority === 'essential'
                              ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300'
                              : 'bg-pink-50 text-pink-700 dark:bg-pink-500/20 dark:text-pink-300'
                          }`}
                        >
                          {item.priority === 'essential'
                            ? t.planner.badgeEssential
                            : t.planner.badgeOptional}
                        </span>

                        <span className="tabular-nums rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          ×{item.quantity} {item.unitLabel || t.planner.qtyShort}
                        </span>

                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {t.phases[item.expensePhase]}
                        </span>
                      </div>

                      {item.note && (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {item.note}
                        </p>
                      )}

                      {/* 3-Scenario Item Values */}
                      <div className="tabular-nums flex flex-wrap gap-2 pt-1 text-xs">
                        <span
                          className={`rounded-lg px-2 py-0.5 font-semibold ${
                            activeMode === 'best'
                              ? 'bg-emerald-100 text-emerald-900 ring-1 ring-emerald-400 dark:bg-emerald-500/25 dark:text-emerald-200'
                              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                          } ${skippedInBest ? 'line-through opacity-55' : ''}`}
                        >
                          Best: {formatCurrency(bestTotal, item.currency)}
                        </span>
                        <span
                          className={`rounded-lg px-2 py-0.5 font-semibold ${
                            activeMode === 'base'
                              ? 'bg-indigo-100 text-indigo-900 ring-1 ring-indigo-400 dark:bg-indigo-500/25 dark:text-indigo-200'
                              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          Base: {formatCurrency(baseTotal, item.currency)}
                        </span>
                        <span
                          className={`rounded-lg px-2 py-0.5 font-semibold ${
                            activeMode === 'worst'
                              ? 'bg-rose-100 text-rose-900 ring-1 ring-rose-400 dark:bg-rose-500/25 dark:text-rose-200'
                              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          Worst: {formatCurrency(worstTotal, item.currency)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Row Actions */}
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {!isConverted && (
                      <button
                        type="button"
                        onClick={() => handleConvertToExpense(item)}
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700"
                      >
                        <ArrowRightCircle className="h-3.5 w-3.5" />
                        <span>{t.planner.convertBtn}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => openEditModal(item)}
                      aria-label={t.actions.edit}
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">{t.actions.edit}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleDeleteItem(item.id)}
                      onBlur={() => {
                        if (confirmDeleteId === item.id) setConfirmDeleteId(null);
                      }}
                      aria-label={t.actions.delete}
                      className={`inline-flex min-h-[38px] items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold transition ${
                        confirmDeleteId === item.id
                          ? 'bg-rose-600 text-white'
                          : 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300'
                      }`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {confirmDeleteId === item.id && (
                        <span>{t.planner.confirmDeleteItem}</span>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Draft Item Modal */}
      <AppDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingItem ? t.planner.editItemTitle : t.planner.newItemTitle}
        variant="sheet"
        dismissOnBackdrop={false}
        footer={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="min-h-[46px] flex-1 rounded-xl border border-slate-200 bg-white py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {t.actions.cancel}
            </button>
            <button
              type="submit"
              form={planFormId}
              className="flex min-h-[46px] flex-[2] items-center justify-center gap-1.5 rounded-xl bg-indigo-600 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700"
            >
              <Check className="h-4 w-4" />
              <span>{t.actions.save}</span>
            </button>
          </div>
        }
      >
        <form
          id={planFormId}
          noValidate
          onSubmit={(e) => void handleSaveItem(e)}
          className="space-y-3 p-4 sm:p-5"
        >
          <div>
            <label htmlFor="plan-title" className="mb-1 block text-xs font-semibold">
              {t.planner.fieldTitle}
            </label>
            <input
              id="plan-title"
              name="title"
              type="text"
              required
              minLength={2}
              autoFocus
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
              placeholder={t.planner.fieldTitlePlaceholder}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
            <div className="tl-field-error">{t.planner.fieldTitle}</div>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-3">
            <div>
              <label htmlFor="plan-category" className="mb-1 block text-xs font-semibold">
                {t.planner.fieldCategory}
              </label>
              <select
                id="plan-category"
                name="categoryId"
                value={formCatId}
                onChange={(e) => setFormCatId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900"
              >
                {expenseCats.map((c) => (
                  <option key={c.id} value={c.id}>
                    {settings.language === 'th' ? c.nameTh : c.nameEn}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="plan-phase" className="mb-1 block text-xs font-semibold">
                {t.planner.fieldPhase}
              </label>
              <select
                id="plan-phase"
                name="expensePhase"
                value={formPhase}
                onChange={(e) => setFormPhase(e.target.value as ExpensePhase)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900"
              >
                <option value="pre_trip">{t.phases.pre_trip}</option>
                <option value="in_trip">{t.phases.in_trip}</option>
                <option value="post_trip">{t.phases.post_trip}</option>
              </select>
            </div>

            <div>
              <label htmlFor="plan-currency" className="mb-1 block text-xs font-semibold">
                {t.planner.fieldCurrency}
              </label>
              <select
                id="plan-currency"
                name="currency"
                value={formCur}
                onChange={(e) => setFormCur(e.target.value as CurrencyCode)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900"
              >
                <option value="JPY">JPY (¥)</option>
                <option value="THB">THB (฿)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="plan-qty" className="mb-1 block text-xs font-semibold">
                {t.planner.fieldQty}
              </label>
              <input
                id="plan-qty"
                name="quantity"
                type="number"
                inputMode="decimal"
                min="1"
                step="any"
                required
                value={formQtyStr}
                onChange={(e) => setFormQtyStr(e.target.value)}
                className="tabular-nums w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <div>
              <label htmlFor="plan-unit" className="mb-1 block text-xs font-semibold">
                {t.planner.fieldUnit}
              </label>
              <input
                id="plan-unit"
                name="unitLabel"
                type="text"
                value={formUnitLabel}
                onChange={(e) => setFormUnitLabel(e.target.value)}
                placeholder={t.planner.fieldUnitPlaceholder}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
          </div>

          {/* 3-Case Unit Prices Box */}
          <div className="space-y-2.5 rounded-2xl border border-indigo-200/80 bg-indigo-50/50 p-3.5 dark:border-indigo-500/30 dark:bg-indigo-500/10">
            <div>
              <label
                htmlFor="plan-base"
                className="mb-1 block text-xs font-bold text-indigo-800 dark:text-indigo-200"
              >
                {t.planner.fieldBaseUnit} ({formCur})
              </label>
              <input
                id="plan-base"
                name="baseUnitAmount"
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                required
                value={formBaseStr}
                onChange={(e) => setFormBaseStr(e.target.value)}
                placeholder="0"
                className="tabular-nums w-full rounded-xl border border-indigo-200 bg-white px-3 py-2 text-sm font-bold dark:border-indigo-500/40 dark:bg-slate-900"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => applyRangeHelper('spread')}
                className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-50 dark:bg-slate-800 dark:text-indigo-200 dark:ring-indigo-500/30"
              >
                {t.planner.autoCalcBtn}
              </button>
              <button
                type="button"
                onClick={() => applyRangeHelper('equal')}
                className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700"
              >
                {t.planner.equalCasesBtn}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="plan-best"
                  className="mb-1 block text-xs font-bold text-emerald-700 dark:text-emerald-300"
                >
                  {t.planner.fieldBestUnit}
                </label>
                <input
                  id="plan-best"
                  name="bestUnitAmount"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={formBestStr}
                  onChange={(e) => setFormBestStr(e.target.value)}
                  placeholder={formBaseStr || '0'}
                  className="tabular-nums w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs font-bold dark:border-emerald-500/30 dark:bg-slate-900"
                />
              </div>
              <div>
                <label
                  htmlFor="plan-worst"
                  className="mb-1 block text-xs font-bold text-rose-700 dark:text-rose-300"
                >
                  {t.planner.fieldWorstUnit}
                </label>
                <input
                  id="plan-worst"
                  name="worstUnitAmount"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={formWorstStr}
                  onChange={(e) => setFormWorstStr(e.target.value)}
                  placeholder={formBaseStr || '0'}
                  className="tabular-nums w-full rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs font-bold dark:border-rose-500/30 dark:bg-slate-900"
                />
              </div>
            </div>

            <div className="tabular-nums flex flex-wrap items-center justify-between gap-2 border-t border-indigo-200/70 pt-2 text-[11px] font-bold dark:border-indigo-500/20">
              <span className="text-slate-600 dark:text-slate-300">
                {t.planner.subtotalPreview}:
              </span>
              <div className="flex flex-wrap gap-2">
                <span className="text-emerald-700 dark:text-emerald-300">
                  Best: {formatCurrency(roundMoney(formQtyNum * formBestNum, 2), formCur)}
                </span>
                <span className="text-indigo-700 dark:text-indigo-300">
                  Base: {formatCurrency(roundMoney(formQtyNum * formBaseNum, 2), formCur)}
                </span>
                <span className="text-rose-700 dark:text-rose-300">
                  Worst: {formatCurrency(roundMoney(formQtyNum * formWorstNum, 2), formCur)}
                </span>
              </div>
            </div>
          </div>

          {/* Priority Radio Group */}
          <fieldset className="space-y-1.5">
            <legend className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t.planner.fieldPriority}
            </legend>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'essential', label: t.planner.badgeEssential },
                  { id: 'optional', label: t.planner.badgeOptional },
                ] as const
              ).map((opt) => (
                <label
                  key={opt.id}
                  className={`flex min-h-[42px] cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    formPriority === opt.id
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-800 dark:border-indigo-400 dark:bg-indigo-500/20 dark:text-indigo-200'
                      : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  <input
                    type="radio"
                    name="priority"
                    value={opt.id}
                    checked={formPriority === opt.id}
                    onChange={() => setFormPriority(opt.id)}
                    className="h-3.5 w-3.5"
                  />
                  <span>{opt.label}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <div>
              <label htmlFor="plan-tags" className="mb-1 block text-xs font-semibold">
                {t.planner.fieldTags}
              </label>
              <input
                id="plan-tags"
                name="tags"
                type="text"
                value={formTagsStr}
                onChange={(e) => setFormTagsStr(e.target.value)}
                placeholder="#MtFuji #Optional"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <div>
              <label htmlFor="plan-note" className="mb-1 block text-xs font-semibold">
                {t.planner.fieldNote}
              </label>
              <input
                id="plan-note"
                name="note"
                type="text"
                value={formNote}
                onChange={(e) => setFormNote(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
          </div>
        </form>
      </AppDialog>
    </div>
  );
};
