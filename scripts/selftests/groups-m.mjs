// groups-m.mjs — 交付物与文档契约组（组 102 起）
// 单独成文件：groups-f（57KB）已贴近 60KB 体积契约，新增契约组不再往里塞。
import path from 'node:path';

import { KOM_DIR_FOR_TEST, assert, assertIncludes, group, read } from '../selftest-harness.mjs';

// ---------- 组 102：版本三处一致 + 更新日志不回流 SKILL.md ----------
// 背景：更新日志曾整段长在 SKILL.md 里（32 个版本 / 275 行 / 42KB），而 SKILL.md
// 每次被加载都进模型上下文——历史不该按「每会话一次」付费。日志迁往 CHANGELOG.md 后，
// 这里把「三处版本一致」与「日志不得回流」变成机械约束，否则下次顺手又写回去。
function G102() {
  group('版本三处一致 + 更新日志不回流（V1–V5）');
  const root = KOM_DIR_FOR_TEST;
  const skill = read(path.join(root, 'SKILL.md')) || '';
  const changelog = read(path.join(root, 'CHANGELOG.md')) || '';
  const pkgRaw = read(path.join(root, 'package.json')) || '{}';
  let pkg = {};
  try { pkg = JSON.parse(pkgRaw); } catch { /* 下面断言会点名 */ }

  assert('V1 CHANGELOG.md 存在且非空', changelog.length > 1024, `${changelog.length}B`);
  assertIncludes('V1 CHANGELOG 有版本倒序说明', changelog.slice(0, 400), '最新在上');

  // V7（2026-12-19 版本流程）：日常改动不升版本，同批写进 `[未发布]`；分类固定 新增 → 变更 → 修复
  const firstH2 = ((changelog.match(/^## .*$/m) || [''])[0]).trim();
  assert('V7 CHANGELOG 顶部是 [未发布] 段', firstH2 === '## [未发布]', firstH2);
  const unreleased = (() => {
    const start = changelog.indexOf('## [未发布]');
    if (start === -1) return '';
    const rest = changelog.slice(start + '## [未发布]'.length);
    const next = rest.search(/^## /m);
    return next === -1 ? rest : rest.slice(0, next);
  })();
  const cats = [...unreleased.matchAll(/^### (.+)$/gm)].map(m => m[1].trim());
  const CATS = ['新增', '变更', '修复'];
  assert('V7 未发布段只用 新增 / 变更 / 修复 三类', cats.every(c => CATS.includes(c)), cats.join(' / ') || '无');
  const catIdx = cats.map(c => CATS.indexOf(c));
  assert('V7 未发布段分类顺序固定 新增 → 变更 → 修复',
    catIdx.every((x, i) => i === 0 || catIdx[i - 1] < x), cats.join(' → ') || '无');
  const agents = read(path.join(root, 'AGENTS.md')) || '';
  assertIncludes('V7 版本升级规则写在 AGENTS.md（未发布段流程）', agents, '[未发布]');
  assertIncludes('V7 AGENTS.md 写明无许可不许升版本', agents, '不许升版本');
  assert('V7 SKILL.md 不再承载版本升级规则', !/^## 版本与升级规则\s*$/m.test(skill), '');

  const fm = skill.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const fmText = fm ? fm[1] : '';
  // Agent Skills 规范只允许 6 个顶层字段；version 等扩展只能放 metadata（否则 skills-ref validate 拒收）
  const ALLOWED_FM = ['allowed-tools', 'compatibility', 'description', 'license', 'metadata', 'name'];
  const topKeys = [...fmText.matchAll(/^([A-Za-z][A-Za-z0-9-]*):/gm)].map(m => m[1]);
  const badKeys = topKeys.filter(k => !ALLOWED_FM.includes(k));
  assert('V2 frontmatter 只含规范允许的顶层字段', badKeys.length === 0, `多余字段：${badKeys.join(',') || '无'}`);
  assert('V2 frontmatter 必需字段 name/description 齐全',
    topKeys.includes('name') && topKeys.includes('description'), topKeys.join(','));
  assert('V2 frontmatter 声明 allowed-tools 放行 node 脚本（空格分隔，模式内无空格）',
    /^allowed-tools:\s*Bash\(node:\*\)\s*$/m.test(fmText), topKeys.join(','));
  // metadata 块（块映射里的缩进行），版本号在其下
  const metaLines = [];
  {
    let inMeta = false;
    for (const line of fmText.split(/\r?\n/)) {
      if (/^metadata:\s*$/.test(line)) { inMeta = true; continue; }
      if (inMeta && /^\s+\S/.test(line)) metaLines.push(line);
      else if (inMeta) break;
    }
  }
  const meta = metaLines.join('\n');
  const skillVer = (meta.match(/^\s+version:\s*["']?(\d+\.\d+\.\d+)["']?\s*$/m) || [])[1] || null;
  assert('V2 SKILL.md frontmatter metadata.version 有版本', !!skillVer, String(skillVer));
  assert('V2 SKILL.md 与 package.json 版本一致', !!skillVer && skillVer === pkg.version,
    `skill=${skillVer} pkg=${pkg.version}`);

  const top = changelog.match(/^## (\d+\.\d+\.\d+) — (\d{4}-\d{2}-\d{2})$/m);
  assert('V3 CHANGELOG 首个版本段与 SKILL.md 一致', !!top && top[1] === skillVer,
    `changelog=${top && top[1]} skill=${skillVer}`);
  assert('V3 CHANGELOG 首个版本段带合法日期', !!top && /^\d{4}-\d{2}-\d{2}$/.test(top[2]), String(top && top[2]));
  // README / quickstart 里钉死的安装 tag 要跟当前版本走，否则新版本发布后入口还教人装旧版
  for (const f of ['README.md', 'README.en.md', 'references/quickstart.md']) {
    const doc = read(path.join(root, f)) || '';
    const pins = [...doc.matchAll(/keep-one-memory[#@]v(\d+\.\d+\.\d+)/g)].map(m => m[1]);
    assert(`V8 ${f} 的安装示例 tag 与当前版本一致`, pins.length > 0 && pins.every(v => v === skillVer), pins.join(',') || '无');
  }

  const heads = [...changelog.matchAll(/^## (\d+\.\d+\.\d+) — (\d{4}-\d{2}-\d{2})$/gm)].map(m => m[1]);
  const anyVer = [...changelog.matchAll(/^## \d+\.\d+\.\d+.*$/gm)].map(m => m[0]);
  assert('V4 每个版本条目都有日期（标题格式统一）', heads.length === anyVer.length,
    `带日期 ${heads.length} / 版本标题 ${anyVer.length}`);
  assert('V4 版本号唯一', new Set(heads).size === heads.length, heads.join(','));
  const cmp = (a, b) => {
    const x = a.split('.').map(Number), y = b.split('.').map(Number);
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
    return 0;
  };
  const desc = heads.every((v, i) => i === 0 || cmp(v, heads[i - 1]) < 0);
  assert('V4 版本严格降序（最新在上）', heads.length > 1 && desc, heads.slice(0, 4).join(' > '));

  // 回流守卫：SKILL.md 一旦再出现日志标题或版本小节，立刻判红
  assert('V5 SKILL.md 不再有「## 更新日志」分区', !/^##\s*更新日志\s*$/m.test(skill), '日志回流了');
  assert('V5 SKILL.md 不含版本小节标题', !/^#{2,3}\s+\d+\.\d+\.\d+/m.test(skill), '版本条目回流了');
  assertIncludes('V5 SKILL.md 指向 CHANGELOG.md', skill.slice(0, 2000), 'CHANGELOG.md');
  // 预算：UG-07 起入口每次加载都进上下文，压到 8KB 以内；超了说明又在往入口堆历史/细节
  assert('V5 SKILL.md 体积在预算内（≤8KB）', Buffer.byteLength(skill) <= 8 * 1024,
    `${(Buffer.byteLength(skill) / 1024).toFixed(1)}KB`);

  // V6 标准骨架：入口是「技能卡」而不是「能力说明书」——frontmatter 要有平台元数据，
  // 正文要能回答「何时用 / 按什么清单做 / 产出什么形态」三问，否则模型得读完整篇才动手。
  assert('V6 frontmatter 带 openclaw 元数据', /openclaw/.test(meta) && /emoji/.test(meta), meta);
  assert('V6 frontmatter 声明 node 依赖', /bins/.test(meta) && /node/.test(meta), meta);
  const skeleton = ['## 何时使用', '## 执行清单', '## 输出标准'];
  const missSkel = skeleton.filter(h => !new RegExp(`^${h}`, 'm').test(skill));
  assert('V6 SKILL.md 有标准三段骨架', missSkel.length === 0, `缺：${missSkel.join(' / ')}`);
  assert('V6 骨架顺序符合「何时用 → 怎么执行 → 产出形态」',
    skill.indexOf('## 何时使用') < skill.indexOf('## 执行清单') &&
    skill.indexOf('## 执行清单') < skill.indexOf('## 输出标准'),
    `何时使用@${skill.indexOf('## 何时使用')} 执行清单@${skill.indexOf('## 执行清单')} 输出标准@${skill.indexOf('## 输出标准')}`);
}

export const groups = [
  // 组 102：版本三处一致 + 日志不回流（V1–V5）
  { n: 102, fn: G102 },
];
