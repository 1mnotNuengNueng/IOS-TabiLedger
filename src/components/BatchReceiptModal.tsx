import React, { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  Check,
  ImagePlus,
  Loader2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { AppDialog } from './AppDialog';
import { createId, db } from '../db/database';
import { useApp } from '../store/AppContext';
import { analyzeReceiptWithGemini } from '../services/aiOcrService';
import { getLocalIsoDate, inferExpensePhase } from '../services/analyticsService';
import {
  captureReceiptPhoto,
  processDroppedImageFiles,
  type CapturedPhoto,
} from '../services/cameraService';
import { formatCurrency, roundMoney, toThb } from '../services/fxService';
import { buildVoucherCodeBatch } from '../services/voucherService';
import type {
  CurrencyCode,
  ReceiptAttachment,
  ReceiptOcrMetadata,
  Transaction,
} from '../types/models';

interface BatchReceiptModalProps {
  open: boolean;
  onClose: () => void;
  initialPhotos?: CapturedPhoto[];
  defaultTripId?: string;
}

interface BatchQueueItem {
  localId: string;
  photo: CapturedPhoto;
  merchant: string;
  amountStr: string;
  currency: CurrencyCode;
  receiptDate: string;
  categoryId: string;
  isClaimable: boolean;
  aiScanned: boolean;
  ocrMeta?: ReceiptOcrMetadata;
  note: string;
}

export const BatchReceiptModal: React.FC<BatchReceiptModalProps> = ({
  open,
  onClose,
  initialPhotos,
  defaultTripId,
}) => {
  const {
    t,
    settings,
    trips,
    wallets,
    categories,
    transactions,
    activeTrip,
    setActiveTab,
    notify,
  } = useApp();

  const [items, setItems] = useState<BatchQueueItem[]>([]);
  const [tripId, setTripId] = useState<string>('');
  const [walletId, setWalletId] = useState<string>('');
  const [scanningIdx, setScanningIdx] = useState<number | null>(null);
  const [aiMissingKeyPrompt, setAiMissingKeyPrompt] = useState(false);
  const [saving, setSaving] = useState(false);

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === 'expense'),
    [categories],
  );
  const catMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  const makeQueueItem = (photo: CapturedPhoto, fallbackCatId: string): BatchQueueItem => {
    const cleanName = photo.fileName
      .replace(/\.[^.]+$/, '')
      .replace(/[_-]+/g, ' ')
      .trim();
    const cat = catMap.get(fallbackCatId);
    return {
      localId: createId('bq'),
      photo,
      merchant: cleanName || (settings.language === 'th' ? 'ใบเสร็จใหม่' : 'New Receipt'),
      amountStr: '',
      currency: 'JPY',
      receiptDate: getLocalIsoDate(0),
      categoryId: fallbackCatId,
      isClaimable: Boolean(cat?.defaultReimbursable),
      aiScanned: false,
      note: '',
    };
  };

  useEffect(() => {
    if (!open) return;
    const defaultCat =
      expenseCategories.find((c) => c.id === 'cat_food')?.id ??
      expenseCategories[0]?.id ??
      '';
    const nextTripId =
      defaultTripId !== undefined
        ? defaultTripId
        : activeTrip?.id ?? trips[0]?.id ?? '';
    const defaultWallet =
      wallets.find((w) => !w.archived && w.currency === 'JPY' && w.type !== 'ic_card') ??
      wallets.find((w) => !w.archived) ??
      wallets[0];

    setTripId(nextTripId);
    setWalletId(defaultWallet?.id ?? '');
    setAiMissingKeyPrompt(false);
    setScanningIdx(null);
    if (initialPhotos && initialPhotos.length > 0) {
      setItems(initialPhotos.map((p) => makeQueueItem(p, defaultCat)));
    } else {
      setItems([]);
    }
  }, [open, initialPhotos, defaultTripId]);

  const handlePickMultiple = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files?.length) return;
    const processed = await processDroppedImageFiles(e.target.files);
    e.target.value = '';
    if (processed.length === 0) return;
    const defaultCat =
      expenseCategories.find((c) => c.id === 'cat_food')?.id ??
      expenseCategories[0]?.id ??
      '';
    setItems((prev) => [...prev, ...processed.map((p) => makeQueueItem(p, defaultCat))]);
  };

  const handleSnapOne = async () => {
    const captured = await captureReceiptPhoto('camera');
    if (!captured) return;
    const defaultCat =
      expenseCategories.find((c) => c.id === 'cat_food')?.id ??
      expenseCategories[0]?.id ??
      '';
    setItems((prev) => [...prev, makeQueueItem(captured, defaultCat)]);
  };

  const updateItem = (localId: string, patch: Partial<BatchQueueItem>) => {
    setItems((prev) => prev.map((it) => (it.localId === localId ? { ...it, ...patch } : it)));
  };

  const handleScanAllWithAi = async () => {
    if (items.length === 0) return;
    if (!settings.geminiApiKey?.trim()) {
      setAiMissingKeyPrompt(true);
      notify(t.quickAdd.aiMissingKey, 'info');
      return;
    }
    setAiMissingKeyPrompt(false);
    const pendingIndices = items
      .map((it, idx) => (!it.aiScanned ? idx : -1))
      .filter((idx) => idx >= 0);

    const targets =
      pendingIndices.length > 0 ? pendingIndices : items.map((_, idx) => idx);

    for (let step = 0; step < targets.length; step += 1) {
      const idx = targets[step];
      setScanningIdx(step + 1);
      const current = items[idx];
      if (!current) continue;
      try {
        const meta = await analyzeReceiptWithGemini(
          current.photo.dataUrl,
          settings.geminiApiKey,
          categories,
        );
        const suggestedCat = meta.suggestedCategoryId
          ? catMap.get(meta.suggestedCategoryId)
          : undefined;
        updateItem(current.localId, {
          aiScanned: true,
          ocrMeta: meta,
          merchant: meta.detectedMerchant || current.merchant,
          amountStr: meta.detectedAmount ? String(meta.detectedAmount) : current.amountStr,
          currency: meta.detectedCurrency || current.currency,
          receiptDate: meta.detectedDate || current.receiptDate,
          categoryId: meta.suggestedCategoryId || current.categoryId,
          isClaimable:
            suggestedCat !== undefined
              ? suggestedCat.defaultReimbursable
              : current.isClaimable,
          note: meta.summaryNote
            ? meta.taxSummary
              ? `${meta.summaryNote} (${meta.taxSummary})`
              : meta.summaryNote
            : current.note,
        });
      } catch (err) {
        notify(err instanceof Error ? err.message : 'AI scan failed', 'error');
        break;
      }
    }
    setScanningIdx(null);
  };

  const linkedTrip = trips.find((tr) => tr.id === tripId) ?? null;
  const fxRate = linkedTrip?.defaultFxRate ?? settings.defaultFxRateJpyToThb ?? 0.23;

  const validItems = useMemo(
    () => items.filter((it) => (Number.parseFloat(it.amountStr) || 0) > 0),
    [items],
  );

  const voucherPreview = useMemo(
    () =>
      validItems.length > 0
        ? buildVoucherCodeBatch(transactions, linkedTrip, validItems.length)
        : [],
    [validItems.length, transactions, linkedTrip],
  );

  const handleSaveAll = async () => {
    if (saving) return;
    if (validItems.length === 0) {
      notify(t.batchModal.invalidAlert, 'warning');
      return;
    }
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const codes = buildVoucherCodeBatch(transactions, linkedTrip, validItems.length);
      const txsToPut: Transaction[] = [];
      const receiptsToPut: ReceiptAttachment[] = [];

      validItems.forEach((it, idx) => {
        const numAmt = Number.parseFloat(it.amountStr) || 0;
        const cleanAmt =
          it.currency === 'JPY' ? Math.round(numAmt) : roundMoney(numAmt, 2);
        const txId = createId('tx');
        const matchedWallet =
          wallets.find((w) => w.id === walletId && w.currency === it.currency && !w.archived) ??
          wallets.find((w) => !w.archived && w.currency === it.currency) ??
          wallets.find((w) => w.id === walletId) ??
          wallets[0];

        txsToPut.push({
          id: txId,
          type: 'expense',
          transactionDate: it.receiptDate,
          receiptDate: it.receiptDate,
          amount: cleanAmt,
          currency: it.currency,
          fxRate,
          thbAmount: toThb(cleanAmt, it.currency, fxRate),
          walletId: matchedWallet?.id || walletId || 'w_travel_card',
          tripId: tripId || undefined,
          categoryId: it.categoryId || undefined,
          merchant: it.merchant.trim() || 'Receipt',
          note: it.note.trim(),
          expensePhase: linkedTrip ? inferExpensePhase(it.receiptDate, linkedTrip) : undefined,
          tags: [],
          reimbursementStatus: it.isClaimable ? 'claimable' : 'personal',
          voucherCode: codes[idx],
          createdAt: now,
          updatedAt: now,
          syncStatus: 'pending',
        });

        receiptsToPut.push({
          id: createId('rc'),
          transactionId: txId,
          fileName: it.photo.fileName,
          mimeType: it.photo.mimeType,
          dataUrl: it.photo.dataUrl,
          thumbnailUrl: it.photo.thumbnailUrl,
          sizeBytes: it.photo.sizeBytes,
          capturedAt: now,
          ocrMetadata: it.ocrMeta,
          updatedAt: now,
          syncStatus: 'pending',
        });
      });

      await db.transaction('rw', db.transactions, db.receipts, async () => {
        await db.transactions.bulkPut(txsToPut);
        await db.receipts.bulkPut(receiptsToPut);
      });

      notify(`${t.batchModal.savedToast} (${txsToPut.length} ${t.common.items})`, 'success');
      onClose();
    } catch (err) {
      notify(
        err instanceof Error
          ? err.message
          : settings.language === 'th'
            ? 'บันทึกไม่สำเร็จ กรุณาลองใหม่'
            : 'Failed to save receipts',
        'error',
      );
    } finally {
      setSaving(false);
    }
  };

  const modalFooter = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="tabular-nums text-[11px] font-semibold text-slate-500 dark:text-slate-400">
        {voucherPreview.length > 0
          ? `Voucher: ${voucherPreview[0]}${
              voucherPreview.length > 1
                ? ` → ${voucherPreview[voucherPreview.length - 1]}`
                : ''
            } (${formatCurrency(
              validItems.reduce(
                (sum, row) =>
                  sum + toThb(Number.parseFloat(row.amountStr) || 0, row.currency, fxRate),
                0,
              ),
              'THB',
            )})`
          : `${items.length} ${t.common.items}`}
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={saving}
          onClick={onClose}
          className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          {t.actions.cancel}
        </button>
        <button
          type="button"
          disabled={saving || validItems.length === 0}
          onClick={() => void handleSaveAll()}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-50"
        >
          {saving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Check className="h-3.5 w-3.5" />
          )}
          <span>
            {saving
              ? settings.language === 'th'
                ? 'กำลังบันทึก...'
                : 'Saving...'
              : `${t.batchModal.saveAll} (${validItems.length})`}
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <AppDialog
      open={open}
      onClose={onClose}
      title={t.batchModal.title}
      subtitle={t.batchModal.subtitle}
      variant="sheet"
      dismissOnBackdrop={false}
      footer={modalFooter}
    >
      <div className="space-y-4 p-4 sm:p-5">
        {/* Top Upload & Target Selectors */}
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700">
            <ImagePlus className="h-4 w-4" />
            <span>{t.batchModal.pickImages}</span>
            <input
              type="file"
              multiple
              accept="image/*"
              onChange={(e) => void handlePickMultiple(e)}
              className="hidden"
            />
          </label>

          <button
            type="button"
            onClick={() => void handleSnapOne()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Camera className="h-4 w-4 text-indigo-500" />
            <span>{t.batchModal.snapPhoto}</span>
          </button>

          {items.length > 0 && (
            <button
              type="button"
              disabled={scanningIdx !== null}
              onClick={() => void handleScanAllWithAi()}
              className="ml-auto inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-sky-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:opacity-95 disabled:opacity-60"
            >
              <Sparkles className={`h-3.5 w-3.5 ${scanningIdx !== null ? 'animate-spin' : ''}`} />
              <span>
                {scanningIdx !== null
                  ? `${t.batchModal.scanningProgress} ${scanningIdx}/${items.length}...`
                  : t.batchModal.aiScanAll}
              </span>
            </button>
          )}
        </div>

        {aiMissingKeyPrompt && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-indigo-50 px-3 py-2 text-xs text-indigo-800 dark:bg-indigo-500/15 dark:text-indigo-200">
            <span>{t.quickAdd.aiMissingKey}</span>
            <button
              type="button"
              onClick={() => {
                onClose();
                setActiveTab('settings');
              }}
              className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white"
            >
              {t.quickAdd.aiGoSettings}
            </button>
          </div>
        )}

        {/* Default Trip & Wallet */}
        <div className="grid gap-2.5 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              {t.batchModal.targetTrip}
            </label>
            <select
              value={tripId}
              onChange={(e) => setTripId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="">{t.quickAdd.noTrip}</option>
              {trips.map((tr) => (
                <option key={tr.id} value={tr.id}>
                  🇯🇵 {tr.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              {t.batchModal.defaultWallet}
            </label>
            <select
              value={walletId}
              onChange={(e) => setWalletId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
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
        </div>

        {/* Queue Rows */}
        {items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-10 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-400">
            {t.batchModal.emptyState}
          </div>
        ) : (
          <div className="max-h-[45vh] space-y-2.5 overflow-y-auto pr-1">
            {items.map((it) => (
              <div
                key={it.localId}
                className="flex flex-col gap-2.5 rounded-2xl border border-slate-200 bg-white p-3 sm:flex-row sm:items-start dark:border-slate-800 dark:bg-slate-900/60"
              >
                <img
                  src={it.photo.thumbnailUrl || it.photo.dataUrl}
                  alt={it.photo.fileName}
                  className="h-16 w-16 shrink-0 rounded-xl border border-slate-200 object-cover dark:border-slate-700"
                />

                <div className="grid flex-1 gap-2 sm:grid-cols-12">
                  <div className="sm:col-span-5">
                    <input
                      type="text"
                      value={it.merchant}
                      onChange={(e) => updateItem(it.localId, { merchant: e.target.value })}
                      placeholder={t.quickAdd.merchant}
                      className="w-full rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-xs font-semibold text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div className="flex items-center gap-1 sm:col-span-4">
                    <button
                      type="button"
                      onClick={() =>
                        updateItem(it.localId, {
                          currency: it.currency === 'JPY' ? 'THB' : 'JPY',
                        })
                      }
                      className={`shrink-0 rounded-lg px-2 py-1.5 text-[11px] font-bold text-white ${
                        it.currency === 'JPY' ? 'bg-indigo-600' : 'bg-emerald-600'
                      }`}
                    >
                      {it.currency === 'JPY' ? '¥' : '฿'}
                    </button>
                    <input
                      type="number"
                      min="0"
                      step={it.currency === 'THB' ? '0.01' : '1'}
                      required
                      value={it.amountStr}
                      onChange={(e) => updateItem(it.localId, { amountStr: e.target.value })}
                      placeholder="0"
                      className="tabular-nums w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-right text-xs font-bold text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 sm:col-span-3">
                    <input
                      type="date"
                      value={it.receiptDate}
                      onChange={(e) =>
                        e.target.value && updateItem(it.localId, { receiptDate: e.target.value })
                      }
                      className="tabular-nums w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>

                  <div className="sm:col-span-5">
                    <select
                      value={it.categoryId}
                      onChange={(e) => updateItem(it.localId, { categoryId: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold dark:border-slate-700 dark:bg-slate-900"
                    >
                      {expenseCategories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {settings.language === 'th' ? c.nameTh : c.nameEn}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-7">
                    <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={it.isClaimable}
                        onChange={(e) =>
                          updateItem(it.localId, { isClaimable: e.target.checked })
                        }
                      />
                      <span>{t.statuses.claimable}</span>
                    </label>

                    <div className="flex items-center gap-2">
                      {it.aiScanned && (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                          ✨ {t.batchModal.scannedBadge}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setItems((prev) => prev.filter((row) => row.localId !== it.localId))
                        }
                        aria-label="Remove item"
                        className="rounded-lg p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/15"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </AppDialog>
  );
};
