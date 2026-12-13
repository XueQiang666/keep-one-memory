import fs from 'node:fs';
import path from 'node:path';

const tools = process.env.KOM_TOOLS_HOME;
if (!tools) throw new Error('KOM_TOOLS_HOME required');
const profile = path.join(tools, '.dsh', 'profiles', 'desktop');
const configPath = path.join(profile, 'kom-hooks.json');
const patchPath = path.join(profile, 'cordis.patch.yml');
const pluginName = '@deepseek-ai/dsh-hooks-claude-code';
fs.mkdirSync(profile, { recursive: true });
const write = (file, text) => fs.writeFileSync(file, text, 'utf8');

write(path.join(profile, 'package.json'), '{}\n');
write(patchPath, '');

const { EDITOR_REGISTRY, SKILL_DIR, editorSkillTargets } = await import('../../lib/base.mjs');
const { HOOK_TARGETS, hookConfigPath, inspectHookTarget, planHookInstall } = await import('../../lib/hooks.mjs');
const { inspectSkillInstall } = await import('../../lib/install.mjs');
const { applyConsolePlans, collectConsoleState } = await import('../../lib/console.mjs');

const result = { checks: {}, paths: {} };
const target = HOOK_TARGETS.find(t => t.id === 'dsh');
const editor = EDITOR_REGISTRY.find(e => e.name === 'DSH');
result.checks.registry = !!editor && editor.dir === '.dsh' && editor.file === '.dsh/AGENTS.md' && editor.skillSub === 'skills'
  && Array.isArray(editor.skillRoots) && editor.skillRoots.includes('.agents/skills');
result.checks.hookTarget = !!target && target.sessionEnd === false;
// DSH 会同时扫描 ~/.dsh/skills 与 ~/.agents/skills：技能只落通用根，宿主目录不再铺第二份。
const sharedSkill = path.join(tools, '.agents', 'skills', 'keep-one-memory');
result.checks.skillPath = !!editor && inspectSkillInstall(editor, true).path === sharedSkill
  && inspectSkillInstall(editor, true).label === '经 .agents 覆盖';
fs.mkdirSync(path.dirname(sharedSkill), { recursive: true });
try { fs.unlinkSync(sharedSkill); } catch { try { fs.rmdirSync(sharedSkill); } catch { /* 已不存在 */ } }
fs.symlinkSync(SKILL_DIR, sharedSkill, process.platform === 'win32' ? 'junction' : 'dir');
result.checks.sharedSkillFallback = !!editor && inspectSkillInstall(editor, true).label === '经 .agents 覆盖'
  && inspectSkillInstall(editor, true).path === sharedSkill;
// 旧落点不再被 inspect 报成待链接（迁移由 install --link 摘链接，这里只验证判定口径）。
result.checks.legacyNotRequired = !!editor && !editorSkillTargets(editor).some(p => p.includes(`${path.sep}.dsh${path.sep}`));

try {
  result.checks.missingPluginState = !!target && inspectHookTarget(target, true).label === '需安装插件';
  const missingPlan = target ? planHookInstall(target) : null;
  result.checks.missingPluginPlan = !!missingPlan && /请先安装/.test(missingPlan.blocked || '');
  const missingState = collectConsoleState();
  const missingHost = missingState.hosts.find(h => h.id === 'dsh');
  const missingRepair = missingState.repairPlans.find(p => p.hostId === 'dsh' && p.kind === 'hook-install');
  result.checks.consoleMissingPlugin = missingHost?.hook.label === '需安装插件' && /请先安装/.test(missingRepair?.blocked || '');
  if (missingRepair) {
    let rejected = false;
    try { applyConsolePlans([{ id: missingRepair.id, hash: missingRepair.hash }]); } catch (e) { rejected = /请先安装/.test(e.message); }
    result.checks.missingPluginNoWrite = rejected && !fs.existsSync(configPath);
  }

  write(path.join(profile, 'package.json'), '{ bad json\n');
  result.checks.badPackageState = !!target && inspectHookTarget(target, true).label === '插件状态不可读';

  write(path.join(profile, 'package.json'), JSON.stringify({ dependencies: { [pluginName]: '0.2.2-rc.5' } }));
  fs.mkdirSync(path.join(profile, 'node_modules', '@deepseek-ai', 'dsh-hooks-claude-code'), { recursive: true });
  write(path.join(profile, 'node_modules', '@deepseek-ai', 'dsh-hooks-claude-code', 'package.json'), JSON.stringify({ name: pluginName, version: '0.2.2-rc.5' }));
  result.checks.unmountedState = !!target && inspectHookTarget(target, true).label === '需挂载插件';
  const unmountedPlan = target ? planHookInstall(target) : null;
  result.checks.unmountedPlan = !!unmountedPlan && /未挂载/.test(unmountedPlan.blocked || '');

  write(patchPath, `# name: '${pluginName}'\nconfigPath: '${configPath.replace(/\\/g, '/')}'\n`);
  result.checks.commentNotMounted = !!target && inspectHookTarget(target, true).label === '需挂载插件';
  write(patchPath, `- insert:\n    - id: kom-hooks-claude-code\n      name: '${pluginName}'\n      disabled: true\n      config:\n        configPath: '${configPath.replace(/\\/g, '/')}'\n`);
  result.checks.disabledNotMounted = !!target && /禁用/.test(inspectHookTarget(target, true).detail || '');
  write(patchPath, `- insert:\n    - id: kom-hooks-claude-code\n      name: '${pluginName}'\n      config:\n        configPath: './kom-hooks.json'\n`);
  result.checks.relativeConfigBlocked = !!target && /绝对路径/.test(inspectHookTarget(target, true).detail || '');

  // 本机常见形态：插件由 bundle 声明并在 bundle patch 里挂载，configPath 在 profile 外（仍在主目录内）
  const bundleName = '@local/dsh-hooks-bundle';
  const bundleDir = path.join(profile, 'node_modules', ...bundleName.split('/'));
  const outsideConfig = path.join(tools, '.dsh', 'claude-code-hooks', 'hooks.json');
  fs.mkdirSync(bundleDir, { recursive: true });
  write(path.join(bundleDir, 'package.json'), JSON.stringify({ name: bundleName, version: '1.0.0', dependencies: { [pluginName]: '0.2.2-rc.5' } }));
  write(path.join(bundleDir, 'cordis.patch.yml'), `- insert:\n    - id: hooks-claude-code\n      name: '${pluginName}'\n      config:\n        configPath: '${outsideConfig.replace(/\\/g, '/')}'\n`);
  write(path.join(profile, 'package.json'), JSON.stringify({ dsh: { profile: { bundles: [bundleName] } } }));
  write(patchPath, '');
  result.checks.bundlePluginReady = !!target && hookConfigPath(target) === outsideConfig;
  const bundlePlan = target ? planHookInstall(target) : null;
  result.checks.bundlePluginPlan = !!bundlePlan && !bundlePlan.blocked && bundlePlan.changed;
  write(path.join(profile, 'package.json'), JSON.stringify({ dependencies: { [pluginName]: '0.2.2-rc.5' } }));

  // 平铺格式：桥接文件本来就是顶层 SessionStart；安装必须原位合并，不能补出 hooks 层遮蔽旧条目
  write(patchPath, `- insert:\n    - id: kom-hooks-claude-code\n      name: '${pluginName}'\n      config:\n        configPath: '${configPath.replace(/\\/g, '/')}'\n`);
  write(configPath, `${JSON.stringify({ SessionStart: [{ matcher: '*', hooks: [{ type: 'command', command: 'echo flat-user' }] }] }, null, 2)}\n`);
  const flatPlan = target ? planHookInstall(target) : null;
  let flatAfter = {};
  try { flatAfter = JSON.parse(flatPlan?.after || '{}'); } catch { /* 下方断言会红 */ }
  result.checks.flatKept = !!flatPlan && !flatPlan.blocked && !flatAfter.hooks
    && JSON.stringify(flatAfter).includes('echo flat-user') && JSON.stringify(flatAfter).includes('boot --entry=dsh');
  if (flatPlan && !flatPlan.blocked) {
    fs.writeFileSync(configPath, flatPlan.after, 'utf8');
    result.checks.flatHealthy = !!target && inspectHookTarget(target, true).tone === 'ok';
  }

  write(patchPath, `- insert:\n    - id: kom-hooks-claude-code\n      name: '${pluginName}'\n      config:\n        configPath: '${configPath.replace(/\\/g, '/')}'\n`);
  write(configPath, `${JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'echo user-hook' }] }] } }, null, 2)}\n`);
  result.checks.mountedPath = !!target && hookConfigPath(target) === configPath;
  const headless = path.join(tools, '.dsh', 'profiles', 'headless');
  fs.mkdirSync(headless, { recursive: true });
  write(path.join(headless, 'package.json'), '{}\n');
  result.checks.defaultDesktop = !!target && hookConfigPath(target) === configPath;
  process.env.KOM_DSH_PROFILE = 'headless';
  result.checks.explicitProfile = !!target && hookConfigPath(target) === path.join(headless, 'kom-hooks.json');
  delete process.env.KOM_DSH_PROFILE;
  const mountedState = target ? inspectHookTarget(target, true) : null;
  result.checks.mountedState = mountedState?.label === '待修复' && mountedState?.end?.state === 'na';
  const mountedPlan = target ? planHookInstall(target) : null;
  result.checks.mountedPlan = !!mountedPlan && !mountedPlan.blocked && mountedPlan.changed;
  const repair = collectConsoleState().repairPlans.find(p => p.hostId === 'dsh' && p.kind === 'hook-install');
  result.checks.consoleMountedPlan = !!repair && !repair.blocked && repair.changes.length === 1;
  if (repair) {
    const applied = applyConsolePlans([{ id: repair.id, hash: repair.hash }]);
    result.checks.apply = applied.applied.includes(repair.id);
  }
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const start = config.hooks.SessionStart.flatMap(g => g.hooks || []);
  result.checks.startOnly = !!config.hooks.SessionStart && !config.hooks.SessionEnd;
  result.checks.readOnlyCommand = start.some(h => (/\$env:KOM_READ_ONLY='1'/.test(h.command || '') || /KOM_READ_ONLY=1/.test(h.command || '')) && /boot --entry=dsh --format=json/.test(h.command || ''));
  result.checks.preserveUserHook = start.some(h => h.command === 'echo user-hook');
  result.checks.healthy = !!target && inspectHookTarget(target, true).tone === 'ok';
  result.checks.idempotent = !!target && !planHookInstall(target).changed;
} catch (e) {
  result.error = e.stack || e.message;
}

result.paths.config = configPath;
console.log(JSON.stringify(result, null, 2));
if (result.error || Object.values(result.checks).some(v => !v)) process.exitCode = 1;
