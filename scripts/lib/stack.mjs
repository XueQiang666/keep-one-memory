// stack.mjs — 技术栈标签解析（项目 INDEX.md「## 技术栈」←→ 登记册「技术栈」列的派生单点）
// 只读、零依赖；与登记册读写分离：registry-read 只负责行解析与状态派生，栈标签解析归这里。
import path from 'node:path';

import { isPlaceholderLine, readText, stripComments } from './base.mjs';

export const STACK_MAX_TAGS = 4;
export const STACK_TAG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function normalizeStackTag(raw) {
  let s = String(raw ?? '').trim().toLowerCase().replace(/^`+|`+$/g, '').replace(/^@/, '');
  if (!s) return '';
  if (!STACK_TAG_RE.test(s)) s = s.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (!s || s.length > 24 || !STACK_TAG_RE.test(s)) return '';
  return s;
}

// 标签串（`rust · gpui`）或登记册单元格 → 去重、规范化、最多 4 个的有序数组
export function parseStackCell(raw) {
  const s = String(raw ?? '').trim();
  if (!s || s === '-' || s === '—') return [];
  const out = [];
  for (const tok of s.split(/[\s·•,，、]+/)) {
    const t = normalizeStackTag(tok);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= STACK_MAX_TAGS) break;
  }
  return out;
}

function stackValueOf(line, re) {
  const m = line.match(re);
  if (!m) return null;
  const v = m[1].trim();
  if (!v || v.includes('<') || isPlaceholderLine(v)) return '';
  return v;
}

// 读项目 INDEX.md 得技术栈：{ tags, source: 'label'|'fallback'|'none', labelTags, cell }
export function projectStackInfo(memDir) {
  const idx = stripComments(readText(path.join(memDir, 'INDEX.md')) || '');
  const sec = idx.match(/##\s*技术栈([\s\S]*?)(?=\n##\s|$)/);
  const lines = sec ? sec[1].split(/\r?\n/) : [];
  let labelTags = [];
  for (const line of lines) {
    const v = stackValueOf(line, /^\s*(?:[-*]\s*)?栈标签\s*[：:]\s*(.*)$/);
    if (v === null || v === '') continue;
    const tags = parseStackCell(v);
    if (tags.length) { labelTags = tags; break; }
  }
  if (labelTags.length) {
    return { tags: labelTags, source: 'label', labelTags, cell: labelTags.join(' · ') };
  }
  const tags = [];
  for (const line of lines) {
    const v = stackValueOf(line, /^\s*(?:[-*]\s*)?(?:语言\s*[/／与和]\s*运行时|语言|运行时)\s*[：:]\s*(.*)$/);
    if (v === null) continue;
    if (v) {
      const m = v.match(/^`?([A-Za-z0-9][A-Za-z0-9._-]*)/);
      const t = m ? normalizeStackTag(m[1]) : '';
      if (t && !tags.includes(t)) tags.push(t);
    }
    break;
  }
  for (const line of lines) {
    const v = stackValueOf(line, /^\s*(?:[-*]\s*)?(?:框架\s*[/／与和]\s*关键依赖|框架|关键依赖)\s*[：:]\s*(.*)$/);
    if (v === null) continue;
    if (v) {
      for (const bm of v.matchAll(/`([^`]+)`/g)) {
        const t = normalizeStackTag(bm[1]);
        if (t && !tags.includes(t)) tags.push(t);
      }
    }
    break;
  }
  const out = tags.slice(0, STACK_MAX_TAGS);
  return { tags: out, source: out.length ? 'fallback' : 'none', labelTags: [], cell: out.join(' · ') || '-' };
}

export function projectStackCell(memDir) {
  return projectStackInfo(memDir).cell;
}
