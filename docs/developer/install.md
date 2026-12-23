# Install

<!-- source-of-truth: installing skeleton in a consumer repo -->

<!-- doc-meta: owner=eng -->

<!-- review-deps: paths=src/init/**,src/module-dir.ts,src/git-binary.ts -->

Install path runs `runInit` (`InitOptions` / `InitResult`); `--skills` builds `skillsAddArgs` for the skills CLI.

## CLI

```bash
npm install -D @csark0812/skeleton
npx skeleton init --skills
```

`--skills` runs the skills CLI against the `skeleton/` skill bundled in the installed package. Sensible defaults select only Skeleton, copy it into the consumer, install it for Cursor, Claude Code, and Codex, and skip confirmation (`--skill skeleton`, `--copy`, `-a cursor claude-code codex`, `-y`). This keeps agent guidance aligned with the exact installed package instead of fetching a potentially different revision. Pass any [skills add flags](https://github.com/vercel-labs/skills) after `--skills` — e.g. `-g` / `--global`, `--all`, `-a codex`, or `--list`.

Init writes `skeleton.toml` / `.skeleton/`, writes `.pre-commit-config.yaml`, adds `.skeleton/catalog.md` to `.gitignore`, adds `validate:changed` / `validate:ci` scripts, appends an idempotent `skeleton context` guide to `AGENTS.md`, and installs the bundled skill when `--skills` is present. Context returns the owning document, declared source, and nearest matching focused test; when it can derive the repository-native runner, it also returns `test-command`. Whole-file excerpts are marked `whole-file`, and `reference` lines list every tracked file and line that names a code identifier from the request. A `no-context` result includes a recovery action to inspect nearby code, tests, and docs, repair an existing owner or document durable behavior, and repeat the same request until it finds the owner. Read-only tasks report the gap without editing. The guide requires agents to use returned excerpts directly, preserve existing work, and run the returned test command once. It reserves audits and validation for explicit user requests or a failing focused test, and tells agents to open a pull request as a draft, run `skeleton review prepare --base <base branch>`, post the findings as comments before fixing them, and leave human-review paths to a person.

A packet with review actions or omitted evidence is incomplete; resolve relevant gaps before relying on active implementation claims. An existing `<!-- skeleton: context-guide -->` block is preserved by init. During an upgrade, refresh that owned block from the installed version while retaining other repository instructions.

## Config

Open `skeleton.toml` and set `scan.include` / `scan.exclude` / optional `deny.paths` for your layout. See [config](config.md).

## Agent sandboxes

Some agent harnesses run commands with `NODE_OPTIONS=--preserve-symlinks-main`, for example agent-harness 3.0.0 in a sealed workspace. Node then reports `node_modules/.bin/skeleton` as the CLI's own path. Skeleton resolves its real path before it looks for its templates and schemas (`moduleDirectory`), so `npx skeleton` still works there.

Some sandboxes also deny the temp folders. On macOS, `/usr/bin/git` is a launcher that caches its lookup of the developer folder's git in a temp folder, so without one every git call there costs over a second. When `/usr/bin/git` is the first git on `PATH`, Skeleton starts the developer folder's git directly (`gitBinary`). A git from Homebrew or elsewhere runs unchanged.

## Pre-commit

Init writes a portable `node …/dist/cli.js validate changed --staged` hook. Install [pre-commit](https://pre-commit.com/) once per machine (`brew install pre-commit` or `pipx install pre-commit`), then in the consumer repo:

```bash
pre-commit install
```

## Verify

```bash
npx skeleton audit self
```
