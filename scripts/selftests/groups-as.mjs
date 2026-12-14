// groups-as.mjs — 组 220：npx 引导安装与 .agents 单写
// 1) cli 自举：npx 场景下先复制到 ~/.agents/skills/keep-one-memory，再从稳定副本写指针/钩子；
// 2) 防双写：Kimi 不再写自己的 AGENTS.md，DSH/Step Code/Kimi 不再铺宿主 skills 目录；
// 3) 迁移：旧落点链接自动摘除，旧 Kimi 指针块自动移除；
// 4) 体检：hook 指向 _npx 缓存必须报「会被清理」，而不是当正常路径。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { KOM, KOM_DIR_FOR_TEST, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';
import { shouldAutoConsole } from '../lib/args.mjs';

const CLI = path.join(KOM_DIR_FOR_TEST, 'scripts', 'cli.mjs');

function cli(args, s, opts = {}) {
  const r = spawnSync(process.execPath, [CLI, ...args], {
    cwd: opts.cwd ?? s.proj,
    encoding: 'utf8',
    env: {
      ...process.env,
      KOM_HOME: s.home,
      KOM_TOOLS_HOME: s.tools,
      KOM_SKILL_HOME: path.join(s.tools, '.agents', 'skills', 'keep-one-memory'),
      ...(opts.env || {}),
    },
  });
  return { code: r.status, out: `${r.stdout || ''}${r.stderr || ''}` };
}

function G220() {
  group('npx 引导安装与 .agents 单写');

  // ① 自举 + 安装：指针与钩子命令都必须落在稳定副本，而不是运行入口（模拟 npx 缓存）
  {
    const s = sandbox();
    fs.mkdirSync(path.join(s.tools, '.qoder-cn'), { recursive: true });
    fs.mkdirSync(path.join(s.tools, '.kimi-code'), { recursive: true });
    fs.mkdirSync(path.join(s.tools, '.dsh'), { recursive: true });
    fs.mkdirSync(path.join(s.tools, '.stepcode', 'agent'), { recursive: true });
    write(path.join(s.tools, '.kimi-code', 'AGENTS.md'),
      '# AGENTS.md\n\n<!-- keep-one-memory:start -->\n- 旧入口\n<!-- keep-one-memory:end -->\n');
    // DSH 0.3+ 内核并列读 ~/.agents/AGENTS.md：宿主那份 kom 块是同一段指令的第二份注入，
    // wire 应摘块保内容（用户自己的行必须原样留下）。
    write(path.join(s.tools, '.dsh', 'AGENTS.md'),
      '# dsh 用户说明\n\n<!-- keep-one-memory:start -->\n- 旧 DSH 入口\n<!-- keep-one-memory:end -->\n- 用户自己的行\n');
    const legacy = path.join(s.tools, '.dsh', 'skills', 'keep-one-memory');
    fs.mkdirSync(path.dirname(legacy), { recursive: true });
    fs.symlinkSync(KOM_DIR_FOR_TEST, legacy, process.platform === 'win32' ? 'junction' : 'dir');

    const r = cli(['--no-hook'], s);
    assert('220 cli 退出 0', r.code === 0, r.out);
    assert('220 非 TTY 首装不自动启控制台', !r.out.includes('正在打开控制台'), r.out.slice(-300));
    const stable = path.join(s.tools, '.agents', 'skills', 'keep-one-memory');
    assert('220 已自举到通用技能根', fs.existsSync(path.join(stable, 'scripts', 'kom.mjs')), stable);
    assert('220 自举后不带 npx 缓存路径', !stable.includes(`${path.sep}_npx${path.sep}`), stable);

    const agentsMd = read(path.join(s.tools, '.agents', 'AGENTS.md')) || '';
    assert('220 通用入口已写指针', agentsMd.includes('keep-one-memory:start'), agentsMd.slice(0, 200));
    assert('220 指针指向稳定副本', agentsMd.includes(stable.replace(/\\/g, '/')), agentsMd.slice(0, 400));
    const qoderMd = read(path.join(s.tools, '.qoder-cn', 'AGENTS.md')) || '';
    assert('220 普通宿主仍写自己的指针', qoderMd.includes('keep-one-memory:start'), qoderMd.slice(0, 200));
    assert('220 继承型 Kimi 旧指针已摘除',
      !fs.existsSync(path.join(s.tools, '.kimi-code', 'AGENTS.md'))
      || !String(read(path.join(s.tools, '.kimi-code', 'AGENTS.md')) || '').includes('keep-one-memory:start'));
    const dshMd = read(path.join(s.tools, '.dsh', 'AGENTS.md')) || '';
    assert('220 DSH 重复指针块已摘除', !dshMd.includes('keep-one-memory:start'), dshMd);
    assert('220 DSH 用户自己的内容保留', dshMd.includes('用户自己的行'), dshMd);
    assert('220 旧落点链接已摘除', !fs.existsSync(legacy));
    assert('220 Step Code 不再铺宿主 skills', !fs.existsSync(path.join(s.tools, '.stepcode', 'agent', 'skills', 'keep-one-memory')));

    const again = cli(['--no-hook'], s);
    assert('220 二次引导幂等', again.code === 0 && !/失败/.test(again.out), again.out);

    const hook = cli([], s);
    assert('220 带钩子安装退出 0', hook.code === 0, hook.out);
    const settings = JSON.parse(read(path.join(s.tools, '.qoder-cn', 'settings.json')) || '{}');
    const start = settings.hooks?.SessionStart?.[0]?.hooks?.[0]?.command || '';
    assert('220 钩子命令指向稳定副本', start.includes(stable) && /boot --entry=qoder-cn/.test(start), start);
    assert('220 钩子命令不含 npx 缓存', !/_npx/.test(start), start);

    const doc = kom(['doctor'], s);
    assertIncludes('220 doctor 显示继承型共享安装', doc.out, 'DSH：技能经 .agents 共享安装');
    assertIncludes('220 doctor 不再报 Kimi 指针待写入', doc.out, 'Kimi Code：技能经 .agents 共享安装');
  }

  // ② 通用安装器装完只需 setup：全局层 + 指针 + 技能 + 钩子一次补齐
  {
    const s = sandbox();
    fs.mkdirSync(path.join(s.tools, '.qoder-cn'), { recursive: true });
    const r = kom(['setup'], s);
    assert('220 setup 退出 0', r.code === 0, r.out + r.err);
    const stable = path.join(s.tools, '.agents', 'skills', 'keep-one-memory');
    assert('220 setup 接入通用技能根', fs.existsSync(path.join(stable, 'scripts', 'kom.mjs')), stable);
    assert('220 setup 写通用指针', String(read(path.join(s.tools, '.agents', 'AGENTS.md')) || '').includes('keep-one-memory:start'));
    assert('220 setup 写宿主指针', String(read(path.join(s.tools, '.qoder-cn', 'AGENTS.md')) || '').includes('keep-one-memory:start'));
    assert('220 setup 装网关钩子', fs.existsSync(path.join(s.tools, '.qoder-cn', 'settings.json')));
  }

  // ③ 死链识别：hook 命令指向 _npx 缓存时，status 必须点名「会被清理」
  {
    const s = sandbox();
    const cfg = path.join(s.tools, '.qoder-cn');
    fs.mkdirSync(cfg, { recursive: true });
    const npx = path.join(s.dir, 'npm', '_npx', 'abc123', 'node_modules', 'keep-one-memory', 'scripts', 'kom.mjs');
    write(path.join(cfg, 'settings.json'), JSON.stringify({
      hooks: {
        SessionStart: [{ matcher: 'startup', hooks: [{ type: 'command', command: `"${process.execPath}" "${npx}" boot --entry=qoder-cn --format=json`, timeout: 15 }] }],
        SessionEnd: [{ hooks: [{ type: 'command', command: `"${process.execPath}" "${npx}" capture --entry=qoder-cn --hook`, timeout: 15 }] }],
      },
    }, null, 2));
    const st = kom(['hook', 'status', '--target=qoder-cn'], s);
    assert('220 npx 缓存 hook 判为不健康', st.code === 1, st.out + st.err);
    assertIncludes('220 死链文案点名 npx 缓存', st.out, '指向 npx 缓存');

    write(path.join(cfg, 'AGENTS.md'),
      `# AGENTS.md\n\n<!-- keep-one-memory:start -->\n- 有 Node 时先跑一次 \`node "${npx}" recall\`\n<!-- keep-one-memory:end -->\n`);
    const doc = kom(['doctor'], s);
    assertIncludes('220 指针指向 npx 缓存被点名', doc.out, '指针指向 npx 缓存');
  }

  // ④ 首装自动启控制台的门槛：首装 + TTY 才启，其余模式一律跳过
  {
    assert('220 首装 TTY 自动启控制台', shouldAutoConsole({ firstInstall: true, tty: true }));
    assert('220 非 TTY 不启控制台', !shouldAutoConsole({ firstInstall: true, tty: false }));
    assert('220 非首装不启控制台', !shouldAutoConsole({ firstInstall: false, tty: true }));
    assert('220 --no-console 不启控制台', !shouldAutoConsole({ firstInstall: true, tty: true, noConsole: true }));
    assert('220 --dry-run 不启控制台', !shouldAutoConsole({ firstInstall: true, tty: true, dry: true }));
    assert('220 只读模式不启控制台', !shouldAutoConsole({ firstInstall: true, tty: true, readOnly: true }));
  }
}

export const groups = [{ n: 220, fn: G220 }];
