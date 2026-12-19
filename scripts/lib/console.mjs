import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { spawn } from 'node:child_process';

import {
  EDITOR_REGISTRY, CWD, GLOBAL_HOME, SKILL_DIR, TOOLS_HOME, editorInstalled, editorPrimaryDir, envError, editorWriteSafeProblem,
  exists, readText, realOrNull, userError,
} from './base.mjs';
import { readOnlyMode } from './args.mjs';
import { lockForCommand } from './lock.mjs';
import {
  customTargetOutsideRoots, inspectPointerEntry, loadEditorEntries, pointerRemovalPlan, pointerWritePlan,
} from './wire.mjs';
import {
  HOOK_TARGETS, inspectHookTarget, planHookInstall, planHookUninstall,
} from './hooks.mjs';
import {
  inspectSkillInstall, skillCopyPlan, skillLinkPlan, skillUnlinkPlan, skillMode,
} from './install.mjs';
import { skillSourceDir } from './build-skill.mjs';
import { compareSkillCopies } from './deliverable.mjs';
import { openTarget, lowerPath } from './platform.mjs';
import { findProject } from './project.mjs';
import { runtimeForEntry } from './receipts.mjs';
import { applyHostChanges, hostConflict, pathIdentity } from './host-write.mjs';
import { collectUiData } from './ui.mjs';
import { editorInstructionFile, minimaxDataRoot } from './editors.mjs';

const MAX_BODY = 64 * 1024;
const MAX_PLANS = 20;

function version() {
  try { return JSON.parse(fs.readFileSync(path.join(SKILL_DIR, 'package.json'), 'utf8')).version; }
  catch { return 'unknown'; }
}

function norm(p) {
  return lowerPath(path.resolve(p));
}

// 与 prefs.mjs 的 hostId 同名不同义：这里是注册表 hook id / 目录派生 id。
function hostId(entry) {
  // R7-16：hook 关联消费注册表声明（entry.hook → HOOK_TARGETS.id），不再按目录二次匹配；
  // 表错配已在 hooks.mjs 加载期报错，这里拿不到就是真没有钩子协议。
  const hook = entry.hook ? HOOK_TARGETS.find(t => t.id === entry.hook) : null;
  if (hook) return hook.id;
  const rel = path.relative(TOOLS_HOME, entry.dir || path.dirname(entry.file || '')).split(path.sep).join('/');
  return `host-${createHash('sha1').update(rel || entry.name).digest('hex').slice(0, 10)}`;
}

function collectHostRecords(proj) {
  const byDir = new Map();
  const add = (entry) => {
    const dir = entry.dir || (entry.file ? path.dirname(entry.file) : '');
    if (!dir) return;
    const key = norm(dir);
    if (!byDir.has(key)) byDir.set(key, { ...entry, dir });
  };
  for (const e of EDITOR_REGISTRY) {
    add({
      name: e.name,
      dir: editorPrimaryDir(e),
      file: e.file ? editorInstructionFile(e) : null,
      header: e.header,
      skillSub: e.skillSub || null,
      skillRoots: e.skillRoots || null,
      skillMode: e.skillMode || null,
      dynamic: e.dynamic || null,
      hook: e.hook || null,
      canonical: !!e.canonical,
      instructionsViaAgents: !!e.instructionsViaAgents,
      skillsViaAgents: !!e.skillsViaAgents,
      dataRoot: e.dynamic === 'minimax' ? minimaxDataRoot() : null,
    });
  }
  for (const e of loadEditorEntries()) add(e);
  for (const t of HOOK_TARGETS) {
    add({
      name: t.name,
      dir: t.minimax ? minimaxDataRoot().dir : path.join(TOOLS_HOME, t.dir),
      file: null, header: '', skillSub: null,
      dataRoot: t.minimax ? minimaxDataRoot() : null,
    });
  }
  return [...byDir.values()].map(entry => {
    const installed = editorInstalled(entry);
    const hookTarget = entry.hook ? HOOK_TARGETS.find(t => t.id === entry.hook) || null : null;
    const skill = entry.skillSub
      ? inspectSkillInstall(entry, installed)
      : { tone: 'info', label: '不适用', detail: '该宿主没有已知技能目录', path: '无' };
    const pointer = entry.file
      ? inspectPointerEntry(entry, installed)
      : { tone: installed ? 'info' : '', label: installed ? '按需加载' : '未安装', detail: '没有已知全局指令入口', path: '无' };
    const hook = hookTarget
      ? inspectHookTarget(hookTarget, installed)
      : { applicable: false, tone: 'info', label: '不适用', detail: '该宿主没有已知钩子协议', path: '无', start: null, end: null };
    const runtime = hookTarget
      ? runtimeForEntry(hookTarget.id, proj, {
        installed, configured: hook.start?.state === 'ok', readOnly: !!hookTarget.readOnly,
      })
      : { applicable: false, tone: 'info', label: '不适用', detail: '该宿主没有已知钩子协议' };
    const attention = installed && ([skill, pointer, hook].some(x => x.tone === 'warn' || x.tone === 'bad')
      || (runtime.applicable && (runtime.tone === 'warn' || runtime.tone === 'bad')));
    const healthy = installed && !attention;
    return {
      id: hostId(entry), name: entry.name, entry, hookTarget, installed, skill, pointer, hook, runtime, attention, healthy,
      dataRoot: entry.dataRoot || null,
    };
  }).sort((a, b) => Number(b.installed) - Number(a.installed) || a.name.localeCompare(b.name));
}

function hashChanges(changes) {
  return createHash('sha256').update(JSON.stringify(changes.map(c => ({
    type: c.type, target: c.target, before: c.before, after: c.after, source: c.source || null,
    // 接管类变更的独有字段也要进哈希：备份落点或原链接变了，计划就不能按旧预演应用。
    ...(c.backup ? { backup: c.backup } : {}),
    ...(c.beforeLink ? { beforeLink: c.beforeLink } : {}),
    ...(c.beforeReal ? { beforeReal: c.beforeReal } : {}),
  })))).digest('hex');
}

function diffLines(before, after) {
  if (before === after) return [];
  const a = (before || '').split(/\r?\n/);
  const b = (after || '').split(/\r?\n/);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length, endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const rows = [];
  if (start > 0) rows.push({ type: 'ctx', text: a[start - 1] });
  for (let i = start; i < endA; i++) rows.push({ type: 'del', text: a[i] });
  for (let i = start; i < endB; i++) rows.push({ type: 'add', text: b[i] });
  if (endA < a.length) rows.push({ type: 'ctx', text: a[endA] });
  if (rows.length > 120) return [{ type: 'ctx', text: `差异较大：${rows.length} 行，仅展示前后各 60 行` }, ...rows.slice(0, 60), ...rows.slice(-60)];
  return rows;
}

function fileChange(target, before, after) {
  return { type: after === null ? 'file-delete' : 'file-write', target, before, after };
}

function makePlan(host, kind, title, changes, extra = {}) {
  const usable = changes.filter(c => c.changed !== false);
  return {
    id: `${host.id}:${kind}`,
    hostId: host.id,
    hostName: host.name,
    kind,
    title,
    changes: usable,
    hash: hashChanges(usable),
    blocked: extra.blocked || '',
    checks: extra.checks || ['仅写入计划点名的宿主路径', '应用前再次读取并核对计划哈希', '失败时从本地备份回滚'],
    rollback: extra.rollback || '恢复应用前备份；链接操作只移除本计划创建的链接。',
  };
}

// 接管旧接入：目标已存在但不是本仓库的接入时，install 只会提示「先自行移走」。
// 这里把它变成显式计划，原则只有一条——不删除用户目录：
//   链接（含悬空）→ 只替换链接本身；真实目录 → 改名备份后建链/拷贝。
function buildTakeoverPlan(host, source) {
  const label = host.skill.label;
  const target = host.skill.path;
  const mode = skillMode(host.entry);
  if (label === '非自有目录') {
    // 备份名由目标 + 目录身份派生：同一次预演与重扫得到同一个名字，计划哈希才稳定；
    // 用户目录内容一变（身份变），计划自然失效，要求重新预演。
    const identity = pathIdentity(target) || '';
    const backup = `${target}.kom-backup-${createHash('sha1').update(`${target}:${identity}`).digest('hex').slice(0, 8)}`;
    const changes = [
      {
        type: 'dir-move', target, backup, beforeStat: identity || null,
        before: '真实目录（非本仓库接入）', after: `改名备份 → ${backup}`,
      },
      mode === 'copy'
        ? { type: 'dir-copy', target, source, before: '（已移走）', after: `+ keep-one-memory 真实目录拷贝 ← ${source}` }
        : { type: 'link-create', target, source, before: '（已移走）', after: `+ keep-one-memory → ${source}` },
    ];
    return makePlan(host, 'skill-takeover', '接管旧目录：改名备份后改为标准接入', changes, {
      checks: [
        '旧目录只改名，不删除、不复制内容',
        '应用前核对目录身份与计划哈希，目录被替换就拒绝',
        `备份与目标同目录（rename）：${backup}`,
        '应用后复核链接 / 拷贝与标准源一致',
      ],
      rollback: '删除本计划新建的链接或拷贝，再把备份目录原名移回；用户原目录内容保持不变。',
    });
  }
  if (label === '指向其他目录' || label === '链接失效') {
    const beforeLink = (() => { try { return fs.readlinkSync(target); } catch { return ''; } })();
    const beforeReal = realOrNull(target);
    const changes = [{
      type: 'link-repoint', target, source, beforeStat: null,
      beforeLink, beforeReal,
      before: `链接 → ${beforeReal || beforeLink || '（不可解析）'}`,
      after: `链接 → ${source}`,
    }];
    return makePlan(host, 'skill-takeover', label === '链接失效' ? '接管失效链接：重建到标准安装' : '重定向链接：改为指向标准安装', changes, {
      checks: [
        '只替换链接本身，不触碰原指向目录的内容',
        '应用前核对原链接目标，链接被别人改过就拒绝',
        '应用后复核准入源与标准安装一致',
      ],
      rollback: `重建原链接 → ${beforeReal || beforeLink || '（原链接）'}；目标目录内容不受影响。`,
    });
  }
  // 文件占用 / 无法校验：不生成写操作，只给一张需人工处理的指引卡。
  return makePlan(host, 'skill-takeover', '接管旧接入（需要人工处理）', [], {
    blocked: `${label}：${host.skill.detail}。控制台不会删除或覆盖该路径，请先手动移走 / 清理后重新扫描。`,
  });
}

function buildRepairPlans(records = collectHostRecords(), args = { flags: {} }) {
  const plans = [];
  // 安装源单点：dist/skill（标准安装包）优先，未构建/已过期时退回仓库整目录。
  // 一次扫描只取一次——构建后清单会变，取两次会让同一批计划里的源不一致。
  const source = skillSourceDir();
  for (const host of records) {
    if (!host.installed) continue;
    if (host.entry.skillSub && skillMode(host.entry) === 'copy'
      && ['待拷贝', '拷贝过期', '链接不生效'].includes(host.skill.label)) {
      const p = skillCopyPlan(host.entry, args);
      const changes = (p.targets || []).filter(row => row.changed).map(row => ({
        type: 'dir-copy',
        target: row.file,
        before: row.before,
        after: row.after,
        source,
        // 普通目录覆盖前要锁住身份（预演后被人换成别的目录就拒绝）；不存在/自有链接时为 null。
        beforeStat: row.before === '拷贝过期' ? pathIdentity(row.file) : null,
      }));
      plans.push(makePlan(host, 'skill-copy', '拷贝 keep-one-memory 技能目录', changes, {
        blocked: p.blocked || p.safetyProblem || '',
        checks: ['只写入宿主技能目录', '应用前再次读取并核对计划哈希', '失败时从本地备份回滚（旧拷贝整树保留）'],
        rollback: '移除本计划铺下的真实目录；若原来是指向本仓库的链接，则重建该链接。',
      }));
    } else if (host.entry.skillSub && (host.skill.label === '待链接' || host.skill.label === '部分待链接'
      || (host.entry.dynamic === 'miaoshou' && host.skill.tone === 'warn'))) {
      const p = skillLinkPlan(host.entry, args);
      const changes = (p.targets || []).filter(row => row.changed).map(row => ({
        type: 'link-create', target: row.file, before: row.before, after: row.after, source,
      }));
      plans.push(makePlan(host, 'skill-link', '建立 keep-one-memory 技能链接', changes, {
        blocked: p.blocked || p.safetyProblem || '',
      }));
    } else if (host.entry.skillSub && !host.entry.dynamic
      && ['非自有目录', '指向其他目录', '链接失效', '路径被文件占用', '无法校验'].includes(host.skill.label)) {
      plans.push(buildTakeoverPlan(host, source));
    }
    if (host.entry.file && (host.pointer.tone === 'warn' || host.pointer.tone === 'bad')) {
      try {
        const p = pointerWritePlan(host.entry);
        if (p.changed) {
          // R7-15：editors.json 自定义条目的落点在登记面之外时，预演必须点名（照写不拦，
          // 用户明示的路径有效，但静默写登记面之外才是问题）
          const checks = ['只更新 keep-one-memory 标记块', '保留文件内其他内容与行尾风格', '应用后复核 recall / search / log 入口'];
          if (customTargetOutsideRoots(host.entry)) {
            checks.unshift(`⚠ 自定义落点在已登记编辑器目录之外：${host.entry.file}（editors.json 明示的路径）`);
          }
          plans.push(makePlan(host, 'pointer-wire', '刷新指令指针', [fileChange(p.file, p.before, p.after)], { checks }));
        }
      } catch (e) {
        plans.push(makePlan(host, 'pointer-wire', '刷新指令指针', [], { blocked: e.message }));
      }
    }
    if (host.hookTarget && (host.hook.tone === 'warn' || host.hook.tone === 'bad')) {
      try {
        const p = planHookInstall(host.hookTarget);
        if (p.changed) plans.push(makePlan(host, 'hook-install', '安装或修复会话钩子', p.changes || [fileChange(p.file, p.before, p.after)], {
          blocked: p.blocked || '',
          checks: ['只替换 kom 自己的 hook 条目', '用户其他 hooks 与配置键保持原样', '应用后重新读取宿主配置状态'],
        }));
      } catch (e) {
        plans.push(makePlan(host, 'hook-install', '安装或修复会话钩子', [], { blocked: e.message }));
      }
    }
  }
  return plans;
}

function buildUninstallPlan(host) {
  const changes = [];
  if (host.entry.skillSub) {
    const p = skillUnlinkPlan(host.entry);
    for (const row of (p.targets || []).filter(item => item.changed)) {
      if (row.kind === 'dir') {
        changes.push({
          type: 'dir-delete', target: row.file, before: row.before, after: row.after,
          source: SKILL_DIR, beforeStat: pathIdentity(row.file),
        });
      } else {
        changes.push({ type: 'link-delete', target: row.file, before: row.before, after: row.after, source: SKILL_DIR });
      }
    }
  }
  if (host.entry.file) {
    const p = pointerRemovalPlan(host.entry);
    if (p.changed && p.state !== 'broken') changes.push(fileChange(p.file, p.before, p.after));
  }
  if (host.hookTarget) {
    const p = planHookUninstall(host.hookTarget);
    if (p.changed) changes.push(...(p.changes || [fileChange(p.file, p.before, p.after)]));
  }
  if (!changes.length) return null;
  return makePlan(host, 'uninstall', '卸载 keep-one-memory 接入', changes, {
    checks: ['只移除指向当前仓库的技能链接', '只移除 kom 标记块与 kom hook', '用户已有内容与其他技能不删除'],
    rollback: '恢复指针 / hook 文件备份，并重建本计划移除的自有链接。',
  });
}

// dir-copy 的预览行：把来源与目标的版本摆出来。应用时走的是「计划已确认」的强制覆盖，
// 版本高低就是用户判断「这一步是不是降级」的唯一依据，所以必须出现在确认之前。
function copyDiffLines(c) {
  const source = c.source || SKILL_DIR;
  const lines = [
    { type: 'ctx', text: `target: ${c.target}` },
    { type: 'add', text: `+ keep-one-memory 真实目录拷贝 ← ${source}（SKILL.md / config.defaults.json / scripts / references / templates）` },
  ];
  const cmp = compareSkillCopies(source, c.target);
  if (cmp.exists && cmp.srcVer && cmp.tgtVer) {
    const note = cmp.downgrade
      ? '（降级覆盖：目标版本更新）'
      : cmp.sameVersionDiff ? `（同版本，内容不同 ${cmp.sameVersionDiff.count} 处）` : '';
    lines.push({ type: 'ctx', text: `版本：来源 v${cmp.srcVer} → 目标 v${cmp.tgtVer}${note}` });
  }
  return lines;
}

function publicPlan(plan) {
  return {
    id: plan.id, hostId: plan.hostId, hostName: plan.hostName, kind: plan.kind,
    title: plan.title, hash: plan.hash, blocked: plan.blocked,
    checks: plan.checks, rollback: plan.rollback,
    changes: plan.changes.map(c => ({
      type: c.type,
      target: c.target,
      diff: c.type === 'link-repoint'
        ? [
          { type: 'ctx', text: `target: ${c.target}` },
          { type: 'del', text: `- 链接 → ${c.beforeReal || c.beforeLink || '（不可解析）'}` },
          { type: 'add', text: `+ 链接 → ${c.source}` },
        ]
        : c.type === 'dir-move'
          ? [
            { type: 'ctx', text: `target: ${c.target}` },
            { type: 'del', text: '- 原目录整树（改名为备份，不删除）' },
            { type: 'add', text: `+ 备份位置：${c.backup}` },
          ]
          : c.type === 'dir-copy'
        ? copyDiffLines(c)
        : c.type.startsWith('link') || c.type === 'dir-delete'
          ? [
            { type: 'ctx', text: `target: ${c.target}` },
            { type: c.type === 'link-create' ? 'add' : 'del', text: c.type === 'dir-delete'
              ? '- keep-one-memory App Extension package'
              : `${c.type === 'link-create' ? '+' : '-'} keep-one-memory ${c.type === 'link-create' ? '→' : '←'} ${c.source || SKILL_DIR}` },
          ]
          : diffLines(c.before, c.after),
    })),
  };
}

export function collectConsoleUiState() {
  const proj = findProject(CWD);
  if (!proj) throw userError('当前位置向上未找到项目记忆 → 在项目根执行 kom init');
  return collectUiData(proj);
}

export function collectConsoleState() {
  const proj = findProject(CWD);
  const records = collectHostRecords(proj);
  const repairPlans = buildRepairPlans(records);
  return {
    meta: {
      version: version(), generatedAt: new Date().toISOString(), readOnly: readOnlyMode(),
      scope: 'keep-one-memory', service: '127.0.0.1',
    },
    summary: {
      recognized: records.length,
      installed: records.filter(h => h.installed).length,
      healthy: records.filter(h => h.healthy).length,
      attention: records.filter(h => h.attention).length,
      plans: repairPlans.length,
    },
    hosts: records.map(h => ({
      id: h.id, name: h.name, installed: h.installed, attention: h.attention, healthy: h.healthy,
      dir: h.entry.dir, dataRoot: h.dataRoot || null,
      skill: h.skill, pointer: h.pointer, hook: h.hook, runtime: h.runtime,
    })),
    repairPlans: repairPlans.map(publicPlan),
  };
}

function allPlans() {
  const records = collectHostRecords(findProject(CWD));
  return [
    ...buildRepairPlans(records),
    ...records.map(host => {
      try { return buildUninstallPlan(host); }
      catch { return null; }
    }).filter(Boolean),
  ];
}

export function getConsolePlan(planId) {
  const plan = allPlans().find(p => p.id === planId);
  if (!plan) throw userError(`未知或已失效的变更计划：${planId}`);
  return publicPlan(plan);
}

export function getHostUninstallPlan(hostId) {
  const host = collectHostRecords(findProject(CWD)).find(h => h.id === hostId);
  if (!host) throw userError(`未知宿主：${hostId}`);
  const plan = buildUninstallPlan(host);
  if (!plan) throw userError('该宿主没有可卸载的 keep-one-memory 接入');
  return publicPlan(plan);
}

export function applyConsolePlans(previews, opts = {}) {
  if (readOnlyMode()) throw userError('KOM_READ_ONLY=1：控制台只读模式不开放应用');
  if (!Array.isArray(previews) || !previews.length || previews.length > MAX_PLANS) {
    throw userError(`plans 必须是 1..${MAX_PLANS} 项计划`);
  }
  const safetyProblem = editorWriteSafeProblem({ flags: opts.force ? { force: true } : {} }, 'console apply');
  if (safetyProblem) throw userError(safetyProblem);
  const lock = lockForCommand(GLOBAL_HOME, 'console apply');
  try {
    const current = allPlans();
    const selected = [];
    const targets = new Set();
    for (const preview of previews) {
      const plan = current.find(p => p.id === preview?.id);
      if (!plan) throw hostConflict(409, `计划已失效，请重新扫描：${preview?.id || '未知'}`);
      if (plan.hash !== preview.hash) throw hostConflict(409, `计划内容已变化，请重新预演：${plan.id}`);
      if (plan.blocked) throw userError(plan.blocked);
      if (!plan.changes.length) throw userError(`计划没有可应用变更：${plan.id}`);
      // 同一计划内的目标可以出现多次（接管 = 先移走旧目录、再在原路径建链/拷贝），
      // 冲突检测只拦「不同计划写同一目标」。
      const withinPlan = new Set();
      for (const c of plan.changes) {
        const key = norm(c.target);
        if (targets.has(key)) throw userError(`多个计划写入同一目标，已拒绝：${c.target}`);
        withinPlan.add(key);
      }
      for (const key of withinPlan) targets.add(key);
      selected.push(plan);
    }
    const changes = selected.flatMap(p => p.changes);
    const backup = applyHostChanges(changes, { plans: selected, label: 'console' });
    return { ok: true, backup: backup.dir, applied: selected.map(p => p.id) };
  } finally {
    lock.release();
  }
}

function validHost(req, port) {
  const host = String(req.headers.host || '');
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
}

function validOrigin(req) {
  return String(req.headers.origin || '') === `http://${req.headers.host || ''}`;
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw hostConflict(413, '请求体过大');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw hostConflict(400, '请求体不是合法 JSON'); }
}

function pageHtml(token, nonce) {
  const file = path.join(SKILL_DIR, 'templates', 'console.html');
  const raw = readText(file);
  if (!raw) throw envError(`控制台模板缺失：${file}`);
  return raw
    .replaceAll('__KOM_TOKEN__', token)
    .replaceAll('__KOM_NONCE__', nonce)
    .replaceAll('__KOM_VERSION__', version());
}

export function createConsoleServer(opts = {}) {
  const token = randomBytes(24).toString('hex');
  const force = !!opts.force;
  // R7-14：令牌比较走常量时间——本地多四层兜底（127.0.0.1 绑定、Host 白名单、CSP nonce、
  // 单用户模型），计时侧信道实际可利用性极低，属一行级加固；长度不等先短路不泄长度。
  const tokenOk = (received) => {
    const a = Buffer.from(String(received ?? ''), 'utf8');
    const b = Buffer.from(token, 'utf8');
    return a.length === b.length && timingSafeEqual(a, b);
  };
  let lastActivity = Date.now();
  const server = http.createServer(async (req, res) => {
    lastActivity = Date.now();
    const port = server.address()?.port;
    if (!validHost(req, port)) return sendJson(res, 403, { error: 'Host 不被允许' });
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host}`);
      if (req.method === 'GET' && url.pathname === '/') {
        const nonce = randomBytes(18).toString('base64');
        const html = pageHtml(token, nonce);
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Length': Buffer.byteLength(html),
          'Cache-Control': 'no-store',
          'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'no-referrer',
        });
        res.end(html);
        return;
      }
      if (!tokenOk(req.headers['x-kom-token'])) return sendJson(res, 401, { error: '缺少或无效的控制台令牌' });
      if (req.method === 'GET' && url.pathname === '/api/state') {
        sendJson(res, 200, collectConsoleState());
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/ui') {
        sendJson(res, 200, collectConsoleUiState());
        return;
      }
      if (req.method === 'POST' && (url.pathname === '/api/plan' || url.pathname === '/api/apply')) {
        if (!validOrigin(req)) return sendJson(res, 403, { error: 'Origin 不被允许' });
        const body = await readBody(req);
        if (url.pathname === '/api/plan') {
          const plan = body.planId
            ? getConsolePlan(String(body.planId))
            : getHostUninstallPlan(String(body.hostId || ''));
          sendJson(res, 200, plan);
          return;
        }
        const result = applyConsolePlans(body.plans, { force });
        sendJson(res, 200, { ...result, state: collectConsoleState() });
        return;
      }
      sendJson(res, 404, { error: '没有这个接口' });
    } catch (e) {
      sendJson(res, e.httpStatus || (e instanceof TypeError ? 400 : (e.komUser ? 400 : 500)), { error: e.message });
    }
  });
  const idle = setInterval(() => {
    if (Date.now() - lastActivity < 30 * 60 * 1000) return;
    server.close(() => process.exit(0));
  }, 60 * 1000);
  idle.unref();
  server.once('close', () => clearInterval(idle));
  server.on('clientError', (_err, socket) => { try { socket.destroy(); } catch { /* ignore */ } });
  return { server, token };
}

function openBrowser(url) {
  const { cmd, argv } = openTarget('url', url);
  try {
    const child = spawn(cmd, argv, { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => { /* 打不开不影响服务本身 */ });
    child.unref();
  } catch { /* 同上 */ }
}

export function cmdConsole(args = {}) {
  if (readOnlyMode()) throw userError('KOM_READ_ONLY=1：控制台应用需要写权限，已拒收');
  const rawPort = args.options?.port ?? '4765';
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw userError('--port 必须是 0..65535 的整数');
  const { server } = createConsoleServer({ force: !!args.flags?.force });
  server.on('error', e => {
    console.error(`✗ 控制台监听失败（${e.code || e.message}）`);
    process.exitCode = 1;
  });
  server.listen(port, '127.0.0.1', () => {
    const actual = server.address().port;
    const url = `http://127.0.0.1:${actual}/`;
    console.log(`✓ kom console 已启动：${url}`);
    console.log('  仅监听 127.0.0.1；关闭终端或按 Ctrl+C 停止。');
    if (!args.flags?.['no-open']) openBrowser(url);
  });
  const stop = () => server.close(() => process.exit(0));
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  return server;
}
