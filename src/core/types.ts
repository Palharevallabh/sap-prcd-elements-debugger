export type NumberLocale = 'auto' | 'us' | 'eu';

export interface PricingRow {
  KNUMV: string; // preserve leading zeros
  KPOSN: string; // preserve leading zeros (e.g. "000010", "000000" for header)
  STUNR: string; // preserve leading zeros (e.g. "010")
  ZAEHK: string; // preserve leading zeros (e.g. "01")
  KSCHL: string; // condition type (trimmed, uppercase)
  KAWRT: number | null; // condition base value
  KBETR: number | null; // rate
  WAERS: string; // condition rate currency (e.g. "EUR", "USD", "%") — not VBAK/VBRK-WAERK
  KWERT: number | null; // condition value (stored in document currency WAERK)
  KINAK: string; // inactive flag (trimmed, uppercase, "" if active)
  KSTAT: string; // statistical flag ("X" or "")
  KRUEK?: string; // accrual flag ("X" or "")
  KOAID?: string; // condition class ("D" = tax)
  KVSL1?: string; // account key
}

export type DiffStatus =
  | 'MATCH'
  | 'VALUE_DIFF'
  | 'STATUS_DIFF'
  | 'STEP_SHIFT'
  | 'MISSING_IN_B'
  | 'EXTRA_IN_B';

export interface AlignedRow {
  id: string;
  kschl: string;
  occurrence: number;
  rowA: PricingRow | null;
  rowB: PricingRow | null;
  statuses: DiffStatus[];
  primarySeverity: 'red' | 'amber' | 'neutral';
  kwertDelta: number | null;
}

export interface NetSummary {
  netA: number;
  netB: number;
  taxA: number;
  taxB: number;
  netDelta: number | null; // B - A in document currency (WAERK)
  currencyA: string;
  currencyB: string;
  currencyMismatch: boolean; // true when mixed non-percentage WAERS rate currencies are present
}

export interface KinakEntry {
  label: string;
  verified: boolean;
  source: string;
}

export interface SapPricingConfig {
  conditionTypes: Record<string, string>;
  kinak: Record<string, KinakEntry>;
  taxFallbackList: string[];
}

export interface ParseResult {
  rows: PricingRow[];
  warnings: string[];
  ambiguousSamples: string[];
}
