// init.mjs — init：全局与项目初始化
// 由 scripts/kom.mjs 拆分而来；零依赖，Node 18+。

import fs from 'node:fs';
import path from 'node:path';

import { CWD, GLOBAL_HOME, KOM_HOME_EXPLICIT, TEMPLATES, exists, info, ok, todayStr, userError, warn } from './base.mjs';
import { gitRun } from './git.mjs';
import { runHarvest } from './harvest.mjs';
import { suggestHookInstall } from './hooks.mjs';
import { MEM_DIR_RELS, assertMemDirInsideRoot, findOrphanMemProject, findProject, memDirHasFiles, orphanMemDirs, scaffold, shadowedMemDirs } from './project.mjs';
import { scanGlobalEntries } from './prefs.mjs';
import { registerProject } from './registry.mjs';
import { ensureLocalIgnored, ensureMemoryGitAttributes, wireGlobal, wireProjectAgents } from './wire.mjs';

// ---------- init ----------

export function cmdInit(args) {
  if (args.flags.global && args.options.dir) {
    throw userError('--dir 只用于项目初始化：kom init --global 不接受 --dir（全局位置由 KOM_HOME 指定）');
  }
  if (args.flags.global) {
    if (!exists(path.join(TEMPLATES, 'global'))) throw userError('模板目录缺失：templates/global');
    const existed = exists(GLOBAL_HOME);
    scaffold(path.join(TEMPLATES, 'global'), GLOBAL_HOME, { DATE: todayStr() });
    // 模板渲染自检（RC-01）：`{{DATE}}` 没被替换时会留下一行「有内容、没日期」的占位——
    // 它不进新鲜度统计、也不报错，于是停滞铃永远拿不到基线。落盘即报，别等下次静默。
    const gph = scanGlobalEntries();
    if (gph.placeholder) {
      warn(`全局模板有 ${gph.placeholder} 行日期未替换（${gph.unfilled.map(u => `${u.f}:${u.line}`).join('、')}）→ kom pref --fix-dates`);
    }
    if (existed) ok(`全局记忆已确认：${GLOBAL_HOME}（已有文件保留未覆盖）`);
    else ok(`全局记忆已初始化：${GLOBAL_HOME}`);
    if (!KOM_HOME_EXPLICIT) {
      info('提示：多机/多编辑器同步可把 KOM_HOME 指向云盘目录，详见 references/sync-guide.md');
    }
    console.log('# 向各编辑器指令文件写入全局记忆指针（wire）');
    // init 是显式接入动作：指针块里的脚本路径指向别处时也照写（用户主动要求接入），
    // 这与「kom wire 默认报错不改写」的纪律不冲突——那条针对的是被动重跑 wire。
    wireGlobal(args, { rewrite: true });
    // hook 建议只在项目层首次初始化时发一次：全局层刚建完再说一遍是同一句话重复。
    return;
  }

  // 项目初始化。项目根判定：--dir 显式给定 → 以 CWD 为根（用户明确要在这层建）；
  // 否则上层已有记忆层 → 沿用（子目录跑 init 不再造嵌套层），并沿用它的具体位置
  // （.keep-memory 与 docs/memory 都算；此前一律回落到 .keep-memory，会把 docs/memory 项目
  // 悄悄搬进新层、旧层从此读不到）；再否则 git 仓库根 → 以根为准
  const explicitDir = args.options.dir;
  // --dir 只允许两种受支持的记忆层位置：.keep-memory（默认）与 docs/memory（文档惯例特殊的项目）。
  // 记忆层的发现逻辑（findProject / findOrphanMemDir）只认这两处——放别处会建出一个
  // 「init 报成功、但此后所有命令都找不到项目层」的记忆层：写入落在一个永远读不到的地方。
  if (explicitDir) {
    const norm = explicitDir.replace(/\\/g, '/').replace(/\/+$/, '');
    if (!MEM_DIR_RELS.includes(norm)) {
      throw userError(`--dir 只支持 ${MEM_DIR_RELS.join(' 或 ')}（当前：${explicitDir}）\n`
        + '  记忆层位置是受控的：只有这两种路径能被 kom 自动发现；放到别处会导致'
        + '「init 成功但此后 recall/status/focus 都找不到项目层」\n'
        + '  确实需要自定义位置时，把记忆层建在 .keep-memory 或 docs/memory，并在 INDEX.md 里注明');
    }
  }
  let root = CWD;
  let inherited = null;
  if (!explicitDir) {
    const parent = findProject(CWD);
    if (parent) {
      inherited = parent;
      if (path.resolve(parent.root) !== path.resolve(CWD)) {
        root = parent.root;
        info(`检测到上层项目记忆：${parent.memDir}，init 沿用该层（子目录另立记忆层请用 --dir）`);
      }
    } else {
      // INDEX 丢失不等于记忆层不存在：先在受支持位置找孤儿层，回原位置补 INDEX。
      // 直接回落到 .keep-memory 会在 docs/memory 项目上另建一层，把旧进度永久遮蔽。
      const orphan = findOrphanMemProject(CWD);
      if (orphan && orphan.all.length > 1) {
        const picks = orphan.all.map(o => {
          const rel = path.relative(o.root, o.memDir).replace(/\\/g, '/');
          return path.resolve(o.root) === path.resolve(CWD)
            ? `kom init --dir ${rel}`
            : `在 ${o.root} 执行 kom init --dir ${rel}`;
        });
        throw userError(`发现多个缺 INDEX.md 的记忆目录，不能自动选择恢复位置：\n`
          + orphan.all.map(o => `  - ${o.memDir}`).join('\n')
          + '\n  自动挑一层会让另一层的进度留在永远读不到的位置。\n'
          + '  先合并：把要保留的文件移入同一层，删除另一处残留后重跑 kom init；\n'
          + `  或指定要恢复的那一层：${picks.join('；')}`);
      }
      if (orphan) {
        inherited = orphan;
        root = orphan.root;
        info(`检测到缺 INDEX.md 的记忆层：${orphan.memDir}，init 在原位置恢复（不另建遮蔽层）`);
      } else {
        const top = gitRun(CWD, ['rev-parse', '--show-toplevel']);
        if (top && path.resolve(top) !== path.resolve(CWD)) {
          root = path.resolve(top);
          info(`检测到 git 仓库根：${root}，init 以仓库根为项目根（子目录另立记忆层请用 --dir）`);
        }
      }
    }
  }
  const memDir = explicitDir
    ? path.resolve(root, explicitDir)
    : (inherited ? inherited.memDir : path.resolve(root, MEM_DIR_RELS[0]));
  assertMemDirInsideRoot(root, memDir);
  // 同根双层：两种位置都在发现范围内，同时存在时 .keep-memory 优先——另一层永远读不到。
  // 显式要新位置而旧层还在 → 拒绝并给「沿用/先移走」两条路；默认路径发现旧层 → 只点名（不阻塞修复）
  if (explicitDir) {
    const conflicts = shadowedMemDirs(root, memDir);
    if (conflicts.length) {
      throw userError(`同一项目根已有记忆层 ${conflicts.join('、')}，不能再在 ${explicitDir} 另建一层：\n`
        + '  .keep-memory 与 docs/memory 都在自动发现范围内，同根双层会让其中一层被永久遮蔽、永远读不到。\n'
        + `  沿用现有层：去掉 --dir 重跑 kom init；确要改用 ${explicitDir}：先把现有层移走或合并`);
    }
    if (!exists(path.join(memDir, 'INDEX.md'))) {
      const orphans = orphanMemDirs(root, memDir);
      if (orphans.length) {
        if (!memDirHasFiles(memDir)) {
          const rel = path.relative(root, orphans[0]).replace(/\\/g, '/');
          throw userError(`同一项目根已有缺 INDEX.md 的记忆层 ${orphans.join('、')}，不能在 ${explicitDir} 另建新层：\n`
            + '  旧层里的进度会被永久遮蔽、此后所有命令都读不到。\n'
            + `  在原位置恢复：kom init --dir ${rel}；或先合并/移走旧层再重跑`);
        }
        // 显式 --dir 指向候选残留层 = 用户已选定恢复目标；另一处只告警，不阻断
        warn(`已按 --dir 选择恢复 ${memDir}；另一处残留 ${orphans.join('、')} 仍不会被读取，请合并或移走`);
      }
    }
  } else {
    for (const d of shadowedMemDirs(root, memDir)) {
      warn(`同根还有记忆层 ${d}，被 ${memDir} 遮蔽（不会被任何命令自动读取）——合并或移除其中一层`);
    }
  }
  const fresh = !exists(path.join(memDir, 'INDEX.md'));
  const logExisted = exists(path.join(memDir, 'log')); // 脚手架会递归建目录，先记录原状态
  // INDEX 存在也不跳过脚手架：缺接力棒/索引模板时无覆盖补齐，已有自定义文件一律保留
  const created = scaffold(path.join(TEMPLATES, 'project'), memDir, {
    PROJECT_NAME: path.basename(root),
    DATE: todayStr(),
  });
  fs.mkdirSync(path.join(memDir, 'log'), { recursive: true });
  fs.mkdirSync(path.join(memDir, 'pitfalls'), { recursive: true });
  if (!fresh) {
    const extra = [];
    if (created.length) extra.push(`补齐缺失文件 ${created.length} 个`);
    if (!logExisted) extra.push('补建 log 目录');
    ok(`项目记忆已存在：${memDir}（${extra.length ? `${extra.join('、')}，` : ''}已有文件保留未覆盖）`);
  } else {
    ok(`项目记忆已初始化：${memDir}`);
  }
  const projectPointer = wireProjectAgents(root, memDir);
  if (!projectPointer) process.exitCode = 1;
  ensureLocalIgnored(root, memDir);
  ensureMemoryGitAttributes(root, memDir);

  // hook 建议只发一次：记忆层刚建起来这一刻是唯一自然的时机，重复 init 不再念。
  // 放在全局层缺失的提前 return 之前——否则首次 init 反而一句都不提。
  if (fresh && !args.flags['no-hook']) suggestHookInstall();

  if (!exists(GLOBAL_HOME)) {
    warn(`全局记忆不存在（${GLOBAL_HOME}），请先执行：kom init --global`);
    return;
  }
  if (registerProject(root, memDir)) ok(`已登记到全局 projects.md：${path.basename(root)}`);

  // 冷启动种子只在首次脚手架时跑一次：重复 init 不再向候选区重复追加同一批采集
  if (fresh) {
    const h = runHarvest({ root, memDir }, 7);
    if (h) info(`现成知识已采集 → ${path.relative(root, h.file)}（agent 开场按 capture-rules 提炼）`);
  }

}
