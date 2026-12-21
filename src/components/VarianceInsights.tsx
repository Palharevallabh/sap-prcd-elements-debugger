import { useEffect, useRef, useState } from 'react';
import { Check, CheckCircle2, Download, Image as ImageIcon, Info } from 'lucide-react';
import { formatAmount, formatDelta } from '../core/calculator';
import type { NetWaterfallResult, RootCauseResult } from '../core/diagnostics';

interface VarianceInsightsProps {
  waterfall: NetWaterfallResult;
  rootCauses: RootCauseResult;
  kposnA: string;
  kposnB: string;
}

const CHART_HEIGHT = 248;
const PAD_TOP = 38;
const PAD_BOTTOM = 58;
const PAD_LEFT = 74;
const PAD_RIGHT = 28;
const PLOT_HEIGHT = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;

// Restrained Fiori-aligned light palette (color-blind safe teal/amber vs slate anchors).
const FILL_ANCHOR = '#475569'; // slate-600
const FILL_POSITIVE = '#0f766e'; // teal-700
const FILL_NEGATIVE = '#b45309'; // amber-700
const FILL_OTHER = '#64748b'; // slate-500

function compactTick(val: number): string {
  const abs = Math.abs(val);
  if (abs >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (abs >= 10_000) return `${(val / 1_000).toFixed(0)}k`;
  return val.toLocaleString('en-US', { maximumFractionDigits: 0 });
}

function niceTicks(minVal: number, maxVal: number, targetCount = 4): number[] {
  const span = maxVal - minVal;
  if (span <= 0) return [minVal];
  const rawStep = span / targetCount;
  const pow = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const scaled = rawStep / pow;
  const niceScaled = scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10;
  const step = niceScaled * pow;
  const start = Math.floor(minVal / step) * step;
  const end = Math.ceil(maxVal / step) * step;
  const ticks: number[] = [];
  for (let t = start; t <= end + step * 0.001; t += step) {
    ticks.push(Math.round(t * 100) / 100);
  }
  return ticks;
}

export function VarianceInsights({
  waterfall,
  rootCauses,
  kposnA,
  kposnB,
}: VarianceInsightsProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [pngState, setPngState] = useState<'idle' | 'copied' | 'downloaded' | 'error'>('idle');
  const [svgDownloaded, setSvgDownloaded] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const flashPngState = (state: 'copied' | 'downloaded' | 'error') => {
    setPngState(state);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setPngState('idle');
      timerRef.current = null;
    }, 2500);
  };

  const hasVariances = rootCauses.primary.length > 0 || rootCauses.cascading.length > 0;

  if (!hasVariances) {
    return (
      <section
        aria-label="Variance diagnostics"
        className="flex items-center gap-2 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-600"
      >
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
        <span>No pricing variances on this item.</span>
      </section>
    );
  }

  const slotCount = 2 + waterfall.bars.length;
  const slotWidth = slotCount <= 5 ? 112 : slotCount <= 7 ? 96 : 86;
  const barWidth = Math.min(58, Math.round(slotWidth * 0.6));
  const chartWidth = Math.max(520, PAD_LEFT + PAD_RIGHT + slotCount * slotWidth);
  const plotWidth = chartWidth - PAD_LEFT - PAD_RIGHT;

  const yValues: number[] = [0, waterfall.netA, waterfall.netB];
  for (const bar of waterfall.bars) {
    yValues.push(bar.start, bar.end);
  }
  const rawMin = Math.min(...yValues);
  const rawMax = Math.max(...yValues);
  const rawSpan = rawMax - rawMin || Math.max(Math.abs(rawMax), 100);
  const domainMin = rawMin < 0 ? rawMin - rawSpan * 0.14 : 0;
  const domainMax = rawMax + rawSpan * 0.16;
  const ticks = niceTicks(domainMin, domainMax, 4);
  const minTick = Math.min(domainMin, ticks[0] ?? domainMin);
  const maxTick = Math.max(domainMax, ticks[ticks.length - 1] ?? domainMax);
  const span = maxTick - minTick || 1;

  const toY = (value: number): number =>
    PAD_TOP + ((maxTick - value) / span) * PLOT_HEIGHT;

  const zeroY = toY(0);
  const centerX = (idx: number): number =>
    PAD_LEFT + (idx + 0.5) * (plotWidth / slotCount);

  const safeSlug = (kposnA && kposnB && kposnA !== kposnB
    ? `${kposnA}-vs-${kposnB}`
    : kposnA || kposnB || 'item'
  ).replace(/[^A-Za-z0-9_-]/g, '');

  const serializeSvgDataUrl = (): string | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(chartWidth));
    clone.setAttribute('height', String(CHART_HEIGHT));
    const xml = new XMLSerializer().serializeToString(clone);
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
  };

  const triggerDataUrlDownload = (href: string, filename: string) => {
    const link = document.createElement('a');
    link.href = href;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleDownloadSvg = () => {
    const dataUrl = serializeSvgDataUrl();
    if (!dataUrl) return;
    triggerDataUrlDownload(dataUrl, `prcd-net-waterfall-${safeSlug}.svg`);
    setSvgDownloaded(true);
    window.setTimeout(() => setSvgDownloaded(false), 2000);
  };

  const handleCopyPng = async () => {
    const svgUrl = serializeSvgDataUrl();
    if (!svgUrl) {
      flashPngState('error');
      return;
    }
    try {
      const img = new Image();
      img.decoding = 'sync';
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('SVG image load failed'));
        img.src = svgUrl;
      });
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = chartWidth * scale;
      canvas.height = CHART_HEIGHT * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0, chartWidth, CHART_HEIGHT);

      const pngBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/png')
      );
      if (!pngBlob) throw new Error('PNG encoding failed');

      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
          flashPngState('copied');
          return;
        } catch {
          // Fall through to PNG download using data URL (CSP img-src 'self' data: safe).
        }
      }
      triggerDataUrlDownload(canvas.toDataURL('image/png'), `prcd-net-waterfall-${safeSlug}.png`);
      flashPngState('downloaded');
    } catch {
      flashPngState('error');
    }
  };

  const ariaLabel = waterfall.available
    ? `Net variance waterfall from ${formatAmount(waterfall.netA)} to ${formatAmount(waterfall.netB)}${waterfall.currency ? ` ${waterfall.currency}` : ''}, delta ${formatDelta(waterfall.netDelta)}${waterfall.bars.length > 0 ? `: ${waterfall.bars.map((b) => `${b.label} ${formatDelta(b.impact)}`).join(', ')}` : ''}`
    : 'Net variance waterfall unavailable due to disjoint currencies';

  return (
    <section
      aria-label="Root-cause diagnostics and net variance waterfall"
      className="overflow-hidden rounded-md border border-slate-200 bg-white"
    >
      {/* Root-Cause Callout Strip */}
      <div className="flex flex-col gap-2 border-b border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-1 items-start gap-2 leading-relaxed text-slate-700">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-700" aria-hidden="true" />
          <p className="min-w-0">
            <strong className="font-semibold text-slate-900">Primary drivers:</strong>{' '}
            {rootCauses.primary.map((item, idx) => (
              <span key={item.id}>
                {idx > 0 && ', '}
                <code className="rounded bg-slate-200/70 px-1 py-0.5 font-mono-num text-[11px] font-semibold text-slate-900">
                  {item.kschl}
                </code>{' '}
                <span className="text-slate-600">
                  ({item.reason}
                  {Math.abs(item.netImpact) >= 0.005 ? (
                    <>, <span className="font-mono-num font-medium text-slate-800">{formatDelta(item.netImpact)}</span></>
                  ) : null}
                  )
                </span>
              </span>
            ))}
            {rootCauses.cascading.length > 0 && (
              <>
                <span className="mx-1.5 text-slate-300" aria-hidden="true">
                  &bull;
                </span>
                <strong className="font-semibold text-slate-900">Cascading recalculations:</strong>{' '}
                {rootCauses.cascading.map((item, idx) => (
                  <span key={item.id}>
                    {idx > 0 && ', '}
                    <code className="rounded bg-slate-200/70 px-1 py-0.5 font-mono-num text-[11px] font-semibold text-slate-700">
                      {item.kschl}
                    </code>{' '}
                    <span className="text-slate-500">({item.reason})</span>
                  </span>
                ))}
              </>
            )}
          </p>
        </div>

        {waterfall.available && (
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={handleDownloadSvg}
              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              {svgDownloaded ? (
                <>
                  <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                  <span className="text-emerald-700">Saved SVG</span>
                </>
              ) : (
                <>
                  <Download className="h-3 w-3" aria-hidden="true" />
                  <span>Download SVG</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => void handleCopyPng()}
              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              {pngState === 'copied' ? (
                <>
                  <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                  <span className="text-emerald-700">Copied PNG</span>
                </>
              ) : pngState === 'downloaded' ? (
                <>
                  <Download className="h-3 w-3 text-sky-700" aria-hidden="true" />
                  <span className="text-sky-800">Saved PNG</span>
                </>
              ) : pngState === 'error' ? (
                <span className="text-rose-700">PNG failed</span>
              ) : (
                <>
                  <ImageIcon className="h-3 w-3" aria-hidden="true" />
                  <span>Copy PNG</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>

      {/* Pure-SVG Net Variance Waterfall */}
      {!waterfall.available ? (
        <div className="px-4 py-5 text-center text-xs text-slate-500">
          Net variance waterfall is unavailable because Order A and Order B use disjoint currencies.
        </div>
      ) : (
        <div className="px-3.5 py-2.5">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>
              <strong className="font-semibold text-slate-700">Net Variance Bridge</strong>{' '}
              (active non-tax <code className="font-mono-num text-slate-600">KWERT</code>
              {waterfall.currency ? ` in ${waterfall.currency}` : ''}; tax excluded)
              {waterfall.bars.length === 0 && ' — no non-zero net drivers'}
            </span>
            <span className="inline-flex items-center gap-3 text-[10px]">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-slate-600" aria-hidden="true" />
                Anchor
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-teal-700" aria-hidden="true" />
                Increase (+)
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-amber-700" aria-hidden="true" />
                Decrease (&minus;)
              </span>
            </span>
          </div>

          <div className="overflow-x-auto">
            <svg
              ref={svgRef}
              role="img"
              aria-label={ariaLabel}
              viewBox={`0 0 ${chartWidth} ${CHART_HEIGHT}`}
              width={chartWidth}
              height={CHART_HEIGHT}
              className="mx-auto block"
              fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
            >
              <rect x={0} y={0} width={chartWidth} height={CHART_HEIGHT} fill="#ffffff" />

              {/* Horizontal gridlines & Y ticks */}
              {ticks.map((tick) => {
                const y = toY(tick);
                const isZero = Math.abs(tick) < 1e-6;
                return (
                  <g key={tick}>
                    <line
                      x1={PAD_LEFT}
                      x2={chartWidth - PAD_RIGHT}
                      y1={y}
                      y2={y}
                      stroke={isZero ? '#94a3b8' : '#e2e8f0'}
                      strokeWidth={isZero ? 1.25 : 1}
                    />
                    <text
                      x={PAD_LEFT - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      fontSize={10}
                      fill="#64748b"
                    >
                      {compactTick(tick)}
                    </text>
                  </g>
                );
              })}

              {/* Connectors between bars */}
              {(() => {
                const totalSteps = 2 + waterfall.bars.length;
                const connectors: Array<{ x1: number; x2: number; y: number; key: string }> = [];
                for (let i = 0; i < totalSteps - 1; i++) {
                  const val = i === 0 ? waterfall.netA : waterfall.bars[i - 1]!.end;
                  connectors.push({
                    key: `conn-${i}`,
                    x1: centerX(i) + barWidth / 2,
                    x2: centerX(i + 1) - barWidth / 2,
                    y: toY(val),
                  });
                }
                return connectors.map((c) => (
                  <line
                    key={c.key}
                    x1={c.x1}
                    x2={c.x2}
                    y1={c.y}
                    y2={c.y}
                    stroke="#94a3b8"
                    strokeWidth={1}
                    strokeDasharray="3,3"
                  />
                ));
              })()}

              {/* Anchor: Net A */}
              {(() => {
                const cx = centerX(0);
                const yA = toY(waterfall.netA);
                const top = Math.min(yA, zeroY);
                const h = Math.max(2, Math.abs(zeroY - yA));
                const labelY = waterfall.netA >= 0 ? top - 7 : top + h + 13;
                return (
                  <g>
                    <rect
                      x={cx - barWidth / 2}
                      y={top}
                      width={barWidth}
                      height={h}
                      rx={2}
                      fill={FILL_ANCHOR}
                    />
                    <text
                      x={cx}
                      y={labelY}
                      textAnchor="middle"
                      fontSize={10.5}
                      fontWeight={600}
                      fill="#1e293b"
                    >
                      {formatAmount(waterfall.netA)}
                    </text>
                    <text
                      x={cx}
                      y={CHART_HEIGHT - 30}
                      textAnchor="middle"
                      fontSize={11}
                      fontWeight={600}
                      fill="#0f172a"
                    >
                      Net A
                    </text>
                    <text
                      x={cx}
                      y={CHART_HEIGHT - 16}
                      textAnchor="middle"
                      fontSize={9.5}
                      fill="#64748b"
                    >
                      Baseline
                    </text>
                  </g>
                );
              })()}

              {/* Driver Bars */}
              {waterfall.bars.map((bar, idx) => {
                const cx = centerX(idx + 1);
                const y1 = toY(bar.start);
                const y2 = toY(bar.end);
                const top = Math.min(y1, y2);
                const h = Math.max(3, Math.abs(y2 - y1));
                const isPos = bar.impact >= 0;
                const fill =
                  bar.reason === 'Other'
                    ? FILL_OTHER
                    : isPos
                      ? FILL_POSITIVE
                      : FILL_NEGATIVE;
                const textColor =
                  bar.reason === 'Other'
                    ? '#475569'
                    : isPos
                      ? '#0f766e'
                      : '#b45309';
                const labelY = isPos ? top - 7 : top + h + 13;

                return (
                  <g key={bar.id}>
                    <rect
                      x={cx - barWidth / 2}
                      y={top}
                      width={barWidth}
                      height={h}
                      rx={2}
                      fill={fill}
                    >
                      <title>{`${bar.label} (${bar.reason}): ${formatDelta(bar.impact)}`}</title>
                    </rect>
                    <text
                      x={cx}
                      y={labelY}
                      textAnchor="middle"
                      fontSize={10.5}
                      fontWeight={600}
                      fill={textColor}
                    >
                      {formatDelta(bar.impact)}
                    </text>
                    <text
                      x={cx}
                      y={CHART_HEIGHT - 30}
                      textAnchor="middle"
                      fontSize={11}
                      fontWeight={600}
                      fill="#0f172a"
                    >
                      {bar.label}
                    </text>
                    <text
                      x={cx}
                      y={CHART_HEIGHT - 16}
                      textAnchor="middle"
                      fontSize={9.5}
                      fill="#64748b"
                    >
                      {bar.reason}
                    </text>
                  </g>
                );
              })}

              {/* Anchor: Net B */}
              {(() => {
                const cx = centerX(1 + waterfall.bars.length);
                const yB = toY(waterfall.netB);
                const top = Math.min(yB, zeroY);
                const h = Math.max(2, Math.abs(zeroY - yB));
                const labelY = waterfall.netB >= 0 ? top - 7 : top + h + 13;
                return (
                  <g>
                    <rect
                      x={cx - barWidth / 2}
                      y={top}
                      width={barWidth}
                      height={h}
                      rx={2}
                      fill={FILL_ANCHOR}
                    />
                    <text
                      x={cx}
                      y={labelY}
                      textAnchor="middle"
                      fontSize={10.5}
                      fontWeight={600}
                      fill="#1e293b"
                    >
                      {formatAmount(waterfall.netB)}
                    </text>
                    <text
                      x={cx}
                      y={CHART_HEIGHT - 30}
                      textAnchor="middle"
                      fontSize={11}
                      fontWeight={600}
                      fill="#0f172a"
                    >
                      Net B
                    </text>
                    <text
                      x={cx}
                      y={CHART_HEIGHT - 16}
                      textAnchor="middle"
                      fontSize={9.5}
                      fill="#64748b"
                    >
                      {waterfall.netDelta !== null ? formatDelta(waterfall.netDelta) : 'Issue'}
                    </text>
                  </g>
                );
              })()}
            </svg>
          </div>
        </div>
      )}
    </section>
  );
}
