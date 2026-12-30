// kom-hook:pi
// 由 keep-one-memory 的 `kom hook install --target=pi` 生成，请勿手改；重装会覆盖本文件。
// 事件映射（pi 扩展事件系统，无文件式 hook 配置）：
//   session_start      → kom boot --entry=pi --format=plain（stdin 传 cwd/session_id），缓存注入文本
//   before_agent_start → 首次 run 返回 kom-boot 自定义消息（display:false），同一会话只注入一次
//   session_shutdown   → kom capture --entry=pi --hook（散场取证）
// /reload 不是会话起止：已有注入时不重跑 boot（避免把本场开场时间推后），也不写散场记录。
import fs from "node:fs";
import { spawn } from "node:child_process";

const NODE = __KOM_NODE__;
const SCRIPT = __KOM_SCRIPT__;
const ENTRY = "pi";
const BOOT_TYPE = "kom-boot";
const BOOT_TIMEOUT_MS = 10000;
const CAPTURE_TIMEOUT_MS = 5000;
const MAX_OUTPUT = 2 * 1024 * 1024;

function run(args, payload, timeoutMs) {
  return new Promise(resolve => {
    const cwd = payload.cwd && fs.existsSync(payload.cwd) ? payload.cwd : undefined;
    let child;
    try {
      child = spawn(NODE, args, { cwd, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    } catch (error) {
      resolve({ code: 1, stdout: "", stderr: error.message });
      return;
    }
    const stdout = [];
    const stderr = [];
    let settled = false;
    const finish = value => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const kill = () => {
      try { child.kill(); } catch { /* ignore */ }
      const hard = setTimeout(() => { try { child.kill("SIGKILL"); } catch { /* ignore */ } }, 1000);
      if (typeof hard.unref === "function") hard.unref();
    };
    const timer = setTimeout(() => {
      kill();
      finish({ code: 1, stdout: "", stderr: "timeout" });
    }, timeoutMs);
    child.stdin.on("error", () => { /* 子进程提前退出时忽略 EPIPE */ });
    child.stdout.on("data", chunk => {
      stdout.push(chunk);
      if (Buffer.concat(stdout).length > MAX_OUTPUT) kill();
    });
    child.stderr.on("data", chunk => stderr.push(chunk));
    child.on("error", error => finish({ code: 1, stdout: "", stderr: error.message }));
    child.on("close", code => finish({
      code,
      stdout: Buffer.concat(stdout).toString("utf8"),
      stderr: Buffer.concat(stderr).toString("utf8"),
    }));
    try { child.stdin.end(JSON.stringify(payload)); } catch { /* ignore */ }
  });
}

function sessionPayload(ctx) {
  let cwd = "";
  let sessionId = "";
  try { cwd = ctx?.cwd || ""; } catch { /* ignore */ }
  try { sessionId = ctx?.sessionManager?.getSessionId?.() || ""; } catch { /* ignore */ }
  return { cwd, session_id: sessionId };
}

function hasBootMessage(ctx) {
  try {
    const entries = ctx?.sessionManager?.getEntries?.() || [];
    return entries.some(e => e && e.type === "custom_message" && e.customType === BOOT_TYPE);
  } catch { return false; }
}

export default function (pi) {
  let bootText = "";
  let bootTried = false;
  let injected = false;

  async function runBoot(ctx) {
    if (bootTried) return;
    bootTried = true;
    const result = await run(
      [SCRIPT, "boot", `--entry=${ENTRY}`, "--format=plain"],
      sessionPayload(ctx),
      BOOT_TIMEOUT_MS,
    );
    if (result.code === 0 && result.stdout.trim()) bootText = result.stdout;
  }

  pi.on("session_start", async (event, ctx) => {
    // /reload 不是会话开始：已有 kom-boot 注入时不重跑 boot（避免把本场开场时间推后）；
    // 还没注入（用户还没发消息）才补跑一次拿注入文本。
    if (event?.reason === "reload" && hasBootMessage(ctx)) {
      bootTried = true;
      return;
    }
    bootTried = false;
    bootText = "";
    injected = false;
    await runBoot(ctx);
  });

  pi.on("before_agent_start", async (_event, ctx) => {
    if (injected) return;
    if (hasBootMessage(ctx)) { injected = true; return; }
    if (!bootTried) await runBoot(ctx);
    if (!bootText.trim()) return;
    injected = true;
    return {
      message: {
        customType: BOOT_TYPE,
        content: bootText,
        display: false,
      },
    };
  });

  pi.on("session_shutdown", async (event, ctx) => {
    // /reload 不是散场：不写假散场记录。
    if (event?.reason === "reload") return;
    await run(
      [SCRIPT, "capture", `--entry=${ENTRY}`, "--hook"],
      sessionPayload(ctx),
      CAPTURE_TIMEOUT_MS,
    );
  });
}
