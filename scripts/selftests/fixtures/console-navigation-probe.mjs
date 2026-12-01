import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../../../templates/console.html', import.meta.url), 'utf8');
const script = html.match(/<script nonce="__KOM_NONCE__">([\s\S]*?)<\/script>/)?.[1];
if (!script) throw new Error('未找到控制台脚本');

class ClassList {
  constructor(element) { this.element = element; this.names = new Set(); }
  contains(name) { return this.names.has(name); }
  add(name) { this.names.add(name); }
  remove(name) { this.names.delete(name); }
  toggle(name, force) {
    const on = force === undefined ? !this.names.has(name) : !!force;
    if (on) this.names.add(name); else this.names.delete(name);
    return on;
  }
}

class Element {
  constructor({ id = '', classes = [], dataset = {} } = {}) {
    this.id = id;
    this.dataset = dataset;
    this.classList = new ClassList(this);
    classes.forEach(name => this.classList.add(name));
    this.textContent = '';
    this.innerHTML = '';
    this.hidden = false;
    this.disabled = false;
    this.content = '';
    this.listeners = new Map();
  }
  addEventListener(type, handler) {
    const list = this.listeners.get(type) || [];
    list.push(handler);
    this.listeners.set(type, list);
  }
  closest(selector) {
    if (selector === '.nav-btn[data-view]') return this.classList.contains('nav-btn') && this.dataset.view ? this : null;
    if (selector === '[data-go]') return this.dataset.go ? this : null;
    if (selector === '[data-host]') return this.dataset.host ? this : null;
    if (selector === '[data-plan-id]') return this.dataset.planId ? this : null;
    if (selector === '[data-tab]') return this.dataset.tab ? this : null;
    if (selector === '[data-change-tab]') return this.dataset.changeTab ? this : null;
    return null;
  }
}

const ids = [
  'toast', 'crumb', 'hostRows', 'planCount', 'planNavCount', 'repairPlanList', 'changeList', 'changeSummary',
  'changeTitle', 'changeFile', 'diffLines', 'diffNote', 'safetyChecks', 'rollbackNote', 'applyBtn',
  'servicePort', 'lastScan', 'statRecognized', 'statHealthy', 'statAttention', 'statVersion',
  'noteRecognized', 'noteAttention', 'noticeText', 'noticeAction', 'hostGlyph', 'hostName', 'hostDesc',
  'detailCards', 'hookCards', 'hookPreview', 'schemaLabel', 'pathRows', 'configPreview', 'repairBtn',
  'uninstallBtn', 'scanBtn', 'memoryMeta', 'memoryStats', 'memoryBody',
];
const elements = new Map(ids.map(id => [id, new Element({ id })]));
const views = ['overview', 'memory', 'host', 'changes', 'ia'].map(view => new Element({ classes: ['view'], dataset: { view } }));
const navs = ['overview', 'memory', 'host', 'changes', 'ia'].map(view => new Element({ classes: ['nav-btn'], dataset: { view } }));
views[0].classList.add('active');
navs[0].classList.add('active');
const documentListeners = new Map();
const document = {
  querySelector(selector) {
    if (selector === 'meta[name="kom-token"]') return { content: 'a'.repeat(48) };
    if (selector.startsWith('#')) return elements.get(selector.slice(1)) || null;
    if (selector === '.view.active') return views.find(view => view.classList.contains('active')) || null;
    return null;
  },
  querySelectorAll(selector) {
    if (selector === '.view') return views;
    if (selector === '.nav-btn') return navs;
    return [];
  },
  addEventListener(type, handler) {
    const list = documentListeners.get(type) || [];
    list.push(handler);
    documentListeners.set(type, list);
  },
};

let resolveState;
let stateResponse = new Promise(resolve => { resolveState = resolve; });
let applyState = null;
let uiFetches = 0;
const fixtureUi = {
  meta: { project: 'fixture', memDir: '.keep-memory', ver: 'abc123', memFiles: 4, memBytes: 2048, unreadable: 0, generatedAt: '2026-11-27 12:00:00' },
  life: { entries: 12, cold: 1, deprecated: 1, undated: 2, coldDays: 60, searchRows: 8 },
  files: [{ name: 'INDEX.md', entries: 3, cold: 0, deprecated: 0, undated: 0, lastPresented: '2026-11-26' }],
  cold: [{ file: 'conventions.md', line: 7, days: 90, text: '冷条目 <script>alert(1)</script>' }],
  health: {
    pending: 1, hasLogToday: false, gap: ['search'], focus: '焦点 <script>alert(1)</script>',
    next: ['下一步 <script>alert(1)</script>'], nextMore: 0, capture: { date: '2026-11-26', runs: 2, files: 3, commits: 1, lastAt: '12:00:00' }, recallRows: 2,
  },
  active: {
    days: Array.from({ length: 30 }, (_, i) => ({ day: `2026-11-${String(i + 1).padStart(2, '0')}`, total: i === 29 ? 2 : 0, search: i === 29 ? 1 : 0 })),
    lastSearch: { date: '2026-11-27', files: 4, bytes: 2048, hits: 3 }, metricRows: 2,
  },
};
let uiResponse = Promise.resolve(fixtureUi);
const context = vm.createContext({
  document,
  location: { search: '', port: '4765' },
  // 模拟 WebView/侧栏沙箱：原生 confirm 被静默禁用。控制台不能依赖它，
  // 否则“确认应用”点击后只会返回 false，界面看起来毫无反应。
  window: { scrollTo() {}, confirm: () => { throw new Error('native confirm blocked in sandbox'); } },
  URLSearchParams,
  Date,
  console,
  setTimeout,
  clearTimeout,
  fetch: async url => {
    if (url === '/api/state') return { ok: true, json: async () => stateResponse };
    if (url === '/api/ui') { uiFetches++; return { ok: true, json: async () => uiResponse }; }
    if (url === '/api/apply') return { ok: true, json: async () => ({ applied: [{ id: 'plan-1' }], backup: '/tmp/backup', state: applyState }) };
    throw new Error(`unexpected fetch: ${url}`);
  },
});

try {
  vm.runInContext(script, context, { filename: 'console.html' });
  const nav = navs.find(item => item.dataset.view === 'changes');
  for (const handler of documentListeners.get('click') || []) handler({ target: nav });
  const clickedView = document.querySelector('.view.active')?.dataset.view;
  const fixtureState = {
    summary: { recognized: 1, healthy: 0, installed: 1, attention: 1, plans: 2 },
    meta: { version: '0.0.74', generatedAt: new Date().toISOString(), readOnly: false },
    hosts: [{
      id: 'qoder-cn', name: 'Qoder CN', dir: '/tmp/.qoder-cn', installed: true, attention: true,
      skill: { tone: 'ok', label: '已链接', detail: '', path: '/tmp/skill' },
      pointer: { tone: 'warn', label: '待写入', detail: '缺少指针', path: '/tmp/AGENTS.md' },
      hook: {
        tone: 'warn', label: '未装', detail: '未安装', path: '/tmp/settings.json', schema: 'JSON', applicable: true,
        start: { state: 'none' }, end: { state: 'none' },
      },
      runtime: { status: 'unverified', tone: 'warn', label: '已配置、未验证', detail: '没有回执', lastStartAt: null, lastEndAt: null, lastInjectAt: null },
    }],
    repairPlans: [{
      id: 'plan-1', hostId: 'qoder-cn', hostName: 'Qoder CN', kind: 'hook-install', title: '安装钩子',
      blocked: false, changes: [{ target: '/tmp/settings.json', diff: [{ type: 'add', text: 'hook' }] }],
      checks: ['只写目标文件'], rollback: '从备份恢复', hash: 'a'.repeat(64),
    }, {
      id: 'plan-2', hostId: 'qoder-cn', hostName: 'Qoder CN', kind: 'pointer-wire', title: '刷新指针',
      blocked: false, changes: [{ target: '/tmp/AGENTS.md', diff: [{ type: 'add', text: 'pointer' }] }],
      checks: ['只写目标文件'], rollback: '从备份恢复', hash: 'b'.repeat(64),
    }],
  };
  resolveState(fixtureState);
  for (let i = 0; i < 50 && String(elements.get('statRecognized').textContent) !== '1'; i++) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  const settledView = document.querySelector('.view.active')?.dataset.view;
  const initialNavCount = String(elements.get('planNavCount').textContent);
  const scanBtn = elements.get('scanBtn');
  const rescan = async () => {
    for (const handler of scanBtn.listeners.get('click') || []) await handler();
  };
  stateResponse = Promise.resolve({ ...fixtureState, summary: { ...fixtureState.summary, plans: 0 }, repairPlans: [] });
  await rescan();
  const clearedNavCount = String(elements.get('planNavCount').textContent);
  stateResponse = Promise.resolve(fixtureState);
  await rescan();
  const rescannedNavCount = String(elements.get('planNavCount').textContent);
  const rescannedView = document.querySelector('.view.active')?.dataset.view;
  const uiFetchesBeforeMemory = uiFetches;
  const clickView = async name => {
    const nav = navs.find(item => item.dataset.view === name);
    for (const handler of documentListeners.get('click') || []) handler({ target: nav });
  };
  await clickView('memory');
  for (let i = 0; i < 50 && !String(elements.get('memoryMeta').textContent).includes('fixture'); i++) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  const memoryMeta = String(elements.get('memoryMeta').textContent);
  const memoryHtml = String(elements.get('memoryBody').innerHTML);
  const memoryView = document.querySelector('.view.active')?.dataset.view;
  const uiFetchesAfterMemory = uiFetches;
  uiResponse = Promise.resolve({
    ...fixtureUi,
    cold: [], health: { ...fixtureUi.health, next: [], capture: null },
    active: { ...fixtureUi.active, metricRows: 0, lastSearch: null },
  });
  await rescan();
  const emptyMemoryHtml = String(elements.get('memoryBody').innerHTML);
  const memoryRescanView = document.querySelector('.view.active')?.dataset.view;
  await clickView('changes');
  vm.runInContext("plans.push({ id: 'uninstall-1', kind: 'uninstall' }); renderRepairPlans()", context);
  const uninstallNavCount = String(elements.get('planNavCount').textContent);
  applyState = { ...fixtureState, summary: { ...fixtureState.summary, plans: 1 }, repairPlans: [fixtureState.repairPlans[1]] };
  const applyBtn = elements.get('applyBtn');
  for (const handler of applyBtn.listeners.get('click') || []) await handler();
  const appliedView = document.querySelector('.view.active')?.dataset.view;
  const appliedNavCount = String(elements.get('planNavCount').textContent);
  const result = {
    checks: {
      clickBeforeScan: clickedView === 'changes',
      scanCompleted: String(elements.get('statRecognized').textContent) === '1',
      keepsUserView: settledView === 'changes',
      navCountBound: html.includes('id="planNavCount"'),
      navCountMatchesPlans: initialNavCount === '2',
      navCountClears: clearedNavCount === '0',
      rescanRestoresCount: rescannedNavCount === '2',
      rescanKeepsView: rescannedView === 'changes',
      memoryLoadsOnEntry: uiFetchesBeforeMemory === 0 && uiFetchesAfterMemory === 1,
      memoryRenders: memoryView === 'memory' && memoryMeta.includes('MEMVER abc123')
        && memoryHtml.includes('文件健康') && memoryHtml.includes('Capture 快照') && memoryHtml.includes('近 30 天活跃度'),
      memoryEscapesText: !memoryHtml.includes('<script>alert(1)') && memoryHtml.includes('&lt;script&gt;'),
      memoryRescanRefreshes: memoryRescanView === 'memory' && emptyMemoryHtml.includes('近 30 天无记录')
        && emptyMemoryHtml.includes('无 capture 快照') && emptyMemoryHtml.includes('下一步为空'),
      uninstallNotCounted: uninstallNavCount === '2',
      applyKeepsView: appliedView === 'changes',
      applyUpdatesBadge: appliedNavCount === '1',
    },
    clickedView,
    settledView,
    memoryView,
    memoryRescanView,
    uiFetches,
    clearedNavCount,
    rescannedNavCount,
    uninstallNavCount,
    appliedView,
    appliedNavCount,
  };
  console.log(JSON.stringify(result, null, 2));
  if (Object.values(result.checks).some(value => !value)) process.exitCode = 1;
} finally {
  for (const handlers of documentListeners.values()) handlers.length = 0;
}
