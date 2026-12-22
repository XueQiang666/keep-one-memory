// groups-cf.mjs — O-01 / A4-文档：收尾触发文档收口（组 272）
import path from 'node:path';

import { KOM_DIR_FOR_TEST, assert, assertIncludes, group, read } from '../selftest-harness.mjs';

function G272() {
  group('O-01 / A4-文档：收尾与瘦身何时触发（组 272）');

  const ref = read(path.join(KOM_DIR_FOR_TEST, 'references', 'command-reference.md')) || '';
  assertIncludes('272 命令参考有「收尾与瘦身：何时触发」小表', ref, '## 收尾与瘦身：何时触发');
  assertIncludes('272 小表覆盖 log --focus 换防', ref, '`kom log "…" --focus "…"` 换防');
  assertIncludes('272 小表覆盖 kom focus 换防', ref, '`kom focus "…"` 换防');
  assertIncludes('272 小表覆盖写入时 tidyOnWrite 五轴自动瘦身', ref, '`tidyOnWrite` 五轴自动瘦身');
  assertIncludes('272 小表覆盖显式 kom tidy', ref, '显式 `kom tidy`');
  assertIncludes('272 小表明示写入时转存回显', ref, '写入时转存：');

  const zh = read(path.join(KOM_DIR_FOR_TEST, 'SKILL.md')) || '';
  const en = read(path.join(KOM_DIR_FOR_TEST, 'SKILL.en.md')) || '';
  assert('272 SKILL.md ≤ 8KB', Buffer.byteLength(zh) <= 8 * 1024, `${Buffer.byteLength(zh)}B`);
  assert('272 SKILL.en.md ≤ 8KB', Buffer.byteLength(en) <= 8 * 1024, `${Buffer.byteLength(en)}B`);
  assertIncludes('272 SKILL.md 指向收尾触发小表', zh, '收尾与瘦身：何时触发');
  assertIncludes('272 SKILL.en.md 同步指向收尾触发小表', en, '收尾与瘦身：何时触发');

  const tidySrc = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'tidy.mjs')) || '';
  const loopsSrc = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'loops.mjs')) || '';
  assert('272 文档所述 tidyOnWrite 与实现同名', tidySrc.includes('export function tidyOnWrite'), '');
  assert('272 文档所述写入后在写锁内触发与实现一致', loopsSrc.includes('tidyOnWrite') && loopsSrc.includes('runWriteTidy'), '');
}

export const groups = [{ n: 272, fn: G272 }];
