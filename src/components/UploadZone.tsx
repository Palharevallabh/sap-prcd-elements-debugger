import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Database,
  FileSpreadsheet,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import type { NumberLocale } from '../core/types';

interface DropSlotProps {
  id: string;
  side: 'A' | 'B';
  title: string;
  badge: string;
  fileName: string | null;
  rowCount: number;
  isLoading: boolean;
  accentClass: string;
  onFileSelected: (file: File) => void;
  onClear: () => void;
}

function DropSlot({
  id,
  side,
  title,
  badge,
  fileName,
  rowCount,
  isLoading,
  accentClass,
  onFileSelected,
  onClear,
}: DropSlotProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const pasteAreaRef = useRef<HTMLTextAreaElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteDraft, setPasteDraft] = useState('');
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);

  useEffect(() => {
    if (pasteOpen) pasteAreaRef.current?.focus();
  }, [pasteOpen]);

  const submitPastedText = (text: string) => {
    if (!text.trim()) {
      setPasteNotice('Clipboard is empty — copy SE16N rows first.');
      return;
    }
    setPasteNotice(null);
    setPasteDraft('');
    setPasteOpen(false);
    const file = new File([text], `pasted-order-${side}.txt`, { type: 'text/plain' });
    onFileSelected(file);
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => setIsDragging(false);

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      setPasteNotice(null);
      setPasteOpen(false);
      onFileSelected(file);
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    const text = e.clipboardData.getData('text/plain');
    e.preventDefault();
    submitPastedText(text);
  };

  const handlePasteButton = async () => {
    setPasteNotice(null);
    if (!navigator.clipboard?.readText) {
      setPasteOpen(true);
      setPasteNotice('Paste SE16N text below (Ctrl+V), then click Parse.');
      return;
    }
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setPasteNotice('Clipboard is empty — copy SE16N rows first.');
        return;
      }
      submitPastedText(text);
    } catch {
      setPasteOpen(true);
      setPasteNotice('Clipboard read blocked — paste SE16N text below (Ctrl+V).');
    }
  };

  return (
    <div
      tabIndex={0}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onPaste={handlePaste}
      aria-busy={isLoading}
      className={`group relative flex min-w-0 flex-1 flex-col gap-2 rounded-md border px-3.5 py-2.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
        isDragging
          ? 'border-sky-500 bg-sky-50/70'
          : fileName
            ? 'border-slate-200 bg-white'
            : 'border-dashed border-slate-300 bg-white hover:border-slate-400'
      }`}
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2.5">
        <input
          ref={inputRef}
          id={id}
          type="file"
          accept=".csv,.xlsx,.xls,.tsv,.txt"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              setPasteNotice(null);
              setPasteOpen(false);
              onFileSelected(file);
            }
            e.target.value = '';
          }}
        />

        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded border ${accentClass}`}>
            {isLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : fileName ? (
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Upload className="h-4 w-4" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-900">{title}</span>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-600">
                {badge}
              </span>
            </div>
            {isLoading ? (
              <p className="text-xs text-sky-700">Parsing export in background worker…</p>
            ) : fileName ? (
              <p className="truncate text-xs text-slate-600" title={fileName}>
                <span className="font-medium text-slate-800">{fileName}</span>{' '}
                <span className="font-mono-num text-slate-500">({rowCount} rows)</span>
              </p>
            ) : (
              <p className="text-xs text-slate-500">
                Drop CSV/XLSX, click Browse, or paste SE16N text (Ctrl+V)
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            disabled={isLoading}
            onClick={() => void handlePasteButton()}
            title="Paste tab/pipe-delimited SE16N data from clipboard"
            aria-label={`Paste clipboard data into ${title}`}
            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
          >
            <ClipboardPaste className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Paste</span>
          </button>
          <button
            type="button"
            disabled={isLoading}
            onClick={() => inputRef.current?.click()}
            className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 active:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
          >
            {fileName ? 'Replace' : 'Browse'}
          </button>
          {fileName && (
            <button
              type="button"
              disabled={isLoading}
              onClick={() => {
                setPasteNotice(null);
                onClear();
              }}
              aria-label={`Clear ${title}`}
              className="rounded border border-transparent p-1 text-slate-400 transition-colors hover:border-slate-200 hover:bg-slate-50 hover:text-slate-700 active:bg-slate-100 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {pasteNotice && !pasteOpen && (
        <p role="status" className="text-[11px] font-medium text-amber-800">
          {pasteNotice}
        </p>
      )}

      {pasteOpen && (
        <div className="space-y-1.5 border-t border-slate-100 pt-2">
          {pasteNotice && (
            <p className="text-[11px] text-slate-600">{pasteNotice}</p>
          )}
          <textarea
            ref={pasteAreaRef}
            rows={4}
            value={pasteDraft}
            onChange={(e) => setPasteDraft(e.target.value)}
            placeholder="Paste raw SE16N TSV, CSV, or pipe-delimited table rows here…"
            aria-label={`Paste SE16N text for ${title}`}
            className="w-full rounded border border-slate-300 bg-slate-50 p-2 font-mono text-[11px] text-slate-800 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none focus:ring-1 focus:ring-sky-500"
          />
          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => {
                setPasteOpen(false);
                setPasteDraft('');
                setPasteNotice(null);
              }}
              className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => submitPastedText(pasteDraft)}
              className="rounded border border-sky-700 bg-sky-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-sky-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              Parse Pasted Data
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

interface UploadZoneProps {
  labelA: string | null;
  labelB: string | null;
  rowCountA: number;
  rowCountB: number;
  isLoadingA: boolean;
  isLoadingB: boolean;
  hasUploadedFiles: boolean;
  locale: NumberLocale;
  warnings: string[];
  error: string | null;
  onSelectFileA: (file: File) => void;
  onSelectFileB: (file: File) => void;
  onSwapSides: () => void;
  onClearA: () => void;
  onClearB: () => void;
  onLoadDemo: () => void;
  onLocaleChange: (locale: NumberLocale) => void;
}

const LOCALE_OPTIONS: { value: NumberLocale; label: string; hint: string }[] = [
  { value: 'auto', label: 'Auto', hint: 'Flag ambiguous values' },
  { value: 'us', label: 'US', hint: '1,234.56' },
  { value: 'eu', label: 'EU', hint: '1.234,56' },
];

export function UploadZone({
  labelA,
  labelB,
  rowCountA,
  rowCountB,
  isLoadingA,
  isLoadingB,
  hasUploadedFiles,
  locale,
  warnings,
  error,
  onSelectFileA,
  onSelectFileB,
  onSwapSides,
  onClearA,
  onClearB,
  onLoadDemo,
  onLocaleChange,
}: UploadZoneProps) {
  const bothLoaded = Boolean(labelA && labelB);
  const [collapsed, setCollapsed] = useState(false);
  const prevBothLoadedRef = useRef(false);

  // Auto-collapse only on initial transition to both sides loaded, not when replacing a loaded file.
  useEffect(() => {
    if (bothLoaded && !prevBothLoadedRef.current && !isLoadingA && !isLoadingB) {
      setCollapsed(true);
      prevBothLoadedRef.current = true;
    } else if (!bothLoaded) {
      setCollapsed(false);
      prevBothLoadedRef.current = false;
    }
  }, [bothLoaded, isLoadingA, isLoadingB]);

  const showLocaleBar = hasUploadedFiles || warnings.length > 0;

  return (
    <section aria-label="Upload pricing exports" className="space-y-2">
      {collapsed && bothLoaded ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                A
              </span>
              <span className="max-w-[240px] truncate font-medium text-slate-800" title={labelA ?? ''}>
                {labelA}
              </span>
              <span className="font-mono-num text-slate-500">({rowCountA})</span>
            </span>

            <button
              type="button"
              onClick={onSwapSides}
              title="Swap Order A and Order B"
              aria-label="Swap Order A and Order B"
              className="inline-flex items-center justify-center rounded border border-slate-200 bg-slate-50 p-1 text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <span className="inline-flex min-w-0 items-center gap-1.5">
              <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-sky-700">
                B
              </span>
              <span className="max-w-[240px] truncate font-medium text-slate-800" title={labelB ?? ''}>
                {labelB}
              </span>
              <span className="font-mono-num text-slate-500">({rowCountB})</span>
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Replace Files</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-stretch">
          <DropSlot
            id="upload-order-a"
            side="A"
            title="Order A"
            badge="Baseline"
            fileName={labelA}
            rowCount={rowCountA}
            isLoading={isLoadingA}
            accentClass="border-slate-200 bg-slate-50 text-slate-600"
            onFileSelected={onSelectFileA}
            onClear={onClearA}
          />
          {bothLoaded && (
            <button
              type="button"
              onClick={onSwapSides}
              title="Swap Order A and Order B"
              aria-label="Swap Order A and Order B"
              className="inline-flex shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white px-2 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          <DropSlot
            id="upload-order-b"
            side="B"
            title="Order B"
            badge="Issue"
            fileName={labelB}
            rowCount={rowCountB}
            isLoading={isLoadingB}
            accentClass="border-sky-200 bg-sky-50 text-sky-700"
            onFileSelected={onSelectFileB}
            onClear={onClearB}
          />
          <button
            type="button"
            onClick={onLoadDemo}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-md border border-sky-700 bg-sky-700 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-sky-800 active:bg-sky-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2"
          >
            <Database className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Load S/4HANA Demo Data</span>
          </button>
          {bothLoaded && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              aria-label="Collapse upload panel"
              title="Collapse upload panel"
              className="inline-flex shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white px-2 text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {(warnings.length > 0 || showLocaleBar) && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-md border px-3 py-2 text-xs ${
            warnings.length > 0
              ? 'border-amber-300 bg-amber-50 text-amber-900'
              : 'border-slate-200 bg-white text-slate-600'
          }`}
          role={warnings.length > 0 ? 'alert' : undefined}
        >
          <div className="flex min-w-0 flex-1 items-start gap-2">
            {warnings.length > 0 ? (
              <>
                <AlertTriangle
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600"
                  aria-hidden="true"
                />
                <div className="space-y-0.5">
                  {warnings.map((w, idx) => (
                    <p key={idx}>{w}</p>
                  ))}
                </div>
              </>
            ) : (
              <p className="text-slate-600">
                Number format parsing locale (re-parses uploaded files in memory):
              </p>
            )}
          </div>

          <div
            className="inline-flex shrink-0 items-center rounded border border-slate-300 bg-white p-0.5"
            role="group"
            aria-label="Number locale"
          >
            {LOCALE_OPTIONS.map((opt) => {
              const active = locale === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  title={opt.hint}
                  aria-pressed={active}
                  onClick={() => onLocaleChange(opt.value)}
                  className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
