import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

import { createConsoleServer } from '../../lib/console.mjs';
import { todayStr } from '../../lib/base.mjs';

const home = process.env.KOM_HOME;
const tools = process.env.KOM_TOOLS_HOME;
if (!home || !tools) throw new Error('KOM_HOME / KOM_TOOLS_HOME required');

const { server } = createConsoleServer();
await new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', resolve);
});
const base = `http://127.0.0.1:${server.address().port}`;
const result = { checks: {}, paths: {} };

async function request(urlPath, { method = 'GET', token, headers = {}, body } = {}) {
  return fetch(`${base}${urlPath}`, {
    method,
    headers: {
      ...(token ? { 'X-KOM-Token': token } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

try {
  const pageRes = await request('/');
  const html = await pageRes.text();
  const token = html.match(/<meta name="kom-token" content="([a-f0-9]+)">/)?.[1] || '';
  result.checks.page = pageRes.status === 200 && token.length === 48;
  result.checks.csp = /default-src 'none'/.test(pageRes.headers.get('content-security-policy') || '')
    && /script-src 'nonce-/.test(pageRes.headers.get('content-security-policy') || '');
  result.cspHeader = pageRes.headers.get('content-security-policy');
  result.checks.noExternal = !/https?:\/\//.test(html);
  // R7-06：绑定地址运行时核验（原 C1 源码 grep 的行为等价）——server 只应回环
  result.checks.bindLoopback = server.address().address === '127.0.0.1';
  // R7-06：任意路径/命令注入字段不被任何 API 消费——计划不存在先撞 409 失效墙，本轮不产生写入
  const injective = await request('/api/apply', {
    method: 'POST', token, headers: { Origin: base },
    body: { plans: [{ id: 'r7-ghost', target: 'D:/evil/AGENTS.md', command: 'calc.exe' }] },
  });
  result.checks.injectiveFields = injective.status === 409;

  const noToken = await request('/api/state');
  result.checks.noToken = noToken.status === 401;
  // R7-14：常量时间比较后功能等价必须保持——错令牌一律 401（检查项经组 135 泛化成断言）
  const badToken = await request('/api/state', { token: 'f'.repeat(48) });
  result.checks.wrongToken401 = badToken.status === 401;
  const noUiToken = await request('/api/ui');
  result.checks.noUiToken = noUiToken.status === 401;
  const badHostStatus = await new Promise((resolve, reject) => {
    const u = new URL(base);
    const req = http.request({
      hostname: u.hostname, port: u.port, path: '/api/state',
      headers: { Host: 'evil.test', 'X-KOM-Token': token },
    }, res => { res.resume(); resolve(res.statusCode); });
    req.on('error', reject);
    req.end();
  });
  result.checks.badHost = badHostStatus === 403;
  const malformedStatus = await new Promise((resolve, reject) => {
    const u = new URL(base);
    const req = http.request({
      hostname: u.hostname, port: u.port, path: '//',
      headers: { Host: u.host },
    }, res => { res.resume(); resolve(res.statusCode); });
    req.on('error', reject);
    req.end();
  });
  result.checks.malformedUrl = malformedStatus === 400;
  const badOrigin = await request('/api/plan', { method: 'POST', token, headers: { Origin: 'http://evil.test' }, body: { planId: 'x' } });
  result.checks.badOrigin = badOrigin.status === 403;

  const stateRes = await request('/api/state', { token });
  const state = await stateRes.json();
  result.checks.state = stateRes.status === 200 && state.hosts.some(h => h.id === 'qoder-cn');

  const uiRes = await request('/api/ui', { token });
  const ui = await uiRes.json();
  result.checks.ui = uiRes.status === 200 && ui.meta?.project === path.basename(process.cwd())
    && Array.isArray(ui.files) && Array.isArray(ui.cold) && Array.isArray(ui.active?.days)
    && typeof ui.health?.hasLogToday === 'boolean';
  result.checks.uiNoStore = uiRes.headers.get('cache-control') === 'no-store';
  if (!result.checks.ui) throw new Error(`/api/ui failed: ${uiRes.status} ${JSON.stringify(ui)}`);
  const logPath = path.resolve(ui.meta.root, ui.meta.memDir, 'log', `${todayStr()}.md`);
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  fs.writeFileSync(logPath, `# ${todayStr()} 工作日志\n\n## 完成\n- 控制台动态看板探针\n`);
  const refreshedUiRes = await request('/api/ui', { token });
  const refreshedUi = await refreshedUiRes.json();
  result.checks.uiRefreshes = refreshedUiRes.status === 200 && refreshedUi.health.hasLogToday === true;

  result.checks.skillTargets = ['workbuddy-ai', 'qoder', 'trae', 'trae-cn', 'dsh'].every(id => {
    const host = state.hosts.find(h => h.id === id);
    return host && host.skill.label !== '不适用';
  });
  const hostPlans = state.repairPlans.filter(p => p.hostId === 'qoder-cn');
  result.checks.plans = hostPlans.length === 3 && new Set(hostPlans.map(p => p.kind)).size === 3;

  const targets = hostPlans.flatMap(p => p.changes.map(c => c.target));
  const before = targets.map(p => {
    try { return fs.lstatSync(p).isSymbolicLink() ? 'link' : fs.readFileSync(p, 'utf8'); }
    catch { return null; }
  });
  const planRes = await request('/api/plan', { method: 'POST', token, headers: { Origin: base }, body: { planId: hostPlans[0].id } });
  const plan = await planRes.json();
  result.checks.plan = planRes.status === 200 && plan.hash === hostPlans[0].hash;
  const afterPlan = targets.map(p => {
    try { return fs.lstatSync(p).isSymbolicLink() ? 'link' : fs.readFileSync(p, 'utf8'); }
    catch { return null; }
  });
  result.checks.dryRun = JSON.stringify(before) === JSON.stringify(afterPlan);

  const stale = await request('/api/apply', {
    method: 'POST', token, headers: { Origin: base },
    body: { plans: [{ id: hostPlans[0].id, hash: '0'.repeat(64) }] },
  });
  result.checks.staleHash = stale.status === 409;
  const afterStale = targets.map(p => {
    try { return fs.lstatSync(p).isSymbolicLink() ? 'link' : fs.readFileSync(p, 'utf8'); }
    catch { return null; }
  });
  result.checks.staleNoWrite = JSON.stringify(before) === JSON.stringify(afterStale);

  const applied = await request('/api/apply', {
    method: 'POST', token, headers: { Origin: base },
    body: { plans: hostPlans.map(p => ({ id: p.id, hash: p.hash })) },
  });
  const appliedJson = await applied.json();
  if (applied.status !== 200) {
    const debugState = await (await request('/api/state', { token })).json();
    throw new Error(`apply failed: ${applied.status} ${JSON.stringify(appliedJson)}; plans=${JSON.stringify(debugState.repairPlans)}`);
  }
  result.checks.apply = applied.status === 200 && appliedJson.applied.length === 3;
  result.checks.backup = !!appliedJson.backup && fs.existsSync(path.join(appliedJson.backup, 'manifest.json'));
  const qoder = appliedJson.state.hosts.find(h => h.id === 'qoder-cn');
  result.checks.staticHealthy = qoder?.skill.tone === 'ok' && qoder.pointer.tone === 'ok' && qoder.hook.tone === 'ok';
  result.checks.runtimeUnverified = qoder?.runtime?.status === 'unverified' && qoder.healthy === false;

  const settings = path.join(tools, '.qoder-cn', 'settings.json');
  const config = JSON.parse(fs.readFileSync(settings, 'utf8'));
  config.hooks.SessionStart.push({ matcher: 'user', hooks: [{ type: 'command', command: 'echo user-hook' }] });
  fs.writeFileSync(settings, `${JSON.stringify(config, null, 2)}\n`);

  const uninstallRes = await request('/api/plan', { method: 'POST', token, headers: { Origin: base }, body: { hostId: 'qoder-cn' } });
  const uninstall = await uninstallRes.json();
  result.checks.uninstallPlan = uninstallRes.status === 200 && uninstall.kind === 'uninstall' && uninstall.changes.length === 3;
  const removed = await request('/api/apply', {
    method: 'POST', token, headers: { Origin: base },
    body: { plans: [{ id: uninstall.id, hash: uninstall.hash }] },
  });
  const removedJson = await removed.json();
  result.checks.uninstall = removed.status === 200;
  const afterConfig = JSON.parse(fs.readFileSync(settings, 'utf8'));
  result.checks.preserveUserHook = afterConfig.hooks.SessionStart.some(e => e.matcher === 'user');
  result.checks.removeKomHook = !JSON.stringify(afterConfig).includes('kom.mjs');
  result.checks.removeLink = !fs.existsSync(path.join(tools, '.qoder-cn', 'skills', 'keep-one-memory'));
  result.checks.removePointer = !fs.existsSync(path.join(tools, '.qoder-cn', 'AGENTS.md'));

  result.paths.settings = settings;
  result.paths.backup = appliedJson.backup;
  console.log(JSON.stringify(result, null, 2));
  if (Object.values(result.checks).some(v => !v)) process.exitCode = 1;
} finally {
  await new Promise(resolve => server.close(resolve));
}
