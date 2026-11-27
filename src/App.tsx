import React from 'react';
import { DesktopSidebar } from './components/DesktopSidebar';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ExportModal } from './components/ExportModal';
import { FxQuickConverter } from './components/FxQuickConverter';
import { MobileBottomNav } from './components/MobileBottomNav';
import { PinLockOverlay } from './components/PinLockOverlay';
import { QuickAddSheet } from './components/QuickAddSheet';
import { ReceiptPrintSheet } from './components/ReceiptPrintSheet';
import { ToastContainer } from './components/ToastContainer';
import { TopHeader } from './components/TopHeader';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { HomePage } from './pages/HomePage';
import { ReceiptsPage } from './pages/ReceiptsPage';
import { SettingsPage } from './pages/SettingsPage';
import { TripsPage } from './pages/TripsPage';
import { AppProvider, useApp } from './store/AppContext';

const AppShell: React.FC = () => {
  const { ready, activeTab } = useApp();

  if (!ready) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50 dark:bg-[#0B0F17]">
        <div className="flex flex-col items-center gap-3">
          <div className="flex h-12 w-12 animate-pulse items-center justify-center rounded-2xl bg-indigo-600 text-xl font-bold text-white">
            ¥
          </div>
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            TabiLedger...
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="no-print flex min-h-dvh bg-slate-50 text-slate-900 dark:bg-[#0B0F17] dark:text-slate-100">
        <DesktopSidebar />

        <div className="flex min-w-0 flex-1 flex-col">
          <TopHeader />

          <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-[calc(6.75rem+var(--tl-safe-bottom))] pt-5 lg:px-6 lg:pb-10">
            {activeTab === 'home' && <HomePage />}
            {activeTab === 'trips' && <TripsPage />}
            {activeTab === 'receipts' && <ReceiptsPage />}
            {activeTab === 'analytics' && <AnalyticsPage />}
            {activeTab === 'settings' && <SettingsPage />}
          </main>
        </div>
      </div>

      <MobileBottomNav />
      <QuickAddSheet />
      <FxQuickConverter />
      <ExportModal />
      <ReceiptPrintSheet />
      <ToastContainer />
      <PinLockOverlay />
    </>
  );
};

export function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <AppShell />
      </AppProvider>
    </ErrorBoundary>
  );
}

export default App;
