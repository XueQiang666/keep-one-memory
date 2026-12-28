// diagnostics.mjs — 失败可见性出口（A5 分级）
// T1 critical：必须可见——reportCritical 写 stderr（不影响 stdout JSON 载荷）；
// T2 degradable：保持 fail-open，但 KOM_DEBUG 开启（非空且不为 0）时留一行 stderr（debugDegraded / debugSkipped）。
// 不抛错、不退出；需要退出码的路径仍由入口 fail()/envError 收口。
import { KOM_DEBUG } from './runtime.mjs';
import { sanitizeTerminalText } from './output.mjs';

function errText(error) {
  const raw = error && typeof error === 'object'
    ? (error.message || error.code || '')
    : String(error ?? '');
  const clean = sanitizeTerminalText(String(raw)).replace(/\s+/g, ' ').trim();
  return clean || '未知错误';
}

export function reportCritical(scope, error, hint = '') {
  console.error(`! ${scope}失败：${errText(error)}${hint ? `（${hint}）` : ''}`);
}

export function debugDegraded(scope, error) {
  if (!KOM_DEBUG) return;
  console.error(`# 降级跳过（${scope}）：${errText(error)}`);
}

export function debugSkipped(scope, error) {
  if (!KOM_DEBUG) return;
  console.error(`# 观测落盘跳过（${scope}）：${errText(error)}`);
}
