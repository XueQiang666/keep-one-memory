// groups-at.mjs — 入口按需加载守卫（O-01，2026-12-13）
// 启动路径只许加载 base / args / terminal：config / search / recall 顶部各有一个导入故障点，
// 正向证明 kom memver 不拉起它们，负向证明故障点真实存在（防「故障点被删后断言仍绿」）。
import { assert, group, kom, sandbox } from '../selftest-harness.mjs';

const FAULTS = ['import:config', 'import:search', 'import:recall'];

function G221() {
  group('入口按需加载：启动不加载 config / search / recall（O-01）');
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);

  // 正向：memver 的依赖链不含 config/search/recall，三个故障点下都必须正常退出
  for (const fault of FAULTS) {
    const r = kom(['memver'], s, { env: { KOM_SELFTEST: '1', KOM_SELFTEST_FAULT: fault } });
    assert(`memver 不加载 ${fault}`, r.code === 0, `${r.code} ${r.err}`);
  }

  // 负向对照：对应命令确实会在自己的故障点被杀
  const cfg = kom(['config', 'list'], s, { env: { KOM_SELFTEST: '1', KOM_SELFTEST_FAULT: 'import:config' } });
  assert('config list 命中 import:config 故障点', cfg.code !== 0, '故障点未生效');
  const sea = kom(['search', '词'], s, { env: { KOM_SELFTEST: '1', KOM_SELFTEST_FAULT: 'import:search' } });
  assert('search 命中 import:search 故障点', sea.code !== 0, '故障点未生效');
  const rec = kom(['recall'], s, { env: { KOM_SELFTEST: '1', KOM_SELFTEST_FAULT: 'import:recall' } });
  assert('recall 命中 import:recall 故障点', rec.code !== 0, '故障点未生效');
}

export const groups = [{ n: 221, fn: G221 }];
