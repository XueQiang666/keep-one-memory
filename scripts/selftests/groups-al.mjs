// groups-al.mjs — 2026-12-03 审计修复：P2 三条
// 钉三件事：
//   ① action SHA 校验器认得出带引号的 uses（否则该 action 整条漏出校验面），且注释行不参与；
//   ② 意图到期只认显式 (due:) 与「接自焦点」前缀，裸行尾日期不再被当成意图日期；
//   ③ 经验收录判定按词元比较，且同一行「已收录一个」不会吞掉同行的其他标识符。
import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { DAYS_AGO, KOM_DIR_FOR_TEST, MEM, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';
import { intentDueOf } from '../lib/tidy.mjs';

const CHECK_ACTIONS = path.join(KOM_DIR_FOR_TEST, 'scripts', 'check-actions.mjs');
const SHA_A = 'a'.repeat(40);
const SHA_B = 'b'.repeat(40);

function checkActions(root) {
  return spawnSync(process.execPath, [CHECK_ACTIONS, '--root', root], { encoding: 'utf8' });
}

// ① action SHA 校验器的扫描面
function G199A() {
  group('199 审计：action SHA 校验器不漏引号形态');

  const s = sandbox();
  const root = s.proj;
  write(path.join(root, '.github', 'workflows', 'ci.yml'), [
    'jobs:',
    '  t:',
    '    steps:',
    '      # uses: actions/stale@v9',
    `      - uses: "actions/checkout@${SHA_A}"`,
    `      - uses: 'actions/setup-node@${SHA_B}' # 行尾注释`,
    '',
  ].join('\n'));
  write(path.join(root, '.github', 'actions-lock.json'), `${JSON.stringify({
    schema: 1,
    actions: { 'actions/checkout': { [SHA_A]: '2026-12-03' }, 'actions/setup-node': { [SHA_B]: '2026-12-03' } },
  }, null, 2)}\n`);

  const okRun = checkActions(root);
  // 两条引号形态都被收进校验面（计数 2），注释里的 actions/stale 没被扫进来（否则会因未钉 SHA 报错）
  assert('199 引号形态的 uses 被识别且注释行不参与', okRun.status === 0, `${okRun.status} ${okRun.stdout}${okRun.stderr}`);
  assertIncludes('199 校验计数含两条引号形态', okRun.stdout, '2 个');

  // 反证：把其中一条从锁文件里去掉，必须报「不在锁文件里」——证明引号形态真的进了校验面
  write(path.join(root, '.github', 'actions-lock.json'), `${JSON.stringify({
    schema: 1, actions: { 'actions/checkout': { [SHA_A]: '2026-12-03' } },
  }, null, 2)}\n`);
  const badRun = checkActions(root);
  assert('199 未登记的引号 action 被拦下', badRun.status === 1, `${badRun.status} ${badRun.stdout}`);
  assertIncludes('199 报出未登记的具体 action', badRun.stderr, 'actions/setup-node');
}

// ② 意图到期日的语义边界
function G199B() {
  group('199 审计：意图到期只认显式 due 与接自焦点');

  assert('199 裸行尾日期不算意图日期', intentDueOf('- 收尾（2020-01-01）', 7) === null, String(intentDueOf('- 收尾（2020-01-01）', 7)));
  assert('199 半角 due 生效', intentDueOf('- 收尾 (due:2020-01-05)', 7) === '2020-01-05', String(intentDueOf('- 收尾 (due:2020-01-05)', 7)));
  assert('199 全角 due 生效', intentDueOf('- 收尾（due：2020-01-05）', 7) === '2020-01-05', String(intentDueOf('- 收尾（due：2020-01-05）', 7)));
  assert('199 接自焦点按换防日 + 缓冲推算', intentDueOf('- 收尾（接自焦点 2020-01-01）', 7) === '2020-01-08', String(intentDueOf('- 收尾（接自焦点 2020-01-01）', 7)));

  // 集成：预演时只有显式 due 的那条被算作过期意图，裸日期那条不动
  const s = sandbox();
  kom(['init', '--global'], s);
  kom(['init'], s);
  write(path.join(MEM(s), 'open-loops.md'), [
    '# 未竟事项（open-loops）',
    '',
    '最后更新：2020-01-01',
    '',
    '## 当前焦点',
    '',
    '- [ ] 焦点',
    '',
    '## 下一步',
    '',
    '- 裸日期条目（2020-01-01）',
    '- 显式到期条目 (due:2020-01-01)',
    '',
    '## 悬而未决',
    '',
    '- [ ] 无',
    '',
    '## 备注 / 现场状态',
    '',
    '- 无',
    '',
  ].join('\n'));
  const r = kom(['tidy', '--dry-run'], s);
  assert('199 tidy 预演退出 0', r.code === 0, r.out + r.err);
  assertIncludes('199 只把显式 due 判为过期意图', r.out, '意图过期');
  assert('199 裸日期条目未被计入（不是 2 条）', !r.out.includes('意图过期（预演）：2 条') && !r.out.includes('2 条超过'), r.out);
}

// ③ 经验收录判定：词元比较 + 同行多标识符不被吞
function G199C() {
  group('199 审计：经验候选按词元判定且同行不互相遮蔽');

  const s = sandbox();
  kom(['init', '--global'], s);
  kom(['init'], s);
  const lesson = '- 同一行既有 `prefs.mjs` 又有 `EACCES`：读改写失败要分类。';
  for (const d of [DAYS_AGO(1), DAYS_AGO(2)]) {
    write(path.join(MEM(s), 'log', `${d}.md`), [
      `# ${d}`,
      '',
      '## 完成',
      '',
      '- 做事',
      '',
      '## 结论 / 踩坑',
      '',
      lesson,
      '',
    ].join('\n'));
  }
  // 经验分区只收录 prefs.mjs —— EACCES 在同一行，修复前会被「已收录即 return」整行跳过
  const conv = read(path.join(MEM(s), 'conventions.md')) || '';
  write(path.join(MEM(s), 'conventions.md'), `${conv.replace(/\s*$/, '')}\n\n## 经验 / 反模式\n\n- 做法：读 \`prefs.mjs\` 用 readForRewrite。\n`);

  const r = kom(['reflect'], s);
  assert('199 reflect 退出 0', r.code === 0, r.out + r.err);
  assertIncludes('199 同行未收录的标识符仍成候选', r.out, 'EACCES');
  assert('199 已收录的标识符不再列为候选', !/^\s+- prefs\.mjs（/m.test(r.out), r.out);
}

// 三段场景合用一个组号：注册行必须是 `fn: G199` 形态（G50 按此正则校验组号连续与命名一致）
function G199() {
  G199A();
  G199B();
  G199C();
}

export const groups = [
  { n: 199, fn: G199 },
];
