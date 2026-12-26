// groups-cl.mjs — 竞品 P0 卡 05：写侧密钥扫描 defense / --redact / handoff check（组 278）
import fs from 'node:fs';
import path from 'node:path';

import { KOM_DIR_FOR_TEST, MEM, TODAY, assert, group, kom, read, sandbox, write } from '../selftest-harness.mjs';
import { redactSecrets, scanSecrets } from '../lib/defense.mjs';
import { redactLines as harvestRedactLines } from '../lib/harvest.mjs';

function fresh() {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  return s;
}

// 合成假密钥夹具：全部为伪造值，仅用于验证规则命中（矩阵前先由 scanSecrets 自证命中）
const GH = 'ghp_' + 'Ab1'.repeat(7);
const GHPAT = 'github_pat_' + 'A1b2C3d4E5f6G7H8';
const SK = 'sk-' + 'A1b2C3d4E5f6G7h8';
const SKANT = 'sk-ant-' + 'A1b2C3d4E5f6';
const AWS = 'AKIA' + 'IOSFODNN7EXAMPLE';
const SLACK = 'xoxb-' + '1234567890-abcdefghij';
const GOOGLE = 'AIza' + 'SyA1b2C3d4E5f6G7h8I9j0';
const STRIPE = 'sk_live_' + 'Abcdef1234';
const NPM = 'npm_' + 'A1b2C3d4E5f6G7h8';
const GLPAT = 'glpat-' + 'A1b2C3d4E5f6';
const BEARER = 'Bearer ' + 'Abcdefgh12345';
const URLCRED = 'https://user:pass@example.com/path';
const ASSIGN = 'API_TOKEN=abcdef123456';
const JWT = 'eyJ' + 'A1b2C3d4E5' + '.' + 'F6g7H8i9J0k1' + '.' + 'L2m3N4o5P6q7';
const WEBHOOK = 'https://hooks.slack.com/services/T' + '12345678' + '/B' + '12345678' + '/' + 'Abcdef123456';
const PRIV_BLOCK = ['-----BEGIN RSA PRIVATE KEY-----', 'fakeprivatebody1', 'fakeprivatebody2', '-----END RSA PRIVATE KEY-----'];
const PRIV_NO_END = ['-----BEGIN EC PRIVATE KEY-----', 'fakeprivatebody3', 'tailafterkey'];

function G278() {
  group('写侧密钥扫描 defense / --redact / handoff check（B3b，组 278）');

  // 1. defense 纯函数层：合成假密钥矩阵（每个夹具先自证 scanSecrets 命中，避免正则漂移假绿）
  {
    const cases = [
      { name: '私钥块多行', text: PRIV_BLOCK.join('\n'), rule: '私钥块', secret: 'fakeprivatebody1' },
      { name: '缺 END 私钥', text: PRIV_NO_END.join('\n'), rule: '私钥块', secret: 'fakeprivatebody3' },
      { name: 'ghp 令牌', text: GH, rule: 'GitHub令牌', secret: GH },
      { name: 'github_pat 令牌', text: GHPAT, rule: 'GitHub令牌', secret: GHPAT },
      { name: 'sk 密钥', text: SK, rule: 'sk类密钥', secret: SK },
      { name: 'Anthropic 密钥', text: SKANT, rule: 'Anthropic密钥', secret: SKANT },
      { name: 'AWS 密钥 ID', text: AWS, rule: 'AWS密钥ID', secret: AWS },
      { name: 'Slack 令牌', text: SLACK, rule: 'Slack令牌', secret: SLACK },
      { name: 'Google API 密钥', text: GOOGLE, rule: 'GoogleAPI密钥', secret: GOOGLE },
      { name: 'Stripe 密钥', text: STRIPE, rule: 'Stripe密钥', secret: STRIPE },
      { name: 'npm 令牌', text: NPM, rule: 'npm令牌', secret: NPM },
      { name: 'GitLab 令牌', text: GLPAT, rule: 'GitLab令牌', secret: GLPAT },
      { name: 'Bearer 长令牌', text: BEARER, rule: 'Bearer令牌', secret: 'Abcdefgh12345' },
      { name: 'URL 内嵌凭据', text: URLCRED, rule: 'URL内嵌凭据', secret: 'user:pass' },
      { name: '凭据赋值', text: ASSIGN, rule: '凭据赋值', secret: 'abcdef123456' },
      { name: 'JWT 三段', text: JWT, rule: 'JWT令牌', secret: JWT },
      { name: 'Slack webhook', text: WEBHOOK, rule: 'SlackWebhook', secret: WEBHOOK },
    ];
    for (const c of cases) {
      const sc = scanSecrets(c.text);
      assert(`278 夹具自证 ${c.name} 命中 ${c.rule}`,
        sc.count >= 1 && sc.hits.some(h => h.rule === c.rule), JSON.stringify(sc));
      const rd = redactSecrets(c.text);
      assert(`278 redactSecrets ${c.name} 替换标记且不含原文`,
        rd.count >= 1 && rd.labels.includes(c.rule) && rd.text.includes(`〔已脱敏 · ${c.rule}〕`) && !rd.text.includes(c.secret),
        JSON.stringify({ text: rd.text, count: rd.count, labels: rd.labels }));
    }

    const inline = redactSecrets(`部署完成 ${GH} 收尾`);
    assert('278 redactSecrets 命中片段内联替换并保留其余文字',
      inline.text === '部署完成 〔已脱敏 · GitHub令牌〕 收尾' && inline.count === 1
        && inline.labels.length === 1 && inline.labels[0] === 'GitHub令牌', JSON.stringify(inline));

    const rk = redactSecrets(PRIV_BLOCK.join('\n'));
    assert('278 redactSecrets 私钥块整行脱敏',
      rk.text === PRIV_BLOCK.map(() => '〔已脱敏 · 私钥块〕').join('\n') && rk.count === 4
        && rk.labels.join(',') === '私钥块', JSON.stringify(rk));
    const rk2 = redactSecrets(PRIV_NO_END.join('\n'));
    assert('278 redactSecrets 缺 END 私钥脱敏到末尾',
      rk2.count === 3 && rk2.text.split('\n').every(l => l === '〔已脱敏 · 私钥块〕'), JSON.stringify(rk2));

    for (const benign of [
      '完成批次，commit 7f3a9c1b2d4e，指纹 abcdef123456',
      'Bearer authentication 是常见做法',
      'tokenizer: abc 只说明分词器',
      '普通约定行保留',
    ]) {
      assert(`278 误伤防护 ${benign}`, scanSecrets(benign).count === 0, JSON.stringify(scanSecrets(benign)));
    }

    // harvest 同源：不再保留私有规则副本，redactLines 行为不变
    const harvestSrc = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'harvest.mjs')) || '';
    assert('278 harvest 不再保留私有 REDACT_RULES 副本', !harvestSrc.includes('REDACT_RULES'), '');
    assert('278 harvest 从 defense 引用 redactLines',
      /from\s+['"]\.\/defense\.mjs['"]/.test(harvestSrc) && harvestSrc.includes('redactLines'), '');
    const hl = harvestRedactLines(['普通前文', GH, '普通后文']);
    assert('278 harvest redactLines 行级整行脱敏同源',
      JSON.stringify(hl.out) === JSON.stringify(['普通前文', '〔已脱敏 · GitHub令牌〕', '普通后文']) && hl.hits === 1,
      JSON.stringify(hl));
  }

  // 2. CLI 默认拒写：非零退出、不回显密钥原文、目标共享文件逐字节不变
  {
    const s = fresh();
    const secret = GH;
    const logPath = path.join(MEM(s), 'log', `${TODAY}.md`);
    const before = read(logPath);
    const r = kom(['log', `部署完成 ${secret} 收尾`], s);
    const all = r.out + r.err;
    assert('278 log 正文含密钥默认拒写',
      r.code !== 0 && all.includes('检测到疑似敏感凭据') && all.includes('--redact') && all.includes('轮换'), all);
    assert('278 log 正文拒写不回显密钥原文', !all.includes(secret), all);
    assert('278 log 正文拒写不改当日日志', read(logPath) === before, String(read(logPath)));
  }
  {
    const s = fresh();
    const secret = SK;
    const logPath = path.join(MEM(s), 'log', `${TODAY}.md`);
    const loopsPath = path.join(MEM(s), 'open-loops.md');
    const beforeLog = read(logPath);
    const beforeLoops = read(loopsPath);
    const r = kom(['log', '正常摘要', '--focus', `修复 ${secret} 超时`], s);
    const all = r.out + r.err;
    assert('278 log --focus 含密钥整体拒写',
      r.code !== 0 && all.includes('检测到疑似敏感凭据') && all.includes('--focus'), all);
    assert('278 log --focus 拒写不回显密钥原文', !all.includes(secret), all);
    assert('278 log --focus 拒写时正文也未落盘', read(logPath) === beforeLog, String(read(logPath)));
    assert('278 log --focus 拒写时接力棒不变', read(loopsPath) === beforeLoops, '');
  }
  {
    const s = fresh();
    const secret = GLPAT;
    const loopsPath = path.join(MEM(s), 'open-loops.md');
    const before = read(loopsPath);
    const r = kom(['focus', `处理 ${secret} 问题`], s);
    const all = r.out + r.err;
    assert('278 focus 含密钥默认拒写',
      r.code !== 0 && all.includes('检测到疑似敏感凭据') && all.includes('正文'), all);
    assert('278 focus 拒写不回显密钥原文', !all.includes(secret), all);
    assert('278 focus 拒写时 open-loops 不变', read(loopsPath) === before, '');
  }
  {
    const s = fresh();
    const secret = NPM;
    const profilePath = path.join(s.home, 'profile.md');
    const pendingPath = path.join(s.home, 'local', 'pref-pending.jsonl');
    const beforeProfile = read(profilePath);
    const beforePending = read(pendingPath);
    const r = kom(['pref', `偏好 ${secret} 结尾`], s);
    const all = r.out + r.err;
    assert('278 pref 含密钥默认拒写',
      r.code !== 0 && all.includes('检测到疑似敏感凭据') && all.includes('--redact'), all);
    assert('278 pref 拒写不回显密钥原文', !all.includes(secret), all);
    assert('278 pref 拒写时正式偏好不变', read(profilePath) === beforeProfile, '');
    assert('278 pref 拒写时待审队列未落密钥',
      read(pendingPath) === beforePending && !(read(pendingPath) || '').includes(secret), String(read(pendingPath)));
  }

  // 3. CLI --redact：脱敏写入、保留其余文字、回显处数与模式
  {
    const s = fresh();
    const r = kom(['log', `部署完成 ${GH} 收尾`, '--redact'], s);
    const logText = read(path.join(MEM(s), 'log', `${TODAY}.md`)) || '';
    assert('278 log --redact 成功并写脱敏标记',
      r.code === 0 && logText.includes('〔已脱敏 · GitHub令牌〕') && !logText.includes(GH), r.out + r.err + logText);
    assert('278 log --redact 保留其余正常文字', logText.includes('部署完成') && logText.includes('收尾'), logText);
    assert('278 log --redact 回显处数与模式',
      r.out.includes('已脱敏 1 处敏感内容后写入') && r.out.includes('GitHub令牌'), r.out);
  }
  {
    const s = fresh();
    const r = kom(['log', '正常摘要', '--focus', `修复 ${GH} 超时`, '--redact'], s);
    const logText = read(path.join(MEM(s), 'log', `${TODAY}.md`)) || '';
    const loops = read(path.join(MEM(s), 'open-loops.md')) || '';
    assert('278 log --focus --redact 摘要与焦点分别处理',
      r.code === 0 && logText.includes('正常摘要') && !logText.includes(GH)
        && loops.includes('〔已脱敏 · GitHub令牌〕') && loops.includes('修复') && loops.includes('超时') && !loops.includes(GH),
      r.out + r.err + loops);
    assert('278 log --focus --redact 回显处数与模式',
      r.out.includes('已脱敏 1 处敏感内容后写入') && r.out.includes('GitHub令牌'), r.out);
  }
  {
    const s = fresh();
    const r = kom(['focus', `处理 ${AWS} 问题`, '--redact'], s);
    const loops = read(path.join(MEM(s), 'open-loops.md')) || '';
    assert('278 focus --redact 成功写入脱敏标记并保留文字',
      r.code === 0 && loops.includes('〔已脱敏 · AWS密钥ID〕') && loops.includes('处理') && loops.includes('问题')
        && !loops.includes(AWS), r.out + r.err + loops);
    assert('278 focus --redact 回显处数与模式',
      r.out.includes('已脱敏 1 处敏感内容后写入') && r.out.includes('AWS密钥ID'), r.out);
  }
  {
    const s = fresh();
    const profilePath = path.join(s.home, 'profile.md');
    const pendingPath = path.join(s.home, 'local', 'pref-pending.jsonl');
    const beforeProfile = read(profilePath);
    const r = kom(['pref', `偏好 ${GH} 结尾`, '--redact'], s);
    const pending = read(pendingPath) || '';
    assert('278 pref --redact 成功写入待审队列脱敏标记',
      r.code === 0 && pending.includes('〔已脱敏 · GitHub令牌〕') && pending.includes('偏好') && pending.includes('结尾')
        && !pending.includes(GH), r.out + r.err + pending);
    assert('278 pref --redact 不回显密钥原文且正式偏好不变',
      !(r.out + r.err).includes(GH) && read(profilePath) === beforeProfile, r.out + r.err);
    assert('278 pref --redact 回显处数与模式',
      r.out.includes('已脱敏 1 处敏感内容后写入') && r.out.includes('GitHub令牌'), r.out);
  }

  // 4. 误伤防护与负向参数 / 帮助与文档
  {
    const s = fresh();
    const r = kom(['log', '完成批次，commit 7f3a9c1b2d4e，指纹 abcdef123456', '--focus', '修复登录超时'], s);
    const logText = read(path.join(MEM(s), 'log', `${TODAY}.md`)) || '';
    const loops = read(path.join(MEM(s), 'open-loops.md')) || '';
    assert('278 正常提交（含 commit 短 SHA 与指纹）不误拒',
      r.code === 0 && logText.includes('完成批次') && loops.includes('修复登录超时'), r.out + r.err);

    for (const argv of [['status', '--redact'], ['recall', '--redact']]) {
      const bad = kom(argv, s);
      assert(`278 拒收 ${argv.join(' ')}`,
        bad.code !== 0 && (bad.out + bad.err).includes('不适用'), bad.out + bad.err);
    }

    const h = kom(['--help'], s);
    assert('278 --help 收录 focus/log/pref 的 --redact',
      h.out.includes('kom focus "一句话" [--keep-old|--done] [--if-ver <指纹>] [--redact]')
        && h.out.includes('[--redact]        命中已知密钥格式时脱敏后再写入')
        && h.out.includes('kom pref "<结论>" [--sec <节名>] [--src <出处>] [--style|--tool] [--redact]'),
      h.out.slice(0, 600));
    const lh = kom(['log', '--help'], s);
    assert('278 kom log --help 由 cli-spec 生成并含 --redact',
      lh.code === 0 && lh.out.includes('kom log "摘要"') && lh.out.includes('--redact'), lh.out.slice(0, 300));

    const doc = read(path.join(KOM_DIR_FOR_TEST, 'references', 'command-reference.md')) || '';
    assert('278 command-reference 收录 --redact 与写侧密钥扫描说明',
      doc.includes('--redact') && doc.includes('写侧密钥扫描'), '');
    const hyg = read(path.join(KOM_DIR_FOR_TEST, 'references', 'memory-hygiene.md')) || '';
    assert('278 memory-hygiene 写明 B3 最小威胁模型残余风险',
      ['已知模式非全量高熵检测', '手动编辑绕过', '轮换', '提示边界非硬隔离'].every(k => hyg.includes(k)), '');
  }

  // 5. pref 审批兜底：脏待审记录拒写正式偏好；--approve 与 --redact 同传拒收
  {
    const s = fresh();
    const claim = `使用 ${GH} 调接口`;
    const entry = `- ${TODAY} · ${claim}`;
    const pendingPath = path.join(s.home, 'local', 'pref-pending.jsonl');
    const record = {
      id: 'abcdef123456', file: 'profile.md', claim, sec: '其他偏好', src: '', entry,
      entryHash: 'deadbeef', sourceProject: '-', createdAt: new Date().toISOString(), host: 't:u',
    };
    write(pendingPath, `${JSON.stringify(record)}\n`);
    const profilePath = path.join(s.home, 'profile.md');
    const beforeProfile = read(profilePath);
    const beforePending = read(pendingPath);
    const r = kom(['pref', '--approve', 'abcdef123456', '--confirm', '同意，按这个记'], s);
    const all = r.out + r.err;
    assert('278 pref --approve 对脏待审兜底拒写',
      r.code !== 0 && all.includes('检测到疑似敏感凭据') && all.includes('已拒绝写入正式偏好'), all);
    assert('278 pref --approve 拒写不回显密钥原文', !all.includes(GH), all);
    assert('278 pref --approve 拒写不改正式偏好与待审队列',
      read(profilePath) === beforeProfile && read(pendingPath) === beforePending, '');
    const r2 = kom(['pref', '--approve', 'abcdef123456', '--confirm', '同意，按这个记', '--redact'], s);
    assert('278 pref --approve 与 --redact 同传拒收',
      r2.code !== 0 && (r2.out + r2.err).includes('不能同用'), r2.out + r2.err);
  }

  // 6. handoff check：精确密钥模式叠加 + 宽敏感词照旧 + 模板提示 + 干净通过
  {
    const s = fresh();
    const n = kom(['handoff', 'new'], s);
    assert('278 handoff new 成功', n.code === 0, n.out + n.err);
    const dir = path.join(MEM(s), 'local', 'handoff');
    const name = fs.readdirSync(dir).find(f => f.endsWith('.md'));
    const file = path.join(dir, name);
    const tpl = read(file) || '';
    assert('278 handoff 模板含必跑 kom handoff check 提示',
      tpl.includes('运行 kom handoff check'), tpl.slice(0, 500));
    const clean = kom(['handoff', 'check'], s);
    assert('278 handoff check 新脚手架（含提示行）通过',
      clean.code === 0 && clean.out.includes('未命中敏感词') && clean.out.includes('未命中疑似密钥格式'),
      clean.out + clean.err);

    write(file, `# 会话交接\n\n## 任务与目标\n- 携带 ${JWT} 的请求已复现\n`);
    const cj = kom(['handoff', 'check'], s);
    const jo = cj.out + cj.err;
    assert('278 handoff check 精确命中 JWT 返回 1 并给行号/模式名',
      cj.code === 1 && jo.includes('疑似密钥格式') && jo.includes('L4') && jo.includes('JWT令牌'), jo);
    assert('278 handoff check 不打印 JWT 原文', !jo.includes(JWT), jo);

    write(file, `# 会话交接\n\n## 任务与目标\n- 使用 ${GH} 拉取\n`);
    const cg = kom(['handoff', 'check'], s);
    const go = cg.out + cg.err;
    assert('278 handoff check 精确命中 ghp 返回 1 并给行号/模式名',
      cg.code === 1 && go.includes('疑似密钥格式') && go.includes('L4') && go.includes('GitHub令牌'), go);
    assert('278 handoff check 不打印 ghp 原文', !go.includes(GH), go);

    write(file, '# 会话交接\n\n## 任务与目标\n- password 单词仍按宽敏感词命中\n');
    const cw = kom(['handoff', 'check'], s);
    assert('278 handoff check 宽敏感词行为照旧',
      cw.code === 1 && cw.out.includes('命中敏感词'), cw.out + cw.err);

    write(file, '# 会话交接\n\n## 任务与目标\n- 仅普通文字\n');
    const cc = kom(['handoff', 'check'], s);
    assert('278 handoff check 干净交接返回 0',
      cc.code === 0 && cc.out.includes('通过'), cc.out + cc.err);
  }
}

export const groups = [{ n: 278, fn: G278 }];
