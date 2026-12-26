// wire.mjs — 编辑器指针块：写入 / 卸载 / 存活体检
// 由 scripts/kom.mjs 拆分而来；零依赖，Node 18+。

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';

import { CWD, EDITOR_REGISTRY, GLOBAL_HOME, KOM_END, KOM_HOME_EXPLICIT, KOM_START, SKILL_DIR, TOOLS_HOME, agentsInstructionFile, assertEditorWriteSafe, editorInstalled, escapeRe, envError, exists, info, ok, readForRewrite, readText, realOrNull, realOrResolve, stripComments, warn, writeText } from './base.mjs';
import { editorDirs, editorEntries, editorInstructionFile } from './editors.mjs';
import { holdsLock, lockForCommand } from './lock.mjs';
import { SECTION_BOUNDARY_RE } from './markdown.mjs';
import { HOOK_TARGETS, inspectHookTarget } from './hooks.mjs';
import { findProject, samePath } from './project.mjs';
import { approvedPrefHashes, ensurePrefApprovalsMigrated, ensurePrefBaseline, prefHash } from './prefs.mjs';
import { applyHostChanges } from './host-write.mjs';

// ---------- 指针块（wire）----------

// 无标记或唯一且有序的一对才安全；重复与嵌套都不能猜测用户本意。
function blockState(content) {
  const starts = content.split(KOM_START).length - 1;
  const ends = content.split(KOM_END).length - 1;
  if (!starts && !ends) return 'none';
  return starts === 1 && ends === 1 && content.indexOf(KOM_START) < content.indexOf(KOM_END)
    ? 'valid' : 'broken';
}

// 自动创建文件的标记：unwire 据此安全删除「纯指针文件」，不再靠 rest === '# 文件名' 猜测——
// 用户自己写的同名标题文件不会被误删（Q3-04）。
const AUTO_CREATED_MARK = '<!-- kom:auto-created -->';

// 全局写入护栏（wire / unwire）：实现在 base.mjs 单点，wire / install / hooks 共用同一口径——
// KOM_HOME 指向系统临时目录而编辑器配置根是真实目录时拒写（B21）。

function blockFor(blockLines, eol) {
  return [KOM_START, '<!-- 由 kom wire / kom init 自动维护，请勿在此块内手写内容 -->',
    ...blockLines, KOM_END].join(eol);
}

function upsertBlockText(content, blockLines, newFileHeader) {
  if (content == null) {
    return {
      state: 'created',
      text: (newFileHeader ? `${newFileHeader}\n\n` : '') + `${AUTO_CREATED_MARK}\n\n${blockFor(blockLines, '\n')}\n`,
    };
  }
  if (blockState(content) === 'broken') return { state: 'broken', text: content };
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const block = blockFor(blockLines, eol);
  if (content.includes(KOM_START)) {
    const re = new RegExp(`${escapeRe(KOM_START)}[\\s\\S]*?${escapeRe(KOM_END)}`);
    return { state: 'updated', text: content.replace(re, () => block) };
  }
  const sep = content.trim() ? (content.endsWith('\n') ? eol : eol + eol) : '';
  return { state: 'appended', text: content + sep + block + eol };
}

// 向 markdown 文件 upsert 带标记的指针块；文件不存在时可用 newFileHeader 建新文件
export function upsertBlock(file, blockLines, newFileHeader) {
  const content = readForRewrite(file);
  const next = upsertBlockText(content, blockLines, newFileHeader);
  if (next.state === 'broken') {
    warn(`${file} 存在残缺的 keep-one-memory 标记块，请手工处理后重试`);
    return 'broken';
  }
  if (next.state !== 'updated' || next.text !== content) writeText(file, next.text);
  return next.state;
}

function entryInstalled(entry) {
  // 注册表里的 file 是相对 TOOLS_HOME 的登记值，entry.file 是绝对路径——不能直接字符串比较，
  // 否则 canonical 入口（目录不存在也算已安装）永远匹配不上，setup 首次运行时指针被跳过。
  const registered = EDITOR_REGISTRY.find(e => {
    const file = editorInstructionFile(e);
    return file && samePath(file, entry.file);
  });
  return registered ? editorInstalled(registered) : !!(entry.dir && exists(entry.dir));
}

export function loadEditorEntries() {
  const entries = editorEntries();
  const raw = readText(path.join(GLOBAL_HOME, 'editors.json'));
  if (raw == null) return entries;
  let cfg;
  try {
    cfg = JSON.parse(raw);
  } catch (e) {
    warn(`editors.json 解析失败（${e.message}），本次只用内置入口`);
    return entries;
  }
  for (const e of Array.isArray(cfg?.entries) ? cfg.entries : []) {
    if (!e || typeof e.name !== 'string' || typeof e.file !== 'string' || !e.name.trim() || !e.file.trim()) {
      warn(`editors.json 存在缺少 name/file 的条目，已跳过：${JSON.stringify(e)}`);
      continue;
    }
    const resolve = (p) => path.isAbsolute(p)
      ? path.normalize(p)
      : path.join(TOOLS_HOME, p.replace(/^~(?=[/\\]|$)/, ''));
    const file = resolve(e.file);
    if (entries.some(x => path.resolve(x.file) === path.resolve(file))) continue;
    entries.push({
      name: e.name.trim(),
      file,
      dir: typeof e.dir === 'string' && e.dir.trim() ? resolve(e.dir) : '',
      header: typeof e.header === 'string' && e.header.trim() ? e.header : `# ${path.basename(file)}`,
      custom: true,
    });
  }
  return entries;
}

// 必达偏好内联：指针死链时最关键的偏好仍随指令文件必达（双通道的「必达」不该因通道
// 本身死链而全灭）。选条顺序：任意节带 [必达] 的条目优先，再补「沟通与协作」节条目；
// 去重后总量受 INLINE_TOTAL_MAX 限制（内联是每会话固定注入成本，保持既有 5 条契约）。
// 剥反引号与换行：指针块体检把反引号 span 当路径验存活，内联文本不得携带。
const INLINE_TOTAL_MAX = 5;

export function profileInlinePrefs() {
  const md = readText(path.join(GLOBAL_HOME, 'profile.md'));
  if (!md) return [];
  const allowed = approvedPrefHashes('profile.md');
  const lines = stripComments(md).split(/\r?\n/);
  const out = [];
  const seen = new Set();
  const push = (t) => {
    if (!allowed.has(prefHash(t))) return;
    const cleaned = t.replace(/^- /, '').replace(/`/g, '').replace(/\s+/g, ' ').trim();
    if (!cleaned || seen.has(cleaned)) return;
    seen.add(cleaned);
    out.push(`  - ${cleaned}`);
  };
  // 必达标记优先：跨节收集（上限内），不再只认「沟通与协作」
  for (const line of lines) {
    if (out.length >= INLINE_TOTAL_MAX) break;
    const t = line.trim();
    if (/^- \d{4}-\d{2}-\d{2} · /.test(t) && t.includes('[必达]')) push(t);
  }
  // 再补「沟通与协作」节（去重后），保持既有默认行为
  const start = lines.findIndex(l => /^##\s*沟通与协作/.test(l.trim()));
  if (start !== -1) {
    for (let i = start + 1; i < lines.length && out.length < INLINE_TOTAL_MAX; i++) {
      if (SECTION_BOUNDARY_RE.test(lines[i].trim())) break;
      const t = lines[i].trim();
      if (/^- \d{4}-\d{2}-\d{2} · /.test(t)) push(t);
    }
  }
  return out;
}

// 内联偏好派生版本：wire 写入块内 `kom-inline-ver`，doctor/recall 用它比对
// 「块内复制品」与「当前 profile 派生值」。复制品不比对就一定会漂移（铁律 8 的唯一例外，必须有闸）。
function inlinePrefsVer(prefs) {
  return createHash('md5').update(prefs.join('\n'), 'utf8').digest('hex').slice(0, 10);
}

// 内联偏好对账：stale = 版本不一致；legacy = 缺版本标记（旧格式）；
// extra = profile 已无可内联项但块内仍有旧内联。只报告，不自动改写（写权归 wire）。
export function inlinePrefProblems(entries = loadEditorEntries()) {
  const problems = [];
  const current = profileInlinePrefs();
  const ver = current.length ? inlinePrefsVer(current) : '';
  for (const e of entries) {
    if (!exists(e.file)) continue;
    const content = readText(e.file) || '';
    const m = content.match(new RegExp(`${escapeRe(KOM_START)}([\\s\\S]*?)${escapeRe(KOM_END)}`));
    if (!m) continue;
    const block = m[1];
    const declared = block.match(/kom-inline-ver:([0-9a-f]+)/);
    const inlineCount = block.split(/\r?\n/).filter(l => /^\s{2}- /.test(l)).length;
    if (!ver) {
      if (declared || inlineCount) problems.push({ editor: e.name, file: e.file, kind: 'extra' });
      continue;
    }
    if (!declared) { problems.push({ editor: e.name, file: e.file, kind: 'legacy' }); continue; }
    if (declared[1] !== ver) problems.push({ editor: e.name, file: e.file, kind: 'stale' });
  }
  return problems;
}

// 指针块所在宿主是否已装 SessionStart hook：装了则开场清单由宿主跑 kom boot 注入，
// 再让代理手动跑 recall 是把同一份只读清单注入两次（实测每场多 ~3.8KB）。
// 只认 SessionStart 的 ok 态——待修复/路径失效的 hook 注入不了清单，必须保留手动入口。
function pointerHookStartInstalled(entry) {
  if (!entry?.dir) return false;
  const reg = EDITOR_REGISTRY.find(r => r.hook
    && editorDirs(r).some(d => samePath(d, entry.dir)));
  if (!reg) return false;
  const t = HOOK_TARGETS.find(x => x.id === reg.hook);
  if (!t) return false;
  try { return inspectHookTarget(t, true).start?.state === 'ok'; }
  catch { return false; }
}

function pointerBlockLines(entry, cliDir = SKILL_DIR) {
  const home = GLOBAL_HOME.split(path.sep).join('/');
  const komCli = path.join(cliDir, 'scripts', 'kom.mjs').split(path.sep).join('/');
  // 单引号避免 PowerShell/POSIX 对路径中的 $ 等字符求值；按本机 shell 转义单引号。
  const quotedCli = "'" + komCli.replace(/'/g, process.platform === 'win32' ? "''" : "'\"'\"'") + "'";
  const inline = profileInlinePrefs();
  // 两种文案都必须保留 `node <脚本> recall` 反引号形态：inspectPointerEntry 靠它提取脚本路径验存活。
  const recallLine = pointerHookStartInstalled(entry)
    ? `- 宿主 SessionStart hook 已在开场注入记忆清单（kom boot），不必手动跑；清单缺失、或要补 git 现场与记忆层指纹（读侧过期/并行写入的对账依据）时才跑 \`node ${quotedCli} recall\`。`
    : `- 有 Node 时先跑一次 \`node ${quotedCli} recall\`：比盲读文件多 git 现场、进度接力棒清单与记忆层指纹（读侧过期/并行写入的对账依据）。`;
  return [
    `- 每次会话开始，先读全局记忆（存在才读）：\`${home}/profile.md\` 与 \`${home}/coding-style.md\`，遵循其中的用户偏好与编码习惯。`,
    ...(inline.length
      ? [
        '- 以下偏好内联自全局 profile「沟通与协作」与 [必达] 条目（指针失效时仍然必达；全文以指针目标为准，kom wire 重跑刷新）：',
        `  <!-- kom-inline-ver:${inlinePrefsVer(inline)} -->`,
        ...inline,
      ]
      : []),
    recallLine,
    // 检索引导必须进常驻块：只写在 recall 输出里，没装钩子/没跑 recall 的会话看不到这个能力。
    `- 查具体条目（历史决策 / 术语 / 日志细节）先跑 \`node ${quotedCli} search <关键词…>\`：条目级检索、带 id，比盲读文件快；不确定记忆里有没有时也用。`,
    // 指针块必须把「读」和「写」写成一对：只告诉 agent 开场读，记忆会只读不写、水位永远停在旧位置。
    // 换防新默认也要在这里露一面：入口瘦身时这句话被删过一次，结果代理不知道旧焦点会离开接力棒。
    `- 收尾要写（任务完成 / 会话将结束 / 用户说“先到这”）：\`node ${quotedCli} log "<摘要>" --focus "<下一步>"\` 把结论与进度落盘；纯换焦点用 \`node ${quotedCli} focus "<焦点>"\`（旧焦点没做完加 \`--keep-old\` 留在「下一步」），知识类用 \`--note\`。`,
    // 代批是替用户按「同意」：什么算同意、代批了什么，都必须回到用户眼前。
    `- 跨项目偏好：识别到后先 \`node ${quotedCli} pref "<结论>"\` 入待审队列，向用户逐条复述并请求确认；用户明确表示同意后才代批：\`node ${quotedCli} pref --approve <编号> --confirm "<用户确认原话>"\`（没问过或只回“嗯”不算同意）。recall / status 输出里的「待审全局偏好」「对话确认代批」两行必须原样转给用户；用户过目认可这条代批后执行 \`node ${quotedCli} pref --ack <编号>\`（之后不再提示）；用户不认可的，请其本人在终端运行 \`node ${quotedCli} pref --revoke <编号>\`。`,
  ];
}

export function pointerWritePlan(entry, cliDir = SKILL_DIR) {
  const before = readForRewrite(entry.file);
  const next = upsertBlockText(before, pointerBlockLines(entry, cliDir), entry.header || `# ${path.basename(entry.file)}`);
  return { file: entry.file, before, after: next.text, state: next.state, changed: next.state !== 'broken' && before !== next.text };
}

// 指针块里记的脚本路径（`node <path> recall`）：doctor / wire 自检共用一份解析。
// 指针块没有 recall 行或格式不可识别时返回 null——那属于「块不存在/旧版」，由正常写入路径处理。
function pointerScriptPath(content) {
  const m = (content || '').match(new RegExp(`${escapeRe(KOM_START)}([\\s\\S]*?)${escapeRe(KOM_END)}`));
  const block = m ? m[1] : '';
  const pm = block.match(/`node (.+?) recall`/);
  if (!pm) return null;
  let scriptPath = pm[1];
  if (scriptPath.startsWith("'") && scriptPath.endsWith("'")) {
    scriptPath = scriptPath.slice(1, -1).split(process.platform === 'win32' ? "''" : "'\"'\"'").join("'");
  } else if (scriptPath.startsWith('"') && scriptPath.endsWith('"')) {
    scriptPath = scriptPath.slice(1, -1);
  }
  return scriptPath;
}

// 指针块脚本路径与「当前运行入口」不一致的入口清单。
// 静默改写会让「指针指向哪份代码」不可审计——所以 wire 默认只报不改，要改必须显式 --rewrite。
// 路径已失效（悬空/不存在）不算「指向别处」：那是死指针，由正常写入路径修。
function pointerScriptMismatches(cliDir = SKILL_DIR) {
  const cliReal = realOrResolve(path.join(cliDir, 'scripts', 'kom.mjs'));
  const out = [];
  for (const e of loadEditorEntries()) {
    // 继承型入口的块会被 wire 摘除，不参与「指向旧副本」的阻塞判定；
    // 否则旧安装一跑 wire 就被错配拦下，去重永远到不了。
    if (e.instructionsViaAgents && !e.canonical) continue;
    if (!exists(e.file)) continue;
    const content = readText(e.file) || '';
    const scriptPath = pointerScriptPath(content);
    if (!scriptPath) continue;
    const actual = realOrNull(scriptPath);
    if (!actual) continue;
    if (!samePath(actual, cliReal)) out.push({ editor: e.name, file: e.file, from: actual, to: cliReal });
  }
  return out;
}

// R7-15：editors.json 自定义条目的落点核验——file 解析后既不在编辑器配置根（TOOLS_HOME）、
// 也不在 KOM_HOME 内，即视为越界落点。允许用户明示的任意路径（wire 照写），但 wire 输出与
// console 变更预演必须点名，避免静默写到登记面之外的路径。
export function customTargetOutsideRoots(entry) {
  if (!entry?.custom || !entry.file) return false;
  const inside = (root) => {
    const r = path.resolve(root);
    const f = path.resolve(entry.file);
    return f === r || f.startsWith(`${r}${path.sep}`);
  };
  return !inside(TOOLS_HOME) && !inside(GLOBAL_HOME);
}

export function wireGlobal(args = {}, opts = {}) {
  // 指针写入是跨编辑器共享的接入状态：串行化，避免并发 wire 把同一块写成半套/互相覆盖。
  // 锁必须随函数释放：install --hook 在同一进程里接着装钩子，靠退出钩子兜底会撞自己的锁。
  const lock = lockForCommand(GLOBAL_HOME, 'wire');
  try {
    return wireGlobalLocked(args, opts);
  } finally {
    lock.release();
  }
}

function wireGlobalLocked(args = {}, opts = {}) {
  // 护栏（P0 事故回归）：KOM_HOME 指向系统临时目录而编辑器配置根是真实目录时——多半是把
  // 测试环境变量带进了真实 shell——写入会把真实编辑器指针指向临时目录，指针文件随后被清理
  // 就成死链、必达通道静默断链。沙箱自测两边都在临时目录下不受影响；确要越线加 --force
  assertEditorWriteSafe(args, 'wire');
  // 指针块里的脚本路径指向别处时，默认**报错不改写**：静默改写会让「指针指向哪份代码」
  // 不可审计（UG-05）。要改必须显式 --rewrite；init/install 这类显式接入动作自带改写意图。
  const cliDir = opts.cliDir || SKILL_DIR;
  const rewrite = opts.rewrite === true || !!(args.flags && args.flags.rewrite);
  ensurePrefBaseline();
  // 审批回执迁移不依赖是否有可写指针目标：旧安装第一次跑 wire 就该把 local 证明并入根文件，
  // 否则 B 机同步到根文件之前，A 机的审批仍只在本机可见（CR-015）。
  ensurePrefApprovalsMigrated();
  if (KOM_HOME_EXPLICIT) {
    const targets = loadEditorEntries()
      .filter(e => !(e.instructionsViaAgents && !e.canonical))
      .filter(e => exists(e.file) || entryInstalled(e))
      .map(e => e.file);
    info(`KOM_HOME 已显式指定：${GLOBAL_HOME}（默认 ${path.join(os.homedir(), '.keep-one-memory')}）`);
    info(`本次指针写入目标：${targets.length ? targets.join('、') : '（无已安装编辑器）'}`);
  }
  if (!exists(GLOBAL_HOME)) {
    warn(`全局记忆尚未初始化（${GLOBAL_HOME}），先跑 kom init --global；指针仍会写入`);
  }
  const mismatches = pointerScriptMismatches(cliDir);
  if (mismatches.length && !rewrite) {
    warn(`指针块脚本指向的不是当前运行入口（${mismatches.length} 个入口）——本次未写入：`);
    for (const m of mismatches) warn(`  ${m.editor}：${m.from} → 应为 ${m.to}`);
    info('确认改写：kom wire --rewrite（静默改写会让「指针指向哪份代码」不可审计）');
    process.exitCode = 1;
    return;
  }
  let wired = 0;
  const skipped = [];
  const broken = [];
  const outside = [];
  const changes = [];
  const planned = [];
  const inherited = [];
  for (const e of loadEditorEntries()) {
    // 宿主内核自己会读 ~/.agents/AGENTS.md：再写一份就是同一段指令注入两次。
    // 这里只维护通用入口；遗留的宿主块在下面统一摘除（通用块有效时才摘）。
    if (e.instructionsViaAgents && !e.canonical) { inherited.push(e); continue; }
    const installed = entryInstalled(e);
    if (!exists(e.file) && !installed) {
      skipped.push(e.name);
      continue;
    }
    if (customTargetOutsideRoots(e)) {
      // 用户在 editors.json 明示的路径照写，但必须点名——静默写登记面之外才是问题
      warn(`自定义入口 ${e.name} 的落点在已登记编辑器目录之外：${e.file}（editors.json 明示的路径，本次照写）`);
      outside.push(e.name);
    }
    const plan = pointerWritePlan(e, cliDir);
    if (plan.state === 'broken') { broken.push(e.name); continue; }
    wired++;
    planned.push({ name: e.name, file: e.file, state: plan.state, changed: plan.changed });
    if (plan.changed) changes.push({ type: 'file-write', target: e.file, before: plan.before, after: plan.after });
  }
  if (changes.length) applyHostChanges(changes, { plans: planned.map(p => p.name), label: 'wire' });
  for (const plan of planned) {
    if (plan.state === 'created') ok(`${plan.name} 已创建 ${path.basename(plan.file)} 并写入指针`);
    else ok(`${plan.name} 指针已${plan.state === 'updated' ? '更新' : '写入'}：${plan.file}`);
  }
  // 继承型入口去重：通用块有效后，宿主自己那份 kom 块就是同一段指令的第二份注入。
  // 只删 kom 标记块（文件里其他内容原样保留）；通用块没写成就一律不动，避免拆掉唯一一份。
  const genericEntry = loadEditorEntries().find(e => e.canonical);
  const genericOk = !!genericEntry && exists(genericEntry.file)
    && blockState(readText(genericEntry.file) || '') === 'valid';
  for (const e of inherited) {
    if (!exists(e.file)) continue;
    const before = readForRewrite(e.file);
    const state = before == null ? 'none' : blockState(before);
    if (state === 'none') continue;
    if (state === 'broken') { warn(`${e.name}：${e.file} 存在残缺的 kom 标记块，未去重 → 手工修复后重跑 kom wire`); continue; }
    if (!genericOk) { info(`${e.name}：通用入口尚未就绪，保留现有指针块（重跑 kom wire 会再试去重）`); continue; }
    const next = removeBlockText(e.file, before);
    // 每项去重写单独走宿主事务（有备份、可回滚、应用后复核），不再裸 rm/writeText；
    // 写成功即回显，保持原有输出顺序与失败时「已写项已报、未写项不报」语义。
    // 不与上方指针写合并同一事务（豁免）：通用入口是否就绪取决于指针写已落盘（genericOk 读盘判定），
    // 合并需要重排「指针写 → 通用块确认 → 去重」的顺序。
    if (next.state !== 'deleted' && next.state !== 'removed') continue;
    const change = next.state === 'deleted'
      ? { type: 'file-delete', target: e.file, before, after: null }
      : { type: 'file-write', target: e.file, before, after: next.text };
    applyHostChanges([change], { plans: ['wire-dedup'], label: 'wire' });
    ok(next.state === 'deleted'
      ? `${e.name}：已删除仅含指针的 ${path.basename(e.file)}（改由 ~/.agents 提供）`
      : `${e.name}：已移除重复指针块（全局指令由 ~/.agents/AGENTS.md 提供）`);
  }
  for (const name of skipped) info(`跳过 ${name}（未安装）`);
  if (broken.length) {
    warn(`${broken.length} 个编辑器入口存在残缺的 keep-one-memory 标记块，本次未写入：${broken.join('、')} → 手工修复后重跑 kom wire`);
    process.exitCode = 1;
  }
  if (wired === 0) {
    if (broken.length) warn(`本次未写入任何入口（${broken.length} 个残缺、${skipped.length} 个未安装）`);
    else warn('未发现任何已安装编辑器的指令文件，本次没有写入');
    // 提示清单从注册表派生：写死字符串在加了新宿主（Qoder CN / Kimi Code / 通用 .agents）后
    // 会漏报，wired===0 时把人指向一份过期的入口名单。
    const known = editorEntries().map((e) => {
      const rel = path.relative(TOOLS_HOME, e.file);
      const shown = rel.startsWith('..') || path.isAbsolute(rel)
        ? e.file.split(path.sep).join('/')
        : `~/${rel.split(path.sep).join('/')}`;
      return shown;
    });
    info(`支持的入口：${known.join('、')}`);
    info('安装任意一个后重跑 kom wire');
  } else {
    info(`本次共写入 ${wired} 个入口${broken.length ? `；另有 ${broken.length} 个残缺入口未写入` : ''}`);
  }
}

// 指针块内容体检（doctor 与 recall 共用）：剥掉 recall 命令 span 后，剩余反引号 span 一律当
// 记忆文件路径验存活。P0 事故形态（KOM_HOME 带进临时目录把编辑器指针全部写死链）当时 doctor
// 只验脚本路径照常绿灯，memory 路径死链探测不到——两个必经点都要查
function pointerMemoryPathProblems(entry) {
  const problems = [];
  if (!exists(entry.file)) return problems;
  const content = readText(entry.file) || '';
  const m = content.match(new RegExp(`${escapeRe(KOM_START)}([\\s\\S]*?)${escapeRe(KOM_END)}`));
  if (!m) return problems;
  const rest = m[1].replace(/`node [^`\n]*kom\.mjs[^`\n]*`/g, '');
  for (const mm of rest.matchAll(/`([^`\n]+)`/g)) {
    const p = mm[1].trim();
    if (p && !p.startsWith('-') && !exists(p)) problems.push({ editor: entry.name, path: p });
  }
  return problems;
}

export function pointerPathProblems(entries = loadEditorEntries()) {
  return entries.flatMap(pointerMemoryPathProblems);
}

export function inspectPointerEntry(entry, installed = true) {
  const pathLabel = entry.file;
  if (!installed) return { tone: '', label: '未安装', detail: '未检测到宿主配置目录', path: pathLabel };
  if (!entry.file) return { tone: 'info', label: '按需加载', detail: '没有已知全局指令入口', path: '无' };
  // 内核自己会读 ~/.agents/AGENTS.md：这里报的是通用入口的状态，而不是宿主自己那份
  // （那份只可能是旧安装遗留，wire 会摘掉）。
  if (entry.instructionsViaAgents && !entry.canonical) {
    const generic = { ...entry, file: agentsInstructionFile(), canonical: true, instructionsViaAgents: true };
    const state = inspectPointerEntry(generic, true);
    if (state.tone === 'ok') {
      return { tone: 'ok', label: '经 .agents 覆盖', detail: '全局指令由通用入口提供（内核会读 ~/.agents/AGENTS.md）', path: generic.file };
    }
    return { ...state, label: state.label === '待写入' ? '待写入 .agents' : state.label, detail: `通用入口：${state.detail}`, path: generic.file };
  }
  if (!exists(entry.file)) return { tone: 'warn', label: '待写入', detail: '宿主已安装，但指令文件尚未创建', path: pathLabel };
  const content = readText(entry.file);
  if (content == null) return { tone: 'bad', label: '不可读', detail: '指令文件读取失败', path: pathLabel };
  const state = blockState(content);
  if (state === 'broken') return { tone: 'bad', label: '标记损坏', detail: 'keep-one-memory 标记块不完整，需手工修复', path: pathLabel };
  if (state === 'none') return { tone: 'warn', label: '待写入', detail: '指令文件中没有 kom 指针块', path: pathLabel };
  const m = content.match(new RegExp(`${escapeRe(KOM_START)}([\\s\\S]*?)${escapeRe(KOM_END)}`));
  const block = m ? m[1] : '';
  if (!block.includes('recall')) return { tone: 'warn', label: '版本过期', detail: '指针块缺 recall 入口', path: pathLabel };
  const pm = block.match(/`node (.+?) recall`/);
  if (!pm) return { tone: 'bad', label: '命令不可识别', detail: 'recall 命令行格式无法识别', path: pathLabel };
  let scriptPath = pm[1];
  if (scriptPath.startsWith("'") && scriptPath.endsWith("'")) {
    scriptPath = scriptPath.slice(1, -1).split(process.platform === 'win32' ? "''" : "'\"'\"'").join("'");
  } else if (scriptPath.startsWith('"') && scriptPath.endsWith('"')) {
    scriptPath = scriptPath.slice(1, -1);
  }
  const actual = realOrNull(scriptPath);
  // npx 缓存会被回收：指向 _npx 的指针当下能跑、过几天静默断链，必须当场点名。
  // 先按原始文本判，缓存已被清掉时 realOrNull 为 null，不能落进泛化的「路径失效」。
  if (/[\\/]_npx[\\/]/i.test(scriptPath)) {
    return { tone: 'bad', label: '指向 npx 缓存', detail: `recall 脚本在会被清理的 npx 缓存：${scriptPath}（用 npx 安装器重装到 ~/.agents/skills）`, path: pathLabel };
  }
  if (!actual) return { tone: 'bad', label: '路径失效', detail: `recall 脚本不存在：${scriptPath}`, path: pathLabel };
  const expected = path.join(SKILL_DIR, 'scripts', 'kom.mjs');
  const same = process.platform === 'win32'
    ? actual.toLowerCase() === expected.toLowerCase()
    : actual === expected;
  if (!same) return { tone: 'bad', label: '指向旧副本', detail: `recall 脚本指向 ${actual}`, path: pathLabel };
  const memProblems = pointerMemoryPathProblems(entry);
  if (memProblems.length) return { tone: 'bad', label: '记忆路径失效', detail: memProblems.map(p => p.path).join('、'), path: pathLabel };
  const inline = inlinePrefProblems().find(p => p.file === entry.file);
  if (inline) return { tone: 'warn', label: '内联偏好过期', detail: '重新写入指针以刷新 profile 派生值', path: pathLabel };
  return { tone: 'ok', label: '有效', detail: 'recall / search / log 三条入口齐全', path: pathLabel };
}

export function wireProjectAgents(root, memDir) {
  if (!holdsLock(memDir)) lockForCommand(memDir, 'wire-project');
  const rel = path.relative(root, memDir).split(path.sep).join('/') || '.';
  const lines = [
    `- 项目记忆（开工先读）：\`${rel}/INDEX.md\`（定位 / 常用命令 / 术语）与 \`${rel}/open-loops.md\`（进度接力棒，接着上次干）。`,
    `- 涉及代码风格或架构取舍时先检索，再按需读对应条目（\`${rel}/conventions.md\` / \`${rel}/decisions.md\`）。`,
    // 通用操作（recall / search / log 的完整用法、脚本路径）由全局指令块承担。
    // 项目块只留「项目入口 + 收尾」：同时加载全局与项目指令的宿主（DSH 0.3+）不会把同一段注入两次；
    // 项目文件随 git 走，对没读全局的宿主仍有入口与收尾提醒。
    `- 收尾要写（任务完成 / 会话将结束）：\`kom log "<摘要>" --focus "<下一步>"\`（或 \`kom focus "<焦点>"\`）更新 \`${rel}/open-loops.md\` 与当日 \`${rel}/log/\`；检索用 \`kom search\`，脚本路径见本机全局指令块。`,
  ];
  const file = path.join(root, 'AGENTS.md');
  const st = upsertBlock(file, lines, '# AGENTS.md');
  if (st === 'broken') {
    warn(`${path.basename(file)} 存在残缺的 keep-one-memory 标记块，项目指针未写入 → 手工修复后重跑 kom init`);
    return false;
  }
  if (st === 'created') ok(`已创建 ${path.basename(file)} 并写入项目记忆指针`);
  else if (st === 'updated') ok(`已更新 ${path.basename(file)} 中的项目记忆指针`);
  else if (st === 'appended') ok(`已在 ${path.basename(file)} 追加项目记忆指针`);
  return true;
}

// harvest 候选区与个人笔记放 <memDir>/local/，默认不进 git（候选区是待提炼原文，
// 可能在 agent 提炼前就带着不该入库的内容）。机械状态文件（写者登记、批次指针）同样不入库。
// 仓库有 .gitignore 就自动补行，没有则提示。
// .gitignore 排除行单点：wire 写入与 doctor 体检必须认同一份清单。
// 末项 `.*.tmp-*` 覆盖原子写的同目录残留（进程在 write 与 rename 之间被杀时留下
// `.<文件名>.tmp-<pid>-<seq>`；点在开头不等于 git 忽略，F-19/CR-3）。
export function localIgnoreEntries(rel) {
  return [
    `${rel}/local/`,
    `${rel}/.kom-writer.json`,
    `${rel}/.kom-lastver.json`,
    `${rel}/batches/.current`,
    '.*.tmp-*',
  ];
}

export function ensureLocalIgnored(root, memDir) {
  const rel = path.relative(root, memDir).split(path.sep).join('/') || '.';
  const gitignore = path.join(root, '.gitignore');
  const entries = localIgnoreEntries(rel);
  if (!exists(gitignore)) {
    // 仓库没有 .gitignore → 直接创建（审计 D3：只提示会让「init 自动写 .gitignore」的文档承诺落空）
    writeText(gitignore, `${entries.join('\n')}\n`);
    ok(`已创建 .gitignore 并排除：${entries.join('、')}`);
    return;
  }
  const cur = readForRewrite(gitignore) || '';
  const have = new Set(cur.split(/\r?\n/).map(l => l.trim()));
  const missing = entries.filter(e => !have.has(e));
  if (!missing.length) return;
  const prefix = cur && !cur.endsWith('\n') ? '\n' : '';
  writeText(gitignore, `${cur}${prefix}${missing.join('\n')}\n`);
  info(`已在 .gitignore 排除：${missing.join('、')}`);
}

// 分支并发的机械合并面：日志是追加型文件，两条分支各追加几行时 git 文本合并必冲突——
// merge=union 保双方行去冲突标记（行序可能交错，agent 合并后顺手理平）。写 <memDir>/.gitattributes
// 只盖记忆目录、随仓库提交才对合并生效；已存在则只补缺行，幂等。
// 只认 log/*.md：open-loops（状态，择新）与 decisions 等（知识，AI 起草 union）保持人工对账
export function ensureMemoryGitAttributes(root, memDir) {
  const file = path.join(memDir, '.gitattributes');
  const line = 'log/*.md merge=union';
  const cur = readForRewrite(file);
  if (cur != null && cur.split(/\r?\n/).some(l => l.trim() === line)) return;
  if (cur == null) {
    writeText(file, `# kom：追加型日志在分支并发合并时机械 union（保双方行；行序交错由 agent 顺手理平），其余记忆文件冲突仍按 sync-guide「分支并发」人工对账\n${line}\n`);
  } else {
    writeText(file, `${cur}${cur.endsWith('\n') ? '' : '\n'}${line}\n`);
  }
  info(`已写 ${path.relative(root, file) || file}：log/*.md 合并冲突时 union（分支并发，随仓库提交后生效）`);
}

// 从 markdown 文件移除 kom 标记块（unwire 的核心）。若移除后只剩标题行/空白
// （说明整个文件是 wire 自动创建的），直接删文件，恢复 wire 前状态
function removeBlockText(file, content) {
  if (content == null) return { state: 'absent', text: null };
  if (blockState(content) === 'none') return { state: 'none', text: content };
  if (blockState(content) === 'broken') return { state: 'broken', text: content };
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const re = new RegExp(`(?:\\r?\\n)?${escapeRe(KOM_START)}[\\s\\S]*?${escapeRe(KOM_END)}`);
  const autoCreated = content.includes(AUTO_CREATED_MARK);
  const rest = content.replace(re, '').replace(AUTO_CREATED_MARK, '')
    .replace(/(?:\r?\n){3,}/g, eol + eol).trim();
  if (!rest || (autoCreated && rest === `# ${path.basename(file)}`)) {
    return { state: 'deleted', text: null };
  }
  return { state: 'removed', text: `${rest}${eol}` };
}

export function pointerRemovalPlan(entry) {
  const before = readForRewrite(entry.file);
  const next = removeBlockText(entry.file, before);
  return { file: entry.file, before, after: next.text, state: next.state, changed: before !== next.text };
}

export function removeBlock(file) {
  const content = readText(file);
  const next = removeBlockText(file, content);
  if (next.state === 'broken') {
    warn(`${file} 存在残缺的 keep-one-memory 标记块，请手工处理后重试`);
    return 'broken';
  }
  if (next.state === 'deleted') {
    fs.rmSync(file, { force: true });
    return 'deleted';
  }
  if (next.state === 'removed') writeText(file, next.text);
  return next.state;
}

// kom unwire：卸载指针块（wire 的逆操作）。默认全局层；--project 卸项目层。
// 只拆指针，不删记忆数据——数据在 KOM_HOME / .keep-memory，重新接入跑 wire / init
export function cmdUnwire(args) {
  if (args.flags.project) {
    const proj = findProject(CWD);
    if (!proj) throw envError('未找到项目记忆，没有可卸载的项目指针');
    lockForCommand(proj.memDir, 'unwire --project');
    const file = path.join(proj.root, 'AGENTS.md');
    const st = removeBlock(file);
    if (st === 'deleted') ok(`已删除仅含指针的 ${path.basename(file)}（init 自动创建的）`);
    else if (st === 'removed') ok(`已移除项目指针块，其余内容保留：${file}`);
    else if (st === 'none' || st === 'absent') info(`${file} 中没有 keep-one-memory 指针块`);
    else if (st === 'broken') process.exitCode = 1;
    info('项目记忆数据未删除（.keep-memory/）；重新接入跑 kom init');
    return;
  }
  assertEditorWriteSafe(args, 'unwire');
  // 与 wire 共用全局写锁：两者都读改写同一批编辑器指令文件，unwire 不能裸写（B-08）
  lockForCommand(GLOBAL_HOME, 'unwire');
  let touched = 0;
  let broken = 0;
  for (const e of loadEditorEntries()) {
    if (!exists(e.file)) continue;
    const st = removeBlock(e.file);
    if (st === 'deleted') { ok(`${e.name}：已删除仅含指针的 ${e.file}（wire 自动创建的）`); touched++; }
    else if (st === 'removed') { ok(`${e.name}：已移除指针块，其余内容保留：${e.file}`); touched++; }
    else if (st === 'broken') broken++;
  }
  if (broken) {
    warn(`${broken} 个入口存在残缺的 keep-one-memory 标记块，本次未卸载（见上）`);
    process.exitCode = 1;
  }
  if (!touched && !broken) info('各编辑器指令文件中没有 keep-one-memory 指针块');
  else if (touched) info(`已从 ${touched} 个入口卸载指针；全局记忆数据未删除（KOM_HOME），重新接入跑 kom wire`);
  info('卸载项目层指针请加 --project');
}
