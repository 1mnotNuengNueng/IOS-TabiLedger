import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Compass,
  Download,
  Edit3,
  MapPin,
  Plane,
  Plus,
  SlidersHorizontal,
  Trash2,
  Wallet,
} from 'lucide-react';
import { AppDialog } from '../components/AppDialog';
import { CategoryIcon } from '../components/CategoryIcon';
import { TripScenarioPlanner } from '../components/TripScenarioPlanner';
import { createId, db, deleteTripCascade } from '../db/database';
import { createCustomTrip } from '../db/seed';
import { useApp } from '../store/AppContext';
import {
  addDaysIso,
  calculateTripMetrics,
  daysBetweenInclusive,
  getEffectivePhase,
  getLocalIsoDate,
} from '../services/analyticsService';
import {
  convertCurrency,
  formatCurrency,
  formatDualCurrency,
  toThb,
} from '../services/fxService';
import {
  buildRecurringBillsIcs,
  computeRecurringSchedule,
  downloadOrShareIcsFile,
  listTripMonthKeys,
} from '../services/recurringService';
import type {
  CurrencyCode,
  FundingSource,
  SideTripPlan,
  Trip,
  TripBudget,
} from '../types/models';

type TripSubTab =
  | 'overview'
  | 'planner'
  | 'prefixed'
  | 'budgets'
  | 'sidetrips'
  | 'funding';

const TRIP_DURATION_PRESETS = [3, 5, 7, 14, 30, 120, 180];
const SIDETRIP_DURATION_PRESETS = [1, 2, 3, 5, 7];

function sanitizeTagName(rawName: string): string {
  const cleaned = rawName
    .trim()
    .replace(/^#+/, '')
    .replace(/\s+/g, '')
    .replace(/[^\p{L}\p{N}_-]/gu, '');
  return cleaned || `Trip${Date.now().toString(36).slice(-4)}`;
}

export const TripsPage: React.FC = () => {
  const {
    t,
    settings,
    trips,
    tripBudgets,
    categories,
    transactions,
    receipts,
    openQuickAdd,
    openExportModal,
    setActiveContext,
    setSelectedTransactionId,
    setActiveTab,
    notify,
  } = useApp();

  const [selectedTripId, setSelectedTripId] = useState<string>(
    trips.find((tr) => tr.id === settings.activeContextId)?.id ?? trips[0]?.id ?? '',
  );
  const [subTab, setSubTab] = useState<TripSubTab>('overview');
  const [tripModalMode, setTripModalMode] = useState<'create' | 'edit' | null>(null);

  // Sync selected trip with header/sidebar workspace switcher & after deletions
  useEffect(() => {
    if (
      settings.activeContextId &&
      settings.activeContextId !== 'all' &&
      settings.activeContextId !== 'personal' &&
      trips.some((tr) => tr.id === settings.activeContextId)
    ) {
      setSelectedTripId(settings.activeContextId);
    } else if (trips.length > 0 && !trips.some((tr) => tr.id === selectedTripId)) {
      setSelectedTripId(trips[0].id);
    }
  }, [settings.activeContextId, trips, selectedTripId]);

  // Trip form fields (shared for Create & Edit)
  const [formTemplate, setFormTemplate] = useState<'custom' | 'japan_internship'>('custom');
  const [formName, setFormName] = useState('');
  const [formDest, setFormDest] = useState('');
  const [formPrefix, setFormPrefix] = useState('TRP26');
  const [formStart, setFormStart] = useState(getLocalIsoDate(0));
  const [formEnd, setFormEnd] = useState(addDaysIso(getLocalIsoDate(0), 4));
  const [formCurrency, setFormCurrency] = useState<CurrencyCode>('JPY');
  const [formBudget, setFormBudget] = useState('50000');
  const [formFxRate, setFormFxRate] = useState('0.23');
  const [formStatus, setFormStatus] = useState<Trip['status']>('active');
  const [formNotes, setFormNotes] = useState('');
  const [confirmDeleteTrip, setConfirmDeleteTrip] = useState(false);

  // Side-Trip Plan modal fields
  const [sideModalMode, setSideModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingSideTripId, setEditingSideTripId] = useState<string | null>(null);
  const [stName, setStName] = useState('');
  const [stTag, setStTag] = useState('');
  const [stDest, setStDest] = useState('');
  const [stStart, setStStart] = useState(getLocalIsoDate(0));
  const [stEnd, setStEnd] = useState(getLocalIsoDate(0));
  const [stBudget, setStBudget] = useState('');
  const [stNote, setStNote] = useState('');

  // Add new budget category inline form
  const [newBudgetCatId, setNewBudgetCatId] = useState('');
  const [newBudgetTarget, setNewBudgetTarget] = useState('');

  // New funding source form
  const [fundName, setFundName] = useState('');
  const [fundType, setFundType] = useState<FundingSource['type']>('scholarship');
  const [fundAmt, setFundAmt] = useState('');
  const [fundCur, setFundCur] = useState<'THB' | 'JPY'>('THB');

  const trip = trips.find((tr) => tr.id === selectedTripId) ?? trips[0] ?? null;
  const todayStr = getLocalIsoDate(0);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const budgets = useMemo(
    () => (trip ? tripBudgets.filter((b) => b.tripId === trip.id) : []),
    [trip, tripBudgets],
  );

  const availableBudgetCategories = useMemo(() => {
    const existingIds = new Set(budgets.map((b) => b.categoryId));
    return categories.filter((c) => c.type === 'expense' && !existingIds.has(c.id));
  }, [categories, budgets]);

  useEffect(() => {
    if (
      availableBudgetCategories.length > 0 &&
      !availableBudgetCategories.some((c) => c.id === newBudgetCatId)
    ) {
      setNewBudgetCatId(availableBudgetCategories[0].id);
    }
  }, [availableBudgetCategories, newBudgetCatId]);

  const metrics = useMemo(() => {
    if (!trip) return null;
    return calculateTripMetrics({
      trip,
      transactions,
      budgets,
      categories,
      receipts,
      todayStr,
    });
  }, [trip, transactions, budgets, categories, receipts, todayStr]);

  const recurringSchedule = useMemo(() => {
    if (!trip) return null;
    return computeRecurringSchedule({
      trip,
      budgets,
      categories,
      transactions,
      todayStr,
    });
  }, [trip, budgets, categories, transactions, todayStr]);

  const tripExpenses = useMemo(() => {
    if (!trip) return [];
    return transactions
      .filter((tx) => tx.tripId === trip.id && tx.type === 'expense')
      .sort((a, b) => b.receiptDate.localeCompare(a.receiptDate));
  }, [trip, transactions]);

  const preTripExpenses = useMemo(
    () => (trip ? tripExpenses.filter((tx) => getEffectivePhase(tx, trip) === 'pre_trip') : []),
    [trip, tripExpenses],
  );

  const sideTripExpenses = useMemo(() => {
    return tripExpenses.filter((tx) => {
      const cat = tx.categoryId ? catMap.get(tx.categoryId) : undefined;
      return (
        cat?.costGroup === 'leisure' ||
        (tx.tags &&
          tx.tags.length > 0 &&
          !tx.tags.includes('PreTrip') &&
          !tx.tags.includes('PreTripFlight'))
      );
    });
  }, [tripExpenses, catMap]);

  // Dynamic Dormitory Schedule spanning the trip's actual date range (1..24 months)
  const dormSchedule = useMemo(() => {
    if (!trip) return [];
    const dormBudget = budgets.find((b) => b.categoryId === 'cat_dorm_rent');
    if (!dormBudget) return [];
    const monthlyAmt = dormBudget.monthlyAmountTarget ?? 48000;
    const dueDayReq = Math.min(31, Math.max(1, dormBudget.dueDay ?? 25));
    const dormTxs = tripExpenses.filter((tx) => tx.categoryId === 'cat_dorm_rent');
    const monthKeys = listTripMonthKeys(trip.startDate, trip.endDate);
    return monthKeys.map((key, idx) => {
      const [yStr, mStr] = key.split('-');
      const lastDay = new Date(Date.UTC(Number(yStr), Number(mStr), 0)).getUTCDate();
      const clampedDay = Math.min(dueDayReq, lastDay);
      const dueDate = `${key}-${String(clampedDay).padStart(2, '0')}`;
      const paidTx = dormTxs.find((tx) => tx.transactionDate.startsWith(key));
      return {
        index: idx + 1,
        monthKey: key,
        dueDate,
        label: `${t.trips.monthLabel} ${idx + 1} (${key})`,
        paidTx,
        monthlyAmt,
      };
    });
  }, [trip, budgets, tripExpenses, t.trips.monthLabel]);

  const applyTemplateDefaults = (nextTemplate: 'custom' | 'japan_internship') => {
    setFormTemplate(nextTemplate);
    if (nextTemplate === 'japan_internship') {
      if (!formName.trim()) {
        setFormName(
          settings.language === 'th'
            ? 'อินเทิร์นชิปญี่ปุ่น 4 เดือน'
            : 'Japan Internship (4 Months)',
        );
      }
      if (!formDest.trim()) setFormDest('Tokyo / Tsukuba, Japan');
      setFormPrefix('JP26');
      setFormEnd(addDaysIso(formStart, 119));
      setFormCurrency('JPY');
      setFormBudget('760000');
    } else {
      setFormPrefix('TRP26');
      setFormEnd(addDaysIso(formStart, 4));
      setFormBudget('50000');
    }
  };

  const openCreateModal = () => {
    const start = getLocalIsoDate(0);
    setFormTemplate('custom');
    setFormName('');
    setFormDest('');
    setFormPrefix('TRP26');
    setFormStart(start);
    setFormEnd(addDaysIso(start, 4));
    setFormCurrency('JPY');
    setFormBudget('50000');
    setFormFxRate(String(settings.defaultFxRateJpyToThb));
    setFormStatus('active');
    setFormNotes('');
    setConfirmDeleteTrip(false);
    setTripModalMode('create');
  };

  const openEditModal = () => {
    if (!trip) return;
    setFormTemplate('custom');
    setFormName(trip.name);
    setFormDest(trip.destination);
    setFormPrefix(trip.prefixCode);
    setFormStart(trip.startDate);
    setFormEnd(trip.endDate);
    setFormCurrency(trip.targetCurrency);
    setFormBudget(String(trip.totalBudgetTarget));
    setFormFxRate(String(trip.defaultFxRate));
    setFormStatus(trip.status);
    setFormNotes(trip.notes ?? '');
    setConfirmDeleteTrip(false);
    setTripModalMode('edit');
  };

  const handleSaveTripForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const safeEnd = formEnd >= formStart ? formEnd : formStart;
    const cleanBudget = Math.max(0, Number(formBudget) || 0);
    const cleanFx = Number(formFxRate) || settings.defaultFxRateJpyToThb || 0.23;

    if (tripModalMode === 'edit' && trip) {
      await db.trips.put({
        ...trip,
        name: formName.trim() || trip.name,
        destination: formDest.trim() || trip.destination,
        prefixCode:
          formPrefix.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '') || trip.prefixCode,
        startDate: formStart,
        endDate: safeEnd,
        targetCurrency: formCurrency,
        totalBudgetTarget: cleanBudget,
        defaultFxRate: cleanFx,
        status: formStatus,
        notes: formNotes.trim(),
        updatedAt: new Date().toISOString(),
        syncStatus: 'pending',
      });
      setTripModalMode(null);
      notify(settings.language === 'th' ? 'อัปเดตข้อมูลทริปแล้ว' : 'Trip updated', 'success');
      return;
    }

    const id = createId('trip');
    const created = createCustomTrip({
      id,
      name: formName.trim() || 'My Trip',
      destination: formDest.trim() || '-',
      prefixCode: formPrefix,
      startDate: formStart,
      endDate: safeEnd,
      targetCurrency: formCurrency,
      totalBudgetTarget: cleanBudget,
      defaultFxRate: cleanFx,
      status: formStatus,
      template: formTemplate,
      notes: formNotes,
    });
    await db.transaction('rw', [db.trips, db.tripBudgets], async () => {
      await db.trips.put(created.trip);
      if (created.budgets.length > 0) {
        await db.tripBudgets.bulkPut(created.budgets);
      }
    });
    setSelectedTripId(id);
    await setActiveContext(id);
    setTripModalMode(null);
    notify(settings.language === 'th' ? 'สร้างทริปเรียบร้อย' : 'Trip created', 'success');
  };

  const handleDeleteCurrentTrip = async () => {
    if (!trip) return;
    if (!confirmDeleteTrip) {
      setConfirmDeleteTrip(true);
      return;
    }
    const deletedId = trip.id;
    await deleteTripCascade(deletedId);
    setTripModalMode(null);
    setConfirmDeleteTrip(false);
    notify(settings.language === 'th' ? 'ลบทริปแล้ว' : 'Trip deleted', 'info');
  };

  const handleBudgetUpdate = async (
    budget: TripBudget,
    patch: Partial<
      Pick<TripBudget, 'budgetAmountTarget' | 'isRecurring' | 'dueDay' | 'monthlyAmountTarget'>
    >,
  ) => {
    await db.tripBudgets.put({
      ...budget,
      ...patch,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleAddBudgetCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trip || !newBudgetCatId) return;
    const cat = catMap.get(newBudgetCatId);
    const amt = Math.max(0, Number(newBudgetTarget) || 0);
    await db.tripBudgets.put({
      id: `${trip.id}_b_${newBudgetCatId}_${Date.now().toString(36)}`,
      tripId: trip.id,
      categoryId: newBudgetCatId,
      budgetAmountTarget: amt,
      isRecurring: Boolean(cat?.isFixedCost),
      dueDay: cat?.isFixedCost ? 25 : undefined,
      monthlyAmountTarget: cat?.isFixedCost ? Math.round(amt / 4) : undefined,
      updatedAt: new Date().toISOString(),
      syncStatus: 'pending',
    });
    setNewBudgetTarget('');
    notify(
      settings.language === 'th' ? 'เพิ่มหมวดงบเรียบร้อย' : 'Budget category added',
      'success',
    );
  };

  const handleDeleteBudgetCategory = async (budgetId: string) => {
    await db.tripBudgets.delete(budgetId);
  };

  const handleExportCalendarIcs = async () => {
    if (!trip) return;
    const ics = buildRecurringBillsIcs({
      trip,
      budgets,
      categories,
      language: settings.language,
    });
    const safePrefix = trip.prefixCode || 'TabiLedger';
    await downloadOrShareIcsFile(`${safePrefix}_Recurring_Bills.ics`, ics);
    notify(t.trips.icsExported, 'success');
  };

  const handleAddFunding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trip || !fundName.trim()) return;
    const amt = Number(fundAmt) || 0;
    if (amt <= 0) return;
    const nextFund: FundingSource = {
      id: createId('fund'),
      name: fundName.trim(),
      type: fundType,
      amount: amt,
      currency: fundCur,
      fxRate: trip.defaultFxRate,
      thbAmount: toThb(amt, fundCur, trip.defaultFxRate),
    };
    await db.trips.put({
      ...trip,
      fundingSources: [...trip.fundingSources, nextFund],
      updatedAt: new Date().toISOString(),
    });
    setFundName('');
    setFundAmt('');
    notify(
      settings.language === 'th' ? 'เพิ่มแหล่งเงินทุนแล้ว' : 'Funding source added',
      'success',
    );
  };

  const handleDeleteFunding = async (fundId: string) => {
    if (!trip) return;
    await db.trips.put({
      ...trip,
      fundingSources: trip.fundingSources.filter((f) => f.id !== fundId),
      updatedAt: new Date().toISOString(),
    });
  };

  // Side-Trip Plan CRUD handlers
  const openNewSideTripModal = () => {
    if (!trip) return;
    const defaultDate =
      todayStr >= trip.startDate && todayStr <= trip.endDate ? todayStr : trip.startDate;
    setEditingSideTripId(null);
    setStName('');
    setStTag('');
    setStDest('');
    setStStart(defaultDate);
    setStEnd(defaultDate < trip.endDate ? addDaysIso(defaultDate, 1) : defaultDate);
    setStBudget('');
    setStNote('');
    setSideModalMode('create');
  };

  const openEditSideTripModal = (st: SideTripPlan) => {
    setEditingSideTripId(st.id);
    setStName(st.name);
    setStTag(st.tag);
    setStDest(st.destination ?? '');
    setStStart(st.startDate);
    setStEnd(st.endDate);
    setStBudget(st.budgetTarget ? String(st.budgetTarget) : '');
    setStNote(st.note ?? '');
    setSideModalMode('edit');
  };

  const handleSaveSideTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trip || !stName.trim()) return;
    const safeEnd = stEnd >= stStart ? stEnd : stStart;
    const cleanTag = sanitizeTagName(stTag.trim() || stName);
    const parsedBudget = Number(stBudget);
    const nextPlan: SideTripPlan = {
      id: editingSideTripId ?? createId('st'),
      name: stName.trim(),
      tag: cleanTag,
      destination: stDest.trim() || undefined,
      startDate: stStart,
      endDate: safeEnd,
      budgetTarget: parsedBudget > 0 ? Math.round(parsedBudget) : undefined,
      note: stNote.trim() || undefined,
    };

    const existing = trip.sideTrips ?? [];
    const updatedSideTrips =
      sideModalMode === 'edit' && editingSideTripId
        ? existing.map((item) => (item.id === editingSideTripId ? nextPlan : item))
        : [...existing, nextPlan];

    await db.trips.put({
      ...trip,
      sideTrips: updatedSideTrips,
      updatedAt: new Date().toISOString(),
      syncStatus: 'pending',
    });
    setSideModalMode(null);
    notify(
      sideModalMode === 'edit' ? t.trips.sideTripUpdated : t.trips.sideTripCreated,
      'success',
    );
  };

  const handleDeleteSideTrip = async (sideTripId: string) => {
    if (!trip) return;
    await db.trips.put({
      ...trip,
      sideTrips: (trip.sideTrips ?? []).filter((st) => st.id !== sideTripId),
      updatedAt: new Date().toISOString(),
      syncStatus: 'pending',
    });
    notify(t.trips.sideTripDeleted, 'info');
  };

  const savedSideTrips = trip?.sideTrips ?? [];
  const savedSideTripTags = useMemo(
    () => new Set(savedSideTrips.map((s) => `#${s.tag}`.toLowerCase())),
    [savedSideTrips],
  );
  const adHocSideTrips = useMemo(
    () =>
      (metrics?.sideTrips ?? []).filter(
        (st) => !savedSideTripTags.has(st.tag.toLowerCase()),
      ),
    [metrics?.sideTrips, savedSideTripTags],
  );

  const curSym = trip?.targetCurrency === 'THB' ? '฿' : '¥';
  const formCurSym = formCurrency === 'THB' ? '฿' : '¥';

  const statusBadgeCls = (status: Trip['status']) =>
    status === 'active'
      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
      : status === 'upcoming'
        ? 'bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300'
        : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300';

  const statusLabelText = (status: Trip['status']) =>
    status === 'active'
      ? t.trips.statusActive
      : status === 'upcoming'
        ? t.trips.statusUpcoming
        : t.trips.statusCompleted;

  return (
    <div className="space-y-5">
      {/* Header & Primary Trip Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
            {t.trips.title}
          </h2>
          {trip && (
            <p className="tabular-nums text-xs text-slate-500 dark:text-slate-400">
              {trip.destination} • {trip.startDate} → {trip.endDate} ({metrics?.totalDays}{' '}
              {t.common.days})
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {trips.length > 0 && (
            <select
              aria-label={t.trips.allTripsTitle}
              value={trip?.id ?? ''}
              onChange={(e) => {
                setSelectedTripId(e.target.value);
                void setActiveContext(e.target.value);
              }}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {trips.map((tr) => (
                <option key={tr.id} value={tr.id}>
                  {tr.name} ({tr.startDate.slice(5)}→{tr.endDate.slice(5)})
                </option>
              ))}
            </select>
          )}

          {trip && (
            <button
              type="button"
              onClick={openEditModal}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>{t.trips.editTrip}</span>
            </button>
          )}

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t.trips.newTrip}</span>
          </button>
        </div>
      </div>

      {/* Empty State when user deleted all trips */}
      {trips.length === 0 && (
        <div className="flex flex-col items-center gap-3 rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-700 dark:bg-[#131924]">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300">
            <Compass className="h-6 w-6" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {t.trips.emptyTitle}
            </h3>
            <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
              {t.trips.emptyDesc}
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            <span>{t.trips.newTrip}</span>
          </button>
        </div>
      )}

      {/* Interactive Trip Directory Cards Strip */}
      {trips.length > 0 && (
        <div className="flex gap-2.5 overflow-x-auto pb-1">
          {trips.map((tr) => {
            const active = tr.id === trip?.id;
            const days = Math.max(1, daysBetweenInclusive(tr.startDate, tr.endDate));
            return (
              <button
                key={tr.id}
                type="button"
                onClick={() => {
                  setSelectedTripId(tr.id);
                  void setActiveContext(tr.id);
                }}
                className={`min-w-[225px] max-w-[270px] shrink-0 rounded-2xl border p-3 text-left transition ${
                  active
                    ? 'border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-500/30 dark:border-indigo-400 dark:bg-indigo-500/15'
                    : 'border-slate-200/80 bg-white hover:border-indigo-300 dark:border-slate-800 dark:bg-[#131924]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                    {tr.name}
                  </span>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${statusBadgeCls(tr.status)}`}
                  >
                    {statusLabelText(tr.status)}
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-1 truncate text-[11px] text-slate-500 dark:text-slate-400">
                  <MapPin className="h-3 w-3 shrink-0" />
                  <span className="truncate">{tr.destination}</span>
                </div>
                <div className="tabular-nums mt-1.5 flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  <span>
                    {tr.startDate} → {tr.endDate}
                  </span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                    {days} {t.common.days}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Accessible Sub-navigation Tabs */}
      {trip && metrics && (
        <>
          {(() => {
            const subTabItems: Array<{ id: TripSubTab; label: string }> = [
              { id: 'overview', label: t.trips.tabOverview },
              { id: 'planner', label: t.trips.tabPlanner },
              { id: 'prefixed', label: t.trips.tabPreAndFixed },
              { id: 'budgets', label: t.trips.tabBudgets },
              { id: 'sidetrips', label: t.trips.tabSideTrips },
              { id: 'funding', label: t.trips.tabFunding },
            ];
            return (
              <div
                role="tablist"
                aria-label={t.trips.title}
                className="tl-tablist gap-1.5 pb-1.5"
              >
                {subTabItems.map((tabItem, idx) => {
                  const selected = subTab === tabItem.id;
                  return (
                    <button
                      key={tabItem.id}
                      id={`trip-tab-${tabItem.id}`}
                      ref={(el) => {
                        tabRefs.current[idx] = el;
                      }}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      tabIndex={selected ? 0 : -1}
                      onClick={(e) => {
                        setSubTab(tabItem.id);
                        e.currentTarget.scrollIntoView({
                          block: 'nearest',
                          inline: 'nearest',
                        });
                      }}
                      onKeyDown={(e) => {
                        let nextIdx: number | null = null;
                        if (e.key === 'ArrowRight') nextIdx = (idx + 1) % subTabItems.length;
                        else if (e.key === 'ArrowLeft')
                          nextIdx = (idx - 1 + subTabItems.length) % subTabItems.length;
                        else if (e.key === 'Home') nextIdx = 0;
                        else if (e.key === 'End') nextIdx = subTabItems.length - 1;
                        if (nextIdx !== null) {
                          e.preventDefault();
                          const nextTab = subTabItems[nextIdx];
                          setSubTab(nextTab.id);
                          const btn = tabRefs.current[nextIdx];
                          btn?.focus();
                          btn?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                        }
                      }}
                      className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                        selected
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#131924] dark:text-slate-300'
                      }`}
                    >
                      {tabItem.label}
                    </button>
                  );
                })}
              </div>
            );
          })()}

          {/* SUBTAB 1: OVERVIEW */}
          {subTab === 'overview' && (
            <div role="tabpanel" aria-labelledby="trip-tab-overview" className="grid gap-4 lg:grid-cols-3">
              <div className="space-y-4 lg:col-span-2">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-[#131924]">
                    <div className="text-[11px] font-semibold text-slate-500">
                      {t.home.totalTripSpend}
                    </div>
                    <div className="tabular-nums mt-1 text-lg font-bold text-slate-900 dark:text-white">
                      {formatCurrency(metrics.totalSpentTarget, trip.targetCurrency)}
                    </div>
                    <div className="tabular-nums text-[11px] text-slate-400">
                      {formatCurrency(metrics.totalSpentThb, 'THB')}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-[#131924]">
                    <div className="text-[11px] font-semibold text-slate-500">
                      {t.home.remainingBudget}
                    </div>
                    <div className="tabular-nums mt-1 text-lg font-bold text-emerald-600 dark:text-emerald-400">
                      {formatCurrency(metrics.remainingBudgetTarget, trip.targetCurrency)}
                    </div>
                    <div className="tabular-nums text-[11px] text-slate-400">
                      {metrics.remainingDays} {t.common.daysLeft}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-[#131924]">
                    <div className="text-[11px] font-semibold text-slate-500">
                      {t.home.inJapanBurn}
                    </div>
                    <div className="tabular-nums mt-1 text-lg font-bold text-indigo-600 dark:text-indigo-400">
                      {formatCurrency(metrics.inTripDailyAvgTarget, trip.targetCurrency)}
                    </div>
                    <div className="tabular-nums text-[11px] text-slate-400">
                      {t.trips.excludesPreTrip}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-[#131924]">
                    <div className="text-[11px] font-semibold text-slate-500">
                      {t.home.safeAllowance}
                    </div>
                    <div className="tabular-nums mt-1 text-lg font-bold text-slate-900 dark:text-white">
                      {formatCurrency(metrics.safeDailyAllowanceTarget, trip.targetCurrency)}
                    </div>
                    <div className="tabular-nums text-[11px] text-slate-400">
                      {t.trips.perRemainingDay}
                    </div>
                  </div>
                </div>

                {/* 4-Bucket Summary Card */}
                <div className="rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-[#131924]">
                  <h3 className="mb-3 text-sm font-bold text-slate-900 dark:text-white">
                    {t.home.fourBucketsTitle}
                  </h3>
                  <div className="space-y-3">
                    {(
                      [
                        {
                          key: 'pre_trip',
                          title: t.home.preTripBucket,
                          color: 'bg-sky-500',
                          data: metrics.buckets.pre_trip,
                        },
                        {
                          key: 'fixed',
                          title: t.home.fixedBucket,
                          color: 'bg-indigo-500',
                          data: metrics.buckets.fixed,
                        },
                        {
                          key: 'living',
                          title: t.home.livingBucket,
                          color: 'bg-amber-500',
                          data: metrics.buckets.living,
                        },
                        {
                          key: 'leisure',
                          title: t.home.leisureBucket,
                          color: 'bg-pink-500',
                          data: metrics.buckets.leisure,
                        },
                      ] as const
                    ).map((b) => {
                      const pct =
                        metrics.totalSpentTarget > 0
                          ? Math.round((b.data.targetAmount / metrics.totalSpentTarget) * 100)
                          : 0;
                      return (
                        <div key={b.key}>
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-slate-700 dark:text-slate-200">
                              {b.title} ({b.data.count} {t.common.items})
                            </span>
                            <span className="tabular-nums font-bold text-slate-900 dark:text-white">
                              {formatCurrency(b.data.targetAmount, trip.targetCurrency)} •{' '}
                              <span className="text-slate-400">
                                {formatCurrency(b.data.thbAmount, 'THB')}
                              </span>
                            </span>
                          </div>
                          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                            <div
                              className={`h-full rounded-full ${b.color}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="space-y-4">
                <div className="rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-[#131924]">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {t.trips.tripShortcuts}
                  </h3>
                  <div className="mt-3 space-y-2">
                    <button
                      type="button"
                      onClick={() =>
                        openQuickAdd({
                          type: 'expense',
                          currency: 'THB',
                          tripId: trip.id,
                          categoryId: 'cat_flights',
                          transactionDate: addDaysIso(trip.startDate, -14),
                          tags: ['PreTripFlight'],
                          reimbursementStatus: 'claimable',
                        })
                      }
                      className="flex w-full items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2.5 text-xs font-semibold text-sky-800 hover:bg-sky-100 dark:border-sky-500/30 dark:bg-sky-500/15 dark:text-sky-200"
                    >
                      <Plane className="h-4 w-4" />
                      <span>{t.actions.addBackdated}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setSubTab('sidetrips');
                        openNewSideTripModal();
                      }}
                      className="flex w-full items-center gap-2 rounded-xl border border-pink-200 bg-pink-50 px-3 py-2.5 text-xs font-semibold text-pink-800 hover:bg-pink-100 dark:border-pink-500/30 dark:bg-pink-500/15 dark:text-pink-200"
                    >
                      <Compass className="h-4 w-4" />
                      <span>{t.trips.sideTripNew}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSubTab('planner')}
                      className="flex w-full items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-200"
                    >
                      <SlidersHorizontal className="h-4 w-4" />
                      <span>{t.trips.plannerShortcut}</span>
                    </button>

                    <button
                      type="button"
                      onClick={openExportModal}
                      className="flex w-full items-center gap-2 rounded-xl bg-indigo-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700"
                    >
                      <Download className="h-4 w-4" />
                      <span>{t.actions.export}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* SUBTAB 2: WHAT-IF DRAFT PLANNER */}
          {subTab === 'planner' && <TripScenarioPlanner trip={trip} />}

          {/* SUBTAB 3: PRE-TRIP & RECURRING BILLS */}
          {subTab === 'prefixed' && (
            <div role="tabpanel" aria-labelledby="trip-tab-prefixed" className="space-y-5">
              <section className="rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-[#131924]">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                      <Plane className="h-4 w-4 text-sky-500" />
                      <span>{t.trips.preTripSection}</span>
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {t.trips.beforeStartDate} {trip.startDate} •{' '}
                      <span className="tabular-nums font-bold">
                        {formatCurrency(metrics.preTripSpentThb, 'THB')}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      openQuickAdd({
                        type: 'expense',
                        currency: 'THB',
                        tripId: trip.id,
                        categoryId: 'cat_flights',
                        transactionDate: addDaysIso(trip.startDate, -14),
                        tags: ['PreTripFlight'],
                        reimbursementStatus: 'claimable',
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t.actions.addBackdated}</span>
                  </button>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {preTripExpenses.length === 0 ? (
                    <div className="py-6 text-center text-xs text-slate-400">
                      {t.common.noData}
                    </div>
                  ) : (
                    preTripExpenses.map((tx) => {
                      const cat = tx.categoryId ? catMap.get(tx.categoryId) : undefined;
                      const dual = formatDualCurrency(
                        tx.amount,
                        tx.currency,
                        tx.thbAmount,
                        tx.fxRate,
                      );
                      return (
                        <button
                          key={tx.id}
                          type="button"
                          onClick={() => {
                            setSelectedTransactionId(tx.id);
                            setActiveTab('receipts');
                          }}
                          className="flex w-full items-center justify-between py-2.5 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              {tx.voucherCode && (
                                <span className="tabular-nums rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 dark:bg-sky-500/20 dark:text-sky-300">
                                  {tx.voucherCode}
                                </span>
                              )}
                              <span className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
                                {tx.merchant}
                              </span>
                            </div>
                            <div className="tabular-nums mt-0.5 text-[11px] text-slate-500">
                              {t.receipts.receiptDatePrefix}: {tx.receiptDate} •{' '}
                              {settings.language === 'th' ? cat?.nameTh : cat?.nameEn}
                            </div>
                          </div>
                          <div className="tabular-nums text-right">
                            <div className="text-xs font-bold text-slate-900 dark:text-white">
                              {dual.primary}
                            </div>
                            <div className="text-[11px] text-slate-400">{dual.secondary}</div>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </section>

              {/* Dynamic Dormitory Tracker (shown when trip includes Dormitory Rent budget) */}
              {dormSchedule.length > 0 && (
                <section className="rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-[#131924]">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                      <Building2 className="h-4 w-4 text-indigo-500" />
                      <span>
                        {t.trips.dormTrackerDynamic} ({dormSchedule.length} {t.trips.monthLabel})
                      </span>
                    </h3>
                    <button
                      type="button"
                      onClick={() => void handleExportCalendarIcs()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-200"
                    >
                      <Calendar className="h-3.5 w-3.5" />
                      <span>{t.trips.exportCalendarIcs}</span>
                    </button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {dormSchedule.map((m) => (
                      <div
                        key={m.monthKey}
                        className={`rounded-2xl border p-3.5 ${
                          m.paidTx
                            ? 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-500/30 dark:bg-emerald-500/10'
                            : 'border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/60'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="tabular-nums text-xs font-bold text-slate-800 dark:text-slate-100">
                            {m.label}
                          </span>
                          {m.paidTx ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                              <CheckCircle2 className="h-3 w-3" />
                              {t.trips.paid}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                              <Clock className="h-3 w-3" />
                              {t.trips.unpaid}
                            </span>
                          )}
                        </div>
                        <div className="tabular-nums mt-2 text-base font-bold text-slate-900 dark:text-white">
                          {formatCurrency(m.paidTx?.amount ?? m.monthlyAmt, trip.targetCurrency)}
                        </div>
                        {m.paidTx ? (
                          <div className="tabular-nums mt-1 text-[11px] text-emerald-700 dark:text-emerald-300">
                            {m.paidTx.voucherCode} • {m.paidTx.receiptDate}
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              openQuickAdd({
                                type: 'expense',
                                amount: m.monthlyAmt,
                                currency: trip.targetCurrency,
                                transactionDate: m.dueDate,
                                receiptDate: m.dueDate,
                                tripId: trip.id,
                                categoryId: 'cat_dorm_rent',
                                merchant: 'Dormitory Rent',
                                note: `Dorm Rent ${m.monthKey}`,
                                reimbursementStatus: 'claimable',
                              })
                            }
                            className="mt-2.5 w-full rounded-xl bg-indigo-600 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-700"
                          >
                            {t.home.payAndAttach}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Current Month All Recurring Bills Checklist */}
              {recurringSchedule && recurringSchedule.currentMonthItems.length > 0 && (
                <section className="rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-[#131924]">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                      <Clock className="h-4 w-4 text-emerald-500" />
                      <span>
                        {t.trips.recurringSection} ({recurringSchedule.currentMonthItems[0]?.monthKey})
                      </span>
                    </h3>
                    {dormSchedule.length === 0 && (
                      <button
                        type="button"
                        onClick={() => void handleExportCalendarIcs()}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-200"
                      >
                        <Calendar className="h-3.5 w-3.5" />
                        <span>{t.trips.exportCalendarIcs}</span>
                      </button>
                    )}
                  </div>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {recurringSchedule.currentMonthItems.map((bill) => {
                      const catTitle =
                        settings.language === 'th' ? bill.categoryNameTh : bill.categoryNameEn;
                      return (
                        <div
                          key={`${bill.budgetId}_${bill.monthKey}`}
                          className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/60"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                                {catTitle}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  bill.status === 'paid'
                                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                                    : bill.status === 'overdue'
                                      ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                                      : bill.status === 'due_soon'
                                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                                        : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                }`}
                              >
                                {bill.status === 'paid'
                                  ? t.trips.paid
                                  : bill.status === 'overdue'
                                    ? t.home.overdueBadge
                                    : bill.status === 'due_soon'
                                      ? t.home.dueSoonBadge
                                      : t.trips.unpaid}
                              </span>
                            </div>
                            <div className="tabular-nums mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                              {bill.dueDate} •{' '}
                              {formatCurrency(bill.paidTx?.amount ?? bill.expectedAmount, bill.currency)}
                            </div>
                          </div>

                          {!bill.paidTx ? (
                            <button
                              type="button"
                              onClick={() =>
                                openQuickAdd({
                                  type: 'expense',
                                  amount: bill.expectedAmount,
                                  currency: bill.currency,
                                  transactionDate: bill.dueDate,
                                  receiptDate: bill.dueDate,
                                  tripId: trip.id,
                                  categoryId: bill.categoryId,
                                  merchant: catTitle,
                                  reimbursementStatus: bill.defaultReimbursable
                                    ? 'claimable'
                                    : 'personal',
                                })
                              }
                              className="shrink-0 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-700"
                            >
                              {t.home.payAndAttach}
                            </button>
                          ) : (
                            <span className="tabular-nums text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                              {bill.paidTx.voucherCode || t.trips.paid}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>
          )}

          {/* SUBTAB 3: BUDGET ENVELOPES + RECURRING SETTINGS + ADD CATEGORY */}
          {subTab === 'budgets' && (
            <div role="tabpanel" aria-labelledby="trip-tab-budgets" className="space-y-4">
              {availableBudgetCategories.length > 0 && (
                <form
                  onSubmit={(e) => void handleAddBudgetCategory(e)}
                  className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-[#131924]"
                >
                  <select
                    aria-label={t.trips.addBudgetCategory}
                    value={newBudgetCatId}
                    onChange={(e) => setNewBudgetCatId(e.target.value)}
                    className="flex-1 min-w-[180px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900"
                  >
                    {availableBudgetCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {settings.language === 'th' ? c.nameTh : c.nameEn}
                      </option>
                    ))}
                  </select>
                  <div className="flex items-center gap-1">
                    <span className="text-xs font-bold text-slate-400">{curSym}</span>
                    <input
                      type="number"
                      min="0"
                      value={newBudgetTarget}
                      onChange={(e) => setNewBudgetTarget(e.target.value)}
                      placeholder={t.trips.budgetTargetLabel}
                      className="tabular-nums w-28 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-right text-xs font-bold dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t.trips.addBudgetCategory}</span>
                  </button>
                </form>
              )}

              <div className="grid gap-3 md:grid-cols-2">
                {budgets.map((b) => {
                  const cat = catMap.get(b.categoryId);
                  const spentTarget = tripExpenses
                    .filter((tx) => tx.categoryId === b.categoryId)
                    .reduce(
                      (acc, tx) =>
                        acc +
                        convertCurrency(tx.amount, tx.currency, trip.targetCurrency, tx.fxRate),
                      0,
                    );
                  const pct =
                    b.budgetAmountTarget > 0
                      ? Math.round((spentTarget / b.budgetAmountTarget) * 100)
                      : 0;
                  return (
                    <div
                      key={b.id}
                      className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-[#131924]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white"
                            style={{ backgroundColor: cat?.color ?? '#4F46E5' }}
                          >
                            <CategoryIcon name={cat?.icon} className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-xs font-bold text-slate-900 dark:text-white">
                              {settings.language === 'th' ? cat?.nameTh : cat?.nameEn}
                            </div>
                            <div className="tabular-nums text-[11px] text-slate-500">
                              {t.trips.spentLabel}:{' '}
                              {formatCurrency(Math.round(spentTarget), trip.targetCurrency)} ({pct}
                              %)
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span className="text-xs text-slate-400">{curSym}</span>
                          <input
                            type="number"
                            aria-label={t.trips.budgetTargetLabel}
                            value={b.budgetAmountTarget}
                            onChange={(e) =>
                              void handleBudgetUpdate(b, {
                                budgetAmountTarget: Math.max(0, Number(e.target.value)),
                              })
                            }
                            className="tabular-nums w-24 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-right text-xs font-bold text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                          <button
                            type="button"
                            onClick={() => void handleDeleteBudgetCategory(b.id)}
                            aria-label="Remove budget category"
                            className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-500 dark:hover:bg-rose-500/15"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className={`h-full rounded-full ${
                            pct > 100
                              ? 'bg-rose-500'
                              : pct > 80
                                ? 'bg-amber-500'
                                : 'bg-indigo-500'
                          }`}
                          style={{ width: `${Math.min(100, pct)}%` }}
                        />
                      </div>
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] dark:border-slate-800">
                        <label className="flex cursor-pointer items-center gap-1.5 font-semibold text-slate-600 dark:text-slate-300">
                          <input
                            type="checkbox"
                            checked={b.isRecurring}
                            onChange={(e) =>
                              void handleBudgetUpdate(b, {
                                isRecurring: e.target.checked,
                                dueDay: b.dueDay ?? 25,
                                monthlyAmountTarget:
                                  b.monthlyAmountTarget ??
                                  Math.round(b.budgetAmountTarget / Math.max(1, Math.round((metrics?.totalDays ?? 30) / 30))),
                              })
                            }
                          />
                          <span>{t.trips.isRecurringLabel}</span>
                        </label>

                        {b.isRecurring && (
                          <div className="flex items-center gap-2">
                            <label className="flex items-center gap-1 text-slate-500">
                              <span>{t.trips.dueDayLabel}</span>
                              <input
                                type="number"
                                min="1"
                                max="31"
                                value={b.dueDay ?? 25}
                                onChange={(e) =>
                                  void handleBudgetUpdate(b, {
                                    dueDay: Math.min(31, Math.max(1, Number(e.target.value) || 1)),
                                  })
                                }
                                className="tabular-nums w-12 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-center font-bold text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              />
                            </label>
                            <label className="flex items-center gap-1 text-slate-500">
                              <span>{curSym}</span>
                              <input
                                type="number"
                                min="0"
                                value={b.monthlyAmountTarget ?? 0}
                                onChange={(e) =>
                                  void handleBudgetUpdate(b, {
                                    monthlyAmountTarget: Math.max(0, Number(e.target.value)),
                                  })
                                }
                                className="tabular-nums w-20 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-right font-bold text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              />
                            </label>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* SUBTAB 4: USER-MANAGED SIDE-TRIPS WITH CUSTOM DATES */}
          {subTab === 'sidetrips' && (
            <div role="tabpanel" aria-labelledby="trip-tab-sidetrips" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {t.trips.sideTripsHeading}
                </div>
                <button
                  type="button"
                  onClick={openNewSideTripModal}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-pink-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-pink-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t.trips.sideTripNew}</span>
                </button>
              </div>

              {savedSideTrips.length === 0 && adHocSideTrips.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-[#131924]">
                  {t.trips.sideTripsEmpty}
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {savedSideTrips.map((st) => {
                    const matchedTxs = tripExpenses.filter((tx) =>
                      (tx.tags ?? []).some(
                        (tg) => tg.replace(/^#/, '').toLowerCase() === st.tag.toLowerCase(),
                      ),
                    );
                    const spentTarget = Math.round(
                      matchedTxs.reduce(
                        (sum, tx) =>
                          sum +
                          convertCurrency(tx.amount, tx.currency, trip.targetCurrency, tx.fxRate),
                        0,
                      ),
                    );
                    const spentThb = matchedTxs.reduce((sum, tx) => sum + tx.thbAmount, 0);
                    const stDays = Math.max(1, daysBetweenInclusive(st.startDate, st.endDate));
                    const pct =
                      st.budgetTarget && st.budgetTarget > 0
                        ? Math.round((spentTarget / st.budgetTarget) * 100)
                        : 0;
                    const defaultLogDate =
                      todayStr >= st.startDate && todayStr <= st.endDate ? todayStr : st.startDate;

                    return (
                      <div
                        key={st.id}
                        className="flex flex-col justify-between rounded-2xl border border-pink-200/90 bg-white p-4 dark:border-pink-500/30 dark:bg-[#131924]"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate text-sm font-bold text-slate-900 dark:text-white">
                                {st.name}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                <span className="rounded-full bg-pink-50 px-2 py-0.5 text-[11px] font-bold text-pink-700 dark:bg-pink-500/20 dark:text-pink-300">
                                  #{st.tag}
                                </span>
                                {st.destination && (
                                  <span className="truncate text-[11px] text-slate-500">
                                    • {st.destination}
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditSideTripModal(st)}
                                aria-label={t.trips.sideTripEdit}
                                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-slate-800"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteSideTrip(st.id)}
                                aria-label="Delete side-trip"
                                className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-500 dark:hover:bg-rose-500/15"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="tabular-nums mt-2 flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            <span>
                              {st.startDate} → {st.endDate}
                            </span>
                            <span>
                              {stDays} {t.common.days} • {matchedTxs.length} {t.common.items}
                            </span>
                          </div>

                          <div className="tabular-nums mt-2.5 text-lg font-bold text-slate-900 dark:text-white">
                            {formatCurrency(spentTarget, trip.targetCurrency)}{' '}
                            {st.budgetTarget && st.budgetTarget > 0 && (
                              <span className="text-xs font-medium text-slate-400">
                                / {formatCurrency(st.budgetTarget, trip.targetCurrency)}
                              </span>
                            )}
                          </div>
                          <div className="tabular-nums text-[11px] text-slate-400">
                            ≈ {formatCurrency(spentThb, 'THB')}
                          </div>

                          {st.budgetTarget && st.budgetTarget > 0 && (
                            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                              <div
                                className={`h-full rounded-full ${
                                  pct > 100
                                    ? 'bg-rose-500'
                                    : pct > 80
                                      ? 'bg-amber-500'
                                      : 'bg-pink-500'
                                }`}
                                style={{ width: `${Math.min(100, pct)}%` }}
                              />
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            openQuickAdd({
                              type: 'expense',
                              currency: trip.targetCurrency,
                              tripId: trip.id,
                              categoryId: 'cat_sightseeing',
                              transactionDate: defaultLogDate,
                              receiptDate: defaultLogDate,
                              tags: [st.tag],
                              reimbursementStatus: 'personal',
                            })
                          }
                          className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl bg-pink-50 py-1.5 text-xs font-semibold text-pink-700 hover:bg-pink-100 dark:bg-pink-500/15 dark:text-pink-200"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>{t.trips.sideTripLogExpense}</span>
                        </button>
                      </div>
                    );
                  })}

                  {adHocSideTrips.map((st) => (
                    <div
                      key={st.tag}
                      className="rounded-2xl border border-pink-200/60 bg-white p-4 dark:border-pink-500/20 dark:bg-[#131924]"
                    >
                      <div className="flex items-center justify-between">
                        <span className="rounded-full bg-pink-50 px-2.5 py-0.5 text-xs font-bold text-pink-700 dark:bg-pink-500/20 dark:text-pink-300">
                          {st.tag}
                        </span>
                        <span className="tabular-nums text-[11px] text-slate-400">
                          {st.count} {t.common.items}
                        </span>
                      </div>
                      <div className="tabular-nums mt-3 text-xl font-bold text-slate-900 dark:text-white">
                        {formatCurrency(st.targetAmount, trip.targetCurrency)}
                      </div>
                      <div className="tabular-nums text-xs text-slate-500">
                        {formatCurrency(st.thbAmount, 'THB')} • {st.firstDate}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {sideTripExpenses.length > 0 && (
                <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white dark:border-slate-800 dark:bg-[#131924]">
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {sideTripExpenses.map((tx) => {
                      const dual = formatDualCurrency(
                        tx.amount,
                        tx.currency,
                        tx.thbAmount,
                        tx.fxRate,
                      );
                      return (
                        <button
                          key={tx.id}
                          type="button"
                          onClick={() => {
                            setSelectedTransactionId(tx.id);
                            setActiveTab('receipts');
                          }}
                          className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40"
                        >
                          <div>
                            <div className="text-xs font-bold text-slate-900 dark:text-white">
                              {tx.merchant}
                            </div>
                            <div className="tabular-nums text-[11px] text-slate-500">
                              {tx.receiptDate} • {(tx.tags ?? []).map((x) => `#${x}`).join(' ')}
                            </div>
                          </div>
                          <div className="tabular-nums text-right">
                            <div className="text-xs font-bold">{dual.primary}</div>
                            <div className="text-[11px] text-slate-400">{dual.secondary}</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* SUBTAB 5: FUNDING & SCHOLARSHIP CLAIMS */}
          {subTab === 'funding' && (
            <div role="tabpanel" aria-labelledby="trip-tab-funding" className="grid gap-4 lg:grid-cols-2">
              <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-[#131924]">
                <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                  <Wallet className="h-4 w-4 text-emerald-500" />
                  <span>{t.trips.fundingSources}</span>
                </h3>
                <div className="space-y-2">
                  {trip.fundingSources.map((fs) => (
                    <div
                      key={fs.id}
                      className="flex items-center justify-between rounded-xl border border-slate-200/70 bg-slate-50/70 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-900/50"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-slate-900 dark:text-white">
                          {fs.name}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {t.trips.fundingTypes[fs.type]}
                        </div>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <div className="tabular-nums text-right">
                          <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                            {formatCurrency(fs.amount, fs.currency)}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {formatCurrency(fs.thbAmount, 'THB')}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteFunding(fs.id)}
                          className="rounded p-1 text-slate-400 hover:text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <form
                  onSubmit={(e) => void handleAddFunding(e)}
                  className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 dark:border-slate-800"
                >
                  <input
                    type="text"
                    value={fundName}
                    onChange={(e) => setFundName(e.target.value)}
                    placeholder={t.trips.addFunding}
                    className="col-span-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900"
                  />
                  <select
                    value={fundType}
                    onChange={(e) => setFundType(e.target.value as FundingSource['type'])}
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                  >
                    <option value="scholarship">{t.trips.fundingTypes.scholarship}</option>
                    <option value="stipend">{t.trips.fundingTypes.stipend}</option>
                    <option value="personal">{t.trips.fundingTypes.personal}</option>
                    <option value="family">{t.trips.fundingTypes.family}</option>
                  </select>
                  <div className="flex gap-1">
                    <input
                      type="number"
                      value={fundAmt}
                      onChange={(e) => setFundAmt(e.target.value)}
                      placeholder={t.trips.amountPlaceholder}
                      className="tabular-nums w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none dark:border-slate-700 dark:bg-slate-900"
                    />
                    <select
                      value={fundCur}
                      onChange={(e) => setFundCur(e.target.value as 'THB' | 'JPY')}
                      className="rounded-xl border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                    >
                      <option value="THB">THB</option>
                      <option value="JPY">JPY</option>
                    </select>
                  </div>
                  <button
                    type="submit"
                    className="col-span-2 rounded-xl bg-emerald-600 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    + {t.trips.addFunding}
                  </button>
                </form>
              </div>

              <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-[#131924]">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {t.trips.claimSummary}
                </h3>
                <div className="space-y-2.5 text-xs">
                  <div className="flex justify-between rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-slate-900">
                    <span>{t.statuses.claimable}</span>
                    <span className="tabular-nums font-bold text-amber-600">
                      {formatCurrency(metrics.claimableTotalThb, 'THB')}
                    </span>
                  </div>
                  <div className="flex justify-between rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-slate-900">
                    <span>{t.statuses.submitted}</span>
                    <span className="tabular-nums font-bold text-indigo-600">
                      {formatCurrency(metrics.submittedTotalThb, 'THB')}
                    </span>
                  </div>
                  <div className="flex justify-between rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-slate-900">
                    <span>{t.statuses.reimbursed}</span>
                    <span className="tabular-nums font-bold text-emerald-600">
                      {formatCurrency(metrics.reimbursedTotalThb, 'THB')}
                    </span>
                  </div>
                  <div className="flex justify-between rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-3 dark:border-indigo-500/30 dark:bg-indigo-500/15">
                    <span className="font-bold text-indigo-950 dark:text-indigo-200">
                      {t.trips.netOutOfPocket}
                    </span>
                    <span className="tabular-nums text-sm font-bold text-indigo-700 dark:text-indigo-300">
                      {formatCurrency(metrics.netOutOfPocketThb, 'THB')}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={openExportModal}
                  className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  <Download className="h-4 w-4" />
                  <span>{t.actions.export}</span>
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* CREATE / EDIT TRIP DIALOG WITH FULL CUSTOM DATE CONTROL */}
      <AppDialog
        open={tripModalMode !== null}
        onClose={() => setTripModalMode(null)}
        title={tripModalMode === 'edit' ? t.trips.editTrip : t.trips.newTrip}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={(e) => void handleSaveTripForm(e)} className="space-y-3 p-5">
          {tripModalMode === 'create' && (
            <div>
              <div className="mb-1 text-[11px] font-semibold text-slate-500">
                {t.trips.templateLabel}
              </div>
              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1 dark:bg-slate-800/80">
                <button
                  type="button"
                  onClick={() => applyTemplateDefaults('custom')}
                  className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold transition ${
                    formTemplate === 'custom'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {t.trips.templateCustom}
                </button>
                <button
                  type="button"
                  onClick={() => applyTemplateDefaults('japan_internship')}
                  className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold transition ${
                    formTemplate === 'japan_internship'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {t.trips.templateJapan}
                </button>
              </div>
            </div>
          )}

          <div>
            <label htmlFor="trip-form-name" className="mb-1 block text-xs font-semibold">
              {settings.language === 'th' ? 'ชื่อทริป / โครงการ' : 'Trip Name'}
            </label>
            <input
              id="trip-form-name"
              type="text"
              required
              minLength={2}
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              placeholder={
                settings.language === 'th'
                  ? 'เช่น ทริปเชียงใหม่, ทริปโอซาก้า 5 วัน, ฝึกงานญี่ปุ่น'
                  : 'e.g. Osaka 5-Day Vacation, Chiang Mai Weekend...'
              }
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900"
            />
            <div className="tl-field-error">
              <span role="img" aria-label="Error">❌</span>{' '}
              {settings.language === 'th'
                ? 'กรุณาระบุชื่อทริปอย่างน้อย 2 ตัวอักษร'
                : 'Enter a trip name (at least 2 characters).'}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-semibold">
                {settings.language === 'th' ? 'เมือง / ประเทศ' : 'Destination'}
              </label>
              <input
                type="text"
                value={formDest}
                onChange={(e) => setFormDest(e.target.value)}
                placeholder={
                  settings.language === 'th' ? 'เช่น Osaka, Japan' : 'e.g. Osaka, Japan'
                }
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">
                {settings.language === 'th' ? 'คำนำหน้ารหัสใบเสร็จ' : 'Voucher Prefix'}
              </label>
              <input
                type="text"
                value={formPrefix}
                onChange={(e) => setFormPrefix(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold uppercase dark:border-slate-700 dark:bg-slate-900"
              />
            </div>

            <div>
              <label htmlFor="trip-form-start" className="mb-1 block text-xs font-semibold">
                {settings.language === 'th' ? 'วันเริ่มทริป' : 'Start Date'}
              </label>
              <input
                id="trip-form-start"
                type="date"
                required
                value={formStart}
                onChange={(e) => {
                  const nextStart = e.target.value;
                  setFormStart(nextStart);
                  if (nextStart && formEnd && nextStart > formEnd) {
                    setFormEnd(nextStart);
                  }
                }}
                className="tabular-nums w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900"
              />
              <div className="tl-field-error">
                <span role="img" aria-label="Error">❌</span>{' '}
                {settings.language === 'th' ? 'กรุณาเลือกวันเริ่มทริป' : 'Select a start date.'}
              </div>
            </div>

            <div>
              <label htmlFor="trip-form-end" className="mb-1 block text-xs font-semibold">
                {settings.language === 'th' ? 'วันจบทริป' : 'End Date'}
              </label>
              <input
                id="trip-form-end"
                type="date"
                required
                min={formStart}
                value={formEnd}
                onChange={(e) => setFormEnd(e.target.value)}
                className="tabular-nums w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900"
              />
              <div className="tl-field-error">
                <span role="img" aria-label="Error">❌</span>{' '}
                {settings.language === 'th'
                  ? 'วันจบทริปต้องไม่น้อยกว่าวันเริ่มทริป'
                  : 'End date must be on or after start date.'}
              </div>
            </div>
          </div>

          {/* Live Duration + Quick Duration Presets */}
          <div className="rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-900/60">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-600 dark:text-slate-300">
                {t.trips.durationLabel}
              </span>
              <span className="tabular-nums font-bold text-indigo-600 dark:text-indigo-400">
                {daysBetweenInclusive(formStart, formEnd)} {t.common.days}
              </span>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              <span className="text-[10px] text-slate-400">{t.trips.quickDurations}:</span>
              {TRIP_DURATION_PRESETS.map((d) => {
                const active = daysBetweenInclusive(formStart, formEnd) === d;
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setFormEnd(addDaysIso(formStart, d - 1))}
                    className={`tabular-nums rounded-full px-2 py-0.5 text-[10px] font-bold transition ${
                      active
                        ? 'bg-indigo-600 text-white'
                        : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-indigo-50 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700'
                    }`}
                  >
                    {d} {t.common.days}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-semibold">
                {t.trips.currencyLabel}
              </label>
              <select
                value={formCurrency}
                onChange={(e) => setFormCurrency(e.target.value as CurrencyCode)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900"
              >
                <option value="JPY">JPY (¥)</option>
                <option value="THB">THB (฿)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">
                {t.trips.statusLabel}
              </label>
              <select
                value={formStatus}
                onChange={(e) => setFormStatus(e.target.value as Trip['status'])}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900"
              >
                <option value="active">{t.trips.statusActive}</option>
                <option value="upcoming">{t.trips.statusUpcoming}</option>
                <option value="completed">{t.trips.statusCompleted}</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">
                {t.trips.budgetTargetLabel} ({formCurSym})
              </label>
              <input
                type="number"
                min="0"
                value={formBudget}
                onChange={(e) => setFormBudget(e.target.value)}
                className="tabular-nums w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">
                {settings.language === 'th' ? 'เรทเริ่มต้น (1¥=฿)' : 'Default FX (1¥=฿)'}
              </label>
              <input
                type="number"
                step="0.0001"
                value={formFxRate}
                onChange={(e) => setFormFxRate(e.target.value)}
                className="tabular-nums w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">{t.trips.notesLabel}</label>
            <input
              type="text"
              value={formNotes}
              onChange={(e) => setFormNotes(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {tripModalMode === 'edit' && trip && (
              <button
                type="button"
                onClick={() => void handleDeleteCurrentTrip()}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-semibold transition ${
                  confirmDeleteTrip
                    ? 'bg-rose-600 text-white hover:bg-rose-700'
                    : 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300'
                }`}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>
                  {confirmDeleteTrip ? t.trips.deleteTripConfirm : t.trips.deleteTripBtn}
                </span>
              </button>
            )}
            <button
              type="submit"
              className="min-h-[46px] flex-1 rounded-xl bg-indigo-600 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              {tripModalMode === 'edit' ? t.actions.save : t.trips.createTripBtn}
            </button>
          </div>
        </form>
      </AppDialog>

      {/* CREATE / EDIT SIDE-TRIP PLAN DIALOG */}
      <AppDialog
        open={sideModalMode !== null}
        onClose={() => setSideModalMode(null)}
        title={sideModalMode === 'edit' ? t.trips.sideTripEdit : t.trips.sideTripNew}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={(e) => void handleSaveSideTrip(e)} className="space-y-3 p-5">
          <div>
            <label htmlFor="sidetrip-name" className="mb-1 block text-xs font-semibold">
              {t.trips.sideTripName}
            </label>
            <input
              id="sidetrip-name"
              type="text"
              required
              minLength={2}
              value={stName}
              onChange={(e) => setStName(e.target.value)}
              placeholder="เช่น ทริปฟูจิ, Osaka Weekend"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold outline-none focus:border-pink-500 dark:border-slate-700 dark:bg-slate-900"
            />
            <div className="tl-field-error">
              <span role="img" aria-label="Error">❌</span>{' '}
              {settings.language === 'th'
                ? 'กรุณาระบุชื่อทริปย่อย'
                : 'Enter a side-trip name.'}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-semibold">{t.trips.sideTripTag}</label>
              <input
                type="text"
                value={stTag}
                onChange={(e) => setStTag(e.target.value)}
                placeholder="MtFujiTrip"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">{t.trips.sideTripDest}</label>
              <input
                type="text"
                value={stDest}
                onChange={(e) => setStDest(e.target.value)}
                placeholder="Kawaguchiko"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <div>
              <label htmlFor="sidetrip-start" className="mb-1 block text-xs font-semibold">
                {t.trips.sideTripStart}
              </label>
              <input
                id="sidetrip-start"
                type="date"
                required
                value={stStart}
                onChange={(e) => {
                  const next = e.target.value;
                  setStStart(next);
                  if (next && stEnd && next > stEnd) setStEnd(next);
                }}
                className="tabular-nums w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <div>
              <label htmlFor="sidetrip-end" className="mb-1 block text-xs font-semibold">
                {t.trips.sideTripEnd}
              </label>
              <input
                id="sidetrip-end"
                type="date"
                required
                min={stStart}
                value={stEnd}
                onChange={(e) => setStEnd(e.target.value)}
                className="tabular-nums w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-pink-50/70 px-3 py-2 dark:bg-pink-500/10">
            <span className="tabular-nums text-xs font-bold text-pink-700 dark:text-pink-300">
              {daysBetweenInclusive(stStart, stEnd)} {t.common.days}
            </span>
            <div className="flex flex-wrap gap-1">
              {SIDETRIP_DURATION_PRESETS.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setStEnd(d === 1 ? stStart : addDaysIso(stStart, d - 1))}
                  className={`tabular-nums rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    daysBetweenInclusive(stStart, stEnd) === d
                      ? 'bg-pink-600 text-white'
                      : 'bg-white text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {d} {t.common.days}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">
              {t.trips.sideTripBudget} ({curSym})
            </label>
            <input
              type="number"
              min="0"
              value={stBudget}
              onChange={(e) => setStBudget(e.target.value)}
              placeholder="25000"
              className="tabular-nums w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold dark:border-slate-700 dark:bg-slate-900"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">{t.quickAdd.note}</label>
            <input
              type="text"
              value={stNote}
              onChange={(e) => setStNote(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
          </div>

          <button
            type="submit"
            className="min-h-[46px] w-full rounded-xl bg-pink-600 py-2.5 text-xs font-semibold text-white hover:bg-pink-700"
          >
            {t.actions.save}
          </button>
        </form>
      </AppDialog>
    </div>
  );
};
