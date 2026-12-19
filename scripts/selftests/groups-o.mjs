// groups-o.mjs — AF-2 批次半状态对账（组 106 起；卡片见 .scratch/archive/2026-11-18-02-af2-batch-halfstate-backlog.md）
// 独立文件：groups-a 的 batch 组已覆盖正常流转，这里只压「两次写之间被 kill」的恢复面。
import fs from 'node:fs';
import path from 'node:path';

import { MEM, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

// 两卡批次：T1 先跑完，T2 留作崩溃窗口的观察对象
function batchSandbox() {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  kom(['batch', 'new', 'B1'], s);
  kom(['batch', 'add', 'T1', '卡一'], s);
  kom(['batch', 'add', 'T2', '卡二'], s);
  return s;
}

const batchFile = (s) => path.join(MEM(s), 'batches',
  fs.readdirSync(path.join(MEM(s), 'batches')).find(f => f.endsWith('-B1.md')));
const loopsText = (s) => read(path.join(MEM(s), 'open-loops.md'));
const memver = (s) => kom(['memver'], s).out.match(/MEMVER ([0-9a-f]{8})/)?.[1];
// 模拟崩溃窗口：只改卡态，不碰焦点（真实崩溃里 focusWatermark 就没跑到）
const setCard = (s, from, to) => write(batchFile(s), read(batchFile(s)).replace(from, to));

function G106() {
  group('AF-2 批次半状态：卡态 vs 焦点水位对账');

  {
    // ① 正常流转不误报：start 后焦点就是执行态，recall / status 都该安静
    const s = batchSandbox();
    kom(['batch', 'start', 'T1'], s);
    const rc = kom(['recall'], s);
    assert('A1 正常 start：recall 不报半状态', !rc.out.includes('批次半状态'), rc.out);
    const st = kom(['status', '--metrics'], s);
    assert('A1 正常 start：status 不报半状态', !st.out.includes('批次半状态'), st.out);
  }

  {
    // ② start 崩在写卡与写焦点之间：T2 已 ~、焦点还停在「T1 ✅ → 下一步 T2」
    const s = batchSandbox();
    kom(['batch', 'start', 'T1'], s);
    kom(['batch', 'done', 'T1'], s);
    setCard(s, '- [ ] T2', '- [~] T2');
    const st = kom(['status', '--metrics'], s);
    assertIncludes('A2 status 点名 start 半状态', st.out, '批次半状态');
    assertIncludes('A2 指向在途卡 T2', st.out, '卡 T2 已在途');
    assertIncludes('A2 给幂等修复命令', st.out, 'kom batch start T2');
    const rc = kom(['recall'], s);
    assertIncludes('A2 recall 开场也点名', rc.out, '批次半状态');
    assert('A2 recall 仍正常退出', rc.code === 0, rc.out + rc.err);
    // 同一条 start 重跑 = 只补水位（卡态已是最新）
    const fix = kom(['batch', 'start', 'T2', '--if-ver', memver(s)], s);
    assert('A2 幂等 start 退出 0', fix.code === 0, fix.out + fix.err);
    assertIncludes('A2 明说只补水位', fix.out, '已在途');
    assertIncludes('A2 焦点回到执行态', loopsText(s), '执行 B1 · T2');
    assertIncludes('A2 卡态没被重复改写', read(batchFile(s)), '- [~] T2');
    assert('A2 修复后 status 清零', !kom(['status', '--metrics'], s).out.includes('批次半状态'));
  }

  {
    // ③ done 崩在写卡与写焦点之间：T1 已 x、焦点仍是「执行 B1 · T1」
    const s = batchSandbox();
    kom(['batch', 'start', 'T1'], s);
    setCard(s, '- [~] T1', '- [x] T1');
    const st = kom(['status', '--metrics'], s);
    assertIncludes('A3 status 点名 done 半状态', st.out, '批次半状态');
    assertIncludes('A3 指出卡已完成', st.out, '已完成');
    assertIncludes('A3 指向下一卡修复', st.out, 'kom batch start T2');
    const fix = kom(['batch', 'start', 'T2', '--if-ver', memver(s)], s);
    assert('A3 启动下一卡成功', fix.code === 0, fix.out + fix.err);
    assertIncludes('A3 焦点推进到 T2', loopsText(s), '执行 B1 · T2');
    assert('A3 修复后清零', !kom(['status', '--metrics'], s).out.includes('批次半状态'));
  }

  {
    // ④ 末卡 done 崩溃：没有下一卡可 start，修复路径应是 close
    const s = batchSandbox();
    kom(['batch', 'start', 'T1'], s);
    kom(['batch', 'done', 'T1'], s);
    kom(['batch', 'start', 'T2'], s);
    setCard(s, '- [~] T2', '- [x] T2');
    const st = kom(['status', '--metrics'], s);
    assertIncludes('A4 末卡半状态被点名', st.out, '批次半状态');
    assertIncludes('A4 建议 close 收尾', st.out, 'kom batch close');
    const fix = kom(['batch', 'close', '--if-ver', memver(s)], s);
    assert('A4 close 收尾成功', fix.code === 0, fix.out + fix.err);
    assertIncludes('A4 焦点接回无在途态', loopsText(s), '无在途批次');
    assert('A4 关闭后不再报半状态', !kom(['status', '--metrics'], s).out.includes('批次半状态'));
  }

  {
    // ⑤ 人手改焦点不误报：只认 batch 写过的水印形态，宁可漏报也不冤枉人
    const s = batchSandbox();
    kom(['batch', 'start', 'T1'], s);
    const f = kom(['focus', '自己安排的下一步', '--if-ver', memver(s)], s);
    assert('A5 手写焦点成功', f.code === 0, f.out + f.err);
    const st = kom(['status', '--metrics'], s);
    assert('A5 人手焦点不报半状态', !st.out.includes('批次半状态'), st.out);
    const rc = kom(['recall'], s);
    assert('A5 recall 也不误报', !rc.out.includes('批次半状态'), rc.out);
  }

  {
    // ⑥ 全部完成但未 close：焦点「全部 2 卡完成」，卡态一致——不是半状态
    const s = batchSandbox();
    kom(['batch', 'start', 'T1'], s);
    kom(['batch', 'done', 'T1'], s);
    kom(['batch', 'start', 'T2'], s);
    kom(['batch', 'done', 'T2'], s);
    assertIncludes('A6 末卡水位是全部完成', loopsText(s), '全部 2 卡完成');
    assert('A6 全部完成不误报', !kom(['status', '--metrics'], s).out.includes('批次半状态'));
  }
}

export const groups = [
  // 组 106：AF-2 批次半状态对账
  { n: 106, fn: G106 },
];
