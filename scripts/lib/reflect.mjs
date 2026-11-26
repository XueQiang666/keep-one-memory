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

export function cmdReflect(args) {
  const apply = !!args.flags.apply;
  const words = !!args.flags.words;
  if (args.flags.global) {
    if (apply || words || args.options.dismiss || args.options.undismiss || args.options.learn || args.options.unlearn
      || args.flags['list-dismissed'] || args.flags['list-learned'] || args.flags.eval || args.flags.replay) {
      throw userError('--global 只出报告：不与 --apply / --words / --dismiss / --learn / --eval / --replay 同用（全局层不自动改写）');
    }
    cmdReflectGlobal();
    return;
  }
  if (args.flags['stale-ok']) {
    if (apply || words || args.flags.replay) throw userError('--stale-ok 只消音提醒，不跑检测或重放；要检测请去掉 --stale-ok');
    cmdReflectStaleOk(requireProject());
    return;
  }
  if (args.flags.cold) {
    // 条目生命周期（M9）：只读查询 + 只落指标；与其他改写/度量模式互斥（同 --replay 的待遇）
    const proj = requireProject();
    if (apply || words || args.flags.eval || args.flags.replay || args.flags.assert || args.flags.global) {
      throw userError('--cold 是条目生命周期查询，不与 --apply/--words/--eval/--replay/--assert/--global 同用');
    }
    if (args.options.dismiss || args.options.undismiss || args.flags['list-dismissed']) throw userError('--cold 不与 --dismiss/--undismiss/--list-dismissed 同用');
    if (args.options.learn || args.options.unlearn || args.flags['list-learned']) throw userError('--cold 不与 --learn/--unlearn/--list-learned 同用');
    cmdCold(proj, args);
    return;
  }
  if (args.flags.assert) {
    // 断言冒烟（M10）：只读验证 + 只落指标；失败断言只提案不落笔
    const proj = requireProject();
    if (apply || words || args.flags.eval || args.flags.replay || args.flags.cold || args.flags.global) {
      throw userError('--assert 是断言冒烟，不与 --apply/--words/--eval/--replay/--cold/--global 同用');
    }
    if (args.options.dismiss || args.options.undismiss || args.flags['list-dismissed']) throw userError('--assert 不与 --dismiss/--undismiss/--list-dismissed 同用');
    if (args.options.learn || args.options.unlearn || args.flags['list-learned']) throw userError('--assert 不与 --learn/--unlearn/--list-learned 同用');
    cmdAssert(proj);
    return;
  }
  if (words && !apply) throw userError('--words 需与 --apply 同用（kom reflect --apply --words）；单独 --words 容易误以为只是预览');
  if (args.flags.replay) {
    const proj = requireProject();
    if (apply || words) throw userError('--replay 是漏检重放（只读），不与 --apply/--words 同用');
    if (args.flags.eval) throw userError('--replay 与 --eval 二选一：前者重放漏检账本，后者跑全套质量度量');
    if (args.options.dismiss || args.options.undismiss || args.flags['list-dismissed']) throw userError('--replay 不与 --dismiss/--undismiss/--list-dismissed 同用');
    if (args.options.learn || args.options.unlearn || args.flags['list-learned']) throw userError('--replay 不与 --learn/--unlearn/--list-learned 同用');
    cmdReplay(proj, args);
    return;
  }
  if (args.flags.eval) {
    const proj = requireProject();
    if (apply || words || args.flags.replay) throw userError('--eval 是度量，不与 --apply/--words/--replay 同用');
    cmdEval(proj, args);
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
