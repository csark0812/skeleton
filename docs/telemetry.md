# Telemetry

<!-- source-of-truth: anonymous usage telemetry, its fields and off switches -->

<!-- doc-meta: owner=eng -->

<!-- review-deps: paths=src/telemetry.ts,plugin/scripts/session-summary.mjs,plugin/scripts/context-reminder.mjs,plugin/scripts/shell-searches.mjs,plugin/hooks/hooks.json -->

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
| `context_result` | `owner`, `no-context`, or `holdout` | Whether `context` found an owning document, or returned none because the session is held out |
| `context_holdout` | `false` | Whether this Claude Code session is in the [context holdout](#context-holdout) |
| `error_class` | `TypeError` | Crashes. The class name only, never the message |
| `session_hash` | `5bddea275cf503e2` | First 16 hex characters of the SHA-256 of `CLAUDE_CODE_SESSION_ID`, when present. Joins Skeleton runs with agent-session studies without sending the id |

Each event also sets `$geoip_disable: true` and `$process_person_profile: false`, so PostHog stores no location and builds no person profile. The PostHog project discards client IP addresses.

## Claude Code plugin: session summaries

The CLI sees one command at a time, so it cannot tell whether Skeleton cuts an agent's token spend. The optional Claude Code plugin in `plugin/` adds that. Its `SessionEnd` hook sends one `skeleton_session` event per finished Claude Code session, and one `skeleton_task` event per task in it, as one PostHog batch. Install it from the `csark0812` marketplace, which lives in the toolbox repository:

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
| `tool_calls`, `edit_calls`, `shell_edit_calls`, `commit_calls` | All tool calls (a call the transcript repeats counts once), file edits, the edits among them made with Bash, and Bash commands that ran `git commit`. An edit is an `Edit`, `Write`, `MultiEdit`, or `NotebookEdit` call, or a Bash command that writes a file: `sed -i`, `perl -i`, `git apply`, `tee`, a redirect, or an inline script that writes. Writes to `/dev`, `.log` files, temp folders where git never ran, and targets whose variable the command does not set do not count, nor does a file the same command deletes or puts back. This reads command text, so it is an estimate: it misses formatters, package installs, and a script saved in one command and run in another. They size the work, so tokens can be compared per edit or per commit, not only per session |
| `context_files` | Distinct files that `skeleton context` packets returned as a document, source, test, or stale document |
| `context_rereads`, `context_whole_file_rereads` | Reads, after a packet, of a file that packet returned and the session has not edited since, and of a file it returned whole. A read is a `Read` call or a Bash `cat`, `sed`, `head`, `tail`, `less`, `more`, `bat`, `nl`, `awk`, `rg`, `grep`, or `ag` command that names the file; after `sed -i` or `perl -i` on it, reading it again is not a reread. A whole-file reread gets nothing new: the lab saw it with `gpt-5.6-luna` ([efficacy.md](developer/efficacy.md#stale-doc-reference-token-gate)) |
| `context_holdout`, `tasks` | Whether the session is in the [context holdout](#context-holdout), and how many `skeleton_task` events it sent |
| `context_shell_rereads` | The part of `context_rereads` done with Bash. Before this count existed, only `Read` calls counted, and `context_rereads` was 0 in every real session through 2026-12-20: agents reread mostly with `sed`, `cat`, and `rg` |
| `searches_after_context` | `Grep` and `Glob` calls and Bash `rg`, `grep`, `ag`, `find`, or `git grep` commands after the first packet |
| `skeleton_repo` | Whether the working directory is inside a repository with a `skeleton.toml` |
| `session_hash`, `end_reason`, `tool_version` | The same hash as `skeleton_command`, why the session ended, and the plugin commit (Claude Desktop's synced copies, whose folder names no commit, send the release version stamped in `plugin/release.json`) |

The hook reads the session transcript on the machine and sends counts only. It matches packet paths against later reads on the machine and sends only the counts: no prompts, replies, commands, paths, file names, or repository names. The same switches turn it off as for the CLI. It runs every session, also in repositories without Skeleton, because those sessions are the comparison group. It sends nothing for sessions in the system temp folder outside a Skeleton repository, or in benchmark workspaces: scripts and test suites start those, not people. It uses Node built-ins only, so it needs no install step.

### Context reminder

The plugin also has a `PreToolUse` hook on `Bash`, `Grep`, and `Glob` (`plugin/scripts/context-reminder.mjs`). When a session first searches the code of a Skeleton repository without having run `skeleton context`, it adds one short reminder to run it. The search still runs, and the hook takes no permission decision. It sends nothing.

- **Once per session.** It keeps an empty marker file, named by `session_hash`, in `skeleton-context-reminder-<user id>/` in the system temp folder. If it cannot write the marker, it says nothing. A session resumed after the temp folder was cleared can be reminded again.
- **What counts as a search.** `Grep`, `Glob`, and the Bash commands `rg`, `grep`, `ag`, `find`, and `git grep`, when they read files in the repository. Filtering piped output, such as `kubectl logs … | grep error`, does not count, and neither does reading a file with `cat` or `sed`. This reads command text, so it is an estimate, and a search it cannot place does not count.
- **Who gets none.** Sessions in the [context holdout](#context-holdout), subagents, sessions that already ran `skeleton context` or `skeleton review` while the hook was installed, and checkouts without `node_modules/.bin/skeleton`, where the command would fail.

Sessions with the reminder are not comparable with earlier ones. To see whether it raises context use, compare `skeleton_context_calls` before and after the `tool_version` that added it, outside the holdout. The reminder also changes what the [holdout](#context-holdout) compares: from that version on, it measures packets and reminder together, not packets alone.

### Which copy sends

Claude Desktop and cloud sessions run the claude.ai account's copy of the plugin. That copy refreshes when the marketplace repository (toolbox) changes, not when this one does, so a release here can wait there unseen: PR #62's task events were missing from real sessions for this reason. Toolbox pins the plugin's commit in its `.claude-plugin/marketplace.json`, and a daily workflow there moves the pin. To check which copy is reporting, group `skeleton_session` by `tool_version`: a null version is a copy older than 11.1.8, which sends no `skeleton_task` events.

### Tasks

The `SessionEnd` hook also sends one `skeleton_task` event per task, in the same batch. A task starts at a prompt the person typed and runs to their next one; tool results, reminders, local command output, and `[Request interrupted by user]` do not start a task. In Claude project threads, neither do messages from other sessions or automated notifications: their work counts toward the task already running. Releases 11.1.10 and 11.1.11 counted those as prompts and never set `corrected` in project threads, so leave out their `skeleton_task` events when you compare tasks. Releases up to 11.1.12 missed most edits made with Bash, so their `edit_calls` is too low and their `tokens_before_first_edit` is often null or too high; an event with `shell_edit_calls` has the fix. Tasks cover the main session only: subagent tokens count in `skeleton_session`, and `subagent_calls` says a task used one. A session sends at most 200 tasks. Each task carries `session_hash`, `context_holdout`, `skeleton_repo`, `model`, and:

| Property | Purpose |
| --- | --- |
| `task_index`, `duration_ms` | Order in the session, and time from the prompt to the last response |
| `requests`, `total_tokens` | API responses and their tokens (input, output, cache read and cache creation) |
| `tokens_before_first_edit` | Tokens up to and including the response that made the first edit; null without an edit. Context packets aim to cut this exploration cost |
| `tool_calls`, `edit_calls`, `files_edited`, `searches`, `subagent_calls`, `commit_calls` | Size of the work. `searches` counts every `Grep`, `Glob`, and shell search, before or after a packet |
| `context_calls`, `context_files`, `context_rereads`, `context_shell_rereads` | As in `skeleton_session`, for this task |
| `packet_files_edited`, `edited_outside_packet` | Distinct files edited after a packet that some packet in the session returned, and that none did. Edit tools only: Bash edits are not matched to files. Together they show how well packets pick the files the work needs |
| `check_runs`, `check_failures`, `last_check_passed` | Bash test, lint, typecheck and `check` runs (`bun test`, `npm run lint`, `tsc`, `pytest`, `go test`, `cargo test`, and similar), how many exited non-zero, and whether the last one passed; null without a run |
| `edit_churn_files` | Files edited three or more times in the task |
| `reverts` | `git revert`, `git checkout --`, `git restore`, and `git reset --hard` commands |
| `interrupted`, `corrected` | Whether the person interrupted the task, and whether their next prompt opened by saying the work was wrong ("no", "that's wrong", "didn't work", and similar). Only the yes/no is sent, never the prompt |

### Context holdout

To tell whether packets cause the difference, not only go with it, `skeleton context` returns no packet in one Claude Code session in ten. It prints a `holdout` line telling the agent to work without Skeleton and not to run context again, and records `context_result: holdout`. A session is held out when the first 8 hex digits of its `session_hash`, read as a number, are divisible by 10, so the CLI and the plugin agree without stored state, and any analysis can recompute it from `session_hash`. Compare held-out sessions in Skeleton repositories with the other sessions there, not sessions that chose to call context with those that did not.

The holdout runs only while telemetry is on, since an unmeasured holdout only costs the agent. Any telemetry off switch turns it off, and `SKELETON_HOLDOUT=off` turns off the holdout alone. Sessions outside Claude Code (no `CLAUDE_CODE_SESSION_ID`) are never held out.

A resumed session ends again and sends new events with the running totals of the whole transcript so far. Each send stands alone because the `SessionEnd` hook keeps no state, so one session can have several events with the same `session_hash`. Never sum or count the raw `skeleton_session` or `skeleton_task` rows. Query the saved views in the PostHog project instead. They cover old rows too:

| View | One row per | Use it for |
| --- | --- | --- |
| `skeleton_sessions` | Session, from its latest event | Counting sessions, medians, and lifetime totals per session |
| `skeleton_tasks` | Task, from its latest event | Counting tasks, medians, and lifetime totals per task |
| `skeleton_token_use` | `skeleton_session` event with token totals | Tokens spent in a period: sum `new_tokens` over `sent_at`. A resumed session still has several rows, so do not count them or take medians |

`new_tokens` is what an event adds to the highest earlier total of its session. Keeping the latest row is not enough for a period, because a session that started before the period brings its earlier tokens with it. Tokens are dated when the session ended, not when they were used. Session totals and `new_tokens` include subagents; task totals do not.

```sql
SELECT sum(new_tokens) FROM skeleton_token_use WHERE sent_at >= now() - INTERVAL 7 DAY
```

## Identity

By default every event has a fresh random id, so runs cannot be linked to a machine. `skeleton telemetry on` stores a random install id in `~/.config/ai-tooling/install-id` (or under `$XDG_CONFIG_HOME`). Toolbox telemetry reads the same file, so one machine counts once across both tools.

## Where it goes

Events go to the *AI Tooling* project on PostHog Cloud US (`https://us.i.posthog.com`). PostHog keeps product analytics data for one year on this plan. `SKELETON_TELEMETRY_HOST` and `SKELETON_TELEMETRY_KEY` redirect events, for example to your own PostHog instance.

## Guarantees

- A send waits at most about 800 ms and runs after the command's output.
- A failed or blocked send is ignored. It never changes the exit code or prints anything.
- Skeleton adds no runtime dependency for telemetry. It uses Node's built-in `fetch`.
