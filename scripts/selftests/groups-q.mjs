// 部署形态检查的覆盖面（组 109）：未注册目录里已装的技能副本、以及悬空链接。
// 单独成文件：groups-f 已 62KB，顶破 60KB 体积契约（组 50 守卫）。主题也与那组不同——
// 那组测「注册表单点」，这里测「检查能不能盖到注册表之外」。
import fs from 'node:fs';
import path from 'node:path';

import { KOM_DIR_FOR_TEST, assert, group, kom, sandbox, skipIf, write } from '../selftest-harness.mjs';

function G109() {
  group('部署形态检查覆盖未注册目录（A2）');

  // 未注册目录里已装技能：新鲜度比对必须照做。「未注册」只说明没进 wire 的指针维护，
  // 不说明可以不检查——本机 .minimax 的 junction 指向不存在的旧仓库，doctor 只说
  // 「未做新鲜度比对」，修复前后输出逐字相同（2026-11-18 实测）。
  // 悬空的判据只能是 realpathSync：accessSync 对悬空 junction 返回成功，exists() 看不出坏。
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    const inst = path.join(s.tools, '.unknown-skill', 'skills', 'keep-one-memory');
    fs.mkdirSync(path.dirname(inst), { recursive: true });
    fs.symlinkSync(path.join(s.tools, 'no-such-target'), inst, process.platform === 'win32' ? 'junction' : 'dir');
    let accessOk = true;
    try { fs.accessSync(inst); } catch { accessOk = false; }
    if (!skipIf(process.platform !== 'win32', 'A2 悬空链接对 access 仍「存在」', 'Windows 专有语义：POSIX accessSync 对悬空符号链接返回 ENOENT')) {
      assert('A2 前置：悬空链接对 access 仍「存在」', accessOk, inst);
    }
    const r = kom(['doctor'], s);
    assert('A2 未注册目录的悬空副本报红', r.code !== 0 && /无法解析|悬空/.test(r.out), r.out + r.err);
  }

  // 未注册目录里的普通拷贝同样要逐文件比对：把它一律当提示，过期副本就永远不出现在体检里
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    const inst = path.join(s.tools, '.unknown-copy', 'skills', 'keep-one-memory');
    fs.mkdirSync(inst, { recursive: true });
    write(path.join(inst, 'SKILL.md'), '# 旧副本\n');
    const r = kom(['doctor'], s);
    assert('A3 未注册目录的残缺副本报红', r.code !== 0 && /安装不完整|缺 scripts\/kom\.mjs/.test(r.out), r.out + r.err);
  }

  // 注册目录悬空时的诊断也要说准：旧实现落到「缺 kom.mjs」，把链接问题报成内容问题
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    const inst = path.join(s.tools, '.workbuddy', 'skills', 'keep-one-memory');
    fs.mkdirSync(path.dirname(inst), { recursive: true });
    fs.symlinkSync(path.join(s.tools, 'no-such-target'), inst, process.platform === 'win32' ? 'junction' : 'dir');
    const r = kom(['doctor'], s);
    assert('A4 注册目录悬空诊断为链接问题', r.code !== 0 && /无法解析|悬空/.test(r.out), r.out + r.err);
  }

  // 健康副本不该被误报：同一套判据在「未注册但指向本体」时必须仍然绿。
  // 目标用真实本体（KOM_DIR_FOR_TEST）——指向别的目录不是「正常」，那是配置错误。
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    const inst = path.join(s.tools, '.unknown-ok', 'skills', 'keep-one-memory');
    fs.mkdirSync(path.dirname(inst), { recursive: true });
    fs.symlinkSync(KOM_DIR_FOR_TEST, inst, process.platform === 'win32' ? 'junction' : 'dir');
    const r = kom(['doctor'], s);
    assert('A5 未注册但指向本体的目录判绿',
      r.out.includes('.unknown-ok（未注册）：junction/本体'), r.out + r.err);
  }
}

export const groups = [
  { n: 109, fn: G109 },
];
