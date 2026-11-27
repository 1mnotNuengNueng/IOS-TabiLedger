import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  FileSpreadsheet,
  Printer,
} from 'lucide-react';
import { AppDialog } from './AppDialog';
import { useApp } from '../store/AppContext';
import {
  exportExcelFile,
  exportScholarshipZipBundle,
  filterTransactionsForExport,
  type ExportScope,
} from '../services/exportService';
import { formatCurrency } from '../services/fxService';

export const ExportModal: React.FC = () => {
  const {
    t,
    settings,
    trips,
    activeTrip,
    transactions,
    categories,
    wallets,
    receipts,
    exportOpen,
    closeExportModal,
    triggerPrintSheet,
    notify,
  } = useApp();

  const [selectedTripId, setSelectedTripId] = useState<string>(
    activeTrip?.id ?? trips[0]?.id ?? 'all',
  );
  const [scope, setScope] = useState<ExportScope>('all');
  const [busy, setBusy] = useState<'xlsx' | 'zip' | null>(null);

  useEffect(() => {
    if (exportOpen) {
      setSelectedTripId(activeTrip?.id ?? trips[0]?.id ?? 'all');
    }
  }, [exportOpen, activeTrip?.id, trips]);

  const chosenTrip =
    selectedTripId === 'all'
      ? null
      : trips.find((tr) => tr.id === selectedTripId) ?? null;

  const previewRows = useMemo(
    () => filterTransactionsForExport(transactions, chosenTrip, scope),
    [transactions, chosenTrip, scope],
  );

  const previewStats = useMemo(() => {
    const receiptByTx = new Map<string, number>();
    for (const r of receipts) {
      receiptByTx.set(r.transactionId, (receiptByTx.get(r.transactionId) ?? 0) + 1);
    }
    let photoCount = 0;
    let missingCount = 0;
    let totalThb = 0;
    for (const tx of previewRows) {
      const c = receiptByTx.get(tx.id) ?? 0;
      photoCount += c;
      if (tx.type === 'expense') {
        totalThb += tx.thbAmount;
        if (tx.reimbursementStatus !== 'personal' && c === 0) {
          missingCount += 1;
        }
      }
    }
    return {
      rowCount: previewRows.length,
      photoCount,
      missingCount,
      totalThb,
    };
  }, [previewRows, receipts]);

  const handleExcel = async () => {
    setBusy('xlsx');
    try {
      const fileName = await exportExcelFile({
        trip: chosenTrip,
        transactions,
        categories,
        wallets,
        receipts,
        scope,
        language: settings.language,
      });
      notify(`Exported ${fileName}`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Export failed', 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleZip = async () => {
    setBusy('zip');
    try {
      const res = await exportScholarshipZipBundle({
        trip: chosenTrip,
        transactions,
        categories,
        wallets,
        receipts,
        scope,
        language: settings.language,
      });
      notify(`Exported ${res.fileName} (${res.fileCount} receipts)`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'ZIP Export failed', 'error');
    } finally {
      setBusy(null);
    }
  };

  const handlePrintPdf = () => {
    const receiptSet = new Set(previewRows.map((tx) => tx.id));
    const matchedReceipts = receipts.filter((r) => receiptSet.has(r.transactionId));
    closeExportModal();
    triggerPrintSheet({
      title: chosenTrip ? chosenTrip.name : 'TabiLedger Receipt Audit Sheet',
      transactions: previewRows,
      receipts: matchedReceipts,
    });
  };

  return (
    <AppDialog
      open={exportOpen}
      onClose={closeExportModal}
      title={t.exportCenter.title}
      subtitle={t.exportCenter.subtitle}
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-4 p-5">
        {/* Select Trip & Scope */}
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t.exportCenter.workspaceLabel}
            </label>
            <select
              value={selectedTripId}
              onChange={(e) => setSelectedTripId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="all">{t.context.all}</option>
              {trips.map((tr) => (
                <option key={tr.id} value={tr.id}>
                  🇯🇵 {tr.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t.exportCenter.filterLabel}
            </label>
            <select
              value={scope}
              onChange={(e) => setScope(e.target.value as ExportScope)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="all">{t.exportCenter.scopeAll}</option>
              <option value="claimable_only">{t.exportCenter.scopeClaimable}</option>
              <option value="pre_and_claimable">
                {t.exportCenter.scopePreAndClaimable}
              </option>
            </select>
          </div>
        </div>

        {/* Audit Readiness Summary */}
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-900/70">
          <div className="mb-2 flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200">
            <span>{t.exportCenter.readiness}</span>
            <span className="tabular-nums text-indigo-600 dark:text-indigo-400">
              {formatCurrency(previewStats.totalThb, 'THB')}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="tabular-nums font-semibold text-slate-600 dark:text-slate-300">
              {previewStats.rowCount} {t.common.rows}
            </span>
            <span>•</span>
            <span className="tabular-nums font-semibold text-slate-600 dark:text-slate-300">
              {previewStats.photoCount} {t.common.receiptFiles}
            </span>
            <span>•</span>
            {previewStats.missingCount > 0 ? (
              <span className="flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-400">
                <AlertTriangle className="h-3.5 w-3.5" />
                {previewStats.missingCount} {t.common.missingReceiptCount}
              </span>
            ) : (
              <span className="flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {t.common.auditReady}
              </span>
            )}
          </div>
        </div>

        {/* 3 Export Actions */}
        <div className="space-y-2.5">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void handleExcel()}
            className="flex w-full items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-left transition hover:bg-emerald-100/70 disabled:opacity-60 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:hover:bg-emerald-500/20"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {busy === 'xlsx' ? t.exportCenter.excelBusy : t.exportCenter.excelTitle}
              </div>
              <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                {t.exportCenter.excelDesc}
              </div>
            </div>
          </button>

          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void handleZip()}
            className="flex w-full items-start gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-3.5 text-left transition hover:bg-indigo-100/70 disabled:opacity-60 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:hover:bg-indigo-500/20"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white">
              <Archive className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {busy === 'zip' ? t.exportCenter.zipBusy : t.exportCenter.zipTitle}
              </div>
              <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                {t.exportCenter.zipDesc}
              </div>
            </div>
          </button>

          <button
            type="button"
            disabled={busy !== null}
            onClick={handlePrintPdf}
            className="flex w-full items-start gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 text-left transition hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800/70 dark:hover:bg-slate-800"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-white dark:bg-slate-700">
              <Printer className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {t.exportCenter.pdfTitle}
              </div>
              <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                {t.exportCenter.pdfDesc}
              </div>
            </div>
          </button>
        </div>
      </div>
    </AppDialog>
  );
};
