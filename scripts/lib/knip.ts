/**
 * Parses the Markdown report written by `knip --reporter markdown`
 * (knip-report.md): one "## <Issue type> (<count>)" section per issue type,
 * each with a table of Name, Location and Severity.
 */
import type { KnipIssue } from './types.ts';

/** Issues by section title, e.g. "Unused dependencies". */
export function parseKnipReport(content: string): Map<string, KnipIssue[]> {
  const sections = new Map<string, KnipIssue[]>();
  let current: KnipIssue[] | undefined;
  let columns: string[] | undefined;
  for (const line of content.split(/\r?\n/)) {
    const heading = /^##\s+(.+?)(?:\s+\(\d+\))?\s*$/.exec(line);
    if (heading) {
      current = sections.get(heading[1]!) ?? [];
      sections.set(heading[1]!, current);
      columns = undefined;
      continue;
    }
    if (!current || !line.trim().startsWith('|')) continue;
    const cells = line
      .trim()
      .replace(/^\||\|$/g, '')
      .split('|')
      .map((cell) => cell.trim());
    if (!columns) {
      columns = cells.map((cell) => cell.toLowerCase());
      continue;
    }
    if (cells.every((cell) => /^:?-+:?$/.test(cell))) continue;
    const cell = (column: string) => cells[columns!.indexOf(column)] ?? '';
    const name = cell('name').replace(/^`|`$/g, '');
    if (!name) continue;
    const location = cell('location');
    const position = /^(.*?):(\d+)(?::\d+)?$/.exec(location);
    current.push({
      name,
      file: position ? position[1]! : location || null,
      line: position ? Number(position[2]) : null,
      severity: cell('severity') || null,
    });
  }
  return sections;
}
