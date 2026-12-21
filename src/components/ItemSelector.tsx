import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Diamond,
  Link2,
  Link2Off,
  Search,
} from 'lucide-react';

interface KposnDropdownProps {
  id: string;
  label: string;
  items: string[];
  selected: string;
  varianceMap: Record<string, boolean>;
  severityMap: Record<string, 'red' | 'amber' | 'neutral'>;
  onSelect: (kposn: string) => void;
}

function formatKposnLabel(kposn: string): string {
  if (kposn === '000000') return '000000 (Header)';
  return kposn || '(blank)';
}

function SeverityGlyph({
  hasVariance,
  severity,
}: {
  hasVariance: boolean;
  severity: 'red' | 'amber' | 'neutral';
}) {
  if (!hasVariance) return null;
  if (severity === 'red') {
    return (
      <AlertTriangle
        className="h-3 w-3 shrink-0 text-rose-600"
        aria-label="missing or status diff"
      />
    );
  }
  return (
    <Diamond
      className="h-2.5 w-2.5 shrink-0 fill-amber-500 text-amber-600"
      aria-label="value or step diff"
    />
  );
}

function KposnDropdown({
  id,
  label,
  items,
  selected,
  varianceMap,
  severityMap,
  onSelect,
}: KposnDropdownProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [onlyDiffs, setOnlyDiffs] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLLIElement | null>>([]);
  const listboxId = `${id}-listbox`;

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (onlyDiffs && !varianceMap[item]) return false;
      if (!q) return true;
      return formatKposnLabel(item).toLowerCase().includes(q);
    });
  }, [items, query, onlyDiffs, varianceMap]);

  useEffect(() => {
    if (!open) return;
    const selectedIdx = filteredItems.indexOf(selected);
    setActiveIndex(selectedIdx >= 0 ? selectedIdx : 0);
  }, [open, filteredItems, selected]);

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    optionRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIndex]);

  const closeAndFocusTrigger = () => {
    setOpen(false);
    setQuery('');
    triggerRef.current?.focus();
  };

  const commitIndex = (idx: number) => {
    const value = filteredItems[idx];
    if (value !== undefined) {
      onSelect(value);
      closeAndFocusTrigger();
    }
  };

  const handleListKeyDown = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeAndFocusTrigger();
      return;
    }
    if (filteredItems.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % filteredItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + filteredItems.length) % filteredItems.length);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActiveIndex(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActiveIndex(filteredItems.length - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      commitIndex(activeIndex);
    }
  };

  const disabled = items.length === 0;
  const selectedVariance = Boolean(varianceMap[selected]);
  const selectedSeverity = severityMap[selected] ?? 'amber';
  const activeOptionId =
    open && filteredItems[activeIndex] !== undefined
      ? `${id}-opt-${activeIndex}`
      : undefined;

  return (
    <div ref={containerRef} className="relative flex w-full min-w-0 items-center gap-2 sm:w-auto">
      <label
        htmlFor={id}
        className="shrink-0 whitespace-nowrap text-[11px] font-semibold uppercase tracking-wider text-slate-500"
      >
        {label}
      </label>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className="inline-flex w-full min-w-0 max-w-full items-center justify-between gap-2 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-left text-xs font-medium text-slate-900 transition-colors hover:border-slate-400 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400 sm:w-auto sm:min-w-[168px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
      >
        <span className="flex min-w-0 items-center gap-1.5 font-mono-num">
          {items.length > 0 ? (
            <>
              <SeverityGlyph hasVariance={selectedVariance} severity={selectedSeverity} />
              <span className="truncate">{formatKposnLabel(selected)}</span>
            </>
          ) : (
            <span className="font-sans text-slate-400">No items</span>
          )}
        </span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
      </button>

      {open && items.length > 0 && (
        <div className="absolute left-0 top-full z-50 mt-1 w-64 max-w-[calc(100vw-2rem)] rounded-md border border-slate-200 bg-white shadow-md">
          <div className="space-y-1.5 border-b border-slate-100 p-2">
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <input
                ref={searchRef}
                type="text"
                role="combobox"
                aria-expanded={open}
                aria-controls={listboxId}
                aria-activedescendant={activeOptionId}
                aria-label={`Filter ${label}`}
                placeholder="Search KPOSN…"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={handleListKeyDown}
                className="w-full rounded border border-slate-300 py-1 pl-7 pr-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
              />
            </div>
            <label className="flex cursor-pointer select-none items-center gap-1.5 text-[11px] text-slate-600">
              <input
                type="checkbox"
                checked={onlyDiffs}
                onChange={(e) => {
                  setOnlyDiffs(e.target.checked);
                  setActiveIndex(0);
                }}
                className="h-3.5 w-3.5 rounded border-slate-300 text-sky-700 focus:ring-sky-500"
              />
              <span>Variances only</span>
            </label>
          </div>

          <ul
            id={listboxId}
            role="listbox"
            aria-labelledby={id}
            tabIndex={-1}
            onKeyDown={handleListKeyDown}
            className="max-h-60 overflow-auto py-1"
          >
            {filteredItems.length === 0 ? (
              <li className="px-3 py-2 text-center text-xs text-slate-400">
                No matching items
              </li>
            ) : (
              filteredItems.map((kposn, idx) => {
                const isSelected = kposn === selected;
                const isActive = idx === activeIndex;
                const hasVar = Boolean(varianceMap[kposn]);
                const sev = severityMap[kposn] ?? 'amber';
                return (
                  <li
                    key={kposn}
                    id={`${id}-opt-${idx}`}
                    ref={(el) => {
                      optionRefs.current[idx] = el;
                    }}
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => commitIndex(idx)}
                    className={`flex cursor-pointer items-center justify-between gap-3 px-2.5 py-1.5 text-xs font-mono-num transition-colors ${
                      isActive
                        ? 'bg-sky-100 text-sky-950'
                        : isSelected
                          ? 'bg-sky-50 font-semibold text-sky-900'
                          : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <span className="inline-flex h-3 w-3 items-center justify-center">
                        <SeverityGlyph hasVariance={hasVar} severity={sev} />
                      </span>
                      <span className={isSelected ? 'font-semibold' : undefined}>
                        {formatKposnLabel(kposn)}
                      </span>
                    </span>
                    {hasVar && (
                      <span
                        className={`text-[10px] font-sans font-medium ${
                          sev === 'red' ? 'text-rose-700' : 'text-amber-700'
                        }`}
                      >
                        diff
                      </span>
                    )}
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

interface ItemSelectorProps {
  itemsA: string[];
  itemsB: string[];
  selectedA: string;
  selectedB: string;
  varianceMap: Record<string, boolean>;
  severityMap: Record<string, 'red' | 'amber' | 'neutral'>;
  onChangeA: (kposn: string) => void;
  onChangeB: (kposn: string) => void;
}

export function ItemSelector({
  itemsA,
  itemsB,
  selectedA,
  selectedB,
  varianceMap,
  severityMap,
  onChangeA,
  onChangeB,
}: ItemSelectorProps) {
  const [syncItems, setSyncItems] = useState(true);
  const isCrossItem = selectedA !== '' && selectedB !== '' && selectedA !== selectedB;

  const handleChangeA = useCallback(
    (kposn: string) => {
      onChangeA(kposn);
      if (syncItems && itemsB.includes(kposn)) onChangeB(kposn);
    },
    [syncItems, itemsB, onChangeA, onChangeB]
  );

  const handleChangeB = useCallback(
    (kposn: string) => {
      onChangeB(kposn);
      if (syncItems && itemsA.includes(kposn)) onChangeA(kposn);
    },
    [syncItems, itemsA, onChangeA, onChangeB]
  );

  const diffItems = useMemo(() => {
    const union = new Set<string>([...itemsA, ...itemsB]);
    return [...union]
      .filter((k) => Boolean(varianceMap[k]))
      .sort((a, b) => {
        if (/^\d+$/.test(a) && /^\d+$/.test(b)) {
          const d = Number(a) - Number(b);
          if (d !== 0) return d;
        }
        return a.localeCompare(b);
      });
  }, [itemsA, itemsB, varianceMap]);

  const stepDiff = useCallback(
    (direction: -1 | 1) => {
      if (diffItems.length === 0) return;
      const idxA = diffItems.indexOf(selectedA);
      const currentIdx = idxA !== -1 ? idxA : diffItems.indexOf(selectedB);
      const nextIdx =
        currentIdx === -1
          ? direction === 1
            ? 0
            : diffItems.length - 1
          : (currentIdx + direction + diffItems.length) % diffItems.length;
      const next = diffItems[nextIdx];
      if (next === undefined) return;
      if (itemsA.includes(next)) onChangeA(next);
      if (itemsB.includes(next)) onChangeB(next);
    },
    [diffItems, selectedA, selectedB, itemsA, itemsB, onChangeA, onChangeB]
  );

  useEffect(() => {
    const handleShortcut = (e: KeyboardEvent) => {
      if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      e.preventDefault();
      stepDiff(e.key === 'ArrowUp' ? -1 : 1);
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [stepDiff]);

  const handleToggleSync = useCallback(() => {
    const next = !syncItems;
    setSyncItems(next);
    if (next && selectedA !== selectedB) {
      if (selectedA && itemsB.includes(selectedA)) {
        onChangeB(selectedA);
      } else if (selectedB && itemsA.includes(selectedB)) {
        onChangeA(selectedB);
      }
    }
  }, [syncItems, selectedA, selectedB, itemsA, itemsB, onChangeA, onChangeB]);

  return (
    <div className="relative z-40 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-slate-200 bg-white px-3.5 py-2.5">
      <KposnDropdown
        id="select-kposn-a"
        label="Order A KPOSN"
        items={itemsA}
        selected={selectedA}
        varianceMap={varianceMap}
        severityMap={severityMap}
        onSelect={handleChangeA}
      />
      <button
        type="button"
        aria-pressed={syncItems}
        onClick={handleToggleSync}
        title={
          syncItems
            ? 'Item selectors synced (click to unlink for cross-item comparison)'
            : 'Item selectors unlinked (click to sync matching KPOSN)'
        }
        aria-label={syncItems ? 'Unlink Order A and B item selectors' : 'Link Order A and B item selectors'}
        className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
          syncItems
            ? 'border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100'
            : 'border-slate-200 bg-white text-slate-400 hover:bg-slate-50 hover:text-slate-600'
        }`}
      >
        {syncItems ? (
          <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <Link2Off className="h-3.5 w-3.5" aria-hidden="true" />
        )}
      </button>
      <KposnDropdown
        id="select-kposn-b"
        label="Order B KPOSN"
        items={itemsB}
        selected={selectedB}
        varianceMap={varianceMap}
        severityMap={severityMap}
        onSelect={handleChangeB}
      />

      {diffItems.length > 0 && (
        <div
          className="inline-flex items-center rounded border border-slate-300 bg-white"
          role="group"
          aria-label="Step through variance items"
        >
          <button
            type="button"
            onClick={() => stepDiff(-1)}
            title="Previous variance item (Alt+Up)"
            className="inline-flex items-center gap-0.5 rounded-l px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Prev Diff</span>
          </button>
          <span className="h-4 w-px bg-slate-200" aria-hidden="true" />
          <button
            type="button"
            onClick={() => stepDiff(1)}
            title="Next variance item (Alt+Down)"
            className="inline-flex items-center gap-0.5 rounded-r px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
          >
            <span>Next Diff</span>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="ml-auto flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
        {isCrossItem && (
          <span className="rounded border border-sky-200 bg-sky-50 px-2 py-0.5 font-medium text-sky-800">
            Comparing {selectedA} vs {selectedB}
          </span>
        )}
        <span className="inline-flex items-center gap-1">
          <AlertTriangle className="h-3 w-3 text-rose-600" aria-hidden="true" />
          Missing / status diff
        </span>
        <span className="inline-flex items-center gap-1">
          <Diamond className="h-2.5 w-2.5 fill-amber-500 text-amber-600" aria-hidden="true" />
          Value / step diff
        </span>
      </div>
    </div>
  );
}
