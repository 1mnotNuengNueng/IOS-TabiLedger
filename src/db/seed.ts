import { db } from './database';
import { estimateDataUrlBytes, generateSampleReceiptDataUrl } from './imageUtils';
import { addDaysIso, getLocalIsoDate } from '../services/analyticsService';
import { DEFAULT_JPY_TO_THB } from '../services/fxService';
import type {
  AppSettings,
  Category,
  CurrencyCode,
  PlannedExpenseItem,
  ReceiptAttachment,
  Transaction,
  Trip,
  TripBudget,
  Wallet,
} from '../types/models';

export const DEFAULT_WALLETS: Wallet[] = [
  {
    id: 'w_thb_cash',
    name: 'เงินสดไทย (THB Cash)',
    type: 'cash',
    currency: 'THB',
    initialBalance: 4500,
    color: '#10B981',
    icon: 'Banknote',
    archived: false,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'w_thb_bank',
    name: 'บัญชีธนาคารไทย (K PLUS / SCB)',
    type: 'bank',
    currency: 'THB',
    initialBalance: 48000,
    color: '#0EA5E9',
    icon: 'Landmark',
    archived: false,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'w_jpy_cash',
    name: 'เงินสดเยน (JPY Cash)',
    type: 'cash',
    currency: 'JPY',
    initialBalance: 35000,
    color: '#F59E0B',
    icon: 'Coins',
    archived: false,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'w_travel_card',
    name: 'Travel Card (YouTrip / Krungthai)',
    type: 'travel_card',
    currency: 'JPY',
    initialBalance: 165000,
    color: '#4F46E5',
    icon: 'CreditCard',
    archived: false,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'w_ic_card',
    name: 'บัตร IC (Suica / ICOCA)',
    type: 'ic_card',
    currency: 'JPY',
    initialBalance: 3200,
    color: '#14B8A6',
    icon: 'TrainFront',
    archived: false,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

export const DEFAULT_CATEGORIES: Category[] = [
  // Pre-Trip (backdated before departure)
  {
    id: 'cat_flights',
    nameTh: 'ตั๋วเครื่องบิน',
    nameEn: 'Flights & Airfare',
    type: 'expense',
    icon: 'Plane',
    color: '#0284C7',
    scope: 'trip',
    costGroup: 'pre_trip',
    defaultReimbursable: true,
    isFixedCost: true,
    sortOrder: 1,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'cat_visa_ins',
    nameTh: 'วีซ่าและประกันเดินทาง',
    nameEn: 'Visa & Insurance',
    type: 'expense',
    icon: 'ShieldCheck',
    color: '#2563EB',
    scope: 'trip',
    costGroup: 'pre_trip',
    defaultReimbursable: true,
    isFixedCost: true,
    sortOrder: 2,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'cat_dorm_deposit',
    nameTh: 'มัดจำ/ค่าแรกเข้าหอพัก',
    nameEn: 'Dorm Deposit & Key Money',
    type: 'expense',
    icon: 'KeyRound',
    color: '#7C3AED',
    scope: 'trip',
    costGroup: 'pre_trip',
    defaultReimbursable: true,
    isFixedCost: true,
    sortOrder: 3,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  // Fixed Dorm & Monthly Japan Costs
  {
    id: 'cat_dorm_rent',
    nameTh: 'ค่าหอพักรายเดือน',
    nameEn: 'Dormitory Rent',
    type: 'expense',
    icon: 'Building2',
    color: '#4F46E5',
    scope: 'trip',
    costGroup: 'fixed',
    defaultReimbursable: true,
    isFixedCost: true,
    sortOrder: 4,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'cat_utilities',
    nameTh: 'ค่าน้ำ-ไฟ-แก๊ส',
    nameEn: 'Utilities (Water/Elec/Gas)',
    type: 'expense',
    icon: 'Zap',
    color: '#EAB308',
    scope: 'trip',
    costGroup: 'fixed',
    defaultReimbursable: false,
    isFixedCost: true,
    sortOrder: 5,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'cat_sim_wifi',
    nameTh: 'ซิม/อินเทอร์เน็ต',
    nameEn: 'SIM / Pocket Wi-Fi',
    type: 'expense',
    icon: 'Wifi',
    color: '#06B6D4',
    scope: 'trip',
    costGroup: 'fixed',
    defaultReimbursable: true,
    isFixedCost: true,
    sortOrder: 6,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'cat_commuter_pass',
    nameTh: 'บัตรโดยสารรายเดือน (Teikiken)',
    nameEn: 'Commuter Pass (Teikiken)',
    type: 'expense',
    icon: 'Ticket',
    color: '#0D9488',
    scope: 'trip',
    costGroup: 'fixed',
    defaultReimbursable: true,
    isFixedCost: true,
    sortOrder: 7,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  // Daily Living
  {
    id: 'cat_food',
    nameTh: 'อาหารและเครื่องดื่ม',
    nameEn: 'Food & Konbini',
    type: 'expense',
    icon: 'Utensils',
    color: '#F97316',
    scope: 'both',
    costGroup: 'living',
    defaultReimbursable: false,
    isFixedCost: false,
    sortOrder: 8,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'cat_transit',
    nameTh: 'เดินทางรายวัน (รถไฟ/บัส)',
    nameEn: 'Local Transit',
    type: 'expense',
    icon: 'TrainFront',
    color: '#14B8A6',
    scope: 'both',
    costGroup: 'living',
    defaultReimbursable: true,
    isFixedCost: false,
    sortOrder: 9,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'cat_essentials',
    nameTh: 'ของใช้ในหอ/ประจำวัน',
    nameEn: 'Daily Essentials',
    type: 'expense',
    icon: 'ShoppingBasket',
    color: '#8B5CF6',
    scope: 'both',
    costGroup: 'living',
    defaultReimbursable: false,
    isFixedCost: false,
    sortOrder: 10,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'cat_study',
    nameTh: 'อุปกรณ์เรียน/ฝึกงาน',
    nameEn: 'Internship & Study',
    type: 'expense',
    icon: 'GraduationCap',
    color: '#6366F1',
    scope: 'both',
    costGroup: 'living',
    defaultReimbursable: true,
    isFixedCost: false,
    sortOrder: 11,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'cat_health',
    nameTh: 'สุขภาพ/ยา',
    nameEn: 'Health & Pharmacy',
    type: 'expense',
    icon: 'HeartPulse',
    color: '#EF4444',
    scope: 'both',
    costGroup: 'living',
    defaultReimbursable: true,
    isFixedCost: false,
    sortOrder: 12,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  // Leisure / Side-Trips in Japan
  {
    id: 'cat_sightseeing',
    nameTh: 'เที่ยวระหว่างอยู่ญี่ปุ่น',
    nameEn: 'Sightseeing & Side-Trips',
    type: 'expense',
    icon: 'Compass',
    color: '#EC4899',
    scope: 'trip',
    costGroup: 'leisure',
    defaultReimbursable: false,
    isFixedCost: false,
    sortOrder: 13,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'cat_sidetrip_hotel',
    nameTh: 'ที่พักทริปเที่ยว',
    nameEn: 'Side-Trip Hotel',
    type: 'expense',
    icon: 'BedDouble',
    color: '#DB2777',
    scope: 'trip',
    costGroup: 'leisure',
    defaultReimbursable: false,
    isFixedCost: false,
    sortOrder: 14,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'cat_shopping',
    nameTh: 'ช้อปปิ้งและของฝาก',
    nameEn: 'Shopping & Souvenirs',
    type: 'expense',
    icon: 'ShoppingBag',
    color: '#F43F5E',
    scope: 'both',
    costGroup: 'leisure',
    defaultReimbursable: false,
    isFixedCost: false,
    sortOrder: 15,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'cat_other',
    nameTh: 'อื่นๆ',
    nameEn: 'Other Expense',
    type: 'expense',
    icon: 'MoreHorizontal',
    color: '#64748B',
    scope: 'both',
    costGroup: 'living',
    defaultReimbursable: false,
    isFixedCost: false,
    sortOrder: 16,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  // Income Categories
  {
    id: 'cat_inc_scholarship',
    nameTh: 'ทุนการศึกษา / เงินสนับสนุน',
    nameEn: 'Scholarship Grant',
    type: 'income',
    icon: 'Award',
    color: '#10B981',
    scope: 'both',
    costGroup: 'income',
    defaultReimbursable: false,
    isFixedCost: false,
    sortOrder: 17,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'cat_inc_stipend',
    nameTh: 'เบี้ยเลี้ยงฝึกงาน',
    nameEn: 'Internship Stipend',
    type: 'income',
    icon: 'Briefcase',
    color: '#059669',
    scope: 'trip',
    costGroup: 'income',
    defaultReimbursable: false,
    isFixedCost: false,
    sortOrder: 18,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'cat_inc_general',
    nameTh: 'รายรับทั่วไป / โอนคืนทุน',
    nameEn: 'General Income / Reimbursement',
    type: 'income',
    icon: 'Wallet',
    color: '#0EA5E9',
    scope: 'both',
    costGroup: 'income',
    defaultReimbursable: false,
    isFixedCost: false,
    sortOrder: 19,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

export function createJapanInternshipPreset(tripId: string, startDate: string): {
  trip: Trip;
  budgets: TripBudget[];
} {
  const endDate = addDaysIso(startDate, 119);
  const now = new Date().toISOString();
  const trip: Trip = {
    id: tripId,
    name: 'Japan Internship 2026 (4 เดือน)',
    destination: 'Tokyo / Tsukuba, Japan',
    prefixCode: 'JP26',
    startDate,
    endDate,
    baseCurrency: 'THB',
    targetCurrency: 'JPY',
    totalBudgetTarget: 760000,
    defaultFxRate: DEFAULT_JPY_TO_THB,
    status: 'active',
    fundingSources: [
      {
        id: 'fund_scholarship',
        name: 'ทุนฝึกงานต่างประเทศ (University Scholarship)',
        type: 'scholarship',
        amount: 120000,
        currency: 'THB',
        fxRate: DEFAULT_JPY_TO_THB,
        thbAmount: 120000,
        receivedDate: addDaysIso(startDate, -30),
        note: 'ต้องเก็บใบเสร็จค่าหอ ค่าตั๋ว และค่าเดินทางยื่นสรุปหลังจบโครงการ',
      },
      {
        id: 'fund_stipend',
        name: 'เบี้ยเลี้ยงฝึกงาน (Lab Allowance)',
        type: 'stipend',
        amount: 200000,
        currency: 'JPY',
        fxRate: DEFAULT_JPY_TO_THB,
        thbAmount: 46000,
        note: '¥50,000 × 4 เดือน',
      },
      {
        id: 'fund_personal',
        name: 'เงินเก็บส่วนตัวสำรอง',
        type: 'personal',
        amount: 35000,
        currency: 'THB',
        fxRate: DEFAULT_JPY_TO_THB,
        thbAmount: 35000,
      },
    ],
    notes: 'บันทึกทั้งค่าหอพัก ค่ากินอยู่รายวัน สลิปค่าตั๋วเครื่องบินย้อนหลัง และค่าเที่ยวระหว่างอยู่ญี่ปุ่น',
    updatedAt: now,
  };

  const budgets: TripBudget[] = [
    {
      id: `${tripId}_b_flights`,
      tripId,
      categoryId: 'cat_flights',
      budgetAmountTarget: 95000,
      isRecurring: false,
      updatedAt: now,
    },
    {
      id: `${tripId}_b_deposit`,
      tripId,
      categoryId: 'cat_dorm_deposit',
      budgetAmountTarget: 45000,
      isRecurring: false,
      updatedAt: now,
    },
    {
      id: `${tripId}_b_dorm`,
      tripId,
      categoryId: 'cat_dorm_rent',
      budgetAmountTarget: 192000,
      isRecurring: true,
      dueDay: 25,
      monthlyAmountTarget: 48000,
      updatedAt: now,
    },
    {
      id: `${tripId}_b_utilities`,
      tripId,
      categoryId: 'cat_utilities',
      budgetAmountTarget: 32000,
      isRecurring: true,
      dueDay: 28,
      monthlyAmountTarget: 8000,
      updatedAt: now,
    },
    {
      id: `${tripId}_b_sim`,
      tripId,
      categoryId: 'cat_sim_wifi',
      budgetAmountTarget: 12000,
      isRecurring: true,
      dueDay: 5,
      monthlyAmountTarget: 3000,
      updatedAt: now,
    },
    {
      id: `${tripId}_b_commuter`,
      tripId,
      categoryId: 'cat_commuter_pass',
      budgetAmountTarget: 32000,
      isRecurring: true,
      dueDay: 1,
      monthlyAmountTarget: 8000,
      updatedAt: now,
    },
    {
      id: `${tripId}_b_food`,
      tripId,
      categoryId: 'cat_food',
      budgetAmountTarget: 180000,
      isRecurring: false,
      updatedAt: now,
    },
    {
      id: `${tripId}_b_essentials`,
      tripId,
      categoryId: 'cat_essentials',
      budgetAmountTarget: 45000,
      isRecurring: false,
      updatedAt: now,
    },
    {
      id: `${tripId}_b_sightseeing`,
      tripId,
      categoryId: 'cat_sightseeing',
      budgetAmountTarget: 95000,
      isRecurring: false,
      updatedAt: now,
    },
  ];

  return { trip, budgets };
}

export function createCustomTrip(params: {
  id: string;
  name: string;
  destination: string;
  prefixCode: string;
  startDate: string;
  endDate: string;
  targetCurrency: CurrencyCode;
  totalBudgetTarget: number;
  defaultFxRate: number;
  status: Trip['status'];
  template: 'custom' | 'japan_internship';
  notes?: string;
}): { trip: Trip; budgets: TripBudget[] } {
  const now = new Date().toISOString();
  const cleanName = params.name.trim() || 'My Trip';
  const cleanDest = params.destination.trim() || '-';
  const cleanPrefix =
    params.prefixCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '') || 'TRP';
  const cleanEnd = params.endDate >= params.startDate ? params.endDate : params.startDate;
  const cleanBudget = Math.max(0, Math.round(params.totalBudgetTarget) || 0);
  const cleanFx = params.defaultFxRate > 0 ? params.defaultFxRate : DEFAULT_JPY_TO_THB;

  if (params.template === 'japan_internship') {
    const preset = createJapanInternshipPreset(params.id, params.startDate);
    return {
      trip: {
        ...preset.trip,
        name: cleanName,
        destination: cleanDest,
        prefixCode: cleanPrefix,
        startDate: params.startDate,
        endDate: cleanEnd,
        targetCurrency: params.targetCurrency,
        totalBudgetTarget: cleanBudget > 0 ? cleanBudget : preset.trip.totalBudgetTarget,
        defaultFxRate: cleanFx,
        status: params.status,
        fundingSources: [],
        sideTrips: [],
        notes: params.notes?.trim() ?? '',
        updatedAt: now,
        syncStatus: 'pending',
      },
      budgets: preset.budgets.map((b) => ({ ...b, syncStatus: 'pending' as const })),
    };
  }

  const trip: Trip = {
    id: params.id,
    name: cleanName,
    destination: cleanDest,
    prefixCode: cleanPrefix,
    startDate: params.startDate,
    endDate: cleanEnd,
    baseCurrency: 'THB',
    targetCurrency: params.targetCurrency,
    totalBudgetTarget: cleanBudget,
    defaultFxRate: cleanFx,
    status: params.status,
    fundingSources: [],
    sideTrips: [],
    notes: params.notes?.trim() ?? '',
    updatedAt: now,
    syncStatus: 'pending',
  };

  const starterCats: Array<{ categoryId: string; share: number }> = [
    { categoryId: 'cat_food', share: 0.35 },
    { categoryId: 'cat_transit', share: 0.2 },
    { categoryId: 'cat_sightseeing', share: 0.25 },
    { categoryId: 'cat_sidetrip_hotel', share: 0.2 },
  ];

  const budgets: TripBudget[] = starterCats.map((sc) => ({
    id: `${params.id}_b_${sc.categoryId}`,
    tripId: params.id,
    categoryId: sc.categoryId,
    budgetAmountTarget: cleanBudget > 0 ? Math.round(cleanBudget * sc.share) : 0,
    isRecurring: false,
    updatedAt: now,
    syncStatus: 'pending',
  }));

  return { trip, budgets };
}

function buildDemoDataset(): {
  trip: Trip;
  budgets: TripBudget[];
  transactions: Transaction[];
  receipts: ReceiptAttachment[];
  plannedItems: PlannedExpenseItem[];
} {
  const today = getLocalIsoDate(0);
  const startDate = addDaysIso(today, -32);
  const tripId = 'trip_jp_2026';
  const { trip, budgets } = createJapanInternshipPreset(tripId, startDate);
  const now = new Date().toISOString();

  const flightDate = addDaysIso(startDate, -45); // Backdated 45 days before trip start!
  const depositDate = addDaysIso(startDate, -14);
  const month1DormDate = addDaysIso(startDate, 1);
  const simDate = addDaysIso(startDate, 2);
  const suicaDate = addDaysIso(startDate, 3);
  const nitoriDate = addDaysIso(startDate, 5);
  const kyotoDate1 = addDaysIso(today, -9);
  const kyotoDate2 = addDaysIso(today, -8);
  const konbiniDate = addDaysIso(today, -1);
  const coffeeThaiDate = addDaysIso(today, -2);
  const scholarshipDate = addDaysIso(startDate, -30);

  trip.sideTrips = [
    {
      id: 'st_demo_kyoto',
      name: 'ทริปเกียวโตสุดสัปดาห์ (Kyoto Weekend)',
      tag: 'KyotoWeekend',
      destination: 'Kyoto, Japan',
      startDate: kyotoDate1,
      endDate: kyotoDate2,
      budgetTarget: 30000,
      note: 'เที่ยวเสาร์-อาทิตย์ระหว่างฝึกงาน',
    },
  ];

  const transactions: Transaction[] = [
    {
      id: 'tx_demo_scholarship',
      type: 'income',
      transactionDate: scholarshipDate,
      receiptDate: scholarshipDate,
      amount: 120000,
      currency: 'THB',
      fxRate: 0.23,
      thbAmount: 120000,
      walletId: 'w_thb_bank',
      tripId,
      categoryId: 'cat_inc_scholarship',
      merchant: 'University Scholarship Office',
      note: 'โอนทุนงวดที่ 1 ก่อนเดินทาง',
      expensePhase: 'pre_trip',
      tags: ['PreTrip'],
      reimbursementStatus: 'personal',
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
    },
    {
      id: 'tx_demo_flight',
      type: 'expense',
      transactionDate: flightDate,
      receiptDate: addDaysIso(flightDate, -1),
      amount: 19850,
      currency: 'THB',
      fxRate: 0.23,
      thbAmount: 19850,
      walletId: 'w_thb_bank',
      tripId,
      categoryId: 'cat_flights',
      merchant: 'ANA / AirJapan (BKK ⇄ NRT)',
      note: 'ตั๋วไป-กลับ + โหลดกระเป๋า 23kg (บันทึกย้อนหลังก่อนบิน)',
      expensePhase: 'pre_trip',
      tags: ['PreTripFlight'],
      reimbursementStatus: 'claimable',
      voucherCode: 'JP26-0001',
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
    },
    {
      id: 'tx_demo_deposit',
      type: 'expense',
      transactionDate: depositDate,
      receiptDate: depositDate,
      amount: 35000,
      currency: 'JPY',
      fxRate: 0.23,
      thbAmount: 8050,
      walletId: 'w_travel_card',
      tripId,
      categoryId: 'cat_dorm_deposit',
      merchant: 'Sakura House / Sharehouse Deposit',
      note: 'ค่ามัดจำ + ค่าดำเนินการเข้าหอพักก่อนเดินทาง',
      expensePhase: 'pre_trip',
      tags: ['PreTrip'],
      reimbursementStatus: 'claimable',
      voucherCode: 'JP26-0002',
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
    },
    {
      id: 'tx_demo_dorm_m1',
      type: 'expense',
      transactionDate: month1DormDate,
      receiptDate: month1DormDate,
      amount: 48000,
      currency: 'JPY',
      fxRate: 0.23,
      thbAmount: 11040,
      walletId: 'w_travel_card',
      tripId,
      categoryId: 'cat_dorm_rent',
      merchant: 'Tsukuba Residence Dormitory',
      note: 'ค่าหอพักเดือนที่ 1 (รวมค่าน้ำ-เน็ตพื้นฐาน)',
      expensePhase: 'in_trip',
      tags: [],
      reimbursementStatus: 'submitted',
      voucherCode: 'JP26-0003',
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
    },
    {
      id: 'tx_demo_sim',
      type: 'expense',
      transactionDate: simDate,
      receiptDate: simDate,
      amount: 2980,
      currency: 'JPY',
      fxRate: 0.23,
      thbAmount: 685.4,
      walletId: 'w_travel_card',
      tripId,
      categoryId: 'cat_sim_wifi',
      merchant: 'IIJmio / BicCamera SIM',
      note: 'ซิมเน็ต 20GB เดือนแรก (ยังไม่ถ่ายใบเสร็จเพื่อทดสอบ Missing Guard)',
      expensePhase: 'in_trip',
      tags: [],
      reimbursementStatus: 'claimable',
      voucherCode: 'JP26-0004',
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
    },
    {
      id: 'tx_demo_suica',
      type: 'transfer',
      transactionDate: suicaDate,
      receiptDate: suicaDate,
      amount: 5000,
      currency: 'JPY',
      fxRate: 0.23,
      thbAmount: 1150,
      walletId: 'w_jpy_cash',
      toWalletId: 'w_ic_card',
      tripId,
      merchant: 'Suica Charge (JR Station)',
      note: 'เติมเงินเข้าบัตร Suica (Transfer ไม่นับเป็นรายจ่ายซ้ำ)',
      expensePhase: 'in_trip',
      tags: [],
      reimbursementStatus: 'personal',
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
    },
    {
      id: 'tx_demo_nitori',
      type: 'expense',
      transactionDate: nitoriDate,
      receiptDate: nitoriDate,
      amount: 6420,
      currency: 'JPY',
      fxRate: 0.23,
      thbAmount: 1476.6,
      walletId: 'w_travel_card',
      tripId,
      categoryId: 'cat_essentials',
      merchant: 'Nitori / Daiso',
      note: 'หมอน ผ้าห่ม กล่องเก็บของเข้าหอพัก',
      expensePhase: 'in_trip',
      tags: [],
      reimbursementStatus: 'personal',
      voucherCode: 'JP26-0005',
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
    },
    {
      id: 'tx_demo_kyoto_train',
      type: 'expense',
      transactionDate: kyotoDate1,
      receiptDate: kyotoDate1,
      amount: 14170,
      currency: 'JPY',
      fxRate: 0.23,
      thbAmount: 3259.1,
      walletId: 'w_travel_card',
      tripId,
      categoryId: 'cat_sightseeing',
      merchant: 'JR Tokaido Shinkansen (Tokyo → Kyoto)',
      note: 'เที่ยวเสาร์-อาทิตย์ระหว่างอินเทิร์นชิป',
      expensePhase: 'in_trip',
      tags: ['KyotoWeekend'],
      reimbursementStatus: 'personal',
      voucherCode: 'JP26-0006',
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
    },
    {
      id: 'tx_demo_kyoto_hotel',
      type: 'expense',
      transactionDate: kyotoDate2,
      receiptDate: kyotoDate2,
      amount: 7800,
      currency: 'JPY',
      fxRate: 0.23,
      thbAmount: 1794,
      walletId: 'w_travel_card',
      tripId,
      categoryId: 'cat_sidetrip_hotel',
      merchant: 'Piece Hostel Sanjo Kyoto',
      note: 'ที่พัก 1 คืน ทริปเที่ยวเกียวโต',
      expensePhase: 'in_trip',
      tags: ['KyotoWeekend'],
      reimbursementStatus: 'personal',
      voucherCode: 'JP26-0007',
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
    },
    {
      id: 'tx_demo_konbini',
      type: 'expense',
      transactionDate: konbiniDate,
      receiptDate: konbiniDate,
      amount: 740,
      currency: 'JPY',
      fxRate: 0.23,
      thbAmount: 170.2,
      walletId: 'w_ic_card',
      tripId,
      categoryId: 'cat_food',
      merchant: '7-Eleven つくば店',
      note: 'ข้าวกล่อง + ชาเขียวก่อนเข้าแล็บ',
      expensePhase: 'in_trip',
      tags: [],
      reimbursementStatus: 'personal',
      voucherCode: 'JP26-0008',
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
    },
    {
      id: 'tx_demo_personal_th',
      type: 'expense',
      transactionDate: coffeeThaiDate,
      receiptDate: coffeeThaiDate,
      amount: 145,
      currency: 'THB',
      fxRate: 0.23,
      thbAmount: 145,
      walletId: 'w_thb_bank',
      categoryId: 'cat_food',
      merchant: 'ค่าสมัครสมาชิก Cloud / กาแฟส่วนตัว',
      note: 'รายการส่วนตัวทั่วไป (แยกจากทริปญี่ปุ่น)',
      tags: [],
      reimbursementStatus: 'personal',
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
    },
  ];

  const buildSampleAttachment = (
    id: string,
    tx: Transaction,
    subtitle: string,
    categoryLabel: string,
    accentHex: string,
  ): ReceiptAttachment => {
    const dataUrl = generateSampleReceiptDataUrl({
      voucherCode: tx.voucherCode || 'REC-0000',
      merchant: tx.merchant,
      subtitle,
      date: tx.receiptDate,
      amountLabel:
        tx.currency === 'JPY'
          ? `¥${tx.amount.toLocaleString('en-US')}`
          : `฿${tx.amount.toLocaleString('en-US')}`,
      thbLabel: `≈ ฿${tx.thbAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
      categoryLabel,
      accentHex,
    });
    return {
      id,
      transactionId: tx.id,
      fileName: `${tx.voucherCode || tx.id}_${tx.receiptDate}.svg`,
      mimeType: 'image/svg+xml',
      dataUrl,
      thumbnailUrl: dataUrl,
      sizeBytes: estimateDataUrlBytes(dataUrl),
      capturedAt: now,
      updatedAt: now,
      syncStatus: 'local',
    };
  };

  const receipts: ReceiptAttachment[] = [
    buildSampleAttachment(
      'rc_demo_flight',
      transactions[1],
      'E-Ticket Itinerary & Payment Slip',
      'ตั๋วเครื่องบิน (Flights)',
      '#0284C7',
    ),
    buildSampleAttachment(
      'rc_demo_deposit',
      transactions[2],
      'Initial Dorm Deposit Invoice',
      'มัดจำหอพัก (Dorm Deposit)',
      '#7C3AED',
    ),
    buildSampleAttachment(
      'rc_demo_dorm_m1',
      transactions[3],
      'Monthly Dormitory Rent Receipt',
      'ค่าหอพักรายเดือน (Dorm Rent)',
      '#4F46E5',
    ),
    buildSampleAttachment(
      'rc_demo_kyoto',
      transactions[7],
      'JR Tokaido Shinkansen Ticket',
      'เที่ยวระหว่างอยู่ญี่ปุ่น',
      '#EC4899',
    ),
    buildSampleAttachment(
      'rc_demo_konbini',
      transactions[9],
      'Convenience Store Receipt',
      'อาหารและเครื่องดื่ม',
      '#F97316',
    ),
  ];

  const plannedItems: PlannedExpenseItem[] = [
    {
      id: 'plan_demo_dorm_rest',
      tripId,
      title: 'ค่าหอพักที่เหลือ (เดือนที่ 2–4)',
      categoryId: 'cat_dorm_rent',
      expensePhase: 'in_trip',
      currency: 'JPY',
      quantity: 3,
      unitLabel: 'เดือน',
      bestUnitAmount: 48000,
      baseUnitAmount: 48000,
      worstUnitAmount: 50000,
      priority: 'essential',
      included: true,
      status: 'draft',
      tags: ['Dorm'],
      note: 'แผนเช่าหอพักที่เหลืออีก 3 เดือน (ยังไม่หักจากกระเป๋าเงิน)',
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
    },
    {
      id: 'plan_demo_living_90d',
      tripId,
      title: 'ค่ากินอยู่ & ของใช้รายวัน (90 วัน)',
      categoryId: 'cat_food',
      expensePhase: 'in_trip',
      currency: 'JPY',
      quantity: 90,
      unitLabel: 'วัน',
      bestUnitAmount: 1600,
      baseUnitAmount: 2200,
      worstUnitAmount: 3000,
      priority: 'essential',
      included: true,
      status: 'draft',
      tags: [],
      note: 'Best: ทำกินเองบ่อย | Base: ปกติ | Worst: กินนอกบ้าน + ค่าสังคม',
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
    },
    {
      id: 'plan_demo_transit_m3',
      tripId,
      title: 'ตั๋วเดือนรถไฟ & ซิมอินเทอร์เน็ต (3 เดือน)',
      categoryId: 'cat_commuter',
      expensePhase: 'in_trip',
      currency: 'JPY',
      quantity: 3,
      unitLabel: 'เดือน',
      bestUnitAmount: 9000,
      baseUnitAmount: 12000,
      worstUnitAmount: 16000,
      priority: 'essential',
      included: true,
      status: 'draft',
      tags: [],
      note: 'คำนวณตามโซนเดินทาง Tsukuba–Tokyo + แพ็กเกจมือถือ',
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
    },
    {
      id: 'plan_demo_fuji_weekend',
      tripId,
      title: 'ทริปเสริม ฟูจิ-คาวากุจิโกะ (2 วัน)',
      categoryId: 'cat_leisure',
      expensePhase: 'in_trip',
      currency: 'JPY',
      quantity: 1,
      unitLabel: 'ทริป',
      bestUnitAmount: 18000,
      baseUnitAmount: 28000,
      worstUnitAmount: 42000,
      priority: 'optional',
      included: true,
      status: 'draft',
      tags: ['MtFuji'],
      note: 'รถบัสไป-กลับ + เรียวกัง 1 คืน + ค่าอาหาร (รายการเผื่อเลือก)',
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
    },
    {
      id: 'plan_demo_souvenirs',
      tripId,
      title: 'ของฝาก & ค่าใช้จ่ายฉุกเฉินก่อนกลับ',
      categoryId: 'cat_shopping',
      expensePhase: 'post_trip',
      currency: 'JPY',
      quantity: 1,
      unitLabel: 'ก้อน',
      bestUnitAmount: 15000,
      baseUnitAmount: 30000,
      worstUnitAmount: 55000,
      priority: 'optional',
      included: true,
      status: 'draft',
      tags: [],
      note: 'เผื่อน้ำหนักกระเป๋าเพิ่ม ของฝากครอบครัว และค่าส่งของกลับไทย',
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
    },
  ];

  return { trip, budgets, transactions, receipts, plannedItems };
}

export async function ensureInitialData(): Promise<void> {
  const settingsCount = await db.settings.count();
  if (settingsCount > 0) {
    const existingSettings = await db.settings.get('default');
    if (
      existingSettings?.isDemoMode &&
      (await db.plannedItems.count()) === 0 &&
      (await db.trips.get('trip_jp_2026'))
    ) {
      await db.plannedItems.bulkPut(buildDemoDataset().plannedItems);
    }
    return;
  }

  const demo = buildDemoDataset();
  const initialSettings: AppSettings = {
    id: 'default',
    language: 'th',
    theme: 'light',
    defaultFxRateJpyToThb: DEFAULT_JPY_TO_THB,
    activeContextId: demo.trip.id,
    isDemoMode: true,
  };

  await db.transaction(
    'rw',
    [
      db.wallets,
      db.categories,
      db.trips,
      db.tripBudgets,
      db.transactions,
      db.receipts,
      db.plannedItems,
      db.settings,
    ],
    async () => {
      await db.wallets.bulkPut(DEFAULT_WALLETS);
      await db.categories.bulkPut(DEFAULT_CATEGORIES);
      await db.trips.put(demo.trip);
      await db.tripBudgets.bulkPut(demo.budgets);
      await db.transactions.bulkPut(demo.transactions);
      await db.receipts.bulkPut(demo.receipts);
      await db.plannedItems.bulkPut(demo.plannedItems);
      await db.settings.put(initialSettings);
    },
  );
}

export async function resetToCleanSlate(): Promise<void> {
  const today = getLocalIsoDate(0);
  const { trip, budgets } = createJapanInternshipPreset('trip_jp_clean', today);
  trip.fundingSources = [];
  trip.notes = '';

  await db.transaction(
    'rw',
    [
      db.wallets,
      db.categories,
      db.trips,
      db.tripBudgets,
      db.transactions,
      db.receipts,
      db.plannedItems,
      db.settings,
    ],
    async () => {
      await db.receipts.clear();
      await db.transactions.clear();
      await db.plannedItems.clear();
      await db.tripBudgets.clear();
      await db.trips.clear();
      await db.wallets.bulkPut(
        DEFAULT_WALLETS.map((w) => ({ ...w, initialBalance: 0 })),
      );
      await db.categories.bulkPut(DEFAULT_CATEGORIES);
      await db.trips.put(trip);
      await db.tripBudgets.bulkPut(budgets);

      const current = await db.settings.get('default');
      await db.settings.put({
        ...(current ?? {
          id: 'default',
          language: 'th',
          theme: 'light',
          defaultFxRateJpyToThb: DEFAULT_JPY_TO_THB,
        }),
        activeContextId: trip.id,
        isDemoMode: false,
      });
    },
  );
}

export async function loadDemoDataset(): Promise<void> {
  const demo = buildDemoDataset();
  await db.transaction(
    'rw',
    [
      db.wallets,
      db.categories,
      db.trips,
      db.tripBudgets,
      db.transactions,
      db.receipts,
      db.plannedItems,
      db.settings,
    ],
    async () => {
      await db.receipts.clear();
      await db.transactions.clear();
      await db.plannedItems.clear();
      await db.tripBudgets.clear();
      await db.trips.clear();
      await db.wallets.bulkPut(DEFAULT_WALLETS);
      await db.categories.bulkPut(DEFAULT_CATEGORIES);
      await db.trips.put(demo.trip);
      await db.tripBudgets.bulkPut(demo.budgets);
      await db.transactions.bulkPut(demo.transactions);
      await db.receipts.bulkPut(demo.receipts);
      await db.plannedItems.bulkPut(demo.plannedItems);

      const current = await db.settings.get('default');
      await db.settings.put({
        ...(current ?? {
          id: 'default',
          language: 'th',
          theme: 'light',
          defaultFxRateJpyToThb: DEFAULT_JPY_TO_THB,
        }),
        activeContextId: demo.trip.id,
        isDemoMode: true,
      });
    },
  );
}
