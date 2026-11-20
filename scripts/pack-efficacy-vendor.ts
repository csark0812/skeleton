import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HISTORY_TASKS } from "./efficacy/history.ts";
import { copyDependency, installArtifact, ROOT, run } from "./efficacy/install-package.ts";

const FIXTURES = join(ROOT, "tests/fixtures/efficacy");
const TREATMENTS = [
	"drift/skeleton",
	"efficiency/package-head",
	"postprint-applications/package-head",
	"doc-reference/skeleton",
	"review-change/skeleton",
	"review-notifications/skeleton",
	"review-real/skeleton",
	"conflict/unmarked",
	"conflict/single-marker",
	"conflict/duplicate-markers",
	"tradeoffs/truncated/skeleton",
	"tradeoffs/missing/skeleton",
	"tradeoffs/trivial/skeleton",
	...HISTORY_TASKS.map((task) => `history/${task.name}/skeleton`),
];

function packageName(specifier: string): string {
	const parts = specifier.split("/");
	return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

/** Installed packages that historical Skeleton source imports; it runs unbundled, so it needs them all. */
function sourcePackageImports(srcDir: string): string[] {
	const sources = readdirSync(srcDir, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
		.map((entry) => readFileSync(join(entry.parentPath, entry.name), "utf8"));
	const names = sources.flatMap((text) =>
		[...text.matchAll(/from "([^"./][^"]*)"/g)].map(([, specifier]) => packageName(specifier)),
	);
	return [...new Set(names)]
		.filter((name) => existsSync(join(ROOT, "node_modules", name, "package.json")))
		.sort();
}

if (!existsSync(join(ROOT, "dist/cli.js")))
	throw new Error("Build Skeleton before preparing the package.");
const temp = mkdtempSync(join(tmpdir(), "skeleton-efficacy-pack-"));
try {
	const packed = JSON.parse(
		run("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", temp]),
	);
	const tarball = join(temp, packed[0].filename);
	mkdirSync(join(FIXTURES, "tradeoffs/adoption/skeleton/vendor"), { recursive: true });
	cpSync(tarball, join(FIXTURES, "tradeoffs/adoption/skeleton/vendor/skeleton.tgz"));
	writeFileSync(
		join(FIXTURES, "package-artifact.json"),
		JSON.stringify(
			{
				name: packed[0].name,
				version: packed[0].version,
				shasum: packed[0].shasum,
				integrity: packed[0].integrity,
			},
			null,
			2,
		) + "\n",
	);
	for (const relative of TREATMENTS) installArtifact(tarball, join(FIXTURES, relative));
	for (const task of HISTORY_TASKS) {
		for (const side of ["control", "skeleton"]) {
			const root = join(FIXTURES, "history", task.name, side);
			const copied = new Set<string>();
			for (const name of sourcePackageImports(join(root, "src")))
				copyDependency(name, root, copied);
		}
	}
	console.log(`Prepared Skeleton sides from ${packed[0].filename} (${packed[0].shasum}).`);
} finally {
	rmSync(temp, { recursive: true, force: true });
}
