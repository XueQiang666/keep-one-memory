// hooks.mjs — SessionStart / SessionEnd 钩子安装器：把开场读记忆与散场取证从「模型记得」变成宿主必执行的一步。
//
// 为什么需要它：指针块只是提示词里的一行要求，模型忽略就断。已知宿主（实测 2026-11-18）
// 都支持 SessionStart，且启动时快照配置——装完要重启宿主才生效。
// SessionEnd 不保证实时生效（部分宿主启动时快照），但它只做取证，晚一场生效不影响正确性。
//
// 协议差异决定输出格式（见 boot.mjs 注释）：
//   WorkBuddy / WorkBuddy AI（桌面）→ --format=json
//   Qoder / Qoder CN               → --format=json（settings.json 的 hooks，SessionStart 读 additionalContext）
//   Trae / Trae CN                 → --format=json（全局 hooks.json；六类事件里没有 SessionEnd）
//   CodeBuddy（CLI/IDE）           → --format=plain
//   SessionEnd 一律 capture --hook：输出不被依赖（宿主多不展示），证据落 local/pending，下一次开场点名。
//   Trae 没有 SessionEnd 事件，只装 SessionStart——不拿 Stop 当替身（每次回合结束都跑会刷出噪声证据）。
//
// 幂等靠「命令特征」判定，不引入自定义字段：settings.json 的 schema 归宿主所有，
// 多写一个键可能被校验丢弃，反而不幂等。特征限定到「生成形态」（以 --format=json|plain 结尾）：
// 用户若在同一 hook 里加了 --cwd 等参数，视为自定义，安装/卸载都不动它，避免静默抹掉参数。
import fs from 'node:fs';
import path from 'node:path';

import { SKILL_DIR, TOOLS_HOME, assertEditorWriteSafe, envError, exists, info, ok, readForRewrite, userError, warn, writeText } from './base.mjs';

// dir 相对 TOOLS_HOME（与 EDITOR_REGISTRY 同规则，自测可用 KOM_TOOLS_HOME 隔离）
export const HOOK_TARGETS = [
  { id: 'workbuddy', name: 'WorkBuddy', dir: '.workbuddy', format: 'json' },
  { id: 'workbuddy-ai', name: 'WorkBuddy AI', dir: '.workbuddy-ai', format: 'json' },
  { id: 'codebuddy', name: 'CodeBuddy', dir: '.codebuddy', format: 'plain' },
  { id: 'qoder', name: 'Qoder', dir: '.qoder', format: 'json' },
  { id: 'qoder-cn', name: 'Qoder CN', dir: '.qoder-cn', format: 'json' },
  // hooksFile：Trae 的全局配置是独立的 hooks.json（不是 settings.json），顶层带 version；
  // sessionEnd:false：官方六类事件（SessionStart/UserPromptSubmit/PreToolUse/PostToolUse/Stop/Notification）没有 SessionEnd。
  // ps：Trae 在 Windows 下用 PowerShell 执行 hook；命令以引号路径开头必须加调用符 &（实测 2026-11-18）。
  { id: 'trae', name: 'Trae', dir: '.trae', format: 'json', hooksFile: 'hooks.json', sessionEnd: false, ps: true },
  { id: 'trae-cn', name: 'Trae CN', dir: '.trae-cn', format: 'json', hooksFile: 'hooks.json', sessionEnd: false, ps: true },
  // Kimi Code 的 hook 写在 config.toml 的 [[hooks]] 数组里（TOML，不是 JSON）：走块级文本增删分支。
  // 它同时支持 SessionStart（matcher=startup|resume）与 SessionEnd（matcher=exit|archive），
  // 且 stdout 会追加进开场上下文——与 kom boot --format=json 同构，所以 format 仍是 json。
  { id: 'kimi-code', name: 'Kimi Code', dir: '.kimi-code', format: 'json', hooksFile: 'config.toml', toml: true },
];

const KOM_CMD_RE = /kom\.mjs"?\s+boot\b[^\n]*--format=(?:json|plain)\s*$/;
// 散场取证：SessionEnd 调 capture --hook（读 stdin 的 cwd，记「这一场没写日志」）。
// SessionEnd 不能阻塞也不能唤醒模型，所以输出一概不依赖宿主展示——证据落 pending，下一次开场点名。
const CAPTURE_CMD_RE = /kom\.mjs"?\s+capture\b[^\n]*--hook\s*$/;

// 存在性必须 realpath：accessSync 对悬空 junction 返回成功（0.0.39 的同款坑）。
function pathUsable(p) {
  try { fs.lstatSync(p); } catch { return false; }
  try { fs.realpathSync(p); return true; } catch { return false; }
}

function bootCommand(t) {
  const script = path.join(SKILL_DIR, 'scripts', 'kom.mjs');
  // 引号必须成对：两个路径都可能带空格（Program Files / 用户名）。
  // PowerShell 宿主（Trae）里引号路径不能裸放行首，前面必须有调用符 &。
  const prefix = t.ps ? '& ' : '';
  return `${prefix}"${process.execPath}" "${script}" boot --format=${t.format}`;
}

// 入口名进命令：散场证据要能回答「哪个编辑器那一场」（--entry 放在 --hook 前，
// 保持既有「命令形态以 --hook 结尾」的幂等特征）。
function captureCommand(t) {
  return `"${process.execPath}" "${path.join(SKILL_DIR, 'scripts', 'kom.mjs')}" capture --entry=${t.id} --hook`;
}

function findKomHook(entry, re) {
  if (!entry) return null;
  // TOML 块先被归一成 { event, matcher, command } 再喂进来；JSON 条目仍是 { type, hooks: [...] }
  if (typeof entry.command === 'string') return re.test(entry.command) ? entry : null;
  const hooks = Array.isArray(entry.hooks) ? entry.hooks : [];
  return hooks.find(h => h && h.type === 'command' && re.test(String(h.command || ''))) || null;
}

function isKomEntry(entry) {
  return !!findKomHook(entry, KOM_CMD_RE);
}

function isCaptureEntry(entry) {
  return !!findKomHook(entry, CAPTURE_CMD_RE);
}

function detectIndent(raw) {
  const m = raw.match(/\n([ \t]+)"/);
  return m ? m[1] : '  ';
}

// 「检测到宿主」只要求配置目录在，不要求 settings.json 已存在——首次安装恰恰发生在还没有配置时。
export function presentTargets() {
  return HOOK_TARGETS.filter(t => exists(path.join(TOOLS_HOME, t.dir)));
}

// init 结尾的提议：装与不装都要给出代价与出口。
// 不直接装：写别人的编辑器配置是跨工具副作用，得用户点头（init.mjs 只负责把话说到）。
export function suggestHookInstall() {
  const present = presentTargets();
  if (!present.length) {
    info('未检测到已知编辑器配置目录（.workbuddy / .workbuddy-ai / .codebuddy / .qoder / .qoder-cn / .trae / .trae-cn / .kimi-code）：先确认宿主，再 kom hook install --target=<id>');
    return;
  }
  info(`下一步（可选）：装一次 SessionStart + SessionEnd 钩子，开场读记忆、散场落取证都由宿主保证（检测到 ${present.map(t => t.name).join('、')}）`);
  info('  kom hook install            # 装完需重启编辑器（配置在启动时快照）');
  info('  不想装就忽略本提示；kom init --no-hook 可静默');
}

function settingsPath(t) {
  return path.join(TOOLS_HOME, t.dir, t.hooksFile || 'settings.json');
}

// ---------- TOML 宿主（Kimi Code）：整块增删，不做通用 TOML 解析 ----------
// 为什么不引 TOML 库：只为一个宿主的 hooks 数组引入解析器，会把零依赖与 8KB 体积一起打破；
// 而 hooks 是「块」级结构，按 [[hooks]] 切块做文本增删，既不碰用户其他配置，也不需要理解整个
// TOML。代价是只认规则化的块（见 tomlHookBlocks），非规则的块一律不认——install 会追加自己的
// 块，uninstall 也不会误删它，最坏情况是留下一条 user 手写的重复块，不会把配置写坏。
const TOML_BLOCK_HEAD = /^\s*\[\[hooks\]\]\s*$/;

// 按 [[hooks]] 切块，返回 [起始行, 结束行(不含)] 区间；块结束于下一个 [[ / [ 表头或文件尾
function tomlBlockRanges(lines) {
  const ranges = [];
  for (let i = 0; i < lines.length; i++) {
    if (!TOML_BLOCK_HEAD.test(lines[i])) continue;
    let j = i + 1;
    while (j < lines.length) {
      const s = lines[j].trim();
      if (s.startsWith('[')) break;
      j++;
    }
    ranges.push([i, j]);
  }
  return ranges;
}

// 块内取一个简单键值：只认单行字符串，但要先「反转义」再说——TOML 里 Windows 路径写成
// "C:\\a\\kom.mjs"，不解出来就带着双反斜杠，匹配不到按单反斜杠写的命令特征。
function tomlField(blockLines, key) {
  const re = new RegExp(`^\\s*${key}\\s*=\\s*(?:"((?:[^"\\\\]|\\\\.)*)"|'([^']*)')`);
  for (const l of blockLines) {
    const m = l.match(re);
    if (m) {
      const v = m[1] !== undefined ? m[1] : m[2];
      return v.replace(/\\(["\\nrt])/g, (_, c) => ({ '"': '"', '\\': '\\', n: '\n', r: '\r', t: '\t' }[c]));
    }
  }
  return null;
}

// 块 → 可用的 hook 描述（与 JSON 宿主的 entry 同形，复用 installOne/statusOne 的判定）
function tomlHookBlocks(raw) {
  const lines = raw.split('\n');
  return tomlBlockRanges(lines).map(([a, b]) => {
    const body = lines.slice(a, b);
    const command = tomlField(body, 'command');
    return { start: a, end: b, event: tomlField(body, 'event'), command };
  });
}

function tomlQuote(v) {
  return `"${String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

// 一个要写的块：字段顺序固定（event → matcher → command → timeout），与官方示例一致
function tomlHookBlock(fields) {
  const out = ['[[hooks]]'];
  for (const k of ['event', 'matcher', 'command', 'timeout']) {
    if (fields[k] === undefined || fields[k] === null) continue;
    out.push(`${k} = ${typeof fields[k] === 'number' ? fields[k] : tomlQuote(fields[k])}`);
  }
  return out;
}

// 从块列表里摘掉 keep 返回 false 的块（连同块前紧邻的空行），返回改写后的全文与删除条数。
function tomlDropBlocks(raw, keep) {
  const lines = raw.split('\n');
  const blocks = tomlHookBlocks(raw);
  const drop = blocks.filter(b => !keep(b));
  if (!drop.length) return { text: raw, removed: 0 };
  // 用「标记后过滤」而不是游标切片：多个块被删时游标容易串位，逐行打标记最直白
  const kill = new Set();
  for (const b of drop) {
    for (let i = b.start; i < b.end; i++) kill.add(i);
    // 块前紧邻的空行一并删：否则删完会在原位留下双空行
    let k = b.start - 1;
    while (k >= 0 && lines[k].trim() === '') { kill.add(k); k--; }
  }
  const out = lines.filter((_, i) => !kill.has(i));
  // 只压我们自己删出来的多余空行，并重写恰好一个文件尾换行；
  // 没有删块时原样返回，绝不过滤/重排用户原有格式
  let text = out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '').replace(/\s+$/, '');
  return { text: text ? text + '\n' : '', removed: drop.length };
}

function tomlAppendBlocks(text, blocks) {
  const add = blocks.map(b => b.join('\n')).join('\n\n');
  if (!text.trim()) return add + '\n';
  const sep = text.endsWith('\n') ? '' : '\n';
  return text + sep + '\n' + add + '\n';
}

function loadSettings(t) {
  const p = settingsPath(t);
  const raw = readForRewrite(p);
  if (raw === null) return { p, raw: null, ...(t.toml ? { text: '' } : { json: {} }) };
  if (!raw.trim()) throw envError(`${p} 是空文件：拒绝当作空配置覆盖（先修好或删掉再装）`);
  if (t.toml) return { p, raw, text: raw };
  let json;
  try { json = JSON.parse(raw); } catch (e) {
    throw envError(`${p} 不是合法 JSON（${e.message}）：先修好再装，避免把原有配置写坏`);
  }
  return { p, raw, json };
}

function saveSettings(p, raw, json) {
  const indent = raw ? detectIndent(raw) : '  ';
  const tail = !raw || raw.endsWith('\n') ? '\n' : '';
  writeText(p, JSON.stringify(json, null, indent) + tail);
}

// 命令里写的是绝对路径（node 与技能本体）。本体一迁移、node 一升级，hook 就静默失效——
// 这和悬空 junction 是同一类故障，必须当场点名，而不是等「怎么没注入」再查。
function inspectEntry(entry, cmdRe = KOM_CMD_RE) {
  const cmd = entry && typeof entry.command === 'string'
    ? (cmdRe.test(entry.command) ? { command: entry.command } : null)
    : findKomHook(entry, cmdRe);
  if (!cmd) return { state: 'none' };
  const quoted = [];
  const quotedRe = /"([^"]+)"/g;
  let m;
  while ((m = quotedRe.exec(cmd.command))) quoted.push(m[1]);
  // 只把脚本/可执行类引号项当路径：--note "稍后补" 这类参数不该被判死链
  const paths = quoted.filter(p => /\.(?:exe|cmd|mjs|js)$/i.test(p));
  if (!paths.length) return { state: 'unparsed', command: cmd.command };
  const missing = paths.filter(p => !pathUsable(p));
  if (missing.length) return { state: 'stale', command: cmd.command, missing };
  return { state: 'ok', command: cmd.command };
}

function pickTargets(args = {}) {
  const want = String(args.options?.target || '').trim();
  if (!want) return HOOK_TARGETS;
  const hit = HOOK_TARGETS.filter(t => t.id === want);
  if (!hit.length) {
    throw userError(`未知目标 ${want}；可选：${HOOK_TARGETS.map(t => t.id).join(' / ')}`);
  }
  return hit;
}

// TOML 宿主的块判定与写盘：块级描述 { event, matcher, command } 直接喂给同一条命令正则，
// 幂等特征与 JSON 宿主保持一致（不另外发明一套「这是不是 kom 装的」判据）。
function tomlIsKomBlock(b) {
  return (b.event === 'SessionStart' && !!b.command && KOM_CMD_RE.test(b.command))
    || (b.event === 'SessionEnd' && !!b.command && CAPTURE_CMD_RE.test(b.command));
}

function installToml(t, text) {
  const dropped = tomlDropBlocks(text, b => !tomlIsKomBlock(b));
  const blocks = [tomlHookBlock({ event: 'SessionStart', matcher: 'startup', command: bootCommand(t), timeout: 15 })];
  if (t.sessionEnd !== false) {
    blocks.push(tomlHookBlock({ event: 'SessionEnd', command: captureCommand(t), timeout: 15 }));
  }
  writeText(settingsPath(t), tomlAppendBlocks(dropped.text, blocks));
  return dropped;
}

function uninstallToml(t, text) {
  const dropped = tomlDropBlocks(text, b => !tomlIsKomBlock(b));
  if (dropped.removed) writeText(settingsPath(t), dropped.text);
  return dropped.removed;
}

// 装完的提醒：TOML 宿主只有一处配置根，跟 JSON 宿主的分支条件不一样，单独说清楚
function noteToml(t) {
  info(`${t.name} 的 hook 写在 ${settingsPath(t)}，stdout 会追加进开场上下文（kom boot 输出即注入体）`);
  info('生效条件：Kimi Code 在启动时读 config.toml，装完需重启该客户端；字段只认 event/matcher/command/timeout，别手加');
}

function installOne(t) {
  const loaded = loadSettings(t);
  const { p, raw } = loaded;
  if (t.toml) {
    const dropped = installToml(t, loaded.text || '');
    const endText = t.sessionEnd === false ? '' : ' + SessionEnd（capture --hook）';
    ok(`${t.name}：已写入 SessionStart（matcher=startup，--format=${t.format}）${endText} → ${p}`);
    noteToml(t);
    if (dropped.removed) info(`同时替换了 ${dropped.removed} 条自家旧块（重复安装不堆叠；换 node 路径会被刷新）`);
    return;
  }
  const json = loaded.json;
  if (t.hooksFile && json.version == null) json.version = 1;
  const hooks = (json.hooks && typeof json.hooks === 'object') ? json.hooks : {};
  const list = Array.isArray(hooks.SessionStart) ? hooks.SessionStart : [];
  // 先清掉旧的自家条目再插：重复跑不会堆叠，换 node 路径也能被刷新
  const kept = list.filter(e => !isKomEntry(e));
  // Trae 的 matcher 只对 PreToolUse / PostToolUse / Notification 有效，SessionStart 组里不写
  const startHooks = [{ type: 'command', command: bootCommand(t), timeout: 15 }];
  kept.push(t.hooksFile ? { hooks: startHooks } : { matcher: 'startup', hooks: startHooks });
  // 散场：不写 matcher（各宿主对 SessionEnd 的匹配对象不一：Qoder 匹配退出原因、
  // CodeBuddy 无匹配语义），缺省即「所有结束都记一笔」，兼容面最大。
  const endList = Array.isArray(hooks.SessionEnd) ? hooks.SessionEnd : [];
  const endKept = endList.filter(e => !isCaptureEntry(e));
  if (t.sessionEnd !== false) {
    endKept.push({ hooks: [{ type: 'command', command: captureCommand(t), timeout: 15 }] });
  }
  const next = { ...hooks, SessionStart: kept };
  if (endKept.length || t.sessionEnd !== false) next.SessionEnd = endKept;
  else delete next.SessionEnd;
  json.hooks = next;
  saveSettings(p, raw, json);
  const endText = t.sessionEnd === false ? '' : ' + SessionEnd（capture --hook）';
  const startDesc = t.hooksFile ? '无 matcher' : 'startup';
  ok(`${t.name}：已写入 SessionStart（${startDesc}，--format=${t.format}）${endText} → ${p}`);
  if (t.sessionEnd === false) {
    info(`${t.name} 没有 SessionEnd 事件：散场取证装不了；收尾请手动 kom capture，下一场开场会点名未收尾`);
  }
  if (t.id === 'trae' || t.id === 'trae-cn') {
    info('Trae 侧要确认两处：设置 > Hooks 里「全局」Hook 已启用；运行方式若为「沙箱运行」，boot 读写 .keep-memory 会被拦，需切「本地自动运行」');
  }
  if (t.id === 'qoder-cn') {
    info('实测（2026-11-18）：Qoder CN 新开会话即生效，无需重启；若没注入再重启');
  } else {
    info('生效条件：多数宿主启动时快照 hooks，需重启该编辑器；新开会话不读新配置');
  }
}

function uninstallOne(t) {
  const loaded = loadSettings(t);
  const { p, raw } = loaded;
  if (t.toml) {
    const removed = raw === null ? 0 : uninstallToml(t, loaded.text || '');
    if (removed) ok(`${t.name}：已移除 ${removed} 条 kom hook（${p} 里其余配置原样保留）`);
    else info(`${t.name}：没有 kom hook（未安装或已移除）`);
    return;
  }
  const json = loaded.json;
  if (t.hooksFile && raw === null) {
    info(`${t.name}：没有 kom hook（无 ${p}）`);
    return;
  }
  const hooks = json.hooks;
  const list = Array.isArray(hooks?.SessionStart) ? hooks.SessionStart : [];
  const kept = list.filter(e => !isKomEntry(e));
  const endList = Array.isArray(hooks?.SessionEnd) ? hooks.SessionEnd : [];
  const endKept = endList.filter(e => !isCaptureEntry(e));
  const removed = (list.length - kept.length) + (endList.length - endKept.length);
  if (removed) {
    if (kept.length) hooks.SessionStart = kept;
    else delete hooks.SessionStart;
    if (endKept.length) hooks.SessionEnd = endKept;
    else delete hooks.SessionEnd;
    // hooks.json 的 hooks 键是必填；settings.json 则允许整体消失
    if (hooks && !Object.keys(hooks).length && !t.hooksFile) delete json.hooks;
    saveSettings(p, raw, json);
    ok(`${t.name}：已移除 ${removed} 条 kom hook`);
  } else {
    info(`${t.name}：没有 kom hook（未安装或已移除）`);
  }
}

function statusOne(t) {
  const p = settingsPath(t);
  if (!exists(p)) {
    info(`— ${t.name}：未安装（无 ${p}）`);
    return { bad: false };
  }
  const loaded = loadSettings(t);
  const startEntry = t.toml
    ? tomlHookBlocks(loaded.text || '').find(b => tomlIsKomBlock(b) && b.event === 'SessionStart')
    : (Array.isArray(loaded.json.hooks?.SessionStart) ? loaded.json.hooks.SessionStart : []).find(isKomEntry);
  const endEntry = t.toml
    ? tomlHookBlocks(loaded.text || '').find(b => tomlIsKomBlock(b) && b.event === 'SessionEnd')
    : (Array.isArray(loaded.json.hooks?.SessionEnd) ? loaded.json.hooks.SessionEnd : []).find(isCaptureEntry);
  let bad = false;
  if (!startEntry) {
    info(`— ${t.name}：SessionStart 未装 → kom hook install --target=${t.id}`);
  } else {
    const r = inspectEntry(startEntry);
    if (r.state === 'unparsed') {
      info(`— ${t.name}：SessionStart 已装但命令里解析不出脚本路径（多为手工改写）→ 重跑 kom hook install --target=${t.id}`);
    } else if (r.state === 'stale') {
      console.log(`✗ ${t.name}：SessionStart 命令里的路径已失效（${r.missing.join('、')}）→ 重跑 kom hook install --target=${t.id}`);
      bad = true;
    } else {
      ok(`${t.name}：SessionStart 已装（startup，--format=${t.format}）`);
    }
  }
  if (t.sessionEnd === false) {
    info(`— ${t.name}：SessionEnd 不适用（无此事件，散场取证不可用）`);
  } else if (!endEntry) {
    info(`— ${t.name}：SessionEnd（散场取证）未装 → 重跑 kom hook install --target=${t.id}`);
  } else {
    const r = inspectEntry(endEntry, CAPTURE_CMD_RE);
    if (r.state === 'unparsed') {
      info(`— ${t.name}：SessionEnd 已装但命令里解析不出脚本路径 → 重跑 kom hook install --target=${t.id}`);
    } else if (r.state === 'stale') {
      console.log(`✗ ${t.name}：SessionEnd 命令里的路径已失效（${r.missing.join('、')}）→ 重跑 kom hook install --target=${t.id}`);
      bad = true;
    } else {
      ok(`${t.name}：SessionEnd 已装（capture --hook）`);
    }
  }
  return { bad };
}

export function cmdHook(args = {}) {
  const sub = args.positional[0] || '';
  const targets = pickTargets(args);
  // install/uninstall 只处理「配置目录已存在」的目标：没装这个编辑器就不该凭空造一个配置根
  const present = targets.filter(t => presentTargets().some(x => x.id === t.id));
  if (sub === 'install') {
    // B21：hook 写的是真实编辑器配置（settings.json / hooks.json / config.toml），护栏与 wire 同源
    assertEditorWriteSafe(args, 'hook install');
    const skipped = targets.filter(t => !present.includes(t));
    if (!present.length) {
      warn(`未发现任何目标编辑器的配置目录（TOOLS_HOME=${TOOLS_HOME}）：${targets.map(t => t.dir).join(' / ')}`);
      return;
    }
    for (const t of present) installOne(t);
    for (const t of skipped) info(`— ${t.name}：跳过（无 ${path.join(TOOLS_HOME, t.dir)}）`);
    return;
  }
  if (sub === 'uninstall') {
    // 卸载同样会改真实编辑器配置：护栏与 install 同口径（KOM_HOME 在临时目录而配置根真实时拒写）
    assertEditorWriteSafe(args, 'hook uninstall');
    for (const t of present) uninstallOne(t);
    for (const t of targets.filter(x => !present.includes(x))) info(`— ${t.name}：跳过（无 ${path.join(TOOLS_HOME, t.dir)}）`);
    return;
  }
  if (sub === 'status' || sub === '') {
    let bad = 0;
    const installed = new Set(presentTargets().map(x => x.id));
    for (const t of targets) {
      if (!installed.has(t.id)) { info(`— ${t.name}：未安装（无配置目录）`); continue; }
      if (statusOne(t).bad) bad++;
    }
    if (bad) process.exitCode = 1;
    return;
  }
  throw userError(`未知子命令 ${sub}；用法：kom hook install|status|uninstall [--target=id]`);
}
