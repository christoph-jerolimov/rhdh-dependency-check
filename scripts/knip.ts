/**
 * Walks every cloned repository, reads all knip-report.md files and records
 * the unlisted dependencies, unused dependencies, unused devDependencies and
 * referenced optional peerDependencies they list.
 * Output: data/knip.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { dataDir, ignoredDirectories, knipFile, knipReportFileName, repositories, reposDir } from './config.ts';
import { gitInfo } from './lib/git.ts';
import { parseKnipReport } from './lib/knip.ts';
import type { KnipFile, KnipPackage } from './lib/types.ts';

function* walk(dir: string): Generator<string> {
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (ignoredDirectories.has(entry.name)) continue;
      yield* walk(full);
    } else if (entry.isFile() && entry.name === knipReportFileName) {
      yield full;
    }
  }
}

/** `name` and `backstage.role` of the package.json next to a report, if there is one. */
function readPackage(dir: string): { name: string | null; backstageRole: string | null; hasPackageJson: boolean } {
  try {
    const json = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as { name?: unknown; backstage?: { role?: unknown } };
    return {
      name: typeof json.name === 'string' ? json.name : null,
      backstageRole: typeof json.backstage?.role === 'string' ? json.backstage.role : null,
      hasPackageJson: true,
    };
  } catch {
    return { name: null, backstageRole: null, hasPackageJson: false };
  }
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
const output: KnipFile = { generatedAt: new Date().toISOString(), repositories: [] };

for (const repo of repositories) {
  const repoDir = path.join(reposDir, repo.slug);
  if (!fs.existsSync(repoDir)) {
    console.warn(`Skipping ${repo.name}: ${repoDir} does not exist (run "npm run clone" first)`);
    continue;
  }
  const packages: KnipPackage[] = [];
  for (const file of walk(repoDir)) {
    const relativeFile = path.relative(repoDir, file).split(path.sep).join('/');
    const dir = path.posix.dirname(relativeFile);
    let workspace: string | null = null;
    if (repo.workspaceDir && relativeFile.startsWith(`${repo.workspaceDir}/`)) {
      workspace = relativeFile.slice(repo.workspaceDir.length + 1).split('/')[0] ?? null;
    }
    const sections = parseKnipReport(fs.readFileSync(file, 'utf8'));
    const pkg = readPackage(path.dirname(file));
    packages.push({
      file: relativeFile,
      dir,
      name: pkg.name,
      backstageRole: pkg.backstageRole,
      packageJson: pkg.hasPackageJson ? path.posix.join(dir, 'package.json') : null,
      workspace,
      unusedDependencies: [...(sections.get('Unused dependencies') ?? [])].sort(byName),
      unusedDevDependencies: [...(sections.get('Unused devDependencies') ?? [])].sort(byName),
      unlistedDependencies: [...(sections.get('Unlisted dependencies') ?? [])].sort(byName),
      referencedOptionalPeerDependencies: [...(sections.get('Referenced optional peerDependencies') ?? [])].sort(byName),
    });
  }
  const count = (key: 'unusedDependencies' | 'unusedDevDependencies' | 'unlistedDependencies' | 'referencedOptionalPeerDependencies') => packages.reduce((sum, p) => sum + p[key].length, 0);
  console.log(
    `${repo.name}: ${packages.length} ${knipReportFileName} files, ${count('unusedDependencies')} unused dependencies, ${count('unusedDevDependencies')} unused devDependencies, ${count('unlistedDependencies')} unlisted dependencies, ${count('referencedOptionalPeerDependencies')} referenced optional peerDependencies`,
  );
  output.repositories.push({
    slug: repo.slug,
    name: repo.name,
    url: repo.url,
    workspaceDir: repo.workspaceDir ?? null,
    ...gitInfo(repoDir),
    packages,
  });
}

fs.mkdirSync(dataDir, { recursive: true });
fs.writeFileSync(knipFile, JSON.stringify(output));
console.log(`Wrote ${path.relative(process.cwd(), knipFile)}`);
