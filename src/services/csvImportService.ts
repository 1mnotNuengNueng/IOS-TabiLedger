import type { Category, CurrencyCode, Transaction } from '../types/models';
import { addDaysIso } from './analyticsService';
import { roundMoney, toThb } from './fxService';

export interface CsvColumnMapping {
  dateCol: number;
  merchantCol: number;
  amountCol: number;
  currencyCol: number;
  thbAmountCol: number;
}

export interface ParsedCsvRow {
  rowIndex: number;
  date: string;
  merchant: string;
  amount: number;
  currency: CurrencyCode;
  fxRate: number;
  thbAmount: number;
  type: 'expense' | 'income';
  suggestedCategoryId: string;
  isClaimable: boolean;
  duplicateOf?: {
    id: string;
    merchant: string;
    date: string;
    amount: number;
    currency: CurrencyCode;
  };
  selected: boolean;
  rawLine: string;
}

export function parseCsvText(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i += 1;
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField.trim());
    if (currentRow.some((cell) => cell.length > 0)) {
      rows.push(currentRow);
    }
  }

  return rows;
}

export function detectCsvColumns(headers: string[]): CsvColumnMapping {
  const lower = headers.map((h) => h.trim().toLowerCase());

  const findIndex = (patterns: RegExp[]): number =>
    lower.findIndex((h) => patterns.some((p) => p.test(h)));

  const dateCol = findIndex([/date/, /วันที่/, /posted/, /time/]);
  const merchantCol = findIndex([
    /merchant/,
    /description/,
    /detail/,
    /title/,
    /ร้าน/,
    /รายการ/,
    /payee/,
  ]);
  const thbAmountCol = findIndex([/thb/, /local\s*amount/, /baht/, /บาท/, /settled/]);
  const amountCol = findIndex([
    /foreign\s*amount/,
    /billing\s*amount/,
    /orig.*amount/,
    /^amount$/,
    /amount/,
    /จำนวนเงิน/,
    /ยอดเงิน/,
  ]);
  const currencyCol = findIndex([/currency/, /ccy/, /สกุลเงิน/]);

  return {
    dateCol: dateCol >= 0 ? dateCol : 0,
    merchantCol: merchantCol >= 0 ? merchantCol : Math.min(1, Math.max(0, lower.length - 1)),
    amountCol: amountCol >= 0 ? amountCol : Math.min(2, Math.max(0, lower.length - 1)),
    currencyCol,
    thbAmountCol,
  };
}

export function normalizeCsvDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // ISO YYYY-MM-DD or YYYY/MM/DD (with optional timestamp)
  const iso = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) {
    let y = Number.parseInt(iso[1], 10);
    if (y >= 2400) y -= 543;
    const m = iso[2].padStart(2, '0');
    const d = iso[3].padStart(2, '0');
    if (Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31) {
      return `${y}-${m}-${d}`;
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY (including Thai BE 25xx)
  const dmy = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmy) {
    const d = dmy[1].padStart(2, '0');
    const m = dmy[2].padStart(2, '0');
    let y = Number.parseInt(dmy[3], 10);
    if (y >= 2400) y -= 543;
    if (Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31) {
      return `${y}-${m}-${d}`;
    }
  }

  return null;
}

export function guessCategoryFromMerchant(
  merchant: string,
  categories: Category[],
): string {
  const q = merchant.toLowerCase();
  const expenseCats = categories.filter((c) => c.type === 'expense');
  const hasCat = (id: string) => expenseCats.some((c) => c.id === id);

  let target = 'cat_food';
  if (/shinkansen|kyoto|osaka|fuji|disney|usj|museum|temple|shrine/.test(q)) {
    target = 'cat_sightseeing';
  } else if (/hotel|hostel|apa |toyoko|airbnb|booking\.com|agoda/.test(q)) {
    target = 'cat_sidetrip_hotel';
  } else if (/ana|jal|airasia|zipair|peach|thai airways|flight/.test(q)) {
    target = 'cat_flights';
  } else if (/dorm|residence|sakura house|oakhouse|leopalace|rent/.test(q)) {
    target = 'cat_dorm_rent';
  } else if (/tepco|tokyo gas|water|electric|utility/.test(q)) {
    target = 'cat_utilities';
  } else if (/iijmio|biccamera sim|sakura mobile|mobal|softbank|docomo|rakuten mobile|wifi/.test(q)) {
    target = 'cat_sim_wifi';
  } else if (/matsumoto|welcia|pharmacy|clinic|hospital|drug/.test(q)) {
    target = 'cat_health';
  } else if (/nitori|daiso|seria|muji|don quijote|donki|uniqlo|gu |ikea/.test(q)) {
    target = 'cat_essentials';
  } else if (/suica|pasmo|icoca|jr |metro|subway|bus|keisei|skyliner|narita express/.test(q)) {
    target = 'cat_transit';
  } else if (
    /7-eleven|lawson|familymart|matsuya|sukiya|yoshinoya|starbucks|cafe|ramen|sushi|mcdonald|saizeriya|aeon|gyomu|coffee/.test(
      q,
    )
  ) {
    target = 'cat_food';
  }

  if (hasCat(target)) return target;
  return expenseCats[0]?.id ?? '';
}

export function matchPossibleDuplicate(
  candidate: {
    date: string;
    amount: number;
    currency: CurrencyCode;
    thbAmount: number;
  },
  existingTransactions: Transaction[],
): ParsedCsvRow['duplicateOf'] | undefined {
  const minDate = addDaysIso(candidate.date, -2);
  const maxDate = addDaysIso(candidate.date, 2);

  for (const tx of existingTransactions) {
    if (tx.type !== 'expense') continue;
    const txInWindow =
      (tx.transactionDate >= minDate && tx.transactionDate <= maxDate) ||
      (tx.receiptDate >= minDate && tx.receiptDate <= maxDate);
    if (!txInWindow) continue;

    const sameCurrencyMatch =
      tx.currency === candidate.currency &&
      Math.abs(tx.amount - candidate.amount) <= Math.max(10, candidate.amount * 0.01);
    const thbMatch =
      Math.abs(tx.thbAmount - candidate.thbAmount) <= Math.max(5, candidate.thbAmount * 0.01);

    if (sameCurrencyMatch || thbMatch) {
      return {
        id: tx.id,
        merchant: tx.merchant,
        date: tx.receiptDate,
        amount: tx.amount,
        currency: tx.currency,
      };
    }
  }

  return undefined;
}

function parseNumericCell(raw: string | undefined): number {
  if (!raw) return Number.NaN;
  const cleaned = raw.replace(/[¥฿,\s]/g, '').replace(/[()]/g, (m) => (m === '(' ? '-' : ''));
  return Number.parseFloat(cleaned);
}

export function parseStatementRows(params: {
  rows: string[][];
  mapping: CsvColumnMapping;
  defaultCurrency: CurrencyCode;
  defaultFxRate: number;
  categories: Category[];
  existingTransactions: Transaction[];
}): ParsedCsvRow[] {
  const { rows, mapping, defaultCurrency, defaultFxRate, categories, existingTransactions } =
    params;
  if (rows.length <= 1) return [];

  const catMap = new Map(categories.map((c) => [c.id, c]));
  const parsed: ParsedCsvRow[] = [];

  for (let i = 1; i < rows.length; i += 1) {
    const cols = rows[i];
    const date = normalizeCsvDate(cols[mapping.dateCol] ?? '');
    if (!date) continue;

    const merchant = (cols[mapping.merchantCol] ?? '').trim() || `Card Tx #${i}`;
    const rawAmt = parseNumericCell(cols[mapping.amountCol]);
    const rawThb =
      mapping.thbAmountCol >= 0 ? parseNumericCell(cols[mapping.thbAmountCol]) : Number.NaN;

    const absAmt = Number.isFinite(rawAmt) ? Math.abs(rawAmt) : Number.isFinite(rawThb) ? Math.abs(rawThb) : 0;
    if (absAmt <= 0) continue;

    const rawCur =
      mapping.currencyCol >= 0
        ? (cols[mapping.currencyCol] ?? '').trim().toUpperCase()
        : '';
    const currency: CurrencyCode =
      rawCur === 'THB' ? 'THB' : rawCur === 'JPY' ? 'JPY' : defaultCurrency;

    const thbAmount =
      Number.isFinite(rawThb) && Math.abs(rawThb) > 0
        ? roundMoney(Math.abs(rawThb), 2)
        : toThb(absAmt, currency, defaultFxRate);

    const fxRate =
      currency === 'JPY' && absAmt > 0 && Number.isFinite(rawThb) && Math.abs(rawThb) > 0
        ? roundMoney(Math.abs(rawThb) / absAmt, 4)
        : defaultFxRate;

    const suggestedCategoryId = guessCategoryFromMerchant(merchant, categories);
    const cat = catMap.get(suggestedCategoryId);
    const duplicateOf = matchPossibleDuplicate(
      { date, amount: absAmt, currency, thbAmount },
      existingTransactions,
    );

    parsed.push({
      rowIndex: i,
      date,
      merchant,
      amount: currency === 'JPY' ? Math.round(absAmt) : roundMoney(absAmt, 2),
      currency,
      fxRate,
      thbAmount,
      type: 'expense',
      suggestedCategoryId,
      isClaimable: Boolean(cat?.defaultReimbursable),
      duplicateOf,
      selected: !duplicateOf,
      rawLine: cols.join(', '),
    });
  }

  return parsed;
}

export function buildSampleTravelCardCsv(todayStr: string): string {
  const rows = [
    ['Date', 'Merchant / Description', 'Foreign Amount', 'Currency', 'THB Amount'],
    [addDaysIso(todayStr, -1), '7-Eleven つくば店', '-740', 'JPY', '170.20'],
    [addDaysIso(todayStr, -1), 'Matsuya Beef Bowl', '-680', 'JPY', '156.40'],
    [todayStr, 'Lawson Tsukuba Ekimae', '-540', 'JPY', '124.20'],
    [todayStr, 'JR East Tsukuba Express', '-1190', 'JPY', '273.70'],
    [todayStr, 'Matsumoto Kiyoshi Pharmacy', '-2150', 'JPY', '494.50'],
    [todayStr, 'Daiso Tsukuba LALA', '-880', 'JPY', '202.40'],
  ];
  return rows.map((r) => r.join(',')).join('\n');
}
