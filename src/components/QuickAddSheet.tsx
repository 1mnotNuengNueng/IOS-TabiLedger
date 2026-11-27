import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Camera,
  Check,
  ImagePlus,
  Loader2,
  Plane,
  Receipt,
  Repeat,
  Sparkles,
  Tag,
  Trash2,
} from 'lucide-react';
import { AppDialog } from './AppDialog';
import { CategoryIcon } from './CategoryIcon';
import { FintechKeypad } from './FintechKeypad';
import {
  createId,
  db,
  deleteTransactionCascade,
  saveTransactionWithReceipts,
} from '../db/database';
import { useApp } from '../store/AppContext';
import { analyzeReceiptWithGemini } from '../services/aiOcrService';
import { addDaysIso, getLocalIsoDate, inferExpensePhase } from '../services/analyticsService';
import { captureReceiptPhoto, type CapturedPhoto } from '../services/cameraService';
import { formatCurrency, roundMoney, toJpy, toThb, convertCurrency } from '../services/fxService';
import { buildNextVoucherCode } from '../services/voucherService';
import type {
  CurrencyCode,
  PlannedExpenseItem,
  PlanPriority,
  ReceiptAttachment,
  ReceiptOcrMetadata,
  ReimbursementStatus,
  Transaction,
  TransactionType,
} from '../types/models';

const PRESET_TAGS = ['KyotoWeekend', 'MtFuji', 'Osaka', 'PreTripFlight', 'DormSetup'];

export const QuickAddSheet: React.FC = () => {
  const {
    t,
    settings,
    wallets,
    trips,
    categories,
    transactions,
    receipts,
    quickAddOpen,
    quickAddPrefill,
    closeQuickAdd,
    setActiveTab,
    notify,
  } = useApp();

  const editingTx = useMemo(
    () =>
      quickAddPrefill?.editingTransactionId
        ? transactions.find((tx) => tx.id === quickAddPrefill.editingTransactionId) ?? null
        : null,
    [quickAddPrefill?.editingTransactionId, transactions],
  );

  const [type, setType] = useState<TransactionType>('expense');
  const [entryMode, setEntryMode] = useState<'actual' | 'draft'>('actual');
  const [draftQtyStr, setDraftQtyStr] = useState('1');
  const [draftBestStr, setDraftBestStr] = useState('');
  const [draftWorstStr, setDraftWorstStr] = useState('');
  const [draftPriority, setDraftPriority] = useState<PlanPriority>('essential');
  const [amountStr, setAmountStr] = useState('0');
  const [currency, setCurrency] = useState<CurrencyCode>('JPY');
  const [fxRateStr, setFxRateStr] = useState('0.23');
  const [transactionDate, setTransactionDate] = useState(getLocalIsoDate(0));
  const [receiptDate, setReceiptDate] = useState(getLocalIsoDate(0));
  const [separateReceiptDate, setSeparateReceiptDate] = useState(false);
  const [walletId, setWalletId] = useState('');
  const [toWalletId, setToWalletId] = useState('');
  const [tripId, setTripId] = useState<string>('');
  const [categoryId, setCategoryId] = useState<string>('');
  const [merchant, setMerchant] = useState('');
  const [note, setNote] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState('');
  const [reimbursementStatus, setReimbursementStatus] =
    useState<ReimbursementStatus>('personal');
  const [existingReceipts, setExistingReceipts] = useState<ReceiptAttachment[]>([]);
  const [removedReceiptIds, setRemovedReceiptIds] = useState<string[]>([]);
  const [newPhotos, setNewPhotos] = useState<CapturedPhoto[]>([]);
  const [lastOcrMeta, setLastOcrMeta] = useState<ReceiptOcrMetadata | undefined>(undefined);
  const [scanningAi, setScanningAi] = useState(false);
  const [aiMissingKeyPrompt, setAiMissingKeyPrompt] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const formId = useId();
  const dateInputRef = useRef<HTMLInputElement>(null);
  const wasOpenRef = useRef(false);
  const lastPrefillRef = useRef<typeof quickAddPrefill>(null);
  const hydratedTargetRef = useRef<string | null>(null);

  const recentMerchants = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    const sorted = [...transactions].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
    for (const tx of sorted) {
      const m = tx.merchant?.trim();
      if (m && !seen.has(m)) {
        seen.add(m);
        list.push(m);
        if (list.length >= 5) break;
      }
    }
    return list;
  }, [transactions]);

  // Hydrate form once per open session / prefill change (not on background live-query refreshes)
  useEffect(() => {
    if (!quickAddOpen) {
      wasOpenRef.current = false;
      lastPrefillRef.current = null;
      hydratedTargetRef.current = null;
      return;
    }

    const targetId = editingTx?.id ?? '__new__';
    const prefillChanged = lastPrefillRef.current !== quickAddPrefill;
    if (
      wasOpenRef.current &&
      !prefillChanged &&
      hydratedTargetRef.current === targetId
    ) {
      return;
    }

    wasOpenRef.current = true;
    lastPrefillRef.current = quickAddPrefill;
    hydratedTargetRef.current = targetId;
    setConfirmDelete(false);

    const today = getLocalIsoDate(0);
    if (editingTx) {
      setEntryMode('actual');
      setDraftQtyStr('1');
      setDraftBestStr('');
      setDraftWorstStr('');
      setDraftPriority('essential');
      setType(editingTx.type);
      setAmountStr(String(editingTx.amount));
      setCurrency(editingTx.currency);
      setFxRateStr(String(editingTx.fxRate));
      setTransactionDate(editingTx.transactionDate);
      setReceiptDate(editingTx.receiptDate);
      setSeparateReceiptDate(editingTx.receiptDate !== editingTx.transactionDate);
      setWalletId(editingTx.walletId);
      setToWalletId(editingTx.toWalletId ?? '');
      setTripId(editingTx.tripId ?? '');
      setCategoryId(editingTx.categoryId ?? '');
      setMerchant(editingTx.merchant);
      setNote(editingTx.note);
      setTags(editingTx.tags ?? []);
      setReimbursementStatus(editingTx.reimbursementStatus);
      setExistingReceipts(receipts.filter((r) => r.transactionId === editingTx.id));
      setRemovedReceiptIds([]);
      setNewPhotos([]);
      return;
    }

    const activeContextTrip =
      trips.find((tr) => tr.id === settings.activeContextId) ?? null;
    const defaultTripId =
      quickAddPrefill?.tripId !== undefined
        ? quickAddPrefill.tripId
        : activeContextTrip?.id ?? '';
    const linkedTrip = trips.find((tr) => tr.id === defaultTripId) ?? null;

    const nextType = quickAddPrefill?.type ?? 'expense';
    const nextCurrency: CurrencyCode =
      quickAddPrefill?.currency ?? (linkedTrip ? linkedTrip.targetCurrency : 'THB');
    const defaultWallet =
      wallets.find(
        (w) =>
          !w.archived &&
          w.currency === nextCurrency &&
          w.type !== 'ic_card',
      ) ??
      wallets.find((w) => !w.archived && w.currency === nextCurrency) ??
      wallets[0];
    const defaultToWallet =
      wallets.find((w) => !w.archived && w.id !== defaultWallet?.id) ?? wallets[1] ?? defaultWallet;

    const matchingCats = categories.filter(
      (c) => c.type === (nextType === 'income' ? 'income' : 'expense'),
    );
    const initialCat =
      matchingCats.find((c) => c.id === quickAddPrefill?.categoryId) ??
      matchingCats.find((c) => c.id === 'cat_food') ??
      matchingCats[0];

    const txDate = quickAddPrefill?.transactionDate ?? today;
    const recDate = quickAddPrefill?.receiptDate ?? txDate;

    setType(nextType);
    setEntryMode(
      nextType === 'expense' ? quickAddPrefill?.initialEntryMode ?? 'actual' : 'actual',
    );
    setDraftQtyStr('1');
    setDraftBestStr('');
    setDraftWorstStr('');
    setDraftPriority('essential');
    setAmountStr(quickAddPrefill?.amount ? String(quickAddPrefill.amount) : '0');
    setCurrency(nextCurrency);
    setFxRateStr(String(linkedTrip?.defaultFxRate ?? settings.defaultFxRateJpyToThb));
    setTransactionDate(txDate);
    setReceiptDate(recDate);
    setSeparateReceiptDate(recDate !== txDate);
    setWalletId(quickAddPrefill?.walletId ?? defaultWallet?.id ?? '');
    setToWalletId(quickAddPrefill?.toWalletId ?? defaultToWallet?.id ?? '');
    setTripId(defaultTripId);
    setCategoryId(initialCat?.id ?? '');
    setMerchant(quickAddPrefill?.merchant ?? '');
    setNote(quickAddPrefill?.note ?? '');
    setTags(quickAddPrefill?.tags ?? []);
    setReimbursementStatus(
      quickAddPrefill?.reimbursementStatus ??
        (nextType === 'expense' && initialCat?.defaultReimbursable && defaultTripId
          ? 'claimable'
          : 'personal'),
    );
    setExistingReceipts([]);
    setRemovedReceiptIds([]);
    setNewPhotos(quickAddPrefill?.initialAttachments ?? []);
    setLastOcrMeta(undefined);
    setAiMissingKeyPrompt(false);
  }, [quickAddOpen, editingTx, quickAddPrefill]);

  const numericAmount = Number.parseFloat(amountStr) || 0;
  const numericFx = Number.parseFloat(fxRateStr) || settings.defaultFxRateJpyToThb || 0.23;
  const linkedTrip = trips.find((tr) => tr.id === tripId) ?? null;
  const effectivePhase = linkedTrip ? inferExpensePhase(transactionDate, linkedTrip) : 'in_trip';

  const visibleCategories = useMemo(() => {
    if (type === 'transfer') return [];
    const targetType = type === 'income' ? 'income' : 'expense';
    return categories.filter((c) => c.type === targetType);
  }, [categories, type]);

  const selectedCategory = categories.find((c) => c.id === categoryId);

  const handleCategorySelect = (catId: string) => {
    setCategoryId(catId);
    const cat = categories.find((c) => c.id === catId);
    if (cat && !editingTx && type === 'expense') {
      if (cat.defaultReimbursable && tripId) {
        setReimbursementStatus('claimable');
      } else if (!cat.defaultReimbursable) {
        setReimbursementStatus('personal');
      }
      if (cat.costGroup === 'pre_trip') {
        if (!tags.includes('PreTrip')) setTags((prev) => [...prev, 'PreTrip']);
      }
    }
  };

  const handleCapture = async (mode: 'camera' | 'gallery') => {
    const photo = await captureReceiptPhoto(mode);
    if (photo) {
      setNewPhotos((prev) => [...prev, photo]);
    }
  };

  const toggleTag = (raw: string) => {
    const clean = raw.replace(/^#/, '').trim();
    if (!clean) return;
    setTags((prev) =>
      prev.includes(clean) ? prev.filter((item) => item !== clean) : [...prev, clean],
    );
  };

  const applyDailyPreset = (
    preset: 'konbini' | 'transit' | 'suica' | 'flight' | 'sightseeing',
  ) => {
    const today = getLocalIsoDate(0);
    const defaultTrip = linkedTrip ?? trips[0] ?? null;
    if (preset === 'konbini') {
      setType('expense');
      setCurrency('JPY');
      setCategoryId('cat_food');
      setMerchant('7-Eleven');
      setWalletId(wallets.find((w) => w.id === 'w_ic_card')?.id ?? walletId);
      setTransactionDate(today);
      setReceiptDate(today);
      setSeparateReceiptDate(false);
      setReimbursementStatus('personal');
    } else if (preset === 'transit') {
      setType('expense');
      setCurrency('JPY');
      setCategoryId('cat_transit');
      setMerchant('JR / Subway');
      setWalletId(wallets.find((w) => w.id === 'w_ic_card')?.id ?? walletId);
      setTransactionDate(today);
      setReceiptDate(today);
      setSeparateReceiptDate(false);
    } else if (preset === 'suica') {
      setType('transfer');
      setCurrency('JPY');
      setAmountStr('3000');
      setMerchant('Suica Charge');
      setWalletId(wallets.find((w) => w.id === 'w_jpy_cash')?.id ?? walletId);
      setToWalletId(wallets.find((w) => w.id === 'w_ic_card')?.id ?? toWalletId);
      setTransactionDate(today);
      setReceiptDate(today);
      setSeparateReceiptDate(false);
      setReimbursementStatus('personal');
    } else if (preset === 'flight') {
      const preDate = defaultTrip
        ? addDaysIso(defaultTrip.startDate, -30)
        : addDaysIso(today, -30);
      setType('expense');
      setCurrency('THB');
      setCategoryId('cat_flights');
      setMerchant('ANA / AirAsia');
      setWalletId(wallets.find((w) => w.id === 'w_thb_bank')?.id ?? walletId);
      if (defaultTrip) setTripId(defaultTrip.id);
      setTransactionDate(preDate);
      setReceiptDate(preDate);
      setReimbursementStatus('claimable');
      setTags(['PreTripFlight']);
    } else if (preset === 'sightseeing') {
      setType('expense');
      setCurrency('JPY');
      setCategoryId('cat_sightseeing');
      setMerchant('');
      setWalletId(wallets.find((w) => w.id === 'w_travel_card')?.id ?? walletId);
      if (defaultTrip) setTripId(defaultTrip.id);
      setTransactionDate(today);
      setReceiptDate(today);
      setReimbursementStatus('personal');
      setTags(['KyotoWeekend']);
    }
  };

  const handleAiScanReceipt = async () => {
    const targetDataUrl = newPhotos[0]?.dataUrl ?? existingReceipts[0]?.dataUrl;
    if (!targetDataUrl) return;
    if (!settings.geminiApiKey?.trim()) {
      setAiMissingKeyPrompt(true);
      notify(t.quickAdd.aiMissingKey, 'info');
      return;
    }
    setAiMissingKeyPrompt(false);
    setScanningAi(true);
    try {
      const meta = await analyzeReceiptWithGemini(
        targetDataUrl,
        settings.geminiApiKey,
        categories,
      );
      setLastOcrMeta(meta);
      if (meta.detectedCurrency) {
        setCurrency(meta.detectedCurrency);
        const curWallet = wallets.find((w) => w.id === walletId);
        if (!curWallet || curWallet.currency !== meta.detectedCurrency) {
          const matched =
            wallets.find(
              (w) =>
                !w.archived &&
                w.currency === meta.detectedCurrency &&
                w.type !== 'ic_card',
            ) ?? wallets.find((w) => !w.archived && w.currency === meta.detectedCurrency);
          if (matched) setWalletId(matched.id);
        }
      }
      if (meta.detectedAmount) setAmountStr(String(meta.detectedAmount));
      if (meta.detectedMerchant) setMerchant(meta.detectedMerchant);
      if (meta.detectedDate) {
        setReceiptDate(meta.detectedDate);
        if (meta.detectedDate !== transactionDate) {
          setSeparateReceiptDate(true);
        }
      }
      if (meta.suggestedCategoryId) {
        handleCategorySelect(meta.suggestedCategoryId);
      }
      if (meta.summaryNote && !note.trim()) {
        setNote(
          meta.taxSummary ? `${meta.summaryNote} (${meta.taxSummary})` : meta.summaryNote,
        );
      }
      notify(
        settings.language === 'th'
          ? 'AI อ่านข้อมูลใบเสร็จเรียบร้อย ตรวจสอบก่อนกดบันทึกได้เลย'
          : 'Receipt scanned with AI — review fields and save',
        'success',
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'AI Scan failed', 'error');
    } finally {
      setScanningAi(false);
    }
  };

  const previewVoucherCode = useMemo(() => {
    if (entryMode === 'draft') return '';
    if (editingTx?.voucherCode) return editingTx.voucherCode;
    if (type !== 'expense') return '';
    if (reimbursementStatus === 'personal' && newPhotos.length === 0 && !tripId) return '';
    return buildNextVoucherCode(transactions, linkedTrip);
  }, [entryMode, editingTx?.voucherCode, type, reimbursementStatus, newPhotos.length, tripId, transactions, linkedTrip]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (numericAmount <= 0) {
      notify(
        settings.language === 'th' ? 'กรุณาระบุจำนวนเงินมากกว่า 0' : 'Enter an amount greater than 0',
        'warning',
      );
      return;
    }
    setSaving(true);
    try {
      const now = new Date().toISOString();

      if (!editingTx && entryMode === 'draft' && type === 'expense') {
        const targetTripId = tripId || trips[0]?.id || '';
        if (!targetTripId) {
          notify(
            settings.language === 'th'
              ? 'กรุณาสร้างหรือเลือกทริปก่อนบันทึกรายการแบบร่าง'
              : 'Create or select a trip before saving a draft plan item',
            'warning',
          );
          return;
        }
        const targetTrip = trips.find((tr) => tr.id === targetTripId) ?? null;
        const cleanUnitAmt =
          currency === 'JPY' ? Math.round(numericAmount) : roundMoney(numericAmount, 2);
        const qty = Math.max(1, Number.parseFloat(draftQtyStr) || 1);
        const bestAmt =
          draftBestStr.trim() === ''
            ? cleanUnitAmt
            : Math.max(0, Number.parseFloat(draftBestStr) || 0);
        const worstAmt =
          draftWorstStr.trim() === ''
            ? cleanUnitAmt
            : Math.max(0, Number.parseFloat(draftWorstStr) || 0);

        const planPayload: PlannedExpenseItem = {
          id: createId('plan'),
          tripId: targetTripId,
          title:
            merchant.trim() ||
            (settings.language === 'th'
              ? selectedCategory?.nameTh ?? 'รายการวางแผน'
              : selectedCategory?.nameEn ?? 'Draft Plan Item'),
          categoryId: categoryId || undefined,
          expensePhase: targetTrip ? inferExpensePhase(transactionDate, targetTrip) : 'in_trip',
          currency,
          quantity: qty,
          bestUnitAmount: bestAmt,
          baseUnitAmount: cleanUnitAmt,
          worstUnitAmount: worstAmt,
          priority: draftPriority,
          included: true,
          status: 'draft',
          tags,
          note: note.trim() || undefined,
          createdAt: now,
          updatedAt: now,
          syncStatus: 'pending',
        };
        await db.plannedItems.put(planPayload);
        notify(t.quickAdd.draftSavedToast, 'success');
        closeQuickAdd();
        return;
      }

      const txId = editingTx?.id ?? createId('tx');
      const finalReceiptDate = separateReceiptDate ? receiptDate : transactionDate;
      const thbEquivalent = toThb(numericAmount, currency, numericFx);
      const needsVoucher =
        type === 'expense' &&
        (reimbursementStatus !== 'personal' ||
          newPhotos.length > 0 ||
          existingReceipts.length > 0);
      const voucherCode =
        editingTx?.voucherCode ??
        (needsVoucher ? buildNextVoucherCode(transactions, linkedTrip) : undefined);

      const txPayload: Transaction = {
        id: txId,
        type,
        transactionDate,
        receiptDate: finalReceiptDate,
        amount: currency === 'JPY' ? Math.round(numericAmount) : roundMoney(numericAmount, 2),
        currency,
        fxRate: numericFx,
        thbAmount: thbEquivalent,
        walletId: walletId || wallets[0]?.id || 'w_thb_cash',
        toWalletId: type === 'transfer' ? toWalletId || undefined : undefined,
        tripId: tripId || undefined,
        categoryId: type === 'transfer' ? undefined : categoryId || undefined,
        merchant:
          merchant.trim() ||
          (type === 'transfer'
            ? t.quickAdd.transfer
            : settings.language === 'th'
              ? selectedCategory?.nameTh ?? ''
              : selectedCategory?.nameEn ?? ''),
        note: note.trim(),
        expensePhase: linkedTrip ? inferExpensePhase(transactionDate, linkedTrip) : undefined,
        tags,
        reimbursementStatus: type === 'expense' ? reimbursementStatus : 'personal',
        voucherCode,
        recurringRuleId: editingTx?.recurringRuleId,
        createdAt: editingTx?.createdAt ?? now,
        updatedAt: now,
        syncStatus: 'pending',
      };

      const attachmentsToCreate: ReceiptAttachment[] = newPhotos.map((p, idx) => ({
        id: createId('rc'),
        transactionId: txId,
        fileName: p.fileName,
        mimeType: p.mimeType,
        dataUrl: p.dataUrl,
        thumbnailUrl: p.thumbnailUrl,
        sizeBytes: p.sizeBytes,
        capturedAt: now,
        ocrMetadata: idx === 0 ? lastOcrMeta : undefined,
        updatedAt: now,
        syncStatus: 'pending',
      }));

      await saveTransactionWithReceipts(txPayload, attachmentsToCreate, removedReceiptIds);

      if (!editingTx && quickAddPrefill?.sourcePlannedItemId) {
        const linkedDraft = await db.plannedItems.get(quickAddPrefill.sourcePlannedItemId);
        if (linkedDraft) {
          await db.plannedItems.put({
            ...linkedDraft,
            status: 'converted',
            convertedTransactionId: txId,
            updatedAt: now,
            syncStatus: 'pending',
          });
        }
      }

      const isBackdatedPreTrip =
        linkedTrip && txPayload.expensePhase === 'pre_trip';
      notify(
        editingTx
          ? settings.language === 'th'
            ? 'อัปเดตรายการแล้ว'
            : 'Transaction updated'
          : quickAddPrefill?.sourcePlannedItemId
            ? t.quickAdd.draftConvertedToast
            : settings.language === 'th'
              ? `บันทึกแล้ว${voucherCode ? ` (${voucherCode})` : ''}${isBackdatedPreTrip ? ' • จัดเก็บใน "ก่อนเดินทาง"' : ''}`
              : `Saved${voucherCode ? ` (${voucherCode})` : ''}${isBackdatedPreTrip ? ' • Stored under Pre-Trip' : ''}`,
        'success',
      );
      closeQuickAdd();
    } catch (err) {
      notify(
        err instanceof Error
          ? err.message
          : settings.language === 'th'
            ? 'บันทึกไม่สำเร็จ กรุณาลองใหม่'
            : 'Save failed, please try again',
        'error',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!editingTx || saving) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    try {
      await deleteTransactionCascade(editingTx.id);
      setConfirmDelete(false);
      notify(settings.language === 'th' ? 'ลบรายการแล้ว' : 'Transaction deleted', 'info');
      closeQuickAdd();
    } catch (err) {
      notify(
        err instanceof Error
          ? err.message
          : settings.language === 'th'
            ? 'ลบรายการไม่สำเร็จ'
            : 'Failed to delete transaction',
        'error',
      );
    }
  };

  const equivalentPreview =
    currency === 'JPY'
      ? formatCurrency(toThb(numericAmount, 'JPY', numericFx), 'THB')
      : formatCurrency(toJpy(numericAmount, 'THB', numericFx), 'JPY');

  const todayStr = getLocalIsoDate(0);
  const yesterdayStr = getLocalIsoDate(-1);

  const footerActions = (
    <div className="flex items-center gap-2">
      {editingTx && (
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleDelete()}
          className={`flex min-h-[46px] items-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-semibold transition disabled:opacity-60 ${
            confirmDelete
              ? 'bg-rose-600 text-white hover:bg-rose-700'
              : 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300'
          }`}
        >
          <Trash2 className="h-4 w-4" />
          <span>{confirmDelete ? t.security.confirmDeleteTx : t.actions.delete}</span>
        </button>
      )}
      <button
        type="button"
        disabled={saving}
        onClick={closeQuickAdd}
        className="min-h-[46px] flex-1 rounded-xl border border-slate-200 bg-white py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
      >
        {t.actions.cancel}
      </button>
      <button
        type="submit"
        form={formId}
        disabled={saving}
        className={`flex min-h-[46px] flex-[2] items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold text-white shadow-sm transition disabled:opacity-60 ${
          entryMode === 'draft' && !editingTx
            ? 'bg-amber-600 hover:bg-amber-700'
            : 'bg-indigo-600 hover:bg-indigo-700'
        }`}
      >
        {saving ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Check className="h-4 w-4" />
        )}
        <span>
          {saving
            ? settings.language === 'th'
              ? 'กำลังบันทึก...'
              : 'Saving...'
            : entryMode === 'draft' && !editingTx
              ? t.quickAdd.saveDraftBtn
              : t.actions.save}
        </span>
      </button>
    </div>
  );

  return (
    <AppDialog
      open={quickAddOpen}
      onClose={closeQuickAdd}
      title={editingTx ? t.quickAdd.titleEdit : t.quickAdd.titleNew}
      subtitle={
        previewVoucherCode
          ? `${t.quickAdd.voucherAuto}: ${previewVoucherCode}`
          : undefined
      }
      variant="sheet"
      dismissOnBackdrop={false}
      footer={footerActions}
    >
      <form
        id={formId}
        noValidate
        onSubmit={(e) => void handleSubmit(e)}
        className="space-y-3 p-4 sm:p-5"
      >
        {/* 1-Tap Everyday Presets Bar */}
        {!editingTx && (
          <div>
            <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {t.quickAdd.presetsLabel}
            </div>
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {(
                [
                  { id: 'konbini', label: t.quickAdd.presetKonbini },
                  { id: 'transit', label: t.quickAdd.presetTransit },
                  { id: 'suica', label: t.quickAdd.presetSuica },
                  { id: 'flight', label: t.quickAdd.presetFlight },
                  { id: 'sightseeing', label: t.quickAdd.presetSightseeing },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyDailyPreset(p.id)}
                  className="shrink-0 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-indigo-400 hover:bg-indigo-50/60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-indigo-500"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Segmented Type Selector */}
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800/80">
          {(['expense', 'income', 'transfer'] as TransactionType[]).map((item) => {
            const active = type === item;
            return (
              <button
                key={item}
                type="button"
                onClick={() => {
                  setType(item);
                  if (item !== 'expense') {
                    setReimbursementStatus('personal');
                    setEntryMode('actual');
                  }
                  if (item === 'transfer') {
                    const activeList = wallets.filter((w) => !w.archived);
                    if (!toWalletId || toWalletId === walletId) {
                      const alt = activeList.find((w) => w.id !== walletId);
                      if (alt) setToWalletId(alt.id);
                    }
                  }
                }}
                className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                }`}
              >
                {t.quickAdd[item]}
              </button>
            );
          })}
        </div>

        {/* Actual vs Draft / Planning Toggle (New Expenses only) */}
        {!editingTx && type === 'expense' && (
          <div className="space-y-1.5">
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200/80 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-900/60">
              <button
                type="button"
                aria-pressed={entryMode === 'actual'}
                onClick={() => setEntryMode('actual')}
                className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                  entryMode === 'actual'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                {t.quickAdd.modeActual}
              </button>
              <button
                type="button"
                aria-pressed={entryMode === 'draft'}
                onClick={() => setEntryMode('draft')}
                className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                  entryMode === 'draft'
                    ? 'bg-amber-500 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                {t.quickAdd.modeDraft}
              </button>
            </div>
            {entryMode === 'draft' && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-[11px] font-medium text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-200">
                {t.quickAdd.draftNotice}
              </div>
            )}
          </div>
        )}

        {/* Hero Amount + 1-Tap Currency Flip + FX Snapshot */}
        <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/60">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                const nextCur: CurrencyCode = currency === 'JPY' ? 'THB' : 'JPY';
                setCurrency(nextCur);
                if (!editingTx) {
                  const curWallet = wallets.find((w) => w.id === walletId);
                  if (!curWallet || curWallet.currency !== nextCur) {
                    const matched =
                      wallets.find(
                        (w) => !w.archived && w.currency === nextCur && w.type !== 'ic_card',
                      ) ?? wallets.find((w) => !w.archived && w.currency === nextCur);
                    if (matched) setWalletId(matched.id);
                  }
                }
              }}
              className={`flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-bold shadow-xs transition active:scale-95 ${
                currency === 'JPY'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-emerald-600 text-white'
              }`}
            >
              <span>{currency === 'JPY' ? '¥ JPY' : '฿ THB'}</span>
              <Repeat className="h-3.5 w-3.5 opacity-80" />
            </button>

            <input
              type="text"
              inputMode="decimal"
              autoFocus
              aria-label={t.quickAdd.amount}
              value={amountStr === '0' ? '' : amountStr}
              placeholder="0"
              onChange={(e) => {
                const cleaned = e.target.value.replace(/[^0-9.]/g, '');
                setAmountStr(cleaned === '' ? '0' : cleaned);
              }}
              className="tabular-nums w-full bg-transparent text-right text-3xl font-bold tracking-tight text-slate-900 outline-none placeholder:text-slate-300 dark:text-white dark:placeholder:text-slate-600"
            />
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-2 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <span className="tabular-nums font-semibold">≈ {equivalentPreview}</span>
            <label className="flex items-center gap-1.5">
              <span>{t.quickAdd.fxSnapshot}: 1 ¥ = ฿</span>
              <input
                type="number"
                step="0.0001"
                min="0.05"
                max="2"
                value={fxRateStr}
                onChange={(e) => setFxRateStr(e.target.value)}
                className="tabular-nums w-16 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-right text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </label>
          </div>
        </div>

        {/* Built-in Thumb Keypad on Mobile */}
        <FintechKeypad
          value={amountStr}
          onChange={setAmountStr}
          allowDecimal={currency === 'THB'}
        />

        {/* Backdate & Separate Receipt Date Row */}
        <div className="space-y-2 rounded-xl border border-slate-200/80 p-3 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
              <Calendar className="h-3.5 w-3.5 text-indigo-500" />
              {t.quickAdd.paymentDate}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setTransactionDate(todayStr)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  transactionDate === todayStr
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {t.quickAdd.today}
              </button>
              <button
                type="button"
                onClick={() => setTransactionDate(yesterdayStr)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  transactionDate === yesterdayStr
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {t.quickAdd.yesterday}
              </button>
              <input
                ref={dateInputRef}
                type="date"
                aria-label={t.quickAdd.paymentDate}
                value={transactionDate}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val) {
                    setTransactionDate(val);
                    if (!separateReceiptDate) setReceiptDate(val);
                  }
                }}
                className="tabular-nums rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
          </div>

          {linkedTrip && effectivePhase === 'pre_trip' && (
            <div className="flex items-start gap-2 rounded-lg bg-sky-50 px-2.5 py-2 text-[11px] font-medium text-sky-800 dark:bg-sky-500/15 dark:text-sky-300">
              <Plane className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{t.quickAdd.preTripHint}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <input
                type="checkbox"
                checked={separateReceiptDate}
                onChange={(e) => {
                  setSeparateReceiptDate(e.target.checked);
                  if (!e.target.checked) setReceiptDate(transactionDate);
                }}
                className="h-3.5 w-3.5 rounded"
              />
              <span>{t.quickAdd.diffReceiptDate}</span>
            </label>

            {separateReceiptDate && (
              <input
                type="date"
                aria-label={t.quickAdd.receiptDate}
                value={receiptDate}
                onChange={(e) => e.target.value && setReceiptDate(e.target.value)}
                className="tabular-nums rounded-lg border border-indigo-200 bg-indigo-50/40 px-2.5 py-1 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 dark:border-indigo-500/40 dark:bg-slate-800 dark:text-slate-100"
              />
            )}
          </div>
        </div>

        {/* Direct Receipt Photo Capture Strip */}
        {type !== 'transfer' && entryMode === 'actual' && (
          <div className="space-y-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/50 p-3 dark:border-slate-700 dark:bg-slate-900/40">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCapture('camera')}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-slate-800 shadow-xs ring-1 ring-slate-200 transition hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-100 dark:ring-slate-700"
              >
                <Camera className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <span>{t.quickAdd.takePhoto}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleCapture('gallery')}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-slate-800 shadow-xs ring-1 ring-slate-200 transition hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-100 dark:ring-slate-700"
              >
                <ImagePlus className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <span>{t.quickAdd.pickPhoto}</span>
              </button>
            </div>

            {(existingReceipts.length > 0 || newPhotos.length > 0) && (
              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  {existingReceipts.map((r) => (
                    <div
                      key={r.id}
                      className="relative h-16 w-16 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700"
                    >
                      <img
                        src={r.thumbnailUrl || r.dataUrl}
                        alt={r.fileName}
                        className="h-full w-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setExistingReceipts((prev) => prev.filter((item) => item.id !== r.id));
                          setRemovedReceiptIds((prev) => [...prev, r.id]);
                        }}
                        className="absolute right-0.5 top-0.5 rounded bg-rose-600/90 p-0.5 text-white"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                  {newPhotos.map((p, idx) => (
                    <div
                      key={`${p.fileName}_${idx}`}
                      className="relative h-16 w-16 overflow-hidden rounded-lg border border-indigo-300 dark:border-indigo-700"
                    >
                      <img
                        src={p.thumbnailUrl || p.dataUrl}
                        alt={p.fileName}
                        className="h-full w-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setNewPhotos((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="absolute right-0.5 top-0.5 rounded bg-rose-600/90 p-0.5 text-white"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}

                  <button
                    type="button"
                    disabled={scanningAi}
                    onClick={() => void handleAiScanReceipt()}
                    className="ml-auto inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-sky-600 px-3 py-2 text-xs font-semibold text-white shadow-xs transition hover:opacity-95 disabled:opacity-60"
                  >
                    <Sparkles className={`h-3.5 w-3.5 ${scanningAi ? 'animate-spin' : ''}`} />
                    <span>{scanningAi ? t.quickAdd.aiScanning : t.quickAdd.aiScanBtn}</span>
                  </button>
                </div>

                {aiMissingKeyPrompt && (
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-indigo-50 px-3 py-2 text-[11px] text-indigo-800 dark:bg-indigo-500/15 dark:text-indigo-200">
                    <span>{t.quickAdd.aiMissingKey}</span>
                    <button
                      type="button"
                      onClick={() => {
                        closeQuickAdd();
                        setActiveTab('settings');
                      }}
                      className="shrink-0 rounded-md bg-indigo-600 px-2.5 py-1 font-bold text-white"
                    >
                      {t.quickAdd.aiGoSettings}
                    </button>
                  </div>
                )}

                {lastOcrMeta && (
                  <div className="rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200">
                    ✨ AI: {lastOcrMeta.detectedMerchant || '-'} • {lastOcrMeta.detectedDate || '-'}
                    {lastOcrMeta.taxSummary ? ` • ${lastOcrMeta.taxSummary}` : ''}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Categories Grid */}
        {type !== 'transfer' && (
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t.quickAdd.category}
            </label>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {visibleCategories.map((cat) => {
                const active = categoryId === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => handleCategorySelect(cat.id)}
                    className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-xs font-semibold transition ${
                      active
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-500/20 dark:text-indigo-200'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    <span
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-white"
                      style={{ backgroundColor: cat.color }}
                    >
                      <CategoryIcon name={cat.icon} className="h-3.5 w-3.5" />
                    </span>
                    <span className="truncate">
                      {settings.language === 'th' ? cat.nameTh : cat.nameEn}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Merchant + Wallets + Trip */}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t.quickAdd.merchant}
            </label>
            <input
              type="text"
              value={merchant}
              onChange={(e) => setMerchant(e.target.value)}
              placeholder={t.quickAdd.merchantPlaceholder}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            {recentMerchants.length > 0 && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1">
                <span className="text-[10px] font-semibold text-slate-400">
                  {t.quickAdd.recentMerchants}:
                </span>
                {recentMerchants.map((rm) => (
                  <button
                    key={rm}
                    type="button"
                    onClick={() => setMerchant(rm)}
                    className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-indigo-50 hover:text-indigo-700 dark:bg-slate-800 dark:text-slate-300"
                  >
                    {rm}
                  </button>
                ))}
              </div>
            )}
          </div>

          {entryMode === 'actual' && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {type === 'transfer' ? t.quickAdd.fromWallet : t.quickAdd.wallet}
              </label>
              <select
                value={walletId}
                onChange={(e) => setWalletId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                {wallets
                  .filter((w) => !w.archived)
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} ({w.currency})
                    </option>
                  ))}
              </select>
            </div>
          )}

          {type === 'transfer' ? (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t.quickAdd.toWallet}
              </label>
              <select
                value={toWalletId}
                onChange={(e) => setToWalletId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                {wallets
                  .filter((w) => !w.archived && w.id !== walletId)
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} ({w.currency})
                    </option>
                  ))}
              </select>
            </div>
          ) : (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t.quickAdd.tripLink}
              </label>
              <select
                value={tripId}
                onChange={(e) => setTripId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="">{t.quickAdd.noTrip}</option>
                {trips.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    🇯🇵 {tr.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {type === 'transfer' &&
            (() => {
              const fromW = wallets.find((w) => w.id === walletId);
              const toW = wallets.find((w) => w.id === toWalletId);
              if (!fromW || !toW || fromW.currency === toW.currency || numericAmount <= 0) {
                return null;
              }
              const debit = convertCurrency(numericAmount, currency, fromW.currency, numericFx);
              const credit = convertCurrency(numericAmount, currency, toW.currency, numericFx);
              return (
                <div className="tabular-nums sm:col-span-2 rounded-xl bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-800 dark:bg-sky-500/15 dark:text-sky-200">
                  {fromW.name}: -{formatCurrency(debit, fromW.currency)} → {toW.name}: +
                  {formatCurrency(credit, toW.currency)}
                </div>
              );
            })()}
        </div>

        {/* Draft Scenario Parameters OR Scholarship Claim Toggle */}
        {type === 'expense' && entryMode === 'draft' && (
          <div className="space-y-2.5 rounded-xl border border-amber-200/90 bg-amber-50/50 p-3 dark:border-amber-500/30 dark:bg-amber-500/10">
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label
                  htmlFor="qa-draft-qty"
                  className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-300"
                >
                  {t.quickAdd.draftQty}
                </label>
                <input
                  id="qa-draft-qty"
                  type="number"
                  min="1"
                  step="any"
                  value={draftQtyStr}
                  onChange={(e) => setDraftQtyStr(e.target.value)}
                  className="tabular-nums w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <div>
                <label
                  htmlFor="qa-draft-best"
                  className="mb-1 block text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
                >
                  {t.quickAdd.draftBestUnit}
                </label>
                <input
                  id="qa-draft-best"
                  type="number"
                  min="0"
                  step="any"
                  placeholder={amountStr || '0'}
                  value={draftBestStr}
                  onChange={(e) => setDraftBestStr(e.target.value)}
                  className="tabular-nums w-full rounded-lg border border-emerald-200 bg-white px-2.5 py-1.5 text-xs font-bold dark:border-emerald-500/30 dark:bg-slate-900"
                />
              </div>
              <div>
                <label
                  htmlFor="qa-draft-worst"
                  className="mb-1 block text-[11px] font-semibold text-rose-700 dark:text-rose-300"
                >
                  {t.quickAdd.draftWorstUnit}
                </label>
                <input
                  id="qa-draft-worst"
                  type="number"
                  min="0"
                  step="any"
                  placeholder={amountStr || '0'}
                  value={draftWorstStr}
                  onChange={(e) => setDraftWorstStr(e.target.value)}
                  className="tabular-nums w-full rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-bold dark:border-rose-500/30 dark:bg-slate-900"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t.quickAdd.draftPriorityLabel}
              </span>
              <div className="flex gap-1.5">
                {(['essential', 'optional'] as PlanPriority[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setDraftPriority(p)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                      draftPriority === p
                        ? 'bg-amber-600 text-white'
                        : 'bg-white text-slate-600 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700'
                    }`}
                  >
                    {p === 'essential' ? t.planner.badgeEssential : t.planner.badgeOptional}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {type === 'expense' && entryMode === 'actual' && (
          <div className="rounded-xl border border-slate-200/90 p-3 dark:border-slate-800">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Receipt className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  {t.quickAdd.claimableToggle}
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={reimbursementStatus !== 'personal'}
                onClick={() =>
                  setReimbursementStatus((prev) =>
                    prev === 'personal' ? 'claimable' : 'personal',
                  )
                }
                className={`relative h-6 w-11 rounded-full transition ${
                  reimbursementStatus !== 'personal'
                    ? 'bg-emerald-600'
                    : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`block h-5 w-5 translate-y-0.5 rounded-full bg-white shadow-xs transition ${
                    reimbursementStatus !== 'personal' ? 'translate-x-5.5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>

            {reimbursementStatus !== 'personal' && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {(['claimable', 'submitted', 'reimbursed'] as ReimbursementStatus[]).map(
                  (st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setReimbursementStatus(st)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                        reimbursementStatus === st
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {t.statuses[st]}
                    </button>
                  ),
                )}
              </div>
            )}
          </div>
        )}

        {/* Side-Trip / Phase Tags */}
        {tripId && type === 'expense' && (() => {
          const tripSideTags = (linkedTrip?.sideTrips ?? []).map((st) => st.tag);
          const mergedPresetTags = Array.from(new Set([...tripSideTags, ...PRESET_TAGS]));
          return (
            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                <Tag className="h-3.5 w-3.5 text-pink-500" />
                {t.quickAdd.sideTripTags}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {mergedPresetTags.map((tg) => {
                  const active = tags.includes(tg);
                  return (
                    <button
                      key={tg}
                      type="button"
                      onClick={() => toggleTag(tg)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                        active
                          ? 'bg-pink-600 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      #{tg}
                    </button>
                  );
                })}
                {tags
                  .filter((tg) => !mergedPresetTags.includes(tg))
                  .map((tg) => (
                    <button
                      key={tg}
                      type="button"
                      onClick={() => toggleTag(tg)}
                      className="rounded-full bg-pink-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                    >
                      #{tg} ×
                    </button>
                  ))}
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    value={tagDraft}
                    onChange={(e) => setTagDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        toggleTag(tagDraft);
                        setTagDraft('');
                      }
                    }}
                    placeholder={t.quickAdd.customTagPlaceholder}
                    className="w-32 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] outline-none focus:border-pink-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>
          );
        })()}

        {/* Note */}
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
            {t.quickAdd.note}
          </label>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t.quickAdd.notePlaceholder}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>
      </form>
    </AppDialog>
  );
};
