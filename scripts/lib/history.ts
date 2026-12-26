/**
 * Daily history of the report numbers as CSV.
 *
 * A file only records changes: a run whose numbers equal the last row leaves
 * the file untouched, a second run on the same day replaces that day's row,
 * and a run on a new day with different numbers appends a row.
 */
import type { KnipPackage, Summary } from './types.ts';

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

/** Columns of history/knip/*.csv: the numbers of the Knip reports page. */
export const knipHistoryColumns = [
  'date',
  'knip_reports',
  'packages_with_findings',
  'unlisted_dependencies',
  'unused_dependencies',
  'unused_dev_dependencies',
  'referenced_optional_peer_dependencies',
] as const;

export type KnipHistoryColumn = (typeof knipHistoryColumns)[number];
export type KnipHistoryRow = Record<KnipHistoryColumn, string>;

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
export function parseHistory<C extends string>(content: string, columns: readonly C[]): Record<C, string>[] {
  const lines = content.split(/\r?\n/).filter((line) => line.trim() !== '');
  const header = lines.shift()?.split(',').map((h) => h.trim());
  if (!header) return [];
  return lines.map((line) => {
    const cells = line.split(',');
    const byName = new Map(header.map((name, i) => [name, (cells[i] ?? '').trim()]));
    return Object.fromEntries(columns.map((c) => [c, byName.get(c) ?? ''])) as Record<C, string>;
  });
}

export function serializeHistory<C extends string>(rows: Record<C, string>[], columns: readonly C[]): string {
  return [columns.join(','), ...rows.map((row) => columns.map((c) => row[c]).join(','))].join('\n') + '\n';
}

function sameNumbers<C extends string>(a: Record<C, string>, b: Record<C, string>, columns: readonly C[]): boolean {
  return columns.every((c) => c === 'date' || a[c] === b[c]);
}

/**
 * Applies `row` to an existing CSV (or `undefined` when the file does not exist yet).
 * Returns the new content and whether it differs from `existing`.
 */
export function updateHistory<C extends 'date' | (string & {})>(
  existing: string | undefined,
  row: Record<C, string>,
  columns: readonly C[],
): { content: string; changed: boolean; action: HistoryAction } {
  const dateOf = (r: Record<C, string>) => (r as Record<string, string>).date;
  if (existing === undefined || existing.trim() === '') {
    const content = serializeHistory([row], columns);
    return { content, changed: true, action: 'created' };
  }

  const rows = parseHistory(existing, columns);
  const last = rows.at(-1);
  let action: HistoryAction;

  if (last && sameNumbers(last, row, columns)) {
    return { content: existing, changed: false, action: 'unchanged' };
  }
  if (last && dateOf(last) === dateOf(row)) {
    rows[rows.length - 1] = row;
    action = 'updated';
    // Today's numbers went back to the previous row's: drop today's row so
    // the file keeps recording changes only.
    const previous = rows.at(-2);
    if (previous && sameNumbers(previous, row, columns)) {
      rows.pop();
      action = 'removed';
    }
  } else {
    rows.push(row);
    action = 'appended';
  }

  const content = serializeHistory(rows, columns);
  return { content, changed: content !== existing, action };
}

/** Builds a row of history/knip/*.csv from the packages of one or more repositories. */
export function knipHistoryRow(date: string, packages: readonly KnipPackage[]): KnipHistoryRow {
  const sum = (key: 'unlistedDependencies' | 'unusedDependencies' | 'unusedDevDependencies' | 'referencedOptionalPeerDependencies') =>
    packages.reduce((total, pkg) => total + pkg[key].length, 0);
  const withFindings = packages.filter(
    (pkg) =>
      pkg.unlistedDependencies.length + pkg.unusedDependencies.length + pkg.unusedDevDependencies.length + pkg.referencedOptionalPeerDependencies.length > 0,
  ).length;
  const values: Record<KnipHistoryColumn, number | string> = {
    date,
    knip_reports: packages.length,
    packages_with_findings: withFindings,
    unlisted_dependencies: sum('unlistedDependencies'),
    unused_dependencies: sum('unusedDependencies'),
    unused_dev_dependencies: sum('unusedDevDependencies'),
    referenced_optional_peer_dependencies: sum('referencedOptionalPeerDependencies'),
  };
  return Object.fromEntries(knipHistoryColumns.map((c) => [c, String(values[c])])) as KnipHistoryRow;
}
