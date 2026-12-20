# Telemetry

<!-- source-of-truth: anonymous usage telemetry, its fields and off switches -->

<!-- doc-meta: owner=eng -->

<!-- review-deps: paths=src/telemetry.ts,plugin/scripts/session-summary.mjs,plugin/hooks/hooks.json -->

Skeleton sends one anonymous event per command to PostHog. Telemetry is on by default. It never sends file paths, file names, document text, repository names, git remotes, branch names, user names, or flag values.

## Turn it off

Any one of these turns it off. The first match wins.

| Switch | Scope |
| --- | --- |
| `DO_NOT_TRACK=1` | Every tool that honors the [Console Do Not Track](https://consoledonottrack.com/) convention |
| `SKELETON_TELEMETRY=0` | This shell, CI job, or hook |
| `skeleton telemetry off` | This machine and user, stored in `~/.config/skeleton/telemetry.json` |

`skeleton telemetry status` prints the current state and the reason. `SKELETON_TELEMETRY=log` prints each event to stderr and sends nothing, so you can read the exact payload. Test runs (`NODE_ENV=test`) never send.

The first run in an interactive terminal prints a two-line notice and sends nothing. Git hooks, CI, and agents get no notice, so they do not spend output on it.

## What is sent

One event, `skeleton_command`, after the command finishes.

| Property | Example | Purpose |
| --- | --- | --- |
| `tool`, `tool_version` | `skeleton`, `11.2.0` | Shared with toolbox telemetry; upgrade lag |
| `command`, `subcommand` | `audit`, `self` | Command mix |
| `flags` | `["--json","--staged"]` | Which options are used. Names only, never values |
| `exit_code`, `duration_ms` | `1`, `840` | Failure rate and speed |
| `invoker` | `claude-code`, `cursor`, `codex`, `ci`, `git-hook`, `human`, `script` | Agents compared with people. Best-effort, from environment variables |
| `ci`, `os`, `arch`, `node_version` | `false`, `darwin`, `arm64`, `22.11.0` | Support matrix |
| `rule_counts`, `error_count`, `warning_count` | `{"review-dependency-changed":2}` | Which rules fire. Rule ids only; no messages or files |
| `files_scanned` | `<500` | Speed by repository size, as a bucket |
| `context_result` | `owner` or `no-context` | Whether `context` found an owning document |
| `error_class` | `TypeError` | Crashes. The class name only, never the message |
| `session_hash` | `5bddea275cf503e2` | First 16 hex characters of the SHA-256 of `CLAUDE_CODE_SESSION_ID`, when present. Joins Skeleton runs with agent-session studies without sending the id |

Each event also sets `$geoip_disable: true` and `$process_person_profile: false`, so PostHog stores no location and builds no person profile. The PostHog project discards client IP addresses.

## Claude Code plugin: session summaries

The CLI sees one command at a time, so it cannot tell whether Skeleton cuts an agent's token spend. The optional Claude Code plugin in `plugin/` adds that. Its `SessionEnd` hook sends one `skeleton_session` event per finished Claude Code session. Install it from the `csark0812` marketplace, which lives in the toolbox repository:

```bash
claude plugin marketplace add csark0812/toolbox
claude plugin install skeleton@csark0812
```

The hook runs from wherever Claude Code keeps the plugin, including paths with spaces or symlinks, such as Claude Desktop's copy of an account-installed plugin under `~/Library/Application Support/Claude/`. When the same plugin is installed both locally and on the claude.ai account, Claude Desktop uses the account copy and the CLI uses the local one.

| Property | Purpose |
| --- | --- |
| `input_tokens`, `output_tokens`, `cache_read_tokens`, `cache_creation_tokens`, `total_tokens` | Tokens of the main session and its subagents, counted once per API response |
| `requests`, `subagents`, `model` | API responses, subagent transcripts, and the model with the most output tokens |
| `skill_calls` | Skill tool calls of any skill. Names are not sent |
| `skeleton_calls`, `skeleton_context_calls` | Bash commands that ran the Skeleton CLI, and those that ran `skeleton context` |
| `tool_calls`, `edit_calls`, `commit_calls` | All tool calls, file edits (`Edit`, `Write`, `MultiEdit`, `NotebookEdit`), and Bash commands that ran `git commit`. They size the work, so tokens can be compared per edit or per commit, not only per session |
| `context_files` | Distinct files that `skeleton context` packets returned as a document, source, test, or stale document |
| `context_rereads`, `context_whole_file_rereads` | Reads, after a packet, of a file that packet returned and the session has not edited since, and of a file it returned whole. A read is a `Read` call or a Bash `cat`, `sed`, `head`, `tail`, `less`, `more`, `bat`, `nl`, `awk`, `rg`, `grep`, or `ag` command that names the file; `sed -i` or `perl -i` on it counts as an edit. A whole-file reread gets nothing new: the lab saw it with `gpt-5.6-luna` ([efficacy.md](developer/efficacy.md#stale-doc-reference-token-gate)) |
| `context_shell_rereads` | The part of `context_rereads` done with Bash. Before this count existed, only `Read` calls counted, and `context_rereads` was 0 in every real session through 2026-12-20: agents reread mostly with `sed`, `cat`, and `rg` |
| `searches_after_context` | `Grep` and `Glob` calls and Bash `rg`, `grep`, `ag`, `find`, or `git grep` commands after the first packet |
| `skeleton_repo` | Whether the working directory is inside a repository with a `skeleton.toml` |
| `session_hash`, `end_reason`, `tool_version` | The same hash as `skeleton_command`, why the session ended, and the plugin commit (Claude Desktop's synced copies, whose folder names no commit, send the release version stamped in `plugin/release.json`) |

The hook reads the session transcript on the machine and sends counts only. It matches packet paths against later reads on the machine and sends only the counts: no prompts, replies, commands, paths, file names, or repository names. The same switches turn it off as for the CLI. It runs every session, also in repositories without Skeleton, because those sessions are the comparison group. It uses Node built-ins only, so it needs no install step.

A resumed session ends again and sends a new event with the totals of the whole transcript so far. So one session can have several events with the same `session_hash`: keep the latest one per `session_hash` before counting sessions or taking medians.

## Identity

By default every event has a fresh random id, so runs cannot be linked to a machine. `skeleton telemetry on` stores a random install id in `~/.config/ai-tooling/install-id` (or under `$XDG_CONFIG_HOME`). Toolbox telemetry reads the same file, so one machine counts once across both tools.

## Where it goes

Events go to the *AI Tooling* project on PostHog Cloud US (`https://us.i.posthog.com`). PostHog keeps product analytics data for one year on this plan. `SKELETON_TELEMETRY_HOST` and `SKELETON_TELEMETRY_KEY` redirect events, for example to your own PostHog instance.

## Guarantees

- A send waits at most about 800 ms and runs after the command's output.
- A failed or blocked send is ignored. It never changes the exit code or prints anything.
- Skeleton adds no runtime dependency for telemetry. It uses Node's built-in `fetch`.
