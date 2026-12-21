import { GitCompareArrows, RotateCcw, ShieldCheck } from 'lucide-react';

interface HeaderProps {
  hasData?: boolean;
  onClearSession?: () => void;
}

export function Header({ hasData = false, onClearSession }: HeaderProps) {
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-sky-200 bg-sky-50 text-sky-700">
            <GitCompareArrows className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-base font-semibold tracking-tight text-slate-900 sm:text-lg">
              SAP S/4HANA <span className="font-mono-num text-sky-800">PRCD_ELEMENTS</span> Pricing Variance Debugger
            </h1>
            <p className="text-xs text-slate-500">
              Side-by-side SE16N condition comparison with inactive &amp; statistical flag diagnostics
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasData && onClearSession && (
            <button
              type="button"
              onClick={onClearSession}
              className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 active:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Clear Session</span>
            </button>
          )}
          <div
            className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800"
            role="status"
            aria-label="Privacy guarantee"
          >
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
            <span>100% Client-Side &bull; Zero Data Leaves Your Browser</span>
          </div>
        </div>
      </div>
    </header>
  );
}
