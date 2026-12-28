// runtime.mjs — 运行时路径与环境常量（CR-018 拆分）
// 只做常量求值与沙箱保留/清理，不依赖本仓其它模块；base.mjs 再导出以保持既有 import。

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

export const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const TEMPLATES = path.join(SKILL_DIR, 'templates');
export const CWD = process.cwd();
export const GLOBAL_HOME = process.env.KOM_HOME
  ? path.resolve(process.env.KOM_HOME)
  : path.join(os.homedir(), '.keep-one-memory');
// R7-18：env 读取单点化——KOM_HOME / KOM_DEBUG 的散布读取收敛到这里，消费方只读常量。
export const KOM_HOME_EXPLICIT = Boolean(process.env.KOM_HOME);
// 显式判定（不取真值性）：非空且不为 "0" 才算开启；"0" / 空串 / 未设置一律关闭。
// 与只读模式 KOM_READ_ONLY（`=== '1'`）同属显式判定，但口径更宽（"true" 等也开），两者不互相替代。
const KOM_DEBUG_RAW = process.env.KOM_DEBUG;
export const KOM_DEBUG = KOM_DEBUG_RAW != null && KOM_DEBUG_RAW !== '' && KOM_DEBUG_RAW !== '0';
// 压测沙箱收尾三胞胎（bench/bloat/scale）：KOM_<PREFIX>_KEEP=1 保留并点名路径，否则尽力清理。
// 路径后必须跟一个空格：自测（G99）用 /沙箱[:：]\s*(\S+)/ 从这条消息抠沙箱路径。
export function keepOrCleanSandbox(prefix, box) {
  if (process.env[`KOM_${prefix}_KEEP`] === '1') {
    console.error(`# ${prefix.toLowerCase()} 沙箱：${box} （KOM_${prefix}_KEEP=1 保留）`);
    return;
  }
  try { fs.rmSync(box, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
}
export const TOOLS_HOME = process.env.KOM_TOOLS_HOME ? path.resolve(process.env.KOM_TOOLS_HOME) : os.homedir();
export const GLOBAL_FILES = ['profile.md', 'coding-style.md', 'toolchain.md', 'projects.md'];
// 时 / 天毫秒常量单点：日期差、保留期与 TTL 换算统一从这里取，避免 3600e3 / 86400000 散落各模块
export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;
export const PROJECT_FILES = ['INDEX.md', 'glossary.md', 'decisions.md', 'conventions.md', 'open-loops.md'];

// 字符串码点序比较（同分次级排序用）：不依赖运行机 ICU locale，跨机器 / 跨 ICU 版本同输入同输出（A4）。
// 返回与 Array.prototype.sort 兼容的 -1 / 0 / 1。
export function cmpStr(a, b) {
  const x = String(a), y = String(b);
  return x < y ? -1 : x > y ? 1 : 0;
}
