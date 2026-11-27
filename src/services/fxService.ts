import type { CurrencyCode } from '../types/models';

export const DEFAULT_JPY_TO_THB = 0.23;

export function roundMoney(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/**
 * Converts an amount in THB or JPY to THB using the locked JPY->THB rate (1 JPY = fxRate THB).
 */
export function toThb(amount: number, currency: CurrencyCode, fxRate: number): number {
  if (!Number.isFinite(amount)) return 0;
  if (currency === 'THB') return roundMoney(amount, 2);
  const safeRate = fxRate > 0 ? fxRate : DEFAULT_JPY_TO_THB;
  return roundMoney(amount * safeRate, 2);
}

/**
 * Converts an amount in THB or JPY to JPY using the locked JPY->THB rate.
 */
export function toJpy(amount: number, currency: CurrencyCode, fxRate: number): number {
  if (!Number.isFinite(amount)) return 0;
  if (currency === 'JPY') return Math.round(amount);
  const safeRate = fxRate > 0 ? fxRate : DEFAULT_JPY_TO_THB;
  return Math.round(amount / safeRate);
}

/**
 * Converts a transaction amount from its native currency into a target currency.
 */
export function convertCurrency(
  amount: number,
  from: CurrencyCode,
  to: CurrencyCode,
  fxRate: number,
): number {
  if (from === to) return to === 'JPY' ? Math.round(amount) : roundMoney(amount, 2);
  return to === 'THB' ? toThb(amount, from, fxRate) : toJpy(amount, from, fxRate);
}

export function formatCurrency(amount: number, currency: CurrencyCode): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  if (currency === 'JPY') {
    return `¥${new Intl.NumberFormat('en-US', {
      maximumFractionDigits: 0,
    }).format(Math.round(safe))}`;
  }
  return `฿${new Intl.NumberFormat('en-US', {
    minimumFractionDigits: safe % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(roundMoney(safe, 2))}`;
}

export function formatDualCurrency(
  amount: number,
  currency: CurrencyCode,
  thbAmount: number,
  fxRate: number,
): { primary: string; secondary: string } {
  if (currency === 'JPY') {
    return {
      primary: formatCurrency(amount, 'JPY'),
      secondary: formatCurrency(thbAmount, 'THB'),
    };
  }
  return {
    primary: formatCurrency(amount, 'THB'),
    secondary: formatCurrency(toJpy(amount, 'THB', fxRate), 'JPY'),
  };
}

export async function fetchLiveJpyThbRate(): Promise<{
  rate: number;
  updatedAt: string;
  source: string;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/JPY', {
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as {
      result?: string;
      rates?: Record<string, number>;
    };
    const thb = data?.rates?.THB;
    if (typeof thb === 'number' && thb > 0.05 && thb < 1.5) {
      return {
        rate: roundMoney(thb, 4),
        updatedAt: new Date().toISOString(),
        source: 'open.er-api.com',
      };
    }
    throw new Error('Invalid THB rate payload');
  } finally {
    clearTimeout(timer);
  }
}
