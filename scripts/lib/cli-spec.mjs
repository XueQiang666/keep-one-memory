// cli-spec.mjs — 命令/开关声明源（A3 试点：focus / log；O-05 拍板暂不做全量迁移）
// 选项名、是否带值、所属命令与帮助文案只在这里声明；args.mjs 的适用性/白名单由本文件派生。
// usage.mjs 的帮助段只对已接入 specUsage 的命令（当前 focus / log）自动生成，其余命令仍手写；
// command-reference.md 全量保留手写，由自测守卫逐开关对账。
// 增量规则：
//   1) 全新命令：在 cli-spec.mjs 声明并接入 usage.mjs 的 specUsage 展示，文档仍手写并过对账守卫；
//   2) 给旧命令加开关：必须把整条命令迁入 cli-spec.mjs；或维持 args.mjs 的 CMD_SWITCHES 按命令并集
//      （不丢旧开关）并保留「不丢旧开关」回归测试；
//   3) 非试点命令仍走 args.mjs 的 LEGACY_CMD_SWITCHES 旧表，不在增量里顺手搬。

export const COMMAND_SPECS = {
  focus: {
    usage: [
      '  kom focus "一句话" [--keep-old|--done] [--if-ver <指纹>] [--redact]',
      '                             只刷新 open-loops 当前焦点；旧焦点默认以「被新焦点取代」进当日 log「换防」；',
      '                             --keep-old 以换防快照留在「下一步」，--done（或旧焦点已完成态）进 log「完成」；',
      '                             写入成功后顺手转存超 tidy.days 的换防快照与完成态勾行（活环留桩，零转存不输出）',
      '                             --redact 命中已知密钥格式时脱敏后再写（默认整笔拒写，不回显原文）',
    ],
    options: {
      'if-ver': { value: '<指纹>', help: '写前校验 MEMVER，不符则拒写（防并行覆盖）' },
    },
    flags: {
      'keep-old': { help: '旧焦点以换防快照留在「下一步」' },
      done: { help: '旧焦点（或已完成态）进 log「完成」' },
      redact: { help: '命中已知密钥格式时脱敏后再写（默认拒写）' },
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
      '           [--redact]        命中已知密钥格式时脱敏后再写入（默认整笔拒写；带 --focus 时正文与焦点分别脱敏）',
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
      redact: { help: '命中已知密钥格式时脱敏后再写入（默认整笔拒写）' },
    },
  },
};

export function specSwitches(spec) {
  return {
    options: Object.keys(spec.options || {}),
    flags: Object.keys(spec.flags || {}),
  };
}
