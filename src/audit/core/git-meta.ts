import { spawnSync } from "node:child_process";
import { gitBinary } from "../../git-binary.ts";

/**
 * UTC day of the last commit that changed a file. Null for an uncommitted or untracked file,
 * or a repository without history.
 */
export function lastCommitDay(root: string, relPath: string): string | null {
	const proc = spawnSync(gitBinary(), ["log", "-1", "--format=%ct", "--", relPath], {
		cwd: root,
		encoding: "utf8",
	});
	return utcDay(proc.status === 0 ? proc.stdout.trim() : "");
}

/** A file's text at one commit, or null when it did not exist there. */
export function readAtCommit(root: string, sha: string, relPath: string): string | null {
	// `./` resolves from cwd like `git blame -- path`, also when the root is a subdirectory.
	const proc = spawnSync(gitBinary(), ["show", `${sha}:./${relPath}`], {
		cwd: root,
		encoding: "utf8",
		maxBuffer: 20_000_000,
	});
	return proc.status === 0 ? proc.stdout : null;
}

/** A commit time in seconds as its UTC day, or null when git printed no time. */
function utcDay(time: string): string | null {
	return /^\d+$/.test(time) ? new Date(Number(time) * 1000).toISOString().slice(0, 10) : null;
}

/**
 * `lastCommitDay` for many files in one git call: one history walk instead of one per file.
 * A path missing from the map has no commit.
 */
export function lastCommitDays(root: string, relPaths: string[]): Map<string, string> {
	if (relPaths.length === 0) return new Map();
	const proc = spawnSync(
		gitBinary(),
		[
			"-c",
			"core.quotePath=false",
			"log",
			"--relative",
			"--no-renames",
			"--format=%x01%ct",
			"--name-only",
			"--",
			...relPaths,
		],
		{ cwd: root, encoding: "utf8", maxBuffer: 64_000_000 },
	);
	return proc.status === 0 ? newestDays(proc.stdout, new Set(relPaths)) : new Map();
}

/** From `git log --format=%x01%ct --name-only`, newest first: each wanted path's first day. */
function newestDays(log: string, wanted: Set<string>): Map<string, string> {
	const days = new Map<string, string>();
	let day: string | null = null;
	for (const line of log.split("\n")) {
		if (line.startsWith("\x01")) day = utcDay(line.slice(1));
		else if (day && wanted.has(line) && !days.has(line)) days.set(line, day);
	}
	return days;
}
