import React, { useEffect, useRef } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { useApp } from '../store/AppContext';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useApp();
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !('showPopover' in el)) return;

    if (toasts.length > 0) {
      try {
        if (el.matches(':popover-open')) {
          el.hidePopover();
        }
        el.showPopover();
      } catch {
        // Fallback to standard fixed positioning if popover promotion is rejected
      }
    } else {
      try {
        if (el.matches(':popover-open')) {
          el.hidePopover();
        }
      } catch {
        // Ignore
      }
    }
  }, [toasts]);

  if (toasts.length === 0) return null;

  return (
    <div
      ref={containerRef}
      {...({ popover: 'manual' } as Record<string, string>)}
      className="tl-toast-popover no-print fixed left-4 right-4 z-[9999] flex max-w-sm flex-col gap-2 sm:left-auto"
      style={{ top: 'calc(4rem + var(--tl-safe-top))' }}
    >
      {toasts.map((toast) => {
        const colors =
          toast.tone === 'success'
            ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-950/90 dark:text-emerald-100'
            : toast.tone === 'warning'
              ? 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/90 dark:text-amber-100'
              : toast.tone === 'error'
                ? 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-500/40 dark:bg-rose-950/90 dark:text-rose-100'
                : 'border-slate-200 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100';

        return (
          <div
            key={toast.id}
            className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-semibold shadow-lg backdrop-blur-md ${colors}`}
          >
            {toast.tone === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            ) : toast.tone === 'warning' || toast.tone === 'error' ? (
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            ) : (
              <Info className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
            )}
            <span className="flex-1">{toast.text}</span>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="rounded p-0.5 opacity-60 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
