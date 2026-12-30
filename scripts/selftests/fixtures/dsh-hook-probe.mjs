// dsh-hook-probe.mjs — DSH 原生插件形态探针（组 136 用）
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const tools = process.env.KOM_TOOLS_HOME;
if (!tools) throw new Error('KOM_TOOLS_HOME required');
const profile = path.join(tools, '.dsh', 'profiles', 'desktop');
const pluginFile = path.join(profile, 'plugins', 'keep-one-memory', 'index.mjs');
const patchFile = path.join(profile, 'cordis.patch.yml');
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text, 'utf8'); };
const komPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'kom.mjs');

write(path.join(profile, 'package.json'), '{}\n');
write(patchFile, '# patch\n');
fs.rmSync(path.join(profile, 'plugins'), { recursive: true, force: true });

const { EDITOR_REGISTRY, SKILL_DIR, editorSkillTargets } = await import('../../lib/base.mjs');
const { HOOK_TARGETS, hookConfigPath, inspectHookTarget, planHookInstall } = await import('../../lib/hooks.mjs');
const { inspectSkillInstall } = await import('../../lib/install.mjs');
const { collectConsoleState } = await import('../../lib/console.mjs');

const result = { checks: {}, paths: {} };
const target = HOOK_TARGETS.find(t => t.id === 'dsh');
const editor = EDITOR_REGISTRY.find(e => e.name === 'DSH');
result.checks.registry = !!editor && editor.dir === '.dsh' && editor.file === '.dsh/AGENTS.md' && editor.skillSub === 'skills'
  && Array.isArray(editor.skillRoots) && editor.skillRoots.includes('.agents/skills');
result.checks.hookTarget = !!target && target.dsh === true && target.format === 'extension'
  && target.readOnly !== true && target.sessionEnd !== false && editor?.hook === 'dsh';

// DSH 会同时扫描 ~/.dsh/skills 与 ~/.agents/skills：技能只落通用根，宿主目录不再铺第二份。
const sharedSkill = path.join(tools, '.agents', 'skills', 'keep-one-memory');
result.checks.skillPath = !!editor && inspectSkillInstall(editor, true).path === sharedSkill
  && inspectSkillInstall(editor, true).label === '经 .agents 覆盖';
fs.mkdirSync(path.dirname(sharedSkill), { recursive: true });
try { fs.unlinkSync(sharedSkill); } catch { try { fs.rmdirSync(sharedSkill); } catch { /* 已不存在 */ } }
fs.symlinkSync(SKILL_DIR, sharedSkill, process.platform === 'win32' ? 'junction' : 'dir');
result.checks.sharedSkillFallback = !!editor && inspectSkillInstall(editor, true).label === '经 .agents 覆盖'
  && inspectSkillInstall(editor, true).path === sharedSkill;
result.checks.legacyNotRequired = !!editor && !editorSkillTargets(editor).some(p => p.includes(`${path.sep}.dsh${path.sep}`));

const run = (args) => spawnSync(process.execPath, [komPath, ...args], { encoding: 'utf8', env: process.env });
const ins = run(['hook', 'install', '--target=dsh']);
result.checks.installNoBridge = ins.status === 0 && fs.existsSync(pluginFile)
  && fs.readFileSync(pluginFile, 'utf8').includes('kom-hook:dsh')
  && fs.readFileSync(patchFile, 'utf8').includes('./plugins/keep-one-memory/index.mjs')
  && !fs.existsSync(path.join(profile, 'kom-hooks.json'));
result.checks.hookPath = hookConfigPath(target) === pluginFile;
const state = inspectHookTarget(target, true);
result.checks.inspectOk = state.tone === 'ok' && state.label === '已装' && state.schema === 'Plugin'
  && state.start?.state === 'ok' && state.end?.state === 'ok';
const plan = planHookInstall(target);
result.checks.idempotent = !plan.blocked && !plan.changed && plan.changes.length === 0;
const status = run(['hook', 'status', '--target=dsh']);
result.checks.statusOk = status.status === 0 && status.stdout.includes('插件已装');
const consoleState = collectConsoleState();
result.checks.consoleOk = consoleState.hosts.find(h => h.id === 'dsh')?.hook?.tone === 'ok';

process.env.KOM_DSH_PROFILE = 'headless';
result.checks.explicitProfile = hookConfigPath(target)
  === path.join(tools, '.dsh', 'profiles', 'headless', 'plugins', 'keep-one-memory', 'index.mjs');
delete process.env.KOM_DSH_PROFILE;

const un = run(['hook', 'uninstall', '--target=dsh']);
result.checks.uninstall = un.status === 0 && !fs.existsSync(pluginFile)
  && !fs.readFileSync(patchFile, 'utf8').includes('keep-one-memory');

result.paths.plugin = pluginFile;
console.log(JSON.stringify(result, null, 2));
if (Object.values(result.checks).some(v => !v)) process.exitCode = 1;
