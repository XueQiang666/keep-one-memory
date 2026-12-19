// hook 通道（组 110）：SessionStart 安装器与 boot 入口。
// 这一组的价值不在「命令能跑」，而在三条不变量：
//   ① boot 与 recall 同源，两者都不改记忆内容（写入时转存只在 focus/log 写侧，其余瘦身只由显式 tidy 执行）；
//   ② boot 必须留读侧指纹——空缺会让写前对账 fail-open；
//   ③ 安装器幂等、可卸、路径一坏就红（本体迁移是这类 hook 最常见的死法）。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { KOM_DIR_FOR_TEST, MEM, TODAY, assert, group, kom, sandbox, write } from '../selftest-harness.mjs';
import { tomlDropBlocks } from '../lib/hooks-toml.mjs';

// 本体目录名不能写死：CI 检出目录、临时克隆、换名副本各不相同，写死 'keep-one-memory'
// 会让「把路径改坏」这步在别的目录名下静默失效，B12 于是变成环境依赖的假红。
const KOM_DIR_NAME = path.basename(KOM_DIR_FOR_TEST);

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

// RT-2 起：散场证据按会话一文件（local/pending/sessions/<date>/<slug>.json）。
// 按 session 字段反查，避免在测试里复制 slug 的清洗与 hash 规则。
function sessionRecord(s, sessionId, day = TODAY) {
  const dir = path.join(MEM(s), 'local', 'pending', 'sessions', day);
  let names = [];
  try { names = fs.readdirSync(dir).filter(f => f.endsWith('.json')); } catch { return null; }
  for (const n of names) {
    const p = path.join(dir, n);
    try {
      const o = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (String(o.session || '') === String(sessionId)) return p;
    } catch { /* 坏文件跳过 */ }
  }
  return null;
}

function G110() {
  group('hook 通道：boot 与 SessionStart 安装器');

  // B1 默认 plain：hook 宿主各不相同，plain 是 CodeBuddy 的契约，也是手动排查时的可读形态
  {
    const s = projectSandbox();
    const r = kom(['boot'], s);
    assert('B1 boot 默认输出 plain 且标注 hook 模式',
      r.code === 0 && r.out.includes('# kom boot') && r.out.includes('hook 注入清单'), r.out + r.err);
    assert('B1 不冒充 recall 首行（避免「以为跑了完整开场」）', !r.out.includes('# kom recall —'), r.out);
  }

  // R7-08：hook stdin 加长度上限——超大 payload 按 fail-open 丢弃不爆内存；
  // 上限内的合法 payload 仍正常解析并落开场回执。
  {
    const s = projectSandbox();
    const huge = kom(['boot', '--format=json'], s, { input: 'x'.repeat(2 * 1024 * 1024) });
    assert('R7-08 超大 stdin 走 fail-open 不炸钩子', huge.code === 0 && huge.out.includes('hookEventName'), huge.out.slice(0, 200) + huge.err);
    const session = 'r7-cap-session';
    const okInput = kom(['boot', '--format=json'], s, { input: JSON.stringify({ session_id: session, cwd: s.proj }) });
    let receipt = null;
    try { receipt = JSON.parse(fs.readFileSync(path.join(MEM(s), '.kom-lastver.json'), 'utf8') || '{}'); } catch { /* 断言里报 */ }
    assert('R7-08 上限内合法 payload 仍解析并落开场回执', okInput.code === 0
      && Number.isFinite(receipt?.boots?.[session]), okInput.out.slice(0, 200) + okInput.err + JSON.stringify(receipt));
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

  // B3/B4：boot 与 recall 都不改共享记忆；显式 tidy 才转存完成态条目
  {
    const s = projectSandbox();
    const loops = seedDoneItem(s);
    const before = fs.statSync(loops).size;
    kom(['boot'], s);
    const afterBoot = fs.statSync(loops).size;
    assert('B3 boot 不改记忆内容（完成态条目仍在棒上）', afterBoot === before, `${before} → ${afterBoot}`);
    kom(['recall'], s);
    const afterRecall = fs.statSync(loops).size;
    assert('B4 recall 也保持只读（完成态条目仍在棒上）', afterRecall === afterBoot, `${afterBoot} → ${afterRecall}`);
    kom(['tidy'], s);
    const afterTidy = fs.statSync(loops).size;
    assert('B4 显式 tidy 才把完成态条目转存走', afterTidy < afterRecall, `${afterRecall} → ${afterTidy}`);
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
    assert('B8 WorkBuddy 写 json 格式', wb.includes('boot --entry=workbuddy --format=json'), wb);
    assert('B8 WorkBuddy AI 写 json 格式', ai.includes('boot --entry=workbuddy-ai --format=json'), ai);
    assert('B8 CodeBuddy 写 plain 格式', cb.includes('boot --entry=codebuddy --format=plain'), cb);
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
    j.hooks.SessionStart[0].hooks[0].command = j.hooks.SessionStart[0].hooks[0].command.replace(new RegExp(KOM_DIR_NAME, 'g'), 'old-repo');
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
    assert('B13 超期只提示不阻断（doctor 仍绿）', r.code === 0 && /问题 0 项 \/ 警告 1 条/.test(r.out), r.out + r.err);
  }

  // B14 fail-open：记忆层没有 INDEX 时找不到项目，boot 也不能让会话起不来
  {
    const s = projectSandbox();
    fs.rmSync(path.join(MEM(s), 'INDEX.md'));
    const r = kom(['boot'], s);
    assert('B14 无项目记忆时 boot 仍退出 0', r.code === 0, r.out + r.err);
    assert('B14 明确告知未找到项目记忆', /未找到（当前目录|项目记忆）/.test(r.out), r.out);
    assert('B14 给出 recall 兜底指令', r.out.includes('kom recall --cwd'), r.out);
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
    fs.symlinkSync(ghost, link, process.platform === 'win32' ? 'junction' : 'dir');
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

  // B18 Qoder 两版：同为 json 协议（SessionStart 从 additionalContext 注入），但目标必须分开写
  {
    const s = sandbox();
    for (const d of ['.qoder', '.qoder-cn']) fs.mkdirSync(path.join(s.tools, d), { recursive: true });
    write(path.join(s.tools, '.qoder', 'settings.json'), JSON.stringify({ enabledPlugins: { keep: true } }));
    const r = kom(['hook', 'install', '--target=qoder'], s);
    const qPath = path.join(s.tools, '.qoder', 'settings.json');
    const cnPath = path.join(s.tools, '.qoder-cn', 'settings.json');
    const q = JSON.parse(fs.readFileSync(qPath, 'utf8'));
    const qCmd = q.hooks?.SessionStart?.[0]?.hooks?.[0]?.command || '';
    assert('B18 --target=qoder 只动 Qoder，不碰 Qoder CN',
      r.code === 0 && qCmd.includes('boot --entry=qoder --format=json') && !fs.existsSync(cnPath), r.out + JSON.stringify(q));
    assert('B18 Qoder 保留原有设置键', q.enabledPlugins?.keep === true, JSON.stringify(q));
    const r2 = kom(['hook', 'install', '--target=qoder-cn'], s);
    const cn = JSON.parse(fs.readFileSync(cnPath, 'utf8'));
    const cnCmd = cn.hooks?.SessionStart?.[0]?.hooks?.[0]?.command || '';
    assert('B18 --target=qoder-cn 写 Qoder CN 的 settings.json',
      r2.code === 0 && cnCmd.includes('boot --entry=qoder-cn --format=json'), r2.out + JSON.stringify(cn));
    kom(['hook', 'install', '--target=qoder'], s);
    const q2 = JSON.parse(fs.readFileSync(qPath, 'utf8'));
    assert('B18 重复安装 Qoder 仍只有一条 kom hook',
      q2.hooks.SessionStart.filter(e => (e.hooks || []).some(h => String(h.command || '').includes('kom.mjs'))).length === 1,
      JSON.stringify(q2.hooks.SessionStart));
  }

  // B19 散场取证：安装器必须把 SessionEnd 一起写上，且卸载对称、状态可查
  {
    const s = sandbox();
    fs.mkdirSync(path.join(s.tools, '.qoder'), { recursive: true });
    const p = path.join(s.tools, '.qoder', 'settings.json');
    write(p, JSON.stringify({ enabledPlugins: { keep: true } }));
    kom(['hook', 'install', '--target=qoder'], s);
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    const endCmd = j.hooks?.SessionEnd?.[0]?.hooks?.[0]?.command || '';
    assert('B19 安装同时写 SessionEnd（capture … --hook）', /capture\b[^\n]*--hook\s*$/.test(endCmd), JSON.stringify(j.hooks));
    assert('B19 SessionEnd 命令带入口标记（--entry）', /--entry=qoder\b/.test(endCmd), endCmd);
    assert('B19 SessionEnd 不写 matcher（各宿主匹配对象不一）',
      !Object.prototype.hasOwnProperty.call(j.hooks?.SessionEnd?.[0] || {}, 'matcher'), JSON.stringify(j.hooks?.SessionEnd));
    kom(['hook', 'install', '--target=qoder'], s);
    const j2 = JSON.parse(fs.readFileSync(p, 'utf8'));
    const count = (ev, needle) => (j2.hooks?.[ev] || []).filter(e => (e.hooks || []).some(h => String(h.command || '').includes(needle))).length;
    assert('B19 重复安装仍各一条', count('SessionStart', 'kom.mjs') === 1 && count('SessionEnd', 'kom.mjs') === 1,
      JSON.stringify(j2.hooks));
    const r = kom(['hook', 'status', '--target=qoder'], s);
    assert('B19 status 两件事都点到', /SessionStart 已装/.test(r.out) && /SessionEnd 已装/.test(r.out), r.out);
    const ru = kom(['hook', 'uninstall', '--target=qoder'], s);
    const j3 = JSON.parse(fs.readFileSync(p, 'utf8'));
    assert('B19 卸载两侧都清掉且保留原有设置键',
      ru.code === 0 && !j3.hooks && j3.enabledPlugins?.keep === true, JSON.stringify(j3));
  }

  // B21 Kimi Code 是 TOML 宿主（config.toml 的 [[hooks]] 块）：块级增删，不是 JSON 读写。
  // 三条必须同时成立——重复安装不堆叠、status 认得出、卸载后用户原有配置逐字节还原。
  {
    const s = sandbox();
    fs.mkdirSync(path.join(s.tools, '.kimi-code'), { recursive: true });
    const p = path.join(s.tools, '.kimi-code', 'config.toml');
    const original = 'model = "kimi-k2"\n\n[ui]\ntheme = "dark"\n';
    write(p, original);
    const countBlocks = () => (fs.readFileSync(p, 'utf8').match(/^\[\[hooks\]\]/gm) || []).length;
    const r = kom(['hook', 'install', '--target=kimi-code'], s);
    const toml = fs.readFileSync(p, 'utf8');
    assert('B21 --target=kimi-code 写 config.toml 的两个 [[hooks]] 块',
      r.code === 0 && countBlocks() === 2, r.out + r.err + toml);
    assert('B21 块里 event 分别是 SessionStart / SessionEnd',
      /\[\[hooks\]\]\nevent = "SessionStart"\nmatcher = "startup"\n/.test(toml)
      && /\[\[hooks\]\]\nevent = "SessionEnd"\n/.test(toml), toml);
    assert('B21 保留用户在 config.toml 里的原有配置', toml.startsWith(original), toml);
    kom(['hook', 'install', '--target=kimi-code'], s);
    assert('B21 重复安装仍只有两块（TOML 也要幂等）', countBlocks() === 2, fs.readFileSync(p, 'utf8'));
    const st = kom(['hook', 'status', '--target=kimi-code'], s);
    assert('B21 status 两件事都点到',
      /SessionStart 已装/.test(st.out) && /SessionEnd 已装/.test(st.out), st.out);
    const ru = kom(['hook', 'uninstall', '--target=kimi-code'], s);
    assert('B21 卸载后逐字节还原（只删自己的块，不重排用户格式）',
      ru.code === 0 && fs.readFileSync(p, 'utf8') === original, JSON.stringify(fs.readFileSync(p, 'utf8')));

    // R7-07：tomlDropBlocks 删除缝外用户格式逐字节保留——旧实现对全文做 `\n{3,}`/`^\n+`/
    // `\s+$` 三处重写，与 kom 无关的空行排版被顺手改掉。缝（块及紧邻空行）收敛到至多一空行。
    const komBlock = (e) => ['[[hooks]]', 'event = ' + JSON.stringify(e), 'command = ' + JSON.stringify('node kom.mjs ' + e.toLowerCase())].join('\n');
    const userBlock = ['[[hooks]]', 'event = "UserHook"', 'command = "node user.exe run"'].join('\n');
    const keepKom = (b) => !(b.command || '').includes('kom.mjs');
    const away = ['# 头', '', '', '', '# 用户节标题', '', komBlock('SessionStart'), '# 尾'].join('\n');
    assert('R7-07 远离删除区的空行排版逐字节保留',
      tomlDropBlocks(away, keepKom).text.startsWith('# 头\n\n\n\n# 用户节标题\n'),
      JSON.stringify(tomlDropBlocks(away, keepKom).text));
    const tight = ['# 头', '', komBlock('SessionStart'), userBlock, '# 尾'].join('\n');
    const tightAfter = ['# 头', '', userBlock, '# 尾'].join('\n');
    assert('R7-07 紧贴缝（原无空行）不补空行', tomlDropBlocks(tight, keepKom).text === tightAfter + '\n',
      JSON.stringify(tomlDropBlocks(tight, keepKom).text));
    const seam = ['# 头', '', komBlock('SessionEnd'), userBlock, '# 尾'].join('\n');
    assert('R7-07 缝上有空行补恰一空行',
      tomlDropBlocks(seam, keepKom).text === tightAfter + '\n', JSON.stringify(tomlDropBlocks(seam, keepKom).text));
    const pure = ['# 头', '', '', '', userBlock, '', '', '# 尾', ''].join('\n');
    assert('R7-07 无 kom 块原样返回', tomlDropBlocks(pure, keepKom).text === pure
      && tomlDropBlocks(pure, keepKom).removed === 0, JSON.stringify(tomlDropBlocks(pure, keepKom).text));
  }

  // B20 散场取证的消费端：这一场没写日志要落成证据，并在下一场开场被点名；补写即自清
  {
    const s = projectSandbox();
    // init 出来的记忆层在沙箱里还是未跟踪的：先提交成基线，再把 open-loops 弄脏，
    // 否则 git status 只会给出一个「?? .keep-memory/」目录行，capture 按文件筛会一无所获
    const g = (args) => spawnSync('git', args, { cwd: s.proj, encoding: 'utf8' });
    g(['add', '.keep-memory']);
    g(['commit', '-qm', 'memory baseline']);
    const loops = path.join(MEM(s), 'open-loops.md');
    fs.writeFileSync(loops, `${fs.readFileSync(loops, 'utf8')}\n- 组 110 散场取证夹具\n`, 'utf8');
    const r = kom(['capture', '--hook'], s, {
      cwd: s.home,
      input: JSON.stringify({ session_id: 't', cwd: s.proj, hook_event_name: 'SessionEnd', reason: 'exit' }),
    });
    // RT-2 起：带 session_id 的散场落「一场一文件」，不再覆盖同日单槽
    const pp = sessionRecord(s, 't');
    assert('B20 capture --hook 用 stdin cwd 找到项目并落盘', r.code === 0 && !!pp, r.out + r.err);
    assert('B20 不再写按日单槽',
      !fs.existsSync(path.join(MEM(s), 'local', 'pending', `${TODAY}.json`)), r.out);
    const p = pp ? JSON.parse(fs.readFileSync(pp, 'utf8')) : {};
    assert('B20 记录本场开场读时间（可能未知）',
      Object.prototype.hasOwnProperty.call(p, 'sessionStart'), JSON.stringify(p));
    assert('B20 无当日日志时判未收尾', p.unflushed === true, JSON.stringify(p));
    const r2 = kom(['recall'], s);
    assert('B20 今日缺日志不重复念（交给 pendingNote）', !r2.out.includes('上次会话未收尾'), r2.out.slice(0, 1200));

    // 跨日：昨天的散场取证没被补写——下一场开场必须点名
    const yDate = new Date(`${TODAY}T00:00:00`);
    yDate.setDate(yDate.getDate() - 1);
    const y = `${yDate.getFullYear()}-${String(yDate.getMonth() + 1).padStart(2, '0')}-${String(yDate.getDate()).padStart(2, '0')}`;
    write(path.join(MEM(s), 'local', 'pending', `${y}.json`), JSON.stringify({
      date: y, lastAt: Date.now(), unflushed: true, files: [], commits: [], focus: '', next: [], logExists: false,
    }));
    const r3 = kom(['boot'], s);
    assert('B20 下一场开场点名上次未收尾', r3.out.includes('上次会话未收尾') && r3.out.includes(y), r3.out.slice(0, 1600));

    // 自清：补写昨日日志且 mtime 晚于散场时间
    const lp = path.join(MEM(s), 'log', `${y}.md`);
    write(lp, '# 日志\n');
    const later = new Date(Date.now() + 60000);
    fs.utimesSync(lp, later, later);
    const r4 = kom(['boot'], s);
    assert('B20 补写日志后不再念', !r4.out.includes('上次会话未收尾'), r4.out.slice(0, 1600));
  }

  // B21 本场活跃门：纯问答会话不落证据，动过记忆才落——否则每次开场都会常态误报
  {
    const s = projectSandbox();
    const g = (args) => spawnSync('git', args, { cwd: s.proj, encoding: 'utf8' });
    g(['add', '.keep-memory']);
    g(['commit', '-qm', 'memory baseline']);
    kom(['boot'], s); // 记下本场开场读时间；此后没有任何记忆写入
    const pp = path.join(MEM(s), 'local', 'pending', `${TODAY}.json`);
    const input = JSON.stringify({ cwd: s.proj, hook_event_name: 'SessionEnd', reason: 'exit' });
    const r = kom(['capture', '--hook'], s, { input });
    assert('B21 开场后没动记忆：不落证据', !fs.existsSync(pp), r.out + r.err);
    const loops = path.join(MEM(s), 'open-loops.md');
    fs.writeFileSync(loops, `${fs.readFileSync(loops, 'utf8')}\n- 组 110 活跃门夹具\n`, 'utf8');
    const r2 = kom(['capture', '--hook'], s, { input });
    assert('B21 动过记忆：落证据且判未收尾',
      r2.code === 0 && fs.existsSync(pp) && JSON.parse(fs.readFileSync(pp, 'utf8')).unflushed === true,
      r2.out + r2.err);
  }

  // B22 会话中途的 recall 不能顶替「本场起点」：日志写在开场之后、recall 之前，仍应判已收尾
  {
    const s = projectSandbox();
    const g = (args) => spawnSync('git', args, { cwd: s.proj, encoding: 'utf8' });
    g(['add', '.keep-memory']);
    g(['commit', '-qm', 'memory baseline']);
    kom(['boot'], s);
    const lv = JSON.parse(fs.readFileSync(path.join(MEM(s), '.kom-lastver.json'), 'utf8'));
    const logPath = path.join(MEM(s), 'log', `${TODAY}.md`);
    write(logPath, '# 日志\n');
    const afterBoot = new Date(Number(lv.bootTs) + 1);
    fs.utimesSync(logPath, afterBoot, afterBoot);
    kom(['recall'], s); // 刷新 readTs，但不应影响本场起点
    const loops = path.join(MEM(s), 'open-loops.md');
    fs.writeFileSync(loops, `${fs.readFileSync(loops, 'utf8')}\n- 组 110 bootTs 夹具\n`, 'utf8');
    kom(['capture', '--hook'], s, { input: JSON.stringify({ cwd: s.proj, hook_event_name: 'SessionEnd' }) });
    const p = JSON.parse(fs.readFileSync(path.join(MEM(s), 'local', 'pending', `${TODAY}.json`), 'utf8'));
    assert('B22 中途 recall 不顶替本场起点（已写日志则判已收尾）',
      p.sessionStart === Number(lv.bootTs) && p.unflushed === false, JSON.stringify({ p, bootTs: lv.bootTs }));
  }

  // B23 Trae 的全局配置是独立 hooks.json（顶层 version），且六类事件里没有 SessionEnd：
  // 只装 SessionStart，不写 matcher，也不拿 Stop 当散场替身。
  {
    const s = sandbox();
    fs.mkdirSync(path.join(s.tools, '.trae-cn'), { recursive: true });
    const p = path.join(s.tools, '.trae-cn', 'hooks.json');
    const userGroup = { matcher: 'RunCommand', hooks: [{ type: 'command', command: 'echo user-hook' }] };
    write(p, JSON.stringify({ version: 1, hooks: { PreToolUse: [userGroup] } }));
    const r = kom(['hook', 'install', '--target=trae-cn'], s);
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    const start = j.hooks?.SessionStart?.[0] || {};
    const cmd = start.hooks?.[0]?.command || '';
    assert('B23 Trae 写 hooks.json（顶层 version + SessionStart）',
      r.code === 0 && j.version === 1 && cmd.includes('boot --entry=trae-cn --format=json'), r.out + JSON.stringify(j));
    assert('B23 PowerShell 调用符 & 在（单引号路径不展开元字符）', cmd.startsWith("& '"), cmd);
    assert('B23 Trae 的 SessionStart 不写 matcher（只对工具/通知事件有效）',
      !Object.prototype.hasOwnProperty.call(start, 'matcher'), JSON.stringify(start));
    assert('B23 不碰用户已有条目', JSON.stringify(j.hooks.PreToolUse) === JSON.stringify([userGroup]), JSON.stringify(j.hooks));
    assert('B23 Trae 没有 SessionEnd（不伪造 Stop 替身）', !j.hooks.SessionEnd, JSON.stringify(j.hooks));
    const rs = kom(['hook', 'status', '--target=trae-cn'], s);
    assert('B23 status 说清 SessionEnd 不适用',
      /SessionStart 已装/.test(rs.out) && /SessionEnd 不适用/.test(rs.out), rs.out);
    const ru = kom(['hook', 'uninstall', '--target=trae-cn'], s);
    const j2 = JSON.parse(fs.readFileSync(p, 'utf8'));
    assert('B23 卸载后 hooks.json 仍有 version 与用户条目',
      ru.code === 0 && j2.version === 1 && JSON.stringify(j2.hooks.PreToolUse) === JSON.stringify([userGroup])
      && !(j2.hooks.SessionStart || []).some(e => (e.hooks || []).some(h => String(h.command || '').includes('kom.mjs'))),
      JSON.stringify(j2));
  }

  // B24 DSH：hook 跑在写沙箱受限的环境里，只读 boot 是唯一能注入的形态。
  // 放行条件是不能有写副作用——代价是不写 lastver，写前对账会 fail-open（已记录在案）。
  {
    const s = projectSandbox();
    const r = kom(['boot', '--format=json'], s, { env: { KOM_READ_ONLY: '1' } });
    let j = null;
    try { j = JSON.parse(r.out); } catch { /* 断言里报 */ }
    assert('B24 只读模式放行 boot 且输出合法 json',
      r.code === 0 && !!j && j.hookSpecificOutput?.additionalContext.includes('PROJECT'), r.out.slice(0, 300) + r.err);
    const lv = path.join(MEM(s), '.kom-lastver.json');
    assert('B24 只读 boot 不写 lastver（沙箱里写不进去的取舍）', !fs.existsSync(lv), fs.existsSync(lv) ? fs.readFileSync(lv, 'utf8') : '缺失');
  }
}

export const groups = [
  { n: 110, fn: G110 },
];
