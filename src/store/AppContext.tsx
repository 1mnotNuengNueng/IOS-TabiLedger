import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { db, updateSettingsPatch } from '../db/database';
import { ensureInitialData } from '../db/seed';
import { getTranslations } from '../i18n/translations';
import { DEFAULT_JPY_TO_THB } from '../services/fxService';
import { requestPersistentStorage } from '../services/securityService';
import type {
  AppLanguage,
  AppSettings,
  AppTheme,
  Category,
  NavTab,
  PlannedExpenseItem,
  QuickAddPrefill,
  ReceiptAttachment,
  Transaction,
  Trip,
  TripBudget,
  Wallet,
} from '../types/models';

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'success' | 'info' | 'warning' | 'error';
}

export interface PrintSheetPayload {
  title: string;
  transactions: Transaction[];
  receipts: ReceiptAttachment[];
}

interface AppContextValue {
  ready: boolean;
  settings: AppSettings;
  t: ReturnType<typeof getTranslations>;
  wallets: Wallet[];
  trips: Trip[];
  tripBudgets: TripBudget[];
  categories: Category[];
  transactions: Transaction[];
  receipts: ReceiptAttachment[];
  plannedItems: PlannedExpenseItem[];
  activeTrip: Trip | null;
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  receiptFilterPreset: string | null;
  setReceiptFilterPreset: (preset: string | null) => void;
  selectedTransactionId: string | null;
  setSelectedTransactionId: (id: string | null) => void;
  quickAddOpen: boolean;
  quickAddPrefill: QuickAddPrefill | null;
  openQuickAdd: (prefill?: QuickAddPrefill) => void;
  closeQuickAdd: () => void;
  exportOpen: boolean;
  openExportModal: () => void;
  closeExportModal: () => void;
  fxConverterOpen: boolean;
  openFxConverter: () => void;
  closeFxConverter: () => void;
  printPayload: PrintSheetPayload | null;
  triggerPrintSheet: (payload: PrintSheetPayload) => void;
  setActiveContext: (contextId: string) => Promise<void>;
  setLanguage: (lang: AppLanguage) => Promise<void>;
  setTheme: (theme: AppTheme) => Promise<void>;
  isLocked: boolean;
  unlockApp: () => void;
  lockNow: () => void;
  toggleHideBalances: () => Promise<void>;
  notify: (text: string, tone?: ToastMessage['tone']) => void;
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

const FALLBACK_SETTINGS: AppSettings = {
  id: 'default',
  language: 'th',
  theme: 'light',
  defaultFxRateJpyToThb: DEFAULT_JPY_TO_THB,
  activeContextId: 'all',
  isDemoMode: true,
};

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [ready, setReady] = useState(false);
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [receiptFilterPreset, setReceiptFilterPreset] = useState<string | null>(null);
  const [selectedTransactionId, setSelectedTransactionId] = useState<string | null>(null);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddPrefill, setQuickAddPrefill] = useState<QuickAddPrefill | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [fxConverterOpen, setFxConverterOpen] = useState(false);
  const [printPayload, setPrintPayload] = useState<PrintSheetPayload | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [isLocked, setIsLocked] = useState(false);
  const initialPinCheckedRef = useRef(false);

  useEffect(() => {
    void ensureInitialData().then(() => {
      void requestPersistentStorage();
      setReady(true);
    });
  }, []);

  const settingsRecord = useLiveQuery(() => db.settings.get('default'), [], undefined);
  const wallets = useLiveQuery(() => db.wallets.toArray(), [], []) ?? [];
  const trips = useLiveQuery(() => db.trips.toArray(), [], []) ?? [];
  const tripBudgets = useLiveQuery(() => db.tripBudgets.toArray(), [], []) ?? [];
  const categories =
    useLiveQuery(() => db.categories.orderBy('sortOrder').toArray(), [], []) ?? [];
  const transactions =
    useLiveQuery(() => db.transactions.toArray(), [], []) ?? [];
  const receipts = useLiveQuery(() => db.receipts.toArray(), [], []) ?? [];
  const plannedItems = useLiveQuery(() => db.plannedItems.toArray(), [], []) ?? [];

  const settings = settingsRecord ?? FALLBACK_SETTINGS;
  const t = getTranslations(settings.language);

  // Lock once on startup if PIN is enabled
  useEffect(() => {
    if (!ready || settingsRecord === undefined || initialPinCheckedRef.current) return;
    initialPinCheckedRef.current = true;
    if (settingsRecord?.pinHash) {
      setIsLocked(true);
    }
  }, [ready, settingsRecord]);

  // Inactivity auto-lock timer when PIN is active
  useEffect(() => {
    const mins = settings.autoLockMinutes ?? 0;
    if (!settings.pinHash || mins <= 0 || isLocked) return;
    let timerId = window.setTimeout(() => setIsLocked(true), mins * 60 * 1000);
    const resetTimer = () => {
      window.clearTimeout(timerId);
      timerId = window.setTimeout(() => setIsLocked(true), mins * 60 * 1000);
    };
    window.addEventListener('pointerdown', resetTimer, { passive: true });
    window.addEventListener('keydown', resetTimer, { passive: true });
    return () => {
      window.clearTimeout(timerId);
      window.removeEventListener('pointerdown', resetTimer);
      window.removeEventListener('keydown', resetTimer);
    };
  }, [settings.pinHash, settings.autoLockMinutes, isLocked]);

  const activeTrip =
    trips.find((tr) => tr.id === settings.activeContextId) ?? null;

  // Apply theme to :root and sync Capacitor StatusBar cleanly
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const isDark =
        settings.theme === 'dark' || (settings.theme === 'system' && mq.matches);
      document.documentElement.classList.toggle('dark', isDark);
      document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
      const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
      if (themeMeta) {
        themeMeta.content = isDark ? '#131924' : '#FFFFFF';
      }
      if (Capacitor.isNativePlatform()) {
        const capPlugins = (Capacitor as unknown as {
          Plugins?: Record<string, { setStyle?: (opts: { style: string }) => Promise<void> }>;
        }).Plugins;
        void capPlugins?.SystemBars?.setStyle?.({
          style: isDark ? 'DARK' : 'LIGHT',
        }).catch(() => {});
        void StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light }).catch(() => {});
        void StatusBar.setBackgroundColor({
          color: isDark ? '#0B0F17' : '#F8FAFC',
        }).catch(() => {});
      }
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings.theme]);

  // Global keyboard shortcut: N opens Quick Add on Desktop (only when unlocked & no modal open)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        !isLocked &&
        e.key.toLowerCase() === 'n' &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !quickAddOpen &&
        !exportOpen &&
        !fxConverterOpen
      ) {
        if (document.querySelector('dialog[open]')) return;
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        e.preventDefault();
        setQuickAddPrefill(null);
        setQuickAddOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isLocked, quickAddOpen, exportOpen, fxConverterOpen]);

  const notify = (text: string, tone: ToastMessage['tone'] = 'success') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, text, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3400);
  };

  const dismissToast = (id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  };

  const openQuickAdd = (prefill?: QuickAddPrefill) => {
    setQuickAddPrefill(prefill ?? null);
    setQuickAddOpen(true);
  };

  const closeQuickAdd = () => {
    setQuickAddOpen(false);
    setQuickAddPrefill(null);
  };

  const triggerPrintSheet = (payload: PrintSheetPayload) => {
    setPrintPayload(payload);
    setTimeout(() => {
      window.print();
    }, 180);
  };

  const value: AppContextValue = {
    ready,
    settings,
    t: t as ReturnType<typeof getTranslations>,
    wallets,
    trips,
    tripBudgets,
    categories,
    transactions,
    receipts,
    plannedItems,
    activeTrip,
    activeTab,
    setActiveTab,
    receiptFilterPreset,
    setReceiptFilterPreset,
    selectedTransactionId,
    setSelectedTransactionId,
    quickAddOpen,
    quickAddPrefill,
    openQuickAdd,
    closeQuickAdd,
    exportOpen,
    openExportModal: () => setExportOpen(true),
    closeExportModal: () => setExportOpen(false),
    fxConverterOpen,
    openFxConverter: () => setFxConverterOpen(true),
    closeFxConverter: () => setFxConverterOpen(false),
    printPayload,
    triggerPrintSheet,
    setActiveContext: async (contextId) => {
      await updateSettingsPatch({ activeContextId: contextId });
    },
    setLanguage: async (language) => {
      await updateSettingsPatch({ language });
    },
    setTheme: async (theme) => {
      await updateSettingsPatch({ theme });
    },
    isLocked,
    unlockApp: () => setIsLocked(false),
    lockNow: () => {
      if (settings.pinHash) setIsLocked(true);
    },
    toggleHideBalances: async () => {
      await updateSettingsPatch({ hideBalances: !settings.hideBalances });
    },
    notify,
    toasts,
    dismissToast,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
