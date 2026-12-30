# Keep One Memory (kom)

[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%E2%89%A518-brightgreen.svg)](https://nodejs.org/)

A zero-dependency Node skill for shared memory across editors and sessions. All memory is
**editor-agnostic Markdown**: global long-term memory lives in your home directory, project
memory lives inside the repository, so a different editor, machine, or session can pick up
where the last one stopped. Organized per the Agent Skills layout (`SKILL.md` + on-demand
`references/`), brought into every session by SessionStart hooks or user-level instruction pointers.

中文版：[README.md](README.md)

## Why use it

- **One memory shared by every host**: Claude Code / Codex / ZCode / Qoder / DSH / CodeArts and more share the same Markdown; any agent can still read it without the skill.
- **Two channels**: pointers and hooks in user-level instruction files keep preferences and workflow active without waiting for skill activation; dynamic memory is loaded on demand.
- **Two memory layers + a trail**: global long-term layer, project layer (synced with git), and daily logs — readable, reviewable, portable.
- **Zero dependencies, controllable**: runs directly on Node ≥ 18 (no `npm install`); read-only mode, pre-write reconciliation, local console dry-runs and backups.

## Quick start

One command (recommended, straight from GitHub; pin a tag — latest tags under
[Releases](https://github.com/XueQiang666/keep-one-memory/tags)):

```bash
npx -y github:XueQiang666/keep-one-memory#v0.1.15
```

It first **bootstraps** the runtime deliverables to `~/.agents/skills/keep-one-memory` (a stable
location: the `npx` cache is garbage-collected, and pointers/hooks written there would silently die),
then runs `install --link --hook` from that copy: global layer, `~/.agents/AGENTS.md` pointer, skill
links for detected hosts, and SessionStart / SessionEnd hooks. Useful flags: `--dry-run` (preview),
`--no-hook` (skip hooks), `--no-console` (do not auto-open the console on first install);
**on a first interactive install it automatically launches `kom console`** when done
(Ctrl+C stops it, nothing stays resident). `npx -y github:XueQiang666/keep-one-memory#v0.1.15 doctor`
forwards any kom subcommand to the stable copy. Most hosts snapshot hooks at startup, so restart them.

Requirements: Node.js ≥ 18 (no third-party dependencies, no `npm install` needed) and git
(optional; used for session scene, release change prefill, and drift checks).

### Three steps to start

```bash
node <skill-dir>/scripts/kom.mjs init --global   # 1. init global layer + editor pointers (once)
node <skill-dir>/scripts/kom.mjs init            # 2. init project layer at the repo root
node <skill-dir>/scripts/kom.mjs recall          # 3. restore at session start: list + git scene + MEMVER
```

`init` is idempotent: existing memory layers are reused, never overwritten. The project layer
must be `.keep-memory/` or `--dir docs/memory`. A project layer that resolves outside the project
root through a symlink/junction is rejected with a migration hint; in-project links still work.

### First walkthrough

First time? Follow the [quickstart walkthrough (references/quickstart.md)](references/quickstart.md) — install, initialize, `recall`, record a preference, wrap up with `log --focus`, and verify with `search`.

### On-demand docs

- First time: [references/quickstart.md](references/quickstart.md)
- Full command and option table: [references/command-reference.md](references/command-reference.md)
- Architecture / capture / recall / batch / hygiene / sync / hosts: [references/](references/) (full list under [Docs](#docs))

## Contents

- [Quick start](#quick-start) · [Other install paths](#other-install-paths) · [Host support and special cases](#host-support-and-special-cases)
- [Memory layout](#memory-layout) · [Command quick reference](#command-quick-reference) · [CI integration (reusable action)](#ci-integration-reusable-action)
- [Sync and privacy](#sync-and-privacy) · [Development](#development) · [Release](#release) · [Docs](#docs)

## Other install paths

### Generic Agent Skills installer (`npx skills`, Node ≥ 22.20)

```bash
npx skills@latest add XueQiang666/keep-one-memory@v0.1.15 -g -a claude-code -a codex -y  # multi-agent: ~/.agents/skills + per-host links
npx skills@latest add XueQiang666/keep-one-memory@v0.1.15 -g -a claude-code -y          # single agent: copied into ~/.claude/skills
```

It only copies files and **never runs scripts**, so run `node scripts/kom.mjs setup` once in the
installed skill directory: it first bootstraps the body to `~/.agents/skills/keep-one-memory` (so a
project-level install never leaves global hooks pointing into a project), then runs
`install --link --hook` (idempotent; the agent also runs it on first load following the SKILL.md check).
Bootstrap and install refuse to overwrite a target that has a higher version (downgrade guard) and
name both versions; pass `--force` explicitly only when you intend to roll back.
Update with `npx skills@latest update`, then re-run `setup` (single-agent installs keep a bootstrapped
copy that needs refreshing). When several agents are selected, the installer itself uses
`~/.agents/skills` as the real directory and links each host, matching kom's canonical layout.

### Local clone / manual copy

```bash
git clone https://github.com/XueQiang666/keep-one-memory.git   # or your own fork
```

Or place this directory as a skill in your host's skills directory, preferably named `keep-one-memory`:

```text
# PI Agent / PI-Desktop also reads this line (the desktop app also scans ~/.claude/skills)
~/.agents/skills/keep-one-memory      # cross-tool entry (npx canonical target)
~/.claude/skills/keep-one-memory      # Claude Code
~/.zcode/skills/keep-one-memory       # ZCode
~/.codex/skills/keep-one-memory       # Codex CLI
~/.codearts/skills/keep-one-memory    # CodeArts (real directories only — copy, not junction)
```

On Windows, prefer a junction to the installed tree instead of a copy — `kom doctor` compares
installed copies against the baseline file by file and names the stale files. Build the standard
package once, then link or copy from it:

```bat
node scripts\kom.mjs build
:: produces dist/skill/ (single runtime-only directory) + dist/skill.manifest.json (version / count / digest)

cmd /c mklink /J "%USERPROFILE%\.zcode\skills\keep-one-memory" "D:\path\to\keep-one-memory\dist\skill"
```

Any deliverable change makes `kom build --check` report "stale" and `kom doctor` fall back to the
repo body with a rebuild hint — one place to answer "which copy is installed". Without a build,
everything falls back to the old behavior (link the repo body, filter deliverables on copy) and
installs are never blocked; old links pointing at the repo body stay valid (`doctor` reports
`junction/本体`).

Local repo/clone install: `install` checks the Node version, initializes the global layer and writes
pointers; `--link` also links the skill directory into every **installed** editor (junction on
Windows, no admin rights needed); `--hook` installs session hooks too, and existing paths are never
overwritten:

```bash
node <skill-dir>/scripts/kom.mjs install --link --hook   # idempotent; --dry-run only reports; --no-hook skips hooks
```

Local deployment console: one view of every installed agent's keep-one-memory skill, instruction
pointers, and session hooks; repair or uninstall plans are previewed first, then locked, backed up,
applied, and verified after confirmation. Loopback `127.0.0.1` only; not a generic third-party SKILL manager.

```bash
node <skill-dir>/scripts/kom.mjs console --no-open    # default port 4765; --port=0 picks a free port
```

## Host support and special cases

| Host | Integration notes |
|---|---|
| Claude Code / Codex CLI / ZCode / Qoder CN / CodeBuddy / WorkBuddy (AI) / Trae CN / Gemini / OpenCode / Qwen etc. | `kom wire` writes each user-level instruction file; `install --link` links the skill; `hook install` adds SessionStart / SessionEnd where supported (Trae / Trae CN have no SessionEnd: wrap-up evidence unavailable → run `kom capture` manually; `kom doctor --hooks` names them) |
| Universal `.agents` | `~/.agents/AGENTS.md` + `~/.agents/skills`; Kimi / DSH / Step Code reuse it, no duplicate writes |
| DSH | Native cordis plugin `~/.dsh/profiles/<profile>/plugins/keep-one-memory/index.mjs` (zero host-package imports, mounted via the profile's `cordis.patch.yml` relative specifier; no `@deepseek-ai/dsh-hooks-claude-code` dependency): `agent/created` → `kom boot` injection, `agent/disposed` → `kom capture --hook`; no longer read-only |
| CodeArts (Huawei desktop) | Real directories only: copy install, no global pointer |
| Step Code | Reads `~/.stepcode/agent/AGENTS.md`, reuses `~/.agents/skills`; no file-based hooks |
| PI Agent / PI-Desktop | pi CLI and the desktop app share `~/.pi/agent/AGENTS.md` (the desktop app does not read `~/.agents/AGENTS.md`), reuse `~/.agents/skills`; hooks via the global extension `~/.pi/agent/extensions/keep-one-memory.js` (`session_start` → boot, first-run `kom-boot` injection in `before_agent_start`, `session_shutdown` → capture) |
| Meituan MiaoShou | `~/.catpaw/AGENTS.md` + per-account skill links; App Extension injects `chat.before` |
| Codex CLI | User-level `~/.codex/hooks.json` (`SessionStart` `startup|resume` / `SessionEnd`, `timeout` seconds + `async: false`; trust them under Codex Settings > Hooks); `kom wire` writes `~/.codex/AGENTS.md` |
| MiniMax Code | Data root defaults to `~/.minimax` but follows desktop `localRuntimeDataParentDir` / `MINIMAX_DATA_DIR`; under the active root: `skills/`, global instructions `AGENTS.md` (pointer written by `kom wire`), and `hooks.json` (SessionStart / SessionEnd, top-level `enabled: true`) |
| Kimi desktop | Skill root lives in a product-private path; manual junction, effective in a new session |

Host config roots, bridge-plugin prechecks, account-directory rules, and manual commands:
[references/host-support.md](references/host-support.md) (Chinese).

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
| `init --global` / `init` | Init global / project layer and write editor and repo pointers; hints to install the SessionStart hook (`--no-hook` silences) |
| `setup` | Post-install entry for the generic Agent Skills installer: bootstrap to the stable copy and run `install --link --hook` (idempotent) |
| `install [--link] [--hook] [--dry-run] [--no-hook] [--no-console]` | One-command setup: preflight + global layer + pointers; `--link` links the skill into installed editors (never overwrites); `--hook` installs session hooks; first TTY install opens the console unless `--no-console` |
| `install --repair [--target <dir>] [--yes] [--force-own <path>] [--force-own-all] [--no-wire]` | Converge every editor's skill install point to one target (default: the running copy); **dry-run by default**, `--yes` writes; links pointing elsewhere need `--force-own` / `--force-own-all`; old copies are backed up before re-copy |
| `editors register <dir>` / `editors list` | Register editor dirs that hold a skill copy but are not registered (writes global `editors.json` only); `list` shows registry and unregistered dirs |
| `wire [--rewrite]` / `unwire [--project]` | (Re)write / remove pointer blocks; memory data is kept; `wire` refuses when the script path points to another copy unless `--rewrite` |
| `forget [--dir <path>] [--dry-run] [--force]` | Unregister from the global registry; data is never deleted |
| `boot [--format=plain\|json] [--cwd <dir>] [--entry <host-entry>] [--verbose]` | Hook-only recall: same read-only list as recall, stores the read fingerprint only; folds observation/teaching lines by default, `--verbose` expands |
| `hook install\|status\|uninstall [--target=…]` | Write SessionStart / SessionEnd hooks (WorkBuddy / Qoder / Trae / MiniMax Code / Codex CLI write JSON, CodeBuddy writes plain, Kimi Code writes config.toml `[[hooks]]`, MiaoShou installs the `chat.hooks` App Extension, PI writes the global extension `~/.pi/agent/extensions/keep-one-memory.js`, DSH writes a native plugin mounted in `cordis.patch.yml`; Trae / Trae CN have no SessionEnd); broken command/embedded paths are flagged by status |
| `recall [--verbose]` | Read list, git scene, MEMVER fingerprint, pointer self-check; data/action lines by default (including `# 治理：` over-limit hint and `# 待反思：`), observation/teaching lines folded to one count (`--verbose` expands); never tidies or edits shared memory |
| `status` / `memver` / `doctor [--team\|--fix-credentials\|--hooks\|--fix]` | Health of both layers / lightweight fingerprint check / deployment, install consistency and host receipts; `status --cross` adds registry lifecycle; `doctor --team` team hygiene only; `doctor --hooks` names hosts without SessionEnd and points to manual `kom capture`; `--fix` whitelisted deployment repair (dry-run by default) |
| `merge [--json]` | Memory-layer conflict report (**read-only, never auto-merges**): append / rewrite / overlap / one-side deletion + owners; exits 1 when conflicts remain |
| `sync [--json]` | Global-layer sync check (**read-only, writes nothing**): uncommitted / ahead-behind (no fetch), tracked personal layer and host state, `.gitignore` coverage for `local/` and `run/`, cloud conflict copies; exits 1 on blocking findings |
| `search <terms…> [--all] [--scope <kind>] [--since/--until <date>] [--as-of <date>]` | Search global, project, logs, archives, batch cards; supports `@from..to` validity windows |
| `reflect [--apply] [--words] [--eval]` | Deterministic reflection: duplicate conclusions / aging uncertain items / missing words / query-set regression |
| `improve` | Read-only improvement proposals: evidence → suggestion → acceptance → rollback, each tied to an evidence key |
| `config [list\|<param>]` / `config set\|unset <param> <value> --basis "<why>"` / `config log` | Current values and sources (default / project override / cross-project lock); overrides are logged and reversible |
| `focus "one line"` / `log "summary" --focus "…"` | Refresh baton focus / append log and refresh focus; the old focus moves to today's log by default — add `--keep-old` to keep it under next steps |
| `handoff new` / `handoff check` | Session handoff: scaffold the seven-part template and write a baton pointer (size and TTL from `handoff.maxKB` / `handoff.ttlHours`, no model calls); checks size / sensitive words / expiry / dead pointers; `boot`/`recall` inject one pointer line for a fresh handoff |
| `pref "<conclusion>" [--sec <name>] [--style\|--tool]` | Capture global preferences (dedupe, staleness reminder); queued for approval (`pref --approve <id>` interactively, or `--approve <id> --confirm "<quote>"` after user confirmation; chat-approved text must be ≤200 chars with no URLs / command snippets); `pref --ack <id>` acknowledges a chat-approved item so it stops being reminded; `pref --revoke <id>` (interactive terminal only) revokes |
| `batch <new\|add\|start\|done\|residue\|list\|close>` | Batch execution: one card in flight, done advances focus, start idempotently repairs it (crash-window recovery) |
| `release <version> [--doc <authoritative-doc>]` | Release batch: changelog / regression / tag / writeback |
| `drift [<doc>]` | Reconcile card checkboxes against git commits |
| `harvest [--days <N>]` | Collect instruction files and recent git history as memory seeds |
| `pitfall add\|list\|show\|check\|import\|brief\|review\|recheck\|borrow` | Project-level tech pitfalls (`.keep-memory/pitfalls/<tech>.md`): `add` scaffolds a four-part entry (symptom → root cause → fix → evidence + stable ID), `list` / `show` / `check` / `brief` are read-only (`brief` matches valid entries by current changed paths), `import` converts an existing pitfalls doc, `review` / `recheck` handle periodic and version rechecks (report under `local/pitfall/`, untracked), `borrow` lists peers sharing registry stack tags and copies an entry with provenance (source project read-only) |
| `capture [--drop [date]]` | Wrap-up fallback: save today's traces as pending evidence (`local/pending/`, untracked, no log entry); `--drop` deletes |
| `bench --from <corpus.jsonl> [--with <dir>] [--json]` | Recall evaluation: R@5 / MRR@5 / negFp in a temp sandbox; <20% negatives fails (dev repo only) |
| `bench --bloat <docs…> [--rounds N] [--json]` | Candidate bloat stress test (dev repo only) |
| `bench --scale <n[,n…]> [--rounds 1..20] [--json]` | Scale stress test: cold/hot read p50/p95, parse bytes, MEMVER walk; gate only applies to @20000 |
| `build [--check]` | Build the standard package `dist/skill` (single dir + manifest); `--check` only verifies consistency with the repo |
| `ui [--out <path\|->] [--open]` | Read-only single-page health panel (inline CSS+SVG, no scripts, no external links) |
| `console [--port <port>] [--no-open] [--force]` | Local deployment console: skill / pointer / hook status, host receipts, dry-run plans, backup/apply/uninstall; loopback only with token and Host / Origin checks |
| `tidy [--days <N>] [--dry-run]` | Mechanical compaction of baton / decisions / logs |

Full parameters and edge behavior: [references/command-reference.md](references/command-reference.md).

Memory writes enable last-read reconciliation by default: read commands store a fingerprint,
writes compare it, and refuse when memory changed externally, with two recovery paths
(`recall` to re-read, or `--if-ver` to force). `focus` / `log --focus` compare only the baton
slice; `log` without `--focus` compares only today's log slice; other writes and explicit `--if-ver` stay layer-wide. Local concurrency is serialized with a temp-dir
write lock; cross-machine and dual-active cases rely on MEMVER + `git log -p` + manual merge
(best-effort, see [references/recall-protocol.md](references/recall-protocol.md)).

Set `KOM_READ_ONLY=1` on CI or read-only filesystems: read-side fingerprint writes and `batch list`
auto-claim are disabled, `tidy` degrades to `--dry-run`, and other write commands are rejected.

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

## External reproducibility (recall quality)

`bench` is a development-repo command and **does not ship in the install package**; external users can validate recall quality with their own corpus without a public benchmark:

```bash
git clone https://github.com/XueQiang666/keep-one-memory.git && cd keep-one-memory
node scripts/bench-convert.mjs --from my-corpus.jsonl --out /tmp/my-bench.jsonl --set my-corpus --date 2026-12-19
node scripts/kom.mjs bench --from /tmp/my-bench.jsonl   # prints R@5 / MRR@5 / negFp; add --json for machine output
```

- `paraphrase-28` is a seed set (20 positive / 8 negative), not a public leaderboard; its current R@5 0/20 only shows the size of the semantic gap and is **not by itself a reason to unfreeze vectors** (all three reopening conditions must hold).
- `seed-300` is self-referential; your own corpus is what reflects your scenario. Full notes and limits: [docs/quality/README.md](docs/quality/README.md).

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

The export holds runtime deliverables (`SKILL.md`, `config.defaults.json`, `package.json`, `scripts/`,
`references/`, `templates/`) plus README / README.en / SKILL.en / CHANGELOG / LICENSE / action.yml / CI /
`.gitattributes` / `.gitignore`, with no self-tests, benchmarks, `check`, `quality-record` or repository
docs. After exporting, the script runs `build` / `build --check` / `doctor` in a clean environment; file
counts come from the export log and `dist/skill.manifest.json`. Full flow:
[docs/release/README.md](docs/release/README.md).

## Docs

- [SKILL.md](SKILL.md) — skill entry, three workflows, iron rules
- [SKILL.en.md](SKILL.en.md) — English skill entry (same version as SKILL.md, guarded by group 104)
- [references/quickstart.md](references/quickstart.md) — first walkthrough: install to `search` verification
- [CHANGELOG.md](CHANGELOG.md) — changelog: unreleased changes plus per-version history (version source of truth: `metadata.version` in SKILL.md frontmatter)
- [references/command-reference.md](references/command-reference.md) — full command and option table
- [references/recall-protocol.md](references/recall-protocol.md) — recall and scene interpretation
- [references/capture-rules.md](references/capture-rules.md) — capture, layering and progress rules
- [references/memory-architecture.md](references/memory-architecture.md) — memory file responsibilities and layout
- [references/batch-mode.md](references/batch-mode.md) — batch execution discipline
- [references/memory-hygiene.md](references/memory-hygiene.md) — memory hygiene and archive policy
- [references/sync-guide.md](references/sync-guide.md) — cross-editor / cross-machine sync
- [references/harvest.md](references/harvest.md) — cold-start harvesting
- [references/host-support.md](references/host-support.md) — host support and special cases

## License

[MIT](LICENSE) © 2026 XueQiang &lt;brokensnow@163.com&gt;

Commercial use, modification, redistribution, and closed-source integration are all allowed;
keep the copyright and permission notice. Anti-impersonation is a trademark matter, not a
license one.
