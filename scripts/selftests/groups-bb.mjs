// groups-bb.mjs — 组 229：文档阈值修正与守卫（UG-06）
// 1) 技能入口 / 参考文档里的摘要阈值改为引用配置项，不再写死数字；
// 2) 契约文档与参考文档里与配置默认值不一致的硬编码阈值一律判红（守卫自证先红后绿）；
// 3) 命令帮助仍从配置插值，不受文档表述影响。
import fs from 'node:fs';
import path from 'node:path';

import { KOM_DIR_FOR_TEST, assert, assertIncludes, group, kom, read, readCommandReference, sandbox } from '../selftest-harness.mjs';

const DEFAULTS = JSON.parse(read(path.join(KOM_DIR_FOR_TEST, 'config.defaults.json')) || '{}').params || {};
const CONTRACT_DOCS = ['SKILL.md', 'SKILL.en.md', 'README.md', 'README.en.md'];
const SUMMARY_DOC_KEYS = {
  'SKILL.md': ['budget.batonDigestKB', 'budget.nextInjectItems', 'budget.logInjectKB', 'budget.logTailLines', 'handoff.maxKB', 'handoff.ttlHours'],
  'SKILL.en.md': ['budget.batonDigestKB', 'budget.nextInjectItems', 'budget.logInjectKB', 'budget.logTailLines', 'handoff.maxKB', 'handoff.ttlHours'],
  'references/recall-protocol.md': ['budget.batonDigestKB', 'budget.nextInjectItems', 'budget.logInjectKB', 'budget.logTailLines',
    'handoff.maxKB', 'handoff.ttlHours', 'recall.latestLessonItems', 'recall.latestLessonKB', 'recall.recentDecisionItems', 'recall.recentDecisionKB', 'recall.pitfallMaxItems', 'recall.pitfallDigestKB'],
  'references/command-reference-recall.md': ['budget.batonDigestKB', 'budget.nextInjectItems',
    'recall.latestLessonItems', 'recall.latestLessonKB', 'recall.recentDecisionItems', 'recall.recentDecisionKB', 'recall.pitfallMaxItems', 'recall.pitfallDigestKB'],
  'references/command-reference-capture.md': ['handoff.maxKB', 'handoff.ttlHours'],
};

function loadDocs() {
  const root = KOM_DIR_FOR_TEST;
  const names = [...CONTRACT_DOCS];
  const refDir = path.join(root, 'references');
  for (const f of fs.readdirSync(refDir).filter(x => x.endsWith('.md')).sort()) names.push(`references/${f}`);
  const docs = {};
  for (const name of names) docs[name] = read(path.join(root, name)) || '';
  return docs;
}

// 阈值规则：未点名配置键的硬编码表述 → 对应配置项。数值必须等于 config.defaults.json 的默认值。
const PHRASE_RULES = [
  ['接力棒摘要阈值', /接力棒\s*(?:>|＞|超|超过|大于|高于)\s*(\d+)\s*KB/g, 'budget.batonDigestKB'],
  ['短写棒摘要阈值', /棒\s*(?:>|＞|超|超过)\s*(\d+)\s*KB\s*(?:时\s*)?(?:摘要|时摘要)/g, 'budget.batonDigestKB'],
  ['英文接力棒摘要阈值', /Baton\s*(?:>|over)\s*(\d+)\s*KB/gi, 'budget.batonDigestKB'],
  ['日志注入阈值', /近\s*1\s*日志\s*(?:>|＞|超|超过|大于|高于)\s*(\d+)\s*KB/g, 'budget.logInjectKB'],
  ['英文日志注入阈值', /latest log\s*(?:>|over)\s*(\d+)\s*KB/gi, 'budget.logInjectKB'],
  ['日志尾部行数', /文末(?:最近)?\s*(\d+)\s*行/g, 'budget.logTailLines'],
  ['英文日志尾部行数', /last\s+(\d+)\s+lines/gi, 'budget.logTailLines'],
  ['英文下一步条数', /first\s+(\d+)\s+next\s+steps/gi, 'budget.nextInjectItems'],
  ['摘要下一步条数', /摘要注入[\s\S]{0,160}?前\s*(\d+)\s*[条位]/g, 'budget.nextInjectItems'],
  ['摘要条数加现场', /前\s*(\d+)\s*条\s*\+\s*现场/g, 'budget.nextInjectItems'],
  ['下一步前条数', /下一步前\s*(\d+)\s*[条位]/g, 'budget.nextInjectItems'],
  ['下一步超限条数', /「下一步」超\s*(\d+)\s*条/g, 'budget.nextInjectItems'],
  ['单日日志预算', /单日(?:日志)?\s*(?:>|＞|超|超过|大于)\s*(\d+)\s*KB/g, 'budget.logDailyCapKB'],
  ['日报总量预算', /日报总量\s*(?:>|＞|超|超过|大于)\s*(\d+)\s*KB/g, 'budget.logTotalKB'],
  ['日志合并天数', /(?:>|＞|超|超过)\s*(\d+)\s*天或日报总量/g, 'budget.logMergeDays'],
  ['日报合并最小年龄', /最近\s*(\d+)\s*天不合并/g, 'budget.logMergeMinAgeDays'],
  ['棒软预算', /棒超\s*~?(\d+)\s*KB\s*软预算/g, 'budget.loopsKB'],
  ['棒硬预算', /超\s*(\d+)\s*KB\s*硬预算/g, 'budget.loopsHardKB'],
  ['下一步分区硬预算', /分区预算\s*(\d+)\s*KB/g, 'budget.loopsNextHardKB'],
  ['现场分区硬预算', /旧现场条目（\s*(\d+)\s*KB\s*）/g, 'budget.loopsSceneHardKB'],
  ['桩降级天数', /桩\s*(\d+)\s*天(?:未处理|降级)/g, 'tidy.stubDays'],
  ['开场软预算', /软预算\s*~?(\d+)\s*KB/g, 'budget.loadKB'],
  ['交接有效期', /(?:≤|超过|有效期[^。；\n]{0,8}?)\s*(\d+)\s*h\b/g, 'handoff.ttlHours'],
  ['交接体积上限', /(?:交接|模板)[^。\n]{0,30}?≤\s*(\d+)\s*KB/g, 'handoff.maxKB'],
];

function keyDefaultMatches(key, num, unit) {
  const def = DEFAULTS[key] && DEFAULTS[key].value;
  if (typeof def !== 'number') return true;
  if (unit === 'MB' && key.endsWith('KB')) return Math.abs(num * 1024 - def) < 1e-9;
  return Math.abs(num - def) < 1e-9;
}

// 守卫本体：返回违规清单；空数组 = 文档硬编码阈值全部与配置默认值一致。
// 两类检查：① 点名配置键的「默认 N」标注；② 未点名键的常见阈值表述。
function docThresholdViolations(docs) {
  const bad = [];
  for (const [file, raw] of Object.entries(docs)) {
    const text = String(raw || '');
    for (const m of text.matchAll(/([a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9]+)+)`?\s*[（，,]\s*默认\s*([^\n）]{0,40})/g)) {
      const key = m[1];
      if (!DEFAULTS[key]) continue;
      const n = m[2].match(/^\s*>?\s*([0-9]+(?:\.[0-9]+)?)\s*(KB|MB|天|条)?/) || [];
      if (!n[1]) continue;
      if (!keyDefaultMatches(key, Number(n[1]), n[2] || '')) {
        bad.push(`${file}: ${key} 默认标注「${m[0].trim()}」与配置默认值 ${DEFAULTS[key].value} 不一致`);
      }
    }
    for (const [label, re, key] of PHRASE_RULES) {
      const def = DEFAULTS[key] && DEFAULTS[key].value;
      if (typeof def !== 'number') continue;
      for (const m of text.matchAll(re)) {
        if (Number(m[1]) !== def) bad.push(`${file}: ${label}「${m[0].trim()}」应为 ${key}=${def}，实为 ${m[1]}`);
      }
    }
  }
  return bad;
}

const SUMMARY_LITERAL_RES = [
  /接力棒\s*(?:>|＞|超|超过)\s*6\s*KB/,
  /Baton\s*(?:>|over)\s*6\s*KB/i,
  /近\s*1\s*日志\s*(?:>|＞|超|超过)\s*8\s*KB/,
  /latest log\s*(?:>|over)\s*8\s*KB/i,
  /只读文末(?:最近)?\s*80\s*行/,
  /last\s+80\s+lines/i,
  /前\s*12\s*条\s*\+\s*现场/,
  /first\s+12\s+next\s+steps/i,
];

function G229() {
  group('文档阈值修正与守卫');

  const docs = loadDocs();
  const skill = docs['SKILL.md'];
  const en = docs['SKILL.en.md'];
  const protocol = docs['references/recall-protocol.md'];
  const cmdref = readCommandReference();
  const recallSrc = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'recall.mjs')) || '';

  // ① 五处摘要阈值表述改为引用配置项，不再写死数字
  for (const [file, keys] of Object.entries(SUMMARY_DOC_KEYS)) {
    for (const k of keys) assertIncludes(`229 ${file} 摘要阈值引用 ${k}`, docs[file] || '', k);
  }
  const summaryDocs = [skill, en, protocol];
  assert('229 技能入口与回忆协议不再写死摘要阈值',
    summaryDocs.every(s => SUMMARY_LITERAL_RES.every(re => !re.test(s))), '');
  assert('229 命令参考不再写死摘要默认值',
    !cmdref.includes('budget.batonDigestKB`（默认') && !cmdref.includes('budget.nextInjectItems` 条（默认'), '');
  const recallComments = (recallSrc.match(/^\s*\/\/.*$/gm) || []).join('\n');
  const summaryComments = recallComments.split(/\r?\n/)
    .filter(l => /摘要|大棒|batonDigestKB|nextInjectItems/.test(l)).join('\n');
  assert('229 读侧摘要注释不写死阈值数字', !/\d+\s*(?:KB|条|位|行)/.test(summaryComments), summaryComments);
  const commentViolations = docThresholdViolations({ 'scripts/lib/recall.mjs 注释': summaryComments });
  assert('229 读侧摘要注释阈值与配置一致', commentViolations.length === 0, commentViolations.join('；'));
  assertIncludes('229 读侧注释引用 batonDigestKB', summaryComments, 'budget.batonDigestKB');
  assertIncludes('229 读侧注释引用 nextInjectItems', summaryComments, 'budget.nextInjectItems');

  // ② 守卫：真实文档全绿；注入不一致阈值即红，改回即绿
  const actual = docThresholdViolations(docs);
  assert('229 契约与参考文档硬编码阈值与配置默认值一致', actual.length === 0, actual.join('；'));

  const batonDef = DEFAULTS['budget.batonDigestKB'].value;
  const redSkill = skill.replace(/接力棒超 `budget\.batonDigestKB`/, `接力棒 >${batonDef + 5}KB`);
  assert('229 注入夹具可改写技能入口', redSkill !== skill, '');
  const red = docThresholdViolations({ ...docs, 'SKILL.md': redSkill });
  assert('229 向契约文档写入不一致阈值即红',
    red.some(v => v.includes('SKILL.md') && v.includes('budget.batonDigestKB') && v.includes(String(batonDef + 5))),
    red.join('；'));
  const green = docThresholdViolations({ ...docs, 'SKILL.md': skill });
  assert('229 改回即绿', green.length === 0, green.join('；'));
  for (const [label, probe] of [
    ['接力棒超过', '接力棒超过 6KB 时摘要注入'],
    ['Baton over', 'Baton over 6KB is injected as a summary'],
    ['近 1 日志超过', '近 1 日志超过 9KB 只读文末'],
    ['棒 >NKB 时摘要注入', '棒 >6KB 时摘要注入'],
    ['下一步前 N 条', '下一步前 13 条'],
  ]) {
    const v = docThresholdViolations({ 'probe.md': probe });
    assert(`229 常见变体也判红：${label}`, v.length > 0, probe);
  }
  assert('229 与配置一致的硬编码表述放行', docThresholdViolations({ 'probe.md': '接力棒 >4KB 时摘要注入' }).length === 0, '');

  const dailyDef = DEFAULTS['budget.logDailyCapKB'].value;
  const tidyRef = docs['references/command-reference-tidy.md'];
  const redAnn = tidyRef.replace(`budget.logDailyCapKB\`（默认 ${dailyDef}KB）`,
    `budget.logDailyCapKB\`（默认 ${dailyDef + 7}KB）`);
  assert('229 注入夹具可改写键默认标注', redAnn !== tidyRef, '');
  const red2 = docThresholdViolations({ ...docs, 'references/command-reference-tidy.md': redAnn });
  assert('229 键默认标注与配置不一致即红',
    red2.some(v => v.includes('command-reference-tidy.md') && v.includes('budget.logDailyCapKB')),
    red2.join('；'));

  // ③ 命令帮助仍从配置插值（不受文档表述影响）
  const help = kom(['--help'], sandbox({}));
  const nextItems = DEFAULTS['budget.nextInjectItems'].value;
  assertIncludes('229 帮助接力棒摘要阈值从配置插值', help.out, `>${batonDef}KB 时摘要注入`);
  assertIncludes('229 帮助摘要素数从配置插值', help.out, `下一步前 ${nextItems} 条`);
}

export const groups = [{ n: 229, fn: G229 }];
