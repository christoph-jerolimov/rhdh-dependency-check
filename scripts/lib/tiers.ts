/**
 * Severity of security advisories and age tiers of stale dependencies.
 * Shared by the pipeline and the site; every dependency is counted in exactly
 * one severity and one stale tier (the highest that applies).
 */
import type { Advisory, Severity, StaleYears, Summary } from './types.ts';

/** Highest severity first. */
export const severities: readonly Severity[] = ['critical', 'high', 'medium', 'low'];

export const severitySummaryKeys: Record<Severity, keyof Summary> = {
  critical: 'vulnerableCritical',
  high: 'vulnerableHigh',
  medium: 'vulnerableMedium',
  low: 'vulnerableLow',
};

/** Maps npm's advisory severity ("moderate", "info", ...) to one of the four labels. */
export function severityOf(advisory: Pick<Advisory, 'severity'>): Severity {
  switch (String(advisory.severity).toLowerCase()) {
    case 'critical':
      return 'critical';
    case 'high':
      return 'high';
    case 'moderate':
    case 'medium':
      return 'medium';
    default:
      return 'low';
  }
}

export function highestSeverity(advisories: readonly Pick<Advisory, 'severity'>[]): Severity | null {
  let best: Severity | null = null;
  for (const advisory of advisories) {
    const severity = severityOf(advisory);
    if (best === null || severities.indexOf(severity) < severities.indexOf(best)) best = severity;
  }
  return best;
}

/** Sorts advisories by severity, then by CVSS score, highest first. */
export function sortAdvisories<T extends Pick<Advisory, 'severity' | 'cvssScore'>>(advisories: readonly T[]): T[] {
  return [...advisories].sort(
    (a, b) => severities.indexOf(severityOf(a)) - severities.indexOf(severityOf(b)) || (b.cvssScore ?? 0) - (a.cvssScore ?? 0),
  );
}

/** Oldest tier first: the latest release is older than this many years. */
export const staleTiers: readonly StaleYears[] = [5, 3, 2, 1];

export const staleSummaryKeys: Record<StaleYears, keyof Summary> = {
  1: 'stale1y',
  2: 'stale2y',
  3: 'stale3y',
  5: 'stale5y',
};

/**
 * The stale tier for a release that is `days` old, or null when it is younger
 * than the first threshold. `staleAfterDays` is the length of one "year".
 */
export function staleYears(days: number | null | undefined, staleAfterDays: number): StaleYears | null {
  if (days === null || days === undefined) return null;
  return staleTiers.find((years) => days > years * staleAfterDays) ?? null;
}
