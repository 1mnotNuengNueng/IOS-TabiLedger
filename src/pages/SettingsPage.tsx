import React, { useEffect, useState } from 'react';
import {
  Archive,
  Cloud,
  Download,
  FileSpreadsheet,
  HardDrive,
  KeyRound,
  Lock,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  Wallet as WalletIcon,
} from 'lucide-react';
import { AppDialog } from '../components/AppDialog';
import { CategoryIcon } from '../components/CategoryIcon';
import { CsvImportModal } from '../components/CsvImportModal';
import { createId, db, updateSettingsPatch } from '../db/database';
import { loadDemoDataset, resetToCleanSlate } from '../db/seed';
import { useApp } from '../store/AppContext';
import {
  exportEncryptedBackupFile,
  exportFullBackupJson,
  importBackupFileText,
} from '../services/backupService';
import {
  getStorageHealthInfo,
  hashPin,
  isValidPin,
  verifyPin,
  type StorageHealthInfo,
} from '../services/securityService';
import { fetchLiveJpyThbRate, formatCurrency } from '../services/fxService';
import {
  getCurrentSupabaseUser,
  signInSupabase,
  signOutSupabase,
  signUpSupabase,
  syncWithSupabase,
} from '../services/supabaseSync';
import type {
  AppTheme,
  Category,
  CostGroup,
  CurrencyCode,
  WalletType,
} from '../types/models';

export const SettingsPage: React.FC = () => {
  const { t, settings, wallets, categories, setLanguage, setTheme, notify } = useApp();

  const [fxInput, setFxInput] = useState(String(settings.defaultFxRateJpyToThb));
  const [fetchingFx, setFetchingFx] = useState(false);

  // Wallet creation
  const [newWalletName, setNewWalletName] = useState('');
  const [newWalletCur, setNewWalletCur] = useState<CurrencyCode>('JPY');
  const [newWalletType, setNewWalletType] = useState<WalletType>('cash');
  const [newWalletBal, setNewWalletBal] = useState('0');

  // Category creation
  const [newCatTh, setNewCatTh] = useState('');
  const [newCatEn, setNewCatEn] = useState('');
  const [newCatGroup, setNewCatGroup] = useState<CostGroup>('living');
  const [newCatColor, setNewCatColor] = useState('#6366F1');
  const [newCatClaim, setNewCatClaim] = useState(false);

  // Gemini AI OCR Key
  const [geminiKey, setGeminiKey] = useState(settings.geminiApiKey ?? '');

  // Supabase config
  const [sbUrl, setSbUrl] = useState(settings.supabaseUrl ?? '');
  const [sbKey, setSbKey] = useState(settings.supabaseAnonKey ?? '');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { lockNow: triggerAppLock, transactions: secTxList, receipts: secReceiptList } = useApp();
  const [sbUserEmail, setSbUserEmail] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [csvImportOpen, setCsvImportOpen] = useState(false);
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [currentPinInput, setCurrentPinInput] = useState('');
  const [pinErr, setPinErr] = useState<string | null>(null);
  const [storageHealth, setStorageHealth] = useState<StorageHealthInfo>({
    persisted: false,
    usageBytes: 0,
    quotaBytes: 0,
  });
  const [encPassword, setEncPassword] = useState('');
  const [pendingDecryptText, setPendingDecryptText] = useState<string | null>(null);
  const [decryptPass, setDecryptPass] = useState('');
  const [decryptErr, setDecryptErr] = useState<string | null>(null);
  const [confirmReloadDemo, setConfirmReloadDemo] = useState(false);
  const [confirmResetDemo, setConfirmResetDemo] = useState(false);

  useEffect(() => {
    let active = true;
    void getStorageHealthInfo().then((info) => {
      if (active) setStorageHealth(info);
    });
    return () => {
      active = false;
    };
  }, [secTxList.length, secReceiptList.length, settings.lastBackupAt]);

  useEffect(() => {
    setFxInput(String(settings.defaultFxRateJpyToThb));
    setGeminiKey(settings.geminiApiKey ?? '');
    setSbUrl(settings.supabaseUrl ?? '');
    setSbKey(settings.supabaseAnonKey ?? '');
    if (settings.supabaseUrl && settings.supabaseAnonKey) {
      void getCurrentSupabaseUser(settings.supabaseUrl, settings.supabaseAnonKey)
        .then((u) => setSbUserEmail(u?.email ?? null))
        .catch(() => setSbUserEmail(null));
    }
  }, [settings]);

  const handleSaveFx = async () => {
    const val = Number.parseFloat(fxInput);
    if (!Number.isFinite(val) || val <= 0) return;
    await updateSettingsPatch({
      defaultFxRateJpyToThb: val,
      lastFxUpdatedAt: new Date().toISOString(),
    });
    notify(t.settings.fxSavedToast, 'success');
  };

  const handleRefreshLiveFx = async () => {
    setFetchingFx(true);
    try {
      const res = await fetchLiveJpyThbRate();
      setFxInput(String(res.rate));
      await updateSettingsPatch({
        defaultFxRateJpyToThb: res.rate,
        lastFxUpdatedAt: res.updatedAt,
      });
      notify(`1 ¥ = ฿${res.rate} (${res.source})`, 'success');
    } catch {
      notify(t.settings.fxOfflineToast, 'warning');
    } finally {
      setFetchingFx(false);
    }
  };

  const handleAddWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWalletName.trim()) return;
    await db.wallets.put({
      id: createId('w'),
      name: newWalletName.trim(),
      type: newWalletType,
      currency: newWalletCur,
      initialBalance: Number(newWalletBal) || 0,
      color: newWalletCur === 'JPY' ? '#4F46E5' : '#10B981',
      icon: newWalletCur === 'JPY' ? 'CreditCard' : 'Landmark',
      archived: false,
      updatedAt: new Date().toISOString(),
    });
    setNewWalletName('');
    setNewWalletBal('0');
    notify(t.settings.walletAddedToast, 'success');
  };

  const handleToggleWalletArchived = async (walletId: string, currentArchived: boolean) => {
    const target = await db.wallets.get(walletId);
    if (!target) return;
    await db.wallets.put({
      ...target,
      archived: !currentArchived,
      updatedAt: new Date().toISOString(),
    });
    notify(t.settings.walletArchivedToast, 'info');
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatTh.trim() && !newCatEn.trim()) return;
    const isIncome = newCatGroup === 'income';
    const nextCat: Category = {
      id: createId('cat'),
      nameTh: newCatTh.trim() || newCatEn.trim(),
      nameEn: newCatEn.trim() || newCatTh.trim(),
      type: isIncome ? 'income' : 'expense',
      icon: isIncome ? 'Wallet' : 'Tag',
      color: newCatColor,
      scope: 'both',
      costGroup: newCatGroup,
      defaultReimbursable: isIncome ? false : newCatClaim,
      isFixedCost: newCatGroup === 'fixed' || newCatGroup === 'pre_trip',
      sortOrder: categories.length + 1,
      updatedAt: new Date().toISOString(),
    };
    await db.categories.put(nextCat);
    setNewCatTh('');
    setNewCatEn('');
    notify(settings.language === 'th' ? 'เพิ่มหมวดหมู่แล้ว' : 'Category added', 'success');
  };

  const handleToggleCatClaimable = async (cat: Category) => {
    await db.categories.put({
      ...cat,
      defaultReimbursable: !cat.defaultReimbursable,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleSaveGeminiKey = async () => {
    await updateSettingsPatch({ geminiApiKey: geminiKey.trim() || undefined });
    notify(
      geminiKey.trim()
        ? settings.language === 'th'
          ? 'บันทึก Gemini API Key แล้ว'
          : 'Gemini API Key saved locally'
        : settings.language === 'th'
          ? 'ลบ Gemini API Key แล้ว'
          : 'Gemini API Key cleared',
      'success',
    );
  };

  const handleSaveSupabaseConfig = async () => {
    await updateSettingsPatch({
      supabaseUrl: sbUrl.trim(),
      supabaseAnonKey: sbKey.trim(),
    });
    notify(t.settings.keysSavedToast, 'success');
  };

  const handleSupabaseAuth = async (mode: 'signin' | 'signup') => {
    try {
      await updateSettingsPatch({
        supabaseUrl: sbUrl.trim(),
        supabaseAnonKey: sbKey.trim(),
      });
      if (mode === 'signin') {
        const u = await signInSupabase(sbUrl, sbKey, email, password);
        setSbUserEmail(u.email ?? email);
        notify(t.settings.signedInToast, 'success');
      } else {
        const u = await signUpSupabase(sbUrl, sbKey, email, password);
        setSbUserEmail(u?.email ?? email);
        notify(t.settings.signedUpToast, 'info');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Auth error', 'error');
    }
  };

  const handleSyncNow = async () => {
    if (!sbUrl || !sbKey) {
      notify(t.settings.keysSavedToast, 'warning');
      return;
    }
    setSyncing(true);
    try {
      const res = await syncWithSupabase(sbUrl, sbKey);
      await updateSettingsPatch({ lastSyncedAt: res.syncedAt });
      notify(`Synced: pushed ${res.pushed}, pulled ${res.pulled}`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Sync failed', 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinErr(null);
    if (settings.pinHash && settings.pinSalt) {
      const ok = await verifyPin(currentPinInput, settings.pinHash, settings.pinSalt);
      if (!ok) {
        setPinErr(t.security.pinWrong);
        return;
      }
    }
    if (!isValidPin(newPin)) {
      setPinErr(t.security.pinInvalid);
      return;
    }
    if (newPin !== confirmPin) {
      setPinErr(t.security.pinMismatch);
      return;
    }
    const { hash, salt } = await hashPin(newPin);
    await updateSettingsPatch({
      pinHash: hash,
      pinSalt: salt,
      autoLockMinutes: settings.autoLockMinutes ?? 5,
    });
    setNewPin('');
    setConfirmPin('');
    setCurrentPinInput('');
    notify(t.security.pinSavedToast, 'success');
  };

  const handleRemovePin = async () => {
    setPinErr(null);
    if (!settings.pinHash || !settings.pinSalt) return;
    const ok = await verifyPin(currentPinInput, settings.pinHash, settings.pinSalt);
    if (!ok) {
      setPinErr(t.security.pinWrong);
      return;
    }
    await updateSettingsPatch({
      pinHash: undefined,
      pinSalt: undefined,
    });
    setCurrentPinInput('');
    setNewPin('');
    setConfirmPin('');
    notify(t.security.pinRemovedToast, 'info');
  };

  const handleEncryptedBackup = async () => {
    if (encPassword.trim().length < 6) {
      notify(t.security.backupPasswordHint, 'warning');
      return;
    }
    try {
      const fileName = await exportEncryptedBackupFile(encPassword.trim());
      setEncPassword('');
      notify(`Exported ${fileName}`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Encrypted export failed', 'error');
    }
  };

  const handleJsonImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    let text = '';
    try {
      text = await file.text();
      const res = await importBackupFileText(text);
      notify(
        `Restored ${res.transactionsCount} transactions & ${res.receiptsCount} receipts`,
        'success',
      );
    } catch (err) {
      if (err instanceof Error && err.message === 'PASSWORD_REQUIRED' && text) {
        setPendingDecryptText(text);
        setDecryptPass('');
        setDecryptErr(null);
      } else {
        notify(err instanceof Error ? err.message : 'Invalid backup file', 'error');
      }
    } finally {
      e.target.value = '';
    }
  };

  const handleDecryptImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingDecryptText) return;
    setDecryptErr(null);
    try {
      const res = await importBackupFileText(pendingDecryptText, decryptPass);
      setPendingDecryptText(null);
      setDecryptPass('');
      notify(
        `Restored ${res.transactionsCount} transactions & ${res.receiptsCount} receipts`,
        'success',
      );
    } catch (err) {
      setDecryptErr(err instanceof Error ? err.message : t.security.pinWrong);
    }
  };

  return (
    <div className="space-y-5">
      <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
        {t.settings.title}
      </h2>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Appearance & Language */}
        <section className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-[#131924]">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {t.settings.appearance}
          </h3>
          <div className="grid grid-cols-3 gap-2">
            {(['light', 'dark', 'system'] as AppTheme[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => void setTheme(mode)}
                className={`rounded-xl border py-2 text-xs font-semibold transition ${
                  settings.theme === mode
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200'
                    : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                }`}
              >
                {t.settings[mode]}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={() => void setLanguage('th')}
              className={`rounded-xl border py-2 text-xs font-semibold ${
                settings.language === 'th'
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200'
                  : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
              }`}
            >
              🇹🇭 ภาษาไทย (Default)
            </button>
            <button
              type="button"
              onClick={() => void setLanguage('en')}
              className={`rounded-xl border py-2 text-xs font-semibold ${
                settings.language === 'en'
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200'
                  : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
              }`}
            >
              🌐 English
            </button>
          </div>
        </section>

        {/* Exchange Rate */}
        <section className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-[#131924]">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {t.settings.fxTitle}
          </h3>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-500">1 JPY = ฿</span>
            <input
              type="number"
              step="0.0001"
              value={fxInput}
              onChange={(e) => setFxInput(e.target.value)}
              className="tabular-nums flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold dark:border-slate-700 dark:bg-slate-900"
            />
            <button
              type="button"
              onClick={() => void handleSaveFx()}
              className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white dark:bg-indigo-600"
            >
              {t.actions.save}
            </button>
          </div>
          <button
            type="button"
            disabled={fetchingFx}
            onClick={() => void handleRefreshLiveFx()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${fetchingFx ? 'animate-spin' : ''}`} />
            <span>{t.actions.refreshRate}</span>
          </button>
        </section>

        {/* Phase 2: AI Receipt & Slip Scanner (Gemini Vision) */}
        <section className="space-y-3 rounded-2xl border border-indigo-200/80 bg-white p-5 dark:border-indigo-500/30 dark:bg-[#131924]">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Sparkles className="h-4 w-4 text-indigo-500" />
            <span>{t.settings.aiTitle}</span>
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {t.settings.aiSubtitle}
          </p>
          <div className="flex gap-2 text-xs">
            <input
              type="password"
              value={geminiKey}
              onChange={(e) => setGeminiKey(e.target.value)}
              placeholder="AIzaSy..."
              className="flex-1 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
            />
            <button
              type="button"
              onClick={() => void handleSaveGeminiKey()}
              className="rounded-xl bg-indigo-600 px-3.5 py-2 font-semibold text-white hover:bg-indigo-700"
            >
              {t.settings.aiSaveKey}
            </button>
          </div>
        </section>

        {/* Wallets Manager */}
        <section className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-[#131924]">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <WalletIcon className="h-4 w-4 text-indigo-500" />
            <span>{t.settings.walletsTitle}</span>
          </h3>
          <div className="space-y-2">
            {wallets.map((w) => (
              <div
                key={w.id}
                className={`flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900/60 ${
                  w.archived ? 'opacity-50' : ''
                }`}
              >
                <span className="truncate font-semibold text-slate-800 dark:text-slate-100">
                  {w.name}
                </span>
                <div className="flex items-center gap-2">
                  <span className="tabular-nums font-bold text-slate-600 dark:text-slate-300">
                    {t.settings.initBalance}: {formatCurrency(w.initialBalance, w.currency)}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleToggleWalletArchived(w.id, w.archived)}
                    className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-800"
                    title={
                      settings.language === 'th'
                        ? w.archived
                          ? 'นำกระเป๋ากลับมาใช้'
                          : 'ซ่อนกระเป๋าเงิน'
                        : w.archived
                          ? 'Restore wallet'
                          : 'Archive wallet'
                    }
                    aria-label={
                      settings.language === 'th'
                        ? w.archived
                          ? 'นำกระเป๋ากลับมาใช้'
                          : 'ซ่อนกระเป๋าเงิน'
                        : w.archived
                          ? 'Restore wallet'
                          : 'Archive wallet'
                    }
                  >
                    <Archive className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <form
            onSubmit={(e) => void handleAddWallet(e)}
            className="grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 dark:border-slate-800"
          >
            <input
              type="text"
              value={newWalletName}
              onChange={(e) => setNewWalletName(e.target.value)}
              placeholder={t.settings.addWallet}
              className="col-span-3 rounded-xl border border-slate-200 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
            <select
              value={newWalletType}
              onChange={(e) => setNewWalletType(e.target.value as WalletType)}
              className="rounded-xl border border-slate-200 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
            >
              <option value="cash">{t.settings.walletTypes.cash}</option>
              <option value="bank">{t.settings.walletTypes.bank}</option>
              <option value="travel_card">{t.settings.walletTypes.travel_card}</option>
              <option value="ic_card">{t.settings.walletTypes.ic_card}</option>
            </select>
            <select
              value={newWalletCur}
              onChange={(e) => setNewWalletCur(e.target.value as CurrencyCode)}
              className="rounded-xl border border-slate-200 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
            >
              <option value="JPY">JPY ¥</option>
              <option value="THB">THB ฿</option>
            </select>
            <input
              type="number"
              value={newWalletBal}
              onChange={(e) => setNewWalletBal(e.target.value)}
              placeholder={t.settings.initBalance}
              className="tabular-nums rounded-xl border border-slate-200 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
            <button
              type="submit"
              className="col-span-3 rounded-xl bg-indigo-600 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              + {t.settings.addWallet}
            </button>
          </form>
        </section>

        {/* Categories Manager */}
        <section className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-[#131924]">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Tag className="h-4 w-4 text-pink-500" />
            <span>{t.settings.categoriesTitle}</span>
          </h3>

          <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
            {categories
              .filter((c) => c.type === 'expense')
              .map((cat) => (
                <div
                  key={cat.id}
                  className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-900/50"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-white"
                      style={{ backgroundColor: cat.color }}
                    >
                      <CategoryIcon name={cat.icon} className="h-3 w-3" />
                    </span>
                    <span className="truncate font-semibold text-slate-800 dark:text-slate-100">
                      {settings.language === 'th' ? cat.nameTh : cat.nameEn}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleToggleCatClaimable(cat)}
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      cat.defaultReimbursable
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                        : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                    }`}
                  >
                    {cat.defaultReimbursable ? t.statuses.claimable : t.statuses.personal}
                  </button>
                </div>
              ))}
          </div>

          <form
            onSubmit={(e) => void handleAddCategory(e)}
            className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800"
          >
            <input
              type="text"
              value={newCatTh}
              onChange={(e) => setNewCatTh(e.target.value)}
              placeholder={t.settings.catNameTh}
              className="rounded-xl border border-slate-200 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-900"
            />
            <input
              type="text"
              value={newCatEn}
              onChange={(e) => setNewCatEn(e.target.value)}
              placeholder={t.settings.catNameEn}
              className="rounded-xl border border-slate-200 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-900"
            />
            <select
              value={newCatGroup}
              onChange={(e) => setNewCatGroup(e.target.value as CostGroup)}
              className="rounded-xl border border-slate-200 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-900"
            >
              <option value="living">{t.home.livingBucket}</option>
              <option value="fixed">{t.home.fixedBucket}</option>
              <option value="pre_trip">{t.home.preTripBucket}</option>
              <option value="leisure">{t.home.leisureBucket}</option>
              <option value="income">{t.quickAdd.income}</option>
            </select>
            <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-2.5 py-1 dark:border-slate-700">
              <label className="flex items-center gap-1.5 text-[11px] font-semibold">
                <input
                  type="checkbox"
                  checked={newCatClaim}
                  onChange={(e) => setNewCatClaim(e.target.checked)}
                />
                <span>{t.statuses.claimable}</span>
              </label>
              <input
                type="color"
                value={newCatColor}
                onChange={(e) => setNewCatColor(e.target.value)}
                className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
              />
            </div>
            <button
              type="submit"
              className="col-span-2 rounded-xl bg-slate-900 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-indigo-600"
            >
              + {t.settings.addCategory}
            </button>
          </form>
        </section>

        {/* Supabase Cloud Sync */}
        <section className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-[#131924]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <Cloud className="h-4 w-4 text-emerald-500" />
                <span>{t.settings.syncTitle}</span>
              </h3>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {t.settings.syncSubtitle}
              </p>
            </div>
          </div>

          <div className="space-y-2 text-xs">
            <input
              type="url"
              value={sbUrl}
              onChange={(e) => setSbUrl(e.target.value)}
              placeholder="https://YOUR_PROJECT.supabase.co"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
            />
            <input
              type="password"
              value={sbKey}
              onChange={(e) => setSbKey(e.target.value)}
              placeholder="Supabase Anon Public Key"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
            />
            <button
              type="button"
              onClick={() => void handleSaveSupabaseConfig()}
              className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {t.settings.saveKeys}
            </button>

            {sbUserEmail ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-50 p-3 dark:bg-emerald-500/15">
                <span className="font-semibold text-emerald-800 dark:text-emerald-200">
                  {sbUserEmail}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={() => void handleSyncNow()}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white"
                  >
                    {syncing ? t.settings.syncingLabel : t.actions.syncNow}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void signOutSupabase(sbUrl, sbKey).then(() => setSbUserEmail(null))
                    }
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-semibold"
                  >
                    {t.settings.signOutBtn}
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t.settings.emailPlaceholder}
                  className="rounded-xl border border-slate-200 px-3 py-1.5 dark:border-slate-700 dark:bg-slate-900"
                />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t.settings.passwordPlaceholder}
                  className="rounded-xl border border-slate-200 px-3 py-1.5 dark:border-slate-700 dark:bg-slate-900"
                />
                <button
                  type="button"
                  onClick={() => void handleSupabaseAuth('signin')}
                  className="rounded-xl bg-indigo-600 py-2 font-semibold text-white"
                >
                  {t.settings.signInBtn}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSupabaseAuth('signup')}
                  className="rounded-xl border border-slate-200 py-2 font-semibold dark:border-slate-700"
                >
                  {t.settings.signUpBtn}
                </button>
              </div>
            )}
            <p className="text-[11px] text-slate-400">
              {t.settings.setupHint}
              {settings.lastSyncedAt
                ? ` • ${t.settings.lastSyncedLabel}: ${settings.lastSyncedAt.slice(0, 16)}`
                : ''}
            </p>
          </div>
        </section>

        {/* Security, PIN Lock & Storage Health */}
        <section className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 lg:col-span-2 dark:border-slate-800 dark:bg-[#131924]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300">
                {settings.pinHash ? (
                  <ShieldCheck className="h-5 w-5" />
                ) : (
                  <Shield className="h-5 w-5" />
                )}
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {t.security.cardTitle}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {t.security.cardSubtitle}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                  settings.pinHash
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                <Lock className="h-3 w-3" />
                {settings.pinHash ? t.security.pinEnabledBadge : t.security.pinDisabledBadge}
              </span>

              {settings.pinHash && (
                <button
                  type="button"
                  onClick={triggerAppLock}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-700 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>{t.security.lockNowBtn}</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {/* PIN Configuration Form */}
            <form
              onSubmit={(e) => void handleSavePin(e)}
              className="space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/50"
            >
              {settings.pinHash && (
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={currentPinInput}
                  onChange={(e) => setCurrentPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder={t.security.currentPinPlaceholder}
                  aria-label={t.security.currentPinPlaceholder}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              )}

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder={t.security.newPinPlaceholder}
                  aria-label={t.security.newPinPlaceholder}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder={t.security.confirmPinPlaceholder}
                  aria-label={t.security.confirmPinPlaceholder}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                  <span>{t.security.autoLockLabel}</span>
                  <select
                    value={String(settings.autoLockMinutes ?? 5)}
                    onChange={(e) =>
                      void updateSettingsPatch({ autoLockMinutes: Number(e.target.value) })
                    }
                    aria-label={t.security.autoLockLabel}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="0">{t.security.autoLockOff}</option>
                    <option value="5">{t.security.autoLock5m}</option>
                    <option value="15">{t.security.autoLock15m}</option>
                  </select>
                </label>

                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    <span>{t.security.setPinBtn}</span>
                  </button>

                  {settings.pinHash && (
                    <button
                      type="button"
                      onClick={() => void handleRemovePin()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-200"
                    >
                      <span>{t.security.removePinBtn}</span>
                    </button>
                  )}
                </div>
              </div>

              {pinErr && (
                <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{pinErr}</p>
              )}
            </form>

            {/* Storage Health Panel */}
            <div className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/50">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
                    <HardDrive className="h-4 w-4 text-indigo-500" />
                    {t.security.storageHealthTitle}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      storageHealth.persisted
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                        : 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
                    }`}
                  >
                    {storageHealth.persisted
                      ? t.security.storageProtected
                      : t.security.storageStandard}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                  <div className="rounded-lg bg-white p-2 dark:bg-slate-900">
                    <p className="text-[10px] text-slate-400">
                      {settings.language === 'th' ? 'รายการ' : 'Entries'}
                    </p>
                    <p className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                      {secTxList.length}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white p-2 dark:bg-slate-900">
                    <p className="text-[10px] text-slate-400">
                      {settings.language === 'th' ? 'สลิป/ใบเสร็จ' : 'Receipts'}
                    </p>
                    <p className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                      {secReceiptList.length}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white p-2 dark:bg-slate-900">
                    <p className="text-[10px] text-slate-400">
                      {settings.language === 'th' ? 'พื้นที่ใช้งาน' : 'Used'}
                    </p>
                    <p className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                      {(storageHealth.usageBytes / (1024 * 1024)).toFixed(2)} MB
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between border-t border-slate-200/70 pt-2.5 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <span>{t.security.lastBackupLabel}</span>
                <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                  {settings.lastBackupAt
                    ? new Date(settings.lastBackupAt).toLocaleString()
                    : t.security.neverBackedUp}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Backup + Demo Controls */}
        <section className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 lg:col-span-2 dark:border-slate-800 dark:bg-[#131924]">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {t.settings.backupTitle} &amp; {t.settings.demoTitle}
          </h3>

          {/* Encrypted Backup Sub-row */}
          <div className="rounded-xl border border-indigo-200/70 bg-indigo-50/50 p-3.5 dark:border-indigo-500/20 dark:bg-indigo-500/10">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-bold text-indigo-950 dark:text-indigo-200">
                  {t.security.encryptedBackupTitle}
                </p>
                <p className="text-[11px] text-indigo-700/80 dark:text-indigo-300/80">
                  {t.security.backupPasswordHint}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="password"
                  value={encPassword}
                  onChange={(e) => setEncPassword(e.target.value)}
                  placeholder={t.security.backupPasswordPlaceholder}
                  aria-label={t.security.backupPasswordPlaceholder}
                  className="rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-indigo-500/30 dark:bg-slate-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => void handleEncryptedBackup()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>{t.security.encryptedBackupBtn}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() =>
                void exportFullBackupJson().then((f) => notify(`Exported ${f}`, 'success'))
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{t.settings.exportJson}</span>
            </button>

            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <Upload className="h-3.5 w-3.5" />
              <span>{t.settings.importJson}</span>
              <input
                type="file"
                accept=".json,.tlbackup,application/json"
                onChange={(e) => void handleJsonImport(e)}
                className="hidden"
              />
            </label>

            <button
              type="button"
              onClick={() => setCsvImportOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-200"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>{t.settings.importCsvShortcut}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (!confirmReloadDemo) {
                  setConfirmReloadDemo(true);
                  return;
                }
                setConfirmReloadDemo(false);
                void loadDemoDataset().then(() =>
                  notify(
                    settings.language === 'th'
                      ? 'โหลดข้อมูลตัวอย่างอีกครั้งแล้ว'
                      : 'Demo dataset reloaded',
                    'info',
                  ),
                );
              }}
              onBlur={() => setConfirmReloadDemo(false)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                confirmReloadDemo
                  ? 'border-indigo-600 bg-indigo-600 text-white'
                  : 'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-200'
              }`}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>
                {confirmReloadDemo ? t.security.confirmReloadDemo : t.actions.reloadDemo}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (!confirmResetDemo) {
                  setConfirmResetDemo(true);
                  return;
                }
                setConfirmResetDemo(false);
                void resetToCleanSlate().then(() =>
                  notify(
                    settings.language === 'th'
                      ? 'ล้างข้อมูลตัวอย่างเรียบร้อย'
                      : 'Cleared to clean workspace',
                    'success',
                  ),
                );
              }}
              onBlur={() => setConfirmResetDemo(false)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                confirmResetDemo
                  ? 'border-rose-600 bg-rose-600 text-white'
                  : 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-200'
              }`}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>
                {confirmResetDemo ? t.security.confirmResetDemo : t.actions.clearDemo}
              </span>
            </button>
          </div>
        </section>
      </div>

      <CsvImportModal open={csvImportOpen} onClose={() => setCsvImportOpen(false)} />

      <AppDialog
        open={Boolean(pendingDecryptText)}
        onClose={() => {
          setPendingDecryptText(null);
          setDecryptPass('');
          setDecryptErr(null);
        }}
        title={t.security.decryptPromptTitle}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={(e) => void handleDecryptImport(e)} className="space-y-3 p-5">
          <input
            type="password"
            value={decryptPass}
            onChange={(e) => setDecryptPass(e.target.value)}
            placeholder={t.security.backupPasswordPlaceholder}
            autoFocus
            className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />
          {decryptErr && (
            <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{decryptErr}</p>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setPendingDecryptText(null);
                setDecryptPass('');
                setDecryptErr(null);
              }}
              className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-300"
            >
              {t.actions.cancel}
            </button>
            <button
              type="submit"
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              {t.security.decryptBtn}
            </button>
          </div>
        </form>
      </AppDialog>
    </div>
  );
};
