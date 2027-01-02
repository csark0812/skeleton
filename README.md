# Skeleton

<!-- source-of-truth: Package overview -->

<!-- doc-meta: owner=eng -->

<!-- review-deps: paths=src/cli.ts,src/context.ts,src/omitted-list.ts,package.json#scripts,package.json#bin,package.json#engines,package.json#packageManager,package.json#name -->

Agent repos get messy fast. Skills get copied around, docs disagree, links go stale, and nobody remembers which file is actually canonical.

Skeleton is an SSOT linter for that layer. Define the contract once; Skeleton checks it locally and in CI. If a canonical doc disappears, SSOT markers drift, a skill index stops matching disk, or a local link breaks, the audit fails before merge.

Think ESLint — for the docs and skills your agents rely on. Primary CLI from `src/cli.ts`: `audit`, `validate`, `route`, `context`, `review`, `catalog`, `init`, and `build-plugin`. Commands dispatch through that entry file.

Skeleton is **not** a runtime agent harness. The CLI doesn't execute tools, enforce permissions, manage memory, run a reviewer model, post or resolve PR comments (the packaged skill tells your agent how to do that), or replace CODEOWNERS, branch protection, merge queues, or rollout tooling. It checks whether the repo around those systems still holds together.

## Why this matters

Agents can read the repo. They can't reliably infer which of three conflicting docs wins, whether a synced skill should be edited here, or which validation command actually proves a change.

That needs to be explicit — and stay true after the next 50 PRs. Skeleton turns those conventions into checks:

| Code repos                                              | Agent repos                                                                            |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| ESLint catches broken imports, unused vars, style drift | Skeleton catches broken links, bad SSOT markers, stale doc-meta, deny.paths artifacts |
| `eslint --fix` on changed files                         | `skeleton validate changed` on changed docs, skills, and matching document dependencies |
| Pre-commit + CI gate                                    | `--staged` pre-commit + `--base` CI gate                                               |

Skill linters ask: _"Is this SKILL.md well-formed?"_

Skeleton asks the repo-level question: _"Does this whole thing still agree with itself?"_

## Quick start

```bash
npm install -D @csark0812/skeleton
npx skeleton init --skills
```

That writes `skeleton.toml`, adds validation scripts, writes `.pre-commit-config.yaml`, adds a bounded `skeleton context` guide to `AGENTS.md`, adds `.skeleton/catalog.md` to `.gitignore`, and copies the Skeleton skill bundled with the installed package.

Edit `skeleton.toml` for your repo layout, then verify:

```bash
npx skeleton catalog
npx skeleton audit docs
```

Flag details: [install](docs/developer/install.md).

## What it checks

- **SSOT markers** — opt-in `source-of-truth` (comment or visible); dual/malformed forms fail; legacy banners accepted
- **Near-duplicate docs** — shingle overlap + duplicate SSOT summaries (warn / `--strict`)
- **SSOT summary fit** — heuristic overlap between the one-liner and the body (warn / `--strict`)
- **Link audit** — broken refs, skill links, and anchors in scanned markdown; an anchor on a code or JSON file must name a symbol or key that exists (`src/run.ts#parseArgs`, `package.json#scripts.test`)
- **Package references** — a `pnpm <script>`-style command in any doc must name a script in the nearest `package.json`; the `AGENTS.md` beside it must quote the exact `packageManager` and `engines.node`
- **Skill index** — disk matches taxonomy READMEs in detected skill roots
- **deny.paths** — globs for files that must not exist (often outside `scan.include`)
- **Coverage gaps** — markdown outside the scan perimeter (warn-only)
- **Doc meta** — an owner on indexes and SSOT-bearing files
- **Stale documents** — a change to a file a document declares in `review-deps` warns, in pre-commit and pull-request validation, when the document did not change too. Nothing records reviews, so documents merge exactly as git merges them; a `package.json` release `version`, changes outside a `#` selector (a JSON key, a Markdown section, a JS/TS declaration), and doc-meta-only edits do not count
- **Dependency routing** — changed repository files automatically pull matching documents into validation
- **Prose policy** (optional plugins) — YAML pattern rules; idle with no plugins
- **Shell / JSON syntax** — lightweight checks on changed `.sh` and `.json` files

Agents skim `.skeleton/catalog.md` (generated, gitignored) before opening full papers.

For a bounded evidence bundle that joins canonical documentation to its declared source owners and nearest focused test, use `skeleton context`. When Skeleton can derive the repository-native focused command, the bundle includes `test-command`. An excerpt that is the entire file is marked `whole-file`, and a `reference` line lists each tracked file and line that names a code identifier from the request (camelCase, PascalCase, or snake_case), so a rename needs no further search. It changes no tracked file and reports whether declared sources changed while the document did not:

```bash
skeleton context "billing webhook retry"
skeleton context --path src/billing/delivery.ts
skeleton context "billing webhook URL" --staged
```

When a declared source changed and the document did not, context prints an `action` line requiring the final owning document to be checked against the returned source and every mismatch to be corrected before finishing. When context returns `no-context`, its action asks the agent to inspect nearby code, tests, and docs, repair or create canonical ownership for durable behavior, then repeat the same request until the owner is returned. Read-only tasks report the gap without editing. In one Claude Code session in ten, while telemetry is on, context prints a `holdout` line instead of a packet so real work with and without packets can be compared ([telemetry.md](docs/telemetry.md#context-holdout)).

Context emits review actions for a document with no declared `review-deps` (`unreviewed`), a declared source that changed in the working tree or index while the document did not (`changed-since-review`), and a document whose last commit is older than the configured cadence (`review-required`). Without declared sources, compare active implementation claims with source; historical alternatives and future aspirations remain qualified intent. `current` means the declared sources read as committed, not that the document agrees with them.

Each matching paper receives a share of the excerpt budget so one broad owner cannot consume it all. `omitted` and `omitted-source` list excluded papers and declared sources, with an action to narrow the query, increase `--max-chars`, or report the remaining evidence limit. A long list is cut: `omitted-source` names the file a `--path` request asks about, then up to 20 changed sources, and fills up to five names with those closest to the request (a deleted source is not listed), and `omitted` names the ten best-matching papers. Each then counts the rest; when names are only counted, an `omitted-list` line gives a file under `.skeleton/cache/` with every one, so search that file instead of rerunning the request. The folder ignores itself in Git, and a list older than a day is removed on the next such request. Where the folder is a link or cannot be written, the line is left out; the paper's own `review-deps` still declare its sources. Review status compares the full declared dependency set, including files removed from a glob, even when excerpts are omitted. A binary declared source is listed in `omitted-source`, never excerpted. Complete the relevant review and omission actions before treating the packet as sufficient evidence.

Consumer prevention also requires `review-deps` for active implementation claims and running `validate changed` on source changes. Use a scoped `[reviewCoverage]` policy to reject unowned paths where ownership is required. A doc-only hook or `include = []` leaves those source changes outside the ownership gate. Skeleton does not infer semantic conflicts from prose.

Shared reference files can live in any scanned path. Public repositories can link skills directly to GitHub-hosted references; Skeleton leaves those external links unchanged and does not check their remote reachability.

Skeleton doesn't replace your code gates. Keep TypeScript, Python, Nx, pytest, and the rest in the repo that owns them.

## The contract

Config lives in **`skeleton.toml`** at the repo root (preferred). Optional under `.skeleton/`:

```
skeleton.toml          # scan perimeter, deny.paths, docsLint, …
.skeleton/
├── catalog.md         # generated by `skeleton catalog` (gitignored)
└── plugins/           # optional consumer audit plugins (.ts + built .mjs)
```

Legacy `.skeleton/config.yaml` still loads when no TOML is present.

Every canonical doc opts into the catalog with a marker:

```markdown
<!-- source-of-truth: Backend API conventions -->
```

Then refresh the agent index:

```bash
skeleton catalog
```

Edit synced skills in the owning toolbox repo. Consumer copies stay read-only.

## Commands

```bash
skeleton init [--skills]
skeleton catalog [--check] [--strict]
skeleton audit docs|skills|self [--strict] [--json] [--paths=a,b] [--fix[=anchors|ssot]] [--dry-run]
skeleton build-plugin [path] [--check]
skeleton route [path…]
skeleton context <query> | --path <path> [--staged] [--max-chars=N]
skeleton validate changed [--staged | --base <ref>] [paths…]
skeleton review prepare [--staged | --base <ref>] [--paths=a,b] [--json] [--run]
skeleton telemetry [on|off|status]
```

**Telemetry.** Skeleton sends one anonymous usage event per command (command, flag names, timings, rule counts; never paths or file content). Turn it off with `DO_NOT_TRACK=1`, `SKELETON_TELEMETRY=0`, or `skeleton telemetry off`. See [telemetry](docs/telemetry.md) for every field.

**Review prepare** prints one self-contained bundle for a reviewer with fresh context: a reviewer contract, paths that need a person (`[review] humanPaths`), documents to re-read and update, matching `REVIEW.md` guides, `AGENTS.md` without its agent context guide, and the diff. Any harness or CI step runs the review; Skeleton runs no model and approves nothing. Give the bundle as the prompt to the number of independent reviewers it prints on stderr (two, or one for a short prose-only change), with `--run` or new sessions, and act on every finding from any of them: in tests one review missed 2% of seeded defects and two missed 0.9%, at twice the tokens. Do not have the reviewer run the command itself. When the bundle arrived as command output in tests, reviewers often ignored its contract and redid the review from a raw diff at about three times the tokens. See [code review](docs/developer/review.md).

**Validate changed** routes git diffs to the right audit:

| Path                                                                                | Action                                        |
| ----------------------------------------------------------------------------------- | --------------------------------------------- |
| Docs in scan perimeter                                                              | path-scoped audit                             |
| Owned skill bodies (`SKILL.md` trees)                                               | run `audit skills`                            |
| Foreign / lockfile-synced skill bodies                                              | skip → lint in the owning skills/toolbox repo |
| `.sh`, `.bash`, `.zsh`                                                              | shellcheck or `bash -n`                       |
| Other `.json`                                                                       | JSONC-tolerant syntax check                   |
| Any repository file                                                                 | native gates where applicable + audit documents whose `review-deps` path or glob matched |

Pre-commit: `skeleton validate changed --staged` (index bytes, coverage, owning papers; a dependency change without its document warns and does not block).

CI: `skeleton validate changed --base origin/main` (global rules first, then changed files, same coverage fail).

## Ecosystem

| Layer             | Role                                                                                           |
| ----------------- | ---------------------------------------------------------------------------------------------- |
| **Skeleton**      | Defines and checks the SSOT contract                                                           |
| **Shared skills** | Reusable team or public skills. [toolbox](https://github.com/csark0812/toolbox) is one example |
| **Consumer apps** | Pull in the skills, run Skeleton on SSOT paths, and keep their own code gates                  |

Skeleton never calls Nx or another app task runner. Consumer repos keep ownership of test, typecheck, and build.

See [tiers](docs/tiers.md). Related work: [Toolbox](https://github.com/csark0812/toolbox) packages portable process skills, and [Christopher's profile](https://github.com/csark0812) connects the broader builder story.

## Docs

- [Install](docs/developer/install.md)
- [Doc system](docs/developer/doc-system.md)
- [Validation](docs/developer/validation.md)
- [Agent efficacy](docs/developer/efficacy.md)
- [Audit rules](docs/developer/audit.md)
- [Plugins](docs/developer/plugins.md)
- [Authoring conventions](docs/authoring.md)
- [Telemetry](docs/telemetry.md)

## Agent efficacy

Four efficiency qualifications ask whether agents complete the same work correctly with at least 35% fewer median tokens when Skeleton is available. Five-pair OpenAI results from 2026-09-26 exceeded that gate in all four tasks, with reductions from 49.1% to 64.0%. A re-measurement on agent-test 3.0.0 on 2026-12-05 first fell short, because git calls were slow in that harness's sandbox. After Skeleton cut and sped up its git calls, three of the four tasks again saved more than 35% (40.5% to 70.8%). Fix deleted-file validation saves about 32% on agent-test 6.0.3, with every answer correct, and remains below the gate ([efficacy.md](docs/developer/efficacy.md#context-iteration-3-git-facts-once-per-request-pilot-git-once)). One qualification uses a PostPrint-shaped applications monorepo spanning backend, client, generated WebSocket types, and developer documentation; it measured 62.3% lower median tokens. Three additional core tasks measure correctness and reliability without a savings gate, and five package-tradeoff comparisons measure adoption, recovery, and simple-task and hook overhead. The tests check behavior and tokens directly; semantic judges receive only the evidence needed for tasks that require them. These results remain scoped benchmark evidence, not a universal reliability claim.

A separate review comparison asks whether `review prepare` helps a fresh reviewer find known defects. It compares the bundle, given as the reviewer's prompt, with a bare `git diff`. Across five sessions of ten pairs per fixture on `gpt-5.6-luna`, the bundle found 12.8 percentage points more seeded defects (95% CI 9.1 to 16.5), using 0.52 times the tokens (0.49 to 0.56). A null round, with the bundle on both sides, showed no difference (+1.7, -1.6 to 4.9). The gain comes from the two seeded fixtures: +21.0 and +16.0 points. Most of it comes from defects a bare diff does not show: a commit message that contradicts the change, and a document the change makes wrong. Both sides found most of the bugs visible in the diff itself. On a real regression reverted from this repository's history, overall recall and tokens were about even (+1.4, -9.8 to 12.6). That hides a tradeoff. Bundle reviewers named the now-wrong document in 49 of 49 runs, against 2 of 50 for the bare diff. But they named the code regression itself in only 11 of 49, against 41 of 50. All five sessions ran on one day with one model and harness version, so the result has not been tested across model or serving changes.

Method: [Agent efficacy](docs/developer/efficacy.md).

## Development

Requires Bun `1.2.x` and Node ≥ 22. Agent cold-start: [AGENTS.md](AGENTS.md).

```bash
bun install
bun run check
```

`bun run check` = lint + test + typecheck + build + `audit:self`.

`validate:changed` does not replace code tests. It classifies code separately and also audits every scanned document whose `review-deps` declaration matches a changed file. A coverage-candidate path with no owning paper fails on local and CI runs. Owned skill-body edits run the skills suite. `--staged` reads git index bytes.

For code: `bun run test`, `bun run typecheck`, `bun run build`.

`skeleton init` writes `.pre-commit-config.yaml`. Install [pre-commit](https://pre-commit.com/) once (`brew install pre-commit` or `pipx install pre-commit`), then `pre-commit install`.
