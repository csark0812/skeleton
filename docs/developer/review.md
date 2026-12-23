# Code review

<!-- source-of-truth: harness-neutral code review bundle, review guides, and human-review paths -->

<!-- doc-meta: owner=eng -->

<!-- review-deps: paths=src/review/**,src/cli.ts,src/validate/route.ts,src/audit/config/types.ts,schemas/config.schema.json -->

Skeleton prepares a code review; it does not perform one. `skeleton review prepare` collects everything a reviewer with fresh context needs into one plain-text bundle. Any agent harness, CI step, or person can then run the review. The CLI runs no language model, posts no PR comments, and approves nothing; the [packaged skill](../../skeleton/SKILL.md) tells the authoring agent how to do that work.

```bash
skeleton review prepare                    # working tree against HEAD, plus untracked files
skeleton review prepare --staged           # the index
skeleton review prepare --base origin/main # a branch range
skeleton review prepare --base origin/main --json
skeleton review prepare --base origin/main --run   # pipe the bundle to [review] command, once per reviewer
skeleton review prepare --base origin/main --paths=src/billing/**   # review one area
```

## The bundle

The bundle has these sections, in order:

1. **Reviewer contract.** The output format and rules. Each finding is one line: `<severity>\t<file>:<line>\t<bug class>\t<what breaks and why>`. The severities are `important` (must be fixed before merge), `decision` (the diff changes behavior a document promises; blocks until the author confirms the user asked for it or a person decides), `nit` (optional), and `pre-existing` (not introduced by this diff; never blocks the author). The reviewer cites exact lines, names the bug class so the author can fix every instance, reports style only when a review guide asks for it, and does not re-report resolved findings. It treats the bundle as replacing `skeleton context` and the diff commands, and reports a change to documented behavior as a `decision` finding at the code line, never the document's line, citing the document, without saying which side is wrong, even when the stated intent announces the change, and it reports the announced change itself before any side effect it causes. Each distinct consequence of a change gets its own finding, named as a before and after: what a user, command, or check did before the diff and what it does now. Before the findings it writes a `checked:` list with every changed file and every review-guide rule once, plus a `saved before` line per behavior change for data written under the old behavior, and every line that changes behavior needs a finding or a reason it is safe, including data saved under the old behavior; a deleted or weakened test always gets its own finding. It ends with a count line, or `no issues`.
2. **Human review required.** Shown only when a changed path, including a deleted one, matches `[review] humanPaths`. An agent review does not count for them. The same list is printed on stderr.
3. **Documents the author must re-read and update.** Impacted documents (other than `REVIEW.md` guides) whose declared dependencies changed in the scope while they did not, with the changed paths ([keeping documents current](doc-system.md#keeping-documents-current)). Deleted paths are not considered.
4. **Stated intent.** Shown only with `--base`: the subject and body of each non-merge commit in `<base>..HEAD`, oldest first. The reviewer treats them as the author's claim, not as evidence, and reports a diff that contradicts them. The index and the working tree have no commit message to state.
5. **Review guides.** Every scanned `REVIEW.md` whose `review-deps` match a changed path, including a deleted one, plus every `REVIEW.md` that declares no `review-deps`.
6. **AGENTS.md** from the repository root, without the agent-facing Skeleton context guide.
7. **Omitted from the diff.** Changed paths left out of the diff text, with the reason and line counts: known lockfiles, paths with the `linguist-generated` Git attribute, and matches for `[review] omitFromDiff`. A path that matches `humanPaths` is never omitted. Guides, human-review paths, and documents to re-read still use every changed path.
8. **The diff** for the selected scope, in a fence longer than any backtick run it contains. A plugin that fails to load stops `review prepare` with an error rather than producing an incomplete bundle.

`--json` prints the same data as one object (`ReviewBundle` in `src/review/prepare.ts`). `--run` cannot be combined with `--json`.

`--paths=a,b` narrows the diff and the review guides to matching changed paths, and the bundle's title says so. Human-review paths and documents to re-read still cover the whole scope, so reviewing one area cannot hide a required person. A glob list that matches no changed path is an error. When a bundle is larger than 200,000 characters, stderr shows its size and the largest areas with a `--paths` value for each. Nothing is truncated, and 200,000 is a starting value that has not been measured.

## Review guides

A `REVIEW.md` tells a reviewer what matters in one area of the code. Put it inside the scan perimeter and scope it with `review-deps`:

```markdown
# Billing review

<!-- review-deps: paths=src/billing/** -->

- Failure means a customer is charged twice or not at all. Flag any retry that is not idempotent.
- Ignore generated files under src/billing/generated/.
- Do not comment on naming or formatting.
```

Keep a guide short: what failure means in this area, paths to ignore, and what not to nitpick. When a reviewer keeps raising the same finding, fix it at the source: a lint rule or plugin policy, the guide, or the owning document. Do not just answer it again on each PR.

## Human-review paths

```toml
[review]
humanPaths = [".github/workflows/**", "src/auth/**", "src/billing/**", "scripts/release/**"]
command = "./scripts/review-agent.sh"   # optional: any command that reads the bundle on stdin
# reviewers = 2                         # optional: fixed count for every change (1 to 5); turns off the tiers
omitFromDiff = ["src/api/schema/**"]    # optional: more paths to list by name instead of in the diff
```

## How many reviews

`review prepare` decides how many independent reviews a change gets and prints it on stderr, for example `review prepare: light review, 1 reviewer (prose only, 1 lines); start exactly that many`. `--json` has the same decision as `plan`. The count is never part of the bundle text, so the reviewer prompt stays the one that was measured. `reviewPlan` in `src/review/plan.ts` makes the decision for both the packaged skill and `--run`:

| Tier | When | Reviews |
| --- | --- | --- |
| `configured` | `[review] reviewers` is set | that number, for every change |
| `full` | a human-review path changed, a document must be re-read, any reviewed path is not prose, or the prose change is over 300 lines | 2 |
| `light` | every reviewed path is `.md` or `.mdx` prose, 300 changed lines or fewer | 1 |

Prose leaves out agent instructions: `SKILL.md`, `AGENTS.md`, `CLAUDE.md`, `REVIEW.md`, and any file under a directory that holds a `SKILL.md`. Paths omitted from the diff, such as lockfiles, do not count. A follow-up cycle (`--base <last reviewed commit>`) is sized by its own diff, so a one-sentence documentation fix after a code review gets one review.

The kind of change sets the tier, not its size. Two reviews are the default because the remaining misses are random, not a blind spot. One review found 98.0% of seeded defects, and its misses fell on defects that other runs of the same fixture found every time. Two merged reviews found 99.1% at 1.74 times the tokens of one bare-diff review. The defect a single review missed most often was a one-line code regression, so a small code change still gets two. The `light` tier and its 300-line cap are not measured: no efficacy fixture is prose-only.

`--run` starts that many copies of `command` at once, each with the same bundle on stdin and no view of the others. It prints each report under `review <n> of <total>:` and exits with the first nonzero status. The packaged skill does the same without `--run`, except that one reviewer may also load an installed code review skill ([below](#on-the-pull-request)): it gives the bundle to that many new sessions or subagents and acts on every finding from any of them; a finding two report counts once. The numbers are in [efficacy](efficacy.md).

The risk tier comes from the changed paths, never from who wrote the change. A change that touches no human path can merge with an agent review and green checks. A change that touches one needs a person. `review prepare` names those paths; enforce the requirement with CODEOWNERS and branch protection, because only the forge can tell whether a person approved.

## On the pull request

The packaged skill reviews an open draft, so the findings and the discussion stay with the change:

1. The author opens a draft pull request and prepares the bundle from the pushed commit.
2. Every planned review finishes. Reviewers only report; they do not post or edit.
3. The author merges the reports and posts one COMMENT review, with one inline comment per finding.
4. Only then does the author fix. Each thread gets a reply with the fix and its commit, or the reason nothing changed, including anything settled in chat, and is then resolved. A thread that waits on a person stays open, and the pull request stays a draft.

Human-review paths are named on the draft. The agent may not approve them or mark the pull request ready.

If a code review skill is installed, it works inside this flow instead of adding a second round. When two or more reviews are planned, one reviewer also loads the skill and applies its checks; the others get the bundle alone, because the measured detection rate is for the bundle as the whole prompt. The skill's procedure is also used for posting. The mixed pair is not measured, so the two-review numbers above do not describe it. A review the user already ran with that skill on the same commit replaces only the reviewer that would load it, so at least one review always uses the bundle alone. Skeleton names no required skill, and the flow is complete without one.

## Converging

Review must converge. An agent author and an agent reviewer can otherwise cycle without end. The packaged skill tells agents to:

- run at most three review cycles, then stop and ask a person to re-evaluate the approach;
- after the first cycle, review only the new diff (`--base` set to the last reviewed commit);
- fix a named bug class completely, not one line;
- not re-report a finding that was fixed or resolved with a reason.

## Not in scope

These belong to the agent harness, the forge, or CI, not to the Skeleton CLI: running the reviewer model, voting on or filtering findings, storing PR threads, CODEOWNERS and branch protection, merge queues, feature flags, staged rollout, and revert tooling.
