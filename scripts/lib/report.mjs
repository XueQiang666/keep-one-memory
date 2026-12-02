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
  for (const section of sections) section(context);
}
