import path from 'node:path';

import { readText } from './base.mjs';
import { cfgInt } from './config.mjs';
import { ITEM_LINE_RE, SECTION_NEXT_RE, fenceStates, isSnapshotLine, sectionBounds } from './markdown.mjs';

export const loopsBudgetBytes = proj => cfgInt(proj, 'budget.loopsKB') * 1024;
export const decisionsWarnBytes = proj => cfgInt(proj, 'budget.decisionsWarnKB') * 1024;

export function loopsStats(proj) {
  const md = readText(path.join(proj.memDir, 'open-loops.md'));
  if (!md) return null;
  const lines = md.split(/\r?\n/);
  let next = 0;
  let nextReal = 0;
  let nextSnapshots = 0;
  let nextBytes = 0;
  const fenced = fenceStates(lines);
  const headSec = sectionBounds(lines, SECTION_NEXT_RE, fenced);
  if (headSec) {
    for (let i = headSec.start; i < headSec.end; i++) {
      nextBytes += Buffer.byteLength(lines[i], 'utf8') + 1;
      if (fenced[i]) continue;
      if (ITEM_LINE_RE.test(lines[i])) {
        next++;
        if (isSnapshotLine(lines[i])) nextSnapshots++;
        else nextReal++;
      }
    }
  }
  return { bytes: Buffer.byteLength(md, 'utf8'), next, nextReal, nextSnapshots, nextBytes };
}
