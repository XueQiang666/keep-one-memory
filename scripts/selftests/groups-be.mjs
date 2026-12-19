// groups-be.mjs — 组 232：全局偏好对话内确认通道（UG-09）
// 1) 带确认原话的批准非交互可用并留痕；不带原话的非交互调用仍拒；空/过短原话拒；
// 2) 交互口令路径回执方式为 terminal；
// 3) recall 与 status 摘要显示待审队列条数 / 编号 / 首行，为空不输出；
// 4) 全局指针块含「入待审 → 复述确认 → 代批」流程句且重跑幂等。
import path from 'node:path';

import { assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

function setup() {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  return s;
}

function G232() {
  group('全局偏好对话内确认通道');

  // 空队列：recall 与状态摘要都不输出待审行
  {
    const s = setup();
    assert('232 空队列 recall 不显示待审行', !kom(['recall'], s).out.includes('待审全局偏好'), '');
    assert('232 空队列状态摘要不显示待审行', !kom(['status'], s).out.includes('待审全局偏好'), '');
  }

  const s = setup();
  const profile = path.join(s.home, 'profile.md');
  const before = read(profile);
  const queued = kom(['pref', '对话确认偏好：提交信息用中文', '--sec', '沟通与协作', '--src', '多项目复现'], s);
  const id = queued.out.match(/待审队列：([a-f0-9]{12})/)?.[1];
  assert('232 待审入队成功', queued.code === 0 && !!id, queued.out + queued.err);

  // ① recall 与状态摘要显示条数、编号、首行
  const rec = kom(['recall'], s);
  assertIncludes('232 recall 显示待审条数', rec.out, '待审全局偏好 1 条');
  assertIncludes('232 recall 显示待审编号', rec.out, id);
  assertIncludes('232 recall 显示待审首行', rec.out, '对话确认偏好：提交信息用中文');
  const st = kom(['status'], s);
  const stLines = st.out.replace(/\r?\n$/, '').split(/\r?\n/);
  assertIncludes('232 状态摘要显示待审条数', st.out, '待审全局偏好 1 条');
  assertIncludes('232 状态摘要显示待审编号', st.out, id);
  assertIncludes('232 状态摘要显示待审首行', st.out, '对话确认偏好：提交信息用中文');
  assert('232 状态摘要仍不超过十行', stLines.length <= 10, `${stLines.length} 行：\n${st.out}`);

  // ② 不带确认原话的非交互调用仍被拒，文案不变
  const nonTty = kom(['pref', '--approve', id], s);
  assert('232 非交互无原话被拒且文案不变',
    nonTty.code !== 0 && nonTty.err.includes('偏好批准必须在交互终端执行；agent 或非交互环境不得代批'), nonTty.out + nonTty.err);
  assert('232 非交互拒绝后全局偏好不变', read(profile) === before);

  // ③ 空 / 过短确认原话被拒
  const empty = kom(['pref', '--approve', id, '--confirm', ''], s);
  assert('232 确认原话为空被拒', empty.code !== 0 && /--confirm/.test(empty.err), empty.out + empty.err);
  const short = kom(['pref', '--approve', id, '--confirm', '好'], s);
  assert('232 确认原话过短被拒', short.code !== 0 && /确认原话过短/.test(short.err), short.out + short.err);
  assert('232 空/过短原话拒绝后全局偏好不变', read(profile) === before);

  // ④ 带确认原话的非交互批准成功并留痕
  const quote = '同意，按这个记';
  const approved = kom(['pref', '--approve', id, '--confirm', quote], s);
  assert('232 非交互带确认原话批准成功', approved.code === 0, approved.out + approved.err);
  assertIncludes('232 批准后偏好落盘', read(profile) || '', '对话确认偏好：提交信息用中文');
  const pendingAfter = read(path.join(s.home, 'local', 'pref-pending.jsonl')) || '';
  assert('232 批准后移出待审队列', !pendingAfter.includes(id), pendingAfter);
  const receiptsRaw = read(path.join(s.home, 'pref-approvals.jsonl')) || '';
  const receipt = receiptsRaw.split(/\r?\n/).filter(l => l.trim()).map(l => { try { return JSON.parse(l); } catch { return null; } })
    .filter(Boolean).find(r => r.id === id);
  assert('232 回执方式为对话确认', receipt?.method === 'chat-confirm', receiptsRaw);
  assert('232 回执记录确认原话', receipt?.confirmQuote === quote, receiptsRaw);
  assert('232 回执记录时间与来源项目', /^\d{4}-\d{2}-\d{2}T/.test(receipt?.approvedAt || '') && receipt?.sourceProject === s.proj, receiptsRaw);

  // ⑤ 已批准记录可列出确认原话
  const list = kom(['pref', '--approvals'], s);
  assert('232 --approvals 列出记录', list.code === 0 && list.out.includes('已批准全局偏好 1 条'), list.out + list.err);
  assertIncludes('232 --approvals 列出方式', list.out, '对话确认');
  assertIncludes('232 --approvals 列出确认原话', list.out, quote);

  // ⑥ 全局指针块含流程句且重跑幂等
  write(path.join(s.tools, '.claude', 'CLAUDE.md'), '# CLAUDE.md\n');
  const wired = kom(['wire'], s);
  assert('232 wire 成功', wired.code === 0, wired.out + wired.err);
  const pointerFile = path.join(s.tools, '.claude', 'CLAUDE.md');
  const block = read(pointerFile) || '';
  assertIncludes('232 指针块含入待审队列', block, '入待审队列');
  assertIncludes('232 指针块含复述确认', block, '向用户逐条复述并请求确认');
  assertIncludes('232 指针块含确认后代批命令', block, '--confirm "<用户确认原话>"');
  const rewired = kom(['wire'], s);
  assert('232 指针块重跑幂等', rewired.code === 0 && (read(pointerFile) || '') === block, rewired.out + rewired.err);
}

export const groups = [{ n: 232, fn: G232 }];
