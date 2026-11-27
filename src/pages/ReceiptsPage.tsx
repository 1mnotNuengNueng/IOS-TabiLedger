import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Camera,
  CheckSquare,
  FileSpreadsheet,
  LayoutGrid,
  ListFilter,
  Plus,
  Receipt,
  Search,
  Sparkles,
  Square,
  UploadCloud,
} from 'lucide-react';
import { AppDialog } from '../components/AppDialog';
import { BatchReceiptModal } from '../components/BatchReceiptModal';
import { CategoryIcon } from '../components/CategoryIcon';
import { CsvImportModal } from '../components/CsvImportModal';
import { ReceiptInspector } from '../components/ReceiptInspector';
import { createId, db, saveTransactionWithReceipts } from '../db/database';
import { useApp } from '../store/AppContext';
import { getEffectivePhase } from '../services/analyticsService';
import {
  captureReceiptPhoto,
  processDroppedImageFiles,
  type CapturedPhoto,
} from '../services/cameraService';
import { formatCurrency, formatDualCurrency, toJpy } from '../services/fxService';
import type {
  ReceiptAttachment,
  ReimbursementStatus,
  Transaction,
} from '../types/models';

export const ReceiptsPage: React.FC = () => {
  const {
    t,
    settings,
    wallets,
    trips,
    categories,
    transactions,
    receipts,
    receiptFilterPreset,
    setReceiptFilterPreset,
    selectedTransactionId,
    setSelectedTransactionId,
    openQuickAdd,
    notify,
  } = useApp();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [phaseFilter, setPhaseFilter] = useState<string>('all');
  const [tripFilter, setTripFilter] = useState<string>(
    settings.activeContextId === 'personal' || settings.activeContextId === 'all'
      ? 'all'
      : settings.activeContextId,
  );
  const [sortBy, setSortBy] = useState<'receiptDate' | 'transactionDate'>('receiptDate');
  const [viewMode, setViewMode] = useState<'split' | 'gallery'>('split');
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchInitialPhotos, setBatchInitialPhotos] = useState<CapturedPhoto[] | undefined>(
    undefined,
  );
  const [csvModalOpen, setCsvModalOpen] = useState(false);

  useEffect(() => {
    if (receiptFilterPreset) {
      setStatusFilter(receiptFilterPreset);
      setReceiptFilterPreset(null);
    }
  }, [receiptFilterPreset, setReceiptFilterPreset]);

  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const walletMap = useMemo(() => new Map(wallets.map((w) => [w.id, w])), [wallets]);
  const tripMap = useMemo(() => new Map(trips.map((tr) => [tr.id, tr])), [trips]);
  const receiptsByTx = useMemo(() => {
    const map = new Map<string, typeof receipts>();
    for (const r of receipts) {
      const list = map.get(r.transactionId) ?? [];
      list.push(r);
      map.set(r.transactionId, list);
    }
    return map;
  }, [receipts]);

  const filteredTransactions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions
      .filter((tx) => {
        if (tripFilter === 'personal' && tx.tripId) return false;
        if (tripFilter !== 'all' && tripFilter !== 'personal' && tx.tripId !== tripFilter) {
          return false;
        }
        const txRecCount = receiptsByTx.get(tx.id)?.length ?? 0;
        if (statusFilter === 'missing_receipt') {
          if (tx.type !== 'expense' || tx.reimbursementStatus === 'personal' || txRecCount > 0) {
            return false;
          }
        } else if (statusFilter !== 'all' && tx.reimbursementStatus !== statusFilter) {
          return false;
        }

        if (phaseFilter !== 'all') {
          const trip = tx.tripId ? tripMap.get(tx.tripId) : undefined;
          const phase = getEffectivePhase(tx, trip);
          if (phase !== phaseFilter) return false;
        }

        if (q) {
          const hay = [
            tx.merchant,
            tx.note,
            tx.voucherCode ?? '',
            ...(tx.tags ?? []).map((tg) => `#${tg}`),
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const keyA = sortBy === 'receiptDate' ? a.receiptDate : a.transactionDate;
        const keyB = sortBy === 'receiptDate' ? b.receiptDate : b.transactionDate;
        const cmp = keyB.localeCompare(keyA);
        return cmp !== 0 ? cmp : b.createdAt.localeCompare(a.createdAt);
      });
  }, [
    transactions,
    tripFilter,
    statusFilter,
    phaseFilter,
    search,
    sortBy,
    receiptsByTx,
    tripMap,
  ]);

  const filteredStats = useMemo(() => {
    let expenseThb = 0;
    let missingCount = 0;
    for (const tx of filteredTransactions) {
      if (tx.type === 'expense') {
        expenseThb += tx.thbAmount;
        if (
          tx.reimbursementStatus !== 'personal' &&
          (receiptsByTx.get(tx.id)?.length ?? 0) === 0
        ) {
          missingCount += 1;
        }
      }
    }
    return {
      count: filteredTransactions.length,
      expenseThb,
      approxJpy: toJpy(expenseThb, 'THB', settings.defaultFxRateJpyToThb),
      missingCount,
    };
  }, [filteredTransactions, receiptsByTx, settings.defaultFxRateJpyToThb]);

  const selectedTx =
    filteredTransactions.find((tx) => tx.id === selectedTransactionId) ??
    filteredTransactions[0] ??
    null;

  const toggleSelectId = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleBulkStatus = async (status: ReimbursementStatus) => {
    if (selectedIds.length === 0) return;
    const idSet = new Set(selectedIds);
    const now = new Date().toISOString();
    const targets = transactions
      .filter((tx) => idSet.has(tx.id) && tx.type === 'expense')
      .map((tx) => ({
        ...tx,
        reimbursementStatus: status,
        updatedAt: now,
        syncStatus: 'pending' as const,
      }));
    if (targets.length > 0) {
      await db.transactions.bulkPut(targets);
      notify(
        settings.language === 'th'
          ? `อัปเดตสถานะ ${targets.length} รายการเป็น "${t.statuses[status]}" แล้ว`
          : `Updated ${targets.length} items to "${t.statuses[status]}"`,
        'success',
      );
    }
    setSelectedIds([]);
  };

  const handleInlineAttach = async (e: React.MouseEvent, tx: Transaction) => {
    e.stopPropagation();
    const captured = await captureReceiptPhoto('gallery');
    if (!captured) return;
    const now = new Date().toISOString();
    const attachment: ReceiptAttachment = {
      id: createId('rc'),
      transactionId: tx.id,
      fileName: captured.fileName,
      mimeType: captured.mimeType,
      dataUrl: captured.dataUrl,
      thumbnailUrl: captured.thumbnailUrl,
      sizeBytes: captured.sizeBytes,
      capturedAt: now,
      updatedAt: now,
      syncStatus: 'pending',
    };
    await saveTransactionWithReceipts(tx, [attachment]);
    notify(
      settings.language === 'th' ? 'เพิ่มรูปสลิปเรียบร้อย' : 'Receipt attached',
      'success',
    );
  };

  const handleDropFiles = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (!e.dataTransfer.files?.length) return;
    const processed = await processDroppedImageFiles(e.dataTransfer.files);
    if (processed.length === 0) {
      notify(
        settings.language === 'th'
          ? 'กรุณาลากเฉพาะไฟล์รูปภาพ (.jpg, .png, .webp)'
          : 'Please drop image files (.jpg, .png, .webp)',
        'warning',
      );
      return;
    }
    if (processed.length >= 2) {
      setBatchInitialPhotos(processed);
      setBatchModalOpen(true);
      return;
    }
    openQuickAdd({
      initialAttachments: processed,
      tripId: tripFilter !== 'all' && tripFilter !== 'personal' ? tripFilter : undefined,
    });
  };

  return (
    <div className="space-y-4">
      {/* Header + View Mode Switch + Phase 3 Batch / CSV Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
          {t.receipts.title}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-slate-200 bg-white p-0.5 dark:border-slate-800 dark:bg-[#131924]">
            <button
              type="button"
              onClick={() => setViewMode('split')}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                viewMode === 'split'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <ListFilter className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t.receipts.splitView}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('gallery')}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                viewMode === 'gallery'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t.receipts.galleryView}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setBatchInitialPhotos(undefined);
              setBatchModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-200"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{t.receipts.batchImportBtn}</span>
          </button>

          <button
            type="button"
            onClick={() => setCsvModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-200"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>{t.receipts.csvImportBtn}</span>
          </button>

          <button
            type="button"
            onClick={() => openQuickAdd()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t.actions.quickAdd}</span>
          </button>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.receipts.searchPlaceholder}
            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-[#131924] dark:text-slate-100"
          />
        </div>

        <select
          value={tripFilter}
          onChange={(e) => setTripFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-[#131924] dark:text-slate-200"
        >
          <option value="all">{t.context.all}</option>
          <option value="personal">{t.context.personal}</option>
          {trips.map((tr) => (
            <option key={tr.id} value={tr.id}>
              🇯🇵 {tr.name}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-[#131924] dark:text-slate-200"
        >
          <option value="all">{t.receipts.allStatuses}</option>
          <option value="missing_receipt">{t.receipts.missingOnly}</option>
          <option value="claimable">{t.statuses.claimable}</option>
          <option value="submitted">{t.statuses.submitted}</option>
          <option value="reimbursed">{t.statuses.reimbursed}</option>
          <option value="personal">{t.statuses.personal}</option>
        </select>

        <div className="flex gap-2">
          <select
            value={phaseFilter}
            onChange={(e) => setPhaseFilter(e.target.value)}
            className="flex-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-[#131924] dark:text-slate-200"
          >
            <option value="all">{t.receipts.allPhases}</option>
            <option value="pre_trip">{t.phases.pre_trip}</option>
            <option value="in_trip">{t.phases.in_trip}</option>
            <option value="post_trip">{t.phases.post_trip}</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) =>
              setSortBy(e.target.value as 'receiptDate' | 'transactionDate')
            }
            className="flex-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-[#131924] dark:text-slate-200"
          >
            <option value="receiptDate">{t.receipts.sortByReceiptDate}</option>
            <option value="transactionDate">{t.receipts.sortByPayDate}</option>
          </select>
        </div>
      </div>

      {/* Live Filtered Summary Strip + Bulk Select */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white px-4 py-2.5 text-xs dark:border-slate-800 dark:bg-[#131924]">
        <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-700 dark:text-slate-200">
          <span className="tabular-nums">
            {filteredStats.count} {t.common.items}
          </span>
          <span className="text-slate-300">•</span>
          <span className="tabular-nums text-indigo-600 dark:text-indigo-400">
            {formatCurrency(filteredStats.expenseThb, 'THB')} (≈{' '}
            {formatCurrency(filteredStats.approxJpy, 'JPY')})
          </span>
          {filteredStats.missingCount > 0 && (
            <>
              <span className="text-slate-300">•</span>
              <span className="tabular-nums flex items-center gap-1 text-amber-600 dark:text-amber-400">
                <AlertTriangle className="h-3.5 w-3.5" />
                {filteredStats.missingCount} {t.common.missingReceiptCount}
              </span>
            </>
          )}
        </div>

        {filteredTransactions.length > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setSelectedIds(
                  selectedIds.length === filteredTransactions.length
                    ? []
                    : filteredTransactions.map((tx) => tx.id),
                )
              }
              className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
            >
              {selectedIds.length === filteredTransactions.length
                ? t.common.clearSelection
                : t.common.selectAll}
            </button>
          </div>
        )}
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs dark:border-indigo-500/40 dark:bg-indigo-500/15">
          <div className="font-bold text-indigo-900 dark:text-indigo-200">
            {t.common.selectedCount} {selectedIds.length} {t.common.items} •{' '}
            <span className="font-medium">{t.receipts.bulkPrompt}</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(['claimable', 'submitted', 'reimbursed', 'personal'] as ReimbursementStatus[]).map(
              (st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => void handleBulkStatus(st)}
                  className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-indigo-700 shadow-2xs ring-1 ring-indigo-200 hover:bg-indigo-600 hover:text-white dark:bg-slate-900 dark:text-indigo-300 dark:ring-indigo-500/30"
                >
                  {t.statuses[st]}
                </button>
              ),
            )}
          </div>
        </div>
      )}

      {/* Drag & Drop Quick Upload Bar on Desktop */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => void handleDropFiles(e)}
        className={`hidden items-center justify-center gap-2 rounded-2xl border border-dashed px-4 py-2 text-xs font-medium transition lg:flex ${
          dragOver
            ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
            : 'border-slate-300/80 bg-white/70 text-slate-500 dark:border-slate-800 dark:bg-[#131924]/70 dark:text-slate-400'
        }`}
      >
        <UploadCloud className="h-4 w-4 text-indigo-500" />
        <span>{t.receipts.dropHint}</span>
      </div>

      {/* MAIN VIEW */}
      {viewMode === 'split' ? (
        <div className="grid gap-4 lg:grid-cols-12">
          {/* Left Ledger List */}
          <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs lg:col-span-7 dark:border-slate-800 dark:bg-[#131924]">
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredTransactions.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  {t.receipts.emptyResult}
                </div>
              ) : (
                filteredTransactions.map((tx) => {
                  const cat = tx.categoryId ? catMap.get(tx.categoryId) : undefined;
                  const txRecs = receiptsByTx.get(tx.id) ?? [];
                  const isMissing =
                    tx.type === 'expense' &&
                    tx.reimbursementStatus !== 'personal' &&
                    txRecs.length === 0;
                  const active = selectedTx?.id === tx.id;
                  const checked = selectedIds.includes(tx.id);
                  const dual = formatDualCurrency(
                    tx.amount,
                    tx.currency,
                    tx.thbAmount,
                    tx.fxRate,
                  );

                  return (
                    <div
                      key={tx.id}
                      onClick={() => {
                        setSelectedTransactionId(tx.id);
                        if (window.innerWidth < 1024) {
                          setMobileInspectorOpen(true);
                        }
                      }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedTransactionId(tx.id);
                          if (window.innerWidth < 1024) setMobileInspectorOpen(true);
                        }
                      }}
                      className={`flex w-full cursor-pointer items-center justify-between gap-2.5 px-3.5 py-3 text-left transition ${
                        active
                          ? 'bg-indigo-50/70 dark:bg-indigo-500/15'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <button
                          type="button"
                          onClick={(e) => toggleSelectId(e, tx.id)}
                          aria-label="Select row"
                          className="shrink-0 text-slate-400 hover:text-indigo-600"
                        >
                          {checked ? (
                            <CheckSquare className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                          ) : (
                            <Square className="h-4 w-4" />
                          )}
                        </button>

                        {txRecs[0] ? (
                          <img
                            src={txRecs[0].thumbnailUrl || txRecs[0].dataUrl}
                            alt={tx.merchant}
                            className="h-10 w-10 shrink-0 rounded-xl border border-slate-200 object-cover dark:border-slate-700"
                          />
                        ) : tx.type === 'transfer' ? (
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500 text-white">
                            <ArrowLeftRight className="h-4 w-4" />
                          </span>
                        ) : (
                          <span
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white"
                            style={{ backgroundColor: cat?.color ?? '#64748B' }}
                          >
                            <CategoryIcon name={cat?.icon} className="h-4 w-4" />
                          </span>
                        )}

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {tx.voucherCode && (
                              <span className="tabular-nums rounded bg-indigo-100/80 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-300">
                                {tx.voucherCode}
                              </span>
                            )}
                            <span className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
                              {tx.merchant}
                            </span>
                            {isMissing && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                                <AlertTriangle className="h-3 w-3" />
                                {t.home.noSlipBadge}
                              </span>
                            )}
                          </div>

                          <div className="tabular-nums mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                            <span>
                              {t.receipts.receiptDatePrefix}: {tx.receiptDate}
                            </span>
                            {tx.type === 'transfer' && (
                              <span className="text-sky-600 dark:text-sky-400">
                                {walletMap.get(tx.walletId)?.name ?? tx.walletId} →{' '}
                                {walletMap.get(tx.toWalletId ?? '')?.name ?? tx.toWalletId}
                              </span>
                            )}
                            {tx.receiptDate !== tx.transactionDate && (
                              <span>
                                ({t.receipts.paidDatePrefix}: {tx.transactionDate})
                              </span>
                            )}
                            {txRecs.length > 0 && (
                              <span className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400">
                                <Receipt className="h-3 w-3" />
                                {txRecs.length}
                              </span>
                            )}
                            {isMissing && (
                              <button
                                type="button"
                                onClick={(e) => void handleInlineAttach(e, tx)}
                                className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 hover:bg-amber-200 dark:bg-amber-500/20 dark:text-amber-200"
                              >
                                <Camera className="h-2.5 w-2.5" />
                                <span>{t.common.attachSlip}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="tabular-nums shrink-0 text-right">
                        <div className="text-xs font-bold text-slate-900 dark:text-white">
                          {dual.primary}
                        </div>
                        <div className="text-[11px] text-slate-400">{dual.secondary}</div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Sticky Inspector (Desktop) */}
          <div className="hidden lg:col-span-5 lg:block">
            <div className="sticky top-20">
              <ReceiptInspector transaction={selectedTx} />
            </div>
          </div>
        </div>
      ) : (
        /* Gallery View */
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {filteredTransactions.flatMap((tx) => {
            const txRecs = receiptsByTx.get(tx.id) ?? [];
            return txRecs.map((rc) => {
              const dual = formatDualCurrency(
                tx.amount,
                tx.currency,
                tx.thbAmount,
                tx.fxRate,
              );
              return (
                <button
                  key={rc.id}
                  type="button"
                  onClick={() => {
                    setSelectedTransactionId(tx.id);
                    if (window.innerWidth < 1024) {
                      setMobileInspectorOpen(true);
                    } else {
                      setViewMode('split');
                    }
                  }}
                  className="group overflow-hidden rounded-2xl border border-slate-200/80 bg-white text-left shadow-2xs transition hover:border-indigo-400 dark:border-slate-800 dark:bg-[#131924]"
                >
                  <div className="relative aspect-[3/4] overflow-hidden bg-slate-100 dark:bg-slate-900">
                    <img
                      src={rc.thumbnailUrl || rc.dataUrl}
                      alt={rc.fileName}
                      className="h-full w-full object-cover transition group-hover:scale-105"
                    />
                    {tx.voucherCode && (
                      <span className="tabular-nums absolute left-2 top-2 rounded-lg bg-slate-900/80 px-2 py-0.5 text-[10px] font-bold text-white">
                        {tx.voucherCode}
                      </span>
                    )}
                  </div>
                  <div className="p-2.5">
                    <div className="truncate text-xs font-bold text-slate-900 dark:text-white">
                      {tx.merchant}
                    </div>
                    <div className="tabular-nums mt-0.5 flex items-center justify-between text-[11px] text-slate-500">
                      <span>{tx.receiptDate}</span>
                      <span className="font-bold text-indigo-600 dark:text-indigo-400">
                        {dual.primary}
                      </span>
                    </div>
                  </div>
                </button>
              );
            });
          })}
        </div>
      )}

      {/* Mobile Receipt Inspector Drawer */}
      <AppDialog
        open={mobileInspectorOpen}
        onClose={() => setMobileInspectorOpen(false)}
        title={selectedTx?.voucherCode || selectedTx?.merchant || 'Receipt Audit'}
        variant="sheet"
      >
        <ReceiptInspector
          transaction={selectedTx}
          onCloseMobile={() => setMobileInspectorOpen(false)}
        />
      </AppDialog>

      <BatchReceiptModal
        open={batchModalOpen}
        onClose={() => {
          setBatchModalOpen(false);
          setBatchInitialPhotos(undefined);
        }}
        initialPhotos={batchInitialPhotos}
        defaultTripId={
          tripFilter !== 'all' && tripFilter !== 'personal' ? tripFilter : undefined
        }
      />

      <CsvImportModal
        open={csvModalOpen}
        onClose={() => setCsvModalOpen(false)}
        defaultTripId={
          tripFilter !== 'all' && tripFilter !== 'personal' ? tripFilter : undefined
        }
      />
    </div>
  );
};
