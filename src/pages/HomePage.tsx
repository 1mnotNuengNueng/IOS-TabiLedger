import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Building2,
  Camera,
  Clock,
  Compass,
  Plane,
  Plus,
  Receipt,
  Sparkles,
  Target,
  Wallet as WalletIcon,
} from 'lucide-react';
import { CategoryIcon } from '../components/CategoryIcon';
import { createId, saveTransactionWithReceipts } from '../db/database';
import { useApp } from '../store/AppContext';
import {
  addDaysIso,
  calculateTripMetrics,
  calculateWalletBalances,
  getEffectivePhase,
  getLocalIsoDate,
} from '../services/analyticsService';
import { captureReceiptPhoto } from '../services/cameraService';
import {
  formatCurrency,
  formatDualCurrency,
  toThb,
  convertCurrency,
} from '../services/fxService';
import { computeRecurringSchedule } from '../services/recurringService';
import type { ReceiptAttachment, Transaction } from '../types/models';

export const HomePage: React.FC = () => {
  const {
    t,
    settings,
    wallets,
    trips,
    tripBudgets,
    categories,
    transactions,
    receipts,
    activeTrip,
    openQuickAdd,
    openFxConverter,
    setActiveTab,
    setReceiptFilterPreset,
    setSelectedTransactionId,
    notify,
  } = useApp();

  const todayStr = getLocalIsoDate(0);
  const maskVal = (formatted: string) => (settings.hideBalances ? '••••••' : formatted);
  const catMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );
  const walletMap = useMemo(
    () => new Map(wallets.map((w) => [w.id, w])),
    [wallets],
  );
  const receiptCountByTx = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of receipts) {
      map.set(r.transactionId, (map.get(r.transactionId) ?? 0) + 1);
    }
    return map;
  }, [receipts]);
  const firstReceiptThumbByTx = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of receipts) {
      if (!map.has(r.transactionId)) map.set(r.transactionId, r.thumbnailUrl || r.dataUrl);
    }
    return map;
  }, [receipts]);

  const walletBalances = useMemo(
    () => calculateWalletBalances(wallets, transactions),
    [wallets, transactions],
  );

  const visibleTransactions = useMemo(() => {
    return transactions
      .filter((tx) => {
        if (settings.activeContextId === 'all') return true;
        if (settings.activeContextId === 'personal') return !tx.tripId;
        return tx.tripId === settings.activeContextId;
      })
      .sort((a, b) => {
        const d = b.transactionDate.localeCompare(a.transactionDate);
        return d !== 0 ? d : b.createdAt.localeCompare(a.createdAt);
      });
  }, [transactions, settings.activeContextId]);

  const showcaseTrip = activeTrip ?? trips[0] ?? null;

  const tripMetrics = useMemo(() => {
    if (!activeTrip) return null;
    return calculateTripMetrics({
      trip: activeTrip,
      transactions,
      budgets: tripBudgets.filter((b) => b.tripId === activeTrip.id),
      categories,
      receipts,
      todayStr,
    });
  }, [activeTrip, transactions, tripBudgets, categories, receipts, todayStr]);

  const budgetPulseItems = useMemo(() => {
    if (!activeTrip) return [];
    const activeBudgets = tripBudgets.filter(
      (b) => b.tripId === activeTrip.id && b.budgetAmountTarget > 0,
    );
    const tripExps = transactions.filter(
      (tx) => tx.tripId === activeTrip.id && tx.type === 'expense',
    );
    return activeBudgets
      .map((b) => {
        const cat = catMap.get(b.categoryId);
        const spentTarget = Math.round(
          tripExps
            .filter((tx) => tx.categoryId === b.categoryId)
            .reduce(
              (acc, tx) =>
                acc +
                convertCurrency(
                  tx.amount,
                  tx.currency,
                  activeTrip.targetCurrency,
                  tx.fxRate,
                ),
              0,
            ),
        );
        const pct = Math.round((spentTarget / b.budgetAmountTarget) * 100);
        return {
          id: b.id,
          cat,
          target: b.budgetAmountTarget,
          spent: spentTarget,
          pct,
        };
      })
      .sort((a, b) => b.pct - a.pct || b.spent - a.spent)
      .slice(0, 4);
  }, [activeTrip, tripBudgets, transactions, catMap]);

  const netWorthSummary = useMemo(() => {
    let totalThb = 0;
    let totalJpy = 0;
    for (const w of wallets.filter((item) => !item.archived)) {
      const bal = walletBalances.get(w.id) ?? 0;
      if (w.currency === 'JPY') {
        totalJpy += bal;
        totalThb += toThb(bal, 'JPY', settings.defaultFxRateJpyToThb);
      } else {
        totalThb += bal;
      }
    }
    const thisMonth = todayStr.slice(0, 7);
    let monthExpenseThb = 0;
    let monthIncomeThb = 0;
    for (const tx of visibleTransactions) {
      if (!tx.transactionDate.startsWith(thisMonth)) continue;
      if (tx.type === 'expense') monthExpenseThb += tx.thbAmount;
      if (tx.type === 'income') monthIncomeThb += tx.thbAmount;
    }
    return { totalThb, totalJpy, monthExpenseThb, monthIncomeThb };
  }, [wallets, walletBalances, settings.defaultFxRateJpyToThb, visibleTransactions, todayStr]);

  const missingReceiptsCount = useMemo(() => {
    return visibleTransactions.filter(
      (tx) =>
        tx.type === 'expense' &&
        tx.reimbursementStatus !== 'personal' &&
        (receiptCountByTx.get(tx.id) ?? 0) === 0,
    ).length;
  }, [visibleTransactions, receiptCountByTx]);

  const recurringSchedule = useMemo(() => {
    const targetTrip = activeTrip ?? showcaseTrip;
    if (!targetTrip) return null;
    return computeRecurringSchedule({
      trip: targetTrip,
      budgets: tripBudgets.filter((b) => b.tripId === targetTrip.id),
      categories,
      transactions,
      todayStr,
    });
  }, [activeTrip, showcaseTrip, tripBudgets, categories, transactions, todayStr]);

  const dueRecurringItems = recurringSchedule?.dueAlertItems ?? [];

  const handleInlineAttachSlip = async (
    e: React.MouseEvent,
    tx: Transaction,
  ) => {
    e.stopPropagation();
    const captured = await captureReceiptPhoto('gallery');
    if (!captured) return;
    const now = new Date().toISOString();
    const attachment: ReceiptAttachment = {
      id: createId('rc'),
      transactionId: tx.id,
      fileName: captured.fileName,
      mimeType: captured.mimeType,
      dataUrl: captured.dataUrl,
      thumbnailUrl: captured.thumbnailUrl,
      sizeBytes: captured.sizeBytes,
      capturedAt: now,
      updatedAt: now,
      syncStatus: 'pending',
    };
    await saveTransactionWithReceipts(tx, [attachment]);
    notify(
      settings.language === 'th'
        ? `แนบสลิปเข้ากับ ${tx.voucherCode || tx.merchant} เรียบร้อย`
        : `Slip attached to ${tx.voucherCode || tx.merchant}`,
      'success',
    );
  };

  return (
    <div className="space-y-4">
      {/* HERO CARD */}
      {activeTrip && tripMetrics ? (
        <section className="overflow-hidden rounded-3xl border border-indigo-300/30 bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 p-5 text-white shadow-lg">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold text-indigo-200">
                <span>
                  {activeTrip.targetCurrency === 'JPY' ? '🇯🇵' : '✈️'} {activeTrip.destination}
                </span>
                <span>•</span>
                <span className="tabular-nums">
                  {t.home.dayProgress} {tripMetrics.elapsedDays} {t.home.ofDays}{' '}
                  {tripMetrics.totalDays} {t.home.days}
                </span>
              </div>
              <h2 className="mt-2 text-xl font-bold tracking-tight sm:text-2xl">
                {activeTrip.name}
              </h2>
              <button
                type="button"
                onClick={() => setActiveTab('trips')}
                className="tabular-nums mt-0.5 inline-flex items-center gap-1.5 text-xs text-slate-300 transition hover:text-white"
              >
                <span>
                  {activeTrip.startDate} → {activeTrip.endDate}
                </span>
                <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-200">
                  {t.trips.editTrip}
                </span>
              </button>
            </div>

            <div className="rounded-2xl bg-white/10 px-4 py-2.5 text-right ring-1 ring-white/10 backdrop-blur-xs">
              <div className="text-[11px] font-medium text-indigo-200">
                {t.home.safeAllowance}
              </div>
              <div className="tabular-nums text-2xl font-bold text-emerald-300">
                {maskVal(
                  formatCurrency(tripMetrics.safeDailyAllowanceTarget, activeTrip.targetCurrency),
                )}
                <span className="text-xs font-medium text-slate-300">{t.common.perDay}</span>
              </div>
              <div className="tabular-nums text-[11px] text-slate-300">
                {t.home.inJapanBurn}:{' '}
                {maskVal(
                  formatCurrency(tripMetrics.inTripDailyAvgTarget, activeTrip.targetCurrency),
                )}
              </div>
            </div>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl bg-white/6 p-3.5 ring-1 ring-white/10">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300">{t.home.totalTripSpend}</span>
                <span className="tabular-nums font-bold text-white">
                  {maskVal(
                    formatCurrency(tripMetrics.totalSpentTarget, activeTrip.targetCurrency),
                  )}{' '}
                  <span className="font-normal text-slate-300">
                    / {maskVal(formatCurrency(tripMetrics.totalBudgetTarget, activeTrip.targetCurrency))}
                  </span>
                </span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/15">
                <div
                  className={`h-full rounded-full transition-all ${
                    tripMetrics.budgetProgressPct > 90
                      ? 'bg-rose-400'
                      : tripMetrics.budgetProgressPct > 75
                        ? 'bg-amber-400'
                        : 'bg-emerald-400'
                  }`}
                  style={{ width: `${Math.min(100, tripMetrics.budgetProgressPct)}%` }}
                />
              </div>
              <div className="tabular-nums mt-1.5 flex justify-between text-[11px] text-slate-300">
                <span>
                  {tripMetrics.budgetProgressPct}% {t.common.used}
                </span>
                <span>≈ {maskVal(formatCurrency(tripMetrics.totalSpentThb, 'THB'))}</span>
              </div>
            </div>

            <div className="rounded-2xl bg-white/6 p-3.5 ring-1 ring-white/10">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300">{t.home.timeVsFunding}</span>
                <span className="tabular-nums font-bold text-indigo-200">
                  {tripMetrics.timeProgressPct}%
                </span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/15">
                <div
                  className="h-full rounded-full bg-sky-400"
                  style={{ width: `${Math.min(100, tripMetrics.timeProgressPct)}%` }}
                />
              </div>
              <div className="tabular-nums mt-1.5 flex justify-between text-[11px] text-slate-300">
                <span>
                  {t.home.fundingLabel}: {formatCurrency(tripMetrics.totalFundingThb, 'THB')}
                </span>
                <span>
                  {t.home.claimableLabel}:{' '}
                  {formatCurrency(
                    tripMetrics.claimableTotalThb + tripMetrics.submittedTotalThb,
                    'THB',
                  )}
                </span>
              </div>
            </div>
          </div>
        </section>
      ) : (
        <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xs sm:p-6 dark:border-slate-800 dark:bg-[#131924]">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {t.home.totalNetWorth}
              </div>
              <div className="tabular-nums mt-1 text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                {maskVal(formatCurrency(netWorthSummary.totalThb, 'THB'))}
              </div>
              <div className="tabular-nums mt-1 text-xs font-medium text-indigo-600 dark:text-indigo-400">
                {t.home.jpyWalletsLabel}: {maskVal(formatCurrency(netWorthSummary.totalJpy, 'JPY'))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-emerald-50 px-4 py-3 dark:bg-emerald-500/10">
                <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                  {t.home.monthlyIncome}
                </div>
                <div className="tabular-nums mt-1 text-base font-bold text-emerald-800 dark:text-emerald-200">
                  {maskVal(`+${formatCurrency(netWorthSummary.monthIncomeThb, 'THB')}`)}
                </div>
              </div>
              <div className="rounded-2xl bg-rose-50 px-4 py-3 dark:bg-rose-500/10">
                <div className="text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                  {t.home.monthlySpend}
                </div>
                <div className="tabular-nums mt-1 text-base font-bold text-rose-800 dark:text-rose-200">
                  {maskVal(`-${formatCurrency(netWorthSummary.monthExpenseThb, 'THB')}`)}
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 4-BUCKET TRIP BREAKDOWN */}
      {activeTrip && tripMetrics && (
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            {
              label: t.home.preTripBucket,
              bucket: tripMetrics.buckets.pre_trip,
              accent: 'text-sky-600 bg-sky-50 dark:bg-sky-500/15 dark:text-sky-300',
              icon: Plane,
            },
            {
              label: t.home.fixedBucket,
              bucket: tripMetrics.buckets.fixed,
              accent: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-500/15 dark:text-indigo-300',
              icon: Building2,
            },
            {
              label: t.home.livingBucket,
              bucket: tripMetrics.buckets.living,
              accent: 'text-amber-600 bg-amber-50 dark:bg-amber-500/15 dark:text-amber-300',
              icon: Sparkles,
            },
            {
              label: t.home.leisureBucket,
              bucket: tripMetrics.buckets.leisure,
              accent: 'text-pink-600 bg-pink-50 dark:bg-pink-500/15 dark:text-pink-300',
              icon: Compass,
            },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.label}
                className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-[#131924]"
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-[11px] font-semibold leading-tight text-slate-500 dark:text-slate-400">
                    {card.label}
                  </span>
                  <span className={`shrink-0 rounded-lg p-1.5 ${card.accent}`}>
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                </div>
                <div className="tabular-nums mt-1.5 text-lg font-bold text-slate-900 dark:text-white">
                  {maskVal(formatCurrency(card.bucket.targetAmount, activeTrip.targetCurrency))}
                </div>
                <div className="tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                  {maskVal(formatCurrency(card.bucket.thbAmount, 'THB'))} • {card.bucket.count}{' '}
                  {t.common.items}
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* QUICK ACTION STRIP + ALERTS */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => openQuickAdd()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t.actions.quickAdd}</span>
        </button>

        <button
          type="button"
          onClick={() =>
            openQuickAdd({
              type: 'expense',
              currency: 'THB',
              tripId: showcaseTrip?.id ?? '',
              categoryId: 'cat_flights',
              transactionDate: showcaseTrip
                ? addDaysIso(showcaseTrip.startDate, -30)
                : addDaysIso(todayStr, -30),
              tags: ['PreTripFlight'],
              reimbursementStatus: 'claimable',
            })
          }
          className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-800 transition hover:bg-sky-100 dark:border-sky-500/30 dark:bg-sky-500/15 dark:text-sky-200"
        >
          <Plane className="h-3.5 w-3.5" />
          <span>{t.actions.addBackdated}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            const firstSide = showcaseTrip?.sideTrips?.[0];
            openQuickAdd({
              type: 'expense',
              currency: showcaseTrip?.targetCurrency ?? 'JPY',
              tripId: showcaseTrip?.id ?? '',
              categoryId: 'cat_sightseeing',
              tags: firstSide ? [firstSide.tag] : ['SideTrip'],
              reimbursementStatus: 'personal',
            });
          }}
          className="inline-flex items-center gap-1.5 rounded-xl border border-pink-200 bg-pink-50 px-3 py-2 text-xs font-semibold text-pink-800 transition hover:bg-pink-100 dark:border-pink-500/30 dark:bg-pink-500/15 dark:text-pink-200"
        >
          <Compass className="h-3.5 w-3.5" />
          <span>{t.actions.addSideTrip}</span>
        </button>

        <button
          type="button"
          onClick={openFxConverter}
          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-200"
        >
          <ArrowLeftRight className="h-3.5 w-3.5" />
          <span>{t.actions.fxConverter}</span>
        </button>
      </div>

      {(missingReceiptsCount > 0 || dueRecurringItems.length > 0) && (
        <div className="grid gap-3 md:grid-cols-2">
          {missingReceiptsCount > 0 && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 p-3.5 dark:border-amber-500/30 dark:bg-amber-500/10">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
                <div>
                  <div className="text-xs font-bold text-amber-900 dark:text-amber-200">
                    {t.home.missingReceiptsTitle} ({missingReceiptsCount})
                  </div>
                  <div className="text-[11px] text-amber-800/80 dark:text-amber-300/80">
                    {t.home.missingReceiptsDesc}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setReceiptFilterPreset('missing_receipt');
                  setActiveTab('receipts');
                }}
                className="shrink-0 rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
              >
                {t.home.attachNow}
              </button>
            </div>
          )}

          {dueRecurringItems.length > 0 && (
            <div className="space-y-2 rounded-2xl border border-indigo-200 bg-indigo-50/80 p-3.5 dark:border-indigo-500/30 dark:bg-indigo-500/10">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-indigo-950 dark:text-indigo-200">
                  <Building2 className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                  <span>
                    {t.home.recurringDueTitle} ({dueRecurringItems.length})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('trips')}
                  className="text-[11px] font-semibold text-indigo-700 hover:underline dark:text-indigo-300"
                >
                  {t.home.viewAll} →
                </button>
              </div>
              <div className="space-y-1.5">
                {dueRecurringItems.slice(0, 3).map((bill) => {
                  const targetTripId = (activeTrip ?? showcaseTrip)?.id;
                  const catTitle =
                    settings.language === 'th' ? bill.categoryNameTh : bill.categoryNameEn;
                  return (
                    <div
                      key={`${bill.budgetId}_${bill.monthKey}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/80 px-2.5 py-2 text-xs dark:bg-slate-900/70"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate font-bold text-slate-900 dark:text-slate-100">
                            {catTitle}
                          </span>
                          <span
                            className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                              bill.status === 'overdue'
                                ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                                : bill.status === 'due_soon'
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                                  : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300'
                            }`}
                          >
                            <Clock className="h-2.5 w-2.5" />
                            {bill.status === 'overdue'
                              ? t.home.overdueBadge
                              : bill.status === 'due_soon'
                                ? t.home.dueSoonBadge
                                : t.home.dueThisMonthBadge}
                          </span>
                        </div>
                        <div className="tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                          {bill.dueDate} • {formatCurrency(bill.expectedAmount, bill.currency)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          openQuickAdd({
                            type: 'expense',
                            amount: bill.expectedAmount,
                            currency: bill.currency,
                            transactionDate: bill.dueDate,
                            receiptDate: bill.dueDate,
                            tripId: targetTripId,
                            categoryId: bill.categoryId,
                            merchant: catTitle,
                            reimbursementStatus: bill.defaultReimbursable
                              ? 'claimable'
                              : 'personal',
                          })
                        }
                        className="shrink-0 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                      >
                        {t.home.payAndAttach}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* BENTO MAIN GRID: LEFT = RECENT TRANSACTIONS (ABOVE THE FOLD!), RIGHT = WALLETS + BUDGET PULSE */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left 7 cols: Recent Transactions */}
        <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs lg:col-span-7 dark:border-slate-800 dark:bg-[#131924]">
          <div className="flex items-center justify-between border-b border-slate-200/80 px-4 py-3 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {t.home.recentTransactions}
            </h3>
            <button
              type="button"
              onClick={() => setActiveTab('receipts')}
              className="flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
            >
              <span>{t.home.viewAll}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {visibleTransactions.slice(0, 7).map((tx) => {
              const cat = tx.categoryId ? catMap.get(tx.categoryId) : undefined;
              const trip = trips.find((tr) => tr.id === tx.tripId);
              const phase = trip ? getEffectivePhase(tx, trip) : 'in_trip';
              const thumb = firstReceiptThumbByTx.get(tx.id);
              const rCount = receiptCountByTx.get(tx.id) ?? 0;
              const isMissingSlip =
                tx.type === 'expense' &&
                tx.reimbursementStatus !== 'personal' &&
                rCount === 0;
              const dual = formatDualCurrency(
                tx.amount,
                tx.currency,
                tx.thbAmount,
                tx.fxRate,
              );

              return (
                <div
                  key={tx.id}
                  onClick={() => {
                    setSelectedTransactionId(tx.id);
                    setActiveTab('receipts');
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedTransactionId(tx.id);
                      setActiveTab('receipts');
                    }
                  }}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/40"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {thumb ? (
                      <img
                        src={thumb}
                        alt={tx.merchant}
                        className="h-10 w-10 shrink-0 rounded-xl border border-slate-200 object-cover dark:border-slate-700"
                      />
                    ) : tx.type === 'transfer' ? (
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500 text-white">
                        <ArrowLeftRight className="h-4 w-4" />
                      </span>
                    ) : (
                      <span
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white"
                        style={{ backgroundColor: cat?.color ?? '#64748B' }}
                      >
                        <CategoryIcon name={cat?.icon} className="h-4 w-4" />
                      </span>
                    )}

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {tx.merchant || (settings.language === 'th' ? cat?.nameTh : cat?.nameEn)}
                        </span>
                        {tx.voucherCode && (
                          <span className="tabular-nums rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {tx.voucherCode}
                          </span>
                        )}
                        {trip && phase === 'pre_trip' && (
                          <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 dark:bg-sky-500/20 dark:text-sky-300">
                            {t.phases.pre_trip}
                          </span>
                        )}
                        {(tx.tags ?? []).map((tg) => (
                          <span
                            key={tg}
                            className="rounded bg-pink-100 px-1.5 py-0.5 text-[10px] font-semibold text-pink-700 dark:bg-pink-500/20 dark:text-pink-300"
                          >
                            #{tg}
                          </span>
                        ))}
                      </div>

                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="tabular-nums">{tx.receiptDate}</span>
                        {tx.type === 'transfer' && (
                          <span className="font-medium text-sky-600 dark:text-sky-400">
                            {walletMap.get(tx.walletId)?.name ?? tx.walletId} →{' '}
                            {walletMap.get(tx.toWalletId ?? '')?.name ?? tx.toWalletId}
                          </span>
                        )}
                        {tx.reimbursementStatus !== 'personal' && (
                          <span
                            className={`inline-flex items-center gap-1 font-semibold ${
                              isMissingSlip
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            <Receipt className="h-3 w-3" />
                            {t.statuses[tx.reimbursementStatus]}
                            {isMissingSlip ? ` (${t.home.noSlipBadge})` : ''}
                          </span>
                        )}
                        {isMissingSlip && (
                          <button
                            type="button"
                            onClick={(e) => void handleInlineAttachSlip(e, tx)}
                            className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 transition hover:bg-amber-200 dark:bg-amber-500/25 dark:text-amber-200"
                          >
                            <Camera className="h-2.5 w-2.5" />
                            <span>{t.common.attachSlip}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="tabular-nums shrink-0 text-right">
                    <div
                      className={`text-sm font-bold ${
                        tx.type === 'income'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : tx.type === 'transfer'
                            ? 'text-sky-600 dark:text-sky-400'
                            : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : ''}
                      {dual.primary}
                    </div>
                    <div className="text-[11px] text-slate-400">{dual.secondary}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Right 5 cols: Wallets & Cards + Budget Pulse */}
        <div className="space-y-4 lg:col-span-5">
          <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-[#131924]">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                <WalletIcon className="h-4 w-4 text-indigo-500" />
                <span>{t.home.walletsTitle}</span>
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    openQuickAdd({
                      type: 'transfer',
                      currency: 'JPY',
                      walletId: wallets.find((w) => w.id === 'w_jpy_cash')?.id ?? wallets[0]?.id,
                      toWalletId:
                        wallets.find((w) => w.id === 'w_ic_card')?.id ?? wallets[1]?.id,
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-sky-50 px-2 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-100 dark:bg-sky-500/15 dark:text-sky-300"
                >
                  <ArrowLeftRight className="h-3 w-3" />
                  <span>{t.home.transferShortcut}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('settings')}
                  className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  {t.actions.edit}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {wallets
                .filter((w) => !w.archived)
                .map((w) => {
                  const bal = walletBalances.get(w.id) ?? 0;
                  return (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() =>
                        openQuickAdd({
                          type: 'expense',
                          walletId: w.id,
                          currency: w.currency,
                          tripId: showcaseTrip?.id ?? '',
                        })
                      }
                      className="rounded-xl border border-slate-200/70 bg-slate-50/70 p-2.5 text-left transition hover:border-indigo-300 hover:bg-indigo-50/40 dark:border-slate-800 dark:bg-slate-900/60 dark:hover:border-indigo-500/40"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          className="flex h-6 w-6 items-center justify-center rounded-lg text-white"
                          style={{ backgroundColor: w.color }}
                        >
                          <CategoryIcon name={w.icon} className="h-3 w-3" />
                        </span>
                        <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-bold text-slate-500 dark:bg-slate-800 dark:text-slate-300">
                          {w.currency}
                        </span>
                      </div>
                      <div className="mt-1.5 truncate text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        {w.name}
                      </div>
                      <div className="tabular-nums text-sm font-bold text-slate-900 dark:text-white">
                        {maskVal(formatCurrency(bal, w.currency))}
                      </div>
                    </button>
                  );
                })}
            </div>
          </section>

          {activeTrip && budgetPulseItems.length > 0 && (
            <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-[#131924]">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                  <Target className="h-4 w-4 text-emerald-500" />
                  <span>{t.home.budgetPulseTitle}</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveTab('trips')}
                  className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  {t.home.viewAllBudgets} →
                </button>
              </div>
              <div className="space-y-3">
                {budgetPulseItems.map((item) => (
                  <div key={item.id}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="truncate font-semibold text-slate-700 dark:text-slate-200">
                        {settings.language === 'th' ? item.cat?.nameTh : item.cat?.nameEn}
                      </span>
                      <span className="tabular-nums shrink-0 text-[11px] font-bold text-slate-900 dark:text-white">
                        {formatCurrency(item.spent, activeTrip.targetCurrency)} /{' '}
                        {formatCurrency(item.target, activeTrip.targetCurrency)}
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className={`h-full rounded-full ${
                          item.pct > 100
                            ? 'bg-rose-500'
                            : item.pct > 80
                              ? 'bg-amber-500'
                              : 'bg-emerald-500'
                        }`}
                        style={{ width: `${Math.min(100, item.pct)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
