import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import rawConfig from './config/sapPricingConfig.json';
import demoData from './data/demoData.json';
import { Header } from './components/Header';
import { UploadZone } from './components/UploadZone';
import { ItemSelector } from './components/ItemSelector';
import { KpiBar } from './components/KpiBar';
import { VarianceInsights } from './components/VarianceInsights';
import { DiffTable } from './components/DiffTable';
import { alignPricingRows, getItemDiagnostics } from './core/aligner';
import { calculateNetSummary } from './core/calculator';
import { buildNetWaterfall, classifyRootCauses } from './core/diagnostics';
import { parsePricingFileInWorker } from './core/parser';
import type { NumberLocale, PricingRow, SapPricingConfig } from './core/types';

const CONFIG: SapPricingConfig = rawConfig;

function compareKposn(a: string, b: string): number {
  const aDigits = /^\d+$/.test(a);
  const bDigits = /^\d+$/.test(b);
  if (aDigits && bDigits) {
    const diff = Number(a) - Number(b);
    if (diff !== 0) return diff;
  }
  return a.localeCompare(b);
}

function maxLength(values: string[]): number {
  let max = 0;
  for (const v of values) {
    if (v.length > max) max = v.length;
  }
  return max;
}

function getSortedItems(rows: PricingRow[]): string[] {
  return [...new Set(rows.map((r) => r.KPOSN))].sort(compareKposn);
}

function pickDefaultItems(
  itemsA: string[],
  itemsB: string[]
): { defaultA: string; defaultB: string } {
  const setB = new Set(itemsB);
  const firstCommon = itemsA.find((item) => setB.has(item));
  if (firstCommon !== undefined) {
    return { defaultA: firstCommon, defaultB: firstCommon };
  }
  return { defaultA: itemsA[0] ?? '', defaultB: itemsB[0] ?? '' };
}

export default function App() {
  const [fileA, setFileA] = useState<File | null>(null);
  const [fileB, setFileB] = useState<File | null>(null);
  const [rowsA, setRowsA] = useState<PricingRow[]>([]);
  const [rowsB, setRowsB] = useState<PricingRow[]>([]);
  const [labelA, setLabelA] = useState<string | null>(null);
  const [labelB, setLabelB] = useState<string | null>(null);
  const [warningsA, setWarningsA] = useState<string[]>([]);
  const [warningsB, setWarningsB] = useState<string[]>([]);
  const [isLoadingA, setIsLoadingA] = useState<boolean>(false);
  const [isLoadingB, setIsLoadingB] = useState<boolean>(false);
  const [parseError, setParseError] = useState<string | null>(null);

  const [locale, setLocale] = useState<NumberLocale>('auto');
  const [kposnA, setKposnA] = useState<string>('');
  const [kposnB, setKposnB] = useState<string>('');
  const [showVariancesOnly, setShowVariancesOnly] = useState<boolean>(false);

  // Guard against stale async parses and keep latest rows readable without recreating callbacks.
  const reqIdA = useRef(0);
  const reqIdB = useRef(0);
  const rowsARef = useRef<PricingRow[]>(rowsA);
  const rowsBRef = useRef<PricingRow[]>(rowsB);
  rowsARef.current = rowsA;
  rowsBRef.current = rowsB;

  const applyParsedResult = useCallback(
    (
      side: 'A' | 'B',
      label: string,
      result: { rows: PricingRow[]; warnings: string[] },
      preserveSelection: boolean,
      file: File | null
    ) => {
      const nextItems = getSortedItems(result.rows);
      if (side === 'A') {
        setFileA(file);
        setRowsA(result.rows);
        setLabelA(label);
        setWarningsA(result.warnings);
        if (!preserveSelection) {
          setKposnA((prevA) => {
            if (prevA && nextItems.includes(prevA)) return prevA;
            return pickDefaultItems(nextItems, getSortedItems(rowsBRef.current)).defaultA;
          });
        }
      } else {
        setFileB(file);
        setRowsB(result.rows);
        setLabelB(label);
        setWarningsB(result.warnings);
        if (!preserveSelection) {
          setKposnB((prevB) => {
            if (prevB && nextItems.includes(prevB)) return prevB;
            return pickDefaultItems(getSortedItems(rowsARef.current), nextItems).defaultB;
          });
        }
      }
    },
    []
  );

  const loadSideFile = useCallback(
    async (side: 'A' | 'B', file: File, activeLocale: NumberLocale, preserveSelection: boolean) => {
      const ref = side === 'A' ? reqIdA : reqIdB;
      const setLoading = side === 'A' ? setIsLoadingA : setIsLoadingB;
      const currentReq = ++ref.current;
      setParseError(null);
      setLoading(true);

      try {
        const result = await parsePricingFileInWorker(file, activeLocale);
        if (currentReq !== ref.current) return;
        applyParsedResult(side, file.name, result, preserveSelection, file);
      } catch (err) {
        if (currentReq !== ref.current) return;
        const msg = err instanceof Error ? err.message : 'Unable to parse file.';
        setParseError(`Order ${side}: ${msg}`);
      } finally {
        if (currentReq === ref.current) setLoading(false);
      }
    },
    [applyParsedResult]
  );

  const handleLocaleChange = useCallback(
    (nextLocale: NumberLocale) => {
      setLocale(nextLocale);
      if (fileA) void loadSideFile('A', fileA, nextLocale, true);
      if (fileB) void loadSideFile('B', fileB, nextLocale, true);
    },
    [fileA, fileB, loadSideFile]
  );

  const handleLoadDemo = useCallback(() => {
    reqIdA.current += 1;
    reqIdB.current += 1;
    const demoA = demoData.orderA as PricingRow[];
    const demoB = demoData.orderB as PricingRow[];
    setFileA(null);
    setFileB(null);
    setIsLoadingA(false);
    setIsLoadingB(false);
    setRowsA(demoA);
    setRowsB(demoB);
    setLabelA(demoData.orderALabel);
    setLabelB(demoData.orderBLabel);
    setWarningsA([]);
    setWarningsB([]);
    setParseError(null);
    setShowVariancesOnly(false);
    const { defaultA, defaultB } = pickDefaultItems(getSortedItems(demoA), getSortedItems(demoB));
    setKposnA(defaultA);
    setKposnB(defaultB);
  }, []);

  const handleClearA = useCallback(() => {
    reqIdA.current += 1;
    setIsLoadingA(false);
    setFileA(null);
    setRowsA([]);
    setLabelA(null);
    setWarningsA([]);
    setKposnA('');
  }, []);

  const handleClearB = useCallback(() => {
    reqIdB.current += 1;
    setIsLoadingB(false);
    setFileB(null);
    setRowsB([]);
    setLabelB(null);
    setWarningsB([]);
    setKposnB('');
  }, []);

  const handleClearSession = useCallback(() => {
    handleClearA();
    handleClearB();
    setParseError(null);
    setShowVariancesOnly(false);
  }, [handleClearA, handleClearB]);

  const handleSwapSides = useCallback(() => {
    reqIdA.current += 1;
    reqIdB.current += 1;
    setIsLoadingA(false);
    setIsLoadingB(false);
    setFileA(fileB);
    setFileB(fileA);
    setRowsA(rowsB);
    setRowsB(rowsA);
    setLabelA(labelB);
    setLabelB(labelA);
    setWarningsA(warningsB);
    setWarningsB(warningsA);
    setKposnA(kposnB);
    setKposnB(kposnA);
  }, [
    fileA,
    fileB,
    rowsA,
    rowsB,
    labelA,
    labelB,
    warningsA,
    warningsB,
    kposnA,
    kposnB,
  ]);

  const itemsA = useMemo(() => getSortedItems(rowsA), [rowsA]);
  const itemsB = useMemo(() => getSortedItems(rowsB), [rowsB]);

  // Keep selected items defaulted to first common KPOSN when both sides load or change.
  useEffect(() => {
    if (itemsA.length === 0 && itemsB.length === 0) return;
    if (itemsA.length > 0 && !itemsA.includes(kposnA)) {
      setKposnA(pickDefaultItems(itemsA, itemsB).defaultA);
    }
    if (itemsB.length > 0 && !itemsB.includes(kposnB)) {
      setKposnB(pickDefaultItems(itemsA, itemsB).defaultB);
    }
  }, [itemsA, itemsB, kposnA, kposnB]);

  const { varianceMap, severityMap } = useMemo(
    () => getItemDiagnostics(rowsA, rowsB),
    [rowsA, rowsB]
  );

  const selectedRowsA = useMemo(
    () => rowsA.filter((r) => r.KPOSN === kposnA),
    [rowsA, kposnA]
  );
  const selectedRowsB = useMemo(
    () => rowsB.filter((r) => r.KPOSN === kposnB),
    [rowsB, kposnB]
  );

  const alignedRows = useMemo(
    () => alignPricingRows(selectedRowsA, selectedRowsB),
    [selectedRowsA, selectedRowsB]
  );

  const netSummary = useMemo(
    () => calculateNetSummary(selectedRowsA, selectedRowsB, CONFIG.taxFallbackList),
    [selectedRowsA, selectedRowsB]
  );

  const waterfall = useMemo(
    () => buildNetWaterfall(alignedRows, netSummary, CONFIG.taxFallbackList),
    [alignedRows, netSummary]
  );

  const rootCauses = useMemo(
    () => classifyRootCauses(alignedRows, CONFIG.taxFallbackList),
    [alignedRows]
  );

  const hasData = rowsA.length > 0 || rowsB.length > 0;
  const combinedWarnings = useMemo(() => {
    const list: string[] = [];
    for (const w of warningsA) list.push(`Order A: ${w}`);
    for (const w of warningsB) list.push(`Order B: ${w}`);

    const numericA = itemsA.filter((k) => /^\d+$/.test(k));
    const numericB = itemsB.filter((k) => /^\d+$/.test(k));
    if (numericA.length > 0 && numericB.length > 0) {
      const paddedA = numericA.some((k) => k.length > 1 && k.startsWith('0'));
      const paddedB = numericB.some((k) => k.length > 1 && k.startsWith('0'));
      const maxLenA = maxLength(numericA);
      const maxLenB = maxLength(numericB);
      if (paddedA !== paddedB && maxLenA !== maxLenB) {
        list.push(
          'Item number (KPOSN) zero-padding differs between Order A and Order B (Excel may have stripped leading zeros).'
        );
      }
    }

    return list;
  }, [warningsA, warningsB, itemsA, itemsB]);

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <Header hasData={hasData} onClearSession={handleClearSession} />

      <main className="mx-auto w-full max-w-[1440px] flex-1 space-y-3.5 px-4 py-4 sm:px-6">
        <UploadZone
          labelA={labelA}
          labelB={labelB}
          rowCountA={rowsA.length}
          rowCountB={rowsB.length}
          isLoadingA={isLoadingA}
          isLoadingB={isLoadingB}
          hasUploadedFiles={Boolean(fileA || fileB)}
          locale={locale}
          warnings={combinedWarnings}
          error={parseError}
          onSelectFileA={(file) => void loadSideFile('A', file, locale, false)}
          onSelectFileB={(file) => void loadSideFile('B', file, locale, false)}
          onSwapSides={handleSwapSides}
          onClearA={handleClearA}
          onClearB={handleClearB}
          onLoadDemo={handleLoadDemo}
          onLocaleChange={handleLocaleChange}
        />

        {hasData ? (
          <>
            <ItemSelector
              itemsA={itemsA}
              itemsB={itemsB}
              selectedA={kposnA}
              selectedB={kposnB}
              varianceMap={varianceMap}
              severityMap={severityMap}
              onChangeA={setKposnA}
              onChangeB={setKposnB}
            />
            <KpiBar summary={netSummary} />
            {alignedRows.length > 0 && (
              <VarianceInsights
                waterfall={waterfall}
                rootCauses={rootCauses}
                kposnA={kposnA}
                kposnB={kposnB}
              />
            )}
            <DiffTable
              alignedRows={alignedRows}
              netSummary={netSummary}
              kposnA={kposnA}
              kposnB={kposnB}
              config={CONFIG}
              showVariancesOnly={showVariancesOnly}
              onToggleVariancesOnly={() => setShowVariancesOnly((prev) => !prev)}
              cascadingIds={rootCauses.cascadingIds}
            />
          </>
        ) : (
          <div className="flex flex-col items-center justify-center rounded-md border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
            <FileSpreadsheet className="h-8 w-8 text-slate-300" aria-hidden="true" />
            <h2 className="mt-3 text-sm font-semibold text-slate-900">
              Load two SE16N PRCD_ELEMENTS exports to begin
            </h2>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              Upload CSV or XLSX files for Order A (Baseline) and Order B (Issue), or click{' '}
              <strong>Load S/4HANA Demo Data</strong> above to inspect a sample variance.
              Nothing is uploaded or persisted in browser storage.
            </p>
          </div>
        )}
      </main>

      <footer className="mt-8 border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs text-slate-500 sm:px-6">
          <p>
            Built by{' '}
            <a
              href="https://www.linkedin.com/in/vallabhpalhare762/"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-slate-700 underline-offset-2 hover:text-sky-700 hover:underline focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              Vallabh Palhare
            </a>
            <span className="mx-1.5 text-slate-300" aria-hidden="true">
              &bull;
            </span>
            Verify final amounts in SAP S/4HANA.
          </p>
          <nav aria-label="Project links" className="flex items-center gap-3">
            <a
              href="https://www.linkedin.com/in/vallabhpalhare762/"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-slate-600 transition-colors hover:text-sky-700 focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              LinkedIn
            </a>
            <a
              href="https://github.com/Palharevallabh/sap-prcd-elements-debugger"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-slate-600 transition-colors hover:text-sky-700 focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              GitHub
            </a>
            <a
              href="https://github.com/Palharevallabh/sap-prcd-elements-debugger/blob/main/LICENSE"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-slate-600 transition-colors hover:text-sky-700 focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              MIT License
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
