#!/usr/bin/env node
// kom.mjs — keep-one-memory 跨编辑器统一记忆脚本（零依赖，Node 18+）
// 在任意目录执行：
//   node <skill目录>/scripts/kom.mjs init --global        初始化全局记忆，并向已安装编辑器的指令文件写指针
//   node <skill目录>/scripts/kom.mjs init [--dir <目录>]  项目脚手架记忆 + 全局登记 + 仓库 AGENTS.md 指针
//                                                         （自动探测上层记忆层与 git 根；已有层沿用原位置
//                                                          （.keep-memory / docs/memory 都沿用），子目录不另立记忆层）
//   node <skill目录>/scripts/kom.mjs wire [--force]       （重）写全局记忆指针到各编辑器指令文件
//                                                         （KOM_HOME 指向系统临时目录而编辑器配置根是真实目录时拒写——防测试环境变量写坏真实指针；--force 确认）
//   node <skill目录>/scripts/kom.mjs unwire [--project]   卸载指针块（默认全局层；只拆指针不删数据）
//   node <skill目录>/scripts/kom.mjs forget [--dir <路径>] [--dry-run] 从全局登记册退册（默认仅当前项目；--dry-run 只预览块内/块外行）
//   node <skill目录>/scripts/kom.mjs recall               开场应读文件清单（必读集瘦身）+ git 现场证据
//   node <skill目录>/scripts/kom.mjs status               两层记忆健康度与新鲜度（含开场注入仪表）
//   node <skill目录>/scripts/kom.mjs memver               只输出 MEMVER 指纹（写前对账的轻量检查）
//   node <skill目录>/scripts/kom.mjs search <关键词…> [--all] [--scope <类别>] [--since/--until/--as-of <日期>]  标题链＋条目内 AND 检索（全局+项目+日志+归档+批次卡；--all 扩到登记册全部项目层；INDEX「关联层」声明自动覆盖；
//                                                         条目可写 @起..止 有效期：过期仍返回、标「已过期」并与 [已废弃] 同档降权；--as-of 回到指定日期查
//                                                         词面零命中时用项目 glossary 词条做一次性同义扩展重查，备选词 OR、原词 AND，扩展来源随输出标注；
//                                                         仍零命中且查询 ≥3 词时再做一次覆盖度降级（≥ceil(n/2) 组命中即列出），每条标「部分匹配 x/y」）
//   node <skill目录>/scripts/kom.mjs reflect [--apply] [--words]  确定性反思 v1：重复结论 / [待确认] 老化 / glossary 缺词候选（报告 + 候选区；--apply 机械废弃重复旧条目，--words 补词登记，--dismiss/--undismiss 判噪留痕，--learn/--unlearn 学习停用词跨项目回流）
//   node <skill目录>/scripts/kom.mjs config [list|log|<参数名>]  参数现值与来源（默认/项目覆盖/跨项目锁定）
//   node <skill目录>/scripts/kom.mjs config set <参数名> <值> --basis "<依据指标>"   覆盖项目参数（写调参账本）
//   node <skill目录>/scripts/kom.mjs config unset <参数名> --basis "<原因>"         撤销覆盖，回默认值
//   node <skill目录>/scripts/kom.mjs pref "<结论>" [--sec <节名>] [--src <出处>] [--style|--tool] [--stale-ok]
//                                                         全局层沉淀跨项目偏好：默认进入 local 待审队列；批准走 kom pref --approve <编号>（仅交互终端）
//                                                         停滞 14 天提醒，--stale-ok 不落条目只消音 30 天
//   node <skill目录>/scripts/kom.mjs focus "一句话" [--if-ver <指纹>]  刷新 open-loops 当前焦点
//   node <skill目录>/scripts/kom.mjs log "摘要" [--note|--open] [--focus "一句话"] [--if-ver <指纹>]
//   node <skill目录>/scripts/kom.mjs batch <new|add|start|done|residue|adopt|list|close> …
//   node <skill目录>/scripts/kom.mjs release <版本号>       发布批次（标准卡 + 预填变更）
//   node <skill目录>/scripts/kom.mjs drift [<文档>]          卡片勾选态 vs git 提交对账
//   node <skill目录>/scripts/kom.mjs harvest [--days <N>]    采集既有指令文件 + git 近史为记忆种子（候选区）
//   node <skill目录>/scripts/kom.mjs doctor [--team|--fix-credentials]  部署与健康体检；--team 只看团队卫生；--fix-credentials 脱敏存量登记册（只读模式拒收）
// 环境变量：
//   KOM_HOME        全局记忆位置（默认 ~/.keep-one-memory，可指向云盘目录）
//   KOM_TOOLS_HOME  编辑器配置根（默认用户主目录，仅供测试覆盖）
//   KOM_DEBUG       1 = 运行异常时附英文堆栈（默认只给一行中文摘要）
// 自定义编辑器入口：KOM_HOME/editors.json
//   { "entries": [{ "name": "Cursor", "file": ".cursor/AGENTS.md", "dir": ".cursor" }] }
// dir 可选：配置目录存在而入口文件缺失时同样自动创建。
// init --global 自动创建本文件（entries 空 + _说明/_字段/_样例 填写规范），已有则不覆盖；
// 只读 entries，下划线开头的键不参与扫描。
// 退出码：0 = 正常；1 = 失败 / 用法错误 / 写锁被占（按中文原因报错，默认不吐英文堆栈）；2 = drift 发现疑似漂移（不是错误，是待回写）。
// 判断成败请用退出码，不要落管道。
// --if-ver <指纹>：写前乐观校验（focus / log / batch / release / config set|unset）。带上你从 recall / memver 拿到的 MEMVER，
// 指纹不一致说明记忆层在你读取后被改过——脚本拒绝写入并退出 1，先重读记忆再写。
// 不带 --if-ver 时缺省用 last-read 指纹对账：读命令（recall/status/memver/search）落盘当前 MEMVER
// （.kom-lastver.json，点文件不入指纹不入 git，含落盘时分支与主机名），写成功后自续新指纹——链式写不再互相拒。
// lastver 由另一台机器落盘（云盘回灌）时缺省对账直接拒写：他机的写后自续会把指纹喂平，指纹比对拦不住（重读自愈）。
// 指纹不符且分支也变了 = git 检出导致的差异，拒写文案给「重读即可」路径，不按并行写入排障。
// 边界：同机双会话双活时后写者仍会被先写者的自续喂饱（同 host，缺省对账拦不住），主拦「读取与写入之间被
// 人工直改 / 编辑器直接编辑 / 另一台机器同步落地插入改动」；并行在场另靠并行提示 + 显式 --if-ver。
// 开关一律白名单严格解析：拼错（如 --if-verse）、缺值、空值（--days=）或被下一个开关顶替（--focus --note）
// 直接报错退出 1，绝不静默放行（否则写保护无声失效）；唯一例外 --if-ver=：空值 = 未提供，走 last-read 兜底。
// 开关还按命令校验适用性：指错命令（如 recall --days）同样报错——静默忽略也是无声失效。
// 写入成功（focus / log / batch / release）的回显自带新 MEMVER 指纹，链式写入直接取用，不必折返 memver。
//
// 模块边界（scripts/lib/，职责索引，非依赖顺序；入口 = 解析 + 只读策略 + 用法与错误收口 + 分发）：
// 允许的上向引用（有意为之，不构成环）：init → harvest、recall → search/tidy/reflect-read。
// recall 只许依赖 reflect 的只读面（reflect-read），不得 import reflect 写侧——否则开场热路径连带
// 整个写命令层（lock / loops）；组 E 的架构断言按这两条守，不再只列禁边。
// 依赖方向由 selftests 的架构组守：读侧不反向依赖写侧命令层，机械瘦身不依赖读侧。
//   base        路径常量 / 输出 / 文本与文件（原子写） / 日期 / 列表行识别
//   args        开关白名单 / 按命令适用性 / parseArgs
//   lock        跨进程写锁（项目层 + 全局层、系统临时目录、pid + 超时自愈；失败快速报错）
//   markdown    Markdown 结构契约单点（分区/子分区/条目/勾选框/最后更新）/ 条目块 / 首个未勾项 / 机器标记块
//   logs        日志命名排序 / 最近 N 篇（recall 与 tidy 共用，避免反向依赖）
//   paths       归档文件名/目录常量（search / recall / tidy 共用）
//   config      参数默认值单点 / 项目覆盖校验 / 调参账本（阈值与预算都从这里取）；set/unset 走写锁 + 写前对账 + 写后自续
//   improve     只读改进提案（M7）：五证据面汇总，每条建议必须带证据键，无证据模板拒收
//   limits      读侧开场注入上限（数值来自 config）
//   stale       全局偏好停滞提醒消音
//   batch-state 批次文件状态判定（recall / doctor / batch 共用）
//   git         git 只读探测
//   project     记忆层发现 / 脚手架 / 项目根判定
//   registry    全局登记册（登记、活跃时间、退册）
//   memory      MEMVER 指纹（只计工作状态，按写入纪元复用）/ last-read / 写者登记 / 并行检测 / 写前校验
//   prefs       全局偏好层
//   wire        编辑器指针块
//   init        初始化
//   recall      读侧（recall / status）
//   reflect-read reflect 的只读面（反思提醒 / 漏检账本 / 评测口径）：不写文件、不取锁、不登记写者
//   reflect-read-extra reflect 的检测器只读面（重复 / 老化 / 缺词）：依赖 learned，供 improve 共用
//   reflect     深度反思：检测 + 机械应用（写侧）；纯读导出统一在 reflect-read / reflect-read-extra
//   pairwise    两两相似度内核（cross 聚类 / global-tidy 并条 / bench --pairwise 压测共用）
//   tidy        机械瘦身
//   loops       接力棒写侧（focus / log）
//   search      跨层检索
//   batch       批次 / 发布 / 漂移
//   harvest     现成知识采集
//   doctor      部署体检
//   console     本地部署控制台（回环服务 / 状态投影 / 预演 / 备份与复核）
//   team        团队最小面：冲突报告（merge）/ owners 声明 / 协作卫生（doctor --team）

import { fail, isDegradable } from './lib/base.mjs';
import { CMD_SWITCHES, assertSwitches, parseArgs, readOnlyMode } from './lib/args.mjs';
import { cmdBatch, cmdDrift, cmdRelease } from './lib/batch.mjs';
import { cmdBench } from './lib/bench.mjs';
import { cmdBoot } from './lib/boot.mjs';
import { cmdBenchPairwise, cmdBenchScale } from './lib/scale.mjs';
import { cmdBenchBloat } from './lib/bloat.mjs';
import { cmdCapture } from './lib/capture.mjs';
import { cmdConfig, loadDefaults } from './lib/config.mjs';
import { cmdImprove } from './lib/improve.mjs';
import { cmdDoctor } from './lib/doctor.mjs';
import { cmdMerge } from './lib/team.mjs';
import { cmdHarvest } from './lib/harvest.mjs';
import { cmdHook } from './lib/hooks.mjs';
import { cmdInit } from './lib/init.mjs';
import { cmdInstall } from './lib/install.mjs';
import { cmdFocus, cmdLog } from './lib/loops.mjs';
import { cmdMemver, markWriter } from './lib/memory.mjs';
import { cmdPref } from './lib/prefs.mjs';
import { requireProject } from './lib/project.mjs';
import { cmdRecall, cmdStatus } from './lib/recall.mjs';
import { cmdReflect } from './lib/reflect.mjs';
import { cmdForget } from './lib/registry.mjs';
import { SEARCH_MAX_SHOWN, SEARCH_PER_FILE_SHOWN, SEARCH_SNIPPET_LIMIT, SEARCH_STDOUT_LIMIT, cmdSearch } from './lib/search.mjs';
import { cmdTidy } from './lib/tidy.mjs';
import { cmdUi } from './lib/ui.mjs';
import { cmdConsole } from './lib/console.mjs';
import { cmdUnwire, wireGlobal } from './lib/wire.mjs';

// 派发层写者登记（补口）：reflect / release / config 在模块内不登记，由这里在命令成功后补记。
// kind：memory = 写了项目共享记忆（该收尾）；config = 只改配置（不催收尾）。
// 只在真正写盘的开关组合下登记——`reflect --list-dismissed`、`config list` 是读命令。
// focus / log / batch / tidy 由各自模块按写盘实况登记（含 recall-tidy 与 dry-run 分支），
// 不在这里重复，否则会用粗粒度的 cmd 覆盖更精确的登记。
const WRITER_RULES = {
  reflect: a => {
    const writes = ['apply', 'words'].some(k => a.flags[k])
      || ['dismiss', 'undismiss', 'learn', 'unlearn'].some(k => a.options[k] !== undefined);
    return writes ? { name: 'reflect', kind: 'memory' } : null;
  },
  release: () => ({ name: 'release', kind: 'memory' }),
  config: a => (['set', 'unset'].includes(a.positional[0] || '') ? { name: 'config', kind: 'config' } : null),
};

function recordWriter(cmd, args) {
  const rule = WRITER_RULES[cmd];
  if (!rule) return;
  let entry = null;
  try { entry = rule(args); } catch { return; }
  if (!entry) return;
  // 登记失败静默：写命令已经成功，不能因为补记不上就让用户以为失败了
  try { markWriter(requireProject(), entry.name, entry.kind); } catch { /* 尽力而为 */ }
}

// usage 里的阈值只做插值（CR-8 / F-14b）：数字的单点在 config.defaults.json 与 search.mjs 常量，
// 正文禁止再抄一遍。usage 发生在任何项目上下文之前，这里显示的是默认值。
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
  };
}

function usage() {
  const u = usageNumbers();
  console.log(`kom — keep-one-memory
  kom --help                打印本帮助（-h、help 同效，先于严格解析拦截）
  kom init --global          初始化全局记忆并向各编辑器指令文件写指针（KOM_HOME，默认 ~/.keep-one-memory）
  kom init [--dir <目录>]    项目初始化 .keep-memory + 全局登记 + 仓库 AGENTS.md 指针
                             自动探测上层记忆层与 git 根，已有层沿用原位置（.keep-memory / docs/memory）
                             子目录另立记忆层需显式 --dir；同一项目根已有另一层时 --dir 拒绝（会遮蔽）
                             --dir 只接受 .keep-memory 或 docs/memory（记忆层必须能被自动发现）
  kom install [--link] [--dry-run] [--force]  一键接入：Node 预检 + 全局层 + 编辑器指针（+ --link 技能目录链接）
                             幂等；不建项目层；--dry-run 只报告不写；--force 越过临时目录护栏（防死链）
  kom wire                   （重）写全局指针：装新编辑器 / 改 KOM_HOME / 换机器后重跑
                             自定义入口 KOM_HOME/editors.json（init --global 自动创建含填写样例）
                             KOM_HOME 指向系统临时目录而编辑器配置根为真实目录时拒写（--force 确认）；
                             内联 profile「沟通与协作」前 5 条进指针块（指针死链时偏好仍必达）
  kom unwire [--project]     卸载指针块（默认全局层）：只拆指针不删记忆数据，重新接入跑 wire / init
  kom forget [--dir <路径>] [--dry-run]  从全局登记册退册（默认仅当前项目，按项目名匹配块内行；非项目目录拒收）
                             --dry-run 同时预览块内/块外匹配行与生命周期状态，不写盘
                             --dir 指项目根路径（也可直接给记忆层目录，自动回退到其项目根）
                             块外同名行（旧格式残留/手工）需 --force 确认；只退册不删数据，彻底退出配合 unwire --project
  kom recall                 开场应读文件清单（必读集已瘦身：全局偏好 + INDEX/接力棒 + 近 1 日志，
                             glossary/conventions/decisions/toolchain 按需）+ git 现场证据
                             （接力棒 >6KB 时摘要注入：焦点 + 下一步前 ${u.nextInjectItems} 条 + 现场，全文按需读；
                             另给近 7 天日志摘要：每篇「完成」前 2 条 +「结论/踩坑」前 1 条）
  kom boot [--format=plain|json] [--cwd <目录>] [--entry <宿主入口>]  hook 专用开场：与 recall 同一份清单，但不改记忆内容
                              （跳过自动瘦身，只写读侧指纹 cmd=boot；entry 供宿主运行回执归属）；cwd 缺省取 stdin 事件里的项目根
  kom hook install|status|uninstall [--target=workbuddy|workbuddy-ai|codebuddy|qoder|qoder-cn|trae|trae-cn|kimi-code|miaoshou|dsh]
                              装 SessionStart + SessionEnd 钩子：开场读记忆由宿主执行，散场落取证（capture --hook）
                              WorkBuddy 两版 / Qoder 两版 / Trae 两版 / Kimi Code 写 json 格式，CodeBuddy 写 plain；
                              妙手安装 chat.hooks App Extension，不改 Desktop 内部 shell hook 配置；
                              Trae 的全局配置是 hooks.json，且六类事件里没有 SessionEnd（只装开场）；
                              Kimi Code 是唯一的 TOML 宿主：写 ~/.kimi-code/config.toml 的 [[hooks]] 块，
                              字段只认 event/matcher/command/timeout；装完需重启编辑器生效
  kom status [--cross] [--wrapup-ok]  两层记忆健康度与新鲜度（含全局最后更新 / 开场注入量仪表 / 决策体积 / 全局条目标记统计）
                             --cross 加扫已登记项目的跨项目模式候选（字面 2-gram 聚类，≥2 项目同模式提名；只提名不提升）
                             --wrapup-ok 收尾断链提醒消音 3 天（今天有记忆写入却无今日日志时 status/recall 轻推）
  kom memver                 只输出 MEMVER 指纹（写前对账的轻量检查）
  kom search <关键词…>        跨层检索记忆：全局层 + 项目层（含日志/归档/批次卡）+ INDEX「关联层」，标题链＋条目内 AND
                             [--all] 扩到登记册全部项目层；[--scope all|decisions|open-loops|logs|batches|archive] 收窄内容类别
                             [--since YYYY-MM-DD] [--until YYYY-MM-DD] 按时间过滤：日志/批次按文件名日期，
                             其他文件优先取条目 @起..止 有效期（与查询区间相交算），无有效期才退回条目内首个日期；
                             无日期条目排除并计数（月报与区间相交算）
                             [--as-of YYYY-MM-DD] 回到某一天查：只排除「有 @起..止 且该日不在区间内」的条目；
                             无有效期的条目仍返回并计数「未标注时间」（默认检索语义不变）
                             条目可写有效期：@2026-09-10..2026-11-15，任一端可省（@起.. / @..止），闭区间；
                             已过期条目默认仍返回，状态标「已过期（止于 D）」并与 [已废弃] 同档降权
                             词面零命中或命中少于 3 条时用项目 glossary 词条做一次性同义扩展重查（备选词 OR、原词 AND，结果合并去重、来源随输出标注）
                             按相关性与状态排序，附来源 + 条目内容指纹（行号照显）；最多${SEARCH_MAX_SHOWN}条、每文件${SEARCH_PER_FILE_SHOWN}条、片段${SEARCH_SNIPPET_LIMIT}码点、总输出${SEARCH_STDOUT_LIMIT}码点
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
  kom pref "<结论>" [--sec <节名>] [--src <出处>] [--style|--tool]
                             全局层沉淀跨项目偏好/习惯/工具约定：默认进入 local 待审队列，
                             返回 12 位编号；本人在交互终端执行 kom pref --approve <编号> 后才写入
                             --style 落 coding-style、--tool 落 toolchain、缺省 profile；
                             --sec 可选，省略时落「其他偏好」节并回显现有节名；同文条目拒绝重复
                             全局层 14 天未进新条目时 recall/status 提醒（批准写入自灭；
                             --stale-ok 不落条目，消音 30 天）
  kom tidy [--days <N>] [--dry-run]
                             接力棒自动瘦身：完成态勾行 / 过期「接自焦点」快照 / 过期现场条目
                             机械转存 open-loops-archive.md（只搬不删；待验收留单行桩，
                             桩 14 天未处理自动降级为纯索引行）
                             决策轮转：[已废弃] 条目整节搬 decisions-archive.md（只搬不删）
                             日志瘦身：单日 >${u.logDailyCapKB}KB 时「完成」分区早期条目转存 log/archive/
                             （结论/未竟不动）；>90 天或日报总量 >${u.logTotalKB}KB 时并入 log/YYYY-MM.md
                             （月度触发只选 30 天以上日报，search 命中不变）
                             棒超 ${u.loopsHardKB}KB 硬预算时按字节转存：最旧的「下一步」（分区 8KB）
                             与旧现场条目（2KB 预算）；焦点/悬而未决不机械搬
                             recall 加载时自动跑（--days 默认 3）；--dry-run 预演不写盘
                             并行对撞：仅当另一 kom 进程仍在跑时才拒写；本会话自己的
                             batch 流转不拦自己（写者登记能解释那次刷新）
  kom tidy --global [--dry-run]
                             全局层瘦身（不依赖项目层）：[已废弃] 超 8 条轮转到 <文件>-archive.md
                             （只搬不删）、12KB 软预算预警、同主题多条列并条候选（合不合人工判）
  kom focus "一句话" [--if-ver <指纹>]   只刷新 open-loops 当前焦点；旧焦点自动挪进「下一步」
  kom log "摘要"             追加今日轨迹（默认进"完成"）；正文写 hit: <文件>[:<指纹>] 记一次记忆命中（旧行号写法仍认）
           [--note]          进"结论 / 踩坑"（知识类，不催焦点；与 --open 互斥）
           [--open]          进"未竟"（并提醒更新 open-loops）
           [--focus "…"]     顺带刷新 open-loops 当前焦点
           [--if-ver <指纹>] 写前校验 MEMVER，不符则拒写（防并行覆盖）；
                             缺省用读侧落盘的 last-read 指纹（recall/memver 刷新，写后自续）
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
  kom bench --from <语料.jsonl> [--with <目录>] [--json] [--verbose]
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
  kom bench --bloat <docs[,docs…]> [--rounds 1..20] [--json]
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
  kom doctor [--team|--fix-credentials]
                             部署与健康体检：skill 拷贝新鲜度、指针块版本、旧候选区、.gitignore 排除行、
                             全局登记册 remote 凭据扫描（只列位置，不回显原文）
                             --team 只看团队协作卫生：local/ 是否被误入库、本机状态文件是否进库、
                             记忆层有无冲突标记、owners.md 是否可解析
                             --fix-credentials 脱敏存量登记册；同时应轮换已暴露 token 或改用 credential helper；
                             KOM_READ_ONLY=1 拒收该修复开关
  kom merge [--json]
                             记忆层冲突报告（只读，不自动合并）：逐文件列出冲突块，按条目判定
                             「并列新增 / 同键改写 / 条目重叠 / 一方删除」，带 owners 归属
                             有冲突退出 1；处理后 git add，再跑一次确认归零
  说明：上文阈值均为默认值（config.defaults.json / 检索常量）；项目覆盖后以 kom config list 为准。`);
}

const argv = process.argv.slice(2);
// 用法查询先于严格解析拦截：--help 被当未知开关拒收（退出 1）会逼人翻源码
if (argv.includes('--help') || argv.includes('-h') || argv[0] === 'help') {
  usage();
  process.exit(0);
}
const args = parseArgs(argv);
const cmd = args.positional.shift();
assertSwitches(cmd, args, CMD_SWITCHES[cmd]);

// 只读模式（KOM_READ_ONLY=1）：只放行纯读命令；tidy 降级为 dry-run；
// batch 只允许 list。写命令直接拒收，避免「以为在只读」却写了记忆层。
// boot 与 recall 同源、写侧都受 ro 守卫，必须放行：DSH 等宿主的 hook 运行在
// 写沙箱受限的环境里，只读是它们唯一能注入的形态（代价：不写 lastver）。
const READ_ONLY_ALLOWED = new Set(['recall', 'boot', 'status', 'memver', 'search', 'drift', 'doctor', 'ui', 'merge']);
if (cmd && readOnlyMode()) {
  if (cmd === 'doctor' && args.flags['fix-credentials']) fail('KOM_READ_ONLY=1：doctor --fix-credentials 会写全局登记册，已被拒收');
  if (cmd === 'batch' && args.positional[0] === 'list') { /* 读子命令：下面按只读加载 */ }
  else if (cmd === 'config' && !['set', 'unset'].includes(args.positional[0])) { /* 读子命令 */ }
  else if (cmd === 'tidy') args.flags['dry-run'] = true;
  else if (cmd === 'forget' && args.flags['dry-run']) { /* 退册预演只读 */ }
  else if (!READ_ONLY_ALLOWED.has(cmd)) {
    fail('KOM_READ_ONLY=1：只读模式只允许 recall / boot / status / memver / search / drift / doctor / merge / config 查看 / batch list / tidy --dry-run / forget --dry-run；写命令已被拒收');
  }
}

// 写入/运行期异常统一收口：写失败给中文原因（带 komWrite 标记），其余给一行中文摘要；
// 默认不吐英文堆栈（KOM_DEBUG 时才附），与「判断成败用退出码」的契约一致
try {
  switch (cmd) {
    case 'init': cmdInit(args); break;
    case 'install': cmdInstall(args); break;
    case 'wire': wireGlobal(args); break;
    case 'unwire': cmdUnwire(args); break;
    case 'forget': cmdForget(args); break;
    case 'recall': cmdRecall(); break;
    case 'boot': cmdBoot(args); break;
    case 'hook': cmdHook(args); break;
    case 'status': cmdStatus(args); break;
    case 'memver': cmdMemver(); break;
    case 'search': cmdSearch(args); break;
    case 'reflect': cmdReflect(args); break;
    case 'config': cmdConfig(args); break;
    case 'improve': cmdImprove(args); break;
    case 'pref': await cmdPref(args.positional.join(' '), args); break;
    case 'tidy': cmdTidy(args); break;
    case 'focus': cmdFocus(args.positional.join(' '), args); break;
    case 'log': cmdLog(args.positional.join(' '), args); break;
    case 'batch': cmdBatch(args); break;
    case 'release': cmdRelease(args); break;
    case 'drift': cmdDrift(args); break;
    case 'harvest': cmdHarvest(args); break;
    case 'capture': cmdCapture(args); break;
    case 'bench':
      // 四种口径互斥：--from 真实语料（质量），--scale 单项目规模，--pairwise 两两内核（O(n²)），--bloat 候选膨胀（P6）
      if (String(args.options?.scale || '').trim()) cmdBenchScale(args);
      else if (String(args.options?.pairwise || '').trim()) cmdBenchPairwise(args);
      else if (String(args.options?.bloat || '').trim()) cmdBenchBloat(args);
      else cmdBench(args);
      break;
    case 'ui': cmdUi(args); break;
    case 'console': cmdConsole(args); break;
    case 'doctor': cmdDoctor(args); break;
    case 'merge': cmdMerge(args); break;
    default: usage(); process.exit(cmd ? 1 : 0);
  }
  recordWriter(cmd, args);
} catch (e) {
  if (process.env.KOM_DEBUG && e && e.stack) console.error(e.stack);
  // F2-c 入口统一收口：可降级的环境错误主路径已完成，提示一行后按 0 退出；
  // 带分级标记的错误按原中文文案退出 1；未标记的兜底成「执行失败」。
  if (isDegradable(e)) {
    console.error(`# 降级：${(e && e.message) || e}`);
    process.exit(0);
  }
  fail(e && (e.komWrite || e.komRead || e.komUser || e.komEnv || e.komInvariant) ? e.message : `执行失败：${(e && e.message) || e}`);
}
