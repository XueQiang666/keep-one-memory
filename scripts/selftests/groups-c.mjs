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
import {
  KOM, KOM_DIR_FOR_TEST, ROOT, stats, TODAY, DAYS_AGO, assert, assertIncludes, group,
  sandbox, kom, MEM, read, write, scriptSource, claudeMd, declarationSandbox,
  editorFiles, TIDY_BATON, tidySandbox, pad2, fmt, elapsedSecs,
} from '../selftest-harness.mjs';

// ---------- 组 28：审计修复批：参数白名单 / focus 不蒸发内容 / MEMVER 排除 local/ / gitignore 创建 / harvest 脱敏 / drift 标签 / 文档锚定 ----------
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
    const r = kom(['focus', '新焦点'], s2);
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
    const r3 = kom(['focus', '无下一步分区'], s3);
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
    const lf = read(p);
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
      '# 项目说明\n\n- 正常约定行：提交信息用中文\n- API key：sk-abcdef1234567890abcdef1234\n'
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
      + '- access_key: AKIAIOSFODNN7EXAMPLE\n'
      + '- Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc123\n'
      + '- Bearer authentication 是常见做法\n'
      + '- 普通约定行保留\n');
    kom(['init'], s);
    const c = read(path.join(MEM(s), 'local', 'harvest', `${TODAY}.md`)) ?? '';
    assert('R7-03 采集：凭据赋值行不落原文', !c.includes('supersecret123') && !c.includes('wJalrXUtnFEMI'), c.slice(0, 400));
    assert('R7-03 采集：AKIA 行不落原文', !c.includes('AKIAIOSFODNN7EXAMPLE'), c.slice(0, 400));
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
    const komSrc = scriptSource();
    const skill = read(path.join(KOM_DIR_FOR_TEST, 'SKILL.md'));
    assert('文档锚定：脚本 / SKILL.md 可读', !!komSrc && !!skill);
    const vo = komSrc.match(/const VALUE_OPTIONS = \[([^\]]+)\]/)?.[1]?.match(/'([^']+)'/g)?.map(x => x.slice(1, -1)) ?? [];
    const bf = komSrc.match(/const BOOL_FLAGS = \[([^\]]+)\]/)?.[1]?.match(/'([^']+)'/g)?.map(x => x.slice(1, -1)) ?? [];
    const whitelist = [...vo, ...bf];
    assert('文档锚定：parseArgs 白名单非空', whitelist.length >= 21, whitelist.join(' '));
    const scriptBlock = skill.match(/## 脚本[\s\S]*?```bash([\s\S]*?)```/)?.[1] ?? '';
    const skillSwitches = [...scriptBlock.matchAll(/--([a-z-]+)/g)].map(m => m[1]);
    assert('文档锚定：SKILL 脚本块可解析（防守卫 0 采集）', skillSwitches.length > 0, `采集到 ${skillSwitches.length} 个开关`);
    for (const sw of new Set(skillSwitches)) {
      assert(`文档锚定：SKILL.md 开关 --${sw} 在白名单内`, whitelist.includes(sw), `白名单：${whitelist.join(' ')}`);
    }
    // 锚定源必须是仓库内随技能发布的契约文件；外部「使用手册」不在仓库内，
    // 拿它当锚定源会让断言在 zip / 独立安装布局下整体静默跳过
    const reference = read(path.join(KOM_DIR_FOR_TEST, 'references', 'command-reference.md'));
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
      && cmdKeys.every(k => CMD_SWITCHES[k].options.length + CMD_SWITCHES[k].flags.length > 0 || ['recall', 'status', 'memver', 'drift', 'doctor', 'improve'].includes(k)),
      cmdKeys.map(k => `${k}:${CMD_SWITCHES[k].options.length + CMD_SWITCHES[k].flags.length}`).join(' '));
  }

  // ---------- 审计反馈修复批（2026-09-13）：止血——单行化 / 日志自愈 / days 严格 / 按命令开关 / 指纹回显 / close 状态行 ----------
}

// ---------- 组 29：审计反馈修复批（2026-09-13）：止血——单行化 / 日志自愈 / days 严格 / 按命令开关 / 指纹回显 / close 状态行 ----------
function G29() {
  group('审计反馈修复批（2026-09-13）：止血——单行化 / 日志自愈 / days 严格 / 按命令开关 / 指纹回显 / close 状态行');

  {
    // 反馈#1：焦点与日志摘要单行化——内嵌换行不再破坏「一行一条」的机械不变量
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const r = kom(['focus', '第一行\n第二行'], s);
    assert('焦点内嵌换行仍写入成功', r.code === 0, r.err);
    const focusBody = read(path.join(MEM(s), 'open-loops.md'))
      .split(/^##\s*当前焦点.*$/m)[1]?.split(/^##\s/m)[0] ?? '';
    assert('焦点压成单行（两段文本同一行）', (focusBody.match(/^- \[ \].*$/gm) || []).length === 1
      && focusBody.includes('第一行') && focusBody.includes('第二行'), JSON.stringify(focusBody));
    const r2 = kom(['log', '摘要甲\n摘要乙'], s);
    assert('日志摘要内嵌换行写入成功', r2.code === 0, r2.err);
    const doneBody = read(path.join(MEM(s), 'log', `${TODAY}.md`)).split('## 完成')[1].split('## ')[0];
    assert('日志摘要压成单行', /摘要甲 摘要乙/.test(doneBody), JSON.stringify(doneBody));
  }

  {
    // 卡描述与残留同样单行化
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['batch', 'new', 'OL'], s);
    kom(['batch', 'add', 'C1', '描述甲\n描述乙'], s);
    const bfile = () => fs.readdirSync(path.join(MEM(s), 'batches')).find(f => f.endsWith('-OL.md'));
    let content = read(path.join(MEM(s), 'batches', bfile()));
    assert('卡描述压成单行', /^- \[ \] C1 描述甲 描述乙$/m.test(content), JSON.stringify(content));
    kom(['batch', 'residue', 'C1', '残留甲\n残留乙'], s);
    content = read(path.join(MEM(s), 'batches', bfile()));
    assert('残留压成单行', content.includes('- C1：残留甲 残留乙'), JSON.stringify(content));
  }

  {
    // 反馈#4：日志分区标题被手工删坏后自愈补回，不再让此后所有写入永久失败。
    // 直改记忆文件后按缺省对账纪律先 recall 刷新指纹，再走 kom 写
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['log', '第一条'], s);
    const f = path.join(MEM(s), 'log', `${TODAY}.md`);
    write(f, read(f).replace('## 结论 / 踩坑\n', ''));
    kom(['recall'], s);
    const r = kom(['log', '踩坑自愈', '--note'], s);
    assert('缺中间分区时 log 自愈成功', r.code === 0, r.out + r.err);
    assertIncludes('自愈有显式告警', r.out + r.err, '已补回');
    let daily = read(f);
    assertIncludes('自愈补回分区标题', daily, '## 结论 / 踩坑');
    assertIncludes('自愈后条目落位', daily, '踩坑自愈');
    assert('自愈不丢原有分区', daily.includes('## 完成') && daily.includes('## 未竟'));
    write(f, read(f).replace('## 未竟（同步到 open-loops）\n', ''));
    kom(['recall'], s);
    const r2 = kom(['log', '未竟自愈', '--open'], s);
    assert('文末分区删除同样自愈', r2.code === 0 && read(f).includes('未竟自愈'), r2.out + r2.err);
  }

  {
    // 反馈#5a：--days 严格解析——非正整数拒收，不再静默回退 7
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    assert('harvest --days abc 拒收', kom(['harvest', '--days', 'abc'], s).code === 1);
    assert('harvest --days 0 拒收', kom(['harvest', '--days', '0'], s).code === 1);
    assertIncludes('--days 报错回显原值', kom(['harvest', '--days', 'abc'], s).out
      + kom(['harvest', '--days', 'abc'], s).err, 'abc');
    assert('harvest --days 14 正常', kom(['harvest', '--days', '14'], s).code === 0);
  }

  {
    // 反馈#5b：开关按命令校验适用性——指错命令不再被静默接受后忽略
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    assert('recall --days 拒收', kom(['recall', '--days', '5'], s).code === 1);
    assert('focus --note 拒收', kom(['focus', 'X', '--note'], s).code === 1);
    assert('status --if-ver 拒收', kom(['status', '--if-ver', 'deadbeef'], s).code === 1);
    assert('harvest --force 拒收', kom(['harvest', '--force'], s).code === 1);
    assertIncludes('按命令报错点名不适用的开关', kom(['focus', 'X', '--note'], s).out
      + kom(['focus', 'X', '--note'], s).err, '不适用于');
    assert('合法组合不受影响：log --note --focus', kom(['log', '正常', '--note', '--focus', '焦点X'], s).code === 0);
    assert('batch list 无开关可用：--if-ver 也拒收', kom(['batch', 'list', '--if-ver', 'x'], s).code === 1);
    assert('batch 子命令细分：residue --clear 仍合法', kom(['batch', 'new', 'SW'], s).code === 0
      && kom(['batch', 'residue', 'K1', 'x', '--clear'], s).code === 0);
    assert('batch 子命令细分：new 带 residue 拒收', kom(['batch', 'new', 'SW2', '--residue', 'x'], s).code === 1);
    const r5 = kom(['log', 'x', '--note=true'], s);
    assert('布尔开关等号取值拒收（防静默错路由）', r5.code === 1 && (r5.out + r5.err).includes('不接受取值'), r5.out + r5.err);
    assert('布尔开关裸形式不受影响', kom(['log', '普通一条', '--note'], s).code === 0);
    assert('取值开关等号形式不受影响', kom(['log', '等号焦点', '--focus=等号Y'], s).code === 0);
  }

  {
    // 反馈#7：写入成功回显新 MEMVER——链式写免折返 memver
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const rf = kom(['focus', '回显焦点'], s);
    const echoed = rf.out.match(/MEMVER ([0-9a-f]{8})/)?.[1];
    assert('focus 回显新指纹', !!echoed, rf.out);
    assert('回显指纹与 memver 一致', echoed === kom(['memver'], s).out.match(/MEMVER ([0-9a-f]{8})/)?.[1]);
    const rl = kom(['log', '回显日志'], s);
    assert('log（不带 --focus）回显新指纹', /MEMVER ([0-9a-f]{8})/.test(rl.out), rl.out);
    const rlf = kom(['log', '带焦点', '--focus', '焦点回显'], s);
    assert('log --focus 由 setFocus 回显指纹', /MEMVER ([0-9a-f]{8})/.test(rlf.out), rlf.out);
    const rr = kom(['release', '0.0.1'], s);
    assert('release 回显新指纹', /MEMVER ([0-9a-f]{8})/.test(rr.out), rr.out);
    kom(['batch', 'close', '--force'], s); // release 批次收尾，给下一条 batch new 让路
    const rb = kom(['batch', 'new', 'ECHO'], s);
    assert('batch new 回显新指纹', /MEMVER ([0-9a-f]{8})/.test(rb.out), rb.out);
  }

  {
    // close 落笔状态行：文件头「状态：进行中」改为「已关闭（日期）」——跨机器认领的判据
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['batch', 'new', 'ST'], s);
    const bf = () => fs.readdirSync(path.join(MEM(s), 'batches')).find(f => f.endsWith('-ST.md'));
    assertIncludes('新建批次头部为进行中', read(path.join(MEM(s), 'batches', bf())), '状态：进行中');
    kom(['batch', 'close'], s);
    const closed = read(path.join(MEM(s), 'batches', bf()));
    assertIncludes('close 后状态行落笔为已关闭', closed, `状态：已关闭（${TODAY}）`);
    assert('close 后不再有进行中标记', !closed.includes('状态：进行中'));
  }

  // ---------- 审计反馈修复批（2026-09-13）：接力——跨机器批次认领 / adopt / 孤儿体检 ----------
}

// ---------- 组 30：审计反馈修复批（2026-09-13）：接力——跨机器批次认领 / adopt / 孤儿体检 ----------
function G30() {
  group('审计反馈修复批（2026-09-13）：接力——跨机器批次认领 / adopt / 孤儿体检');

  {
    // 反馈#2：.current 缺失时自动认领唯一在途批次；clone 后直接开新批次会被拦住（防孤儿化）
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const bDir = path.join(MEM(s), 'batches');
    write(path.join(bDir, '2026-09-01-远端批次.md'),
      '# 批次：远端批次\n\n> 开始：2026-09-01 · 状态：进行中\n> 权威文档：doc/x.md\n\n## 卡片\n\n- [ ] W1 卡一\n');
    const r = kom(['batch', 'list'], s);
    assert('唯一在途批次自动认领', r.code === 0, r.out + r.err);
    assertIncludes('认领有显式提示', r.out + r.err, '自动认领');
    assertIncludes('认领后 list 显示该批次', r.out, '远端批次');
    assert('.current 已重建', read(path.join(bDir, '.current'))?.trim() === '2026-09-01-远端批次.md');
    const rn = kom(['batch', 'new', '另一个'], s);
    assert('认领后 batch new 被拒（先收尾在途批次）', rn.code === 1, rn.out + rn.err);
    // 已关闭批次（状态行已落笔）不触发认领
    const s3 = sandbox({ git: true });
    kom(['init', '--global'], s3);
    kom(['init'], s3);
    kom(['batch', 'new', 'CLOSED'], s3);
    kom(['batch', 'close'], s3);
    const rc = kom(['batch', 'list'], s3);
    assert('已关闭批次不误认领', rc.code === 1 && !rc.out.includes('CLOSED'), rc.out + rc.err);
  }

  {
    // 反馈#2：多个批次都自称在途 → 不猜，报错列候选；batch adopt 人工指定
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const bDir = path.join(MEM(s), 'batches');
    write(path.join(bDir, 'a.md'), '# 批次：甲\n\n> 开始：2026-09-01 · 状态：进行中\n\n## 卡片\n');
    write(path.join(bDir, 'b.md'), '# 批次：乙\n\n> 开始：2026-09-02 · 状态：进行中\n\n## 卡片\n');
    const r2 = kom(['batch', 'list'], s);
    assert('多个在途批次退出码 1 不猜', r2.code === 1, r2.out + r2.err);
    assertIncludes('点名全部候选', r2.out + r2.err, 'a.md');
    assertIncludes('给出 adopt 指引', r2.out + r2.err, 'batch adopt');
    assert('adopt 指定认领成功', kom(['batch', 'adopt', 'b.md'], s).code === 0);
    assert('adopt 后 .current 指向 b', read(path.join(bDir, '.current'))?.trim() === 'b.md');
    assertIncludes('adopt 后 list 正常', kom(['batch', 'list'], s).out, '乙');
    assert('adopt 在指针有效时拒收（防误清当前批次）', kom(['batch', 'adopt', 'a.md'], s).code === 1);
    write(path.join(bDir, 'c.md'), '# 批次：丙\n\n> 开始：2026-09-01 · 状态：已关闭（2026-09-02）\n\n## 卡片\n');
    assert('adopt 已关闭批次被拒', kom(['batch', 'adopt', 'c.md'], s).code === 1);
    assert('adopt 不存在的文件被拒', kom(['batch', 'adopt', 'nope.md'], s).code === 1);
    assert('adopt 缺参数给用法', kom(['batch', 'adopt'], s).code === 1);
  }

  {
    // status / doctor 批次接力体检：单孤儿提示待认领，多孤儿报问题，认领后恢复干净
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const bDir = path.join(MEM(s), 'batches');
    write(path.join(bDir, 'one.md'), '# 批次：一\n\n> 开始：2026-09-01 · 状态：进行中\n\n## 卡片\n');
    assertIncludes('status 单孤儿提示待认领', kom(['status'], s).out, '待认领');
    const d1 = kom(['doctor'], s);
    assert('doctor 单孤儿不算问题只提示', d1.code === 0 && d1.out.includes('待认领'), d1.out);
    write(path.join(bDir, 'two.md'), '# 批次：二\n\n> 开始：2026-09-02 · 状态：进行中\n\n## 卡片\n');
    assertIncludes('status 多孤儿告警', kom(['status'], s).out, '自称「进行中」');
    const d2 = kom(['doctor'], s);
    assert('doctor 多孤儿报问题退出码 1', d2.code === 1 && d2.out.includes('自称「进行中」'), d2.out);
    kom(['batch', 'adopt', 'one.md'], s);
    assert('adopt 后 doctor 不再报批次问题', kom(['doctor'], s).code === 0);
  }

  // ---------- 审计反馈修复批（2026-09-13）：去污——doctor 全目录比对 / 指针路径 / 完成态归档改道 / 堆积提示 ----------
}

// ---------- 组 31：审计反馈修复批（2026-09-13）：去污——doctor 全目录比对 / 指针路径 / 完成态归档改道 / 堆积提示 ----------
function G31() {
  group('审计反馈修复批（2026-09-13）：去污——doctor 全目录比对 / 指针路径 / 完成态归档改道 / 堆积提示');

  {
    // 反馈#6①：doctor 整目录清单比对——SKILL.md / references 漂移也能测到；一致拷贝不误报
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const copyDir = path.join(s.tools, '.workbuddy', 'skills', 'keep-one-memory');
    fs.cpSync(KOM_DIR_FOR_TEST, copyDir, { recursive: true });
    assert('doctor 一致的完整拷贝不报问题', kom(['doctor'], s).code === 0);
    write(path.join(copyDir, 'SKILL.md'), `${read(path.join(copyDir, 'SKILL.md'))}\n被改动的一行\n`);
    const r = kom(['doctor'], s);
    assert('doctor 测到 SKILL.md 漂移退出码 1', r.code === 1, r.out);
    assertIncludes('doctor 点名漂移文件', r.out, 'SKILL.md');
    assertIncludes('doctor 保持过期拷贝话术', r.out, '普通拷贝且已过期');
  }

  {
    // D-01：交付物清单之外的 docs/README/.git 不参与比对；交付物本身仍须被检出
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const copyDir = path.join(s.tools, '.workbuddy', 'skills', 'keep-one-memory');
    fs.cpSync(KOM_DIR_FOR_TEST, copyDir, { recursive: true });
    for (const rel of ['docs', 'README.md', 'README.en.md', '.gitignore']) {
      fs.rmSync(path.join(copyDir, rel), { recursive: true, force: true });
    }
    const r = kom(['doctor'], s);
    assert('doctor 忽略 docs/README 等非交付物', r.code === 0, r.out + r.err);
    write(path.join(copyDir, 'references', 'command-reference.md'),
      `${read(path.join(copyDir, 'references', 'command-reference.md')) || ''}\nDRIFT\n`);
    const r2 = kom(['doctor'], s);
    assert('doctor 仍能测到 references 漂移', r2.code === 1, r2.out);
    assertIncludes('doctor 点名漂移的 references', r2.out, 'references/command-reference.md');
  }

  {
    // 反馈#6②：指针块里写死的本机脚本绝对路径失效（换机/移库）被点名
    const s = sandbox({ git: true });
    editorFiles(s);
    kom(['init', '--global'], s);
    kom(['init'], s);
    assert('路径有效时 doctor 干净', kom(['doctor'], s).code === 0);
    write(path.join(s.tools, '.codex', 'AGENTS.md'),
      '# AGENTS.md\n\n<!-- keep-one-memory:start -->\n- 每次会话开始，先读全局记忆\n'
      + '- 有 Node 时先跑一次 `node /gone/path/kom.mjs recall`：开场恢复\n<!-- keep-one-memory:end -->\n');
    const r2 = kom(['doctor'], s);
    assert('doctor 点名失效脚本路径', r2.code === 1 && r2.out.includes('/gone/path/kom.mjs'), r2.out);
    assertIncludes('失效路径给重跑 wire 指引', r2.out, '重跑 kom wire');
  }

  {
    // 指针路径带空格不被截断：完整路径可见，且按「旧副本」而非「失效」报告（C-01）
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const spaced = path.join(s.dir, 'has space', 'kom.mjs');
    write(spaced, '// fake kom');
    write(path.join(s.tools, '.codex', 'AGENTS.md'),
      '# AGENTS.md\n\n<!-- keep-one-memory:start -->\n- 每次会话开始，先读全局记忆\n'
      + `- 有 Node 时先跑一次 \`node ${spaced} recall\`：开场恢复\n<!-- keep-one-memory:end -->\n`);
    const r = kom(['doctor'], s);
    assert('带空格的旧副本路径完整可见且判为旧副本',
      r.code === 1 && r.out.includes(spaced) && r.out.includes('旧副本') && !r.out.includes('已失效'), r.out);
  }

  {
    // 反馈#9 + B77：完成态只看复选框契约——正文含 ✅ 的 `- [ ]` 快照仍是未竟，
    // 换防照旧进「下一步」；只有 `- [x]` 才改道当日 log「完成」。连续两次换防不重复同一快照。
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'open-loops.md'),
      '# 未竟事项\n\n## 当前焦点\n\n- [ ] 批次RX：W9 ✅(0.1.0，排期回写待补) → 下一步 W10 卡十\n\n## 下一步\n\n1. 旧计划\n');
    const r = kom(['focus', '手工新焦点'], s);
    assert('含 ✅ 快照的换焦点成功', r.code === 0, r.err);
    const nextBody = read(path.join(MEM(s), 'open-loops.md'))
      .split(/^##\s*下一步.*$/m)[1]?.split(/^##\s/m)[0] ?? '';
    assert('B77 正文含 ✅ 但未勾的焦点进「下一步」', nextBody.includes('W9 ✅'), nextBody);
    const daily = read(path.join(MEM(s), 'log', `${TODAY}.md`)) || '';
    assert('B77 未勾焦点不写 log「完成」', !daily.includes('（接自焦点·已完成）'), daily);
    assert('B77 快照内容整体保留', nextBody.includes('W10 卡十'));

    // 连续换防：第二次换防不把已在「下一步」的快照再搬一份
    const r2 = kom(['focus', '再换一次焦点'], s);
    assert('B77 第二次换防成功', r2.code === 0, r2.err);
    const r2next = read(path.join(MEM(s), 'open-loops.md'))
      .split(/^##\s*下一步.*$/m)[1]?.split(/^##\s/m)[0] ?? '';
    assert('B77 连续换防不重复同一快照', (r2next.match(/W9 ✅/g) || []).length === 1, r2next);

    // 混合场景：未竟项照旧进「下一步」，完成态（勾行）进 log
    const s2 = sandbox({ git: true });
    kom(['init', '--global'], s2);
    kom(['init'], s2);
    write(path.join(MEM(s2), 'open-loops.md'),
      '# 未竟事项\n\n## 当前焦点\n\n- [ ] 在途任务\n- [x] 已完成事项\n\n## 下一步\n');
    kom(['focus', '混合换焦点'], s2);
    const next2 = read(path.join(MEM(s2), 'open-loops.md'))
      .split(/^##\s*下一步.*$/m)[1]?.split(/^##\s/m)[0] ?? '';
    assertIncludes('未竟项仍进「下一步」', next2, '在途任务');
    assert('完成项不进「下一步」', !next2.includes('已完成事项'), next2);
    assertIncludes('完成项进当日 log', read(path.join(MEM(s2), 'log', `${TODAY}.md`)), '已完成事项');
  }

  {
    // R-04：替换序列必须按字面保存，重跑不能嵌套旧块。
    const s = sandbox();
    s.home = path.join(s.dir, "home $& $' $`");
    editorFiles(s);
    kom(['init', '--global'], s);
    const pref = "- 2026-11-13 · 保留 $& 与 $' 的字面值";
    write(path.join(s.home, 'profile.md'), `# 用户\n\n## 沟通与协作\n\n${pref}\n`);
    fs.rmSync(path.join(s.home, 'pref-baseline.json'), { force: true });
    kom(['wire'], s);
    const file = claudeMd(s);
    const first = read(file);
    const r = kom(['wire'], s);
    const second = read(file);
    assert('R04 重跑 wire 成功且逐字幂等', r.code === 0 && first === second, r.out + r.err);
    assertIncludes('R04 全局路径逐字保留', second, s.home.split(path.sep).join('/'));
    assertIncludes('R04 内联偏好逐字保留', second, pref.slice(2));
    assert('R04 只有唯一标记对', second.split('<!-- keep-one-memory:start -->').length === 2
      && second.split('<!-- keep-one-memory:end -->').length === 2);
  }

  {
    // R-05：每种入口都要在异常标记下拒写，包含仅 end 的卸载负例。
    const start = '<!-- keep-one-memory:start -->';
    const end = '<!-- keep-one-memory:end -->';
    const malformed = [start, end, `${end}\r\n${start}`, `${start}\r\n${start}\r\n${end}`,
      `${start}\r\n${end}\r\n${end}`, `${start}\r\n${end}\r\n${start}\r\n${end}`,
      `${start}\r\n${start}\r\n${end}\r\n${end}`];
    for (const [i, markers] of malformed.entries()) {
      const s = sandbox();
      kom(['init', '--global'], s);
      kom(['init'], s);
      const original = `# 用户正文\r\n\r\n保留前文\r\n${markers}\r\n保留后文\r\n`;
      const global = claudeMd(s);
      const project = path.join(s.proj, 'AGENTS.md');
      for (const [cmd, file] of [
        [['wire'], global], [['init', '--global'], global], [['unwire'], global],
        [['init'], project], [['unwire', '--project'], project],
      ]) {
        write(file, original);
        const r = kom(cmd, s);
        assert(`R05 结构${i} ${cmd.join(' ')} 非零拒写`, r.code === 1, r.out + r.err);
        assert(`R05 结构${i} ${cmd.join(' ')} 正文逐字保留`, read(file) === original);
      }
    }
  }

  {
    // R-13：从带空格和单引号的安装副本生成命令，再交给真实 shell 执行。
    const s = sandbox();
    editorFiles(s);
    const copy = path.join(s.dir, "installed space's", 'keep-one-memory');
    fs.cpSync(KOM_DIR_FOR_TEST, copy, { recursive: true });
    const cli = path.join(copy, 'scripts', 'kom.mjs');
    const env = { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools };
    const init = spawnSync(process.execPath, [cli, 'init', '--global'], { cwd: s.proj, env, encoding: 'utf8' });
    assert('R13 安装副本初始化成功', init.status === 0, init.stderr);
    const projectInit = spawnSync(process.execPath, [cli, 'init'], { cwd: s.proj, env, encoding: 'utf8' });
    assert('R13 安装副本项目初始化成功', projectInit.status === 0, projectInit.stderr);
    const command = read(claudeMd(s)).match(/`(node [^\n]*? recall)`/)?.[1];
    assert('R13 生成带引用的 Node 命令', !!command && /node ['"]/.test(command), command);
    if (command) {
      const shell = process.platform === 'win32' ? 'powershell.exe' : '/bin/sh';
      const args = process.platform === 'win32' ? ['-NoProfile', '-NonInteractive', '-Command', command] : ['-c', command];
      const r = spawnSync(shell, args, { cwd: s.proj, env, encoding: 'utf8' });
      assert('R13 生成命令在本机 shell 实际执行 recall', r.status === 0 && r.stdout.includes('MEMVER'), r.stdout + r.stderr);
    }
    const doctor = spawnSync(process.execPath, [cli, 'doctor'], { cwd: s.proj, env, encoding: 'utf8' });
    assert('R13 引用路径的本体 doctor 健康', doctor.status === 0, doctor.stdout + doctor.stderr);
    const quotedPointer = read(claudeMd(s));
    write(claudeMd(s), quotedPointer.replace(command, `node ${cli.split(path.sep).join('/')} recall`));
    const unquoted = spawnSync(process.execPath, [cli, 'doctor'], { cwd: s.proj, env, encoding: 'utf8' });
    assert('R13 旧的未引用命令不能报告健康', unquoted.status === 1 && unquoted.stdout.includes('路径未引用'), unquoted.stdout);
    write(claudeMd(s), quotedPointer);
    const stale = kom(['doctor'], s);
    assert('R13 引用路径仍能检出旧副本', stale.code === 1 && stale.out.includes('旧副本')
      && !stale.out.includes('脚本路径已失效'), stale.out + stale.err);
  }

  // ---------- tidy：接力棒自动瘦身 ----------
}

// ---------- 组 32：tidy：接力棒机械瘦身 ----------
function G32() {
  group('tidy：接力棒机械瘦身');

  {
    const s = tidySandbox(TIDY_BATON);
    const loops = () => read(path.join(MEM(s), 'open-loops.md')) || '';
    const before = read(path.join(MEM(s), 'open-loops.md'));
    const rec = kom(['recall'], s);
    assert('recall 退出 0', rec.code === 0, rec.out + rec.err);
    assert('recall 不转存接力棒', loops() === before);
    assert('recall 不建归档', read(path.join(MEM(s), 'open-loops-archive.md')) === null);
    const r = kom(['tidy'], s);
    assertIncludes('显式 tidy 回显（7 行含 2 条缩进子行）', r.out, '接力棒瘦身：转出 7 条');
    assertIncludes('回显含留桩提示', r.out, '待跟进」桩');
    // 转出
    assert('过期快照转出', !loops().includes('很久以前的快照'));
    assert('完成态勾行转出', !loops().includes('已完成勾行'));
    assert('悬而未决完成态转出', !loops().includes('已拍板'));
    assert('过期现场转出', !loops().includes('旧现场应转存'));
    assert('缩进子行随父转存', !loops().includes('缩进子行随父转存') && !loops().includes('旧现场的缩进备注'));
    // 保留
    assert('新鲜快照（1 天）保留', loops().includes('昨天的快照仍新鲜'));
    assert('当天快照保留', loops().includes('今天的快照保留'));
    assert('编号长条目不归机械管', loops().includes('编号长条目'));
    assert('最新现场（2 天）保留', loops().includes('最新现场保留'));
    assert('无日期备注行不动', loops().includes('无日期的备注行不动'));
    assert('调试现场子分区不动', loops().includes('在途排查不转存'));
    // 桩：待验收关键词命中，截断 + 归档指针
    assertIncludes('待验收留单行桩', loops(), '- [ ] 待跟进（');
    assertIncludes('桩保留可辨认头部', loops(), '待真机验收：MP-2 档案销毁');
    assertIncludes('桩带归档指针', loops(), '全文 open-loops-archive.md');
    assert('桩截断超长原文', !loops().includes('截图四张'));
    // 归档
    const arc = read(path.join(MEM(s), 'open-loops-archive.md')) || '';
    assertIncludes('归档含转出原文', arc, '很久以前的快照');
    assertIncludes('归档含子行', arc, '缩进子行随父转存');
    assertIncludes('归档含现场条目', arc, '旧现场应转存');
    assertIncludes('归档保留桩条目全文', arc, '截图四张');
    assertIncludes('归档头标注只搬不删', arc, '原文永不删');
    assertIncludes('归档记本次转出分类', arc, 'tidy（转出 7 条');
    // 最后更新机械维护
    assert('最后更新随瘦身刷新', loops().includes(`最后更新：${TODAY}`) && !loops().includes('2026-01-01'));
    // 幂等：再 tidy 无可转存、归档不重复追加
    const r2 = kom(['tidy'], s);
    assert('二次 tidy 无可转存', !r2.out.includes('自动瘦身'));
    assert('归档不重复追加', (arc.match(/很久以前的快照/g) || []).length === 1);
  }

  {
    const s = tidySandbox(TIDY_BATON);
    const loopsPath = path.join(MEM(s), 'open-loops.md');
    const before = read(loopsPath);
    const r = kom(['tidy', '--dry-run'], s);
    assert('tidy --dry-run 退出码 0', r.code === 0, r.err);
    assertIncludes('预演回显转出数', r.out, '转出 7 条');
    assert('预演不改棒', read(loopsPath) === before);
    assert('预演不建归档', read(path.join(MEM(s), 'open-loops-archive.md')) === null);
  }

  {
    const s = tidySandbox(TIDY_BATON);
    const r = kom(['tidy', '--days', '0'], s);
    assert('--days 0 全量转存退出码 0', r.code === 0, r.err);
    assertIncludes('--days 0 连最新现场也转出（含 2 条缩进子行）', r.out, '转出 10 条');
    assert('昨天快照已转出', !(read(path.join(MEM(s), 'open-loops.md')) || '').includes('昨天的快照仍新鲜'));
  }

  {
    const s = tidySandbox('# 未竟事项\n\n## 当前焦点\n\n- [ ] 安静的棒\n');
    const r = kom(['tidy'], s);
    assertIncludes('无物可转存时明说', r.out, '无需瘦身');
    assert('无物可转存不建归档', read(path.join(MEM(s), 'open-loops-archive.md')) === null);
  }

  {
    const s = tidySandbox(TIDY_BATON);
    const r = kom(['tidy', '--days', 'x'], s);
    assert('--days 非法值拒收', r.code !== 0 && (r.out + r.err).includes('--days'), r.out + r.err);
  }

  {
    // D-03：tidy 会搬内容并刷新基线，必须先做写前对账
    const s = tidySandbox(TIDY_BATON);
    const rec = kom(['recall'], s);
    assert('tidy 对账夹具：recall 建立读基线', rec.code === 0, rec.err);
    const loopsPath = path.join(MEM(s), 'open-loops.md');
    write(loopsPath, `${read(loopsPath)}\n外部追加一行\n`);
    const r = kom(['tidy'], s);
    assert('外部改动后 tidy 拒写', r.code === 1, r.out + r.err);
    assertIncludes('tidy 拒写点名 MEMVER', r.out + r.err, 'MEMVER 已从');
    kom(['recall'], s);
    const r2 = kom(['tidy'], s);
    assert('重读后 tidy 放行', r2.code === 0, r2.out + r2.err);
  }

  {
    // F-28：围栏内的勾行/日期行是代码原文，既不是待办也不是分区标题
    const fencedBaton = [
      '# 未竟事项', '',
      '> 最后更新：2026-01-01', '',
      '## 当前焦点', '', '- [ ] 当前事项', '',
      '## 下一步', '',
      '- [x] 真待办已勾', '',
      '示例格式：', '',
      '```',
      '- [x] 围栏里的示例勾行',
      '  - 围栏里的缩进子行',
      '## 备注 / 现场状态',
      `- ${DAYS_AGO(9)} 围栏内旧日期行`,
      '```', '',
      '- [ ] 未完成事项', '',
    ].join('\n');
    const s = tidySandbox(fencedBaton);
    const r = kom(['tidy'], s);
    const loops = read(path.join(MEM(s), 'open-loops.md')) || '';
    const arc = read(path.join(MEM(s), 'open-loops-archive.md')) || '';
    assert('F-28 只转出围栏外的那条', (r.out.match(/转出 (\d+) 条/) || [])[1] === '1', r.out);
    assert('F-28 围栏外勾行照旧转出', !loops.includes('真待办已勾'));
    assert('F-28 围栏内勾行留在棒上', loops.includes('围栏里的示例勾行'));
    assert('F-28 围栏内缩进子行留在棒上', loops.includes('围栏里的缩进子行'));
    assert('F-28 围栏内标题不改分区（旧日期行不转）', loops.includes('围栏内旧日期行'));
    assert('F-28 围栏内容未进归档', !arc.includes('围栏里的示例勾行') && !arc.includes('围栏内旧日期行'));
    assert('F-28 围栏标记仍成对', (loops.match(/^```/gm) || []).length === 2, String((loops.match(/^```/gm) || []).length));
  }

  {
    // F1：日志「完成」分区里的围栏示例是代码原文——不是可转存条目，围栏内的 ## 也不是分区边界。
    // 夹具刻意把围栏放在分区开头：修复前 sectionBounds 在围栏内的 `## 结论` 处截断分区，
    // 只剩围栏里那条 `- [x]` 可搬，搬走一次后分区再无条目、文件却仍超 16KB（瘦身停摆）。
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const entry = n => `- 09:0${n} 真完成${n}：${'x'.repeat(3000)}`;
    const log = [
      '# 工作日志', '', '## 完成', '', '示例格式：', '', '```',
      '- [x] 完成事项示例', '## 结论', '```', '',
      entry(1), '', entry(2), '', entry(3), '', entry(4), '', entry(5), '', entry(6), '', entry(7), '',
      '## 结论', '', '结论正文：今天把日志围栏的转存口径修好了。', '',
    ].join('\n');
    const logPath = path.join(MEM(s), 'log', `${TODAY}.md`);
    write(logPath, log);
    const r = kom(['tidy'], s);
    assert('F1 日志围栏夹具 tidy 退出 0', r.code === 0, r.out + r.err);
    const after = read(logPath) || '';
    const arc = read(path.join(MEM(s), 'log', 'archive', `${TODAY}.md`)) || '';
    // 修复前只搬 1 条（围栏里那条），搬完分区空了、文件仍 21KB；修复后两条真条目转出，文件回到预算内
    assert('F1 转出两条真条目（围栏行不计入）', (r.out.match(/「完成」分区早期 (\d+) 条/) || [])[1] === '2', r.out);
    assert('F1 围栏示例行留在主日志', after.includes('- [x] 完成事项示例'), after.slice(0, 200));
    assert('F1 主日志围栏仍成对', (after.match(/^```/gm) || []).length === 2, String((after.match(/^```/gm) || []).length));
    assert('F1 围栏内容未进归档', !arc.includes('完成事项示例'), arc.slice(0, 200));
    assert('F1 真条目进了归档', arc.includes('真完成1') && arc.includes('真完成2'), arc.slice(0, 200));
    assert('F1 瘦身后文件回到 16KB 预算内', Buffer.byteLength(after, 'utf8') <= 16 * 1024, String(Buffer.byteLength(after, 'utf8')));
    assert('F1 结论分区原样保留', after.includes('结论正文：今天把日志围栏的转存口径修好了。'));
  }

  {
    // F4：「下一步」转存区里的围栏示例也是代码原文——整块跳过，归档里不能出现半截围栏。
    const s = tidySandbox([
      '# 未竟事项', '',
      '## 当前焦点', '', '- [ ] 当前事项', '',
      '## 下一步', '',
      `- [ ] 最新条目甲：${'x'.repeat(3000)}`,
      `- [ ] 最新条目乙：${'x'.repeat(3000)}`,
      '示例格式：', '', '```', '- [x] 围栏里的示例勾行', '```', '',
      `- [ ] 旧条目丙：${'x'.repeat(3000)}`,
      `- [ ] 旧条目丁：${'x'.repeat(3000)}`, '',
      '## 备注 / 现场状态', '', `- ${TODAY} 现场正常`, '',
    ].join('\n'));
    const r = kom(['tidy'], s);
    assert('F4 下一步围栏夹具 tidy 退出 0', r.code === 0, r.out + r.err);
    const loops = read(path.join(MEM(s), 'open-loops.md')) || '';
    const arc = read(path.join(MEM(s), 'open-loops-archive.md')) || '';
    // 修复前 blocks 含围栏行：keep 2 后搬 3 条（示例 + 丙 + 丁）；修复后围栏行不出现在 blocks，搬 2 条
    assert('F4 只搬两条围栏外条目', (r.out.match(/「下一步」(\d+) 条/) || [])[1] === '2', r.out);
    assert('F4 围栏示例行留在棒上', loops.includes('围栏里的示例勾行'), loops);
    assert('F4 棒上围栏仍成对', (loops.match(/^```/gm) || []).length === 2, String((loops.match(/^```/gm) || []).length));
    assert('F4 围栏内容未进归档', !arc.includes('围栏里的示例勾行'), arc.slice(0, 200));
    assert('F4 旧条目丙丁进了归档', arc.includes('旧条目丙') && arc.includes('旧条目丁'), arc.slice(0, 200));
  }

  // ---------- 决策轮转：[已废弃] 整节 → decisions-archive ----------
}

// ---------- 组 33：tidy 决策轮转 ----------
function G33() {
  group('tidy 决策轮转');

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'decisions.md'), [
      '# 决策', '',
      '## 架构', '',
      '### 2026-09-01 · 用 Redux', '- 决定：Redux', '',
      '### 2026-09-02 · 改用 Zustand [已废弃 → 见 2026-09-05]', '- 决定：Zustand（后废弃）', '',
      '### 2026-09-05 · 终选 Zustand', '- 决定：Zustand', '',
    ].join('\n'));
    const r0 = kom(['status'], s);
    assert('status 决策行带体积（轮转前 3 条）', /决策 3 条（\d+\.\dKB）/.test(r0.out), r0.out);
    assertIncludes('status 报废弃未轮转残留', r0.out, '条 [已废弃] 未轮转');
    const r = kom(['tidy'], s);
    assertIncludes('tidy 按节数报决策轮转', r.out, '决策轮转：1 条 [已废弃] 整节');
    const dec = read(path.join(MEM(s), 'decisions.md'));
    assert('轮转后主文件无废弃标记', !dec.includes('[已废弃'), dec);
    assert('分组头与在世条目原地保留', dec.includes('## 架构') && dec.includes('用 Redux') && dec.includes('终选 Zustand'), dec);
    const arch = read(path.join(MEM(s), 'decisions-archive.md')) || '';
    assertIncludes('归档含整节标题', arch, '改用 Zustand [已废弃');
    assertIncludes('归档含正文', arch, '（后废弃）');
    assertIncludes('归档头标注只搬不删', arch, '原文永不删');
    assert('归档不进 recall 必读', !kom(['recall'], s).out.split('\n').some(l => l.startsWith('PROJECT') && l.includes('decisions-archive')));
    const r2 = kom(['tidy'], s);
    assertIncludes('轮转幂等：无残留明说', r2.out, '决策无 [已废弃] 条目待轮转');
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'decisions.md'), '# 决策\n\n### 旧选择 [已废弃]\n- 决定：旧\n');
    const r = kom(['tidy', '--dry-run'], s);
    assertIncludes('决策轮转预演回显', r.out, '决策轮转预演');
    assert('决策预演不改主文件', read(path.join(MEM(s), 'decisions.md')).includes('[已废弃]'));
    assert('决策预演不建归档', read(path.join(MEM(s), 'decisions-archive.md')) === null);
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'decisions.md'), '# 决策\n\n### 旧选择 [已废弃]\n- 决定：旧\n');
    const before = read(path.join(MEM(s), 'decisions.md'));
    const r = kom(['recall'], s);
    assert('recall 不轮转决策废弃节', !r.out.includes('决策轮转：'));
    assert('recall 后主文件仍保留废弃节', read(path.join(MEM(s), 'decisions.md')) === before);
    assert('recall 不建决策归档', read(path.join(MEM(s), 'decisions-archive.md')) === null);
    const t = kom(['tidy'], s);
    assertIncludes('显式 tidy 轮转决策废弃节', t.out, '决策轮转：1 条 [已废弃] 整节');
    assert('tidy 后主文件已无废弃节', !read(path.join(MEM(s), 'decisions.md')).includes('[已废弃]'));
  }

  {
    // 超长焦点进水口告警（只提醒不拦截）
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const r = kom(['focus', `交付报告式焦点${'细节'.repeat(90)}`], s);
    assertIncludes('超长焦点告警', r.out + r.err, '偏长');
    assert('超长焦点仍落盘不拦截', (read(path.join(MEM(s), 'open-loops.md')) || '').includes('交付报告式焦点'));
    const r2 = kom(['focus', '一句话焦点'], s);
    assert('正常长度焦点不告警', !(r2.out + r2.err).includes('偏长'), r2.out + r2.err);
  }

  {
    // status 体积盘点（旧「堆积」告警已被 tidy 机械转存取代，status 只读只报告）
    const s = tidySandbox(TIDY_BATON);
    const r = kom(['status'], s);
    assertIncludes('status 报接力棒体积', r.out, '接力棒');
    assertIncludes('status 报下一步条数', r.out, '「下一步」');
    assert('status 不改棒', (read(path.join(MEM(s), 'open-loops.md')) || '').includes('很久以前的快照'));
    assert('status 不建归档', read(path.join(MEM(s), 'open-loops-archive.md')) === null);
  }

  // ---------- 分支并发：切分支感知 / worktree 提示 / 登记册去重 / log union ----------
}

// ---------- 组 52：第四阶段决策轮转的围栏边界（R-09） ----------
function G52() {
  group('第四阶段决策轮转：代码围栏边界');

  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  const dec = path.join(MEM(s), 'decisions.md');
  write(dec, [
    '# 决策', '',
    '## 架构', '',
    '### 在世方案', '',
    '- 决定：继续用 A', '',
    '```md',
    '### 示例标题 [已废弃] 只是代码',
    '```', '',
    '### 真废弃 [已废弃]', '',
    '- 决定：旧方案', '',
    '```js',
    'const x = 1; // ### [已废弃] 不是标题',
    '```', '',
    '### 后续方案', '',
    '- 决定：B', '',
  ].join('\n'));

  const r = kom(['tidy'], s);
  assert('R-09 只轮转真实废弃节', r.code === 0 && r.out.includes('决策轮转：1 条'), r.out + r.err);
  const main = read(dec);
  assert('R-09 围栏内废弃标题留在主文件', main.includes('### 示例标题 [已废弃] 只是代码'), main);
  assert('R-09 真实废弃节已搬走', !main.includes('### 真废弃'), main);
  assert('R-09 主文件剩余围栏结构完整', (main.match(/^```/gm) || []).length === 2, main);
  const arch = read(path.join(MEM(s), 'decisions-archive.md')) || '';
  assertIncludes('R-09 归档含真实废弃节', arch, '### 真废弃 [已废弃]');
  assertIncludes('R-09 归档含节内围栏', arch, 'const x = 1; // ### [已废弃] 不是标题');
  assert('R-09 归档围栏成对', (arch.match(/^```/gm) || []).length === 2, arch);

  // HTML 注释里的孤立围栏不是代码边界，不能吞掉注释后的真实废弃节
  {
    const s2 = sandbox({ git: true });
    kom(['init', '--global'], s2);
    kom(['init'], s2);
    const dec2 = path.join(MEM(s2), 'decisions.md');
    write(dec2, [
      '# 决策', '',
      '## 架构', '',
      '<!--',
      '```',
      '注释里的孤立围栏，不应开启代码块',
      '-->', '',
      '### 注释后的废弃 [已废弃]', '',
      '- 决定：旧', '',
    ].join('\n'));

    const r2 = kom(['tidy'], s2);
    assert('R-09 注释内围栏不抑制轮转', r2.code === 0 && r2.out.includes('决策轮转：1 条'), r2.out + r2.err);
    const arch2 = read(path.join(MEM(s2), 'decisions-archive.md')) || '';
    assertIncludes('R-09 注释后的真实废弃节已归档', arch2, '### 注释后的废弃 [已废弃]');
    assert('R-09 注释后的废弃节已移出主文件', !read(dec2).includes('### 注释后的废弃'), read(dec2));
  }
}

export const groups = [
  { n: 28, fn: G28 },
  { n: 29, fn: G29 },
  { n: 30, fn: G30 },
  { n: 31, fn: G31 },
  { n: 32, fn: G32 },
  { n: 33, fn: G33 },
  { n: 52, fn: G52 },
];
