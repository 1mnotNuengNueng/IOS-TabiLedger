import React from 'react';
import { useApp } from '../store/AppContext';
import { formatCurrency, formatDualCurrency } from '../services/fxService';

export const ReceiptPrintSheet: React.FC = () => {
  const { t, printPayload, categories, settings } = useApp();

  if (!printPayload) return null;

  const txMap = new Map(printPayload.transactions.map((tx) => [tx.id, tx]));
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const totalThb = printPayload.transactions
    .filter((tx) => tx.type === 'expense')
    .reduce((sum, tx) => sum + tx.thbAmount, 0);

  return (
    <div className="print-only hidden bg-white p-4 text-slate-900">
      <div className="mb-4 flex items-end justify-between border-b-2 border-slate-900 pb-2">
        <div>
          <h1 className="text-lg font-bold">{printPayload.title}</h1>
          <p className="text-xs text-slate-600">
            {t.exportCenter.printSubtitle} • {printPayload.receipts.length}{' '}
            {t.exportCenter.printAttachedCount}
          </p>
        </div>
        <div className="tabular-nums text-xs font-semibold text-slate-600">
          {t.exportCenter.printPrintedDate}: {new Date().toISOString().slice(0, 10)}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        {printPayload.receipts.map((rc) => {
          const tx = txMap.get(rc.transactionId);
          if (!tx) return null;
          const cat = tx.categoryId ? catMap.get(tx.categoryId) : undefined;
          const dual = formatDualCurrency(
            tx.amount,
            tx.currency,
            tx.thbAmount,
            tx.fxRate,
          );
          return (
            <div
              key={rc.id}
              className="print-receipt-card flex flex-col justify-between rounded-xl border border-slate-300 p-3"
            >
              <div className="mb-2 flex items-start justify-between gap-2 text-xs">
                <div>
                  <span className="tabular-nums font-bold text-indigo-700">
                    {tx.voucherCode || tx.id.slice(0, 8)}
                  </span>
                  <div className="font-bold text-slate-900">{tx.merchant}</div>
                  <div className="text-[11px] text-slate-600">
                    {cat ? (settings.language === 'th' ? cat.nameTh : cat.nameEn) : '-'}
                  </div>
                </div>
                <div className="tabular-nums text-right">
                  <div className="font-bold">{dual.primary}</div>
                  <div className="text-[11px] text-slate-600">{dual.secondary}</div>
                  <div className="text-[11px] text-slate-500">{tx.receiptDate}</div>
                </div>
              </div>
              <div className="flex h-64 items-center justify-center overflow-hidden rounded-lg bg-slate-50 p-1">
                <img
                  src={rc.dataUrl}
                  alt={rc.fileName}
                  className="max-h-full max-w-full object-contain"
                />
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-4 flex items-center justify-between border-t-2 border-slate-900 pt-2 text-xs font-bold text-slate-900">
        <span>
          {t.exportCenter.printSummaryTotal} ({printPayload.receipts.length}{' '}
          {t.common.receiptFiles})
        </span>
        <span className="tabular-nums text-sm">{formatCurrency(totalThb, 'THB')}</span>
      </div>
    </div>
  );
};
