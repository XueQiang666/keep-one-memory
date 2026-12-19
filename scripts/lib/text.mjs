// text.mjs — 纯文本与校验工具（A8 叶模块；零依赖）
// base.mjs 再导出保持既有 import 路径不变；新代码可直接从这里取符号。

const SAFE_COMMAND_TOKEN_RE = /^[\p{L}\p{N}_][\p{L}\p{N}_.:-]*$/u;

export function safeCommandToken(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 128
    && SAFE_COMMAND_TOKEN_RE.test(value);
}

export function remoteHasCredentials(remote) {
  const value = String(remote || '').trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      return !!(url.username || url.password);
    } catch {
      return /^[a-z][a-z0-9+.-]*:\/\/[^/\s@]+@/i.test(value);
    }
  }
  return /^[^/@\s]+@(?:\[[^\]]+\]|[^/:\s]+):.+/.test(value);
}

export function sanitizeGitRemote(remote) {
  const value = String(remote || '').trim();
  if (!value) return '-';
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      url.username = '';
      url.password = '';
      url.search = '';
      url.hash = '';
      return url.toString();
    } catch {
      return value.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/\s@]+@/i, '$1');
    }
  }
  return value.replace(/^[^/@\s]+@((?:\[[^\]]+\]|[^/:\s]+):.+)$/, '$1');
}

// 行尾风格：读改写时沿用原文件（CRLF 文件不被整篇改成 LF），新建文件用 LF
export function eolOf(text) {
  return String(text || '').includes('\r\n') ? '\r\n' : '\n';
}

export function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// 焦点/日志摘要/卡描述/残留一律单行化：agent 常从多行草稿里摘句子，内嵌换行会把
// 「一行一条」的机械不变量（并行检测、归档、卡片解析全靠它）打散
export function oneline(s) {
  return (s || '').replace(/\s+/g, ' ').trim();
}

// 剥除 HTML 注释块，避免模板注释与示例污染统计
export function stripComments(md) {
  return (md || '').replace(/<!--[\s\S]*?-->/g, '');
}

// 整行只是模板占位示例（含 <...> 或 {{...}}）时视为空行
// `<!-- template -->` 是 0.0.122 起的显式标记：模板正文有「背景：」「决定：」这类真词，
// 光靠特征串认不出「整块还没填」，标记让 search / status 不必猜措辞（组 205 锁着）。
export function isPlaceholderLine(line) {
  const t = String(line);
  if (/<!--\s*template\s*-->/i.test(t)) return true;
  const stripped = t.replace(/<[^>]+>/g, '').replace(/\{\{[^}]+\}\}/g, '');
  return !/[一-龥A-Za-z0-9]/.test(stripped);
}
