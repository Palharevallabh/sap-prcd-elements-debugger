import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { parsePricingFile, parseRawMatrix, parseSapNumber } from '../parser';

describe('parseSapNumber', () => {
  it('handles trailing minus in US and EU formats', () => {
    expect(parseSapNumber('500.00-', 'auto')).toEqual({ value: -500, ambiguous: false });
    expect(parseSapNumber('1.234,56-', 'eu')).toEqual({ value: -1234.56, ambiguous: false });
    expect(parseSapNumber('1.234,56-', 'auto')).toEqual({ value: -1234.56, ambiguous: false });
    expect(parseSapNumber('1,234.56-', 'us')).toEqual({ value: -1234.56, ambiguous: false });
  });

  it('parses unambiguous US and EU formats', () => {
    expect(parseSapNumber('1,234.56', 'auto')).toEqual({ value: 1234.56, ambiguous: false });
    expect(parseSapNumber('1.234,56', 'auto')).toEqual({ value: 1234.56, ambiguous: false });
    expect(parseSapNumber('1,234,567', 'auto')).toEqual({ value: 1234567, ambiguous: false });
    expect(parseSapNumber('1.234.567', 'auto')).toEqual({ value: 1234567, ambiguous: false });
    expect(parseSapNumber('1 234,56', 'eu')).toEqual({ value: 1234.56, ambiguous: false });
    expect(parseSapNumber('12,50', 'auto')).toEqual({ value: 12.5, ambiguous: false });
    expect(parseSapNumber('0,500', 'auto')).toEqual({ value: 0.5, ambiguous: false });
  });

  it('flags ambiguous values like 1,500 and 1.500 in auto mode and resolves in US/EU', () => {
    expect(parseSapNumber('1,500', 'auto')).toEqual({ value: 1500, ambiguous: true });
    expect(parseSapNumber('1,500', 'us')).toEqual({ value: 1500, ambiguous: false });
    expect(parseSapNumber('1,500', 'eu')).toEqual({ value: 1.5, ambiguous: false });

    expect(parseSapNumber('1.500', 'auto')).toEqual({ value: 1.5, ambiguous: true });
    expect(parseSapNumber('1.500', 'us')).toEqual({ value: 1.5, ambiguous: false });
    expect(parseSapNumber('1.500', 'eu')).toEqual({ value: 1500, ambiguous: false });

    expect(parseSapNumber('1.500-', 'auto')).toEqual({ value: -1.5, ambiguous: true });
    expect(parseSapNumber('1.500-', 'eu')).toEqual({ value: -1500, ambiguous: false });
  });

  it('handles blanks, numbers, and invalid strings safely', () => {
    expect(parseSapNumber(null, 'auto')).toEqual({ value: null, ambiguous: false });
    expect(parseSapNumber(undefined, 'auto')).toEqual({ value: null, ambiguous: false });
    expect(parseSapNumber('', 'auto')).toEqual({ value: null, ambiguous: false });
    expect(parseSapNumber(-0, 'auto')).toEqual({ value: 0, ambiguous: false });
    expect(parseSapNumber('N/A', 'auto')).toEqual({ value: null, ambiguous: false });
    expect(parseSapNumber('-500-', 'auto')).toEqual({ value: null, ambiguous: false });
  });
});

describe('parsePricingFile & parseRawMatrix', () => {
  it('preserves leading zeros on KNUMV, KPOSN, STUNR, ZAEHK and optional KRUEK from CSV', async () => {
    const csv = [
      'KNUMV,KPOSN,STUNR,ZAEHK,KSCHL,KAWRT,KBETR,WAERS,KWERT,KINAK,KSTAT,KRUEK',
      '0000012345,000010,010,01,pr00,10,1000.00,eur,10000.00,,,',
      '0000012345,000000,020,02,zdis,10000.00,5.00-,%,500.00-,a,,x',
    ].join('\n');
    const file = new File([csv], 'orderA.csv', { type: 'text/csv' });

    const result = await parsePricingFile(file, 'auto');
    expect(result.warnings).toEqual([]);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toMatchObject({
      KNUMV: '0000012345',
      KPOSN: '000010',
      STUNR: '010',
      ZAEHK: '01',
      KSCHL: 'PR00',
      WAERS: 'EUR',
      KWERT: 10000,
      KRUEK: '',
    });
    expect(result.rows[0]?.KOAID).toBeUndefined();
    expect(result.rows[0]?.KVSL1).toBeUndefined();
    expect(result.rows[1]).toMatchObject({
      KPOSN: '000000',
      STUNR: '020',
      ZAEHK: '02',
      KSCHL: 'ZDIS',
      KBETR: -5,
      WAERS: '%',
      KWERT: -500,
      KINAK: 'A',
      KRUEK: 'X',
    });
  });

  it('handles missing optional columns and English SE16N headers', () => {
    const headers = ['Item', 'Step', 'Counter', 'Condition Type', 'Condition Value', 'Currency'];
    const data = [['000020', '030', '01', 'mwst', '1,500', 'EUR']];
    const result = parseRawMatrix(headers, data, 'auto');

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.KPOSN).toBe('000020');
    expect(result.rows[0]?.STUNR).toBe('030');
    expect(result.rows[0]?.ZAEHK).toBe('01');
    expect(result.rows[0]?.KSCHL).toBe('MWST');
    expect(result.rows[0]?.KWERT).toBe(1500);
    expect(result.ambiguousSamples).toContain('1,500');
    expect(result.warnings.some((w) => w.includes('Ambiguous number format'))).toBe(true);

    const euResult = parseRawMatrix(headers, data, 'eu');
    expect(euResult.rows[0]?.KWERT).toBe(1.5);
    expect(euResult.ambiguousSamples).toEqual([]);
  });

  it('preserves leading zeros from XLSX text cells', async () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ['KPOSN', 'STUNR', 'ZAEHK', 'KSCHL', 'KWERT', 'WAERS'],
      ['000010', '010', '01', 'PR00', '1.234,56-', 'EUR'],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'PRCD_ELEMENTS');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const file = new File([buf], 'export.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    const result = await parsePricingFile(file, 'eu');
    expect(result.rows[0]).toMatchObject({
      KPOSN: '000010',
      STUNR: '010',
      ZAEHK: '01',
      KSCHL: 'PR00',
      KWERT: -1234.56,
    });
  });

  it('parses SE16N pipe-delimited Local File exports with banner and separator rows', async () => {
    const txt = [
      'Table: PRCD_ELEMENTS',
      'Displayed Fields: 7',
      '---------------------------------------------------------------',
      '|KNUMV     |KPOSN |STUNR|ZAEHK|KSCHL|KWERT   |WAERS|',
      '---------------------------------------------------------------',
      '|0000012345|000010|010  |01   |PR00 |1000.00 |EUR  |',
      '|0000012345|000010|020  |01   |MWST |190.00  |%    |',
      '---------------------------------------------------------------',
    ].join('\n');
    const file = new File([txt], 'se16n_pipe.txt', { type: 'text/plain' });

    const result = await parsePricingFile(file, 'auto');
    expect(result.warnings).toEqual([]);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toMatchObject({
      KNUMV: '0000012345',
      KPOSN: '000010',
      KSCHL: 'PR00',
      KWERT: 1000,
      WAERS: 'EUR',
    });
    expect(result.rows[1]).toMatchObject({
      KSCHL: 'MWST',
      KWERT: 190,
      WAERS: '%',
    });
  });

  it('decodes UTF-16LE SAP GUI Unicode tab-separated exports', async () => {
    const content = [
      'KNUMV\tKPOSN\tSTUNR\tZAEHK\tKSCHL\tKWERT\tWAERS',
      '0000099999\t000010\t010\t01\tPR00\t250.50-\tEUR',
    ].join('\n');
    const bytes = new Uint8Array(2 + content.length * 2);
    bytes[0] = 0xff;
    bytes[1] = 0xfe;
    for (let i = 0; i < content.length; i++) {
      const code = content.charCodeAt(i);
      bytes[2 + i * 2] = code & 0xff;
      bytes[2 + i * 2 + 1] = code >> 8;
    }
    const file = new File([bytes], 'unicode_export.txt', { type: 'text/plain' });

    const result = await parsePricingFile(file, 'auto');
    expect(result.warnings).toEqual([]);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      KNUMV: '0000099999',
      KPOSN: '000010',
      KSCHL: 'PR00',
      KWERT: -250.5,
      WAERS: 'EUR',
    });
  });

  it('warns when multiple KNUMV values appear in one export and lists detected headers when core columns are missing', () => {
    const multi = parseRawMatrix(
      ['KNUMV', 'KPOSN', 'KSCHL', 'KWERT'],
      [
        ['0000010001', '000010', 'PR00', '100'],
        ['0000010002', '000010', 'PR00', '120'],
      ],
      'auto'
    );
    expect(multi.warnings.some((w) => w.includes('Multiple KNUMV'))).toBe(true);

    const missing = parseRawMatrix(['FOO_COL', 'BAR_COL'], [['x', 'y']], 'auto');
    expect(missing.warnings[0]).toContain('Detected headers: FOO_COL, BAR_COL');
  });

  it('falls back to TSV parsing when an .xls file is actually SAP plain text and rejects binary garbage', async () => {
    const tsv = 'KPOSN\tSTUNR\tZAEHK\tKSCHL\tKWERT\tWAERS\n000010\t010\t01\tPR00\t500.00\tEUR';
    const fakeXls = new File([tsv], 'sap_export.xls', { type: 'application/vnd.ms-excel' });
    const parsed = await parsePricingFile(fakeXls, 'auto');
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]).toMatchObject({ KPOSN: '000010', KSCHL: 'PR00', KWERT: 500 });

    const garbage = new File([new Uint8Array([0x01, 0x00, 0x02, 0x00, 0xff])], 'bad.xlsx');
    await expect(parsePricingFile(garbage, 'auto')).rejects.toThrow('Unrecognized binary file format');
  });
});
