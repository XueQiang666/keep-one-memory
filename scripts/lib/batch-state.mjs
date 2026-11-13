// batch-state.mjs — 批次头部状态解析，读侧与关闭改写共用；零依赖，Node 18+。

import fs from 'node:fs';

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
