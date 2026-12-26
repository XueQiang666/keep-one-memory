// groups-cq.mjs — 组 283：项目层踩坑库（pitfalls）存储与命令面（卡 01）
// 1) init 预建 pitfalls/、模板 INDEX 导航、help / 用法登记；
// 2) add 首建文件头与四段占位、同文件追加与 lastver 自续、同标题 / 非法参数拒写、外部改动拒写与 --if-ver；
// 3) list / show / check 只读行为与退出码（四段占位、状态词表、前缀、重复、非法文件名、围栏内伪标题）；
// 4) import 解析 cloudisle 格式（多行 / 围栏 / 来源 / 编号顺延 / 重复跳过幂等 / --ver / 错误路径）；
// 5) 密钥默认拒写、--redact 脱敏写入（add 与 import）；KOM_READ_ONLY=1 只放行 list|show|check。
import fs from 'node:fs';
import path from 'node:path';

import { MEM, TODAY, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

const pdir = (s) => path.join(MEM(s), 'pitfalls');
const pfile = (s, tech) => path.join(pdir(s), `${tech}.md`);
const SECRET = (c) => `ghp_${c.repeat(36)}`;

function initSandbox() {
  const s = sandbox();
  const r = kom(['init'], s);
  assert('283 init 成功', r.code === 0, r.out + r.err);
  return s;
}

function G283() {
  group('踩坑库存储与命令面（卡 01，组 283）');

  // ① 脚手架：init 预建 pitfalls/、模板 INDEX 导航、帮助与用法
  {
    const s = initSandbox();
    assert('283 init 预建空 pitfalls/ 目录', fs.existsSync(pdir(s)));
    assertIncludes('283 模板 INDEX 导航含 pitfalls/', read(path.join(MEM(s), 'INDEX.md')) || '', 'pitfalls/');
    const help = kom(['--help'], s);
    assert('283 help 退出 0', help.code === 0, help.err);
    assertIncludes('283 help 含 pitfall add 用法', help.out, 'kom pitfall add');
    assertIncludes('283 help 含 pitfall 只读用法', help.out, 'kom pitfall list');
    assertIncludes('283 help 含 pitfall import 用法', help.out, 'kom pitfall import');
    const bare = kom(['pitfall'], s);
    assert('283 缺子命令退出 1', bare.code === 1, bare.out + bare.err);
    assertIncludes('283 缺子命令给用法', bare.err, 'kom pitfall add');
    const unknown = kom(['pitfall', 'zzz'], s);
    assert('283 未知子命令退出 1', unknown.code === 1, unknown.out);
    assertIncludes('283 未知子命令点名', unknown.err, '未知 pitfall 子命令：zzz');
  }

  // ② add / list / show / check（占位态 → 完整态）
  {
    const s = initSandbox();
    const l0 = kom(['pitfall', 'list'], s);
    assert('283 空库 list 退出 0', l0.code === 0, l0.err);
    assertIncludes('283 空库 list 给起步提示', l0.out, '尚无踩坑记录');
    const lt0 = kom(['pitfall', 'list', '--tech', 'java-vue'], s);
    assert('283 空库 list --tech 退出 0', lt0.code === 0, lt0.err);
    assertIncludes('283 空库 list --tech 提示未找到', lt0.out, '未找到技术「java-vue」');

    const a1 = kom(['pitfall', 'add', 'GPUI 手势回调里改状态导致借用冲突', '--tech', 'GPUI', '--scope', 'crates/ui', '--ver', '0.2'], s);
    assert('283 add 首条退出 0', a1.code === 0, a1.out + a1.err);
    assertIncludes('283 add 首条回显已创建与 ID', a1.out, '已创建踩坑条目：pitfalls/gpui.md#GPUI-1（状态 有效）');
    const f = pfile(s, 'gpui');
    const md1 = read(f) || '';
    for (const line of [
      '# 技术踩坑库 · gpui',
      '> 技术：gpui', '> 版本：0.2', '> 范围：crates/ui', `> 最后更新：${TODAY}`,
      '## GPUI-1 GPUI 手势回调里改状态导致借用冲突',
      '- 状态：有效', '- 范围：crates/ui', `- 首记：${TODAY} · 复核：-`,
      '- 症状：[待补]', '- 根因：[待补]', '- 正解：[待补]', '- 证据：[待补]',
    ]) assertIncludes(`283 首建文件含「${line}」`, md1, line);

    const a2 = kom(['pitfall', 'add', '窗口关闭时 Task 未取消', '--tech', 'gpui'], s);
    assert('283 add 二次退出 0（lastver 自续）', a2.code === 0, a2.out + a2.err);
    assertIncludes('283 二次 add 回显已追加 GPUI-2', a2.out, '已追加踩坑条目：pitfalls/gpui.md#GPUI-2');
    const md2 = read(f) || '';
    assertIncludes('283 第二条条目入文件', md2, '## GPUI-2 窗口关闭时 Task 未取消');
    assertIncludes('283 首条仍在', md2, '## GPUI-1 GPUI 手势回调里改状态导致借用冲突');
    assert('283 文件头版本 / 范围未被清空', md2.includes('> 版本：0.2') && md2.includes('> 范围：crates/ui'), md2.slice(0, 200));

    const beforeDup = read(f);
    const dup = kom(['pitfall', 'add', '  gpui 手势回调里改状态导致借用冲突 ', '--tech', 'gpui'], s);
    assert('283 同标题归一化拒写退出 1', dup.code === 1, dup.out);
    assertIncludes('283 同标题指向已有 ID', dup.err, '同标题踩坑条目已存在：pitfalls/gpui.md#GPUI-1');
    assert('283 同标题拒写文件不变', read(f) === beforeDup);

    const badTech = kom(['pitfall', 'add', 'x', '--tech', 'Bad Tech'], s);
    assert('283 非法 tech 退出 1', badTech.code === 1, badTech.out);
    assertIncludes('283 非法 tech 指出规则', badTech.err, '--tech 只接受');
    const noTech = kom(['pitfall', 'add', 'x'], s);
    assert('283 缺 --tech 退出 1', noTech.code === 1, noTech.out);
    assertIncludes('283 缺 --tech 点名', noTech.err, '缺少 --tech');
    const emptyT = kom(['pitfall', 'add', '   ', '--tech', 'gpui'], s);
    assert('283 空标题退出 1', emptyT.code === 1, emptyT.out);
    assertIncludes('283 空标题给用法', emptyT.err, '用法：kom pitfall add');
    const multi = kom(['pitfall', 'add', '第一行\n第二行', '--tech', 'gpui'], s);
    assert('283 多行标题退出 1', multi.code === 1, multi.out);
    assertIncludes('283 多行标题给改法', multi.err, '标题须单行');
    assert('283 非法写入不改文件', read(f) === beforeDup);

    const list = kom(['pitfall', 'list'], s);
    assert('283 list 退出 0', list.code === 0, list.err);
    assertIncludes('283 list 计文件与条数', list.out, '1 文件 / 2 条');
    assertIncludes('283 list 文件行', list.out, 'gpui.md · 2 条');
    assertIncludes('283 list 条目行 GPUI-1', list.out, 'GPUI-1 · [待补] · GPUI 手势回调里改状态导致借用冲突');
    assertIncludes('283 list 条目行 GPUI-2', list.out, 'GPUI-2 · [待补] · 窗口关闭时 Task 未取消');
    const listT = kom(['pitfall', 'list', '--tech', 'gpui'], s);
    assert('283 list --tech 命中退出 0', listT.code === 0 && listT.out.includes('gpui.md · 2 条'), listT.out + listT.err);
    const listBad = kom(['pitfall', 'list', '--tech', 'Bad Tech'], s);
    assert('283 list 非法 --tech 退出 1', listBad.code === 1 && listBad.err.includes('--tech 只接受'), listBad.out + listBad.err);

    const show = kom(['pitfall', 'show', 'gpui-2'], s);
    assert('283 show 小写 ID 退出 0', show.code === 0, show.out + show.err);
    assertIncludes('283 show 含文件与行号', show.out, 'pitfalls/gpui.md · L');
    assertIncludes('283 show 含 ID 与状态', show.out, 'GPUI-2 · 有效 · [待补]');
    assertIncludes('283 show 打印条目原文', show.out, '## GPUI-2 窗口关闭时 Task 未取消');
    assertIncludes('283 show 打印字段', show.out, '- 症状：[待补]');
    const showNo = kom(['pitfall', 'show', 'GPUI-99'], s);
    assert('283 show 不存在退出 1', showNo.code === 1, showNo.out);
    assertIncludes('283 show 不存在列已有 ID', showNo.err, '踩坑条目不存在：GPUI-99（已有：GPUI-1、GPUI-2');
    const showUsage = kom(['pitfall', 'show'], s);
    assert('283 show 缺 ID 退出 1', showUsage.code === 1 && showUsage.err.includes('用法：kom pitfall show'), showUsage.out + showUsage.err);

    const chk = kom(['pitfall', 'check'], s);
    assert('283 check 占位未补退出 1', chk.code === 1, chk.out + chk.err);
    assertIncludes('283 check 列出四段待补', chk.out, '四段未补全：症状、根因、正解、证据');
    assertIncludes('283 check 行含文件与行号', chk.out, '! pitfalls/gpui.md:');
    assertIncludes('283 check 行含 ID', chk.out, 'GPUI-1 · 四段未补全');
    const chkT = kom(['pitfall', 'check', '--tech', 'gpui'], s);
    assert('283 check --tech 过滤后仍退出 1', chkT.code === 1 && chkT.out.includes('1 文件 / 2 条'), chkT.out + chkT.err);
    const chkEmpty = kom(['pitfall', 'check', '--tech', 'java-vue'], s);
    assert('283 check 无匹配文件退出 0', chkEmpty.code === 0 && chkEmpty.out.includes('当前 0 条'), chkEmpty.out + chkEmpty.err);

    write(f, [
      '# 技术踩坑库 · gpui', '',
      '> 技术：gpui', '> 版本：0.2', '> 范围：-', `> 最后更新：${TODAY}`, '',
      '## GPUI-1 完整条目', '',
      '- 状态：有效', '- 范围：-', `- 首记：${TODAY} · 复核：-`,
      '- 症状：点击后 panic', '- 根因：借用未释放', '- 正解：先 clone', '- 证据：issue #12', '',
    ].join('\n'));
    const okChk = kom(['pitfall', 'check'], s);
    assert('283 check 完整条目通过退出 0', okChk.code === 0, okChk.out + okChk.err);
    assertIncludes('283 check 通过文案', okChk.out, '✓ 通过');
    const okList = kom(['pitfall', 'list'], s);
    assertIncludes('283 list 完整条目标状态而非待补', okList.out, 'GPUI-1 · 有效 · 完整条目');
    const okShow = kom(['pitfall', 'show', 'gpui-1'], s);
    assert('283 show 完整条目不标待补', okShow.code === 0 && okShow.out.includes('GPUI-1 · 有效\n') && !okShow.out.includes('[待补]'), okShow.out);
  }

  // ③ 写前对账：连写自续、外部改动拒写并给 --if-ver 出路、跨 slug 去连字符大写前缀
  {
    const s = initSandbox();
    const a = kom(['pitfall', 'add', '第一条坑', '--tech', 'rust-gpui'], s);
    assert('283 连写第一条成功', a.code === 0, a.out + a.err);
    const b = kom(['pitfall', 'add', '第二条坑', '--tech', 'rust-gpui'], s);
    assert('283 连写第二条成功（lastver 自续）', b.code === 0, b.out + b.err);
    const f = pfile(s, 'rust-gpui');
    assertIncludes('283 连字符 tech 的 ID 前缀去连字符大写', read(f) || '', '## RUSTGPUI-2 第二条坑');

    write(f, `${read(f) || ''}\n<!-- 外部改动 -->\n`);
    const before = read(f);
    const blocked = kom(['pitfall', 'add', '第三条坑', '--tech', 'rust-gpui'], s);
    assert('283 读后被改拒写退出 1', blocked.code === 1, blocked.out);
    assertIncludes('283 拒写提示 MEMVER', blocked.err, 'MEMVER 已从');
    assertIncludes('283 拒写指出 recall 出路', blocked.err, '先 kom recall 重读');
    assert('283 拒写文件不变', read(f) === before);
    const fp = blocked.err.match(/--if-ver\s+([a-f0-9]+)/)?.[1] || '';
    assert('283 拒写给出当前指纹', /^[a-f0-9]+$/.test(fp), blocked.err);
    const forced = kom(['pitfall', 'add', '第三条坑', '--tech', 'rust-gpui', '--if-ver', fp], s);
    assert('283 --if-ver 带指纹强写成功', forced.code === 0, forced.out + forced.err);
    assertIncludes('283 强写追加 RUSTGPUI-3', read(f) || '', '## RUSTGPUI-3 第三条坑');
  }

  // ④ 密钥扫描：add 与 import 默认拒写、--redact 脱敏写入
  {
    const s = initSandbox();
    const secret = SECRET('A');
    const rej = kom(['pitfall', 'add', `排查发现 token ${secret}`, '--tech', 'sec-tech'], s);
    assert('283 add 疑似密钥默认拒写', rej.code === 1 && !fs.existsSync(pfile(s, 'sec-tech')), rej.out + rej.err);
    assertIncludes('283 拒写说明命中参数与模式', rej.err, '检测到疑似敏感凭据（参数 标题，第 1 行命中「GitHub令牌」）');
    assertIncludes('283 拒绝文案保留 --redact 出路', rej.err, '--redact 脱敏写入');
    const red = kom(['pitfall', 'add', `排查发现 token ${secret}`, '--tech', 'sec-tech', '--redact'], s);
    assert('283 add --redact 脱敏写入退出 0', red.code === 0, red.out + red.err);
    assertIncludes('283 脱敏回显处数与模式', red.out, '已脱敏 1 处敏感内容后写入（模式：GitHub令牌）');
    const md = read(pfile(s, 'sec-tech')) || '';
    assert('283 脱敏后文件不含原密钥且含占位', !md.includes(secret) && md.includes('已脱敏'), md);

    const secretB = SECRET('B');
    write(path.join(s.proj, 'docs', 'sec-leak.md'), [
      '## 1. 泄露示例', '',
      `**症状**：日志里出现 ${secretB}`, '',
      '**根因**：硬编码', '', '**正解**：改用环境变量', '', '**证据**：commit abc', '',
    ].join('\n'));
    const before = read(pfile(s, 'sec-tech'));
    const impRej = kom(['pitfall', 'import', 'docs/sec-leak.md', '--tech', 'sec-tech'], s);
    assert('283 import 疑似密钥拒写退出 1', impRej.code === 1, impRej.out);
    assertIncludes('283 import 拒写指名条目症状', impRej.err, '条目 1 症状');
    assert('283 import 拒写文件不变', read(pfile(s, 'sec-tech')) === before);
    const impRed = kom(['pitfall', 'import', 'docs/sec-leak.md', '--tech', 'sec-tech', '--redact'], s);
    assert('283 import --redact 脱敏写入退出 0', impRed.code === 0, impRed.out + impRed.err);
    assertIncludes('283 import 脱敏回显', impRed.out, '已脱敏 1 处敏感内容后写入');
    const md2 = read(pfile(s, 'sec-tech')) || '';
    assert('283 import 脱敏后不含原密钥且含占位', !md2.includes(secretB) && md2.includes('已脱敏'), md2);
    assertIncludes('283 import 脱敏后条目仍带来源', md2, '来源：docs/sec-leak.md');
  }

  // ⑤ import：cloudisle 格式解析、编号顺延、重复跳过幂等、--ver、错误路径
  {
    const s = initSandbox();
    write(path.join(s.proj, 'docs', 'gpui-pitfalls.md'), [
      '# GPUI 踩坑记录', '',
      '> 适用范围：crates/ui 与 crates/app', '',
      '## 1. 手势回调里改状态导致借用冲突', '',
      '**症状**：点击后 panic，日志报 already borrowed。', '',
      '**根因**：RefCell 借用未释放。', '',
      '**正解**：先 clone 再更新。', '',
      '```rust', 'let x = state.get().clone();', '```', '',
      '**证据**：issue #12。', '',
      '## 2. 窗口关闭时 Task 未取消', '',
      '**症状**：退出后日志继续。', '',
      '**根因**：没有 on_release。', '',
      '**正解**：监听窗口事件取消 Task。', '',
      '**证据**：PR #44', '',
      '## 3. 多行证据条目', '',
      '**症状**：启动慢。', '',
      '**根因**：同步扫盘。', '',
      '**正解**：改异步。', '',
      '**证据**：第一行证据', '第二行证据', '',
    ].join('\n'));
    const f = pfile(s, 'gpui');
    const imp = kom(['pitfall', 'import', 'docs/gpui-pitfalls.md', '--tech', 'gpui', '--ver', '0.2'], s);
    assert('283 import 解析退出 0', imp.code === 0, imp.out + imp.err);
    assertIncludes('283 import 回显条数与编号范围', imp.out, '已导入 3 条：pitfalls/gpui.md（GPUI-1…GPUI-3）');
    const md = read(f) || '';
    for (const line of [
      '# 技术踩坑库 · gpui', '> 技术：gpui', '> 版本：0.2', '> 范围：crates/ui 与 crates/app', `> 最后更新：${TODAY}`,
      '## GPUI-1 手势回调里改状态导致借用冲突', '- 状态：有效', `- 首记：${TODAY} · 复核：-`,
      '- 症状：点击后 panic，日志报 already borrowed。',
      '- 根因：RefCell 借用未释放。',
      'let x = state.get().clone();',
      '- 证据：issue #12。', '来源：docs/gpui-pitfalls.md',
      '## GPUI-2 窗口关闭时 Task 未取消', '- 证据：PR #44',
      '## GPUI-3 多行证据条目', '- 证据：第一行证据', '  第二行证据',
    ]) assertIncludes(`283 导入条目含「${line}」`, md, line);
    assert('283 import 完整字段不写 [待补]', !md.includes('[待补]'), md);
    const chk = kom(['pitfall', 'check'], s);
    assert('283 导入后的条目 check 通过', chk.code === 0, chk.out + chk.err);
    assertIncludes('283 check 统计 3 条', chk.out, '1 文件 / 3 条');

    const beforeRe = read(f);
    const impAgain = kom(['pitfall', 'import', 'docs/gpui-pitfalls.md', '--tech', 'gpui'], s);
    assert('283 import 重复执行退出 0', impAgain.code === 0, impAgain.out + impAgain.err);
    assertIncludes('283 import 重复执行全部跳过', impAgain.out, '未导入：3 条全部已收录（跳过重复 3 条）');
    assert('283 import 幂等文件不变', read(f) === beforeRe);

    write(path.join(s.proj, 'docs', 'gpui-more.md'), [
      '# 追加批次', '',
      '## 1. 新条目甲', '',
      '**症状**：甲症状', '', '**根因**：甲根因', '', '**正解**：甲正解', '', '**证据**：甲证据', '',
      '## 5. 新条目乙', '',
      '**症状**：乙症状', '', '**根因**：乙根因', '', '**正解**：乙正解', '', '**证据**：乙证据', '',
      '## 6. 窗口关闭时 Task 未取消', '',
      '**症状**：重复条目', '', '**根因**：r', '', '**正解**：f', '', '**证据**：e', '',
    ].join('\n'));
    const imp2 = kom(['pitfall', 'import', 'docs/gpui-more.md', '--tech', 'gpui'], s);
    assert('283 import 冲突编号顺延退出 0', imp2.code === 0, imp2.out + imp2.err);
    assertIncludes('283 import 回显新增与跳过数', imp2.out, '已导入 2 条（跳过重复 1 条）：pitfalls/gpui.md（GPUI-4…GPUI-5）');
    const md2 = read(f) || '';
    assertIncludes('283 源编号 1 冲突顺延为 GPUI-4', md2, '## GPUI-4 新条目甲');
    assertIncludes('283 源编号 5 保留为 GPUI-5', md2, '## GPUI-5 新条目乙');
    assertIncludes('283 追加来源按文件记录', md2, '来源：docs/gpui-more.md');
    assert('283 重复标题条目未写入', !md2.includes('重复条目'), md2);
    assert('283 条目总数为 5', (md2.match(/^## GPUI-/gm) || []).length === 5, String((md2.match(/^## GPUI-/gm) || []).length));

    const beforeRe2 = read(f);
    const imp3 = kom(['pitfall', 'import', 'docs/gpui-more.md', '--tech', 'gpui'], s);
    assert('283 import 二次跳过幂等', imp3.code === 0 && imp3.out.includes('未导入：3 条全部已收录') && read(f) === beforeRe2, imp3.out + imp3.err);

    write(path.join(s.proj, 'docs', 'gpui-ver.md'), [
      '## 9. 版本更新条目', '', '**症状**：s', '', '**根因**：c', '', '**正解**：f', '', '**证据**：e', '',
    ].join('\n'));
    const imp4 = kom(['pitfall', 'import', 'docs/gpui-ver.md', '--tech', 'gpui', '--ver', '0.3'], s);
    assert('283 import 再次导入更新版本头', imp4.code === 0, imp4.out + imp4.err);
    assertIncludes('283 源编号 9 保留为 GPUI-9', read(f) || '', '## GPUI-9 版本更新条目');
    assertIncludes('283 --ver 更新既有文件头', read(f) || '', '> 版本：0.3');
    const chk2 = kom(['pitfall', 'check'], s);
    assert('283 追加后 check 仍通过', chk2.code === 0 && chk2.out.includes('1 文件 / 6 条'), chk2.out + chk2.err);

    // 错误路径
    const noSrc = kom(['pitfall', 'import', 'docs/nope.md', '--tech', 'gpui'], s);
    assert('283 import 缺源文件退出 1', noSrc.code === 1, noSrc.out);
    assertIncludes('283 import 缺源提示路径', noSrc.err, '导入源不存在或不可读');
    write(path.join(s.proj, 'docs', 'empty.md'), '# 只有标题\n\n没有条目\n');
    const noEntries = kom(['pitfall', 'import', 'docs/empty.md', '--tech', 'gpui'], s);
    assert('283 import 无条目退出 1', noEntries.code === 1, noEntries.out);
    assertIncludes('283 import 无条目说明格式', noEntries.err, '未从 docs/empty.md 识别到条目');
    assertIncludes('283 import 无条目给出四段标签', noEntries.err, '**症状**');
    const noFileArg = kom(['pitfall', 'import', '--tech', 'gpui'], s);
    assert('283 import 缺文件参数退出 1', noFileArg.code === 1 && noFileArg.err.includes('用法：kom pitfall import'), noFileArg.out + noFileArg.err);
    const noTech = kom(['pitfall', 'import', 'docs/empty.md'], s);
    assert('283 import 缺 --tech 退出 1', noTech.code === 1 && noTech.err.includes('缺少 --tech'), noTech.out + noTech.err);

    write(path.join(s.proj, 'docs', 'vue.md'), '## 1. Vue 响应式陷阱\n**症状**：s\n**根因**：c\n**正解**：f\n**证据**：e\n');
    const impVue = kom(['pitfall', 'import', 'docs/vue.md', '--tech', 'Java-Vue'], s);
    assert('283 import 技术名归一化小写', impVue.code === 0 && fs.existsSync(pfile(s, 'java-vue')), impVue.out + impVue.err);
    assertIncludes('283 import java-vue 前缀为 JAVAVUE', read(pfile(s, 'java-vue')) || '', '## JAVAVUE-1 Vue 响应式陷阱');
  }

  // ⑥ check 结构问题矩阵 + 非法文件名 + 围栏内伪标题忽略
  {
    const s = initSandbox();
    const empty = kom(['pitfall', 'check'], s);
    assert('283 check 无文件退出 0', empty.code === 0, empty.out + empty.err);
    assertIncludes('283 check 无文件标 0 条', empty.out, '0 文件 / 0 条');

    write(pfile(s, 'gpui'), [
      '# 技术踩坑库 · gpui', '',
      '## 无 ID 只有标题',
      '- 状态：有效', '- 症状：s', '- 根因：c', '- 正解：f', '- 证据：e', '',
      '## GPUI-1 缺状态',
      '- 症状：s', '- 根因：c', '- 正解：f', '- 证据：e', '',
      '## GPUI-2 非法状态',
      '- 状态：已解决', '- 症状：s', '- 根因：c', '- 正解：f', '- 证据：e', '',
      '## GPUI-3 占位未补',
      '- 状态：有效', '- 症状：[待补]', '- 根因：c', '- 正解：f', '- 证据：e', '',
      '## JAVA-4 前缀错',
      '- 状态：有效', '- 症状：s', '- 根因：c', '- 正解：f', '- 证据：e', '',
      '## JAVA-4 重复 ID',
      '- 状态：有效', '- 症状：s', '- 根因：c', '- 正解：f', '- 证据：e', '',
      '## GPUI-4 重复标题',
      '- 状态：有效', '- 症状：s', '- 根因：c', '- 正解：f', '- 证据：e', '',
      '## GPUI-4 重复标题',
      '- 状态：已修复@0.2', '- 症状：s', '- 根因：c', '- 正解：f', '- 证据：e', '',
      '## GPUI-5',
      '- 状态：有效', '- 症状：s', '- 根因：c', '- 正解：f', '- 证据：e', '',
    ].join('\n'));
    write(pfile(s, 'bad_name'), '# 非法文件名\n');
    const chk = kom(['pitfall', 'check'], s);
    assert('283 check 结构问题退出 1', chk.code === 1, chk.out + chk.err);
    assertIncludes('283 check 报告非法文件名', chk.out, '文件名不是合法技术 slug（bad_name.md');
    assertIncludes('283 check 报告缺 ID 标题', chk.out, '标题缺少稳定 ID（应为 ## <TECH>-<N> <标题>）');
    assertIncludes('283 check 报告缺状态', chk.out, '缺少必填字段：状态');
    assertIncludes('283 check 报告非法状态', chk.out, '状态「已解决」不在 有效|待复核|已修复|已废弃');
    assertIncludes('283 check 报告四段占位', chk.out, '四段未补全：症状');
    assertIncludes('283 check 报告前缀不符', chk.out, 'ID 前缀 JAVA 与文件技术 gpui 不一致（应为 GPUI）');
    assertIncludes('283 check 报告 ID 重复', chk.out, 'ID 重复（已在');
    assertIncludes('283 check 报告标题重复', chk.out, '标题与 GPUI-4 重复');
    assertIncludes('283 check 行带文件与行号', chk.out, '! pitfalls/gpui.md:');
    assertIncludes('283 check 统计问题总数', chk.out, '问题 ');
    const chkFiltered = kom(['pitfall', 'check', '--tech', 'gpui'], s);
    assert('283 check --tech 过滤掉非法文件名', chkFiltered.code === 1 && !chkFiltered.out.includes('bad_name'), chkFiltered.out + chkFiltered.err);
    const chkBadTech = kom(['pitfall', 'check', '--tech', 'Bad Tech'], s);
    assert('283 check 非法 --tech 退出 1', chkBadTech.code === 1 && chkBadTech.err.includes('--tech 只接受'), chkBadTech.out + chkBadTech.err);
  }
  {
    const s = initSandbox();
    write(pfile(s, 'fence'), [
      '# 技术踩坑库 · fence', '',
      '## FENCE-1 证据含代码块', '',
      '- 状态：有效', '- 范围：-', `- 首记：${TODAY} · 复核：-`,
      '- 症状：s', '- 根因：c', '- 正解：f', '- 证据：e',
      '  ```md',
      '  ## FENCE-99 假标题',
      '  - 症状：[待补]',
      '  ```', '',
    ].join('\n'));
    const chk = kom(['pitfall', 'check'], s);
    assert('283 check 忽略围栏内伪标题与伪字段', chk.code === 0 && chk.out.includes('1 文件 / 1 条'), chk.out + chk.err);
    const list = kom(['pitfall', 'list'], s);
    assert('283 list 围栏内伪标题不计条目', list.out.includes('1 文件 / 1 条') && !list.out.includes('FENCE-99'), list.out);
    const show = kom(['pitfall', 'show', 'FENCE-1'], s);
    assert('283 show 原样打印围栏内容', show.code === 0 && show.out.includes('FENCE-99'), show.out + show.err);
  }

  // ⑦ 只读模式：放行 list|show|check，拒收 add|import 且文件不变
  {
    const s = initSandbox();
    write(pfile(s, 'gpui'), [
      '# 技术踩坑库 · gpui', '',
      '## GPUI-1 完整条目', '',
      '- 状态：有效', '- 范围：-', `- 首记：${TODAY} · 复核：-`,
      '- 症状：s', '- 根因：c', '- 正解：f', '- 证据：e', '',
    ].join('\n'));
    const ro = { KOM_READ_ONLY: '1' };
    const before = read(pfile(s, 'gpui'));
    const rl = kom(['pitfall', 'list'], s, { env: ro });
    assert('283 只读放行 list', rl.code === 0 && rl.out.includes('GPUI-1'), rl.out + rl.err);
    const rs = kom(['pitfall', 'show', 'GPUI-1'], s, { env: ro });
    assert('283 只读放行 show', rs.code === 0 && rs.out.includes('- 症状：s'), rs.out + rs.err);
    const rc = kom(['pitfall', 'check'], s, { env: ro });
    assert('283 只读放行 check', rc.code === 0 && rc.out.includes('✓ 通过'), rc.out + rc.err);
    const ra = kom(['pitfall', 'add', '只读新增', '--tech', 'gpui'], s, { env: ro });
    assert('283 只读拒收 add', ra.code === 1 && ra.err.includes('KOM_READ_ONLY=1') && ra.err.includes('写命令已被拒收'), ra.out + ra.err);
    assertIncludes('283 只读拒收文案列出 pitfall 只读子命令', ra.err, 'pitfall list|show|check');
    const ri = kom(['pitfall', 'import', 'docs/gpui-pitfalls.md', '--tech', 'gpui'], s, { env: ro });
    assert('283 只读拒收 import', ri.code === 1 && ri.err.includes('写命令已被拒收'), ri.out + ri.err);
    assert('283 只读拒收后文件不变', read(pfile(s, 'gpui')) === before);
  }
}

export const groups = [{ n: 283, fn: G283 }];
