// output.mjs — 终端输出与净化（A8 叶模块；零依赖）
// base.mjs 再导出保持既有 import 路径不变；输出写入不经过文件/JSON 路径。

// 终端输出净化（CR-016）：用户内容进入终端前剥离 C0/C1、ANSI/CSI、OSC 等控制序列，
// 只保留可见文本与 tab/换行/回车。写入文件与 JSON 载荷不经过这里，避免改写原始数据。
export function sanitizeTerminalText(text) {
  if (typeof text !== 'string' || text === '') return text;
  return text
    // OSC：ESC ] / C1 0x9D ... BEL 或 ST（ESC \ / C1 0x9C）
    .replace(/\x1b\][^\x07\x1b\x9c]*(?:\x07|\x1b\\|\x9c)/g, '')
    .replace(/\x9d[^\x07\x1b\x9c]*(?:\x07|\x1b\\|\x9c)/g, '')
    // DCS/SOS/PM/APC：ESC P/X/^/_ ... ST
    .replace(/\x1b(?:P|X|\x5e|_)[^\x1b\x9c]*(?:\x1b\\|\x9c)/g, '')
    // CSI：ESC [ ... final / C1 0x9B ...
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\x9b[0-?]*[ -/]*[@-~]/g, '')
    // 其余双字节 ESC 序列
    .replace(/\x1b[ -/]*[@-~]/g, '')
    .replace(/\x1b/g, '')
    // C0（保留 \t \n \r）、DEL 与 C1 控制区
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
    .replace(/[\x80-\x9f]/g, '');
}

// fail 只给「入口与用户输入类」用：库层一律抛带分级标记的错误，由入口统一决定退出码与文案
// （F2-a，2026-11-21 第四轮审计批二）。分级表见 errors.mjs。
export function fail(msg) {
  console.error(`✗ ${sanitizeTerminalText(String(msg))}`);
  process.exit(1);
}
export function ok(msg) { console.log(`✓ ${sanitizeTerminalText(String(msg))}`); }
export function info(msg) { console.log(`  ${sanitizeTerminalText(String(msg))}`); }
export function warn(msg) { console.log(`! ${sanitizeTerminalText(String(msg))}`); }

// 同步收集 stdout，供 hook JSON 包装与注入预算在输出前处理；finally 必须恢复流。
export function captureStdout(fn) {
  const chunks = [];
  const original = process.stdout.write;
  process.stdout.write = function patched(chunk, encoding, cb) {
    chunks.push(typeof chunk === 'string' ? chunk : String(chunk));
    if (typeof encoding === 'function') encoding();
    else if (typeof cb === 'function') cb();
    return true;
  };
  let value;
  try {
    value = fn();
  } finally {
    process.stdout.write = original;
  }
  return { text: chunks.join(''), value };
}
