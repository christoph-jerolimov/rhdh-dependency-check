/**
 * Shared data model of the pipeline (data/packages.json and data/report.json).
 * The Astro site re-exports these types from src/lib/types.ts.
 */

export type DependencyType = 'prod' | 'dev' | 'peer' | 'optional';
export type DependencyKind = 'npm' | 'alias' | 'local' | 'git';
export type Level = 'vulnerable' | 'deprecated' | 'outdated-major' | 'outdated' | 'stale' | 'ok' | 'local' | 'unknown';
/** Advisory severity as shown on the site; npm's "moderate" is "medium". */
export type Severity = 'critical' | 'high' | 'medium' | 'low';
/** Stale tier: the latest release is older than this many years. */
export type StaleYears = 1 | 2 | 3 | 5;
export type ResolvedSource = 'lockfile' | 'range' | 'tag';

export interface RepositoryConfig {
  slug: string;
  name: string;
  url: string;
  description: string;
  /** Directory whose direct children are workspaces; package.json files below it are grouped by that child. */
  workspaceDir?: string;
  /**
   * File name inside each workspace that lists the plugins the repository
   * exports, one top-level YAML key per plugin. Used to count plugins in
   * repositories that do not contain the plugin packages themselves.
   */
  pluginListFile?: string;
  /**
   * Package name patterns (`*` matches any characters) whose updates are not
   * reported as outdated in this repository, e.g. because the versions are
   * managed centrally. Deprecations, advisories and stale releases still are.
   */
  ignoreOutdated?: string[];
}

/** A dependency as read from package.json (output of collect). */
export interface CollectedDependency {
  name: string;
  type: DependencyType;
  spec: string;
  kind: DependencyKind;
  /** The npm package to look up (differs from `name` for `npm:` aliases). */
  packageName: string;
  range: string;
  lockVersion: string | null;
}

export interface CollectedPackage {
  file: string;
  dir: string;
  name: string | null;
  version: string | null;
  private: boolean;
  workspace: string | null;
  lockfile: string | null;
  /** `backstage.role` from package.json, e.g. "frontend-plugin". */
  backstageRole: string | null;
  dependencies: CollectedDependency[];
}

export interface GitInfo {
  commit?: string;
  commitDate?: string;
  branch?: string;
}

export interface CollectedRepository extends GitInfo {
  slug: string;
  name: string;
  url: string;
  description: string;
  workspaceDir: string | null;
  /** Directories under `workspaceDir`; 0 for repositories without workspaces. */
  workspaceCount: number;
  /** Plugin packages (by Backstage role), or entries of the plugin list files. */
  pluginCount: number;
  pluginCountSource: 'package-roles' | 'plugin-lists';
  packages: CollectedPackage[];
}

export interface PackagesFile {
  generatedAt: string;
  repositories: CollectedRepository[];
}

export interface Advisory {
  id: number;
  url: string;
  title: string;
  severity: 'critical' | 'high' | 'moderate' | 'low' | (string & {});
  vulnerableVersions: string;
  cvssScore: number | null;
}

export interface DependencyFlags {
  local?: { kind: DependencyKind };
  unknown?: { reason: string };
  deprecated?: { message: string; resolvedDeprecated: boolean; latestDeprecated: boolean };
  outdated?: { diff: string; rangeAllowsLatest: boolean; behindDays: number | null };
  /** A newer version exists, but updates of this package are ignored in this repository. */
  outdatedIgnored?: { diff: string; pattern: string };
  stale?: { days: number; years: StaleYears };
  vulnerable?: Advisory[];
  /** Highest severity among `vulnerable`. */
  severity?: Severity;
}

/** A dependency with its analysis (output of check). */
export interface Dependency extends CollectedDependency {
  resolved: string | null;
  resolvedSource: ResolvedSource | null;
  resolvedTime: string | null;
  latest: string | null;
  latestTime: string | null;
  latestAgeDays: number | null;
  level: Level;
  flags: DependencyFlags;
}

export interface Summary {
  dependencies: number;
  /** Dependencies with at least one advisory; the sum of the four severity counts. */
  vulnerable: number;
  /** By highest advisory severity; each dependency is counted once. */
  vulnerableCritical: number;
  vulnerableHigh: number;
  vulnerableMedium: number;
  vulnerableLow: number;
  deprecated: number;
  outdated: number;
  outdatedMajor: number;
  /** Stale dependencies; the sum of the four tier counts. */
  stale: number;
  /** By age of the latest release (over 1, 2, 3 or 5 years); each dependency is counted once. */
  stale1y: number;
  stale2y: number;
  stale3y: number;
  stale5y: number;
  ok: number;
  local: number;
  unknown: number;
}

export interface PackageJson extends Omit<CollectedPackage, 'dependencies'> {
  summary: Summary;
  dependencies: Dependency[];
}

export interface Repository extends Omit<CollectedRepository, 'packages'> {
  /** Package name patterns whose updates are not reported as outdated here. */
  ignoreOutdated: string[];
  summary: Summary;
  packages: PackageJson[];
}

export interface PackageInfo {
  name: string;
  latest: string | null;
  latestTime: string | null;
  latestAgeDays: number | null;
  deprecated: string | null;
  notFound: boolean;
  error: string | null;
  homepage: string | null;
  advisories: Advisory[];
  usageCount: number;
  /** Usages that are on the latest version while it is older than the stale threshold. */
  staleUsages: number;
  resolvedVersions: string[];
  repositories: string[];
}

export interface Report {
  generatedAt: string;
  staleAfterDays: number;
  summary: Summary;
  repositories: Repository[];
  packages: Record<string, PackageInfo>;
}

/** Compact per-package summary of a registry packument, as stored in the cache. */
export interface RegistryPackage {
  name: string;
  fetchedAt: string;
  notFound?: boolean;
  /** Set when the lookup failed; such entries are not cached. */
  error?: string;
  distTags?: Record<string, string>;
  modified?: string | null;
  created?: string | null;
  homepage?: string | null;
  repository?: string | null;
  versions?: Record<string, { time: string | null; deprecated?: string }>;
}

/** One row of a knip-report.md table. */
export interface KnipIssue {
  name: string;
  /** File the issue points at, relative to the report's directory (usually package.json). */
  file: string | null;
  line: number | null;
  severity: string | null;
}

/** A knip-report.md file and the package it sits in (output of knip). */
export interface KnipPackage {
  /** Path of the knip-report.md, relative to the repository root. */
  file: string;
  dir: string;
  /** `name` of the package.json next to the report. */
  name: string | null;
  backstageRole: string | null;
  packageJson: string | null;
  workspace: string | null;
  unusedDependencies: KnipIssue[];
  unusedDevDependencies: KnipIssue[];
  /** Packages imported in the code but missing from package.json; `file` is the importing source file. */
  unlistedDependencies: KnipIssue[];
  /** Optional peerDependencies that the code references. */
  referencedOptionalPeerDependencies: KnipIssue[];
}

export interface KnipRepository extends GitInfo {
  slug: string;
  name: string;
  url: string;
  workspaceDir: string | null;
  /** Every knip-report.md found, including those without unused dependencies. */
  packages: KnipPackage[];
}

export interface KnipFile {
  generatedAt: string;
  repositories: KnipRepository[];
}
