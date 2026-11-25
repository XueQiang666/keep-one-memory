// batch-state.mjs — 批次头部状态解析，读侧与关闭改写共用；零依赖，Node 18+。

import fs from 'node:fs';

import { safeCommandToken } from './args.mjs';

// 只认前十行引用头；缺失、重复和未知状态都不能当成已关闭。
export function parseBatchState(lines) {
  const states = [];
  lines.slice(0, 10).forEach((line, index) => {
    if (!line.startsWith('>')) return;
    for (const match of line.matchAll(/状态：/g)) {
      const tail = line.slice(match.index + match[0].length);
      const value = tail.match(/^(进行中|已关闭(?:（[^）\r\n]*）)?)(?=$|\s|·)/);
      states.push({ index, offset: match.index + match[0].length,
        value: value?.[0], state: value?.[1].startsWith('已关闭') ? 'closed' : value ? 'inFlight' : 'invalid' });
    }
  });
  return states.length === 1 && states[0].state !== 'invalid'
    ? states[0] : { state: 'invalid' };
}

export function closeBatchState(lines, date) {
  const status = parseBatchState(lines);
  if (status.state !== 'inFlight') throw new Error('批次头部状态缺失、重复或异常，拒绝关闭');
  const line = lines[status.index];
  lines[status.index] = line.slice(0, status.offset) + `已关闭（${date}）`
    + line.slice(status.offset + status.value.length);
}

// 展示／认领扫描用：读不了的批次文件不算在途（读失败不能中断 recall 清单）；
// 真正执行 start／done／close 时由 loadBatch 严格读取并拒绝异常状态。
export function batchFileInFlight(file) {
  try { return parseBatchState(fs.readFileSync(file, 'utf8').split(/\r?\n/)).state === 'inFlight'; }
  catch { return false; }
}

// 卡片行解析单点：`- [ ]/[~]/[x] <卡号> <描述>`；batch 的读写与 status 对账共用。
export function parseCards(lines) {
  const cards = [];
  for (const l of lines) {
    const m = l.match(/^- \[( |x|~)\] (.+)$/);
    if (!m) continue;
    const body = m[2];
    const sp = body.search(/\s/);
    const id = sp === -1 ? body : body.slice(0, sp);
    cards.push({ mark: m[1], id, safe: safeCommandToken(id),
      desc: sp === -1 ? '' : body.slice(sp + 1).trim() });
  }
  return cards;
}

// 半状态对账（AF-2）：卡态是权威，焦点文本是派生物。start/done 都是「先写卡、后写焦点」，
// 两次写之间被 kill 会留下「卡已流转、焦点还停在上一态」；这里只读比对，不写任何文件。
// 只认本批次写过的两种水印形态（`执行 <批次> · <卡>` / `<批次>：<卡> ✅ … → 下一步 <卡>`）：
// 人手写的焦点一律不判——把「人改了焦点」报成崩溃比漏报更伤信任。
export function watermarkGap(name, cards, focus) {
  const f = String(focus || '').trim();
  if (!name) return null;
  const execPrefix = `执行 ${name} · `;
  if (f.startsWith(execPrefix)) {
    const id = f.slice(execPrefix.length).split(/\s+/)[0];
    const card = cards.find(c => c.id === id);
    if (!card || card.mark === '~') return null; // 不在本批次 = 人手写；在途 = 一致
    return { kind: 'exec-stale', id, mark: card.mark, next: cards.find(c => c.mark === ' ')?.id || null };
  }
  const donePrefix = `${name}：`;
  if (!f.startsWith(donePrefix)) return null;
  const m = f.slice(donePrefix.length).match(/^(\S+) ✅[^→]*→\s*下一步\s+(\S+)/);
  if (!m) return null;
  const doneCard = cards.find(c => c.id === m[1]);
  const nextCard = cards.find(c => c.id === m[2]);
  // 焦点说「下一步 X」而 X 已在途 = start 的卡态已落盘、焦点没刷新
  if (doneCard?.mark === 'x' && nextCard?.mark === '~') return { kind: 'start-stale', id: m[2], prev: m[1] };
  return null;
}
