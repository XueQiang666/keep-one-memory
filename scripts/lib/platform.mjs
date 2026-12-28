// platform.mjs — 平台探测单点（A6）：进程启动时间 / 路径大小写 / 链接类型 / 打开与修复命令
// 所有函数都接受可注入的 platform / 依赖，测试无需真实跨平台即可覆盖各分支；不改变宿主协议。
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export function lowerPath(p, platform = process.platform) {
  const s = String(p);
  return platform === 'win32' ? s.toLowerCase() : s;
}

// 路径归一单点（R9）：解析成绝对路径 → 统一 `/` → 去尾部分隔符 → win32 小写；repair / sync 共用，同一输入只有一种归一形。
// 这里只做字符串归一，不做路径同一性判定——同一性比较（解析真实路径、win32 大小写）走 project.mjs 的 samePath。
export function normPath(p) {
  return lowerPath(path.resolve(String(p ?? '')).replace(/\\/g, '/')).replace(/\/+$/, '');
}

export function linkType(platform = process.platform) {
  return platform === 'win32' ? 'junction' : 'dir';
}

export function linkRepairCommand(target, source, platform = process.platform) {
  if (platform === 'win32') return `cmd /c mklink /J "${target || '<目标>'}" "${source}"`;
  return `ln -s "${source}" "${target || '<目标>'}"`;
}

export function openTarget(kind, target, platform = process.platform) {
  if (platform === 'win32') {
    return kind === 'url'
      ? { cmd: 'cmd', argv: ['/c', 'start', '', String(target)] }
      : { cmd: 'explorer.exe', argv: [String(target)] };
  }
  if (platform === 'darwin') return { cmd: 'open', argv: [String(target)] };
  return { cmd: 'xdg-open', argv: [String(target)] };
}

// 进程启动时间（毫秒）；取不到返回 null（调用方保守不接管活 PID）。
// deps：{ platform, readFile(path, enc), execFile(cmd, args, opts) }，供自测注入各平台输出。
export function processStartMs(pid, deps = {}) {
  if (pid === process.pid) return Date.now() - process.uptime() * 1000;
  const platform = deps.platform || process.platform;
  const readFile = deps.readFile || ((p, enc) => fs.readFileSync(p, enc));
  const execFile = deps.execFile || ((cmd, args, opts) => execFileSync(cmd, args, opts));
  let result = null;
  try {
    if (platform === 'linux') {
      const raw = readFile(`/proc/${pid}/stat`, 'utf8');
      const fields = raw.slice(raw.lastIndexOf(')') + 2).trim().split(/\s+/);
      const ticks = Number(fields[19]);
      const hz = Number(String(execFile('getconf', ['CLK_TCK'], { encoding: 'utf8' })).trim()) || 100;
      const boot = Number((readFile('/proc/stat', 'utf8')).match(/^btime (\d+)/m)?.[1]);
      if (Number.isFinite(ticks) && Number.isFinite(boot)) result = boot * 1000 + ticks * 1000 / hz;
    } else if (platform === 'win32') {
      const raw = String(execFile('powershell.exe', ['-NoProfile', '-Command',
        `(Get-Process -Id ${pid} -ErrorAction Stop).StartTime.ToUniversalTime().ToFileTimeUtc()`],
      { encoding: 'utf8', timeout: 3000 })).trim();
      const fileTime = Number(raw);
      if (Number.isFinite(fileTime)) result = fileTime / 10000 - 11644473600000;
    } else {
      const raw = String(execFile('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', timeout: 3000 })).trim();
      const ms = new Date(raw).getTime();
      if (Number.isFinite(ms)) result = ms;
    }
  } catch { /* 取不到进程启动时间时保守不接管活 PID */ }
  return result;
}
