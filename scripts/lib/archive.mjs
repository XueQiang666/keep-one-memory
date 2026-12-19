import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';

import { eolOf, readForRewrite, writeText } from './base.mjs';
import { archiveMarker, archiveHasMarker } from './markdown.mjs';

function readPending(file) {
  const raw = readForRewrite(file);
  if (!raw) return {};
  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}

function writePending(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeText(file, `${JSON.stringify(value, null, 2)}\n`);
}

export function archiveTransferId(sourcePath, archivePath, body) {
  return createHash('sha256').update(`${sourcePath}\0${archivePath}\0${body}`).digest('hex').slice(0, 16);
}

const hashText = (text) => createHash('sha256').update(String(text ?? '')).digest('hex');

function sourceMeta(file) {
  const raw = readForRewrite(file);
  let mtimeMs = 0;
  let size = 0;
  try {
    const stat = fs.statSync(file);
    mtimeMs = stat.mtimeMs;
    size = stat.size;
  } catch { /* 不存在 */ }
  return { hash: hashText(raw), mtimeMs, size };
}

export function recoverArchivePending(sourcePath, pendingPath) {
  const pending = readPending(pendingPath);
  const current = sourceMeta(sourcePath);
  let changed = false;
  for (const [id, row] of Object.entries(pending)) {
    if (row?.sourcePath === sourcePath && row.sourceAfterHash && current.hash === row.sourceAfterHash) {
      delete pending[id];
      changed = true;
    }
  }
  if (changed) writePending(pendingPath, pending);
}

export function appendArchiveBlock({ sourcePath, archivePath, archiveBody, banner, header, pendingPath, sourceAfter }) {
  const id = archiveTransferId(sourcePath, archivePath, archiveBody);
  const pending = readPending(pendingPath);
  const before = sourceMeta(sourcePath);
  const afterHash = typeof sourceAfter === 'string' ? hashText(sourceAfter) : null;
  const prior = pending[id];
  let marker = prior?.marker || null;
  if (marker && prior.sourceBeforeHash && prior.sourceAfterHash) {
    if (before.hash === prior.sourceAfterHash) {
      clearArchivePending(pendingPath, id);
      return marker;
    }
    const sameBefore = before.hash === prior.sourceBeforeHash
      && before.mtimeMs === prior.sourceBeforeMtimeMs
      && before.size === prior.sourceBeforeSize;
    if (!sameBefore) {
      // 归档块仍在归档里（同一 id = 同一 archiveBody）：源文件在重试前又被改过（如写入时转存
      // 失败后下一次 focus 已刷新接力棒），复用原标记只刷新 pending 元数据，不重复追加归档块
      const prev = readForRewrite(archivePath);
      if (archiveHasMarker(prev, marker)) {
        pending[id] = { marker, sourcePath, archivePath,
          sourceBeforeHash: before.hash,
          sourceBeforeMtimeMs: before.mtimeMs,
          sourceBeforeSize: before.size,
          sourceAfterHash: afterHash };
        writePending(pendingPath, pending);
        return marker;
      }
      marker = null;
    }
  } else if (marker) {
    marker = null;
  }
  if (!marker) {
    marker = archiveMarker(archiveBody, randomBytes(4).toString('hex'));
    pending[id] = {
      marker, sourcePath, archivePath,
      sourceBeforeHash: before.hash,
      sourceBeforeMtimeMs: before.mtimeMs,
      sourceBeforeSize: before.size,
      sourceAfterHash: afterHash,
    };
    writePending(pendingPath, pending);
  }
  const prev = readForRewrite(archivePath);
  if (!archiveHasMarker(prev, marker)) {
    const eol = eolOf(prev || archiveBody);
    const block = `${prev ? `${prev.replace(/\s*$/, '')}${eol}${eol}` : banner}`
      + `${header}${eol}${eol}${marker}${eol}${archiveBody}${eol}`;
    writeText(archivePath, block);
  }
  return marker;
}

export function clearArchivePending(pendingPath, id) {
  const pending = readPending(pendingPath);
  if (!pending[id]) return;
  delete pending[id];
  writePending(pendingPath, pending);
}
