// groups-an.mjs — UG-01 开场 cwd 兜底与命中账本（2026-12-11）
// 钉四件事：无 cwd 时输出可执行降级指令；KOM_PROJECT_DIR 只在指向真项目时生效；
// 每场 boot 都落 run/boot.jsonl（hit 可区分）；doctor --hooks 能点名「有回执但项目层 0 命中」。
import fs from 'node:fs';
import path from 'node:path';

import { MEM, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

function G202() {
  group('UG-01 开场 cwd 兜底与命中账本');

  {
    const s = sandbox();
    kom(['init', '--global'], s);
    kom(['init'], s);

    // 1. 无 cwd：从沙箱根跑 boot，向上没有项目记忆
    const miss = kom(['boot', '--format=plain'], s, { cwd: s.dir, input: '{}' });
    assert('202 无 cwd 退出 0', miss.code === 0, miss.out + miss.err);
    assertIncludes('202 无 cwd 点名当前目录', miss.out, '# project: 未找到（当前目录');
    assertIncludes('202 无 cwd 给 recall 指令', miss.out, 'kom recall --cwd');
    assert('202 无 cwd 不写 project_root', !miss.out.includes('# project_root:'), miss.out);

    // 2. stdin cwd 命中
    const hit = kom(['boot', '--format=plain'], s, { cwd: s.dir, input: JSON.stringify({ cwd: s.proj }) });
    assertIncludes('202 stdin cwd 命中项目', hit.out, `# project_root: ${s.proj}`);

    // 3. KOM_PROJECT_DIR 命中（排在 stdin 之前）
    const env = kom(['boot', '--format=plain'], s, { cwd: s.dir, input: '{}', env: { KOM_PROJECT_DIR: s.proj } });
    assertIncludes('202 KOM_PROJECT_DIR 命中项目', env.out, `# project_root: ${s.proj}`);

    // 4. 无效 env 被忽略，不冒充项目
    const bad = kom(['boot', '--format=plain'], s, { cwd: s.dir, input: '{}', env: { KOM_PROJECT_DIR: s.dir } });
    assertIncludes('202 无效 env 不冒充项目', bad.out, '# project: 未找到（当前目录');

    // 5. 账本：4 场，2 真 2 假，来源可追溯
    const logPath = path.join(s.home, 'run', 'boot.jsonl');
    const rows = (read(logPath) || '').trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
    assert('202 账本记录 4 场', rows.length === 4, String(rows.length));
    assert('202 账本 hit 2 真 2 假', rows.filter(r => r.hit).length === 2, JSON.stringify(rows.map(r => r.hit)));
    assert('202 账本来源可追溯', rows.map(r => r.cwdSource).join(',') === 'process,stdin,env,process', rows.map(r => r.cwdSource).join(','));

    // 只读模式不写账本（保留给宿主受限环境，如任意外部桥接以 KOM_READ_ONLY=1 调用）
    const beforeRo = read(logPath) || '';
    const ro = kom(['boot', '--format=plain'], s, { cwd: s.dir, input: '{}', env: { KOM_READ_ONLY: '1' } });
    assert('202 只读模式仍能开场', ro.code === 0, ro.out + ro.err);
    assert('202 只读模式不写账本', (read(logPath) || '') === beforeRo, read(logPath) || '');

    // 6. debug 取证：只落候选字段，不落全量 payload
    const dbg = kom(['boot', '--format=plain'], s, {
      cwd: s.dir,
      input: JSON.stringify({ cwd: s.proj, workspace: '/w', transcript_path: '/secret' }),
      env: { KOM_DEBUG_HOOK: '1' },
    });
    assert('202 debug 退出 0', dbg.code === 0, dbg.out + dbg.err);
    const dumpDir = path.join(MEM(s), 'local', 'hook-input');
    const files = fs.existsSync(dumpDir) ? fs.readdirSync(dumpDir) : [];
    assert('202 debug 落一份取证', files.length === 1, files.join(','));
    const probe = JSON.parse(read(path.join(dumpDir, files[0])) || '{}');
    assert('202 取证含 cwd 字段', probe.probe && probe.probe.cwd === s.proj, JSON.stringify(probe));
    assert('202 取证不含全量 payload', probe.raw === undefined && probe.probe.transcript_path === undefined, JSON.stringify(probe));
  }

  {
    const s = sandbox();
    kom(['init', '--global'], s);
    kom(['init'], s);
    fs.mkdirSync(path.join(s.tools, '.workbuddy-ai'), { recursive: true });
    const inst = kom(['hook', 'install', '--target=workbuddy-ai'], s);
    assert('202 沙箱装 hook 成功', inst.code === 0, inst.out + inst.err);

    // 真命中一场：写 lastver 回执（session 必须给，否则按场记账不成立）
    const hit = kom(['boot', '--entry=workbuddy-ai', '--format=plain'], s, { input: JSON.stringify({ session_id: 's-202' }) });
    assert('202 回执场命中项目', hit.out.includes(`# project_root: ${s.proj}`), hit.out);

    // 用一场 miss 覆盖账本：回执仍在，但最近一场项目层 0 命中
    const logPath = path.join(s.home, 'run', 'boot.jsonl');
    write(logPath, `${JSON.stringify({ ts: Date.now(), entry: 'workbuddy-ai', hit: false, cwd: s.dir, cwdSource: 'process', envInvalid: false, root: '' })}\n`);

    const d = kom(['doctor', '--hooks'], s);
    assert('202 doctor --hooks 退出 0', d.code === 0, d.out + d.err);
    assertIncludes('202 矩阵含宿主名', d.out, 'WorkBuddy AI');
    assertIncludes('202 矩阵含命中列', d.out, '场命中');
    assertIncludes('202 有回执但 0 命中被点名', d.out, '有回执但项目层 0 命中');
  }
}

export const groups = [
  { n: 202, fn: G202 },
];
