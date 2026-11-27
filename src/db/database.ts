import Dexie, { type Table } from 'dexie';
import type {
  AppSettings,
  Category,
  PlannedExpenseItem,
  ReceiptAttachment,
  Transaction,
  Trip,
  TripBudget,
  Wallet,
} from '../types/models';

export class TabiLedgerDB extends Dexie {
  wallets!: Table<Wallet, string>;
  trips!: Table<Trip, string>;
  tripBudgets!: Table<TripBudget, string>;
  categories!: Table<Category, string>;
  transactions!: Table<Transaction, string>;
  receipts!: Table<ReceiptAttachment, string>;
  plannedItems!: Table<PlannedExpenseItem, string>;
  settings!: Table<AppSettings, string>;

  constructor() {
    super('TabiLedgerDB');
    this.version(1).stores({
      wallets: 'id, currency, type, archived, updatedAt',
      trips: 'id, status, startDate, endDate, updatedAt',
      tripBudgets: 'id, tripId, categoryId, isRecurring, updatedAt',
      categories: 'id, type, scope, costGroup, sortOrder, updatedAt',
      transactions:
        'id, type, transactionDate, receiptDate, walletId, tripId, categoryId, reimbursementStatus, voucherCode, expensePhase, syncStatus, updatedAt',
      receipts: 'id, transactionId, capturedAt, updatedAt',
      settings: 'id',
    });
    this.version(2).stores({
      wallets: 'id, currency, type, archived, updatedAt',
      trips: 'id, status, startDate, endDate, updatedAt',
      tripBudgets: 'id, tripId, categoryId, isRecurring, updatedAt',
      categories: 'id, type, scope, costGroup, sortOrder, updatedAt',
      transactions:
        'id, type, transactionDate, receiptDate, walletId, tripId, categoryId, reimbursementStatus, voucherCode, expensePhase, syncStatus, updatedAt',
      receipts: 'id, transactionId, capturedAt, updatedAt',
      plannedItems: 'id, tripId, status, priority, expensePhase, included, updatedAt',
      settings: 'id',
    });
  }
}

export const db = new TabiLedgerDB();

export function createId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

export async function saveTransactionWithReceipts(
  tx: Transaction,
  newReceipts: ReceiptAttachment[] = [],
  removedReceiptIds: string[] = [],
): Promise<void> {
  const now = new Date().toISOString();
  const payload: Transaction = {
    ...tx,
    updatedAt: now,
    syncStatus: 'pending',
  };

  await db.transaction('rw', db.transactions, db.receipts, async () => {
    await db.transactions.put(payload);
    if (removedReceiptIds.length > 0) {
      await db.receipts.bulkDelete(removedReceiptIds);
    }
    if (newReceipts.length > 0) {
      await db.receipts.bulkPut(
        newReceipts.map((r) => ({
          ...r,
          transactionId: payload.id,
          updatedAt: now,
          syncStatus: 'pending' as const,
        })),
      );
    }
  });
}

export async function deleteTransactionCascade(transactionId: string): Promise<void> {
  await db.transaction('rw', db.transactions, db.receipts, async () => {
    await db.receipts.where('transactionId').equals(transactionId).delete();
    await db.transactions.delete(transactionId);
  });
}

export async function deleteTripCascade(tripId: string): Promise<void> {
  const now = new Date().toISOString();
  await db.transaction(
    'rw',
    [db.trips, db.tripBudgets, db.transactions, db.plannedItems, db.settings],
    async () => {
      await db.trips.delete(tripId);
      await db.tripBudgets.where('tripId').equals(tripId).delete();
      await db.plannedItems.where('tripId').equals(tripId).delete();

      const linkedTxs = await db.transactions.where('tripId').equals(tripId).toArray();
      if (linkedTxs.length > 0) {
        await db.transactions.bulkPut(
          linkedTxs.map((tx) => ({
            ...tx,
            tripId: undefined,
            expensePhase: undefined,
            updatedAt: now,
            syncStatus: 'pending' as const,
          })),
        );
      }

      const currentSettings = await db.settings.get('default');
      if (currentSettings && currentSettings.activeContextId === tripId) {
        const remainingTrips = await db.trips.toArray();
        await db.settings.put({
          ...currentSettings,
          activeContextId: remainingTrips[0]?.id ?? 'all',
        });
      }
    },
  );
}

export async function updateSettingsPatch(patch: Partial<AppSettings>): Promise<void> {
  const existing = await db.settings.get('default');
  if (existing) {
    await db.settings.put({ ...existing, ...patch });
  }
}
