import type { SplitType } from '../types';

const inrFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Format integer paise into Indian Rupee notation (e.g. ₹1,199.00). */
export function formatPaise(paise: number, showPlus = false): string {
  const absRupees = Math.abs(paise) / 100;
  const formatted = inrFormatter.format(absRupees);
  if (paise < 0) return `-₹${formatted}`;
  if (paise > 0 && showPlus) return `+₹${formatted}`;
  return `₹${formatted}`;
}

/** Parse a rupee string (e.g. "450.75") into exact integer paise. Returns null if invalid. */
export function parseRupeesToPaise(raw: string, allowZero = false): number | null {
  const cleaned = raw.replace(/,/g, '').trim();
  if (!cleaned) return allowZero ? 0 : null;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ''] = cleaned.split('.');
  const paise = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  if (!Number.isSafeInteger(paise)) return null;
  if (!allowZero && paise <= 0) return null;
  return paise;
}

/** Parse a percentage string (up to 2 decimals) into basis points (0-10000). */
export function parsePercentToBps(raw: string): number | null {
  const cleaned = raw.trim();
  if (!cleaned) return 0;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ''] = cleaned.split('.');
  const bps = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  if (!Number.isSafeInteger(bps) || bps < 0 || bps > 10000) return null;
  return bps;
}

/** Compute live integer-paise preview matching backend rounding rules. */
export function previewSplits(
  totalPaise: number,
  splitType: SplitType,
  participantIds: number[],
  exactPaiseByUser: Record<number, number>,
  bpsByUser: Record<number, number>,
): Map<number, number> {
  const out = new Map<number, number>();
  if (totalPaise <= 0 || participantIds.length === 0) return out;

  const sorted = [...participantIds].sort((a, b) => a - b);

  if (splitType === 'equal') {
    const base = Math.floor(totalPaise / sorted.length);
    const rem = totalPaise % sorted.length;
    sorted.forEach((uid, idx) => {
      out.set(uid, base + (idx < rem ? 1 : 0));
    });
    return out;
  }

  if (splitType === 'exact') {
    sorted.forEach((uid) => {
      out.set(uid, exactPaiseByUser[uid] ?? 0);
    });
    return out;
  }

  // Percentage: Hamilton largest-remainder method
  const rows = sorted.map((uid) => {
    const bps = bpsByUser[uid] ?? 0;
    const numerator = totalPaise * bps;
    return {
      uid,
      floor: Math.floor(numerator / 10000),
      rem: numerator % 10000,
    };
  });
  const floorSum = rows.reduce((acc, r) => acc + r.floor, 0);
  const deficit = Math.max(0, totalPaise - floorSum);
  const ranked = [...rows].sort((a, b) => b.rem - a.rem || a.uid - b.uid);
  const bonus = new Set(ranked.slice(0, deficit).map((r) => r.uid));
  rows.forEach((r) => {
    out.set(r.uid, r.floor + (bonus.has(r.uid) ? 1 : 0));
  });
  return out;
}

/** Build a standard UPI deep link (upi://pay?...) for one-tap settlement on mobile. */
export function buildUpiLink(
  upiId: string,
  payeeName: string,
  amountPaise: number,
  note: string,
): string {
  const params = new URLSearchParams({
    pa: upiId,
    pn: payeeName,
    am: (amountPaise / 100).toFixed(2),
    cu: 'INR',
    tn: note,
  });
  return `upi://pay?${params.toString()}`;
}
