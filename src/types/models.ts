export type CurrencyCode = 'THB' | 'JPY';

export type TransactionType = 'expense' | 'income' | 'transfer';

export type ReimbursementStatus = 'personal' | 'claimable' | 'submitted' | 'reimbursed';

export type ExpensePhase = 'pre_trip' | 'in_trip' | 'post_trip';

export type WalletType = 'cash' | 'bank' | 'travel_card' | 'ic_card';

export type CostGroup = 'pre_trip' | 'fixed' | 'living' | 'leisure' | 'income';

export type SyncStatus = 'local' | 'pending' | 'synced';

export type PlanPriority = 'essential' | 'optional';

export type ScenarioMode = 'best' | 'base' | 'worst';

export type AppLanguage = 'th' | 'en';

export type AppTheme = 'light' | 'dark' | 'system';

export interface Wallet {
  id: string;
  name: string;
  type: WalletType;
  currency: CurrencyCode;
  initialBalance: number;
  color: string;
  icon: string;
  archived: boolean;
  updatedAt: string;
  syncStatus?: SyncStatus;
}

export interface FundingSource {
  id: string;
  name: string;
  type: 'scholarship' | 'stipend' | 'personal' | 'family';
  amount: number;
  currency: CurrencyCode;
  fxRate: number;
  thbAmount: number;
  receivedDate?: string;
  note?: string;
}

export interface SideTripPlan {
  id: string;
  name: string;
  tag: string; // normalized without leading '#'
  destination?: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  budgetTarget?: number;
  note?: string;
}

export interface Trip {
  id: string;
  name: string;
  destination: string;
  prefixCode: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  baseCurrency: CurrencyCode;
  targetCurrency: CurrencyCode;
  totalBudgetTarget: number;
  defaultFxRate: number;
  status: 'active' | 'upcoming' | 'completed';
  fundingSources: FundingSource[];
  sideTrips?: SideTripPlan[];
  notes: string;
  updatedAt: string;
  syncStatus?: SyncStatus;
}

export interface TripBudget {
  id: string;
  tripId: string;
  categoryId: string;
  budgetAmountTarget: number;
  isRecurring: boolean;
  dueDay?: number;
  monthlyAmountTarget?: number;
  updatedAt: string;
  syncStatus?: SyncStatus;
}

export interface Category {
  id: string;
  nameTh: string;
  nameEn: string;
  type: 'expense' | 'income';
  icon: string;
  color: string;
  scope: 'both' | 'trip' | 'personal';
  costGroup: CostGroup;
  defaultReimbursable: boolean;
  isFixedCost: boolean;
  sortOrder: number;
  updatedAt: string;
  syncStatus?: SyncStatus;
}

export interface ReceiptOcrMetadata {
  rawText?: string;
  detectedMerchant?: string;
  detectedAmount?: number;
  detectedCurrency?: CurrencyCode;
  detectedDate?: string;
  suggestedCategoryId?: string;
  taxSummary?: string;
  summaryNote?: string;
  provider?: string;
  scannedAt?: string;
}

export interface Transaction {
  id: string;
  type: TransactionType;
  transactionDate: string; // YYYY-MM-DD (payment date)
  receiptDate: string;     // YYYY-MM-DD (date printed on receipt / invoice)
  amount: number;
  currency: CurrencyCode;
  fxRate: number;          // 1 JPY = fxRate THB (e.g. 0.23)
  thbAmount: number;       // Locked THB equivalent at entry/snapshot
  walletId: string;
  toWalletId?: string;
  tripId?: string;
  categoryId?: string;
  merchant: string;
  note: string;
  expensePhase?: ExpensePhase;
  tags: string[];          // e.g. ['KyotoWeekend', 'PreTripFlight']
  reimbursementStatus: ReimbursementStatus;
  voucherCode?: string;    // e.g. JP26-0001
  recurringRuleId?: string;
  createdAt: string;
  updatedAt: string;
  syncStatus: SyncStatus;
}

export interface ReceiptAttachment {
  id: string;
  transactionId: string;
  fileName: string;
  mimeType: string;
  dataUrl: string;
  thumbnailUrl: string;
  sizeBytes: number;
  capturedAt: string;
  remotePath?: string;
  ocrMetadata?: ReceiptOcrMetadata;
  updatedAt: string;
  syncStatus?: SyncStatus;
}

export interface PlannedExpenseItem {
  id: string;
  tripId: string;
  title: string;
  categoryId?: string;
  expensePhase: ExpensePhase;
  currency: CurrencyCode;
  quantity: number;
  unitLabel?: string;
  bestUnitAmount: number;
  baseUnitAmount: number;
  worstUnitAmount: number;
  priority: PlanPriority;
  included: boolean;
  status: 'draft' | 'converted';
  convertedTransactionId?: string;
  tags: string[];
  note?: string;
  createdAt: string;
  updatedAt: string;
  syncStatus?: SyncStatus;
}

export interface AppSettings {
  id: 'default';
  language: AppLanguage;
  theme: AppTheme;
  defaultFxRateJpyToThb: number;
  lastFxUpdatedAt?: string;
  activeContextId: string; // 'all' | 'personal' | tripId
  isDemoMode: boolean;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  lastSyncedAt?: string;
  geminiApiKey?: string;
  pinHash?: string;
  pinSalt?: string;
  autoLockMinutes?: number;
  hideBalances?: boolean;
  lastBackupAt?: string;
}

export type NavTab = 'home' | 'trips' | 'receipts' | 'analytics' | 'settings';

export interface QuickAddPrefill {
  type?: TransactionType;
  amount?: number;
  currency?: CurrencyCode;
  transactionDate?: string;
  receiptDate?: string;
  walletId?: string;
  toWalletId?: string;
  tripId?: string;
  categoryId?: string;
  merchant?: string;
  note?: string;
  tags?: string[];
  reimbursementStatus?: ReimbursementStatus;
  editingTransactionId?: string;
  initialEntryMode?: 'actual' | 'draft';
  sourcePlannedItemId?: string;
  initialAttachments?: Array<{
    fileName: string;
    mimeType: string;
    dataUrl: string;
    thumbnailUrl: string;
    sizeBytes: number;
  }>;
}
