import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { moduleDirectory } from "../module-dir.ts";

let roots: string[] = [];

afterEach(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
	roots = [];
});

describe("moduleDirectory", () => {
	it("returns the real folder of a module reached through a bin symlink", () => {
		const root = realpathSync(mkdtempSync(join(tmpdir(), "skeleton-module-dir-")));
		roots.push(root);
		mkdirSync(join(root, "pkg/dist"), { recursive: true });
		mkdirSync(join(root, "bin"));
		writeFileSync(join(root, "pkg/dist/cli.js"), "");
		symlinkSync("../pkg/dist/cli.js", join(root, "bin/skeleton"));
		// --preserve-symlinks-main reports the symlink's own path as import.meta.url.
		expect(moduleDirectory(pathToFileURL(join(root, "bin/skeleton")).href)).toBe(
			join(root, "pkg/dist"),
		);
	});

	it("keeps the reported folder when the real path cannot be resolved", () => {
		expect(moduleDirectory("file:///no/such/folder/cli.js")).toBe("/no/such/folder");
	});
});
