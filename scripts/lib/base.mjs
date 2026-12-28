// base.mjs — 基础层的组装出口：运行时常量 / 编辑器注册表 / 文件原语 / 输出与文本
// CR-018 拆分：路径与编辑器表在 runtime.mjs / editors.mjs，文件与错误原语在 io.mjs；
// A8 批次 1：纯工具再拆到 text.mjs / date.mjs / output.mjs / errors.mjs。
// 本模块只保留 hook 输入、写保护护栏与标记常量，并再导出上游符号以保持 70+ 既有 import 不变。

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

import {
  SKILL_DIR, TEMPLATES, CWD, GLOBAL_HOME, KOM_HOME_EXPLICIT, KOM_DEBUG,
  keepOrCleanSandbox, TOOLS_HOME, GLOBAL_FILES, HOUR_MS, DAY_MS, cmpStr, PROJECT_FILES,
} from './runtime.mjs';
import { EDITOR_REGISTRY, EDITOR_ENTRIES, miaoshouProfiles, editorSkillTargets, editorInstalled, editorDirs, editorPrimaryDir, legacySkillTargets, agentsSkillTarget, agentsInstructionFile } from './editors.mjs';
import { realOrResolve } from './io.mjs';
import { captureStdout, fail, info, ok, sanitizeTerminalText, warn } from './output.mjs';
import { ERR, envError, errorOf, invariantError, isDegradable, userError } from './errors.mjs';
import { daysBetween, nowStamp, nowTime, pad2, todayStr } from './date.mjs';
import { eolOf, escapeRe, isPlaceholderLine, oneline, remoteHasCredentials, safeCommandToken, sanitizeGitRemote, stripComments } from './text.mjs';

// 再导出：既有调用方仍从 base.mjs 取这些符号，拆分不动 70+ 调用方。
export {
  SKILL_DIR, TEMPLATES, CWD, GLOBAL_HOME, KOM_HOME_EXPLICIT, KOM_DEBUG,
  keepOrCleanSandbox, TOOLS_HOME, GLOBAL_FILES, HOUR_MS, DAY_MS, cmpStr, PROJECT_FILES,
  EDITOR_REGISTRY, EDITOR_ENTRIES, miaoshouProfiles, editorSkillTargets, editorInstalled, editorDirs, editorPrimaryDir,
  legacySkillTargets, agentsSkillTarget, agentsInstructionFile,
  captureStdout, fail, info, ok, sanitizeTerminalText, warn,
  ERR, envError, errorOf, invariantError, isDegradable, userError,
  daysBetween, nowStamp, nowTime, pad2, todayStr,
  eolOf, escapeRe, isPlaceholderLine, oneline, remoteHasCredentials, safeCommandToken, sanitizeGitRemote, stripComments,
};
export {
  readText, readForRewrite, readTextOrThrow, writeErrMsg, WRITE_EPOCH,
  writeText, writeTextQuiet, exists, faultPoint, pidAlive, realOrResolve, realOrNull,
  removeLink, removeTreeSafe,
} from './io.mjs';

export const KOM_START = '<!-- keep-one-memory:start -->';
export const KOM_END = '<!-- keep-one-memory:end -->';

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

// 「下一步」分区条目行：兼容无序（- ）与有序（N. ）两种写法。
// 模板用有序号、setFocus 归档旧焦点写无序（`- （接自焦点 …）`），两种形态在真实文件里混存——
// 只认一种会让另一种的条目既不被 status 计数、也不被 14KB 硬预算转存，
// 接力棒的体积防线形同虚设（棒是每会话全量注入的工作内存）。
export const NEXT_ITEM_RE = /^(?:-|\d+\.)\s+/;
