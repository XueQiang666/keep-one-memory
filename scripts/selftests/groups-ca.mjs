// groups-ca.mjs — 缺陷修复 B8：本地日历日加减统一收口（组 267）
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { KOM_DIR_FOR_TEST, assert, group, read } from '../selftest-harness.mjs';

function G267() {
  group('本地日历日加减跨 DST 不偏一天（B8）');

  // ① 跨 DST 时区（美东 2026-11-01 回拨）：加法与减法都按本地日历日平移
  {
    const dateUrl = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'date.mjs')).href;
    const code = `process.env.TZ = 'America/New_York';
      const { addLocalDays, daysAgoLocal } = await import(${JSON.stringify(dateUrl)});
      const out = {
        addFallForward: addLocalDays('2026-11-01', 1),
        addFallBack: addLocalDays('2026-11-02', -1),
        addSpringForward: addLocalDays('2026-03-07', 2),
        agoFallBack: daysAgoLocal(1, new Date(2026, 10, 1, 23, 30)),
        agoForward: daysAgoLocal(-1, new Date(2026, 10, 1, 0, 30)),
        zero: daysAgoLocal(0, new Date(2026, 10, 1, 23, 30)),
      };
      console.log(JSON.stringify(out));`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' });
    let out = null;
    try { out = JSON.parse((r.stdout || '').trim()); } catch { out = null; }
    assert('267 DST 子进程运行成功', r.status === 0 && !!out, r.stdout + r.stderr);
    assert('267 回拨后加法按日历日 +1（不回落当天）', out && out.addFallForward === '2026-11-02', JSON.stringify(out));
    assert('267 回拨后减法按日历日 -1', out && out.addFallBack === '2026-11-01', JSON.stringify(out));
    assert('267 春令时前进跨两天', out && out.addSpringForward === '2026-03-09', JSON.stringify(out));
    assert('267 daysAgoLocal 减一天跨 DST 不偏一天', out && out.agoFallBack === '2026-10-31', JSON.stringify(out));
    assert('267 daysAgoLocal 负数加一天', out && out.agoForward === '2026-11-02', JSON.stringify(out));
    assert('267 daysAgoLocal 0 天返回基准日', out && out.zero === '2026-11-01', JSON.stringify(out));
  }

  // ② 无 DST 环境现有行为不变：跨年 / 跨月 / 闰年
  {
    const dateUrl = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'date.mjs')).href;
    const code = `const { addLocalDays, daysAgoLocal } = await import(${JSON.stringify(dateUrl)});
      console.log(JSON.stringify({
        year: addLocalDays('2026-12-31', 1),
        monthBack: addLocalDays('2026-03-01', -1),
        leap: addLocalDays('2028-02-28', 1),
        fixed: daysAgoLocal(7, new Date(2026, 11, 22, 10, 0)),
        bad: addLocalDays('不是日期', 1),
        badDay: addLocalDays('2026-02-30', 1),
        badMonth: addLocalDays('2026-13-01', 0),
        nonLeap: addLocalDays('2026-02-29', 0),
        leapDay: addLocalDays('2028-02-29', 0),
      }));`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' });
    let out = null;
    try { out = JSON.parse((r.stdout || '').trim()); } catch { out = null; }
    assert('267 常规时区子进程运行成功', r.status === 0 && !!out, r.stdout + r.stderr);
    assert('267 跨年 +1', out && out.year === '2027-01-01', JSON.stringify(out));
    assert('267 跨月 -1', out && out.monthBack === '2026-02-28', JSON.stringify(out));
    assert('267 闰年 2 月 29 日', out && out.leap === '2028-02-29', JSON.stringify(out));
    assert('267 daysAgoLocal 常规日期', out && out.fixed === '2026-12-15', JSON.stringify(out));
    assert('267 非法日期返回 null', out && out.bad === null, JSON.stringify(out));
    assert('267 形状合法但不存在的日历日返回 null',
      out && out.badDay === null && out.badMonth === null && out.nonLeap === null, JSON.stringify(out));
    assert('267 合法闰日原样返回', out && out.leapDay === '2028-02-29', JSON.stringify(out));
  }

  // ③ 复核补充：ui activeSeries 同类写法已用 daysAgoLocal 收口
  {
    const uiSrc = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'ui.mjs')) || '';
    assert('267 ui activeSeries 使用 daysAgoLocal 收口',
      uiSrc.includes('daysAgoLocal(i)') && !uiSrc.includes('Date.now() - i * 86400000'), '');
  }
}

export const groups = [{ n: 267, fn: G267 }];
