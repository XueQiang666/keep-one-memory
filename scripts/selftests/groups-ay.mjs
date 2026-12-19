// groups-ay.mjs — 组 226：写入时转存过期快照与完成态勾行（UG-03）
// 1) focus / log --focus 写入成功后，在已持有的写锁内把超 tidy.days 的快照与完成态勾行搬入归档；
//    未过期快照与活跃条目原地不动；活环留单行「待跟进」桩；回显一行，零转存不输出。
// 2) 连续第二次写入零转存（不再改归档、不再输出转存行）。
// 3) recall / boot 只读，不转存、不建归档。
// 4) 归档写失败时主写入不回滚，错误可见；写入时转存不重复取锁（否则同进程第二次取锁会失败）。
import fs from 'node:fs';
import path from 'node:path';

import { DAYS_AGO, MEM, TODAY, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';
import { appendArchiveBlock } from '../lib/archive.mjs';

function gitSandbox() {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  return s;
}

function baton(extra) {
  return [
    '# 未竟事项', '',
    '> 最后更新：2026-01-01', '',
    '## 当前焦点', '',
    '- [ ] 写入前焦点', '',
    '## 下一步', '',
    `- （接自焦点 ${DAYS_AGO(5)}）过期快照甲：待推进`, '',
    `- （接自焦点 ${DAYS_AGO(1)}）新鲜快照乙：待推进`, '',
    '- [x] 已完成勾行丙', '',
    '- 活跃真待办丁', '',
    '## 悬而未决', '',
    `- （接自焦点 ${DAYS_AGO(5)}）过期活环戊：待用户验收`, '',
    '- 已完成勾行己', // 非勾选形态：不转存（只认复选框契约）
    '- [x] 已完成勾行庚', '',
    ...(extra || []),
  ].join('\n');
}

function G226() {
  group('写入时转存：过期快照与完成态勾行');

  // ① log --focus 写入时转存两类；活环留桩；未过期与活跃项不动
  {
    const s = gitSandbox();
    const loops = path.join(MEM(s), 'open-loops.md');
    write(loops, baton());
    kom(['status', '--metrics'], s);
    const r = kom(['log', '写入时转存首条', '--focus', '写入后焦点'], s);
    assert('226 log --focus 成功', r.code === 0, r.out + r.err);
    assertIncludes('226 回显一行转存结果', r.out, '写入时转存：转出 4 条（完成态 2 · 焦点快照 2');
    assertIncludes('226 回显活环留桩数', r.out, '其中 1 条留「待跟进」桩');
    const after = read(loops) || '';
    const next = after.split(/^##\s*下一步.*$/m)[1]?.split(/^##\s/m)[0] ?? '';
    assert('226 过期普通快照移出下一步', !next.includes('过期快照甲'), next);
    assert('226 未过期快照原地不动', next.includes(`（接自焦点 ${DAYS_AGO(1)}）新鲜快照乙`), next);
    assert('226 活跃待办原地不动', next.includes('活跃真待办丁'), next);
    assert('226 完成态勾行移出下一步', !next.includes('已完成勾行丙') && !after.includes('- [x] 已完成勾行庚'), after);
    assert('226 非勾选形态不按完成态转存', after.includes('- 已完成勾行己'), after);
    assert('226 活环留单行桩', after.includes(`- [ ] 待跟进（${DAYS_AGO(5)} 快照转存）：`) && after.includes('（全文 open-loops-archive.md）'), after);
    assert('226 活环桩留在原分区', (after.split(/^##\s*悬而未决.*$/m)[1] || '').includes('待跟进'), after);
    assert('226 当前焦点已刷新', after.includes('- [ ] 写入后焦点'), after);
    const arc = read(path.join(MEM(s), 'open-loops-archive.md')) || '';
    for (const t of ['过期快照甲', '已完成勾行丙', '过期活环戊：待用户验收', '已完成勾行庚']) {
      assert(`226 归档保留原文：${t}`, arc.includes(t), arc);
    }
    assertIncludes('226 归档记写入时转存分类', arc, '写入时转存（转出 4 条：完成态 2 · 焦点快照 2）');
    const sr = kom(['search', '过期快照甲'], s);
    assert('226 归档原文可检索', sr.code === 0 && sr.out.includes('过期快照甲') && sr.out.includes('open-loops-archive.md'), sr.out + sr.err);

    // ② 连续第二次写入：零转存、归档逐字节不变、不再输出转存行
    const arcBefore = arc;
    const r2 = kom(['log', '写入时转存第二条', '--focus', '写入后焦点二'], s);
    assert('226 第二次 log --focus 成功', r2.code === 0, r2.out + r2.err);
    assert('226 第二次零转存不输出转存行', !r2.out.includes('写入时转存：'), r2.out);
    assert('226 第二次归档逐字节不变', (read(path.join(MEM(s), 'open-loops-archive.md')) || '') === arcBefore, 'archive changed');
    const after2 = read(loops) || '';
    assert('226 第二次未过期快照仍原地', after2.includes(`（接自焦点 ${DAYS_AGO(1)}）新鲜快照乙`), after2);
  }

  // ③ focus 写入同样触发转存（不重复取锁，同进程二次取锁会直接失败）
  {
    const s = gitSandbox();
    const loops = path.join(MEM(s), 'open-loops.md');
    write(loops, baton());
    kom(['status', '--metrics'], s);
    const r = kom(['focus', '单独刷新焦点'], s);
    assert('226 focus 成功（写锁内未重复取锁）', r.code === 0, r.out + r.err);
    assertIncludes('226 focus 也回显转存行', r.out, '写入时转存：转出 4 条');
    const shown = r.out.match(/MEMVER ([0-9a-f]{8})/)?.[1];
    const mv = kom(['memver'], s);
    assert('226 回显 MEMVER 与转存后的最终态一致', !!shown && mv.out.includes(`MEMVER ${shown}`), r.out + mv.out);
    const after = read(loops) || '';
    assert('226 focus 后过期快照已归档', !after.includes('过期快照甲') && (read(path.join(MEM(s), 'open-loops-archive.md')) || '').includes('过期快照甲'), after);
    assert('226 focus 时旧焦点仍按默认进 log 换防',
      (read(path.join(MEM(s), 'log', `${TODAY}.md`)) || '').includes('（被新焦点取代）写入前焦点'), '');
  }

  // ③-b 归档写成功后主文件未写就失败（源随后又变）：重试不重复追加同一归档块
  {
    const s = gitSandbox();
    const source = path.join(MEM(s), 'open-loops.md');
    const archivePath = path.join(MEM(s), 'open-loops-archive.md');
    const pendingPath = path.join(MEM(s), 'local', 'tidy-pending.json');
    write(source, '# 未竟事项\n\n- 源在转存前\n');
    const body = '- [x] 归档尝试甲\n';
    appendArchiveBlock({ sourcePath: source, archivePath, archiveBody: body, pendingPath,
      banner: '# 归档\n', header: '## 第一次尝试', sourceAfter: '# 未竟事项\n\n- 已转存后\n' });
    write(source, '# 未竟事项\n\n- 源在转存前\n- [ ] 新焦点（2026-12-19）\n');
    appendArchiveBlock({ sourcePath: source, archivePath, archiveBody: body, pendingPath,
      banner: '# 归档\n', header: '## 重试', sourceAfter: '# 未竟事项\n\n- 重试后\n' });
    const arc = read(archivePath) || '';
    assert('226 重试不重复追加归档块', (arc.match(/归档尝试甲/g) || []).length === 1 && (arc.match(/kom-tidy:/g) || []).length === 1, arc);
  }

  // ④ recall / boot 只读：不转存、不建归档、接力棒逐字节不变
  {
    const s = gitSandbox();
    const loops = path.join(MEM(s), 'open-loops.md');
    write(loops, baton());
    kom(['status', '--metrics'], s);
    const before = read(loops) || '';
    const rec = kom(['recall'], s);
    assert('226 recall 成功', rec.code === 0, rec.out + rec.err);
    assert('226 recall 后接力棒逐字节不变', read(loops) === before, read(loops));
    assert('226 recall 不建归档', read(path.join(MEM(s), 'open-loops-archive.md')) === null, '');
    const boot = kom(['boot', '--format=plain'], s, { input: '{}' });
    assert('226 boot 成功', boot.code === 0, boot.out + boot.err);
    assert('226 boot 后接力棒逐字节不变', read(loops) === before, read(loops));
    assert('226 boot 不建归档', read(path.join(MEM(s), 'open-loops-archive.md')) === null, '');
  }

  // ⑤ 转存失败：主写入已落盘不回滚，错误可见
  {
    const s = gitSandbox();
    const loops = path.join(MEM(s), 'open-loops.md');
    write(loops, baton());
    kom(['status', '--metrics'], s);
    fs.mkdirSync(path.join(MEM(s), 'open-loops-archive.md'), { recursive: true });
    const r = kom(['log', '失败场景主写入', '--focus', '失败场景新焦点'], s);
    assert('226 转存失败不影响主写入退出码', r.code === 0, r.out + r.err);
    assertIncludes('226 转存失败错误可见', r.out + r.err, '写入时转存失败');
    assertIncludes('226 转存失败说明未回滚', r.out + r.err, '未回滚');
    const after = read(loops) || '';
    assert('226 失败时主写入仍生效', after.includes('- [ ] 失败场景新焦点'), after);
    assert('226 失败时过期条未丢', after.includes('过期快照甲'), after);
    assertIncludes('226 失败时日志主写入仍生效', read(path.join(MEM(s), 'log', `${TODAY}.md`)) || '', '失败场景主写入');
  }
}

export const groups = [{ n: 226, fn: G226 }];
