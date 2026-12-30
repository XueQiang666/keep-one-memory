// editors.mjs — 编辑器注册表与技能目录判定（CR-018 拆分）
// 单点：接入（wire 指针）与部署检查（doctor/improve/console）共用同一张表与同一组 live 目标。
// base.mjs 再导出这些符号，保持既有 import 不变。

import fs from 'node:fs';
import path from 'node:path';
import { TOOLS_HOME } from './runtime.mjs';
import { exists } from './io.mjs';

// dir = 配置目录（相对 TOOLS_HOME，存在即视为已安装）；
// file = 全局指令文件（null = 无已知全局入口，按需加载：靠 skill 触发或项目指针）；
// skillSub = 技能安装子目录（有值才做安装检查）；
// hook = 可装会话钩子的宿主与 HOOK_TARGETS 条目的关联声明（R7-16 单点），
//        由 hooks.mjs 加载期双向核验：漏改一张表从「console 匹配不上静默降级」变启动即报错。
// canonical = 跨工具通用入口：目录不存在也视为「已安装」（npx 安装器以它为规范落点）；
// instructionsViaAgents / skillsViaAgents = 宿主内核本身会读 ~/.agents 下的通用入口：
//        wire 不再写它自己的指令文件、技能也不再往宿主目录铺一份（避免同一份清单/技能被加载两次）。
//        证据：Kimi 内核 loadAgentsMdForRoots 在品牌入口后并列加载 realHome/.agents/AGENTS.md，
//        userRoots 技能根是 ~/.agents/skills；DSH 的 skillRoots、Step Code 的自动扫描都含 .agents/skills。
// 新增编辑器只改这张表；特殊入口仍可走 editors.json。
export const EDITOR_REGISTRY = [
  { name: 'Claude Code', dir: '.claude', file: '.claude/CLAUDE.md', header: '# CLAUDE.md', skillSub: 'skills' },
  { name: 'Codex CLI', dir: '.codex', file: '.codex/AGENTS.md', header: '# AGENTS.md', skillSub: 'skills', hook: 'codex' },
  // ZCode 同时扫描 ~/.zcode/skills 与 ~/.agents/skills（本机实测两处同指一份时技能列表出现两条）；
  // 技能只落通用根，宿主目录不再建链接，历史遗留链接由 install --link / install --repair 清理。
  { name: 'ZCode', dir: '.zcode', file: '.zcode/AGENTS.md', header: '# AGENTS.md', skillSub: 'skills', skillsViaAgents: true },
  { name: 'Gemini CLI', dir: '.gemini', file: '.gemini/GEMINI.md', header: '# GEMINI.md' },
  { name: 'opencode', dir: '.config/opencode', file: '.config/opencode/AGENTS.md', header: '# AGENTS.md' },
  // gemini-cli 同源目录结构（commands/file-history/shell-snapshots），沿用 QWEN.md 惯例
  { name: 'QwenWork CN', dir: '.qwenworkcn', file: '.qwenworkcn/QWEN.md', header: '# QWEN.md', skillSub: 'skills' },
  // CodeBuddy 的用户级规则文件（UI「用户规则」= alwaysApply 的 RULE.mdc，YAML 头 + Markdown）
  { name: 'CodeBuddy', dir: '.codebuddy', file: '.codebuddy/rules/RULE.mdc', header: '# RULE.mdc', skillSub: 'skills', hook: 'codebuddy' },
  // 只有技能目录、没有已知全局指令文件的编辑器：doctor 检查安装形态并标「按需加载」
  { name: 'WorkBuddy', dir: '.workbuddy', file: null, skillSub: 'skills', hook: 'workbuddy' },
  { name: 'WorkBuddy AI', dir: '.workbuddy-ai', file: null, skillSub: 'skills', hook: 'workbuddy-ai' },
  // Qoder CN 的用户级规则文件是 ~/.qoder-cn/AGENTS.md（国际版 .qoder 未见同名入口，暂不登记指针）
  { name: 'Qoder CN', dir: '.qoder-cn', file: '.qoder-cn/AGENTS.md', header: '# AGENTS.md', skillSub: 'skills', hook: 'qoder-cn' },
  { name: 'Qoder', dir: '.qoder', file: null, skillSub: 'skills', hook: 'qoder' },
  // Trae 两版只有技能目录与独立 hooks.json，没有已知全局指令文件。
  { name: 'Trae', dir: '.trae', file: null, skillSub: 'skills', hook: 'trae' },
  { name: 'Trae CN', dir: '.trae-cn', file: null, skillSub: 'skills', hook: 'trae-cn' },
  // Kimi Code：数据根 ~/.kimi-code/，全局指令是 $KIMI_CODE_HOME/AGENTS.md（可选，缺了要创建）。
  // 内核品牌入口之后会并列加载 ~/.agents/AGENTS.md、技能根走 ~/.agents/skills——
  // 两处都写就是同一份内容注入两次，所以指令与技能都改由通用入口承担（CLI 与桌面版一致；
  // 桌面版 Daimon 的私有 skills 目录仍需手工链一次，见 README 例外段）。
  { name: 'Kimi Code', dir: '.kimi-code', file: '.kimi-code/AGENTS.md', header: '# AGENTS.md', skillSub: 'skills', hook: 'kimi-code', instructionsViaAgents: true, skillsViaAgents: true },
  // 妙手：规则入口固定在 ~/.catpaw/AGENTS.md；技能根随账号放在 ~/.meituan-catpaw/<scope>/skills。
  { name: '美团妙手', id: 'miaoshou', dir: '.catpaw', file: '.catpaw/AGENTS.md', header: '# AGENTS.md', skillSub: 'skills', dynamic: 'miaoshou', hook: 'miaoshou' },
  // DSH：用户级技能根 ~/.dsh/skills；同时扫描 ~/.agents/skills（skillRoots 第二项）。
  // 0.3.0-rc.1 起指令加载也并列读 ~/.agents/AGENTS.md（注入源会列出 ~/.dsh/AGENTS.md、
  // ~/.agents/AGENTS.md 与项目 AGENTS.md 三处）；再写宿主那份就是同一块指令注入两次，
  // 所以指令与技能都只由通用入口承担，宿主遗留块由 wire 摘除。
  // 钩子：kom 自己的 cordis 原生插件（hooks-dsh.mjs；agent/created → boot、agent/disposed → capture），
  // 写 profile/plugins/keep-one-memory/index.mjs 并在 cordis.patch.yml 挂载，不依赖 Claude Code 桥接包。
  { name: 'DSH', dir: '.dsh', file: '.dsh/AGENTS.md', header: '# AGENTS.md', skillSub: 'skills', skillRoots: ['.dsh/skills', '.agents/skills'], hook: 'dsh', instructionsViaAgents: true, skillsViaAgents: true },
  // 华为码道（CodeArts 桌面版）：配置根 ~/.codearts，skills-config.json 的 extraPaths 指向
  // ~/.codearts/skills。它只用 readdirSync(..., {withFileTypes:true}).filter(e => e.isDirectory())
  // 列技能目录，而 Windows junction 的 Dirent.isDirectory() 是 false——链接装进去列表里根本
  // 不出现（2026-12-01 实测 + asar 逆向），所以这条必须走「真实目录拷贝」而不是 junction。
  // 官方文档里的 ~/.codeartsdoer/skills 属于 IDE / CLI 变体，桌面版不读，不再登记成备选根
  // （备选根会让「只有旧路径有链接」被误判成已接入）。当前版本也没有全局 AGENTS.md 入口。
  { name: '华为码道', dir: '.codearts', file: null, skillSub: 'skills', skillMode: 'copy' },
  // Step Code（StepFun 桌面版）：agent 根 ~/.stepcode/agent，内核先读 agentDir 下的
  // AGENTS.md 作为全局指令；用户级技能目录是 agent/skills（DefaultResourceLoader 自动发现），
  // 另外还会扫 ~/.agents/skills 与 ~/.claude/skills。它没有文件式 hooks 配置，等价自动化只能
  // 由扩展的 tool_call / tool_result / input 事件实现，所以这里只接指针与技能。
  // junction 可用：内核 readdir 的 Dirent 对符号链接目录改用 statSync 兜底（与码道不同）。
  // 它还会自动扫描 ~/.agents/skills 与 ~/.claude/skills——技能只落通用根，
  // 否则同一技能会从 .stepcode/agent/skills、.agents/skills、.claude/skills 被数三遍。
  { name: 'Step Code', dir: '.stepcode', file: '.stepcode/agent/AGENTS.md', header: '# AGENTS.md', skillSub: 'agent/skills', skillsViaAgents: true },
  // MiniMax Code（桌面端 Mavis）：数据根可被桌面配置 localRuntimeDataParentDir 迁走（本机实测在
  // D:\Data\minimax\.minimax），默认 ~/.minimax；用户技能根 <dataDir>/skills，全局指令入口
  // <dataDir>/AGENTS.md（static-prompt-reader），会话钩子 <dataDir>/hooks.json（见 HOOK_TARGETS minimax）。
  // dynamic: minimax 让所有落点每次按 MINIMAX_DATA_DIR/MAVIS_DATA_DIR → 桌面配置 → 默认根解析。
  { name: 'MiniMax Code', dir: '.minimax', file: '.minimax/AGENTS.md', header: '# AGENTS.md', skillSub: 'skills', dynamic: 'minimax', hook: 'minimax' },
  // PI 家族：pi agent（CLI）与 PI-Desktop 共用 agent 根 ~/.pi/agent，全局指令都是
  // ~/.pi/agent/AGENTS.md。PI-Desktop 侧已按安装包核对：agent-runtime 只读这一处全局入口，
  // 再叠项目链路 AGENTS.override.md → AGENTS.md → CLAUDE.md → .claude/CLAUDE.md（各 32KB 截断）。
  // 它不读 ~/.agents/AGENTS.md，所以这条不能声明 instructionsViaAgents——通用入口在这里不生效，
  // 指针必须写进宿主自己的入口文件。
  // 技能：PI-Desktop 的扫描根是 ~/.claude/skills、<项目>/.claude/skills、~/.agents/skills、
  // <项目>/.agents/skills（安装包 scanExternalSkills），通用根已覆盖，技能只落通用根。
  // 检测：pi CLI 配置根 ~/.pi，桌面版数据根 ~/.pi-desktop（首启才建）——两个都算已安装，
  // 否则只装桌面版的机器永远不写指针。钩子：pi 没有文件式 hook 配置，只有 extension 事件系统；
  // 由 kom hook install --target=pi 写全局扩展 ~/.pi/agent/extensions/keep-one-memory.js
  // （CLI / pi-web / 桌面版共用 agent 根，自动发现；session_start → boot，session_shutdown → capture）。
  { name: 'PI Agent / PI-Desktop', dir: '.pi', altDirs: ['.pi-desktop'], file: '.pi/agent/AGENTS.md', header: '# AGENTS.md', skillSub: 'skills', skillsViaAgents: true, hook: 'pi' },
  // 跨工具通用入口 ~/.agents/AGENTS.md：Kimi 官方文档写明 generic cross-tool instructions 可放这里；
  // 内核 loadAgentsMdForRoots 在品牌入口之后并列加载 realHome/.agents/AGENTS.md，再写
  // ~/.kimi-code/AGENTS.md 就是同一段指令注入两次——Kimi 自己那份改由通用入口承担。
  // 桌面版（Daimon）的 brandHome 在 D:\KimiData 这类产品私有目录、每次启动被重写，
  // 通用入口才是跨版本稳的那条。技能根同理：桌面版 userRoots 走 ~/.agents/skills。
  // canonical：npx 安装器以这里为规范落点，目录不存在也算「已安装」，首跑由 wire 创建。
  { name: '通用 .agents', dir: '.agents', file: '.agents/AGENTS.md', header: '# AGENTS.md', skillSub: 'skills', canonical: true, instructionsViaAgents: true, skillsViaAgents: true },
];

// 桌面配置目录只相对 TOOLS_HOME 推导：沙箱测试的 KOM_TOOLS_HOME 与真实 home 隔离，
// 不能回读真实 APPDATA（否则测试会解析到本机迁走的数据根，甚至写进真实目录）。
export function minimaxConfigDirs(toolsHome = TOOLS_HOME) {
  const names = process.platform === 'win32'
    ? [path.join('AppData', 'Roaming', 'MiniMax'), path.join('AppData', 'Roaming', 'MiniMax Agent')]
    : process.platform === 'darwin'
      ? [path.join('Library', 'Application Support', 'MiniMax'), path.join('Library', 'Application Support', 'MiniMax Agent')]
      : [path.join('.config', 'MiniMax'), path.join('.config', 'MiniMax Agent')];
  return names.map(rel => path.join(toolsHome, rel));
}

// MiniMax 活跃数据根：宿主 data-dir.js 的顺序是环境变量优先，其次桌面配置
// config.localRuntimeDataParentDir + .minimax，最后回落 home/.minimax。
// 返回来源供 hook install/status、doctor、console 直接展示「读了哪个目录、为什么」。
export function minimaxDataRoot(toolsHome = TOOLS_HOME, env = process.env) {
  const direct = [['MINIMAX_DATA_DIR', env?.MINIMAX_DATA_DIR], ['MAVIS_DATA_DIR', env?.MAVIS_DATA_DIR]]
    .map(([name, value]) => [name, typeof value === 'string' ? value.trim() : ''])
    .find(([, value]) => value && path.isAbsolute(value));
  if (direct) return { dir: path.normalize(direct[1]), source: `env:${direct[0]}` };
  for (const dir of minimaxConfigDirs(toolsHome)) {
    for (const name of ['minimax-agent-cn-config.json', 'minimax-agent-config.json']) {
      try {
        const file = path.join(dir, name);
        const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
        const raw = cfg?.config?.localRuntimeDataParentDir ?? cfg?.localRuntimeDataParentDir;
        if (typeof raw !== 'string' || !raw.trim()) continue;
        const expanded = raw.trim().replace(/^~(?=[/\\]|$)/, toolsHome);
        const parent = path.isAbsolute(expanded) ? path.normalize(expanded) : path.resolve(toolsHome, expanded);
        return { dir: path.join(parent, '.minimax'), source: `desktop-config:${file}` };
      } catch { /* 继续找下一份配置 */ }
    }
  }
  return { dir: path.join(toolsHome, '.minimax'), source: 'default' };
}

export function minimaxDataDir(toolsHome = TOOLS_HOME, env = process.env) {
  return minimaxDataRoot(toolsHome, env).dir;
}

// 被迁移前的默认落点：仅当活跃数据根不同于 ~/.minimax 时返回，供旧根残留体检对比。
export function minimaxLegacyDataDir(toolsHome = TOOLS_HOME, env = process.env) {
  const active = minimaxDataRoot(toolsHome, env).dir;
  const fallback = path.join(toolsHome, '.minimax');
  const norm = (p) => {
    const resolved = path.resolve(p);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  return norm(active) === norm(fallback) ? '' : fallback;
}

export function editorInstructionFile(e, toolsHome = TOOLS_HOME) {
  if (!e?.file) return null;
  if (e.dynamic === 'minimax') return path.join(minimaxDataDir(toolsHome), path.relative(e.dir, e.file));
  return path.join(toolsHome, e.file);
}

// 各编辑器入口：`dir`（配置目录）存在 = 编辑器已安装。入口文件缺失时自动创建，
// 目录也不存在才跳过——很多人装了编辑器但从没手工建过指令文件。
// 每次调用重算，不把动态数据根烘死在模块常量里；EDITOR_ENTRIES 保留为启动时快照兼容导出。
export function editorEntries(toolsHome = TOOLS_HOME) {
  return EDITOR_REGISTRY.filter(e => e.file).map(e => ({
    name: e.name,
    dir: e.dynamic === 'minimax' ? minimaxDataDir(toolsHome) : path.join(toolsHome, e.dir),
    file: editorInstructionFile(e, toolsHome),
    header: e.header,
    canonical: !!e.canonical,
    instructionsViaAgents: !!e.instructionsViaAgents,
    skillsViaAgents: !!e.skillsViaAgents,
  }));
}

export const EDITOR_ENTRIES = editorEntries();

// 跨工具通用入口的两个规范落点：技能根与指令文件。npx 安装器、wire、部署检查共用这一份。
export function agentsSkillTarget(toolsHome = TOOLS_HOME) {
  return path.join(toolsHome, '.agents', 'skills', 'keep-one-memory');
}

export function agentsInstructionFile(toolsHome = TOOLS_HOME) {
  return path.join(toolsHome, '.agents', 'AGENTS.md');
}

export function miaoshouProfiles(toolsHome = TOOLS_HOME) {
  const root = path.join(toolsHome, '.meituan-catpaw');
  let rows = [];
  try { rows = fs.readdirSync(root, { withFileTypes: true }); } catch { return []; }
  return rows.filter(row => row.isDirectory()
    && ['skills', 'desk', 'hooks', 'app-extensions'].some(name => fs.existsSync(path.join(root, row.name, name))))
    .map(row => path.join(root, row.name)).sort();
}

// 每次调用都重新枚举动态根（妙手多账号）：调用方不得把结果缓存成模块级常量，
// 否则账号新增/切换后不同消费者会给出不同状态（CR-010 的根因）。
// skillsViaAgents 的宿主返回空数组：技能只落 ~/.agents/skills，宿主目录不再铺第二份。
export function editorSkillTargets(e, toolsHome = TOOLS_HOME) {
  if (!e.skillSub || (e.skillsViaAgents && !e.canonical)) return [];
  if (e.dynamic === 'miaoshou') {
    return miaoshouProfiles(toolsHome).map(profile => path.join(profile, e.skillSub, 'keep-one-memory'));
  }
  if (e.dynamic === 'minimax') {
    return [path.join(minimaxDataDir(toolsHome), e.skillSub, 'keep-one-memory')];
  }
  const dir = path.isAbsolute(e.dir) ? e.dir : path.join(toolsHome, e.dir);
  if (Array.isArray(e.skillRoots) && e.skillRoots.length) {
    const root = e.skillRoots[0];
    return [path.join(path.isAbsolute(root) ? root : path.join(toolsHome, root), 'keep-one-memory')];
  }
  return [path.join(dir, e.skillSub, 'keep-one-memory')];
}

// 旧版落点（宿主自己的 skills 目录）：只用于迁移清理，不再作为安装目标。
// 早期的 DSH/Step Code/Kimi 都往这里铺过链接或拷贝，改走通用根后要能认出并摘掉。
export function legacySkillTargets(e, toolsHome = TOOLS_HOME) {
  if (!e.skillsViaAgents || e.canonical || !e.skillSub || e.dynamic === 'miaoshou') return [];
  return [path.join(toolsHome, e.dir, e.skillSub, 'keep-one-memory')];
}

// 宿主的全部检测目录（主目录 + altDirs）：同一宿主的两条安装形态（pi CLI 的 ~/.pi
// 与桌面版数据根 ~/.pi-desktop）都要算「已安装」，只认主目录会漏。
export function editorDirs(e, toolsHome = TOOLS_HOME) {
  if (e.dynamic === 'minimax') return [minimaxDataDir(toolsHome)];
  return [e.dir, ...(Array.isArray(e.altDirs) ? e.altDirs : [])]
    .filter(Boolean)
    .map(dir => (path.isAbsolute(dir) ? dir : path.join(toolsHome, dir)));
}

// 展示与取键用的主目录：优先取真实存在的那个（控制台卡片、差异预演都要指向在盘的那条），
// 都不存在时退回注册表主目录。与 editorDirs 一样每次重算，不做模块级缓存。
export function editorPrimaryDir(e, toolsHome = TOOLS_HOME) {
  const dirs = editorDirs(e, toolsHome);
  return dirs.find(dir => exists(dir)) || dirs[0] || '';
}

export function editorInstalled(e, toolsHome = TOOLS_HOME) {
  if (e.canonical) return true;
  if (e.dynamic === 'miaoshou') {
    return exists(path.join(toolsHome, '.catpaw')) || miaoshouProfiles(toolsHome).length > 0;
  }
  if (e.dynamic === 'minimax') return exists(minimaxDataDir(toolsHome));
  return editorDirs(e, toolsHome).some(dir => exists(dir));
}
