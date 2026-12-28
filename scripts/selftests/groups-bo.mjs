// groups-bo.mjs — 阶段 3（A2/A8）：状态公共 helper 单测与 base 叶模块拆分守卫（组 254）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { KOM_DIR_FOR_TEST, assert, group, read, write } from '../selftest-harness.mjs';
import * as base from '../lib/base.mjs';
import * as text from '../lib/text.mjs';
import * as date from '../lib/date.mjs';
import * as output from '../lib/output.mjs';
import * as errors from '../lib/errors.mjs';
import * as state from '../lib/state.mjs';
import * as jsonl from '../lib/jsonl.mjs';

const BASE_EXPORTS = [
  'CWD', 'DAY_MS', 'EDITOR_ENTRIES', 'EDITOR_REGISTRY', 'ERR', 'GLOBAL_FILES', 'GLOBAL_HOME',
  'HOOK_INPUT_MAX', 'HOUR_MS', 'KOM_DEBUG', 'KOM_END', 'KOM_HOME_EXPLICIT', 'KOM_START', 'NEXT_ITEM_RE',
  'PROJECT_FILES', 'SKILL_DIR', 'TEMPLATES', 'TOOLS_HOME', 'WRITE_EPOCH', 'agentsInstructionFile',
  'agentsSkillTarget', 'assertEditorWriteSafe', 'captureStdout', 'cmpStr', 'daysBetween', 'editorDirs',
  'editorInstalled', 'editorPrimaryDir', 'editorSkillTargets', 'editorWriteSafeProblem', 'envError',
  'eolOf', 'errorOf', 'escapeRe', 'exists', 'fail', 'faultPoint', 'hookSessionId', 'info',
  'invariantError', 'isDegradable', 'isPlaceholderLine', 'keepOrCleanSandbox', 'legacySkillTargets',
  'miaoshouProfiles', 'nowStamp', 'nowTime', 'ok', 'oneline', 'pad2', 'pidAlive', 'readForRewrite',
  'readHookInput', 'readHookInputRaw', 'readText', 'readTextOrThrow', 'realOrNull', 'realOrResolve',
  'remoteHasCredentials', 'removeLink', 'removeTreeSafe', 'safeCommandToken', 'sanitizeGitRemote', 'sanitizeTerminalText',
  'stripComments', 'todayStr', 'underTmp', 'userError', 'warn', 'writeErrMsg', 'writeText', 'writeTextQuiet',
];

const MOVED = {
  text: ['safeCommandToken', 'remoteHasCredentials', 'sanitizeGitRemote', 'eolOf', 'escapeRe', 'oneline', 'stripComments', 'isPlaceholderLine'],
  date: ['pad2', 'todayStr', 'nowTime', 'nowStamp', 'daysBetween'],
  output: ['sanitizeTerminalText', 'fail', 'ok', 'info', 'warn', 'captureStdout'],
  errors: ['ERR', 'errorOf', 'userError', 'envError', 'invariantError', 'isDegradable'],
};

function G254() {
  group('状态公共 helper 与 base 叶模块拆分（A2/A8）');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kom-state-'));
  try {
    // ① JSON 状态读写：坏内容按 fallback，不可读的读改写边界必须抛出
    const p = path.join(tmp, 'status.json');
    assert('254 readJsonStrict 缺文件走 fallback', state.readJsonStrict(p, 'fallback') === 'fallback');
    assert('254 readJsonSafe 缺文件走 fallback', state.readJsonSafe(p, 42) === 42);
    write(p, '{"a":1}');
    assert('254 readJsonStrict 正常读', state.readJsonStrict(p)?.a === 1);
    assert('254 readJsonSafe 正常读', state.readJsonSafe(p)?.a === 1);
    write(p, '{bad');
    assert('254 readJsonStrict 坏 JSON 走 fallback', state.readJsonStrict(p, { ok: false })?.ok === false);
    assert('254 readJsonSafe 坏 JSON 走 fallback', state.readJsonSafe(p, null) === null);
    const dirAsFile = path.join(tmp, 'as-dir');
    fs.mkdirSync(dirAsFile);
    let strictThrew = false;
    try { state.readJsonStrict(dirAsFile, {}); } catch { strictThrew = true; }
    assert('254 readJsonStrict 不可读不降级（抛错）', strictThrew, '坏路径被当空表放行');
    assert('254 readJsonSafe 不可读降级 fallback', state.readJsonSafe(dirAsFile, 'fb') === 'fb');

    const polluted = state.plainObject(JSON.parse('{"__proto__":{"x":1},"a":2}'));
    assert('254 plainObject 无原型且保留自有键',
      Object.getPrototypeOf(polluted) === null && polluted.a === 2
      && Object.prototype.hasOwnProperty.call(polluted, '__proto__'), '');
    assert('254 plainObject 不污染 Object.prototype', ({}).x === undefined);

    const pp = path.join(tmp, 'pretty.json');
    state.writeJsonPretty(pp, { b: 2 });
    const prettyRaw = read(pp) || '';
    assert('254 writeJsonPretty 2 空格缩进 + 尾换行', prettyRaw.includes('\n  "b": 2\n') && prettyRaw.endsWith('\n'), prettyRaw);

    // ② 时间戳消音：同一 helper 覆盖 stale / reflect / wrapup 三个文件
    const dismiss = path.join(tmp, 'dismiss.json');
    assert('254 readDismissTimestamp 缺失返回 null', state.readDismissTimestamp(dismiss) === null);
    write(dismiss, '{"ts":"not-number"}');
    assert('254 readDismissTimestamp 非数字忽略', state.readDismissTimestamp(dismiss) === null);
    write(dismiss, '{bad');
    assert('254 readDismissTimestamp 坏 JSON 忽略', state.readDismissTimestamp(dismiss) === null);
    state.writeDismissTimestamp(dismiss, 'status --wrapup-ok');
    const doc = state.readJsonSafe(dismiss, null);
    assert('254 writeDismissTimestamp 写入 ts + cmd',
      typeof doc?.ts === 'number' && doc.cmd === 'status --wrapup-ok', JSON.stringify(doc));
    assert('254 readDismissTimestamp 回读一致', state.readDismissTimestamp(dismiss) === doc.ts, '');

    // ③ JSONL 预算裁剪与去重追加（坏行保留/不误判）
    const lines = ['{"i":1}', '{"i":2}', '{"i":3}'];
    assert('254 jsonlByteSize 空为 0', jsonl.jsonlByteSize([]) === 0, '');
    const twoSize = jsonl.jsonlByteSize(lines.slice(0, 2));
    assert('254 trimJsonlLinesByBytes 超预算丢最旧',
      JSON.stringify(jsonl.trimJsonlLinesByBytes(lines, twoSize)) === JSON.stringify(lines.slice(1)),
      JSON.stringify(jsonl.trimJsonlLinesByBytes(lines, twoSize)));
    assert('254 trimJsonlLinesByBytes 至少保留 1 行',
      JSON.stringify(jsonl.trimJsonlLinesByBytes(lines, 1)) === JSON.stringify([lines[2]]), '');
    assert('254 trimJsonlLinesByCount 保留最近 N 行',
      JSON.stringify(jsonl.trimJsonlLinesByCount(['a', 'b', 'c'], 2)) === JSON.stringify(['b', 'c']), '');
    assert('254 trimJsonlLinesByCount 非正上限返回空',
      JSON.stringify(jsonl.trimJsonlLinesByCount(['a', 'b'], 0)) === '[]', '');
    const runLines = ['{"run":"a","i":1}', '{bad', '{"run":"a","i":2}', '{"run":"b","i":1}', '{"run":"c","i":1}'];
    assert('254 trimJsonlLineGroups 整组保留最近 N 组且跳过坏行',
      JSON.stringify(jsonl.trimJsonlLineGroups(runLines, o => o.run, 2))
        === JSON.stringify(['{"run":"b","i":1}', '{"run":"c","i":1}']),
      JSON.stringify(jsonl.trimJsonlLineGroups(runLines, o => o.run, 2)));
    assert('254 trimJsonlLineGroups 同组多行不拆开',
      jsonl.trimJsonlLineGroups(runLines, o => o.run, 3).includes('{"run":"a","i":2}')
        && JSON.stringify(jsonl.trimJsonlLineGroups(runLines, o => o.run, 1)) === JSON.stringify(['{"run":"c","i":1}']),
      JSON.stringify(jsonl.trimJsonlLineGroups(runLines, o => o.run, 3)));

    const uq = path.join(tmp, 'unique.jsonl');
    assert('254 appendJsonlUnique 新行落盘', jsonl.appendJsonlUnique(uq, { id: 1 }) === true, '');
    const once = read(uq);
    assert('254 appendJsonlUnique 重复不写盘', jsonl.appendJsonlUnique(uq, { id: 1 }) === false && read(uq) === once, '');
    assert('254 appendJsonlUnique 不同行追加', jsonl.appendJsonlUnique(uq, { id: 2 }) === true
      && (read(uq) || '').split(/\r?\n/).filter(Boolean).length === 2, '');
    write(uq, '{bad line\n{"id":9}\n');
    assert('254 appendJsonlUnique 新行保留坏行', jsonl.appendJsonlUnique(uq, { id: 9 }) === false
      && (read(uq) || '').includes('{bad line'), read(uq));

    // 并发：3 个进程在锁内各追加同一组 row，去重后只剩唯一 5 行且全部可解析
    const conc = path.join(tmp, 'concurrent.jsonl');
    const memDir = path.join(tmp, 'mem');
    fs.mkdirSync(memDir, { recursive: true });
    const runner = path.join(tmp, 'uniq-runner.mjs');
    const jsonlUrl = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'jsonl.mjs')).href;
    const lockUrl = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'lock.mjs')).href;
    write(runner, `import { appendJsonlUnique } from ${JSON.stringify(jsonlUrl)};\n`
      + `import { withBestEffortLock } from ${JSON.stringify(lockUrl)};\n`
      + `withBestEffortLock(${JSON.stringify(memDir)}, 'uniq-test', () => {\n`
      + `  for (let i = 0; i < 5; i++) appendJsonlUnique(${JSON.stringify(conc)}, { id: i });\n`
      + `}, { waitMs: 4000 });\n`);
    const spawns = [0, 1, 2].map(() => spawnSync(process.execPath, [runner], { encoding: 'utf8' }));
    assert('254 并发 appendJsonlUnique 进程均退出 0', spawns.every(s => s.status === 0), spawns.map(s => s.stderr).join('\n'));
    const parsed = jsonl.readJsonl(conc);
    assert('254 并发 appendJsonlUnique 去重且无坏行',
      parsed.badLines === 0 && parsed.rows.length === 5 && parsed.rows.every(r => r.id >= 0 && r.id < 5),
      JSON.stringify(parsed));

    // ④ A8：base 导出集合冻结 + 叶模块单一实现 + 无反向依赖
    const actual = Object.keys(base).sort();
    assert('254 base 导出集合冻结（禁止新增/丢失）',
      JSON.stringify(actual) === JSON.stringify(BASE_EXPORTS), JSON.stringify(actual));
    const leaves = { text, date, output, errors };
    for (const [modName, leaf] of Object.entries(leaves)) {
      assert(`254 ${modName} 叶模块导出非空`, Object.keys(leaf).length > 0, '');
      for (const sym of MOVED[modName]) {
        assert(`254 ${modName}.${sym} 已导出于叶模块`, typeof leaf[sym] !== 'undefined', typeof leaf[sym]);
        assert(`254 base.${sym} 与 ${modName} 同一实现`, base[sym] === leaf[sym], '');
      }
      const src = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', `${modName}.mjs`)) || '';
      assert(`254 ${modName}.mjs 不反向依赖 base`, !/from\s+['"]\.\/base\.mjs['"]/.test(src), '');
    }
    const baseSrc = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'base.mjs')) || '';
    for (const fn of ['todayStr', 'oneline', 'fail', 'userError']) {
      assert(`254 base.mjs 不再自带 ${fn} 实现`,
        !new RegExp(`(?:export\\s+)?(?:function|const)\\s+${fn}\\b`).test(baseSrc), '');
    }

    // ⑤ 状态文件清单文档可查
    const docPath = path.join(KOM_DIR_FOR_TEST, 'docs', 'state-files.md');
    const inventory = read(docPath) || '';
    for (const key of ['.kom-lastver.json', '.kom-writer.json', 'metrics.jsonl', 'presented.jsonl', 'hits.jsonl',
      'misses.jsonl', 'engine.jsonl', 'health.jsonl', 'scale.jsonl', 'bloat.jsonl', 'tidy-pending.json',
      'config-txn.json', 'pref-pending.jsonl', 'run/boot.jsonl', 'dismissed.json', 'learned-stopwords.json',
      '.stale-dismiss.json', 'wrapup-dismiss.json', '.remind-dismiss.json', 'pending-pitfalls.md', 'pitfall/']) {
      assert(`254 状态清单收录 ${key}`, inventory.includes(key), '');
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

export const groups = [{ n: 254, fn: G254 }];
