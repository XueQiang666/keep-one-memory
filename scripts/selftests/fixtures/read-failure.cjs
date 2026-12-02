// 读取失败注入：KOM_TEST_UNREADABLE 列出的绝对路径（| 分隔）一律抛 EACCES。
// 只影响指定路径，其余读取照旧——用于验证 reflect 对「读不到」与「不存在」的区分。
const fs = require('node:fs');
const targets = (process.env.KOM_TEST_UNREADABLE || '').split('|').filter(Boolean);
if (targets.length) {
  const norm = (p) => String(p).replace(/\\/g, '/').toLowerCase();
  const wanted = new Set(targets.map(norm));
  const read = fs.readFileSync;
  fs.readFileSync = function (p, ...rest) {
    if (wanted.has(norm(p))) {
      const err = new Error('EACCES: injected read failure');
      err.code = 'EACCES';
      throw err;
    }
    return read.call(fs, p, ...rest);
  };
}
