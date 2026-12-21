import type { AlignedRow, DiffStatus, PricingRow } from './types';

const FLOAT_EPSILON = 1e-6;

function roundClean(val: number): number {
  const rounded = Math.round(val * 1e6) / 1e6;
  return rounded === 0 ? 0 : rounded;
}

function numbersEqual(a: number | null, b: number | null): boolean {
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;
  return Math.abs(a - b) < FLOAT_EPSILON;
}

function compareStepField(a: string, b: string): number {
  const aDigits = /^\d+$/.test(a);
  const bDigits = /^\d+$/.test(b);
  if (aDigits && bDigits) {
    const diff = Number(a) - Number(b);
    if (diff !== 0) return diff;
  }
  return a.localeCompare(b);
}

function compareRowsByStep(a: PricingRow, b: PricingRow): number {
  const stunrDiff = compareStepField(a.STUNR, b.STUNR);
  if (stunrDiff !== 0) return stunrDiff;
  return compareStepField(a.ZAEHK, b.ZAEHK);
}

function groupByKschl(rows: PricingRow[]): Map<string, PricingRow[]> {
  const map = new Map<string, PricingRow[]>();
  for (const row of rows) {
    const key = row.KSCHL.trim().toUpperCase();
    const list = map.get(key);
    if (list) {
      list.push(row);
    } else {
      map.set(key, [row]);
    }
  }
  for (const list of map.values()) {
    list.sort(compareRowsByStep);
  }
  return map;
}

function stepKey(row: PricingRow): string {
  return `${row.STUNR.trim()}\u0000${row.ZAEHK.trim()}`;
}

/**
 * Aligns two item-filtered PRCD_ELEMENTS row sets by KSCHL using two-pass matching:
 * 1) Exact (STUNR, ZAEHK) tuple match first so a missing earlier duplicate never shifts later ones.
 * 2) Ascending (STUNR, ZAEHK) occurrence pairing for remaining unmatched rows (preserves STEP_SHIFT detection).
 */
export function alignPricingRows(
  rowsA: PricingRow[],
  rowsB: PricingRow[]
): AlignedRow[] {
  const groupsA = groupByKschl(rowsA);
  const groupsB = groupByKschl(rowsB);
  const allKschl = new Set<string>([...groupsA.keys(), ...groupsB.keys()]);

  const aligned: AlignedRow[] = [];

  for (const kschl of allKschl) {
    const listA = groupsA.get(kschl) ?? [];
    const listB = groupsB.get(kschl) ?? [];
    const paired: Array<{ rowA: PricingRow | null; rowB: PricingRow | null }> = [];

    // Pass 1: exact (STUNR, ZAEHK) queue per key so duplicates sharing the same tuple stay ordered.
    const queuesB = new Map<string, PricingRow[]>();
    for (const rowB of listB) {
      const key = stepKey(rowB);
      const q = queuesB.get(key);
      if (q) q.push(rowB);
      else queuesB.set(key, [rowB]);
    }

    const unmatchedA: PricingRow[] = [];
    for (const rowA of listA) {
      const key = stepKey(rowA);
      const q = queuesB.get(key);
      const exactB = q?.shift();
      if (exactB) {
        paired.push({ rowA, rowB: exactB });
      } else {
        unmatchedA.push(rowA);
      }
    }

    const unmatchedB: PricingRow[] = [];
    for (const q of queuesB.values()) {
      for (const rowB of q) unmatchedB.push(rowB);
    }
    unmatchedB.sort(compareRowsByStep);

    // Pass 2: pair remaining unmatched rows by ascending (STUNR, ZAEHK) order.
    const maxUnmatched = Math.max(unmatchedA.length, unmatchedB.length);
    for (let i = 0; i < maxUnmatched; i++) {
      paired.push({
        rowA: unmatchedA[i] ?? null,
        rowB: unmatchedB[i] ?? null,
      });
    }

    // Sort pairs within this KSCHL so occurrence index matches display order.
    paired.sort((p1, p2) => {
      const ref1 = p1.rowA ?? p1.rowB;
      const ref2 = p2.rowA ?? p2.rowB;
      if (ref1 && ref2) return compareRowsByStep(ref1, ref2);
      return 0;
    });

    for (let i = 0; i < paired.length; i++) {
      const pair = paired[i];
      if (!pair) continue;
      const { rowA, rowB } = pair;
      const statuses: DiffStatus[] = [];
      let kwertDelta: number | null = null;

      if (rowA && !rowB) {
        statuses.push('MISSING_IN_B');
      } else if (!rowA && rowB) {
        statuses.push('EXTRA_IN_B');
      } else if (rowA && rowB) {
        if (
          rowA.KINAK.trim().toUpperCase() !== rowB.KINAK.trim().toUpperCase() ||
          rowA.KSTAT.trim().toUpperCase() !== rowB.KSTAT.trim().toUpperCase() ||
          (rowA.KRUEK ?? '').trim().toUpperCase() !== (rowB.KRUEK ?? '').trim().toUpperCase()
        ) {
          statuses.push('STATUS_DIFF');
        }
        if (
          !numbersEqual(rowA.KAWRT, rowB.KAWRT) ||
          !numbersEqual(rowA.KBETR, rowB.KBETR) ||
          !numbersEqual(rowA.KWERT, rowB.KWERT)
        ) {
          statuses.push('VALUE_DIFF');
        }
        if (rowA.STUNR !== rowB.STUNR || rowA.ZAEHK !== rowB.ZAEHK) {
          statuses.push('STEP_SHIFT');
        }
        if (statuses.length === 0) {
          statuses.push('MATCH');
        }
        if (rowA.KWERT !== null && rowB.KWERT !== null) {
          kwertDelta = roundClean(rowB.KWERT - rowA.KWERT);
        }
      }

      const primarySeverity: AlignedRow['primarySeverity'] =
        statuses.includes('MISSING_IN_B') ||
        statuses.includes('EXTRA_IN_B') ||
        statuses.includes('STATUS_DIFF')
          ? 'red'
          : statuses.includes('VALUE_DIFF') || statuses.includes('STEP_SHIFT')
            ? 'amber'
            : 'neutral';

      aligned.push({
        id: `${kschl}#${i}`,
        kschl,
        occurrence: i,
        rowA,
        rowB,
        statuses,
        primarySeverity,
        kwertDelta,
      });
    }
  }

  aligned.sort((a, b) => {
    const refA = a.rowA ?? a.rowB;
    const refB = b.rowA ?? b.rowB;
    if (refA && refB) {
      const stepDiff = compareRowsByStep(refA, refB);
      if (stepDiff !== 0) return stepDiff;
    }
    const kschlDiff = a.kschl.localeCompare(b.kschl);
    if (kschlDiff !== 0) return kschlDiff;
    return a.occurrence - b.occurrence;
  });

  return aligned;
}

/**
 * Single-pass O(N) grouping per KPOSN returning both variance flags and highest severity.
 */
export function getItemDiagnostics(
  rowsA: PricingRow[],
  rowsB: PricingRow[]
): {
  varianceMap: Record<string, boolean>;
  severityMap: Record<string, 'red' | 'amber' | 'neutral'>;
} {
  const mapA = new Map<string, PricingRow[]>();
  const mapB = new Map<string, PricingRow[]>();
  const allItems = new Set<string>();

  for (const row of rowsA) {
    allItems.add(row.KPOSN);
    const list = mapA.get(row.KPOSN);
    if (list) list.push(row);
    else mapA.set(row.KPOSN, [row]);
  }
  for (const row of rowsB) {
    allItems.add(row.KPOSN);
    const list = mapB.get(row.KPOSN);
    if (list) list.push(row);
    else mapB.set(row.KPOSN, [row]);
  }

  const varianceMap: Record<string, boolean> = Object.create(null);
  const severityMap: Record<string, 'red' | 'amber' | 'neutral'> = Object.create(null);
  for (const kposn of allItems) {
    const aligned = alignPricingRows(mapA.get(kposn) ?? [], mapB.get(kposn) ?? []);
    const hasVar = aligned.some((r) => !r.statuses.includes('MATCH'));
    varianceMap[kposn] = hasVar;
    severityMap[kposn] = hasVar
      ? aligned.some((r) => r.primarySeverity === 'red')
        ? 'red'
        : 'amber'
      : 'neutral';
  }

  return { varianceMap, severityMap };
}

/**
 * Pairs identical KPOSN values across A and B to flag items containing any variance.
 */
export function getItemVarianceMap(
  rowsA: PricingRow[],
  rowsB: PricingRow[]
): Record<string, boolean> {
  return getItemDiagnostics(rowsA, rowsB).varianceMap;
}
