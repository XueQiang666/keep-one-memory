// groups-aw.mjs — 组 224：PI Agent / PI-Desktop 接入（两个宿主共用 ~/.pi/agent 全局入口）
// 1) 注册表一行承载两个宿主：检测目录 ~/.pi（pi CLI）与 ~/.pi-desktop（桌面版数据根）都算已安装；
// 2) 只装桌面版的机器（没有 ~/.pi）也要写出 ~/.pi/agent/AGENTS.md 指针，两处都不存在时不凭空建目录；
// 3) 不双写：技能只落通用根，不在 ~/.pi/agent/skills 铺第二份；
// 4) 体检口径：技能报「经 .agents 共享安装」，指针报双行版。
import fs from 'node:fs';
import path from 'node:path';

import { EDITOR_REGISTRY } from '../lib/base.mjs';
import { assert, assertIncludes, group, kom, read, sandbox } from '../selftest-harness.mjs';

function piPointer(s) {
  return path.join(s.tools, '.pi', 'agent', 'AGENTS.md');
}

function G224() {
  group('PI Agent / PI-Desktop：共用全局入口与通用技能根');

  // ① 注册表单行 + 两条检测目录
  {
    const row = EDITOR_REGISTRY.find(e => /PI Agent/.test(e.name));
    assert('224 注册表登记 PI 宿主行', !!row && row.file === '.pi/agent/AGENTS.md', JSON.stringify(row));
    assert('224 主目录是 pi CLI 配置根，桌面版数据根作备选',
      row?.dir === '.pi' && (row?.altDirs || []).includes('.pi-desktop'), JSON.stringify(row));
    // 宿主不读 ~/.agents/AGENTS.md：声明 instructionsViaAgents 会让 wire 跳过这条、开场指令收不到
    assert('224 不声明 instructionsViaAgents（宿主不读通用指令入口）',
      row?.instructionsViaAgents !== true && row?.skillsViaAgents === true, JSON.stringify(row));
  }

  // ② 只装桌面版：数据根在、~/.pi 不在，也要写指针
  {
    const s = sandbox();
    fs.mkdirSync(path.join(s.tools, '.pi-desktop'), { recursive: true });
    const r = kom(['wire'], s);
    assert('224 只装桌面版也算已安装', r.code === 0 && fs.existsSync(piPointer(s)), r.out + r.err);
    const md = read(piPointer(s)) || '';
    assert('224 指针写进 ~/.pi/agent/AGENTS.md',
      md.includes('keep-one-memory:start') && md.includes('收尾要写'), md.slice(0, 200));
    const again = kom(['wire'], s);
    assert('224 二次 wire 幂等', again.code === 0 && read(piPointer(s)) === md, again.out + again.err);
  }

  // ③ 只装 pi CLI（有 ~/.pi）照写；两处都不存在时跳过，不凭空建目录
  {
    const s = sandbox();
    fs.mkdirSync(path.join(s.tools, '.pi'), { recursive: true });
    const r = kom(['wire'], s);
    assert('224 pi CLI 目录存在即写指针',
      r.code === 0 && String(read(piPointer(s)) || '').includes('keep-one-memory:start'), r.out + r.err);
  }
  {
    const s = sandbox();
    const r = kom(['wire'], s);
    assert('224 两个检测目录都不存在时不凭空建 ~/.pi',
      r.code === 0 && !fs.existsSync(path.join(s.tools, '.pi')), r.out + r.err);
  }

  // ④ 不双写：技能只落通用根，体检报共享安装
  {
    const s = sandbox();
    fs.mkdirSync(path.join(s.tools, '.pi-desktop'), { recursive: true });
    const r = kom(['setup', '--no-hook'], s);
    assert('224 setup 退出 0', r.code === 0, r.out + r.err);
    assertIncludes('224 setup 回报技能走通用入口', r.out, 'PI Agent / PI-Desktop：技能经通用入口提供');
    const stable = path.join(s.tools, '.agents', 'skills', 'keep-one-memory');
    assert('224 通用技能根已装', fs.existsSync(path.join(stable, 'scripts', 'kom.mjs')), stable);
    assert('224 不在 ~/.pi/agent/skills 铺第二份', !fs.existsSync(path.join(s.tools, '.pi', 'agent', 'skills')), '');

    const doc = kom(['doctor'], s);
    assertIncludes('224 doctor 报技能经通用根共享', doc.out, 'PI Agent / PI-Desktop：技能经 .agents 共享安装');
    assertIncludes('224 doctor 认指针双行版', doc.out, 'PI Agent / PI-Desktop：指针块已是双行版');
  }
}

export const groups = [{ n: 224, fn: G224 }];