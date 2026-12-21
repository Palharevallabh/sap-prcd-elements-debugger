import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import rawConfig from '../../config/sapPricingConfig.json';
import { alignPricingRows, getItemDiagnostics } from '../aligner';
import { calculateNetSummary, isTaxRow } from '../calculator';
import { generateMarkdownSummary } from '../markdownExport';
import { parsePricingFile } from '../parser';
import type { PricingRow, SapPricingConfig } from '../types';

const CONFIG: SapPricingConfig = rawConfig;
const DATA_DIR = resolve(process.cwd(), '.local-test-data');

function loadMockFile(filename: string, mimeType: string): File {
  const bytes = readFileSync(resolve(DATA_DIR, filename));
  return new File([bytes], filename, { type: mimeType });
}

function pairExists(fileA: string, fileB: string): boolean {
  return existsSync(resolve(DATA_DIR, fileA)) && existsSync(resolve(DATA_DIR, fileB));
}

function filterItem(rows: PricingRow[], kposn: string): PricingRow[] {
  return rows.filter((r) => r.KPOSN === kposn);
}

describe('Mock PRCD_ELEMENTS scenarios (.local-test-data)', () => {
  describe('Dataset 1: Multi-item EUR variance CSV', () => {
    const fileA = '01_multi_item_A.csv';
    const fileB = '01_multi_item_B.csv';
    const available = pairExists(fileA, fileB);

    it.skipIf(!available)(
      'computes exact totals, diagnostics, duplicate ZDIS split, step shift, and Markdown export',
      async () => {
        const resA = await parsePricingFile(loadMockFile(fileA, 'text/csv'), 'auto');
        const resB = await parsePricingFile(loadMockFile(fileB, 'text/csv'), 'auto');

        expect(resA.warnings).toEqual([]);
        expect(resB.warnings).toEqual([]);
        expect(resA.rows).toHaveLength(13);
        expect(resB.rows).toHaveLength(13);

        // Item diagnostics for ItemSelector dots
        const { varianceMap, severityMap } = getItemDiagnostics(resA.rows, resB.rows);
        expect(varianceMap['000000']).toBe(true);
        expect(severityMap['000000']).toBe('amber');
        expect(varianceMap['000010']).toBe(true);
        expect(severityMap['000010']).toBe('red');
        expect(varianceMap['000020']).toBe(false);
        expect(severityMap['000020']).toBe('neutral');
        expect(varianceMap['000030']).toBe(true);
        expect(severityMap['000030']).toBe('amber');

        // Header item 000000
        const s0 = calculateNetSummary(
          filterItem(resA.rows, '000000'),
          filterItem(resB.rows, '000000'),
          CONFIG.taxFallbackList
        );
        expect(s0).toEqual({
          netA: 120,
          netB: 180,
          taxA: 0,
          taxB: 0,
          netDelta: 60,
          currencyA: 'EUR',
          currencyB: 'EUR',
          currencyMismatch: false,
        });

        // Item 000010: duplicate ZDIS, missing KF00, extra ZSUR, cascading MWST (%), statistical VPRS
        const rows10A = filterItem(resA.rows, '000010');
        const rows10B = filterItem(resB.rows, '000010');
        const aligned10 = alignPricingRows(rows10A, rows10B);
        const s10 = calculateNetSummary(rows10A, rows10B, CONFIG.taxFallbackList);

        expect(s10).toEqual({
          netA: 9350,
          netB: 9475,
          taxA: 1776.5,
          taxB: 1800.25,
          netDelta: 125,
          currencyA: 'EUR',
          currencyB: 'EUR',
          currencyMismatch: false,
        });

        const zdisRows = aligned10.filter((r) => r.kschl === 'ZDIS');
        expect(zdisRows).toHaveLength(2);
        expect(zdisRows[0]).toMatchObject({
          occurrence: 0,
          statuses: ['STATUS_DIFF'],
          primarySeverity: 'red',
          kwertDelta: 0,
        });
        expect(zdisRows[1]).toMatchObject({
          occurrence: 1,
          statuses: ['MATCH'],
          primarySeverity: 'neutral',
          kwertDelta: 0,
        });

        expect(aligned10.find((r) => r.kschl === 'KF00')?.statuses).toEqual(['MISSING_IN_B']);
        expect(aligned10.find((r) => r.kschl === 'ZSUR')?.statuses).toEqual(['EXTRA_IN_B']);
        expect(aligned10.find((r) => r.kschl === 'PR00')?.statuses).toEqual(['MATCH']);
        expect(aligned10.find((r) => r.kschl === 'VPRS')?.statuses).toEqual(['MATCH']);

        // Generated Markdown preserves leading zeros and excludes matching rows
        const md = generateMarkdownSummary({
          kposnA: '000010',
          kposnB: '000010',
          alignedRows: aligned10,
          netSummary: s10,
          config: CONFIG,
        });
        expect(md).toContain('`000010`');
        expect(md).toContain('030/01');
        expect(md).toContain('ZDIS');
        expect(md).toContain('KF00');
        expect(md).toContain('ZSUR');
        expect(md).toContain('MWST');
        expect(md).not.toContain('`PR00`');
        expect(md).not.toContain('`VPRS`');
        expect(md).not.toContain('Currency Mismatch');

        // Item 000020: exact match
        const s20 = calculateNetSummary(
          filterItem(resA.rows, '000020'),
          filterItem(resB.rows, '000020'),
          CONFIG.taxFallbackList
        );
        expect(s20).toEqual({
          netA: 2000,
          netB: 2000,
          taxA: 380,
          taxB: 380,
          netDelta: 0,
          currencyA: 'EUR',
          currencyB: 'EUR',
          currencyMismatch: false,
        });

        // Item 000030: K004 STEP_SHIFT (020/01 -> 025/01) + VALUE_DIFF (-200 -> -250)
        const rows30A = filterItem(resA.rows, '000030');
        const rows30B = filterItem(resB.rows, '000030');
        const aligned30 = alignPricingRows(rows30A, rows30B);
        const k004 = aligned30.find((r) => r.kschl === 'K004');
        expect(k004?.statuses).toContain('STEP_SHIFT');
        expect(k004?.statuses).toContain('VALUE_DIFF');
        expect(k004?.rowA?.STUNR).toBe('020');
        expect(k004?.rowB?.STUNR).toBe('025');
        expect(k004?.rowA?.KWERT).toBe(-200);
        expect(k004?.rowB?.KWERT).toBe(-250);
        expect(k004?.kwertDelta).toBe(-50);

        const s30 = calculateNetSummary(rows30A, rows30B, CONFIG.taxFallbackList);
        expect(s30).toEqual({
          netA: 2800,
          netB: 2750,
          taxA: 532,
          taxB: 522.5,
          netDelta: -50,
          currencyA: 'EUR',
          currencyB: 'EUR',
          currencyMismatch: false,
        });
      }
    );
  });

  describe('Dataset 2: SE16N pipe-delimited EU export', () => {
    const fileA = '02_se16n_eu_pipe_A.txt';
    const fileB = '02_se16n_eu_pipe_B.txt';
    const available = pairExists(fileA, fileB);

    it.skipIf(!available)(
      'flags ambiguous 10,000 in auto mode, resolves cleanly in EU mode, and computes exact EUR totals',
      async () => {
        const autoA = await parsePricingFile(loadMockFile(fileA, 'text/plain'), 'auto');
        const autoB = await parsePricingFile(loadMockFile(fileB, 'text/plain'), 'auto');

        expect(autoA.ambiguousSamples).toContain('10,000');
        expect(autoB.ambiguousSamples).toContain('10,000');
        expect(autoA.warnings.some((w) => w.includes('Ambiguous number format'))).toBe(true);
        expect(autoB.warnings.some((w) => w.includes('Ambiguous number format'))).toBe(true);

        const euA = await parsePricingFile(loadMockFile(fileA, 'text/plain'), 'eu');
        const euB = await parsePricingFile(loadMockFile(fileB, 'text/plain'), 'eu');

        expect(euA.warnings).toEqual([]);
        expect(euB.warnings).toEqual([]);
        expect(euA.ambiguousSamples).toEqual([]);
        expect(euB.ambiguousSamples).toEqual([]);

        const pr00A = euA.rows.find((r) => r.KSCHL === 'PR00');
        expect(pr00A?.KAWRT).toBe(10);
        expect(pr00A?.KOAID).toBeUndefined();

        const mwstA = euA.rows.find((r) => r.KSCHL === 'MWST');
        expect(mwstA && isTaxRow(mwstA, CONFIG.taxFallbackList)).toBe(true);

        const aligned = alignPricingRows(euA.rows, euB.rows);
        expect(aligned.find((r) => r.kschl === 'K007')?.statuses).toEqual(['STATUS_DIFF']);
        expect(aligned.find((r) => r.kschl === 'PR00')?.statuses).toEqual(['MATCH']);

        const summary = calculateNetSummary(euA.rows, euB.rows, CONFIG.taxFallbackList);
        expect(summary).toEqual({
          netA: 11250,
          netB: 12500,
          taxA: 2137.5,
          taxB: 2375,
          netDelta: 1250,
          currencyA: 'EUR',
          currencyB: 'EUR',
          currencyMismatch: false,
        });

        const md = generateMarkdownSummary({
          kposnA: '000010',
          kposnB: '000010',
          alignedRows: aligned,
          netSummary: summary,
          config: CONFIG,
        });
        expect(md).toContain('`000010`');
        expect(md).toContain('K007');
        expect(md).toContain('MWST');
        expect(md).not.toContain('`PR00`');
        expect(md).not.toContain('Currency Mismatch');
      }
    );
  });

  describe('Dataset 3: Indian GST intrastate vs interstate CSV', () => {
    const fileA = '03_india_gst_A.csv';
    const fileB = '03_india_gst_B.csv';
    const available = pairExists(fileA, fileB);

    it.skipIf(!available)(
      'uses JOCG/JOSG/JOIG tax fallback without KOAID, excludes KINAK=M, and computes exact INR totals',
      async () => {
        const resA = await parsePricingFile(loadMockFile(fileA, 'text/csv'), 'auto');
        const resB = await parsePricingFile(loadMockFile(fileB, 'text/csv'), 'auto');

        expect(resA.warnings).toEqual([]);
        expect(resB.warnings).toEqual([]);
        expect(resA.rows.every((r) => r.KOAID === undefined)).toBe(true);
        expect(resB.rows.every((r) => r.KOAID === undefined)).toBe(true);

        const jocg = resA.rows.find((r) => r.KSCHL === 'JOCG');
        const josg = resA.rows.find((r) => r.KSCHL === 'JOSG');
        const joig = resB.rows.find((r) => r.KSCHL === 'JOIG');
        expect(jocg && isTaxRow(jocg, CONFIG.taxFallbackList)).toBe(true);
        expect(josg && isTaxRow(josg, CONFIG.taxFallbackList)).toBe(true);
        expect(joig && isTaxRow(joig, CONFIG.taxFallbackList)).toBe(true);

        const aligned = alignPricingRows(resA.rows, resB.rows);
        expect(aligned.find((r) => r.kschl === 'K004')?.statuses).toEqual(['STATUS_DIFF']);
        expect(aligned.find((r) => r.kschl === 'JOCG')?.statuses).toEqual(['MISSING_IN_B']);
        expect(aligned.find((r) => r.kschl === 'JOSG')?.statuses).toEqual(['MISSING_IN_B']);
        expect(aligned.find((r) => r.kschl === 'JOIG')?.statuses).toEqual(['EXTRA_IN_B']);
        expect(aligned.find((r) => r.kschl === 'PR00')?.statuses).toEqual(['MATCH']);

        const summary = calculateNetSummary(resA.rows, resB.rows, CONFIG.taxFallbackList);
        expect(summary).toEqual({
          netA: 95000,
          netB: 100000,
          taxA: 17100,
          taxB: 18000,
          netDelta: 5000,
          currencyA: 'INR',
          currencyB: 'INR',
          currencyMismatch: false,
        });

        const md = generateMarkdownSummary({
          kposnA: '000010',
          kposnB: '000010',
          alignedRows: aligned,
          netSummary: summary,
          config: CONFIG,
        });
        expect(md).toContain('`000010`');
        expect(md).toContain('K004');
        expect(md).toContain('JOCG');
        expect(md).toContain('JOSG');
        expect(md).toContain('JOIG');
        expect(md).not.toContain('`PR00`');
        expect(md).not.toContain('Currency Mismatch');
      }
    );
  });
});
