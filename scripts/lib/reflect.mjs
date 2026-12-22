// reflect.mjs — kom reflect v1：确定性反思（检测 + 机械应用）
// 选型复议（docs/plan/2026-11-15-memory-vision-vs-infra-review.md）R2 卡。
// 定位：脚本只做确定性检测与机械应用，不调用模型、不自动裁定冲突、不删除条目；
// 深度反思的语义判断（该问谁、该补什么定义）由 agent 在候选报告上处置。
// 零依赖，Node 18+。

import { CWD, userError } from './base.mjs';
import { isGlobalScopeKey } from './candidates.mjs';
import { findProject, requireProject } from './project.mjs';
import { cmdEval, cmdReplay } from './reflect-eval.mjs';
import { cmdDismiss, cmdLearned, cmdReflectGlobal, cmdReflectStaleOk } from './reflect-governance.mjs';
import { runProjectReflect } from './reflect-project.mjs';
import { cmdCold } from './lifecycle.mjs';
import { cmdAssert } from './assertions.mjs';

// AF-1 / CR-6：recall 直连只读面，不经由本 facade 传递写侧依赖。
export * from './reflect-read.mjs';
export * from './reflect-read-extra.mjs';
export { applyMergeDuplicates, applyAppendMissingTerms } from './reflect-project.mjs';
export { cmdEval, cmdReplay, EVAL_SEED_LIMIT, EVAL_SCHEMA, EVAL_HOLDOUT_PCT } from './reflect-eval.mjs';
export { cmdReflectGlobal, dismissReflectRemind } from './reflect-governance.mjs';

// 子模式互斥表：每个模式列出拒收的开关组；表驱动单点校验，避免逐分支手写漏项。
const REFLECT_SWITCHES = {
  apply: ['--apply', (a) => !!a.flags.apply],
  words: ['--words', (a) => !!a.flags.words],
  eval: ['--eval', (a) => !!a.flags.eval],
  replay: ['--replay', (a) => !!a.flags.replay],
  global: ['--global', (a) => !!a.flags.global],
  staleOk: ['--stale-ok', (a) => !!a.flags['stale-ok']],
  cold: ['--cold', (a) => !!a.flags.cold],
  assert: ['--assert', (a) => !!a.flags.assert],
  dismiss: ['--dismiss', (a) => !!a.options.dismiss],
  undismiss: ['--undismiss', (a) => !!a.options.undismiss],
  listDismissed: ['--list-dismissed', (a) => !!a.flags['list-dismissed']],
  learn: ['--learn', (a) => !!a.options.learn],
  unlearn: ['--unlearn', (a) => !!a.options.unlearn],
  listLearned: ['--list-learned', (a) => !!a.flags['list-learned']],
};
const REFLECT_MUTEX_GROUPS = {
  dismiss: ['dismiss', 'undismiss', 'listDismissed'],
  learn: ['learn', 'unlearn', 'listLearned'],
};
// 报告类模式彼此互斥，并共同拒收写侧与维护类开关组；新增模式只需在下方 MESSAGES 与
// REFLECT_SWITCHES 各登记一处，互斥关系按差集自动派生。
const REFLECT_MUTEX_COMMON = new Set(['apply', 'words', 'dismiss', 'learn']);
const REFLECT_MUTEX_MESSAGES = {
  global: (hits) => `--global 只出报告：不与 ${hits} 同用（全局层不自动改写）`,
  staleOk: (hits) => `--stale-ok 只消音提醒，不跑检测或重放：不与 ${hits} 同用；要检测请去掉 --stale-ok`,
  cold: (hits) => `--cold 是条目生命周期查询，不与 ${hits} 同用`,
  assert: (hits) => `--assert 是断言冒烟，不与 ${hits} 同用`,
  replay: (hits) => `--replay 是漏检重放（只读），不与 ${hits} 同用`,
  eval: (hits) => `--eval 是度量，不与 ${hits} 同用`,
};
function assertReflectMutex(mode, args) {
  const modes = new Set(Object.keys(REFLECT_MUTEX_MESSAGES));
  const conflictKeys = Object.keys(REFLECT_SWITCHES).filter(k => k !== mode && (REFLECT_MUTEX_COMMON.has(k) || modes.has(k)));
  const hits = [];
  for (const key of conflictKeys) {
    for (const sw of REFLECT_MUTEX_GROUPS[key] || [key]) {
      if (REFLECT_SWITCHES[sw][1](args)) hits.push(REFLECT_SWITCHES[sw][0]);
    }
  }
  if (hits.length) throw userError(REFLECT_MUTEX_MESSAGES[mode](hits.join(' / ')));
}

export function cmdReflect(args) {
  const apply = !!args.flags.apply;
  const words = !!args.flags.words;
  if (args.flags.global) {
    assertReflectMutex('global', args);
    cmdReflectGlobal();
    return;
  }
  if (args.flags['stale-ok']) {
    assertReflectMutex('staleOk', args);
    cmdReflectStaleOk(requireProject());
    return;
  }
  if (args.flags.cold) {
    // 条目生命周期（M9）：只读查询 + 只落指标；与其他改写/度量模式互斥（同 --replay 的待遇）
    assertReflectMutex('cold', args);
    cmdCold(requireProject(), args);
    return;
  }
  if (args.flags.assert) {
    // 断言冒烟（M10）：只读验证 + 只落指标；失败断言只提案不落笔
    assertReflectMutex('assert', args);
    cmdAssert(requireProject());
    return;
  }
  if (words && !apply) throw userError('--words 需与 --apply 同用（kom reflect --apply --words）；单独 --words 容易误以为只是预览');
  if (args.flags.replay) {
    assertReflectMutex('replay', args);
    cmdReplay(requireProject(), args);
    return;
  }
  if (args.flags.eval) {
    assertReflectMutex('eval', args);
    cmdEval(requireProject(), args);
    return;
  }
  const rawDismiss = (args.options.dismiss || args.options.undismiss || '').trim();
  const dismissGlobal = isGlobalScopeKey(rawDismiss);
  if (args.options.learn || args.options.unlearn || args.flags['list-learned']) {
    if (apply || words) throw userError('--learn/--unlearn 是学习停用词维护，不与 --apply/--words 同用');
    if (args.options.dismiss || args.options.undismiss) throw userError('--learn/--unlearn 不与 --dismiss/--undismiss 同用：先判噪，够项目数再学');
    cmdLearned(args);
    return;
  }
  if (args.options.dismiss || args.options.undismiss || args.flags['list-dismissed']) {
    // 全局候选键（cross:/dup:）不要求项目层；列表在任意目录都能看两表
    const proj = (dismissGlobal || args.flags['list-dismissed']) ? findProject(CWD) : requireProject();
    cmdDismiss(args, proj, { globalScope: dismissGlobal });
    return;
  }
  runProjectReflect(requireProject(), args);
}
