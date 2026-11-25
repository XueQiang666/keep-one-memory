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

export function appendArchiveBlock({ sourcePath, archivePath, archiveBody, banner, header, pendingPath }) {
  const id = archiveTransferId(sourcePath, archivePath, archiveBody);
  const pending = readPending(pendingPath);
  let marker = pending[id]?.marker;
  if (!marker) {
    marker = archiveMarker(archiveBody, randomBytes(4).toString('hex'));
    pending[id] = { marker, sourcePath, archivePath };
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
