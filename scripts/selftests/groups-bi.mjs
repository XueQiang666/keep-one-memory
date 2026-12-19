// groups-bi.mjs — 组 236：开场输出分层（UG-13）
// 1) 默认输出保留数据层与行动层；观测/教学类折叠为一行计数；
// 2) --verbose 全量展开（与折叠前逐字一致，无计数行）；
// 3) boot 同源折叠与展开；行动层条件触发时默认可见；焦点/日志路径与预算不变量保留。
import path from 'node:path';

import { DAYS_AGO, MEM, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

function setupProject(s) {
  kom(['init', '--global'], s);
  kom(['init'], s);
}

function foldedCount(out) {
  const m = out.match(/^# 观测\/教学类 (\d+) 行已折叠（--verbose 展开）$/m);
  return m ? Number(m[1]) : null;
}

function injectedBytes(out) {
  const m = out.match(/INJECT  实际载荷 (\d+)B/);
  return m ? Number(m[1]) : null;
}

function G236() {
  group('开场输出分层');

  // ① 默认折叠 / --verbose 全量展开 / 行动层可见 / 预算计量
  {
    const s = sandbox({ git: true });
    setupProject(s);
    for (let i = 3; i >= 1; i--) {
      write(path.join(MEM(s), 'log', `${DAYS_AGO(i)}.md`),
        `# ${DAYS_AGO(i)}\n\n## 完成\n- 第 ${i} 篇干了一件事\n\n## 结论 / 踩坑\n- 第 ${i} 篇的结论\n`);
    }
    // 关联层：默认折叠，verbose 展开
    write(path.join(s.proj, 'book', '.keep-memory', 'open-loops.md'),
      '# 未竟事项\n\n## 当前焦点\n\n- [ ] 书侧棒焦点\n');
    const idxPath = path.join(s.proj, '.keep-memory', 'INDEX.md');
    write(idxPath, `${read(idxPath)}\n- 关联层: book/.keep-memory\n`);
    // 焦点唯一文本：写成长接力棒触发摘要注入，默认必须保留焦点（不截断）
    const loopsPath = path.join(MEM(s), 'open-loops.md');
    const steps = Array.from({ length: 160 }, (_, i) => `- 事项 ${i + 1}：${'说明文字'.repeat(12)}`).join('\n');
    write(loopsPath, `# 接力棒\n\n## 当前焦点\n\n- [ ] KEEP_FOCUS_TOKEN 默认不得折叠\n\n## 下一步\n\n${steps}\n\n## 悬而未决\n\n## 备注 / 现场状态\n`);
    // 行动层：指针死链 + 现场纪律（未提交改动）
    write(path.join(s.tools, '.claude', 'CLAUDE.md'),
      '<!-- keep-one-memory:start -->\n`C:/不存在的记忆路径/01/长路径.md`\n<!-- keep-one-memory:end -->\n');
    write(path.join(s.proj, 'dirty.txt'), 'dirty\n');

    const rec = kom(['recall'], s);
    const verb = kom(['recall', '--verbose'], s);
    assert('236 默认 recall 退出 0', rec.code === 0, rec.out + rec.err);
    assert('236 verbose recall 退出 0', verb.code === 0, verb.out + verb.err);

    // 数据层
    assertIncludes('236 默认保留 GLOBAL', rec.out, 'GLOBAL ');
    assertIncludes('236 默认保留 NAV', rec.out, 'NAV ');
    assertIncludes('236 默认保留 PROJECT', rec.out, 'PROJECT ');
    assertIncludes('236 默认保留 LOG', rec.out, 'LOG    ');
    assertIncludes('236 默认保留 SCENE', rec.out, 'SCENE  ');
    assertIncludes('236 默认保留 MEMVER', rec.out, 'MEMVER ');
    assertIncludes('236 默认保留 INJECT', rec.out, 'INJECT  ');
    assertIncludes('236 默认保留焦点文本', rec.out, 'KEEP_FOCUS_TOKEN');

    // 行动层
    assertIncludes('236 默认保留指针死链提醒', rec.out, '指针块记忆路径失效');
    assertIncludes('236 默认保留现场纪律', rec.out, '现场纪律');

    // 观测/教学类折叠为一行计数；默认不再出现原文
    const count = foldedCount(rec.out);
    assert('236 默认含折叠计数行', count !== null && count > 0, rec.out);
    assert('236 默认折叠 LESSON 分母说明', !rec.out.includes('LESSON 3 条'), rec.out);
    assert('236 默认折叠关联层 RELATED', !rec.out.includes('RELATED '), rec.out);
    assert('236 默认折叠反思提醒', !rec.out.includes('还没跑过 kom reflect'), rec.out);
    assert('236 默认折叠检索教学行', !rec.out.includes('# 按需：kom search'), rec.out);
    assert('236 默认折叠收尾教学行', !rec.out.includes('# 收尾要写：'), rec.out);

    // --verbose 全量：无计数行；观测与教学行原样出现
    assert('236 verbose 不含折叠计数行', foldedCount(verb.out) === null, verb.out);
    assertIncludes('236 verbose 展开 LESSON 分母说明', verb.out, 'LESSON 3 条');
    assertIncludes('236 verbose 展开关联层', verb.out, 'RELATED ');
    assertIncludes('236 verbose 展开反思提醒', verb.out, '还没跑过 kom reflect');
    assertIncludes('236 verbose 展开检索教学行', verb.out, '# 按需：kom search <关键词>');
    assertIncludes('236 verbose 展开收尾教学行', verb.out, '# 收尾要写：');

    // 折叠行数 = verbose 里观测/教学类行数
    const obsLines = verb.out.split(/\r?\n/).filter(l => (
      /^(?:# LESSON |RELATED )/.test(l)
      || l.startsWith('# 按需')
      || l.startsWith('# 收尾要写')
      || l.startsWith('# 跨工作区在场')
      || l.startsWith('# 另一个工作区')
      || l.startsWith('# 关联层声明越界')
      || l.includes('kom reflect')
      || l.includes('上次反思')
    ));
    assert('236 折叠计数与实际折叠行数一致', count === obsLines.length, `count=${count} obs=${obsLines.length}\n${obsLines.join('\n')}`);

    // 默认更省载荷但不截断焦点
    const defB = injectedBytes(rec.out);
    const verB = injectedBytes(verb.out);
    assert('236 默认载荷小于 verbose', defB !== null && verB !== null && defB < verB, `${defB} vs ${verB}`);

    // ② boot 同源：默认折叠、--verbose 展开
    const boot = kom(['boot', '--format=plain'], s);
    const bootV = kom(['boot', '--format=plain', '--verbose'], s);
    assert('236 boot 默认含折叠计数行', foldedCount(boot.out) !== null, boot.out);
    assert('236 boot 默认折叠教学行', !boot.out.includes('# LESSON 3 条') && !boot.out.includes('# 按需 kom search'), boot.out);
    assert('236 boot verbose 不含折叠计数行', foldedCount(bootV.out) === null, bootV.out);
    assertIncludes('236 boot verbose 展开 LESSON', bootV.out, '# LESSON 3 条');
    assertIncludes('236 boot verbose 展开检索教学行', bootV.out, '# 按需 kom search <关键词>');
  }

  // ③ 开关适用性：--verbose 只属于 recall / boot；其它命令仍拒收
  {
    const s = sandbox({ git: true });
    setupProject(s);
    const bad = kom(['status', '--verbose'], s);
    assert('236 status 不接受 --verbose', bad.code !== 0, bad.out + bad.err);
  }
}

export const groups = [{ n: 236, fn: G236 }];
