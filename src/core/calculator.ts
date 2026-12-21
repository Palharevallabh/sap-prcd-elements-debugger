import type { NetSummary, PricingRow, SapPricingConfig } from './types';

export function roundMoney(val: number): number {
  const rounded = Math.round(val * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

export function isActiveRow(row: PricingRow): boolean {
  return (
    row.KINAK.trim() === '' &&
    row.KSTAT.trim().toUpperCase() !== 'X' &&
    (row.KRUEK ?? '').trim().toUpperCase() !== 'X'
  );
}

/**
 * Checks whether a PRCD_ELEMENTS row is a tax condition.
 * Uses KOAID === 'D' when KOAID is present, else falls back to taxFallbackList.
 */
export function isTaxRow(row: PricingRow, taxFallbackList: string[]): boolean {
  if (row.KOAID !== undefined && row.KOAID.trim() !== '') {
    return row.KOAID.trim().toUpperCase() === 'D';
  }
  const normalizedFallback = taxFallbackList.map((k) => k.trim().toUpperCase());
  return normalizedFallback.includes(row.KSCHL.trim().toUpperCase());
}

// PRCD_ELEMENTS.WAERS holds the rate currency (or '%' on percentage rows like KRECH='A'),
// not the document currency (VBAK/VBRK-WAERK). Exclude rate-only percentage markers from
// the currency mismatch check so percentage discounts/taxes don't trigger false mismatches.
export const NON_CURRENCY_UNITS = new Set(['%', '%O']);

export function resolveDisplayCurrency(waers: string | undefined): string {
  const normalized = (waers ?? '').trim().toUpperCase();
  if (!normalized || NON_CURRENCY_UNITS.has(normalized)) return '';
  return normalized;
}

/**
 * Computes approximate net and tax totals from active, non-statistical, non-accrual conditions.
 * Note: PRCD_ELEMENTS.KWERT is stored in document currency (VBAK/VBRK-WAERK), while WAERS is
 * only the rate currency. Mixed WAERS values set currencyMismatch as a soft warning without
 * blocking Net Delta. This is NOT the SAP document field VBAP-NETWR.
 */
export function calculateNetSummary(
  rowsA: PricingRow[],
  rowsB: PricingRow[],
  taxFallbackList: string[]
): NetSummary {
  const sumSide = (rows: PricingRow[]) => {
    let net = 0;
    let tax = 0;
    const currencies = new Set<string>();

    for (const row of rows) {
      if (!isActiveRow(row)) continue;
      const waers = row.WAERS.trim().toUpperCase();
      if (waers !== '' && !NON_CURRENCY_UNITS.has(waers)) {
        currencies.add(waers);
      }
      const kwert = row.KWERT ?? 0;
      if (isTaxRow(row, taxFallbackList)) {
        tax += kwert;
      } else {
        net += kwert;
      }
    }

    return {
      net: roundMoney(net),
      tax: roundMoney(tax),
      currencies,
    };
  };

  const a = sumSide(rowsA);
  const b = sumSide(rowsB);

  const currencyA = [...a.currencies].sort().join(' / ');
  const currencyB = [...b.currencies].sort().join(' / ');

  const currencyMismatch =
    a.currencies.size > 1 ||
    b.currencies.size > 1 ||
    (a.currencies.size === 1 && b.currencies.size === 1 && currencyA !== currencyB);

  return {
    netA: a.net,
    netB: b.net,
    taxA: a.tax,
    taxB: b.tax,
    netDelta: roundMoney(b.net - a.net),
    currencyA,
    currencyB,
    currencyMismatch,
  };
}

/**
 * Decodes a KINAK code using config. Never throws on unknown codes.
 */
export function getKinakLabel(code: string, config: SapPricingConfig): string {
  const normalized = code.trim().toUpperCase();
  if (!normalized) return '';
  if (Object.prototype.hasOwnProperty.call(config.kinak, normalized)) {
    const entry = config.kinak[normalized];
    if (entry) return entry.label;
  }
  return `KINAK '${normalized}': check SE11 domain KINAK`;
}

const numberFmt = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatAmount(value: number | null, currency?: string): string {
  if (value === null) return '—';
  const formatted = numberFmt.format(value);
  return currency ? `${formatted} ${currency}` : formatted;
}

export function formatDelta(value: number | null, currency?: string): string {
  if (value === null) return '—';
  const prefix = value > 0 ? '+' : '';
  const formatted = `${prefix}${numberFmt.format(value)}`;
  return currency ? `${formatted} ${currency}` : formatted;
}
