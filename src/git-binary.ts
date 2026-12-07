import { existsSync, realpathSync } from "node:fs";
import { delimiter, join } from "node:path";
import process from "node:process";

/**
 * On macOS, `/usr/bin/git` is a launcher that asks `xcrun` for the developer folder's git and
 * caches the answer in a temp folder. Agent sandboxes that deny temp folders defeat the cache,
 * so each call there costs over a second. Starting the developer folder's git directly skips
 * the launcher; elsewhere, and when no developer folder is found, `git` runs as usual.
 */
const MAC_GIT_LAUNCHER = "/usr/bin/git";
const COMMAND_LINE_TOOLS = "/Library/Developer/CommandLineTools";
const XCODE_SELECT_LINK = "/var/db/xcode_select_link";

type Env = Record<string, string | undefined>;

/** The first `git` on PATH, as a shell would start it. */
function gitOnPath(env: Env): string | null {
	for (const dir of (env.PATH ?? "").split(delimiter)) {
		if (!dir) continue;
		const candidate = join(dir, "git");
		if (existsSync(candidate)) return candidate;
	}
	return null;
}

function selectedDeveloperDir(): string | null {
	try {
		return realpathSync(XCODE_SELECT_LINK);
	} catch {
		return null;
	}
}

/** The developer folder's own git, in the order `xcrun` would choose the folder. */
function developerGit(env: Env): string | null {
	const dirs = [env.DEVELOPER_DIR, selectedDeveloperDir(), COMMAND_LINE_TOOLS];
	for (const dir of dirs) {
		if (!dir) continue;
		const git = join(dir, "usr/bin/git");
		if (existsSync(git)) return git;
	}
	return null;
}

/** The git executable to start: `git`, or the developer folder's git in place of the macOS launcher. */
export function resolveGitBinary(
	env: Env = process.env,
	platform: NodeJS.Platform = process.platform,
): string {
	if (platform !== "darwin" || gitOnPath(env) !== MAC_GIT_LAUNCHER) return "git";
	return developerGit(env) ?? "git";
}

let cached: string | undefined;

/** `resolveGitBinary` for this process, resolved once. */
export function gitBinary(): string {
	cached ??= resolveGitBinary();
	return cached;
}
