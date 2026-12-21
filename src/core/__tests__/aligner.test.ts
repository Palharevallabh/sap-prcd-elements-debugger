import { describe, expect, it } from 'vitest';
import demoData from '../../data/demoData.json';
import { alignPricingRows, getItemVarianceMap } from '../aligner';
import type { PricingRow } from '../types';

function makeRow(overrides: Partial<PricingRow>): PricingRow {
  return {
    KNUMV: '0000000001',
    KPOSN: '000010',
    STUNR: '010',
    ZAEHK: '01',
    KSCHL: 'PR00',
    KAWRT: 100,
    KBETR: 10,
    WAERS: 'EUR',
    KWERT: 1000,
    KINAK: '',
    KSTAT: '',
    ...overrides,
  };
}

describe('alignPricingRows', () => {
  it('pairs duplicate KSCHL rows separately by ascending (STUNR, ZAEHK) order', () => {
    const rowsA = [
      makeRow({ STUNR: '040', ZAEHK: '01', KSCHL: 'ZDIS', KWERT: -200 }),
      makeRow({ STUNR: '020', ZAEHK: '01', KSCHL: 'ZDIS', KWERT: -100 }),
    ];
    const rowsB = [
      makeRow({ STUNR: '020', ZAEHK: '01', KSCHL: 'ZDIS', KWERT: -100 }),
      makeRow({ STUNR: '040', ZAEHK: '01', KSCHL: 'ZDIS', KWERT: -250 }),
      makeRow({ STUNR: '040', ZAEHK: '02', KSCHL: 'ZDIS', KWERT: -50 }),
    ];

    const aligned = alignPricingRows(rowsA, rowsB);
    expect(aligned).toHaveLength(3);
    expect(aligned[0]).toMatchObject({
      kschl: 'ZDIS',
      occurrence: 0,
      statuses: ['MATCH'],
      primarySeverity: 'neutral',
      kwertDelta: 0,
    });
    expect(aligned[1]).toMatchObject({
      kschl: 'ZDIS',
      occurrence: 1,
      statuses: ['VALUE_DIFF'],
      primarySeverity: 'amber',
      kwertDelta: -50,
    });
    expect(aligned[2]).toMatchObject({
      kschl: 'ZDIS',
      occurrence: 2,
      statuses: ['EXTRA_IN_B'],
      primarySeverity: 'red',
      kwertDelta: null,
    });
  });

  it('detects STEP_SHIFT as amber severity', () => {
    const rowsA = [makeRow({ STUNR: '020', ZAEHK: '01', KSCHL: 'K004', KWERT: -50 })];
    const rowsB = [makeRow({ STUNR: '025', ZAEHK: '01', KSCHL: 'K004', KWERT: -50 })];

    const aligned = alignPricingRows(rowsA, rowsB);
    expect(aligned[0]).toMatchObject({
      statuses: ['STEP_SHIFT'],
      primarySeverity: 'amber',
      kwertDelta: 0,
    });
  });

  it('assigns multiple statuses and red severity when KINAK and value both differ', () => {
    const rowsA = [makeRow({ KSCHL: 'ZDIS', KWERT: -300, KINAK: '', STUNR: '030' })];
    const rowsB = [makeRow({ KSCHL: 'ZDIS', KWERT: -150, KINAK: 'A', STUNR: '035' })];

    const aligned = alignPricingRows(rowsA, rowsB);
    expect(aligned[0]?.statuses).toEqual(['STATUS_DIFF', 'VALUE_DIFF', 'STEP_SHIFT']);
    expect(aligned[0]?.primarySeverity).toBe('red');
    expect(aligned[0]?.kwertDelta).toBe(150);
  });

  it('matches exact (STUNR, ZAEHK) before fallback so a missing earlier duplicate does not misalign later ones', () => {
    const rowsA = [
      makeRow({ STUNR: '020', ZAEHK: '01', KSCHL: 'ZDIS', KWERT: -100 }),
      makeRow({ STUNR: '040', ZAEHK: '01', KSCHL: 'ZDIS', KWERT: -200 }),
    ];
    const rowsB = [
      makeRow({ STUNR: '040', ZAEHK: '01', KSCHL: 'ZDIS', KWERT: -200 }),
    ];

    const aligned = alignPricingRows(rowsA, rowsB);
    expect(aligned).toHaveLength(2);
    expect(aligned[0]).toMatchObject({
      kschl: 'ZDIS',
      statuses: ['MISSING_IN_B'],
      primarySeverity: 'red',
      rowA: expect.objectContaining({ STUNR: '020' }),
      rowB: null,
    });
    expect(aligned[1]).toMatchObject({
      kschl: 'ZDIS',
      statuses: ['MATCH'],
      primarySeverity: 'neutral',
      rowA: expect.objectContaining({ STUNR: '040' }),
      rowB: expect.objectContaining({ STUNR: '040' }),
    });
  });

  it('flags KSTAT statistical and KRUEK accrual toggles as STATUS_DIFF with red severity', () => {
    const rowsA = [makeRow({ KSCHL: 'VPRS', KWERT: 600, KSTAT: '' })];
    const rowsB = [makeRow({ KSCHL: 'VPRS', KWERT: 600, KSTAT: 'X' })];

    const aligned = alignPricingRows(rowsA, rowsB);
    expect(aligned[0]?.statuses).toEqual(['STATUS_DIFF']);
    expect(aligned[0]?.primarySeverity).toBe('red');
    expect(aligned[0]?.kwertDelta).toBe(0);

    const accrualAligned = alignPricingRows(
      [makeRow({ KSCHL: 'BO01', KWERT: -50, KRUEK: '' })],
      [makeRow({ KSCHL: 'BO01', KWERT: -50, KRUEK: 'X' })]
    );
    expect(accrualAligned[0]?.statuses).toEqual(['STATUS_DIFF']);
    expect(accrualAligned[0]?.primarySeverity).toBe('red');
  });

  it('produces only ZDIS, KF00, and MWST as variances for demo data', () => {
    const aligned = alignPricingRows(
      demoData.orderA as PricingRow[],
      demoData.orderB as PricingRow[]
    );
    const variances = aligned.filter((r) => !r.statuses.includes('MATCH'));
    expect(variances.map((v) => v.kschl)).toEqual(['ZDIS', 'KF00', 'MWST']);
    expect(variances[0]?.statuses).toEqual(['STATUS_DIFF']);
    expect(variances[1]?.statuses).toEqual(['MISSING_IN_B']);
    expect(variances[2]?.statuses).toEqual(['VALUE_DIFF']);
  });
});

describe('getItemVarianceMap', () => {
  it('flags items with differences when paired by identical KPOSN', () => {
    const rowsA = [
      makeRow({ KPOSN: '000010', KSCHL: 'PR00', KWERT: 100 }),
      makeRow({ KPOSN: '000020', KSCHL: 'PR00', KWERT: 200 }),
    ];
    const rowsB = [
      makeRow({ KPOSN: '000010', KSCHL: 'PR00', KWERT: 100 }),
      makeRow({ KPOSN: '000020', KSCHL: 'PR00', KWERT: 250 }),
    ];

    const map = getItemVarianceMap(rowsA, rowsB);
    expect(map['000010']).toBe(false);
    expect(map['000020']).toBe(true);
  });
});
