// doctor.mjs — 部署与健康体检
// 由 scripts/kom.mjs 拆分而来；零依赖，Node 18+。

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

import { CWD, EDITOR_REGISTRY, GLOBAL_FILES, GLOBAL_HOME, KOM_END, KOM_START, SKILL_DIR, TOOLS_HOME, daysBetween, escapeRe, exists, info, ok, readText, todayStr, warn } from './base.mjs';
import { batchFileInFlight } from './batch-state.mjs';
import { fenceStates } from './markdown.mjs';
import { findOrphanMemDir, findProject, samePath, shadowedMemDirs } from './project.mjs';
import { inlinePrefProblems, loadEditorEntries, pointerPathProblems } from './wire.mjs';
import { cmdDoctorTeam } from './team.mjs';

// ---------- 体检（doctor）—— 部署新鲜度与健康检查 ----------

// 项目层 Markdown 内联链接死链盘点：`[文本](目标)` 且目标解析后不存在。
// 跳过外链（scheme:）、纯锚点（#开头）、围栏内行；`file.md#锚` 剥锚后查文件。
// 图片链接 `![…](…)` 同样命中正则，一并检查。目标做 URL 解码与 <…> 剥壳后查存在性
// （VS Code 等「复制 Markdown 链接」会生成编码/尖括号形式，按字面查会误报死链——F-18），
// 除此之外不做启发式，不联网。
export function deadLocalLinks(memDir, files) {
  const out = [];
  for (const f of files) {
    const p = path.join(memDir, f);
    const md = readText(p);
    if (md == null) continue;
    const lines = md.split(/\r?\n/);
    const fence = fenceStates(lines);
    lines.forEach((line, i) => {
      if (fence[i]) return;
      for (const m of line.matchAll(/\[[^\]\n]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
        const raw = m[1];
        if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^[a-z]:[\\/]/i.test(raw)) continue; // 外链（盘符路径除外）
        if (raw.startsWith('#')) continue; // 纯锚点
        let decoded = raw.replace(/^</, '').replace(/>$/, '');
        try { decoded = decodeURIComponent(decoded); } catch { /* 坏编码按字面查 */ }
        const target = decoded.split('#')[0];
        if (!target) continue;
        if (!exists(path.resolve(path.dirname(p), target))) {
          out.push({ file: f, line: i + 1, target: raw });
        }
      }
    });
  }
  return out;
}

// 技能安装位置（从编辑器注册表单点派生）：有 skillSub 的条目才做安装检查。
// 对象数组而非扁平三元组：扁平数组靠下标三元组对齐（i/i+1/i+2），增删任一项就整体错位且不报错。
export const SKILL_INSTALL_DIRS = EDITOR_REGISTRY.filter(e => e.skillSub)
  .map(e => ({ name: e.name, dir: e.dir, sub: e.skillSub }));

// 已知指令文件名：注册表里出现过的文件名 + 项目内常见契约名。
// 未注册检测只认这些特征，不按目录名硬编码——新增编辑器不需要先改探测表。
const KNOWN_INSTRUCTION_FILES = [...new Set([
  ...EDITOR_REGISTRY.filter(e => e.file).map(e => path.basename(e.file)),
  'AGENTS.md', 'CLAUDE.md', 'GEMINI.md', 'QWEN.md',
])];

// 未注册的编辑器配置目录：扫 TOOLS_HOME 的点目录与 .config 一层，发现「像编辑器配置」
// 但不在注册表里的目录，只提示（不计体检失败）——接入新编辑器可以走 editors.json，不必改代码。
// extraDirs = editors.json 自定义条目已解析的配置目录（自定义注册同样算「已注册」）。
export function discoverUnregisteredEditors(toolsHome, extraDirs = []) {
  const out = [];
  const registered = new Set([
    ...EDITOR_REGISTRY.map(e => path.resolve(toolsHome, e.dir)),
    ...extraDirs.map(d => path.resolve(d)),
  ]);
  const candidates = [];
  try {
    for (const e of fs.readdirSync(toolsHome, { withFileTypes: true })) {
      if (e.isDirectory() && e.name.startsWith('.')) candidates.push(path.join(toolsHome, e.name));
    }
  } catch { return out; }
  try {
    const cfg = path.join(toolsHome, '.config');
    for (const e of fs.readdirSync(cfg, { withFileTypes: true })) {
      if (e.isDirectory()) candidates.push(path.join(cfg, e.name));
    }
  } catch { /* 无 .config：只有点目录候选 */ }
  for (const dir of candidates) {
    if (registered.has(path.resolve(dir))) continue;
    const hit = KNOWN_INSTRUCTION_FILES.find(f => exists(path.join(dir, f)));
    const hasSkill = exists(path.join(dir, 'skills', 'keep-one-memory'));
    if (hit || hasSkill) out.push({ dir, via: hit ? `含 ${hit}` : '含 skills/keep-one-memory' });
  }
  return out;
}

// 目录清单：相对路径 → 内容哈希。doctor 用它做交付物比对——只比 kom.mjs 单文件
// 测不到 SKILL.md / references / templates 的拷贝漂移（反馈#6①）。
// 只收交付物：docs/、README、.gitignore 等仓库文件不是 skill 运行时内容，
// 把它们算进差异会让每次新增文档都变成「安装已过期」的误报。
const DELIVERABLE_DIRS = new Set(['scripts', 'references', 'templates']);
const DELIVERABLE_FILE_RE = /^(?:SKILL\.md|scripts\/.+\.mjs|references\/.+\.md|templates\/.+)$/;
export function isDeliverable(rel) {
  return DELIVERABLE_FILE_RE.test(rel);
}
export function dirManifest(root) {
  const man = new Map();
  // 不可读的交付物必须显式上报（Q1-01）：静默漏计会让「拷贝过期 / 多余」的比对结果失真，
  // 也会把「读不到」伪装成「内容一致」。调用方按 issues 计入体检失败。
  const unreadable = [];
  const walk = (dir, rel) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      const p = path.join(dir, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!rel && !DELIVERABLE_DIRS.has(e.name)) continue;
        walk(p, r);
      } else if (e.isFile()) {
        if (!isDeliverable(r)) continue;
        const c = readText(p);
        if (c == null) { unreadable.push(r); continue; }
        man.set(r, createHash('md5').update(c).digest('hex').slice(0, 12));
      }
    }
  };
  walk(root, '');
  return { man, unreadable };
}

export function cmdDoctor(args = {}) {
  // 团队面独立成一条体检线：它只看 git 协作卫生（个人层入库 / 点文件 / 冲突 / owners），
  // 与部署新鲜度是两回事——混在默认输出里会被当噪音跳过。
  if (args.flags && args.flags.team) { cmdDoctorTeam(); return; }
  let issues = 0;
  const bad = (m) => { warn(m); issues++; };
  console.log('kom doctor — 部署与健康体检');

  // 1) 部署新鲜度：junction 即时生效；普通拷贝整目录逐文件比对，过期即报（「写了但没生效」类事故的探测器）
  const self = (() => { try { return fs.realpathSync(SKILL_DIR); } catch { return SKILL_DIR; } })();
  const selfScan = dirManifest(SKILL_DIR);
  const selfManifest = selfScan.man;
  if (selfScan.unreadable.length) {
    bad(`本体（${SKILL_DIR}）有 ${selfScan.unreadable.length} 个交付物无法校验（读取失败）：${selfScan.unreadable.slice(0, 4).join('、')}`);
  }
  for (const e of SKILL_INSTALL_DIRS) {
    const inst = path.join(TOOLS_HOME, e.dir, e.sub, 'keep-one-memory');
    if (!exists(inst)) continue;
    let real = null;
    try { real = fs.realpathSync(inst); } catch { /* keep null */ }
    if (real && samePath(real, self)) {
      ok(`${e.name}：junction/本体 → 仓库内容即时生效`);
      continue;
    }
    const copyScan = dirManifest(inst);
    const copyMan = copyScan.man;
    if (copyScan.unreadable.length) {
      bad(`${e.name}：${inst} 有 ${copyScan.unreadable.length} 个交付物无法校验（读取失败：${copyScan.unreadable.slice(0, 4).join('、')}${copyScan.unreadable.length > 4 ? ' …' : ''}）`);
      continue;
    }
    if (!copyMan.has('scripts/kom.mjs')) {
      bad(`${e.name}：${inst} 缺 scripts/kom.mjs，安装不完整`);
      continue;
    }
    const diffs = [];
    for (const [rel, h] of selfManifest) {
      if (copyMan.get(rel) !== h) diffs.push(rel);
    }
    for (const rel of copyMan.keys()) {
      if (!selfManifest.has(rel)) diffs.push(`${rel}（多余）`);
    }
    if (diffs.length) {
      bad(`${e.name}：${inst} 是普通拷贝且已过期（与仓库差异 ${diffs.length} 处：${diffs.slice(0, 4).join('、')}${diffs.length > 4 ? ' …' : ''}）`);
      info(`修复：删除该目录后重建 junction → cmd /c mklink /J "${inst}" "${SKILL_DIR}"`);
    } else {
      ok(`${e.name}：普通拷贝与仓库一致（建议改 junction 以免漂移）`);
    }
  }
  // 无全局指令入口的编辑器：技能装了也只能按需加载，点名以免误会「已全量接入」
  for (const e of EDITOR_REGISTRY) {
    if (e.file || !e.skillSub) continue;
    if (!exists(path.join(TOOLS_HOME, e.dir))) continue;
    info(`${e.name}：无全局指令入口（按需加载：靠 skill 触发或项目指针）`);
  }
  // 发现到配置目录但未注册的编辑器：只提示不阻断（接入走 editors.json，不必改代码）。
  // 含 skills/keep-one-memory 的目录是已经装了技能、却没纳入新鲜度检查的副本——点名比沉默安全。
  const customDirs = loadEditorEntries().map(e => e.dir || path.dirname(e.file));
  for (const d of discoverUnregisteredEditors(TOOLS_HOME, customDirs)) {
    info(`发现未注册的编辑器配置目录 ${d.dir}（${d.via}）——如需接入：在 editors.json 注册后重跑 kom wire`
      + `${d.via.includes('skills/') ? '；该技能副本未做新鲜度比对' : ''}`);
  }

  // 2) 指针块版本：有块但缺 recall 行 = 旧单行版，能力没接上；
  //    块里写死的是本机脚本绝对路径——换机/移库后指向空气，doctor 必须点名（重跑 kom wire 修复）
  for (const e of loadEditorEntries()) {
    if (!exists(e.file)) continue;
    const content = readText(e.file) || '';
    const m = content.match(new RegExp(`${escapeRe(KOM_START)}([\\s\\S]*?)${escapeRe(KOM_END)}`));
    if (!m) continue;
    if (!m[1].includes('recall')) bad(`${e.name}：指针块是旧单行版（缺 recall 命令行）→ 重跑 kom wire`);
    else ok(`${e.name}：指针块已是双行版`);
    // 非贪婪匹配到「 recall」为止：安装路径可能含空格，[^`\s]+ 会在空格处截断造成误报
    const pm = m[1].match(/`node (.+?) recall`/);
    if (pm) {
      let scriptPath = pm[1];
      if (scriptPath.startsWith("'") && scriptPath.endsWith("'")) {
        scriptPath = scriptPath.slice(1, -1).split(process.platform === 'win32' ? "''" : "'\"'\"'").join("'");
      } else if (scriptPath.startsWith('"') && scriptPath.endsWith('"')) {
        scriptPath = scriptPath.slice(1, -1);
      }
      // 兼容读取旧的无引用路径，但包含空白的旧命令不可直接执行，必须提示重写。
      if (scriptPath === pm[1] && /\s/.test(scriptPath)) {
        bad(`${e.name}：指针块脚本命令路径未引用（${scriptPath}）→ 重跑 kom wire`);
      }
      // 「存在」不等于「指向当前本体」：旧副本仍在盘上时 exists 仍为真，
      // 必须与运行时 realpath(SKILL_DIR) 比对才能测出「指向过期副本」（C-01）
      const expected = path.join(self, 'scripts', 'kom.mjs');
      let expectReal = expected;
      try { expectReal = fs.realpathSync(expected); } catch { /* self 已是 realpath，保留原值 */ }
      let actual = null;
      try { actual = fs.realpathSync(scriptPath); } catch { /* 路径失效，下面按不存在处理 */ }
      if (!actual) {
        bad(`${e.name}：指针块脚本路径已失效（${scriptPath}）→ 重跑 kom wire`);
      } else {
        const same = samePath(actual, expectReal);
        if (!same) {
          bad(`${e.name}：指针块脚本指向旧副本（${scriptPath} → ${actual}），当前本体是 ${expectReal} → 重跑 kom wire`);
        }
      }
    } else if (m[1].includes('recall')) {
      // 指针块里有 recall 却解析不出 `node … recall` 命令行：手写 / 旧格式，C-01 的 realpath 比对
      // 会整段跳过（Q3-05）。不能因为「块存在」就报体检通过，必须提示重跑 wire。
      bad(`${e.name}：指针块里的 recall 命令行格式无法识别（应为本工具生成的 \`node <路径> recall\`）→ 重跑 kom wire`);
    }
  }
  // 记忆文件路径死链（P0 事故形态）：指针指向的 profile/coding-style 不存在 = 必达通道断路，
  // 旧体检只验脚本路径测不到——doctor 必须把两个必经点都盖住
  for (const pr of pointerPathProblems()) {
    bad(`${pr.editor}：指针块记忆路径已失效（${pr.path}）→ 重跑 kom wire`);
  }
  // 内联偏好是 profile 的复制品（铁律 8 的唯一例外）：块内版本与当前派生值不一致
  // = 必达通道在送旧结论。只报告不自动改——写权归 wire，避免并发写编辑器配置。
  for (const pr of inlinePrefProblems()) {
    bad(pr.kind === 'stale'
      ? `${pr.editor}：内联偏好已过期（块内版本与当前 profile 不一致）→ 重跑 kom wire`
      : pr.kind === 'legacy'
        ? `${pr.editor}：内联偏好块缺版本标记（旧格式）→ 重跑 kom wire`
        : `${pr.editor}：profile 已无可内联项但块内仍有旧内联 → 重跑 kom wire`);
  }

  // 3) 全局层
  if (!exists(GLOBAL_HOME)) {
    bad(`全局记忆不存在（${GLOBAL_HOME}）→ kom init --global`);
  } else {
    const missing = GLOBAL_FILES.filter(f => !exists(path.join(GLOBAL_HOME, f)));
    if (missing.length) bad(`全局层文件缺失：${missing.join(', ')} → kom init --global 补齐（不覆盖已有）`);
    else ok(`全局层 4 文件齐全：${GLOBAL_HOME}`);
    const ej = readText(path.join(GLOBAL_HOME, 'editors.json'));
    if (ej != null) {
      try { JSON.parse(ej); ok('editors.json 可解析'); } catch (e) { bad(`editors.json 解析失败：${e.message}`); }
    }
  }

  // 4) 项目层（当前目录向上）
  const proj = findProject(CWD);
  if (proj) {
    ok(`项目记忆：${proj.memDir}`);
    // 同根双层：旧版 init 会在 docs/memory 项目里另建 .keep-memory，两层都“健康”但只读得到一层
    for (const d of shadowedMemDirs(proj.root, proj.memDir)) {
      bad(`同一项目根另有记忆层 ${d}，被 ${proj.memDir} 遮蔽（发现顺序 .keep-memory 优先）→ 合并或移除其中一层`);
    }
    if (exists(path.join(proj.memDir, 'harvest'))) {
      bad('旧版候选区 .keep-memory/harvest/ 仍在 → 整体挪到 .keep-memory/local/harvest/（status 也会提醒）');
    }
    const root = proj.root;
    const rel = path.relative(root, proj.memDir).split(path.sep).join('/') || '.';
    const gi = readText(path.join(root, '.gitignore'));
    if (gi == null) {
      info(`提示：仓库没有 .gitignore；kom init 会写入 ${rel}/local/ 等排除行`);
    } else {
      const have = new Set(gi.split(/\r?\n/).map(l => l.trim()));
      const need = [`${rel}/local/`, `${rel}/.kom-writer.json`, `${rel}/.kom-lastver.json`, `${rel}/batches/.current`].filter(x => !have.has(x));
      if (need.length) bad(`.gitignore 缺 kom 排除行：${need.join('、')} → 重跑 kom init 自动补`);
      else ok('.gitignore 排除行齐全');
    }
    const ga = readText(path.join(proj.memDir, '.gitattributes'));
    if (!ga || !ga.split(/\r?\n/).some(l => l.trim() === 'log/*.md merge=union')) {
      bad(`${rel}/.gitattributes 缺 log/*.md union 合并行（分支并发合并日志用）→ 重跑 kom init 自动补`);
    } else {
      ok('记忆层 .gitattributes 就位（log/*.md 分支并发 union 合并）');
    }
    const lu = (readText(path.join(proj.memDir, 'open-loops.md')) || '').match(/最后更新[：:]\s*(\d{4}-\d{2}-\d{2})/);
    if (lu) {
      const gap = daysBetween(lu[1], todayStr());
      if (gap > 14) bad(`接力棒「最后更新」停在 ${lu[1]}（${gap} 天前）——若项目仍活跃，该刷新焦点了`);
      else info(`接力棒最后更新：${lu[1]}`);
    }
    // 失效入口检查（P2 确定性有效性检查的子集，R3 卡）：项目层 Markdown 内联链接指向本机
    // 不存在的文件/目录即报死链。只查「本地路径存在性」这一可可靠判断的事项：
    // 外链（http/https/mailto）、纯锚点、代码围栏内一律不查，不联网。
    const dead = deadLocalLinks(proj.memDir, ['INDEX.md', 'glossary.md', 'decisions.md', 'conventions.md', 'open-loops.md']);
    for (const d of dead.slice(0, 10)) {
      bad(`记忆内链接死链：${d.file}:${d.line} → ${d.target}（目标不存在）`);
    }
    if (dead.length > 10) bad(`另有 ${dead.length - 10} 个死链未逐条列出`);
    if (!dead.length) ok('记忆层内联链接无死链');
    // 批次接力体检：多个批次自称在途且无指针 = 需人工 adopt；单孤儿跑 batch 子命令即自愈，只提示；
    // 指针有效时非当前批次的谎报文件（旧版 close 存档）降为提示
    const bDir = path.join(proj.memDir, 'batches');
    let bFiles = [];
    try { bFiles = fs.readdirSync(bDir).filter(f => f.endsWith('.md')); } catch { /* 无批次目录 */ }
    const inFlight = bFiles.filter(f => batchFileInFlight(path.join(bDir, f)));
    const curName = readText(path.join(bDir, '.current'))?.trim() || '';
    const liars = inFlight.filter(f => f !== curName);
    if (!curName && liars.length > 1) {
      bad(`有 ${liars.length} 个批次文件自称「进行中」（${liars.join('、')}）：确认唯一在途后 kom batch adopt <文件名>`);
    } else if (!curName && liars.length === 1) {
      info(`进行中批次 ${liars[0]} 待认领（.current 缺失）：任意 kom batch 子命令会自动认领`);
    } else if (curName && liars.length) {
      info(`批次文件 ${liars.join('、')} 自称「进行中」但不是当前批次（.current=${curName}）：把头部改为「已关闭」可消除提示`);
    }
  } else {
    const orphan = findOrphanMemDir(CWD);
    if (orphan) bad(`记忆目录 ${orphan} 存在但缺 INDEX.md（锚文件丢失）→ kom init 在原位置补回（多处残留先合并）`);
    else info('当前位置不在项目记忆内（全局检查照常）');
  }

  if (issues) {
    warn(`发现 ${issues} 项问题，见上方 ! 行`);
    process.exitCode = 1;
  } else {
    ok('体检通过：未发现问题');
  }
}
