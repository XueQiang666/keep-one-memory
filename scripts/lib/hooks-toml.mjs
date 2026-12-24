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
// R7-07：删除区间外用户原有格式逐字节保留——旧实现删完对全文做 `\n{3,}→\n\n`、`^\n+`、
// `\s+$` 三处重写，Kimi 用户与 kom 无关的空行排版被顺手改掉，违反本函数自订契约。
// 现在只把「删除缝」收敛到至多一个空行（缝 = 块及其前后紧邻的空行），缝外一字不动。
// 行尾沿用文件原样：CRLF 文件补的空行与文件尾也必须带 \r，不能混出裸 \n。
export function tomlDropBlocks(raw, keep) {
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = raw.split('\n');
  const blocks = tomlHookBlocks(raw);
  const drop = blocks.filter(b => !keep(b));
  if (!drop.length) return { text: raw, removed: 0 };
  // 删除区间 = 被删块 + 块前紧邻的空行；相邻区间（块间只有空行时）合并成一段，中间不留缝
  const intervals = [];
  for (const b of drop) {
    let start = b.start;
    while (start > 0 && lines[start - 1].trim() === '') start--;
    const last = intervals[intervals.length - 1];
    if (last && start <= last.end) last.end = b.end;
    else intervals.push({ start, end: b.end, firstBlock: b.start });
  }
  const out = [];
  let sawContent = false;
  let at = 0;
  for (const it of intervals) {
    for (; at < it.start; at++) {
      out.push(lines[at]);
      if (lines[at].trim() !== '') sawContent = true;
    }
    // 吃掉块后紧邻的空行：缝上有过空行且前后都有内容 → 补恰好一个空行；
    // 原本块与相邻内容紧贴（无缝行）就不补；文件首尾方向不补
    let next = it.end;
    while (next < lines.length && lines[next].trim() === '') next++;
    const hadBlank = it.start < it.firstBlock || next > it.end;
    if (hadBlank && sawContent && next < lines.length) out.push(eol === '\r\n' ? '\r' : '');
    at = next;
  }
  for (; at < lines.length; at++) out.push(lines[at]);
  const text = out.join('\n');
  if (!text) return { text: '', removed: drop.length };
  // 文件尾恰好一个换行；此前各行的原有空白（含行尾空行）按原样保留。
  // out 的行保留各自 \r：输入可能以孤立 \r 收尾（删掉文件末尾块时尾空行被吃掉），
  // 先剥掉末尾 \r?\n 与孤立 \r，再统一补一次文件原行尾，避免写出 \r\r\n。
  let tail = text.replace(/\r?\n$/, '');
  if (tail.endsWith('\r')) tail = tail.slice(0, -1);
  return { text: `${tail}${eol}`, removed: drop.length };
}

export function tomlAppendBlocks(text, blocks) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const add = blocks.map(b => b.join(eol)).join(eol + eol);
  if (!text.trim()) return add + eol;
  const sep = text.endsWith('\n') ? '' : eol;
  return text + sep + eol + add + eol;
}
