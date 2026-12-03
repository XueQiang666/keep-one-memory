// report.mjs — 报表分节执行与问题计数（status / doctor 共用）。
// 大函数拆节后，逐节输出顺序、问题/警告计数和退出码必须仍由同一处收口；
// 各节只拿 report 句柄，不再各自维护一份局部计数器。
import { info, ok, warn } from './base.mjs';

export function createReport() {
  const state = { issues: 0, warnings: 0 };
  return {
    bad(message) { warn(message); state.issues++; },
    caution(message) { warn(message); state.warnings++; },
    info,
    ok,
    warn,
    state,
    finish({ failOnIssues = false } = {}) {
      if (state.issues || state.warnings) {
        info(`问题 ${state.issues} 项 / 警告 ${state.warnings} 条，见上方 ! 行`);
        if (failOnIssues && state.issues) process.exitCode = 1;
      } else {
        ok('体检通过：未发现问题');
      }
    },
  };
}

export function runSections(sections, context) {
  // CR-019：节可以返回一个对象，表示「本节算出的、后续节要用的东西」，统一并入 context。
  // 早先的写法是在节函数体里直接改 context 的字段，调用顺序一变就静默拿到 undefined；
  // 返回值合并把「谁供数、谁用数」变成显式契约。返回非对象（undefined / 计数器等）时忽略。
  for (const section of sections) {
    const produced = section(context);
    if (produced && typeof produced === 'object' && !Array.isArray(produced)) Object.assign(context, produced);
  }
}
