// hook 通道（组 110）：SessionStart 安装器与 boot 入口。
// 这一组的价值不在「命令能跑」，而在三条不变量：
//   ① boot 与 recall 同源，但绝不改记忆内容（瘦身是 recall 的事）；
//   ② boot 必须留读侧指纹——空缺会让写前对账 fail-open；
//   ③ 安装器幂等、可卸、路径一坏就红（本体迁移是这类 hook 最常见的死法）。
import fs from 'node:fs';
import path from 'node:path';

import { MEM, assert, group, kom, sandbox, write } from '../selftest-harness.mjs';

function projectSandbox() {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  return s;
}

// 把一条完成态勾行插进「下一步」——只有该分区的勾行会被 tidy 搬走
function seedDoneItem(s) {
  const p = path.join(MEM(s), 'open-loops.md');
  const md = fs.readFileSync(p, 'utf8');
  const i = md.indexOf('## 下一步');
  if (i < 0) throw new Error('夹具失效：open-loops 没有「下一步」分区');
  const eol = md.indexOf('\n', i) + 1;
  fs.writeFileSync(p, `${md.slice(0, eol)}- [x] 组 110 已完成事项\n${md.slice(eol)}`, 'utf8');
  return p;
}

function G110() {
  group('hook 通道：boot 与 SessionStart 安装器');

  // B1 默认 plain：hook 宿主各不相同，plain 是 CodeBuddy 的契约，也是手动排查时的可读形态
  {
    const s = projectSandbox();
    const r = kom(['boot'], s);
    assert('B1 boot 默认输出 plain 且标注 hook 模式',
      r.code === 0 && r.out.includes('# kom boot') && r.out.includes('hook 模式'), r.out + r.err);
    assert('B1 不冒充 recall 首行（避免「以为跑了完整开场」）', !r.out.includes('# kom recall —'), r.out);
  }

  // B2 json：WorkBuddy 两版只认 additionalContext，纯文本会被丢
  {
    const s = projectSandbox();
    const r = kom(['boot', '--format=json'], s);
    let j = null;
    try { j = JSON.parse(r.out); } catch { /* 断言里报 */ }
    assert('B2 json 可解析且 hookEventName 正确',
      !!j && j.continue === true && j.hookSpecificOutput?.hookEventName === 'SessionStart', r.out.slice(0, 200));
    assert('B2 additionalContext 带上了清单本体',
      !!j && j.hookSpecificOutput.additionalContext.includes('PROJECT'), r.out.slice(0, 200));
  }

  // B3/B4 跳过瘦身 vs recall 会瘦身：同一夹具两路对照，证明断言有区分力
  {
    const s = projectSandbox();
    const loops = seedDoneItem(s);
    const before = fs.statSync(loops).size;
    kom(['boot'], s);
    const afterBoot = fs.statSync(loops).size;
    assert('B3 boot 不改记忆内容（完成态条目仍在棒上）', afterBoot === before, `${before} → ${afterBoot}`);
    kom(['recall'], s);
    const afterRecall = fs.statSync(loops).size;
    assert('B4 对照：recall 会把完成态条目转存走', afterRecall < afterBoot, `${afterBoot} → ${afterRecall}`);
  }

  // B5 读侧指纹：boot 占了开场入口，就必须把写前对账的基线续上
  {
    const s = projectSandbox();
    kom(['boot'], s);
    const raw = fs.readFileSync(path.join(MEM(s), '.kom-lastver.json'), 'utf8');
    const lv = JSON.parse(raw);
    assert('B5 boot 写 lastver 且 cmd=boot', lv.kind === 'read' && lv.cmd === 'boot', raw);
  }

  // B6 --cwd：手动排查与 cron 场景
  {
    const s = projectSandbox();
    const r = kom(['boot', '--cwd', s.proj], s, { cwd: s.home });
    assert('B6 --cwd 能从异地解析项目记忆', r.out.includes(s.proj), r.out + r.err);
  }

  // B7 stdin cwd：hook 进程的 cwd 不可靠，宿主把项目根放在事件 JSON 里
  {
    const s = projectSandbox();
    const r = kom(['boot'], s, {
      cwd: s.home,
      input: JSON.stringify({ session_id: 't', cwd: s.proj, hook_event_name: 'SessionStart', source: 'startup' }),
    });
    assert('B7 stdin 的 cwd 生效（hook 真实调用形态）', r.out.includes(s.proj), r.out + r.err);
  }

  // B8 三家格式不同：桌面版要 json，CLI 要 plain。写错一边等于白装
  {
    const s = sandbox();
    for (const d of ['.workbuddy', '.workbuddy-ai', '.codebuddy']) {
      fs.mkdirSync(path.join(s.tools, d), { recursive: true });
    }
    write(path.join(s.tools, '.workbuddy', 'settings.json'), JSON.stringify({ enabledPlugins: { keep: true } }));
    const r = kom(['hook', 'install'], s);
    const read = (d) => JSON.parse(fs.readFileSync(path.join(s.tools, d, 'settings.json'), 'utf8'));
    const wb = read('.workbuddy').hooks?.SessionStart?.[0]?.hooks?.[0]?.command || '';
    const ai = read('.workbuddy-ai').hooks?.SessionStart?.[0]?.hooks?.[0]?.command || '';
    const cb = read('.codebuddy').hooks?.SessionStart?.[0]?.hooks?.[0]?.command || '';
    assert('B8 WorkBuddy 写 json 格式', wb.includes('boot --format=json'), wb);
    assert('B8 WorkBuddy AI 写 json 格式', ai.includes('boot --format=json'), ai);
    assert('B8 CodeBuddy 写 plain 格式', cb.includes('boot --format=plain'), cb);
    assert('B8 matcher 固定 startup（避免 resume 重复注入）',
      read('.workbuddy').hooks?.SessionStart?.[0]?.matcher === 'startup', r.out + r.err);
    assert('B8 安装保留原有设置键', read('.workbuddy').enabledPlugins?.keep === true, JSON.stringify(read('.workbuddy')));
  }

  // B9/B10 幂等与保留：重复 install 不该堆条目，也不该吃掉别人的 hooks
  {
    const s = sandbox();
    fs.mkdirSync(path.join(s.tools, '.workbuddy'), { recursive: true });
    const p = path.join(s.tools, '.workbuddy', 'settings.json');
    write(p, JSON.stringify({
      hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'echo mine' }] }] },
    }));
    kom(['hook', 'install'], s);
    kom(['hook', 'install'], s);
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    const list = j.hooks.SessionStart;
    const komCount = list.filter(e => (e.hooks || []).some(h => String(h.command || '').includes('kom.mjs'))).length;
    const otherCount = list.filter(e => (e.hooks || []).some(h => String(h.command || '') === 'echo mine')).length;
    assert('B9 重复安装仍只有一条 kom hook', komCount === 1, JSON.stringify(list));
    assert('B10 不吞掉用户已有的其他 SessionStart 条目', otherCount === 1, JSON.stringify(list));
  }

  // B11 卸载对称：清掉自己的，保留别人的；hooks 空壳一并删除
  {
    const s = sandbox();
    fs.mkdirSync(path.join(s.tools, '.workbuddy'), { recursive: true });
    const p = path.join(s.tools, '.workbuddy', 'settings.json');
    write(p, JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'echo mine' }] }] } }));
    kom(['hook', 'install'], s);
    const r = kom(['hook', 'uninstall'], s);
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    assert('B11 卸载移除 kom 条目', !JSON.stringify(j).includes('kom.mjs'), r.out + JSON.stringify(j));
    assert('B11 卸载保留其他 hook', JSON.stringify(j).includes('echo mine'), JSON.stringify(j));
  }

  // B12 路径失效：本体迁移后 hook 仍指向旧目录——这与悬空 junction 同类，必须在 status 里红
  {
    const s = sandbox();
    fs.mkdirSync(path.join(s.tools, '.codebuddy'), { recursive: true });
    const p = path.join(s.tools, '.codebuddy', 'settings.json');
    kom(['hook', 'install'], s);
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    j.hooks.SessionStart[0].hooks[0].command = j.hooks.SessionStart[0].hooks[0].command.replace(/keep-one-memory/g, 'old-repo');
    write(p, JSON.stringify(j));
    const r = kom(['hook', 'status'], s);
    assert('B12 status 对失效路径报红且退出码非 0',
      r.code !== 0 && /路径已失效/.test(r.out), r.out + r.err);
  }

  // B13 断电探测：读侧记账过了阈值就点名「hook 可能没装」——注入内容不落存档，这是唯一证据
  {
    const s = projectSandbox();
    // 先跑一次 memver 生成 lastver（init 本身不落读侧指纹），再把它改成 30 天前的 recall 记账
    kom(['memver'], s);
    const lvPath = path.join(MEM(s), '.kom-lastver.json');
    const lv = JSON.parse(fs.readFileSync(lvPath, 'utf8'));
    lv.ts = Date.now() - 30 * 24 * 60 * 60 * 1000;
    lv.kind = 'read';
    lv.cmd = 'recall';
    lv.fmt = 2;
    lv.readTs = lv.ts;   // 读侧时间才是断电判据：ts/kind 会被写命令覆盖
    lv.readCmd = 'recall';
    write(lvPath, JSON.stringify(lv));
    const r = kom(['doctor'], s);
    assert('B13 doctor 报读侧超期（>7 天）', /读侧 \d+ 天未跑/.test(r.out), r.out + r.err);
    assert('B13 超期只提示不阻断（doctor 仍绿）', r.code === 0 && /体检通过/.test(r.out), r.out + r.err);
  }

  // B14 fail-open：记忆层没有 INDEX 时找不到项目，boot 也不能让会话起不来
  {
    const s = projectSandbox();
    fs.rmSync(path.join(MEM(s), 'INDEX.md'));
    const r = kom(['boot'], s);
    assert('B14 无项目记忆时 boot 仍退出 0', r.code === 0, r.out + r.err);
    assert('B14 明确告知未找到项目记忆', /未找到项目记忆/.test(r.out), r.out);
  }

  // B15 boot 不落展示账：hook 每次开新会话都触发，记进 presented 会让「展示次数」这个分母虚高，
  // 把 search 的命中率整体拉低。B3 只量 open-loops，量不到这里。
  {
    const s = projectSandbox();
    const pres = path.join(MEM(s), 'local', 'reflect', 'presented.jsonl');
    const before = fs.existsSync(pres) ? fs.statSync(pres).size : 0;
    kom(['boot'], s);
    const after = fs.existsSync(pres) ? fs.statSync(pres).size : 0;
    assert('B15 boot 不写展示账（presented.jsonl 不变）', after === before, `${before} → ${after}`);
  }

  // B16 悬空链接：lstat 成功、realpath 抛 ENOENT。用 accessSync 判会报绿——
  // 这正是 0.0.39 在 doctor 里修过的坑，安装器的路径校验不能重犯。
  {
    const s = sandbox();
    fs.mkdirSync(path.join(s.tools, '.codebuddy'), { recursive: true });
    kom(['hook', 'install'], s);
    const p = path.join(s.tools, '.codebuddy', 'settings.json');
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    const ghost = path.join(s.dir, 'ghost-dir');
    fs.mkdirSync(ghost, { recursive: true });
    const link = path.join(s.dir, 'ghost-link');
    fs.symlinkSync(ghost, link, 'junction');
    fs.rmSync(ghost, { recursive: true, force: true }); // 只删目标，链接留下 = 悬空
    // 命令里必须含 kom.mjs，才会被识别成「自家条目」；父目录悬空时 lstat 也失败
    j.hooks.SessionStart[0].hooks[0].command = `"${process.execPath}" "${link}/kom.mjs" boot --format=plain`;
    write(p, JSON.stringify(j));
    const r = kom(['hook', 'status'], s);
    assert('B16 悬空链接判「路径失效」而非正常', r.code !== 0 && /路径已失效/.test(r.out), r.out + r.err);
  }

  // B17 缺配置目录的卸载不能一声不吭：静默会让用户以为已经拆干净了
  {
    const s = sandbox();
    const r = kom(['hook', 'uninstall'], s);
    assert('B17 无配置目录时卸载给出跳过说明', /跳过（无/.test(r.out), r.out + r.err);
  }
}

export const groups = [
  { n: 110, fn: G110 },
];
