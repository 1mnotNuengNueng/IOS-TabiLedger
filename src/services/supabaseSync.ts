import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { db } from '../db/database';
import { compressReceiptImage } from '../db/imageUtils';
import type {
  Category,
  ReceiptAttachment,
  Transaction,
  Trip,
  TripBudget,
  Wallet,
} from '../types/models';

let cachedClient: SupabaseClient | null = null;
let cachedSignature = '';

export function getSupabaseClient(url?: string, anonKey?: string): SupabaseClient | null {
  const cleanUrl = url?.trim();
  const cleanKey = anonKey?.trim();
  if (!cleanUrl || !cleanKey) return null;

  const sig = `${cleanUrl}::${cleanKey}`;
  if (cachedClient && cachedSignature === sig) {
    return cachedClient;
  }
  cachedClient = createClient(cleanUrl, cleanKey);
  cachedSignature = sig;
  return cachedClient;
}

export async function getCurrentSupabaseUser(
  url?: string,
  anonKey?: string,
): Promise<User | null> {
  const client = getSupabaseClient(url, anonKey);
  if (!client) return null;
  const { data } = await client.auth.getUser();
  return data.user ?? null;
}

export async function signInSupabase(
  url: string,
  anonKey: string,
  email: string,
  password: string,
): Promise<User> {
  const client = getSupabaseClient(url, anonKey);
  if (!client) throw new Error('Supabase URL and Anon Key are required');
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user) throw error ?? new Error('Sign in failed');
  return data.user;
}

export async function signUpSupabase(
  url: string,
  anonKey: string,
  email: string,
  password: string,
): Promise<User | null> {
  const client = getSupabaseClient(url, anonKey);
  if (!client) throw new Error('Supabase URL and Anon Key are required');
  const { data, error } = await client.auth.signUp({ email, password });
  if (error) throw error;
  return data.user;
}

export async function signOutSupabase(url?: string, anonKey?: string): Promise<void> {
  const client = getSupabaseClient(url, anonKey);
  if (!client) return;
  await client.auth.signOut();
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, body] = dataUrl.split(',');
  const mimeMatch = header.match(/data:([^;]+)/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  if (header.includes(';base64')) {
    const bin = atob(body);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }
  return new Blob([decodeURIComponent(body)], { type: mime });
}

export async function syncWithSupabase(
  url: string,
  anonKey: string,
): Promise<{ pushed: number; pulled: number; syncedAt: string }> {
  const client = getSupabaseClient(url, anonKey);
  if (!client) throw new Error('Supabase not configured');

  const { data: userRes, error: userErr } = await client.auth.getUser();
  if (userErr || !userRes.user) {
    throw new Error('Please sign in to Supabase first');
  }
  const userId = userRes.user.id;
  let pushed = 0;
  let pulled = 0;

  // 1. Push local tables
  const [wallets, trips, budgets, categories, transactions, receipts] = await Promise.all([
    db.wallets.toArray(),
    db.trips.toArray(),
    db.tripBudgets.toArray(),
    db.categories.toArray(),
    db.transactions.toArray(),
    db.receipts.toArray(),
  ]);

  if (wallets.length > 0) {
    const { error } = await client.from('wallets').upsert(
      wallets.map((w) => ({
        id: w.id,
        user_id: userId,
        name: w.name,
        type: w.type,
        currency: w.currency,
        initial_balance: w.initialBalance,
        color: w.color,
        icon: w.icon,
        archived: w.archived,
        updated_at: w.updatedAt,
      })),
    );
    if (error) throw error;
    pushed += wallets.length;
  }

  if (categories.length > 0) {
    const { error } = await client.from('categories').upsert(
      categories.map((c) => ({
        id: c.id,
        user_id: userId,
        name_th: c.nameTh,
        name_en: c.nameEn,
        type: c.type,
        icon: c.icon,
        color: c.color,
        scope: c.scope,
        cost_group: c.costGroup,
        default_reimbursable: c.defaultReimbursable,
        is_fixed_cost: c.isFixedCost,
        sort_order: c.sortOrder,
        updated_at: c.updatedAt,
      })),
    );
    if (error) throw error;
    pushed += categories.length;
  }

  if (trips.length > 0) {
    const { error } = await client.from('trips').upsert(
      trips.map((t) => ({
        id: t.id,
        user_id: userId,
        name: t.name,
        destination: t.destination,
        prefix_code: t.prefixCode,
        start_date: t.startDate,
        end_date: t.endDate,
        base_currency: t.baseCurrency,
        target_currency: t.targetCurrency,
        total_budget_target: t.totalBudgetTarget,
        default_fx_rate: t.defaultFxRate,
        status: t.status,
        funding_sources: t.fundingSources,
        side_trips: t.sideTrips ?? [],
        notes: t.notes,
        updated_at: t.updatedAt,
      })),
    );
    if (error) throw error;
    pushed += trips.length;
  }

  if (budgets.length > 0) {
    const { error } = await client.from('trip_budgets').upsert(
      budgets.map((b) => ({
        id: b.id,
        user_id: userId,
        trip_id: b.tripId,
        category_id: b.categoryId,
        budget_amount_target: b.budgetAmountTarget,
        is_recurring: b.isRecurring,
        due_day: b.dueDay ?? null,
        monthly_amount_target: b.monthlyAmountTarget ?? null,
        updated_at: b.updatedAt,
      })),
    );
    if (error) throw error;
    pushed += budgets.length;
  }

  const pendingTxs = transactions.filter((t) => t.syncStatus !== 'synced');
  if (pendingTxs.length > 0) {
    const { error } = await client.from('transactions').upsert(
      pendingTxs.map((t) => ({
        id: t.id,
        user_id: userId,
        type: t.type,
        transaction_date: t.transactionDate,
        receipt_date: t.receiptDate,
        amount: t.amount,
        currency: t.currency,
        fx_rate: t.fxRate,
        thb_amount: t.thbAmount,
        wallet_id: t.walletId,
        to_wallet_id: t.toWalletId ?? null,
        trip_id: t.tripId ?? null,
        category_id: t.categoryId ?? null,
        merchant: t.merchant,
        note: t.note,
        expense_phase: t.expensePhase ?? null,
        tags: t.tags ?? [],
        reimbursement_status: t.reimbursementStatus,
        voucher_code: t.voucherCode ?? null,
        recurring_rule_id: t.recurringRuleId ?? null,
        created_at: t.createdAt,
        updated_at: t.updatedAt,
      })),
    );
    if (error) throw error;
    await db.transactions.bulkPut(
      pendingTxs.map((t) => ({ ...t, syncStatus: 'synced' as const })),
    );
    pushed += pendingTxs.length;
  }

  for (const r of receipts) {
    let remotePath = r.remotePath;
    if (!remotePath && r.dataUrl) {
      remotePath = `${userId}/${r.transactionId}/${r.id}_${r.fileName}`;
      const blob = dataUrlToBlob(r.dataUrl);
      const { error: uploadErr } = await client.storage
        .from('receipts')
        .upload(remotePath, blob, { upsert: true, contentType: r.mimeType });
      if (uploadErr) throw uploadErr;
    }
    const { error: recErr } = await client.from('receipts').upsert({
      id: r.id,
      user_id: userId,
      transaction_id: r.transactionId,
      file_name: r.fileName,
      mime_type: r.mimeType,
      size_bytes: r.sizeBytes,
      captured_at: r.capturedAt,
      remote_path: remotePath ?? null,
      ocr_metadata: r.ocrMetadata ?? null,
      updated_at: r.updatedAt,
    });
    if (recErr) throw recErr;
    if (r.syncStatus !== 'synced' || remotePath !== r.remotePath) {
      await db.receipts.put({ ...r, remotePath, syncStatus: 'synced' });
      pushed += 1;
    }
  }

  // 2. Pull latest from Supabase (last-write-wins by updatedAt)
  const [remWallets, remCats, remTrips, remBudgets, remTxs, remReceipts] = await Promise.all([
    client.from('wallets').select('*'),
    client.from('categories').select('*'),
    client.from('trips').select('*'),
    client.from('trip_budgets').select('*'),
    client.from('transactions').select('*'),
    client.from('receipts').select('*'),
  ]);

  if (remWallets.data) {
    for (const rw of remWallets.data) {
      const local = await db.wallets.get(rw.id);
      if (!local || rw.updated_at > local.updatedAt) {
        const w: Wallet = {
          id: rw.id,
          name: rw.name,
          type: rw.type,
          currency: rw.currency,
          initialBalance: Number(rw.initial_balance),
          color: rw.color,
          icon: rw.icon,
          archived: Boolean(rw.archived),
          updatedAt: rw.updated_at,
          syncStatus: 'synced',
        };
        await db.wallets.put(w);
        pulled += 1;
      }
    }
  }

  if (remCats.data) {
    for (const rc of remCats.data) {
      const local = await db.categories.get(rc.id);
      if (!local || rc.updated_at > local.updatedAt) {
        const c: Category = {
          id: rc.id,
          nameTh: rc.name_th,
          nameEn: rc.name_en,
          type: rc.type,
          icon: rc.icon,
          color: rc.color,
          scope: rc.scope,
          costGroup: rc.cost_group,
          defaultReimbursable: Boolean(rc.default_reimbursable),
          isFixedCost: Boolean(rc.is_fixed_cost),
          sortOrder: Number(rc.sort_order),
          updatedAt: rc.updated_at,
          syncStatus: 'synced',
        };
        await db.categories.put(c);
        pulled += 1;
      }
    }
  }

  if (remTrips.data) {
    for (const rt of remTrips.data) {
      const local = await db.trips.get(rt.id);
      if (!local || rt.updated_at > local.updatedAt) {
        const t: Trip = {
          id: rt.id,
          name: rt.name,
          destination: rt.destination,
          prefixCode: rt.prefix_code,
          startDate: rt.start_date,
          endDate: rt.end_date,
          baseCurrency: rt.base_currency,
          targetCurrency: rt.target_currency,
          totalBudgetTarget: Number(rt.total_budget_target),
          defaultFxRate: Number(rt.default_fx_rate),
          status: rt.status,
          fundingSources: rt.funding_sources || [],
          sideTrips: Array.isArray(rt.side_trips) ? rt.side_trips : [],
          notes: rt.notes || '',
          updatedAt: rt.updated_at,
          syncStatus: 'synced',
        };
        await db.trips.put(t);
        pulled += 1;
      }
    }
  }

  if (remBudgets.data) {
    for (const rb of remBudgets.data) {
      const local = await db.tripBudgets.get(rb.id);
      if (!local || rb.updated_at > local.updatedAt) {
        const b: TripBudget = {
          id: rb.id,
          tripId: rb.trip_id,
          categoryId: rb.category_id,
          budgetAmountTarget: Number(rb.budget_amount_target),
          isRecurring: Boolean(rb.is_recurring),
          dueDay: rb.due_day ?? undefined,
          monthlyAmountTarget: rb.monthly_amount_target ? Number(rb.monthly_amount_target) : undefined,
          updatedAt: rb.updated_at,
          syncStatus: 'synced',
        };
        await db.tripBudgets.put(b);
        pulled += 1;
      }
    }
  }

  if (remTxs.data) {
    for (const rx of remTxs.data) {
      const local = await db.transactions.get(rx.id);
      if (!local || rx.updated_at > local.updatedAt) {
        const t: Transaction = {
          id: rx.id,
          type: rx.type,
          transactionDate: rx.transaction_date,
          receiptDate: rx.receipt_date,
          amount: Number(rx.amount),
          currency: rx.currency,
          fxRate: Number(rx.fx_rate),
          thbAmount: Number(rx.thb_amount),
          walletId: rx.wallet_id,
          toWalletId: rx.to_wallet_id ?? undefined,
          tripId: rx.trip_id ?? undefined,
          categoryId: rx.category_id ?? undefined,
          merchant: rx.merchant || '',
          note: rx.note || '',
          expensePhase: rx.expense_phase ?? undefined,
          tags: Array.isArray(rx.tags) ? rx.tags : [],
          reimbursementStatus: rx.reimbursement_status,
          voucherCode: rx.voucher_code ?? undefined,
          recurringRuleId: rx.recurring_rule_id ?? undefined,
          createdAt: rx.created_at,
          updatedAt: rx.updated_at,
          syncStatus: 'synced',
        };
        await db.transactions.put(t);
        pulled += 1;
      }
    }
  }

  if (remReceipts.data) {
    for (const rr of remReceipts.data) {
      const local = await db.receipts.get(rr.id);
      if ((!local || rr.updated_at > local.updatedAt) && rr.remote_path) {
        const { data: blobData } = await client.storage
          .from('receipts')
          .download(rr.remote_path);
        if (blobData) {
          const compressed = await compressReceiptImage(blobData);
          const item: ReceiptAttachment = {
            id: rr.id,
            transactionId: rr.transaction_id,
            fileName: rr.file_name,
            mimeType: compressed.mimeType,
            dataUrl: compressed.dataUrl,
            thumbnailUrl: compressed.thumbnailUrl,
            sizeBytes: compressed.sizeBytes,
            capturedAt: rr.captured_at,
            remotePath: rr.remote_path,
            ocrMetadata: rr.ocr_metadata ?? undefined,
            updatedAt: rr.updated_at,
            syncStatus: 'synced',
          };
          await db.receipts.put(item);
          pulled += 1;
        }
      }
    }
  }

  const syncedAt = new Date().toISOString();
  return { pushed, pulled, syncedAt };
}
