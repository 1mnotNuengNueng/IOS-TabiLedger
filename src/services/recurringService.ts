import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type {
  AppLanguage,
  Category,
  CurrencyCode,
  Transaction,
  Trip,
  TripBudget,
} from '../types/models';

export type BillStatus = 'paid' | 'overdue' | 'due_soon' | 'upcoming';

export interface MonthlyRecurringItem {
  budgetId: string;
  categoryId: string;
  categoryNameTh: string;
  categoryNameEn: string;
  color: string;
  icon: string;
  monthKey: string;
  monthIndex: number;
  dueDate: string;
  dueDay: number;
  expectedAmount: number;
  currency: CurrencyCode;
  defaultReimbursable: boolean;
  status: BillStatus;
  paidTx?: Transaction;
}

export interface RecurringScheduleSummary {
  items: MonthlyRecurringItem[];
  currentMonthItems: MonthlyRecurringItem[];
  dueAlertItems: MonthlyRecurringItem[];
  remainingFixedTarget: number;
  tripMonthKeys: string[];
}

function parseYearMonth(dateOrYm: string): { year: number; month: number } {
  const [yStr, mStr] = dateOrYm.split('-');
  const year = Number.parseInt(yStr ?? '2026', 10) || 2026;
  const month = Number.parseInt(mStr ?? '1', 10) || 1;
  return { year, month: Math.min(12, Math.max(1, month)) };
}

function daysInUtcMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

function diffDaysInclusive(startStr: string, endStr: string): number {
  const s = new Date(`${startStr}T00:00:00Z`).getTime();
  const e = new Date(`${endStr}T00:00:00Z`).getTime();
  if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return 0;
  return Math.floor((e - s) / 86_400_000) + 1;
}

export function listTripMonthKeys(startDate: string, endDate: string): string[] {
  const start = parseYearMonth(startDate);
  const end = parseYearMonth(endDate);
  const keys: string[] = [];
  let y = start.year;
  let m = start.month;

  for (let i = 0; i < 24; i += 1) {
    keys.push(`${y}-${String(m).padStart(2, '0')}`);
    if (y > end.year || (y === end.year && m >= end.month)) {
      break;
    }
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return keys;
}

export function computeRecurringSchedule(params: {
  trip: Trip;
  budgets: TripBudget[];
  categories: Category[];
  transactions: Transaction[];
  todayStr: string;
}): RecurringScheduleSummary {
  const { trip, budgets, categories, transactions, todayStr } = params;
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const tripMonthKeys = listTripMonthKeys(trip.startDate, trip.endDate);
  const recurringBudgets = budgets.filter(
    (b) => b.tripId === trip.id && b.isRecurring && (b.monthlyAmountTarget ?? 0) > 0,
  );
  const tripExpenses = transactions.filter(
    (tx) => tx.tripId === trip.id && tx.type === 'expense',
  );

  const items: MonthlyRecurringItem[] = [];

  for (const budget of recurringBudgets) {
    const cat = catMap.get(budget.categoryId);
    const requestedDueDay = Math.min(31, Math.max(1, budget.dueDay ?? 25));
    const expectedAmount = Math.round(budget.monthlyAmountTarget ?? 0);

    tripMonthKeys.forEach((monthKey, idx) => {
      const { year, month } = parseYearMonth(monthKey);
      const clampedDay = Math.min(requestedDueDay, daysInUtcMonth(year, month));
      const dueDate = `${monthKey}-${String(clampedDay).padStart(2, '0')}`;

      const paidTx = tripExpenses.find(
        (tx) => tx.categoryId === budget.categoryId && tx.transactionDate.startsWith(monthKey),
      );

      let status: BillStatus;
      if (paidTx) {
        status = 'paid';
      } else if (dueDate < todayStr) {
        status = 'overdue';
      } else if (diffDaysInclusive(todayStr, dueDate) <= 8) {
        status = 'due_soon';
      } else {
        status = 'upcoming';
      }

      items.push({
        budgetId: budget.id,
        categoryId: budget.categoryId,
        categoryNameTh: cat?.nameTh ?? budget.categoryId,
        categoryNameEn: cat?.nameEn ?? budget.categoryId,
        color: cat?.color ?? '#4F46E5',
        icon: cat?.icon ?? 'Building2',
        monthKey,
        monthIndex: idx + 1,
        dueDate,
        dueDay: clampedDay,
        expectedAmount,
        currency: trip.targetCurrency,
        defaultReimbursable: Boolean(cat?.defaultReimbursable),
        status,
        paidTx,
      });
    });
  }

  const todayYm = todayStr.slice(0, 7);
  const activeMonthKey =
    tripMonthKeys.find((k) => k === todayYm) ??
    (todayStr < trip.startDate ? tripMonthKeys[0] : tripMonthKeys[tripMonthKeys.length - 1]) ??
    todayYm;

  const currentMonthItems = items
    .filter((it) => it.monthKey === activeMonthKey)
    .sort((a, b) => a.dueDay - b.dueDay);

  const statusRank: Record<BillStatus, number> = {
    overdue: 0,
    due_soon: 1,
    upcoming: 2,
    paid: 3,
  };

  const dueAlertItems = items
    .filter(
      (it) =>
        it.status !== 'paid' &&
        (it.status === 'overdue' || it.status === 'due_soon' || it.monthKey === activeMonthKey),
    )
    .sort((a, b) => {
      const rankDiff = statusRank[a.status] - statusRank[b.status];
      return rankDiff !== 0 ? rankDiff : a.dueDate.localeCompare(b.dueDate);
    });

  const cutoffMonthKey = todayStr < trip.startDate ? tripMonthKeys[0] ?? todayYm : todayYm;
  const remainingFixedTarget = items
    .filter((it) => it.status !== 'paid' && it.monthKey >= cutoffMonthKey)
    .reduce((sum, it) => sum + it.expectedAmount, 0);

  return {
    items,
    currentMonthItems,
    dueAlertItems,
    remainingFixedTarget,
    tripMonthKeys,
  };
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function nextIsoDayYmd(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}

export function buildRecurringBillsIcs(params: {
  trip: Trip;
  budgets: TripBudget[];
  categories: Category[];
  language: AppLanguage;
}): string {
  const { trip, budgets, categories, language } = params;
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const monthKeys = listTripMonthKeys(trip.startDate, trip.endDate);
  const recurringBudgets = budgets.filter(
    (b) => b.tripId === trip.id && b.isRecurring && (b.monthlyAmountTarget ?? 0) > 0,
  );
  const dtStamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TabiLedger//Japan Internship Recurring Bills//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];

  for (const budget of recurringBudgets) {
    const cat = catMap.get(budget.categoryId);
    const catName =
      language === 'th' ? cat?.nameTh ?? budget.categoryId : cat?.nameEn ?? budget.categoryId;
    const requestedDueDay = Math.min(31, Math.max(1, budget.dueDay ?? 25));
    const expectedAmount = Math.round(budget.monthlyAmountTarget ?? 0);
    const sym = trip.targetCurrency === 'JPY' ? '¥' : '฿';

    for (const monthKey of monthKeys) {
      const { year, month } = parseYearMonth(monthKey);
      const clampedDay = Math.min(requestedDueDay, daysInUtcMonth(year, month));
      const dueDate = `${monthKey}-${String(clampedDay).padStart(2, '0')}`;
      const startYmd = dueDate.replace(/-/g, '');
      const endYmd = nextIsoDayYmd(dueDate);
      const uid = `${trip.id}-${budget.categoryId}-${monthKey}@tabiledger.app`;
      const summary = `[TabiLedger] ${catName} (${sym}${expectedAmount.toLocaleString('en-US')})`;
      const desc =
        language === 'th'
          ? `ครบกำหนดชำระค่าใช้จ่ายประจำของทริป ${trip.name}: ${catName} ประมาณ ${sym}${expectedAmount.toLocaleString('en-US')} — เปิดแอป TabiLedger เพื่อบันทึกและแนบสลิป`
          : `Recurring bill due for ${trip.name}: ${catName} (${sym}${expectedAmount.toLocaleString('en-US')}). Open TabiLedger to pay and attach your slip.`;

      lines.push(
        'BEGIN:VEVENT',
        `UID:${uid}`,
        `DTSTAMP:${dtStamp}`,
        `DTSTART;VALUE=DATE:${startYmd}`,
        `DTEND;VALUE=DATE:${endYmd}`,
        `SUMMARY:${escapeIcsText(summary)}`,
        `DESCRIPTION:${escapeIcsText(desc)}`,
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `DESCRIPTION:${escapeIcsText(summary)}`,
        'TRIGGER:-P2D',
        'END:VALARM',
        'END:VEVENT',
      );
    }
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export async function downloadOrShareIcsFile(
  fileName: string,
  icsContent: string,
): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const bytes = new TextEncoder().encode(icsContent);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    const base64 = btoa(binary);
    const saved = await Filesystem.writeFile({
      path: fileName,
      data: base64,
      directory: Directory.Cache,
    });
    await Share.share({
      title: fileName,
      url: saved.uri,
      dialogTitle: fileName,
    });
    return;
  }

  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
