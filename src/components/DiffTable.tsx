import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Filter, X } from 'lucide-react';
import {
  formatAmount,
  formatDelta,
  getKinakLabel,
  NON_CURRENCY_UNITS,
  resolveDisplayCurrency,
} from '../core/calculator';
import { generateMarkdownSummary } from '../core/markdownExport';
import type {
  AlignedRow,
  DiffStatus,
  NetSummary,
  PricingRow,
  SapPricingConfig,
} from '../core/types';

interface DiffTableProps {
  alignedRows: AlignedRow[];
  netSummary: NetSummary;
  kposnA: string;
  kposnB: string;
  config: SapPricingConfig;
  showVariancesOnly: boolean;
  onToggleVariancesOnly: () => void;
  cascadingIds?: Set<string>;
}

const STATUS_STYLE: Record<DiffStatus, { label: string; className: string }> = {
  MATCH: {
    label: 'Match',
    className: 'border-slate-200 bg-slate-50 text-slate-600',
  },
  VALUE_DIFF: {
    label: 'Value Diff',
    className: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  STEP_SHIFT: {
    label: 'Step Shift',
    className: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  STATUS_DIFF: {
    label: 'Status Diff',
    className: 'border-rose-200 bg-rose-50 text-rose-800',
  },
  MISSING_IN_B: {
    label: 'Missing in B',
    className: 'border-rose-200 bg-rose-50 text-rose-800',
  },
  EXTRA_IN_B: {
    label: 'Extra in B',
    className: 'border-rose-200 bg-rose-50 text-rose-800',
  },
};

function valuesDiffer(a: number | null | undefined, b: number | null | undefined): boolean {
  if (a == null && b == null) return false;
  if (a == null || b == null) return true;
  return Math.abs(a - b) >= 1e-6;
}

function hasRowFlags(row: PricingRow | null): boolean {
  if (!row) return false;
  return (
    row.KINAK.trim() !== '' ||
    row.KSTAT.trim().toUpperCase() === 'X' ||
    (row.KRUEK ?? '').trim().toUpperCase() === 'X'
  );
}

function formatRateUnit(row: PricingRow): string {
  const unit = row.WAERS.trim().toUpperCase();
  return row.KBETR !== null && NON_CURRENCY_UNITS.has(unit) ? unit : '';
}

function RowFlags({
  side,
  row,
  config,
}: {
  side: 'A' | 'B';
  row: PricingRow | null;
  config: SapPricingConfig;
}) {
  if (!row || !hasRowFlags(row)) return null;
  const kinak = row.KINAK.trim().toUpperCase();
  const isStat = row.KSTAT.trim().toUpperCase() === 'X';
  const isAccrual = (row.KRUEK ?? '').trim().toUpperCase() === 'X';

  return (
    <div className="flex flex-wrap items-center gap-1">
      <span className="text-[10px] font-semibold uppercase text-slate-400">{side}:</span>
      {kinak && (
        <span className="inline-flex items-center rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[11px] font-medium text-rose-800">
          {getKinakLabel(kinak, config)}
        </span>
      )}
      {isStat && (
        <span className="inline-flex items-center rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
          Statistical
        </span>
      )}
      {isAccrual && (
        <span className="inline-flex items-center rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-indigo-800">
          Accrual
        </span>
      )}
    </div>
  );
}

export function DiffTable({
  alignedRows,
  netSummary,
  kposnA,
  kposnB,
  config,
  showVariancesOnly,
  onToggleVariancesOnly,
  cascadingIds,
}: DiffTableProps) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle');
  const [fallbackMd, setFallbackMd] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const fallbackRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (fallbackMd !== null) {
      fallbackRef.current?.focus();
      fallbackRef.current?.select();
    }
  }, [fallbackMd]);

  const varianceCount = alignedRows.filter((r) => !r.statuses.includes('MATCH')).length;
  const matchCount = alignedRows.length - varianceCount;
  const visibleRows = showVariancesOnly
    ? alignedRows.filter((r) => !r.statuses.includes('MATCH'))
    : alignedRows;

  const setTransientCopyState = (next: 'copied' | 'error', delayMs: number) => {
    setCopyState(next);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopyState('idle');
      copyTimerRef.current = null;
    }, delayMs);
  };

  const tryExecCommandCopy = (text: string): boolean => {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.left = '-9999px';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const copied = typeof document.execCommand === 'function' && document.execCommand('copy');
      document.body.removeChild(textarea);
      return copied;
    } catch {
      return false;
    }
  };

  const handleCopySummary = async () => {
    const md = generateMarkdownSummary({
      kposnA,
      kposnB,
      alignedRows,
      netSummary,
      config,
    });
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(md);
        setFallbackMd(null);
        setTransientCopyState('copied', 2000);
        return;
      } catch {
        // Fall through to legacy execCommand / manual textarea fallback.
      }
    }
    if (tryExecCommandCopy(md)) {
      setFallbackMd(null);
      setTransientCopyState('copied', 2000);
      return;
    }
    setFallbackMd(md);
    setTransientCopyState('error', 3000);
  };

  return (
    <section
      aria-label="Condition variance table"
      className="overflow-hidden rounded-md border border-slate-200 bg-white"
    >
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-3.5 py-2">
        <div className="flex items-center gap-3 text-xs">
          <span className="font-semibold text-slate-900">
            Condition Lines{' '}
            <span className="font-mono-num font-normal text-slate-500">
              ({visibleRows.length}/{alignedRows.length})
            </span>
          </span>
          <span className="h-3.5 w-px bg-slate-200" aria-hidden="true" />
          <span className="text-slate-600">
            <strong className="font-mono-num text-rose-700">{varianceCount}</strong> variance{varianceCount === 1 ? '' : 's'}
            {' '}&bull;{' '}
            <strong className="font-mono-num text-slate-700">{matchCount}</strong> matching
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={showVariancesOnly}
            onClick={onToggleVariancesOnly}
            className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
              showVariancesOnly
                ? 'border-slate-900 bg-slate-900 text-white hover:bg-slate-800'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 active:bg-slate-100'
            }`}
          >
            <Filter className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Show Variances Only</span>
          </button>

          <button
            type="button"
            onClick={handleCopySummary}
            className="inline-flex items-center gap-1.5 rounded border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-800 transition-colors hover:bg-sky-100 active:bg-sky-200/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
          >
            {copyState === 'copied' ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                <span className="text-emerald-800">Copied Markdown</span>
              </>
            ) : copyState === 'error' ? (
              <>
                <Copy className="h-3.5 w-3.5 text-rose-600" aria-hidden="true" />
                <span className="text-rose-700">Clipboard blocked</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Copy Jira / ServiceNow Summary</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Manual clipboard fallback */}
      {fallbackMd !== null && (
        <div
          role="region"
          aria-label="Manual Markdown copy fallback"
          className="border-b border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
        >
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="font-medium">
              Clipboard access is blocked — copy the Markdown summary below manually (Ctrl+C / Cmd+C).
            </span>
            <button
              type="button"
              onClick={() => setFallbackMd(null)}
              aria-label="Dismiss manual copy box"
              className="rounded p-1 text-amber-700 transition-colors hover:bg-amber-100 hover:text-amber-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <textarea
            ref={fallbackRef}
            readOnly
            value={fallbackMd}
            rows={5}
            aria-label="Generated Markdown summary"
            onFocus={(e) => e.currentTarget.select()}
            className="w-full rounded border border-amber-300 bg-white p-2 font-mono text-[11px] text-slate-800 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
          />
        </div>
      )}

      {/* Table */}
      <div className="relative z-0 max-h-[calc(100vh-300px)] overflow-auto">
        <table className="w-full border-separate border-spacing-0 text-left text-xs">
          <thead className="sticky top-0 z-30 bg-slate-100 text-[10px] font-semibold uppercase tracking-wider text-slate-600">
            <tr>
              <th
                scope="col"
                rowSpan={2}
                className="sticky left-0 z-30 w-[132px] min-w-[132px] max-w-[132px] whitespace-nowrap border-b border-slate-200 bg-slate-100 px-3 py-1.5 shadow-[inset_-1px_0_0_#e2e8f0]"
              >
                Status
              </th>
              <th
                scope="col"
                rowSpan={2}
                className="sticky left-[132px] z-30 whitespace-nowrap border-b border-slate-200 bg-slate-100 px-3 py-1.5 shadow-[inset_-1px_0_0_#e2e8f0]"
              >
                KSCHL
              </th>
              <th scope="col" colSpan={2} className="border-b border-slate-200 px-2.5 py-1 text-center">
                STUNR / ZAEHK
              </th>
              <th scope="col" colSpan={2} className="border-b border-l border-slate-200 px-2.5 py-1 text-center">
                KAWRT (Base)
              </th>
              <th scope="col" colSpan={2} className="border-b border-l border-slate-200 px-2.5 py-1 text-center">
                KBETR (Rate)
              </th>
              <th scope="col" colSpan={2} className="border-b border-l border-slate-200 px-2.5 py-1 text-center">
                KWERT (Value)
              </th>
              <th scope="col" rowSpan={2} className="whitespace-nowrap border-b border-l border-slate-200 px-2.5 py-1.5 text-right">
                Delta
              </th>
              <th scope="col" rowSpan={2} className="border-b border-l border-slate-200 px-3 py-1.5">
                Flags / KINAK
              </th>
            </tr>
            <tr className="text-[10px] font-medium text-slate-500">
              <th scope="col" className="border-b border-slate-200 bg-slate-100 px-2 py-1 text-center">A</th>
              <th scope="col" className="border-b border-slate-200 bg-slate-100 px-2 py-1 text-center">B</th>
              <th scope="col" className="border-b border-l border-slate-200 bg-slate-100 px-2.5 py-1 text-right">A</th>
              <th scope="col" className="border-b border-slate-200 bg-slate-100 px-2.5 py-1 text-right">B</th>
              <th scope="col" className="border-b border-l border-slate-200 bg-slate-100 px-2.5 py-1 text-right">A</th>
              <th scope="col" className="border-b border-slate-200 bg-slate-100 px-2.5 py-1 text-right">B</th>
              <th scope="col" className="border-b border-l border-slate-200 bg-slate-100 px-2.5 py-1 text-right">A</th>
              <th scope="col" className="border-b border-slate-200 bg-slate-100 px-2.5 py-1 text-right">B</th>
            </tr>
          </thead>

          <tbody>
            {visibleRows.length === 0 ? (
              <tr>
                <td colSpan={12} className="border-b border-slate-100 px-4 py-8 text-center text-xs text-slate-500">
                  {alignedRows.length === 0
                    ? 'No condition lines found for the selected items.'
                    : 'All condition lines match between Order A and Order B.'}
                </td>
              </tr>
            ) : (
              visibleRows.map((item) => {
                const { rowA, rowB } = item;
                const rowBg =
                  item.primarySeverity === 'red'
                    ? 'bg-rose-50/40'
                    : item.primarySeverity === 'amber'
                      ? 'bg-amber-50/40'
                      : 'bg-white';
                const stickyBg =
                  item.primarySeverity === 'red'
                    ? 'bg-rose-50'
                    : item.primarySeverity === 'amber'
                      ? 'bg-amber-50'
                      : 'bg-white';
                const statusShadow =
                  item.primarySeverity === 'red'
                    ? 'shadow-[inset_3px_0_0_#f43f5e,inset_-1px_0_0_#e2e8f0]'
                    : item.primarySeverity === 'amber'
                      ? 'shadow-[inset_3px_0_0_#f59e0b,inset_-1px_0_0_#e2e8f0]'
                      : 'shadow-[inset_-1px_0_0_#e2e8f0]';

                const isStepShift = item.statuses.includes('STEP_SHIFT');
                const hasBoth = Boolean(rowA && rowB);
                const kawrtChanged = hasBoth && valuesDiffer(rowA?.KAWRT, rowB?.KAWRT);
                const kbetrChanged = hasBoth && valuesDiffer(rowA?.KBETR, rowB?.KBETR);
                const kwertChanged = hasBoth && valuesDiffer(rowA?.KWERT, rowB?.KWERT);

                const desc = Object.prototype.hasOwnProperty.call(
                  config.conditionTypes,
                  item.kschl
                )
                  ? (config.conditionTypes[item.kschl] ?? '')
                  : '';

                const currency = netSummary.currencyMismatch
                  ? ''
                  : resolveDisplayCurrency(netSummary.currencyA || netSummary.currencyB);

                return (
                  <tr
                    key={item.id}
                    className={`group transition-colors hover:bg-slate-50 ${rowBg}`}
                  >
                    {/* Status */}
                    <td
                      className={`sticky left-0 z-20 w-[132px] min-w-[132px] max-w-[132px] whitespace-nowrap border-b border-slate-100 px-3 py-1.5 align-middle group-hover:bg-slate-50 ${stickyBg} ${statusShadow}`}
                    >
                      <div className="flex flex-wrap gap-1">
                        {item.statuses.map((st) => {
                          const meta = STATUS_STYLE[st];
                          return (
                            <span
                              key={st}
                              className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${meta.className}`}
                            >
                              {meta.label}
                            </span>
                          );
                        })}
                        {cascadingIds?.has(item.id) && (
                          <span
                            className="inline-flex items-center rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600"
                            title="Base shifted while rate remained unchanged"
                          >
                            Cascading
                          </span>
                        )}
                      </div>
                    </td>

                    {/* KSCHL */}
                    <td
                      className={`sticky left-[132px] z-20 whitespace-nowrap border-b border-slate-100 px-3 py-1.5 shadow-[inset_-1px_0_0_#e2e8f0] group-hover:bg-slate-50 ${stickyBg}`}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono-num font-semibold text-slate-900">
                          {item.kschl}
                        </span>
                        {item.occurrence > 0 && (
                          <span
                            className="rounded bg-slate-200/80 px-1 py-0.2 font-mono-num text-[10px] text-slate-600"
                            title={`Duplicate condition occurrence #${item.occurrence + 1}`}
                          >
                            #{item.occurrence + 1}
                          </span>
                        )}
                      </div>
                      {desc && <div className="text-[11px] text-slate-500">{desc}</div>}
                    </td>

                    {/* Step A / B */}
                    <td
                      className={`whitespace-nowrap border-b border-slate-100 px-2 py-1.5 text-center font-mono-num ${
                        isStepShift ? 'bg-amber-50 font-semibold text-amber-900' : 'text-slate-600'
                      }`}
                    >
                      {rowA ? `${rowA.STUNR}/${rowA.ZAEHK}` : '—'}
                    </td>
                    <td
                      className={`whitespace-nowrap border-b border-slate-100 px-2 py-1.5 text-center font-mono-num ${
                        isStepShift ? 'bg-amber-50 font-semibold text-amber-900' : 'text-slate-600'
                      }`}
                    >
                      {rowB ? `${rowB.STUNR}/${rowB.ZAEHK}` : '—'}
                    </td>

                    {/* KAWRT A / B */}
                    <td
                      className={`whitespace-nowrap border-b border-l border-slate-100 px-2.5 py-1.5 text-right font-mono-num ${
                        kawrtChanged ? 'bg-amber-50 text-amber-900' : 'text-slate-600'
                      }`}
                    >
                      {rowA ? formatAmount(rowA.KAWRT) : '—'}
                    </td>
                    <td
                      className={`whitespace-nowrap border-b border-slate-100 px-2.5 py-1.5 text-right font-mono-num ${
                        kawrtChanged ? 'bg-amber-50 font-semibold text-amber-900' : 'text-slate-600'
                      }`}
                    >
                      {rowB ? formatAmount(rowB.KAWRT) : '—'}
                    </td>

                    {/* KBETR A / B */}
                    <td
                      className={`whitespace-nowrap border-b border-l border-slate-100 px-2.5 py-1.5 text-right font-mono-num ${
                        kbetrChanged ? 'bg-amber-50 text-amber-900' : 'text-slate-600'
                      }`}
                    >
                      {rowA ? `${formatAmount(rowA.KBETR)}${formatRateUnit(rowA)}` : '—'}
                    </td>
                    <td
                      className={`whitespace-nowrap border-b border-slate-100 px-2.5 py-1.5 text-right font-mono-num ${
                        kbetrChanged ? 'bg-amber-50 font-semibold text-amber-900' : 'text-slate-600'
                      }`}
                    >
                      {rowB ? `${formatAmount(rowB.KBETR)}${formatRateUnit(rowB)}` : '—'}
                    </td>

                    {/* KWERT A / B */}
                    <td
                      className={`whitespace-nowrap border-b border-l border-slate-100 px-2.5 py-1.5 text-right font-mono-num ${
                        kwertChanged ? 'bg-amber-50 font-medium text-amber-900' : 'font-medium text-slate-800'
                      }`}
                    >
                      {rowA ? formatAmount(rowA.KWERT) : '—'}
                    </td>
                    <td
                      className={`whitespace-nowrap border-b border-slate-100 px-2.5 py-1.5 text-right font-mono-num ${
                        kwertChanged ? 'bg-amber-50 font-semibold text-amber-900' : 'font-medium text-slate-800'
                      }`}
                    >
                      {rowB ? formatAmount(rowB.KWERT) : '—'}
                    </td>

                    {/* Delta */}
                    <td
                      className={`whitespace-nowrap border-b border-l border-slate-100 px-2.5 py-1.5 text-right font-mono-num ${
                        item.kwertDelta !== null && item.kwertDelta !== 0
                          ? 'font-semibold text-amber-800'
                          : 'text-slate-400'
                      }`}
                    >
                      {item.kwertDelta === null
                        ? '—'
                        : item.kwertDelta === 0
                          ? '0.00'
                          : formatDelta(item.kwertDelta, currency || undefined)}
                    </td>

                    {/* Flags / KINAK */}
                    <td className="min-w-[180px] border-b border-l border-slate-100 px-3 py-1.5">
                      <div className="space-y-1">
                        <RowFlags side="A" row={rowA} config={config} />
                        <RowFlags side="B" row={rowB} config={config} />
                        {!hasRowFlags(rowA) && !hasRowFlags(rowB) && (
                          <span className="text-[11px] text-slate-400">Active</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Footer note */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/50 px-3.5 py-1.5 text-[11px] text-slate-500">
        <span>
          Duplicate <code className="font-mono-num text-slate-700">KSCHL</code> entries match exact{' '}
          <code className="font-mono-num text-slate-700">(STUNR, ZAEHK)</code> first, then pair remaining rows in ascending order.
        </span>
        <span>
          Calculated net (approx.) is not SAP <code className="font-mono-num text-slate-700">VBAP-NETWR</code>.
        </span>
      </div>
    </section>
  );
}
