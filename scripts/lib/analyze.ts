/**
 * Turns one package.json dependency plus its registry metadata into a status.
 */
import semver from 'semver';
import { highestSeverity, severitySummaryKeys, sortAdvisories, staleSummaryKeys, staleYears } from './tiers.ts';
import type { Advisory, CollectedDependency, Dependency, Level, RegistryPackage, ResolvedSource, Summary } from './types.ts';

/** Row level in descending severity; used for colouring and sorting. */
export const levels: readonly Level[] = ['vulnerable', 'deprecated', 'outdated-major', 'outdated', 'stale', 'ok', 'local', 'unknown'];

const DAY_MS = 24 * 60 * 60 * 1000;

export interface AnalyzeOptions {
  /** Reference time in epoch milliseconds. */
  now: number;
  /** First stale threshold (one "year"); the later tiers are multiples of it. */
  staleAfterDays: number;
  /** Package name patterns (`*` wildcard) that are never reported as outdated. */
  ignoreOutdated?: readonly string[];
}

/** The first pattern that matches `name`; `*` matches any characters. */
export function matchingPattern(name: string, patterns: readonly string[] | undefined): string | undefined {
  return patterns?.find((pattern) =>
    new RegExp(`^${pattern.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`).test(name),
  );
}

export function emptySummary(): Summary {
  return {
    dependencies: 0,
    vulnerable: 0,
    vulnerableCritical: 0,
    vulnerableHigh: 0,
    vulnerableMedium: 0,
    vulnerableLow: 0,
    deprecated: 0,
    outdated: 0,
    outdatedMajor: 0,
    stale: 0,
    stale1y: 0,
    stale2y: 0,
    stale3y: 0,
    stale5y: 0,
    ok: 0,
    local: 0,
    unknown: 0,
  };
}

export function addToSummary(summary: Summary, dep: Dependency): Summary {
  summary.dependencies++;
  if (dep.flags.vulnerable) {
    summary.vulnerable++;
    summary[severitySummaryKeys[dep.flags.severity ?? highestSeverity(dep.flags.vulnerable) ?? 'low']]++;
  }
  if (dep.flags.deprecated) summary.deprecated++;
  if (dep.flags.outdated) {
    summary.outdated++;
    if (dep.flags.outdated.diff === 'major' || dep.flags.outdated.diff === 'premajor') summary.outdatedMajor++;
  }
  if (dep.flags.stale) {
    summary.stale++;
    summary[staleSummaryKeys[dep.flags.stale.years]]++;
  }
  if (dep.level === 'ok') summary.ok++;
  if (dep.level === 'local') summary.local++;
  if (dep.level === 'unknown') summary.unknown++;
  return summary;
}

export function mergeSummaries(target: Summary, source: Summary): Summary {
  for (const key of Object.keys(target) as (keyof Summary)[]) target[key] += source[key] ?? 0;
  return target;
}

function daysBetween(from: string, to: number): number | null {
  const t = Date.parse(from);
  if (Number.isNaN(t)) return null;
  return Math.floor((to - t) / DAY_MS);
}

/** Picks the version that `range` would install today, ignoring lockfiles. */
export function resolveRange(
  range: string,
  versions: string[],
  distTags: Record<string, string> | undefined,
): { version: string | undefined; source: ResolvedSource | null } {
  const tagged = distTags?.[range];
  if (tagged) return { version: tagged, source: 'tag' };
  const validRange = semver.validRange(range, { loose: true });
  if (!validRange) return { version: undefined, source: null };
  const includePrerelease = /-/.test(range);
  const version = semver.maxSatisfying(versions, range, { loose: true, includePrerelease }) ?? undefined;
  return { version, source: version ? 'range' : null };
}

/**
 * @param dep         entry from data/packages.json
 * @param info        registry summary from RegistryClient#getPackage (undefined for local deps)
 * @param advisories  advisories for the package, from RegistryClient#getAdvisories
 */
export function analyzeDependency(
  dep: CollectedDependency,
  info: RegistryPackage | undefined,
  advisories: Advisory[] | undefined,
  { now, staleAfterDays, ignoreOutdated }: AnalyzeOptions,
): Dependency {
  const result: Dependency = {
    ...dep,
    resolved: null,
    resolvedSource: null,
    resolvedTime: null,
    latest: null,
    latestTime: null,
    latestAgeDays: null,
    level: 'ok',
    flags: {},
  };

  if (dep.kind === 'local' || dep.kind === 'git') {
    result.level = 'local';
    result.flags.local = { kind: dep.kind };
    return result;
  }

  if (!info || info.error) {
    result.level = 'unknown';
    result.flags.unknown = { reason: info?.error ?? 'no registry data' };
    return result;
  }
  if (info.notFound) {
    result.level = 'unknown';
    result.flags.unknown = { reason: 'not found on the npm registry' };
    return result;
  }

  const versionMap = info.versions ?? {};
  const versions = Object.keys(versionMap);
  const latest = info.distTags?.latest ?? null;
  result.latest = latest;
  result.latestTime = latest ? (versionMap[latest]?.time ?? null) : null;
  result.latestAgeDays = result.latestTime ? daysBetween(result.latestTime, now) : null;

  let resolved: string | undefined = dep.lockVersion && semver.valid(dep.lockVersion, { loose: true }) ? dep.lockVersion : undefined;
  let resolvedSource: ResolvedSource | null = resolved ? 'lockfile' : null;
  if (!resolved) {
    ({ version: resolved, source: resolvedSource } = resolveRange(dep.range, versions, info.distTags));
  }
  result.resolved = resolved ?? null;
  result.resolvedSource = resolvedSource;
  result.resolvedTime = resolved ? (versionMap[resolved]?.time ?? null) : null;

  if (!resolved) {
    result.level = 'unknown';
    result.flags.unknown = { reason: `no published version satisfies "${dep.range}"` };
  }

  // Deprecation: of the version in use, and of the package's latest version.
  const deprecatedMessage = resolved ? versionMap[resolved]?.deprecated : undefined;
  const latestDeprecated = latest ? versionMap[latest]?.deprecated : undefined;
  if (deprecatedMessage || latestDeprecated) {
    result.flags.deprecated = {
      message: (deprecatedMessage ?? latestDeprecated)!,
      resolvedDeprecated: Boolean(deprecatedMessage),
      latestDeprecated: Boolean(latestDeprecated),
    };
  }

  // Outdated: a newer "latest" exists than the version in use.
  if (resolved && latest && semver.valid(resolved, { loose: true }) && semver.lt(resolved, latest, { loose: true })) {
    const ignored = matchingPattern(dep.packageName, ignoreOutdated);
    if (ignored) result.flags.outdatedIgnored = { diff: semver.diff(resolved, latest) ?? 'unknown', pattern: ignored };
    else result.flags.outdated = {
      diff: semver.diff(resolved, latest) ?? 'unknown',
      rangeAllowsLatest: Boolean(semver.validRange(dep.range, { loose: true })) && semver.satisfies(latest, dep.range, { loose: true }),
      behindDays:
        result.resolvedTime && result.latestTime ? Math.max(0, daysBetween(result.resolvedTime, Date.parse(result.latestTime)) ?? 0) : null,
    };
  }

  // Stale: the version in use is already the latest, but that release is older
  // than a year. The tier says how much older (over 1, 2, 3 or 5 years).
  // Outdated dependencies are never stale; the update is the more useful
  // signal for them.
  const onLatest = Boolean(resolved && latest && semver.valid(resolved, { loose: true }) && semver.gte(resolved, latest, { loose: true }));
  const years = onLatest ? staleYears(result.latestAgeDays, staleAfterDays) : null;
  if (years !== null) result.flags.stale = { days: result.latestAgeDays!, years };

  // Security advisories affecting the version in use.
  if (resolved && advisories?.length) {
    const version = resolved;
    const hits = advisories.filter((a) => {
      try {
        return semver.satisfies(version, a.vulnerableVersions, { loose: true, includePrerelease: true });
      } catch {
        return false;
      }
    });
    if (hits.length) {
      result.flags.vulnerable = sortAdvisories(hits);
      result.flags.severity = highestSeverity(hits) ?? 'low';
    }
  }

  // Overall level, highest severity wins.
  if (result.flags.vulnerable) result.level = 'vulnerable';
  else if (result.flags.deprecated) result.level = 'deprecated';
  else if (result.flags.outdated && (result.flags.outdated.diff === 'major' || result.flags.outdated.diff === 'premajor')) result.level = 'outdated-major';
  else if (result.flags.outdated) result.level = 'outdated';
  else if (result.flags.stale) result.level = 'stale';
  else if (result.flags.unknown) result.level = 'unknown';
  else result.level = 'ok';

  return result;
}
