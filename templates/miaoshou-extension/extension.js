import * as catpaw from "catpaw";
import { spawn } from "node:child_process";

const NODE = __KOM_NODE__;
const SCRIPT = __KOM_SCRIPT__;
const FALLBACK = __KOM_FALLBACK__;

function run(args, payload, signal) {
  return new Promise(resolve => {
    const child = spawn(NODE, args, { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    const stdout = [];
    const stderr = [];
    let settled = false;
    const finish = value => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      resolve(value);
    };
    const abort = () => {
      child.kill();
      finish({ code: 1, stdout: "", stderr: "aborted" });
    };
    const timer = setTimeout(() => {
      child.kill();
      finish({ code: 1, stdout: "", stderr: "timeout" });
    }, 8000);
    if (signal?.aborted) abort();
    else signal?.addEventListener("abort", abort, { once: true });
    child.stdout.on("data", chunk => {
      stdout.push(chunk);
      if (Buffer.concat(stdout).length > 2 * 1024 * 1024) child.kill();
    });
    child.stderr.on("data", chunk => stderr.push(chunk));
    child.on("error", error => finish({ code: 1, stdout: "", stderr: error.message }));
    child.on("close", code => finish({
      code,
      stdout: Buffer.concat(stdout).toString("utf8"),
      stderr: Buffer.concat(stderr).toString("utf8"),
    }));
    child.stdin.end(JSON.stringify(payload));
  });
}

function cwdOf(session) {
  const candidates = [
    session?.cwd,
    session?.workingDirectory,
    session?.workspace?.cwd,
    session?.workspace?.path,
    session?.binding?.cwd,
    session?.currentSession?.cwd,
  ];
  return candidates.find(value => typeof value === "string" && value.trim());
}

async function currentSession(signal) {
  try {
    return await catpaw.chat.getCurrentSession({ signal });
  } catch {
    return null;
  }
}

export function activate(context) {
  context.subscriptions.push(catpaw.chat.hooks.register({
    before: async (event, signal) => {
      const cwd = cwdOf(await currentSession(signal));
      if (!cwd) return { appendPrompt: FALLBACK };
      const result = await run(
        [SCRIPT, "boot", "--entry=miaoshou", "--format=json", "--cwd", cwd],
        { session_id: event.sessionId, cwd },
        signal,
      );
      if (result.code === 0) {
        try {
          const text = JSON.parse(result.stdout).hookSpecificOutput?.additionalContext;
          if (typeof text === "string" && text.trim() && text.length <= 100000) return { appendPrompt: text };
        } catch { /* 回退到常驻指针，不阻断会话 */ }
      }
      return { appendPrompt: FALLBACK };
    },
    after: async (event, signal) => {
      const cwd = cwdOf(await currentSession(signal));
      if (!cwd) return;
      await run(
        [SCRIPT, "capture", "--entry=miaoshou", "--hook"],
        { session_id: event.sessionId, cwd },
        signal,
      );
    },
  }));
}
