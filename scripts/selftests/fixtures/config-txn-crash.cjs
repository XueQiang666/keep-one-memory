// 模拟配置已提交、调参账本尚未写入时进程猝死。
const fs = require('node:fs');
const target = process.env.KOM_TEST_CONFIG_PATH;
if (target) {
  const norm = (p) => String(p).replace(/\\/g, '/').toLowerCase();
  const wanted = norm(target);
  const rename = fs.renameSync;
  fs.renameSync = function (from, to, ...rest) {
    const result = rename.call(fs, from, to, ...rest);
    if (norm(to) === wanted) process.kill(process.pid, 'SIGKILL');
    return result;
  };
}
