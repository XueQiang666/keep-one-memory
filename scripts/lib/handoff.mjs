// handoff.mjs — 会话交接摘要写侧：kom handoff new（脚本不调模型，只建脚手架与指针行）
// 协议：docs/plan/2026-11-18-session-handoff-design.md（阶段 1）。
//   new   在 .keep-memory/local/handoff/<YYYY-MM-DD-HHmm>.md 建七要素模板，并在接力棒
//         「备注 / 现场状态」写一行指针（旧指针行被替换，旧交接文件保留）；走写锁 + 写前对账。
//   check 只读校验在 handoff-read.mjs（体积 / 敏感词 / 有效期 / 指针行与死链）。
import fs from 'node:fs';
import path from 'node:path';

import { eolOf, envError, info, nowTime, ok, readForRewrite, todayStr, userError, writeText } from './base.mjs';
import { lockForCommand } from './lock.mjs';
import { LOOPS_SLICE, assertVersionForWrite, freshVerNote, markWriter, noteVer } from './memory.mjs';
import { requireProject } from './project.mjs';
import { touchActivity } from './registry.mjs';
import { SECTION_BOUNDARY_RE, SECTION_NOTES_RE, fenceStates, lastUpdateIndex, sectionBounds } from './markdown.mjs';
import {
  HANDOFF_DIR_REL, HANDOFF_POINTER_RE, cmdHandoffCheck, handoffDir, handoffMaxKB,
  handoffTtlHours, pointerLine,
} from './handoff-read.mjs';

function handoffTemplate({ date, time, maxKB, ttlHours }) {
  return `# 会话交接（${date} ${time}）

> 过程性上下文，≤${maxKB}KB；只写尚未沉淀的内容，durable 一律给指针（decisions.md / log / 文档路径），不复制正文。
> ${ttlHours}h 内有效；读完改名 .used 或删除，并清掉接力棒「备注 / 现场状态」里的指针行。禁写任何登录口令、访问串或私钥。
> 填写完成后必须运行 kom handoff check 校验无敏感字样再结束交接（命中精确格式同样不通过）。

## 任务与目标
- <一句话：这轮要达成什么>

## 当前状态
- <做到哪一步；最后一次验证结果>

## 在途改动
- <文件清单 / 分支 / 未提交或未推送笔数>

## 已排除的假设
- <每条一句 + 不成立的证据>

## 下一步具体动作
- <可执行：点名文件或命令>

## 待拍板 / 待确认
- <逐条列出，标注需 owner 令>

## 权威指针
- <文档 / 代码路径，不复制正文>
`;
}

// 把指针行插进「备注 / 现场状态」分区首条（旧指针行移除）；保持原行尾与「最后更新」日期。
function insertPointer(md, line) {
  const lines = md.split(/\r?\n/);
  const eol = eolOf(md);
  const fenced = fenceStates(lines);
  const sec = sectionBounds(lines, SECTION_NOTES_RE, fenced);
  if (!sec) return null;
  const removed = [];
  for (let i = sec.end - 1; i >= sec.start; i--) {
    if (HANDOFF_POINTER_RE.test(lines[i])) {
      removed.push(lines[i].trim());
      lines.splice(i, 1);
    }
  }
  let at = sec.start + 1;
  while (at < lines.length && !lines[at].trim()) at++;
  const boundary = at >= lines.length || SECTION_BOUNDARY_RE.test(lines[at]);
  lines.splice(at, 0, ...(boundary ? [line, ''] : [line]));
  const luIdx = lastUpdateIndex(lines);
  if (luIdx !== -1) {
    lines[luIdx] = lines[luIdx].replace(/最后更新[：:]\s*\d{4}-\d{2}-\d{2}/, `最后更新：${todayStr()}`);
  }
  const out = lines.join(eol);
  return { text: out.endsWith('\n') ? out : `${out}${eol}`, removed };
}

function newHandoff(args) {
  const proj = requireProject();
  lockForCommand(proj.memDir, 'handoff');
  assertVersionForWrite(proj, args?.options?.['if-ver'], { canForce: args?.canForce, target: LOOPS_SLICE });
  const loopsFile = path.join(proj.memDir, 'open-loops.md');
  const md = readForRewrite(loopsFile);
  if (!md) throw envError('交接指针未写入：open-loops.md 不存在；先恢复接力棒（或重跑 kom init）再试');
  const lines = md.split(/\r?\n/);
  if (!sectionBounds(lines, SECTION_NOTES_RE, fenceStates(lines))) {
    throw envError('交接指针未写入：open-loops.md 缺少「## 备注 / 现场状态」分区；先恢复接力棒（或重跑 kom init）再试');
  }
  const dir = handoffDir(proj);
  fs.mkdirSync(dir, { recursive: true });
  const date = todayStr();
  const time = nowTime();
  const base = `${date}-${time.replace(':', '')}`;
  let name = `${base}.md`;
  for (let n = 2; fs.existsSync(path.join(dir, name)); n++) {
    if (n > 99) throw envError(`同分钟交接文件过多：${path.join(dir, base)}-*.md；稍后再试或清理旧交接`);
    name = `${base}-${n}.md`;
  }
  const file = path.join(dir, name);
  const rel = `${HANDOFF_DIR_REL}/${name}`;
  const ttlHours = handoffTtlHours(proj);
  const maxKB = handoffMaxKB(proj);
  const ptr = pointerLine(rel, ttlHours);
  // 先把指针行算好再落盘：insertPointer 失败不留下孤儿交接文件
  const updated = insertPointer(md, ptr);
  if (!updated) throw envError('交接指针未写入：open-loops.md 缺少「## 备注 / 现场状态」分区；先恢复接力棒（或重跑 kom init）再试');
  writeText(file, handoffTemplate({ date, time, maxKB, ttlHours }));
  try {
    writeText(loopsFile, updated.text);
  } catch (e) {
    // 指针没写进接力棒就回滚交接文件，避免留下无人指向的孤儿
    try { fs.unlinkSync(file); } catch { /* 回滚尽力而为，保留原始写入错误 */ }
    throw e;
  }
  markWriter(proj, 'handoff', 'memory');
  noteVer(proj, 'write', 'handoff', { wrote: [LOOPS_SLICE] });
  touchActivity(proj);
  ok(`已创建交接脚手架：${rel}${freshVerNote(proj)}`);
  info(`接力棒「备注 / 现场状态」指针：${ptr.replace(/^- /, '')}`);
  if (updated.removed.length) {
    info(`已替换旧交接指针 ${updated.removed.length} 条（旧交接文件保留在 ${HANDOFF_DIR_REL}/，过期由 check 提示清理）`);
  }
  info('下一步：由当前模型填写七要素（只写尚未沉淀的过程性上下文，durable 给指针），完成后跑 kom handoff check');
}

export function cmdHandoff(args = {}) {
  const sub = args.positional[0] || '';
  if (sub === 'new') { newHandoff(args); return; }
  if (sub === 'check') { cmdHandoffCheck(); return; }
  throw userError('用法：kom handoff new [--if-ver <指纹>] | kom handoff check');
}
