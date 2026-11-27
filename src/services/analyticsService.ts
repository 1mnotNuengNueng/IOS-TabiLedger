import type {
  Category,
  CostGroup,
  ExpensePhase,
  ReceiptAttachment,
  Transaction,
  Trip,
  TripBudget,
  Wallet,
} from '../types/models';
import { convertCurrency, roundMoney, toJpy, toThb } from './fxService';
import { computeRecurringSchedule, listTripMonthKeys } from './recurringService';

export function inferExpensePhase(
  transactionDate: string,
  trip?: Pick<Trip, 'startDate' | 'endDate'> | null,
): ExpensePhase {
  if (!trip) return 'in_trip';
  if (transactionDate < trip.startDate) return 'pre_trip';
  if (transactionDate > trip.endDate) return 'post_trip';
  return 'in_trip';
}

export function getEffectivePhase(
  tx: Pick<Transaction, 'transactionDate' | 'expensePhase'>,
  trip?: Pick<Trip, 'startDate' | 'endDate'> | null,
): ExpensePhase {
  return tx.expensePhase ?? inferExpensePhase(tx.transactionDate, trip);
}

export function daysBetweenInclusive(startStr: string, endStr: string): number {
  const start = new Date(`${startStr}T00:00:00Z`).getTime();
  const end = new Date(`${endStr}T00:00:00Z`).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
  return Math.floor((end - start) / 86_400_000) + 1;
}

export interface CostBucketSummary {
  group: 'pre_trip' | 'fixed' | 'living' | 'leisure';
  targetAmount: number;
  thbAmount: number;
  count: number;
}

export interface SideTripTagSummary {
  tag: string;
  targetAmount: number;
  thbAmount: number;
  count: number;
  firstDate: string;
  lastDate: string;
}

export interface TripMetrics {
  totalDays: number;
  elapsedDays: number;
  remainingDays: number;
  timeProgressPct: number;
  totalBudgetTarget: number;
  totalSpentTarget: number;
  totalSpentThb: number;
  preTripSpentTarget: number;
  preTripSpentThb: number;
  inTripSpentTarget: number;
  inTripSpentThb: number;
  postTripSpentTarget: number;
  postTripSpentThb: number;
  remainingBudgetTarget: number;
  budgetProgressPct: number;
  inTripDailyAvgTarget: number;
  safeDailyAllowanceTarget: number;
  buckets: Record<'pre_trip' | 'fixed' | 'living' | 'leisure', CostBucketSummary>;
  sideTrips: SideTripTagSummary[];
  claimableTotalThb: number;
  submittedTotalThb: number;
  reimbursedTotalThb: number;
  claimableTotalTarget: number;
  missingReceiptCount: number;
  totalFundingThb: number;
  totalFundingTarget: number;
  netOutOfPocketThb: number;
}

export function calculateTripMetrics(params: {
  trip: Trip;
  transactions: Transaction[];
  budgets: TripBudget[];
  categories: Category[];
  receipts: ReceiptAttachment[];
  todayStr: string;
}): TripMetrics {
  const { trip, transactions, categories, receipts, todayStr } = params;
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const receiptCountByTx = new Map<string, number>();
  for (const r of receipts) {
    receiptCountByTx.set(r.transactionId, (receiptCountByTx.get(r.transactionId) ?? 0) + 1);
  }

  const totalDays = Math.max(1, daysBetweenInclusive(trip.startDate, trip.endDate));
  let elapsedDays = 0;
  if (todayStr >= trip.startDate) {
    if (todayStr >= trip.endDate) {
      elapsedDays = totalDays;
    } else {
      elapsedDays = daysBetweenInclusive(trip.startDate, todayStr);
    }
  }
  const remainingDays = Math.max(0, totalDays - elapsedDays);
  const timeProgressPct = roundMoney((elapsedDays / totalDays) * 100, 1);

  const tripExpenses = transactions.filter(
    (tx) => tx.tripId === trip.id && tx.type === 'expense',
  );

  let totalSpentTarget = 0;
  let totalSpentThb = 0;
  let preTripSpentTarget = 0;
  let preTripSpentThb = 0;
  let inTripSpentTarget = 0;
  let inTripSpentThb = 0;
  let postTripSpentTarget = 0;
  let postTripSpentThb = 0;

  let claimableTotalThb = 0;
  let submittedTotalThb = 0;
  let reimbursedTotalThb = 0;
  let claimableTotalTarget = 0;
  let missingReceiptCount = 0;

  const buckets: Record<'pre_trip' | 'fixed' | 'living' | 'leisure', CostBucketSummary> = {
    pre_trip: { group: 'pre_trip', targetAmount: 0, thbAmount: 0, count: 0 },
    fixed: { group: 'fixed', targetAmount: 0, thbAmount: 0, count: 0 },
    living: { group: 'living', targetAmount: 0, thbAmount: 0, count: 0 },
    leisure: { group: 'leisure', targetAmount: 0, thbAmount: 0, count: 0 },
  };

  const sideTripMap = new Map<string, SideTripTagSummary>();

  for (const tx of tripExpenses) {
    const targetAmt =
      tx.currency === trip.targetCurrency
        ? tx.amount
        : trip.targetCurrency === 'JPY'
          ? toJpy(tx.amount, tx.currency, tx.fxRate)
          : toThb(tx.amount, tx.currency, tx.fxRate);

    const thbAmt = tx.thbAmount;
    totalSpentTarget += targetAmt;
    totalSpentThb += thbAmt;

    const phase = getEffectivePhase(tx, trip);
    if (phase === 'pre_trip') {
      preTripSpentTarget += targetAmt;
      preTripSpentThb += thbAmt;
    } else if (phase === 'post_trip') {
      postTripSpentTarget += targetAmt;
      postTripSpentThb += thbAmt;
    } else {
      inTripSpentTarget += targetAmt;
      inTripSpentThb += thbAmt;
    }

    const cat = tx.categoryId ? catMap.get(tx.categoryId) : undefined;
    let bucketKey: Exclude<CostGroup, 'income'> = 'living';
    if (cat && cat.costGroup !== 'income') {
      bucketKey = cat.costGroup;
    } else if (phase === 'pre_trip') {
      bucketKey = 'pre_trip';
    }

    // If explicitly marked pre-trip and not fixed dorm, classify under pre_trip bucket
    if (phase === 'pre_trip' && bucketKey !== 'fixed') {
      bucketKey = 'pre_trip';
    }

    buckets[bucketKey].targetAmount += targetAmt;
    buckets[bucketKey].thbAmount += thbAmt;
    buckets[bucketKey].count += 1;

    // Track side-trip tags or untagged leisure travel (exclude pre-trip phase tags)
    const isLeisure = bucketKey === 'leisure';
    const NON_LEISURE_TAGS = new Set(['PreTrip', 'PreTripFlight', 'DormSetup']);
    const leisureTags = (tx.tags ?? []).filter((rawTag) => {
      const clean = rawTag.replace(/^#/, '');
      return isLeisure || (phase !== 'pre_trip' && !NON_LEISURE_TAGS.has(clean));
    });

    if (leisureTags.length > 0) {
      for (const rawTag of leisureTags) {
        const tag = rawTag.startsWith('#') ? rawTag : `#${rawTag}`;
        const existing = sideTripMap.get(tag);
        if (existing) {
          existing.targetAmount += targetAmt;
          existing.thbAmount += thbAmt;
          existing.count += 1;
          if (tx.transactionDate < existing.firstDate) existing.firstDate = tx.transactionDate;
          if (tx.transactionDate > existing.lastDate) existing.lastDate = tx.transactionDate;
        } else {
          sideTripMap.set(tag, {
            tag,
            targetAmount: targetAmt,
            thbAmount: thbAmt,
            count: 1,
            firstDate: tx.transactionDate,
            lastDate: tx.transactionDate,
          });
        }
      }
    } else if (isLeisure) {
      const fallbackTag = '#GeneralSightseeing';
      const existing = sideTripMap.get(fallbackTag);
      if (existing) {
        existing.targetAmount += targetAmt;
        existing.thbAmount += thbAmt;
        existing.count += 1;
        if (tx.transactionDate < existing.firstDate) existing.firstDate = tx.transactionDate;
        if (tx.transactionDate > existing.lastDate) existing.lastDate = tx.transactionDate;
      } else {
        sideTripMap.set(fallbackTag, {
          tag: fallbackTag,
          targetAmount: targetAmt,
          thbAmount: thbAmt,
          count: 1,
          firstDate: tx.transactionDate,
          lastDate: tx.transactionDate,
        });
      }
    }

    if (tx.reimbursementStatus === 'claimable') {
      claimableTotalThb += thbAmt;
      claimableTotalTarget += targetAmt;
    } else if (tx.reimbursementStatus === 'submitted') {
      submittedTotalThb += thbAmt;
      claimableTotalTarget += targetAmt;
    } else if (tx.reimbursementStatus === 'reimbursed') {
      reimbursedTotalThb += thbAmt;
    }

    if (tx.reimbursementStatus !== 'personal') {
      const count = receiptCountByTx.get(tx.id) ?? 0;
      if (count === 0) {
        missingReceiptCount += 1;
      }
    }
  }

  const totalBudgetTarget = trip.totalBudgetTarget || 0;
  const remainingBudgetTarget = Math.max(0, totalBudgetTarget - totalSpentTarget);
  const budgetProgressPct =
    totalBudgetTarget > 0 ? roundMoney((totalSpentTarget / totalBudgetTarget) * 100, 1) : 0;

  const inTripDailyAvgTarget =
    elapsedDays > 0 ? Math.round(inTripSpentTarget / elapsedDays) : 0;
  const safeDailyAllowanceTarget =
    remainingDays > 0 ? Math.round(remainingBudgetTarget / remainingDays) : 0;

  const totalFundingThb = trip.fundingSources.reduce((acc, f) => acc + (f.thbAmount || 0), 0);
  const totalFundingTarget = trip.fundingSources.reduce(
    (acc, f) => acc + convertCurrency(f.amount, f.currency, trip.targetCurrency, f.fxRate),
    0,
  );
  const totalScholarshipRecoveredThb = claimableTotalThb + submittedTotalThb + reimbursedTotalThb;
  const netOutOfPocketThb = roundMoney(
    Math.max(0, totalSpentThb - totalScholarshipRecoveredThb),
    2,
  );

  const sideTrips = Array.from(sideTripMap.values()).sort(
    (a, b) => b.thbAmount - a.thbAmount,
  );

  return {
    totalDays,
    elapsedDays,
    remainingDays,
    timeProgressPct,
    totalBudgetTarget,
    totalSpentTarget: Math.round(totalSpentTarget),
    totalSpentThb: roundMoney(totalSpentThb, 2),
    preTripSpentTarget: Math.round(preTripSpentTarget),
    preTripSpentThb: roundMoney(preTripSpentThb, 2),
    inTripSpentTarget: Math.round(inTripSpentTarget),
    inTripSpentThb: roundMoney(inTripSpentThb, 2),
    postTripSpentTarget: Math.round(postTripSpentTarget),
    postTripSpentThb: roundMoney(postTripSpentThb, 2),
    remainingBudgetTarget: Math.round(remainingBudgetTarget),
    budgetProgressPct,
    inTripDailyAvgTarget,
    safeDailyAllowanceTarget,
    buckets,
    sideTrips,
    claimableTotalThb: roundMoney(claimableTotalThb, 2),
    submittedTotalThb: roundMoney(submittedTotalThb, 2),
    reimbursedTotalThb: roundMoney(reimbursedTotalThb, 2),
    claimableTotalTarget: Math.round(claimableTotalTarget),
    missingReceiptCount,
    totalFundingThb: roundMoney(totalFundingThb, 2),
    totalFundingTarget: Math.round(totalFundingTarget),
    netOutOfPocketThb,
  };
}

export function calculateWalletBalances(
  wallets: Wallet[],
  transactions: Transaction[],
): Map<string, number> {
  const balances = new Map<string, number>();
  const walletMap = new Map(wallets.map((w) => [w.id, w]));

  for (const w of wallets) {
    balances.set(w.id, w.initialBalance || 0);
  }

  for (const tx of transactions) {
    const fromWallet = walletMap.get(tx.walletId);
    if (tx.type === 'income') {
      if (fromWallet) {
        const credit = convertCurrency(tx.amount, tx.currency, fromWallet.currency, tx.fxRate);
        balances.set(fromWallet.id, (balances.get(fromWallet.id) ?? 0) + credit);
      }
    } else if (tx.type === 'expense') {
      if (fromWallet) {
        const debit = convertCurrency(tx.amount, tx.currency, fromWallet.currency, tx.fxRate);
        balances.set(fromWallet.id, (balances.get(fromWallet.id) ?? 0) - debit);
      }
    } else if (tx.type === 'transfer') {
      if (fromWallet) {
        const debit = convertCurrency(tx.amount, tx.currency, fromWallet.currency, tx.fxRate);
        balances.set(fromWallet.id, (balances.get(fromWallet.id) ?? 0) - debit);
      }
      if (tx.toWalletId) {
        const toWallet = walletMap.get(tx.toWalletId);
        if (toWallet) {
          const credit = convertCurrency(tx.amount, tx.currency, toWallet.currency, tx.fxRate);
          balances.set(toWallet.id, (balances.get(toWallet.id) ?? 0) + credit);
        }
      }
    }
  }

  return balances;
}

export function getLocalIsoDate(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysIso(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export interface ForecastPoint {
  label: string;
  actualThb: number | null;
  projectedThb: number;
  budgetPaceThb: number;
}

export interface TripForecast {
  healthStatus: 'on_track' | 'watch' | 'over_budget';
  actualVariableDailyBurnTarget: number;
  remainingFixedBillsTarget: number;
  projectedRemainingVariableTarget: number;
  projectedEndTotalTarget: number;
  projectedEndTotalThb: number;
  projectedSurplusTarget: number;
  projectedSurplusThb: number;
  recommendedVariableDailyCapTarget: number;
  fundingGapOrSurplusThb: number;
  trajectory: ForecastPoint[];
}

function getMonthOverlapDaysWithTrip(
  monthKey: string,
  tripStart: string,
  tripEnd: string,
): number {
  const [yStr, mStr] = monthKey.split('-');
  const y = Number.parseInt(yStr ?? '2026', 10);
  const m = Number.parseInt(mStr ?? '1', 10);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const monthStart = `${monthKey}-01`;
  const monthEnd = `${monthKey}-${String(lastDay).padStart(2, '0')}`;
  const effStart = monthStart > tripStart ? monthStart : tripStart;
  const effEnd = monthEnd < tripEnd ? monthEnd : tripEnd;
  return daysBetweenInclusive(effStart, effEnd);
}

export function calculateTripForecast(params: {
  trip: Trip;
  metrics: TripMetrics;
  budgets: TripBudget[];
  categories: Category[];
  transactions: Transaction[];
  todayStr: string;
}): TripForecast {
  const { trip, metrics, budgets, categories, transactions, todayStr } = params;
  const catMap = new Map(categories.map((c) => [c.id, c]));

  // Variable spend = in-trip / post-trip non-fixed expenses (living + leisure buckets)
  let inTripVariableSpentTarget = 0;
  for (const tx of transactions) {
    if (tx.tripId !== trip.id || tx.type !== 'expense') continue;
    const phase = getEffectivePhase(tx, trip);
    if (phase === 'pre_trip') continue;
    const cat = tx.categoryId ? catMap.get(tx.categoryId) : undefined;
    if (cat?.costGroup === 'fixed' || cat?.costGroup === 'pre_trip') continue;
    const targetAmt =
      tx.currency === trip.targetCurrency
        ? tx.amount
        : convertCurrency(tx.amount, tx.currency, trip.targetCurrency, tx.fxRate);
    inTripVariableSpentTarget += targetAmt;
  }

  let actualVariableDailyBurnTarget = 0;
  if (metrics.elapsedDays > 0) {
    actualVariableDailyBurnTarget = Math.round(inTripVariableSpentTarget / metrics.elapsedDays);
  } else if (metrics.totalDays > 0) {
    const variableBudgetsSum = budgets
      .filter((b) => {
        const cat = catMap.get(b.categoryId);
        return cat && cat.costGroup !== 'fixed' && cat.costGroup !== 'pre_trip';
      })
      .reduce((acc, b) => acc + (b.budgetAmountTarget || 0), 0);
    actualVariableDailyBurnTarget = Math.round(variableBudgetsSum / metrics.totalDays);
  }

  const recurring = computeRecurringSchedule({
    trip,
    budgets,
    categories,
    transactions,
    todayStr,
  });

  const remainingFixedBillsTarget = recurring.remainingFixedTarget;
  const projectedRemainingVariableTarget = Math.round(
    actualVariableDailyBurnTarget * metrics.remainingDays,
  );
  const projectedEndTotalTarget = Math.round(
    metrics.totalSpentTarget + remainingFixedBillsTarget + projectedRemainingVariableTarget,
  );
  const projectedSurplusTarget = Math.round(
    metrics.totalBudgetTarget - projectedEndTotalTarget,
  );

  const fx = trip.defaultFxRate || 0.23;
  const projectedFutureThb = toThb(
    remainingFixedBillsTarget + projectedRemainingVariableTarget,
    trip.targetCurrency,
    fx,
  );
  const projectedEndTotalThb = roundMoney(metrics.totalSpentThb + projectedFutureThb, 2);
  const projectedSurplusThb = roundMoney(
    toThb(projectedSurplusTarget, trip.targetCurrency, fx),
    2,
  );

  const recommendedVariableDailyCapTarget =
    metrics.remainingDays > 0
      ? Math.max(
          0,
          Math.round(
            (metrics.remainingBudgetTarget - remainingFixedBillsTarget) /
              metrics.remainingDays,
          ),
        )
      : 0;

  const fundingGapOrSurplusThb = roundMoney(
    metrics.totalFundingThb - projectedEndTotalThb,
    2,
  );

  const ratio =
    metrics.totalBudgetTarget > 0
      ? projectedEndTotalTarget / metrics.totalBudgetTarget
      : 0;
  const healthStatus: TripForecast['healthStatus'] =
    ratio > 1.05 ? 'over_budget' : ratio > 0.92 ? 'watch' : 'on_track';

  // Build cumulative trajectory (Pre-Trip baseline + each trip month)
  const monthKeys = listTripMonthKeys(trip.startDate, trip.endDate);
  const totalBudgetThb = toThb(metrics.totalBudgetTarget, trip.targetCurrency, fx);
  const todayYm = todayStr.slice(0, 7);

  const actualByMonth = new Map<string, number>();
  for (const tx of transactions) {
    if (tx.tripId !== trip.id || tx.type !== 'expense') continue;
    if (getEffectivePhase(tx, trip) === 'pre_trip') continue;
    const mk = tx.transactionDate.slice(0, 7);
    actualByMonth.set(mk, (actualByMonth.get(mk) ?? 0) + tx.thbAmount);
  }

  const remainingFixedByMonth = new Map<string, number>();
  for (const item of recurring.items) {
    if (item.status === 'paid') continue;
    const cutoffYm = todayStr < trip.startDate ? monthKeys[0] ?? todayYm : todayYm;
    if (item.monthKey < cutoffYm) continue;
    const itemThb = toThb(item.expectedAmount, item.currency, fx);
    remainingFixedByMonth.set(
      item.monthKey,
      (remainingFixedByMonth.get(item.monthKey) ?? 0) + itemThb,
    );
  }

  const totalRemainingMonthDays = monthKeys.reduce((acc, mk) => {
    if (mk < todayYm && todayStr >= trip.startDate) return acc;
    if (mk === todayYm && todayStr >= trip.startDate) {
      const [yStr, mStr] = mk.split('-');
      const lastDay = new Date(
        Date.UTC(Number(yStr), Number(mStr), 0),
      ).getUTCDate();
      const monthEnd = `${mk}-${String(lastDay).padStart(2, '0')}`;
      const effEnd = monthEnd < trip.endDate ? monthEnd : trip.endDate;
      const nextDay = addDaysIso(todayStr, 1);
      return acc + daysBetweenInclusive(nextDay, effEnd);
    }
    return acc + getMonthOverlapDaysWithTrip(mk, trip.startDate, trip.endDate);
  }, 0);

  const trajectory: ForecastPoint[] = [];
  let cumActual = metrics.preTripSpentThb;
  let cumProjected = metrics.preTripSpentThb;

  if (metrics.preTripSpentThb > 0 || todayStr < trip.startDate) {
    trajectory.push({
      label: 'Pre-Trip',
      actualThb: Math.round(cumActual),
      projectedThb: Math.round(cumProjected),
      budgetPaceThb: Math.round(metrics.preTripSpentThb),
    });
  }

  const nonPreBudgetThb = Math.max(0, totalBudgetThb - metrics.preTripSpentThb);
  const remainingVarThb = toThb(projectedRemainingVariableTarget, trip.targetCurrency, fx);

  monthKeys.forEach((mk, idx) => {
    const isPastOrCurrent = mk <= todayYm;
    const monthActual = actualByMonth.get(mk) ?? 0;

    if (isPastOrCurrent) {
      cumActual += monthActual;
      cumProjected += monthActual;
    }

    // Add future projections for remaining days or future months so end point hits projectedEndTotalThb exactly
    if (mk > todayYm || (mk === todayYm && todayStr >= trip.startDate)) {
      const fixedAdd = remainingFixedByMonth.get(mk) ?? 0;
      let futureDays = 0;
      if (mk > todayYm) {
        futureDays = getMonthOverlapDaysWithTrip(mk, trip.startDate, trip.endDate);
      } else {
        const [yStr, mStr] = mk.split('-');
        const lastDay = new Date(
          Date.UTC(Number(yStr), Number(mStr), 0),
        ).getUTCDate();
        const monthEnd = `${mk}-${String(lastDay).padStart(2, '0')}`;
        const effEnd = monthEnd < trip.endDate ? monthEnd : trip.endDate;
        futureDays = daysBetweenInclusive(addDaysIso(todayStr, 1), effEnd);
      }
      const scaledVarThb =
        totalRemainingMonthDays > 0 && metrics.remainingDays > 0
          ? (remainingVarThb * futureDays) / totalRemainingMonthDays
          : 0;
      cumProjected += fixedAdd + scaledVarThb;
    } else if (todayStr < trip.startDate && mk === todayYm) {
      const fixedAdd = remainingFixedByMonth.get(mk) ?? 0;
      const monthDays = getMonthOverlapDaysWithTrip(mk, trip.startDate, trip.endDate);
      const scaledVarThb =
        totalRemainingMonthDays > 0
          ? (remainingVarThb * monthDays) / totalRemainingMonthDays
          : 0;
      cumProjected += fixedAdd + scaledVarThb;
    }

    const pace =
      metrics.preTripSpentThb +
      (nonPreBudgetThb * (idx + 1)) / Math.max(1, monthKeys.length);

    trajectory.push({
      label: mk,
      actualThb: isPastOrCurrent ? Math.round(cumActual) : null,
      projectedThb: Math.round(cumProjected),
      budgetPaceThb: Math.round(pace),
    });
  });

  return {
    healthStatus,
    actualVariableDailyBurnTarget,
    remainingFixedBillsTarget,
    projectedRemainingVariableTarget,
    projectedEndTotalTarget,
    projectedEndTotalThb,
    projectedSurplusTarget,
    projectedSurplusThb,
    recommendedVariableDailyCapTarget,
    fundingGapOrSurplusThb,
    trajectory,
  };
}
