// groups-aj.mjs — 2026-12-03 可复用经验条目层（HM-03）
// 钉三件事：经验分区在模板里存在（否则新项目没有挂载点）；kom search 能命中并标注「经验」；
// kom reflect 的待沉淀候选能出现、收录后归零，且不自动写入经验分区。
import path from 'node:path';

import { DAYS_AGO, KOM_DIR_FOR_TEST, MEM, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

const EXP_HEADING = '## 经验 / 反模式';

function G197() {
  group('HM-03 可复用经验条目层');

  {
    const tpl = read(path.join(KOM_DIR_FOR_TEST, 'templates', 'project', 'conventions.md')) || '';
    assertIncludes('197 模板含经验分区', tpl, EXP_HEADING);
    assertIncludes('197 模板给出四段式示例', tpl, '- 适用：');
    assertIncludes('197 模板示例含边界与置信度', tpl, '- 边界：');
  }

  {
    const s = sandbox();
    kom(['init', '--global'], s);
    kom(['init'], s);
    const convPath = path.join(MEM(s), 'conventions.md');
    write(convPath, `${read(convPath) || ''}\n${EXP_HEADING}\n\n### lock-probe.mjs 门闩写法\n\n`
      + '- 适用：修改 lock-probe.mjs 后自测偶发 ENOTEMPTY\n'
      + '- 做法：新鲜门闩不钉 sentinel\n'
      + '- 边界：仅 Windows NTFS\n'
      + '- 置信度：高 · 验证于 2026-12-03\n');
    const q = kom(['search', 'lock-probe.mjs'], s);
    assert('197 search 命中经验条目', q.code === 0, q.out + q.err);
    assertIncludes('197 结果标注经验类型', q.out, '· 经验');
  }

  {
    const s = sandbox();
    kom(['init', '--global'], s);
    kom(['init'], s);
    const logDir = path.join(MEM(s), 'log');
    write(path.join(logDir, `${DAYS_AGO(2)}.md`),
      '# 日志\n\n## 完成\n\n- 排查锁\n\n## 结论 / 踩坑\n\n- 排查 `lock-probe.mjs` 写入会刷新目录 mtime\n');
    write(path.join(logDir, `${DAYS_AGO(1)}.md`),
      '# 日志\n\n## 完成\n\n- 复现\n\n## 结论 / 踩坑\n\n- `lock-probe.mjs` 的 sentinel 与 ENOTEMPTY 有关\n');
    const r = kom(['reflect'], s);
    assert('197 reflect 退出 0', r.code === 0, r.out + r.err);
    assert('197 候选计数为 1', /待沉淀经验候选 · 标识符通道[^\n]*：1 条/.test(r.out), r.out);
    assertIncludes('197 候选点名标识符', r.out, 'lock-probe.mjs');
    assertIncludes('197 证据行带日期', r.out, `证据 ${DAYS_AGO(2)}`);

    const convPath = path.join(MEM(s), 'conventions.md');
    write(convPath, `${read(convPath) || ''}\n${EXP_HEADING}\n\n### lock-probe.mjs\n\n- 适用：x\n- 做法：y\n- 边界：z\n- 置信度：高\n`);
    const r2 = kom(['reflect'], s);
    // 候选清零后报告走「无候选」分支，不再打印该段；同时 token 不得再出现在输出里
    assert('197 收录后候选归零',
      !r2.out.includes('待沉淀经验候选') && !r2.out.includes('lock-probe.mjs'), r2.out);
  }

  {
    const s = sandbox();
    kom(['init', '--global'], s);
    kom(['init'], s);
    const convPath = path.join(MEM(s), 'conventions.md');
    write(convPath, `${read(convPath) || ''}\n${EXP_HEADING}\n\n### 门闩写入刷新 mtime\n\n- 适用：lock 自测偶发 ENOTEMPTY\n- 做法：新鲜门闩不钉 sentinel\n`);
    const b = kom(['boot', '--format=plain'], s);
    assert('197 boot 退出 0', b.code === 0, b.out + b.err);
    assert('197 boot 不注入经验正文', !b.out.includes('新鲜门闩不钉 sentinel'), b.out);
  }
}

export const groups = [
  { n: 197, fn: G197 },
];
