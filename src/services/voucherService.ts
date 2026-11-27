import type { Transaction, Trip } from '../types/models';

export function buildNextVoucherCode(
  existingTransactions: Pick<Transaction, 'voucherCode' | 'tripId'>[],
  trip?: Pick<Trip, 'id' | 'prefixCode'> | null,
): string {
  return buildVoucherCodeBatch(existingTransactions, trip, 1)[0];
}

export function buildVoucherCodeBatch(
  existingTransactions: Pick<Transaction, 'voucherCode' | 'tripId'>[],
  trip: Pick<Trip, 'id' | 'prefixCode'> | null | undefined,
  count: number,
): string[] {
  if (count <= 0) return [];
  const prefix = trip?.prefixCode?.trim() || 'REC';
  const pattern = new RegExp(`^${escapeRegExp(prefix)}-(\\d+)$`, 'i');
  let maxNum = 0;

  for (const tx of existingTransactions) {
    if (!tx.voucherCode) continue;
    const match = tx.voucherCode.match(pattern);
    if (match) {
      const n = Number.parseInt(match[1], 10);
      if (Number.isFinite(n) && n > maxNum) {
        maxNum = n;
      }
    }
  }

  const codes: string[] = [];
  for (let i = 1; i <= count; i += 1) {
    codes.push(`${prefix}-${String(maxNum + i).padStart(4, '0')}`);
  }
  return codes;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
