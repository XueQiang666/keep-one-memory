// hook 的安装触发源（组 111）：装不上等于没装。
// 0.0.40 只给了「怎么装」，没给「什么时候想起来装」——
//   init 决定记忆落在哪，是唯一自然的提议点；
//   doctor 是唯一能发现「技能装了、通道却是空的」的地方；
//   SKILL.md 决定模型会不会主动开口。
// 三处缺一，hook 就只能等用户自己读完文档。
import fs from 'node:fs';
import path from 'node:path';

import { KOM_DIR_FOR_TEST, MEM, TODAY, assert, group, kom, sandbox, write } from '../selftest-harness.mjs';

const REPO = KOM_DIR_FOR_TEST;

// 只建配置目录不建 settings.json：检测的是「宿主在不在」，不是「配置写过没有」
function withEditorDir(s, dir) {
  fs.mkdirSync(path.join(s.tools, dir), { recursive: true });
  return s;
}

function initSandbox(editorDirs = []) {
  const s = sandbox({ git: true });
  for (const d of editorDirs) withEditorDir(s, d);
  kom(['init', '--global'], s);
  return s;
}

function G111() {
  group('hook 的安装触发源：init 提议 / doctor 报警 / SKILL 主动开口');

  // C1 init 是唯一自然的提议点：记忆刚落地，此时不讲，用户之后再也不会读文档
  {
    const s = initSandbox(['.workbuddy']);
    const r = kom(['init'], s);
    assert('C1 init 结尾给出装 hook 的建议', r.code === 0 && r.out.includes('kom hook install'), r.out + r.err);
    assert('C1 点名检测到的宿主', /WorkBuddy/.test(r.out), r.out);
  }

  // C2 拒绝过就闭嘴：每次 init 都念一遍会变成噪音，用户会用 --no-hook 永久关掉
  {
    const s = initSandbox(['.workbuddy']);
    const r = kom(['init', '--no-hook'], s);
    assert('C2 --no-hook 静默（不出现 kom hook install 建议）',
      r.code === 0 && !r.out.includes('kom hook install'), r.out + r.err);
  }

  // C3 没有宿主目录时不能说「检测到」——谎报检测结果比不提示更糟
  {
    const s = initSandbox([]);
    const r = kom(['init'], s);
    assert('C3 无编辑器目录时说明未检测到，不冒充已检测',
      r.code === 0 && r.out.includes('未检测到') && !/检测到 WorkBuddy/.test(r.out), r.out + r.err);
  }

  // C4 --no-hook 只属于 init：指错命令必须报错，否则用户以为关掉了提示而其实没关
  {
    const s = initSandbox([]);
    const r = kom(['recall', '--no-hook'], s);
    assert('C4 --no-hook 用在别的命令上被拒收',
      r.code !== 0 && /不适用于 recall/.test(r.err + r.out), r.out + r.err);
  }

  // C5 从未记账 = 最普遍的空通道状态（装了技能、没装 hook）。
  // 这里必须有提示，否则 doctor 只会在「跑过又过期」时才说话，新用户永远听不到。
  {
    const s = initSandbox([]);
    kom(['init'], s);
    write(path.join(MEM(s), 'log', `${TODAY}.md`), `# ${TODAY}\n\n## 记录\n\n- 开始干活\n`);
    const r = kom(['doctor'], s);
    assert('C5 有日志但无读侧记账 → 提示 hook 未装',
      r.code === 0 && /读侧从未记账/.test(r.out), r.out + r.err);
  }

  // C6 刚 init 的空项目不该被念：全是模板，「还没开始记东西」时提 hook 只是噪音
  {
    const s = initSandbox([]);
    kom(['init'], s);
    const r = kom(['doctor'], s);
    assert('C6 空脚手架项目不报读侧未记账', r.code === 0 && !/读侧从未记账/.test(r.out), r.out + r.err);
  }

  // C7 有记账且没过期 → 不说话（阈值 7 天，取 3 天验证「不是只要没记账就报」）
  {
    const s = initSandbox([]);
    kom(['init'], s);
    write(path.join(MEM(s), 'log', `${TODAY}.md`), `# ${TODAY}\n\n- 开始干活\n`);
    const lv = path.join(MEM(s), '.kom-lastver.json');
    write(lv, JSON.stringify({ ver: 'x', ts: Date.now() - 3 * 86400000, pid: 1, kind: 'read', cmd: 'boot' }));
    const r = kom(['doctor'], s);
    assert('C7 3 天前有读侧记账 → 不误报',
      r.code === 0 && !/读侧从未记账|天未跑/.test(r.out), r.out + r.err);
  }

  // C9 写命令不能洗掉读侧记录：lastver 是单槽，log/focus 会把 kind 覆盖成 write。
  // 若「从未记账」只能从 kind 推断，用户明明刚跑过 recall 也会被说成没跑过。
  {
    const s = initSandbox([]);
    kom(['init'], s);
    write(path.join(MEM(s), 'log', `${TODAY}.md`), `# ${TODAY}\n\n- 开始干活\n`);
    kom(['recall'], s);
    kom(['log', '刚才那次讨论的结论'], s);
    const r = kom(['doctor'], s);
    assert('C9 读侧记账被写命令覆盖后仍不算「从未记账」',
      r.code === 0 && !/读侧从未记账/.test(r.out), r.out + r.err);
  }

  // C10 写命令也不能掩盖「读侧很久没跑」：lastver.ts 会被写刷新，
  // 若拿它判读侧活跃度，写一次就等于把断电信号洗掉。
  {
    const s = initSandbox([]);
    kom(['init'], s);
    write(path.join(MEM(s), 'log', `${TODAY}.md`), `# ${TODAY}\n\n- 开始干活\n`);
    kom(['recall'], s);
    const lv = path.join(MEM(s), '.kom-lastver.json');
    const rec = JSON.parse(fs.readFileSync(lv, 'utf8'));
    rec.readTs = Date.now() - 10 * 86400000; // 读侧时间很久以前
    fs.writeFileSync(lv, JSON.stringify(rec), 'utf8');
    kom(['log', '写一次'], s);
    const r = kom(['doctor'], s);
    assert('C10 写命令后仍报「读侧 N 天未跑」',
      r.code === 0 && /天未跑/.test(r.out), r.out + r.err);
  }

  // C11 旧版 lastver（无 readTs，最后一次事件是写）→ 「不知道」，不是「没跑过」。
  // 升级后立刻指控老用户没装 hook，比不说更糟；但也不能完全沉默——
  // 存量项目正是靠这一条才知道还有 hook 这回事，所以给软提示、不给指控。
  {
    const s = initSandbox([]);
    kom(['init'], s);
    write(path.join(MEM(s), 'log', `${TODAY}.md`), `# ${TODAY}\n\n- 开始干活\n`);
    const lv = path.join(MEM(s), '.kom-lastver.json');
    write(lv, JSON.stringify({ ver: 'legacy', ts: Date.now(), pid: 1, kind: 'write', cmd: 'log' }));
    const r = kom(['doctor'], s);
    assert('C11 旧版 lastver 不被判成「从未记账」',
      r.code === 0 && !/读侧从未记账/.test(r.out), r.out + r.err);
    assert('C11 但仍给一条「状态未知」的出口提示',
      /读侧状态未知/.test(r.out) && /kom hook install/.test(r.out), r.out + r.err);
  }

  // C13 开场通道只认 recall / boot：memver 也是读命令，但它发生在会话中途，
  // 拿它顶替「开场读」等于让断电信号永远不报警。
  {
    const s = initSandbox([]);
    kom(['init'], s);
    write(path.join(MEM(s), 'log', `${TODAY}.md`), `# ${TODAY}\n\n- 开始干活\n`);
    kom(['memver'], s);
    const r = kom(['doctor'], s);
    assert('C13 memver 不顶替开场读（仍算从未记账）',
      r.code === 0 && /读侧从未记账/.test(r.out), r.out + r.err);
  }

  // C14 「在用」的判据不能只看 log/batches：只用接力的项目同样是在干活
  {
    const s = initSandbox([]);
    kom(['init'], s);
    kom(['focus', '正在做的事'], s);
    const r = kom(['doctor'], s);
    assert('C14 只有接力棒焦点也算真在用',
      r.code === 0 && /读侧从未记账/.test(r.out), r.out + r.err);
  }

  // C12 文档契约：SKILL.md 得让模型知道「该主动问一次」，否则前两处提示没人转达给用户
  {
    const zh = fs.readFileSync(path.join(REPO, 'SKILL.md'), 'utf8');
    const en = fs.readFileSync(path.join(REPO, 'SKILL.en.md'), 'utf8');
    assert('C12 SKILL.md 写明主动提议安装', /主动提议/.test(zh) && /kom hook install/.test(zh), '');
    assert('C12 英文入口同步', /proactive|offer/i.test(en) && /kom hook install/.test(en), '');
  }
}

export const groups = [
  { n: 111, fn: G111 },
];
