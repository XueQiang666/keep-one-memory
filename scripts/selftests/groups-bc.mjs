// groups-bc.mjs — 组 230：技能入口瘦身 + 项目指令块（UG-07）
// 1) 中英入口各 ≤8KB，脚本节只留 recall / search / focus / log / init 五个高频命令；
// 2) 新写入的项目 AGENTS.md 指针块用「先检索，再按需读」措辞，不再点名通读约定与决策；
// 3) 旧块重跑写入后更新、自定义内容保留、再跑幂等。
import path from 'node:path';

import { KOM_DIR_FOR_TEST, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

function scriptBlockOf(text) {
  return (text.match(/## (?:脚本|Scripts)[\s\S]*?```bash([\s\S]*?)```/) || [])[1] || '';
}
function commandsIn(block) {
  return [...block.matchAll(/kom\.mjs\s+([a-z][a-z0-9-]*)/g)].map(m => m[1]);
}

function G230() {
  group('技能入口瘦身与项目指令块');

  const zh = read(path.join(KOM_DIR_FOR_TEST, 'SKILL.md')) || '';
  const en = read(path.join(KOM_DIR_FOR_TEST, 'SKILL.en.md')) || '';
  const HIGH = ['recall', 'search', 'focus', 'log', 'init'];

  // ① 体积 ≤8KB + 脚本节五个高频命令
  assert('230 SKILL.md ≤8KB', Buffer.byteLength(zh) <= 8 * 1024, `${Buffer.byteLength(zh)}B`);
  assert('230 SKILL.en.md ≤8KB', Buffer.byteLength(en) <= 8 * 1024, `${Buffer.byteLength(en)}B`);
  for (const [label, text] of [['SKILL.md', zh], ['SKILL.en.md', en]]) {
    const block = scriptBlockOf(text);
    const cmds = commandsIn(block);
    assert(`230 ${label} 脚本节只含五个高频命令`,
      cmds.length === HIGH.length && HIGH.every(c => cmds.includes(c)), JSON.stringify(cmds));
  }

  // ② 新写入项目指针块使用按需检索措辞
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    const r = kom(['init'], s);
    assert('230 init 成功', r.code === 0, r.out + r.err);
    const agents = path.join(s.proj, 'AGENTS.md');
    const text = read(agents) || '';
    assertIncludes('230 项目指针块写入按需检索措辞', text, '涉及代码风格或架构取舍时先检索，再按需读对应条目');
    assert('230 项目指针块不再点名通读', !text.includes('本项目约定见') && !text.includes('历史决策见'), text);
    assert('230 项目指针块仍含收尾提醒', text.includes('收尾要写'), text);
  }

  // ③ 旧块重跑写入后更新、用户内容保留、再跑幂等
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const agents = path.join(s.proj, 'AGENTS.md');
    const oldBlock = [
      '# AGENTS.md', '',
      '用户自己的规则：提交信息用中文。', '',
      '<!-- keep-one-memory:start -->',
      '<!-- 由 kom wire / kom init 自动维护，请勿在此块内手写内容 -->',
      '- 项目记忆（开工先读）：`.keep-memory/INDEX.md`（定位 / 常用命令 / 术语）与 `.keep-memory/open-loops.md`（进度接力棒，接着上次干）。',
      '- 本项目约定见 `.keep-memory/conventions.md`；历史决策见 `.keep-memory/decisions.md`。',
      '- 收尾要写（任务完成 / 会话将结束）：`kom log "<摘要>" --focus "<下一步>"`（或 `kom focus "<焦点>"`）更新 `.keep-memory/open-loops.md` 与当日 `.keep-memory/log/`；检索用 `kom search`，脚本路径见本机全局指令块。',
      '<!-- keep-one-memory:end -->', '',
    ].join('\n');
    write(agents, oldBlock);
    const r = kom(['init'], s);
    assert('230 旧块重跑 init 成功', r.code === 0, r.out + r.err);
    const updated = read(agents) || '';
    assertIncludes('230 旧块重跑后更新为按需检索措辞', updated, '涉及代码风格或架构取舍时先检索，再按需读对应条目');
    assert('230 旧措辞被替换', !updated.includes('本项目约定见') && !updated.includes('历史决策见'), updated);
    assertIncludes('230 块外用户内容保留', updated, '用户自己的规则：提交信息用中文。');
    assert('230 仍只有一个标记块', (updated.match(/keep-one-memory:start/g) || []).length === 1, updated);
    const r2 = kom(['init'], s);
    const again = read(agents) || '';
    assert('230 再次重跑幂等', r2.code === 0 && again === updated, `第二次后变化：\n${again}`);
  }
}

export const groups = [{ n: 230, fn: G230 }];
