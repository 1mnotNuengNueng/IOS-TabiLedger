import React, { useEffect, useState } from 'react';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Edit3,
  ImagePlus,
  Loader2,
  RotateCw,
  Sparkles,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  createId,
  db,
  deleteTransactionCascade,
  saveTransactionWithReceipts,
} from '../db/database';
import { useApp } from '../store/AppContext';
import { analyzeReceiptWithGemini } from '../services/aiOcrService';
import { captureReceiptPhoto } from '../services/cameraService';
import { formatDualCurrency, roundMoney, toThb } from '../services/fxService';
import type {
  ExpensePhase,
  ReceiptAttachment,
  ReimbursementStatus,
  Transaction,
} from '../types/models';

interface ReceiptInspectorProps {
  transaction: Transaction | null;
  onCloseMobile?: () => void;
}

export const ReceiptInspector: React.FC<ReceiptInspectorProps> = ({
  transaction,
  onCloseMobile,
}) => {
  const {
    t,
    settings,
    categories,
    trips,
    receipts,
    openQuickAdd,
    setActiveTab,
    notify,
  } = useApp();

  const txReceipts = receipts.filter((r) => r.transactionId === transaction?.id);
  const [photoIdx, setPhotoIdx] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [scanningAi, setScanningAi] = useState(false);

  const [voucherCode, setVoucherCode] = useState('');
  const [receiptDate, setReceiptDate] = useState('');
  const [transactionDate, setTransactionDate] = useState('');
  const [merchant, setMerchant] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [reimbursementStatus, setReimbursementStatus] =
    useState<ReimbursementStatus>('personal');
  const [expensePhase, setExpensePhase] = useState<ExpensePhase>('in_trip');
  const [tagsText, setTagsText] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setPhotoIdx(0);
    setZoom(1);
    setRotation(0);
    setConfirmDelete(false);
    if (!transaction) return;
    setVoucherCode(transaction.voucherCode ?? '');
    setReceiptDate(transaction.receiptDate);
    setTransactionDate(transaction.transactionDate);
    setMerchant(transaction.merchant);
    setCategoryId(transaction.categoryId ?? '');
    setReimbursementStatus(transaction.reimbursementStatus);
    setExpensePhase(transaction.expensePhase ?? 'in_trip');
    setTagsText((transaction.tags ?? []).map((tg) => `#${tg}`).join(' '));
    setNote(transaction.note);
  }, [transaction]);

  if (!transaction) {
    return (
      <div className="flex h-full min-h-[380px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white/70 p-8 text-center dark:border-slate-800 dark:bg-[#131924]/70">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
          <ZoomIn className="h-6 w-6" />
        </div>
        <p className="max-w-xs text-sm font-medium text-slate-600 dark:text-slate-400">
          {t.receipts.selectPrompt}
        </p>
      </div>
    );
  }

  const activePhoto: ReceiptAttachment | undefined =
    txReceipts[Math.min(photoIdx, Math.max(0, txReceipts.length - 1))];
  const dual = formatDualCurrency(
    transaction.amount,
    transaction.currency,
    transaction.thbAmount,
    transaction.fxRate,
  );
  const linkedTrip = trips.find((tr) => tr.id === transaction.tripId);

  const handleAttachPhoto = async (mode: 'camera' | 'gallery') => {
    try {
      const captured = await captureReceiptPhoto(mode);
      if (!captured) return;
      const now = new Date().toISOString();
      const attachment: ReceiptAttachment = {
        id: createId('rc'),
        transactionId: transaction.id,
        fileName: captured.fileName,
        mimeType: captured.mimeType,
        dataUrl: captured.dataUrl,
        thumbnailUrl: captured.thumbnailUrl,
        sizeBytes: captured.sizeBytes,
        capturedAt: now,
        updatedAt: now,
        syncStatus: 'pending',
      };
      await saveTransactionWithReceipts(transaction, [attachment]);
      setPhotoIdx(txReceipts.length);
      notify(settings.language === 'th' ? 'เพิ่มรูปสลิปแล้ว' : 'Receipt photo attached', 'success');
    } catch (err) {
      notify(
        err instanceof Error
          ? err.message
          : settings.language === 'th'
            ? 'เพิ่มรูปสลิปไม่สำเร็จ'
            : 'Failed to attach photo',
        'error',
      );
    }
  };

  const handleRemovePhoto = async (receiptId: string) => {
    try {
      await saveTransactionWithReceipts(transaction, [], [receiptId]);
      setPhotoIdx(0);
      notify(settings.language === 'th' ? 'ลบรูปสลิปแล้ว' : 'Photo removed', 'info');
    } catch (err) {
      notify(
        err instanceof Error
          ? err.message
          : settings.language === 'th'
            ? 'ลบรูปสลิปไม่สำเร็จ'
            : 'Failed to remove photo',
        'error',
      );
    }
  };

  const handleAiScanPhoto = async () => {
    if (!activePhoto) return;
    if (!settings.geminiApiKey?.trim()) {
      notify(t.quickAdd.aiMissingKey, 'info');
      setActiveTab('settings');
      onCloseMobile?.();
      return;
    }
    setScanningAi(true);
    try {
      const meta = await analyzeReceiptWithGemini(
        activePhoto.dataUrl,
        settings.geminiApiKey,
        categories,
      );
      if (meta.detectedMerchant) setMerchant(meta.detectedMerchant);
      if (meta.detectedDate) setReceiptDate(meta.detectedDate);
      if (meta.suggestedCategoryId) setCategoryId(meta.suggestedCategoryId);
      if (meta.summaryNote && !note.trim()) {
        setNote(
          meta.taxSummary ? `${meta.summaryNote} (${meta.taxSummary})` : meta.summaryNote,
        );
      }
      await db.receipts.put({
        ...activePhoto,
        ocrMetadata: meta,
        updatedAt: new Date().toISOString(),
        syncStatus: 'pending',
      });
      notify(
        settings.language === 'th'
          ? 'AI อ่านใบเสร็จเรียบร้อย ตรวจสอบแล้วกดบันทึกได้เลย'
          : 'AI scan applied — review and click Save',
        'success',
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'AI Scan failed', 'error');
    } finally {
      setScanningAi(false);
    }
  };

  const handleSaveAudit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const parsedTags = tagsText
        .split(/[\s,]+/)
        .map((s) => s.replace(/^#/, '').trim())
        .filter(Boolean);

      const updated: Transaction = {
        ...transaction,
        voucherCode: voucherCode.trim() || undefined,
        receiptDate,
        transactionDate,
        merchant: merchant.trim(),
        categoryId: categoryId || undefined,
        reimbursementStatus,
        expensePhase: linkedTrip ? expensePhase : undefined,
        tags: parsedTags,
        note: note.trim(),
        thbAmount: roundMoney(
          toThb(transaction.amount, transaction.currency, transaction.fxRate),
          2,
        ),
      };
      await saveTransactionWithReceipts(updated);
      notify(
        settings.language === 'th' ? 'บันทึกการตรวจใบเสร็จแล้ว' : 'Audit details saved',
        'success',
      );
      onCloseMobile?.();
    } catch (err) {
      notify(
        err instanceof Error
          ? err.message
          : settings.language === 'th'
            ? 'บันทึกไม่สำเร็จ กรุณาลองใหม่'
            : 'Failed to save audit details',
        'error',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteTx = async () => {
    if (saving) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    try {
      await deleteTransactionCascade(transaction.id);
      setConfirmDelete(false);
      notify(settings.language === 'th' ? 'ลบรายการแล้ว' : 'Deleted', 'info');
      onCloseMobile?.();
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

  return (
    <div
      className={
        onCloseMobile
          ? 'flex flex-col bg-white dark:bg-[#131924]'
          : 'flex flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs dark:border-slate-800 dark:bg-[#131924]'
      }
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-200/80 px-4 py-3 dark:border-slate-800">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {transaction.voucherCode && (
              <span className="tabular-nums rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-bold text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300">
                {transaction.voucherCode}
              </span>
            )}
            <span className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
              {transaction.merchant || '-'}
            </span>
          </div>
          <div className="tabular-nums mt-0.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
            {dual.primary} <span className="opacity-70">({dual.secondary})</span>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              onCloseMobile?.();
              openQuickAdd({ editingTransactionId: transaction.id });
            }}
            className="flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Edit3 className="h-3.5 w-3.5" />
            <span>{t.actions.edit}</span>
          </button>
        </div>
      </div>

      {/* Receipt Image Canvas */}
      <div className="relative bg-slate-100 dark:bg-slate-950">
        {activePhoto ? (
          <div className="relative flex h-64 items-center justify-center overflow-auto p-3 sm:h-72">
            <img
              src={activePhoto.dataUrl}
              alt={activePhoto.fileName}
              style={{
                transform: `scale(${zoom}) rotate(${rotation}deg)`,
                transition: 'transform 150ms ease',
              }}
              className="max-h-full max-w-full rounded-lg object-contain shadow-sm"
            />
            <div className="absolute bottom-2 right-2 flex items-center gap-1 rounded-xl bg-slate-900/75 p-1 text-white backdrop-blur-xs">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
                className="rounded-lg p-1.5 hover:bg-white/15"
                title={t.receipts.zoomOut}
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="tabular-nums px-1 text-[11px] font-bold">{zoom}x</span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.5).toFixed(1))))}
                className="rounded-lg p-1.5 hover:bg-white/15"
                title={t.receipts.zoomIn}
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setRotation((r) => (r + 90) % 360)}
                className="rounded-lg p-1.5 hover:bg-white/15"
                title={t.receipts.rotate90}
              >
                <RotateCw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void handleRemovePhoto(activePhoto.id)}
                className="rounded-lg p-1.5 text-rose-300 hover:bg-rose-500/30"
                title={t.receipts.removePhoto}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>

            {txReceipts.length > 1 && (
              <div className="absolute bottom-2 left-2 flex items-center gap-1 rounded-xl bg-slate-900/75 px-2 py-1 text-[11px] font-bold text-white">
                <button
                  type="button"
                  onClick={() => setPhotoIdx((i) => Math.max(0, i - 1))}
                  disabled={photoIdx === 0}
                  className="disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span className="tabular-nums">
                  {photoIdx + 1}/{txReceipts.length}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setPhotoIdx((i) => Math.min(txReceipts.length - 1, i + 1))
                  }
                  disabled={photoIdx === txReceipts.length - 1}
                  className="disabled:opacity-40"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex h-44 flex-col items-center justify-center gap-2 p-4 text-center">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {t.receipts.noPhotos}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void handleAttachPhoto('camera')}
                className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white"
              >
                <Camera className="h-3.5 w-3.5" />
                <span>{t.quickAdd.takePhoto}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleAttachPhoto('gallery')}
                className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                <span>{t.quickAdd.pickPhoto}</span>
              </button>
            </div>
          </div>
        )}

        {activePhoto && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 bg-white/90 px-3 py-1.5 dark:border-slate-800 dark:bg-slate-900/80">
            <span className="truncate text-[11px] text-slate-500">{activePhoto.fileName}</span>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={scanningAi}
                onClick={() => void handleAiScanPhoto()}
                className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100 disabled:opacity-60 dark:bg-indigo-500/20 dark:text-indigo-300"
              >
                <Sparkles className={`h-3 w-3 ${scanningAi ? 'animate-spin' : ''}`} />
                <span>{scanningAi ? t.quickAdd.aiScanning : t.quickAdd.aiScanBtn}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleAttachPhoto('gallery')}
                className="flex shrink-0 items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
              >
                <ImagePlus className="h-3 w-3" />
                <span>{t.receipts.addPhoto}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Audit Metadata Editor */}
      <form noValidate onSubmit={(e) => void handleSaveAudit(e)} className="space-y-3 p-4">
        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
          {t.receipts.receiptDetails}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              {t.receipts.voucherIdLabel}
            </label>
            <input
              type="text"
              value={voucherCode}
              onChange={(e) => setVoucherCode(e.target.value)}
              placeholder="JP26-0001"
              className="tabular-nums w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              {t.quickAdd.status}
            </label>
            <select
              value={reimbursementStatus}
              onChange={(e) =>
                setReimbursementStatus(e.target.value as ReimbursementStatus)
              }
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {(['personal', 'claimable', 'submitted', 'reimbursed'] as ReimbursementStatus[]).map(
                (st) => (
                  <option key={st} value={st}>
                    {t.statuses[st]}
                  </option>
                ),
              )}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              {t.quickAdd.receiptDate}
            </label>
            <input
              type="date"
              value={receiptDate}
              onChange={(e) => e.target.value && setReceiptDate(e.target.value)}
              className="tabular-nums w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              {t.quickAdd.paymentDate}
            </label>
            <input
              type="date"
              value={transactionDate}
              onChange={(e) => e.target.value && setTransactionDate(e.target.value)}
              className="tabular-nums w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              {t.quickAdd.category}
            </label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="">-</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {settings.language === 'th' ? c.nameTh : c.nameEn}
                </option>
              ))}
            </select>
          </div>

          {linkedTrip && (
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                {t.receipts.phaseLabel}
              </label>
              <select
                value={expensePhase}
                onChange={(e) => setExpensePhase(e.target.value as ExpensePhase)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="pre_trip">{t.phases.pre_trip}</option>
                <option value="in_trip">{t.phases.in_trip}</option>
                <option value="post_trip">{t.phases.post_trip}</option>
              </select>
            </div>
          )}
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
            {t.quickAdd.merchant}
          </label>
          <input
            type="text"
            value={merchant}
            onChange={(e) => setMerchant(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
            {t.quickAdd.sideTripTags}
          </label>
          <input
            type="text"
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            placeholder="#KyotoWeekend #PreTripFlight"
            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
            {t.quickAdd.note}
          </label>
          <textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>

        <div className="flex items-center gap-2 pb-3 pt-1">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleDeleteTx()}
            className={`inline-flex min-h-[44px] items-center gap-1 rounded-xl px-3.5 py-2 text-xs font-semibold transition disabled:opacity-60 ${
              confirmDelete
                ? 'bg-rose-600 text-white hover:bg-rose-700'
                : 'border border-rose-200 text-rose-600 hover:bg-rose-50 dark:border-rose-500/30 dark:text-rose-400 dark:hover:bg-rose-500/15'
            }`}
          >
            <Trash2 className="h-3.5 w-3.5" />
            {confirmDelete && <span>{t.security.confirmDeleteTx}</span>}
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-60"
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
                : t.actions.save}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
};
