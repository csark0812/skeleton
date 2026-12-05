import { afterEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveGitBinary } from "../git-binary.ts";

let roots: string[] = [];

afterEach(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
	roots = [];
});

function developerDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "skeleton-developer-"));
	roots.push(dir);
	mkdirSync(join(dir, "usr/bin"), { recursive: true });
	writeFileSync(join(dir, "usr/bin/git"), "");
	return dir;
}

describe("resolveGitBinary", () => {
	it("runs plain git off macOS", () => {
		expect(resolveGitBinary({ PATH: "/usr/bin", DEVELOPER_DIR: developerDir() }, "linux")).toBe(
			"git",
		);
	});

	it("keeps a git that comes before the macOS launcher on PATH", () => {
		const dir = developerDir();
		expect(
			resolveGitBinary({ PATH: `${dir}/usr/bin:/usr/bin`, DEVELOPER_DIR: dir }, "darwin"),
		).toBe("git");
	});

	it("starts the developer folder's git in place of the macOS launcher", () => {
		// The launcher's path is fixed; a machine without any /usr/bin/git cannot stand in for it.
		const launcherPresent = existsSync("/usr/bin/git");
		const dir = developerDir();
		expect(resolveGitBinary({ PATH: "/usr/bin", DEVELOPER_DIR: dir }, "darwin")).toBe(
			launcherPresent ? join(dir, "usr/bin/git") : "git",
		);
	});
});
