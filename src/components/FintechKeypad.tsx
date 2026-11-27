import React from 'react';
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { Delete } from 'lucide-react';

interface FintechKeypadProps {
  value: string;
  onChange: (next: string) => void;
  allowDecimal: boolean;
}

const KEYS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['00', '0', 'BACK'],
];

export const FintechKeypad: React.FC<FintechKeypadProps> = ({
  value,
  onChange,
  allowDecimal,
}) => {
  const triggerHaptic = () => {
    if (Capacitor.isNativePlatform()) {
      void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
    }
  };

  const handlePress = (key: string) => {
    triggerHaptic();
    if (key === 'BACK') {
      const sliced = value.slice(0, -1);
      onChange(sliced === '' ? '0' : sliced);
      return;
    }
    if (key === '.') {
      if (!allowDecimal || value.includes('.')) return;
      onChange(`${value || '0'}.`);
      return;
    }
    if (value === '0') {
      if (key === '0' || key === '00' || key === '000') {
        onChange('0');
        return;
      }
      onChange(key);
      return;
    }
    if (value.length >= 10) return;
    if (value.includes('.') && value.split('.')[1].length >= 2) return;
    onChange(`${value}${key}`);
  };

  return (
    <div className="grid grid-cols-4 gap-1.5 rounded-2xl bg-slate-100 p-2 md:hidden dark:bg-slate-900/90">
      <div className="col-span-3 grid grid-cols-3 gap-1.5">
        {KEYS.flat().map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => handlePress(key)}
            className="flex h-11 items-center justify-center rounded-xl bg-white text-base font-bold text-slate-900 shadow-xs transition active:scale-95 active:bg-slate-100 dark:bg-slate-800 dark:text-slate-100 dark:active:bg-slate-700"
          >
            {key === 'BACK' ? <Delete className="h-4 w-4 text-slate-500" /> : key}
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-1.5">
        <button
          type="button"
          onClick={() => handlePress('000')}
          className="flex flex-1 items-center justify-center rounded-xl bg-indigo-50 text-xs font-bold text-indigo-700 transition active:scale-95 dark:bg-indigo-500/20 dark:text-indigo-300"
        >
          +000
        </button>
        <button
          type="button"
          onClick={() => handlePress('.')}
          disabled={!allowDecimal}
          className="flex h-11 items-center justify-center rounded-xl bg-white text-lg font-bold text-slate-700 disabled:opacity-35 dark:bg-slate-800 dark:text-slate-200"
        >
          .
        </button>
        <button
          type="button"
          onClick={() => {
            triggerHaptic();
            onChange('0');
          }}
          className="flex h-11 items-center justify-center rounded-xl bg-rose-50 text-xs font-bold text-rose-600 dark:bg-rose-500/15 dark:text-rose-400"
        >
          AC
        </button>
      </div>
    </div>
  );
};
