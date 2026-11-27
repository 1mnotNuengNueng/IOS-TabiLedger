import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type {
  AppLanguage,
  Category,
  ReceiptAttachment,
  Transaction,
  Trip,
  Wallet,
} from '../types/models';
import { getEffectivePhase } from './analyticsService';
import { convertCurrency, roundMoney } from './fxService';

export type ExportScope = 'all' | 'claimable_only' | 'pre_and_claimable';

export interface ExportDatasetParams {
  trip?: Trip | null;
  transactions: Transaction[];
  categories: Category[];
  wallets: Wallet[];
  receipts: ReceiptAttachment[];
  scope: ExportScope;
  language: AppLanguage;
}

function sanitizeFileNamePart(raw: string): string {
  return (
    raw
      .replace(/[^\p{L}\p{N}_-]+/gu, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32) || 'Item'
  );
}

export function buildReceiptExportFilename(
  tx: Transaction,
  category: Category | undefined,
  receipt: ReceiptAttachment,
  index: number,
  totalForTx: number,
): string {
  const code = tx.voucherCode || tx.id.slice(0, 10);
  const catLabel = sanitizeFileNamePart(category?.nameEn || category?.nameTh || 'Receipt');
  const amt = `${Math.round(tx.amount)}${tx.currency}`;
  const ext = receipt.mimeType === 'image/svg+xml' ? 'svg' : 'jpg';
  const suffix = totalForTx > 1 ? `_p${index + 1}` : '';
  return `${code}_${tx.receiptDate}_${catLabel}_${amt}${suffix}.${ext}`;
}

export function filterTransactionsForExport(
  transactions: Transaction[],
  trip: Trip | null | undefined,
  scope: ExportScope,
): Transaction[] {
  const base = trip ? transactions.filter((t) => t.tripId === trip.id) : transactions;
  const filtered = base.filter((t) => {
    if (scope === 'claimable_only') {
      return t.type === 'expense' && t.reimbursementStatus !== 'personal';
    }
    if (scope === 'pre_and_claimable') {
      const phase = getEffectivePhase(t, trip);
      return (
        t.type === 'expense' &&
        (t.reimbursementStatus !== 'personal' || phase === 'pre_trip')
      );
    }
    return true;
  });

  return [...filtered].sort((a, b) => a.receiptDate.localeCompare(b.receiptDate));
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(',');
  if (comma === -1) return new Uint8Array();
  const header = dataUrl.slice(0, comma);
  const body = dataUrl.slice(comma + 1);
  if (header.includes(';base64')) {
    const binary = atob(body);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  const decoded = decodeURIComponent(body);
  return new TextEncoder().encode(decoded);
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, i + chunk);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function styleHeaderRow(row: ExcelJS.Row): void {
  row.height = 26;
  row.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1E1B4B' },
    };
    cell.font = {
      bold: true,
      color: { argb: 'FFFFFFFF' },
      size: 11,
      name: 'Calibri',
    };
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF312E81' } },
      bottom: { style: 'thin', color: { argb: 'FF312E81' } },
      left: { style: 'thin', color: { argb: 'FF312E81' } },
      right: { style: 'thin', color: { argb: 'FF312E81' } },
    };
  });
}

function styleDataRow(row: ExcelJS.Row, striped: boolean): void {
  row.height = 21;
  row.eachCell((cell) => {
    if (striped) {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF8FAFC' },
      };
    }
    cell.font = {
      size: 10,
      color: { argb: 'FF0F172A' },
      name: 'Calibri',
    };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    };
  });
}

export async function buildScholarshipWorkbook(
  params: ExportDatasetParams,
): Promise<ExcelJS.Workbook> {
  const { trip, transactions, categories, wallets, receipts, scope } = params;
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const walletMap = new Map(wallets.map((w) => [w.id, w]));
  const receiptsByTx = new Map<string, ReceiptAttachment[]>();
  for (const r of receipts) {
    const arr = receiptsByTx.get(r.transactionId) ?? [];
    arr.push(r);
    receiptsByTx.set(r.transactionId, arr);
  }

  const rows = filterTransactionsForExport(transactions, trip, scope);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'TabiLedger';
  wb.created = new Date();

  // =========================================================================
  // Sheet 1: Summary Dashboard
  // =========================================================================
  const s1 = wb.addWorksheet('Summary Dashboard', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  s1.columns = [
    { width: 32 },
    { width: 20 },
    { width: 20 },
    { width: 20 },
    { width: 26 },
  ];

  s1.addRow([
    trip ? `TabiLedger Report — ${trip.name}` : 'TabiLedger Expense & Receipt Summary',
    '',
    '',
    '',
    `Generated: ${new Date().toISOString().slice(0, 10)}`,
  ]);
  s1.getRow(1).font = { bold: true, size: 14, color: { argb: 'FF1E1B4B' } };
  s1.addRow([
    'Destination / Period',
    trip ? trip.destination : 'All Workspaces',
    trip ? `${trip.startDate} to ${trip.endDate}` : '-',
    'Scope',
    scope,
  ]);
  s1.addRow([]);

  // Cost Bucket Summary referencing All Transactions!
  const bucketHeader = s1.addRow([
    'Cost Group / Phase',
    'Count',
    'THB Equivalent',
    'Share (%)',
    'Notes',
  ]);
  styleHeaderRow(bucketHeader);

  const expensesOnly = rows.filter((t) => t.type === 'expense');
  const totalExpenseThb = expensesOnly.reduce((a, b) => a + b.thbAmount, 0) || 1;
  const bucketDefs: Array<{
    key: 'pre_trip' | 'fixed' | 'living' | 'leisure';
    label: string;
    note: string;
  }> = [
    { key: 'pre_trip', label: 'Pre-Trip (Flights / Visa / Deposit)', note: 'Backdated before departure' },
    { key: 'fixed', label: 'Fixed Costs (Dorm / Utilities / Pass)', note: 'Recurring Japan housing & bills' },
    { key: 'living', label: 'Daily Living (Food / Transit / Study)', note: 'Day-to-day living expenses' },
    { key: 'leisure', label: 'Sightseeing & Side-Trips', note: 'Travel in Japan outside work' },
  ];

  const bucketStartRow = s1.rowCount + 1;
  bucketDefs.forEach((b, idx) => {
    const matched = expensesOnly.filter((tx) => {
      const phase = getEffectivePhase(tx, trip);
      const cat = tx.categoryId ? catMap.get(tx.categoryId) : undefined;
      let group = cat?.costGroup && cat.costGroup !== 'income' ? cat.costGroup : 'living';
      if (phase === 'pre_trip' && group !== 'fixed') group = 'pre_trip';
      return group === b.key;
    });
    const sumThb = roundMoney(matched.reduce((a, t) => a + t.thbAmount, 0), 2);
    const r = s1.addRow([
      b.label,
      matched.length,
      sumThb,
      roundMoney((sumThb / totalExpenseThb) * 100, 1) / 100,
      b.note,
    ]);
    styleDataRow(r, idx % 2 === 1);
    r.getCell(3).numFmt = '฿#,##0.00';
    r.getCell(4).numFmt = '0.0%';
  });
  const bucketEndRow = s1.rowCount;
  const totalRow = s1.addRow([
    'TOTAL EXPENSES',
    { formula: `SUM(B${bucketStartRow}:B${bucketEndRow})` },
    { formula: `SUM(C${bucketStartRow}:C${bucketEndRow})` },
    1,
    'Live SUM formulas',
  ]);
  totalRow.font = { bold: true, size: 11 };
  totalRow.getCell(3).numFmt = '฿#,##0.00';
  totalRow.getCell(4).numFmt = '0.0%';

  s1.addRow([]);
  const catHeader = s1.addRow([
    'Category Breakdown',
    'Budget Target (JPY)',
    'Actual Spend (THB)',
    'Claimable Status',
    'All Transactions Formula',
  ]);
  styleHeaderRow(catHeader);

  const usedCategories = categories.filter(
    (c) =>
      c.type === 'expense' &&
      expensesOnly.some((tx) => tx.categoryId === c.id),
  );
  const allTxEndRow = Math.max(2, rows.length + 1);
  usedCategories.forEach((cat, idx) => {
    const label = `${cat.nameTh} (${cat.nameEn})`;
    const r = s1.addRow([
      label,
      0,
      {
        formula: `SUMIF('All Transactions'!F2:F${allTxEndRow}, "${label.replace(/"/g, '')}", 'All Transactions'!L2:L${allTxEndRow})`,
      },
      cat.defaultReimbursable ? 'Eligible' : 'Personal',
      'Linked to All Transactions',
    ]);
    styleDataRow(r, idx % 2 === 1);
    r.getCell(2).numFmt = '¥#,##0';
    r.getCell(3).numFmt = '฿#,##0.00';
  });

  // =========================================================================
  // Sheet 2: All Transactions
  // =========================================================================
  const s2 = wb.addWorksheet('All Transactions', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  s2.columns = [
    { width: 14 }, // A: Voucher ID
    { width: 13 }, // B: Phase
    { width: 13 }, // C: Receipt Date
    { width: 13 }, // D: Payment Date
    { width: 11 }, // E: Type
    { width: 28 }, // F: Category
    { width: 28 }, // G: Merchant
    { width: 20 }, // H: Tags
    { width: 16 }, // I: Wallet
    { width: 14 }, // J: Original Amount
    { width: 9 },  // K: Currency
    { width: 15 }, // L: THB Equivalent
    { width: 10 }, // M: FX Rate
    { width: 14 }, // N: Claim Status
    { width: 32 }, // O: Receipt Files
    { width: 32 }, // P: Notes
  ];
  const s2Header = s2.addRow([
    'Voucher ID',
    'Phase',
    'Receipt Date',
    'Payment Date',
    'Type',
    'Category',
    'Merchant',
    'Side-Trip Tags',
    'Wallet',
    'Amount',
    'Currency',
    'THB Equivalent',
    'FX Snapshot',
    'Claim Status',
    'Receipt Files',
    'Notes',
  ]);
  styleHeaderRow(s2Header);
  s2.autoFilter = 'A1:P1';

  rows.forEach((tx, idx) => {
    const cat = tx.categoryId ? catMap.get(tx.categoryId) : undefined;
    const catLabel = cat ? `${cat.nameTh} (${cat.nameEn})` : tx.type === 'transfer' ? 'Transfer' : 'Uncategorized';
    const walletName = walletMap.get(tx.walletId)?.name || tx.walletId;
    const phase = getEffectivePhase(tx, trip);
    const txReceipts = receiptsByTx.get(tx.id) ?? [];
    const fileNames = txReceipts
      .map((r, rIdx) => buildReceiptExportFilename(tx, cat, r, rIdx, txReceipts.length))
      .join(', ');

    const row = s2.addRow([
      tx.voucherCode || '-',
      phase,
      tx.receiptDate,
      tx.transactionDate,
      tx.type,
      catLabel,
      tx.merchant || '-',
      (tx.tags || []).map((t) => `#${t}`).join(' '),
      walletName,
      tx.amount,
      tx.currency,
      tx.thbAmount,
      tx.fxRate,
      tx.reimbursementStatus,
      fileNames || (tx.reimbursementStatus !== 'personal' ? 'MISSING RECEIPT' : '-'),
      tx.note || '',
    ]);
    styleDataRow(row, idx % 2 === 1);
    row.getCell(10).numFmt = tx.currency === 'JPY' ? '¥#,##0' : '฿#,##0.00';
    row.getCell(12).numFmt = '฿#,##0.00';
    row.getCell(13).numFmt = '0.0000';
  });

  if (rows.length > 0) {
    const last = rows.length + 1;
    const sumRow = s2.addRow([
      'TOTAL',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      { formula: `SUMIF(E2:E${last}, "expense", L2:L${last})` },
      '',
      '',
      `${rows.length} rows`,
      '',
    ]);
    sumRow.font = { bold: true };
    sumRow.getCell(12).numFmt = '฿#,##0.00';
  }

  // =========================================================================
  // Sheet 3: Scholarship Claim
  // =========================================================================
  const s3 = wb.addWorksheet('Scholarship Claim', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  s3.columns = [
    { width: 6 },
    { width: 14 },
    { width: 13 },
    { width: 12 },
    { width: 26 },
    { width: 24 },
    { width: 28 },
    { width: 14 },
    { width: 9 },
    { width: 10 },
    { width: 15 },
    { width: 14 },
    { width: 14 },
    { width: 34 },
  ];
  const s3Header = s3.addRow([
    'No.',
    'Voucher ID',
    'Receipt Date',
    'Phase',
    'Merchant / Payee',
    'Category',
    'Description',
    'Original Amt',
    'Currency',
    'FX Rate',
    'THB Claimable',
    'Status',
    'Receipt?',
    'Receipt File Reference',
  ]);
  styleHeaderRow(s3Header);
  s3.autoFilter = 'A1:N1';

  const claimRows = rows.filter(
    (tx) => tx.type === 'expense' && tx.reimbursementStatus !== 'personal',
  );
  claimRows.forEach((tx, idx) => {
    const cat = tx.categoryId ? catMap.get(tx.categoryId) : undefined;
    const txReceipts = receiptsByTx.get(tx.id) ?? [];
    const fileNames = txReceipts
      .map((r, rIdx) => buildReceiptExportFilename(tx, cat, r, rIdx, txReceipts.length))
      .join(', ');
    const hasReceipt = txReceipts.length > 0;
    const r = s3.addRow([
      idx + 1,
      tx.voucherCode || '-',
      tx.receiptDate,
      getEffectivePhase(tx, trip),
      tx.merchant || '-',
      cat ? `${cat.nameTh} (${cat.nameEn})` : '-',
      tx.note || '-',
      tx.amount,
      tx.currency,
      tx.fxRate,
      tx.thbAmount,
      tx.reimbursementStatus.toUpperCase(),
      hasReceipt ? 'YES' : 'MISSING',
      fileNames || 'ATTACH RECEIPT BEFORE SUBMISSION',
    ]);
    styleDataRow(r, idx % 2 === 1);
    r.getCell(8).numFmt = tx.currency === 'JPY' ? '¥#,##0' : '฿#,##0.00';
    r.getCell(10).numFmt = '0.0000';
    r.getCell(11).numFmt = '฿#,##0.00';
    if (!hasReceipt) {
      r.getCell(13).font = { bold: true, color: { argb: 'FFDC2626' } };
    }
  });

  if (claimRows.length > 0) {
    const endIdx = claimRows.length + 1;
    const totalClaimRow = s3.addRow([
      '',
      'TOTAL CLAIM',
      '',
      '',
      '',
      '',
      `${claimRows.length} claimable items`,
      '',
      '',
      '',
      { formula: `SUM(K2:K${endIdx})` },
      '',
      '',
      '',
    ]);
    totalClaimRow.font = { bold: true, size: 11 };
    totalClaimRow.getCell(11).numFmt = '฿#,##0.00';
  }

  // =========================================================================
  // Sheet 4: Dorm & Fixed Costs
  // =========================================================================
  const s4 = wb.addWorksheet('Dorm & Fixed Costs', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  s4.columns = [
    { width: 12 },
    { width: 14 },
    { width: 14 },
    { width: 26 },
    { width: 26 },
    { width: 14 },
    { width: 9 },
    { width: 15 },
    { width: 14 },
    { width: 28 },
  ];
  const s4Header = s4.addRow([
    'Month',
    'Phase',
    'Voucher ID',
    'Category',
    'Merchant',
    'Amount',
    'Currency',
    'THB Equivalent',
    'Status',
    'Notes',
  ]);
  styleHeaderRow(s4Header);

  const fixedRows = rows.filter((tx) => {
    if (tx.type !== 'expense') return false;
    const cat = tx.categoryId ? catMap.get(tx.categoryId) : undefined;
    return Boolean(cat?.isFixedCost || getEffectivePhase(tx, trip) === 'pre_trip');
  });

  fixedRows.forEach((tx, idx) => {
    const cat = tx.categoryId ? catMap.get(tx.categoryId) : undefined;
    const r = s4.addRow([
      tx.receiptDate.slice(0, 7),
      getEffectivePhase(tx, trip),
      tx.voucherCode || '-',
      cat ? `${cat.nameTh} (${cat.nameEn})` : '-',
      tx.merchant || '-',
      tx.amount,
      tx.currency,
      tx.thbAmount,
      tx.reimbursementStatus,
      tx.note || '',
    ]);
    styleDataRow(r, idx % 2 === 1);
    r.getCell(6).numFmt = tx.currency === 'JPY' ? '¥#,##0' : '฿#,##0.00';
    r.getCell(8).numFmt = '฿#,##0.00';
  });

  if (fixedRows.length > 0) {
    const endFixed = fixedRows.length + 1;
    const sumFixed = s4.addRow([
      'TOTAL',
      '',
      '',
      '',
      '',
      '',
      '',
      { formula: `SUM(H2:H${endFixed})` },
      '',
      '',
    ]);
    sumFixed.font = { bold: true };
    sumFixed.getCell(8).numFmt = '฿#,##0.00';
  }

  // Ensure JPY conversion consistency check doesn't leave unused import warning
  void convertCurrency;

  return wb;
}

export async function buildScholarshipZipArchive(
  params: ExportDatasetParams,
): Promise<{ blob: Blob; fileCount: number; excelFileName: string; zipFileName: string }> {
  const { trip, transactions, categories, receipts, scope } = params;
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const receiptsByTx = new Map<string, ReceiptAttachment[]>();
  for (const r of receipts) {
    const arr = receiptsByTx.get(r.transactionId) ?? [];
    arr.push(r);
    receiptsByTx.set(r.transactionId, arr);
  }

  const rows = filterTransactionsForExport(transactions, trip, scope);
  const wb = await buildScholarshipWorkbook(params);
  const excelBuffer = await wb.xlsx.writeBuffer();

  const prefix = trip?.prefixCode || 'TabiLedger';
  const stamp = new Date().toISOString().slice(0, 10);
  const excelFileName = `${prefix}_Report_${stamp}.xlsx`;
  const zipFileName = `${prefix}_Scholarship_Audit_Bundle_${stamp}.zip`;

  const zip = new JSZip();
  zip.file(excelFileName, excelBuffer);

  const receiptFolder = zip.folder('Receipts');
  let fileCount = 0;
  const manifestLines: string[] = [
    `TabiLedger Audit Bundle`,
    `Generated: ${new Date().toISOString()}`,
    `Trip: ${trip ? `${trip.name} (${trip.startDate} to ${trip.endDate})` : 'All Workspaces'}`,
    `Scope: ${scope}`,
    `Total Transactions Included: ${rows.length}`,
    '',
    'Receipt Index:',
  ];

  for (const tx of rows) {
    const cat = tx.categoryId ? catMap.get(tx.categoryId) : undefined;
    const txReceipts = receiptsByTx.get(tx.id) ?? [];
    txReceipts.forEach((receipt, idx) => {
      const exportName = buildReceiptExportFilename(tx, cat, receipt, idx, txReceipts.length);
      const bytes = dataUrlToUint8Array(receipt.dataUrl);
      receiptFolder?.file(exportName, bytes);
      fileCount += 1;
      manifestLines.push(
        `- ${exportName} | ${tx.merchant || '-'} | ${tx.amount} ${tx.currency} (THB ${tx.thbAmount}) | ${tx.reimbursementStatus}`,
      );
    });
  }

  zip.file('README_SUMMARY.txt', manifestLines.join('\n'));
  const blob = await zip.generateAsync({ type: 'blob' });
  return { blob, fileCount, excelFileName, zipFileName };
}

async function deliverFile(
  fileName: string,
  bytes: Uint8Array,
  mimeType: string,
): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const base64 = uint8ArrayToBase64(bytes);
    const saved = await Filesystem.writeFile({
      path: fileName,
      data: base64,
      directory: Directory.Cache,
    });
    await Share.share({
      title: fileName,
      url: saved.uri,
      dialogTitle: fileName,
    });
    return;
  }

  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function exportExcelFile(params: ExportDatasetParams): Promise<string> {
  const wb = await buildScholarshipWorkbook(params);
  const raw = await wb.xlsx.writeBuffer();
  const bytes = new Uint8Array(raw as ArrayBuffer);
  const prefix = params.trip?.prefixCode || 'TabiLedger';
  const fileName = `${prefix}_Report_${new Date().toISOString().slice(0, 10)}.xlsx`;
  await deliverFile(
    fileName,
    bytes,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
  return fileName;
}

export async function exportScholarshipZipBundle(
  params: ExportDatasetParams,
): Promise<{ fileName: string; fileCount: number }> {
  const { blob, fileCount, zipFileName } = await buildScholarshipZipArchive(params);
  const buffer = await blob.arrayBuffer();
  await deliverFile(zipFileName, new Uint8Array(buffer), 'application/zip');
  return { fileName: zipFileName, fileCount };
}
