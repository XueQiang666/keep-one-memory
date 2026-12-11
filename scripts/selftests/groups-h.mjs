// 组 78：M5 参数单点与调参账本（0.0.26）
// 验收口径（评审档 §6 M5）：
//   ① 默认值只在 config.defaults.json 写一次（源码扫描：无旧常量、cfg 键都声明过）
//   ② 项目只能覆盖 scope=project；跨项目参数写进项目配置必须报错，不能静默忽略
//   ③ 每次 set/unset 必须带 --basis，账本记 {日期, 参数, 旧值, 新值, 依据}，回滚只改一行
//   ④ 改配置必须真的改变行为（阈值/预算各验一处），不是只改显示
import fs from 'node:fs';
import path from 'node:path';

import { DAYS_AGO, KOM_DIR_FOR_TEST, MEM, TODAY, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';
import { SIMILARITY_TIERS } from '../lib/text-sim.mjs';

const LIB = path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib');
const DEFAULTS = path.join(KOM_DIR_FOR_TEST, 'config.defaults.json');

function libSource() {
  let out = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'kom.mjs')) || '';
  for (const f of fs.readdirSync(LIB).filter(x => x.endsWith('.mjs'))) out += `\n${read(path.join(LIB, f)) || ''}`;
  return out;
}

function tuningRows(s) {
  return (read(path.join(MEM(s), 'local', 'reflect', 'tuning.jsonl')) || '')
    .split('\n').filter(Boolean)
    .map(l => { try { return JSON.parse(l); } catch { return null; } })
    .filter(Boolean);
}

function G78() {
  group('M5 参数单点与调参账本');

  // ---------- 单点：默认值文件自洽 + 代码无同义字面量 ----------
  {
    const raw = read(DEFAULTS);
    let cfg = null;
    try { cfg = JSON.parse(raw || ''); } catch { /* 下面断言报 */ }
    assert('M5 默认值文件可解析', !!cfg && !!cfg.params, String(raw).slice(0, 120));
    const params = (cfg && cfg.params) || {};
    const keys = Object.keys(params);
    assert('M5 参数数量与已知面一致', keys.length === 51, `实际 ${keys.length}`);

    const badMeta = keys.filter((k) => {
      const m = params[k] || {};
      return !m.label || !m.why || !m.type || !m.scope || !Object.prototype.hasOwnProperty.call(m, 'value');
    });
    assert('M5 每个参数都有 label / why / type / scope / value', badMeta.length === 0, badMeta.join('、'));

    assert('M5 跨项目阈值默认值等于相似度档位',
      params['cross.simMin'].value === SIMILARITY_TIERS.related
      && params['cross.promotedMin'].value === SIMILARITY_TIERS.rewrite
      && params['global.dupSim'].value === SIMILARITY_TIERS.rewrite, '');

    const scopes = new Set(keys.map(k => params[k].scope));
    assert('M5 scope 只有 project / global', scopes.size === 2 && scopes.has('project') && scopes.has('global'), [...scopes].join(','));

    // 源码里写入过的 cfg 键必须都在默认值里声明（拼错键不会等到运行时才炸）
    const src = libSource().replace(/\/\/[^\n]*/g, '');
    const used = new Set([...src.matchAll(/cfg(?:Int|Num|List)?\(\s*[^,()]+,\s*'([^']+)'/g)].map(m => m[1]));
    const undeclared = [...used].filter(k => !params[k]);
    assert('M5 代码引用的参数都已声明', undeclared.length === 0, undeclared.join('、'));
    assert('M5 声明的参数确实被代码使用', keys.every(k => used.has(k)), keys.filter(k => !used.has(k)).join('、'));

    const legacy = ['REFLECT_STALE_DAYS', 'REFLECT_TOKEN_MIN_FILES', 'REFLECT_QUOTED_MIN_FILES',
      'REFLECT_MISSING_CAP', 'MISS_LEDGER_DAYS', 'CROSS_SIM_MIN', 'CROSS_PROMOTED_MIN',
      'GLOBAL_TIMELINESS_DAYS', 'LEARNED_MIN_PROJECTS', 'LOOPS_BUDGET_BYTES', 'LOAD_BUDGET_BYTES',
      'DECISIONS_WARN_BYTES', 'TIDY_DAYS_DEFAULT', 'TIDY_STUB_DAYS', 'GLOBAL_BUDGET_BYTES']
      .filter(k => new RegExp(`\\b${k}\\b`).test(src));
    assert('M5 旧常量已从代码移除（默认值单点）', legacy.length === 0, legacy.join('、'));
  }

  // ---------- CLI 契约：拒收要响，不能静默 ----------
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);

    const list = kom(['config'], s);
    assert('M5 config 列出参数', list.code === 0 && list.out.includes('reflect.staleDays')
      && list.out.includes('跨项目单点'), list.out + list.err);
    assertIncludes('M5 列表区分项目可覆盖与跨项目锁定', list.out, '锁定');

    const noBasis = kom(['config', 'set', 'reflect.staleDays', '7'], s);
    assert('M5 set 缺依据退出 1', noBasis.code === 1, noBasis.out + noBasis.err);
    assertIncludes('M5 缺依据点名 --basis', noBasis.err, '--basis');

    const globalKey = kom(['config', 'set', 'cross.simMin', '0.5', '--basis', '想按项目调'], s);
    assert('M5 跨项目参数拒绝项目覆盖', globalKey.code === 1, globalKey.out + globalKey.err);
    assertIncludes('M5 跨项目拒绝说明单点理由', globalKey.err, '跨项目参数');

    const outRange = kom(['config', 'set', 'reflect.staleDays', '0', '--basis', '试试零天'], s);
    assert('M5 越界值拒收', outRange.code === 1 && outRange.err.includes('不能小于'), outRange.out + outRange.err);

    const notInt = kom(['config', 'set', 'reflect.staleDays', 'abc', '--basis', '想试试非数字会被怎么处理'], s);
    assert('M5 类型不符拒收', notInt.code === 1 && notInt.err.includes('要整数'), notInt.out + notInt.err);

    const unknown = kom(['config', 'set', 'reflect.nosuch', '1', '--basis', '想试试未知键会被怎么处理'], s);
    assert('M5 未知参数拒收', unknown.code === 1 && unknown.err.includes('未知参数'), unknown.out + unknown.err);

    const contradiction = kom(['config', 'set', 'budget.loopsKB', '20', '--basis', '想让棒更长'], s);
    assert('M5 参数矛盾拒收', contradiction.code === 1 && contradiction.err.includes('参数矛盾'), contradiction.out + contradiction.err);

    const ro = kom(['config', 'set', 'reflect.staleDays', '7', '--basis', '只读下试写'], s, { env: { KOM_READ_ONLY: '1' } });
    assert('M5 只读模式拒写', ro.code === 1 && ro.err.includes('只读模式'), ro.out + ro.err);
    const roRead = kom(['config'], s, { env: { KOM_READ_ONLY: '1' } });
    assert('M5 只读模式允许查看', roRead.code === 0, roRead.out + roRead.err);

    assert('M5 拒收没有留下配置文件', !fs.existsSync(path.join(MEM(s), 'config.json')), '');
  }

  // ---------- 写入 / 行为 / 回滚 / 账本 ----------
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'decisions.md'),
      `# 决策\n\n- ${DAYS_AGO(10)} · [待确认] 十天前的结论，等复核\n`);

    const before = kom(['reflect'], s);
    assert('M5 默认阈值 14 天时不报 10 天条目', before.code === 0 && !before.out.includes('十天前的结论'), before.out);

    const set = kom(['config', 'set', 'reflect.staleDays', '7', '--basis', '近两周候选 0 转化，先收窄到 7 天试跑'], s);
    assert('M5 set 成功', set.code === 0, set.out + set.err);
    const doc = JSON.parse(read(path.join(MEM(s), 'config.json')) || '{}');
    assert('M5 覆盖写入一行', doc['reflect.staleDays'] === 7, JSON.stringify(doc));

    const rows = tuningRows(s);
    assert('M5 账本记一条', rows.length === 1, JSON.stringify(rows));
    assert('M5 账本五要素齐全（日期/参数/旧值/新值/依据）',
      rows[0] && rows[0].date === TODAY && rows[0].key === 'reflect.staleDays'
      && rows[0].from === 14 && rows[0].to === 7 && String(rows[0].basis).includes('7 天'),
      JSON.stringify(rows[0]));

    const detail = kom(['config', 'reflect.staleDays'], s);
    assertIncludes('M5 详情标来源为项目覆盖', detail.out, '来源：项目覆盖');
    assertIncludes('M5 详情显示最近调参', detail.out, '最近调参');

    const after = kom(['reflect'], s);
    assertIncludes('M5 改阈值真的改变检测结果', after.out, '超过 7 天');
    assertIncludes('M5 候选点名十天前条目', after.out, '十天前的结论');

    const unset = kom(['config', 'unset', 'reflect.staleDays', '--basis', '试跑一周无新增，回默认'], s);
    assert('M5 unset 成功', unset.code === 0, unset.out + unset.err);
    assert('M5 unset 后配置文件为空对象', JSON.parse(read(path.join(MEM(s), 'config.json')) || '{}')['reflect.staleDays'] === undefined, '');
    assert('M5 账本记两笔（回滚可回溯）', tuningRows(s).length === 2, JSON.stringify(tuningRows(s)));

    const back = kom(['reflect'], s);
    assert('M5 回滚后恢复默认行为', !back.out.includes('十天前的结论'), back.out);

    const again = kom(['config', 'unset', 'reflect.staleDays', '--basis', '再撤一次试试'], s);
    assert('M5 重复 unset 幂等', again.code === 0 && again.out.includes('本来就是默认值'), again.out + again.err);
    assert('M5 幂等 unset 不重复记账', tuningRows(s).length === 2, JSON.stringify(tuningRows(s)).slice(0, 200));

    const log = kom(['config', 'log'], s);
    assertIncludes('M5 log 列出调参依据', log.out, '依据：试跑一周无新增');

    // 手改坏项目配置：不能静默忽略
    write(path.join(MEM(s), 'config.json'), '{\n  "cross.simMin": 0.6\n}\n');
    const handGlobal = kom(['config'], s);
    assert('M5 手改跨项目键被点名', handGlobal.code === 1 && handGlobal.err.includes('跨项目参数'), handGlobal.out + handGlobal.err);

    write(path.join(MEM(s), 'config.json'), '{\n  "bogus.key": 1\n}\n');
    const handUnknown = kom(['recall'], s);
    assert('M5 手改未知键降级并点名', handUnknown.code === 0 && handUnknown.out.includes('未知参数') && handUnknown.out.includes('未知键已忽略'), handUnknown.out + handUnknown.err);

    write(path.join(MEM(s), 'config.json'), '{\n  "budget.loopsHardKB": 10\n}\n');
    const handRel = kom(['reflect'], s);
    assert('M5 手改矛盾预算被点名', handRel.code === 1 && handRel.err.includes('参数矛盾'), handRel.out + handRel.err);
    write(path.join(MEM(s), 'config.json'), '{}\n');
  }

  // ---------- 预算也真的生效（不是只改显示）----------
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'open-loops.md'),
      '# 未竟事项\n\n## 当前焦点\n\n- [ ] 收口 M5\n\n## 下一步\n\n- 事项甲\n- 事项乙\n- 事项丙\n');
    const base = kom(['recall'], s, { env: { KOM_READ_ONLY: '1' } });
    assert('M5 默认上限 12 条时不提示截断', !base.out.includes('超开场上限'), base.out);

    const set = kom(['config', 'set', 'budget.nextInjectItems', '1', '--basis', '开场只想看第一条'], s);
    assert('M5 预算参数可写', set.code === 0, set.out + set.err);
    const capped = kom(['recall'], s, { env: { KOM_READ_ONLY: '1' } });
    assertIncludes('M5 预算真的改变开场提示', capped.out, '超开场上限 1 条');
  }
}

// 组 79：M6 漏检重放（0.0.27）
// 验收口径（评审档 §6 M6 / 补 D-05）：
//   ① 账本能回答复发率（同查询隔天再犯 = 复发，同日多行不算）
//   ② 修复率可统计（已修复 / 仍漏 / 无法重放 三分类，逐条带第 N 位与记录日期）
//   ③ 不改写任何记忆（memver 与正文在重放前后不变）
//   ④ 零 miss 时兜底跑冻结 eval 查询集的任务类用例；两样都没有是诚实零，不是报错
//   ⑤ replayTopK 真生效：改判定窗口，结论跟着变
function metricsRows(s, cmd) {
  return (read(path.join(MEM(s), 'local', 'reflect', 'metrics.jsonl')) || '')
    .split('\n').filter(Boolean)
    .map(l => { try { return JSON.parse(l); } catch { return null; } })
    .filter(o => o && (!cmd || o.cmd === cmd));
}

function writeMissLog(s, day, text) {
  write(path.join(MEM(s), 'log', `${day}.md`), `# ${day} 日报\n\n## 结论\n\n- ${text}\n`);
}

function G79() {
  group('M6 漏检重放');

  // ---------- 诚实零：零 miss 零查询集 ----------
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const r = kom(['reflect', '--replay'], s);
    assert('M6 零 miss 零查询集是诚实零（退出 0）', r.code === 0, r.out + r.err);
    assertIncludes('M6 诚实零点名两条起账路', r.out, 'miss: <词> → <期望文件>');
    assertIncludes('M6 诚实零提示 eval 生成', r.out, '--eval');
    // 零输入时 return 提前：不写 metrics（没有可归因的量）
    assert('M6 诚实零不落 metrics', metricsRows(s, 'replay').length === 0, '');
  }

  // ---------- 兜底：零 miss + 用户查询集 ----------
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'glossary.md'), '# 术语表\n\n## 术语\n\n- 燃料池 口径按决策为准：燃料电池池体规范\n');
    write(path.join(MEM(s), 'local', 'reflect', 'eval-queries.json'),
      JSON.stringify({ schema: 2, cases: [{ q: '燃料池 口径', expect: 'glossary.md' }, { q: '量子 折跃', expect: 'decisions.md' }] }));
    const r = kom(['reflect', '--replay'], s);
    assert('M6 兜底标明输入源是查询集', r.code === 0 && r.out.includes('eval-queries.json'), r.out + r.err);
    assertIncludes('M6 兜底说明「没有当初记录」', r.out, '没有「当初失败」的记录');
    assertIncludes('M6 可召回的不列', r.out, '任务类 2 条，当前未召回 1 条');
    assertIncludes('M6 未召回的点名缺词', r.out, '量子');
    const row = metricsRows(s, 'replay').pop();
    assert('M6 兜底落 metrics（source=eval）', row && row.source === 'eval' && row.queries === 2 && row.still === 1 && row.fixed === 0, JSON.stringify(row));
  }

  // ---------- 主路径：miss 账本重放（三分类 + 复发 + 指标） ----------
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'glossary.md'), '# 术语表\n\n## 术语\n\n- 燃料池 口径按决策为准：燃料电池池体规范\n');
    write(path.join(MEM(s), 'decisions.md'),
      `# 决策\n\n### 旧口径\n\n- ${DAYS_AGO(30)} · 决定：燃料池 口径沿用 A 方案\n\n### 新口径\n\n- ${DAYS_AGO(5)} · 决定：燃料池 口径切换 B 方案\n`);
    writeMissLog(s, DAYS_AGO(25), 'miss: 燃料池 口径 → glossary.md');
    writeMissLog(s, DAYS_AGO(12), 'miss: 燃料池 口径 → 新口径');
    writeMissLog(s, DAYS_AGO(9), 'miss: 批次 校验 → decisions.md');
    writeMissLog(s, DAYS_AGO(3), 'miss: 批次 校验 → decisions.md');
    writeMissLog(s, DAYS_AGO(2), 'miss: 语气 词表 → 自由文本期望没法重放');

    const before = { memver: kom(['memver'], s).out, decisions: read(path.join(MEM(s), 'decisions.md')) };
    const r = kom(['reflect', '--replay'], s);
    assert('M6 重放退出 0 且标明输入源', r.code === 0 && r.out.includes('miss 账本'), r.out + r.err);
    assertIncludes('M6 扫描量行：5 条 miss / 4 个查询', r.out, '5 条 miss / 4 个查询');
    assertIncludes('M6 已修复带排位与日期', r.out, '已修复「燃料池 口径」→ glossary.md（第');
    assertIncludes('M6 排位在判定窗口内', r.out, '（第 3 位）');
    assertIncludes('M6 按标题锚定的期望命中第 2 位', r.out, '→ 新口径（第 2 位）');
    assertIncludes('M6 仍漏带缺词归因', r.out, '仍漏「批次 校验」');
    assertIncludes('M6 复发标注天数', r.out, '复发 2 天');
    assertIncludes('M6 无法重放点名期望问题', r.out, '无法重放');
    assertIncludes('M6 修复率可统计', r.out, '修复率 67%（2/3）');
    assertIncludes('M6 复发率可统计', r.out, '复发率 25%');
    assertIncludes('M6 判定窗口写明参数', r.out, 'reflect.replayTopK');

    const row = metricsRows(s, 'replay').pop();
    assert('M6 账本重放落 metrics 五分类',
      row && row.source === 'miss' && row.queries === 4 && row.total === 5
      && row.fixed === 2 && row.still === 1 && row.unplayable === 1 && row.relapse === 1,
      JSON.stringify(row));

    // ③ 不改写任何记忆
    const after = { memver: kom(['memver'], s).out, decisions: read(path.join(MEM(s), 'decisions.md')) };
    assert('M6 memver 不变', before.memver === after.memver, before.memver + ' → ' + after.memver);
    assert('M6 记忆正文不变', before.decisions === after.decisions, '');

    // ⑤ replayTopK 真生效：窗口收到 1 位，两个「已修复」都变仍漏
    const set = kom(['config', 'set', 'reflect.replayTopK', '1', '--basis', '只认首位命中才算修复，试一轮'], s);
    assert('M6 replayTopK 可设置', set.code === 0, set.out + set.err);
    const tight = kom(['reflect', '--replay'], s);
    assert('M6 窗口 1 位后修复归零', tight.code === 0 && tight.out.includes('已修复 0'), tight.out);
    assertIncludes('M6 窗口 1 位后点名前 K 未命中', tight.out, '前 1 未命中');
    const rowTight = metricsRows(s, 'replay').pop();
    assert('M6 窗口变化反映进 metrics', rowTight && rowTight.fixed === 0 && rowTight.still === 3, JSON.stringify(rowTight));
  }

  // ---------- reflect 报告联动：账本段展示上次重放 ----------
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'glossary.md'), '# 术语表\n\n## 术语\n\n- 燃料池 口径按决策为准\n');
    writeMissLog(s, DAYS_AGO(6), 'miss: 燃料池 口径 → glossary.md');
    const before = kom(['reflect'], s);
    assert('M6 没跑过重放时报告提示命令', before.code === 0 && before.out.includes('kom reflect --replay 可逐条重放'), before.out);
    kom(['reflect', '--replay'], s);
    const after = kom(['reflect'], s);
    assert('M6 跑过重放后报告展示上次结果', after.code === 0 && after.out.includes('上次重放（') && after.out.includes('已修复 1 / 仍漏 0'), after.out);
  }

  // ---------- 互斥与只读 ----------
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const a = kom(['reflect', '--replay', '--apply'], s);
    assert('M6 replay 不与 apply 同用', a.code === 1 && a.err.includes('--apply'), a.out + a.err);
    const e = kom(['reflect', '--replay', '--eval'], s);
    assert('M6 replay 与 eval 二选一', e.code === 1 && e.err.includes('--eval'), e.out + e.err);
    const d = kom(['reflect', '--replay', '--dismiss', '某词'], s);
    assert('M6 replay 不与 dismiss 同用', d.code === 1 && d.err.includes('--dismiss'), d.out + d.err);
    const g = kom(['reflect', '--replay', '--global'], s);
    assert('M6 replay 不与 global 同用', g.code === 1 && g.err.includes('--global'), g.out + g.err);
    const ro = kom(['reflect', '--replay'], s, { env: { KOM_READ_ONLY: '1' } });
    assert('M6 只读模式拒收（与 eval 同类，写 metrics）', ro.code === 1 && ro.err.includes('只读模式'), ro.out + ro.err);
  }
}

export const groups = [
  { n: 78, fn: G78 },
  { n: 79, fn: G79 },
];
