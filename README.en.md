# Keep One Memory (kom)

[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%E2%89%A518-brightgreen.svg)](https://nodejs.org/)

A zero-dependency Node skill for shared memory across editors and sessions. All memory is
**editor-agnostic Markdown**: global long-term memory lives in your home directory, project
memory lives inside the repository, so a different editor, machine, or session can pick up
where the last one stopped.

中文版：[README.md](README.md)

## Requirements

- Node.js ≥ 18 (no third-party dependencies, no `npm install` needed)
- git (optional; used for session scene, release change prefill, and drift checks)

## Install

One command (recommended, straight from GitHub):

```bash
npx -y github:<owner>/keep-one-memory#<tag>
```

It bootstraps the runtime deliverables to `~/.agents/skills/keep-one-memory` (a stable location:
the `npx` cache is garbage-collected, and pointers/hooks written there would silently die), then runs
`install --link --hook` from that copy: global layer, `~/.agents/AGENTS.md` pointer, skill links for
detected hosts, and SessionStart / SessionEnd hooks. Useful flags: `--dry-run`, `--no-hook`;
`npx -y github:<owner>/keep-one-memory#<tag> doctor` forwards any kom subcommand to the stable copy.
Pin a tag or commit (the default branch drifts). Most hosts snapshot hooks at startup, so restart them.

You can also use the generic Agent Skills installer (`npx skills`, Node ≥ 22.20):

```bash
npx skills@latest add <owner>/keep-one-memory@<tag> -g -a claude-code -a codex -y  # multi-agent: ~/.agents/skills + per-host links
npx skills@latest add <owner>/keep-one-memory@<tag> -g -a claude-code -y          # single agent: copied into ~/.claude/skills
```

It only copies files and **never runs scripts**, so run `node scripts/kom.mjs setup` once in the
installed skill directory: it first bootstraps the body to `~/.agents/skills/keep-one-memory` (so a
project-level install never leaves global hooks pointing into a project), then runs
`install --link --hook` (idempotent; the agent also runs it on first load following the SKILL.md check). Update with `npx skills@latest update`, then re-run `setup` (single-agent installs keep a bootstrapped copy that needs refreshing). When several agents are selected,
the installer itself uses `~/.agents/skills` as the real directory and links each host, matching kom's
canonical layout.

The clone-and-place flow still works. Place this repository as a skill in your host's skills directory,
preferably named `keep-one-memory`:

```text
~/.agents/skills/keep-one-memory      # cross-tool entry (npx canonical target)
~/.claude/skills/keep-one-memory      # Claude Code
~/.zcode/skills/keep-one-memory       # ZCode
~/.codex/skills/keep-one-memory       # Codex CLI
```

On Windows, prefer a junction to the repository instead of a copy — `kom doctor` compares
installed copies against the repository and asks you to recreate stale ones:

```bat
cmd /c mklink /J "%USERPROFILE%\.zcode\skills\keep-one-memory" "D:\path\to\keep-one-memory"
```

Then `kom wire` writes the "read global memory first" pointer into installed editors'
user-level instruction files (`~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md`,
`~/.zcode/AGENTS.md`, `~/.gemini/GEMINI.md`, `~/.config/opencode/AGENTS.md`,
`~/.qwenworkcn/QWEN.md`, `~/.codebuddy/rules/RULE.mdc`, `~/.qoder-cn/AGENTS.md`,
`~/.catpaw/AGENTS.md`, `~/.stepcode/agent/AGENTS.md`,
`~/.agents/AGENTS.md`). An existing directory counts as installed.
Hosts that also read `.agents` are not written twice: Kimi loads `~/.agents/AGENTS.md` after its brand
entry, so `~/.kimi-code/AGENTS.md` is no longer created (legacy duplicate blocks are pruned by `wire`);
DSH, Step Code, and Kimi also scan `~/.agents/skills`, so skills land only there and host-level
`skills/` copies are not duplicated (`install --link` prunes legacy links; real directory copies are
reported, never deleted automatically).

Step Code (StepFun desktop) keeps its agent root at `~/.stepcode/agent`: it reads
`~/.stepcode/agent/AGENTS.md` as global instructions and discovers user skills under
`~/.stepcode/agent/skills`. Junctions work there — the kernel falls back to `stat` for symlinked
directories — and it also scans `~/.agents/skills` and `~/.claude/skills`. It has no file-based
hooks configuration; equivalent automation would require a `tool_call` / `tool_result` / `input`
extension, so kom only wires the pointer and skill directory.

Meituan MiaoShou uses `~/.catpaw/AGENTS.md` as its stable rule entry and discovers each account's
`~/.meituan-catpaw/<scope>/skills/keep-one-memory`. `kom hook install --target=miaoshou` installs and enables
the `kom.keep-one-memory` App Extension: `chat.before` injects memory instructions, and `chat.after` records capture
evidence only when a project can be identified. It does not edit Desktop's internal `catdesk-session-hooks.json`.
Current MiaoShou events do not expose the project `cwd`, so the extension injects in-project `recall` / `log`
instructions without `cwd` and does not fabricate automatic evidence; it runs `boot` / `capture` only when the host
returns `cwd`. The console can preview, back up, apply, and uninstall the integration.

**Exception: hosts whose skill directory lives outside the user home.** Ordinary `install --link` registry
entries only link the `<config-dir>/skills/keep-one-memory` shape; MiaoShou's dynamic account adapter is the
exception. Kimi desktop keeps its skill root
in a product-private path (here `D:\KimiData\daimon-share\daimon\skills`), and **once the host passes
`skillDirs`, the kernel no longer reads `~/.agents/skills`** — so link it by hand and open a new
session for it to take effect:

```bat
cmd /c mklink /J "D:\KimiData\daimon-share\daimon\skills\keep-one-memory" "D:\path\to\keep-one-memory"
```

See the "skill directory" section of `references/command-reference.md` for the reasoning and checks.

One-command setup (recommended): `install` checks the Node version, initializes the global layer and
writes pointers; with `--link` it also links the skill directory into every **installed** editor
(junction on Windows, no admin rights needed). Existing paths are never overwritten:

```bash
node <skill-dir>/scripts/kom.mjs install --link --hook    # idempotent; --dry-run only reports
```

## Three steps to start

```bash
node <skill-dir>/scripts/kom.mjs init --global   # 1. init global layer + editor pointers (once)
node <skill-dir>/scripts/kom.mjs init            # 2. init project layer at the repo root
node <skill-dir>/scripts/kom.mjs recall          # 3. restore at session start: list + git scene + MEMVER
```

`init` is idempotent: existing memory layers are reused, never overwritten. The project layer
must be `.keep-memory/` or `--dir docs/memory`.

## Memory layout

```text
~/.keep-one-memory/                # global layer (KOM_HOME can point to cloud storage)
├── profile.md                     # user profile / long-term preferences
├── coding-style.md                # coding style
├── toolchain.md                   # machine and environment knowledge
└── projects.md                    # project registry

<repo-root>/.keep-memory/          # project layer, synced with the project git
├── INDEX.md                       # orientation / commands / terms index
├── glossary.md                    # glossary
├── decisions.md                   # decision records (ADR)
├── conventions.md                 # project conventions
├── open-loops.md                  # progress baton: focus / next steps / open issues
└── log/YYYY-MM-DD.md              # daily work log
```

## Command quick reference

| Command | Purpose |
|---|---|
| `init --global` / `init` | Init global / project layer and write editor and repo pointers |
| `install [--link] [--dry-run]` | One-command setup: preflight + global layer + pointers; `--link` links the skill into installed editors (never overwrites) |
| `wire` / `unwire [--project]` | (Re)write / remove pointer blocks; memory data is kept |
| `recall` | Read list, git scene, MEMVER, pointer check; auto-tidy on load |
| `status` / `doctor` | Health of both layers / deployment and install consistency; `doctor --team` checks team hygiene only (tracked personal layer, host state files, conflict markers, owners) |
| `merge [--json]` | Memory-layer conflict report (**read-only, never auto-merges**): append / rewrite / overlap / one-side deletion + owners; exits 1 when conflicts remain |
| `sync [--json]` | Global-layer sync check (**read-only, writes nothing**): uncommitted / ahead-behind (no fetch), whether the personal layer and host state are tracked, whether `.gitignore` covers `local/` and `run/`, cloud conflict copies (numbered / Chinese 副本 / Dropbox / Syncthing / `.conflict`); exits 1 on blocking findings, uncommitted / unpushed / missing ignore are hints only |
| `search <terms…> [--all] [--scope <kind>]` | Search global, project, logs, archives, batch cards |
| `focus "one line"` / `log "summary" --focus "…"` | Refresh baton focus / append log and refresh focus |
| `pref "<conclusion>" [--sec <name>] [--style\|--tool]` | Capture global preferences (dedupe, staleness reminder) |
| `batch <new\|add\|start\|done\|residue\|list\|close>` | Batch execution: one card in flight, done advances focus, start idempotently repairs it (crash-window recovery) |
| `release <version> [--doc <authoritative-doc>]` | Release batch: changelog / regression / tag / writeback |
| `drift [<doc>]` | Reconcile card checkboxes against git commits |
| `harvest [--days <N>]` | Collect instruction files and recent git history as memory seeds |
| `tidy [--days <N>] [--dry-run]` | Mechanical compaction of baton / decisions / logs |

Full parameters and edge behavior: [references/command-reference.md](references/command-reference.md).

Memory writes enable last-read reconciliation by default: read commands store a fingerprint,
writes compare it, and refuse when memory changed externally, with two recovery paths
(`recall` to re-read, or `--if-ver` to force). Local concurrency is serialized with a temp-dir
write lock; cross-machine and dual-active cases rely on MEMVER + `git log -p` + manual merge
(best-effort, see [references/recall-protocol.md](references/recall-protocol.md)).

Set `KOM_READ_ONLY=1` on CI or read-only filesystems: read-side auto-tidy and fingerprint
writes are disabled, `tidy` degrades to `--dry-run`, and write commands are rejected.

## CI integration (reusable action)

The repository ships `action.yml` (a composite action) exposing read-only commands only
(`doctor` / `status` / `recall` / `memver`). It sets `KOM_READ_ONLY=1` internally and creates a
minimal stub global layer when the runner has none — otherwise a clean machine looks like a
broken install to `doctor`:

```yaml
- uses: <owner>/keep-one-memory@<sha>
  with:
    command: doctor
```

Copy [`templates/github/kom-memory-check.yml`](templates/github/kom-memory-check.yml) into the
target repository. Replace `<owner>` with the actual repository owner and `<sha>` with the
40-character commit SHA (tags can move). The package is not published to npm yet, so the
template references the action instead of `npx`.

## Sync and privacy

- The project layer syncs with the project's git; the global layer is left to cloud storage or
  a private repo. This skill never uploads anything.
- `init` adds `.keep-memory/local/`, `.kom-writer.json`, `.kom-lastver.json`,
  `batches/.current`, and the atomic-write leftover glob `.*.tmp-*` to `.gitignore`;
  harvest candidates are not committed by default.
- No secrets are recorded; harvest mechanically redacts suspected secret lines and labels the
  candidate file as untrusted input.
- Machine changes, branch concurrency, worktrees, and merge reconciliation:
  [references/sync-guide.md](references/sync-guide.md).

## Development

```bash
npm run check        # syntax check + verify the pinned action SHAs really exist
npm test             # full self-test (multi-worker by default)
npm run test:serial  # serial self-test, easier to locate ordering failures
npm run doctor       # deployment and install consistency check
```

Self-tests run in a system temp sandbox with isolated `KOM_HOME` / `KOM_TOOLS_HOME` and never
touch real configuration. Group registration requires contiguous group numbers; no hardcoded
group count.

A pinned action commit SHA is a supply-chain trust anchor: pin it wrong and CI dies at "Set up job",
while the self-test only checks the shape, not the truth. Hence `.github/actions-lock.json`:
`npm run check` compares offline (no network), and `node scripts/check-actions.mjs --refresh`
confirms online and rewrites the lock file when you bump an action.

## Release

This repository is also the workshop: `docs/`, `.scratch/`, `.keep-memory/`, `research/` and the
self-test scripts live here, and users do not need them. What gets published is a separate
repository holding only runtime content:

```bash
node scripts/export-release.mjs --out ../keep-one-memory-release --owner <your-github-account>
```

The exported tree holds 120 files (112 deliverables plus README / CHANGELOG / LICENSE / action.yml /
CI / `.gitignore`) and no self-tests, benchmarks, `check`, `quality-record` or repository docs. After
exporting, the script runs `build` / `build --check` / `doctor` in a clean environment. Full flow:
[docs/release/README.md](docs/release/README.md).

## Docs

- [SKILL.md](SKILL.md) — skill entry, three workflows, iron rules
- [SKILL.en.md](SKILL.en.md) — English skill entry (same version as SKILL.md, guarded by group 104)
- [CHANGELOG.md](CHANGELOG.md) — per-version changes (version source of truth: SKILL.md frontmatter)
- [references/command-reference.md](references/command-reference.md) — full command and option table
- [references/recall-protocol.md](references/recall-protocol.md) — recall and scene interpretation
- [references/batch-mode.md](references/batch-mode.md) — batch execution discipline
- [references/memory-hygiene.md](references/memory-hygiene.md) — memory hygiene and archive policy
- [references/sync-guide.md](references/sync-guide.md) — cross-editor / cross-machine sync
- [references/harvest.md](references/harvest.md) — cold-start harvesting

## License

[MIT](LICENSE) © 2026 XueQiang &lt;brokensnow@163.com&gt;

Commercial use, modification, redistribution, and closed-source integration are all allowed;
keep the copyright and permission notice. Anti-impersonation is a trademark matter, not a
license one.
