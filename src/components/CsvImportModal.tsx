import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  FileSpreadsheet,
  SlidersHorizontal,
  Sparkles,
  Upload,
} from 'lucide-react';
import { AppDialog } from './AppDialog';
import { createId, db } from '../db/database';
import { useApp } from '../store/AppContext';
import { getLocalIsoDate, inferExpensePhase } from '../services/analyticsService';
import {
  buildSampleTravelCardCsv,
  detectCsvColumns,
  parseCsvText,
  parseStatementRows,
  type CsvColumnMapping,
  type ParsedCsvRow,
} from '../services/csvImportService';
import { formatCurrency } from '../services/fxService';
import { buildVoucherCodeBatch } from '../services/voucherService';
import type { Transaction } from '../types/models';

interface CsvImportModalProps {
  open: boolean;
  onClose: () => void;
  defaultTripId?: string;
}

export const CsvImportModal: React.FC<CsvImportModalProps> = ({
  open,
  onClose,
  defaultTripId,
}) => {
  const {
    t,
    settings,
    wallets,
    trips,
    categories,
    transactions,
    activeTrip,
    notify,
  } = useApp();

  const [rawRows, setRawRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<CsvColumnMapping>({
    dateCol: 0,
    merchantCol: 1,
    amountCol: 2,
    currencyCol: 3,
    thbAmountCol: 4,
  });
  const [parsedRows, setParsedRows] = useState<ParsedCsvRow[]>([]);
  const [targetWalletId, setTargetWalletId] = useState('');
  const [targetTripId, setTargetTripId] = useState('');
  const [showMapper, setShowMapper] = useState(false);
  const [importing, setImporting] = useState(false);

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === 'expense'),
    [categories],
  );
  const catMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  useEffect(() => {
    if (!open) return;
    const travelWallet =
      wallets.find((w) => !w.archived && w.type === 'travel_card') ??
      wallets.find((w) => !w.archived && w.currency === 'JPY') ??
      wallets[0];
    setTargetWalletId(travelWallet?.id ?? '');
    setTargetTripId(
      defaultTripId !== undefined
        ? defaultTripId
        : activeTrip?.id ?? trips[0]?.id ?? '',
    );
    setRawRows([]);
    setParsedRows([]);
    setShowMapper(false);
  }, [open, defaultTripId]);

  const targetWallet = wallets.find((w) => w.id === targetWalletId) ?? wallets[0];
  const linkedTrip = trips.find((tr) => tr.id === targetTripId) ?? null;

  const hydrateFromCsvText = (csvText: string) => {
    const grid = parseCsvText(csvText);
    if (grid.length <= 1) {
      setRawRows([]);
      setParsedRows([]);
      notify(t.csvModal.noValidRows, 'warning');
      return;
    }
    const detected = detectCsvColumns(grid[0]);
    setRawRows(grid);
    setMapping(detected);
    const parsed = parseStatementRows({
      rows: grid,
      mapping: detected,
      defaultCurrency: targetWallet?.currency ?? 'JPY',
      defaultFxRate:
        linkedTrip?.defaultFxRate ?? settings.defaultFxRateJpyToThb ?? 0.23,
      categories,
      existingTransactions: transactions,
    });
    setParsedRows(parsed);
  };

  // Re-parse rows when user adjusts column mapping manually
  const handleMappingChange = (patch: Partial<CsvColumnMapping>) => {
    const next = { ...mapping, ...patch };
    setMapping(next);
    if (rawRows.length > 1) {
      const parsed = parseStatementRows({
        rows: rawRows,
        mapping: next,
        defaultCurrency: targetWallet?.currency ?? 'JPY',
        defaultFxRate:
          linkedTrip?.defaultFxRate ?? settings.defaultFxRateJpyToThb ?? 0.23,
        categories,
        existingTransactions: transactions,
      });
      setParsedRows(parsed);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    hydrateFromCsvText(text);
  };

  const handleLoadSample = () => {
    const sample = buildSampleTravelCardCsv(getLocalIsoDate(0));
    hydrateFromCsvText(sample);
  };

  const updateRow = (rowIndex: number, patch: Partial<ParsedCsvRow>) => {
    setParsedRows((prev) =>
      prev.map((r) => (r.rowIndex === rowIndex ? { ...r, ...patch } : r)),
    );
  };

  const selectedRows = useMemo(
    () => parsedRows.filter((r) => r.selected),
    [parsedRows],
  );
  const duplicateCount = useMemo(
    () => parsedRows.filter((r) => Boolean(r.duplicateOf)).length,
    [parsedRows],
  );
  const totalSelectedThb = useMemo(
    () => selectedRows.reduce((sum, r) => sum + r.thbAmount, 0),
    [selectedRows],
  );

  const handleImport = async () => {
    if (selectedRows.length === 0) return;
    setImporting(true);
    try {
      const now = new Date().toISOString();
      const claimableCount = selectedRows.filter((r) => r.isClaimable).length;
      const codes = buildVoucherCodeBatch(transactions, linkedTrip, claimableCount);
      let codeCursor = 0;

      const txsToInsert: Transaction[] = selectedRows.map((row) => {
        const voucherCode = row.isClaimable ? codes[codeCursor++] : undefined;
        return {
          id: createId('tx'),
          type: 'expense',
          transactionDate: row.date,
          receiptDate: row.date,
          amount: row.amount,
          currency: row.currency,
          fxRate: row.fxRate,
          thbAmount: row.thbAmount,
          walletId: targetWalletId || wallets[0]?.id || 'w_travel_card',
          tripId: targetTripId || undefined,
          categoryId: row.suggestedCategoryId || undefined,
          merchant: row.merchant,
          note: 'CSV Card Import',
          expensePhase: linkedTrip ? inferExpensePhase(row.date, linkedTrip) : undefined,
          tags: [],
          reimbursementStatus: row.isClaimable ? 'claimable' : 'personal',
          voucherCode,
          createdAt: now,
          updatedAt: now,
          syncStatus: 'pending',
        };
      });

      await db.transactions.bulkPut(txsToInsert);
      notify(`${t.csvModal.importedToast} (${txsToInsert.length} ${t.common.items})`, 'success');
      onClose();
    } finally {
      setImporting(false);
    }
  };

  const headers = rawRows[0] ?? [];

  return (
    <AppDialog
      open={open}
      onClose={onClose}
      title={t.csvModal.title}
      subtitle={t.csvModal.subtitle}
      maxWidthClass="max-w-4xl"
      dismissOnBackdrop={false}
    >
      <div className="flex flex-col gap-3.5 p-4 sm:p-5">
        {/* Upload & Sample Action Strip */}
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700">
            <Upload className="h-4 w-4" />
            <span>{t.csvModal.uploadCsv}</span>
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => void handleFileUpload(e)}
              className="hidden"
            />
          </label>

          <button
            type="button"
            onClick={handleLoadSample}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-200"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{t.csvModal.loadSampleCsv}</span>
          </button>

          {headers.length > 0 && (
            <button
              type="button"
              onClick={() => setShowMapper((s) => !s)}
              className="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>{t.csvModal.mappingToggle}</span>
            </button>
          )}
        </div>

        {/* Target Wallet & Trip */}
        <div className="grid gap-2.5 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              {t.csvModal.targetWallet}
            </label>
            <select
              value={targetWalletId}
              onChange={(e) => setTargetWalletId(e.target.value)}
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

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              {t.csvModal.targetTrip}
            </label>
            <select
              value={targetTripId}
              onChange={(e) => setTargetTripId(e.target.value)}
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
        </div>

        {/* Optional Column Mapper */}
        {showMapper && headers.length > 0 && (
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs sm:grid-cols-5 dark:border-slate-800 dark:bg-slate-900/60">
            {(
              [
                { key: 'dateCol', label: t.csvModal.colDate },
                { key: 'merchantCol', label: t.csvModal.colMerchant },
                { key: 'amountCol', label: t.csvModal.colAmount },
                { key: 'currencyCol', label: t.csvModal.colCurrency },
                { key: 'thbAmountCol', label: t.csvModal.colThb },
              ] as const
            ).map((col) => (
              <div key={col.key}>
                <label className="mb-1 block text-[10px] font-bold text-slate-500">
                  {col.label}
                </label>
                <select
                  value={mapping[col.key]}
                  onChange={(e) =>
                    handleMappingChange({ [col.key]: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-900"
                >
                  <option value={-1}>-</option>
                  {headers.map((h, i) => (
                    <option key={`${col.key}_${i}`} value={i}>
                      {h || `Col ${i + 1}`}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        )}

        {/* Preview Summary Strip */}
        {parsedRows.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2 text-xs font-semibold dark:bg-slate-900/70">
            <div className="flex flex-wrap items-center gap-2">
              <span className="tabular-nums text-slate-700 dark:text-slate-200">
                {t.csvModal.totalRows}: {parsedRows.length} {t.common.items}
              </span>
              {duplicateCount > 0 && (
                <>
                  <span className="text-slate-300">•</span>
                  <span className="tabular-nums inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    {t.csvModal.duplicateCount}: {duplicateCount}
                  </span>
                </>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setParsedRows((prev) =>
                    prev.map((r) => ({ ...r, selected: !r.duplicateOf })),
                  )
                }
                className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-600 ring-1 ring-slate-200 hover:bg-indigo-50 dark:bg-slate-800 dark:text-indigo-300 dark:ring-slate-700"
              >
                {t.common.selectAll} ({t.csvModal.newBadge})
              </button>
            </div>
          </div>
        )}

        {/* Semantic Responsive Data Table */}
        {parsedRows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-10 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-400">
            <FileSpreadsheet className="h-7 w-7 text-indigo-400" />
            <p className="max-w-md">{t.csvModal.emptyHint}</p>
          </div>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="csv-import-caption"
            className="tl-table-wrapper rounded-xl border border-slate-200 dark:border-slate-800"
          >
            <table
              className="text-xs"
              style={
                {
                  '--label-2': `"${t.csvModal.colDate}"`,
                  '--label-3': `"${t.csvModal.colAmount}"`,
                  '--label-4': `"${t.csvModal.colCategory}"`,
                  '--label-5': `"${t.csvModal.colClaim}"`,
                  '--label-6': `"${t.csvModal.colStatus}"`,
                } as React.CSSProperties
              }
            >
              <caption id="csv-import-caption" className="sr-only">
                {t.csvModal.title}
              </caption>
              <thead className="bg-slate-100 text-[11px] font-bold text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                <tr>
                  <th scope="col" className="px-3 py-2 text-left">
                    {t.csvModal.colMerchant}
                  </th>
                  <th scope="col" className="px-3 py-2 text-left">
                    {t.csvModal.colDate}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    {t.csvModal.colAmount}
                  </th>
                  <th scope="col" className="px-3 py-2 text-left">
                    {t.csvModal.colCategory}
                  </th>
                  <th scope="col" className="px-3 py-2 text-center">
                    {t.csvModal.colClaim}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    {t.csvModal.colStatus}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {parsedRows.map((row) => (
                  <tr
                    key={row.rowIndex}
                    className={
                      row.selected
                        ? 'bg-white dark:bg-[#131924]'
                        : 'bg-slate-50/70 opacity-70 dark:bg-slate-950/40'
                    }
                  >
                    <th scope="row" className="px-3 py-2 text-left font-semibold text-slate-900 dark:text-slate-100">
                      <label className="flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={row.selected}
                          onChange={(e) =>
                            updateRow(row.rowIndex, { selected: e.target.checked })
                          }
                        />
                        <span className="max-w-[190px] truncate">{row.merchant}</span>
                      </label>
                    </th>

                    <td className="tabular-nums px-3 py-2 text-slate-600 dark:text-slate-300">
                      {row.date}
                    </td>

                    <td className="tabular-nums px-3 py-2 text-right">
                      <div className="font-bold text-slate-900 dark:text-white">
                        {formatCurrency(row.amount, row.currency)}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        ≈ {formatCurrency(row.thbAmount, 'THB')}
                      </div>
                    </td>

                    <td className="px-3 py-2">
                      <select
                        aria-label={t.csvModal.colCategory}
                        value={row.suggestedCategoryId}
                        onChange={(e) => {
                          const cat = catMap.get(e.target.value);
                          updateRow(row.rowIndex, {
                            suggestedCategoryId: e.target.value,
                            isClaimable: Boolean(cat?.defaultReimbursable),
                          });
                        }}
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold dark:border-slate-700 dark:bg-slate-900"
                      >
                        {expenseCategories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {settings.language === 'th' ? c.nameTh : c.nameEn}
                          </option>
                        ))}
                      </select>
                    </td>

                    <td className="px-3 py-2 text-center">
                      <input
                        type="checkbox"
                        aria-label={t.csvModal.colClaim}
                        checked={row.isClaimable}
                        onChange={(e) =>
                          updateRow(row.rowIndex, { isClaimable: e.target.checked })
                        }
                      />
                    </td>

                    <td className="px-3 py-2 text-right">
                      {row.duplicateOf ? (
                        <span
                          title={`${row.duplicateOf.merchant} (${row.duplicateOf.date})`}
                          className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                        >
                          <AlertTriangle className="h-3 w-3" />
                          {t.csvModal.duplicateBadge}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                          {t.csvModal.newBadge}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Sticky Footer inside Modal */}
        <div
          className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/90 bg-white/95 px-4 pt-3 backdrop-blur-xs sm:-mx-5 sm:px-5 dark:border-slate-800 dark:bg-[#131924]/95"
          style={{ paddingBottom: 'calc(0.875rem + var(--tl-safe-bottom))' }}
        >
          <div className="tabular-nums text-xs font-semibold text-slate-600 dark:text-slate-300">
            {selectedRows.length} {t.common.items} •{' '}
            {formatCurrency(totalSelectedThb, 'THB')}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {t.actions.cancel}
            </button>
            <button
              type="button"
              disabled={importing || selectedRows.length === 0}
              onClick={() => void handleImport()}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              <span>
                {t.csvModal.importSelected} ({selectedRows.length})
              </span>
            </button>
          </div>
        </div>
      </div>
    </AppDialog>
  );
};
