// groups-au.mjs — 组 222：架构守卫：源码形态 / 依赖方向（O-07，2026-12-13）
// 只放「读源码字符串」的架构断言（原 groups-e 组 46-49 的 30 处 libSource 调用）。
// 这些断言测的是源码形态而非行为：重构/改名会让它们红，这是有意的守卫成本；
// 集中在一组，行为组就不会被形态改动误伤。禁止重排既有组号，本组只能追加为 N+1。
import fs from 'node:fs';
import path from 'node:path';

import { KOM_DIR_FOR_TEST, assert, group, read } from '../selftest-harness.mjs';

function G222() {
  group('架构守卫：源码形态 / 依赖方向（源码改动即可能红）');

  const libDir = path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib');
  const libSource = (f) => read(path.join(libDir, f)) || '';
  const files = fs.readdirSync(libDir).filter(f => f.endsWith('.mjs'));
  const deps = new Map();
  for (const f of files) {
    const set = new Set();
    for (const m of libSource(f).matchAll(/from\s+['"]\.\/([^'"]+)['"]/g)) set.add(m[1]);
    deps.set(f, set);
  }
  const missing = [];
  for (const [f, set] of deps) for (const d of set) if (!files.includes(d)) missing.push(`${f} → ${d}`);
  assert('本地 import 均指向存在的模块', missing.length === 0, missing.join('、'));
  // Q2-03：守卫自身不能 0 采集——依赖边必须有非零下界
  const edgeCount = [...deps.values()].reduce((n, s) => n + s.size, 0);
  assert('依赖边采集非空', edgeCount > 0, `采集到 ${edgeCount} 条（文件 ${files.length}）`);

  const state = new Map(); // 1 = 访问中，2 = 已完成
  const cycles = [];
  const dfs = (f, trail) => {
    const st = state.get(f) || 0;
    if (st === 2) return;
    if (st === 1) { cycles.push([...trail, f].join(' → ')); return; }
    state.set(f, 1);
    for (const d of deps.get(f) || []) dfs(d, [...trail, f]);
    state.set(f, 2);
  };
  for (const f of files) dfs(f, []);
  assert('模块依赖无环', cycles.length === 0, cycles.slice(0, 3).join(' | '));

  assert('markdown 四件套齐全', ['sectionBounds', 'itemBlocks', 'firstOpenItem', 'markerBlock']
    .every(n => new RegExp(`export function ${n}\\(`).test(libSource('markdown.mjs'))));
  assert('公共常量模块齐全', ['ARCHIVE_FILE', 'DECISIONS_ARCHIVE_FILE', 'LOG_ARCHIVE_DIR']
    .every(n => new RegExp(`export const ${n}\\b`).test(libSource('paths.mjs'))));
  // Q3-03：记忆层位置单点 / 登记册行判定单点 / 路径同一性单点
  assert('记忆层位置常量单点定义', /export const MEM_DIR_RELS = \['\.keep-memory', 'docs\/memory'\]/.test(libSource('project.mjs'))
    && /for \(const rel of MEM_DIR_RELS\)/.test(libSource('project.mjs')), 'findProject 未用 MEM_DIR_RELS');
  assert('findOrphanMemDir 使用 MEM_DIR_RELS', /for \(const rel of MEM_DIR_RELS\)/.test(libSource('project.mjs')));
  assert('recall 使用 MEM_DIR_RELS', /MEM_DIR_RELS/.test(libSource('recall.mjs')));
  const rowDefs = files.filter(f => /\b(?:export\s+)?const\s+isRow\s*=/.test(libSource(f)));
  assert('registry isRow 只有一处定义', rowDefs.length === 1 && rowDefs[0] === 'registry-read.mjs', rowDefs.join('、'));
  assert('registry 复用共享 isRow', /import\s*\{[^}]*\bisRow\b[^}]*\}\s*from\s*['"]\.\/registry-read\.mjs['"]/.test(libSource('registry.mjs')));

  // 分层方向锁：读侧不反向依赖写侧命令层，机械瘦身不依赖读侧
  assert('tidy 不反向依赖 recall', !/from\s+['"]\.\/recall\.mjs['"]/.test(libSource('tidy.mjs')));
  assert('search 不依赖写侧 tidy', !/from\s+['"]\.\/tidy\.mjs['"]/.test(libSource('search.mjs')));
  assert('recall 不依赖 batch 命令层', !/from\s+['"]\.\/batch\.mjs['"]/.test(libSource('recall.mjs')));
  // AF-1：分层守护从「三条禁边」升级为「read 侧只许碰只读面」——
  // 禁边拦不住没列进清单的边（recall → reflect 就是这么漏的），所以对 reflect 单独加正向规则。
  assert('AF-1 recall 不 import reflect 写侧', !/from\s+['"]\.\/reflect\.mjs['"]/.test(libSource('recall.mjs')));
  assert('AF-1 recall 走 reflect 只读面', /from\s+['"]\.\/reflect-read\.mjs['"]/.test(libSource('recall.mjs')));
  assert('AF-1 reflect 仍 re-export 只读面（旧调用点不破）', /export \* from '\.\/reflect-read\.mjs'/.test(libSource('reflect.mjs')));
  // 只读层的依赖面白名单在组 117（表驱动，覆盖 recall 之外的读侧模块）
  assert('分区解析单点（tidy）', !/function\s+(sectionBounds|itemBlocks)\s*\(/.test(libSource('tidy.mjs')));
  assert('分区解析单点（recall）', !/function\s+batonSection\s*\(/.test(libSource('recall.mjs')));

  // 结构契约单点：分区边界 / 子分区 / 条目 / 勾选框 / 最后更新只在 markdown.mjs 定义
  const mdSrc = libSource('markdown.mjs');
  assert('结构契约常量在 markdown.mjs 单点定义',
    ['SECTION_BOUNDARY_RE', 'SECTION_TITLE_RE', 'SUBSECTION_LINE_RE', 'ITEM_LINE_RE',
      'OPEN_CHECKBOX_RE', 'DONE_CHECKBOX_RE', 'QUOTE_LINE_RE', 'LAST_UPDATE_RE']
      .every(k => new RegExp(`export const ${k} =`).test(mdSrc)));
  assert('各模块不内联分区边界正则（markdown.mjs 之外）',
    files.filter(f => f !== 'markdown.mjs').every(f => !/\^##\\s\+/.test(libSource(f))));
  const inlineTitleMatchers = files.filter(f => f !== 'markdown.mjs' && /\^##\\s\*/.test(libSource(f)));
  assert('分区标题匹配变体已被采集（防守卫 0 采集）', inlineTitleMatchers.length > 0, inlineTitleMatchers.join(','));
  assert('firstOpenItem 与 status 计数共用 checkbox 规则',
    /OPEN_CHECKBOX_RE/.test((mdSrc.split('export function firstOpenItem')[1] || '').slice(0, 500)));
  assert('search依赖公共searchUnits解析', /import\s*\{[^}]*searchUnits[^}]*\}\s*from\s*['"]\.\/markdown\.mjs['"]/.test(libSource('search.mjs')));

  // 源码契约：缓存按写入纪元失效；机械状态写不推进纪元（避免无谓重算）
  assert('MEMVER 缓存按 WRITE_EPOCH 失效', /WRITE_EPOCH/.test(libSource('memory.mjs')) && /memCache/.test(libSource('memory.mjs')));
  const baseSrc = libSource('base.mjs');
  const quietBody = (baseSrc.split('export function writeTextQuiet')[1] || '').slice(0, 200);
  assert('机械状态写不推进写入纪元', !/WRITE_EPOCH\+\+/.test(quietBody), quietBody);

  // 模块接入契约：写命令模块必须经过写锁
  assert('写命令模块均接入写锁', ['loops.mjs', 'batch.mjs', 'tidy.mjs']
    .every(f => /from\s+['"]\.\/lock\.mjs['"]/.test(libSource(f))));
  assert('全局层写模块均接入写锁', ['prefs.mjs', 'registry.mjs', 'memory.mjs', 'wire.mjs']
    .every(f => /from\s+['"]\.\/lock\.mjs['"]/.test(libSource(f))));
  assert('lock 模块只用低层依赖', !/from\s+['"]\.\/(recall|tidy|batch|search)\.mjs['"]/.test(libSource('lock.mjs')));

  // 死代码/残注释清理的源码契约
  assert('NEXT_ITEM_ANY_RE 已清', !/NEXT_ITEM_ANY_RE/.test(libSource('base.mjs')));
  assert('scaffold forceFiles 已清', !/forceFiles/.test(libSource('project.mjs')));
  assert('git.mjs 尾部残注释已清', !/登记册路径列比较/.test(libSource('git.mjs')));

  // R9 / R10 单一来源：路径归一 / 日期校验 / 日毫秒常量各只有一处定义，调用方复用
  const defFiles = (re) => files.filter(f => re.test(libSource(f)));
  const normDefs = defFiles(/\bfunction\s+normPath\s*\(|\b(?:const|let|var)\s+normPath\s*=/);
  assert('normPath 只有 platform.mjs 一处定义', normDefs.length === 1 && normDefs[0] === 'platform.mjs', normDefs.join('、'));
  assert('repair/sync 复用 platform.normPath', ['repair.mjs', 'sync.mjs']
    .every(f => /import\s*\{[^}]*\bnormPath\b[^}]*\}\s*from\s*['"]\.\/platform\.mjs['"]/.test(libSource(f))));
  const validDayDefs = defFiles(/\bfunction\s+validDay\s*\(|\b(?:const|let|var)\s+validDay\s*=/);
  assert('validDay 只有 markdown.mjs 一处定义', validDayDefs.length === 1 && validDayDefs[0] === 'markdown.mjs', validDayDefs.join('、'));
  assert('capture 复用 markdown.validDay', /import\s*\{[^}]*\bvalidDay\b[^}]*\}\s*from\s*['"]\.\/markdown\.mjs['"]/.test(libSource('capture.mjs')));
  const dayMsDefs = defFiles(/\b(?:const|let|var)\s+DAY_MS\s*=/);
  assert('DAY_MS 只有 runtime.mjs 一处定义', dayMsDefs.length === 1 && dayMsDefs[0] === 'runtime.mjs', dayMsDefs.join('、'));
  assert('boot-log 复用 runtime.DAY_MS', /import\s*\{[^}]*\bDAY_MS\b[^}]*\}\s*from\s*['"]\.\/runtime\.mjs['"]/.test(libSource('boot-log.mjs')));
  // A3：小时 / 天毫秒常量单点回潮守卫（HOUR_MS 同点，lib 不再裸写 86400000 / 3600000 / 3600e3）
  const hourMsDefs = defFiles(/\b(?:const|let|var)\s+HOUR_MS\s*=/);
  assert('HOUR_MS 只有 runtime.mjs 一处定义', hourMsDefs.length === 1 && hourMsDefs[0] === 'runtime.mjs', hourMsDefs.join('、'));
  const bareMs = files.filter(f => f !== 'runtime.mjs' && /\b(?:86400000|3600000|3600e3)\b/.test(libSource(f)));
  assert('lib 不再裸写日/时毫秒常量（走 runtime.DAY_MS / HOUR_MS）', bareMs.length === 0, bareMs.join('、'));
  // A4：同分次级排序统一码点序 cmpStr，不依赖运行机 ICU locale
  const cmpDefs = defFiles(/\bfunction\s+cmpStr\s*\(|\b(?:const|let|var)\s+cmpStr\s*=/);
  assert('cmpStr 只有 runtime.mjs 一处定义', cmpDefs.length === 1 && cmpDefs[0] === 'runtime.mjs', cmpDefs.join('、'));
  const localeSort = files.filter(f => /\.localeCompare\s*\(/.test(libSource(f)));
  assert('lib 不再使用 localeCompare（统一 cmpStr 码点序）', localeSort.length === 0, localeSort.join('、'));
}

export const groups = [{ n: 222, fn: G222 }];
