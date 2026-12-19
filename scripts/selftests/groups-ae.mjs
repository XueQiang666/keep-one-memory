// 阶段五：部署检查收敛与报表拆分（CR-010 / CR-018）
// 181：copy-only 宿主给出拷贝修复而不是 junction；动态妙手账号根不再漏检
// 182：improve／doctor／console 对同一安装点给出一致状态
// 183：架构守卫：共享 inspector、单一交付物错误、status／doctor 分节
// 184：status／doctor 富夹具输出保持（关键行与退出码）
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { assert, group, kom, read, sandbox, write, KOM, KOM_DIR_FOR_TEST } from '../selftest-harness.mjs';

function staleCopy(root, text = 'stale') {
  write(path.join(root, 'scripts', 'kom.mjs'), `// ${text}\n`);
  write(path.join(root, 'SKILL.md'), `# ${text}\n`);
  write(path.join(root, 'package.json'), '{"version":"0.0.1"}\n');
}

function G181() {
  group('CR-010 部署 inspector：copy-only 与动态多账号根');
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  staleCopy(path.join(s.tools, '.codearts', 'skills', 'keep-one-memory'));
  // 动态妙手账号：只给 acct-a 装一份过期拷贝，acct-b 有 skills 目录但没有技能
  staleCopy(path.join(s.tools, '.meituan-catpaw', 'acct-a', 'skills', 'keep-one-memory'), 'miaoshou-stale');
  fs.mkdirSync(path.join(s.tools, '.meituan-catpaw', 'acct-b', 'skills'), { recursive: true });

  const doc = kom(['doctor'], s);
  assert('181 copy-only 过期被点名', /华为码道：.*普通拷贝且已过期/.test(doc.out), doc.out);
  assert('181 copy-only 修复给拷贝不给 junction', /修复：重新拷贝/.test(doc.out) && !/华为码道：.*mklink/is.test(doc.out), doc.out);
  assert('181 动态妙手账号 acct-a 被检查', /美团妙手（acct-a）：.*普通拷贝且已过期/.test(doc.out), doc.out);

  const imp = kom(['improve'], s);
  assert('181 improve 复用同一部署证据', imp.out.includes('IMP-DEPLOY'), imp.out);
  const huaweiBlock = imp.out.split('## 提案').find(text => text.includes('华为码道')) || '';
  assert('181 improve 对 copy-only 不生成 mklink', /重新拷贝/.test(huaweiBlock) && !/mklink/.test(huaweiBlock), huaweiBlock);
}

function G182() {
  group('CR-010 四消费者对同一安装点一致');
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  staleCopy(path.join(s.tools, '.codearts', 'skills', 'keep-one-memory'));

  const doc = kom(['doctor'], s);
  assert('182 doctor 判拷贝过期', /华为码道：.*普通拷贝且已过期/.test(doc.out), doc.out);
  const imp = kom(['improve'], s);
  assert('182 improve 判同一状态', imp.out.includes('IMP-DEPLOY') && imp.out.includes('拷贝'), imp.out);

  const probe = path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'console.mjs');
  const state = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { collectConsoleState } from ${JSON.stringify(`file://${probe}`)};
    console.log(JSON.stringify(collectConsoleState()));
  `], {
    cwd: s.proj,
    env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools, NO_COLOR: '1' },
    encoding: 'utf8',
  });
  assert('182 console 控制台能读状态', state.status === 0, state.stdout + state.stderr);
  const parsed = JSON.parse(state.stdout);
  const host = parsed.hosts.find(h => h.id === 'huawei-codearts' || String(h.name).includes('华为码道'));
  assert('182 console 同判拷贝过期', !!host && host.attention === true, state.stdout);
  const plan = parsed.repairPlans.find(p => p.kind === 'skill-copy' && String(p.hostName || p.host || p.name || '').includes('华为码道'));
  assert('182 console 修复计划为拷贝', !!plan, state.stdout);

  // install 的共享 inspector 由 181/183 源码守卫覆盖；此处确认导出可被独立调用
  const ins = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { inspectSkillPath } from ${JSON.stringify(`file://${path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'deploy-inspect.mjs')}`)};
    const r = inspectSkillPath({ skillMode: 'copy' }, ${JSON.stringify(path.join(s.tools, '.codearts', 'skills', 'keep-one-memory'))}, true);
    console.log(JSON.stringify({ label: r.label, mode: r.mode }));
  `], { env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools }, encoding: 'utf8' });
  assert('182 install inspector 可独立复用', ins.status === 0 && JSON.parse(ins.stdout).label === '拷贝过期', ins.stdout + ins.stderr);

  // 长驻进程（console）在模块加载后新增妙手账号：共享 inspector 必须每次重枚举，
  // 旧的模块级 SKILL_INSTALL_DIRS 只会在 import 时算一次，必然漏掉后加的账号。
  const doctorProbe = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import fs from 'node:fs';
    import path from 'node:path';
    import { cmdDoctor } from ${JSON.stringify(`file://${path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'doctor.mjs')}`)};
    const acct = path.join(${JSON.stringify(s.tools)}, '.meituan-catpaw', 'acct-b', 'skills', 'keep-one-memory');
    fs.mkdirSync(path.join(acct, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(acct, 'scripts', 'kom.mjs'), '// live\\n');
    fs.writeFileSync(path.join(acct, 'SKILL.md'), '# live\\n');
    cmdDoctor();
  `], {
    cwd: s.proj,
    env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools, NO_COLOR: '1' },
    encoding: 'utf8',
  });
  // doctor 发现问题时退出码为 1，有告警不代表崩溃；只认「不是崩溃码」并核对输出
  assert('182 长驻进程新增账号不漏检', doctorProbe.status === 1 && /美团妙手：.*acct-b.*普通拷贝且已过期/s.test(doctorProbe.stdout), doctorProbe.stdout + doctorProbe.stderr);
}

function G183() {
  group('CR-018 架构守卫：共享遍历/错误与报表分节');
  const lib = (f) => read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', f)) || '';
  const doc = lib('doctor.mjs');
  const recall = lib('recall.mjs');
  const base = lib('base.mjs');
  const deliverable = lib('deliverable.mjs');
  const deploy = lib('deploy-inspect.mjs');
  const report = lib('report.mjs');

  assert('183 doctor 不再保留静态安装表', !doc.includes('SKILL_INSTALL_DIRS'), doc.slice(0, 300));
  assert('183 doctor 走共享部署行', doc.includes('inspectDeploymentRows') && doc.includes('deployFix'), doc.slice(0, 300));
  assert('183 动态妙手根在 inspector 内实时枚举', deploy.includes('editorSkillTargets') && /inspectDeploymentRows[\s\S]*editorSkillTargets/.test(deploy), deploy.slice(0, 300));
  assert('183 交付物读取错误单点定义', deliverable.includes('function deliverableReadError') && deliverable.includes('deliverableReadError(root, scan.unreadable'), deliverable.slice(0, 300));
  assert('183 status 已分节执行', report.includes('export function runSections') && recall.includes('runSections([statusGlobal'), report);
  assert('183 status 主函数收窄', /export function cmdStatus[\s\S]*\n}/.test(recall) && recall.split('export function cmdStatus')[1].split('\n}')[0].split('\n').length < 60, 'cmdStatus 过长');
  assert('183 doctor 主函数收窄', doc.split('export function cmdDoctor')[1].split('\n}')[0].split('\n').length < 60, 'cmdDoctor 过长');
  assert('183 base 公共层收窄', base.split(/\r?\n/).length < 380, `base ${base.split(/\r?\n/).length} 行`);
}

function G184() {
  group('CR-018 status／doctor 富夹具行为保持');
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  write(path.join(s.proj, '.keep-memory', 'decisions.md'),
    '# 决策\n\n### D-1\n\n- 状态：生效\n- 结论：使用本地优先\n');
  write(path.join(s.proj, '.keep-memory', 'glossary.md'),
    '# 术语\n\n| 术语 | 说明 |\n|---|---|\n| MEMVER | 记忆层指纹 |\n');
  write(path.join(s.proj, '.keep-memory', 'conventions.md'), '# 约定\n\n- 使用中文。\n');

  const st = kom(['status', '--metrics'], s);
  assert('184 status 退出 0', st.code === 0, st.out + st.err);
  assert('184 status 全局段在', st.out.includes('全局目录') && st.out.includes('项目记忆'), st.out);
  assert('184 status 统计段在', st.out.includes('MEMVER') && st.out.includes('术语') && st.out.includes('观测健康'), st.out);
  assert('184 status 未误报缺失文件', st.out.includes('项目文件齐全'), st.out);

  const doc = kom(['doctor'], s);
  assert('184 doctor 部署段在', /安装基准：/.test(doc.out) && doc.out.includes('kom doctor — 部署与健康体检'), doc.out);
  assert('184 doctor 项目段在', doc.out.includes('项目记忆：') || doc.out.includes('当前位置不在项目记忆内'), doc.out);
  assert('184 doctor 收口行存在', /问题 \d+ 项 \/ 警告 \d+ 条|体检通过/.test(doc.out), doc.out);
}

export const groups = [
  { n: 181, fn: G181 },
  { n: 182, fn: G182 },
  { n: 183, fn: G183 },
  { n: 184, fn: G184 },
];
