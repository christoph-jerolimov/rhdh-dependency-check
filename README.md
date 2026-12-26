# rhdh-dependency-check

A GitHub Pages report on the dependency health of the Backstage and Red Hat
Developer Hub repositories:

- [backstage/backstage](https://github.com/backstage/backstage)
- [backstage/community-plugins](https://github.com/backstage/community-plugins)
- [redhat-developer/rhdh](https://github.com/redhat-developer/rhdh)
- [redhat-developer/rhdh-plugins](https://github.com/redhat-developer/rhdh-plugins)
- [redhat-developer/rhdh-plugin-export-overlays](https://github.com/redhat-developer/rhdh-plugin-export-overlays)

Every `package.json` in those repositories is scanned and each dependency is
checked against the npm registry for

- **outdated**: a newer `latest` version exists than the resolved version
  (the lockfile version, or the highest version matching the range),
  Updates of `@backstage/*` packages are not counted as outdated in
  community-plugins and rhdh-plugins (`ignoreOutdated` in
  [`scripts/config.ts`](scripts/config.ts)),
- **deprecated**: the resolved or the latest version is deprecated,
- **security**: an npm security advisory covers the resolved version. The
  label is the highest severity among the matching advisories: **critical**,
  **high**, **medium** (npm calls it "moderate") or **low**. A dependency is
  counted once, under that severity.
- **stale**: the resolved version is already the latest, but that release is
  old: more than **1 year** (still green), **2 years** (yellow), **3 years**
  (orange) or **5 years** (red). A dependency is counted in one tier only, the
  oldest that applies. Outdated dependencies are never marked stale.

The *Vulnerabilities* page lists every package with an advisory, ordered by
severity, with the affected versions and where they are used. The *Stale*
page lists every stale package, the oldest latest release first.

Repositories with a `workspaces/` directory (community-plugins, rhdh-plugins,
rhdh-plugin-export-overlays) are grouped by workspace; every workspace and
every `package.json` section is collapsible.

## How it works

The workflow in [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)
runs daily (and on demand) and deploys to GitHub Pages:

1. `npm run clone` – shallow clones the repositories into `repos/`.
2. `npm run collect` – finds all `package.json` files, reads their
   `dependencies`, `devDependencies`, `peerDependencies` and
   `optionalDependencies`, and resolves exact versions from the nearest
   `yarn.lock` / `package-lock.json`. Output: `data/packages.json`.
3. `npm run knip` – reads every `knip-report.md` in the cloned repositories
   and records the unlisted dependencies, unused dependencies, unused
   devDependencies and referenced optional peerDependencies they list.
   Output: `data/knip.json`, shown on the *Knip reports* page.
4. `npm run check` – looks up every unique package on the npm registry and the
   bulk advisory endpoint used by `npm audit`, then writes `data/report.json`.
5. `npm run build` – renders the Astro site into `dist/`.
6. `npm run history` – records the day's numbers in `history/` (see below) and
   the workflow commits the CSV files to `main` when they changed.

### History

`history/all.csv` holds the totals for all repositories, and
`history/<repository>.csv` one file per repository. Each row has:

| Column | Meaning |
|---|---|
| `date` | UTC day of the report |
| `package_json_files` | scanned package.json files |
| `plugins` | packages with a Backstage plugin or plugin-module role; for rhdh-plugin-export-overlays, the entries of its `plugins-list.yaml` files |
| `workspaces` | directories under `workspaces/` (0 for repositories without them) |
| `dependencies` … `ok` | the numbers shown on the site: dependencies, vulnerable, deprecated, major, outdated, stale, unknown, ok |
| `vulnerable_critical` … `vulnerable_low` | `vulnerable` split by highest advisory severity (critical, high, medium, low) |
| `stale_1y` … `stale_5y` | `stale` split by the age of the latest release (over 1, 2, 3, 5 years) |

The split columns were added later; rows recorded before that leave them empty.

The numbers of the *Knip reports* page are recorded the same way in
`history/knip/all.csv` and `history/knip/<repository>.csv`, with the columns
`date`, `knip_reports`, `packages_with_findings`, `unlisted_dependencies`,
`unused_dependencies`, `unused_dev_dependencies` and
`referenced_optional_peer_dependencies`.

A file only records changes. When a run produces the same numbers as the last
row, the file is not touched and nothing is committed. A second run on the same
day with different numbers replaces that day's row; a run on a new day with
different numbers appends a row. Run `npm run history` locally only if you mean
to change the tracked files.

### Respecting the npm registry

- Registry answers are cached in `.cache/npm/` (one small JSON summary per
  package) and reused while younger than `NPM_CACHE_TTL_HOURS` (default 24).
  The workflow persists this directory with `actions/cache`, so a daily run only
  re-fetches entries that expired.
- Requests are paced: at most `NPM_REQUEST_CONCURRENCY` (default 2) in flight
  and at least `NPM_REQUEST_INTERVAL_MS` (default 150) between request starts.
- `429`/`503` responses pause all requests for the `Retry-After` duration;
  other errors are retried with exponential backoff.

## Local development

The pipeline scripts in `scripts/` are TypeScript and run directly on Node
(26 or newer, the current LTS) using its built-in type stripping, so there is no
build step.
`npm run typecheck` checks both the scripts and the Astro site.

```sh
npm ci
npm run report   # clone + collect + knip + check (a full run takes a few minutes)
npm run dev      # http://localhost:4321/rhdh-dependency-check/
npm run build    # static site in dist/
```

Set `BASE_PATH=/` and `SITE=http://localhost:4321` to build without the GitHub
Pages base path.

## GitHub Pages setup

In the repository settings, under *Pages*, set the source to **GitHub Actions**.
The workflow needs no further secrets; it uses the `github-pages` environment.
