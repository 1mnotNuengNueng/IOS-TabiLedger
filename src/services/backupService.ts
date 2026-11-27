import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { db, updateSettingsPatch } from '../db/database';
import {
  decryptBackupText,
  encryptBackupText,
  isEncryptedBackupText,
} from './securityService';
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

export interface TabiLedgerBackupPayload {
  schemaVersion: 1;
  exportedAt: string;
  wallets: Wallet[];
  trips: Trip[];
  tripBudgets: TripBudget[];
  categories: Category[];
  transactions: Transaction[];
  receipts: ReceiptAttachment[];
  plannedItems?: PlannedExpenseItem[];
  settings?: AppSettings;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function deliverTextFile(
  fileName: string,
  content: string,
  mimeType: string,
): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const bytes = new TextEncoder().encode(content);
    const saved = await Filesystem.writeFile({
      path: fileName,
      data: bytesToBase64(bytes),
      directory: Directory.Cache,
    });
    await Share.share({
      title: fileName,
      url: saved.uri,
      dialogTitle: fileName,
    });
    return;
  }

  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function buildBackupJsonString(): Promise<string> {
  const [wallets, trips, tripBudgets, categories, transactions, receipts, plannedItems, settings] =
    await Promise.all([
      db.wallets.toArray(),
      db.trips.toArray(),
      db.tripBudgets.toArray(),
      db.categories.toArray(),
      db.transactions.toArray(),
      db.receipts.toArray(),
      db.plannedItems.toArray(),
      db.settings.get('default'),
    ]);

  const payload: TabiLedgerBackupPayload = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    wallets,
    trips,
    tripBudgets,
    categories,
    transactions,
    receipts,
    plannedItems,
    settings,
  };

  return JSON.stringify(payload, null, 2);
}

export async function exportFullBackupJson(): Promise<string> {
  const json = await buildBackupJsonString();
  const stamp = new Date().toISOString().slice(0, 10);
  const fileName = `TabiLedger_Backup_${stamp}.json`;
  await deliverTextFile(fileName, json, 'application/json');
  await updateSettingsPatch({ lastBackupAt: new Date().toISOString() });
  return fileName;
}

export async function exportEncryptedBackupFile(password: string): Promise<string> {
  const plainJson = await buildBackupJsonString();
  const encrypted = await encryptBackupText(plainJson, password);
  const stamp = new Date().toISOString().slice(0, 10);
  const fileName = `TabiLedger_Encrypted_${stamp}.tlbackup`;
  await deliverTextFile(fileName, encrypted, 'application/json');
  await updateSettingsPatch({ lastBackupAt: new Date().toISOString() });
  return fileName;
}

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function safeParseJson<T>(rawText: string): T {
  return JSON.parse(rawText, (key, value) => {
    if (DANGEROUS_KEYS.has(key)) return undefined;
    return value;
  }) as T;
}

export async function importFullBackupJson(rawText: string): Promise<{
  transactionsCount: number;
  receiptsCount: number;
}> {
  const parsed = safeParseJson<Partial<TabiLedgerBackupPayload>>(rawText);
  if (
    parsed.schemaVersion !== 1 ||
    !Array.isArray(parsed.wallets) ||
    !Array.isArray(parsed.trips) ||
    !Array.isArray(parsed.categories) ||
    !Array.isArray(parsed.transactions)
  ) {
    throw new Error('Invalid TabiLedger backup format');
  }

  const wallets = parsed.wallets;
  const trips = parsed.trips;
  const tripBudgets = Array.isArray(parsed.tripBudgets) ? parsed.tripBudgets : [];
  const categories = parsed.categories;
  const transactions = parsed.transactions;
  const receipts = Array.isArray(parsed.receipts) ? parsed.receipts : [];
  const plannedItems = Array.isArray(parsed.plannedItems) ? parsed.plannedItems : [];

  await db.transaction(
    'rw',
    [
      db.wallets,
      db.trips,
      db.tripBudgets,
      db.categories,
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
      await db.categories.clear();
      await db.wallets.clear();

      if (wallets.length) await db.wallets.bulkPut(wallets);
      if (trips.length) await db.trips.bulkPut(trips);
      if (tripBudgets.length) await db.tripBudgets.bulkPut(tripBudgets);
      if (categories.length) await db.categories.bulkPut(categories);
      if (transactions.length) await db.transactions.bulkPut(transactions);
      if (receipts.length) await db.receipts.bulkPut(receipts);
      if (plannedItems.length) await db.plannedItems.bulkPut(plannedItems);

      if (parsed.settings) {
        const current = await db.settings.get('default');
        await db.settings.put({
          ...parsed.settings,
          id: 'default',
          supabaseUrl: current?.supabaseUrl ?? parsed.settings.supabaseUrl,
          supabaseAnonKey: current?.supabaseAnonKey ?? parsed.settings.supabaseAnonKey,
          geminiApiKey: current?.geminiApiKey ?? parsed.settings.geminiApiKey,
          pinHash: parsed.settings.pinHash ?? current?.pinHash,
          pinSalt: parsed.settings.pinSalt ?? current?.pinSalt,
        });
      }
    },
  );

  return {
    transactionsCount: transactions.length,
    receiptsCount: receipts.length,
  };
}

export async function importBackupFileText(
  rawText: string,
  password?: string,
): Promise<{
  transactionsCount: number;
  receiptsCount: number;
  wasEncrypted: boolean;
}> {
  if (isEncryptedBackupText(rawText)) {
    if (!password) {
      throw new Error('PASSWORD_REQUIRED');
    }
    const decrypted = await decryptBackupText(rawText, password);
    const res = await importFullBackupJson(decrypted);
    return { ...res, wasEncrypted: true };
  }
  const res = await importFullBackupJson(rawText);
  return { ...res, wasEncrypted: false };
}
