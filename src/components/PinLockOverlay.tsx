import React, { useEffect, useState } from 'react';
import { Delete, Lock, ShieldCheck } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { verifyPin } from '../services/securityService';

export const PinLockOverlay: React.FC = () => {
  const { t, settings, isLocked, unlockApp } = useApp();
  const [pinInput, setPinInput] = useState('');
  const [errorText, setErrorText] = useState('');
  const [attempts, setAttempts] = useState(0);
  const [cooldownSec, setCooldownSec] = useState(0);

  useEffect(() => {
    if (!isLocked) {
      setPinInput('');
      setErrorText('');
      setAttempts(0);
      setCooldownSec(0);
    }
  }, [isLocked]);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const id = setTimeout(() => setCooldownSec((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(id);
  }, [cooldownSec]);

  const submitPin = async (candidate: string) => {
    if (cooldownSec > 0 || !settings.pinHash || !settings.pinSalt) return;
    if (candidate.length < 4) return;
    const ok = await verifyPin(candidate, settings.pinHash, settings.pinSalt);
    if (ok) {
      setPinInput('');
      setErrorText('');
      setAttempts(0);
      unlockApp();
      return;
    }

    const nextAttempts = attempts + 1;
    setAttempts(nextAttempts);
    setPinInput('');
    if (nextAttempts >= 5) {
      setCooldownSec(15);
      setAttempts(0);
      setErrorText(t.security.cooldownMsg);
    } else {
      setErrorText(t.security.pinWrong);
    }
  };

  useEffect(() => {
    if (!isLocked) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (cooldownSec > 0) return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        setErrorText('');
        setPinInput((prev) => {
          if (prev.length >= 6) return prev;
          return prev + e.key;
        });
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        setPinInput((prev) => prev.slice(0, -1));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        void submitPin(pinInput);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!isLocked) return null;

  const pressDigit = (d: string) => {
    if (cooldownSec > 0 || pinInput.length >= 6) return;
    setErrorText('');
    setPinInput((prev) => prev + d);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.security.unlockTitle}
      className="fixed inset-0 z-50 flex flex-col items-center overflow-y-auto bg-slate-950/95 px-5 text-white backdrop-blur-md"
      style={{
        paddingTop: 'calc(1.5rem + var(--tl-safe-top))',
        paddingBottom: 'calc(1.5rem + var(--tl-safe-bottom))',
      }}
    >
      <div className="my-auto w-full max-w-xs space-y-6 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-sky-500 shadow-lg">
          <Lock className="h-7 w-7 text-white" />
        </div>

        <div>
          <h1 className="text-lg font-bold tracking-tight">{t.security.unlockTitle}</h1>
          <p className="mt-1 text-xs text-slate-300">{t.security.unlockSubtitle}</p>
        </div>

        {/* 6-slot PIN indicator */}
        <div className="flex justify-center gap-3">
          {[0, 1, 2, 3, 4, 5].map((slot) => {
            const filled = slot < pinInput.length;
            return (
              <span
                key={slot}
                className={`h-3.5 w-3.5 rounded-full border transition ${
                  filled
                    ? 'scale-110 border-emerald-400 bg-emerald-400'
                    : slot < 4
                      ? 'border-slate-500 bg-transparent'
                      : 'border-slate-700/70 bg-transparent'
                }`}
              />
            );
          })}
        </div>

        {errorText && (
          <div className="text-xs font-semibold text-rose-400">
            {errorText} {cooldownSec > 0 ? `(${cooldownSec}s)` : ''}
          </div>
        )}

        {/* Numeric Keypad */}
        <div className="grid grid-cols-3 gap-2.5">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button
              key={d}
              type="button"
              disabled={cooldownSec > 0}
              onClick={() => pressDigit(d)}
              className="tabular-nums flex h-13 items-center justify-center rounded-2xl bg-white/10 text-lg font-bold transition hover:bg-white/20 active:scale-95 disabled:opacity-40"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            disabled={cooldownSec > 0 || pinInput.length === 0}
            onClick={() => setPinInput((p) => p.slice(0, -1))}
            aria-label="Backspace"
            className="flex h-13 items-center justify-center rounded-2xl bg-white/5 text-slate-300 transition hover:bg-white/15 disabled:opacity-40"
          >
            <Delete className="h-5 w-5" />
          </button>
          <button
            type="button"
            disabled={cooldownSec > 0}
            onClick={() => pressDigit('0')}
            className="tabular-nums flex h-13 items-center justify-center rounded-2xl bg-white/10 text-lg font-bold transition hover:bg-white/20 active:scale-95 disabled:opacity-40"
          >
            0
          </button>
          <button
            type="button"
            disabled={cooldownSec > 0 || pinInput.length < 4}
            onClick={() => void submitPin(pinInput)}
            aria-label={t.security.unlockBtn}
            className="flex h-13 items-center justify-center rounded-2xl bg-emerald-500 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 active:scale-95 disabled:opacity-40"
          >
            <ShieldCheck className="h-5 w-5" />
          </button>
        </div>

        <button
          type="button"
          disabled={cooldownSec > 0 || pinInput.length < 4}
          onClick={() => void submitPin(pinInput)}
          className="w-full rounded-xl bg-indigo-600 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-40"
        >
          {t.security.unlockBtn}
        </button>
      </div>
    </div>
  );
};
