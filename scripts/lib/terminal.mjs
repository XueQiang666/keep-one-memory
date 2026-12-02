// terminal.mjs — 终端输出层净化（CR-016）
// 所有命令都通过这一层出网，而不是要求每个 console.log 调用点自己记得转义：
// 用户内容（路径、术语、批次残留、hook 命令）可能夹带 ESC/OSC/C1，直接打到终端会
// 执行控制序列（OSC 52 可写入剪贴板）。此处只净化「字符串」载荷，不改数据本身。

import { sanitizeTerminalText } from './base.mjs';

const GUARDED = Symbol.for('kom.terminal.guard');

function sanitizeChunk(chunk) {
  if (typeof chunk === 'string') return sanitizeTerminalText(chunk);
  return chunk;
}

function patchWrite(stream) {
  if (!stream || stream[GUARDED]) return;
  const orig = stream.write;
  stream.write = function guardedWrite(chunk, encoding, cb) {
    return orig.call(this, sanitizeChunk(chunk), encoding, cb);
  };
  stream[GUARDED] = true;
}

// 幂等：只装一次。console.log 的字符串参数逐个净化，保留 util.format 的其余占位行为。
export function installTerminalGuard() {
  if (console.log[GUARDED]) return;
  for (const name of ['log', 'error', 'warn', 'info']) {
    const orig = console[name];
    if (typeof orig !== 'function') continue;
    console[name] = function guardedConsole(...args) {
      return orig.apply(console, args.map(a => (typeof a === 'string' ? sanitizeTerminalText(a) : a)));
    };
  }
  console.log[GUARDED] = true;
  patchWrite(process.stdout);
  patchWrite(process.stderr);
}
