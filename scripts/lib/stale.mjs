// stale.mjs — 全局偏好层停滞提醒的消音出口（pref --stale-ok 写、recall/status 读）
// 从 wire 拆出：指针模块不该同时拥有偏好层状态；零依赖，Node 18+。

import path from 'node:path';

import { DAY_MS, GLOBAL_HOME } from './base.mjs';
import { readDismissTimestamp } from './state.mjs';

// 低写入是设计预期（提升要 3 项目复现），没有出口的提醒会变狼来了——真该沉淀时反而没人听。
// 30 天后再恢复提醒
export const STALE_DISMISS_FILE = '.stale-dismiss.json';
export const STALE_DISMISS_DAYS = 30;

export function staleDismissed() {
  const ts = readDismissTimestamp(path.join(GLOBAL_HOME, STALE_DISMISS_FILE));
  return ts != null && (Date.now() - ts) / DAY_MS <= STALE_DISMISS_DAYS;
}
