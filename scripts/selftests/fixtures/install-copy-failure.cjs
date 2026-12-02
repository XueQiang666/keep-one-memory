// 安装失败注入：只命中测试指定的暂存拷贝目标，不触碰真实编辑器配置。
const fs = require('node:fs');
const marker = process.env.KOM_TEST_FAIL_COPY_TARGET;
if (marker) {
  const copy = fs.copyFileSync;
  fs.copyFileSync = function (from, to, ...rest) {
    if (String(to).includes(marker)) {
      const err = new Error('EIO: injected install copy failure');
      err.code = 'EIO';
      throw err;
    }
    return copy.call(fs, from, to, ...rest);
  };
}
