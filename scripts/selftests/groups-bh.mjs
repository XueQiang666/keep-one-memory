// groups-bh.mjs — 组 235：提示面三小项（UG-12）
// 1) recall 与 boot 输出含完整可执行命令声明行，路径是当前入口真实路径；
// 2) hook status 末尾汇总行：发现宿主数、开场已装/未装/失效、散场已装/未装（三种场景）；
// 3) 有记忆层但未登记的项目：recall 与 status 各点名一行，已登记项目不输出。
import fs from 'node:fs';
import path from 'node:path';

import { KOM_DIR_FOR_TEST, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

function realEntry() {
  let entry = path.join(KOM_DIR_FOR_TEST, 'scripts', 'kom.mjs');
  try { entry = fs.realpathSync(entry); } catch { /* 保持解析路径 */ }
  return entry.replace(/\\/g, '/');
}

function setupProject(s) {
  kom(['init', '--global'], s);
  kom(['init'], s);
}

function G235() {
  group('提示面三小项');

  const expected = realEntry();

  // ① recall / boot 含完整命令声明行
  {
    const s = sandbox({ git: true });
    setupProject(s);
    const rec = kom(['recall'], s);
    assert('235 recall 含完整命令声明行', rec.out.includes('# kom 命令：node "'), rec.out.slice(0, 400));
    assertIncludes('235 recall 命令路径为真实入口', rec.out, `node "${expected}"`);
    assert('235 recall 声明行路径可执行', fs.existsSync(expected), expected);
    assertIncludes('235 recall 保留注入预算计量', rec.out, 'INJECT ');

    const boot = kom(['boot', '--format=plain'], s);
    assertIncludes('235 boot 含完整命令声明行', boot.out, `# kom 命令：node "${expected}"`);
    const bootJson = kom(['boot', '--format=json'], s);
    let ctx = '';
    try { ctx = JSON.parse(bootJson.out.trim()).hookSpecificOutput?.additionalContext || ''; } catch { /* 下面断言给原文 */ }
    assertIncludes('235 boot JSON 上下文含命令声明行', ctx, `# kom 命令：node "${expected}"`);
  }

  // ② hook status 汇总行：全未装 / 全已装 / 部分失效
  {
    const s = sandbox({ git: true });
    fs.mkdirSync(path.join(s.tools, '.qoder'), { recursive: true });
    const r = kom(['hook', 'status', '--target=qoder'], s);
    const last = r.out.trim().split(/\r?\n/).pop() || '';
    assert('235 全未装退出码 0', r.code === 0, r.out + r.err);
    assert('235 全未装汇总为末行且数字一致',
      last.includes('发现 1 个宿主') && last.includes('开场已装 0 / 未装 1 / 失效 0') && last.includes('散场已装 0 / 未装 1'),
      r.out);

    kom(['hook', 'install', '--target=qoder'], s);
    const ok = kom(['hook', 'status', '--target=qoder'], s);
    const lastOk = ok.out.trim().split(/\r?\n/).pop() || '';
    assert('235 全已装退出码 0', ok.code === 0, ok.out + ok.err);
    assert('235 全已装汇总为末行且数字一致',
      lastOk.includes('发现 1 个宿主') && lastOk.includes('开场已装 1 / 未装 0 / 失效 0') && lastOk.includes('散场已装 1 / 未装 0'),
      ok.out);

    const p = path.join(s.tools, '.qoder', 'settings.json');
    const j = JSON.parse(read(p) || '{}');
    const oldRepo = path.join(s.dir, 'old-repo');
    const fix = (cmd) => cmd.includes(KOM_DIR_FOR_TEST)
      ? cmd.split(KOM_DIR_FOR_TEST).join(oldRepo)
      : cmd.replace(/kom\.mjs/g, 'old-kom.mjs');
    j.hooks.SessionStart[0].hooks[0].command = fix(j.hooks.SessionStart[0].hooks[0].command);
    write(p, JSON.stringify(j));
    const bad = kom(['hook', 'status', '--target=qoder'], s);
    const lastBad = bad.out.trim().split(/\r?\n/).pop() || '';
    assert('235 部分失效退出码非 0', bad.code !== 0, bad.out + bad.err);
    assert('235 部分失效汇总为末行且数字一致',
      lastBad.includes('发现 1 个宿主') && lastBad.includes('开场已装 0 / 未装 0 / 失效 1') && lastBad.includes('散场已装 1 / 未装 0'),
      bad.out);
  }

  // ③ 有记忆层但未登记的项目：recall 与 status 各点名一次；已登记不输出
  {
    const registered = sandbox({ git: true });
    setupProject(registered);
    assert('235 已登记项目 recall 不点名未登记', !kom(['recall'], registered).out.includes('当前项目记忆层未登记'), '');
    assert('235 已登记项目 status 不点名未登记', !kom(['status'], registered).out.includes('当前项目记忆层未登记'), '');

    const s = sandbox({ git: true });
    setupProject(s);
    const projects = path.join(s.home, 'projects.md');
    const md = read(projects) || '';
    const filtered = md.split(/\r?\n/).filter(l => !l.includes(s.proj)).join('\n');
    write(projects, filtered.endsWith('\n') ? filtered : `${filtered}\n`);

    const rec = kom(['recall'], s);
    assert('235 未登记项目 recall 点名一次',
      (rec.out.match(/当前项目记忆层未登记/g) || []).length === 1, rec.out.slice(0, 800));
    assertIncludes('235 recall 未登记行给补登记出口', rec.out, 'kom init');
    const st = kom(['status'], s);
    assert('235 未登记项目 status 点名一次',
      (st.out.match(/当前项目记忆层未登记/g) || []).length === 1, st.out);
    assert('235 未登记项目状态摘要仍不超过十行',
      st.out.replace(/\r?\n$/, '').split(/\r?\n/).length <= 10, st.out);
  }
}

export const groups = [{ n: 235, fn: G235 }];
