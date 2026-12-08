/**
 * Records today's numbers from data/report.json in history/*.csv:
 * history/all.csv for all repositories together and history/<slug>.csv per
 * repository. Files are only written when their numbers changed.
 */
import fs from 'node:fs';
import path from 'node:path';
import { historyDir, reportFile } from './config.ts';
import { emptySummary, mergeSummaries } from './lib/analyze.ts';
import { historyRow, updateHistory, type HistoryCounts } from './lib/history.ts';
import type { Report } from './lib/types.ts';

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

fs.mkdirSync(historyDir, { recursive: true });
let changedFiles = 0;
for (const { file, counts } of files) {
  const target = path.join(historyDir, file);
  const existing = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : undefined;
  const { content, changed, action } = updateHistory(existing, historyRow(date, counts));
  if (changed) {
    fs.writeFileSync(target, content);
    changedFiles++;
  }
  console.log(`${path.relative(process.cwd(), target)}: ${action}`);
}
console.log(changedFiles ? `${changedFiles} history file(s) changed for ${date}` : `No history changes for ${date}`);
