// groups-bs.mjs — 会话交接阶段 1：kom handoff new|check + 开场注入（组 259）
import fs from 'node:fs';
import path from 'node:path';

import { KOM_DIR_FOR_TEST, MEM, assert, group, kom, read, readCommandReference, sandbox, write } from '../selftest-harness.mjs';

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// 在「备注 / 现场状态」分区首条注入指针行（保持原行尾，兼容 CRLF）
const injectPointer = (md, line) => {
  const eol = md.includes('\r\n') ? '\r\n' : '\n';
  return md.replace(/(##\s*备注[^\r\n]*\r?\n)/, (m) => `${m}${eol}${line}${eol}`);
};

function G259() {
  group('会话交接阶段 1：kom handoff new|check + 开场注入');

  // 参数默认值单点在 config.defaults.json
  {
    const defs = JSON.parse(read(path.join(KOM_DIR_FOR_TEST, 'config.defaults.json')) || '{}');
    const ttl = defs.params?.['handoff.ttlHours'];
    const max = defs.params?.['handoff.maxKB'];
    assert('259 handoff.ttlHours 默认 12 / handoff.maxKB 默认 2（project, int）',
      ttl?.value === 12 && ttl?.scope === 'project' && ttl?.type === 'int'
        && max?.value === 2 && max?.scope === 'project' && max?.type === 'int',
      JSON.stringify([ttl, max]));
  }

  // new：脚手架 + 指针行 + 写前对账
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  const n1 = kom(['handoff', 'new'], s);
  assert('259 handoff new 退出 0 并回显脚手架路径',
    n1.code === 0 && /已创建交接脚手架：local\/handoff\/\d{4}-\d{2}-\d{2}-\d{4}\.md/.test(n1.out), n1.out + n1.err);
  const dir = path.join(MEM(s), 'local', 'handoff');
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.md')) : [];
  assert('259 交接文件落在 local/handoff/ 且只有 1 个',
    files.length === 1 && /^\d{4}-\d{2}-\d{2}-\d{4}\.md$/.test(files[0]), files.join(','));
  const f1 = path.join(dir, files[0]);
  const body1 = read(f1) || '';
  assert('259 模板 ≤ 2KB', Buffer.byteLength(body1, 'utf8') <= 2 * 1024, String(Buffer.byteLength(body1, 'utf8')));
  for (const h of ['## 任务与目标', '## 当前状态', '## 在途改动', '## 已排除的假设', '## 下一步具体动作', '## 待拍板 / 待确认', '## 权威指针']) {
    assert(`259 模板含七要素 ${h}`, body1.includes(h), body1.slice(0, 200));
  }
  const after = read(path.join(MEM(s), 'open-loops.md')) || '';
  assert('259 接力棒「备注 / 现场状态」写入指针行',
    new RegExp(`- 交接：local/handoff/${esc(files[0])}（12h 内有效；读完改名 \\.used 或删除）`).test(after), after);
  const notesIdx = after.indexOf('## 备注 / 现场状态');
  const ptrIdx = after.indexOf('- 交接：');
  assert('259 指针行位于「备注 / 现场状态」分区内且为首条', notesIdx !== -1 && ptrIdx > notesIdx
    && after.slice(ptrIdx).split('\n')[0].includes('local/handoff/'), `${notesIdx}/${ptrIdx}`);
  assert('259 写入回显 MEMVER 指纹', /MEMVER [0-9a-f]+/.test(n1.out), n1.out);
  assert('259 接力棒「最后更新」为今天', /最后更新：\d{4}-\d{2}-\d{2}/.test(after), after.slice(0, 400));

  // 同分钟重复调用：不覆盖已有文件，追加 -2，指针改指新文件
  const n2 = kom(['handoff', 'new'], s);
  const files2 = fs.readdirSync(dir).filter(f => f.endsWith('.md')).sort();
  assert('259 重复调用生成第二个文件且不覆盖第一个',
    n2.code === 0 && files2.length === 2 && read(f1) === body1, files2.join(','));
  const after2 = read(path.join(MEM(s), 'open-loops.md')) || '';
  const ptrs = after2.split(/\r?\n/).filter(l => /^\s*-\s+交接：/.test(l));
  const latest = files2.find(f => after2.includes(f)) || '';
  assert('259 指针行只保留一条且指向新文件',
    ptrs.length === 1 && latest && latest !== files[0] && ptrs[0].includes(latest), ptrs.join('|'));

  // check 通过
  const c1 = kom(['handoff', 'check'], s);
  assert('259 check 对新脚手架通过（退出 0）',
    c1.code === 0 && c1.out.includes('通过') && c1.out.includes('体积') && c1.out.includes('未命中敏感词'), c1.out + c1.err);

  // recall / boot 注入一行 HANDOFF（不内联正文）
  const marker = 'HANDOFF-BODY-MARKER-不内联';
  write(path.join(dir, latest), `${read(path.join(dir, latest)) || ''}\n${marker}\n`);
  const rec = kom(['recall'], s);
  assert('259 recall 输出 HANDOFF 一行指针',
    rec.code === 0 && new RegExp(`^HANDOFF\\s+.*${esc(latest)}`, 'm').test(rec.out), rec.out);
  assert('259 HANDOFF 默认只给相对路径（不输出剩余有效期）',
    rec.out.includes(`HANDOFF  local/handoff/${latest}`) && !rec.out.includes('约剩'), rec.out);
  const recV = kom(['recall', '--verbose'], s);
  assert('259 HANDOFF --verbose 多给绝对路径与剩余有效期',
    recV.out.includes(path.join(MEM(s), 'local', 'handoff', latest)) && recV.out.includes('约剩'), recV.out);
  assert('259 recall 不内联交接正文', !rec.out.includes(marker), rec.out);
  const boot = kom(['boot', '--format=json', '--cwd', s.proj], s);
  let bj = null;
  try { bj = JSON.parse(boot.out); } catch { /* 断言里报原文 */ }
  assert('259 boot --format=json 的 additionalContext 含 HANDOFF 行',
    boot.code === 0 && typeof bj?.hookSpecificOutput?.additionalContext === 'string'
      && bj.hookSpecificOutput.additionalContext.includes('HANDOFF'), boot.out.slice(0, 200) + boot.err);

  // 敏感词：check 失败（退出 1）
  write(path.join(dir, latest), `${read(path.join(dir, latest)) || ''}\n- password: hunter2\n`);
  const c2 = kom(['handoff', 'check'], s);
  assert('259 check 命中敏感词返回 1 并点名',
    c2.code === 1 && c2.out.includes('敏感词') && c2.out.includes('未通过'), c2.out + c2.err);
  write(path.join(dir, latest), '# 会话交接\n\n## 任务与目标\n- 测试\n');
  const c2b = kom(['handoff', 'check'], s);
  assert('259 清掉敏感词后 check 恢复通过', c2b.code === 0, c2b.out + c2b.err);

  // 体积超限：>2KB
  write(path.join(dir, latest), `# 会话交接\n\n## 任务与目标\n- ${'x'.repeat(2100)}\n`);
  const c3 = kom(['handoff', 'check'], s);
  assert('259 check 体积超限返回 1', c3.code === 1 && c3.out.includes('超上限'), c3.out + c3.err);
  write(path.join(dir, latest), '# 会话交接\n\n## 任务与目标\n- 测试\n');

  // 过期 + 已读未清
  {
    const e = sandbox({ git: true });
    kom(['init', '--global'], e);
    kom(['init'], e);
    const edir = path.join(MEM(e), 'local', 'handoff');
    fs.mkdirSync(edir, { recursive: true });
    const oldName = '2020-01-01-1000.md';
    write(path.join(edir, oldName), '# 会话交接\n\n## 任务与目标\n- 旧\n');
    const loops = read(path.join(MEM(e), 'open-loops.md')) || '';
    write(path.join(MEM(e), 'open-loops.md'),
      injectPointer(loops, `- 交接：local/handoff/${oldName}（12h 内有效；读完改名 .used 或删除）`));
    const ce = kom(['handoff', 'check'], e);
    assert('259 check 对过期交接返回 1', ce.code === 1 && ce.out.includes('已过期'), ce.out + ce.err);
    const re = kom(['recall'], e);
    assert('259 recall 对过期交接不注入 HANDOFF 行并提示清理',
      !/^HANDOFF\s/m.test(re.out) && re.out.includes('交接已过期'), re.out);
    fs.renameSync(path.join(edir, oldName), path.join(edir, `${oldName}.used`));
    const ce2 = kom(['handoff', 'check'], e);
    assert('259 已读改名 .used 后 check 报指针失效',
      ce2.code === 1 && ce2.out.includes('已改名 .used'), ce2.out + ce2.err);
    const re2 = kom(['recall'], e);
    assert('259 已读改名 .used 后 recall 不再注入 HANDOFF（清理提醒归 check）',
      !/^HANDOFF\s/m.test(re2.out) && !re2.out.includes('交接指针未清理'), re2.out);
  }

  // 过期但接力棒缺指针行：check 也要报缺指针
  {
    const e = sandbox({ git: true });
    kom(['init', '--global'], e);
    kom(['init'], e);
    const edir = path.join(MEM(e), 'local', 'handoff');
    fs.mkdirSync(edir, { recursive: true });
    write(path.join(edir, '2020-01-01-1000.md'), '# 会话交接\n\n## 任务与目标\n- 旧\n');
    const ce = kom(['handoff', 'check'], e);
    assert('259 check 对过期交接缺指针行也报未通过',
      ce.code === 1 && ce.out.includes('已过期') && ce.out.includes('接力棒缺指针行'), ce.out + ce.err);
  }

  // 指针死链
  {
    const d = sandbox({ git: true });
    kom(['init', '--global'], d);
    kom(['init'], d);
    const loops = read(path.join(MEM(d), 'open-loops.md')) || '';
    write(path.join(MEM(d), 'open-loops.md'),
      injectPointer(loops, '- 交接：local/handoff/2099-01-01-0000.md（12h 内有效；读完改名 .used 或删除）'));
    const cd = kom(['handoff', 'check'], d);
    assert('259 check 对指针死链返回 1', cd.code === 1 && cd.out.includes('指针行失效'), cd.out + cd.err);
    const rd = kom(['recall'], d);
    assert('259 recall 不对指针死链扩面提醒（死链归 check）',
      !/^HANDOFF\s/m.test(rd.out) && !rd.out.includes('交接指针死链'), rd.out);
  }

  // 围栏内的 `- 交接：` 行不算指针（check 不误报死链）
  {
    const f = sandbox({ git: true });
    kom(['init', '--global'], f);
    kom(['init'], f);
    const loops = read(path.join(MEM(f), 'open-loops.md')) || '';
    write(path.join(MEM(f), 'open-loops.md'),
      injectPointer(loops, '```\n- 交接：local/handoff/2099-01-01-0000.md（示例，不应识别）\n```'));
    const cf = kom(['handoff', 'check'], f);
    assert('259 围栏内的交接示例行不被当作指针（check 通过）',
      cf.code === 0 && !cf.out.includes('指针行失效'), cf.out + cf.err);
  }

  // new 先校验再落盘：缺「备注 / 现场状态」分区时不留下孤儿交接文件
  {
    const m = sandbox({ git: true });
    kom(['init', '--global'], m);
    kom(['init'], m);
    write(path.join(MEM(m), 'open-loops.md'), '# 接力棒\n\n## 当前焦点\n- 测试\n');
    const nm = kom(['handoff', 'new'], m);
    const mdir = path.join(MEM(m), 'local', 'handoff');
    const files = fs.existsSync(mdir) ? fs.readdirSync(mdir).filter(x => x.endsWith('.md')) : [];
    assert('259 缺备注分区时 handoff new 失败且不留下孤儿交接文件',
      nm.code === 1 && files.length === 0, nm.out + nm.err + files.join(','));
  }

  // 无交接：check 退出 0；recall 无 HANDOFF 行
  {
    const z = sandbox({ git: true });
    kom(['init', '--global'], z);
    kom(['init'], z);
    const cz = kom(['handoff', 'check'], z);
    assert('259 无交接时 check 退出 0 并说明无需检查',
      cz.code === 0 && cz.out.includes('没有交接文件'), cz.out + cz.err);
    const rz = kom(['recall'], z);
    assert('259 无交接时 recall 不输出 HANDOFF', !/^HANDOFF\s/m.test(rz.out), rz.out);
  }

  // 只读模式：check 放行、new 拒收
  {
    const ro = sandbox({ git: true });
    kom(['init', '--global'], ro);
    kom(['init'], ro);
    const rc = kom(['handoff', 'check'], ro, { env: { KOM_READ_ONLY: '1' } });
    assert('259 KOM_READ_ONLY=1 放行 handoff check', rc.code === 0, rc.out + rc.err);
    const rn = kom(['handoff', 'new'], ro, { env: { KOM_READ_ONLY: '1' } });
    assert('259 KOM_READ_ONLY=1 拒收 handoff new', rn.code === 1 && rn.err.includes('只读模式'), rn.out + rn.err);
  }

  // 写前对账：--if-ver 不符拒写
  {
    const w = sandbox({ git: true });
    kom(['init', '--global'], w);
    kom(['init'], w);
    kom(['recall'], w);
    const bad = kom(['handoff', 'new', '--if-ver', 'deadbeef'], w);
    assert('259 --if-ver 不符拒写（退出 1，不生成文件）',
      bad.code === 1 && !fs.existsSync(path.join(MEM(w), 'local', 'handoff')), bad.out + bad.err);
  }

  // 项目覆盖 handoff.maxKB 生效
  {
    const o = sandbox({ git: true });
    kom(['init', '--global'], o);
    kom(['init'], o);
    kom(['handoff', 'new'], o);
    write(path.join(MEM(o), 'config.json'), JSON.stringify({ 'handoff.maxKB': 1 }));
    const dirO = path.join(MEM(o), 'local', 'handoff');
    const nameO = fs.readdirSync(dirO).find(f => f.endsWith('.md'));
    write(path.join(dirO, nameO), `${read(path.join(dirO, nameO)) || ''}\n- ${'y'.repeat(400)}\n`);
    const co = kom(['handoff', 'check'], o);
    assert('259 handoff.maxKB 项目覆盖生效', co.code === 1 && co.out.includes('超上限 1KB'), co.out + co.err);
  }

  // 文档同步
  {
    const doc = (rel) => read(path.join(KOM_DIR_FOR_TEST, rel)) || '';
    assert('259 命令参考收录 handoff new/check 与两个参数',
      ['handoff new', 'handoff check', 'handoff.maxKB', 'handoff.ttlHours'].every(k => readCommandReference().includes(k)), '');
    assert('259 SKILL 中英收尾节含 handoff 协议',
      doc('SKILL.md').includes('kom handoff new') && doc('SKILL.en.md').includes('kom handoff new'), '');
    assert('259 recall 协议含 HANDOFF 说明', doc('references/recall-protocol.md').includes('HANDOFF'), '');
    assert('259 设计稿状态回写阶段 1 已落地', doc('docs/plan/2026-11-18-session-handoff-design.md').includes('阶段 1 已实现'), '');
    assert('259 CHANGELOG 未发布段含 handoff', /## \[未发布\][\s\S]*handoff/.test(doc('CHANGELOG.md')), '');
  }
}

export const groups = [{ n: 259, fn: G259 }];
