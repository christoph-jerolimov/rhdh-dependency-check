import { execFileSync } from 'node:child_process';
import type { GitInfo } from './types.ts';

/** Commit, commit date and branch of the checkout in `dir`; empty when it is not a git repository. */
export function gitInfo(dir: string): GitInfo {
  const run = (args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
  try {
    return {
      commit: run(['rev-parse', 'HEAD']),
      commitDate: run(['log', '-1', '--format=%cI']),
      branch: run(['rev-parse', '--abbrev-ref', 'HEAD']),
    };
  } catch {
    return {};
  }
}
