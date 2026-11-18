// boot.mjs — hook 专用开场入口：渲染与 recall 同源，但不改记忆层内容。
//
// 为什么不直接挂 `kom recall`：recall 会自动瘦身（实测一次稳态会话写 5 个文件，
// 含把接力棒「完成」条目搬进归档）。hook 在「打开编辑器」时就触发，比模型主动跑
// recall 更早更频繁，不能在这个时机改工作区。
//
// 为什么不能用 KOM_READ_ONLY=1：只读模式连 lastver 都不写，而 assertVersion 在
// 空指纹时直接放行（fail-open）——hook 占了读侧入口，却把写前对账的基线弄丢。
//
// 输出协议按宿主分两种：
//   json  — WorkBuddy / WorkBuddy AI 桌面版：stdout 必须是 {hookSpecificOutput.additionalContext}
//   plain — CodeBuddy Code：stdout 原样追加进上下文
// 实测（2026-11-18）：桌面版 additionalContext 注入成立，内容被宿主包成
// <system-reminder data-role="hook">，不落会话 jsonl，事后只能靠 lastver 判断是否跑过。
import fs from 'node:fs';
import path from 'node:path';

import { fail } from './base.mjs';
import { cmdRecall } from './recall.mjs';

export const BOOT_FORMATS = ['plain', 'json'];

// hook 的事件 JSON 走 stdin（含 cwd）。TTY 下没有管道，直接跳过——
// 手动跑 `kom boot` 时若去读 fd 0 会等键盘。
export function readHookInput() {
  if (process.stdin.isTTY) return null;
  try {
    const raw = fs.readFileSync(0, 'utf8');
    if (!raw.trim()) return null;
    return JSON.parse(raw);
  } catch { return null; }
}

// stdout 捕获：recall 的渲染散落在几十处 console.log，改造成本远大于收益。
// 劫持 process.stdout.write 是最小侵入面——不管内部怎么打，都先收起来，再决定包不包 JSON。
function captureStdout(fn) {
  const chunks = [];
  const orig = process.stdout.write;
  process.stdout.write = function patched(chunk, encoding, cb) {
    chunks.push(typeof chunk === 'string' ? chunk : String(chunk));
    // 保持 write 的回调契约，否则被包装的流会挂住等待 drain
    if (typeof encoding === 'function') encoding();
    else if (typeof cb === 'function') cb();
    return true;
  };
  try {
    fn();
  } finally {
    process.stdout.write = orig;
  }
  return chunks.join('');
}

export function cmdBoot(args = {}) {
  const format = String(args.options?.format || 'plain').trim();
  if (!BOOT_FORMATS.includes(format)) {
    fail(`--format 只接受 ${BOOT_FORMATS.join(' / ')}（收到 ${format}）`);
  }
  const input = readHookInput();
  // 优先级：显式 --cwd > hook 事件里的 cwd > 当前进程目录。
  // hook 进程的 cwd 不可靠（IDE 会话可能开在任意目录），实测桌面版把项目根放在 stdin 里。
  // 先 resolve 再 chdir：--cwd 允许相对路径，chdir 之后再解析会相对新目录（差一层）
  const rawCwd = String(args.options?.cwd || input?.cwd || '').trim();
  const cwd = rawCwd ? path.resolve(rawCwd) : '';
  if (cwd) {
    try {
      if (fs.existsSync(cwd) && cwd !== process.cwd()) process.chdir(cwd);
    } catch { /* 目录不可用就退回当前目录，不能让开场入口整体失败 */ }
  }

  let text = '';
  try {
    text = captureStdout(() => cmdRecall({ boot: true, cwd: cwd || undefined }));
  } catch (e) {
    // fail-open：hook 失败不该阻断会话，也不该在编辑器里弹红。
    // 但也不能静默——留一行原因，否则「hook 没生效」会退化成无从排查的玄学。
    const why = (e && e.message) || String(e);
    text = `# kom boot 失败：${why}\n# 本次会话未注入记忆清单；手动跑 kom recall 可恢复。\n`;
  }

  if (format === 'json') {
    process.stdout.write(JSON.stringify({
      continue: true,
      hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text },
    }));
  } else {
    process.stdout.write(text);
  }
  process.exitCode = 0;
}
