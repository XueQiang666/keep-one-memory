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
//   node <skill目录>/scripts/kom.mjs recall               开场应读文件清单（必读集/摘要）+ git 现场证据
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
import { cmdConfig } from './lib/config.mjs';
import { usage } from './lib/usage.mjs';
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
import { cmdSearch } from './lib/search.mjs';
import { cmdTidy } from './lib/tidy.mjs';
import { cmdUi } from './lib/ui.mjs';
import { cmdConsole } from './lib/console.mjs';
import { cmdUnwire, wireGlobal } from './lib/wire.mjs';

// 派发层写者登记（补口）：reflect / release / config 在模块内不登记，由这里在命令成功后补记。
// kind：memory = 写了项目共享记忆（该收尾）；config = 只改配置（不催收尾）。
// 只在真正写盘的开关组合下登记——`reflect --list-dismissed`、`config list` 是读命令。
// focus / log / batch / tidy 由各自模块按写盘实况登记（含 dry-run 分支），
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
    const readLike = READ_ONLY_ALLOWED.has(cmd)
      && !(cmd === 'doctor' && args.flags['fix-credentials'])
      && !(cmd === 'ui' && args.options.out !== '-');
    process.exit(readLike ? 0 : 1);
  }
  fail(e && (e.komWrite || e.komRead || e.komUser || e.komEnv || e.komInvariant) ? e.message : `执行失败：${(e && e.message) || e}`);
}
