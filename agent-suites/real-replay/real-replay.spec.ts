import { join } from "node:path";
import type { Run } from "@post-print/agent-test";
import { describe, expect } from "@post-print/agent-test";
import { assessRun, measureReliability } from "../../scripts/efficacy/measurements.ts";
import {
	loadReplayTasks,
	parseNamedFiles,
	REPLAY_FIXTURES,
	readAnswerKey,
	replayPrompt,
	scoreReplay,
} from "../../scripts/efficacy/real-replay.ts";

// Tasks come from a gitignored file; without it this suite defines no tests.
for (const task of loadReplayTasks()?.tasks ?? []) {
	const test = describe(
		"Real-repository replay",
		{
			description:
				"A merged change from a real repository, asked at its parent commit. Correct means naming every existing non-test file the real change edited, without editing files.",
		},
		({ agent }) => ({
			baseline: agent({ workspace: join(REPLAY_FIXTURES, task.name, "control") }),
			withSkeleton: agent({ workspace: join(REPLAY_FIXTURES, task.name, "skeleton") }),
		}),
	);

	test(`Replay ${task.name}`, async ({ baseline, withSkeleton }, info) => {
		const key = readAnswerKey(task);
		const prompt = replayPrompt(task);
		const evaluate = async (run: Run) => {
			const named = parseNamedFiles(run.output);
			const score = scoreReplay(named, key);
			const unchanged = run.workspace.changedPaths.length === 0;
			return {
				checks: { unchanged, foundAllRequired: score.foundAllRequired },
				reason: JSON.stringify({ named, ...score, changedPaths: run.workspace.changedPaths }),
			};
		};
		const report = await measureReliability(info, async () => {
			const [without, withTool] = await Promise.allSettled([
				baseline.run({ prompt }),
				withSkeleton.run({ prompt }),
			]);
			const [baselineOutcome, skeletonOutcome] = await Promise.all([
				assessRun(without, evaluate),
				assessRun(withTool, evaluate),
			]);
			return { baseline: baselineOutcome, withSkeleton: skeletonOutcome };
		});

		// Per-task tests gate only on valid evidence. The frozen decision is across tasks:
		// docs/developer/efficacy.md, "Real-repository replay".
		expect(
			report.baseline.executionErrors + report.withSkeleton.executionErrors,
			"No run fails to execute",
		).toBe(0);
		expect(
			report.baseline.evaluationErrors + report.withSkeleton.evaluationErrors,
			"No run fails to score",
		).toBe(0);
		expect(
			report.baseline.tokenErrors + report.withSkeleton.tokenErrors,
			"No token measurements are invalid",
		).toBe(0);
	});
}
