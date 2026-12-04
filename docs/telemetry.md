# Telemetry

<!-- source-of-truth: anonymous usage telemetry, its fields and off switches -->

<!-- doc-meta: owner=eng -->

<!-- review-deps: paths=src/telemetry.ts -->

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

## Identity

By default every event has a fresh random id, so runs cannot be linked to a machine. `skeleton telemetry on` stores a random install id in `~/.config/ai-tooling/install-id` (or under `$XDG_CONFIG_HOME`). Toolbox telemetry reads the same file, so one machine counts once across both tools.

## Where it goes

Events go to the *AI Tooling* project on PostHog Cloud US (`https://us.i.posthog.com`). PostHog keeps product analytics data for one year on this plan. `SKELETON_TELEMETRY_HOST` and `SKELETON_TELEMETRY_KEY` redirect events, for example to your own PostHog instance.

## Guarantees

- A send waits at most about 800 ms and runs after the command's output.
- A failed or blocked send is ignored. It never changes the exit code or prints anything.
- Skeleton adds no runtime dependency for telemetry. It uses Node's built-in `fetch`.
