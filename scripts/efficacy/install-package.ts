import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../..", import.meta.url));

export function run(command: string, args: string[], cwd = ROOT): string {
	return execFileSync(command, args, {
		cwd,
		encoding: "utf8",
		env: { ...process.env, NPM_CONFIG_CACHE: join(tmpdir(), "skeleton-efficacy-npm-cache") },
	});
}

/** Copy installed runtime dependencies, never symlinks into the developer checkout. */
export function copyDependency(name: string, root: string, copied: Set<string>): void {
	if (copied.has(name)) return;
	copied.add(name);
	const source = join(ROOT, "node_modules", name);
	const manifest = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
	cpSync(source, join(root, "node_modules", name), { recursive: true, dereference: true });
	for (const dependency of Object.keys(manifest.dependencies ?? {}))
		copyDependency(dependency, root, copied);
}

/** Runtime dependencies the build leaves out of dist/cli.js, which npm installs beside it. */
function unbundledDependencies(): string[] {
	const build = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).scripts.build;
	return [...build.matchAll(/--external (\S+)/g)].map((match) => match[1]);
}

/**
 * Install the packed tarball as npm would, then build the catalog.
 * `initialize: false` keeps a repository's own Skeleton setup exactly as committed.
 */
export function installArtifact(
	tarball: string,
	root: string,
	{ initialize = true }: { initialize?: boolean } = {},
): void {
	const target = join(root, "node_modules/@csark0812/skeleton");
	rmSync(target, { recursive: true, force: true });
	mkdirSync(target, { recursive: true });
	run("tar", ["-xzf", tarball, "--strip-components=1", "-C", target]);
	const copied = new Set<string>();
	for (const name of unbundledDependencies()) copyDependency(name, root, copied);
	mkdirSync(join(root, "node_modules/.bin"), { recursive: true });
	// A real launcher avoids symlinks escaping or changing snapshot permissions.
	writeFileSync(
		join(root, "node_modules/.bin/skeleton"),
		'#!/bin/sh\nexec node "$(dirname "$0")/../@csark0812/skeleton/dist/cli.js" "$@"\n',
		{ mode: 0o755 },
	);
	if (initialize) run("node", [join(target, "dist/cli.js"), "init", "--no-skills"], root);
	run("node", [join(target, "dist/cli.js"), "catalog"], root);
}
