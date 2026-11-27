import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

interface AppDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  variant?: 'modal' | 'sheet';
  dismissOnBackdrop?: boolean;
  maxWidthClass?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Accessible native <dialog> using showModal(), closedby="any" or "closerequest"
 * with pointer-outside fallback for browsers without HTMLDialogElement.closedBy.
 */
export const AppDialog: React.FC<AppDialogProps> = ({
  open,
  onClose,
  title,
  subtitle,
  variant = 'modal',
  dismissOnBackdrop,
  maxWidthClass = 'max-w-xl',
  footer,
  children,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const titleId = useId();
  const allowLightDismiss = dismissOnBackdrop ?? variant !== 'sheet';

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;

    if (open && !dlg.open) {
      dlg.showModal();
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg || !open) return;

    const handleClose = () => {
      dlg.returnValue = '';
      onCloseRef.current();
    };

    dlg.addEventListener('close', handleClose);

    // Fallback light-dismiss only when requested and closedBy is not natively supported
    let cleanupFallback: (() => void) | undefined;
    if (allowLightDismiss && !('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e: PointerEvent) => {
        const r = dlg.getBoundingClientRect();
        return (
          e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom
        );
      };
      const onDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e)) {
          dlg.close();
        }
        pressedOutside = false;
      };
      dlg.addEventListener('pointerdown', onDown);
      dlg.addEventListener('pointerup', onUp);
      cleanupFallback = () => {
        dlg.removeEventListener('pointerdown', onDown);
        dlg.removeEventListener('pointerup', onUp);
      };
    }

    return () => {
      dlg.removeEventListener('close', handleClose);
      cleanupFallback?.();
    };
  }, [open, allowLightDismiss]);

  if (!open) return null;

  const isSheet = variant === 'sheet';
  const modalMaxPx =
    maxWidthClass === 'max-w-md'
      ? '28rem'
      : maxWidthClass === 'max-w-lg'
        ? '32rem'
        : maxWidthClass === 'max-w-2xl'
          ? '42rem'
          : maxWidthClass === 'max-w-3xl'
            ? '48rem'
            : maxWidthClass === 'max-w-4xl'
              ? '56rem'
              : '36rem';

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: allowLightDismiss ? 'any' : 'closerequest' } as Record<
        string,
        string
      >)}
      aria-labelledby={titleId}
      style={
        isSheet
          ? undefined
          : { width: `min(calc(100vw - 1.5rem), ${modalMaxPx})` }
      }
      className={isSheet ? 'tl-sheet' : 'tl-dialog'}
    >
      <div
        className={
          isSheet
            ? 'flex max-h-[calc(100dvh-1rem-var(--tl-safe-top))] flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-2xl md:max-h-[90dvh] md:rounded-2xl dark:border-slate-800 dark:bg-[#131924]'
            : 'flex max-h-[calc(100dvh-1.5rem-var(--tl-safe-top)-var(--tl-safe-bottom))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#131924]'
        }
      >
        <header className="flex shrink-0 items-start justify-between gap-2 border-b border-slate-200/80 px-5 py-3.5 dark:border-slate-800">
          <div className="min-w-0">
            <h1
              id={titleId}
              className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100"
            >
              {title}
            </h1>
            {subtitle && (
              <p className="mt-0.5 text-xs leading-snug text-slate-500 dark:text-slate-400">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              dialogRef.current?.close();
              onCloseRef.current();
            }}
            aria-label="Close"
            className="ml-3 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </header>
        <div
          className={
            footer
              ? 'tl-dialog-body-with-footer min-h-0 flex-1 overflow-y-auto'
              : 'tl-dialog-body min-h-0 flex-1 overflow-y-auto'
          }
        >
          {children}
        </div>
        {footer && (
          <footer
            className="tl-dialog-footer shrink-0 border-t border-slate-200/80 bg-white px-4 pt-3 sm:px-5 dark:border-slate-800 dark:bg-[#131924]"
            style={{ paddingBottom: 'calc(0.875rem + var(--tl-safe-bottom))' }}
          >
            {footer}
          </footer>
        )}
      </div>
    </dialog>
  );
};
