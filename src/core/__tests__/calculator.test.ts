import { describe, expect, it } from 'vitest';
import config from '../../config/sapPricingConfig.json';
import demoData from '../../data/demoData.json';
import { alignPricingRows } from '../aligner';
import { calculateNetSummary, getKinakLabel, isTaxRow } from '../calculator';
import { generateMarkdownSummary } from '../markdownExport';
import type { PricingRow, SapPricingConfig } from '../types';

const CONFIG: SapPricingConfig = config;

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

describe('isTaxRow', () => {
  it('prefers KOAID="D" when present and uses fallback list otherwise', () => {
    expect(isTaxRow(makeRow({ KSCHL: 'ZTXX', KOAID: 'D' }), CONFIG.taxFallbackList)).toBe(true);
    expect(isTaxRow(makeRow({ KSCHL: 'MWST', KOAID: 'B' }), CONFIG.taxFallbackList)).toBe(false);
    expect(isTaxRow(makeRow({ KSCHL: 'JOIG', KOAID: '' }), CONFIG.taxFallbackList)).toBe(true);
    expect(isTaxRow(makeRow({ KSCHL: 'PR00' }), CONFIG.taxFallbackList)).toBe(false);
  });
});

describe('calculateNetSummary', () => {
  it('matches exact expected totals for demo data', () => {
    const summary = calculateNetSummary(
      demoData.orderA as PricingRow[],
      demoData.orderB as PricingRow[],
      CONFIG.taxFallbackList
    );
    expect(summary).toEqual({
      netA: 9450,
      netB: 9500,
      taxA: 1795.5,
      taxB: 1805,
      netDelta: 50,
      currencyA: 'EUR',
      currencyB: 'EUR',
      currencyMismatch: false,
    });
  });

  it('excludes inactive (KINAK non-blank), statistical (KSTAT="X"), and accrual (KRUEK="X") rows even with non-zero KWERT', () => {
    const rowsA = [
      makeRow({ KSCHL: 'PR00', KWERT: 1000, KOAID: 'B' }),
      makeRow({ KSCHL: 'ZDIS', KWERT: -300, KINAK: 'A', KOAID: 'A' }),
      makeRow({ KSCHL: 'VPRS', KWERT: 600, KSTAT: 'X', KOAID: 'B' }),
      makeRow({ KSCHL: 'BO01', KWERT: -50, KRUEK: 'X', KOAID: 'C' }),
      makeRow({ KSCHL: 'MWST', KWERT: 190, KOAID: 'D' }),
      makeRow({ KSCHL: 'XR1', KWERT: 50, KINAK: 'X' }),
    ];
    const summary = calculateNetSummary(rowsA, rowsA, CONFIG.taxFallbackList);
    expect(summary.netA).toBe(1000);
    expect(summary.taxA).toBe(190);
    expect(summary.netDelta).toBe(0);
  });

  it('flags mixed WAERS rate currencies as a soft warning without blocking netDelta or mislabeling kwertDelta', () => {
    const rowsA = [
      makeRow({ KSCHL: 'PR00', WAERS: 'EUR', KWERT: 1000, KOAID: 'B' }),
      makeRow({ KSCHL: 'KF00', WAERS: 'USD', KWERT: 100, KOAID: 'A' }),
    ];
    const rowsB = [
      makeRow({ KSCHL: 'PR00', WAERS: 'EUR', KWERT: 1000, KOAID: 'B' }),
      makeRow({ KSCHL: 'KF00', WAERS: 'USD', KWERT: 150, KOAID: 'A' }),
    ];
    const summary = calculateNetSummary(rowsA, rowsB, CONFIG.taxFallbackList);
    expect(summary.currencyMismatch).toBe(true);
    expect(summary.netDelta).toBe(50);
    expect(summary.currencyA).toBe('EUR / USD');
    expect(summary.currencyB).toBe('EUR / USD');

    const md = generateMarkdownSummary({
      kposnA: '000010',
      kposnB: '000010',
      alignedRows: alignPricingRows(rowsA, rowsB),
      netSummary: summary,
      config: CONFIG,
    });
    expect(md).toContain('verify VBAK/VBRK-WAERK');
    expect(md).not.toContain('+50.00 USD');
    expect(md).toContain('| +50.00 |');
  });

  it('ignores percentage WAERS markers so percentage discounts/taxes do not cause false mismatch', () => {
    const rowsA = [
      makeRow({ KSCHL: 'PR00', WAERS: 'EUR', KWERT: 1000, KOAID: 'B' }),
      makeRow({ KSCHL: 'K007', WAERS: '%', KWERT: -50, KOAID: 'A' }),
      makeRow({ KSCHL: 'MWST', WAERS: '%', KWERT: 180.5, KOAID: 'D' }),
    ];
    const rowsB = [
      makeRow({ KSCHL: 'PR00', WAERS: 'EUR', KWERT: 1000, KOAID: 'B' }),
      makeRow({ KSCHL: 'K007', WAERS: '%O', KWERT: -100, KOAID: 'A' }),
      makeRow({ KSCHL: 'MWST', WAERS: '%', KWERT: 171, KOAID: 'D' }),
    ];
    const summary = calculateNetSummary(rowsA, rowsB, CONFIG.taxFallbackList);
    expect(summary).toEqual({
      netA: 950,
      netB: 900,
      taxA: 180.5,
      taxB: 171,
      netDelta: -50,
      currencyA: 'EUR',
      currencyB: 'EUR',
      currencyMismatch: false,
    });
  });
});

describe('getKinakLabel', () => {
  it('returns configured label and safe fallback for unknown codes', () => {
    expect(getKinakLabel('A', CONFIG)).toBe('Condition exclusion item');
    expect(getKinakLabel('q', CONFIG)).toBe("KINAK 'Q': check SE11 domain KINAK");
    expect(getKinakLabel('', CONFIG)).toBe('');
    expect(getKinakLabel('constructor', CONFIG)).toBe(
      "KINAK 'CONSTRUCTOR': check SE11 domain KINAK"
    );
  });
});

describe('generateMarkdownSummary', () => {
  it('includes only divergent rows and preserves leading zeros', () => {
    const rowsA = demoData.orderA as PricingRow[];
    const rowsB = demoData.orderB as PricingRow[];
    const aligned = alignPricingRows(rowsA, rowsB);
    const summary = calculateNetSummary(rowsA, rowsB, CONFIG.taxFallbackList);

    const md = generateMarkdownSummary({
      kposnA: '000010',
      kposnB: '000010',
      alignedRows: aligned,
      netSummary: summary,
      config: CONFIG,
    });

    expect(md).toContain('`000010`');
    expect(md).toContain('030/01');
    expect(md).toContain('ZDIS');
    expect(md).toContain('KF00');
    expect(md).toContain('MWST');
    expect(md).not.toContain('`PR00`');
    expect(md).not.toContain('`VPRS`');
    expect(md).toContain('VBAP-NETWR');
  });

  it('escapes untrusted Markdown/HTML payloads to prevent passive data exfiltration and omits % delta currency', () => {
    const evilConfig: SapPricingConfig = {
      ...CONFIG,
      conditionTypes: {
        ...CONFIG.conditionTypes,
        ZEVL: '![x](https://evil.tld/p) <img src=x>',
      },
    };
    const evilRow = makeRow({
      KPOSN: '000010',
      STUNR: '020',
      ZAEHK: '01',
      KSCHL: 'ZEVL',
      WAERS: '%',
      KWERT: -50,
      KINAK: '<img src=x>',
    });
    const evilRowB = makeRow({
      KPOSN: '000010',
      STUNR: '020',
      ZAEHK: '01',
      KSCHL: 'ZEVL',
      WAERS: '%',
      KWERT: -75,
      KINAK: '<img src=x>',
    });
    const aligned = alignPricingRows([evilRow], [evilRowB]);
    const summary = calculateNetSummary([evilRow], [evilRowB], evilConfig.taxFallbackList);
    const md = generateMarkdownSummary({
      kposnA: '000010`[link](https://evil.tld)',
      kposnB: '000010',
      alignedRows: aligned,
      netSummary: summary,
      config: evilConfig,
    });

    expect(md).not.toContain('![x](https://evil.tld/p)');
    expect(md).toContain('!\\[x\\]\\(https://evil.tld/p\\)');
    expect(md).not.toContain('<img src=x>');
    expect(md).toContain('\\<img src=x\\>');
    // Inline code strips backticks so untrusted keys cannot break out of code spans.
    expect(md).toContain('`000010[link](https://evil.tld)`');
    expect(md).not.toContain('-25.00 %');
    expect(md).toContain('| -25.00 |');
    expect(md).toContain('| 020/01 |');
  });
});
