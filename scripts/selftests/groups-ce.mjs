// groups-ce.mjs — 架构收敛 A4-代码：废弃标记正则单点 + args/cli-spec 增量规则注释（组 271）
import path from 'node:path';

import { KOM_DIR_FOR_TEST, assert, assertIncludes, group, read } from '../selftest-harness.mjs';
import { CMD_SWITCHES, mergeCmdSwitches } from '../lib/args.mjs';
import * as md from '../lib/markdown.mjs';

function G271() {
  group('A4-代码：废弃标记正则单点与 cli-spec 增量规则（组 271）');

  // ① 废弃标记正则单点：非全局常量 + stripDeprecatedTags（/g 多标记逐行全剥）
  {
    assert('271 markdown 导出非全局 DEPRECATED_TAG_RE',
      md.DEPRECATED_TAG_RE instanceof RegExp && !md.DEPRECATED_TAG_RE.flags.includes('g'),
      String(md.DEPRECATED_TAG_RE?.flags));
    assert('271 markdown 导出 stripDeprecatedTags', typeof md.stripDeprecatedTags === 'function', typeof md.stripDeprecatedTags);
    assert('271 stripDeprecatedTags 同行多标记全部剥离',
      md.stripDeprecatedTags('A[已废弃 2026-01-01]B[已废弃]C') === 'ABC',
      md.stripDeprecatedTags('A[已废弃 2026-01-01]B[已废弃]C'));
    assert('271 stripDeprecatedTags 逐行 trim 并保留换行',
      md.stripDeprecatedTags('  X [已废弃]  \r\nY [已废弃 a] Z') === 'X\nY  Z',
      JSON.stringify(md.stripDeprecatedTags('  X [已废弃]  \r\nY [已废弃 a] Z')));
    const units = md.searchUnits('- 旧结论 [已废弃 2026-01-01]\n- 普通结论 [待确认]\n');
    assert('271 searchUnits 废弃标记判定不回退',
      units.length === 2 && units[0].deprecated === true && units[1].deprecated === false,
      JSON.stringify(units.map(u => ({ deprecated: u.deprecated, text: u.text }))));
  }

  // ② 三处引用改为单点（search / reflect-read-extra 不再自写字面量正则）
  {
    const searchSrc = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'search.mjs')) || '';
    const reflectSrc = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'reflect-read-extra.mjs')) || '';
    assert('271 search.mjs 不再自写废弃标记正则', !searchSrc.includes('/\\[已废弃'), '');
    assert('271 reflect-read-extra.mjs 不再自写废弃标记正则',
      !reflectSrc.includes('/\\[已废弃') && !reflectSrc.includes('const DEPRECATED_TAG_RE'), '');
  }

  // ③ args / cli-spec 关系与增量规则注释
  {
    const cliSrc = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'cli-spec.mjs')) || '';
    const argsSrc = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'args.mjs')) || '';
    assert('271 cli-spec 修正 usage 自动跟随措辞',
      !cliSrc.includes('usage 自动跟随'), '');
    assertIncludes('271 cli-spec 说明仅已接入命令自动生成帮助', cliSrc, '只对已接入 specUsage');
    assertIncludes('271 cli-spec 写明增量规则（全新命令 / 旧命令加开关）', cliSrc, '全新命令');
    assertIncludes('271 cli-spec 写明按命令并集兜底规则', cliSrc, '按命令并集');
    assertIncludes('271 args 说明 CMD_SWITCHES 按命令并集不丢旧开关', argsSrc, '按命令并集');
    assertIncludes('271 args 指向 cli-spec 增量规则', argsSrc, '增量规则见 cli-spec.mjs');
    const union = mergeCmdSwitches({ options: ['a', 'b'], flags: ['b'] }, { options: ['b', 'c'], flags: ['b', 'd'] });
    assert('271 mergeCmdSwitches 同命令并集不丢旧开关且去重',
      JSON.stringify(union.options) === JSON.stringify(['a', 'b', 'c'])
      && JSON.stringify(union.flags) === JSON.stringify(['b', 'd']), JSON.stringify(union));
    const legacyOnly = mergeCmdSwitches({ options: ['x'], flags: [] }, undefined);
    assert('271 mergeCmdSwitches 仅旧表项也保留', legacyOnly.options.join() === 'x' && legacyOnly.flags.length === 0, JSON.stringify(legacyOnly));
    assert('271 pref 旧表项保留且含 --ack',
      CMD_SWITCHES.pref.options.includes('approve') && CMD_SWITCHES.pref.options.includes('revoke')
      && CMD_SWITCHES.pref.options.includes('ack') && CMD_SWITCHES.pref.flags.includes('approvals'),
      JSON.stringify(CMD_SWITCHES.pref));
  }
}

export const groups = [{ n: 271, fn: G271 }];
