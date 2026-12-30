// kom-hook:dsh
// 由 keep-one-memory 的 `kom hook install --target=dsh` 生成，请勿手改；重装会覆盖本文件。
// DSH 原生 cordis 插件（零宿主包依赖，只用 node 内置模块）：
//   agent/created  → kom boot --entry=dsh --format=plain（stdin 传 cwd/session_id）→ agent.inject 注入
//   agent/disposed → kom capture --entry=dsh --hook（stdin 传 cwd/session_id，detached 不阻塞宿主）
// 注册方式：profile 的 cordis.patch.yml 里 insert 本地相对 specifier './plugins/keep-one-memory/index.mjs'。
import fs from "node:fs";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";

export const name = "keep-one-memory";

const NODE = __KOM_NODE__;
const SCRIPT = __KOM_SCRIPT__;
const ENTRY = "dsh";
const BOOT_TIMEOUT_MS = 10000;
const MAX_OUTPUT = 2 * 1024 * 1024;
const SOURCE = Object.freeze({ kind: "plugin:keep-one-memory" });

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

// agent/disposed 的监听器不被 await：用 detached + unref 的子进程跑 capture，不阻塞宿主退出/切换。
function captureAsync(args, payload) {
  try {
    const cwd = payload.cwd && fs.existsSync(payload.cwd) ? payload.cwd : undefined;
    const child = spawn(NODE, args, { cwd, stdio: ["pipe", "ignore", "ignore"], detached: true, windowsHide: true });
    child.on("error", () => { /* fail-open */ });
    child.stdin.on("error", () => { /* ignore */ });
    try { child.stdin.end(JSON.stringify(payload)); } catch { /* ignore */ }
    child.unref();
  } catch { /* fail-open */ }
}

function sessionIdOf(agent) {
  try { return String(agent?.session?.header?.id || ""); } catch { return ""; }
}

async function directoryOf(ctx, agent, signal) {
  let service = null;
  try { service = typeof ctx?.get === "function" ? ctx.get("workingDirectory") : ctx?.workingDirectory; } catch { service = null; }
  try {
    if (service && typeof service.ensure === "function") {
      const cwd = await service.ensure(agent, signal);
      if (typeof cwd === "string" && cwd.trim()) return cwd;
    }
  } catch { /* fall through */ }
  try {
    if (service && typeof service.get === "function") {
      const cwd = service.get(agent?.session);
      if (typeof cwd === "string" && cwd.trim()) return cwd;
    }
  } catch { /* fall through */ }
  try {
    const cwd = agent?.session?.cwd || agent?.cwd || "";
    if (typeof cwd === "string" && cwd.trim()) return cwd;
  } catch { /* fall through */ }
  return "";
}

// 手动构造与 dsh-llm createUserMessage 同形的冻结消息（id / role:user / content / source）；
// inbox 只要求对象带字符串 id，零宿主 import 让插件不受宿主内部包变动影响。
function bootMessage(text) {
  const content = Object.freeze([Object.freeze({ type: "text", text })]);
  return Object.freeze({
    id: randomUUID(),
    role: "user",
    content,
    source: SOURCE,
  });
}

export function apply(ctx) {
  const dirs = new Map();

  ctx.on("agent/created", async (event) => {
    const agent = event?.agent;
    const sessionId = sessionIdOf(agent);
    let cwd = "";
    try { cwd = await directoryOf(ctx, agent, event?.signal); } catch { cwd = ""; }
    if (cwd && sessionId) dirs.set(sessionId, cwd);
    const result = await run(
      [SCRIPT, "boot", `--entry=${ENTRY}`, "--format=plain"],
      { cwd, session_id: sessionId },
      BOOT_TIMEOUT_MS,
    );
    const text = result.code === 0 ? result.stdout : "";
    if (!text.trim() || typeof agent?.inject !== "function") return;
    try { agent.inject(bootMessage(text)); } catch { /* fail-open：注入失败不阻断会话 */ }
  });

  ctx.on("agent/disposed", (event) => {
    const agent = event?.agent;
    const sessionId = sessionIdOf(agent);
    const cwd = (sessionId && dirs.get(sessionId)) || "";
    if (sessionId) dirs.delete(sessionId);
    captureAsync([SCRIPT, "capture", `--entry=${ENTRY}`, "--hook"], { cwd, session_id: sessionId });
  });
}
