import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import type { NumberLocale, ParseResult, PricingRow } from './types';

const MAX_FILE_BYTES = 25 * 1024 * 1024; // 25 MB client-side safety guard
const MAX_SHEET_ROWS = 200_000;
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const WORKER_TIMEOUT_MS = 15_000;

// SE16N export column aliases (technical names and English field labels).
const HEADER_ALIASES: Record<keyof PricingRow, string[]> = {
  KNUMV: [
    'KNUMV',
    'DOC COND',
    'DOC CONDITION',
    'DOCUMENT CONDITION',
    'NUMBER OF THE DOCUMENT CONDITION',
    'COND DOC NO',
    'CONDITION DOCUMENT',
  ],
  KPOSN: [
    'KPOSN',
    'ITEM',
    'ITEM NO',
    'ITEM NUMBER',
    'CONDITION ITEM',
    'ITEM NUMBER OF THE SD DOCUMENT',
  ],
  STUNR: ['STUNR', 'STEP', 'STEP NO', 'STEP NUMBER'],
  ZAEHK: ['ZAEHK', 'CNTR', 'COUNTER', 'CONDITION COUNTER', 'COND COUNTER'],
  KSCHL: ['KSCHL', 'CTYP', 'CTYPE', 'CNDTY', 'CND TY', 'COND TYPE', 'CONDITION TYPE'],
  KAWRT: [
    'KAWRT',
    'COND BASE VALUE',
    'CONDITION BASE VALUE',
    'CONDITION BASE',
    'COND BASE',
    'BASE VALUE',
  ],
  KBETR: ['KBETR', 'AMOUNT', 'RATE', 'CONDITION RATE', 'COND RATE', 'RATE AMOUNT'],
  WAERS: [
    'WAERS',
    'CURRENCY',
    'CURR',
    'CRC',
    'CRCY',
    'CONDITION CURRENCY',
    'DOC CURRENCY',
    'DOCUMENT CURRENCY',
  ],
  KWERT: ['KWERT', 'CONDITION VALUE', 'COND VALUE', 'VALUE'],
  KINAK: [
    'KINAK',
    'INACT',
    'INACTIVE',
    'INACTIVE FLAG',
    'REASON FOR INACTIVITY',
    'CONDITION IS INACTIVE',
  ],
  KSTAT: [
    'KSTAT',
    'STAT',
    'STATISTICAL',
    'STATISTICAL FLAG',
    'CONDITION IS STATISTICAL',
  ],
  KRUEK: [
    'KRUEK',
    'ACCRUAL',
    'ACCRUALS',
    'ACCRUAL FLAG',
    'CONDITION IS FOR ACCRUAL',
  ],
  KOAID: ['KOAID', 'COND CLASS', 'CONDITION CLASS', 'CLASS'],
  KVSL1: ['KVSL1', 'ACCOUNT KEY', 'ACCT KEY', 'ACC KEY', 'ACTKY'],
};

const ALIAS_MAP = new Map<string, keyof PricingRow>();
for (const field of Object.keys(HEADER_ALIASES) as (keyof PricingRow)[]) {
  for (const alias of HEADER_ALIASES[field]) {
    ALIAS_MAP.set(alias, field);
  }
}

const AMBIGUOUS_GROUP_RE = /^[1-9]\d{0,2}$/;
const SPACE_GROUP_RE = /^\d{1,3}(?:[\s\u00A0\u202F]\d{3})+(?:[.,]\d+)?$/;
const SEPARATOR_CELL_RE = /^[-+|=:\s]+$/;
const MAX_HEADER_SCAN_ROWS = 20;

function isSeparatorRow(row: unknown[]): boolean {
  let hasContent = false;
  for (const cell of row) {
    const s = String(cell ?? '').trim();
    if (s === '') continue;
    hasContent = true;
    if (!SEPARATOR_CELL_RE.test(s)) return false;
  }
  return hasContent;
}

/**
 * Finds the SE16N header row even when title/filter banner lines precede it.
 * Falls back to 0 so missing-column warnings still report cleanly.
 */
export function findHeaderRowIndex(matrix: unknown[][]): number {
  const limit = Math.min(matrix.length, MAX_HEADER_SCAN_ROWS);
  for (let r = 0; r < limit; r++) {
    const row = matrix[r];
    if (!Array.isArray(row) || isSeparatorRow(row)) continue;
    const matched = new Set<keyof PricingRow>();
    for (const cell of row) {
      const mapped = ALIAS_MAP.get(normalizeHeader(cell));
      if (mapped) matched.add(mapped);
    }
    if (matched.has('KSCHL') && matched.size >= 2) {
      return r;
    }
  }
  return 0;
}

function hasUtf16Bom(bytes: Uint8Array): boolean {
  if (bytes.length < 2) return false;
  return (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
}

function detectBinaryExcelFormat(bytes: Uint8Array): 'xlsx' | 'xls' | null {
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  ) {
    return 'xlsx';
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0 &&
    bytes[4] === 0xa1 &&
    bytes[5] === 0xb1 &&
    bytes[6] === 0x1a &&
    bytes[7] === 0xe1
  ) {
    return 'xls';
  }
  return null;
}

function looksLikeBinaryGarbage(bytes: Uint8Array): boolean {
  if (hasUtf16Bom(bytes)) return false;
  const sampleLen = Math.min(bytes.length, 4096);
  for (let i = 0; i < sampleLen; i++) {
    if (bytes[i] === 0x00) return true;
  }
  return false;
}

function decodeTextBuffer(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes);
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function detectPipeDelimiter(text: string): '|' | undefined {
  const lines = text.split(/\r?\n/, 25);
  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith('|') && line.endsWith('|') && (line.match(/\|/g)?.length ?? 0) >= 3) {
      return '|';
    }
  }
  return undefined;
}

function normalizeHeader(raw: unknown): string {
  return String(raw ?? '')
    .replace(/^\uFEFF/, '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

function preserveKeyString(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  return String(raw).trim();
}

/**
 * Parses SAP-formatted numeric strings with trailing minus and locale separators.
 * Never blindly strips separators; flags ambiguous patterns like "1,500" or "1.500" in auto mode.
 */
export function parseSapNumber(
  raw: string | number | null | undefined,
  locale: NumberLocale = 'auto'
): { value: number | null; ambiguous: boolean } {
  if (raw === null || raw === undefined) {
    return { value: null, ambiguous: false };
  }

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return { value: null, ambiguous: false };
    return { value: raw === 0 ? 0 : raw, ambiguous: false };
  }

  let s = raw.trim();
  if (s === '') return { value: null, ambiguous: false };

  let sign = 1;
  const hasLeadingSign = s.startsWith('-') || s.startsWith('+');
  const hasTrailingSign = s.endsWith('-') || s.endsWith('+');

  if (hasLeadingSign && hasTrailingSign) {
    return { value: null, ambiguous: false };
  }

  if (hasLeadingSign) {
    if (s.startsWith('-')) sign = -1;
    s = s.slice(1).trim();
  } else if (hasTrailingSign) {
    if (s.endsWith('-')) sign = -1;
    s = s.slice(0, -1).trim();
  }

  if (s === '') return { value: null, ambiguous: false };

  // Strip whitespace only when it strictly matches thousands-separator grouping.
  if (SPACE_GROUP_RE.test(s)) {
    s = s.replace(/[\s\u00A0\u202F]/g, '');
  }

  if (!/^(?:\d+(?:[.,]\d+)*|[.,]\d+)$/.test(s)) {
    return { value: null, ambiguous: false };
  }

  const commas = (s.match(/,/g) ?? []).length;
  const dots = (s.match(/\./g) ?? []).length;

  const finalize = (normalized: string, ambiguous: boolean) => {
    const parsed = Number(normalized);
    if (!Number.isFinite(parsed)) return { value: null, ambiguous: false };
    const signed = parsed * sign;
    return { value: signed === 0 ? 0 : signed, ambiguous };
  };

  // Plain integer
  if (commas === 0 && dots === 0) {
    return finalize(s, false);
  }

  // Both separators present: last separator is unambiguously the decimal mark.
  if (commas > 0 && dots > 0) {
    const lastComma = s.lastIndexOf(',');
    const lastDot = s.lastIndexOf('.');
    if (lastComma > lastDot) {
      return finalize(s.replace(/\./g, '').replace(',', '.'), false);
    }
    return finalize(s.replace(/,/g, ''), false);
  }

  // Only commas present
  if (commas > 0) {
    if (commas > 1) {
      return finalize(s.replace(/,/g, ''), false);
    }
    const [intPart = '', fracPart = ''] = s.split(',');
    const looksLikeThousands =
      AMBIGUOUS_GROUP_RE.test(intPart) && fracPart.length === 3;

    if (locale === 'eu') {
      return finalize(`${intPart}.${fracPart}`, false);
    }
    if (locale === 'us') {
      return looksLikeThousands
        ? finalize(`${intPart}${fracPart}`, false)
        : finalize(`${intPart}.${fracPart}`, false);
    }
    // auto
    if (looksLikeThousands) {
      return finalize(`${intPart}${fracPart}`, true);
    }
    return finalize(`${intPart}.${fracPart}`, false);
  }

  // Only dots present
  if (dots > 1) {
    return finalize(s.replace(/\./g, ''), false);
  }
  const [intPart = '', fracPart = ''] = s.split('.');
  const looksLikeThousands =
    AMBIGUOUS_GROUP_RE.test(intPart) && fracPart.length === 3;

  if (locale === 'us') {
    return finalize(`${intPart}.${fracPart}`, false);
  }
  if (locale === 'eu') {
    return looksLikeThousands
      ? finalize(`${intPart}${fracPart}`, false)
      : finalize(`${intPart}.${fracPart}`, false);
  }
  // auto
  if (looksLikeThousands) {
    return finalize(`${intPart}.${fracPart}`, true);
  }
  return finalize(`${intPart}.${fracPart}`, false);
}

export function parseRawMatrix(
  rawHeaders: unknown[],
  rawRows: unknown[][],
  locale: NumberLocale
): ParseResult {
  const warnings: string[] = [];
  const ambiguousSamples: string[] = [];
  const seenAmbiguous = new Set<string>();

  const colIndex = new Map<keyof PricingRow, number>();
  for (let i = 0; i < rawHeaders.length; i++) {
    const rawHeader = String(rawHeaders[i] ?? '').replace(/^\uFEFF/, '').trim().toLowerCase();
    if (DANGEROUS_KEYS.has(rawHeader)) continue;
    const normalized = normalizeHeader(rawHeaders[i]);
    const mapped = ALIAS_MAP.get(normalized);
    if (mapped && !colIndex.has(mapped)) {
      colIndex.set(mapped, i);
    }
  }

  const requiredCore: (keyof PricingRow)[] = ['KSCHL', 'KWERT'];
  const missingCore = requiredCore.filter((f) => !colIndex.has(f));
  if (missingCore.length > 0) {
    const seenHeaders = rawHeaders
      .map((h) => String(h ?? '').replace(/^\uFEFF/, '').trim())
      .filter((h) => h !== '')
      .slice(0, 8);
    const headerHint =
      seenHeaders.length > 0 ? ` Detected headers: ${seenHeaders.join(', ')}.` : '';
    warnings.push(
      `Missing expected column(s): ${missingCore.join(', ')}. Verify export headers match SE16N PRCD_ELEMENTS technical names.${headerHint}`
    );
  }

  const readCell = (row: unknown[], field: keyof PricingRow): unknown => {
    const idx = colIndex.get(field);
    if (idx === undefined || idx >= row.length) return undefined;
    return row[idx];
  };

  const parseNumericCell = (raw: unknown): number | null => {
    const input =
      typeof raw === 'number' || typeof raw === 'string'
        ? raw
        : raw == null
          ? null
          : String(raw);
    const result = parseSapNumber(input, locale);
    if (result.ambiguous && typeof input === 'string') {
      const sample = input.trim();
      if (sample && !seenAmbiguous.has(sample) && ambiguousSamples.length < 5) {
        seenAmbiguous.add(sample);
        ambiguousSamples.push(sample);
      }
    }
    return result.value;
  };

  const rows: PricingRow[] = [];
  const distinctKnumv = new Set<string>();
  let unparsedNumericCount = 0;

  for (const rawRow of rawRows) {
    if (!Array.isArray(rawRow) || isSeparatorRow(rawRow)) continue;
    const kschl = preserveKeyString(readCell(rawRow, 'KSCHL')).toUpperCase();
    const kposn = preserveKeyString(readCell(rawRow, 'KPOSN'));
    const kwertRaw = readCell(rawRow, 'KWERT');

    // Skip blank / separator rows that contain no condition type and no item.
    if (kschl === '' && kposn === '') continue;

    const kawrtRaw = readCell(rawRow, 'KAWRT');
    const kbetrRaw = readCell(rawRow, 'KBETR');
    const kawrt = parseNumericCell(kawrtRaw);
    const kbetr = parseNumericCell(kbetrRaw);
    const kwert = parseNumericCell(kwertRaw);

    if (
      (String(kwertRaw ?? '').trim() !== '' && kwert === null) ||
      (String(kawrtRaw ?? '').trim() !== '' && kawrt === null) ||
      (String(kbetrRaw ?? '').trim() !== '' && kbetr === null)
    ) {
      unparsedNumericCount += 1;
    }

    const kruekVal = preserveKeyString(readCell(rawRow, 'KRUEK')).toUpperCase();
    const koaidVal = preserveKeyString(readCell(rawRow, 'KOAID')).toUpperCase();
    const kvsl1Val = preserveKeyString(readCell(rawRow, 'KVSL1')).toUpperCase();

    const row: PricingRow = {
      KNUMV: preserveKeyString(readCell(rawRow, 'KNUMV')),
      KPOSN: kposn,
      STUNR: preserveKeyString(readCell(rawRow, 'STUNR')),
      ZAEHK: preserveKeyString(readCell(rawRow, 'ZAEHK')),
      KSCHL: kschl,
      KAWRT: kawrt,
      KBETR: kbetr,
      WAERS: preserveKeyString(readCell(rawRow, 'WAERS')).toUpperCase(),
      KWERT: kwert,
      KINAK: preserveKeyString(readCell(rawRow, 'KINAK')).toUpperCase(),
      KSTAT: preserveKeyString(readCell(rawRow, 'KSTAT')).toUpperCase(),
    };

    if (colIndex.has('KRUEK')) {
      row.KRUEK = kruekVal;
    }
    if (colIndex.has('KOAID')) {
      row.KOAID = koaidVal;
    }
    if (colIndex.has('KVSL1')) {
      row.KVSL1 = kvsl1Val;
    }

    if (row.KNUMV !== '') {
      distinctKnumv.add(row.KNUMV);
    }

    rows.push(row);
  }

  if (distinctKnumv.size > 1) {
    const sample = [...distinctKnumv].slice(0, 3).join(', ');
    warnings.push(
      `Multiple KNUMV document conditions detected (${distinctKnumv.size}: ${sample}). Rows sharing the same KPOSN will be merged unless filtered to one document.`
    );
  }

  if (ambiguousSamples.length > 0 && locale === 'auto') {
    warnings.push(
      `Ambiguous number format detected (${ambiguousSamples.join(', ')}). Confirm US (1,234.56) or EU (1.234,56) locale using the toggle.`
    );
  }

  if (unparsedNumericCount > 0) {
    warnings.push(
      `${unparsedNumericCount} row(s) had numeric values that could not be parsed and were left blank.`
    );
  }

  return { rows, warnings, ambiguousSamples };
}

/**
 * Parses CSV / TSV / SE16N pipe-delimited text directly (used for file uploads and clipboard paste).
 */
export function parsePricingText(
  text: string,
  locale: NumberLocale = 'auto'
): ParseResult {
  const delimiter = detectPipeDelimiter(text);
  const parsed = Papa.parse<string[]>(text, {
    header: false,
    delimiter,
    dynamicTyping: false,
    skipEmptyLines: 'greedy',
  });

  const matrix = parsed.data;
  if (matrix.length === 0) {
    return { rows: [], warnings: ['File is empty.'], ambiguousSamples: [] };
  }

  const capped = matrix.length > MAX_SHEET_ROWS + 1;
  const boundedMatrix = capped ? matrix.slice(0, MAX_SHEET_ROWS + 1) : matrix;
  const headerIdx = findHeaderRowIndex(boundedMatrix);
  const result = parseRawMatrix(
    boundedMatrix[headerIdx] ?? [],
    boundedMatrix.slice(headerIdx + 1),
    locale
  );
  if (capped) {
    result.warnings.push(
      `Export exceeded ${MAX_SHEET_ROWS.toLocaleString('en-US')} rows and was truncated for browser safety.`
    );
  }
  if (parsed.errors.length > 0) {
    result.warnings.push(`CSV parser reported ${parsed.errors.length} formatting notice(s).`);
  }
  return result;
}

export async function parsePricingFile(
  file: File,
  locale: NumberLocale = 'auto'
): Promise<ParseResult> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error('File exceeds 25 MB client-side limit. Export a smaller selection from SE16N.');
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const excelFormat = detectBinaryExcelFormat(bytes);

  if (excelFormat !== null) {
    const workbook = XLSX.read(buffer, {
      type: 'array',
      cellFormula: false,
      cellHTML: false,
      cellStyles: false,
      raw: false,
      sheetRows: MAX_SHEET_ROWS + 1,
    });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      return { rows: [], warnings: ['Workbook contains no worksheets.'], ambiguousSamples: [] };
    }
    const sheet = workbook.Sheets[firstSheetName];
    if (!sheet) {
      return { rows: [], warnings: ['Worksheet could not be read.'], ambiguousSamples: [] };
    }
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      raw: false,
      defval: '',
    });
    if (matrix.length === 0) {
      return { rows: [], warnings: ['Worksheet is empty.'], ambiguousSamples: [] };
    }
    const truncated = matrix.length > MAX_SHEET_ROWS;
    const headerIdx = findHeaderRowIndex(matrix);
    const result = parseRawMatrix(
      matrix[headerIdx] ?? [],
      matrix.slice(headerIdx + 1),
      locale
    );
    if (truncated) {
      result.warnings.push(
        `Worksheet exceeded ${MAX_SHEET_ROWS.toLocaleString('en-US')} rows and was truncated for browser safety.`
      );
    }
    return result;
  }

  // Fallback for CSV / TSV / TXT and SAP GUI ".xls" exports that are actually tab-separated text.
  if (looksLikeBinaryGarbage(bytes)) {
    throw new Error(
      'Unrecognized binary file format. Upload a valid SE16N CSV, TXT, TSV, XLS, or XLSX export.'
    );
  }

  const text = decodeTextBuffer(buffer);
  return parsePricingText(text, locale);
}

/**
 * Runs file parsing inside a dedicated Web Worker with a hard timeout so
 * malformed archives or large spreadsheets cannot freeze the UI thread.
 */
export function parsePricingFileInWorker(
  file: File,
  locale: NumberLocale = 'auto',
  timeoutMs: number = WORKER_TIMEOUT_MS
): Promise<ParseResult> {
  if (typeof Worker === 'undefined') {
    return parsePricingFile(file, locale);
  }

  return new Promise<ParseResult>((resolve, reject) => {
    const worker = new Worker(new URL('./parseWorker.ts', import.meta.url), {
      type: 'module',
    });
    let settled = false;

    const cleanup = () => {
      window.clearTimeout(timer);
      worker.terminate();
    };

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(
        new Error(
          `Parsing timed out after ${Math.round(timeoutMs / 1000)}s. Export a smaller SE16N selection.`
        )
      );
    }, timeoutMs);

    worker.onmessage = (
      event: MessageEvent<{ id: number; result?: ParseResult; error?: string }>
    ) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (event.data.result) {
        resolve(event.data.result);
      } else {
        reject(new Error(event.data.error ?? 'Unable to parse file.'));
      }
    };

    worker.onerror = (event) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(event.message || 'Worker failed while parsing file.'));
    };

    worker.postMessage({ id: 1, file, locale });
  });
}
