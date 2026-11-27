import { convertCurrency, DEFAULT_JPY_TO_THB, roundMoney, toThb } from './fxService';
import { getEffectivePhase } from './analyticsService';
import type {
  ExpensePhase,
  PlannedExpenseItem,
  ScenarioMode,
  Transaction,
  Trip,
} from '../types/models';

export interface ScenarioFxOverrides {
  best?: number;
  base?: number;
  worst?: number;
}

export interface CalculateScenarioParams {
  trip: Trip;
  transactions: Transaction[];
  plannedItems: PlannedExpenseItem[];
  includeActualSpent?: boolean;
  includeOptionalInBest?: boolean;
  fxOverrides?: ScenarioFxOverrides;
  contingencyPct?: number;
}

export interface ScenarioOutcome {
  mode: ScenarioMode;
  fxRate: number;
  draftTarget: number;
  draftThb: number;
  contingencyTarget: number;
  contingencyThb: number;
  projectedTotalTarget: number;
  projectedTotalThb: number;
  vsBudgetDiffTarget: number;
  vsBudgetDiffThb: number;
  vsFundingDiffThb: number;
  activeDraftCount: number;
  phaseBreakdown: Record<ExpensePhase, number>;
  categoryBreakdown: Record<string, number>;
}

export interface TripScenarioSimulation {
  includeActualSpent: boolean;
  includeOptionalInBest: boolean;
  contingencyPct: number;
  actualSpentTarget: number;
  actualSpentThb: number;
  fundingTotalTarget: number;
  fundingTotalThb: number;
  totalDraftItemsCount: number;
  includedDraftItemsCount: number;
  convertedItemsCount: number;
  scenarios: Record<ScenarioMode, ScenarioOutcome>;
}

export function getItemScenarioAmount(
  item: Pick<
    PlannedExpenseItem,
    'quantity' | 'bestUnitAmount' | 'baseUnitAmount' | 'worstUnitAmount'
  >,
  mode: ScenarioMode,
): number {
  const qty = Number.isFinite(item.quantity) && item.quantity > 0 ? item.quantity : 1;
  const rawUnit =
    mode === 'best'
      ? item.bestUnitAmount
      : mode === 'worst'
        ? item.worstUnitAmount
        : item.baseUnitAmount;
  const safeUnit = Number.isFinite(rawUnit) && rawUnit > 0 ? rawUnit : 0;
  return roundMoney(qty * safeUnit, 2);
}

/**
 * Simulates Best / Base / Worst total trip cost by combining real transactions (optional)
 * with active draft PlannedExpenseItems and per-scenario FX / contingency parameters.
 */
export function calculateTripScenarioSimulation(
  params: CalculateScenarioParams,
): TripScenarioSimulation {
  const {
    trip,
    transactions,
    plannedItems,
    includeActualSpent = true,
    includeOptionalInBest = false,
    fxOverrides,
    contingencyPct = 10,
  } = params;

  const targetCur = trip.targetCurrency;
  const targetDecimals = targetCur === 'JPY' ? 0 : 2;
  const defaultFx =
    trip.defaultFxRate > 0 ? trip.defaultFxRate : DEFAULT_JPY_TO_THB;

  const actualByPhase: Record<ExpensePhase, number> = {
    pre_trip: 0,
    in_trip: 0,
    post_trip: 0,
  };
  const actualByCategory: Record<string, number> = {};

  let actualSpentTarget = 0;
  let actualSpentThb = 0;

  for (const tx of transactions) {
    if (tx.tripId !== trip.id || tx.type !== 'expense') continue;
    const txFx = tx.fxRate > 0 ? tx.fxRate : defaultFx;
    const targetAmt = convertCurrency(tx.amount, tx.currency, targetCur, txFx);
    actualSpentTarget += targetAmt;
    actualSpentThb += tx.thbAmount;

    const phase = getEffectivePhase(tx, trip);
    actualByPhase[phase] += targetAmt;

    const catKey = tx.categoryId || 'uncategorized';
    actualByCategory[catKey] = (actualByCategory[catKey] ?? 0) + targetAmt;
  }

  actualSpentTarget = roundMoney(actualSpentTarget, targetDecimals);
  actualSpentThb = roundMoney(actualSpentThb, 2);

  let fundingTotalTarget = 0;
  let fundingTotalThb = 0;
  for (const f of trip.fundingSources ?? []) {
    const fFx = f.fxRate > 0 ? f.fxRate : defaultFx;
    fundingTotalTarget += convertCurrency(f.amount, f.currency, targetCur, fFx);
    fundingTotalThb += f.thbAmount;
  }
  fundingTotalTarget = roundMoney(fundingTotalTarget, targetDecimals);
  fundingTotalThb = roundMoney(fundingTotalThb, 2);

  const tripPlans = plannedItems.filter((p) => p.tripId === trip.id);
  const draftPlans = tripPlans.filter((p) => p.status === 'draft');
  const activeDraftPlans = draftPlans.filter((p) => p.included);
  const convertedItemsCount = tripPlans.filter((p) => p.status === 'converted').length;

  const safeContingencyPct = Number.isFinite(contingencyPct)
    ? Math.max(0, contingencyPct)
    : 0;

  const computeMode = (mode: ScenarioMode): ScenarioOutcome => {
    const rawFx = fxOverrides?.[mode];
    const modeFx = rawFx && Number.isFinite(rawFx) && rawFx > 0 ? rawFx : defaultFx;

    let draftTarget = 0;
    let draftThb = 0;
    let activeDraftCount = 0;

    const phaseBreakdown: Record<ExpensePhase, number> = {
      pre_trip: includeActualSpent ? actualByPhase.pre_trip : 0,
      in_trip: includeActualSpent ? actualByPhase.in_trip : 0,
      post_trip: includeActualSpent ? actualByPhase.post_trip : 0,
    };
    const categoryBreakdown: Record<string, number> = includeActualSpent
      ? { ...actualByCategory }
      : {};

    for (const item of activeDraftPlans) {
      if (mode === 'best' && !includeOptionalInBest && item.priority === 'optional') {
        continue;
      }

      const nativeAmt = getItemScenarioAmount(item, mode);
      const targetAmt = convertCurrency(nativeAmt, item.currency, targetCur, modeFx);
      const thbAmt = toThb(nativeAmt, item.currency, modeFx);

      draftTarget += targetAmt;
      draftThb += thbAmt;
      activeDraftCount += 1;

      const phase = item.expensePhase || 'in_trip';
      phaseBreakdown[phase] += targetAmt;

      const catKey = item.categoryId || 'uncategorized';
      categoryBreakdown[catKey] = roundMoney(
        (categoryBreakdown[catKey] ?? 0) + targetAmt,
        targetDecimals,
      );
    }

    draftTarget = roundMoney(draftTarget, targetDecimals);
    draftThb = roundMoney(draftThb, 2);

    const contingencyTarget =
      mode === 'worst' && draftTarget > 0
        ? roundMoney(draftTarget * (safeContingencyPct / 100), targetDecimals)
        : 0;
    const contingencyThb =
      mode === 'worst' && draftThb > 0
        ? roundMoney(draftThb * (safeContingencyPct / 100), 2)
        : 0;

    const includedActualTarget = includeActualSpent ? actualSpentTarget : 0;
    const includedActualThb = includeActualSpent ? actualSpentThb : 0;

    const projectedTotalTarget = roundMoney(
      includedActualTarget + draftTarget + contingencyTarget,
      targetDecimals,
    );
    const projectedTotalThb = roundMoney(
      includedActualThb + draftThb + contingencyThb,
      2,
    );

    const budgetThb = toThb(trip.totalBudgetTarget, targetCur, modeFx);

    return {
      mode,
      fxRate: modeFx,
      draftTarget,
      draftThb,
      contingencyTarget,
      contingencyThb,
      projectedTotalTarget,
      projectedTotalThb,
      vsBudgetDiffTarget: roundMoney(
        trip.totalBudgetTarget - projectedTotalTarget,
        targetDecimals,
      ),
      vsBudgetDiffThb: roundMoney(budgetThb - projectedTotalThb, 2),
      vsFundingDiffThb: roundMoney(fundingTotalThb - projectedTotalThb, 2),
      activeDraftCount,
      phaseBreakdown: {
        pre_trip: roundMoney(phaseBreakdown.pre_trip, targetDecimals),
        in_trip: roundMoney(phaseBreakdown.in_trip, targetDecimals),
        post_trip: roundMoney(phaseBreakdown.post_trip, targetDecimals),
      },
      categoryBreakdown,
    };
  };

  return {
    includeActualSpent,
    includeOptionalInBest,
    contingencyPct: safeContingencyPct,
    actualSpentTarget,
    actualSpentThb,
    fundingTotalTarget,
    fundingTotalThb,
    totalDraftItemsCount: draftPlans.length,
    includedDraftItemsCount: activeDraftPlans.length,
    convertedItemsCount,
    scenarios: {
      best: computeMode('best'),
      base: computeMode('base'),
      worst: computeMode('worst'),
    },
  };
}
