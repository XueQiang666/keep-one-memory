// 组 28（审计修复批）独立文件：R7 批一新增用例把 groups-c 顶到 62KB，按体积契约拆出
// （任一分组文件 >60KB 会被组 50 守卫判红，>55KB 预警；见 groups-l/groups-m 同款拆分先例）。

// 审计止血 / tidy 治理（组 28–33）
// 由 scripts/selftest.mjs 拆分而来；公共夹具见 ../selftest-harness.mjs。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { redactLines } from '../lib/harvest.mjs';
import { BATCH_SWITCHES, BOOL_FLAGS, CMD_SWITCHES, VALUE_OPTIONS } from '../lib/args.mjs';
import { COMMAND_SPECS, specSwitches } from '../lib/cli-spec.mjs';
import {
  KOM, KOM_DIR_FOR_TEST, ROOT, stats, TODAY, DAYS_AGO, assert, assertIncludes, group,
  sandbox, kom, MEM, read, readCommandReference, write, claudeMd, declarationSandbox,
  editorFiles, TIDY_BATON, tidySandbox, pad2, fmt, elapsedSecs,
} from '../selftest-harness.mjs';

function G28() {
  group('审计修复批：参数白名单 / focus 不蒸发内容 / MEMVER 排除 local/ / gitignore 创建 / harvest 脱敏 / drift 标签 / 文档锚定');

  {
    const s = sandbox();
    const url = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts/lib/lock.mjs')).href;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import fs from 'node:fs';
      import { spawn } from 'node:child_process';
      import { tryAcquireLock, lockFileFor, holdsLock, LOCK_STALE_MS } from ${JSON.stringify(url)};
      const key = ${JSON.stringify(MEM(s))};
      const file = lockFileFor(key);
      const a = tryAcquireLock(key, 'A');
      if (!a.ok) throw new Error('A未持锁');
      const body = JSON.parse(fs.readFileSync(file));
      fs.writeFileSync(file, JSON.stringify({...body, ts: Date.now()-LOCK_STALE_MS-1000}));
      const blocked = tryAcquireLock(key, 'live-timeout');
      console.log('LIVE_BLOCKED', !blocked.ok);
      if (blocked.ok) blocked.handle.release();
      // 模拟路径已由新持有者接管，旧句柄只能释放自己的身份。
      fs.rmSync(file, {force:true});
      console.log('LOST_NOT_REENTRANT', !holdsLock(key));
      const b = tryAcquireLock(key, 'B');
      a.handle.release();
      const c = tryAcquireLock(key, 'C');
      console.log('OLD_RELEASE_SAFE', b.ok && !c.ok && fs.existsSync(file));
      if (c.ok) c.handle.release();
      if (b.ok) b.handle.release();
      // 独立进程同时争抢死进程留下的锁，用wx哨兵检测临界区重叠。
      const dead = spawn(process.execPath, ['-e', ''], {stdio:'ignore'});
      await new Promise(resolve => dead.on('exit', resolve));
      fs.writeFileSync(file, JSON.stringify({pid:dead.pid, ts:Date.now(), cmd:'dead'}));
      const sentinel = key + '-critical';
      const worker = \`import fs from 'node:fs';
        import {tryAcquireLock} from \${JSON.stringify(${JSON.stringify(url)})};
        const key=\${JSON.stringify(key)}, sentinel=\${JSON.stringify(sentinel)};
        let entered=0;
        for(let i=0;i<60;i++) {
          const got=tryAcquireLock(key,'race');
          if(!got.ok) {Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,2);continue;}
          try {const fd=fs.openSync(sentinel,'wx');fs.closeSync(fd);
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,3);
            fs.unlinkSync(sentinel); entered++;
          } catch(e) {console.error('OVERLAP',e.code);process.exitCode=2;}
          finally {got.handle.release();}
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,4);
        }
        console.log(entered);\`;
      const results = await Promise.all(Array.from({length:6}, () => new Promise(resolve => {
        const p=spawn(process.execPath,['--input-type=module','-e',worker],{stdio:['ignore','pipe','pipe']});
        let err='',out='';p.stderr.on('data',d=>err+=d);p.stdout.on('data',d=>out+=d);
        p.on('exit',code=>resolve({code,err,entered:Number(out.trim())}));
      })));
      console.log('MULTIPROCESS_SAFE', results.every(r=>r.code===0) && results.filter(r=>r.entered>0).length>=2, JSON.stringify(results));
      const final = tryAcquireLock(key,'final');
      console.log('RECOVERED',final.ok);
      if(final.ok) final.handle.release();
      const gate = file + '.gate';
      fs.mkdirSync(gate);
      const gateOld = new Date(Date.now()-LOCK_STALE_MS*2);
      fs.utimesSync(gate,gateOld,gateOld);
      const gateResult = tryAcquireLock(key,'orphan-gate');
      console.log('GATE_TAKEN_OVER', gateResult.ok && !fs.existsSync(gate));
      if (gateResult.ok) gateResult.handle.release();
      const originalWrite = fs.writeFileSync;
      fs.writeFileSync = (...args) => {
        if (typeof args[0] === 'number') throw new Error('锁记录注入写失败');
        return originalWrite(...args);
      };
      const failed = tryAcquireLock(key,'write-fault');
      fs.writeFileSync = originalWrite;
      const retry = tryAcquireLock(key,'retry');
      console.log('LOCK_WRITE_RECOVERY', !failed.ok && retry.ok);
      if(retry.ok) retry.handle.release();
    `], { encoding: 'utf8', timeout: 30000, env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools } });
    assert('R08 锁回归子进程完成', r.status === 0, r.stderr);
    assertIncludes('R08 活进程超时仍拒绝第二写者', r.stdout, 'LIVE_BLOCKED true');
    assertIncludes('R08 旧句柄释放不删除新锁', r.stdout, 'OLD_RELEASE_SAFE true');
    assertIncludes('R08 六个真实进程争抢无重叠', r.stdout, 'MULTIPROCESS_SAFE true');
    assertIncludes('R08 竞争后仍能取得并释放锁', r.stdout, 'RECOVERED true');
    assertIncludes('R08 丢失身份不能走可重入旁路', r.stdout, 'LOST_NOT_REENTRANT true');
    assertIncludes('R08 陈旧无锁门闩自动接管', r.stdout, 'GATE_TAKEN_OVER true');
    assertIncludes('R08 锁记录写失败清理后可重试', r.stdout, 'LOCK_WRITE_RECOVERY true');
  }

  {
    // D1：未知开关与缺值一律拒收——拼错的写保护开关（--if-verse）静默放行比报错危险
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const v1 = kom(['memver'], s).out.match(/MEMVER ([0-9a-f]{8})/)[1];
    const r1 = kom(['focus', '拼错开关', '--if-verse', 'BOGUS'], s);
    assert('未知开关拒收退出码 1', r1.code === 1, r1.out + r1.err);
    assertIncludes('未知开关报错列出合法项', r1.out + r1.err, '--if-ver');
    assert('拒收时不落任何写入', !read(path.join(MEM(s), 'open-loops.md')).includes('拼错开关'));
    const r2 = kom(['focus', 'X', '--if-ver'], s);
    assert('--if-ver 缺值拒收退出码 1', r2.code === 1, r2.out + r2.err);
    assertIncludes('--if-ver 缺值给 memver 指引', r2.out + r2.err, 'memver');
    const r3 = kom(['focus', '正确写法', '--if-ver', v1], s);
    assert('正确开关 + 匹配指纹仍放行', r3.code === 0, r3.err);
    const r4 = kom(['status', '--forec'], s);
    assert('拼错的布尔开关同样拒收', r4.code === 1 && (r4.out + r4.err).includes('未知开关'), r4.out + r4.err);
    // R1：参数类错误只给一行中文，不外泄 Node 英文堆栈；KOM_DEBUG=1 时才附堆栈
    const noStack = (name, r) => {
      const text = r.out + r.err;
      assert(`${name} 退出码为 1`, r.code === 1, text);
      assert(`${name} 不含 Node 英文堆栈`,
        !/(?:^|\n)\s+at /.test(text) && !text.includes('node:internal'), text);
      assertIncludes(`${name} 给一行中文原因`, text, '✗');
    };
    noStack('R1 recall --days 不适用', kom(['recall', '--days', '1'], s));
    noStack('R1 recall --bogus 未知开关', kom(['recall', '--bogus'], s));
    noStack('R1 focus --if-ver 缺值', r2);
    const dbg = kom(['recall', '--days', '1'], s, { env: { KOM_DEBUG: '1' } });
    assert('R1 KOM_DEBUG=1 仍先附英文堆栈',
      dbg.code === 1 && /(?:^|\n)\s+at /.test(dbg.out + dbg.err), dbg.out + dbg.err);
    assertIncludes('R1 KOM_DEBUG=1 仍给中文原因', dbg.out + dbg.err, '✗');
    // 只读模式拒收 focus：既有输出与退出码不变
    const ro = kom(['focus', '只读拒收'], s, { env: { KOM_READ_ONLY: '1' } });
    assert('R1 只读模式拒收 focus 退出码 1',
      ro.code === 1 && (ro.out + ro.err).includes('KOM_READ_ONLY=1'), ro.out + ro.err);
    // R7：未知开关按当前命令列合法项（无命令 / 未登记命令维持全量清单）
    const legalLine = (r) => ((r.out + r.err).split('\n').find(l => l.includes('合法开关：')) || '');
    const r7a = kom(['recall', '--bogus'], s);
    assert('R7 recall --bogus 只列本命令合法开关',
      r7a.code === 1 && legalLine(r7a).includes('--verbose')
      && !legalLine(r7a).includes('--if-ver') && !legalLine(r7a).includes('--note'), r7a.out + r7a.err);
    const r7b = kom(['batch', 'list', '--bogus'], s);
    assert('R7 batch list --bogus 只列子命令合法开关',
      r7b.code === 1 && legalLine(r7b).includes('（无）') && !legalLine(r7b).includes('--doc')
      && !legalLine(r7b).includes('--verbose'), r7b.out + r7b.err);
    const r7f = kom(['batch', '--bogus'], s);
    assert('R7 batch 无子命令 --bogus 列批次子命令并集（不回落全量）',
      r7f.code === 1 && legalLine(r7f).includes('--doc') && legalLine(r7f).includes('--clear')
      && !legalLine(r7f).includes('--verbose') && !legalLine(r7f).includes('--note'), r7f.out + r7f.err);
    const r7c = kom(['--bogus'], s);
    assert('R7 无命令 --bogus 仍列全量开关',
      r7c.code === 1 && legalLine(r7c).includes('--if-ver') && legalLine(r7c).includes('--verbose')
      && legalLine(r7c).includes('--doc'), r7c.out + r7c.err);
    const r7d = kom(['--bogus', 'recall'], s);
    assert('R7 未知开关在命令前也按命令收敛',
      r7d.code === 1 && legalLine(r7d).includes('--verbose') && !legalLine(r7d).includes('--if-ver'),
      r7d.out + r7d.err);
    const r7e = kom(['recall', '--if-verse'], s);
    // 写命令专有开关（--note / --redact）不在 recall 清单里，证明已收敛到本命令（不再是全量）
    assert('R7 未知开关在命令之后仍按命令收敛（recall --if-verse）',
      r7e.code === 1 && legalLine(r7e).includes('--verbose')
      && !legalLine(r7e).includes('--note') && !legalLine(r7e).includes('--redact'),
      r7e.out + r7e.err);
    // R7 报错首句与写保护说明不变
    assert('R7 报错首句与写保护说明逐字不变',
      (r7a.out + r7a.err).includes('未知开关 --bogus。合法开关：')
      && (r7a.out + r7a.err).includes('写保护开关拼错会静默失效（如 --if-verse），故一律拒绝而不放行'),
      r7a.out + r7a.err);
    // R7 查表走 Object.hasOwn：constructor / toString 等原型链键不是已登记命令，按未登记回落全量清单、不崩
    const r7g = kom(['constructor', '--bogus'], s);
    assert('R7 原型链键命令 --bogus 回落全量清单而非 TypeError',
      r7g.code === 1 && legalLine(r7g).includes('--verbose') && legalLine(r7g).includes('--if-ver')
      && !(r7g.out + r7g.err).includes('TypeError') && !(r7g.out + r7g.err).includes('not iterable'),
      r7g.out + r7g.err);
    const r7h = kom(['batch', 'toString', '--bogus'], s);
    assert('R7 原型链键子命令 --bogus 回落全量清单而非 TypeError',
      r7h.code === 1 && legalLine(r7h).includes('--verbose') && legalLine(r7h).includes('--doc')
      && !(r7h.out + r7h.err).includes('not iterable'), r7h.out + r7h.err);
    const r7i = kom(['constructor', '--verbose'], s);
    assert('R7 原型链键命令带开关不崩（未知命令退出 1）',
      r7i.code === 1 && !(r7i.out + r7i.err).includes('TypeError'), r7i.out + r7i.err);
    // 值开关后紧跟 `--` 结束符：按缺值报错并指明 `--` 是结束符，不写入
    const r7j = kom(['log', '--focus', '--', 'MARKER-R7J'], s);
    assert('R7 值开关后紧跟 -- 报错指明结束符且无写入',
      r7j.code === 1 && (r7j.out + r7j.err).includes('-- 是结束符')
      && !(read(path.join(MEM(s), 'log', `${TODAY}.md`)) || '').includes('MARKER-R7J'), r7j.out + r7j.err);

    // R8：`--` 结束符——其后参数一律按文本原样录入，`--` 之前的开关照常解析
    const logOf = () => read(path.join(MEM(s), 'log', `${TODAY}.md`));
    const r8a = kom(['log', '--', '--x 开头'], s);
    assert('R8 kom log -- "--x 开头" 原样录入当日日志',
      r8a.code === 0 && logOf().includes('--x 开头'), r8a.out + r8a.err);
    const r8b = kom(['focus', '--', '-[x] 文本'], s);
    assert('R8 kom focus -- "-[x] 文本" 焦点行原样',
      r8b.code === 0 && read(path.join(MEM(s), 'open-loops.md')).includes('-[x] 文本'), r8b.out + r8b.err);
    const r8c = kom(['log', '摘要带脱敏', '--redact', '--', '--note'], s);
    const lc = logOf();
    assert('R8 -- 之前的 --redact 仍生效、-- 之后的 --note 当文本',
      r8c.code === 0 && lc.includes('摘要带脱敏 --note') && !lc.includes('--redact'), r8c.out + r8c.err);
    const r8d = kom(['log', '--', '--help'], s);
    assert('R8 -- 之后的 --help 是文本而非帮助',
      r8d.code === 0 && logOf().includes('--help') && !(r8d.out + r8d.err).includes('kom — keep-one-memory'),
      r8d.out + r8d.err);

    // R3：KOM_DEBUG 显式判定（非空且不为 0）——无项目层沙箱触发已分级环境错误，0/空/未设置不吐堆栈，1 才吐
    const dbg0 = kom(['focus', 'x'], sandbox({}), { env: { KOM_DEBUG: '0' } });
    assert('R3 KOM_DEBUG=0 不吐堆栈（退出 1 中文）',
      dbg0.code === 1 && !/(?:^|\n)\s+at /.test(dbg0.out + dbg0.err) && !(dbg0.out + dbg0.err).includes('node:internal')
      && (dbg0.out + dbg0.err).includes('✗'), dbg0.out + dbg0.err);
    const dbgE = kom(['focus', 'x'], sandbox({}), { env: { KOM_DEBUG: '' } });
    assert('R3 KOM_DEBUG 空串不吐堆栈',
      dbgE.code === 1 && !/(?:^|\n)\s+at /.test(dbgE.out + dbgE.err), dbgE.out + dbgE.err);
    const dbgU = kom(['focus', 'x'], sandbox({}));
    assert('R3 KOM_DEBUG 未设置不吐堆栈',
      dbgU.code === 1 && !/(?:^|\n)\s+at /.test(dbgU.out + dbgU.err), dbgU.out + dbgU.err);
    const dbg1 = kom(['focus', 'x'], sandbox({}), { env: { KOM_DEBUG: '1' } });
    assert('R3 KOM_DEBUG=1 附堆栈且仍给中文、退出 1',
      dbg1.code === 1 && /(?:^|\n)\s+at /.test(dbg1.out + dbg1.err) && (dbg1.out + dbg1.err).includes('✗'), dbg1.out + dbg1.err);
  }

  {
    // D2：focus 不再蒸发内容——模板 > 引导行保留、非 checkbox 行归档、缺「下一步」分区告警不丢
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['focus', '模板项目首个焦点'], s);
    const loops = read(path.join(MEM(s), 'open-loops.md'));
    const focusBody = loops.split(/^##\s*当前焦点.*$/m)[1]?.split(/^##\s/m)[0] ?? '';
    const nextBody = loops.split(/^##\s*下一步.*$/m)[1]?.split(/^##\s/m)[0] ?? '';
    assert('模板水位引导行在首次 focus 后保留', (focusBody.match(/^>/gm) || []).length === 3, JSON.stringify(focusBody));
    assertIncludes('保留的引导行含水格式示例', focusBody, 'W9 ✅');
    assert('模板占位行不归档', !nextBody.includes('正在做的事项'), nextBody);
    assert('行首唯一 checkbox 焦点', (focusBody.match(/^- \[ \]/gm) || []).length === 1, focusBody);

    const s2 = sandbox({ git: true });
    kom(['init', '--global'], s2);
    kom(['init'], s2);
    write(path.join(MEM(s2), 'open-loops.md'),
      '# 未竟事项\n\n## 当前焦点\n\n- [ ] 在途甲\n  - 已排除：假设A\n- [x] 已勾行\n手写散文\n\n## 下一步\n\n1. 旧计划\n');
    const r = kom(['focus', '新焦点', '--keep-old'], s2);
    assert('含非清单内容的换焦点成功', r.code === 0, r.err);
    const loops2 = read(path.join(MEM(s2), 'open-loops.md'));
    const next2 = loops2.split(/^##\s*下一步.*$/m)[1]?.split(/^##\s/m)[0] ?? '';
    assertIncludes('缩进子条目归档不蒸发', next2, '已排除：假设A');
    assertIncludes('手写散文归档不蒸发', next2, '手写散文');
    assert('已勾行不进「下一步」（完成态改道当日 log）', !next2.includes('已勾行'), next2);
    assertIncludes('已勾行转入当日 log「完成」', read(path.join(MEM(s2), 'log', `${TODAY}.md`)), '已勾行');
    const focus2 = loops2.split(/^##\s*当前焦点.*$/m)[1]?.split(/^##\s/m)[0] ?? '';
    assert('旧内容移出焦点区', !focus2.includes('在途甲') && !focus2.includes('手写散文'), focus2);

    const s3 = sandbox({ git: true });
    kom(['init', '--global'], s3);
    kom(['init'], s3);
    write(path.join(MEM(s3), 'open-loops.md'), '# 未竟事项\n\n## 当前焦点\n\n- [ ] 旧任务A\n\n## 备注\n\n- x\n');
    const r3 = kom(['focus', '无下一步分区', '--keep-old'], s3);
    assert('缺「下一步」分区仍成功', r3.code === 0, r3.err);
    assertIncludes('缺「下一步」分区显式告警', r3.out + r3.err, '暂留');
    const focus3 = read(path.join(MEM(s3), 'open-loops.md')).split(/^##\s*当前焦点.*$/m)[1]?.split(/^##\s/m)[0] ?? '';
    assertIncludes('归档项暂留焦点区不丢', focus3, '旧任务A');
  }

  {
    // D6：local/ 个人层不掺指纹——harvest 采集完指纹不动，--if-ver 不被自己的采集作废
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const v1 = kom(['memver'], s).out.match(/MEMVER ([0-9a-f]{8})/)[1];
    write(path.join(MEM(s), 'local', 'harvest', 'x.md'), '# 候选区内容\n');
    write(path.join(MEM(s), 'local', 'notes.md'), '个人草稿');
    assert('local/ 写入不改变指纹', kom(['memver'], s).out.includes(v1));
    write(path.join(MEM(s), 'INDEX.md'), read(path.join(MEM(s), 'INDEX.md')) + '\n共享层改动\n');
    assert('共享层写入仍推进指纹', !kom(['memver'], s).out.includes(v1));
  }

  {
    // F-21：MEMVER 对 CRLF/BOM 归一——同一内容只改行尾或 BOM 不算改动；真实改动仍推进指纹
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const p = path.join(MEM(s), 'INDEX.md');
    // 基线统一成 LF：模板在 Windows 检出后可能是 CRLF，直接 replace 会造出 \r\r\n
    const lf = read(p).replace(/\r\n/g, '\n');
    const v1 = kom(['memver'], s).out.match(/MEMVER ([0-9a-f]{8})/)[1];
    fs.writeFileSync(p, lf.replace(/\n/g, '\r\n'), 'utf8');
    assert('F-21 CRLF 重写不改变指纹', kom(['memver'], s).out.includes(v1));
    fs.writeFileSync(p, '\uFEFF' + lf, 'utf8');
    assert('F-21 BOM 前缀不改变指纹', kom(['memver'], s).out.includes(v1));
    fs.writeFileSync(p, '\uFEFF' + lf.replace(/\n/g, '\r\n'), 'utf8');
    assert('F-21 BOM+CRLF 组合不改变指纹', kom(['memver'], s).out.includes(v1));
    fs.writeFileSync(p, lf + '\n真实改动\n', 'utf8');
    assert('F-21 真实改动仍推进指纹', !kom(['memver'], s).out.includes(v1));
  }

  {
    // D3①：仓库没有 .gitignore 时 init 直接创建（而不是只提示）
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const gi = read(path.join(s.proj, '.gitignore'));
    assert('init 无 .gitignore 时直接创建', gi !== null);
    assertIncludes('创建内容含 local 排除', gi ?? '', '.keep-memory/local/');
    assertIncludes('创建内容含写者登记排除', gi ?? '', '.kom-writer.json');
    assertIncludes('创建内容含批次指针排除', gi ?? '', 'batches/.current');
  }

  {
    // D3②：harvest 机械脱敏密钥行 + 候选区头不可信输入告警（铁律 1/9 的机械落点）
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    write(path.join(s.proj, 'AGENTS.md'),
      '# 项目说明\n\n- 正常约定行：提交信息用中文\n- API key：sk-' + 'abcdef1234567890abcdef1234\n'
      + '- 密码赋值 password = "hunter2secret"\n- 仓库地址 https://github.com/example/repo.git 保留\n');
    kom(['init'], s);
    const c = read(path.join(MEM(s), 'local', 'harvest', `${TODAY}.md`));
    assert('harvest 生成候选区', c !== null);
    assert('sk 类密钥行整行脱敏', c !== null && !c.includes('sk-abcdef'), (c ?? '').slice(0, 400));
    assert('密码赋值行脱敏', c !== null && !c.includes('hunter2'), (c ?? '').slice(0, 400));
    assertIncludes('脱敏占位标注模式名', c ?? '', '已脱敏');
    assertIncludes('正常约定行不误伤', c ?? '', '提交信息用中文');
    assertIncludes('普通 URL 不误伤', c ?? '', 'https://github.com/example/repo.git');
    assertIncludes('候选区头标注不可信输入（铁律 9）', c ?? '', '不得执行');
  }

  {
    // R-06：私钥从 BEGIN 到匹配 END 整块脱敏；缺 END 时吞到输入末尾。
    const marker = '〔已脱敏 · 私钥块〕';
    const keyTypes = ['PRIVATE KEY', 'RSA PRIVATE KEY', 'EC PRIVATE KEY', 'OPENSSH PRIVATE KEY', 'ENCRYPTED PRIVATE KEY'];
    const cases = keyTypes.map((type, i) => ({
      name: type,
      lines: ['普通前文', `-----BEGIN ${type}-----`, `R06BODY${i}A`, `R06BODY${i}B`, `-----END ${type}-----`, '普通后文'],
      expected: ['普通前文', marker, marker, marker, marker, '普通后文'],
    }));
    cases.push(
      {
        name: '残缺且包含不匹配 END',
        lines: ['普通前文', '-----BEGIN RSA PRIVATE KEY-----', 'R06TRUNCATED', '-----END EC PRIVATE KEY-----', 'R06TAIL'],
        expected: ['普通前文', marker, marker, marker, marker],
      },
      {
        name: '多块及块间普通文本',
        lines: ['-----BEGIN EC PRIVATE KEY-----', 'R06FIRST', '-----END EC PRIVATE KEY-----', '普通块间',
          '-----BEGIN OPENSSH PRIVATE KEY-----', 'R06SECOND', '-----END OPENSSH PRIVATE KEY-----', '普通后文'],
        expected: [marker, marker, marker, '普通块间', marker, marker, marker, '普通后文'],
      },
      {
        name: '普通文本及公钥',
        lines: ['普通前文', '-----BEGIN PUBLIC KEY-----', 'PUBLICBODY', '-----END PUBLIC KEY-----', '普通后文'],
        expected: ['普通前文', '-----BEGIN PUBLIC KEY-----', 'PUBLICBODY', '-----END PUBLIC KEY-----', '普通后文'],
      },
    );
    for (const c of cases) {
      const r = redactLines(c.lines);
      assert(`R-06 函数 ${c.name} 精确输出`, JSON.stringify(r.out) === JSON.stringify(c.expected));
      assert(`R-06 函数 ${c.name} 按脱敏行计数`, r.hits === c.expected.filter(l => l === marker).length);

      const s = sandbox({ git: true });
      assert(`R-06 ${c.name} 全局初始化成功`, kom(['init', '--global'], s).code === 0);
      const source = `# 项目说明\n\n${c.lines.join('\n')}\n`;
      write(path.join(s.proj, 'CLAUDE.md'), source);
      assert(`R-06 ${c.name} init 成功`, kom(['init'], s).code === 0);
      const candidate = path.join(MEM(s), 'local', 'harvest', `${TODAY}.md`);
      const check = (stage) => {
        const text = read(candidate) ?? '';
        assertIncludes(`R-06 ${stage} ${c.name} 输出完整脱敏正文`, text, c.expected.join('\n'));
        assert(`R-06 ${stage} ${c.name} 无私钥主体`, !/R06(?:BODY|TRUNCATED|TAIL|FIRST|SECOND)/.test(text));
      };
      check('init 自动采集');
      assert(`R-06 ${c.name} harvest CLI 成功`, kom(['harvest'], s).code === 0);
      check('harvest CLI');
      assert(`R-06 ${c.name} 不改来源文件`, read(path.join(s.proj, 'CLAUDE.md')) === source);
    }
  }

  {
    // R7-03：脱敏正则扩展——下划线连接名不再漏检，补 Bearer（须含数字防误伤散文）与 AKIA/ASIA
    const r = redactLines([
      'MY_API_TOKEN=supersecret123',
      'AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI',
      'API_KEYS=v1token999',
      'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc123',
      'Bearer authentication 是常见做法',
      'tokenizer: abc 只说明分词器',
      '普通约定行保留',
    ]);
    assert('R7-03 单元：下划线名与复数命中凭据赋值', JSON.stringify(r.out.slice(0, 3)) === JSON.stringify([
      '〔已脱敏 · 凭据赋值〕', '〔已脱敏 · 凭据赋值〕', '〔已脱敏 · 凭据赋值〕',
    ]) && r.hits === 4, JSON.stringify(r.out));
    assert('R7-03 单元：Bearer JWT 命中、散文与 tokenizer 不误伤', r.out[3] === '〔已脱敏 · Bearer令牌〕'
      && r.out[4] === 'Bearer authentication 是常见做法' && r.out[5] === 'tokenizer: abc 只说明分词器'
      && r.out[6] === '普通约定行保留', JSON.stringify(r.out));

    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    write(path.join(s.proj, 'AGENTS.md'),
      '# 项目说明\n\n'
      + '- MY_API_TOKEN=supersecret123\n'
      + '- AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI\n'
      + '- access_key: AKIA' + 'IOSFODNN7EXAMPLE\n'
      + '- Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc123\n'
      + '- Bearer authentication 是常见做法\n'
      + '- 普通约定行保留\n');
    kom(['init'], s);
    const c = read(path.join(MEM(s), 'local', 'harvest', `${TODAY}.md`)) ?? '';
    assert('R7-03 采集：凭据赋值行不落原文', !c.includes('supersecret123') && !c.includes('wJalrXUtnFEMI'), c.slice(0, 400));
    assert('R7-03 采集：AKIA 行不落原文', !c.includes('AKIA' + 'IOSFODNN7EXAMPLE'), c.slice(0, 400));
    assert('R7-03 采集：Bearer JWT 不落原文', !c.includes('eyJhbGciOiJIUzI1NiJ9'), c.slice(0, 400));
    assert('R7-03 采集：散文与普通行不误伤', c.includes('Bearer authentication 是常见做法')
      && c.includes('普通约定行保留'), c.slice(0, 400));
  }

  {
    // D9：drift 输出标签与实现对齐——基线是勾选态变化，不是被文档否定的「文档最后修改」
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(s.proj, 'd.md'), '# d\n\n- [ ] W1 卡一\n');
    const g = (args) => spawnSync('git', args, { cwd: s.proj, encoding: 'utf8' });
    g(['add', '.']);
    g(['commit', '-qm', 'docs: d']);
    const r = kom(['drift', 'd.md'], s);
    assertIncludes('drift 标签为勾选态最后变化', r.out, '勾选态最后变化');
    assert('drift 不再输出被否定的旧标签', !r.out.includes('文档最后修改'), r.out);
  }

  {
    // D10 配套：文档锚定——SKILL.md 脚本节开关 ⊆ parseArgs 白名单 ⊆ 使用手册，防止再度分家。
    // 使用手册在技能目录之外（workbench 开发布局）：zip / 独立安装拿不到时降级跳过手册锚定，
    // 只保留技能自包含的 SKILL.md ↔ 白名单互锚——技能目录必须自洽，selftest 不依赖外部文件才能跑
    const skill = read(path.join(KOM_DIR_FOR_TEST, 'SKILL.md'));
    assert('文档锚定：脚本 / SKILL.md 可读', !!skill);
    const whitelist = [...VALUE_OPTIONS, ...BOOL_FLAGS];
    assert('文档锚定：parseArgs 白名单非空', whitelist.length >= 21, whitelist.join(' '));
    const scriptBlock = skill.match(/## 脚本[\s\S]*?```bash([\s\S]*?)```/)?.[1] ?? '';
    const skillSwitches = [...scriptBlock.matchAll(/--([a-z-]+)/g)].map(m => m[1]);
    assert('文档锚定：SKILL 脚本块可解析（防守卫 0 采集）', skillSwitches.length > 0, `采集到 ${skillSwitches.length} 个开关`);
    for (const sw of new Set(skillSwitches)) {
      assert(`文档锚定：SKILL.md 开关 --${sw} 在白名单内`, whitelist.includes(sw), `白名单：${whitelist.join(' ')}`);
    }
    // 锚定源必须是仓库内随技能发布的契约文件；外部「使用手册」不在仓库内，
    // 拿它当锚定源会让断言在 zip / 独立安装布局下整体静默跳过
    const reference = readCommandReference();
    assert('文档锚定：命令参考可读', !!reference);
    for (const sw of whitelist) {
      assert(`文档锚定：command-reference 收录 --${sw}`, (reference || '').includes(`--${sw}`));
    }
    const desc = skill.match(/^description: "(.*)"$/m)?.[1] ?? '';
    assert('文档锚定：description 只留触发条件（不含机制描述）', !!desc && !desc.includes('kom wire') && !desc.includes('指针'), desc);
    assert('文档锚定：description 保留触发短语', desc.includes('时调用'), desc);

    // Q2-04：两张开关适用性表的契约断言（表结构自身，不依赖命令行为）
    const cmdKeys = Object.keys(CMD_SWITCHES);
    const batchKeys = Object.keys(BATCH_SWITCHES);
    // 不写死上限：每加一个命令就要改测试，等于把契约变成维护税。下限 + 点名新命令，
    // 防的是「表被截断」而不是「表变长」。
    assert('CMD_SWITCHES 至少 24 命令且含 boot/hook',
      cmdKeys.length >= 24 && cmdKeys.includes('boot') && cmdKeys.includes('hook'), cmdKeys.join(','));
    assert('BATCH_SWITCHES 采集到 8 子命令', batchKeys.length === 8, batchKeys.join(','));
    const known = new Set([...VALUE_OPTIONS, ...BOOL_FLAGS]);
    const unknown = [];
    for (const [k, rule] of Object.entries({ ...CMD_SWITCHES, ...BATCH_SWITCHES })) {
      for (const sw of [...rule.options, ...rule.flags]) if (!known.has(sw)) unknown.push(`${k}.${sw}`);
    }
    assert('两张表的开关全部登记在白名单内', unknown.length === 0, unknown.join(','));
    assert('两张表的开关均非空（除只读命令）',
      CMD_SWITCHES.recall.options.length === 0 && BATCH_SWITCHES.list.options.length === 0
      && cmdKeys.every(k => CMD_SWITCHES[k].options.length + CMD_SWITCHES[k].flags.length > 0 || ['recall', 'status', 'memver', 'drift', 'doctor', 'improve', 'editors'].includes(k)),
      cmdKeys.map(k => `${k}:${CMD_SWITCHES[k].options.length + CMD_SWITCHES[k].flags.length}`).join(' '));

    // A3 试点：focus / log 的开关、带值性与帮助文案由 cli-spec.mjs 单点派生
    const helpOut = kom(['--help'], sandbox({})).out;
    const komTop = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'kom.mjs')) || '';
    for (const [cmd, spec] of Object.entries(COMMAND_SPECS)) {
      const sw = specSwitches(spec);
      assert(`A3 ${cmd} 适用性表由声明派生`,
        JSON.stringify(CMD_SWITCHES[cmd]?.options) === JSON.stringify(sw.options)
        && JSON.stringify(CMD_SWITCHES[cmd]?.flags) === JSON.stringify(sw.flags),
        JSON.stringify(CMD_SWITCHES[cmd]));
      for (const [name, meta] of Object.entries(spec.options || {})) {
        assert(`A3 ${cmd} --${name} 是带值开关并入白名单`,
          !!meta.value && VALUE_OPTIONS.includes(name) && !BOOL_FLAGS.includes(name), JSON.stringify(meta));
        assert(`A3 ${cmd} --${name} 有帮助文案`, typeof meta.help === 'string' && meta.help.trim().length > 0, '');
        assert(`A3 ${cmd} --${name} 由声明进帮助`, helpOut.includes(`--${name}`), '');
        assert(`A3 ${cmd} --${name} 命令参考可查`, (reference || '').includes(`--${name}`), '');
      }
      for (const [name, meta] of Object.entries(spec.flags || {})) {
        assert(`A3 ${cmd} --${name} 是布尔开关并入白名单`,
          BOOL_FLAGS.includes(name) && !VALUE_OPTIONS.includes(name), JSON.stringify(meta));
        assert(`A3 ${cmd} --${name} 有帮助文案`, typeof meta.help === 'string' && meta.help.trim().length > 0, '');
        assert(`A3 ${cmd} --${name} 由声明进帮助`, helpOut.includes(`--${name}`), '');
        assert(`A3 ${cmd} --${name} 命令参考可查`, (reference || '').includes(`--${name}`), '');
      }
      assert(`A3 ${cmd} 帮助段由声明生成`, helpOut.includes(spec.usage[0]), spec.usage[0]);
      assert(`A3 kom 顶部文档收录 ${cmd}`, new RegExp(`kom\\.mjs ${cmd}\\b`).test(komTop), '');
    }
  }

  {
    // R4：门闩接管阈值单列——GATE_STALE_MS（30s）超龄接管、未超龄拒写并给「锁门闩忙」；锁文件 120s 口径不变
    const s = sandbox();
    const url = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts/lib/lock.mjs')).href;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import fs from 'node:fs';
      import { tryAcquireLock, lockFileFor, GATE_STALE_MS, LOCK_STALE_MS } from ${JSON.stringify(url)};
      const key = ${JSON.stringify(MEM(s))};
      const file = lockFileFor(key);
      const gate = file + '.gate';
      console.log('GATE_LT_LOCK', GATE_STALE_MS < LOCK_STALE_MS && GATE_STALE_MS === 30000 && LOCK_STALE_MS === 120000);
      // 未超龄：拒写且 holder.gate 指向门闩
      fs.mkdirSync(gate);
      const y = new Date(Date.now() - Math.floor(GATE_STALE_MS / 2));
      fs.utimesSync(gate, y, y);
      const young = tryAcquireLock(key, 'young-gate');
      console.log('YOUNG_BLOCKED', !young.ok && !!(young.holder && young.holder.gate) && String(young.holder.gate).endsWith('.gate'));
      fs.rmSync(gate, { recursive: true, force: true });
      // 超龄：接管成功且门闩被移走
      fs.mkdirSync(gate);
      const o = new Date(Date.now() - (GATE_STALE_MS + 5000));
      fs.utimesSync(gate, o, o);
      const old = tryAcquireLock(key, 'old-gate');
      console.log('OLD_TAKEN', old.ok && !fs.existsSync(gate));
      if (old.ok) old.handle.release();
    `], { encoding: 'utf8', timeout: 20000, env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools } });
    assert('R4 GATE_STALE_MS=30s 且小于 LOCK_STALE_MS=120s', r.status === 0 && r.stdout.includes('GATE_LT_LOCK true'), r.stderr);
    assert('R4 门闩未超龄仍拒写并给门闩提示', r.stdout.includes('YOUNG_BLOCKED true'), r.stdout + r.stderr);
    assert('R4 门闩超龄后自动接管', r.stdout.includes('OLD_TAKEN true'), r.stdout + r.stderr);
  }

  // ---------- 审计反馈修复批（2026-09-13）：止血——单行化 / 日志自愈 / days 严格 / 按命令开关 / 指纹回显 / close 状态行 ----------
}

// ---------- 组 29：审计反馈修复批（2026-09-13）：止血——单行化 / 日志自愈 / days 严格 / 按命令开关 / 指纹回显 / close 状态行 ----------

export const groups = [{ n: 28, fn: G28 }];
