/**
 * Daily history of the report numbers as CSV.
 *
 * A file only records changes: a run whose numbers equal the last row leaves
 * the file untouched, a second run on the same day replaces that day's row,
 * and a run on a new day with different numbers appends a row.
 */
import type { Summary } from './types.ts';

export const historyColumns = [
  'date',
  'package_json_files',
  'plugins',
  'workspaces',
  'dependencies',
  'vulnerable',
  'deprecated',
  'major',
  'outdated',
  'stale',
  'unknown',
  'ok',
  // Splits of `vulnerable` (by highest advisory severity) and of `stale` (by
  // age of the latest release). Appended later, so older rows leave them empty.
  'vulnerable_critical',
  'vulnerable_high',
  'vulnerable_medium',
  'vulnerable_low',
  'stale_1y',
  'stale_2y',
  'stale_3y',
  'stale_5y',
] as const;

export type HistoryColumn = (typeof historyColumns)[number];
export type HistoryRow = Record<HistoryColumn, string>;

export interface HistoryCounts {
  packageJsonFiles: number;
  plugins: number;
  workspaces: number;
  summary: Summary;
}

export type HistoryAction = 'created' | 'appended' | 'updated' | 'removed' | 'unchanged';

/** Builds a row; the badge columns use the same numbers as the site's badges. */
export function historyRow(date: string, counts: HistoryCounts): HistoryRow {
  const s = counts.summary;
  const values: Record<HistoryColumn, number | string> = {
    date,
    package_json_files: counts.packageJsonFiles,
    plugins: counts.plugins,
    workspaces: counts.workspaces,
    dependencies: s.dependencies,
    vulnerable: s.vulnerable,
    deprecated: s.deprecated,
    major: s.outdatedMajor,
    outdated: s.outdated,
    stale: s.stale,
    unknown: s.unknown,
    ok: s.ok,
    vulnerable_critical: s.vulnerableCritical,
    vulnerable_high: s.vulnerableHigh,
    vulnerable_medium: s.vulnerableMedium,
    vulnerable_low: s.vulnerableLow,
    stale_1y: s.stale1y,
    stale_2y: s.stale2y,
    stale_3y: s.stale3y,
    stale_5y: s.stale5y,
  };
  return Object.fromEntries(historyColumns.map((c) => [c, String(values[c])])) as HistoryRow;
}

/** Parses a history CSV. Columns are matched by header name, so files written with older column sets still load. */
export function parseHistory(content: string): HistoryRow[] {
  const lines = content.split(/\r?\n/).filter((line) => line.trim() !== '');
  const header = lines.shift()?.split(',').map((h) => h.trim());
  if (!header) return [];
  return lines.map((line) => {
    const cells = line.split(',');
    const byName = new Map(header.map((name, i) => [name, (cells[i] ?? '').trim()]));
    return Object.fromEntries(historyColumns.map((c) => [c, byName.get(c) ?? ''])) as HistoryRow;
  });
}

export function serializeHistory(rows: HistoryRow[]): string {
  return [historyColumns.join(','), ...rows.map((row) => historyColumns.map((c) => row[c]).join(','))].join('\n') + '\n';
}

function sameNumbers(a: HistoryRow, b: HistoryRow): boolean {
  return historyColumns.every((c) => c === 'date' || a[c] === b[c]);
}

/**
 * Applies `row` to an existing CSV (or `undefined` when the file does not exist yet).
 * Returns the new content and whether it differs from `existing`.
 */
export function updateHistory(existing: string | undefined, row: HistoryRow): { content: string; changed: boolean; action: HistoryAction } {
  if (existing === undefined || existing.trim() === '') {
    const content = serializeHistory([row]);
    return { content, changed: true, action: 'created' };
  }

  const rows = parseHistory(existing);
  const last = rows.at(-1);
  let action: HistoryAction;

  if (last && sameNumbers(last, row)) {
    return { content: existing, changed: false, action: 'unchanged' };
  }
  if (last && last.date === row.date) {
    rows[rows.length - 1] = row;
    action = 'updated';
    // Today's numbers went back to the previous row's: drop today's row so
    // the file keeps recording changes only.
    const previous = rows.at(-2);
    if (previous && sameNumbers(previous, row)) {
      rows.pop();
      action = 'removed';
    }
  } else {
    rows.push(row);
    action = 'appended';
  }

  const content = serializeHistory(rows);
  return { content, changed: content !== existing, action };
}
