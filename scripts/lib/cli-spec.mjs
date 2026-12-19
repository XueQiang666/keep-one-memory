// cli-spec.mjs — 命令/开关声明源（A3 试点：focus / log）
// 选项名、是否带值、所属命令与帮助文案只在这里声明；args.mjs 的适用性/白名单与 usage.mjs 的
// 帮助段都由本文件派生。command-reference.md 暂保留手写，由自测守卫逐开关对账。
// 新增开关只改本文件 + 文档（usage 自动跟随）；非试点命令仍走 args.mjs 的旧表。

export const COMMAND_SPECS = {
  focus: {
    usage: [
      '  kom focus "一句话" [--keep-old|--done] [--if-ver <指纹>]',
      '                             只刷新 open-loops 当前焦点；旧焦点默认以「被新焦点取代」进当日 log「换防」；',
      '                             --keep-old 以换防快照留在「下一步」，--done（或旧焦点已完成态）进 log「完成」；',
      '                             写入成功后顺手转存超 tidy.days 的换防快照与完成态勾行（活环留桩，零转存不输出）',
    ],
    options: {
      'if-ver': { value: '<指纹>', help: '写前校验 MEMVER，不符则拒写（防并行覆盖）' },
    },
    flags: {
      'keep-old': { help: '旧焦点以换防快照留在「下一步」' },
      done: { help: '旧焦点（或已完成态）进 log「完成」' },
    },
  },
  log: {
    usage: [
      '  kom log "摘要"             追加今日轨迹（默认进"完成"）；正文写 hit: <文件>[:<指纹>] 记一次记忆命中（旧行号写法仍认）',
      '           [--note]          进"结论 / 踩坑"（知识类，不催焦点；与 --open 互斥）',
      '           [--open]          进"未竟"（并提醒更新 open-loops）',
      '           [--focus "…"]     顺带刷新 open-loops 当前焦点（旧焦点去向前上，同样支持 --keep-old|--done，带 --focus 才可用）；',
      '                             写入接力棒后同样顺手转存过期快照与完成态勾行',
      '           [--if-ver <指纹>] 写前校验 MEMVER，不符则拒写（防并行覆盖）；',
      '                             缺省用读侧落盘的 last-read 指纹（recall/memver 刷新，写后自续）',
    ],
    options: {
      focus: { value: '"…"', help: '顺带刷新 open-loops 当前焦点（带 --focus 才可用）' },
      'if-ver': { value: '<指纹>', help: '写前校验 MEMVER，不符则拒写；缺省用 last-read 指纹' },
    },
    flags: {
      note: { help: '进「结论 / 踩坑」（知识类，不催焦点；与 --open 互斥）' },
      open: { help: '进「未竟」（并提醒更新 open-loops）' },
      'keep-old': { help: '旧焦点以换防快照留在「下一步」（带 --focus 时可用）' },
      done: { help: '旧焦点进 log「完成」（带 --focus 时可用）' },
    },
  },
};

export function specSwitches(spec) {
  return {
    options: Object.keys(spec.options || {}),
    flags: Object.keys(spec.flags || {}),
  };
}
