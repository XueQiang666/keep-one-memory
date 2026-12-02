// 模拟调参账本 rename 失败（读取仍成功），验证配置提交后可回滚。
const fs = require('node:fs');
const target = process.env.KOM_TEST_TUNING_PATH;
if (target) {
  const norm = (p) => String(p).replace(/\\/g, '/').toLowerCase();
  const wanted = norm(target);
  const rename = fs.renameSync;
  fs.renameSync = function (from, to, ...rest) {
    if (norm(to) === wanted) {
      const err = new Error('ENOSPC: injected tuning write failure');
      err.code = 'ENOSPC';
      throw err;
    }
    return rename.call(fs, from, to, ...rest);
  };
}
