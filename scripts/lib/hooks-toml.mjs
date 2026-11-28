// hooks-toml.mjs — Kimi Code config.toml 的 [[hooks]] 块级迷你解析器（R7-04 自 hooks.mjs 拆出）
//
// 为什么不引 TOML 库：只为一个宿主的 hooks 数组引入解析器，会把零依赖与 8KB 体积一起打破；
// 而 hooks 是「块」级结构，按 [[hooks]] 切块做文本增删，既不碰用户其他配置，也不需要理解整个
// TOML。代价是只认规则化的块（见 tomlHookBlocks），非规则的块一律不认——install 会追加自己的
// 块，uninstall 也不会误删它，最坏情况是留下一条 user 手写的重复块，不会把配置写坏。
// 纯文本原语，不 import 任何模块：协议判定（KOM_CMD_RE / tomlIsKomBlock）留在 hooks.mjs，
// 这里只负责块的切、读、写、删。

const TOML_BLOCK_HEAD = /^\s*\[\[hooks\]\]\s*$/;

// 按 [[hooks]] 切块，返回 [起始行, 结束行(不含)] 区间；块结束于下一个 [[ / [ 表头或文件尾
function tomlBlockRanges(lines) {
  const ranges = [];
  for (let i = 0; i < lines.length; i++) {
    if (!TOML_BLOCK_HEAD.test(lines[i])) continue;
    let j = i + 1;
    while (j < lines.length) {
      const s = lines[j].trim();
      if (s.startsWith('[')) break;
      j++;
    }
    ranges.push([i, j]);
  }
  return ranges;
}

// 块内取一个简单键值：只认单行字符串，但要先「反转义」再说——TOML 里 Windows 路径写成
// "C:\\a\\kom.mjs"，不解出来就带着双反斜杠，匹配不到按单反斜杠写的命令特征。
function tomlField(blockLines, key) {
  const re = new RegExp(`^\\s*${key}\\s*=\\s*(?:"((?:[^"\\\\]|\\\\.)*)"|'([^']*)')`);
  for (const l of blockLines) {
    const m = l.match(re);
    if (m) {
      const v = m[1] !== undefined ? m[1] : m[2];
      return v.replace(/\\(["\\nrt])/g, (_, c) => ({ '"': '"', '\\': '\\', n: '\n', r: '\r', t: '\t' }[c]));
    }
  }
  return null;
}

// 块 → 可用的 hook 描述（与 JSON 宿主的 entry 同形，复用 installOne/statusOne 的判定）
export function tomlHookBlocks(raw) {
  const lines = raw.split('\n');
  return tomlBlockRanges(lines).map(([a, b]) => {
    const body = lines.slice(a, b);
    const command = tomlField(body, 'command');
    return { start: a, end: b, event: tomlField(body, 'event'), command };
  });
}

function tomlQuote(v) {
  return `"${String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

// 一个要写的块：字段顺序固定（event → matcher → command → timeout），与官方示例一致
export function tomlHookBlock(fields) {
  const out = ['[[hooks]]'];
  for (const k of ['event', 'matcher', 'command', 'timeout']) {
    if (fields[k] === undefined || fields[k] === null) continue;
    out.push(`${k} = ${typeof fields[k] === 'number' ? fields[k] : tomlQuote(fields[k])}`);
  }
  return out;
}

// 从块列表里摘掉 keep 返回 false 的块（连同块前紧邻的空行），返回改写后的全文与删除条数。
export function tomlDropBlocks(raw, keep) {
  const lines = raw.split('\n');
  const blocks = tomlHookBlocks(raw);
  const drop = blocks.filter(b => !keep(b));
  if (!drop.length) return { text: raw, removed: 0 };
  // 用「标记后过滤」而不是游标切片：多个块被删时游标容易串位，逐行打标记最直白
  const kill = new Set();
  for (const b of drop) {
    for (let i = b.start; i < b.end; i++) kill.add(i);
    // 块前紧邻的空行一并删：否则删完会在原位留下双空行
    let k = b.start - 1;
    while (k >= 0 && lines[k].trim() === '') { kill.add(k); k--; }
  }
  const out = lines.filter((_, i) => !kill.has(i));
  // 只压我们自己删出来的多余空行，并重写恰好一个文件尾换行；
  // 没有删块时原样返回，绝不过滤/重排用户原有格式
  let text = out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '').replace(/\s+$/, '');
  return { text: text ? text + '\n' : '', removed: drop.length };
}

export function tomlAppendBlocks(text, blocks) {
  const add = blocks.map(b => b.join('\n')).join('\n\n');
  if (!text.trim()) return add + '\n';
  const sep = text.endsWith('\n') ? '' : '\n';
  return text + sep + '\n' + add + '\n';
}
