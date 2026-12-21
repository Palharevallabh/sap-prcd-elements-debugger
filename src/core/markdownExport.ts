import { formatAmount, formatDelta, getKinakLabel, resolveDisplayCurrency } from './calculator';
import type { AlignedRow, NetSummary, PricingRow, SapPricingConfig } from './types';

/**
 * Escapes untrusted text for safe insertion into Markdown tables and prose,
 * preventing link/image passive exfiltration (![](url)) and raw HTML injection.
 */
function escapeValue(text: string): string {
  return text
    .replace(/\r?\n/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/[|[\]()<>`]/g, (ch) => `\\${ch}`)
    .trim();
}

/**
 * Sanitizes untrusted values placed inside inline code spans (`...`)
 * where backslashes render literally and pipes still break GFM table cells.
 */
function escapeInlineCode(text: string): string {
  return text
    .replace(/\r?\n/g, ' ')
    .replace(/`/g, '')
    .replace(/\|/g, '\\|')
    .trim();
}

function escapeCell(text: string): string {
  return text.replace(/\r?\n/g, ' ').trim();
}

function formatStep(row: PricingRow | null): string {
  if (!row) return '—';
  return `${escapeValue(row.STUNR)}/${escapeValue(row.ZAEHK)}`;
}

function formatFlags(row: PricingRow | null, config: SapPricingConfig): string {
  if (!row) return '—';
  const parts: string[] = [];
  if (row.KINAK.trim()) {
    parts.push(`${escapeValue(row.KINAK)}: ${escapeValue(getKinakLabel(row.KINAK, config))}`);
  }
  if (row.KSTAT.trim().toUpperCase() === 'X') {
    parts.push('Statistical (KSTAT=X)');
  }
  if ((row.KRUEK ?? '').trim().toUpperCase() === 'X') {
    parts.push('Accrual (KRUEK=X)');
  }
  return parts.length > 0 ? parts.join('; ') : 'Active';
}

export interface MarkdownSummaryOptions {
  kposnA: string;
  kposnB: string;
  alignedRows: AlignedRow[];
  netSummary: NetSummary;
  config: SapPricingConfig;
}

/**
 * Generates clean Jira / ServiceNow Markdown covering only divergent (non-MATCH) rows.
 */
export function generateMarkdownSummary({
  kposnA,
  kposnB,
  alignedRows,
  netSummary,
  config,
}: MarkdownSummaryOptions): string {
  const divergent = alignedRows.filter((row) => !row.statuses.includes('MATCH'));
  const lines: string[] = [];
  const safeCurrA = escapeInlineCode(netSummary.currencyA);
  const safeCurrB = escapeInlineCode(netSummary.currencyB);

  lines.push('### SAP S/4HANA PRCD_ELEMENTS Pricing Variance Summary');
  lines.push('');
  lines.push(
    `- **Item A (Baseline):** \`${escapeInlineCode(kposnA || 'N/A')}\`  |  **Item B (Issue):** \`${escapeInlineCode(kposnB || 'N/A')}\``
  );
  lines.push(
    `- **Calculated Net (approx.):** A = \`${formatAmount(netSummary.netA, safeCurrA)}\` | B = \`${formatAmount(netSummary.netB, safeCurrB)}\` | Delta = \`${formatDelta(
      netSummary.netDelta,
      netSummary.currencyMismatch ? '' : safeCurrA || safeCurrB
    )}\`${
      netSummary.currencyMismatch
        ? ' *(mixed rate currencies WAERS — verify VBAK/VBRK-WAERK)*'
        : ''
    }`
  );
  lines.push(
    `- **Tax (approx.):** A = \`${formatAmount(netSummary.taxA, safeCurrA)}\` | B = \`${formatAmount(netSummary.taxB, safeCurrB)}\``
  );
  lines.push(
    '- _Note: Calculated net (approx.) sums active, non-statistical, non-accrual (`KRUEK ≠ X`), non-tax `KWERT` rows and is not SAP `VBAP-NETWR`._'
  );
  lines.push('');

  if (divergent.length === 0) {
    lines.push('No variances found between the selected items.');
    return lines.join('\n');
  }

  lines.push(
    '| Status | KSCHL | Step A | Step B | Base (A → B) | Rate (A → B) | Value KWERT (A → B) | Delta | Flags A → B |'
  );
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');

  for (const item of divergent) {
    const label = Object.prototype.hasOwnProperty.call(config.conditionTypes, item.kschl)
      ? (config.conditionTypes[item.kschl] ?? '')
      : '';
    const safeKschl = escapeInlineCode(item.kschl);
    const kschlDisplay = label ? `\`${safeKschl}\` (${escapeValue(label)})` : `\`${safeKschl}\``;
    const flagsDisplay = `${formatFlags(item.rowA, config)} → ${formatFlags(item.rowB, config)}`;
    const rowCurrency = netSummary.currencyMismatch
      ? ''
      : escapeValue(resolveDisplayCurrency(netSummary.currencyA || netSummary.currencyB));

    const cells = [
      item.statuses.join(', '),
      kschlDisplay,
      formatStep(item.rowA),
      formatStep(item.rowB),
      `${formatAmount(item.rowA?.KAWRT ?? null)} → ${formatAmount(item.rowB?.KAWRT ?? null)}`,
      `${formatAmount(item.rowA?.KBETR ?? null)} → ${formatAmount(item.rowB?.KBETR ?? null)}`,
      `${formatAmount(item.rowA?.KWERT ?? null)} → ${formatAmount(item.rowB?.KWERT ?? null)}`,
      item.kwertDelta === null ? '—' : formatDelta(item.kwertDelta, rowCurrency),
      flagsDisplay,
    ].map(escapeCell);

    lines.push(`| ${cells.join(' | ')} |`);
  }

  return lines.join('\n');
}
