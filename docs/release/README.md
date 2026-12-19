# 发布流程

本仓库是开发仓：`docs/`、`.scratch/`、`.keep-memory/`、`research/`、自测与基准脚本都在这里。
使用者不需要它们。对外发布的是另一个仓库——只含运行时 SKILL 内容，不含开发设施。

## 为什么要有发布仓

安装包（`dist/skill`）与宿主技能目录铺的已经是「交付物子集」，但交付物过去用
`scripts\/.+\.mjs` 一把收全部脚本，把自测、基准、语法检查、质量记分、发布导出也带了进去。
2026-12-03 起白名单收窄（`scripts/lib/deliverable.mjs` 的 `DEV_ONLY_PREFIXES`）：

| 类别 | 内容 | 是否进安装包 |
| --- | --- | --- |
| 运行时 | `SKILL.md`、`config.defaults.json`、`package.json`、`scripts/kom.mjs`、`scripts/lib/**`、`references/**`、`templates/**` | 是（117 个） |
| 开发设施 | `scripts/selftest*.mjs`、`scripts/selftests/**`、`bench-gate`、`bench-convert`、`bench-continuity`、`check`、`quality-record`、`wrapup-stats`、`export-release` | 否（74 个） |
| 仓库文件 | `README`、`CHANGELOG`、`LICENSE`、`docs/`、`.scratch/`、`.keep-memory/`、`research/`、`action.yml` | 否 |

组 195（`scripts/selftests/groups-ah.mjs`）守卫这条边界：新增 dev 脚本若没登记前缀，自测会红。

## 导出

```bash
node scripts/export-release.mjs --out ../keep-one-memory-release --owner <你的 GitHub 账号>
```

参数：

- `--out <目录>`：导出目标。**必须在仓库外**，脚本会拒绝导出到仓库内部。
- `--owner <属主>`：把 README / action 示例里的 `<owner>` 占位替换成实际属主；不传则保留占位。
- `--force`：目标目录已有旧导出时覆盖。
- `--no-verify`：跳过导出后的自检（构建 / 安装包一致性 / 干净环境体检），不建议。

导出结果（128 个文件）：

```
.github/workflows/ci.yml     ← 来自 docs/release/ci.yml
.github/workflows/release.yml ← 来自 docs/release/release.yml（tag push 自动建 GitHub Release）
.gitattributes               ← 来自本仓 .gitattributes（*.sh 强制 LF）
.gitignore                   ← 导出时生成，只有 /dist/ /.ci-kom-home/ /.kom-release.json
.kom-release.json            ← 标记文件：来源提交、是否脏工作区、版本、文件数
action.yml
CHANGELOG.md
LICENSE
README.md                    ← 删掉「开发与自测」「发布」节
README.en.md                 ← 删掉「Development」「Release」节
SKILL.md
SKILL.en.md
config.defaults.json
package.json                 ← scripts 只留 doctor
references/**                ← 9 篇
scripts/**                   ← kom.mjs + lib/ 84 个
templates/**                 ← 19 个
```

导出后脚本会自动在临时 `KOM_HOME` / `KOM_TOOLS_HOME` 里跑
`kom build` → `kom build --check` → `kom doctor`，全绿才返回 0。

## 首次发布

```bash
node scripts/export-release.mjs --out ../keep-one-memory-release --owner <你的 GitHub 账号>
cd ../keep-one-memory-release
git init -b main
git add -A
git commit -m "chore: keep-one-memory v0.0.111"
git remote add origin git@github.com:<你的 GitHub 账号>/keep-one-memory.git
git push -u origin main
```

发布仓不带历史，也不带旧版本里的假令牌字面量——这是选独立发布仓而不是直接推开发仓的主要原因之一。

## 后续发版

1. 开发仓改完、全量自测绿（`npm test`）。
2. 机器准备版本（先手工把本批变更写进 `CHANGELOG.md` 的 `## [未发布]`）：
   `node scripts/release-prep.mjs x.y.z --note "质量闸备注"`（可先 `--dry-run` 预演）。
   脚本一次完成：三处版本号（`package.json` / `SKILL.md` / `SKILL.en.md`）、`[未发布]` 并入 `## x.y.z — YYYY-MM-DD` 并留新的空 `[未发布]`、`README.md` / `README.en.md` / `references/quickstart.md` 里钉死的安装 tag 同步到 `vx.y.z`、质量闸追加一行。组 102 V8 守卫钉死 README / quickstart tag 与版本一致。
3. `node scripts/kom.mjs build` 重建 `dist/skill`。
4. 提交并推送开发仓。
5. 重新导出：`node scripts/export-release.mjs --out ../keep-one-memory-release --owner <账号> --force`（导出时 README / quickstart 的钉死 tag 还会再兜一层同步到当前版本）。
6. 在发布仓 `git add -A && git commit -m "chore: vX.Y.Z" && git tag vX.Y.Z && git push origin main && git push origin vX.Y.Z`。
7. GitHub Release 由发布仓的 `release.yml` 在 **tag push 时自动创建**（读 `CHANGELOG.md` 的 `x.y.z` 版本段作 notes 并设为 Latest）——不用再手建。若 Actions 不可用，兜底手动：`gh release create vX.Y.Z --title "keep-one-memory X.Y.Z" --notes-file <该版本段> --latest`；事后核对 Releases 页 Latest 是新版本。

## 发布仓的 CI

`docs/release/ci.yml` 是发布仓专用的 CI 工作流（导出时自动复制过去），只跑：

- `node scripts/kom.mjs doctor`（矩阵 ubuntu-latest / windows-latest × Node 18 / 20 / 22 / 26）
- `node scripts/kom.mjs build`
- `node scripts/kom.mjs build --check`

`docs/release/release.yml` 是发布工作流（导出时自动复制过去）：push `v*` tag 时读取 `CHANGELOG.md` 对应版本段作为 notes，创建或更新 GitHub Release 并设为 Latest。只推 tag 不会自动出现在 Releases 页，这条工作流补的就是那一步。

开发仓的 `.github/workflows/ci.yml` 另有 `npm test`、`npm run test:serial`、`bench-gate`，那些脚本不在发布仓里。

## 发布仓与本仓的关系

- 发布仓是**产物**，不是开发分支。不要在发布仓改代码，改动会随下次导出被覆盖。
- `.kom-release.json` 记录导出时的来源提交；回查某个发布版本对应哪次提交看它。
- 本仓 `dist/skill` 与发布仓内容同源（同一份 `listDeliverables` 口径），区别只是发布仓多带 README / CHANGELOG / LICENSE / action.yml / CI、`.gitattributes` 与 `.gitignore`。
