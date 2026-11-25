import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';

import {
  EDITOR_REGISTRY, CWD, GLOBAL_HOME, SKILL_DIR, TOOLS_HOME, editorInstalled, envError, editorWriteSafeProblem,
  exists, readForRewrite, readText, userError, writeText,
} from './base.mjs';
import { readOnlyMode } from './args.mjs';
import { lockForCommand } from './lock.mjs';
import {
  inspectPointerEntry, loadEditorEntries, pointerRemovalPlan, pointerWritePlan,
} from './wire.mjs';
import {
  HOOK_TARGETS, inspectHookTarget, planHookInstall, planHookUninstall,
} from './hooks.mjs';
import {
  inspectSkillInstall, skillLinkPlan, skillUnlinkPlan,
} from './install.mjs';
import { findProject } from './project.mjs';
import { runtimeForEntry } from './receipts.mjs';

const MAX_BODY = 64 * 1024;
const MAX_PLANS = 20;

function version() {
  try { return JSON.parse(fs.readFileSync(path.join(SKILL_DIR, 'package.json'), 'utf8')).version; }
  catch { return 'unknown'; }
}

function norm(p) {
  const r = path.resolve(p);
  return process.platform === 'win32' ? r.toLowerCase() : r;
}

function samePath(a, b) { return norm(a) === norm(b); }

function hostId(entry) {
  const hook = HOOK_TARGETS.find(t => samePath(path.join(TOOLS_HOME, t.dir), entry.dir));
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
      dir: path.join(TOOLS_HOME, e.dir),
      file: e.file ? path.join(TOOLS_HOME, e.file) : null,
      header: e.header,
      skillSub: e.skillSub || null,
      skillRoots: e.skillRoots || null,
      dynamic: e.dynamic || null,
    });
  }
  for (const e of loadEditorEntries()) add(e);
  for (const t of HOOK_TARGETS) {
    add({ name: t.name, dir: path.join(TOOLS_HOME, t.dir), file: null, header: '', skillSub: null });
  }
  return [...byDir.values()].map(entry => {
    const installed = editorInstalled(entry);
    const hookTarget = HOOK_TARGETS.find(t => samePath(path.join(TOOLS_HOME, t.dir), entry.dir)) || null;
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
    };
  }).sort((a, b) => Number(b.installed) - Number(a.installed) || a.name.localeCompare(b.name));
}

function hashChanges(changes) {
  return createHash('sha256').update(JSON.stringify(changes.map(c => ({
    type: c.type, target: c.target, before: c.before, after: c.after, source: c.source || null,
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

function buildRepairPlans(records = collectHostRecords(), args = { flags: {} }) {
  const plans = [];
  for (const host of records) {
    if (!host.installed) continue;
    if (host.entry.skillSub && (host.skill.label === '待链接' || host.skill.label === '部分待链接'
      || (host.entry.dynamic === 'miaoshou' && host.skill.tone === 'warn'))) {
      const p = skillLinkPlan(host.entry, args);
      const changes = (p.targets || []).filter(row => row.changed).map(row => ({
        type: 'link-create', target: row.file, before: row.before, after: row.after, source: SKILL_DIR,
      }));
      plans.push(makePlan(host, 'skill-link', '建立 keep-one-memory 技能链接', changes, {
        blocked: p.blocked || p.safetyProblem || '',
      }));
    }
    if (host.entry.file && (host.pointer.tone === 'warn' || host.pointer.tone === 'bad')) {
      try {
        const p = pointerWritePlan(host.entry);
        if (p.changed) plans.push(makePlan(host, 'pointer-wire', '刷新指令指针', [fileChange(p.file, p.before, p.after)], {
          checks: ['只更新 keep-one-memory 标记块', '保留文件内其他内容与行尾风格', '应用后复核 recall / search / log 入口'],
        }));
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
      changes.push({ type: 'link-delete', target: row.file, before: row.before, after: row.after, source: SKILL_DIR });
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

function publicPlan(plan) {
  return {
    id: plan.id, hostId: plan.hostId, hostName: plan.hostName, kind: plan.kind,
    title: plan.title, hash: plan.hash, blocked: plan.blocked,
    checks: plan.checks, rollback: plan.rollback,
    changes: plan.changes.map(c => ({
      type: c.type,
      target: c.target,
      diff: c.type.startsWith('link') || c.type === 'dir-delete'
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
      dir: h.entry.dir,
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

function backupDir() {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return path.join(GLOBAL_HOME, 'local', 'console-backup', `${stamp}-${randomBytes(4).toString('hex')}`);
}

function createBackup(changes, plans) {
  const dir = backupDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const manifest = { createdAt: new Date().toISOString(), plans: plans.map(p => p.id), targets: [] };
  let seq = 0;
  for (const c of changes) {
    if (c.type.startsWith('file')) {
      const name = `${String(++seq).padStart(2, '0')}-${createHash('sha1').update(c.target).digest('hex').slice(0, 10)}-${path.basename(c.target)}`;
      if (c.before !== null) writeText(path.join(dir, name), c.before);
      manifest.targets.push({ type: c.type, target: c.target, backup: c.before === null ? null : name });
    } else {
      manifest.targets.push({ type: c.type, target: c.target, source: c.source || SKILL_DIR });
    }
  }
  writeText(path.join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return { dir, manifest };
}

function applyChange(change) {
  if (change.type === 'file-write') writeText(change.target, change.after);
  else if (change.type === 'file-delete') fs.rmSync(change.target, { force: true });
  else if (change.type === 'link-create') {
    fs.mkdirSync(path.dirname(change.target), { recursive: true });
    fs.symlinkSync(change.source, change.target, process.platform === 'win32' ? 'junction' : 'dir');
  } else if (change.type === 'link-delete') fs.rmSync(change.target, { force: true });
  else if (change.type === 'dir-delete') fs.rmSync(change.target, { recursive: true, force: true });
  else throw userError(`未知变更类型：${change.type}`);
}

function verifyChange(change) {
  if (change.type === 'file-write') {
    if (readForRewrite(change.target) !== change.after) throw new Error(`写入复核失败：${change.target}`);
  } else if (change.type === 'file-delete') {
    if (exists(change.target)) throw new Error(`删除复核失败：${change.target}`);
  } else if (change.type === 'link-create') {
    let real = null;
    try { real = fs.realpathSync(change.target); } catch { /* 失效 */ }
    if (!real || !samePath(real, change.source)) throw new Error(`链接复核失败：${change.target}`);
  } else if (change.type === 'link-delete') {
    try { fs.lstatSync(change.target); throw new Error(`链接删除复核失败：${change.target}`); }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
  } else if (change.type === 'dir-delete') {
    if (exists(change.target)) throw new Error(`目录删除复核失败：${change.target}`);
  }
}

function assertChangesCurrent(changes) {
  for (const change of changes) {
    if (change.type === 'file-write' || change.type === 'file-delete') {
      if (readForRewrite(change.target) !== change.before) {
        throw httpError(409, `目标在预演后被外部修改，已拒绝应用：${change.target}`);
      }
      continue;
    }
    let current = null;
    try { current = fs.lstatSync(change.target); } catch { /* 不存在 */ }
    if (change.type === 'link-create' && current) {
      throw httpError(409, `链接目标在预演后被外部创建，已拒绝应用：${change.target}`);
    }
    if ((change.type === 'link-delete' || change.type === 'dir-delete') && !current) {
      throw httpError(409, `删除目标在预演后已被外部移除，已拒绝应用：${change.target}`);
    }
  }
}

function rollback(changes) {
  for (const c of [...changes].reverse()) {
    try {
      if (c.type === 'file-write' || c.type === 'file-delete') {
        if (c.before === null) fs.rmSync(c.target, { force: true });
        else writeText(c.target, c.before);
      } else if (c.type === 'link-create') fs.rmSync(c.target, { force: true });
      else if (c.type === 'link-delete') {
        fs.mkdirSync(path.dirname(c.target), { recursive: true });
        fs.symlinkSync(c.source, c.target, process.platform === 'win32' ? 'junction' : 'dir');
      } else if (c.type === 'dir-delete') fs.mkdirSync(c.target, { recursive: true });
    } catch { /* 回滚失败由外层保留备份路径 */ }
  }
}

function httpError(status, message) {
  const e = new Error(message);
  e.httpStatus = status;
  return e;
}

export function applyConsolePlans(previews, opts = {}) {
  if (readOnlyMode()) throw userError('KOM_READ_ONLY=1：控制台只读模式不开放应用');
  if (!Array.isArray(previews) || !previews.length || previews.length > MAX_PLANS) {
    throw userError(`plans 必须是 1..${MAX_PLANS} 项计划`);
  }
  const safetyProblem = editorWriteSafeProblem({ flags: opts.force ? { force: true } : {} }, 'console apply');
  if (safetyProblem) throw userError(safetyProblem);
  const lock = lockForCommand(GLOBAL_HOME, 'console apply');
  let backup = null;
  let changes = [];
  let writing = false;
  try {
    const current = allPlans();
    const selected = [];
    const targets = new Set();
    for (const preview of previews) {
      const plan = current.find(p => p.id === preview?.id);
      if (!plan) throw httpError(409, `计划已失效，请重新扫描：${preview?.id || '未知'}`);
      if (plan.hash !== preview.hash) throw httpError(409, `计划内容已变化，请重新预演：${plan.id}`);
      if (plan.blocked) throw userError(plan.blocked);
      if (!plan.changes.length) throw userError(`计划没有可应用变更：${plan.id}`);
      for (const c of plan.changes) {
        const key = norm(c.target);
        if (targets.has(key)) throw userError(`多个计划写入同一目标，已拒绝：${c.target}`);
        targets.add(key);
      }
      selected.push(plan);
    }
    changes = selected.flatMap(p => p.changes);
    assertChangesCurrent(changes);
    backup = createBackup(changes, selected);
    writing = true;
    for (const change of changes) applyChange(change);
    for (const change of changes) verifyChange(change);
    return { ok: true, backup: backup.dir, applied: selected.map(p => p.id) };
  } catch (e) {
    if (writing) rollback(changes);
    e.message = `${e.message}${writing ? `\n已尝试回滚；备份保留在：${backup?.dir || '未创建'}` : ''}`;
    throw e;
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
    if (size > MAX_BODY) throw httpError(413, '请求体过大');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw httpError(400, '请求体不是合法 JSON'); }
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
  const server = http.createServer(async (req, res) => {
    const port = server.address()?.port;
    if (!validHost(req, port)) return sendJson(res, 403, { error: 'Host 不被允许' });
    const url = new URL(req.url || '/', `http://${req.headers.host}`);
    try {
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
      if (req.headers['x-kom-token'] !== token) return sendJson(res, 401, { error: '缺少或无效的控制台令牌' });
      if (req.method === 'GET' && url.pathname === '/api/state') {
        sendJson(res, 200, collectConsoleState());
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
      sendJson(res, e.httpStatus || (e.komUser ? 400 : 500), { error: e.message });
    }
  });
  server.on('clientError', (_err, socket) => { try { socket.destroy(); } catch { /* ignore */ } });
  return { server, token };
}

function openBrowser(url) {
  const [cmd, argv] = process.platform === 'win32'
    ? ['cmd', ['/c', 'start', '', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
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
