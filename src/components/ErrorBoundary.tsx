import React from 'react';
import { AlertTriangle, Download, RotateCw } from 'lucide-react';
import { exportFullBackupJson } from '../services/backupService';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected error',
    };
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50 p-6 text-slate-900 dark:bg-[#0B0F17] dark:text-slate-100">
        <div className="w-full max-w-md space-y-4 rounded-3xl border border-rose-200 bg-white p-6 shadow-xl dark:border-rose-500/30 dark:bg-[#131924]">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-rose-100 text-rose-600 dark:bg-rose-500/20 dark:text-rose-300">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-base font-bold">เกิดข้อผิดพลาดชั่วคราว</h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                ข้อมูลการเงินในเครื่องยังปลอดภัย คุณสามารถสำรองไฟล์ก่อนรีโหลดได้
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-slate-100 p-3 font-mono text-[11px] text-slate-700 dark:bg-slate-900 dark:text-slate-300">
            {this.state.errorMessage}
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => void exportFullBackupJson()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2.5 text-xs font-semibold text-indigo-700 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-200"
            >
              <Download className="h-4 w-4" />
              <span>สำรองข้อมูลฉุกเฉิน (.json)</span>
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <RotateCw className="h-4 w-4" />
              <span>รีโหลดแอป</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
