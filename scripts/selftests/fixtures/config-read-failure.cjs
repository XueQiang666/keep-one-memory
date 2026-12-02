// 配置读取故障注入：只命中测试点名的 config.json。
const fs = require('node:fs');
const target = process.env.KOM_TEST_CONFIG_PATH;
if (target) {
  const norm = (p) => String(p).replace(/\\/g, '/').toLowerCase();
  const wanted = norm(target);
  const read = fs.readFileSync;
  fs.readFileSync = function (p, ...rest) {
    if (norm(p) === wanted) {
      const err = new Error('EACCES: injected config read failure');
      err.code = 'EACCES';
      throw err;
    }
    return read.call(fs, p, ...rest);
  };
}
