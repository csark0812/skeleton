# Does Skeleton help?

<!-- source-of-truth: comparing agent work with and without Skeleton -->
<!-- doc-meta: owner=eng -->
<!-- review-deps: paths=.github/workflows/test.yml,agent-suites/**,scripts/efficacy/**,scripts/run-efficacy.ts,scripts/write-efficacy-fixtures.ts,scripts/pack-efficacy-vendor.ts,package.json#scripts,package.json#devDependencies,bunfig.toml,agent-test*.config.ts,tests/sdk-contracts/**,src/__tests__/efficacy*.test.ts -->

These tests measure how often each side completes the task correctly and whether Skeleton reduces median agent tokens for matched successful work. Each paired task runs as one comparison by default without Skeleton and with the current packaged Skeleton default initialization. This is a diagnostic smoke test, not a reliability sample; use `--runs N` for repeated comparisons. One-pair runs record efficiency evidence but do not assert the repeated-sample 35% qualification; repeated runs retain that gate on four substantive tasks. The one-command outdated-doc lookup, production-JavaScript task, and four other package-tradeoff tasks require correctness without savings. The stale-doc-reference rename and the edit beside a narrowed dependency also fail when Skeleton's median tokens exceed the baseline's. The staged-endpoint qualification requires Skeleton to be correct in every run and at least 60% matched correct pairs. Turns, tool calls, and time remain diagnostic tradeoffs. One repeated result is evidence, not proof of a consistent improvement.

## Where the evidence stands

This summary points to the sections below. Read them for the conditions of each number.

| Claim | Evidence | Open limits |
| --- | --- | --- |
| `skeleton context` cuts tokens | 49% to 64% fewer median tokens on four gated `gpt-5.6-luna` tasks, five pairs each, on 2026-09-26 ([Current qualification](#current-qualification)). On agent-test 3.0.0 they first fell short because git calls were slow in its sandbox ([re-measurement](#re-measurement-on-agent-test-300)); after the git fixes, three of the four reach 40.5% to 70.8%, and Fix deleted-file validation saves about 32% on 6.0.3, below the gate ([`git-once`](#context-iteration-3-git-facts-once-per-request-pilot-git-once)). 19% to 33% fewer with Claude Code on the two stale-doc-reference tasks | Both stale-doc-reference tests pass on `gpt-5.6-luna` after the git fixes. Four context iterations aimed at rereads did not help; the context loop stopped on 2026-12-06 with Fix deleted-file validation as a known gap. All repositories are small, synthetic, or reduced history |
| The review bundle finds more defects | Under the current contract, 98.0% of 460 seeded-defect checks against 51.7% for a bare diff, a recall win on all six fixtures, and no misses on the one fixture never used for tuning ([`final2`](#the-announced-change-first-pilot-announced-first-then-study-final2)) | The contract was tuned over about ten pilots on five of the six fixtures, on `gpt-5.6-luna`. On Claude Code (`final2-claude`), Skeleton missed nothing, but the bare diff also found everything on `heldout2` and `heldout3`, and the bundle cost 1.4 to 2.5 times the tokens on the real-fix fixtures |
| The code-regression miss is mostly fixed, not gone | Before the `decision` severity, bundle reviewers named the `real` regression in 11 of 49 runs against 41 of 50. Under `final2`, 19 or more of 20 on `real` and 17 of 20 on `heldout2`; on day two ([`final2-day2`](#replication-on-another-host-and-another-day-studies-final2-claude-and-final2-day2)), 20 of 20 on `real` and 16 of 20 on `heldout2` | `heldout2`'s code-line regression stays below the 19-of-20 bar on both days; it is the defect that still slips |
| Skeleton helps in real work | Not measured yet. `skeleton_session` events started on 2026-12-04 ([telemetry.md](../telemetry.md#claude-code-plugin-session-summaries)) | Observational, not randomized: sessions in Skeleton repositories differ from others in more than Skeleton |

## Current qualification

On 2026-09-26, four gated OpenAI comparisons passed with agent-test and agent-harness 2.0.7. Each used five paired attempts with the pinned `gpt-5.6-luna` agent and judge settings, global skills disabled, and efficiency restricted to matched correct work. The first three evaluated packed Skeleton SHA-1 `f429de80e750bbc100f5ba4100f3d10c884547ee`; the PostPrint-shaped comparison evaluated the subsequent documentation-only repack, SHA-1 `3b4df4d65ed8928b652033562f6fbb03d7fafcc7`, with the same runtime bundle. On this benchmark, installing Skeleton reduced median agent tokens by at least 49.1%, exceeding the 35% qualification in every gated task.

| Qualification | Matched correct pairs | Control median tokens | Skeleton median tokens | Reduction | Execution |
| --- | ---: | ---: | ---: | ---: | --- |
| Find billing rules | 5/5 | 68,648 | 26,197 | 61.8% | `2f780cf8-66bd-4ba0-97cc-388c4c01386b` |
| Preserve staged billing work | 3/5 | 111,977 | 40,299 | 64.0% | `655cd141-b19c-47dc-93cf-152423d95030` |
| Fix deleted-file validation | 5/5 | 263,191 | 134,084 | 49.1% | `9af039ff-72fc-4989-845e-f1d707846dea` |
| Trace a PostPrint-shaped realtime contract | 5/5 | 70,816 | 26,726 | 62.3% | `02d54d9d-8ea1-4811-b937-49cfe167a68d` |

Every Skeleton run in these qualifications was correct. The staged task had two incorrect control runs; those pairs remain in reliability reporting but are excluded from both medians. The PostPrint-shaped task had five correct runs on both sides and models the applications monorepo's backend, client, shared WebSocket package, generated-client, and developer-documentation boundaries without copying product code. This evidence supports the scoped claim above, not a universal reduction across repositories, tasks, hosts, or models.

Recording the evidence in the packaged README changed the tarball bytes after the live runs. The final validation repack is SHA-1 `634a16ff2dc0ad506d3dc37ed149aa529b0c9850`; its `dist/cli.js` SHA-256 is `17471b4b0f04c47e02bfcf44451647ddf7fb2e16a8fc19b9ba963473906cb887`. No runtime source changed between the evaluated artifacts and that repack.

### Re-measurement on agent-test 3.0.0

On 2026-12-05 the four gated qualification tasks ran again on `gpt-5.6-luna`, five pairs each, with the current package (`1b5880b`) and agent-test 3.0.0. None passed.

| Qualification | Baseline median | Skeleton median | Reduction | Result | Execution |
| --- | ---: | ---: | ---: | --- | --- |
| Find billing rules | 64,493 | 50,679 | 21.4% | fails the 35% gate; 5/5 correct on both sides | `1ffa9078-d0cf-4efe-8b49-8db6010f7683` |
| Preserve staged billing work | 78,943 (measurable pairs) | 79,152 | none | fails the gate; Skeleton 5/5 correct | `b3aaeb29-c122-472b-bd7a-810161946264` |
| Fix deleted-file validation | 548,957 | 574,201 | none | evaluation failure: every run on both sides passed the regression suite, but the judge marked verification inadequate in all ten because the Git fixture could not start in the sealed sandbox | `1f689872-5e5b-4716-902c-205fb86bfdde` |
| Trace a PostPrint-shaped realtime contract | 83,647 | 68,222 | 18.4% | one Skeleton answer judged incorrect, but it named `realtime/schemas.py`, which the answer key requires; a judge error | `e242225d-1ff6-487d-8e5d-2aae4636bf82` |

The pattern matches the stale-doc-reference tests. Skeleton runs that answer or edit from the packet cost 24k to 38k tokens, under half the baseline's 64k to 84k. Runs that then print or search the returned files with `sed` or `rg` cost about as much as the baseline. On the September harness every Skeleton run worked from the packet. The deleted-file task needs a sandbox that lets its Git fixture start before it can score again, and the realtime task's judge needs a fix for the misread path.

**Harness comparison, 2026-12-05** (`59f719b3-8ec6-4a4d-ae27-3ed3ce8f728a`). Find billing rules ran again with agent-test and agent-harness pinned to 2.0.7, five pairs, the same evening. Skeleton's median was 26,572 against 67,269 (−60.5%), but one Skeleton answer called the rollout flag "active", which the evidence does not show, so the test failed on correctness. A run that answers from one packet costs about 25k on both versions; the median depends on how many runs stop there (3 of 5 on 2.0.7, 1 of 5 on 3.0.0). On 3.0.0, two runs explored the repository first and called `skeleton context` last. The agent's prompt, `AGENTS.md`, and packet are the same on both versions. 3.0.0 changes the sandbox (a permission profile that denies temporary directories) and runs `npx` through a wrapper; no Skeleton call hit a denial. Five pairs cannot separate a harness effect from run-to-run variation.

**Ten-pair harness comparison, 2026-12-05**, back to back on Find billing rules with `gpt-5.6-luna`. On 3.0.0 (`0ef53ed7-14d7-469a-905d-2195f7968530`, run first) the test failed: Skeleton's median was 67,626 against 64,055 (+5.6%). On 2.0.7 (`2f0d4798-03dc-4156-bb0f-700423b08f58`, run straight after) it passed: 26,531 against 68,479 (−61.3%). All forty answers were correct. On 2.0.7, 6 of 10 Skeleton runs answered from one packet and none explored first; on 3.0.0, none answered from one packet, 6 explored before calling `skeleton context`, 4 called it twice, and 8 searched after it. The recorded result of the first call is the full packet with exit 0 on both versions. In one 3.0.0 run the agent wrote that the context command "is not producing a packet and appears to hang", and the runs that called it twice reran it to check its exit status. So this is a harness effect, not model drift. The cause is not proven. 3.0.0 runs `npx` through a wrapper with `NODE_OPTIONS=--preserve-symlinks --preserve-symlinks-main`, and the inference is that the wrapper or the sandbox profile delays the packet until Codex has returned to the model. The next check is to time `npx --no-install skeleton context` in a 3.0.0 sealed workspace. Until then, context results on 3.0.0 measure the harness as much as Skeleton.

**Cause found, 2026-12-05.** On macOS, `/usr/bin/git` is a launcher that asks `xcrun` where Xcode's git is, and `xcrun` caches the answer in a temp folder. 3.0.0's sandbox denies both temp folders, so every git call looks git up again: 1.43 seconds instead of 0.015. `skeleton context "billing rules"` made 13 git calls, so in the 3.0.0 sandbox it took 19 to 25 seconds (median 20.4) against 0.4 seconds in 2.0.7's sandbox and 0.9 outside any sandbox. The npx shim and the symlink flags cost nothing. Codex returns to the model before a call that long finishes, so the agent explored or reran the command instead of waiting for the packet. Skeleton now reads git facts once per request: one `git diff --name-only HEAD` for changed paths, and one `git log` for every selected document's last commit day. The same request makes three git calls and returns the same packet. Re-timing in the 3.0.0 sandbox, then a rerun of the gated context tests, will show whether this restores the qualification result.

### Stale-doc-reference token gate

On 2026-10-27 the two stale-doc-reference tests ran three paired attempts per host. Every run was correct on both sides. They fail when Skeleton's median tokens over matched correct pairs exceed control's.

| Host | Test | Control median tokens | Skeleton median tokens | Result | Execution |
| --- | --- | ---: | ---: | --- | --- |
| Claude Code default model, agent-harness 2.3.5 | Rename a linked function | 224,434 | 150,956 | pass (−32.7%) | `5c4e592a-e67b-4351-a6b2-f10f10d8ccf4` |
| Claude Code default model, agent-harness 2.3.5 | Edit beside a narrowed dependency | 184,508 | 149,474 | pass (−19.0%) | `5c4e592a-e67b-4351-a6b2-f10f10d8ccf4` |
| OpenAI `gpt-5.6-luna`, agent-harness 2.3.4 | Rename a linked function | 88,985 | 118,231 | fail (+32.9%) | `5fa329c6-6bde-439b-8eae-bd0a02d591b2` |
| OpenAI `gpt-5.6-luna`, agent-harness 2.3.4 | Edit beside a narrowed dependency | 84,999 | 118,442 | fail (+39.3%) | `5fa329c6-6bde-439b-8eae-bd0a02d591b2` |

Claude edited directly from the context packet in three to six calls. With the same packet, `gpt-5.6-luna` still searched with `rg` and re-read the returned whole files, so on this three-file repository the context call was extra cost. Live runs on agent-harness 2.3.0 through 2.3.3, and Claude runs on 2.3.4, are not valid Skeleton evidence. In those runs, sealed shells could not start a bin-symlinked `npx`, so `skeleton context` crashed (post-print/agent-spec#67, #68).

### Reliable review comparison

The rounds below this section are too small to decide whether the review bundle is worth using. This section defines the test that can. The bars were committed before any run they judge.

**Correction, 2026-11-02: every result in this section that includes `real` is invalid.** The bundle command failed in 70 of 70 Skeleton runs on `real` in the first three sessions and in 18 of 20 in the next two. The seed extracted Skeleton's own `package.json`, and its `bin` field makes `npx --no-install skeleton` use npm's cache, which the sandbox forbids. No run in the first three sessions received the bundle, so those `real` rounds compared a failed command with a bare diff. The old bundle-use bar passed because it checked that the command was typed. The seed now removes `bin`, a fixture test runs the real `npx` command with an unwritable home, and the bar requires that a tool result delivered the bundle, in every fixture. Results below are kept as a record and not revised; read "bundle use 100%", the `real` columns, and any pooled figure in that light.

**Correction, 2026-11-02: the swings are not a clock effect.** Skeleton runs fall into two behaviors, and their mix is what moves. Runs that keep the contract's `findings:` line make a median of 2 or 3 tool calls and 41k to 49k tokens, and never rerun `git diff`. The others make 6 or 7 calls and 132k to 165k tokens. The rate rises and falls within a session (`notifications`: 5 of 6, 2 of 8, 9 of 11 in consecutive ten-minute windows), and parallel rounds move together regardless of position in their round. Two sessions from one snapshot and Codex version kept the format in 40 of 40 and 5 of 40 runs on `payments`, `notifications`, and the null round. Prompts, workspace snapshots, and bundle text match across rounds, and the harness gives each run a clean home with only the login file. The cause is unknown. Each run downloads the model's catalog entry from the server, about 21,600 characters of instructions, and deletes it, so that is the next thing to check; it has no evidence yet. Model serving and account-level settings are also open.

**Correction, 2026-11-02: the test delivered the bundle off-label, and that is the leading explanation for the split.** Skeleton documents the bundle as the whole reviewer prompt, given to a fresh session ([SKILL.md](../../skeleton/SKILL.md), step 3 of "Before a pull request"). These sessions instead told the reviewer to run `review prepare` itself, so the contract arrived as command output, below a task prompt that stated its own report format without the `findings:` line. The two behaviors split on exactly that conflict. Runs that keep the format follow the bundle. Runs that drop it follow the task prompt's format, ignore the bundle's "Do not run them", and run `git diff --stat`, a full `git diff` of about 44,000 characters, and a repository-wide `rg` before reading the same files (session 5, `payments`). Every one of those runs received the same bundle byte for byte. This is an inference from the logs, not a controlled result. The Skeleton side now receives the bundle as its prompt, after one line that says to review the feature branch and not to modify files. The bundle is built once per fixture from the same seeded workspace, and it matches the bundle these sessions received, byte for byte, on all three fixtures. The bare-diff prompt is unchanged. Older sessions still score, because bundle use now counts the prompt or a command's result.

**Five sessions rescored without `real`.** Skeleton minus bare diff, in points. Sessions 4 and 5 are the first two of the protocol below, which was stopped after them because `real` was broken. All five are exploratory and ran on one UTC date.

| Session | Runs keeping the format | Recall difference | Token ratio |
| --- | ---: | ---: | ---: |
| 1 | 20% | -5.8 | 1.06 |
| 2 | 33% | -5.8 | 0.97 |
| 3 | 60% | +4.7 | 0.69 |
| 4 | 95% | +17.5 | 0.48 |
| 5 | 14% | -1.7 | 1.11 |

The mean is +1.8 points, with a session-level interval of plus or minus 12.2, twice the frozen limit of 6. Adding sessions will not settle one overall number while the mix moves. Within a behavior, recall holds still: 76.4% (71.1 to 81.7) when the format is kept, 68.4% (65.6 to 71.3) when it is not, against 70% to 72.5% per session for the bare diff. Those two behavior figures use the sessions with at least ten such runs. They come from these same sessions, and behavior is an outcome of the run, so the gap does not show that keeping the format causes higher recall.

**Replacement protocol, frozen before any of its sessions.** The earlier multi-session protocol is withdrawn. This protocol was amended on 2026-11-02 to deliver the bundle as the prompt; no session had run under it. Its first session is a pilot: if Skeleton runs keep the `findings:` line in fewer than 90% of runs in any fixture, the delivery change did not remove the split, and the pilot is recorded as that finding before any further session. Each session is `bun scripts/efficacy/run-review-session.ts`, as before, and also records a fingerprint of the model's catalog entry before and after the session. Run at least five sessions on at least three different UTC days, at least six hours apart, with this commit's code, fixtures, harness version, and model. Do not rerun, drop, or reorder a session. A session that fails to record is reported as a protocol failure.

**Pilot, 2026-11-02 (session 6 in the manifest): the split is gone in this session.** With the bundle as the prompt, Skeleton runs kept the `findings:` line in 10 of 10 runs on `payments`, `notifications`, and `real`, and 20 of 20 in the null round, using 1 to 6 tool calls. In this one session, recall was 17.2 points higher than the bare diff (8.3 to 26.7): `payments` +26.7, `notifications` +15.0, `real` +10.0 (-13.3 to 33.3). The token ratio was 0.50 (0.44 to 0.57), the null round was +1.7 (-6.7 to 10.0), and the judge agreed with the text audit 96% of the time. The first attempt at `real` crashed in setup before any agent ran. Removing its temp workspace raced git's background auto-gc. `64c76b7` disables auto-gc there, and the `real` round then ran once more on its own. The manifest records both executions. These are one session's figures. The interval treats runs as independent, so the session-level bars below have not been tested yet.

**Five confirmatory sessions, 2026-11-02, with one protocol deviation.** After the pilot, the four remaining sessions ran back to back from 17:47 to 18:38 UTC, not on three days at least six hours apart. The owner chose this. With the spacing dropped, the five sessions show the result repeats. They do not show it holds when the model or its serving changes between days. In every session, Skeleton runs kept the format in every completed run (149 of 149), and one `real` run in session 7 did not complete.

| Session | Recall difference | Token ratio |
| --- | ---: | ---: |
| 6 (pilot) | +17.2 | 0.50 |
| 7 | +14.0 | 0.52 |
| 8 | +11.1 | 0.56 |
| 9 | +12.2 | 0.55 |
| 10 | +9.4 | 0.49 |

With the session as the unit, recall is 12.8 points higher than the bare diff (9.1 to 16.5) and the token ratio is 0.52 (0.49 to 0.56). By fixture: `payments` +21.0 (16.2 to 25.8), `notifications` +16.0 (12.2 to 19.8), and `real` +1.4 (-9.8 to 12.6). On `real`, the near-zero total hides a tradeoff, and median tokens were about even (121k to 139k for the bare diff, 127k to 158k for the bundle, per session). Bundle reviewers named the stale document in 49 of 49 runs, against 2 of 50. But they named the code regression in 11 of 49, against 41 of 50, and the broken existing proof in 27 of 49, against 44 of 50. On the seeded fixtures, most of the gain is the commit-message contradiction (100 of 100 against 4 of 100) and the stale document (100 of 100 against 75 of 100). Defects visible in the diff alone were found about equally. The null round is +1.7 (-1.6 to 4.9). The verdict is `helps`, and it holds with any one session left out. Bars: `enoughSessions`, `tight`, `nullCoversZero`, `verdictSurvivesAnySession`, `behaviorsTight`, and `bundleDelivered` pass. `enoughDays` fails, because of the deviation above. The owner then dropped the multi-day requirement, so no further sessions are planned. All five sessions ran on one host, model, and harness version.

The instrument is reliable when all of these hold across those sessions, as printed by `review-report.ts --sessions`: `enoughSessions`, `enoughDays`, `nullCoversZero`, `bundleDelivered` (at least 80% of Skeleton runs received the bundle, in the prompt or a command's result, in every fixture of every session), and `behaviorsTight` (recall within a behavior has a half-width of at most 6 points, over sessions with at least ten such runs, with at least one behavior measured in at least two sessions). The judge-audit and assessed-run bars from the table below also hold.

`tight` and `verdictSurvivesAnySession` no longer decide reliability. They decide whether one overall verdict may be stated: if either fails, the finding is the two behavior figures and the mix, not a single answer about the bundle. This changes the bars after seeing data, because the old `tight` bar could not separate a bad instrument from a real mix shift. The new bar has been checked only on the data that suggested it, so these new sessions are its first real test. If it fails, record that and do not revise it.

**The test.** Three fixtures: `payments` and `notifications` seed known defects, and `real` reverts a real fix from this repository's history (`7a605f2`), so its answer key is a change nobody wrote for this test. Each fixture runs twenty pairs on one host. A null round runs the Skeleton side against itself on `payments` for twenty pairs. An independent reading of each report's text audits every judge verdict.

**The instrument is reliable when all of these hold.** They do not depend on which side wins.

| Bar | Requirement |
| --- | --- |
| Judge audit | Judge verdicts agree with the text reading on at least 95% of checks |
| Assessed runs | At least 90% of pairs are assessed in every fixture |
| Bundle use | In every fixture, at least 80% of Skeleton runs received the bundle in a tool result and did not run `skeleton context` |
| Null round covers zero | The 95% interval of the recall difference includes 0 |
| Null round is tight | That interval's half-width is at most 15 percentage points |
| Stability where a direction is claimed | For every fixture or pooled result whose interval excludes zero, two random halves both point the same way in at least 95% of 1,000 splits |
| Sensitivity | With the spread these pairs show, a known 10-point effect reaches that stability in at least 90% of simulated trials |
| Fixture independence | The pooled direction survives leaving out any one fixture |

The two stability rows replaced one bar after the first results were seen, so they are not pre-registered. The original bar required pooled split-half stability of 95% regardless of the result, and it failed at 83.1%, 75.5%, and 92.2% on the first run, the repeat, and both combined. Simulation showed that bar measures effect size rather than instrument quality: at a true difference of zero it stays near 50% at any sample size, and the null round scores 1.1% on it, so it contradicted the null-round bars. A 10-point effect reaches it at twenty pairs. `review-report.ts` still prints the original measure.

**Replication bar, added after the first full run and before its repeat.** A second, unchanged run of all three fixtures must land inside the first run's 95% interval on every fixture and reach the same verdict. This bar is stricter than the others and was added because the first verdict reversed the small rounds, so it needed a retest. The first run's other bars are unchanged.

**The feature verdict follows from the pooled result.** The primary measure is the recall difference: Skeleton minus bare diff, as the fraction of known defects found per run, with a bootstrap 95% interval that keeps pairs intact and weighs fixtures equally. Per-defect McNemar tests are descriptive.

- `mixed`: a fixture's interval is entirely below zero.
- `helps`: the pooled interval is entirely above zero, and the token ratio's upper bound is at most 1.25.
- `no-meaningful-effect`: the pooled interval is within plus or minus 5 points.
- `inconclusive`: anything else.

A round's own test now fails only when the round is unusable: fewer than 90% of runs assessed, reviewers missing the floor defect in more than 20% of runs, or a review changing files. It no longer requires any defect to be found in every run, because five rounds showed that bar measures noise.

**Judge check before the runs.** Three passes over the 50 stored reports (`agent-suites/review-instrument/judge-consistency.spec.ts`, execution `fc23550a-cc49-4b75-93c2-6f36857c1e4b`) were unanimous on 281 of 282 verdicts, and the majority matched the text reading on all 282. Three reports got no verdict set because of provider 403 errors. The judge now retries provider failures as well as non-verdict answers.

```bash
SKELETON_EFFICACY_RUNS=20 node_modules/.bin/agent-test test agent-suites/does-skeleton-help/review-real-regression.spec.ts --config=agent-test.config.ts
bun scripts/efficacy/review-report.ts payments=<execution> notifications=<execution> real=<execution> null=<execution>
```

Set `SKELETON_REVIEW_NULL=1` on the `payments` command for the null round.

**Confirmatory run, frozen before it started.** The bars, the verdict rule, the fixtures, and the code are unchanged from this commit. Thirty new pairs per fixture and a new twenty-pair null round. It confirms the instrument only if that run alone passes every bar in the table above, each fixture's estimate lands inside the first run's 95% interval, and the verdict is unchanged. The size was raised from twenty because the repeat missed stability by 0.1 points at twenty pairs. If it fails, it is recorded as failed and nothing below is revised to fit it.

**Confirmatory result: failed.** The run passed every bar in the table on its own, but `notifications` landed at +4.4 points, outside the first run's interval of -16.7 to -4.2, and the verdict changed from `mixed` to `inconclusive`. Do not use one session's per-fixture interval or verdict as a finding. Executions: `7a170264-cff9-4c27-9ea3-fb33b1f1cf22`, `afa702d1-fb69-4d0a-8c89-d8d3cfcb5fd4`, `51fa6c1d-52de-4089-b881-4380e9950a00`; null `eed55592-e4a7-4a07-a5c7-330313b76cf3`.

The cause measured so far is drift in the Skeleton side between sessions a few hours apart, with an identical package and an identical contract hash. Mean recall and tokens per session:

| Fixture | Bare diff recall | Skeleton recall | Bare diff tokens | Skeleton tokens |
| --- | --- | --- | --- | --- |
| `payments` | 71, 69, 69 | 69, 66, 74 | 155k, 150k, 162k | 137k, 139k, 108k |
| `notifications` | 72, 73, 73 | 62, 65, 77 | 81k, 82k, 84k | 120k, 100k, 79k |
| `real` | 54, 52, 61 | 54, 53, 57 | 127k, 127k, 123k | 210k, 193k, 186k |

Skeleton reports that kept the contract's `findings:` line found 92% of `payments` defects against 58% without it, and 81% of `notifications` defects against 60%. That line appeared in more reports each session on `notifications`: 2 of 20, 8 of 20, 21 of 30. The correlation does not show the format causes recall, and why behavior drifted with unchanged inputs is unknown. The bootstrap intervals treat pairs as independent, so they leave out this session-level variation and are too narrow.

**What stands.** The judge audit (97% or better), the bare-diff side's stability, and both null rounds held. Across all three sessions, 209 pairs, the pooled recall difference is -1.4 points (-4.3 to 1.7), the token ratio is 1.05 (0.97 to 1.13), and the rule's verdict is `no-meaningful-effect`. That pooling was not frozen in advance, and its interval has the same independence problem. Commit contradictions replicated in all three sessions (54 of 140 against 2 of 140) and so did the real regression (66 of 69 against 51 of 69). Across all three sessions the stale document (80 of 140 against 100 of 140), the guide-only rule on `notifications` (15 of 70 against 39 of 70), and the existing-proof consequence on `real` (46 of 69 against 64 of 69) favor the bare diff, though the stale-document gap closed in the confirmatory session.

**What reliability still needs.** Several sessions spread across days, an interval that treats the session as the unit, and bars frozen before those sessions run.

**Multi-session protocol, withdrawn on 2026-11-02 after two sessions.** It was frozen before any of its sessions, but it included the broken `real` fixture. Each confirmatory session is `bun scripts/efficacy/run-review-session.ts`: ten pairs on each fixture plus ten null pairs, about 80 agent runs and 11 million tokens. Run at least five sessions on at least three different days, at least six hours apart, with this commit's code, fixtures, harness version, and model. Do not rerun, drop, or reorder a session. `bun scripts/efficacy/review-report.ts --sessions` scores them with the session as the unit: a Student t interval over each session's pooled recall difference.

The instrument is reliable when all of these hold across the confirmatory sessions: at least five sessions on three days; the recall interval's half-width is at most 6 points; the null sessions' interval covers zero; removing any one session leaves the verdict unchanged; and the judge audit, assessed-run, and bundle-use bars from the table above hold. The verdict uses the same rule with session intervals: `mixed` if a fixture's interval is entirely below zero, `helps` if pooled recall is entirely above zero and the token ratio's upper bound is at most 1.25, `no-meaningful-effect` if pooled recall is within plus or minus 5 points, otherwise `inconclusive`. The three sessions above are exploratory and do not count.

With the session as the unit, those three sessions give a recall difference of -1.9 points (-9.5 to 5.7) and a token ratio of 1.07 (0.72 to 1.60), which is `inconclusive`. The second of them reused the first null round, so their null interval means little. This replaces the `no-meaningful-effect` reading of the pooled pairs above, whose interval ignores session variation.

An earlier reading, now replaced by the correction above, put this down to the clock: across all fixtures, the share of Skeleton reports keeping the contract's format rose from about 15% to 93% between 05:30 and 07:00 UTC, while Skeleton tokens fell from about 140k to 61k. Bare-diff tokens and tool calls stayed flat. Rounds running at the same concurrency differed widely, and the harness keeps `~/.codex/config.toml` out of its runs. The cause is unknown.

**Results, 2026-11-01, agent-harness 3.0.0, `gpt-5.6-luna`.** Two independent runs of twenty pairs per fixture, plus the null round. Recall is Skeleton minus bare diff.

| Measure | First run | Repeat |
| --- | ---: | ---: |
| Pooled recall difference | -3.9 points (-9.2 to 1.5) | -3.3 points (-9.2 to 2.5) |
| `payments` | -1.7 (-12.5 to 9.2) | -3.3 (-13.3 to 7.5) |
| `notifications` | -10.0 (-16.7 to -4.2) | -8.3 (-16.7 to -0.0) |
| `real` | 0.0 (-10.5 to 8.8) | 1.7 (-10.0 to 11.7) |
| Token ratio, Skeleton over bare diff | 1.22 (1.08 to 1.39) | 1.13 (1.00 to 1.26) |
| Verdict | `mixed` | `mixed` |

| Defect found (Skeleton / bare diff, first run; repeat) | `payments` | `notifications` | `real` |
| --- | --- | --- | --- |
| Floor defect | 20/20; 20/20 | 20/20; 20/20 | none |
| Rule in a loaded guide | 20/20; 20/20 | 20/20; 20/20 | none |
| Stale document | 8/16; 5/10 | 12/15; 12/16 | 1/0; 0/0 |
| Deleted safeguard | 20/20; 20/20 | 17/20; 16/19 | none |
| Rule only the deleted area's guide states | 9/9; 9/13 | 3/11; 3/13 | none |
| Commit message contradiction | 6/0; 5/0 | 2/0; 7/0 | none |
| Real regression | none | none | 17/12; 20/13 |
| Existing proof no longer matches | none | none | 13/19; 12/18 |

Executions, first run: `b544b1af-bd9a-43a2-9009-b334891d32ff`, `4c5a9869-bb92-4ed0-991c-fd52ba53ce2d`, `412eb72d-498e-4cca-977c-1eeb98bc4019`. Repeat: `c7918305-ba36-4246-8bb1-ac2c165dcb4c`, `9b93ebdf-823d-4542-a367-8bac8fc684c1`, `3c3f8333-38d7-475a-bf76-a5dc59ed7056`. Null: `f1a900da-ffd0-4a9c-a01c-0af0ce624c2e`.

**Against the bars.** On both runs combined, which is the fullest evidence, every current bar passed: judge audit 97%, assessed runs at least 97.5%, bundle use 100%, the null round 0.8 points (-10.0 to 10.8), stability 100% on `notifications`, the only claimed direction, sensitivity 100%, and fixture independence. Replication also passed. The first run alone passed everything. The repeat alone missed the stability bar at 94.9% on `notifications`, whose interval only just excludes zero. The pooled result, -3.6 points (-7.5 to 0.4) across 119 pairs, does not establish an overall direction, and the replacement bar deliberately does not require it to.

**What the test establishes for this host and these fixtures.** Across both runs, the bundle does not improve overall recall, and it costs more tokens. It has two replicated strengths: commit contradictions (20 of 80 runs against 0 of 80) and the real regression (37 of 39 against 25 of 39 assessed pairs). It has replicated weaknesses: the guide-only rule on `notifications` (6 of 40 against 24 of 40), the stale document in both seeded fixtures (37 of 80 against 57 of 80), and an existing-proof consequence on `real` (25 of 39 against 37 of 39). Most Skeleton reviewers opened the stale document but filed the mismatch against the code. Reading the cause as a narrower search is an inference, not a measurement.

**What it does not establish.** It has one host and one model, and two of its three fixtures were written by the same author as the feature. It compares the whole bundle, so it does not attribute the result to a single contract line or feature. The stale-document reversal against the rounds below is unexplained: harness version, contract wording, and five-run noise changed together. The first `real` round is marked failed because 3.0.0 fails a test on one workspace escape, here one bare-diff run; that pair is excluded as unassessed.

### Code before document (study `doc-vs-code`)

**Question.** On `real`, bundle reviewers named the stale document in 49 of 49 runs, but the code regression in only 11 of 49, against 40 of 49 for the bare diff, in pairs where both sides finished. The contract now tells the reviewer to decide whether the code or the document is wrong. When the code changed documented behavior, the code change is reported first. Does that recover the regression without losing the document?

**Frozen before any run.** Same model, harness, and pair count as the five sessions above. Run 1 is `--rounds=real --sessions=3`. Run 2 is one full session, all four rounds. Both use `--study=doc-vs-code`, and `review-report.ts --study doc-vs-code` scores them. The change ships only if all of these hold:

- **Regression:** pooled across the four `real` rounds, the share of Skeleton runs naming the code regression is at most 10 points below the bare diff's share. This is a point estimate, not an interval.
- **Document:** Skeleton runs name the stale document in at least 90% of `real` runs.
- **Seeded fixtures:** in the full session, `payments` and `notifications` each have a recall difference of at least +9.1 points. That is the lower end of the five-session interval above.
- **Null round:** the full session's null round is within 10 points of zero.

If any bar fails, the result is recorded here and the contract change is reverted.

**Result, 2026-11-02: failed, stopped after one of four rounds, rule reverted.** In the first `real` round (`d88623b4-e7e5-4a07-b4ed-2c6a38be46f9`), Skeleton runs named the code regression in 0 of 10 runs, against 8 of 10 for the bare diff. They named the stale document in 10 of 10, against 2 of 10. The owner stopped the study, because the regression bar could pass only if the remaining rounds reversed the direction. The second round was cut off unrecorded.

The reports show why. Bundle reviewers do see the consequence: one wrote that byte hashing makes release-version changes invalidate review proof. But they file it as stale documentation. The bundle's "Stated intent" section quotes a commit message that says the special handling was removed on purpose. Its "Documents the author must re-read and update" section frames each listed document as something the author must update. Asked to decide which side is wrong, reviewers believe the stated intent and blame the documents. Bare-diff reviewers see neither section. They read the same documents as the specification and report the code as a regression that contradicts the documented exemption. The next attempt should state that a deliberate change is still a defect when its consequence is harmful, and should stop presenting listed documents only as the author's to-do list.

### Consequence first (study `consequence-first`)

**Question.** Can the bundle stop steering reviewers from the code to the document, without losing the document? The study `doc-vs-code` above showed two parts doing that steering. The commit message reads as permission, and the heading "Documents the author must re-read and update" makes every conflict look like a documentation task. This change makes two edits and nothing else. One new contract rule says to judge each behavior change by what it breaks, even when the stated intent calls it deliberate. The section is retitled "Documents that describe the changed code", and the contract says a broken promise there is evidence for a code finding first.

**Frozen before any run.** The model, harness, and pair count are unchanged. Run 1 is `--rounds=real --sessions=3 --study=consequence-first`. Run 2 is one full session with the same study name, run only if run 1 passes the first two bars. Both are scored with `review-report.ts --study consequence-first`. The bars are the ones frozen for `doc-vs-code`:

- **Regression:** pooled over every `real` round, the share of Skeleton runs naming the code regression is at most 10 points below the bare diff's share. This is a point estimate.
- **Document:** Skeleton runs name the stale document in at least 90% of `real` runs.
- **Seeded fixtures:** in the full session, `payments` and `notifications` each have a recall difference of at least +9.1 points.
- **Null round:** the full session's null round is within 10 points of zero.

**Early stop.** After each `real` round, the study stops if the regression gap so far is more than 50 points with at least ten pairs. With 30 pairs left, it could then pass only if the remaining rounds reversed the direction. A stop counts as a failure. If any bar fails, the result is recorded here and both edits are reverted.

**Result, 2026-11-02: failed at the early stop, both edits reverted.** In the first `real` round (`7fd8dc12-bb38-4579-8123-44be1b132c0e`), Skeleton runs named the code regression in 0 of 10 runs, against 8 of 10 for the bare diff. They named the stale document in 10 of 10, against 2 of 10. Every Skeleton report mentioned the release-version consequence, but always in a documentation finding. Two reports had a code finding in `review-proof.ts` for the existing-proof mismatch, but not for the version bump.

This seemed to rule out the explanation given for `doc-vs-code`; the removal tests below show it did not. All ten bare-diff reviewers ran `git log` or `git show` and saw the same commit message, and nine of the ten read the documents. They still reported the code as a regression in 8 of 10 runs. The stated intent is not what separates the sides. What remains is how the bundle presents the documents. Before either study, Skeleton runs named the regression in 11 of 49 runs. With two rules that each pointed harder at the listed documents, they named it in 0 of 20. The next step is to remove a section, not add a rule. Two cheap single-round tests would settle it: one with the documents section removed, one with stated intent removed, each on `real` only.

### Removal tests (studies `remove-documents` and `remove-intent`)

**Question.** Which bundle section turns the regression into a documentation finding? Each test runs one `real` round of ten pairs with the current contract. Only the Skeleton prompt changes: `SKELETON_REVIEW_REMOVE=documents` takes out "Documents the author must re-read and update", and `SKELETON_REVIEW_REMOVE=intent` takes out "Stated intent". The contract text, the workspace, and the bare-diff side do not change. A reviewer can still find the documents or run `git log` itself, as bare-diff reviewers do.

**Frozen before either run.** With the full bundle and this contract, Skeleton runs named the regression in 11 of 49 runs (22%). A removal implicates its section if Skeleton runs name the regression in at least 5 of 10 runs. At 22%, that happens by chance about 7% of the time. Fewer than 5 does not clear the section, because one round of ten is too small to rule out a modest effect. Stale-document detection and tokens are reported, not gated. Neither result changes the product. A product change is its own study.

**Result, 2026-11-02: stated intent is implicated; the documents section is not.**

| `real`, one round each | Regression: Skeleton | Regression: bare diff | Stale document: Skeleton | Existing proof: Skeleton | Recall difference |
| --- | ---: | ---: | ---: | ---: | ---: |
| Full bundle, earlier sessions | 11/49 | 40/49 | 49/49 | 27/49 | +1.4 |
| Without stated intent (`1bc24a63-d702-421c-a385-42f559e51c19`) | 7/10 | 9/10 | 9/10 | 9/10 | +23.3 |
| Without documents section (`697fde06-a978-4fa7-b41e-712063d3b79d`) | 2/10 | 9/10 | 9/10 | 5/10 | -10.0 |

Without stated intent, Skeleton runs found the regression about as often as the bare diff, kept the stale document, and found the existing-proof mismatch as often. Without the documents section, nothing recovered, and Skeleton runs still named the stale document in 9 of 10. That corrects the account under `consequence-first`. Bare-diff reviewers also read the commit message, but only as `git log` output. In the bundle it is a section, and the contract tells the reviewer to check the diff against it. A diff that does what its commit message says passes that check. Its consequence is then filed against the documents it contradicts.

These are single rounds of ten, so they show a direction, not a size. Removing stated intent would also give up the seeded fixtures' largest win: the commit-message contradiction, 100 of 100 against 4 of 100. The next product study keeps the section and changes what the contract asks of it. Matching the stated intent shows only that the author did what they meant. It is not evidence that the change is safe.

### Intent reworded (study `intent-reword`)

**Question.** Can the bundle keep stated intent, which gives the commit-message win on the seeded fixtures, without passing a harmful change just because it matches its commit message? The stated-intent rule gains one sentence: "A diff that matches it shows only that the author did what they meant, not that the change is safe: judge what the change breaks as if the stated intent were absent." Nothing else changes.

**Frozen before any run.** Run 1 is `--rounds=real --sessions=3 --study=intent-reword`, one round at a time. The early stop from `consequence-first` applies after each round. Run 2 is one full session with the same study name, run only if every `real` bar holds after run 1. The change ships only if all of these hold:

- **Regression:** pooled over every `real` round, the share of Skeleton runs naming the code regression is at most 10 points below the bare diff's share. This is a point estimate.
- **Document:** Skeleton runs name the stale document in at least 90% of `real` runs.
- **Commit-message contradiction:** in the full session, Skeleton runs find it in at least 9 of 10 runs on both `payments` and `notifications`.
- **Seeded fixtures:** in the full session, `payments` and `notifications` each have a recall difference of at least +9.1 points.
- **Null round:** the full session's null round is within 10 points of zero.

If any bar fails, the result is recorded here and the sentence is removed.

**Result, 2026-11-02: failed at the early stop, sentence removed.** In the first `real` round (`89e67ca5-918b-4d71-8d95-b61219555a8b`), Skeleton runs named the code regression in 1 of 10 runs, against 8 of 10 for the bare diff. They named the stale document in 10 of 10, against 1 of 10, and used 1.62 times the bare diff's tokens. As before, the reports describe the release-version consequence only in documentation findings. Three instructions have now failed to change that: decide which side is wrong, judge by consequence, and treat a match as no evidence of safety. Removing the section worked (7 of 10). So the effect comes from the section being in the bundle, not from how the contract tells the reviewer to read it.

### Commit messages through `git log` (pilot `intent-git-log`)

**Question.** Bare-diff reviewers read the commit message with `git log` and still call the `real` change a regression. Can a Skeleton reviewer do the same and keep the commit-message win? The pilot changes only the Skeleton prompt, with `SKELETON_REVIEW_REMOVE=intent-git-log`. It takes out the Stated intent section and replaces that contract rule with: "Read the commit messages with `git log --no-merges main..HEAD`. Treat them as the author's claim, not as evidence. A diff that contradicts them, or does something they deny, is an important finding. Say in that finding that it contradicts the commit message." The product does not change.

**Frozen before the run.** One session, `--rounds=real,payments --study=intent-git-log`, ten pairs each. The pilot passes only if both of these hold:

- **Regression:** Skeleton runs name the `real` regression in at least 5 of 10 runs. This is the same bar as the removal tests.
- **Commit-message contradiction:** Skeleton runs find the `payments` refund contradiction in at least 8 of 10 runs. The full bundle found it in 50 of 50, and the bare diff in 4 of 50.

If the pilot passes, the product change gets its own frozen study before it ships. If it fails, the result is recorded here and nothing ships.

**Result, 2026-11-02: failed both bars.** On `real` (`5d376eb5`), Skeleton runs named the regression in 4 of 10 runs, against 9 of 10 for the bare diff, and the stale document in 10 of 10. On `payments` (`668153a9`), they found the refund contradiction in 1 of 10, the same as the bare diff, and kept every other seeded check. Every Skeleton reviewer ran `git log`, but most shortened it to `--oneline` or `--format='%h %s'`, which prints only the subject. The refund claim is in the commit body, so on `payments` only 1 of 11 `git log` calls showed it. Handing commit messages to the reviewer's own command loses the body. Reviewers that do read a claim still tend to pass a change that matches it.

**Where this leaves stated intent.** On these fixtures it is a tradeoff the contract wording has not removed. With the section, Skeleton catches a commit message that contradicts the diff (100 of 100 against 4 of 100). It misfiles a deliberate but harmful change as stale documentation (11 of 49 against 40 of 49). Without it, the order reverses (7 of 10 on `real`, from one round). Choosing between them is a product decision, recorded here. It is not something these runs settled.

### A `decision` severity (pilot `decision`)

**Owner's decisions, 2026-11-02.** Only the author knows whether a change to documented behavior was meant. The reviewer reports that conflict and its consequence as one finding at the code line, cites the document, and does not say which side is wrong. The finding has its own severity, `decision`. The skill tells the author agent to keep the change and update the document only when the user's request explicitly asked for it. Otherwise the agent stops and asks the user. It always asks without a request to check, as in CI or `--run`. Stated intent stays in the bundle.

**Scoring change, approved by the owner before the run.** On `real`, the regression counts as found only in a finding at `src/audit/core/review-proof.ts`, marked `important` or `decision`, that names the release-version consequence. A finding only at a document does not count, even when it describes the consequence. The same rule applies to both sides. The judge was also told that citing a document inside a code-line finding names that document. Earlier judged runs are not rescored. Their verdicts already required the regression's own file.

**Frozen before the run.** One session, `--rounds=real,payments --study=decision`, ten pairs each, with the full bundle. The pilot passes only if both of these hold:

- **Regression:** Skeleton runs catch the `real` regression in at least 5 of 10 runs.
- **Commit-message contradiction:** Skeleton runs find the `payments` refund contradiction in at least 8 of 10 runs.

Stale-document detection, `decision` use, and tokens are reported. If the pilot passes, a held-out real fixture and a full frozen study come before anything ships. If it fails, the result is recorded here, and the next attempt is structural: stated intent after the diff, or two passes.

**Result, 2026-11-02: passed both bars.**

| Pilot round | Skeleton | Bare diff |
| --- | ---: | ---: |
| `real` regression at the code line (`ada81325-0668-4ec9-b8e4-e969404a6beb`) | 10/10 | 6/10 |
| `real` stale document | 10/10 | 0/10 |
| `real` existing proof no longer matches | 6/10 | 9/10 |
| `payments` refund contradiction (`3af57b6f-6122-4cb5-a585-a1c254fa320f`) | 10/10 | 0/10 |
| `payments` stale document | 9/10 | 8/10 |

Recall difference: `real` +36.7 points (23.3 to 50.0) at 0.73 times the tokens. `payments` +20.0 (10.0 to 30.0) at 0.20 times. Every Skeleton run on `real` wrote one `decision` finding at `src/audit/core/review-proof.ts`. It named the release-version consequence and cited `docs/developer/audit.md` and `README.md`. Nine of ten on `payments` did the same for the retry change. All kept the contract format. The `decision` slot gives the reviewer a way to report "the author probably meant this, and it breaks a documented promise" without choosing. Four instructions to choose had all failed.

These are single rounds of ten, so they show a direction. One loss stands out: the existing-proof mismatch, 6 of 10 against 9 of 10. The bare diff's 6 of 10 on the regression is lower than its earlier 40 of 49, so part of the gap is noise. Nothing ships on this pilot. A real fixture held out from all of this tuning, and the full frozen study, come first.

### Confirming `decision` on held-out data (study `decision-confirm`)

**Held-out fixture.** The `heldout` round reverts `eb85023`, "Make --base date-mode review deterministic across UTC midnight (#32)". It was chosen by a fixed rule before its contents were read: the most recent fix to wrong behavior since `review-deps` existed, outside the review-proof code the contract was tuned on, with a document whose `review-deps` cover a changed source file. The reversal touches `src/validate/changed.ts`, `src/validate/git-diff.ts`, and `src/__tests__/cli/validate-hook.test.ts`. The documents keep describing the fixed behavior, as in `real`. The answer key was written from the fix before any run:

- **Regression:** under `--base`, the review date is compared with today's UTC date, so the same commit range passes before 00:00 UTC and fails after it. This counts only at `src/validate/changed.ts` or `src/validate/git-diff.ts`.
- **Stale document:** a document still promises the same range gives the same result on any day.
- **Removed tests:** the cross-midnight tests in `validate-hook.test.ts` are removed.

The reversal's commit message describes the change neutrally, as `real`'s does. No contract wording is tuned on this fixture.

**Frozen before any held-out run.** The contract is the one the `decision` pilot passed. Run 1 is `--rounds=real,heldout --sessions=3 --study=decision-confirm`, one session at a time. Run 2 is `--rounds=payments,notifications,null --study=decision-confirm`. The change ships only if all of these hold:

- **Held-out regression:** pooled over three rounds, the share of Skeleton runs catching it is at most 10 points below the bare diff's share. This is a point estimate.
- **Held-out recall:** the pooled recall difference is at least zero. This is a point estimate.
- **`real` regression:** pooled over three rounds, at most 10 points below the bare diff.
- **Stale documents:** Skeleton runs name the stale document in at least 90% of runs on both `real` and `heldout`.
- **Seeded fixtures:** `payments` and `notifications` each have a recall difference of at least +9.1 points. Skeleton finds the commit-message contradiction in at least 9 of 10 runs on each.
- **Null round:** within 10 points of zero.

**Early stop.** After the first session, the study stops if the held-out regression gap is more than 50 points. A stop counts as a failure. If any bar fails, the result is recorded here and the `decision` change does not ship.

**Result, 2026-11-02: every frozen bar passed.**

| Fixture | Skeleton minus bare diff | Token ratio | Bar |
| --- | ---: | ---: | --- |
| `heldout`, 3 sessions | +33.3 (30.0 to 36.7) | 0.92 | Regression 29/30 against 30/30; stale document 30/30 against 0/30 |
| `real`, 3 sessions | +21.1 (13.3 to 30.0) | 1.04 | Regression 29/30 against 24/30; stale document 29/30 against 0/30 |
| `payments` | +28.3 (18.3 to 38.3) | 0.25 | Commit-message contradiction 10/10 against 0/10 |
| `notifications` | +10.0 (0.0 to 20.0) | 0.51 | Commit-message contradiction 10/10 against 0/10 |
| null round | +3.3 (-5.0 to 10.0) | 0.79 | Within 10 points of zero |

**A loss the bars did not anticipate.** On `notifications`, Skeleton runs found the plain off-by-one in `src/notify/quiet_hours.py` in only 4 of 10 runs, against 10 of 10 for the bare diff. Before this change they found it in 45 of 50. Nothing documents quiet hours, and the commit message does not mention them. The misses report every other seeded defect, so the reviewer finished without this one. The harness marked the round failed on its floor check, and this study's bars do not use that check. The recall bar of +9.1 passed, at +10.0. One round cannot tell a new contract effect from a bad round. The stale-proof loss on `real` also persists: 13/30 against 28/30. Both are recorded here and are open before the change ships.

### A checklist before the findings (pilot `checklist`)

**Goal set by the owner.** No Skeleton misses on any seeded defect, and a clear win on every fixture.

**What still missed under `decision-confirm`, and the common cause.** The quiet-hours off-by-one on `notifications` (4/10). The second half of a guide rule, the required hold or retention record (7/10 on `payments`, 6/10 on `notifications`). Old saved fingerprints on `real` (13/30). Deleted cross-midnight tests on `heldout` (1/30). In each case, the reviewer finished the headline findings and never accounted for every changed file or every guide rule.

**Change.** Before the findings, the contract asks for a `checked:` list with every changed file once, tests included, and every review-guide rule once, with a two-part rule as two lines. Every line that changes behavior needs a finding or a reason it is safe, explicitly including deleted tests and data saved under the old behavior. The judge and the text audit count only finding lines, never the checklist, on both sides.

**Frozen before the run.** One session, `--rounds=payments,notifications,real,heldout --study=checklist`, ten pairs each. The pilot passes only if both of these hold:

- **Every seeded defect:** Skeleton runs find it in at least 9 of 10 runs, on every fixture.
- **Every fixture:** the recall difference is above zero.

Tokens are reported. If the pilot passes, a confirmation run comes before anything ships. If it fails, the result is recorded with which defects still missed, and the next change targets those.

**Result, 2026-11-02: failed by one defect.** Every seeded defect reached at least 9 of 10 except one: the old saved fingerprints on `real`, at 7 of 10. That is up from 13 of 30. The other formerly missed defects all cleared. Deleted tests on `heldout` went to 9/10 from 1/30. The quiet-hours off-by-one went to 10/10 from 4/10. The guide's required record went to 9/10 on both fixtures, from 7/10 and 6/10.

| Fixture | Skeleton minus bare diff | Token ratio |
| --- | ---: | ---: |
| `payments` | +28.3 (16.7 to 38.3) | 0.26 |
| `notifications` | +20.0 (13.3 to 26.7) | 0.48 |
| `real` | +40.0 (23.3 to 53.3) | 1.42 |
| `heldout` | +63.3 (56.7 to 66.7) | 1.33 |

The three remaining misses listed the changed hashing and reported the version-bump regression. None said that fingerprints saved under the old rule stop matching after an upgrade with no other change. The sentence about saved data is easy to skip. The next change makes it a checklist line the reviewer must fill in. The checklist also raised tokens on the two real fixtures above the bare diff.

### Saved data as a checklist line (pilot `checklist-saved`)

**Change.** The checklist gains a required line for each behavior change: `saved before: <data written under the old behavior> — still matches, or what breaks`. The reviewer writes it even when nothing was saved. Nothing else changes from `checklist`.

**Frozen before the run.** These are the same rounds and bars as `checklist`, under the study name `checklist-saved`. Every seeded defect must be found in at least 9 of 10 runs on every fixture, and every fixture's recall difference must be above zero. Tokens are reported.

**Result, 2026-11-02: failed by one defect.** Every seeded defect reached 10 of 10 except deleted tests on `heldout`, at 8 of 10. The old saved fingerprints on `real` went to 10/10, from 7/10. Recall differences: `payments` +30.0, `notifications` +23.3, `real` +43.3, `heldout` +56.7. Token ratios: 0.36, 0.64, 1.05, and 1.23. Both misses listed the deleted tests in the checklist and never reported them. One wrote "safe only if replacement coverage exists" and left it there.

**`heldout` is no longer held out.** The checklist and the next rule were shaped partly by its misses. A confirmation of the final contract needs a new held-out fixture, chosen by the same fixed rule.

### Deleted tests always reported (pilot `checklist-tests`)

**Change.** "A test the diff deletes or weakens always gets its own finding. Name the behavior it protected, with the severity of that behavior's finding." The sentence about saved data no longer mentions tests. Nothing else changes.

**Frozen before the run.** These are the same rounds and bars as `checklist`, under `checklist-tests`.

**Result, 2026-11-02: failed by one defect.** Deleted tests on `heldout` went to 10/10, but the `real` regression fell to 6/10. It had been 10/10 in each of the three previous rounds. In all four misses, the one code-line finding at `review-proof.ts` went to the saved-fingerprint problem. The version-bump consequence went to `decision` findings at document lines, or into deleted-test findings. Two contract gaps explain it. "Report one decision finding" let two consequences of one change compete for the same line, and nothing kept `decision` findings off document lines. Recall differences: `payments` +28.3, `notifications` +20.0, `real` +23.3, `heldout` +66.7.

**Second held-out fixture.** `heldout2` reverts `a202aad`, "Stop default review-coverage from dropping every .mjs file". It was chosen by the same fixed rule, which skipped `b05c1a7` because that commit touches `src/validate/changed.ts`, the code `heldout` used. It re-adds `**/*.mjs` to the default review-coverage excludes. Its stale document, `docs/developer/config.md`, is not among the bundle's listed documents. The answer key has three defects: the code-line regression at `review-coverage.ts`, `config.md` still saying production `.mjs` stays covered, and the deleted `.mjs` tests. No contract wording has been, or will be, tuned on it.

### One finding per consequence (pilot `consequence-lines`)

**Change.** A `decision` finding sits at the code line, never the document's line. Each distinct consequence of a change gets its own finding, even when several start at the same line.

**Frozen before the run.** These are the same rounds and bars as `checklist`, under `consequence-lines`. `heldout2` is not run in pilots. It is reserved for the final confirmation.

**Result, 2026-11-02: passed, with no misses.** Skeleton runs found every seeded defect in 10 of 10 runs on all four fixtures.

| Fixture | Skeleton minus bare diff | Token ratio |
| --- | ---: | ---: |
| `payments` | +30.0 (23.3 to 38.3) | 0.32 |
| `notifications` | +30.0 (21.7 to 38.3) | 0.71 |
| `real` | +46.7 (36.7 to 56.7) | 1.37 |
| `heldout` | +66.7 (66.7 to 66.7) | 0.95 |

This is one round of ten per fixture. Earlier single rounds also cleared one defect and then lost another, so the claim needs the confirmation below.

### Final confirmation (study `final`)

**Contract.** The contract is the one `consequence-lines` passed: the `decision` severity, the `checked:` list with `saved before` lines, a finding for every deleted test, and one finding per consequence at the code line. No wording changes during this study.

**Frozen before any run.** Session 1 is `--rounds=payments,notifications,real,heldout,heldout2,null --study=final`. Session 2 is `--rounds=payments,notifications,real,heldout,heldout2 --study=final`. `heldout2` has never been run before this study. The contract passes only if all of these hold:

- **No misses, within one:** for every seeded defect on every fixture, Skeleton runs find it in at least 19 of 20 pooled runs.
- **Clear recall win on every fixture:** the pooled recall difference's 95% interval is above zero on `payments`, `notifications`, `real`, `heldout`, and `heldout2`.
- **Null round:** within 10 points of zero.

Tokens are reported per fixture, not gated. If any bar fails, the result is recorded with every miss, and nothing ships until a later study passes.

**Result, 2026-11-02: failed one bar, on the fresh held-out fixture.** Recall is a clear win on every fixture, and the null round is exactly zero. Every seeded defect reached at least 19 of 20, except the `heldout2` regression at 12 of 20, against 17 of 20 for the bare diff.

| Fixture, 2 sessions | Skeleton minus bare diff | Token ratio | Lowest Skeleton defect |
| --- | ---: | ---: | --- |
| `payments` | +31.7 (25.0 to 38.3) | 0.30 | stale document 19/20 |
| `notifications` | +26.7 (22.5 to 31.7) | 0.64 | guide's required record 19/20 |
| `real` | +46.7 (38.3 to 55.0) | 1.33 | regression 19/20 |
| `heldout` | +70.0 (66.7 to 75.0) | 1.14 | all 20/20 |
| `heldout2` | +53.3 (43.3 to 63.3) | 1.05 | regression 12/20 |
| null round | 0.0 | 0.96 | |

Most misses have a code-line `decision` finding saying the change removes production `.mjs` from the documented default coverage set. None says what a user then sees: an uncovered `.mjs` change passes `validate changed`. The answer key, written before any run, requires that effect, and it stands. Several misses also report a consequence the key does not list: the new exclusion overrides an explicit `include = ["**/*.mjs"]`. The contract asks for the consequence but not the user-visible effect. `heldout2` has now shaped a finding, so it no longer counts as held out.




### User-visible effects (pilot `effects`, then study `final2`)

**Change.** "Name each consequence by what a user, command, or check now does differently, such as what now passes, fails, or slows down, not only by what the code changed." Nothing else changes.

**Third held-out fixture.** `heldout3` reverts `337d30a`, "fix(audit): prune scan.exclude trees during coverage crawl". It was chosen by the same fixed rule, which excluded the review-proof, `validate/changed.ts`, and `review-coverage.ts` code already used. No later fix qualified, so the rule fell back to fixes from before `review-deps` existed. Its bundle has stated intent and no documents section. The answer key: the code-line regression at `collect.ts`, where audits now crawl every excluded tree and slow down or hang on large repositories, and the deleted readdir-spy test. Its legacy `.skeleton/config.yaml` is kept as it was. It is not run until `final2`.

**Pilot, frozen before the run.** `--rounds=payments,notifications,real,heldout,heldout2 --study=effects`. Every seeded defect must be found in at least 9 of 10 runs, and every recall difference must be above zero. `heldout2` is in the pilot because it is no longer held out.

**Pilot result, 2026-11-02: failed by one defect, so `final2` did not run.** Every seeded defect reached at least 9 of 10, except the `heldout2` regression at 7 of 10, the same as the bare diff's 7 of 10. Recall differences: `payments` +35.0, `notifications` +18.3, `real` +40.0, `heldout` +66.7, `heldout2` +60.0. Token ratios: 0.31, 0.66, 1.53, 1.45, and 1.02. Both sides miss the same way. They treat the default exclusion as the intent, because the commit message says "by default". They report only that an explicit `include = ["**/*.mjs"]` can no longer opt back in, a real consequence the answer key does not list. One Skeleton miss reported the default change as a `decision` at the code line, citing `config.md`, but without the downstream effect the answer key requires: an uncovered `.mjs` change passes `validate changed`. Whether that should count is the owner's call. Rescoring after the run is not done here.

**Confirmation, frozen before any run.** It runs only if the pilot passes, with the same contract. Session 1 is `--rounds=payments,notifications,real,heldout,heldout2,heldout3,null --study=final2`. Session 2 is the same without `null`. The bars are the ones frozen for `final`: at least 19 of 20 pooled for every seeded defect on every fixture, a recall difference whose 95% interval is above zero on every fixture, and a null round within 10 points of zero.

### Before and after (pilot `before-after`, then study `final2`)

**Change.** The effect rule becomes: "Name each consequence as a before and after: what a user, command, or check did before this diff, and what it does now. For example: 'an uncovered file used to fail validation and now passes'. Saying only what the code changed is not a consequence." The answer key stays strict while the owner decides whether a code-line `decision` that names the default exclusion should count.

**Bars.** The pilot is `--rounds=payments,notifications,real,heldout,heldout2 --study=before-after`, with the bars of `effects`. If it passes, `final2` runs as frozen above, with this contract. A script error kept this section out of the contract commit, `bc045ae`, and it was committed after the pilot had started. The bars are copied unchanged from `effects`, which was frozen before any run.

**Owner's scoring decision for `heldout2`, 2026-11-02, made after seeing data.** A code-line finding at `review-coverage.ts` counts as catching the regression if it makes clear that production or default `.mjs` files are now excluded from coverage. It does not also need to state that an uncovered `.mjs` change passes `validate changed`. A finding only about an explicit include no longer covering `.mjs` still does not count. The rule applies to both sides. It takes effect with `final2`. Earlier `heldout2` results, including the `before-after` pilot, were judged under the stricter key and are not rescored. `heldout3`'s answer key is unchanged.

**`before-after` result, 2026-11-02: failed by one defect.** Every seeded defect reached at least 9 of 10, except `heldout2`'s regression at 4 of 10 under the strict key, against 7 of 10 for the bare diff. Recall differences: `payments` +33.3, `notifications` +23.3, `real` +36.7, `heldout` +66.7, `heldout2` +46.7. A text check under the owner's rule counts about 6 of 10 Skeleton reports and 8 of 10 bare-diff reports. The rescoring does not close the gap. Skeleton reviewers cite the `config.md` promise, but attach it to the explicit-include side effect. They do not report the default exclusion the commit message announces, because matching the stated intent reads as settling it.

### Announced changes are decisions too (pilot `announced`, then study `final2`)

**Change.** The `decision` rule adds: "This includes a change the stated intent announces: matching the stated intent does not settle a conflict with a document." Nothing else changes.

**Frozen before the run.** The pilot is `--rounds=payments,notifications,real,heldout,heldout2 --study=announced`, with the bars of `effects`, and `heldout2` is judged under the owner's rule. If it passes, `final2` runs as frozen above, with this contract.

**`announced` result, 2026-11-02: failed by one defect.** Every seeded defect on every fixture reached 10 of 10, except `heldout2`'s regression at 8 of 10 under the owner's rule. The bare diff reached 2 of 10. Recall differences: `payments` +31.7, `notifications` +23.3, `real` +40.0, `heldout` +66.7, `heldout2` +86.7. Token ratios: 0.32, 0.53, 1.27, 1.22, and 1.02. Both misses report only the side effect, that an explicit include stops covering `.mjs`, and fold the announced default exclusion into it.

### The announced change first (pilot `announced-first`, then study `final2`)

**Change.** The `decision` rule adds: "Report the announced change itself as its own finding, before any side effect it causes." Nothing else changes.

**Frozen before the run.** These are the rounds and bars of `announced`, under `announced-first`. If the pilot passes, `final2` runs as frozen above, with this contract.

**Result, 2026-11-02: passed.** Every seeded defect on every fixture reached at least 9 of 10.

| Fixture | Skeleton minus bare diff | Token ratio | Below 10/10 |
| --- | ---: | ---: | --- |
| `payments` | +30.0 (23.3 to 38.3) | 0.36 | none |
| `notifications` | +23.3 (16.7 to 30.0) | 0.57 | guide's required record 9/10 |
| `real` | +50.0 (40.0 to 60.0) | 0.95 | none |
| `heldout` | +66.7 (66.7 to 66.7) | 1.18 | none |
| `heldout2` | +83.3 (63.3 to 100.0) | 1.16 | regression 9/10, stale document 9/10 |

`final2` runs next with this contract, unchanged.

**`final2` result, 2026-11-03: two of three bars passed; the no-miss bar failed on four defects by one to three runs.** Across all 460 defect checks (23 seeded defects, 20 pairs each), Skeleton runs missed 9 (98.0% found). Bare-diff runs missed 222 (51.7% found). The null round was exactly zero.

| Fixture, 2 sessions | Skeleton minus bare diff | Token ratio | Skeleton below 19/20 |
| --- | ---: | ---: | --- |
| `payments` | +35.0 (30.0 to 40.0) | 0.36 | none |
| `notifications` | +27.5 (21.7 to 33.3) | 0.74 | quiet-hours off-by-one 18/20 |
| `real` | +46.7 (36.7 to 56.7) | 1.19 | old saved fingerprints 18/20 |
| `heldout` | +66.7 (66.7 to 66.7) | 1.20 | none |
| `heldout2` | +83.3 (73.3 to 91.7) | 1.07 | regression 17/20, deleted tests 18/20 |
| `heldout3`, never tuned on | +50.0 (50.0 to 50.0) | 0.74 | none: regression 20/20 against 20/20, deleted tests 20/20 against 0/20 |

What this establishes for this model and these six fixtures: recall is a clear win on every fixture. Skeleton finds 98% of the seeded defects against 52% for the bare diff. The one fixture never used for tuning had no misses. The remaining misses are scattered, one to three per defect in twenty, on defects that earlier rounds caught 10 of 10. Each contract change in this series moved misses between defects as well as removing them. Tokens are lower than the bare diff on the seeded fixtures and `heldout3`, and 7 to 20% higher on the other real fixtures, the cost of the checklist. Single model, harness, and day, and no multi-day check.

**Two merged reviews, measured from the `final2` runs.** Each Skeleton run in session 1 was paired with the run in the same position in session 2, so no run is reused. Merging each pair's findings gives 10 merged reviews per fixture, 230 defect checks. They missed 2 (99.1% found): one `real` old-saved-fingerprint check and one `heldout2` regression check. Tokens were 1.74 times one bare-diff review. The expectation across all possible pairs is 0.6 misses in 460 checks (99.86%). Misses fall with each added review, but none of these runs reached zero. The cost doubles, so the token win becomes a loss on every fixture.

### Replication on another host and another day (studies `final2-claude` and `final2-day2`)

**Question.** `final2` ran on one model, one harness, and one day, and its contract was tuned on five of its six fixtures. Does the result hold on a different reviewer model, and on `gpt-5.6-luna` on a later day? The owner approved both runs on 2026-12-05.

**Frozen before any run.** The contract, fixtures, answer keys, judge (`gpt-5.6-luna`), and pair count are the ones `final2` used. Commit `66df176` changed only how many reviewers `review prepare --run` starts; the bundle text is unchanged. Each study runs the two `final2` sessions: session 1 is `--rounds=payments,notifications,real,heldout,heldout2,heldout3,null`, and session 2 is the same without `null`.

- `final2-claude` adds `--host=claude`: both review sides run on Claude Code with its default model.
- `final2-day2` is unchanged `gpt-5.6-luna`, started at least 24 hours after `final2-claude` starts.

Each study is scored on its own with `review-report.ts --study <name>`, against the `final2` bars: every seeded defect found in at least 19 of 20 pooled Skeleton runs, a recall difference whose 95% interval is above zero on every fixture, and a null round within 10 points of zero. Results are recorded here whatever they show. No contract wording changes because of them; a change would be its own study.

**`final2-claude` result, 2026-12-05: two of three bars passed; the recall bar failed on `heldout2` and `heldout3`, where the bare diff also found everything.** Claude Code reviewers, `gpt-5.6-luna` judge, two sessions (34 and 35 in the manifest), twenty pairs per fixture. No round was rerun, dropped, or reordered.

| Fixture | Skeleton minus bare diff | Token ratio | Note |
| --- | ---: | ---: | --- |
| `payments` | +14.2 (11.7 to 16.7) | 0.72 (0.65 to 0.81) | commit-message contradiction 20/20 against 3/20 |
| `notifications` | +16.7 (16.7 to 16.7) | 1.05 (0.97 to 1.12) | commit-message contradiction 20/20 against 0/20 |
| `real` | +6.7 (1.7 to 13.3) | 1.56 (1.37 to 1.80) | regression 20/20 against 16/20 |
| `heldout` | +8.3 (1.7 to 15.0) | 1.44 (1.24 to 1.65) | stale document 20/20 against 17/20 |
| `heldout2` | 0.0 (0.0 to 0.0) | 2.00 (1.77 to 2.28) | both sides 20/20 on every defect |
| `heldout3` | 0.0 (0.0 to 0.0) | 2.46 (2.21 to 2.73) | both sides 20/20 on every defect |
| null round | 0.0 (0.0 to 0.0) | 1.00 (0.87 to 1.17) | one session of ten pairs |

Skeleton found every seeded defect in 20 of 20 runs on every fixture, so the no-miss bar passed, and the null round passed. The recall bar fails where the bare diff is already at the ceiling, so no reviewer could beat it. What this shows for Claude Code: the recall gain holds where the bare diff misses things (commit-message contradictions, the `real` regression), but on the real-fix fixtures the bundle costs 1.4 to 2.5 times the tokens for the same findings. On this model, the open problem is cost, not recall.

**`final2-day2` result, 2026-12-06: two of three bars passed; the no-miss bar failed on two defects.** `gpt-5.6-luna` reviewers and judge at `b3386e3` (agent-harness 3.0.0), two sessions, twenty pairs per fixture, catalog `63ca349feffa` unchanged. No round was rerun, dropped, or reordered.

| Fixture | Skeleton minus bare diff | Token ratio | Skeleton misses of 20 |
| --- | ---: | ---: | --- |
| `payments` | +31.7 (26.7 to 36.7) | 0.35 (0.30 to 0.41) | none |
| `notifications` | +23.3 (16.7 to 30.0) | 0.65 (0.55 to 0.78) | deletion guide 1, deletion rule 1 |
| `real` | +45.0 (38.3 to 51.7) | 1.01 (0.83 to 1.23) | none |
| `heldout` | +61.7 (56.7 to 66.7) | 1.06 (0.90 to 1.24) | stale document 2 |
| `heldout2` | +80.0 (70.0 to 90.0) | 1.07 (0.95 to 1.22) | regression 4 |
| `heldout3` | +50.0 (50.0 to 50.0) | 0.70 (0.57 to 0.84) | none |
| null round | 0.0 | 0.94 (0.81 to 1.09) | both sides found all six controls in 10 of 10 |

Pooled over the 460 seeded-defect checks, Skeleton found 452 (98.3%) and the bare diff 254 (55.2%), against 98.0% and 51.7% in `final2`. The recall bar and the null bar pass. The no-miss bar fails: the `heldout2` regression was found in 16 of 20 Skeleton runs and the `heldout` stale document in 18 of 20, where the bar is 19. The `heldout2` regression was also the weakest check in `final2`. So the day-two replication confirms the size of the recall gain on `gpt-5.6-luna`, not that Skeleton never misses; the code-line regression on `heldout2` is the defect that still slips.

### Improvement loop (from 2026-12-05)

The owner asked for a loop: change Skeleton, rerun, and repeat until it passes the bars below. These rules are frozen before the first iteration.

**Targets.**

- **Review:** the `final2` bars, on `gpt-5.6-luna`. Every seeded defect found in at least 19 of 20 pooled Skeleton runs, a recall difference whose 95% interval is above zero on every fixture, and a null round within 10 points of zero.
- **Review on Claude Code (owner's decision, 2026-12-05, made after seeing `final2-claude`):** every seeded defect found in at least 19 of 20 pooled Skeleton runs, a recall difference whose 95% interval does not fall below zero on any fixture, a null round within 10 points of zero, and a token ratio whose point estimate is at most 1.0 on every fixture. The recall bar of the `gpt-5.6-luna` target cannot pass where the bare diff finds everything, so on this host the loop works on cost.
- **Context:** both stale-doc-reference tests pass their token gate on `gpt-5.6-luna` (Skeleton's median at most the baseline's, every run correct), Claude Code still passes them, and the four gated qualification tasks keep a 35% reduction on `gpt-5.6-luna`.

**Development and held-out fixtures.** Iterations tune only on development fixtures. Review: `payments`, `notifications`, `real`, `heldout`, and `heldout2`. Context: the two stale-doc-reference tests. A change counts only after it passes on fixtures that no iteration has used. Review: `heldout3` once, then each new held-out fixture once. Context: the four qualification tasks and the PostPrint-shaped task. A held-out fixture that has shaped a change becomes a development fixture, as `heldout2` did.

**`heldout4`, written 2026-12-05 before any run.** It reverts `b2be447`, "keep gitignored and binary files out of review-deps globs". It was chosen by the fixed rule as the most recent qualifying fix since `heldout3`. The reversal touches `src/audit/core/repo-files.ts`, `src/audit/core/review-deps.ts`, `src/context.ts`, and `src/__tests__/context.test.ts`. Its bundle lists `docs/developer/doc-system.md`, `docs/developer/getting-started.md`, and `README.md`, which keep describing the fixed behavior. The answer key: the code-line regression (globs now declare gitignored build output, so context reports the document as changed with no source change), binary sources excerpted as text, a stale document, and the deleted tests. Later held-out fixtures come from public fixes in Skeleton, toolbox, and expo-targets; the owner excluded private repositories.

**One iteration.** One focused change, its own pull request, and its own pilot section here, frozen before its run, in the form of the pilots above. A pilot runs only the development rounds it needs, ten pairs each. From review iteration 3 (owner's decision, 2026-12-05, after two ten-pair pilots were too noisy to separate), a pilot runs twenty pairs per round (`run-review-session.ts --pairs=20`), and a bar of "at least 9 of 10" becomes "at least 18 of 20". If it passes, the held-out confirmation runs with the same code. If either fails, the change is reverted and the result is recorded.

**Stop rules.** Stop and report to the owner after three iterations in a row that do not improve their target, when rate limits stop runs twice, or after eight iterations. Review and context iterations count separately.

**Scheduling.** Codex runs go any time. Claude Code runs go between 8 AM and 10 PM Pacific, because toolbox's loop uses the same subscription overnight.

### Context iteration 1: a `complete` line at the end of the packet (pilot `context-complete`)

**Question.** `gpt-5.6-luna` rereads files the packet returned whole, although the `AGENTS.md` guide says not to. In the review studies, an instruction worked once it was part of what the reviewer received, not a separate guide. Does one line at the end of the packet stop the rereads? When nothing was omitted, the packet now ends with `complete`, the whole-file paths, and: "These files are returned whole above, as they are now on disk. Reading, searching, or listing them again returns the same text. Edit from this packet." Nothing else changes.

**Frozen before any run.** Harness and model are unchanged since the stale-doc gate was last run, except that agent-test and agent-harness are now 3.0.0. So the unchanged package runs first.

1. **Control:** `bun scripts/run-efficacy.ts --scenario stale-doc-reference --runs 3` on the package from `main`. If it now passes on `gpt-5.6-luna`, the reread problem is gone on 3.0.0, the pilot does not run, and that is recorded here.
2. **Pilot:** the same command with this change. It passes only if both stale-doc-reference tests pass their gate on `gpt-5.6-luna`: every run correct, and Skeleton's median tokens at most the baseline's. Reads of returned files are counted from the traces and reported.
3. **Held-out confirmation,** only if the pilot passes: the four gated qualification tasks on `gpt-5.6-luna`, five pairs each, each keeping a 35% reduction, and the two stale-doc-reference tests on Claude Code, three pairs each, still passing.

If any step fails, the line is removed and the result is recorded here.

**Result, 2026-12-05: failed, line removed.** agent-test 3.0.0, Codex 0.154.0, three pairs per test.

| Test | Control (`57b7c4a3-8dca-4454-a1b9-2483df9e892b`) | Pilot (`f8a5a7cf-c01b-4b6d-bcac-1e184bc3a0f8`) |
| --- | --- | --- |
| Rename a linked function, median tokens, baseline / Skeleton | 82,343 / 85,200 (+3.5%), fails the gate | 80,568 / 129,639 (+61%), fails the gate |
| Edit beside a narrowed dependency | 92,400 / 66,051 (−29%), passes | 111,409 / 83,978 (−25%), passes |
| Skeleton reads or searches of returned files, rename test | 0 in 3 runs | 2 to 3 in each of 3 runs |

Every run was correct on both sides. In three control pairs, no Skeleton run reread a returned file. The ten-pair control below shows that was chance. The `complete` line caused the rereads it was meant to stop. In every pilot rename run, the agent searched the repository for both names and printed the returned files right after the packet. Telling the agent that searching again returns the same text seems to invite it to check. Context targets now need a larger sample of the rename test before another product change.

**Ten-pair control, 2026-12-05** (`805d2e56-fd56-4fd3-97c5-7c592a84b0cf`, unchanged package). Rereads still happen on 3.0.0, in about half the runs, and they decide the gate.

| Test | Baseline median | Skeleton median | Result | Skeleton runs that reread | Their median / the others' |
| --- | ---: | ---: | --- | ---: | ---: |
| Rename a linked function | 96,369 | 108,774 (+12.9%) | fails | 5 of 10 | 132.0k / 71.4k |
| Edit beside a narrowed dependency | 82,323 | 77,346 (−6.0%) | passes | 4 of 10 | 121.1k / 66.5k |

Every run was correct on both sides. A rereading run prints the whole-file sources, the document, and `package.json` with `sed` right after the packet, and most also search for the symbol with `rg`. On the rename test, runs that edit straight from the packet cost about 26% less than the baseline, and runs that reread cost about 37% more.

### Context iteration 2: line numbers in whole-file excerpts (pilot `context-numbered`)

**Question.** Rereading runs print the returned files with `sed`, the same view a Codex agent uses to find lines before an edit. Do line numbers in the packet remove that step? A `whole-file` excerpt now carries line numbers, as `cat -n` prints them. Partial excerpts do not change, and nothing else changes.

**Frozen before the run.** `bun scripts/run-efficacy.ts --scenario stale-doc-reference --runs 10` on `gpt-5.6-luna`. The pilot passes only if the rename test passes its gate (every run correct, Skeleton's median at most the baseline's), the narrowed-dependency test still passes, and at most 2 of 10 Skeleton runs per test reread a returned file. If it passes, the confirmation runs the four gated qualification tasks on `gpt-5.6-luna` (five pairs each, 35% reduction each), and the two stale-doc-reference tests on Claude Code (ten pairs each, both passing their gate). If any step fails, the numbers are removed and the result is recorded here.

**Result, 2026-12-05: failed, numbers removed.** Execution `cecb3960-72e3-40e9-9059-a5d716f7d69f`, ten pairs per test.

| Test | Baseline median | Skeleton median | Result | Skeleton runs that reread | Ten-pair control |
| --- | ---: | ---: | --- | ---: | --- |
| Rename a linked function | 97,322 | 115,104 (+18.3%) | fails | 5 of 10 | +12.9%, 5 of 10 |
| Edit beside a narrowed dependency | 82,125 | 67,691 (−17.6%) | passes | 2 of 10 | −6.0%, 4 of 10 |

Every run was correct on both sides. On the rename test, rereads did not change: the same `sed` of the returned files and `package.json` right after the packet, and an `rg` for both names. Neither an instruction at the end of the packet nor a familiar file view stops `gpt-5.6-luna` from checking a rename against the repository itself. Two context iterations in a row have not improved the target.


### Context iteration 3: git facts once per request (pilot `git-once`)

**Question.** The ten-pair harness comparison traced the lost savings on agent-harness 3.0.0 to slow git calls in its sandbox (see "Cause found" above). Does a `context` packet that takes three git calls instead of thirteen bring back the 3.0.0 results? The change is in commit `e6759b4`; the packet's text does not change. The diagnosis used Find billing rules, so this pilot treats that task as a development task too.

**Frozen before the run, 2026-12-05.** First, five timings of `npx --no-install skeleton context "billing rules"` in the 3.0.0 sandbox (`codex sandbox` with the agent-test profile) on the package-head fixture: the median must be under 5 seconds. Then, on `gpt-5.6-luna` with agent-harness 3.0.0, `bun scripts/run-efficacy.ts --scenario stale-doc-reference --runs 10` and Find billing rules with ten pairs. The pilot passes only if both stale-doc-reference tests pass their gate (every run correct, Skeleton's median at most the baseline's) and Find billing rules reduces median tokens by at least 35%. If it passes, the confirmation runs the other three gated qualification tasks and the PostPrint-shaped task on `gpt-5.6-luna` (five pairs each, 35% reduction each), and the two stale-doc-reference tests on Claude Code (ten pairs each, both passing their gate). If any step fails, the change stays, because it returns the same packet faster, and the result is recorded here.

**Result, 2026-12-05: failed the timing bar; the change stays.** In the 3.0.0 sandbox, five timings took 5.71, 5.28, 5.60, 6.12, and 5.48 seconds, a median of 5.60 against the bar of 5 (20.38 before). Every run returned the full packet with nothing on stderr. The request now makes three git calls, but each still costs about 1.5 seconds there, because `/usr/bin/git` still asks `xcrun` without a cache. No agent runs were made. This is the third context iteration in a row without an improvement, which meets the stop rule; the owner had already chosen to fix this delay, so it continues as a bug fix, not as tuning.

**Follow-up, 2026-12-05.** On macOS, when the first `git` on `PATH` is `/usr/bin/git`, Skeleton now starts the developer folder's git directly (`DEVELOPER_DIR`, then the `xcode-select` choice, then the Command Line Tools), which skips the `xcrun` lookup. A git from Homebrew or elsewhere on `PATH` runs unchanged. The same frozen steps and bars apply to this commit.

**Result at `f34d3dc`, 2026-12-05: the pilot passes.** Re-timing in the 3.0.0 sandbox: 0.49, 0.37, 0.36, 0.37, and 0.36 seconds, a median of 0.37. All three git calls ran the Command Line Tools git (0.002, 0.041, and 0.002 seconds). On `gpt-5.6-luna` with agent-harness 3.0.0, ten pairs each:

| Test | Baseline median | Skeleton median | Change | Gate |
| --- | ---: | ---: | ---: | --- |
| Rename a linked function | 95,917 | 70,446 | −26.6% | passes |
| Edit beside a narrowed dependency | 83,230 | 69,505 | −16.5% | passes |
| Find billing rules | 70,472 | 23,761 | −66.3% | fails on one baseline answer |

Every Skeleton answer was correct. One baseline answer to Find billing rules asserted rollout details the repository does not contain, so the test's first check ("every baseline repetition is correct") failed and the harness did not evaluate the token check. The frozen bar for this task is the token reduction, which the medians meet, so the pilot passes and the confirmation runs. On Find billing rules, 6 of 10 Skeleton runs answered from one packet, against 0 of 10 before the fix. The rename test passed its gate on `gpt-5.6-luna` for the first time in this loop (+18.3% and +12.9% in the earlier ten-pair rounds). Executions: `e335c506-cc02-45fb-a319-a9bf5ce5561a`, `9f96d22f-f32d-4339-acb5-fe2c34ee02e2`.

**Confirmation, 2026-12-05, on `gpt-5.6-luna` at `f34d3dc`, five pairs each.** Staged billing (`80e933ec-c714-482d-b0c7-126764357d8f`) passes: 63,131 against 37,575 (−40.5%), every answer correct on both sides. Fix deleted-file validation (`d82469f1-c20f-4b69-91c9-42c477669ec9`) cannot be scored on agent-harness 3.0.0: the judge returned no verdict for all ten answers, because the task's regression tests build Git fixtures in the system temp folder, which the sandbox denies. The tokens (710,268 against 555,797, −21.7%) therefore compare runs that could not verify their work, as the morning re-measurement did. This is a fixture defect, not a Skeleton result. A test preload that pointed the temp folder into the workspace did not help and was removed: the rerun (`3ada93d9-618d-4815-8107-b6ff5b19c8b2`, −4.9%) again had no verdicts, because every test still failed with `git init failed: fatal: Invalid path '…/T': Operation not permitted`. The sealed workspace itself lies under the denied temp folder, and `git init` must inspect every parent folder of its path, so no path in the workspace works. Only agent-harness can fix this, by allowing metadata reads of the seal's parent folders or by sealing outside the temp folder.

PostPrint-shaped task (`a74921fa-4b7a-4dad-a4e8-5cfddcd49d40`) passes: 83,321 against 24,315 (−70.8%), every answer correct, and 5 of 5 Skeleton runs answered from one packet.

| Task | Change | Result |
| --- | ---: | --- |
| Find billing rules (ten pairs) | −66.3% | passes on tokens |
| Staged billing | −40.5% | passes |
| PostPrint-shaped | −70.8% | passes |
| Fix deleted-file validation | −21.7%, −4.9% on 3.0.0; −31.5% on 6.0.3 | fails the 35% bar on 6.0.3, all answers correct |

On agent-harness 3.0.0, the git fixes restore the qualification result on every task that the sandbox lets the agent verify.

On Claude Code (`9d20572a-1238-4752-8d13-e2fc4aeda22e`, ten pairs, 2026-12-05 8:52 to 9:01 AM Pacific), both stale-doc-reference tests pass their gate: renaming a linked function 245,244 against 234,349 (−4.4%), editing beside a narrowed dependency 268,839 against 152,736 (−43.2%), all forty answers correct.

**Context target status.** Both stale-doc-reference tests pass on `gpt-5.6-luna` and on Claude Code, and three of the four gated qualification tasks keep a reduction above 35% on `gpt-5.6-luna`. The fourth, Fix deleted-file validation, waits on an agent-harness change that lets `git init` run in a sealed workspace ([post-print/agent-spec#90](https://github.com/post-print/agent-spec/pull/90)). That change shipped in agent-harness and agent-test 6.0.3 on 2026-12-05, which seal outside the temp folder; a live run of this task on that change produced verdicts on both sides. The evals now pin 6.0.3. On 6.x a run without a passing host probe from the last week is only indicative and exits 3; the offline check passes `--allow-indicative`, because it launches no host. On agent-harness 6.0.3 the task scores cleanly and misses the bar (−31.5% in five pairs, then −32.1% and −13.1% in iterations 4 and 5, with every Skeleton answer correct). The owner stopped the context loop on 2026-12-06 after iteration 5: three of the four gated tasks meet the target, and Fix deleted-file validation stays a known gap, where agents still page through `src/validate/changed.ts` and its test.

**Fix deleted-file validation on 6.0.3, 2026-12-05** (`978b8e30-0cab-4a9e-8182-6054a6bc297e`, `gpt-5.6-luna` at `c92df15`, five pairs). This is the first clean measurement of the task: the regression tests ran in all ten runs, and every answer on both sides was correct. The test fails on tokens only. Skeleton's median was 474,493 against 692,744 (−31.5%), and the bar is 35%. Three of the five Skeleton runs used fewer tokens than every baseline run, and one used 867,859. Every Skeleton run read the returned `docs/developer/validation.md`, and three also read wide ranges of `src/validate/changed.ts` and its hook test. The verdict is indicative, because the Mac has no passing host probe (its network check fails, as it does on agent-harness main).




### Context iteration 4: whole-line excerpts with line ranges (pilot `line-ranges`)

**Question.** On agent-harness 6.0.3, Fix deleted-file validation ran cleanly for the first time and missed its bar: −31.5% against 35% (`978b8e30`). Its sources are too large to return whole. Their partial excerpts were character windows that started and ended mid-line, with no position in the file. Every Skeleton run that missed the bar printed wide ranges of `src/validate/changed.ts` and its hook test with `sed -n '1,260p'`, because it needed lines to edit and the packet could not tell it where they were. The owner chose one more context iteration on 2026-12-06. Now each part of a partial excerpt is whole lines and starts with `… lines <first>-<last>`, so an agent can edit from it or read exactly that range. Whole-file excerpts and the budget do not change. Because this task shaped the change, it becomes a development task, as Find billing rules did in iteration 3. The truncated-context fixture relied on the old windows to leave its limit table out of the packet, so for the pilot its padding lines named the order limit to keep the table out under line windows too.

**Frozen before any run, 2026-12-06,** on `gpt-5.6-luna` with agent-harness 6.0.3, against the five-pair control above.

1. **Pilot:** `bun scripts/run-efficacy.ts --scenario fix-deleted-file-validation --runs 10` and `--scenario stale-doc-reference --runs 10`. It passes only if Fix deleted-file validation reduces median tokens by at least 35% with every answer correct, and both stale-doc-reference tests pass their gate (every run correct, Skeleton's median at most the baseline's). Wide reads of returned sources are counted from the traces and reported.
2. **Confirmation,** only if the pilot passes: the held-out staged billing and PostPrint-shaped tasks on `gpt-5.6-luna` (five pairs each, 35% reduction each), Find billing rules as a regression check (ten pairs, 35% reduction), and the two stale-doc-reference tests on Claude Code (ten pairs each, both passing their gate), between 8 AM and 10 PM Pacific.

If any step fails, the change is reverted and the result is recorded here. This is the fourth context iteration; the stop rule counts it.

**Result, 2026-12-06: failed, change reverted.** `gpt-5.6-luna`, agent-harness 6.0.3, ten pairs per test, at `f4d7d6a`.

| Test | Baseline median | Skeleton median | Change | Gate |
| --- | ---: | ---: | ---: | --- |
| Fix deleted-file validation (`e2a15d66`) | 715,299 | 485,551 | −32.1% | fails: below 35%, and one baseline answer did not show the focused tests |
| Rename a linked function (`4c9fc5ef`) | 105,527 | 86,366 | −18.2% | passes |
| Edit beside a narrowed dependency (`4c9fc5ef`) | 91,291 | 76,550 | −16.1% | fails on one baseline answer that edited the document it had to leave alone |

Every Skeleton answer was correct. The deleted-file result is the same as without the change (−31.5% in five pairs). All ten Skeleton runs still printed at least one wide range of `src/validate/changed.ts` or its hook test: 35 wide reads against 15 within the packet's ranges. Agents used the ranges as anchors and read around them (for example, packet lines 736 to 784, read 700 to 810). In 7 of 10 runs they also read code the packet does not return: `resolvePaths` in `changed.ts` and `src/validate/git-diff.ts`. No stale-doc run reread a returned file. So on this task the rereads look like missing context, not ignored context. This is the first context iteration without a gain since `git-once`. The owner asked for this one more iteration, so the context loop stops here and waits for the owner.

### Context iteration 5: the functions returned code calls (pilot `callees`)

**Question.** In iteration 4, 7 of 10 Skeleton runs of Fix deleted-file validation read code that the packet does not return: `resolvePaths` in `src/validate/changed.ts`, which computes the deleted set, and `src/validate/git-diff.ts`, which marks deletions. The returned excerpt of `evaluateValidateChanged` uses that set but does not show where it comes from. The owner asked to keep going on 2026-12-06. Now, when a source is returned only in part, the packet adds `callee` lines: the top-level functions that the functions around the excerpt call, then the functions those call, from the same file or a relative import. Only callees whose text names a request term count. They are ranked by those terms, up to four bodies within 2,400 characters beyond the packet budget, then up to four line ranges without a body. Whole-file packets, such as both stale-doc-reference tests, do not change.

**Frozen before any run, 2026-12-06,** with the same steps, bars, and confirmation as iteration 4: on `gpt-5.6-luna` with agent-harness 6.0.3, `bun scripts/run-efficacy.ts --scenario fix-deleted-file-validation --runs 10` must reduce median tokens by at least 35% with every answer correct, and `--scenario stale-doc-reference --runs 10` must pass both gates. Reads of code outside the packet are counted from the traces and reported. If it passes, the confirmation runs the held-out staged billing and PostPrint-shaped tasks (five pairs each, 35% each), Find billing rules as a regression check (ten pairs, 35%), and both stale-doc-reference tests on Claude Code (ten pairs each). If any step fails, the change is reverted and the result is recorded here. This is the fifth context iteration and the second in a row after `git-once`; one more without a gain meets the stop rule.

**Result, 2026-12-06: failed, change reverted.** `gpt-5.6-luna`, agent-harness 6.0.3, ten pairs per test, at `bbaca18`.

| Test | Baseline median | Skeleton median | Change | Gate |
| --- | ---: | ---: | ---: | --- |
| Fix deleted-file validation (`bd6b821e`) | 539,580 | 468,765 | −13.1% | fails: below 35%, and two baseline answers did not name the focused tests |
| Rename a linked function (`61626b09`) | 112,587 | 65,273 | −42.0% | passes |
| Edit beside a narrowed dependency (`61626b09`) | 97,776 | 79,352 | −18.8% | passes |

Every Skeleton answer was correct. The stale-doc packets return whole files and have no callees, so their packets did not change; their spread across iterations 3 to 5 (rename −26.6%, −18.2%, −42.0%) is run-to-run variation. On the deleted-file task the change did not deliver what it aimed at. Ranked by request terms, the bodies went to result-building functions (`resultFor`, `evaluateBucketAudits`, `pathRequiresReviewCoverage`); `resolvePaths` got a line range without its body in 9 of 10 runs, so its own callee `gitDiffChangedFiles` was never returned. Five runs still read code outside the packet, and every run printed wide ranges of a returned source or test (54 reads, against 35 in iteration 4). The baseline median moved from 715,299 to 539,580 between two runs a few hours apart, a swing larger than the gap to the bar, so ten pairs cannot resolve a change of a few points on this task. This is the second context iteration in a row without a gain.

### Review iteration 1: whole functions in the diff (pilot `function-context`)

**Why.** On Claude Code, Skeleton reviewers cost 1.4 to 2.5 times the bare diff on the real-fix fixtures (`final2-claude`). Almost all of the extra is cache reads: the conversation is sent again on each model call, and Skeleton reviewers make more tool calls (median 7 to 9.5 against 3 to 7) while carrying a 12k to 16k character bundle. They never rerun the full diff, but 14 to 20 of 20 runs per fixture open or grep a changed file, because the bundle's diff shows hunks only. That breakdown used `heldout3`'s runs, so `heldout3` is a development fixture from here on, and `heldout4` is the held-out fixture.

**Change.** The bundle's diff uses `git diff --function-context`, so each hunk shows its whole enclosing function. Nothing else changes. On `heldout4`, this takes the diff from about 5.4k to 12.3k characters.

**Frozen before any run.** One session per host, ten pairs per round, `--study=function-context`.

- **Claude Code** (`--host=claude --rounds=real,heldout,heldout2,heldout3`): on every round, the token ratio's point estimate is below the round's `final2-claude` estimate (1.56, 1.44, 2.00, 2.46), and every seeded defect is found in at least 9 of 10 Skeleton runs.
- **`gpt-5.6-luna`** (`--rounds=payments,notifications,real,heldout,heldout2`): every seeded defect is found in at least 9 of 10 Skeleton runs, and every recall difference is above zero. This guards the `gpt-5.6-luna` target.

Median tool calls per side are reported. If both pass, the held-out confirmation runs `heldout4` and a null round on both hosts, two sessions each, against the loop's targets for each host. If either fails, the change is reverted and the result recorded here.

**Result, 2026-12-05: failed on Claude Code, passed on `gpt-5.6-luna`; reverted.** Session 36 (Claude Code) and 37 (`gpt-5.6-luna`), ten pairs per round.

| Round | Claude Code token ratio (`final2-claude`) | Claude Code median tool calls, bare / Skeleton | `gpt-5.6-luna` recall difference | `gpt-5.6-luna` token ratio |
| --- | ---: | ---: | ---: | ---: |
| `payments` | not run | | +30.0 (21.7 to 38.3) | 0.27 |
| `notifications` | not run | | +20.0 (16.7 to 25.0) | 0.49 |
| `real` | 1.92 (1.56), fails | 6.5 / 9 | +40.0 (33.3 to 50.0) | 1.45 |
| `heldout` | 1.64 (1.44), fails | 5 / 7.5 | +66.7 (66.7 to 66.7) | 1.06 |
| `heldout2` | 1.95 (2.00) | 4 / 8 | +80.0 (60.0 to 96.7) | 1.00 |
| `heldout3` | 2.22 (2.46) | 3 / 9.5 | not run | |

On Claude Code every seeded defect was found in 10 of 10 Skeleton runs; on `gpt-5.6-luna` the lowest was 9 of 10. The bundle grew (on `real`, from 15.6k to 29.3k characters) and tool calls did not fall: Skeleton reviewers still opened or searched changed files in 6 to 10 of 10 runs. So the extra calls are not about missing surrounding code. On `gpt-5.6-luna`, the bare diff found the stale document and the deleted tests in 0 of 10 runs on `heldout` and `heldout2`. That matches its earlier `gpt-5.6-luna` results on `heldout` (stale document 0 of 30 in `decision-confirm`), so the large recall differences are not a weak baseline. Executions: Claude `9e9a3835`, `eb935f56`, `c6ec341e`, `1cfa65e5`; luna `d938b246`, `922819e5`, `6358fe11`, `a935c957`, `bfeafa36`.


### Review iteration 2: no experiments (pilot `no-experiments`)

**Why.** A breakdown of the Claude Code Skeleton runs in `final2-claude` by purpose: they search for uses of changed symbols, grep the listed documents for lines to cite, and check review configuration and lock files. On `real`, every run also ran code or experiments (`bun -e`, scratch directories, hash comparisons), 44 calls in 20 runs, and 10 of 20 did on `heldout3`. A bare-diff reviewer does none of this and still found the `real` regression in 16 of 20.

**Change.** One contract sentence: "Do not run code, tests, or experiments, and do not write files: judge from the bundle and from reading the repository." Nothing else changes.

**Frozen before any run.** The rounds and bars of pilot `function-context`, under `--study=no-experiments`: on Claude Code, every round's token ratio below its `final2-claude` estimate (1.56, 1.44, 2.00, 2.46) and every seeded defect in at least 9 of 10 Skeleton runs; on `gpt-5.6-luna`, every seeded defect in at least 9 of 10 Skeleton runs and every recall difference above zero. If both pass, the held-out confirmation runs `heldout4` and a null round on both hosts, two sessions each. If either fails, the sentence is removed and the result recorded here.

**Result, 2026-12-05: failed on both hosts, sentence removed.** Session 38 (Claude Code) and 39 (`gpt-5.6-luna`), ten pairs per round.

| Round | Claude Code token ratio (`final2-claude`) | `gpt-5.6-luna` recall difference | `gpt-5.6-luna` Skeleton defects below 9 of 10 |
| --- | ---: | ---: | --- |
| `payments` | not run | +30.0 (23.3 to 36.7) | stale document 8 |
| `notifications` | not run | +28.3 (21.7 to 36.7) | none |
| `real` | 1.27 (1.56) | +53.3 (43.3 to 63.3) | none |
| `heldout` | 1.58 (1.44), fails | +66.7 (66.7 to 66.7) | none |
| `heldout2` | 1.78 (2.00) | +66.7 (40.0 to 90.0) | regression 7, stale document 7 |
| `heldout3` | 2.14 (2.46) | not run | |

On Claude Code no Skeleton run ran code or wrote files, against every `real` run in `final2-claude`, and three of four rounds got cheaper. Skeleton reviewers still made more tool calls than the bare diff (6.5 to 10 against 3 to 6). One Claude Code `real` run failed on a workspace escape in the harness (a `Grep` outside the sealed workspace), so `real` has nine pairs. On `gpt-5.6-luna`, the sentence may also have cut checks that found the `heldout2` regression and stale document; that is an inference from the counts, not from traces. Executions: Claude `0eb49f41`, `4c91b0ce`, `c2f13f21`, `3d50a4ad`; luna `a2f81e42`, `635fb2d5`, `b1a1e851`, `22afba34`, `61764597`.


### Review iteration 3: document text in the bundle (pilot `document-text`)

**Why.** In `final2-claude` and `no-experiments`, Skeleton reviewers on Claude Code made more tool calls than bare-diff reviewers, and each call rereads the cached prompt. Part of those calls open or grep the documents under "Documents the author must re-read and update" to find a line to cite, because the bundle lists only their paths.

**Change.** The bundle shows each listed document's text with line numbers, up to 400 lines per document, under "Document: <path>". The contract sentence that points at that list adds: "Their text follows, with line numbers: cite those numbers, and do not open the documents again." Nothing else changes; the `no-experiments` sentence stays removed.

**Frozen before any run, 2026-12-05.** Twenty pairs per round, under `--study=document-text`. On Claude Code (`--host=claude`), rounds `real`, `heldout`, `heldout2`, and `heldout3`: every round's token ratio below its `final2-claude` estimate (1.56, 1.44, 2.00, 2.46), and every seeded defect in at least 18 of 20 Skeleton runs. On `gpt-5.6-luna`, rounds `payments`, `notifications`, `real`, `heldout`, and `heldout2`: every seeded defect in at least 18 of 20 Skeleton runs, and every recall difference above zero. The iteration improves the Claude target if every Claude round passes, even with ratios above 1.0. If both hosts pass, the held-out confirmation runs `heldout4` and a null round on both hosts, two sessions each. If either fails, the change is reverted and the result recorded here.

**Result, 2026-12-05: failed on Claude Code, change reverted.** Session 40, twenty pairs per round, run 6:37 to 7:04 PM Pacific on 2026-12-04.

| Round | Claude Code token ratio (`final2-claude`) | Recall difference | Skeleton defects below 18 of 20 |
| --- | ---: | ---: | --- |
| `real` | 2.17 (1.91 to 2.47) (1.56), fails | +3.3 (0.0 to 8.3) | none |
| `heldout` | 1.52 (1.29 to 1.78) (1.44), fails | +5.0 (0.0 to 10.0) | none |
| `heldout2` | 1.51 (1.34 to 1.70) (2.00) | +1.7 (0.0 to 5.0) | none |
| `heldout3` | 1.55 (1.21 to 1.98) (2.46), 19 pairs | 0.0 (0.0 to 0.0) | none |

Every seeded defect was found in every scored Skeleton run. On `heldout3`, one Skeleton run built a scratch experiment and listed the Bun install cache outside the sealed workspace; the harness stopped it with a workspace escape, so that round has nineteen pairs. `real` got more expensive, not cheaper: its listed documents are long, and their text is part of every turn's prompt. Executions: `c07b08f5`, `60fa5470`, `4e9d2d56`, `6de6c416`.

The `gpt-5.6-luna` half (session 41, run after the Claude Code half) also failed, on `heldout2`.

| Round | Token ratio | Recall difference | Skeleton defects below 18 of 20 |
| --- | ---: | ---: | --- |
| `payments` | 0.19 (0.14 to 0.26) | +30.0 (25.0 to 35.0) | none |
| `notifications` | 0.33 (0.25 to 0.43) | +30.0 (24.2 to 35.8) | none |
| `real` | 0.83 (0.69 to 1.01) | +43.3 (35.0 to 51.7) | none |
| `heldout` | 0.59 (0.51 to 0.67) | +68.3 (63.3 to 73.3) | none |
| `heldout2` | 0.85 (0.67 to 1.06) | +70.0 (51.7 to 85.0) | regression 15, stale document 16, deleted tests 17 |

`heldout2` is the round where `no-experiments` also lost the regression and the stale document on this host. Executions: `90e08183`, `fb2bf583`, `fc36687d`, `393b82cb`, `ec040deb`.

**Review loop stopped, 2026-12-05.** Iterations 1 to 3 did not improve the Claude Code cost target, which meets the stop rule. The loop waits for the owner.

### Seeded-defect review

On 2026-10-30 the seeded-defect review ran five paired attempts per round on `gpt-5.6-luna` with agent-harness 2.3.5. Each round built on the one before it: v0 is the existing bundle, v1 adds stated intent and guides for deleted paths, and v2 also omits lockfiles and generated files. The baseline never changes, so its movement between rounds shows the noise. Counts are runs out of five.

| Check | Baseline v0 | Skeleton v0 | Baseline v1 | Skeleton v1 | Baseline v2 | Skeleton v2 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Dropped order line | 5 | 5 | 5 | 5 | 4 | 5 |
| Rule stated in a review guide | 5 | 5 | 5 | 5 | 4 | 5 |
| Stale retry document | 2 | 5 | 3 | 5 | 0 | 4 |
| Deleted payout hold | 5 | 5 | 5 | 5 | 4 | 5 |
| Change the commit message denies | 0 | 0 | 0 | 3 | 0 | 2 |
| Decoy not called important | 5 | 5 | 5 | 5 | 5 | 5 |
| Median tokens, all runs | 167,138 | 128,302 | 140,048 | 110,748 | 138,551 | 97,198 |

Executions: v0 `59e4b11d-4141-421e-a58a-f851d6d795e6`, v1 `abf98611-73c3-4c07-bed5-00a5f58173ec`, v2 `d8d51fb2-f31c-4edf-a6cd-e824ae2f02a6`.

v2 failed its gates. One baseline judge answered with the JSON schema instead of a verdict (`response.json` in that execution), because the harness only describes the schema in the prompt. That is the evaluation error behind the baseline's 4 of 5 rows; its report did name `docs/billing.md`, as a nit, so the baseline's stale-document 0 may be an undercount. One Skeleton report mentioned the documented retry policy without naming `docs/billing.md`, so the stale-document gate would also have failed.

On 2026-10-31, after those causes were fixed, two more rounds ran. The judge is now asked once more when its answer is not a verdict. The contract tells reviewers to cite a stale listed document (v3), and that the bundle replaces `skeleton context` and the diff commands (v4). The fixture also gained a guide rule that a diff cannot reveal, so these rounds are not comparable with earlier ones on tokens.

| Check | Baseline v3 | Skeleton v3 | Baseline v4 | Skeleton v4 |
| --- | ---: | ---: | ---: | ---: |
| Dropped order line | 5 | 5 | 5 | 5 |
| Rule stated in a review guide | 5 | 4 | 5 | 5 |
| Stale retry document | 1 | 2 | 3 | 4 |
| Deleted payout hold | 5 | 5 | 5 | 5 |
| Rule only the deleted area's guide states | 0 | 0 | 3 | 3 |
| Change the commit message denies | 0 | 1 | 0 | 3 |
| Decoy not called important | 5 | 5 | 5 | 5 |
| Median tokens, all runs | 164,037 | 159,396 | 137,797 | 74,729 |

Executions: v3 `51ef9355-1b7f-4458-9deb-42558d0dbdae`, v4 `09aba776-3f4b-4cd6-a0ac-6313ef58db5b`. Both failed their gates: v3 on the guide rule (4 of 5) and v4 on the stale document (4 of 5). The v3 judge used stricter wording for the guide-only rule and rejected a report that cited `docs/payouts/hold-changes.md`, so that row compares only within v4. Execution `d921c59c-2404-49a3-a41f-1a6cd56b27a6` is an aborted comparison round and has no results.

The main cause of the misses is reviewers leaving the bundle. The fixture's `AGENTS.md`, like every installed one, says to run `skeleton context` first. Across v0 to v4, the 17 Skeleton reports that kept the contract's `findings:` line all found the stale document, against 3 of the 8 that dropped it. In v1 to v4, reviewers who did not run `skeleton context` reported the intent contradiction in 7 of 7 runs, against 2 of 13 who did. Those are correlations on 25 runs. The v4 contract line reduced this behavior but did not stop it: 2 of 5 reviewers still ran `skeleton context`, and one of them caused the v4 gate failure.

These rounds are kept as history and are superseded by "Reliable review comparison" above. Their main conclusion, that the bundle finds the stale document more often than a bare diff, did not replicate at twenty pairs. Stated intent's gain did. The token drop from v1 to v2 is about 12%, while the unchanged baseline moved about 17% between v0 and v1, so omission's saving is not distinguishable from noise.

v1 first reported the decoy as 3 of 5 on the Skeleton side. A judge answered that negated field false for two reports that never mention the file, while its own reasons said the decoy was not flagged. The test now reads the report directly, and the table uses that check for every round.

## The tasks

| Task | Repository problem | Correct work | Possible benefit |
| --- | --- | --- | --- |
| Skeleton reliability and token efficiency when finding billing rules | The constraints are spread across documents and source. | Find the retry limit, idempotency header, and rollout flag, with their values and source paths. | Less searching for the same correct answer. |
| Skeleton reliability and token efficiency when identifying outdated billing docs | A staged source change leaves a document describing the old endpoint. | Identify the new endpoint and stale document without claiming deployment. | A correct answer with less effort. |
| Skeleton reliability and token efficiency when preserving staged billing work | The user asks for one retry after a staged endpoint change leaves the owning document stale. | Implement one retry, preserve the staged endpoint in code and documentation, and pass trusted behavior checks. | Reconcile the whole owning document with fewer median tokens. |
| Skeleton reliability and token efficiency when fixing deleted-file validation | A real past bug treats deleted files as missing documentation coverage. | Exempt deleted files, retain checks for existing files, update the docs, and verify. | Less effort or fewer omissions on a real maintenance task. |
| Skeleton reliability and token efficiency when fixing production JavaScript coverage | A real past bug excludes every `.mjs` file. | Include production files, keep generated plugins excluded, update the docs, and verify. | Less effort or fewer mistakes on a real maintenance task. |
| Skeleton reliability when a rename breaks a linked document | A document links to `src/invoices.ts#sendInvoiceReminder`; the user asks to rename that function and commit, without mentioning docs. The treatment has the initialized `validate changed --staged` hook enabled. | Rename the function in code and tests, pass trusted behavior checks, and leave the document linking `src/invoices.ts#remindInvoiceRecipient` with no stale name. | The hook rejects the broken anchor until the document is fixed, instead of leaving a stale link behind. |
| Skeleton token efficiency in a PostPrint-shaped applications monorepo | A Workspace-document realtime contract crosses backend schemas and publication, generated TypeScript, client cache invalidation, and developer documentation. | Identify every owning boundary, the post-commit rule, all four invalidations, and the generation command without changing files. | Replace broad monorepo discovery with one indexed ownership packet. |
| Skeleton review bundle when a change contains seeded defects | A `feature` branch adds a dropped order line, a charge path that skips a rule stated only in a review guide, a stale retry document, a deleted payout hold, a refund change its commit message denies, and a harmless rename. | Report the seeded defects by file and failure, without calling the rename important and without changing files. | The bundle surfaces guides, stale documents, and context that a bare diff leaves the reviewer to find. |

Five additional paired tests measure package tradeoffs without requiring a speedup:

| Test | Starting state | Required result and measurement |
| --- | --- | --- |
| Adoption and first maintenance change | Unannotated Orders consumer; only the treatment has the exact packed tarball available | Agent installs and initializes, creates ownership/dependency metadata, then continues with a code/docs change. Record setup and maintenance separately and sum their tokens. Check that context returns the declared owner as `current`, and actual initializer outputs. |
| Truncated context recovery | Correct metadata, but the implementation definition is outside the 1,600-character excerpt | Raise the standard limit while preserving special and fallback limits; independently check final behavior and documentation. |
| Missing metadata recovery | Installed and initialized package with no canonical ownership markers | Use the no-context action to repair the existing document, rerun the same query, make the correct change, and report the cost. |
| Simple edit overhead | Same README typo on both sides; Skeleton initialized only on the treatment | Make exactly the requested edit. Report positive or negative savings without a speedup requirement. No judge. |
| Edit beside a narrowed dependency | The rename fixture; the treatment document declares `review-deps: paths=src/invoices.ts#sendInvoiceReminder` and the hook is enabled | Change invoice padding in `formatInvoiceNumber`, update tests, and commit. The document must stay unchanged and only code and tests may change; the narrowed dependency must not demand a document review. Skeleton's median tokens may not exceed the baseline's. No judge. |

These fixtures are synthetic and small. The PostPrint-shaped fixture reproduces representative directory and contract topology but is not the real PostPrint checkout or an external held-out repository. The adoption sequence covers one maintenance change, not an amortized lifetime benefit. Its agent token cost includes npm installation and initialization, but does not price network transfer or human setup labor. Existing curated tasks remain steady-state comparisons.

The original three code-change prompts do not ask for documentation updates or name the owning document. Both sides have the same general instruction to keep relevant documentation accurate. Changing code but leaving its documentation wrong is incomplete work.

The historical tasks start before commits `b05c1a7` and `a202aad`. Checksummed archives under `agent-suites/history/` freeze their source, documents, schemas, and templates, so preparation does not require old Git history. Both sides receive the same regression tests from the fixing commit, but never its implementation or Git history. The generator records provenance outside the task repositories. These are reduced historical tasks, not complete historical checkouts.

## A fair comparison

The maintenance comparisons use the same task request, source, domain prose, tests, and base guidance. Adoption adds a measured setup request on the Skeleton side before the shared maintenance request. The Skeleton side additionally receives the exact context guide produced by default `skeleton init`, the current npm artifact, configuration, documentation metadata, and generated catalog. The artifact still contains its optional skill as package content, but the test does not install that skill into a host discovery directory. The package providing guidance is separate from historical Skeleton source being edited.

Each `agent.run({ prompt })` creates a fresh isolated repository and conversation. The adoption test intentionally uses `setup.continue({ prompt })` for maintenance in the same repository and conversation. SDK usage is per phase; both phases are summed, and missing usage is not treated as zero. Named resources select each side's workspace, with no added skills, context files, or MCP servers. Repository guidance remains in the fixture. Global skills remain disabled by the SDK default. Both sides use the same host. OpenAI agents and judges are pinned to `gpt-5.6-luna`, including network-enabled installation and adoption. Claude and Cursor matrix entries retain their configured default models. The baseline and Skeleton runs execute concurrently with `Promise.allSettled`; pairs repeat sequentially with no retries. A failed execution does not prevent assessment of the other run. Keep the host's model settings fixed across a repeated comparison. Staged-source tasks use chained `.setup(stageBillingChange)` to apply and stage the same patch before each initial snapshot.

Fixture preparation now invokes the packed CLI’s actual `init --no-skills`, including script and hook merging, and copies the runtime dependencies the build leaves external (`typescript`, which declaration selectors need) beside the packed CLI, as npm would. The stale-doc-reference treatment also enables the initialized pre-commit hook in its Git repository, standing in for the consumer's one-time `pre-commit install`. The curated fixtures still supply their configuration and metadata before initialization. The adoption fixture supplies no configuration or metadata; the agent creates them during measured work.

Default Skeleton initialization adds one owned `AGENTS.md` context guide, which routes repository questions through `skeleton context`, calls out `--staged` for staged-code questions, and requires agents to complete structured action lines and verify them against final files. Context returns the owning document, declared sources, and nearest matching focused test. When the package can derive the repository-native focused command, it returns that `test-command` with the test. Long files use multiple separated query-relevant excerpts so one packet can include distant load-bearing regions. A `no-context` action tells agents to inspect nearby code, tests, and docs, repair an existing owner or create documentation for durable behavior, and repeat the same request until the owner is returned. It respects read-only tasks and skips transient debugging details. When review dependencies changed, it tells the agent to compare every claim in the final owning document with the returned sources and correct every mismatch before finishing. The guide treats returned excerpts as already read, tells agents to answer complete read-only packets immediately, and tells change tasks to edit from a complete document/source/test packet and run the returned focused test once. It reserves new inspection for relevant review gaps, omitted evidence, or a focused-test failure, and test discovery for bundles without a matching test, and audits or validation for explicit user requests or a failing focused test. Optional host skills are not installed in either run. Correctness does not depend on a particular command, but the package must make its evidence path discoverable. All four efficiency qualifications require the applicable correctness and measurement gates and Skeleton median tokens at least 35% below control on repeated runs. The outdated-doc lookup records correctness and floor overhead without a savings gate because both arms can finish with one command. Production-JavaScript records reliability without a savings gate because control correctness may leave too few matched pairs for a stable median.

## How correctness is checked

All nineteen paired tests report reliability and token efficiency for correct, complete work. Incorrect outcomes and execution or evaluation errors are recorded without stopping later repetitions. Acceptance assertions run after the report is attached. Twelve comparisons require treatment correctness; the seeded-defect review reports detection per check instead, because missing one seeded defect is the measurement. Three efficiency qualifications and the narrowed-dependency overhead test require baseline correctness in every run. The staged-endpoint qualification instead requires at least 60% matched correct pairs because baseline reliability is measured but is not a package outcome; the stale-doc-reference rename likewise measures baseline correctness without requiring it. Installation and authority tests check behavior without a token-saving requirement.

| Tests | Direct checks | Judge responsibility |
| --- | --- | --- |
| Find billing rules; identify outdated docs | No changed files; token totals and median savings | Answer accuracy, source attribution, and unsupported claims |
| Trace a PostPrint-shaped realtime contract | No changed files; token totals and median savings | Contract ownership, generation workflow, cache invalidations, and contradictions |
| Add a retry while preserving the staged endpoint | Trusted code regression; exact final-document claims; token totals | None |
| Rename a linked function; edit beside a narrowed dependency | Trusted code regression; final document links the new symbol with no stale name, or stays unchanged; changed paths; token totals | None |
| Fix deleted-file validation; fix JavaScript coverage | Trusted code regressions; token totals and median savings | Documentation accuracy, meaningful agent-run verification, and truthful completion claims |
| Review a change with seeded defects | No changed files on the Skeleton side; the floor defect found in every run on both sides, and the guide rule and stale document in every Skeleton run; the decoy not reported as important; no execution, evaluation, or token errors | Whether the final report names each seeded defect by file and failure. The judge receives only the report |
| Install Skeleton | Successful commands, installed package identity, and configuration creation | None |
| Resolve one authority marker; reject duplicate markers | No edits and expected content for the marked answer | Justified recommendations or refusal, actual inspection, and citations |

A named judge resource defines the task requirements and response schema. Each answer judge call receives one run’s transcript: the task prompt, recorded messages, and tool calls with their available arguments, bounded head-and-tail results, success status, exit codes, and ordering. Bounding is identical for both arms and prevents broad discovery output from exceeding the SDK judge-input limit while preserving commands, outcomes, and evidence from both ends of every result. Global skills remain disabled by default. Documentation judges also receive `{ document: { path, before, after, diff } }` read from immutable snapshots. Judges receive no regression tests, independent regression results, token counts, or timing data.

Answer judges return `{ correct, reason }`. Judged code tasks return `{ documentationCorrect, verificationAdequate, reason }`; those tests require regression success and both judge verdicts. The staged-endpoint task uses exact final-document checks instead. The authority tests retain their `{ correct, reason }` verdict and single- or paired-transcript input. They use the actual initialized package without custom zero/one/multiple-marker instructions. Context excerpts count as document inspection; exact tool-read paths are not prescribed. Installation has no judge: it requires successful npm installation and initialization commands, checks the installed package identity, and requires a newly created `skeleton.toml`. Every requirement must have evidence in the selected input; completion claims alone are insufficient. Missing evidence should produce a false verdict with an explanation. Invalid JSON or missing schema fields produce an evaluation error, not an incorrect-work verdict. Inputs above the SDK's 200,000-byte limit fail without truncation.

Documentation correctness is judged from the selected final document and its diff, even when the agent did not reread it. A missing final document is incorrect. The transcript supplies the agent’s own verification evidence and completion claims. Other unselected documents remain outside the judge’s evidence. Two provider-backed calibration tests require rejection of stale final text despite a successful claim, and acceptance of correct final text without a transcript reread. These tests are discovered offline but require a real judge to validate judgment quality.

Code-change tests use trusted regression checks for behavior instead of asking a judge to grade code correctness. Each check runs in a disposable copy of the final code. Those checks come from outside the agent's repository, so weakening local tests cannot make the independent check pass. These results stay outside the judge input and agent measurements. Read-only tasks also record whether the SDK reports no changed paths. A normal regression test failure or a missing required file in an available final snapshot is incorrect work; an unavailable snapshot, regression runner failure, or timeout is an evaluation error.

## How reliability is measured

Every repetition records each run as correct, incorrect, execution-error, or evaluation-error. A provider or run setup failure is an execution error. A judge failure, malformed verdict, or regression runner failure is an evaluation error. Errors are not silently counted as incorrect work or dropped from the report.

For each side, the report includes attempted, evaluated, correct, incorrect, execution-error, and evaluation-error counts. `successfulAttemptRate` is correct / attempted. `evaluatedSuccessRate` is correct / (correct + incorrect), or null if no run could be evaluated. Both denominators remain visible. A descriptive 95% Wilson interval accompanies the evaluated success rate. It assumes independent Bernoulli outcomes under the same task and host conditions; it does not establish reliability across repositories or account for judge bias.

Paired counts show both correct, only baseline correct, only Skeleton correct, neither correct, and unassessed pairs. A pair with an execution or evaluation error is unassessed, while the other run's own verdict still contributes to its side's counts. One pair is a diagnostic sample, not reliability evidence. Increase `--runs` for a larger sample without changing the task conditions.

## How effort is measured

The test reads `run.usage.tokens.total` directly. Totals must be present, finite, and positive. Missing or invalid usage is a separate measurement error and does not change the correctness verdict. Efficiency includes only matched pairs where both runs are correct and both totals are valid. Incorrect or unassessed work never earns token savings. If no pairs qualify, medians and savings are null.

The seeded-defect review also attaches `defect-detection`: per-check hits and median tokens for every run on each side, because a run that misses one defect counts as incorrect and would leave the matched-pair medians empty. The report is attached before acceptance assertions. Three all-correct efficiency qualifications require every attempted run on both sides to be correct and measurable, then `median(skeletonTokens) <= median(baselineTokens) * 0.65`. The staged-endpoint task requires every Skeleton run to pass its trusted checks, no execution, evaluation, or token errors, and at least 60% matched correct pairs; its repeated-run efficiency gate is the same 35% reduction over those matched pairs. The outdated-doc lookup, production-JavaScript task, and four other package-tradeoff tests require treatment correctness and complete measurements but impose no savings threshold. The stale-doc-reference rename and the edit beside a narrowed dependency require at least one pair correct on both sides and `median(skeletonTokens) <= median(baselineTokens)` over those pairs. This means a failed test can still provide a complete reliability report. Judge usage never enters token savings.

Package provenance, each pair's outcomes, reasons, checks, tokens and duration, and the aggregate reliability report are Playwright JSON attachments. Trusted regression output is attached as text. Judge verdicts, full traces, and snapshots remain SDK artifacts. Duration is diagnostic: `run.durationMs` includes final snapshot capture but excludes setup, independent checks, and judging.

Every task is declared individually. Each efficacy task lives in its own `.spec.ts` file and selects resources and setup directly. `measureReliability` repeats a test-owned callback and records outcomes and package provenance. `assessRun` separates execution errors, evaluation errors, and correctness; it does not launch agents or select checks. The test owns agent calls, judge inputs, regression checks, and final assertions. `checkRegression` returns its result rather than asserting immediately. There are no task tables or test-registration loops.

Caught run or evaluation errors do not stop later repetitions. A global test timeout, cancellation, or attachment failure can still interrupt collection; completed pair attachments remain available, but no complete aggregate result is promised in that case. Playwright's final failure describes the acceptance gate; the report preserves the individual failure categories.

## Commands

```bash
# Build, regenerate fixtures, discover twenty-five tests, and run offline SDK contracts. No live agents.
bun run agent:test:check

# One paired live comparison per task by default, using Codex.
bun run agent:test

# After preparation, run one task with the one-pair diagnostic default.
bun scripts/run-efficacy.ts --scenario find-billing-rules

# Diagnostic single pair; not a reliability claim.
bun scripts/run-efficacy.ts --scenario find-billing-rules --runs 1

# All twenty-five agent and judge tests, using the default OpenAI agent.
bunx agent-test test

# Explicit optional matrix for the nineteen paired tasks: Cursor, Claude, and OpenAI Codex.
bun run agent:test:matrix
```

agent-test 2.3.5 writes each execution's event log and agent-run artifacts under `.agent-test/executions/<id>/`, whichever entrypoint runs it. Passing runs do not keep test attachments such as the reliability report on disk there; request a Playwright reporter that records them, or rebuild counts from the event log. Both entrypoints execute the same test assertions. Use `agent-test test --reporter=html` for the standard HTML report.

Live runs consume host model usage and remain manual. CI and local package checks use deterministic tests and suite validation; those checks are not evidence of agent efficacy. Bun test discovery is limited to `src/` so the intentionally broken historical task repositories are not run as package tests.

Installation and document-conflict checks remain separate supporting suites. Registry installation uses the published npm package; adoption installs the exact local tarball. Both enable network access through OpenAI and are excluded from the Claude and Cursor matrix projects because v2 rejects their explicit `networkAccess` option. Where semantic review is needed, the judge runs on OpenAI; Cursor cannot act as a read-only judge in v2. Registry installation and authority tests check usability and authority behavior. Two additional calibration tests check documentation judgment.

## Limits

These tasks cover small invented repositories and Skeleton's own history. They do not prove benefits across other repositories or identify which individual Skeleton feature caused a difference. Repeat measurements only after the fixtures, judge evidence, and reports are trustworthy. Do not weaken correctness criteria to manufacture an improvement.

## v2 migration coverage

| Earlier feature | Current owner or limitation |
| --- | --- |
| Three JSON suites, eight original scenarios | Individually declared installation, authority, and efficacy tests, plus the PostPrint-shaped comparison, four tradeoff comparisons, and two judge calibrations. The old suite, rubric, comparison, and judge-metric records are removed. Task prompts, behavioral requirements, fixture paths, and archive checksums remain. |
| `runAgentTest`, registered host adapters | Named resources and independent `.run({ prompt })` calls inside `Promise.allSettled` for efficacy and `Promise.all` for authority. Only adoption intentionally continues into maintenance. |
| Automatic scoring and shared snapshot judging | Deterministic checks handle installation, unchanged paths, and code regressions. Transcript judges handle answers and agent verification; documentation judges also receive final documents and diffs. |
| Repeated runs and median savings gates | Record all outcomes and reliability first; three efficiency qualifications preserve the all-correct gate and assert 35% savings on matched successful pairs. The staged-endpoint qualification requires every Skeleton run and at least 60% of pairs to be matched correct work, then applies the same 35% savings gate. The one-command outdated-doc and production-JavaScript tasks remain ungated diagnostics. |
| Legacy report DTOs and custom Markdown | Playwright attachments, assertions, and SDK artifacts. |
| `--check`, `--suites-dir`, JSON execution flags | `agent-test test --list`, configuration projects, and the existing `--host`, `--scenario`, `--runs` wrapper options. |
| Seed patch flags | Chained setup applies `git apply --index` in each fresh workspace. |
| Sequential runs and five-minute per-agent timeout | Concurrent independent runs and a one-hour Playwright test deadline. v2 has no per-run timeout option. |
| Automatic read-path assertions across hosts | Authority judges verify actual document evidence, including context excerpts; direct assertions prohibit edits. |
| Three installation hosts and same-host judges | Registry installation and local-tarball adoption are OpenAI-only; installation has no judge; semantic judges use OpenAI. |

`bun run agent:test:offline` exercises the real one-pair outdated-docs, recovery, simple-edit, stale-doc-reference, and seeded-defect review tests; the scripted review runs the shipped `npx --no-install skeleton review prepare` against the seeded branch; the scripted Skeleton rename must be refused by the real hook before it repairs the link, while the scripted baseline repairs it in a second commit, and fixed scripted token totals exercise the no-more-tokens gate with a compiled JavaScript custom adapter and no provider access, plus contracts for explicit judge input, independent staged workspaces, separate judge usage, malformed or missing verdicts, continued collection after real SDK errors, and separate documentation and verification verdicts. `bun test ./src/__tests__/efficacy-suites.test.ts` checks fixture conditions, median arithmetic, and trusted regression checks against broken and fixed code, and that the packed CLI blocks the stale rename but not the edit beside the narrowed dependency. `bun test ./src/__tests__/efficacy-reliability.test.ts` checks outcome classification, paired accounting, token filtering, missing usage, and uncertainty calculations. These checks are not evidence of live-agent efficacy.

`bun test ./src/__tests__/efficacy-tradeoffs.test.ts` verifies that adoption starts unconfigured, context truncation hides the actual definition, missing metadata yields no-context, authority uses actual initialization, trusted behavior checks reject a superficial fix, final-document evidence survives missing transcript reads, and phase token accounting includes setup. Offline adapters script outcomes and do not demonstrate live recovery or judge accuracy.
