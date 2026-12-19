// groups-bg.mjs — 组 234：体检重复发现（UG-11）
// 1) ZCode 登记为原生读通用根：install --link 后宿主技能根下没有链接；
// 2) 非原生宿主（Claude Code）仍照常建链接；
// 3) 宿主根链接与通用根指向同一本体：doctor 报冗余并给修复命令；repair 预演不改盘，--yes 才移除且本体不动。
import fs from 'node:fs';
import path from 'node:path';

import { KOM_DIR_FOR_TEST, assert, assertIncludes, group, kom, read, sandbox } from '../selftest-harness.mjs';

function isLink(p) {
  try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; }
}

function G234() {
  group('体检重复发现');

  // ① ZCode：安装不往宿主技能根建链接；通用根仍接入
  {
    const s = sandbox({ git: true });
    fs.mkdirSync(path.join(s.tools, '.zcode'), { recursive: true });
    const r = kom(['install', '--link'], s);
    assert('234 ZCode install --link 成功', r.code === 0, r.out + r.err);
    const host = path.join(s.tools, '.zcode', 'skills', 'keep-one-memory');
    const generic = path.join(s.tools, '.agents', 'skills', 'keep-one-memory');
    assert('234 ZCode 宿主技能根下没有链接', !fs.existsSync(host), host);
    assert('234 ZCode 通用根已接入', isLink(generic), generic);
    assertIncludes('234 install 回报 ZCode 经通用入口', r.out, 'ZCode：技能经通用入口提供');
  }

  // ② 非原生宿主行为不变：Claude Code 仍建自己的技能链接
  {
    const s = sandbox({ git: true });
    fs.mkdirSync(path.join(s.tools, '.claude'), { recursive: true });
    const r = kom(['install', '--link'], s);
    assert('234 Claude install --link 成功', r.code === 0, r.out + r.err);
    const host = path.join(s.tools, '.claude', 'skills', 'keep-one-memory');
    assert('234 Claude 宿主技能根仍建链接', isLink(host), host);
  }

  // ③ 冗余发现与修复确认门：预演不改盘，--yes 才移除链接且本体不动
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    fs.mkdirSync(path.join(s.tools, '.zcode'), { recursive: true });
    const generic = path.join(s.tools, '.agents', 'skills', 'keep-one-memory');
    fs.mkdirSync(path.dirname(generic), { recursive: true });
    fs.symlinkSync(KOM_DIR_FOR_TEST, generic, process.platform === 'win32' ? 'junction' : 'dir');
    const bodyBefore = read(path.join(generic, 'scripts', 'kom.mjs'));
    const host = path.join(s.tools, '.zcode', 'skills', 'keep-one-memory');
    fs.mkdirSync(path.dirname(host), { recursive: true });
    fs.symlinkSync(generic, host, process.platform === 'win32' ? 'junction' : 'dir');

    const doc = kom(['doctor'], s);
    assertIncludes('234 doctor 报告冗余链接', doc.out, '冗余技能链接');
    assertIncludes('234 doctor 说明同指一本体', doc.out, '宿主根链接与通用根指向同一本体');
    assertIncludes('234 doctor 给修复命令', doc.out, 'kom install --repair --yes');
    assert('234 doctor 冗余计入问题', doc.code !== 0, `${doc.code} ${doc.out}`);

    const dry = kom(['install', '--repair'], s);
    assert('234 repair 预演成功', dry.code === 0, dry.out + dry.err);
    assertIncludes('234 repair 预演列出将移除冗余链接', dry.out, '将移除冗余链接');
    assert('234 repair 预演不改盘（链接仍在）', isLink(host), host);

    const applied = kom(['install', '--repair', '--yes'], s);
    assert('234 repair --yes 成功', applied.code === 0, applied.out + applied.err);
    assert('234 repair --yes 移除宿主根冗余链接', !fs.existsSync(host), host);
    assert('234 repair --yes 通用根本体不动',
      fs.existsSync(generic) && read(path.join(generic, 'scripts', 'kom.mjs')) === bodyBefore, generic);
    const doc2 = kom(['doctor'], s);
    assert('234 移除后 doctor 不再报冗余', !doc2.out.includes('冗余技能链接'), doc2.out);
  }
}

export const groups = [{ n: 234, fn: G234 }];
