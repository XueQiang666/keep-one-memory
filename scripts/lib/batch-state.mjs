// batch-state.mjs — 批次文件状态判定（读侧 recall/doctor 与写侧 batch 共用，
// 避免读侧为了一个 10 行判据反向依赖 batch 命令层）；零依赖，Node 18+。

import { readText } from './base.mjs';

// 批次文件是否自称「进行中」：判据 = 头部引导行含「状态：进行中」。
// close 会落笔把状态行改为已关闭，所以这个标记可靠（旧版 close 不落笔的历史存档可能撒谎，status/doctor 会点名）
export function batchFileInFlight(file) {
  const head = (readText(file) || '').split(/\r?\n/).slice(0, 10);
  return head.some(l => l.startsWith('>') && l.includes('状态：进行中'));
}
