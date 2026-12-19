// groups-bf.mjs — 组 233：安装防降级（UG-10）
// 1) 自举（setup / cli）与安装（install --link 拷贝型宿主）遇到目标位置高版本时拒写，目标逐字节不变；
// 2) 显式 --force 后正常覆盖；目标为低版本或同版本照常覆盖；
// 3) doctor 从开发仓入口运行时，稳定副本版本落后报告一项问题并指明两边版本。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { KOM_DIR_FOR_TEST, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

const CLI = path.join(KOM_DIR_FOR_TEST, 'scripts', 'cli.mjs');
const SRC_SKILL = read(path.join(KOM_DIR_FOR_TEST, 'SKILL.md')) || '';
const CUR_VER = (SRC_SKILL.match(/^\s{2}version:\s*["']?([^"'\s]+)["']?/m) || [])[1] || '';

function cli(args, s) {
  const r = spawnSync(process.execPath, [CLI, ...args], {
    cwd: s.proj,
    encoding: 'utf8',
    env: {
      ...process.env,
      KOM_HOME: s.home,
      KOM_TOOLS_HOME: s.tools,
      KOM_SKILL_HOME: path.join(s.tools, '.agents', 'skills', 'keep-one-memory'),
    },
  });
  return { code: r.status, out: `${r.stdout || ''}${r.stderr || ''}` };
}

function fakeCopy(dir, version) {
  write(path.join(dir, 'SKILL.md'),
    `---\nname: keep-one-memory\nmetadata:\n  version: "${version}"\n---\n\n# fake copy ${version}\n`);
  write(path.join(dir, 'package.json'), `${JSON.stringify({ name: 'keep-one-memory', version }, null, 2)}\n`);
  write(path.join(dir, 'scripts', 'kom.mjs'), `// fake copy ${version}\n`);
}

function G233() {
  group('安装防降级');

  // ① setup 自举：目标高版本拒写、逐字节不变；--force 覆盖
  {
    const s = sandbox({ git: true });
    const stable = path.join(s.tools, '.agents', 'skills', 'keep-one-memory');
    fakeCopy(stable, '99.0.0');
    const before = read(path.join(stable, 'SKILL.md'));
    const r = kom(['setup', '--no-hook'], s);
    assert('233 setup 目标高版本拒写', r.code !== 0, `${r.code} ${r.out}${r.err}`);
    assertIncludes('233 setup 拒写说明防降级', r.out + r.err, '防降级');
    assert('233 setup 拒写指明两边版本',
      (r.out + r.err).includes('99.0.0') && (r.out + r.err).includes(CUR_VER), r.out + r.err);
    assert('233 setup 拒写后目标逐字节不变', read(path.join(stable, 'SKILL.md')) === before, read(path.join(stable, 'SKILL.md')));

    const forced = kom(['setup', '--no-hook', '--force'], s);
    assert('233 setup --force 继续覆盖', forced.code === 0, forced.out + forced.err);
    assert('233 setup --force 后目标为当前版本', read(path.join(stable, 'SKILL.md')) === SRC_SKILL, '');
  }

  // ② cli 自举：同样拒写高版本，--force 覆盖
  {
    const s = sandbox({ git: true });
    const stable = path.join(s.tools, '.agents', 'skills', 'keep-one-memory');
    fakeCopy(stable, '99.0.0');
    const before = read(path.join(stable, 'SKILL.md'));
    const r = cli(['--no-hook'], s);
    assert('233 cli 自举高版本拒写', r.code !== 0 && r.out.includes('防降级'), `${r.code} ${r.out}`);
    assert('233 cli 拒写指明两边版本', r.out.includes('99.0.0') && r.out.includes(CUR_VER), r.out);
    assert('233 cli 拒写后目标逐字节不变', read(path.join(stable, 'SKILL.md')) === before, read(path.join(stable, 'SKILL.md')));
    const forced = cli(['--no-hook', '--force'], s);
    assert('233 cli --force 继续覆盖', forced.code === 0, forced.out);
    assert('233 cli --force 后目标为当前版本', read(path.join(stable, 'SKILL.md')) === SRC_SKILL, '');
  }

  // ③ install --link（拷贝型宿主）：目标高版本拒写，--force 覆盖
  {
    const s = sandbox({ git: true });
    fs.mkdirSync(path.join(s.tools, '.codearts'), { recursive: true });
    const target = path.join(s.tools, '.codearts', 'skills', 'keep-one-memory');
    fakeCopy(target, '99.0.0');
    const before = read(path.join(target, 'SKILL.md'));
    const r = kom(['install', '--link'], s);
    assert('233 install 拷贝目标高版本拒写', r.code !== 0, `${r.code} ${r.out}${r.err}`);
    assertIncludes('233 install 拒写说明防降级', r.out + r.err, '防降级');
    assert('233 install 拒写后目标逐字节不变', read(path.join(target, 'SKILL.md')) === before, read(path.join(target, 'SKILL.md')));
    const forced = kom(['install', '--link', '--force'], s);
    assert('233 install --force 继续覆盖', forced.code === 0, forced.out + forced.err);
    assert('233 install --force 后目标为当前版本', read(path.join(target, 'SKILL.md')) === SRC_SKILL, '');
  }

  // ④ 目标低版本与同版本照常覆盖
  {
    const low = sandbox({ git: true });
    const stableLow = path.join(low.tools, '.agents', 'skills', 'keep-one-memory');
    fakeCopy(stableLow, '0.0.1');
    const r = kom(['setup', '--no-hook'], low);
    assert('233 目标低版本照常覆盖', r.code === 0 && read(path.join(stableLow, 'SKILL.md')) === SRC_SKILL, r.out + r.err);

    const same = sandbox({ git: true });
    const stableSame = path.join(same.tools, '.agents', 'skills', 'keep-one-memory');
    fakeCopy(stableSame, CUR_VER);
    write(path.join(stableSame, 'stale-marker.txt'), 'old\n');
    const r2 = kom(['setup', '--no-hook'], same);
    assert('233 目标同版本照常覆盖',
      r2.code === 0 && read(path.join(stableSame, 'SKILL.md')) === SRC_SKILL
      && !fs.existsSync(path.join(stableSame, 'stale-marker.txt')), r2.out + r2.err);
  }

  // ⑤ doctor：稳定副本版本落后列为问题并指明两边版本；版本一致不报
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const stable = path.join(s.tools, '.agents', 'skills', 'keep-one-memory');
    fakeCopy(stable, '0.0.1');
    const doc = kom(['doctor'], s);
    assertIncludes('233 doctor 报告稳定副本版本落后', doc.out, '稳定副本版本落后');
    assert('233 doctor 指明两边版本',
      doc.out.includes('0.0.1') && doc.out.includes(CUR_VER), doc.out);
    assert('233 doctor 只报一项稳定副本落后',
      (doc.out.match(/稳定副本版本落后/g) || []).length === 1, doc.out);

    fakeCopy(stable, CUR_VER);
    const doc2 = kom(['doctor'], s);
    assert('233 版本一致时不报稳定副本落后', !doc2.out.includes('稳定副本版本落后'), doc2.out);
  }
}

export const groups = [{ n: 233, fn: G233 }];
