import { loadDefaults } from './config.mjs';
import { SEARCH_MAX_SHOWN, SEARCH_PER_FILE_SHOWN, SEARCH_SNIPPET_LIMIT, SEARCH_STDOUT_LIMIT } from './search.mjs';
import { COMMAND_SPECS } from './cli-spec.mjs';

const specUsage = (cmd) => COMMAND_SPECS[cmd].usage.join('\n');

function usageNumbers() {
  let params = {};
  try { params = loadDefaults().params || {}; } catch { /* 默认值缺失由各命令自己报错 */ }
  const v = (k) => {
    const n = Number(params[k]?.value);
    return Number.isFinite(n) ? n : '?';
  };
  return {
    loopsHardKB: v('budget.loopsHardKB'),
    logDailyCapKB: v('budget.logDailyCapKB'),
    logTotalKB: v('budget.logTotalKB'),
    nextInjectItems: v('budget.nextInjectItems'),
    batonDigestKB: v('budget.batonDigestKB'),
    handoffMaxKB: v('handoff.maxKB'),
    handoffTtlHours: v('handoff.ttlHours'),
    latestLessonItems: v('recall.latestLessonItems'),
    latestLessonKB: v('recall.latestLessonKB'),
    recentDecisionItems: v('recall.recentDecisionItems'),
    recentDecisionKB: v('recall.recentDecisionKB'),
  };
}

export function usage() {
  const u = usageNumbers();
  console.log(`kom — keep-one-memory
  kom --help                打印本帮助（-h、help 同效，先于严格解析拦截）
  kom init --global          初始化全局记忆并向各编辑器指令文件写指针（KOM_HOME，默认 ~/.keep-one-memory）
  kom init [--dir <目录>]    项目初始化 .keep-memory + 全局登记 + 仓库 AGENTS.md 指针
                             自动探测上层记忆层与 git 根，已有层沿用原位置（.keep-memory / docs/memory）
                             子目录另立记忆层需显式 --dir；同一项目根已有另一层时 --dir 拒绝（会遮蔽）
                             --dir 只接受 .keep-memory 或 docs/memory（记忆层必须能被自动发现）
  kom install [--link] [--hook] [--dry-run] [--force]  一键接入：Node 预检 + 全局层 + 编辑器指针
                             --link 技能目录链接（继承型宿主只落 ~/.agents/skills，不重复铺宿主目录）
                             --hook 同时给已检测到的宿主装 SessionStart / SessionEnd 钩子
                             幂等；不建项目层；--dry-run 只报告不写；--force 越过临时目录护栏（防死链）
                             目标已有更高版本时拒绝覆盖（防降级）并说明双方版本，需 --force 才回退
  kom setup [--dry-run] [--no-hook] [--force]  首次加载自检：通用安装器（npx skills add / 手工拷贝）
                             只复制文件、不执行脚本，装完跑一次。当前副本不在 ~/.agents/skills 时
                             先自举到该稳定落点，再 install --link --hook（幂等）
                             稳定落点已有更高版本时拒绝覆盖并说明双方版本，需 --force 才回退
  kom install --repair [--target <目录>] [--yes] [--force] [--force-own <路径>] [--force-own-all] [--no-wire]
                             部署修复：把技能安装点收敛到同一目标（缺省＝当前运行这份本体）
                             默认只预演不动盘，--yes 才落盘；「指向其他目录」默认不碰，
                             需 --force-own <路径>（可重复）或 --force-own-all 显式确认
                             安装点版本比来源新（目录重拷 / 链接改指都算）时预演标「会降级」并跳过，--force 才回退；
                             同版本但内容不同的重拷，预演写明差异处数
                             旧拷贝重拷前备份到 <全局层>/local/console-backup/；落盘后默认带 wire
  kom editors register <目录> | list
                             登记装了技能副本但没登记的编辑器目录（写全局 editors.json；不移动任何文件）
                             登记后 wire 维护指针、install --repair 收敛它的技能副本
  kom build [--check]        构建标准安装包 dist/skill：只含运行时交付物，附 dist/skill.manifest.json
                             链接/拷贝安装与 doctor 比对都以它为源；--check 只校验是否与仓库一致（不一致退出 1）
  kom wire [--rewrite]        （重）写全局指针：装新编辑器 / 改 KOM_HOME / 换机器后重跑
                             指针块脚本路径指向别的副本时默认报错不改写（--rewrite 才改）
                             自定义入口 KOM_HOME/editors.json（init --global 自动创建含填写样例）
                             KOM_HOME 指向系统临时目录而编辑器配置根为真实目录时拒写（--force 确认）；
                             内联 profile「沟通与协作」前 5 条进指针块（指针死链时偏好仍必达）
  kom unwire [--project]     卸载指针块（默认全局层）：只拆指针不删记忆数据，重新接入跑 wire / init
  kom forget [--dir <路径>] [--path <登记路径>] [--dry-run]  从全局登记册退册（默认仅当前项目，按项目名匹配块内行；非项目目录拒收）
                             --dry-run 同时预览块内/块外匹配行与生命周期状态，不写盘
                             --dir 指项目根路径（也可直接给记忆层目录，自动回退到其项目根）
                             --path 按确切登记路径只删那一行（与 --dir 同用时名字取 --dir、路径筛选取 --path）
                             块外同名行（旧格式残留/手工）需 --force 确认；只退册不删数据，彻底退出配合 unwire --project
  kom recall [--verbose]     开场清单（必读集：全局偏好 2 + 接力棒 + 近 1 日志；INDEX 标 NAV 导航按需读，
                             glossary/conventions/decisions/toolchain 按需）+ git 现场证据
                             （接力棒 >${u.batonDigestKB}KB 时摘要注入：焦点 + 下一步前 ${u.nextInjectItems} 条 + 现场，全文按需读；
                             另给近 7 天日志摘要：每篇「完成」前 2 条；「结论/踩坑」最近 1 篇前
                             recall.latestLessonItems 条（默认 ${u.latestLessonItems}，字节上限 recall.latestLessonKB 默认 ${u.latestLessonKB}KB）、
                             更早每天 1 条；有未注入时给「另有 N 条未注入」与读取路径）；
                             最近决策（DECISION 行）：给最近 recall.recentDecisionItems 条（默认 ${u.recentDecisionItems}，
                             字节上限 recall.recentDecisionKB 默认 ${u.recentDecisionKB}KB）决策标题 + 日期，--verbose 全量；
                             默认折叠观测/教学类行为一行计数，--verbose 全量展开
  kom boot [--format=plain|json] [--cwd <目录>] [--entry <宿主入口>] [--verbose]  hook 专用开场：与 recall 同一份只读清单
                              （不改共享记忆，只写读侧指纹 cmd=boot；entry 供宿主运行回执归属）；cwd 缺省取 stdin 事件里的项目根；
                              --verbose 与 recall 同源全量展开观测/教学类行
  kom hook install|status|uninstall [--target=workbuddy|workbuddy-ai|codebuddy|qoder|qoder-cn|trae|trae-cn|kimi-code|miaoshou|dsh|minimax|codex]
                              装 SessionStart + SessionEnd 钩子：开场读记忆由宿主执行，散场落取证（capture --hook）
                              WorkBuddy 两版 / Qoder 两版 / Trae 两版 / Kimi Code / MiniMax Code / Codex CLI 写 json 格式，CodeBuddy 写 plain；
                              妙手安装 chat.hooks App Extension，不改 Desktop 内部 shell hook 配置；
                              Trae 的全局配置是 hooks.json，且六类事件里没有 SessionEnd（只装开场）；
                              Kimi Code 是唯一的 TOML 宿主：写 ~/.kimi-code/config.toml 的 [[hooks]] 块，
                              字段只认 event/matcher/command/timeout；装完需重启编辑器生效
  kom status [--cross] [--wrapup-ok] [--metrics]  两层记忆健康度摘要（缺省 ≤10 行）；--metrics 展开全部仪表（全局最后更新 / 开场注入量 / 复用信号 / 决策体积等，口径不变）
                             --cross 加扫已登记项目的跨项目模式候选（字面 2-gram 聚类，≥2 项目同模式提名；只提名不提升）
                             --wrapup-ok 收尾断链提醒消音 3 天（今天有记忆写入却无今日日志时 status/recall 轻推）
  kom memver                 只输出 MEMVER 指纹（写前对账的轻量检查）
  kom search <关键词…>        跨层检索记忆：全局层 + 项目层（含日志/归档/批次卡/踩坑库）+ INDEX「关联层」，标题链＋条目内 AND
                             [--index] 紧凑索引：每行含完整 id 与帧内标题（估算 ≤60 token），用 --show <id> 展开
                             [--show <id>] 按 id（<label>:<指纹> 或裸指纹）展开单条完整正文与元数据/状态/指令标注（不套 800 码点截断）
                             [--around <id>] [--n 1..10] 看锚点所在文件前后各 n 条邻接条目（默认 2，单轮硬顶 10 条）
                             --index 与 --show/--around 互斥；--show/--around 不接受关键词与 --since/--until/--as-of（可用 --scope 收窄）
                             [--all] 扩到登记册全部项目层；[--scope all|decisions|open-loops|logs|batches|archive] 收窄内容类别
                             [--since YYYY-MM-DD] [--until YYYY-MM-DD] 按时间过滤：日志/批次按文件名日期，
                             其他文件优先取条目 @起..止 有效期（与查询区间相交算），无有效期才退回条目内首个日期；
                             无日期条目排除并计数（月报与区间相交算）
                             [--as-of YYYY-MM-DD] 回到某一天查：只排除「有 @起..止 且该日不在区间内」的条目；
                             无有效期的条目仍返回并计数「未标注时间」（默认检索语义不变）
                             条目可写有效期：@2026-09-10..2026-11-15，任一端可省（@起.. / @..止），闭区间；
                             已过期条目默认仍返回，状态标「已过期（止于 D）」并与 [已废弃] 同档降权
                             词面零命中或命中少于 3 条时用项目 glossary 词条做一次性同义扩展重查（备选词 OR、原词 AND，结果合并去重、来源随输出标注）
                             按相关性与状态排序，附来源 + 条目内容指纹（行号照显）；最多${SEARCH_MAX_SHOWN}条、每文件${SEARCH_PER_FILE_SHOWN}条、片段${SEARCH_SNIPPET_LIMIT}码点、总输出${SEARCH_STDOUT_LIMIT}字节
                             local/ 个人层与仓库代码不在范围；无命中不算错误（退出码 0）；
                             全类别真零命中（无读取失败、无时间过滤）自动记入漏检账本 local/reflect/misses.jsonl（同日同查询去重，只读模式不记）
   kom reflect [--apply] [--words]  确定性反思 v1（不调用模型）：重复结论条目 / [待确认] 老化（>14 天）/ glossary 缺词候选 / 漏检账本
                             --replay  漏检重放（M6）：对近 30 天 miss 行逐条重跑 searchMemory，输出「已修复（第 N 位）/ 仍漏 / 无法重放」+ 复发查询；结果落 metrics；零 miss 时先看自动账（待裁决行无期望不能重放，单列），再兜底跑冻结 eval 查询集的任务类用例
                             缺省只检测并回显报告 + 写候选区 local/reflect/<日期>.md；报告首行固定打印扫描量（零候选也打，区分「干净」与「没跑」）；--apply 机械应用：
                             重复结论的旧条目标 [已废弃]（保留最新，不删除、幂等），记当日日志审计；
                             --words 与 --apply 同用时把缺词候选登记为 glossary「待补定义」行（只登记不撰写，幂等、消毒管道字符）
                             --dismiss <词条> [--reason <原因>] 把判定为噪声的候选记入 local/reflect/dismissed.json，下次不再提
                             --undismiss <词条> 撤销；--list-dismissed 查看判噪记录
                             判噪回流：项目判噪词表会导出成全局匿名摘要（词 + 日期，不含原因正文）；
                             同一词在 ≥2 个项目被判噪后，--global 列出可确认项；
                             --learn <词> [--reason <原因>] 确认进学习停用词（所有项目不再提名）
                             --unlearn <词> 撤销；--list-learned 查看学习表（含来源项目与当前判噪数）
                             --eval [--eval-file <路径>] [--regen] 跑固定查询集（任务类主分 / canary / 负例分列）；
                                   自动生成的那份生成即冻结，--regen 才重建（重建后与历史分数不可比）
                             --global 全局层反思（profile/coding-style/toolchain，只报告不自动改写）
                             --stale-ok 反思提醒消音 14 天（提醒由新信号触发：新条目 / 新判噪 / 新 miss；不跑检测）
                             待确认永不自动改写，需 agent/用户处置；写路径走写锁 + 写前对账
   kom config [list|<参数名>]  参数现值与来源（默认 / 项目覆盖 / 跨项目锁定）；参数默认值单点在 config.defaults.json
  kom config set <参数名> <值> --basis "<依据指标>"   覆盖项目参数（scope=project），写 local/reflect/tuning.jsonl（[--if-ver <指纹>] 写前校验）
  kom config unset <参数名> --basis "<原因>"         撤销覆盖，回默认值（同样记账；[--if-ver <指纹>] 写前校验）
                             跨项目参数（cross.* / global.* / learned.* / reflect.stopwords）只能改 config.defaults.json
                             单点，写进项目配置直接报错——静默忽略会让人以为阈值已经改了
  kom config log             查看调参账本（日期 / 参数 / 旧值 → 新值 / 依据）
  kom improve                只读改进提案（M7）：汇总 metrics/候选/判噪/漏检/部署五证据面，
                             生成「证据 → 建议 → 验收 → 回滚」四段式提案；每条建议必须引用
                             证据键（term= / set= / file: / date=），无证据的规则模板拒收；
                             提案 0 条时逐条交代证据量与门槛（零提案 ≠ 零扫描）。只落 metrics，
                             不改写任何记忆；KOM_READ_ONLY=1 拒收（与 --eval 同类）
  kom pref "<结论>" [--sec <节名>] [--src <出处>] [--style|--tool] [--redact]
                             全局层沉淀跨项目偏好/习惯/工具约定：默认进入 local 待审队列，
                             返回 12 位编号；本人在交互终端执行 kom pref --approve <编号> 并输入口令，
                             或向用户复述条目、用户明确表示同意后带确认原话（非交互可用）：
                             kom pref --approve <编号> --confirm "<用户确认原话>"
                             代批门槛：正文不超过 200 字，且不含 URL / 命令片段 / 管道执行
                             （这类只能终端口令）；近 7 天的代批在 recall / status 各提示一行，须原样转给用户；
                             用户认可后代理执行 kom pref --ack <编号>，之后不再提示这条
                             --style 落 coding-style、--tool 落 toolchain、缺省 profile；
                             --sec 可选，省略时落「其他偏好」节并回显现有节名；同文条目拒绝重复
                             --redact 命中已知密钥格式时脱敏后再写（默认整笔拒写；--approve 不做自动脱敏）
                             全局层 14 天未进新条目时 recall/status 提醒（批准写入自灭；
                             --stale-ok 不落条目，消音 30 天）
  kom pref --revoke <编号>   撤销一条已批准的全局偏好：按批准回执定位并删除该行，留撤销回执；仅交互终端
  kom pref --ack <编号>      过目确认一条对话确认代批（用户认可后由代理执行）：之后 recall / status 不再提示它
  kom pref --approvals      列出已批准记录（方式 / 确认原话 / 时间 / 来源项目 / 已过目）；只读
  kom tidy [--days <N>] [--dry-run]
                             接力棒机械瘦身：完成态勾行 / 过期「接自焦点」快照 / 过期现场条目
                             机械转存 open-loops-archive.md（只搬不删；待验收留单行桩，
                             桩 14 天未处理自动降级为纯索引行）
                             决策轮转：[已废弃] 条目整节搬 decisions-archive.md（只搬不删）
                             决策索引：INDEX「按问题找决策」从 decisions.md 标题 / 别名自动派生刷新（幂等）
                             日志瘦身：单日 >${u.logDailyCapKB}KB 时先「换防」、再「完成」分区早期条目转存 log/archive/
                             （每区剩 3 条保底；结论/未竟不动）；>90 天或日报总量 >${u.logTotalKB}KB 时并入 log/YYYY-MM.md
                             （月度触发只选 30 天以上日报，search 命中不变）
                             棒超 ${u.loopsHardKB}KB 硬预算时按字节转存：最旧的「下一步」（分区 8KB）
                             与旧现场条目（2KB 预算）；焦点/悬而未决不机械搬
                             写入时转存已由 focus / log --focus 顺手处理过期「接自焦点」快照与
                             完成态勾行；其余轴与 --days 全量瘦身仍靠显式 kom tidy（--days 默认 3）；
                             --dry-run 预演不写盘
                             并行对撞：仅当另一 kom 进程仍在跑时才拒写；本会话自己的
                             batch 流转不拦自己（写者登记能解释那次刷新）
  kom tidy --global [--dry-run]
                             全局层瘦身（不依赖项目层）：[已废弃] 超 8 条轮转到 <文件>-archive.md
                             （只搬不删）、12KB 软预算预警、同主题多条列并条候选（合不合人工判）
${specUsage('focus')}
${specUsage('log')}
${specUsage('pitfall')}
  kom handoff new [--if-ver <指纹>]  建会话交接脚手架：.keep-memory/local/handoff/<日期-HHmm>.md（七要素，≤${u.handoffMaxKB}KB）
                             并在接力棒「备注 / 现场状态」写一行指针（旧指针行替换，旧交接文件保留）；不调模型，正文由当前模型填
  kom handoff check          校验最新交接：体积 / 敏感词与精确密钥格式 / 有效期（${u.handoffTtlHours}h）/ 接力棒指针与死链；通过 0，不通过 1
                             过期 / 已读交接不自动删除（改名 .used 或删除）
  kom batch new <名>         轻量执行批次（--doc <权威文档>）；一次一卡、完成推水位
                             同名批次文件已存在且已关闭时，--force 覆盖重建；写类子命令均可带 --if-ver <指纹>
   kom batch add <卡号> <描述>
   kom batch start|done <卡号>  done 自动推进焦点水位（--ver <版本> --residue "<残留>"）
   kom batch residue <卡号> "<说明>" | --clear
   kom batch adopt <文件名>   跨机器接力：.current 缺失且多个批次自称在途时人工认领（唯一在途自动认领）
                              只接受 batches/ 下裸 .md 文件名；非法 .current 忽略并清除
   kom batch list | close [--force]  close 后焦点自动接「下一步」首条未勾事项（无则用占位句）
  kom release <版本号>       发布批次：4 张标准卡 + 按上一 tag 预填变更区（--doc <权威文档> --if-ver <指纹>）
  kom drift [<文档>]         卡片勾选态 vs git 提交对账，揪「已落地未回写」半空卡
                             每张卡按自己进入文档的提交取基线——落地早于最后一次勾选态
                             变化的卡照样能捞出（长期欠账不被漏检）
  kom harvest [--days <N>]   采集现成知识：项目内既有指令文件 + git 近 N 天提交（默认 7）
                             写入 .keep-memory/local/harvest/ 候选区（默认不入 git），由 agent 提炼进记忆层
  kom capture [--drop [日期]] [--hook] [--entry=<入口>]  收尾兜底：把「今天动过什么」落成证据（未提交变更 + 今日提交 + 焦点/下一步）
                             --hook 由宿主 SessionEnd 调起：读 stdin 的 cwd/session_id，按本场开场判断「有没有动过记忆」；
                             证据带 host/入口/会话字段（--entry 由安装器注入；旧钩子重装后才有；
                             手工 capture 也可用 --entry 标注来源）
                             写 local/pending/<date>.json（不进 MEMVER/不入 git）；同日重跑幂等
                             --drop 删除当日证据（默认今天）；不自动生成日志内容
  kom bench --from <语料.jsonl> [--with <目录>] [--json] [--verbose]   （仅开发仓可用：安装包不含 bench.mjs）
                             召回评测（P0-2）：语料装载到临时沙箱（不碰真实记忆层），
                             逐题调检索算 R@5 / MRR@5 / negFp，一次运行落一行 metrics（cmd=bench）
                             --with 用外部 decisions.md / glossary.md 覆盖沙箱内容文件
                             --json 输出机读结果（字段有序、无时间戳与绝对路径，可跨次比字节）
                             负例占比 <20% 直接失败（不给「全靠正例刷分」留口子）
  kom bench --scale <n[,n…]> [--rounds 1..20] [--json]
                             规模压测（P1-3）：合成 N 条目夹具（列表 30% / ADR 节 30% / 日志 40%），
                             每档测冷读、热读 p50/p95、解析字节与 MEMVER 全量遍历成本
                             夹具在临时沙箱，不碰真实记忆层；账本落 local/reflect/scale.jsonl
                             判定只对 @20000 生效（阈值 热读 p95 500ms / MEMVER 写 300ms）；
                             未覆盖 20000 就明说不判定，不拿小档冒充结论
                             status 读这条账本展示「规模实测」，不现场压测
  kom bench --pairwise <n[,n…]> [--json]
                             两两相似度内核压测（CR-7）：合成多项目条目，量跨项目聚类与
                             全局并条候选的 O(n²) 内核耗时（默认建议 200,500,1000）
                             纯内存夹具，不建沙箱、不碰真实记忆层；输出首末档斜率判定
                             条目超限（cross.pairwiseMaxEntries）时的降级计数在
                             status --cross / tidy --global 输出里，不在这里
  kom bench --bloat <docs[,docs…]> [--rounds 1..20] [--json]   （仅开发仓可用：安装包不含 bloat.mjs）
                             候选膨胀压测（P6，方案 A 前置）：一日志一文档、每文档 1 条含高频词，
                             n=3/n=4 查询对照 严格AND vs A(minCov=ceil(n/2)) 的候选数、膨胀倍数、
                             BM25_MAX_DOCS=200 尾部降级触发与冷/热读耗时；A 任一档撞降级即出局判据
                             夹具在临时沙箱；账本落 local/reflect/bloat.jsonl
  kom ui [--out <路径|->] [--open]
                             只读单页健康面板：条目/冷条目/废弃/待确认、文件健康表、冷条目榜、
                             未收口（焦点/下一步/断链/capture 快照）、近 30 天活跃度
                             生成静态单文件 HTML（内联 CSS+SVG，零外链零脚本），不写记忆层、不入 MEMVER
                             --out 缺省 <记忆层>/local/reports/kom-ui-<日期>.html；- 打 stdout
                             --open 用系统默认程序打开；KOM_READ_ONLY=1 下必须显式 --out 到记忆层外
  kom console [--port <0..65535>] [--no-open] [--force]
                             本地部署控制台：统一查看 keep-one-memory 技能链接、指令指针与会话钩子；
                             只监听 127.0.0.1，页面/API 带本机令牌、Host/Origin 校验与 CSP；
                             修复与卸载先出差异计划，确认后加锁、备份、原子写入并复核；
                             不支持任意第三方 SKILL 或用户自定义 hook 编辑；KOM_READ_ONLY=1 拒收
  kom doctor [--team|--fix-credentials|--fix]
                             部署与健康体检：skill 拷贝新鲜度、指针块版本、旧候选区、.gitignore 排除行、
                             全局登记册 remote 凭据扫描（只列位置，不回显原文）
                             --fix 按白名单修复部署（repair + wire；默认只预演，--yes 才落盘）
                             --team 只看团队协作卫生：local/ 是否被误入库、本机状态文件是否进库、
                             记忆层有无冲突标记、owners.md 是否可解析
                             --fix-credentials 脱敏存量登记册；同时应轮换已暴露 token 或改用 credential helper；
                             KOM_READ_ONLY=1 拒收该修复开关
  kom merge [--json]
                             记忆层冲突报告（只读，不自动合并）：逐文件列出冲突块，按条目判定
                             「并列新增 / 同键改写 / 条目重叠 / 一方删除」，带 owners 归属
                             有冲突退出 1；处理后 git add，再跑一次确认归零
  kom sync [--json]
                             全局层同步体检（只读，不写任何文件）：git 未提交 / 领先落后（不 fetch）、
                             个人层与本机状态是否已入库、.gitignore 是否覆盖 local/ 与 run/、
                             云盘冲突副本（序号 / 中文「副本」/ Dropbox / Syncthing / .conflict）
                             存在阻断项（已入库的个人层、已配对的冲突副本）退出 1；未提交 / 未推 / 缺 ignore 只提示
                             不 pull / push / commit / 合并，也不写 .gitignore；不碰项目层 MEMVER
  说明：上文阈值均为默认值（config.defaults.json / 检索常量）；项目覆盖后以 kom config list 为准。
  说明：未知开关的报错只列当前命令的合法开关（没敲命令或命令未登记时列全部）；独立的两个连字符（参数写作 --）之后一律当作文本、不再当开关。`);
}
