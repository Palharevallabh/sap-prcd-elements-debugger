import { isActiveRow, isTaxRow, NON_CURRENCY_UNITS, roundMoney } from './calculator';
import type { AlignedRow, NetSummary, PricingRow } from './types';

export type DriverReason =
  | 'Inactive'
  | 'Statistical'
  | 'Accrual'
  | 'Missing'
  | 'Extra'
  | 'Rate/Base'
  | 'Other';

export interface WaterfallBar {
  id: string;
  label: string;
  kschl: string | null;
  reason: DriverReason;
  impact: number;
  start: number;
  end: number;
  count: number;
}

export interface NetWaterfallResult {
  available: boolean;
  reason?: 'disjoint-currency';
  netA: number;
  netB: number;
  netDelta: number | null;
  currency: string;
  currencyMismatch: boolean;
  bars: WaterfallBar[];
  reconciled: boolean;
  residual: number;
}

export interface DiagnosticItem {
  id: string;
  kschl: string;
  occurrence: number;
  kind: 'primary' | 'cascading';
  reason: string;
  netImpact: number;
  row: AlignedRow;
}

export interface RootCauseResult {
  primary: DiagnosticItem[];
  cascading: DiagnosticItem[];
  cascadingIds: Set<string>;
  summaryText: string;
}

const FLOAT_EPSILON = 1e-6;
const IMPACT_THRESHOLD = 0.005;

function numbersEqual(a: number | null, b: number | null): boolean {
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;
  return Math.abs(a - b) < FLOAT_EPSILON;
}

function effectiveNet(row: PricingRow | null, taxFallbackList: string[]): number {
  if (!row) return 0;
  if (!isActiveRow(row)) return 0;
  if (isTaxRow(row, taxFallbackList)) return 0;
  return row.KWERT ?? 0;
}

function inferDriverReason(aligned: AlignedRow): DriverReason {
  const { rowA, rowB, statuses } = aligned;
  if (statuses.includes('MISSING_IN_B')) return 'Missing';
  if (statuses.includes('EXTRA_IN_B')) return 'Extra';
  if (statuses.includes('STATUS_DIFF') && rowA && rowB) {
    if (rowA.KINAK.trim().toUpperCase() !== rowB.KINAK.trim().toUpperCase()) return 'Inactive';
    if (rowA.KSTAT.trim().toUpperCase() !== rowB.KSTAT.trim().toUpperCase()) return 'Statistical';
    if ((rowA.KRUEK ?? '').trim().toUpperCase() !== (rowB.KRUEK ?? '').trim().toUpperCase()) {
      return 'Accrual';
    }
  }
  return 'Rate/Base';
}

function formatDiagnosticReason(aligned: AlignedRow, isCascading: boolean): string {
  const { rowA, rowB, statuses } = aligned;
  if (isCascading && rowB?.KBETR !== null && rowB?.KBETR !== undefined) {
    const unit = NON_CURRENCY_UNITS.has(rowB.WAERS.trim().toUpperCase())
      ? rowB.WAERS.trim().toUpperCase()
      : '';
    return `Base shifted, rate unchanged at ${rowB.KBETR.toFixed(2)}${unit}`;
  }
  if (statuses.includes('MISSING_IN_B')) return 'Missing in B';
  if (statuses.includes('EXTRA_IN_B')) return 'Extra in B';
  if (statuses.includes('STATUS_DIFF') && rowA && rowB) {
    const kinakA = rowA.KINAK.trim().toUpperCase();
    const kinakB = rowB.KINAK.trim().toUpperCase();
    if (kinakA !== kinakB) {
      return kinakB ? `Inactive KINAK=${kinakB}` : `Activated (was KINAK=${kinakA})`;
    }
    const statA = rowA.KSTAT.trim().toUpperCase();
    const statB = rowB.KSTAT.trim().toUpperCase();
    if (statA !== statB) {
      return statB === 'X' ? 'Statistical (KSTAT=X)' : 'No longer statistical';
    }
    const accA = (rowA.KRUEK ?? '').trim().toUpperCase();
    const accB = (rowB.KRUEK ?? '').trim().toUpperCase();
    if (accA !== accB) {
      return accB === 'X' ? 'Accrual (KRUEK=X)' : 'No longer accrual';
    }
  }
  if (statuses.includes('STEP_SHIFT') && statuses.includes('VALUE_DIFF')) {
    return 'Step shift + value change';
  }
  if (statuses.includes('STEP_SHIFT')) return 'Step shift';
  if (rowA && rowB) {
    const baseChanged = !numbersEqual(rowA.KAWRT, rowB.KAWRT);
    const rateChanged = !numbersEqual(rowA.KBETR, rowB.KBETR);
    if (rateChanged && baseChanged) return 'Rate & base changed';
    if (rateChanged) return 'Rate changed';
    if (baseChanged) return 'Base changed';
    return 'Value changed';
  }
  return 'Changed';
}

function formatSigned(val: number): string {
  const prefix = val > 0 ? '+' : '';
  return `${prefix}${val.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Builds a reconciled net variance bridge from Net A to Net B using true effective net impacts.
 * Excludes tax, inactive, statistical, and accrual rows just like calculateNetSummary.
 */
export function buildNetWaterfall(
  alignedRows: AlignedRow[],
  netSummary: NetSummary,
  taxFallbackList: string[],
  maxDrivers = 6
): NetWaterfallResult {
  const currency = netSummary.currencyMismatch
    ? ''
    : netSummary.currencyA || netSummary.currencyB;

  if (netSummary.netDelta === null) {
    return {
      available: false,
      reason: 'disjoint-currency',
      netA: netSummary.netA,
      netB: netSummary.netB,
      netDelta: null,
      currency,
      currencyMismatch: netSummary.currencyMismatch,
      bars: [],
      reconciled: false,
      residual: 0,
    };
  }

  const limit = Math.max(1, maxDrivers);
  const rawDrivers: Array<{
    id: string;
    label: string;
    kschl: string;
    reason: DriverReason;
    impact: number;
  }> = [];

  for (const row of alignedRows) {
    const impact = roundMoney(
      effectiveNet(row.rowB, taxFallbackList) - effectiveNet(row.rowA, taxFallbackList)
    );
    if (Math.abs(impact) < IMPACT_THRESHOLD) continue;
    rawDrivers.push({
      id: row.id,
      label: row.occurrence > 0 ? `${row.kschl} #${row.occurrence + 1}` : row.kschl,
      kschl: row.kschl,
      reason: inferDriverReason(row),
      impact,
    });
  }

  rawDrivers.sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact));

  const kept = rawDrivers.length > limit ? rawDrivers.slice(0, limit) : rawDrivers;
  const remainder = rawDrivers.length > limit ? rawDrivers.slice(limit) : [];

  const buckets: Array<{
    id: string;
    label: string;
    kschl: string | null;
    reason: DriverReason;
    impact: number;
    count: number;
  }> = kept.map((d) => ({ ...d, count: 1 }));

  if (remainder.length > 0) {
    const otherImpact = roundMoney(remainder.reduce((sum, d) => sum + d.impact, 0));
    buckets.push({
      id: 'other-bucket',
      label: `Other (${remainder.length})`,
      kschl: null,
      reason: 'Other',
      impact: otherImpact,
      count: remainder.length,
    });
  }

  // Reconcile any sub-2-cent rounding residual caused by per-row roundMoney vs summed totals.
  const sumBefore = roundMoney(buckets.reduce((sum, b) => sum + b.impact, 0));
  const rawResidual = roundMoney(netSummary.netDelta - sumBefore);
  if (rawResidual !== 0 && Math.abs(rawResidual) < 0.02 && buckets.length > 0) {
    const last = buckets[buckets.length - 1]!;
    last.impact = roundMoney(last.impact + rawResidual);
  }

  let running = netSummary.netA;
  const bars: WaterfallBar[] = buckets.map((b) => {
    const start = roundMoney(running);
    const end = roundMoney(running + b.impact);
    running = end;
    return {
      ...b,
      start,
      end,
    };
  });

  const totalImpact = roundMoney(bars.reduce((sum, b) => sum + b.impact, 0));
  const residual = roundMoney(netSummary.netDelta - totalImpact);
  const reconciled =
    roundMoney(netSummary.netA + totalImpact) === netSummary.netB &&
    totalImpact === netSummary.netDelta;

  return {
    available: true,
    netA: netSummary.netA,
    netB: netSummary.netB,
    netDelta: netSummary.netDelta,
    currency,
    currencyMismatch: netSummary.currencyMismatch,
    bars,
    reconciled,
    residual,
  };
}

/**
 * Splits divergent rows into primary root causes vs. cascading recalculations.
 * A row is cascading only when VALUE_DIFF is the sole status on a tax or %/%O row
 * whose KBETR is unchanged and whose KAWRT changed.
 */
export function classifyRootCauses(
  alignedRows: AlignedRow[],
  taxFallbackList: string[]
): RootCauseResult {
  const divergent = alignedRows.filter((row) => !row.statuses.includes('MATCH'));
  const primary: DiagnosticItem[] = [];
  const cascading: DiagnosticItem[] = [];

  for (const row of divergent) {
    const { rowA, rowB, statuses } = row;
    const isOnlyValueDiff = statuses.length === 1 && statuses[0] === 'VALUE_DIFF';
    const isTaxOrPct =
      rowA !== null &&
      rowB !== null &&
      ((isTaxRow(rowA, taxFallbackList) && isTaxRow(rowB, taxFallbackList)) ||
        (NON_CURRENCY_UNITS.has(rowA.WAERS.trim().toUpperCase()) &&
          NON_CURRENCY_UNITS.has(rowB.WAERS.trim().toUpperCase())));
    const rateUnchanged =
      rowA !== null &&
      rowB !== null &&
      rowA.KBETR !== null &&
      rowB.KBETR !== null &&
      Math.abs(rowA.KBETR - rowB.KBETR) < FLOAT_EPSILON;
    const baseChanged =
      rowA !== null &&
      rowB !== null &&
      rowA.KAWRT !== null &&
      rowB.KAWRT !== null &&
      Math.abs(rowA.KAWRT - rowB.KAWRT) >= FLOAT_EPSILON;

    const isCascading = Boolean(isOnlyValueDiff && isTaxOrPct && rateUnchanged && baseChanged);
    const netImpact = roundMoney(
      effectiveNet(rowB, taxFallbackList) - effectiveNet(rowA, taxFallbackList)
    );

    const item: DiagnosticItem = {
      id: row.id,
      kschl: row.occurrence > 0 ? `${row.kschl} #${row.occurrence + 1}` : row.kschl,
      occurrence: row.occurrence,
      kind: isCascading ? 'cascading' : 'primary',
      reason: formatDiagnosticReason(row, isCascading),
      netImpact,
      row,
    };

    if (isCascading) cascading.push(item);
    else primary.push(item);
  }

  // Safeguard: never report only cascading effects without a primary driver.
  if (primary.length === 0 && cascading.length > 0) {
    for (const item of cascading) {
      item.kind = 'primary';
      primary.push(item);
    }
    cascading.length = 0;
  }

  const cascadingIds = new Set(cascading.map((c) => c.id));

  let summaryText = 'No pricing variances on this item.';
  if (divergent.length > 0) {
    const pText = primary
      .map((item) => {
        const impactPart = Math.abs(item.netImpact) >= IMPACT_THRESHOLD ? `, ${formatSigned(item.netImpact)}` : '';
        return `${item.kschl} (${item.reason}${impactPart})`;
      })
      .join(', ');
    if (cascading.length > 0) {
      const cText = cascading.map((item) => `${item.kschl} (${item.reason})`).join(', ');
      summaryText = `Primary drivers: ${pText} • Cascading recalculations: ${cText}`;
    } else {
      summaryText = `Primary drivers: ${pText}`;
    }
  }

  return { primary, cascading, cascadingIds, summaryText };
}
