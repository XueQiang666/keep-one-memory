// groups-cb.mjs — 缺陷修复 B9：recall siblingDigests 局部 info 遮蔽导入改名（组 268）
import path from 'node:path';

import { KOM_DIR_FOR_TEST, assert, group, read } from '../selftest-harness.mjs';

function G268() {
  group('recall siblingDigests 不遮蔽导入的 info（B9）');

  const src = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'recall.mjs')) || '';
  assert('268 recall 仍导入 info 工具', /\binfo\b/.test(src.slice(0, src.indexOf('from \'./base.mjs\''))), src.slice(0, 300));
  assert('268 recall 不再声明局部 info 变量（消除遮蔽）',
    !/\b(?:const|let|var)\s+info\b/.test(src), '');
}

export const groups = [{ n: 268, fn: G268 }];
