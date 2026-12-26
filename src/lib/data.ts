import fs from 'node:fs';
import path from 'node:path';
import { emptySummary } from '../../scripts/lib/analyze.ts';
import { highestSeverity, severities, sortAdvisories } from '../../scripts/lib/tiers.ts';
import type { Advisory, Dependency, KnipFile, PackageJson, Report, Repository, Severity, StaleYears, Summary, Workspace } from './types';

export { emptySummary };

const reportFile = path.resolve(process.cwd(), 'data', 'report.json');

const knipFile = path.resolve(process.cwd(), 'data', 'knip.json');

/** Loads data/knip.json; returns null when it does not exist. */
export function loadKnip(): KnipFile | null {
  if (!fs.existsSync(knipFile)) {
    console.warn(`[data] ${knipFile} not found – the knip page stays empty. Run "npm run knip" first.`);
    return null;
  }
  return JSON.parse(fs.readFileSync(knipFile, 'utf8')) as KnipFile;
}

let cached: Report | null | undefined;

/** Loads data/report.json once per build; returns null when it does not exist. */
export function loadReport(): Report | null {
  if (cached !== undefined) return cached;
  if (!fs.existsSync(reportFile)) {
    console.warn(`[data] ${reportFile} not found – building an empty site. Run "npm run report" first.`);
    cached = null;
    return cached;
  }
  cached = JSON.parse(fs.readFileSync(reportFile, 'utf8')) as Report;
  return cached;
}

export function addSummary(target: Summary, source: Summary): Summary {
  for (const key of Object.keys(target) as (keyof Summary)[]) target[key] += source[key] ?? 0;
  return target;
}

/** Number of dependencies that carry at least one finding. */
export function issueCount(summary: Summary): number {
  return summary.dependencies - summary.ok - summary.local;
}

/** Groups package.json files by workspace; packages outside any workspace come last. */
export function groupByWorkspace(packages: PackageJson[]): Workspace[] {
  const groups = new Map<string | null, Workspace>();
  for (const pkg of packages) {
    const key = pkg.workspace;
    let group = groups.get(key);
    if (!group) {
      group = { name: key, packages: [], summary: emptySummary() };
      groups.set(key, group);
    }
    group.packages.push(pkg);
    addSummary(group.summary, pkg.summary);
  }
  return [...groups.values()].sort((a, b) => {
    if (a.name === null) return 1;
    if (b.name === null) return -1;
    return a.name.localeCompare(b.name);
  });
}

export interface VulnerableUsage {
  repo: Repository;
  pkg: PackageJson;
  dep: Dependency;
}

/** An npm package with at least one usage whose resolved version is covered by an advisory. */
export interface VulnerablePackage {
  name: string;
  /** Highest severity among the advisories that match a version in use. */
  severity: Severity;
  maxCvss: number | null;
  /** Unique advisories matching a version in use, highest severity first. */
  advisories: Advisory[];
  /** Affected resolved versions in use. */
  versions: string[];
  latest: string | null;
  usages: VulnerableUsage[];
  repositories: string[];
}

/** All packages with advisories, ordered by severity, then CVSS score, then number of affected usages. */
export function vulnerablePackages(report: Report): VulnerablePackage[] {
  const byName = new Map<string, { advisories: Map<number, Advisory>; versions: Set<string>; usages: VulnerableUsage[] }>();
  for (const repo of report.repositories) {
    for (const pkg of repo.packages) {
      for (const dep of pkg.dependencies) {
        if (!dep.flags.vulnerable?.length) continue;
        let entry = byName.get(dep.packageName);
        if (!entry) byName.set(dep.packageName, (entry = { advisories: new Map(), versions: new Set(), usages: [] }));
        for (const advisory of dep.flags.vulnerable) entry.advisories.set(advisory.id, advisory);
        if (dep.resolved) entry.versions.add(dep.resolved);
        entry.usages.push({ repo, pkg, dep });
      }
    }
  }
  const result: VulnerablePackage[] = [...byName].map(([name, entry]) => {
    const advisories = sortAdvisories([...entry.advisories.values()]);
    const scores = advisories.map((a) => a.cvssScore).filter((s): s is number => typeof s === 'number' && s > 0);
    return {
      name,
      severity: highestSeverity(advisories) ?? 'low',
      maxCvss: scores.length ? Math.max(...scores) : null,
      advisories,
      versions: [...entry.versions].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })),
      latest: report.packages[name]?.latest ?? null,
      usages: entry.usages,
      repositories: [...new Set(entry.usages.map((u) => u.repo.slug))],
    };
  });
  return result.sort(
    (a, b) =>
      severities.indexOf(a.severity) - severities.indexOf(b.severity) ||
      (b.maxCvss ?? 0) - (a.maxCvss ?? 0) ||
      b.usages.length - a.usages.length ||
      a.name.localeCompare(b.name),
  );
}

export interface StaleUsage {
  repo: Repository;
  pkg: PackageJson;
  dep: Dependency;
}

/** An npm package with at least one usage on its latest version, which is over a year old. */
export interface StalePackage {
  name: string;
  years: StaleYears;
  /** Age of the latest release in days. */
  days: number;
  latest: string | null;
  latestTime: string | null;
  deprecated: boolean;
  /** Usages on the latest version. */
  usages: StaleUsage[];
  /** All usages, including those on older versions. */
  usageCount: number;
  repositories: string[];
}

/** All stale packages, the oldest latest release first. */
export function stalePackages(report: Report): StalePackage[] {
  const byName = new Map<string, StalePackage>();
  for (const repo of report.repositories) {
    for (const pkg of repo.packages) {
      for (const dep of pkg.dependencies) {
        const stale = dep.flags.stale;
        if (!stale) continue;
        let entry = byName.get(dep.packageName);
        if (!entry) {
          const info = report.packages[dep.packageName];
          entry = {
            name: dep.packageName,
            years: stale.years,
            days: stale.days,
            latest: dep.latest,
            latestTime: dep.latestTime,
            deprecated: Boolean(info?.deprecated),
            usages: [],
            usageCount: info?.usageCount ?? 0,
            repositories: [],
          };
          byName.set(dep.packageName, entry);
        }
        entry.usages.push({ repo, pkg, dep });
        if (!entry.repositories.includes(repo.slug)) entry.repositories.push(repo.slug);
      }
    }
  }
  return [...byName.values()].sort((a, b) => b.days - a.days || b.usages.length - a.usages.length || a.name.localeCompare(b.name));
}
