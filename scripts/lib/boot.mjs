// boot.mjs — hook 专用开场入口：渲染与 recall 同源，但不改记忆层内容。
//
// hook 与 recall 共用同一份只读渲染；独立入口用于输出协议与异常降级。
// hook 在「打开编辑器」时就触发，比模型主动跑 recall 更早更频繁，不能改工作区。
//
// 正常宿主别用 KOM_READ_ONLY=1：只读模式连 lastver 都不写，而 assertVersion 在
// 空指纹时直接放行（fail-open）——hook 占了读侧入口，却把写前对账的基线弄丢。
// 例外是 DSH：它的 hook 跑在写沙箱受限的环境里（工作目录与 ~/.dsh 都 EPERM），
// 只读 inject 是唯一能落地的形态，代价就是读侧指纹缺失；手动 recall 可补。
//
// 输出协议按宿主分两种：
//   json  — WorkBuddy / WorkBuddy AI / Qoder / Trae 桌面版：stdout 必须是 {hookSpecificOutput.additionalContext}
//   plain — CodeBuddy Code：stdout 原样追加进上下文
// 实测（2026-11-18）：桌面版 additionalContext 注入成立，内容被宿主包成
// <system-reminder data-role="hook">，不落会话 jsonl，事后只能靠 lastver 判断是否跑过。
import fs from 'node:fs';
import path from 'node:path';

import { GLOBAL_HOME, captureStdout, exists, hookSessionId, isDegradable, readHookInputRaw, userError } from './base.mjs';
import { appendBootRecord } from './boot-log.mjs';
import { findProject } from './project.mjs';
import { cmdRecall } from './recall.mjs';

export const BOOT_FORMATS = ['plain', 'json'];

function isProjectRoot(dir) {
  return exists(path.join(dir, '.keep-memory', 'INDEX.md'))
    || exists(path.join(dir, 'docs', 'memory', 'INDEX.md'));
}

function findProjectSafe(dir) {
  try { return findProject(dir); } catch { return null; }
}

// 取证：只落「可能承载 cwd 的字段」，不落整份 payload——宿主的 stdin 可能带 transcript 路径等
// 与开场无关的信息；这里要回答的是「字段叫什么、有没有值」，不是存档。
function dumpHookProbe(input, entry, cwd) {
  if (!input) return;
  const keys = Object.keys(input);
  const probe = {};
  // 只认「可能承载项目根」的字段名：transcript_path 这类路径与开场无关，落进来就是噪音。
  const ROOT_KEY_RE = /^(cwd|dir|workspace|project|projectdir|projectroot|root|workingdirectory)$/i;
  for (const key of keys) {
    const norm = key.replace(/[_-]/g, '').toLowerCase();
    if (ROOT_KEY_RE.test(norm)) probe[key] = input[key];
  }
  const proj = findProjectSafe(cwd);
  const dir = path.join(proj ? proj.memDir : GLOBAL_HOME, 'local', 'hook-input');
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${entry || 'unknown'}-${Date.now()}.json`),
      `${JSON.stringify({ ts: Date.now(), entry, keys, probe }, null, 2)}\n`, 'utf8');
  } catch { /* 取证失败不阻塞开场 */ }
}

export function cmdBoot(args = {}) {
  const format = String(args.options?.format || 'plain').trim();
  if (!BOOT_FORMATS.includes(format)) {
    throw userError(`--format 只接受 ${BOOT_FORMATS.join(' / ')}（收到 ${format}）`);
  }
  const inputRaw = readHookInputRaw();
  const input = inputRaw?.json || null;
  // 会话标识只用于 lastver 的按场开场记账（CR-5）；宿主不提供时退回单槽 bootTs。
  const session = hookSessionId(input);
  const entry = String(args.options?.entry || '').trim();
  // 优先级：显式 --cwd > KOM_PROJECT_DIR > hook 事件里的 cwd > 当前进程目录。
  // hook 进程的 cwd 不可靠（IDE 会话可能开在任意目录），实测桌面版把项目根放在 stdin 里；
  // 但 WorkBuddy AI 实测两者都没有，于是把「宿主没给」显式暴露成降级指令，而不是静默只注全局。
  // 先 resolve 再 chdir：--cwd 允许相对路径，chdir 之后再解析会相对新目录（差一层）。
  const flagCwd = String(args.options?.cwd || '').trim();
  const envCwd = String(process.env.KOM_PROJECT_DIR || '').trim();
  const stdinCwd = String(input?.cwd || '').trim();
  let rawCwd = flagCwd;
  let cwdSource = flagCwd ? 'flag' : '';
  let envInvalid = false;
  if (!rawCwd && envCwd) {
    const candidate = path.resolve(envCwd);
    if (isProjectRoot(candidate)) {
      rawCwd = candidate;
      cwdSource = 'env';
    } else {
      envInvalid = true;
    }
  }
  if (!rawCwd && stdinCwd) {
    rawCwd = stdinCwd;
    cwdSource = 'stdin';
  }
  if (!rawCwd) {
    rawCwd = process.cwd();
    cwdSource = 'process';
  }
  const cwd = path.resolve(rawCwd);
  if (cwd) {
    try {
      if (fs.existsSync(cwd) && cwd !== process.cwd()) process.chdir(cwd);
    } catch { /* 目录不可用就退回当前目录，不能让开场入口整体失败 */ }
  }

  if (process.env.KOM_DEBUG_HOOK === '1' && process.env.KOM_READ_ONLY !== '1') dumpHookProbe(input, entry, cwd);

  let text = '';
  let injection = null;
  try {
    const captured = captureStdout(() => { injection = cmdRecall({ boot: true, cwd: cwd || undefined, session, entry, verbose: !!args.flags?.verbose }); });
    text = captured.text;
  } catch (e) {
    // fail-open：hook 失败不该阻断会话，也不该在编辑器里弹红。
    // 但也不能静默——留一行原因，否则「hook 没生效」会退化成无从排查的玄学。
    // 可降级的环境错误（项目配置坏了等）走降级口径：首行写降级提示，不写「失败」。
    const why = (e && e.message) || String(e);
    text = e && isDegradable(e)
      ? `# kom boot 降级：${why}\n# 已按降级口径继续注入；手动跑 kom recall 可看到完整清单。\n`
      : `# kom boot 失败：${why}\n# 本次会话未注入记忆清单；手动跑 kom recall 可恢复。\n`;
  }

  // 命中账本：无论 hit 与否都记一行，doctor --hooks 用它区分「有回执但没读到项目层」。
  // hit 以注入文本为准（而不是 findProject 能否找到）——项目配置坏了导致降级时，
  // 目录仍在但项目层没读到，记成 hit=true 会把降级误判成正常。
  // 只读模式不写：DSH 的 hook 跑在写沙箱受限环境里，doctor 也按「只读，不写证据」呈现。
  const proj = findProjectSafe(cwd);
  if (process.env.KOM_READ_ONLY !== '1') {
    appendBootRecord({
      ts: Date.now(),
      entry: entry || 'unknown',
      hit: /^# project_root: /m.test(text),
      cwd,
      cwdSource,
      envInvalid,
      root: proj?.root || '',
    });
  }

  if (format === 'json') {
    const payload = {
      continue: true,
      hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text },
    };
    if (injection) payload.injection = {
      payloadBytes: injection.bytes,
      wrapperBytes: 0,
      budgetBytes: injection.budgetBytes,
      parts: injection.parts,
    };
    let out = JSON.stringify(payload);
    if (injection) {
      payload.injection.wrapperBytes = Buffer.byteLength(out, 'utf8') - injection.bytes;
      out = JSON.stringify(payload);
      if (Buffer.byteLength(out, 'utf8') - injection.bytes !== payload.injection.wrapperBytes) {
        payload.injection.wrapperBytes = Buffer.byteLength(out, 'utf8') - injection.bytes;
        out = JSON.stringify(payload);
      }
    }
    process.stdout.write(out);
  } else {
    process.stdout.write(text);
  }
  process.exitCode = 0;
}
