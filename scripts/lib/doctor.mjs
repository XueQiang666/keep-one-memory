// doctor.mjs — 部署与健康体检
// 由 scripts/kom.mjs 拆分而来；零依赖，Node 18+。

import fs from 'node:fs';
import path from 'node:path';

import { CWD, DAY_MS, EDITOR_REGISTRY, GLOBAL_FILES, GLOBAL_HOME, KOM_END, KOM_START, SKILL_DIR, TOOLS_HOME, agentsSkillTarget, daysBetween, editorInstalled, escapeRe, exists, info, ok, readText, realOrNull, realOrResolve, sanitizeGitRemote, todayStr, userError, warn } from './base.mjs';
import { batchFileInFlight } from './batch-state.mjs';
import { conflictRanges, fenceStates } from './markdown.mjs';
import { findOrphanMemDir, findProject, samePath, shadowedMemDirs } from './project.mjs';
import { CHANNEL_READ_CMDS, readLastVerInfo } from './memory.mjs';
import { inlinePrefProblems, loadEditorEntries, localIgnoreEntries, pointerPathProblems } from './wire.mjs';
import { PROJECT_FILES } from './runtime.mjs';
import { OWNERS_FILE } from './paths.mjs';
import { cmdDoctorTeam } from './team.mjs';
import { collectDrift, formatDriftItem } from './drift.mjs';
import { formatHealthIssues, readHealth } from './health.mjs';
import { HOOK_TARGETS, inspectHookTarget, minimaxRootNotice, minimaxRootResidues, presentTargets } from './hooks.mjs';
import { minimaxDataRoot, minimaxLegacyDataDir } from './editors.mjs';
import { bootLogPath, readBootRecords } from './boot-log.mjs';
import { runtimeForEntry } from './receipts.mjs';
import { gitRun } from './git.mjs';
import { inspectRegistry, isTempPath, projectPitch, projectStackInfo } from './registry-read.mjs';
import { scanGlobalEntries } from './prefs.mjs';
import { sanitizeRegisteredRemotes } from './registry.mjs';
import { compareSemver, dirManifest, skillVersionOf } from './deliverable.mjs';
import { distState, skillSourceDir } from './build-skill.mjs';
import { deployFix, discoverUnregisteredEditors, inspectDeploymentRows, inspectSkillPath, redundantHostSkillLinks } from './deploy-inspect.mjs';
import { cmdInstallRepair } from './repair.mjs';
import { createReport, runSections } from './report.mjs';

// ---------- 体检（doctor）—— 部署新鲜度与健康检查 ----------

// 读侧断电阈值：超过这么多天没有 recall/boot 记账，就点名「hook 可能没装」。
// 7 天不是拍脑袋：偏好层停滞提醒也是这个量级，且覆盖一个完整工作周。
const HOOK_STALE_DAYS = 7;

// 「真在用」的最小证据：log/ 或 batches/ 里有日志/批次，或接力棒有真焦点、决策有真条目。
// 刚 init 的项目只有模板（全是 <占位> 行），拿它报「hook 未装」只是噪音——
// 用户还没开始记东西，此刻该做的是 kom recall，不是装钩子。
function hasRealMemory(memDir) {
  for (const sub of ['log', 'batches']) {
    try {
      if (fs.readdirSync(path.join(memDir, sub)).some(f => f.endsWith('.md'))) return true;
    } catch { /* 目录不存在即跳过 */ }
  }
  // 接力棒：模板占位行含 <…>，真条目不含——用「有没有 <」区分，不靠 isPlaceholderLine
  // （模板那行 `- [ ] <正在做的事项 —— 一句话说清完成形态>` 去掉尖括号后仍有中文，会被误判成真内容）
  const md = readText(path.join(memDir, 'open-loops.md'));
  if (md && md.split(/\r?\n/).some(l => {
    const t = l.trim();
    return t && !t.startsWith('>') && !t.includes('<') && /^(?:-|\d+\.)\s/.test(t);
  })) return true;
  // 决策：模板标题是 <YYYY-MM-DD · …>，真条目是具体日期
  const dec = readText(path.join(memDir, 'decisions.md'));
  if (dec && /^###\s+\d{4}-\d{2}-\d{2}/m.test(dec)) return true;
  return false;
}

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

// 未注册编辑器目录的发现口径已下沉 deploy-inspect.mjs（doctor 与 repair 共用同一份）。
// 这里保留再导出，既有调用方（自测组）不用改。
export { discoverUnregisteredEditors } from './deploy-inspect.mjs';

// 目录清单：相对路径 → 内容哈希。doctor 用它做交付物比对——只比 kom.mjs 单文件
// 测不到 SKILL.md / references / templates 的拷贝漂移（反馈#6①）。
// 白名单与 dirManifest 已下沉到 deliverable.mjs：host-write 的 dir-copy 变更要用同一份口径，
// 而 host-write 不能反向 import doctor（doctor → wire → host-write 会成环）。这里保留再导出，
// 既有调用方（improve.mjs、自测组）不用改。
export { DELIVERABLE_DIRS, DELIVERABLE_FILE_RE, dirManifest, isDeliverable, manifestsEqual } from './deliverable.mjs';

function registryDrift(rows) {
  const out = [];
  for (const row of rows) {
    if (row.status !== 'active' && row.status !== 'uninitialized') continue;
    const top = gitRun(row.root, ['rev-parse', '--show-toplevel']);
    const actualRemote = top && samePath(top, row.root)
      ? sanitizeGitRemote(gitRun(row.root, ['remote', 'get-url', 'origin']) || '')
      : '';
    if (actualRemote && row.remote !== actualRemote) out.push({ kind: 'remote', row, actual: actualRemote });
    if ((!row.pitch || row.pitch === '-') && !row.pitch.includes('[已归档]')) {
      const pitch = projectPitch(path.join(row.root, row.mem));
      if (pitch) out.push({ kind: 'pitch', row, actual: pitch });
    }
    // 技术栈漂移只认 INDEX.md 的显式 `- 栈标签：`（事实源）：降级解析没有稳定期望值，不报漂移
    if (row.status === 'active' && row.cols === 7) {
      const info = projectStackInfo(path.join(row.root, row.mem));
      const label = info.labelTags;
      if (label.length && (label.length !== row.stack.length || label.some((t, i) => t !== row.stack[i]))) {
        out.push({ kind: 'stack', row, actual: info.cell });
      }
    }
  }
  return out;
}

function deploymentSection(r) {
  // 1) 部署新鲜度：junction 即时生效；普通拷贝整目录逐文件比对，过期即报（「写了但没生效」类事故的探测器）
  // 基准目录：dist/skill（标准安装包）构建且新鲜时以它为准，否则退回仓库整目录。
  // 两者内容必须一致（不一致时 dist 会被判 stale、不会被选为基准），所以比对结果等价；
  // 选 dist 的意义是「装的是哪一份」只有一处可查，而不是靠现场把仓库再筛一遍。
  const self = realOrResolve(SKILL_DIR);
  const baseDir = skillSourceDir();
  const baseReal = realOrResolve(baseDir);
  const fromDist = !samePath(baseReal, self);
  const dist = distState();
  if (dist.status === 'fresh') {
    r.ok(`安装基准：dist/skill（${dist.meta.count} 个交付物 · v${dist.meta.version} · ${String(dist.meta.digest).slice(0, 12)}）`);
  } else if (dist.status === 'missing') {
    r.info(`安装基准：仓库整目录（dist/skill 未构建；kom build 可产出标准安装包）`);
  } else {
    r.caution(`安装基准：仓库整目录（dist/skill 已过期：${dist.detail}）`);
  }
  const stableCopy = agentsSkillTarget();
  if (!samePath(SKILL_DIR, stableCopy) && exists(path.join(stableCopy, 'SKILL.md'))) {
    const curVer = skillVersionOf(SKILL_DIR);
    const stVer = skillVersionOf(stableCopy);
    if (curVer && stVer && compareSemver(stVer, curVer) === -1) {
      r.bad(`稳定副本版本落后：${stableCopy} 为 v${stVer}，当前入口 ${SKILL_DIR} 为 v${curVer} → 运行 kom setup 重新自举（旧版覆盖稳定副本不再静默）`);
    }
  }
  const selfScan = dirManifest(baseDir);
  if (selfScan.unreadable.length) {
    r.bad(`安装基准（${baseDir}）有 ${selfScan.unreadable.length} 个交付物无法校验（读取失败）：${selfScan.unreadable.slice(0, 4).join('、')}`);
  }
  // 存在性用 lstat 判：它不跟随重解析点，悬空 junction 也算「装了」。
  // exists()(accessSync) 对悬空 junction 返回成功，两者都会让「坏链」显得存在——
  // 只有 realpathSync 会抛 ENOENT，所以「解析得开」必须单独判一次。
  const present = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
  // 单个安装点：状态判定统一来自 deploy-inspect.mjs（CR-010），doctor 只负责渲染成
  // 人可读的告警/修复文案。注册目录与「发现了但未注册」的目录共用这一份判据。
  //
  // CR-019：原先是一串 if 级联（10 个 label 各一段），新增 label 时极易漏改或改错分支，
  // 且「哪几种状态是静默的」藏在第一个 if 里看不出来。改成 状态 → 渲染函数 的表：
  // 静默态显式列出，未知 label 一律落进「拷贝过期」兜底（与旧实现的兜底语义一致）。
  // 文案逐字保留——自测组按这些字面量断言（groups-y / groups-aa / groups-ae / groups-af）。
  const SILENT_LABELS = new Set(['未安装', '待链接', '待拷贝']);
  const renderLinked = (label, inst, mode, st) => {
    if (st.real && samePath(st.real, self)) {
      r.ok(`${label}：junction/本体 → 仓库内容即时生效`);
    } else if (st.real && fromDist && samePath(st.real, baseReal)) {
      r.ok(`${label}：junction/本体 → 标准安装包 dist/skill 即时生效`);
    } else {
      r.ok(`${label}：junction → ${st.real || '未知目标'}`);
    }
  };
  const RENDERERS = {
    '已链接': renderLinked,
    '拷贝一致': (label, inst, mode) => {
      r.ok(mode === 'copy'
        ? `${label}：真实目录拷贝与仓库一致（该宿主只扫描真实目录，属于正常安装形态）`
        : `${label}：普通拷贝与仓库一致（建议改 junction 以免漂移）`);
    },
    '链接失效': (label, inst, mode) => {
      r.bad(`${label}：${inst} 链接无法解析（目标不存在或悬空）→ 删除后重建：${deployFix(inst, mode)}`);
    },
    '链接不生效': (label, inst) => {
      r.bad(`${label}：${inst} 是 junction，但该宿主只扫描真实目录（Dirent.isDirectory() 对它为 false），技能列表里不会出现 → 删除后重新拷贝：kom install --link，或在 kom console 应用「拷贝 keep-one-memory 技能目录」`);
    },
    '无法校验': (label, inst, mode, st) => {
      const list = (st.unreadable || []).slice(0, 4).join('、');
      r.bad(`${label}：${inst} 有 ${(st.unreadable || []).length} 个交付物无法校验（读取失败：${list}${(st.unreadable || []).length > 4 ? ' …' : ''}）`);
    },
    '路径被文件占用': (label, inst) => {
      r.bad(`${label}：${inst} 路径被普通文件占用，拒绝删除或覆盖`);
    },
    '非自有目录': (label, inst) => {
      r.bad(`${label}：${inst} 缺 scripts/kom.mjs，安装不完整`);
    },
    '指向其他目录': (label, inst, mode, st) => {
      r.bad(`${label}：${inst} 是链接指向其他目录（${st.real || st.detail || '无法解析'}），不是 keep-one-memory 的拷贝或 junction → 保留不动；确认不再需要后手工删除，再执行 kom install --link`);
    },
    // 拷贝过期：装了但与当前交付物不一致，按差异报告。
    '拷贝过期': (label, inst, mode, st) => {
      const diffs = st.diffs || [];
      r.bad(`${label}：${inst} 是普通拷贝且已过期（与仓库差异 ${diffs.length} 处：${diffs.slice(0, 4).join('、')}${diffs.length > 4 ? ' …' : ''}）`);
      r.info(`修复：${deployFix(inst, mode)}`);
    },
  };
  const renderInstall = (label, inst, mode, st) => {
    if (!st || SILENT_LABELS.has(st.label)) return;
    (RENDERERS[st.label] || RENDERERS['拷贝过期'])(label, inst, mode, st);
  };
  for (const row of inspectDeploymentRows()) {
    if (!row.installed) continue;
    // 继承型宿主（DSH / Step Code / Kimi）：技能由通用入口提供，宿主目录不再铺第二份。
    // 只报通用根的状态，避免「自己目录没有链接」被误判成未安装。
    if (row.inherited) {
      const st = row.targets[0];
      if (!st) continue;
      if (st.tone === 'ok') r.ok(`${row.name}：技能经 .agents 共享安装（${st.path}）`);
      else if (!SILENT_LABELS.has(st.label)) r.caution(`${row.name}：通用技能目录 ${st.path} 状态：${st.label} → kom install --link`);
      continue;
    }
    if (!row.targets.length) {
      if (row.entry.dynamic === 'miaoshou') r.info('美团妙手：待检测账号（未发现账号级 skills 目录）');
      continue;
    }
    for (const st of row.targets) {
      if (!present(st.path)) continue;
      const label = row.targets.length > 1
        ? `${row.name}（${path.basename(path.dirname(path.dirname(st.path)))}）`
        : row.name;
      renderInstall(label, st.path, row.mode, st);
    }
  }

  // 宿主原生读通用根时，宿主自己的技能根链接与通用根指向同一本体 = 冗余（同一技能会被扫两次）。
  // 只报告并给修复命令；不自动删，确认门在 kom install --repair --yes。
  for (const it of redundantHostSkillLinks()) {
    r.bad(`${it.name}：冗余技能链接——宿主根链接与通用根指向同一本体：${it.path} → ${it.real}；修复：kom install --repair --yes（默认只预演，确认后才移除链接，本体不动）`);
  }
  // 无全局指令入口的编辑器：技能装了也只能按需加载，点名以免误会「已全量接入」
  for (const e of EDITOR_REGISTRY) {
    if (e.file || !e.skillSub) continue;
    if (!editorInstalled(e)) continue;
    r.info(`${e.name}：无全局指令入口（按需加载：靠 skill 触发或项目指针）`);
  }
  // 发现到配置目录但未注册的编辑器：装了技能副本就照常做新鲜度比对——注册只决定
  // kom wire 要不要维护指针，不决定该不该检查。「未注册」本身仍是提示，不阻断。
  const customDirs = loadEditorEntries().map(e => e.dir || path.dirname(e.file));
  for (const d of discoverUnregisteredEditors(TOOLS_HOME, customDirs)) {
    if (d.hasSkill) {
      const inst = path.join(d.dir, 'skills', 'keep-one-memory');
      renderInstall(`${path.basename(d.dir)}（未注册）`, inst, 'link', inspectSkillPath({ skillMode: 'link' }, inst, true));
    }
    r.info(`发现未注册的编辑器配置目录 ${d.dir}（${d.via}）——`
      + (d.hasSkill
        ? '技能副本已按上一行结论处理；注册（editors.json）只是让 kom wire 一并维护指针'
        : '如需接入：在 editors.json 注册后重跑 kom wire'));
  }
  // MiniMax 数据根可被桌面配置迁移：把实际生效目录与来源摆出来，并点名旧根残留
  // （旧 ~/.minimax 还有 kom 配置但活跃根没有），只提示重装，不自动删除旧文件。
  const minimaxRoot = minimaxDataRoot();
  const minimaxInstalled = EDITOR_REGISTRY.some(e => e.dynamic === 'minimax' && editorInstalled(e));
  if (minimaxInstalled || minimaxLegacyDataDir() || minimaxRoot.source !== 'default') {
    r.info(minimaxRootNotice());
    for (const item of minimaxRootResidues()) r.caution(item.message);
  }
}

function pointerSection(r) {
  const self = realOrResolve(SKILL_DIR);
  // 2) 指针块版本：有块但缺 recall 行 = 旧单行版，能力没接上；
  //    块里写死的是本机脚本绝对路径——换机/移库后指向空气，doctor 必须点名（重跑 kom wire 修复）
  for (const e of loadEditorEntries()) {
    if (!exists(e.file)) continue;
    const content = readText(e.file) || '';
    const m = content.match(new RegExp(`${escapeRe(KOM_START)}([\\s\\S]*?)${escapeRe(KOM_END)}`));
    if (!m) continue;
    if (!m[1].includes('recall')) r.bad(`${e.name}：指针块是旧单行版（缺 recall 命令行）→ 重跑 kom wire`);
    else r.ok(`${e.name}：指针块已是双行版`);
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
        r.bad(`${e.name}：指针块脚本命令路径未引用（${scriptPath}）→ 重跑 kom wire`);
      }
      // 「存在」不等于「指向当前本体」：旧副本仍在盘上时 exists 仍为真，
      // 必须与运行时 realpath(SKILL_DIR) 比对才能测出「指向过期副本」（C-01）
      const expected = path.join(self, 'scripts', 'kom.mjs');
      const expectReal = realOrResolve(expected); // self 已是 realpath，解析失败时按原值比
      const actual = realOrNull(scriptPath); // 路径失效（悬空/不存在）时下面按不存在处理
      if (/[\\/]_npx[\\/]/i.test(scriptPath)) {
        r.bad(`${e.name}：指针指向 npx 缓存（${scriptPath}），缓存被回收后会断链 → 用 npx 安装器重装到 ~/.agents/skills，再 kom wire --rewrite`);
      } else if (!actual) {
        r.bad(`${e.name}：指针块脚本路径已失效（${scriptPath}）→ 重跑 kom wire`);
      } else {
        const same = samePath(actual, expectReal);
        if (!same) {
          r.bad(`${e.name}：指针块脚本指向旧副本（${scriptPath} → ${actual}），当前本体是 ${expectReal} → 重跑 kom wire --rewrite（wire 默认不改写指向别处的指针）`);
        }
      }
    } else if (m[1].includes('recall')) {
      // 指针块里有 recall 却解析不出 `node … recall` 命令行：手写 / 旧格式，C-01 的 realpath 比对
      // 会整段跳过（Q3-05）。不能因为「块存在」就报体检通过，必须提示重跑 wire。
      r.bad(`${e.name}：指针块里的 recall 命令行格式无法识别（应为本工具生成的 \`node <路径> recall\`）→ 重跑 kom wire`);
    }
  }
  // 记忆文件路径死链（P0 事故形态）：指针指向的 profile/coding-style 不存在 = 必达通道断路，
  // 旧体检只验脚本路径测不到——doctor 必须把两个必经点都盖住
  for (const pr of pointerPathProblems()) {
    r.bad(`${pr.editor}：指针块记忆路径已失效（${pr.path}）→ 重跑 kom wire`);
  }
  // 内联偏好是 profile 的复制品（铁律 8 的唯一例外）：块内版本与当前派生值不一致
  // = 必达通道在送旧结论。只报告不自动改——写权归 wire，避免并发写编辑器配置。
  for (const pr of inlinePrefProblems()) {
    r.bad(pr.kind === 'stale'
      ? `${pr.editor}：内联偏好已过期（块内版本与当前 profile 不一致）→ 重跑 kom wire`
      : pr.kind === 'legacy'
        ? `${pr.editor}：内联偏好块缺版本标记（旧格式）→ 重跑 kom wire`
        : `${pr.editor}：内联偏好有多余旧条目（profile 已无可内联项但块内仍有旧内联）→ 重跑 kom wire`);
  }
}

function globalSection(r) {
  // 3) 全局层
  if (!exists(GLOBAL_HOME)) {
    r.bad(`全局记忆不存在（${GLOBAL_HOME}）→ kom init --global`);
  } else {
    const missing = GLOBAL_FILES.filter(f => !exists(path.join(GLOBAL_HOME, f)));
    if (missing.length) r.bad(`全局层文件缺失：${missing.join(', ')} → kom init --global 补齐（不覆盖已有）`);
    else r.ok(`全局层 4 文件齐全：${GLOBAL_HOME}`);
    const ej = readText(path.join(GLOBAL_HOME, 'editors.json'));
    if (ej != null) {
      try { JSON.parse(ej); r.ok('editors.json 可解析'); } catch (e) { r.bad(`editors.json 解析失败：${e.message}`); }
    }
    const registry = inspectRegistry();
    const leaks = registry.rows.filter(r => r.credentialLeak);
    if (leaks.length) {
      r.bad(`全局登记册有 ${leaks.length} 行 remote 含凭据（仅列位置，不回显原文）`);
      for (const row of leaks.slice(0, 10)) r.info(`  projects.md:${row.line} · ${row.name}`);
      r.info('修复：kom doctor --fix-credentials；同时轮换已暴露 token，或改用 git credential helper');
    } else {
      r.ok('全局登记册 remote 凭据扫描通过');
    }
    for (const item of registryDrift(registry.rows)) {
      if (item.kind === 'remote') {
        r.caution(`全局登记册漂移：projects.md:${item.row.line} ${item.row.name} remote「${item.row.remote}」≠ 实际「${item.actual}」`);
      } else if (item.kind === 'stack') {
        r.caution(`全局登记册漂移：projects.md:${item.row.line} ${item.row.name} 技术栈「${item.row.stackRaw || '-'}」≠ INDEX 栈标签「${item.actual}」（重跑 kom init 刷新）`);
      } else {
        r.caution(`全局登记册漂移：projects.md:${item.row.line} ${item.row.name} 定位缺失，建议「${item.actual}」`);
      }
    }
    // 登记册列数 / 技术栈体检（块内活跃或待初始化行；块外手写行已在上面统一提示，不逐行挑刺）
    const managed = registry.rows.filter(row => row.inside && (row.status === 'active' || row.status === 'uninitialized'));
    const badCols = managed.filter(row => row.cols !== 7);
    if (badCols.length) {
      r.caution(`全局登记册列数异常：${badCols.length} 行列数与 7 列（项目 / 路径 / remote / 记忆目录 / 定位 / 最近活跃 / 技术栈）不符`);
      for (const row of badCols.slice(0, 5)) r.info(`  projects.md:${row.line}（${row.cols} 列）→ 重跑 kom init 升级该行`);
      if (badCols.length > 5) r.info(`  …另有 ${badCols.length - 5} 行`);
    }
    // 技术栈为空只作提示（info，不计警告）：新 init 的模板态 INDEX 本就是空栈标签，
    // 把它算 ! 警告会让所有刚建层的项目体检变黄；补标签后重跑 init 即消失。
    const noStack = managed.filter(row => row.cols === 7 && row.stack.length === 0);
    if (noStack.length) {
      r.info(`全局登记册技术栈为空：${noStack.length} 行缺技术栈标签（提示：在 INDEX.md「## 技术栈」补 - 栈标签：rust · gpui 后重跑 kom init）`);
      for (const row of noStack.slice(0, 5)) r.info(`  projects.md:${row.line}`);
      if (noStack.length > 5) r.info(`  …另有 ${noStack.length - 5} 行`);
    }
    // 块外登记行只报告不搬（UG-08）：围栏外是人手写的行，机器不碰是既有契约，
    // 但「没被机器接管」这件事必须可见——否则退册/定位修复都不覆盖它们，用户以为已经是托管状态。
    if (registry.outside) {
      r.info(`全局登记册块外有 ${registry.outside} 行登记（projects.md 围栏外）：机器不碰，手工并入块内或删除`);
    }
    // 登记册卫生（RC-10）：路径缺失的行（测试残留、已删目录）会让 `--all` 的「最大来源」
    // 和 improve 的部署提案按不存在的项目计算。只报告不改写——删哪一行是人做的决定。
    const dead = registry.rows.filter(row => row.status === 'missing');
    if (dead.length) {
      const temps = dead.filter(row => isTempPath(row.root));
      r.caution(`全局登记册 ${dead.length} 行路径缺失${temps.length ? `（其中 ${temps.length} 条是临时目录残留）` : ''}：跨项目统计与 --all 会被这些空行拖累`);
      for (const row of dead.slice(0, 5)) r.info(`  projects.md:${row.line} · ${row.name} · ${row.root}`);
      if (dead.length > 5) r.info(`  …另有 ${dead.length - 5} 行，见 kom doctor --team 的完整登记册清单`);
      r.info(`清理：kom forget --path <上面某行的路径>（同名多行只删路径相同的那一行）`);
    } else if (registry.total) {
      r.ok(`全局登记册 ${registry.total} 行路径均存在`);
    }
    // 全局层内容体检（RC-01）：模板占位行会让「停滞铃」永远拿不到基线——文件有内容、日期不是日期，
    // 于是既不算条目也不响铃，沉默被读成健康。两种坏法分开报：占位要补，纯模板态只需知道「还没写过」。
    const gscan = scanGlobalEntries();
    if (gscan.placeholder) {
      r.caution(`全局偏好层 ${gscan.placeholder} 行日期是模板占位（不计入条目，停滞铃失效）→ kom pref --fix-dates`);
      for (const u of gscan.unfilled.slice(0, 5)) r.info(`  ${u.f}:${u.line} ${u.text}`);
    } else if (!gscan.entries) {
      r.caution('全局偏好层 0 条真条目（模板态）：跨项目稳定的事实尚未沉淀 → kom pref "<结论>" 写入第一条');
    } else if (gscan.newest) {
      r.ok(`全局偏好层 ${gscan.entries} 条（跨 ${gscan.files} 文件，最新 ${gscan.newest.date}）`);
    }
  }
}

function projectSection(r) {
  // 4) 项目层（当前目录向上）
  const proj = findProject(CWD);
  if (proj) {
    r.ok(`项目记忆：${proj.memDir}`);
    const obsHealth = readHealth(proj);
    if (obsHealth.issues.length) {
      r.caution(`观测健康：${formatHealthIssues(obsHealth)}`);
      r.info('修复：检查 local/reflect/ 下对应账本的权限、目录占位、并发锁与坏 JSONL 行；主命令不受影响，修复后可删除 local/reflect/health.jsonl 清空观测');
    } else {
      r.info(`观测健康（近 ${obsHealth.days} 天）：跳写 0 · 写失败 0 · 当前坏行 0 · 不可读 0`);
    }
    const presentHookTargets = new Set(presentTargets().map(target => target.id));
    for (const target of HOOK_TARGETS) {
      if (!presentHookTargets.has(target.id)) continue;
      const hook = inspectHookTarget(target, true);
      const runtime = runtimeForEntry(target.id, proj, {
        installed: true, configured: hook.start?.state === 'ok', readOnly: !!target.readOnly,
      });
      r.info(`${target.name} 运行回执：${runtime.label}${runtime.ageDays == null ? '' : `（证据 ${runtime.ageDays} 天）`}——${runtime.detail}`);
    }
    // 读侧断电探测：hook 没装、或装了但被宿主忽略，两种失效都只留下「lastver 很久没更新」这一条证据——
    // 注入内容不落会话存档（2026-11-18 实测），事后搜不到，只能靠这条记账。
    const lv = readLastVerInfo(proj);
    // 读侧活跃度只认 readTs：lastver 是单槽，写命令会覆盖 kind，
    // 拿 kind 推断等于「最后一次事件不是读」→「从没读过」，一条 log 就能洗掉断电信号。
    // 旧档（无 readTs）只有最后事件是开场读（recall / boot）时才认 ts；否则是「不知道」。
    const readTs = lv
      ? (lv.readTs != null ? lv.readTs : (CHANNEL_READ_CMDS.includes(lv.cmd) ? Number(lv.ts) || 0 : null))
      : 0;
    if (readTs === null) {
      // 不知道：旧档最后一次事件不是开场读，读记录早被覆盖。
      // 不指控（冤枉老用户比不说更糟），但给出口——存量项目正是靠这一条才知道有 hook 这回事。
      r.info('读侧状态未知（记账里最后一次事件不是开场读，读记录已被覆盖）：如未装 hook，可 kom hook install');
    } else if (!readTs) {
      // 从未记账 = 最普遍的空通道：技能装了、hook 没装。只在「有记账且过期」时说话，
      // 等于新项目永远听不到提示。空脚手架不报——刚 init 全是模板，先让用户开始记东西。
      if (hasRealMemory(proj.memDir)) {
        r.caution('读侧从未记账：hook 未装，或开场 recall/boot 被忽略 → kom hook install'
          + '（也可每次开场手动 kom recall；确认不用 hook 可忽略此提示）');
      }
    } else {
      const gap = Math.floor((Date.now() - readTs) / DAY_MS);
      if (gap > HOOK_STALE_DAYS) {
        r.caution(`读侧 ${gap} 天未跑（最近 ${new Date(readTs).toISOString().slice(0, 10)} · kom ${(lv.readCmd || lv.cmd) || 'recall'}）：`
          + 'hook 可能未装或被忽略 → kom hook install；确认不用 hook 可忽略此提示');
      }
    }
    // 同根双层：旧版 init 会在 docs/memory 项目里另建 .keep-memory，两层都“健康”但只读得到一层
    for (const d of shadowedMemDirs(proj.root, proj.memDir)) {
      r.bad(`同一项目根另有记忆层 ${d}，被 ${proj.memDir} 遮蔽（发现顺序 .keep-memory 优先）→ 合并或移除其中一层`);
    }
    if (exists(path.join(proj.memDir, 'harvest'))) {
      r.bad('旧版候选区 .keep-memory/harvest/ 仍在 → 整体挪到 .keep-memory/local/harvest/（status 也会提醒）');
    }
    const root = proj.root;
    const rel = path.relative(root, proj.memDir).split(path.sep).join('/') || '.';
    const gi = readText(path.join(root, '.gitignore'));
    if (gi == null) {
      r.info(`提示：仓库没有 .gitignore；kom init 会写入 ${rel}/local/ 等排除行`);
    } else {
      const have = new Set(gi.split(/\r?\n/).map(l => l.trim()));
      const need = localIgnoreEntries(rel).filter(x => !have.has(x));
      if (need.length) r.bad(`.gitignore 缺 kom 排除行：${need.join('、')} → 重跑 kom init 自动补`);
      else r.ok('.gitignore 排除行齐全');
    }
    const ga = readText(path.join(proj.memDir, '.gitattributes'));
    if (!ga || !ga.split(/\r?\n/).some(l => l.trim() === 'log/*.md merge=union')) {
      r.bad(`${rel}/.gitattributes 缺 log/*.md union 合并行（分支并发合并日志用）→ 重跑 kom init 自动补`);
    } else {
      r.ok('记忆层 .gitattributes 就位（log/*.md 分支并发 union 合并）');
    }
    const lu = (readText(path.join(proj.memDir, 'open-loops.md')) || '').match(/最后更新[：:]\s*(\d{4}-\d{2}-\d{2})/);
    if (lu) {
      const gap = daysBetween(lu[1], todayStr());
      if (gap > 14) r.bad(`接力棒「最后更新」停在 ${lu[1]}（${gap} 天前）——若项目仍活跃，该刷新焦点了`);
      else r.info(`接力棒最后更新：${lu[1]}`);
    }
    // 失效入口检查（P2 确定性有效性检查的子集，R3 卡）：项目层 Markdown 内联链接指向本机
    // 不存在的文件/目录即报死链。只查「本地路径存在性」这一可可靠判断的事项：
    // 外链（http/https/mailto）、纯锚点、代码围栏内一律不查，不联网。
    const dead = deadLocalLinks(proj.memDir, ['INDEX.md', 'glossary.md', 'decisions.md', 'conventions.md', 'open-loops.md']);
    for (const d of dead.slice(0, 10)) {
      r.bad(`记忆内链接死链：${d.file}:${d.line} → ${d.target}（目标不存在）`);
    }
    if (dead.length > 10) r.bad(`另有 ${dead.length - 10} 个死链未逐条列出`);
    if (!dead.length) r.ok('记忆层内联链接无死链');
    // 未裁决冲突块（RC-06 转入 RC-09）：`<<<<<<<` 还在说明 fork 没合完，检索会跳过冲突段——
    // 与 status 同一判据、同一文案骨架。两处各写一套正则时，同一份记忆会给出两种结论。
    // 放在「死链」之后：两者都是「文件还在但内容不可信」的静态体检项。
    const conflicted = [...PROJECT_FILES, OWNERS_FILE].filter(f => {
      const md = readText(path.join(proj.memDir, f));
      return !!md && conflictRanges(md).length > 0;
    });
    if (conflicted.length) {
      r.bad(`未裁决冲突块：${conflicted.join('、')} 含 <<<<<<< 标记——search 会跳过冲突段（不计入命中），裁决后再搜；协作面冲突看 kom doctor --team`);
    } else {
      r.ok('记忆文件无未裁决冲突块');
    }
    // 批次接力体检：多个批次自称在途且无指针 = 需人工 adopt；单孤儿跑 batch 子命令即自愈，只提示；
    // 指针有效时非当前批次的谎报文件（旧版 close 存档）降为提示
    const bDir = path.join(proj.memDir, 'batches');
    let bFiles = [];
    try { bFiles = fs.readdirSync(bDir).filter(f => f.endsWith('.md')); } catch { /* 无批次目录 */ }
    const inFlight = bFiles.filter(f => batchFileInFlight(path.join(bDir, f)));
    const curName = readText(path.join(bDir, '.current'))?.trim() || '';
    const liars = inFlight.filter(f => f !== curName);
    if (!curName && liars.length > 1) {
      r.bad(`有 ${liars.length} 个批次文件自称「进行中」（${liars.join('、')}）：确认唯一在途后 kom batch adopt <文件名>`);
    } else if (!curName && liars.length === 1) {
      r.info(`进行中批次 ${liars[0]} 待认领（.current 缺失）：任意 kom batch 子命令会自动认领`);
    } else if (curName && liars.length) {
      r.info(`批次文件 ${liars.join('、')} 自称「进行中」但不是当前批次（.current=${curName}）：把头部改为「已关闭」可消除提示`);
    }
    // 接力棒漂移（RT-4）：与 status 同一检查面、同一口径，但 doctor 计入 issues（退出码 1）——
    // 体检是「部署是否可信」的闸，接力棒声明与权威现值打架就算不健康。
    // 单项可用 kom config set drift.skip <项> 关掉（回滚口径），关掉的不报也不计数。
    const drift = collectDrift(proj);
    for (const it of drift.items) r.bad(formatDriftItem(it, drift.file));
  } else {
    const orphan = findOrphanMemDir(CWD);
    if (orphan) r.bad(`记忆目录 ${orphan} 存在但缺 INDEX.md（锚文件丢失）→ kom init 在原位置补回（多处残留先合并）`);
    else r.info('当前位置不在项目记忆内（全局检查照常）');
  }
}

// ---------- 宿主开场矩阵（doctor --hooks） ----------
// 回答的不是「hook 装没装」，而是「hook 跑了之后有没有读到项目层」。
// 回执只证明进程跑过；项目层命中要看 run/boot.jsonl 的 hit 字段——
// WorkBuddy AI 实测有回执、项目层 0 命中（宿主没给 cwd），只看回执会误判成正常。
function cmdDoctorHooks() {
  const proj = findProject(CWD);
  const present = new Set(presentTargets().map(t => t.id));
  const records = readBootRecords();
  const byEntry = new Map();
  for (const row of records) {
    const entry = String(row.entry || 'unknown');
    const list = byEntry.get(entry) || [];
    list.push(row);
    byEntry.set(entry, list);
  }
  console.log('kom doctor --hooks — 宿主开场矩阵');
  console.log(`  开场账本：${bootLogPath()}${exists(bootLogPath()) ? '' : '（尚无记录，重开一个会话再看）'}`);
  if (!proj) console.log('  当前不在项目内：回执列不可用；在项目根重跑可看完整矩阵');
  if (!present.size) { info('未检测到已知编辑器配置目录（.workbuddy / .workbuddy-ai / .codebuddy / .qoder / .qoder-cn / .trae / .trae-cn / .kimi-code / .catpaw / .dsh / .minimax / .codex / .pi）'); return; }
  if (present.has('minimax')) info(minimaxRootNotice());
  for (const item of minimaxRootResidues()) warn(item.message);
  const noEnd = HOOK_TARGETS.filter(t => present.has(t.id) && t.sessionEnd === false);
  if (noEnd.length) info(`无 SessionEnd 宿主：${noEnd.map(t => t.name).join('、')} —— 散场取证不可用 → 收尾手动 kom capture`);
  let attention = 0;
  for (const target of HOOK_TARGETS) {
    if (!present.has(target.id)) continue;
    const hook = inspectHookTarget(target, true);
    const configured = hook.start?.state === 'ok';
    const rows = (byEntry.get(target.id) || []).slice(-20);
    const hits = rows.filter(r => r.hit).length;
    const runtime = proj
      ? runtimeForEntry(target.id, proj, { installed: true, configured, readOnly: !!target.readOnly })
      : null;
    let receiptState = '—';
    if (runtime) {
      if (runtime.status === 'ok') receiptState = '有';
      else if (runtime.status === 'stale') receiptState = '过期';
      else if (runtime.status === 'unverified') receiptState = '无';
      else if (runtime.status === 'readonly') receiptState = '只读';
      else receiptState = runtime.label;
    }
    let verdict;
    if (target.readOnly) verdict = '只读，不写证据';
    else if (!configured) verdict = '未安装';
    else if (receiptState === '无') verdict = '无回执';
    else if (receiptState === '过期') verdict = '证据过期';
    else if (!rows.length) verdict = '有回执，无开场账本';
    else if (!hits) verdict = '有回执但项目层 0 命中';
    else verdict = '正常';
    const line = `${target.name} | 配置 ${configured ? '是' : '否'} | 回执 ${receiptState} | 近 ${rows.length} 场命中 ${hits} | ${verdict}`;
    if (verdict === '正常' || verdict === '只读，不写证据') info(line);
    else { warn(line); attention++; }
  }
  if (attention) info(`需关注 ${attention} 个宿主：优先看「有回执但项目层 0 命中」——hook 跑了但没读到项目记忆`);
}

// doctor --fix：只执行白名单（repair + wire），不加 --yes 只预演不改盘。
function cmdDoctorFix(args) {
  cmdInstallRepair(args, { title: 'kom doctor --fix — 按白名单修复部署（repair + wire）' });
}

export function cmdDoctor(args = {}) {
  if (args.flags && args.flags.team && args.flags['fix-credentials']) {
    throw userError('--team 与 --fix-credentials 不能同时使用：前者只读，后者写全局登记册');
  }
  // 团队面独立成一条体检线：它只看 git 协作卫生（个人层入库 / 点文件 / 冲突 / owners），
  // 与部署新鲜度是两回事——混在默认输出里会被当噪音跳过。
  if (args.flags && args.flags.team) { cmdDoctorTeam(); return; }
  if (args.flags && args.flags.hooks) { cmdDoctorHooks(); return; }
  if (args.flags && args.flags.fix) { cmdDoctorFix(args); return; }
  const report = createReport();
  if (args.flags && args.flags['fix-credentials']) {
    if (!exists(GLOBAL_HOME)) report.bad(`全局记忆不存在（${GLOBAL_HOME}），无法修复 remote 凭据`);
    else {
      const fixed = sanitizeRegisteredRemotes();
      report.ok(fixed ? `已脱敏全局登记册 ${fixed} 行 remote 凭据` : '全局登记册无需脱敏');
    }
  }
  console.log('kom doctor — 部署与健康体检');
  runSections([deploymentSection, pointerSection, globalSection, projectSection], report);
  report.finish({ failOnIssues: true });
}
