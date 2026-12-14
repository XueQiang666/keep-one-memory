// assertions.mjs — 记忆断言冒烟（M10，0.0.29）
// 记忆里可机械验证的断言（文件存在 / 命令可用 / 配置项存在）定期抽查。语法：
//   [verify: file <路径>]    文件或目录存在（相对路径按所在层根解析：全局层相对 global_home、
//                            项目层相对项目根——记忆里写的路径是「站在项目里看」的路径）
//   [verify: cmd <命令>]     命令在 PATH 上可找到（纯文件系统查找，不 spawn 子进程；
//                            Windows 认 PATHEXT 后缀，POSIX 认可执行位）
//   [verify: config <键>]    参数键已在 config.defaults.json 声明（项目覆盖不新增键，只查单点）
// 容错（M0-a 的教训：漏认等于无声失效）：全角冒号 `[verify：…]`、大小写 `VERIFY` 都认。
// 第三态纪律（评审档 §6 M10）：断言失败 ≠ 条目过期——报告建议改写为 `[断言失效 YYYY-MM-DD]`，
// 不自动标 [已过期]（不知道替代条目就标过期会制造悬空指针）；已标 [断言失效] 的行列出来
// 待人工复核，不再重复验证。脚本只报告不落笔（§九：只提案，不改写）。
// 零依赖，Node 18+。

import fs from 'node:fs';
import path from 'node:path';

import { GLOBAL_HOME, exists, oneline, readText, todayStr } from './base.mjs';
import { fenceStates } from './markdown.mjs';
import { GLOBAL_CONTENT_FILES } from './prefs.mjs';
import { PROJECT_FILES } from './base.mjs';
import { loadDefaults } from './config.mjs';
import { appendMetric } from './metrics.mjs';

const VERIFY_RE = /\[verify\s*[:：]\s*([A-Za-z_]+)\s+([^\]\r\n]+?)\s*\]/gi;
// 已失效标记：日期可选（约定带日期，手写可能漏）
const ASSERT_FAILED_RE = /\[\s*断言失效\s*(\d{4}-\d{2}-\d{2})?\s*\]/;
export const ASSERT_TYPES = ['file', 'cmd', 'config'];

// PATH 查找：不 spawn（沙箱与受限环境里子进程不可靠），只做文件系统存在性检查。
export function cmdAvailable(name) {
  const nm = String(name || '').trim().replace(/^"(.*)"$/, '$1');
  if (!nm || /[\\/]/.test(nm)) return false; // 带路径的按字面找没有意义，交给 file 断言
  const exts = process.platform === 'win32'
    ? String(process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').map(e => e.trim().toLowerCase()).filter(Boolean)
    : [''];
  const dirs = String(process.env.PATH || '').split(path.delimiter)
    .map(d => d.trim().replace(/^"(.*)"$/, '$1')).filter(Boolean);
  for (const dir of dirs) {
    const base = path.join(dir, nm);
    if (executableFile(base)) return true;
    for (const ext of exts) {
      if (nm.toLowerCase().endsWith(ext)) continue; // 命令名自带后缀：只查原名，不叠加
      if (executableFile(base + ext)) return true;
    }
  }
  return false;
}

function executableFile(p) {
  try {
    const st = fs.statSync(p);
    if (!st.isFile()) return false;
    if (process.platform === 'win32') return true;
    return (st.mode & 0o111) !== 0;
  } catch { return false; }
}

// 单条断言验证。返回 true / false；未知类型返回 null（不冒充通过，也不算失败）。
export function verifyAssertion(type, target, root) {
  const t = String(target || '').trim();
  if (!t) return false;
  if (type === 'file') return exists(path.resolve(root, t));
  if (type === 'cmd') return cmdAvailable(t.split(/\s+/)[0]);
  if (type === 'config') return !!loadDefaults().params[t];
  return null;
}

// 单文件断言扫描（fence 内不扫：代码示例里的 verify 是讲用法，不是断言）。
function scanFileAssertions(p, file, layer, root, out) {
  const md = readText(p);
  if (md == null) return 0;
  const lines = md.split(/\r?\n/);
  const fence = fenceStates(lines);
  let count = 0;
  lines.forEach((line, i) => {
    if (fence[i]) return;
    if (ASSERT_FAILED_RE.test(line)) {
      out.push({ layer, file, line: i + 1, marked: true, date: (line.match(ASSERT_FAILED_RE) || [])[1] || null, text: oneline(line).slice(0, 80) });
      count++;
      return;
    }
    for (const m of line.matchAll(VERIFY_RE)) {
      out.push({ layer, file, line: i + 1, marked: false, type: m[1].toLowerCase(), target: m[2].trim(), text: oneline(line).slice(0, 80), root });
      count++;
    }
  });
  return count;
}

// 全量扫描：全局层 + 项目层数据文件。返回 { items, files }，items 已带验证结果。
export function scanAssertions(proj) {
  const items = [];
  let files = 0;
  for (const f of GLOBAL_CONTENT_FILES) {
    files++;
    scanFileAssertions(path.join(GLOBAL_HOME, f), f, '全局', GLOBAL_HOME, items);
  }
  for (const f of PROJECT_FILES) {
    files++;
    scanFileAssertions(path.join(proj.memDir, f), f, '项目', proj.root, items);
  }
  let pass = 0, fail = 0, unknown = 0, marked = 0;
  for (const it of items) {
    if (it.marked) { marked++; continue; }
    const r = verifyAssertion(it.type, it.target, it.root);
    it.ok = r;
    if (r === true) pass++;
    else if (r === false) fail++;
    else unknown++;
  }
  const byType = {};
  for (const it of items) {
    if (it.marked) continue;
    byType[it.type] = (byType[it.type] || 0) + 1;
  }
  return { items, files, pass, fail, unknown, marked, byType };
}

// 报告。失败的处置建议写死第三态文案——agent 照抄改写即可，语义判断（改完标什么）留给人。
export function formatAssertReport(res, today) {
  const typeSummary = Object.entries(res.byType).map(([k, v]) => `${k} ${v}`).join(' · ') || '无';
  const lines = [
    `# kom reflect --assert — 记忆断言冒烟（${today}）`,
    `# 扫描量：全局 ${GLOBAL_CONTENT_FILES.length} 文件 + 项目 ${PROJECT_FILES.length} 文件 / 断言 ${res.items.length - res.marked} 条（${typeSummary}）· 已标记失效 ${res.marked} 条`,
  ];
  const failures = res.items.filter(it => it.ok === false);
  const unknowns = res.items.filter(it => it.ok === null);
  if (!res.items.length) {
    lines.push('未发现断言标记：写法 `[verify: file <路径>]`（file 存在 / cmd 在 PATH / config 参数键已声明）。');
    lines.push('零断言 ≠ 零扫描：上面一行是本次扫描量；不确定就写 [待验证]，能机械验证的写 [verify: …]。');
    return lines.join('\n');
  }
  lines.push(`通过 ${res.pass} / 失败 ${res.fail}${res.unknown ? ` / 无法验证 ${res.unknown}` : ''}${res.marked ? ` / 已标记失效 ${res.marked}` : ''}`);
  if (failures.length) {
    lines.push('');
    lines.push(`失败断言 ${failures.length} 条（脚本不改写；建议把该标记改写为 [断言失效 ${today}]，人工复核后再定 [已过期 → 见 X] 或恢复——直接标 [已过期] 会制造悬空指针）：`);
    for (const it of failures) {
      const why = it.type === 'file' ? '文件或目录不存在'
        : it.type === 'cmd' ? 'PATH 上找不到（不 spawn，纯文件系统检查）'
          : it.type === 'config' ? '参数键未在 config.defaults.json 声明'
            : '无法验证';
      lines.push(`  - ${it.layer}/${it.file}:${it.line} ${it.type} ${it.target} → ${why}`);
    }
  }
  if (unknowns.length) {
    lines.push('');
    lines.push(`未知类型 ${unknowns.length} 条（不冒充通过；支持 ${ASSERT_TYPES.join(' / ')}）：`);
    for (const it of unknowns) lines.push(`  - ${it.layer}/${it.file}:${it.line} ${it.type} ${it.target}`);
  }
  const marked = res.items.filter(it => it.marked);
  if (marked.length) {
    lines.push('');
    lines.push(`已标记失效 ${marked.length} 条（第三态，待人工复核后转 [已过期] 或恢复）：`);
    for (const it of marked) lines.push(`  - ${it.layer}/${it.file}:${it.line}${it.date ? `（${it.date}）` : ''}「${it.text}」`);
  }
  if (!failures.length && !unknowns.length) {
    lines.push('');
    lines.push(`全部通过：${res.pass} 条断言全绿（扫描量见首行）。`);
  }
  return lines.join('\n');
}

// 命令入口（--assert）：扫全局 + 项目两层，验证并报告。与 --replay / improve 同类：
// 不改写任何记忆、不动版本、不写当日快照，只落 metrics（cmd:"assert"）。
// 失败断言的第三态标记由 agent 照报告建议改写——脚本只提案不落笔（§九）。
export function cmdAssert(proj) {
  const res = scanAssertions(proj);
  console.log(formatAssertReport(res, todayStr()));
  try {
    appendMetric(proj, {
      cmd: 'assert', files: res.files, asserts: res.items.length - res.marked,
      pass: res.pass, fail: res.fail, unknown: res.unknown, marked: res.marked,
    });
  } catch { /* 指标落盘失败不阻塞冒烟；真实写失败已由账本层打 stderr（O-09） */ }
}
