// args.mjs — 参数层：开关白名单 / 按命令适用性 / 解析
// 由 scripts/kom.mjs 拆分而来；零依赖，Node 18+。


import { safeCommandToken, userError } from './base.mjs';
import { COMMAND_SPECS, specSwitches } from './cli-spec.mjs';

export { safeCommandToken };

// ---------- 参数解析与入口 ----------

const LEGACY_VALUE_OPTIONS = ['dir', 'path', 'pairwise', 'focus', 'doc', 'ver', 'residue', 'days', 'if-ver', 'src', 'sec', 'approve', 'confirm', 'revoke', 'ack', 'scope', 'dismiss', 'undismiss', 'learn', 'unlearn', 'reason', 'eval-file', 'since', 'until', 'as-of', 'basis', 'from', 'with', 'out', 'scale', 'bloat', 'rounds', 'format', 'cwd', 'target', 'entry', 'port', 'force-own', 'show', 'around', 'n'];
const LEGACY_BOOL_FLAGS = ['global', 'project', 'force', 'note', 'open', 'no-open', 'clear', 'dry-run', 'style', 'tool', 'stale-ok', 'all', 'apply', 'words', 'list-dismissed', 'list-learned', 'cross', 'metrics', 'eval', 'regen', 'wrapup-ok', 'replay', 'cold', 'assert', 'drop', 'json', 'verbose', 'link', 'team', 'no-hook', 'hook', 'fix-credentials', 'hooks', 'check', 'anchors', 'repair', 'yes', 'no-wire', 'force-own-all', 'rewrite', 'fix', 'fix-dates', 'approvals', 'keep-old', 'done', 'index', 'redact'];
const SPEC_SWITCHES = Object.fromEntries(Object.entries(COMMAND_SPECS).map(([cmd, spec]) => [cmd, specSwitches(spec)]));
export const VALUE_OPTIONS = [...new Set([
  ...LEGACY_VALUE_OPTIONS,
  ...Object.values(SPEC_SWITCHES).flatMap(r => r.options),
])];
export const BOOL_FLAGS = [...new Set([
  ...LEGACY_BOOL_FLAGS,
  ...Object.values(SPEC_SWITCHES).flatMap(r => r.flags),
])];

// 可重复的值开关：--force-own <路径> 可以给多次（逐条确认「指向其他目录」的安装点）。
// 其余值开关重复出现仍报错——多义重复值会静默改变行为。
const REPEATABLE_VALUE_OPTIONS = ['force-own', 'for'];

// 只读模式：读命令在 CI / 只读文件系统上使用时，关闭 last-read 指纹与批次自动认领等写副作用。
// 写命令在入口统一拒收。
export function readOnlyMode() {
  return process.env.KOM_READ_ONLY === '1';
}

// 只读模式（KOM_READ_ONLY=1）放行表（声明式）：整条只读的命令列在 READ_ONLY_COMMANDS；
// 其余命令只放行纯读子模式（READ_ONLY_SUBMODES），match(args) 为真才放行（args 已移走命令名）。
// 纯读 = 不写任何记忆 / 配置 / 指标：reflect --eval/--replay/--cold/--assert 与 improve（写 metrics）不在此表。
export const READ_ONLY_COMMANDS = ['recall', 'boot', 'status', 'memver', 'search', 'drift', 'doctor', 'ui', 'merge', 'sync'];

export const READ_ONLY_SUBMODES = [
  { cmd: 'batch', label: 'batch list', match: a => a.positional[0] === 'list' },
  { cmd: 'config', label: 'config 查看', match: a => !['set', 'unset'].includes(a.positional[0]) },
  { cmd: 'tidy', label: 'tidy --dry-run', match: () => true, prepare: a => { a.flags['dry-run'] = true; } },
  { cmd: 'forget', label: 'forget --dry-run', match: a => !!a.flags['dry-run'] },
  { cmd: 'handoff', label: 'handoff check', match: a => a.positional[0] === 'check' },
  { cmd: 'pitfall', label: 'pitfall list|show|check|brief|borrow（只读列表）', match: a => ['list', 'show', 'check', 'brief'].includes(a.positional[0]) || (a.positional[0] === 'borrow' && !a.positional[1]) },
  { cmd: 'reflect', label: 'reflect --list-dismissed|--list-learned',
    match: a => (!!a.flags['list-dismissed'] || !!a.flags['list-learned'])
      && !a.options.dismiss && !a.options.undismiss && !a.options.learn && !a.options.unlearn
      && !['apply', 'words', 'eval', 'replay', 'regen', 'cold', 'assert', 'stale-ok'].some(f => a.flags[f]) },
  { cmd: 'pref', label: 'pref --approvals',
    match: a => !!a.flags.approvals && !a.positional.length
      && !a.options.approve && a.options.confirm === undefined && a.options.revoke === undefined && a.options.ack === undefined
      && !a.flags['stale-ok'] && !a.flags['fix-dates'] },
  { cmd: 'build', label: 'build --check', match: a => !!a.flags.check },
  { cmd: 'install', label: 'install --dry-run', match: a => !!a.flags['dry-run'] && !a.flags.repair },
  { cmd: 'editors', label: 'editors [list]', match: a => !a.positional[0] || a.positional[0] === 'list' },
];

export function readOnlyRule(cmd, args) {
  if (READ_ONLY_COMMANDS.includes(cmd)) return { cmd, label: cmd };
  const a = args && args.flags && args.positional ? args : { flags: {}, options: {}, positional: [] };
  return READ_ONLY_SUBMODES.find(r => r.cmd === cmd && r.match(a)) || null;
}

export function readOnlyAllowedText() {
  return [...READ_ONLY_COMMANDS, ...READ_ONLY_SUBMODES.map(r => r.label)].join(' / ');
}

// 首装自动启控制台的门槛：只有首次自举 + 交互终端才启；预演、只读、--no-console 一律不启。
// 非 TTY（CI、脚本、管道）必须跳开，否则 npx 安装会挂在控制台进程上不返回。
export function shouldAutoConsole({ firstInstall, dry = false, readOnly = false, noConsole = false, tty = false } = {}) {
  return !!firstInstall && !dry && !readOnly && !noConsole && !!tty;
}

// 开关适用性按命令校验：parseArgs 只拒未知开关，而功能类开关指错了命令
// （如 recall --days、focus --note）会被静默接受再忽略——同样是无声失效，一并拒收
// LEGACY_CMD_SWITCHES 只放尚未迁入 cli-spec 的旧命令；CMD_SWITCHES 按命令并集合并
// （同命令的旧表项与 cli-spec 声明取并集，不丢旧开关）：试点命令 focus/log 只在 cli-spec 声明。
// 增量规则见 cli-spec.mjs 顶部（全新命令走 cli-spec；给旧命令加开关须整命令迁入，
// 或先确保 CMD_SWITCHES 按命令并集合并并补「不丢旧开关」测试）。
const LEGACY_CMD_SWITCHES = {
  init:    { options: ['dir'], flags: ['global', 'no-hook'] },
  install: { options: ['target', 'force-own'], flags: ['link', 'hook', 'dry-run', 'force', 'repair', 'yes', 'no-wire', 'force-own-all'] },
  setup:   { options: [], flags: ['dry-run', 'force', 'no-hook'] },
  wire:    { options: [], flags: ['force', 'rewrite'] },
  editors: { options: [], flags: [] },
  unwire:  { options: [], flags: ['project', 'force'] },
  forget:  { options: ['dir', 'path'], flags: ['force', 'dry-run'] },
  recall:  { options: [], flags: ['verbose'] },
  boot:    { options: ['format', 'cwd', 'entry'], flags: ['verbose'] },
  hook:    { options: ['target'], flags: [] },
  status:  { options: [], flags: ['cross', 'wrapup-ok', 'metrics'] },
  memver:  { options: [], flags: [] },
  search:  { options: ['scope', 'since', 'until', 'as-of', 'show', 'around', 'n'], flags: ['all', 'index'] },
  reflect: { options: ['if-ver', 'dismiss', 'undismiss', 'learn', 'unlearn', 'reason', 'eval-file'], flags: ['apply', 'words', 'list-dismissed', 'list-learned', 'eval', 'replay', 'regen', 'global', 'stale-ok', 'cold', 'assert'] },
  pref:    { options: ['src', 'sec', 'approve', 'confirm', 'revoke', 'ack'], flags: ['style', 'tool', 'stale-ok', 'fix-dates', 'approvals', 'redact'] },
  tidy:    { options: ['days'], flags: ['dry-run', 'global'] },
  handoff: { options: ['if-ver'], flags: [] },
  release: { options: ['doc', 'if-ver'], flags: [] },
  drift:   { options: [], flags: ['anchors'] },
  harvest: { options: ['days'], flags: [] },
  doctor:  { options: [], flags: ['team', 'fix-credentials', 'hooks', 'fix', 'yes'] },
  build:   { options: [], flags: ['check'] },
  merge:   { options: [], flags: ['json'] },
  sync:    { options: [], flags: ['json'] },
  config:  { options: ['basis', 'if-ver'], flags: [] },
  improve: { options: [], flags: [] },
  capture: { options: ['entry'], flags: ['drop', 'hook'] },
  bench:   { options: ['from', 'with', 'scale', 'pairwise', 'bloat', 'rounds'], flags: ['json', 'verbose'] },
  ui:      { options: ['out'], flags: ['open'] },
  console: { options: ['port'], flags: ['no-open', 'force'] },
};
// 同命令的旧表项与 cli-spec 声明取并集（不丢旧开关），同名命令不再整条替换。
export function mergeCmdSwitches(legacy, spec) {
  const merge = (a = [], b = []) => [...new Set([...a, ...b])];
  return { options: merge(legacy?.options, spec?.options), flags: merge(legacy?.flags, spec?.flags) };
}
export const CMD_SWITCHES = Object.fromEntries(
  [...new Set([...Object.keys(LEGACY_CMD_SWITCHES), ...Object.keys(SPEC_SWITCHES)])]
    .map((k) => [k, mergeCmdSwitches(LEGACY_CMD_SWITCHES[k], SPEC_SWITCHES[k])]),
);
// batch 按子命令细分：new 才有 --doc/--force，done 才有 --ver/--residue，residue 才有 --clear，list 只读无开关
export const BATCH_SWITCHES = {
  new:     { options: ['doc', 'if-ver'], flags: ['force'] },
  add:     { options: ['if-ver'], flags: [] },
  start:   { options: ['if-ver'], flags: [] },
  done:    { options: ['ver', 'residue', 'if-ver'], flags: [] },
  residue: { options: ['if-ver'], flags: ['clear'] },
  list:    { options: [], flags: [] },
  close:   { options: ['if-ver'], flags: ['force'] },
  adopt:   { options: [], flags: [] },
};

export function assertSwitches(cmd, args, rule) {
  // 记录当前命令与「它是否接受 --if-ver」：CAS 拒写文案要据此决定给不给「带当前指纹强写」的
  // 建议。给一个本命令用不上的开关名比不给更糟——用户照做会撞上「开关 --if-ver 不适用于 tidy」，
  // 而真正该做的是 kom recall 重读。单点在这里，所有命令（含 batch 子命令）都经过本函数。
  args.cmd = cmd;
  // 未登记命令（rule 缺失）不假设「不支持」：保守沿用旧行为，避免剥夺它本来可用的强写路径。
  args.canForce = !rule || !Array.isArray(rule.options) ? true : rule.options.includes('if-ver');
  if (!rule) return;
  const allowed = new Set([...rule.options, ...rule.flags]);
  const extra = [...Object.keys(args.options), ...Object.keys(args.flags)].filter(k => !allowed.has(k));
  if (extra.length) {
    const legal = [...rule.options, ...rule.flags].map(k => `--${k}`);
    throw userError(`开关 ${extra.map(k => `--${k}`).join(' ')} 不适用于 ${cmd}。${cmd} 合法开关：${legal.length ? legal.join(' ') : '（无）'}\n`
      + `  开关指错命令会被静默忽略、功能无声失效，故一律报错`);
  }
}

// 未知开关的「合法开关」按命令收敛（R7）：首个位置参数是已登记命令时只列该命令可用开关，
// 批次命令再按子命令细分（batch 无子命令时列批次子命令表的并集）；没有命令或命令未登记返回 null，
// 调用方回落全量清单。查表一律 Object.hasOwn：constructor / toString 等原型链键不是已登记命令。
function commandSwitchesOf(tokens) {
  const [cmd, sub] = tokens;
  if (!cmd) return null;
  if (cmd === 'batch') {
    if (sub) {
      const rule = Object.hasOwn(BATCH_SWITCHES, sub) ? BATCH_SWITCHES[sub] : null;
      return rule ? [...rule.options, ...rule.flags] : null;
    }
    return [...new Set(Object.values(BATCH_SWITCHES).flatMap(r => [...r.options, ...r.flags]))];
  }
  const rule = Object.hasOwn(CMD_SWITCHES, cmd) ? CMD_SWITCHES[cmd] : null;
  return rule ? [...rule.options, ...rule.flags] : null;
}

// 值开关 `--k v` 形式会不会吞掉下一项：`--k`（无 `=`）后紧跟非空且不以 `--` 开头的参数。
// 向后扫描（upcomingPositional）与 parseArgs 主循环共用这一判定，避免两处各写一份吞值规则。
function takesNextValue(argv, j) {
  const a = argv[j];
  if (typeof a !== 'string' || !a.startsWith('--')) return false;
  const body = a.slice(2);
  if (body.includes('=') || !VALUE_OPTIONS.includes(body)) return false;
  const next = argv[j + 1];
  return next !== undefined && !next.startsWith('--') && !!next.trim();
}

// 未知开关可能出现在命令之前（kom --bogus recall）：向后扫出尚未解析的位置参数，
// 与主循环同口径（值开关吞掉的下一项不算位置参数）。
function upcomingPositional(argv, start) {
  const out = [];
  for (let j = start; j < argv.length && out.length < 2; j++) {
    if (argv[j].startsWith('--')) {
      if (takesNextValue(argv, j)) j++;
      continue;
    }
    out.push(argv[j]);
  }
  return out;
}
export function parseArgs(argv) {
  const flags = {};
  const options = {};
  const positional = [];
  const seenValues = new Set();
  // 可重复值开关：累加为数组；其余值开关重复出现仍报错（多义重复值会静默改变行为）
  const setValue = (key, v) => {
    if (REPEATABLE_VALUE_OPTIONS.includes(key)) {
      options[key] = [...(Array.isArray(options[key]) ? options[key] : []), v];
    } else {
      options[key] = v;
    }
  };
  // 白名单外一律拒绝：拼错开关（--if-verse）或缺值会让写保护静默消失且退出码 0，
  // 这比直接报错危险得多（审计 D1）
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    // `--` 结束符（R8）：独立的两个连字符即停止开关解析，其后参数原样按位置参数处理——
    // 以 `--` 开头的文本（kom log -- "--x 开头"）才能录入；`--` 之前的开关照常解析。
    if (a === '--') {
      for (let k = i + 1; k < argv.length; k++) positional.push(argv[k]);
      break;
    }
    if (a.startsWith('--')) {
      const body = a.slice(2);
      const eq = body.indexOf('=');
      const key = eq !== -1 ? body.slice(0, eq) : body;
      if (!VALUE_OPTIONS.includes(key) && !BOOL_FLAGS.includes(key)) {
        const tokens = positional.length >= 2 ? positional : [...positional, ...upcomingPositional(argv, i + 1)];
        const scoped = commandSwitchesOf(tokens);
        const legal = (scoped ?? [...VALUE_OPTIONS, ...BOOL_FLAGS]).map(k => `--${k}`);
        throw userError(`未知开关 --${key}。合法开关：${legal.length ? legal.join(' ') : '（无）'}\n`
          + `  写保护开关拼错会静默失效（如 --if-verse），故一律拒绝而不放行`);
      }
      if (VALUE_OPTIONS.includes(key)) {
        if (seenValues.has(key) && !REPEATABLE_VALUE_OPTIONS.includes(key)) throw userError(`值开关 --${key} 重复出现；请只保留一个值`);
        seenValues.add(key);
      }
      if (eq !== -1) {
        // 布尔开关带 =值 会落进 options 而不是 flags，静默错路由（如 --note=true 写错分区）——直接拒收
        if (BOOL_FLAGS.includes(key)) {
          throw userError(`布尔开关 --${key} 不接受取值（收到 --${key}=${body.slice(eq + 1)}），请直接写 --${key}`);
        }
        const v = body.slice(eq + 1);
        // 值开关的空值一律拒收（多义空值会静默改变行为：--days= 被 Number('') 当成 0＝全量转存，
        // --focus= 会先写日志再报错）；唯一例外是 --if-ver=——既有的「空 = 未提供」语义，
        // 由调用方用 last-read 兜底（assertVersion 不再把空串当期望值放行）
        if (!v.trim()) {
          if (key === 'if-ver') { options[key] = ''; continue; }
          throw userError(`--${key}= 需要一个值（例：--${key} <值>）\n`
            + '  空值不会被当成缺省：多义空值会静默改变行为（如 --days= 会被当成 0＝全量转存）');
        }
        setValue(key, v);
        continue;
      }
      if (VALUE_OPTIONS.includes(key)) {
        // 下一个参数是开关时不得吞成值：--focus --note 会把 --note 写成焦点文本，--note 不生效
        if (!takesNextValue(argv, i)) {
          const v = argv[i + 1];
          const why = v === '--'
            ? '（下一个参数 -- 是结束符，不能被当成值；请把值写在 -- 之前，或改用 --' + key + '=<值>）'
            : (v && v.startsWith('--') ? `（下一个参数 ${v} 是开关，不能被当成值）` : '');
          throw userError(`--${key} 需要一个值${key === 'if-ver' ? '（先跑 kom memver 取指纹；留空请写成 --if-ver=）' : `（例：--${key} <值>）`}${why}`);
        }
        setValue(key, argv[++i]);
        continue;
      }
      flags[key] = true;
    } else {
      positional.push(a);
    }
  }
  return { flags, options, positional };
}
