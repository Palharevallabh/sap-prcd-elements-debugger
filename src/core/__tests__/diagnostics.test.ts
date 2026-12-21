import { describe, expect, it } from 'vitest';
import config from '../../config/sapPricingConfig.json';
import demoData from '../../data/demoData.json';
import { alignPricingRows } from '../aligner';
import { calculateNetSummary, roundMoney } from '../calculator';
import { buildNetWaterfall, classifyRootCauses } from '../diagnostics';
import type { NetSummary, PricingRow, SapPricingConfig } from '../types';

const CONFIG: SapPricingConfig = config;

function makeRow(overrides: Partial<PricingRow>): PricingRow {
  return {
    KNUMV: '0000000001',
    KPOSN: '000010',
    STUNR: '010',
    ZAEHK: '01',
    KSCHL: 'PR00',
    KAWRT: 10,
    KBETR: 100,
    WAERS: 'EUR',
    KWERT: 1000,
    KINAK: '',
    KSTAT: '',
    KOAID: 'B',
    ...overrides,
  };
}

describe('buildNetWaterfall & classifyRootCauses', () => {
  it('reconciles demo data and separates primary drivers from cascading MWST', () => {
    const rowsA = demoData.orderA as PricingRow[];
    const rowsB = demoData.orderB as PricingRow[];
    const aligned = alignPricingRows(rowsA, rowsB);
    const summary = calculateNetSummary(rowsA, rowsB, CONFIG.taxFallbackList);

    const wf = buildNetWaterfall(aligned, summary, CONFIG.taxFallbackList);
    expect(wf.available).toBe(true);
    expect(wf.reconciled).toBe(true);
    expect(wf.netA).toBe(9450);
    expect(wf.netB).toBe(9500);
    expect(wf.netDelta).toBe(50);
    expect(wf.bars.map((b) => ({ kschl: b.kschl, impact: b.impact, reason: b.reason }))).toEqual([
      { kschl: 'ZDIS', impact: 300, reason: 'Inactive' },
      { kschl: 'KF00', impact: -250, reason: 'Missing' },
    ]);

    const rc = classifyRootCauses(aligned, CONFIG.taxFallbackList);
    expect(rc.primary.map((p) => p.kschl)).toEqual(['ZDIS', 'KF00']);
    expect(rc.cascading.map((c) => c.kschl)).toEqual(['MWST']);
    expect(rc.cascadingIds.has(rc.cascading[0]!.id)).toBe(true);
  });

  it('classifies PR00 qty_change (base changed, rate unchanged) as primary, not cascading', () => {
    const rowsA = [makeRow({ KSCHL: 'PR00', KAWRT: 10, KBETR: 100, KWERT: 1000 })];
    const rowsB = [makeRow({ KSCHL: 'PR00', KAWRT: 12, KBETR: 100, KWERT: 1200 })];
    const rc = classifyRootCauses(alignPricingRows(rowsA, rowsB), CONFIG.taxFallbackList);
    expect(rc.primary.map((p) => p.kschl)).toEqual(['PR00']);
    expect(rc.cascading).toEqual([]);
  });

  it('classifies kwert_only override (base and rate unchanged) as primary, not cascading', () => {
    const rowsA = [makeRow({ KSCHL: 'KF00', STUNR: '040', KAWRT: 10, KBETR: 25, KWERT: 250, KOAID: 'A' })];
    const rowsB = [makeRow({ KSCHL: 'KF00', STUNR: '040', KAWRT: 10, KBETR: 25, KWERT: 255, KOAID: 'A' })];
    const rc = classifyRootCauses(alignPricingRows(rowsA, rowsB), CONFIG.taxFallbackList);
    expect(rc.primary.map((p) => p.kschl)).toEqual(['KF00']);
    expect(rc.cascading).toEqual([]);
  });

  it('reconciles STATUS_DIFF flips across KINAK, KSTAT, and KRUEK using effective net impact', () => {
    const rowsA = [
      makeRow({ KSCHL: 'PR00', STUNR: '010', KWERT: 1000 }),
      makeRow({ KSCHL: 'ZDIS', STUNR: '020', KWERT: -100, KINAK: '', KOAID: 'A' }),
      makeRow({ KSCHL: 'VPRS', STUNR: '030', KWERT: 500, KSTAT: 'X', KOAID: 'B' }),
      makeRow({ KSCHL: 'RES1', STUNR: '040', KWERT: -40, KRUEK: 'X', KOAID: 'A' }),
    ];
    const rowsB = [
      makeRow({ KSCHL: 'PR00', STUNR: '010', KWERT: 1000 }),
      makeRow({ KSCHL: 'ZDIS', STUNR: '020', KWERT: -100, KINAK: 'A', KOAID: 'A' }),
      makeRow({ KSCHL: 'VPRS', STUNR: '030', KWERT: 500, KSTAT: '', KOAID: 'B' }),
      makeRow({ KSCHL: 'RES1', STUNR: '040', KWERT: -40, KRUEK: '', KOAID: 'A' }),
    ];
    const aligned = alignPricingRows(rowsA, rowsB);
    const summary = calculateNetSummary(rowsA, rowsB, CONFIG.taxFallbackList);
    const wf = buildNetWaterfall(aligned, summary, CONFIG.taxFallbackList);

    expect(wf.reconciled).toBe(true);
    expect(wf.netA).toBe(900);
    expect(wf.netB).toBe(1460);
    expect(wf.netDelta).toBe(560);
    expect(wf.bars.map((b) => ({ kschl: b.kschl, reason: b.reason, impact: b.impact }))).toEqual([
      { kschl: 'VPRS', reason: 'Statistical', impact: 500 },
      { kschl: 'ZDIS', reason: 'Inactive', impact: 100 },
      { kschl: 'RES1', reason: 'Accrual', impact: -40 },
    ]);
  });

  it('buckets drivers beyond maxDrivers into Other (N) and reconciles exactly', () => {
    const rowsA = [makeRow({ KSCHL: 'PR00', STUNR: '010', KWERT: 1000 })];
    const rowsB = [makeRow({ KSCHL: 'PR00', STUNR: '010', KWERT: 1000 })];
    const codes = ['ZD01', 'ZD02', 'ZD03', 'ZD04', 'ZD05', 'ZD06', 'ZD07', 'ZD08'];
    codes.forEach((kschl, i) => {
      const stunr = String(20 + i * 10).padStart(3, '0');
      rowsA.push(makeRow({ KSCHL: kschl, STUNR: stunr, KWERT: 0, KOAID: 'A' }));
      rowsB.push(makeRow({ KSCHL: kschl, STUNR: stunr, KWERT: (8 - i) * 10, KOAID: 'A' }));
    });
    const aligned = alignPricingRows(rowsA, rowsB);
    const summary = calculateNetSummary(rowsA, rowsB, CONFIG.taxFallbackList);
    const wf = buildNetWaterfall(aligned, summary, CONFIG.taxFallbackList, 6);

    expect(wf.available).toBe(true);
    expect(wf.reconciled).toBe(true);
    expect(wf.bars).toHaveLength(7);
    expect(wf.bars[6]).toMatchObject({ label: 'Other (2)', reason: 'Other', impact: 30, count: 2 });
    const barSum = roundMoney(wf.bars.reduce((s, b) => s + b.impact, 0));
    expect(barSum).toBe(wf.netDelta);
    expect(roundMoney(wf.netA + barSum)).toBe(wf.netB);
  });

  it('returns available: false when netDelta is null (disjoint currencies)', () => {
    const summary: NetSummary = {
      netA: 1000,
      netB: 1000,
      taxA: 0,
      taxB: 0,
      netDelta: null,
      currencyA: 'EUR',
      currencyB: 'USD',
      currencyMismatch: true,
    };
    const wf = buildNetWaterfall([], summary, CONFIG.taxFallbackList);
    expect(wf.available).toBe(false);
    expect(wf.reason).toBe('disjoint-currency');
    expect(wf.bars).toEqual([]);
  });

  it('surfaces offsetting drivers when netDelta is 0.00', () => {
    const rowsA = [
      makeRow({ KSCHL: 'PR00', STUNR: '010', KWERT: 1000 }),
      makeRow({ KSCHL: 'ZDIS', STUNR: '020', KWERT: -100, KOAID: 'A' }),
      makeRow({ KSCHL: 'KF00', STUNR: '030', KWERT: 100, KOAID: 'A' }),
    ];
    const rowsB = [
      makeRow({ KSCHL: 'PR00', STUNR: '010', KWERT: 1000 }),
      makeRow({ KSCHL: 'ZDIS', STUNR: '020', KWERT: 0, KOAID: 'A' }),
      makeRow({ KSCHL: 'KF00', STUNR: '030', KWERT: 0, KOAID: 'A' }),
    ];
    const wf = buildNetWaterfall(
      alignPricingRows(rowsA, rowsB),
      calculateNetSummary(rowsA, rowsB, CONFIG.taxFallbackList),
      CONFIG.taxFallbackList
    );
    expect(wf.reconciled).toBe(true);
    expect(wf.netDelta).toBe(0);
    expect(wf.bars).toHaveLength(2);
    expect(wf.bars[0]?.impact).toBe(100);
    expect(wf.bars[1]?.impact).toBe(-100);
  });

  it('promotes cascading-only divergent rows to primary as a safeguard', () => {
    const rowsA = [makeRow({ KSCHL: 'MWST', STUNR: '050', KAWRT: 1000, KBETR: 19, WAERS: '%', KWERT: 190, KOAID: 'D' })];
    const rowsB = [makeRow({ KSCHL: 'MWST', STUNR: '050', KAWRT: 1100, KBETR: 19, WAERS: '%', KWERT: 209, KOAID: 'D' })];
    const rc = classifyRootCauses(alignPricingRows(rowsA, rowsB), CONFIG.taxFallbackList);
    expect(rc.primary.map((p) => p.kschl)).toEqual(['MWST']);
    expect(rc.cascading).toEqual([]);
  });
});
