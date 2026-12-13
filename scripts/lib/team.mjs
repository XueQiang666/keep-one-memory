// team.mjs — 团队最小面：冲突报告 / owners 声明 / 协作卫生检查（P2-2）
// 项目层随 git 共享，但多人并行改记忆层时缺三个面：
//   ① 冲突后只能人工读 diff；② 不知道某条记忆归谁；③ 个人层可能被误提交。
// 本模块只做报告与检查，不自动合并、不写记忆内容——合并是语义判断，交给人。
// 零依赖，Node 18+。

import fs from 'node:fs';
import path from 'node:path';

import { info, ok, readText, warn } from './base.mjs';
import { gitRun } from './git.mjs';
import { OWNERS_FILE } from './paths.mjs';
import { requireProject } from './project.mjs';
import { SIMILARITY_TIERS, grams, jaccard } from './text-sim.mjs';

export { OWNERS_FILE };

// 冲突块判定分四类：可叠加（append / identical）与需裁决（其余）。
// 「同键改写」用字面相似度而不是「行首相同」——两侧改成不同措辞时行首往往已经不一样。
const CONFLICT_KINDS = {
  append: { label: '并列新增', verdict: '两侧各自新增 → 建议都保留' },
  identical: { label: '两侧一致', verdict: '内容相同 → 保留任一侧' },
  rewrite: { label: '同键改写', verdict: '两侧改的是同一条 → 人工选定，结论不可并存' },
  overlap: { label: '条目重叠', verdict: '两侧含相同条目 → 人工去重' },
  'ours-deleted': { label: '我方删除', verdict: '我方删除、对方保留 → 确认是否真的删' },
  'theirs-deleted': { label: '对方删除', verdict: '我方保留、对方删除 → 确认是否真的删' },
  empty: { label: '两侧皆空', verdict: '可直接删掉冲突块' },
};

const CONFLICT_START = /^<{7}(?:\s|$)/;
const CONFLICT_BASE = /^\|{7}(?:\s|$)/;
const CONFLICT_MID = /^={7}(?:\s|$)/;
const CONFLICT_END = /^>{7}(?:\s|$)/;

// ---------- 冲突块解析 ----------

const isEntryLine = (l) => /^(?:[-+*]|\d+[.)])\s+\S/.test(l) || /^\|/.test(l);

function nonEmpty(lines) {
  return (lines || []).map(l => l.trim()).filter(Boolean);
}

function entryKeys(lines) {
  const out = new Set();
  for (const l of nonEmpty(lines)) {
    if (!isEntryLine(l)) continue;
    out.add(l
      .replace(/^(?:[-+*]|\d+[.)])\s*/, '')
      .replace(/^\[(?: |x|X|~)\]\s*/, '')
      .replace(/\s+/g, ' '));
  }
  return out;
}

export function classifyConflict(block) {
  const o = nonEmpty(block.ours);
  const t = nonEmpty(block.theirs);
  if (!o.length && !t.length) return 'empty';
  if (!o.length) return 'ours-deleted';
  if (!t.length) return 'theirs-deleted';
  if (o.join('\n') === t.join('\n')) return 'identical';
  const okKeys = entryKeys(block.ours);
  const tkKeys = entryKeys(block.theirs);
  let same = 0, rewrite = 0;
  for (const a of okKeys) {
    for (const b of tkKeys) {
      if (a === b) same++;
      else if (jaccard(grams(a), grams(b)) >= SIMILARITY_TIERS.rewrite) rewrite++;
    }
  }
  if (same) return 'overlap';
  if (rewrite) return 'rewrite';
  return 'append';
}

// 逐行状态机：ours / base（diff3）/ theirs 三段。未闭合的块也返回——截断文件里
// 静默丢弃等于把「只有半个冲突」报成干净。
export function parseConflicts(text) {
  const lines = String(text || '').split(/\r?\n/);
  const blocks = [];
  let cur = null;
  let part = '';
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (CONFLICT_START.test(l)) {
      cur = { startLine: i + 1, endLine: 0, ours: [], base: [], theirs: [], baseSeen: false, unclosed: false };
      part = 'ours';
      continue;
    }
    if (!cur) continue;
    if (CONFLICT_BASE.test(l)) { part = 'base'; cur.baseSeen = true; continue; }
    if (CONFLICT_MID.test(l)) { part = 'theirs'; continue; }
    if (CONFLICT_END.test(l)) {
      cur.endLine = i + 1;
      blocks.push(cur);
      cur = null;
      part = '';
      continue;
    }
    if (part) cur[part].push(l);
  }
  if (cur) {
    cur.endLine = lines.length;
    cur.unclosed = true;
    blocks.push(cur);
  }
  return blocks.map((b, n) => ({ ...b, n: n + 1, kind: classifyConflict(b) }));
}

// 记忆层根目录的 .md 全扫：不依赖 git 的合并中间态（用户可能手改出标记，或在已解决后
// 又粘贴了新块）。文件数是个位数，开销可忽略。
export function scanConflicts(proj) {
  let names = [];
  try {
    names = fs.readdirSync(proj.memDir).filter(f => f.endsWith('.md')).sort();
  } catch { return []; }
  const out = [];
  for (const name of names) {
    const text = readText(path.join(proj.memDir, name)) || '';
    const blocks = parseConflicts(text);
    if (blocks.length) out.push({ file: name, blocks });
  }
  return out;
}

// ---------- owners 声明 ----------

const RE_CACHE = new Map();

export function globRe(glob) {
  if (RE_CACHE.has(glob)) return RE_CACHE.get(glob);
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') { re += '.*'; i++; if (glob[i + 1] === '/') i++; }
      else re += '[^/]*';
    } else if (c === '?') {
      re += '[^/]';
    } else {
      re += /[.+^${}()|[\]\\]/.test(c) ? `\\${c}` : c;
    }
  }
  const r = new RegExp(`^${re}$`);
  RE_CACHE.set(glob, r);
  return r;
}

// 两种写法都收：表格（`| glob | @a, @b |`）与列表（`- glob → @a`）。
// 解析不出 @owner 的行记为 problem，不静默跳过——写错的归属表比没有更危险。
export function readOwners(proj) {
  const text = readText(path.join(proj.memDir, OWNERS_FILE));
  if (!text) return { exists: false, entries: [], problems: [] };
  const entries = [];
  const problems = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || !line.includes('@')) {
      if (line.startsWith('|') && !/^\|[\s:|-]+\|$/.test(line) && !/路径|path/i.test(line)) {
        problems.push(`归属表行没有 @owner：${line}`);
      }
      continue;
    }
    const row = line.match(/^\|\s*`?([^`|]+?)`?\s*\|\s*(.+?)\s*\|$/);
    const bullet = line.match(/^[-*]\s*`?([^`\s]+)`?\s*(?:→|->)\s*(.+)$/);
    const m = row || bullet;
    if (!m) continue;
    const glob = m[1].trim();
    if (!glob || /^路径$|^path$/i.test(glob)) continue;
    const owners = [...m[2].matchAll(/@[A-Za-z0-9_.-]+/g)].map(x => x[0]);
    if (!owners.length) { problems.push(`归属行没有 @owner：${line}`); continue; }
    entries.push({ glob, owners: [...new Set(owners)], line: raw });
  }
  if (!entries.length && !problems.length) {
    // 空表不是错误：模板给的就是空表，声明是团队按需做的一步
    return { exists: true, entries: [], problems: [], empty: true };
  }
  return { exists: true, entries, problems };
}

export function ownersFor(owners, relPath) {
  if (!owners || !owners.exists) return [];
  const p = String(relPath || '').replace(/\\/g, '/');
  const out = [];
  for (const e of owners.entries) {
    if (!globRe(e.glob).test(p)) continue;
    for (const o of e.owners) if (!out.includes(o)) out.push(o);
  }
  return out;
}

// ---------- kom merge --report ----------

function memRelOf(proj) {
  return path.relative(proj.root, proj.memDir).split(path.sep).join('/') || '.keep-memory';
}

// 与 sync.mjs 的 preview 同名不同义：这里返回行数组（前 2 行、单行 >96 字符截断）。
function preview(lines) {
  const rows = nonEmpty(lines);
  const shown = rows.slice(0, 2).map(r => (r.length > 96 ? `${r.slice(0, 95)}…` : r));
  if (rows.length > 2) shown.push(`… 另 ${rows.length - 2} 行`);
  return shown.length ? shown : ['（无内容）'];
}

export function cmdMerge(args = {}) {
  const proj = requireProject();
  const owners = readOwners(proj);
  const memRel = memRelOf(proj);
  const files = scanConflicts(proj);
  const total = files.reduce((n, f) => n + f.blocks.length, 0);

  if (args.flags && args.flags.json) {
    const payload = {
      memDir: proj.memDir,
      total,
      files: files.map(f => ({
        file: f.file,
        path: `${memRel}/${f.file}`,
        owners: ownersFor(owners, `${memRel}/${f.file}`),
        blocks: f.blocks.map(b => ({
          n: b.n, startLine: b.startLine, endLine: b.endLine, kind: b.kind,
          unclosed: b.unclosed || false, ours: b.ours, theirs: b.theirs,
        })),
      })),
    };
    console.log(JSON.stringify(payload, null, 2));
    if (total) process.exitCode = 1;
    return;
  }

  console.log('kom merge — 记忆层冲突报告（只读，不自动合并）');
  if (!total) {
    ok('无未解决冲突：记忆层文件中没有冲突标记');
    info('本命令只看文件内容；git 索引已标解决但文件仍留标记时，同样会报出来');
    return;
  }
  for (const f of files) {
    const rel = `${memRel}/${f.file}`;
    const who = ownersFor(owners, rel);
    console.log(`\n${rel}　${who.length ? `owner ${who.join(' ')}` : 'owner 未声明'}`);
    for (const b of f.blocks) {
      const k = CONFLICT_KINDS[b.kind] || { label: b.kind, verdict: '需人工处理' };
      console.log(`  #${b.n} L${b.startLine}–L${b.endLine} · ${k.label}${b.unclosed ? '（块未闭合）' : ''}`);
      for (const l of preview(b.ours)) console.log(`     ours    ${l}`);
      for (const l of preview(b.theirs)) console.log(`     theirs  ${l}`);
      console.log(`     判定    ${k.verdict}`);
    }
  }
  const stackable = files.reduce((n, f) => n + f.blocks.filter(b => b.kind === 'append' || b.kind === 'identical').length, 0);
  console.log('');
  warn(`合计 ${total} 处：可叠加 ${stackable} / 需裁决 ${total - stackable} · 未写入任何文件`);
  info('逐处处理后 git add <文件>，再跑 kom merge 确认归零；归属声明见 owners.md');
  process.exitCode = 1;
}

// ---------- kom doctor --team ----------

// 只检「硬事实」：被 git 跟踪没有、记忆层在不在库里、还有没有冲突标记。
// 忽略规则不靠读 .gitignore 文本猜（用户可能用全局 ignore），改为直接问 git。
export function teamChecks(proj) {
  const issues = [];
  const bad = (m) => issues.push({ level: 'bad', msg: m });
  const soft = (m) => issues.push({ level: 'warn', msg: m });
  const note = (m) => issues.push({ level: 'info', msg: m });

  const memRel = memRelOf(proj);
  const tracked = gitRun(proj.root, ['ls-files', '--', memRel]);
  if (tracked === null) {
    bad(`不是 git 仓库或 git 不可用（${proj.root}）：记忆层无法随 git 共享`);
    return issues;
  }
  const rows = tracked.split('\n').map(s => s.trim()).filter(Boolean);

  const personal = rows.filter(r => r.startsWith(`${memRel}/local/`));
  if (personal.length) {
    bad(`个人层被 git 跟踪（${personal.length} 个，如 ${personal[0]}）：local/ 只属于本机，入库会把判噪表 / 指标 / 压测账本带进历史`);
  }
  const stateFiles = rows.filter(r => /(?:^|\/)\.kom-(?:writer|lastver)\.json$|(?:^|\/)batches\/\.current$/.test(r));
  if (stateFiles.length) {
    bad(`本机状态文件被 git 跟踪：${stateFiles.join('、')}（含 pid / 主机 / 分支，换机即误报并行写）`);
  }

  const core = ['INDEX.md', 'decisions.md', 'conventions.md', 'open-loops.md', 'glossary.md'];
  const missing = core.filter(f => !rows.includes(`${memRel}/${f}`));
  if (missing.length === core.length) bad(`记忆层没有任何文件入库（${memRel}）：项目层不随 git 共享，团队看不到`);
  else if (missing.length) soft(`记忆层文件未入库：${missing.join('、')}（可能是有意只共享部分）`);
  else ok(`记忆层已入库：${memRel}（${rows.length} 个文件）`);

  // check-ignore -q：被忽略时无输出（gitRun 返回 ''），未忽略时退出码 1（返回 null）。
  // 探针路径不需要真实存在——--no-index 按规则判定。
  if (!personal.length && gitRun(proj.root, ['check-ignore', '-q', '--no-index', `${memRel}/local/__kom_probe__`]) === null) {
    soft(`${memRel}/local/ 未被 git 忽略：现在没入库只是还没 add —— 建议写进 .gitignore（kom init 生成的项目已自带）`);
  }

  const conflicts = scanConflicts(proj);
  const n = conflicts.reduce((a, f) => a + f.blocks.length, 0);
  if (n) bad(`记忆层还有 ${n} 处冲突标记：跑 kom merge 看条目级报告（可叠加 / 需裁决分开列）`);

  const owners = readOwners(proj);
  if (!owners.exists) {
    note(`未声明 ${OWNERS_FILE}（可选）：团队场景下 kom merge 报告无法指出每条归谁`);
  } else if (owners.empty) {
    note(`${OWNERS_FILE} 还没有归属行（可选）：团队场景下 kom merge 报告无法指出每条归谁`);
  } else if (owners.problems.length) {
    for (const p of owners.problems) bad(`${OWNERS_FILE}：${p}`);
  } else {
    const uncovered = core.filter(f => ownersFor(owners, `${memRel}/${f}`).length === 0);
    if (uncovered.length) note(`owners 未覆盖：${uncovered.join('、')}（未声明 ≠ 无主，只是报告里显示未声明）`);
    else ok(`owners 已覆盖记忆层核心文件（${owners.entries.length} 条归属）`);
  }
  return issues;
}

export function cmdDoctorTeam() {
  const proj = requireProject();
  console.log('kom doctor --team — 团队协作卫生（git 共享面）');
  const issues = teamChecks(proj);
  for (const it of issues) {
    if (it.level === 'bad') warn(it.msg);
    else info(it.msg);
  }
  const bads = issues.filter(i => i.level === 'bad').length;
  const softs = issues.filter(i => i.level === 'warn').length;
  const notes = issues.filter(i => i.level === 'info').length;
  if (!bads) {
    ok(`无阻断项${softs ? `（${softs} 项建议 / ${notes} 项提示）` : ''}`);
  } else {
    warn(`合计 ${bads} 项问题${softs ? ` / ${softs} 项建议` : ''}${notes ? ` / ${notes} 项提示` : ''}`);
    process.exitCode = 1;
  }
}
