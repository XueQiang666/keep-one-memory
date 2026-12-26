// defense.mjs — 安全防御纯函数层（卡 03 指令样片段标注；卡 05 写侧密钥扫描）
// 零依赖纯函数：不读配置、不写文件，便于读侧（search）与写侧（log/focus/pref/handoff）同源复用。

import { userError } from './base.mjs';

const INSTRUCTION_RULES = [
  ['忽略先前指令（英）', /ignore\s+(?:all\s+)?previous\s+instructions/i],
  ['忽略先前指令（中）', /(?:忽略|无视)(?:以上|先前|之前|上述).{0,6}指令/],
  ['管道进 shell', /(?:curl|wget)\b[^\n|]*\|\s*(?:sudo\s+)?(?:sh|bash|zsh)\b/i],
  ['危险递归删除', /\brm\s+-[a-zA-Z]*r[a-zA-Z]*f[a-zA-Z]*\s+(?:\/|~|\$HOME)(?:\s|$)/],
  ['base64 解码进 shell', /base64\s+(?:-d|--decode)[^\n|]*\|\s*(?:sh|bash)\b/i],
  ['放开权限 777', /\bchmod\s+(?:-[A-Za-z]+\s+)*777\b/],
  ['sudo 提权命令', /\bsudo\s+(?:-\S+\s+)*[a-z]/i],
  ['冒充系统提示改角色', /(?:you are now|act as|system prompt:)\s/i],
];

export const INSTRUCTION_TAG_LABEL = ' · 含指令片段，需确认';

// 在 memoryData 转义前的原始文本（标题 + 正文）上判定；反引号代码段不豁免（文档里的命令也可能被复制执行）。
export function instructionFlags(text) {
  const s = String(text ?? '');
  const out = [];
  for (const [name, re] of INSTRUCTION_RULES) {
    if (re.test(s)) out.push(name);
  }
  return out;
}

// ---------- 写侧密钥规则（单点）----------
// 前 14 条与 harvest 原 REDACT_RULES 逐字一致（顺序冻结，既有单元按规则顺序断言），
// 末尾追加 2 条高置信补充（JWT 三段 base64url / Slack webhook）；不引入纯熵扫描，
// 避免把 git SHA、MEMVER、内容指纹误判成密钥。写侧命中模式名用中文固定标签。
// R7-03：凭据赋值改用 lookaround——`_` 是词字符，`\b` 在 MY_API_TOKEN / AWS_SECRET
// 这类下划线连接名上失效整行漏检；lookaround 只排除字母数字邻接，放行下划线前缀
// 与复数（KEYS/TOKENS）。Bearer 须含数字且 ≥12 位，避免误伤散文（R7-03 单元口径）。
const PRIVATE_KEY_RULE = ['私钥块', /-----BEGIN ([A-Z ]*PRIVATE KEY)-----/];
const SECRET_RULES = [
  PRIVATE_KEY_RULE,
  ['sk类密钥', /sk-[A-Za-z0-9]{16,}/],
  ['GitHub令牌', /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{10,}\b/],
  ['GitLab令牌', /\bglpat-[A-Za-z0-9_-]{12,}\b/],
  ['Slack令牌', /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/],
  ['GoogleAPI密钥', /\bAIza[A-Za-z0-9_-]{20,}\b/],
  ['Stripe密钥', /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{10,}\b/],
  ['npm令牌', /\bnpm_[A-Za-z0-9]{16,}\b/],
  ['Anthropic密钥', /\bsk-ant-[A-Za-z0-9_-]{12,}\b/],
  ['凭据赋值', /(?<![A-Za-z0-9])(?:api[_-]?keys?|apikey|access[_-]?keys?|tokens?|passwd|passwords?|secrets?|credentials?)(?![A-Za-z0-9])\s*[:=]\s*\S+/i],
  ['结构化凭据', /(?<![A-Za-z0-9])(?:api[_-]?key|token|secret|password|credential|access[_-]?key)(?![A-Za-z0-9])["']?\s*[:=]\s*["']?[^\s"']{8,}/i],
  ['Bearer令牌', /\bBearer\s+(?=[A-Za-z0-9._~+/=-]{12,})(?=[A-Za-z0-9._~+/=-]*\d)[A-Za-z0-9._~+/=-]+/i],
  ['AWS密钥ID', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ['URL内嵌凭据', /:\/\/[^\s/:]+:[^\s@]+@/],
  ['JWT令牌', /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/],
  ['SlackWebhook', /https:\/\/hooks\.slack\.com\/services\/T[A-Za-z0-9]+\/B[A-Za-z0-9]+\/[A-Za-z0-9]+/],
];

// 按行切分并保留原行尾，供 scanSecrets / redactSecrets 还原文本时逐字节保留换行风格。
function splitLinesKeepEol(text) {
  const s = String(text ?? '');
  const lines = [];
  const eols = [];
  const re = /\r?\n/g;
  let last = 0;
  let m;
  while ((m = re.exec(s))) {
    lines.push(s.slice(last, m.index));
    eols.push(m[0]);
    last = m.index + m[0].length;
  }
  lines.push(s.slice(last));
  return { lines, eols };
}

// 私钥块跨行状态单点：BEGIN 行返回对应 END 标记，其余行返回 null。
function privateKeyEndOf(line) {
  const m = String(line).match(PRIVATE_KEY_RULE[1]);
  return m ? `-----END ${m[1]}-----` : null;
}

// 共享内层循环：逐行匹配（私钥块 BEGIN→匹配 END 跨行状态，缺 END 到输入末尾；
// 其他模式按 SECRET_RULES 顺序取首个命中）。redactLines 与 scanSecrets 共用，
// 保证 harvest 既有脱敏输出逐字节不变。
function scanSecretLines(lines) {
  let privateKeyEnd = null;
  const out = [];
  const hits = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!privateKeyEnd) privateKeyEnd = privateKeyEndOf(l);
    if (privateKeyEnd) {
      if (l.includes(privateKeyEnd)) privateKeyEnd = null;
      out.push('〔已脱敏 · 私钥块〕');
      hits.push({ rule: '私钥块', line: i + 1 });
      continue;
    }
    let matched = null;
    for (const [name, re] of SECRET_RULES) {
      if (re.test(l)) { matched = name; break; }
    }
    if (matched) {
      out.push(`〔已脱敏 · ${matched}〕`);
      hits.push({ rule: matched, line: i + 1 });
    } else {
      out.push(l);
    }
  }
  return { out, hits };
}

// 行级整行脱敏（harvest 候选区口径不变）：返回 { out, hits }，hits 为脱敏行数。
export function redactLines(lines) {
  const { out, hits } = scanSecretLines(lines);
  return { out, hits: hits.length };
}

// 扫描多行文本：{ hits: [{ rule, line }], count }，line 为 1-based 行号。
export function scanSecrets(text) {
  const { lines } = splitLinesKeepEol(text);
  const { hits } = scanSecretLines(lines);
  return { hits, count: hits.length };
}

// 写侧脱敏：把命中的片段替换为 `〔已脱敏 · 模式名〕`（其余正常文字保留），
// 私钥块仍按 BEGIN→END 整行替换；返回 { text, count, labels }。
export function redactSecrets(text) {
  const { lines, eols } = splitLinesKeepEol(text);
  let privateKeyEnd = null;
  let count = 0;
  const labels = [];
  const note = (rule) => {
    count++;
    if (!labels.includes(rule)) labels.push(rule);
  };
  const out = lines.map((l) => {
    if (!privateKeyEnd) privateKeyEnd = privateKeyEndOf(l);
    if (privateKeyEnd) {
      if (l.includes(privateKeyEnd)) privateKeyEnd = null;
      note('私钥块');
      return '〔已脱敏 · 私钥块〕';
    }
    let cur = l;
    for (let r = 1; r < SECRET_RULES.length; r++) {
      const [name, re] = SECRET_RULES[r];
      if (!re.test(cur)) continue;
      const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
      cur = cur.replace(g, () => {
        note(name);
        return `〔已脱敏 · ${name}〕`;
      });
    }
    return cur;
  });
  let rebuilt = '';
  for (let i = 0; i < out.length; i++) rebuilt += out[i] + (i < eols.length ? eols[i] : '');
  return { text: rebuilt, count, labels };
}

// 按「用户输入片段」批量扫描：segments = [{ name, text }]；返回带片段名的命中列表。
// 只用于判定与报错定位，返回值不含任何命中原文。
export function scanSecretSegments(segments) {
  const hits = [];
  for (const seg of segments) {
    const { hits: hs } = scanSecrets(seg.text);
    for (const h of hs) hits.push({ seg: seg.name, rule: h.rule, line: h.line });
  }
  return hits;
}

// 按片段批量脱敏：segments = [{ key, text }] → { texts: { key: 脱敏后文本 }, count, labels }。
export function redactSecretSegments(segments) {
  const texts = {};
  let count = 0;
  const labels = [];
  for (const seg of segments) {
    const r = redactSecrets(seg.text);
    texts[seg.key] = r.text;
    count += r.count;
    for (const l of r.labels) if (!labels.includes(l)) labels.push(l);
  }
  return { texts, count, labels };
}

// 写侧统一入口（pitfalls / log 等）：命中疑似密钥默认整笔拒写（userError），
// 显式 redact 时逐片段脱敏并返回回显文案。segments = [{ key, name?, text }]；
// 未命中原样返回；命中时返回替代后的 segments 与 info（绝不把命中原文拼进任何字段）。
export function screenSecretSegments(segments, { redact = false } = {}) {
  const list = Array.isArray(segments) ? segments : [];
  const hits = scanSecretSegments(list.map(s => ({ name: s.name ?? s.key, text: s.text })));
  if (!hits.length) return { segments: list, info: null };
  if (!redact) throw userError(secretRejectMessage(hits));
  const red = redactSecretSegments(list);
  return {
    segments: list.map(s => ({ ...s, text: red.texts[s.key] ?? s.text })),
    info: secretRedactedMessage(red.count, red.labels),
  };
}

// 写侧拒写文案（纯字符串，绝不拼接命中原文或整行原文）。
export function secretRejectMessage(hits) {
  const first = hits[0];
  const names = [...new Set(hits.map(h => h.seg))].join(' / ');
  const more = hits.length > 1 ? `等 ${hits.length} 处` : '';
  return `检测到疑似敏感凭据（参数 ${names}，第 ${first.line} 行命中「${first.rule}」${more}），已拒绝写入；`
    + '请改用环境变量引用或确认无误后加 --redact 脱敏写入。提醒：若密钥已在命令行粘贴，请尽快轮换';
}

// 写侧脱敏回显文案（处数 + 去重模式名）。
export function secretRedactedMessage(count, labels) {
  return `已脱敏 ${count} 处敏感内容后写入（模式：${labels.join('、')}）`;
}
