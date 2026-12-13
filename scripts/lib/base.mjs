// base.mjs — 基础层的组装出口：运行时常量 / 编辑器注册表 / 文件原语 / 输出与文本
// CR-018 拆分：路径与编辑器表在 runtime.mjs / editors.mjs，文件与错误原语在 io.mjs；
// 本模块保留输出、日期、文本与注入相关助手，并再导出上游符号以保持 70+ 既有 import 不变。

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

import {
  SKILL_DIR, TEMPLATES, CWD, GLOBAL_HOME, KOM_HOME_EXPLICIT, KOM_DEBUG,
  keepOrCleanSandbox, TOOLS_HOME, GLOBAL_FILES, DAY_MS, PROJECT_FILES,
} from './runtime.mjs';
import { EDITOR_REGISTRY, EDITOR_ENTRIES, miaoshouProfiles, editorSkillTargets, editorInstalled, legacySkillTargets, agentsSkillTarget, agentsInstructionFile } from './editors.mjs';
import { realOrResolve } from './io.mjs';

// 再导出：既有调用方仍从 base.mjs 取这些符号，拆分不动 70+ 调用方。
export {
  SKILL_DIR, TEMPLATES, CWD, GLOBAL_HOME, KOM_HOME_EXPLICIT, KOM_DEBUG,
  keepOrCleanSandbox, TOOLS_HOME, GLOBAL_FILES, DAY_MS, PROJECT_FILES,
  EDITOR_REGISTRY, EDITOR_ENTRIES, miaoshouProfiles, editorSkillTargets, editorInstalled,
  legacySkillTargets, agentsSkillTarget, agentsInstructionFile,
};
export {
  readText, readForRewrite, readTextOrThrow, writeErrMsg, WRITE_EPOCH,
  writeText, writeTextQuiet, exists, faultPoint, pidAlive, realOrResolve, realOrNull,
} from './io.mjs';

const SAFE_COMMAND_TOKEN_RE = /^[\p{L}\p{N}_][\p{L}\p{N}_.:-]*$/u;

export function safeCommandToken(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 128
    && SAFE_COMMAND_TOKEN_RE.test(value);
}

export function remoteHasCredentials(remote) {
  const value = String(remote || '').trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      return !!(url.username || url.password);
    } catch {
      return /^[a-z][a-z0-9+.-]*:\/\/[^/\s@]+@/i.test(value);
    }
  }
  return /^[^/@\s]+@(?:\[[^\]]+\]|[^/:\s]+):.+/.test(value);
}

export function sanitizeGitRemote(remote) {
  const value = String(remote || '').trim();
  if (!value) return '-';
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      url.username = '';
      url.password = '';
      url.search = '';
      url.hash = '';
      return url.toString();
    } catch {
      return value.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/\s@]+@/i, '$1');
    }
  }
  return value.replace(/^[^/@\s]+@((?:\[[^\]]+\]|[^/:\s]+):.+)$/, '$1');
}

export const KOM_START = '<!-- keep-one-memory:start -->';
export const KOM_END = '<!-- keep-one-memory:end -->';

// ---------- 基础工具 ----------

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
// （F2-a，2026-11-21 第四轮审计批二）。分级表见下方「错误分级」一节。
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

// ---------- 错误分级（F2-a 原语：库层只抛不退出，退出收敛到入口） ----------
//
// 三类错误与处置口径（调用方按标记分流，不解析文案）：
//   user      用户输入 / 配置值非法（参数缺失、取值越界、开关冲突）
//             —— 入口 fail() 退出 1 给中文原因；库层用 userError() 抛，绝不静默降级
//   env       环境读失败（文件缺失、坏 JSON、权限/占用、目录占位）
//             —— 抛带 komEnv / komRead 标记的错误；数据源可跳过的加 { degradable: true }，
//                调用方按 isDegradable(e) 决定降级（降级不得让用户损失主路径能力）
//   invariant 内部不变量违约（状态机越界、账本自相矛盾、必需前置未建立）
//             —— 抛带 komInvariant 标记的错误，禁止被宽 catch 静默吞掉
//
// 标记模式复用 komRead（base.mjs readForRewrite）与 komWrite（writeText）既有契约：
// komRead 语义不变（不可读的读改写必须抛出，避免把不可读文件当空文件覆盖）。
export const ERR = { USER: 'user', ENV: 'env', INVARIANT: 'invariant' };

export function errorOf(cls, msg, opts = {}) {
  const err = new Error(msg);
  err.komClass = cls;
  if (cls === ERR.USER) err.komUser = true;
  if (cls === ERR.ENV) { err.komEnv = true; err.komRead = true; }
  if (cls === ERR.INVARIANT) err.komInvariant = true;
  if (opts.degradable) err.komDegradable = true;
  if (opts.cause) err.cause = opts.cause;
  return err;
}
export const userError = (msg, opts) => errorOf(ERR.USER, msg, opts);
export const envError = (msg, opts) => errorOf(ERR.ENV, msg, opts);
export const invariantError = (msg, opts) => errorOf(ERR.INVARIANT, msg, opts);
export function isDegradable(e) { return !!(e && e.komDegradable === true); }

// ---------- 临时目录与全局写入护栏（单点：wire / unwire / install / hooks 共用） ----------

// 路径是否落在系统临时目录内。realpath 解析后再比，符号链接绕不过去。
export function underTmp(p) {
  const rel = path.relative(realOrResolve(os.tmpdir()), realOrResolve(p));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

// 写真实编辑器配置的入口统一先过这里（B21 单点）：源目录落在系统临时目录、而编辑器配置根
// 是真实目录时，多半是把测试环境变量（KOM_HOME / KOM_TOOLS_HOME）带进了真实 shell——
// 写入 / 删除 / 建链接都会把真实编辑器指针指向随时被清理的路径，全局偏好必达通道静默断链。
// 沙箱自测两边都在临时目录下不受影响；确要越线加 --force。
// opts：subject 源目录（默认 GLOBAL_HOME）、head 起头描述、why 危害、out 出路、verb 动词前缀。
export function editorWriteSafeProblem(args, cmd, opts = {}) {
  const subject = opts.subject || GLOBAL_HOME;
  const head = opts.head || 'KOM_HOME 指向系统临时目录';
  const why = opts.why || '写入会把真实编辑器指针指向临时目录，全局偏好必达通道会静默断链';
  const out = opts.out || `若为误带的测试环境变量：unset KOM_HOME 后重跑；确认要写：kom ${cmd} --force`;
  if (underTmp(subject) && !underTmp(TOOLS_HOME) && !(args && args.flags && args.flags.force)) {
    return `${opts.verb || '拒写'}：${head}（${subject}），而编辑器配置根（${TOOLS_HOME}）是真实目录——${why}。${out}`;
  }
  return null;
}

export function assertEditorWriteSafe(args, cmd, opts = {}) {
  const problem = editorWriteSafeProblem(args, cmd, opts);
  if (problem) fail(problem);
}

// hook 事件 JSON 走 stdin（含 cwd）。TTY 下没有管道，直接跳过——
// 手动跑 `kom boot` / `kom capture --hook` 时若去读 fd 0 会等键盘。
// 放基础层：boot（开场）与 capture（散场）两个 hook 入口共用，不互相 import。
// R7-08：无上限 readFileSync(0) 会让畸形/超大 payload 打爆常驻钩子进程——分段读取，
// 超限按 fail-open 口径丢弃（boot 不依赖 stdin 也能开场，capture 退回手工形态）。
export const HOOK_INPUT_MAX = 1024 * 1024;
export function readHookInputRaw() {
  if (process.stdin.isTTY) return null;
  const chunks = [];
  let size = 0;
  try {
    const buf = Buffer.alloc(64 * 1024);
    for (;;) {
      const n = fs.readSync(0, buf, 0, buf.length);
      if (n <= 0) break;
      size += n;
      if (size > HOOK_INPUT_MAX) return null;
      chunks.push(Buffer.from(buf.subarray(0, n)));
    }
  } catch { return null; }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw.trim()) return null;
  try { return { raw, json: JSON.parse(raw) }; } catch { return { raw, json: null }; }
}

export function readHookInput() {
  return readHookInputRaw()?.json ?? null;
}

// 会话标识：只留可打印字符并限长；缺失返回空串（调用方退回单槽行为）。
// boot 与 capture 共用同一清洗口径——同一个 id 在两边被清成不同形式就配不上对。
export function hookSessionId(input) {
  const raw = String(input?.session_id || input?.sessionId || '').trim();
  return raw.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 128);
}

export function pad2(n) { return String(n).padStart(2, '0'); }
export function todayStr(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
export function nowTime(d = new Date()) {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
// 本地时间戳（秒级、无时区后缀、可按字典序排序）：信号账本用。
// 有意不用 toISOString()——它按 UTC 截日，东八区凌晨会把「今天」记成昨天。
export function nowStamp(d = new Date()) {
  return `${todayStr(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}
export function daysBetween(a, b) {
  const days = Math.round((new Date(b) - new Date(a)) / DAY_MS);
  return Number.isFinite(days) ? days : -1;
}
// 行尾风格：读改写时沿用原文件（CRLF 文件不被整篇改成 LF），新建文件用 LF
export function eolOf(text) {
  return String(text || '').includes('\r\n') ? '\r\n' : '\n';
}
// 连续空行压到一空行（按传入行尾匹配，CRLF 文件不会被漏掉）
export function collapseBlank(text, eol = '\n') {
  const unit = eol === '\r\n' ? '\\r\\n' : '\\n';
  return String(text || '').replace(new RegExp(`(?:${unit}){3,}`, 'g'), eol + eol);
}
export function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// 焦点/日志摘要/卡描述/残留一律单行化：agent 常从多行草稿里摘句子，内嵌换行会把
// 「一行一条」的机械不变量（并行检测、归档、卡片解析全靠它）打散
export function oneline(s) {
  return (s || '').replace(/\s+/g, ' ').trim();
}

// 剥除 HTML 注释块，避免模板注释与示例污染统计
export function stripComments(md) {
  return (md || '').replace(/<!--[\s\S]*?-->/g, '');
}
// 整行只是模板占位示例（含 <...> 或 {{...}}）时视为空行
// `<!-- template -->` 是 0.0.122 起的显式标记：模板正文有「背景：」「决定：」这类真词，
// 光靠特征串认不出「整块还没填」，标记让 search / status 不必猜措辞（组 205 锁着）。
export function isPlaceholderLine(line) {
  const t = String(line);
  if (/<!--\s*template\s*-->/i.test(t)) return true;
  const stripped = t.replace(/<[^>]+>/g, '').replace(/\{\{[^}]+\}\}/g, '');
  return !/[一-龥A-Za-z0-9]/.test(stripped);
}

// 「下一步」分区条目行：兼容无序（- ）与有序（N. ）两种写法。
// 模板用有序号、setFocus 归档旧焦点写无序（`- （接自焦点 …）`），两种形态在真实文件里混存——
// 只认一种会让另一种的条目既不被 status 计数、也不被 14KB 硬预算转存，
// 接力棒的体积防线形同虚设（棒是每会话全量注入的工作内存）。
export const NEXT_ITEM_RE = /^(?:-|\d+\.)\s+/;
