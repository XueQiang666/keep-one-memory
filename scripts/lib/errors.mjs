// errors.mjs — 错误分级原语（A8 叶模块；零依赖）
// 库层只抛不退出，入口按标记分流：user / env(invariant) / invariant；base.mjs 再导出。

// ---------- 错误分级（F2-a 原语：库层只抛不退出，退出收敛到入口） ----------
//
// 三类错误与处置口径（调用方按标记分流，不解析文案）：
//   user      用户输入 / 配置值非法（参数缺失、取值越界、开关冲突）
//             —— 入口 fail() 退出 1 给中文原因；库层用 userError() 抛，绝不静默降级
//   env       环境读失败（文件缺失、坏 JSON、权限/占用、目录占位）
//             —— 抛带 komEnv / komRead 标记的错误；数据源可跳过的加 { degradable: true }，
//                调用方按 isDegradable(e) 决定降级（降级不得让用户损失主路径能力）
//   invariant 内部不变量违约（状态机越界、账本自相矛盾、必需前置未建立）
//             —— 抛带 komInvariant 标记的错误，禁止被宽 catch 静默吞掉
//
// 标记模式复用 komRead（io.mjs readForRewrite）与 komWrite（io.mjs writeText）既有契约：
// komRead 语义不变（不可读的读改写必须抛出，避免把不可读文件当空文件覆盖）。
export const ERR = { USER: 'user', ENV: 'env', INVARIANT: 'invariant' };

export function errorOf(cls, msg, opts = {}) {
  const err = new Error(msg);
  err.komClass = cls;
  if (cls === ERR.USER) err.komUser = true;
  if (cls === ERR.ENV) { err.komEnv = true; err.komRead = true; }
  if (cls === ERR.INVARIANT) err.komInvariant = true;
  if (opts.degradable) err.komDegradable = true;
  if (opts.cause) err.cause = opts.cause;
  return err;
}
export const userError = (msg, opts) => errorOf(ERR.USER, msg, opts);
export const envError = (msg, opts) => errorOf(ERR.ENV, msg, opts);
export const invariantError = (msg, opts) => errorOf(ERR.INVARIANT, msg, opts);
export function isDegradable(e) { return !!(e && e.komDegradable === true); }
