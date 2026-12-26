import fs from 'node:fs';
import path from 'node:path';
import { historyColumns, knipHistoryColumns, parseHistory, type HistoryColumn, type HistoryRow } from '../../scripts/lib/history.ts';

export { historyColumns, knipHistoryColumns };

export type { HistoryRow };

const historyDir = path.resolve(process.cwd(), 'history');

/** A row of any history CSV. */
export type AnyHistoryRow = Record<string, string>;

/** Reads history/<file> (e.g. "all.csv" or "knip/all.csv"); null when the file does not exist yet. */
export function loadHistory(file: string, columns: readonly string[] = historyColumns): AnyHistoryRow[] | null {
  const target = path.join(historyDir, file);
  if (!fs.existsSync(target)) return null;
  return parseHistory(fs.readFileSync(target, 'utf8'), columns).filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.date ?? ''));
}

export type MetricKey = Exclude<HistoryColumn, 'date'>;

export interface Metric {
  key: string;
  label: string;
}

export const knipMetrics: Metric[] = [
  { key: 'knip_reports', label: 'knip-report.md files' },
  { key: 'packages_with_findings', label: 'Packages with findings' },
  { key: 'unlisted_dependencies', label: 'Unlisted dependencies' },
  { key: 'unused_dependencies', label: 'Unused dependencies' },
  { key: 'unused_dev_dependencies', label: 'Unused devDependencies' },
  { key: 'referenced_optional_peer_dependencies', label: 'Referenced optional peerDependencies' },
];

export const metrics: { key: MetricKey; label: string }[] = [
  { key: 'package_json_files', label: 'package.json files' },
  { key: 'plugins', label: 'Plugins' },
  { key: 'workspaces', label: 'Workspaces' },
  { key: 'dependencies', label: 'Dependencies' },
  { key: 'vulnerable', label: 'Security advisories' },
  { key: 'vulnerable_critical', label: 'Security: critical' },
  { key: 'vulnerable_high', label: 'Security: high' },
  { key: 'vulnerable_medium', label: 'Security: medium' },
  { key: 'vulnerable_low', label: 'Security: low' },
  { key: 'deprecated', label: 'Deprecated' },
  { key: 'major', label: 'Major updates' },
  { key: 'outdated', label: 'Outdated' },
  { key: 'stale', label: 'Stale' },
  { key: 'stale_1y', label: 'Stale: over 1 year' },
  { key: 'stale_2y', label: 'Stale: over 2 years' },
  { key: 'stale_3y', label: 'Stale: over 3 years' },
  { key: 'stale_5y', label: 'Stale: over 5 years' },
  { key: 'unknown', label: 'Unknown' },
  { key: 'ok', label: 'Up to date' },
];

/** Rows that have a value for `key`; columns added later are empty in older rows. */
export function recordedRows(rows: AnyHistoryRow[], key: string): AnyHistoryRow[] {
  return rows.filter((row) => row[key] !== '');
}

// SVG geometry, in viewBox units.
export const chartSize = { width: 320, height: 132, left: 46, right: 14, top: 12, bottom: 24 };

export interface ChartPoint {
  /** x of the change, in viewBox units */
  x: number;
  y: number;
  value: number;
  /** "2026-12-08 – 2026-12-10" or "since 2026-12-08" */
  span: string;
}

export interface ChartModel {
  key: string;
  label: string;
  latest: number;
  deltaText: string;
  path: string;
  points: ChartPoint[];
  end: { x: number; y: number };
  yTicks: { y: number; label: string }[];
  xLabels: { x: number; label: string; anchor: 'start' | 'end' }[];
  ariaLabel: string;
}

const DAY = 86_400_000;
const dayNumber = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / DAY);
const fmt = (n: number) => n.toLocaleString('en-US');

/** Clean integer ticks (1/2/5 × 10^k) covering [min, max]; counts never go below 0. */
function niceTicks(min: number, max: number): number[] {
  if (min === max) {
    const pad = Math.max(1, Math.ceil(Math.abs(max) * 0.05));
    min -= pad;
    max += pad;
  }
  min = Math.max(0, min);
  const raw = (max - min) / 2;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * magnitude).find((s) => s >= raw) ?? raw);
  const ticks: number[] = [];
  for (let t = Math.floor(min / step) * step; t <= Math.ceil(max / step) * step + step / 2; t += step) ticks.push(t);
  return ticks;
}

/** `rows` must have a value for the metric; see recordedRows. */
export function buildChart(rows: AnyHistoryRow[], metric: Metric, reportDate: string): ChartModel {
  const { width, height, left, right, top, bottom } = chartSize;
  const values = rows.map((r) => Number(r[metric.key]) || 0);
  const days = rows.map((r) => dayNumber(r.date));
  const lastRow = rows.at(-1)!;
  const endDate = reportDate > lastRow.date ? reportDate : lastRow.date;

  // Each date covers a whole day, so the right edge is the end of the report
  // day and the current value always gets a visible run.
  const d0 = days[0]!;
  const d1 = dayNumber(endDate) + 1;
  const x = (day: number) => left + ((day - d0) / (d1 - d0)) * (width - left - right);

  const ticks = niceTicks(Math.min(...values), Math.max(...values));
  const lo = ticks[0]!;
  const hi = ticks.at(-1)!;
  const y = (v: number) => top + (1 - (v - lo) / (hi - lo)) * (height - top - bottom);
  const compact = hi >= 10_000;
  const tickLabel = (v: number) => (compact ? `${Number((v / 1000).toFixed(v % 1000 ? 1 : 0))}K` : fmt(v));

  // Step line: each value holds until the next recorded change.
  const points: ChartPoint[] = rows.map((row, i) => ({
    x: x(days[i]!),
    y: y(values[i]!),
    value: values[i]!,
    span: rows[i + 1] ? `${row.date} – ${rows[i + 1]!.date}` : `since ${row.date}`,
  }));
  let path = `M${points[0]!.x.toFixed(1)},${points[0]!.y.toFixed(1)}`;
  for (const p of points.slice(1)) path += ` H${p.x.toFixed(1)} V${p.y.toFixed(1)}`;
  const endX = x(d1);
  path += ` H${endX.toFixed(1)}`;

  const latest = values.at(-1)!;
  const first = values[0]!;
  const change = latest - first;
  const deltaText =
    rows.length === 1
      ? `first recorded ${rows[0]!.date}`
      : change === 0
        ? `no net change since ${rows[0]!.date}`
        : `${change > 0 ? '+' : '−'}${fmt(Math.abs(change))} since ${rows[0]!.date}`;

  const xLabels: ChartModel['xLabels'] = [{ x: endX, label: endDate, anchor: 'end' }];
  if (rows[0]!.date !== endDate) xLabels.unshift({ x: x(d0), label: rows[0]!.date, anchor: 'start' });

  return {
    key: metric.key,
    label: metric.label,
    latest,
    deltaText,
    path,
    points,
    end: { x: endX, y: y(latest) },
    yTicks: ticks.map((t) => ({ y: y(t), label: tickLabel(t) })),
    xLabels,
    ariaLabel: `${metric.label}: ${fmt(latest)} now, ${deltaText}. ${rows.length} recorded ${rows.length === 1 ? 'value' : 'changes'}.`,
  };
}
