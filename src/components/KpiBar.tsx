import { useState } from 'react';
import { AlertTriangle, Info } from 'lucide-react';
import { formatAmount, formatDelta } from '../core/calculator';
import type { NetSummary } from '../core/types';

interface KpiBarProps {
  summary: NetSummary;
}

function getMixedCurrencyLabel(currencyA: string, currencyB: string): string {
  const tokens = new Set<string>();
  for (const raw of [currencyA, currencyB]) {
    for (const part of raw.split('/')) {
      const token = part.trim();
      if (token && token !== '—') tokens.add(token);
    }
  }
  return [...tokens].join(' / ');
}

function AmountDisplay({
  value,
  currency,
  isDelta = false,
  className = '',
}: {
  value: number | null;
  currency?: string;
  isDelta?: boolean;
  className?: string;
}) {
  const formatted = isDelta ? formatDelta(value) : formatAmount(value);
  return (
    <div className={`mt-1 flex flex-wrap items-baseline gap-x-1.5 font-mono-num ${className}`}>
      <span className="text-lg font-semibold leading-tight xl:text-xl">{formatted}</span>
      {currency && (
        <span className="whitespace-nowrap text-xs font-medium text-slate-500 xl:text-sm">
          {currency}
        </span>
      )}
    </div>
  );
}

export function KpiBar({ summary }: KpiBarProps) {
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const tipOpen = hovered || pinned;

  const taxDelta = Math.round((summary.taxB - summary.taxA) * 100) / 100;
  const deltaCurrency = summary.currencyMismatch
    ? undefined
    : summary.currencyA || summary.currencyB || undefined;
  const mixedCurrencyLabel = getMixedCurrencyLabel(summary.currencyA, summary.currencyB);

  return (
    <section
      aria-label="Calculated net and tax summary"
      className="grid grid-cols-2 divide-y divide-slate-200 overflow-visible rounded-md border border-slate-200 bg-white lg:grid-cols-5 lg:divide-x lg:divide-y-0"
    >
      {/* Net A */}
      <div className="min-w-0 px-4 py-3">
        <div className="flex min-h-5 flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Calculated Net A <span className="normal-case font-normal">(approx.)</span>
          </span>
          <div className="relative">
            <button
              type="button"
              aria-label="About Calculated Net formula"
              aria-expanded={tipOpen}
              onClick={() => setPinned((prev) => !prev)}
              onMouseEnter={() => setHovered(true)}
              onMouseLeave={() => setHovered(false)}
              onFocus={() => setHovered(true)}
              onBlur={() => {
                setHovered(false);
                setPinned(false);
              }}
              className="flex h-4 w-4 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              <Info className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            {tipOpen && (
              <div
                role="tooltip"
                className="absolute left-0 top-full z-40 mt-1.5 w-72 rounded-md border border-slate-200 bg-slate-900 p-3 text-[11px] leading-relaxed text-slate-100 shadow-md"
              >
                <p className="font-semibold text-white">Calculated Net (approx.) Formula</p>
                <p className="mt-1 font-mono-num text-slate-200">
                  &Sigma; KWERT where KINAK = &quot;&quot; AND KSTAT &ne; &quot;X&quot; AND KRUEK &ne; &quot;X&quot; AND non-tax
                </p>
                <p className="mt-1.5 text-slate-300">
                  Tax sums active, non-statistical, non-accrual rows where <code className="text-sky-300">KOAID=&quot;D&quot;</code> (or KSCHL is in the tax fallback list). This is <strong>NOT</strong> the SAP document field <code className="text-amber-300">VBAP-NETWR</code>.
                </p>
              </div>
            )}
          </div>
        </div>
        <AmountDisplay
          value={summary.netA}
          currency={summary.currencyA || undefined}
          className="text-slate-900"
        />
      </div>

      {/* Net B */}
      <div className="min-w-0 px-4 py-3">
        <div className="flex min-h-5 flex-wrap items-baseline gap-x-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          <span>Calculated Net B</span>
          <span className="normal-case font-normal">(approx.)</span>
        </div>
        <AmountDisplay
          value={summary.netB}
          currency={summary.currencyB || undefined}
          className="text-slate-900"
        />
      </div>

      {/* Net Delta */}
      <div
        className={`col-span-2 min-w-0 px-4 py-3 lg:col-span-1 ${
          summary.currencyMismatch || (summary.netDelta !== null && summary.netDelta !== 0)
            ? 'bg-amber-50/60'
            : 'bg-slate-50/50'
        }`}
      >
        <div className="flex min-h-5 items-center text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          Net Delta (B &minus; A)
        </div>
        <AmountDisplay
          value={summary.netDelta}
          currency={deltaCurrency}
          isDelta
          className={
            summary.netDelta !== null && summary.netDelta !== 0
              ? 'text-amber-800'
              : 'text-emerald-700'
          }
        />
        {summary.currencyMismatch && (
          <div className="mt-1 flex items-center gap-1 text-[10px] font-medium text-amber-800">
            <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>
              Mixed WAERS{mixedCurrencyLabel ? ` (${mixedCurrencyLabel})` : ''} — verify VBAK-WAERK
            </span>
          </div>
        )}
      </div>

      {/* Tax A */}
      <div className="min-w-0 px-4 py-3">
        <div className="flex min-h-5 flex-wrap items-baseline gap-x-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          <span>Tax A</span>
          <span className="normal-case font-normal">(approx.)</span>
        </div>
        <AmountDisplay
          value={summary.taxA}
          currency={summary.currencyA || undefined}
          className="text-slate-800"
        />
      </div>

      {/* Tax B */}
      <div className="min-w-0 px-4 py-3">
        <div className="flex min-h-5 flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Tax B <span className="normal-case font-normal">(approx.)</span>
          </span>
          {taxDelta !== null && taxDelta !== 0 && (
            <span className="font-mono-num text-[11px] font-medium text-amber-700">
              {formatDelta(taxDelta)}
            </span>
          )}
        </div>
        <AmountDisplay
          value={summary.taxB}
          currency={summary.currencyB || undefined}
          className="text-slate-800"
        />
      </div>
    </section>
  );
}
