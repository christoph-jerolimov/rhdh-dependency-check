/**
 * Records today's numbers from data/report.json in history/*.csv:
 * history/all.csv for all repositories together and history/<slug>.csv per
 * repository. The numbers of the Knip reports page (data/knip.json) go to
 * history/knip/all.csv and history/knip/<slug>.csv in the same way.
 * Files are only written when their numbers changed.
 */
import fs from 'node:fs';
import path from 'node:path';
import { historyDir, knipFile, knipHistoryDir, reportFile } from './config.ts';
import { emptySummary, mergeSummaries } from './lib/analyze.ts';
import { historyColumns, historyRow, knipHistoryColumns, knipHistoryRow, updateHistory, type HistoryCounts } from './lib/history.ts';
import type { KnipFile, Report } from './lib/types.ts';

if (!fs.existsSync(reportFile)) {
  console.error(`${reportFile} not found; run "npm run check" first`);
  process.exit(1);
}
const report = JSON.parse(fs.readFileSync(reportFile, 'utf8')) as Report;
const date = report.generatedAt.slice(0, 10); // UTC day of the report

const total: HistoryCounts = { packageJsonFiles: 0, plugins: 0, workspaces: 0, summary: emptySummary() };
const files: { file: string; counts: HistoryCounts }[] = [];

for (const repo of report.repositories) {
  const counts: HistoryCounts = {
    packageJsonFiles: repo.packages.length,
    plugins: repo.pluginCount,
    workspaces: repo.workspaceCount,
    summary: repo.summary,
  };
  total.packageJsonFiles += counts.packageJsonFiles;
  total.plugins += counts.plugins;
  total.workspaces += counts.workspaces;
  mergeSummaries(total.summary, counts.summary);
  files.push({ file: `${repo.slug}.csv`, counts });
}
files.unshift({ file: 'all.csv', counts: total });

let changedFiles = 0;
function record<C extends string>(target: string, row: Record<C, string>, columns: readonly C[]): void {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const existing = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : undefined;
  const { content, changed, action } = updateHistory(existing, row, columns);
  if (changed) {
    fs.writeFileSync(target, content);
    changedFiles++;
  }
  console.log(`${path.relative(process.cwd(), target)}: ${action}`);
}

for (const { file, counts } of files) record(path.join(historyDir, file), historyRow(date, counts), historyColumns);

// Knip numbers, dated like the report so both histories share their days.
if (fs.existsSync(knipFile)) {
  const knip = JSON.parse(fs.readFileSync(knipFile, 'utf8')) as KnipFile;
  record(path.join(knipHistoryDir, 'all.csv'), knipHistoryRow(date, knip.repositories.flatMap((repo) => repo.packages)), knipHistoryColumns);
  for (const repo of knip.repositories) record(path.join(knipHistoryDir, `${repo.slug}.csv`), knipHistoryRow(date, repo.packages), knipHistoryColumns);
} else {
  console.warn(`${knipFile} not found; skipping the knip history (run "npm run knip" first)`);
}
console.log(changedFiles ? `${changedFiles} history file(s) changed for ${date}` : `No history changes for ${date}`);
