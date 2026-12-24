// config.mjs — 参数单点与调参账本（M5）
// 三个边界，改一侧必须同时改另两侧的注释：
//   ① 默认值只在 config.defaults.json 写一次；代码里不得再写同义字面量（组 78 有源码扫描断言）。
//   ② 项目只能覆盖 scope=project 的参数（<memDir>/config.json）；scope=global 是跨项目单点，
//      写进项目配置会直接报错——静默忽略会让人以为阈值已经改了。
//   ③ 每次 set/unset 必须带 --basis，写入 local/reflect/tuning.jsonl（append-only）：
//      {日期, 参数, 旧值, 新值, 依据}。没有依据的调参只是流水，不能回答「为什么变差」。
//   ④ set/unset 是写命令：与其他写侧同一契约——写锁（config.json 与 tuning.jsonl 都是
//      读-改-写共享文件，无锁并发会丢更新）+ 写前对账 + 写后自续指纹（config.json 入
//      MEMVER，不自续会让下一次缺省校验指控这次写入本身）。
// 零依赖，Node 18+。

import fs from 'node:fs';
import path from 'node:path';

import { SKILL_DIR, envError, info, invariantError, isDegradable, nowStamp, ok, readForRewrite, readText, todayStr, userError, writeText } from './base.mjs';
import { lockForCommand } from './lock.mjs';
import { assertVersionForWrite, freshVerNote, markWriter, noteVer } from './memory.mjs';
import { requireProject } from './project.mjs';
import { faultPoint } from './io.mjs';

// O-01 导入守卫：入口按需加载时，启动路径不应加载本模块（io.faultPoint 双闸，生产环境完全惰性）
faultPoint('import:config');

const CONFIG_DEFAULTS_FILE = path.join(SKILL_DIR, 'config.defaults.json');
const PROJECT_CONFIG_NAME = 'config.json';
const TUNING_FILE = 'local/reflect/tuning.jsonl';
const CONFIG_TXN_FILE = 'local/reflect/config-txn.json';
// 每行 ≈200B；2000 行足够五年日常调参，且不会让账本本身变成需要治理的对象
const TUNING_MAX_LINES = 2000;
const TYPES = new Set(['int', 'number', 'bool', 'string', 'string-list']);
const SCOPES = new Set(['project', 'global']);

// ---------- 默认值 ----------

let defaults = null;

function assertMeta(key, meta) {
  const where = `config.defaults.json · ${key}`;
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) throw userError(`${where} 必须是对象`);
  if (!TYPES.has(meta.type)) throw userError(`${where} 的 type 非法（${meta.type}）：只支持 ${[...TYPES].join(' / ')}`);
  if (!SCOPES.has(meta.scope)) throw userError(`${where} 的 scope 非法（${meta.scope}）：只支持 project / global`);
  if (!meta.label || !String(meta.label).trim()) throw userError(`${where} 缺 label（kom config 列表要显示它）`);
  if (!meta.why || !String(meta.why).trim()) throw userError(`${where} 缺 why（默认值必须有理由，否则调参无据可查）`);
  if (!Object.prototype.hasOwnProperty.call(meta, 'value')) throw userError(`${where} 缺 value`);
  checkValue(key, meta, meta.value, 'config.defaults.json');
}

// 默认值之间的一致性约束：两条预算互相矛盾时，警告会指向错的那条
function assertRelations(get) {
  const soft = get('budget.loopsKB');
  const hard = get('budget.loopsHardKB');
  if (hard < soft) {
    throw userError(`参数矛盾：budget.loopsHardKB（${hard}）< budget.loopsKB（${soft}）。`
      + '\n  硬预算必须先于软预算触发，否则会出现「没超预算却一直被 tidy 搬」');
  }
  const mergeDays = get('budget.logMergeDays');
  const minAge = get('budget.logMergeMinAgeDays');
  if (minAge > mergeDays) {
    throw userError(`参数矛盾：budget.logMergeMinAgeDays（${minAge}）> budget.logMergeDays（${mergeDays}）。`
      + '\n  体积触发的最小年龄不能晚于按天合并的阈值');
  }
  const token = get('reflect.tokenMinFiles');
  const quoted = get('reflect.quotedMinFiles');
  if (quoted > token) {
    throw userError(`参数矛盾：reflect.quotedMinFiles（${quoted}）> reflect.tokenMinFiles（${token}）。`
      + '\n  「」是人工强调信号，门槛不应高于裸标识符');
  }
}

export function loadDefaults() {
  if (defaults) return defaults;
  const raw = readText(CONFIG_DEFAULTS_FILE);
  if (!raw) {
    // 默认值文件是随技能发布的唯一单点，缺了任何命令都无从取值：环境读失败，但不可降级
    // （降级即静默使用一组未声明的魔法值，比报错更糟）。
    throw envError(`缺少参数默认值 ${CONFIG_DEFAULTS_FILE}\n`
      + '  技能安装不完整：config.defaults.json 必须与 scripts/ 同目录（不隨项目走）');
  }
  let doc;
  try { doc = JSON.parse(raw); } catch (e) {
    throw envError(`config.defaults.json 不是合法 JSON：${e.message}\n  这是随技能发布的文件，修好或重装技能`, { cause: e });
  }
  if (!doc || typeof doc !== 'object' || !doc.params || typeof doc.params !== 'object') {
    throw envError('config.defaults.json 缺 params 对象');
  }
  for (const [k, meta] of Object.entries(doc.params)) assertMeta(k, meta);
  assertRelations(k => doc.params[k].value);
  defaults = doc;
  return defaults;
}

// ---------- 项目覆盖 ----------

function projectConfigPath(proj) {
  return path.join(proj.memDir, PROJECT_CONFIG_NAME);
}

const overrideCache = new Map(); // memDir -> { mtimeMs, size, data }

// ---------- 降级账本（F2-b） ----------
// 项目配置损坏（坏 JSON / 结构非法）是环境读失败、可降级：读取链内部回退默认值并把原因留存，
// 由 recall / boot 在输出首行点名——降级不静默，用户改好文件重跑即恢复。
// 未知键按向后兼容降级：忽略未知键但保留合法覆盖；坏 JSON / 结构非法才回退全部默认值。
// 跨项目参数仍是用户输入错误，不在此处降级（照常抛出，入口 exit 1）。
// 账本按 memDir 分槽：一次进程里只对当前项目给提示，不串项目。
const degradeLedger = new Map();
export function configDegradeNote(proj) {
  const entry = degradeLedger.get(proj ? proj.memDir : '');
  if (!entry) return null;
  const effect = entry.mode === 'unknown' ? '未知键已忽略，其余合法覆盖继续生效' : '本次按默认参数输出';
  return `# 降级提示：项目配置读取失败（${entry.reason}）；${effect}，修好该文件后重跑即恢复`;
}
const oneLine = (e) => String((e && e.message) || e).replace(/\s+/g, ' ').trim();

function parseProjectConfig(file, proj, raw = readText(file)) {
  if (raw == null) return {};
  if (!raw.trim()) return {};
  let doc;
  try { doc = JSON.parse(raw); } catch (e) {
    // 手改坏的 JSON 是环境读失败：项目配置缺了就按默认值走，降级提示由 recall/boot 首行点名
    throw envError(`${file} 不是合法 JSON：${e.message}\n  手改坏了就修好；删除该文件即恢复全部默认值`, { cause: e, degradable: true });
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    throw envError(`${file} 必须是 { "参数名": 值 } 对象`, { degradable: true });
  }
  const def = loadDefaults();
  const legal = Object.keys(def.params).filter(k => def.params[k].scope === 'project');
  const out = {};
  const unknown = [];
  for (const [key, value] of Object.entries(doc)) {
    const meta = def.params[key];
    if (!meta) {
      unknown.push(key);
      continue;
    }
    if (meta.scope !== 'project') {
      throw userError(`${file} 含跨项目参数 ${key}（scope=global），项目配置不能覆盖它\n`
        + '  跨项目阈值只认 config.defaults.json 单点：按项目改会让 A/B 两个项目的结果不可比');
    }
    checkValue(key, meta, value, file);
    out[key] = value;
  }
  if (unknown.length) {
    degradeLedger.set(proj.memDir, {
      mode: 'unknown',
      reason: `${file}：含未知参数 ${unknown.join('、')}；可用参数：${legal.join('、')}`,
    });
  } else {
    degradeLedger.delete(proj.memDir);
  }
  assertRelations(k => (Object.prototype.hasOwnProperty.call(out, k) ? out[k] : def.params[k].value));
  return out;
}

export function readOverrides(proj) {
  if (!proj) return {};
  const file = projectConfigPath(proj);
  let st;
  try { st = fs.statSync(file); } catch { return {}; }
  const hit = overrideCache.get(proj.memDir);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.data;
  let data;
  try {
    data = parseProjectConfig(file, proj);
  } catch (e) {
    if (!isDegradable(e)) throw e;
    // 环境读失败且可降级：按默认值继续，原因留存由入口点名
    degradeLedger.set(proj.memDir, { mode: 'defaults', reason: `${file}：${oneLine(e)}` });
    data = {};
  }
  overrideCache.set(proj.memDir, { mtimeMs: st.mtimeMs, size: st.size, data });
  return data;
}

function clearOverrideCache(proj) {
  if (proj) overrideCache.delete(proj.memDir);
}

// ---------- 取值 ----------

// 项目参数：项目覆盖优先；跨项目参数：无论传不传 proj 都只读默认值单点。
// 传 proj 时顺带校验整份项目配置——手改出来的非法键不会等到下次调参才炸。
export function cfg(proj, key) {
  const def = loadDefaults();
  const meta = def.params[key];
  if (!meta) throw invariantError(`内部错误：未声明的参数 ${key}（config.defaults.json 缺声明）`);
  if (meta.scope === 'project' && proj) {
    const ov = readOverrides(proj);
    if (Object.prototype.hasOwnProperty.call(ov, key)) return ov[key];
  }
  return meta.value;
}

// 便捷读取：语义清晰，避免调用方各自 Number()/Boolean() 出分歧
export function cfgInt(proj, key) {
  const v = cfg(proj, key);
  if (!Number.isInteger(v)) throw invariantError(`内部错误：参数 ${key} 不是整数（${v}）`);
  return v;
}

export function cfgNum(proj, key) {
  const v = cfg(proj, key);
  if (typeof v !== 'number' || !Number.isFinite(v)) throw invariantError(`内部错误：参数 ${key} 不是数字（${v}）`);
  return v;
}

export function cfgList(proj, key) {
  const v = cfg(proj, key);
  if (!Array.isArray(v)) throw invariantError(`内部错误：参数 ${key} 不是列表`);
  return v;
}

// ---------- 类型 / 范围校验 ----------

function checkValue(key, meta, value, where) {
  // 用户输入类错误：库层抛，不在此 exit（F2-a 分级表——退出码统一由入口定）
  const bad = (msg) => { throw userError(`${where} 的参数 ${key}（${meta.label}）${msg}`); };
  switch (meta.type) {
    case 'int':
      if (!Number.isInteger(value)) bad(`必须是整数，收到 ${JSON.stringify(value)}`);
      break;
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) bad(`必须是数字，收到 ${JSON.stringify(value)}`);
      break;
    case 'bool':
      if (typeof value !== 'boolean') bad(`必须是 true / false，收到 ${JSON.stringify(value)}`);
      break;
    case 'string':
      if (typeof value !== 'string') bad(`必须是字符串，收到 ${JSON.stringify(value)}`);
      break;
    case 'string-list':
      // allowEmpty：默认值就是「空列表」（如 drift.skip = 全开）时，空数组本身是合法状态。
      // 只对默认值/覆盖值生效；CLI 侧的 `kom config set` 仍要求至少一项（空列表等于 unset，另有命令）
      if (!Array.isArray(value) || (!value.length && !meta.allowEmpty) || value.some(x => typeof x !== 'string' || !x.trim())) {
        bad(meta.allowEmpty ? '必须是字符串数组' : '必须是非空字符串数组');
      }
      break;
  }
  if ((meta.type === 'int' || meta.type === 'number') && typeof meta.min === 'number' && value < meta.min) {
    bad(`不能小于 ${meta.min}（收到 ${value}）`);
  }
  if ((meta.type === 'int' || meta.type === 'number') && typeof meta.max === 'number' && value > meta.max) {
    bad(`不能大于 ${meta.max}（收到 ${value}）`);
  }
  if (meta.type === 'string-list') {
    const seen = new Set();
    for (const x of value) {
      const t = x.trim();
      if (seen.has(t.toLowerCase())) bad(`含重复项「${t}」`);
      seen.add(t.toLowerCase());
    }
  }
}

// ---------- 写 ----------

function projectDocBody(doc) {
  const keys = Object.keys(doc).sort();
  return keys.length
    ? `{\n${keys.map(k => `  ${JSON.stringify(k)}: ${JSON.stringify(doc[k])}`).join(',\n')}\n}\n`
    : '{}\n';
}

function configTxnPath(proj) {
  return path.join(proj.memDir, CONFIG_TXN_FILE);
}

function readConfigTransaction(proj) {
  const file = configTxnPath(proj);
  const raw = readForRewrite(file);
  if (raw == null) return null;
  let txn;
  try { txn = JSON.parse(raw); }
  catch (e) { throw envError(`调参事务记录损坏：${file}\n  不自动覆盖未知状态，请人工核对 config.json 与 ${TUNING_FILE}`, { cause: e }); }
  const textOrNull = v => v === null || typeof v === 'string';
  if (!txn || txn.schema !== 1 || !Object.prototype.hasOwnProperty.call(txn, 'configBefore')
    || !Object.prototype.hasOwnProperty.call(txn, 'tuningBefore')
    || !textOrNull(txn.configBefore) || !textOrNull(txn.tuningBefore)) {
    throw envError(`调参事务记录格式非法：${file}\n  不自动覆盖未知状态，请人工核对 config.json 与 ${TUNING_FILE}`);
  }
  return txn;
}

function restoreConfigFile(file, before) {
  if (before === null) fs.rmSync(file, { force: true });
  else writeText(file, before);
}

// 下一次写命令先恢复未完成事务：崩溃发生在两次提交之间时，账实都回到事务前。
// CR-019：只由命令入口（cmdBatch 式的 cmdConfig set/unset）调用一次——setParam / unsetParam
// 自己再恢复一遍属于重复动作，且让「恢复发生在锁内、CAS 之前」这条时序在两层各写一份。
// commitConfigChange 的 catch 里那处恢复是回滚语义，不能删。
export function recoverConfigTransaction(proj) {
  const txn = readConfigTransaction(proj);
  if (!txn) return false;
  try {
    restoreConfigFile(tuningPath(proj), txn.tuningBefore);
    restoreConfigFile(projectConfigPath(proj), txn.configBefore);
    fs.rmSync(configTxnPath(proj), { force: true });
    clearOverrideCache(proj);
    return true;
  } catch (e) {
    throw envError(`调参事务恢复失败：${configTxnPath(proj)}\n  原配置与账本可能处于半状态，已保留事务记录供人工恢复`, { cause: e });
  }
}

function makeTuningRow(proj, { key, from, to, basis, unset = false }) {
  const row = { ts: nowStamp(), date: todayStr(), key, from, to, basis };
  if (unset) row.unset = true;
  return row;
}

function nextTuningText(prev, row) {
  // 旧账本缺尾换行时先补换行，避免新记录粘在旧行末尾导致两条都 parse 失败被静默跳过
  const base = prev && !prev.endsWith('\n') ? `${prev}\n` : (prev || '');
  let next = `${base}${JSON.stringify(row)}\n`;
  const lines = next.split('\n').filter(Boolean);
  if (lines.length > TUNING_MAX_LINES) next = `${lines.slice(-TUNING_MAX_LINES).join('\n')}\n`;
  return next;
}

function commitConfigChange(proj, { key, row, configBefore, configAfter, tuningBefore }) {
  const txnFile = configTxnPath(proj);
  writeText(txnFile, `${JSON.stringify({ schema: 1, key, row, configBefore, tuningBefore })}\n`);
  try {
    writeText(projectConfigPath(proj), configAfter);
    writeText(tuningPath(proj), nextTuningText(tuningBefore, row));
    fs.rmSync(txnFile, { force: true });
    clearOverrideCache(proj);
  } catch (err) {
    try { recoverConfigTransaction(proj); }
    catch (recoveryErr) {
      err.message += `；自动恢复失败，事务记录保留在 ${txnFile}：${recoveryErr.message}`;
    }
    throw err;
  }
}

function parseCliValue(key, meta, raw) {
  const s = String(raw).trim();
  if (meta.type === 'int') {
    if (!/^-?\d+$/.test(s)) throw userError(`参数 ${key} 要整数，收到「${s}」`);
    return Number(s);
  }
  if (meta.type === 'number') {
    if (!/^-?(?:\d+\.?\d*|\.\d+)$/.test(s)) throw userError(`参数 ${key} 要数字，收到「${s}」`);
    const n = Number(s);
    if (!Number.isFinite(n)) throw userError(`参数 ${key} 要数字，收到「${s}」`);
    return n;
  }
  if (meta.type === 'bool') {
    if (s === 'true') return true;
    if (s === 'false') return false;
    throw userError(`参数 ${key} 只认 true / false，收到「${s}」`);
  }
  if (meta.type === 'string-list') {
    if (s.startsWith('[')) {
      try { return JSON.parse(s); } catch { throw userError(`参数 ${key} 要 JSON 数组或逗号分隔字符串，收到「${s}」`); }
    }
    return s.split(',').map(x => x.trim()).filter(Boolean);
  }
  return s;
}

function assertBasis(basis, action) {
  const b = String(basis || '').trim();
  if (!b) {
    throw userError(`${action} 必须带 --basis "<依据指标>"：没有依据的调参只是流水，不能回答「为什么改」\n`
      + '  例：--basis "近两周 reflect 候选 12→2，先收窄到 7 天试跑"');
  }
  if (b.length < 4) throw userError(`--basis 太短（「${b}」）：写清依据的是哪条指标或哪次观察`);
  return b;
}

export function setParam(proj, key, rawValue, basis) {
  const def = loadDefaults();
  const meta = def.params[key];
  if (!meta) {
    const legal = Object.keys(def.params).filter(k => def.params[k].scope === 'project');
    throw userError(`未知参数 ${key}\n  可调参数：${legal.join('、')}`);
  }
  if (meta.scope !== 'project') {
    throw userError(`参数 ${key} 是跨项目参数（scope=global），不能用项目配置覆盖\n`
      + '  跨项目阈值只认 config.defaults.json 单点：按项目改会让 A/B 结果不可比，也会让 --global 的结论失真');
  }
  const b = assertBasis(basis, 'kom config set');
  const value = parseCliValue(key, meta, rawValue);
  checkValue(key, meta, value, 'kom config set');
  // 恢复未完成事务由 cmdConfig 在锁内、CAS 之前统一做（CR-019），这里不重复。
  const file = projectConfigPath(proj);
  const configBefore = readForRewrite(file);
  const doc = parseProjectConfig(file, proj, configBefore);
  const old = Object.prototype.hasOwnProperty.call(doc, key) ? doc[key] : meta.value;
  doc[key] = value;
  assertRelations(k => (Object.prototype.hasOwnProperty.call(doc, k) ? doc[k] : def.params[k].value));
  const row = makeTuningRow(proj, { key, from: old, to: value, basis: b });
  const tuningBefore = readForRewrite(tuningPath(proj));
  commitConfigChange(proj, { key, row, configBefore, configAfter: projectDocBody(doc), tuningBefore });
  markWriter(proj, 'config', 'config');
  return { old, value, row };
}

export function unsetParam(proj, key, basis) {
  const def = loadDefaults();
  const meta = def.params[key];
  if (!meta) {
    const legal = Object.keys(def.params).filter(k => def.params[k].scope === 'project');
    throw userError(`未知参数 ${key}\n  可调参数：${legal.join('、')}`);
  }
  if (meta.scope !== 'project') {
    throw userError(`参数 ${key} 是跨项目参数（scope=global），项目配置里本来就不该有它`);
  }
  const b = assertBasis(basis, 'kom config unset');
  const file = projectConfigPath(proj);
  const configBefore = readForRewrite(file);
  const doc = parseProjectConfig(file, proj, configBefore);
  const had = Object.prototype.hasOwnProperty.call(doc, key);
  if (!had) return { changed: false, value: def.params[key].value };
  const old = doc[key];
  delete doc[key];
  assertRelations(k => (Object.prototype.hasOwnProperty.call(doc, k) ? doc[k] : def.params[k].value));
  const row = makeTuningRow(proj, { key, from: old, to: def.params[key].value, basis: b, unset: true });
  const tuningBefore = readForRewrite(tuningPath(proj));
  commitConfigChange(proj, { key, row, configBefore, configAfter: projectDocBody(doc), tuningBefore });
  markWriter(proj, 'config', 'config');
  return { changed: true, old, value: def.params[key].value };
}

// ---------- 调参账本 ----------

function tuningPath(proj) {
  return path.join(proj.memDir, TUNING_FILE);
}

export function readTuning(proj) {
  const raw = readText(tuningPath(proj));
  if (!raw) return [];
  const rows = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const o = JSON.parse(line);
      if (o && o.key) rows.push(o);
    } catch { /* 坏行跳过，不让一行脏数据毁掉整本账 */ }
  }
  return rows;
}

// ---------- CLI ----------

function fmtValue(v) {
  return JSON.stringify(v);
}

// 列表参数在总览里只显示条数：61 个停用词铺开会把整张表挤成一堵墙
function fmtShort(v) {
  return Array.isArray(v) ? `[${v.length} 项]` : fmtValue(v);
}

function resolveKey(def, raw) {
  const key = String(raw || '').trim();
  if (!key) throw userError('给出参数名：kom config <参数名>（kom config 可列出全部）');
  if (def.params[key]) return key;
  const hits = Object.keys(def.params).filter(k => k === key || k.endsWith(`.${key}`));
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) throw userError(`参数名 ${key} 有歧义：${hits.join('、')}（写完整名称）`);
  throw userError(`未知参数 ${key}\n  运行 kom config 查看全部参数名`);
}

export function cmdConfig(args) {
  const def = loadDefaults();
  const sub = args.positional[0] || 'list';
  const rest = args.positional.slice(1);

  if (sub === 'log') {
    const proj = requireProject();
    const rows = readTuning(proj);
    console.log(`# kom 调参账本（${rows.length} 条）${TUNING_FILE}`);
    if (!rows.length) {
      console.log('无记录：还没有覆盖过任何参数。调参走 kom config set <键> <值> --basis "<依据>"');
    }
    for (const r of rows) {
      console.log(`  ${r.date || String(r.ts).slice(0, 10)}  ${r.key}  ${fmtValue(r.from)} → ${fmtValue(r.to)}`
        + `${r.unset ? '（撤销覆盖）' : ''}  依据：${r.basis}`);
    }
    return;
  }

  if (sub === 'set') {
    const proj = requireProject();
    lockForCommand(proj.memDir, 'config'); // 写锁：config.json 是读-改-写共享文件（与 focus/log 同契约）
    // 先恢复上次崩溃留下的半状态，再按恢复后的现场做 CAS：恢复会把 config.json 改回事务前内容，
    // 指纹随之回到崩溃前读侧看到的那一版——「读→崩→重试」因此不必强制重读，与 CR-005 的承诺一致。
    recoverConfigTransaction(proj);
    // 走写侧入口：非本机落盘的 lastver（云盘回灌）先过 host 闸（F-03）
    assertVersionForWrite(proj, args.options['if-ver'], { canForce: args.canForce });
    const key = resolveKey(def, rest[0]);
    if (rest.length < 2) throw userError(`kom config set ${key} <值> --basis "<依据指标>"`);
    const r = setParam(proj, key, rest[1], args.options.basis);
    ok(`${key}: ${fmtValue(r.old)} → ${fmtValue(r.value)}（写入 ${path.relative(process.cwd(), projectConfigPath(proj)) || projectConfigPath(proj)}）${freshVerNote(proj)}`);
    info(`依据已记账：${TUNING_FILE}`);
    noteVer(proj, 'write', 'config'); // config.json 入 MEMVER：写后自续，否则下一次缺省对账会指控这次写入本身（F-02）
    return;
  }

  if (sub === 'unset') {
    const proj = requireProject();
    lockForCommand(proj.memDir, 'config');
    recoverConfigTransaction(proj); // 与 set 同序：先恢复半状态，再 CAS
    assertVersionForWrite(proj, args.options['if-ver'], { canForce: args.canForce });
    const key = resolveKey(def, rest[0]);
    const r = unsetParam(proj, key, args.options.basis);
    if (!r.changed) {
      info(`${key} 本来就是默认值 ${fmtValue(r.value)}，无需撤销`);
      return;
    }
    ok(`${key}: ${fmtValue(r.old)} → 默认 ${fmtValue(r.value)}（已删除项目覆盖）${freshVerNote(proj)}`);
    info(`依据已记账：${TUNING_FILE}`);
    noteVer(proj, 'write', 'config');
    return;
  }

  if (sub === 'list') {
    const proj = requireProject();
    const ov = readOverrides(proj);
    const keys = Object.keys(def.params);
    const projectKeys = keys.filter(k => def.params[k].scope === 'project');
    const globalKeys = keys.filter(k => def.params[k].scope === 'global');
    console.log(`# kom 参数（默认 ${path.basename(CONFIG_DEFAULTS_FILE)}；项目覆盖 ${PROJECT_CONFIG_NAME}）`);
    console.log(`项目可覆盖（已覆盖 ${Object.keys(ov).length} 项）：`);
    const width = Math.max(...projectKeys.map(k => k.length));
    for (const k of projectKeys) {
      const meta = def.params[k];
      const over = Object.prototype.hasOwnProperty.call(ov, k);
      const v = over ? ov[k] : meta.value;
      console.log(`  ${k.padEnd(width)}  ${String(fmtShort(v)).padEnd(10)} ${over ? '项目' : '默认'}  ${meta.label}`);
    }
    console.log('跨项目单点（项目不可覆盖，只能改 config.defaults.json）：');
    const gw = Math.max(...globalKeys.map(k => k.length));
    for (const k of globalKeys) {
      const meta = def.params[k];
      console.log(`  ${k.padEnd(gw)}  ${String(fmtShort(meta.value)).padEnd(10)} 锁定  ${meta.label}`);
    }
    const rows = readTuning(proj);
    console.log('');
    info(`调参账本 ${TUNING_FILE}（${rows.length} 条）`);
    if (Object.keys(ov).length) {
      info(`项目覆盖文件 ${projectConfigPath(proj)}`);
    }
    info('设置：kom config set <键> <值> --basis "<依据指标>"；撤销：kom config unset <键> --basis "<原因>"');
    return;
  }

  // 单个参数详情
  const key = resolveKey(def, sub);
  const proj = requireProject();
  const meta = def.params[key];
  const ov = readOverrides(proj);
  const over = Object.prototype.hasOwnProperty.call(ov, key);
  const v = over ? ov[key] : meta.value;
  console.log(`${key} = ${fmtValue(v)}（来源：${over ? '项目覆盖' : '默认值'}）`);
  info(`类型：${meta.type}${typeof meta.min === 'number' ? ` · 范围 ${meta.min}–${meta.max}` : ''} · scope=${meta.scope}`);
  info(`说明：${meta.label}`);
  info(`默认理由：${meta.why}`);
  if (meta.scope === 'project') {
    info(`默认：${fmtValue(meta.value)}${over ? `（当前被项目覆盖）` : ''}`);
    info(`覆盖文件：${projectConfigPath(proj)}`);
  } else {
    info('跨项目参数：只能改 config.defaults.json 单点，不能按项目覆盖');
  }
  const rows = readTuning(proj).filter(r => r.key === key);
  if (rows.length) {
    const last = rows[rows.length - 1];
    info(`最近调参：${last.date || String(last.ts).slice(0, 10)} ${fmtValue(last.from)} → ${fmtValue(last.to)} · ${last.basis}`);
  } else {
    info('调参账本：无记录（从未覆盖）');
  }
}

