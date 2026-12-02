// base.mjs — 基础层：路径常量 / 输出 / 文本与文件 / 日期 / 列表行识别
// 由 scripts/kom.mjs 拆分而来；零依赖，Node 18+。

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
export const KOM_DEBUG = Boolean(process.env.KOM_DEBUG);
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
// 一天的毫秒数：日期差/保留期计算统一定义，避免 86400000 散落各模块
export const DAY_MS = 24 * 60 * 60 * 1000;
export const PROJECT_FILES = ['INDEX.md', 'glossary.md', 'decisions.md', 'conventions.md', 'open-loops.md'];
// 编辑器注册表（单点）：接入（wire 指针）与安装检查（doctor 技能副本新鲜度）共用一张表。
// dir = 配置目录（相对 TOOLS_HOME，存在即视为已安装）；
// file = 全局指令文件（null = 无已知全局入口，按需加载：靠 skill 触发或项目指针）；
// skillSub = 技能安装子目录（有值才做安装检查）；
// hook = 可装会话钩子的宿主与 HOOK_TARGETS 条目的关联声明（R7-16 单点），
//        由 hooks.mjs 加载期双向核验：漏改一张表从「console 匹配不上静默降级」变启动即报错。
// 新增编辑器只改这张表；特殊入口仍可走 editors.json。
export const EDITOR_REGISTRY = [
  { name: 'Claude Code', dir: '.claude', file: '.claude/CLAUDE.md', header: '# CLAUDE.md', skillSub: 'skills' },
  { name: 'Codex CLI', dir: '.codex', file: '.codex/AGENTS.md', header: '# AGENTS.md', skillSub: 'skills' },
  { name: 'ZCode', dir: '.zcode', file: '.zcode/AGENTS.md', header: '# AGENTS.md', skillSub: 'skills' },
  { name: 'Gemini CLI', dir: '.gemini', file: '.gemini/GEMINI.md', header: '# GEMINI.md' },
  { name: 'opencode', dir: '.config/opencode', file: '.config/opencode/AGENTS.md', header: '# AGENTS.md' },
  // gemini-cli 同源目录结构（commands/file-history/shell-snapshots），沿用 QWEN.md 惯例
  { name: 'QwenWork CN', dir: '.qwenworkcn', file: '.qwenworkcn/QWEN.md', header: '# QWEN.md', skillSub: 'skills' },
  // CodeBuddy 的用户级规则文件（UI「用户规则」= alwaysApply 的 RULE.mdc，YAML 头 + Markdown）
  { name: 'CodeBuddy', dir: '.codebuddy', file: '.codebuddy/rules/RULE.mdc', header: '# RULE.mdc', skillSub: 'skills', hook: 'codebuddy' },
  // 只有技能目录、没有已知全局指令文件的编辑器：doctor 检查安装形态并标「按需加载」
  { name: 'WorkBuddy', dir: '.workbuddy', file: null, skillSub: 'skills', hook: 'workbuddy' },
  { name: 'WorkBuddy AI', dir: '.workbuddy-ai', file: null, skillSub: 'skills', hook: 'workbuddy-ai' },
  // Qoder CN 的用户级规则文件是 ~/.qoder-cn/AGENTS.md（国际版 .qoder 未见同名入口，暂不登记指针）
  { name: 'Qoder CN', dir: '.qoder-cn', file: '.qoder-cn/AGENTS.md', header: '# AGENTS.md', skillSub: 'skills', hook: 'qoder-cn' },
  { name: 'Qoder', dir: '.qoder', file: null, skillSub: 'skills', hook: 'qoder' },
  // Trae 两版只有技能目录与独立 hooks.json，没有已知全局指令文件。
  { name: 'Trae', dir: '.trae', file: null, skillSub: 'skills', hook: 'trae' },
  { name: 'Trae CN', dir: '.trae-cn', file: null, skillSub: 'skills', hook: 'trae-cn' },
  // Kimi Code：数据根 ~/.kimi-code/，全局指令是 $KIMI_CODE_HOME/AGENTS.md（可选，缺了要创建）。
  { name: 'Kimi Code', dir: '.kimi-code', file: '.kimi-code/AGENTS.md', header: '# AGENTS.md', skillSub: 'skills', hook: 'kimi-code' },
  // 妙手：规则入口固定在 ~/.catpaw/AGENTS.md；技能根随账号放在 ~/.meituan-catpaw/<scope>/skills。
  { name: '美团妙手', id: 'miaoshou', dir: '.catpaw', file: '.catpaw/AGENTS.md', header: '# AGENTS.md', skillSub: 'skills', dynamic: 'miaoshou', hook: 'miaoshou' },
  // DSH：用户级技能根 ~/.dsh/skills；公共 ~/.agents/skills 由下一条通用入口单独管理。
  { name: 'DSH', dir: '.dsh', file: '.dsh/AGENTS.md', header: '# AGENTS.md', skillSub: 'skills', skillRoots: ['.dsh/skills', '.agents/skills'], hook: 'dsh' },
  // 华为码道（CodeArts 桌面版）：配置根 ~/.codearts，skills-config.json 的 extraPaths 指向
  // ~/.codearts/skills。它只用 readdirSync(..., {withFileTypes:true}).filter(e => e.isDirectory())
  // 列技能目录，而 Windows junction 的 Dirent.isDirectory() 是 false——链接装进去列表里根本
  // 不出现（2026-12-01 实测 + asar 逆向），所以这条必须走「真实目录拷贝」而不是 junction。
  // 官方文档里的 ~/.codeartsdoer/skills 属于 IDE / CLI 变体，桌面版不读，不再登记成备选根
  // （备选根会让「只有旧路径有链接」被误判成已接入）。当前版本也没有全局 AGENTS.md 入口。
  { name: '华为码道', dir: '.codearts', file: null, skillSub: 'skills', skillMode: 'copy' },
  // Step Code（StepFun 桌面版）：agent 根 ~/.stepcode/agent，内核先读 agentDir 下的
  // AGENTS.md 作为全局指令；用户级技能目录是 agent/skills（DefaultResourceLoader 自动发现），
  // 另外还会扫 ~/.agents/skills 与 ~/.claude/skills。它没有文件式 hooks 配置，等价自动化只能
  // 由扩展的 tool_call / tool_result / input 事件实现，所以这里只接指针与技能。
  // junction 可用：内核 readdir 的 Dirent 对符号链接目录改用 statSync 兜底（与码道不同）。
  { name: 'Step Code', dir: '.stepcode', file: '.stepcode/agent/AGENTS.md', header: '# AGENTS.md', skillSub: 'agent/skills' },
  // 跨工具通用入口 ~/.agents/AGENTS.md（与上一行是两个文件，两条都要写）：
  // Kimi 官方文档写明 generic cross-tool instructions 可放这里；内核 loadAgentsMdForRoots 在品牌入口
  // 之后回退到 realHome/.agents/AGENTS.md 或 agents.md（只取第一个命中）。桌面版（Daimon）的
  // brandHome 在 D:\KimiData 这类产品私有目录、每次启动被重写，通用入口才是跨版本稳的那条。
  // 技能根同理：桌面版 userRoots 走 ~/.agents/skills，品牌目录 ~/.kimi-code/skills 它不读。
  { name: '通用 .agents', dir: '.agents', file: '.agents/AGENTS.md', header: '# AGENTS.md', skillSub: 'skills' },
];
// 各编辑器入口：`dir`（配置目录）存在 = 编辑器已安装。入口文件缺失时自动创建，
// 目录也不存在才跳过——很多人装了编辑器但从没手工建过指令文件。
export const EDITOR_ENTRIES = EDITOR_REGISTRY.filter(e => e.file).map(e => ({
  name: e.name,
  dir: path.join(TOOLS_HOME, e.dir),
  file: path.join(TOOLS_HOME, e.file),
  header: e.header,
}));

export function miaoshouProfiles(toolsHome = TOOLS_HOME) {
  const root = path.join(toolsHome, '.meituan-catpaw');
  let rows = [];
  try { rows = fs.readdirSync(root, { withFileTypes: true }); } catch { return []; }
  return rows.filter(row => row.isDirectory()
    && ['skills', 'desk', 'hooks', 'app-extensions'].some(name => fs.existsSync(path.join(root, row.name, name))))
    .map(row => path.join(root, row.name)).sort();
}

export function editorSkillTargets(e, toolsHome = TOOLS_HOME) {
  if (!e.skillSub) return [];
  if (e.dynamic === 'miaoshou') {
    return miaoshouProfiles(toolsHome).map(profile => path.join(profile, e.skillSub, 'keep-one-memory'));
  }
  const dir = path.isAbsolute(e.dir) ? e.dir : path.join(toolsHome, e.dir);
  if (Array.isArray(e.skillRoots) && e.skillRoots.length) {
    const root = e.skillRoots[0];
    return [path.join(path.isAbsolute(root) ? root : path.join(toolsHome, root), 'keep-one-memory')];
  }
  return [path.join(dir, e.skillSub, 'keep-one-memory')];
}

export function editorInstalled(e, toolsHome = TOOLS_HOME) {
  if (e.dynamic === 'miaoshou') {
    return exists(path.join(toolsHome, '.catpaw')) || miaoshouProfiles(toolsHome).length > 0;
  }
  return exists(path.isAbsolute(e.dir) ? e.dir : path.join(toolsHome, e.dir));
}

// 自定义编辑器入口：KOM_HOME/editors.json → { "entries": [{ "name": "Cursor", "file": ".cursor/AGENTS.md" }] }
// file 用相对路径 / ~/ 开头时相对编辑器配置根（TOOLS_HOME）解析，绝对路径原样使用；
// 与内置入口按解析后的绝对路径去重，JSON 坏了则只用内置入口并警告。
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
  const real = (x) => { try { return fs.realpathSync(x); } catch { return path.resolve(x); } };
  const rel = path.relative(real(os.tmpdir()), real(p));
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
export function readHookInput() {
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
  try { return JSON.parse(raw); } catch { return null; }
}

// 会话标识：只留可打印字符并限长；缺失返回空串（调用方退回单槽行为）。
// boot 与 capture 共用同一清洗口径——同一个 id 在两边被清成不同形式就配不上对。
export function hookSessionId(input) {
  const raw = String(input?.session_id || input?.sessionId || '').trim();
  return raw.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 128);
}

export function readText(p) {
  try { return fs.readFileSync(p, 'utf8'); } catch { return null; }
}

// 读改写场景统一入口（Q1-01 单例）：只有「不存在」返回 null；权限/占用/类型错误必须抛出，
// 否则调用方会把不可读文件当成空文件覆盖写（B-05）。readTextOrThrow 是它的历史别名
// （base 55 修复时引入，两者实现等价；新代码一律用 readForRewrite，逐处换名收敛中）。
export function readForRewrite(p) {
  try { return fs.readFileSync(p, 'utf8'); }
  catch (e) {
    if (e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')) return null;
    const err = new Error(`读取失败（拒绝读改写覆盖）：${p}\n  ${e.message}`);
    err.komRead = true;
    throw err;
  }
}
export const readTextOrThrow = readForRewrite;

// 写失败分类报错：路径/权限/磁盘三类，给 agent 可读的中文失败原因，不抛英文堆栈
export function writeErrMsg(e, p) {
  const code = e.code || '';
  if (code === 'EACCES' || code === 'EPERM') return `写入失败（权限不足或文件被占用）：${p}\n  ${e.message}`;
  if (code === 'ENOENT' || code === 'ENOTDIR') return `写入失败（路径不存在或被同名文件挡住）：${p}\n  ${e.message}`;
  if (code === 'ENOSPC') return `写入失败（磁盘空间不足）：${p}`;
  return `写入失败：${p}\n  ${e.message}`;
}

// 统一写入口：同目录临时文件 + rename（原子替换）。
// 进程在写入中途被杀时目标文件仍是上一版，不会留下半截 JSON/Markdown；临时文件以点开头，
// 不进 MEMVER、不进 search，也不会被 git 当改动。失败抛带 komWrite 标记的错误，由入口统一
// 报中文原因（不再在库内 process.exit，避免多文件流转写到一半直接退出）。
let writeSeq = 0;
function writeTempPath(p) {
  return path.join(path.dirname(p), `.${path.basename(p)}.tmp-${process.pid}-${++writeSeq}`);
}
function sleepMs(ms) {
  try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }
  catch { const until = Date.now() + ms; while (Date.now() < until) { /* fallback 忙等 */ } }
}
// Windows 杀软/索引器/同步盘会短暂占住目标文件，rename 偶发 EPERM/EBUSY；短退避重试几次，
// 免得一次瞬时占用就让写入失败（机械状态静默失败还会连带 CAS 误判）
const RENAME_RETRY_CODES = new Set(['EPERM', 'EACCES', 'EBUSY', 'ENOTEMPTY']);
function renameWithRetry(from, to) {
  for (let attempt = 0; ; attempt++) {
    try { fs.renameSync(from, to); return; }
    catch (e) {
      if (!RENAME_RETRY_CODES.has(e.code) || attempt >= 4) throw e;
      sleepMs(15 * (attempt + 1));
    }
  }
}
function writeAtomic(p, content) {
  let tmp = null;
  // 覆盖已存在文件时保留原 mode（0600 的偏好/记忆文件不能因原子替换掉回 0644）；
  // 新文件用显式安全默认值 0600，不再听凭进程 umask。
  let mode = 0o600;
  try { mode = fs.statSync(p).mode & 0o777; } catch { /* 新文件：用安全默认值 */ }
  try {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    tmp = writeTempPath(p);
    fs.writeFileSync(tmp, content, { encoding: 'utf8', mode });
    // writeFileSync 的 mode 受 umask 影响；再 chmod 一次确保覆盖场景精确复刻原权限。
    // Windows 上 chmod 只影响只读位，失败不应阻塞写入（ACL 不在 Node 可移植范围内）。
    try { fs.chmodSync(tmp, mode); } catch { /* 尽力而为 */ }
    faultPoint('atomic-mid'); // 测试缝（R7-01）：强杀在 rename 前，证明目标文件不被半写
    renameWithRetry(tmp, p);
  } catch (e) {
    if (tmp) { try { fs.rmSync(tmp, { force: true, maxRetries: 3, retryDelay: 10 }); } catch { /* 临时件清理失败不掩盖主错误 */ } }
    const err = new Error(writeErrMsg(e, p));
    err.komWrite = true;
    throw err;
  }
}
// 共享记忆写入纪元：每次成功写共享层 +1，供 memVersion 在单次命令内复用指纹；
// 机械状态写（writeTextQuiet）不推进纪元——它们不进 MEMVER，不该触发重算
export let WRITE_EPOCH = 0;
export function writeText(p, content) {
  writeAtomic(p, content);
  WRITE_EPOCH++;
}
// 尽力而为的原子写（写者登记 / last-read / run 登记等机械状态）：失败不抛、不阻塞主流程。
// 返回值有意为 void——调用点不检查成败是设计取舍（机械状态丢了最多多一次重算），
// 需要成败判断的写路径用 writeText（抛错由入口统一收口）。
export function writeTextQuiet(p, content) {
  try { writeAtomic(p, content); } catch { /* 机械状态写失败只降级 */ }
}
export function exists(p) {
  try { fs.accessSync(p); return true; } catch { return false; }
}
// 仅测试环境的故障点（CR-10）：KOM_SELFTEST=1 且 KOM_SELFTEST_FAULT=<点名> 才生效，
// 命中即对自己发 SIGKILL——用来复现「两次写之间被强杀」的半状态。
// 双闸缺一即完全惰性；按点名声而非写次数，避免被无关的机械写（锁/指纹）带偏。
export function faultPoint(name) {
  if (process.env.KOM_SELFTEST !== '1') return;
  if (String(process.env.KOM_SELFTEST_FAULT || '') !== name) return;
  process.kill(process.pid, 'SIGKILL');
}
// 进程是否仍存活（EPERM = 存在但无权限发信号，按存活处理）
export function pidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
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
export function isPlaceholderLine(line) {
  const stripped = line.replace(/<[^>]+>/g, '').replace(/\{\{[^}]+\}\}/g, '');
  return !/[一-龥A-Za-z0-9]/.test(stripped);
}

// 「下一步」分区条目行：兼容无序（- ）与有序（N. ）两种写法。
// 模板用有序号、setFocus 归档旧焦点写无序（`- （接自焦点 …）`），两种形态在真实文件里混存——
// 只认一种会让另一种的条目既不被 status 计数、也不被 14KB 硬预算转存，
// 接力棒的体积防线形同虚设（棒是每会话全量注入的工作内存）。
export const NEXT_ITEM_RE = /^(?:-|\d+\.)\s+/;
