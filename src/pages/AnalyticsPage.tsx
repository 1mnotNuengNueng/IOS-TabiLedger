import React, { useMemo } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useApp } from '../store/AppContext';
import {
  calculateTripForecast,
  calculateTripMetrics,
  getEffectivePhase,
  getLocalIsoDate,
} from '../services/analyticsService';
import { formatCurrency, toThb } from '../services/fxService';

interface TooltipEntry {
  name?: string;
  value?: number | string;
  color?: string;
}

const ChartTooltipCard: React.FC<{
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string;
}> = ({ active, payload, label }) => {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-xs shadow-lg backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95">
      {label && (
        <div className="mb-1 font-bold text-slate-700 dark:text-slate-200">{label}</div>
      )}
      {payload.map((entry, idx) => (
        <div key={idx} className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: entry.color || '#4F46E5' }}
            />
            <span>{entry.name}</span>
          </span>
          <span className="tabular-nums font-bold text-slate-900 dark:text-white">
            {formatCurrency(Number(entry.value ?? 0), 'THB')}
          </span>
        </div>
      ))}
    </div>
  );
};

export const AnalyticsPage: React.FC = () => {
  const {
    t,
    settings,
    trips,
    tripBudgets,
    categories,
    transactions,
    receipts,
    activeTrip,
  } = useApp();

  const todayStr = getLocalIsoDate(0);
  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const contextExpenses = useMemo(() => {
    return transactions.filter((tx) => {
      if (tx.type !== 'expense') return false;
      if (settings.activeContextId === 'all') return true;
      if (settings.activeContextId === 'personal') return !tx.tripId;
      return tx.tripId === settings.activeContextId;
    });
  }, [transactions, settings.activeContextId]);

  const categoryBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { id: string; name: string; color: string; thb: number; count: number }
    >();
    let totalThb = 0;

    for (const tx of contextExpenses) {
      const cat = tx.categoryId ? catMap.get(tx.categoryId) : undefined;
      const key = cat?.id ?? 'uncat';
      const name = cat
        ? settings.language === 'th'
          ? cat.nameTh
          : cat.nameEn
        : 'Other';
      const color = cat?.color ?? '#64748B';
      totalThb += tx.thbAmount;
      const cur = map.get(key) ?? { id: key, name, color, thb: 0, count: 0 };
      cur.thb += tx.thbAmount;
      cur.count += 1;
      map.set(key, cur);
    }

    const list = Array.from(map.values()).sort((a, b) => b.thb - a.thb);
    return {
      totalThb: totalThb || 1,
      items: list.map((item) => ({
        ...item,
        pct: Math.round((item.thb / (totalThb || 1)) * 100),
      })),
    };
  }, [contextExpenses, catMap, settings.language]);

  const dailySeries = useMemo(() => {
    const tripMap = new Map(trips.map((tr) => [tr.id, tr]));
    const byDate = new Map<string, number>();

    for (const tx of contextExpenses) {
      const trip = tx.tripId ? tripMap.get(tx.tripId) : undefined;
      if (trip && getEffectivePhase(tx, trip) === 'pre_trip') continue;
      byDate.set(tx.receiptDate, (byDate.get(tx.receiptDate) ?? 0) + tx.thbAmount);
    }

    return Array.from(byDate.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-14)
      .map(([date, thb]) => ({
        date: date.slice(5),
        thb: Math.round(thb),
      }));
  }, [contextExpenses, trips]);

  const monthlyBucketSeries = useMemo(() => {
    const tripMap = new Map(trips.map((tr) => [tr.id, tr]));
    const map = new Map<
      string,
      { month: string; pre_trip: number; fixed: number; living: number; leisure: number }
    >();

    for (const tx of contextExpenses) {
      const month = tx.receiptDate.slice(0, 7);
      const row = map.get(month) ?? {
        month,
        pre_trip: 0,
        fixed: 0,
        living: 0,
        leisure: 0,
      };
      const trip = tx.tripId ? tripMap.get(tx.tripId) : undefined;
      const phase = trip ? getEffectivePhase(tx, trip) : 'in_trip';
      const cat = tx.categoryId ? catMap.get(tx.categoryId) : undefined;
      let group = cat?.costGroup && cat.costGroup !== 'income' ? cat.costGroup : 'living';
      if (phase === 'pre_trip' && group !== 'fixed') group = 'pre_trip';
      row[group] += Math.round(tx.thbAmount);
      map.set(month, row);
    }

    return Array.from(map.values()).sort((a, b) => a.month.localeCompare(b.month));
  }, [contextExpenses, trips, catMap]);

  const showcaseTrip = activeTrip ?? trips[0] ?? null;
  const tripMetrics = useMemo(() => {
    if (!showcaseTrip) return null;
    return calculateTripMetrics({
      trip: showcaseTrip,
      transactions,
      budgets: tripBudgets.filter((b) => b.tripId === showcaseTrip.id),
      categories,
      receipts,
      todayStr,
    });
  }, [showcaseTrip, transactions, tripBudgets, categories, receipts, todayStr]);

  const tripForecast = useMemo(() => {
    if (!showcaseTrip || !tripMetrics) return null;
    return calculateTripForecast({
      trip: showcaseTrip,
      metrics: tripMetrics,
      budgets: tripBudgets.filter((b) => b.tripId === showcaseTrip.id),
      categories,
      transactions,
      todayStr,
    });
  }, [showcaseTrip, tripMetrics, tripBudgets, categories, transactions, todayStr]);

  const safeDailyLimitThb = tripMetrics
    ? Math.round(
        toThb(
          tripMetrics.safeDailyAllowanceTarget,
          showcaseTrip?.targetCurrency ?? 'JPY',
          showcaseTrip?.defaultFxRate ?? settings.defaultFxRateJpyToThb,
        ),
      )
    : 0;

  return (
    <div className="space-y-5">
      <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
        {t.analytics.title}
      </h2>

      {/* 4-Month Financial Runway & End-of-Trip Forecast */}
      {showcaseTrip && tripForecast && (
        <section className="space-y-4 rounded-2xl border border-indigo-200/80 bg-white p-5 shadow-2xs dark:border-indigo-500/30 dark:bg-[#131924]">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {t.analytics.forecastTitle} — {showcaseTrip.name}
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {t.analytics.forecastSubtitle}
              </p>
            </div>
            <span
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${
                tripForecast.healthStatus === 'on_track'
                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                  : tripForecast.healthStatus === 'watch'
                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                    : 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
              }`}
            >
              {tripForecast.healthStatus === 'on_track'
                ? t.analytics.onTrack
                : tripForecast.healthStatus === 'watch'
                  ? t.analytics.watchBudget
                  : t.analytics.overBudget}
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/60">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {t.analytics.projectedEndTotal}
              </div>
              <div className="tabular-nums mt-1 text-lg font-bold text-slate-900 dark:text-white">
                {formatCurrency(
                  tripForecast.projectedEndTotalTarget,
                  showcaseTrip.targetCurrency,
                )}
              </div>
              <div className="tabular-nums text-[11px] text-slate-400">
                ≈ {formatCurrency(tripForecast.projectedEndTotalThb, 'THB')}
              </div>
            </div>

            <div
              className={`rounded-xl border p-3.5 ${
                tripForecast.projectedSurplusTarget >= 0
                  ? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-500/30 dark:bg-emerald-500/10'
                  : 'border-rose-200 bg-rose-50/70 dark:border-rose-500/30 dark:bg-rose-500/10'
              }`}
            >
              <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                {tripForecast.projectedSurplusTarget >= 0
                  ? t.analytics.projectedSurplus
                  : t.analytics.projectedDeficit}
              </div>
              <div
                className={`tabular-nums mt-1 text-lg font-bold ${
                  tripForecast.projectedSurplusTarget >= 0
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'text-rose-700 dark:text-rose-300'
                }`}
              >
                {tripForecast.projectedSurplusTarget >= 0 ? '+' : ''}
                {formatCurrency(
                  tripForecast.projectedSurplusTarget,
                  showcaseTrip.targetCurrency,
                )}
              </div>
              <div className="tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                ≈ {formatCurrency(Math.abs(tripForecast.projectedSurplusThb), 'THB')}
              </div>
            </div>

            <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5 dark:border-indigo-500/30 dark:bg-indigo-500/10">
              <div className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                {t.analytics.safeLivingCap}
              </div>
              <div className="tabular-nums mt-1 text-lg font-bold text-indigo-900 dark:text-white">
                {formatCurrency(
                  tripForecast.recommendedVariableDailyCapTarget,
                  showcaseTrip.targetCurrency,
                )}
                <span className="text-xs font-medium opacity-75">{t.common.perDay}</span>
              </div>
              <div className="tabular-nums text-[11px] text-indigo-700/80 dark:text-indigo-300/80">
                {t.analytics.reservedFixedNote}{' '}
                {formatCurrency(
                  tripForecast.remainingFixedBillsTarget,
                  showcaseTrip.targetCurrency,
                )}
              </div>
            </div>
          </div>

          {tripForecast.trajectory.length > 0 && (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={tripForecast.trajectory}
                  margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip content={<ChartTooltipCard />} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Area
                    type="monotone"
                    name={t.analytics.actualCurve}
                    dataKey="actualThb"
                    stroke="#4F46E5"
                    fill="#4F46E5"
                    fillOpacity={0.14}
                    strokeWidth={2}
                    connectNulls={false}
                  />
                  <Line
                    type="monotone"
                    name={t.analytics.projectedCurve}
                    dataKey="projectedThb"
                    stroke="#0EA5E9"
                    strokeWidth={2}
                    strokeDasharray="5 4"
                    dot={{ r: 3 }}
                  />
                  <Line
                    type="monotone"
                    name={t.analytics.budgetPaceCurve}
                    dataKey="budgetPaceThb"
                    stroke="#10B981"
                    strokeWidth={1.75}
                    strokeDasharray="3 3"
                    dot={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Category Donut + Ranked Bars */}
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-[#131924]">
          <h3 className="mb-3 text-sm font-bold text-slate-900 dark:text-white">
            {t.analytics.categoryBreakdown}
          </h3>

          {categoryBreakdown.items.length === 0 ? (
            <div className="py-16 text-center text-xs text-slate-400">{t.common.noData}</div>
          ) : (
            <div className="grid items-center gap-4 sm:grid-cols-2">
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={categoryBreakdown.items}
                      dataKey="thb"
                      nameKey="name"
                      innerRadius={52}
                      outerRadius={82}
                      paddingAngle={2}
                    >
                      {categoryBreakdown.items.map((entry) => (
                        <Cell key={entry.id} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip content={<ChartTooltipCard />} />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="space-y-2">
                {categoryBreakdown.items.slice(0, 6).map((item) => (
                  <div key={item.id} className="text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 truncate font-semibold text-slate-700 dark:text-slate-200">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="truncate">{item.name}</span>
                      </span>
                      <span className="tabular-nums shrink-0 font-bold text-slate-900 dark:text-white">
                        {item.pct}%
                      </span>
                    </div>
                    <div className="tabular-nums text-[11px] text-slate-400">
                      {formatCurrency(item.thb, 'THB')} ({item.count}{' '}
                      {settings.language === 'en' && item.count === 1 ? 'item' : t.common.items})
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Daily Spending Trend + Safe Daily Allowance Reference Line */}
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-[#131924]">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {t.analytics.dailyTrend}
            </h3>
            {safeDailyLimitThb > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 tabular-nums dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300">
                <span className="inline-block w-3 border-t-2 border-dashed border-emerald-500" />
                {t.analytics.safeLimitLine}: {formatCurrency(safeDailyLimitThb, 'THB')}
              </span>
            )}
          </div>
          {dailySeries.length === 0 ? (
            <div className="py-16 text-center text-xs text-slate-400">{t.common.noData}</div>
          ) : (
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dailySeries} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip content={<ChartTooltipCard />} />
                  <Bar
                    name={t.home.monthlySpend}
                    dataKey="thb"
                    fill="#4F46E5"
                    radius={[6, 6, 0, 0]}
                  />
                  {safeDailyLimitThb > 0 && (
                    <ReferenceLine
                      y={safeDailyLimitThb}
                      stroke="#10B981"
                      strokeWidth={1.75}
                      strokeDasharray="4 4"
                      ifOverflow="extendDomain"
                    />
                  )}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      {/* Monthly 4-Bucket Stacked Bar Chart */}
      {monthlyBucketSeries.length > 0 && (
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-[#131924]">
          <h3 className="mb-3 text-sm font-bold text-slate-900 dark:text-white">
            {t.analytics.monthlyBreakdown}
          </h3>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyBucketSeries}>
                <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip content={<ChartTooltipCard />} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar name={t.home.preTripBucket} dataKey="pre_trip" stackId="a" fill="#0EA5E9" />
                <Bar name={t.home.fixedBucket} dataKey="fixed" stackId="a" fill="#4F46E5" />
                <Bar name={t.home.livingBucket} dataKey="living" stackId="a" fill="#F59E0B" />
                <Bar
                  name={t.home.leisureBucket}
                  dataKey="leisure"
                  stackId="a"
                  fill="#EC4899"
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Trip 4-Bucket & Scholarship Recovery Summary */}
      {showcaseTrip && tripMetrics && (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-[#131924]">
            <h3 className="mb-3 text-sm font-bold text-slate-900 dark:text-white">
              {t.analytics.fixedVsVariable} — {showcaseTrip.name}
            </h3>
            <div className="grid grid-cols-2 gap-3">
              {[
                {
                  label: t.home.preTripBucket,
                  thb: tripMetrics.buckets.pre_trip.thbAmount,
                  cls: 'bg-sky-50 text-sky-900 dark:bg-sky-500/15 dark:text-sky-200',
                },
                {
                  label: t.home.fixedBucket,
                  thb: tripMetrics.buckets.fixed.thbAmount,
                  cls: 'bg-indigo-50 text-indigo-900 dark:bg-indigo-500/15 dark:text-indigo-200',
                },
                {
                  label: t.home.livingBucket,
                  thb: tripMetrics.buckets.living.thbAmount,
                  cls: 'bg-amber-50 text-amber-900 dark:bg-amber-500/15 dark:text-amber-200',
                },
                {
                  label: t.home.leisureBucket,
                  thb: tripMetrics.buckets.leisure.thbAmount,
                  cls: 'bg-pink-50 text-pink-900 dark:bg-pink-500/15 dark:text-pink-200',
                },
              ].map((card) => (
                <div key={card.label} className={`rounded-xl p-3.5 ${card.cls}`}>
                  <div className="text-[11px] font-semibold opacity-80">{card.label}</div>
                  <div className="tabular-nums mt-1 text-base font-bold">
                    {formatCurrency(card.thb, 'THB')}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-[#131924]">
            <h3 className="mb-3 text-sm font-bold text-slate-900 dark:text-white">
              {t.analytics.scholarshipRecovery}
            </h3>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-900">
                <span>{t.analytics.totalTripExpenses}</span>
                <span className="tabular-nums font-bold">
                  {formatCurrency(tripMetrics.totalSpentThb, 'THB')}
                </span>
              </div>
              <div className="flex justify-between rounded-xl bg-emerald-50 px-3 py-2 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200">
                <span>{t.analytics.recoverableTotal}</span>
                <span className="tabular-nums font-bold">
                  {formatCurrency(
                    tripMetrics.claimableTotalThb +
                      tripMetrics.submittedTotalThb +
                      tripMetrics.reimbursedTotalThb,
                    'THB',
                  )}
                </span>
              </div>
              <div className="flex justify-between rounded-xl bg-indigo-50 px-3 py-2 text-indigo-900 dark:bg-indigo-500/15 dark:text-indigo-200">
                <span className="font-semibold">{t.trips.netOutOfPocket}</span>
                <span className="tabular-nums font-bold">
                  {formatCurrency(tripMetrics.netOutOfPocketThb, 'THB')}
                </span>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
