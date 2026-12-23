import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { mergePrecommitConfig } from "./merge-precommit.ts";
import { type MergeAction, mergePackageJsonScripts } from "./merge-scripts.ts";
import { resolvePackageRoot, resolveTemplatesDir } from "./package-paths.ts";
import { skillsAddArgs } from "./skills-args.ts";

const TEMPLATES_DIR = resolveTemplatesDir();
const SKELETON_AGENT_GUIDE = `\n<!-- skeleton: context-guide -->\n## Skeleton context\n\nMake \`npx --no-install skeleton context "<topic>"\` the first repository command. A review bundle from \`skeleton review prepare\` replaces this step, so do not run \`context\` while following one. Use \`--path\` only for a known implementation path and \`--staged\` for staged-code questions. Never combine a topic with \`--path\`. Returned document, source, and test excerpts are already read; do not read those files again unless an action requires a complete review. A \`whole-file\` excerpt is the entire file. \`reference\` lines list every tracked file and line naming an identifier from the request; for a rename or removal, change exactly those lines without searching again. Do not rerun context or search, list, or read returned paths when the packet contains a document, source, and test and has no relevant review gap or omitted evidence; edit directly from that packet. Complete every \`action\` line and verify it against the final files. Preserve existing work. For read-only work, answer immediately when the returned evidence fully answers a read-only request. Do not run repository-wide searches, file listings, or status checks to reconfirm a complete result. For changes: If a test is returned, make the edits and run only the returned \`test-command\` once without progress narration between the edits and test. Stop when it passes. Inspect again only when that test fails, and inspect only the failure-specific region. Otherwise use one combined command to find and read the focused test. Do not run Skeleton audits or validation unless the user requested them or the focused test fails.\n\nA packet with review actions or omitted evidence is incomplete. Resolve relevant gaps before relying on active implementation claims. Preserve historical alternatives and future aspirations as qualified intent. A \`current\` status means the declared sources are unchanged, not that the document agrees with them. Source changes need declared \`review-deps\` and source-triggered validation in the consumer.\n\nWhen context returns \`no-context\`, inspect code, tests, and nearby docs to find the canonical owner. Repair an existing owner's summary, content, or \`review-deps\`; create an owner only for durable features, policies, workflows, or architectural contracts. Include a \`source-of-truth\` summary and appropriate \`review-deps\`; a \`--path\` miss needs an owning document. For read-only tasks, report the gap and proposed follow-up without editing. Skip one-off debugging details and transient implementation facts. Rerun the exact context request until it returns the owner.\n\nWhen you open a pull request, open it as a draft, then run \`npx --no-install skeleton review prepare --base <base branch>\` and give its output to as many fresh reviewers as it says to start. Let every review finish, post the findings as pull request comments, then fix them and record each outcome in its thread. Ask the user about a \`decision\` finding they did not request. When the Skeleton skill is installed, follow its review steps; they cover the rest. A human-review path needs a person; do not approve it or mark the pull request ready.\n`;

function withSkeletonAgentGuide(contents: string): string {
	if (contents.includes("<!-- skeleton: context-guide -->")) return contents;
	return `${contents.trimEnd()}\n${SKELETON_AGENT_GUIDE}`;
}

interface InitOptions {
	cwd?: string;
	skills?: boolean;
	noSkills?: boolean;
	skillsFlags?: string[];
	runSkillsCommand?: (args: string[], cwd: string) => number;
}

interface InitResult {
	scaffold: "created" | "skipped";
	scripts: MergeAction;
	skills: "installed" | "skipped";
	precommit: MergeAction;
	agentGuide: "added" | "skipped";
	gitignore: "added" | "skipped";
}

const CATALOG_IGNORE = ".skeleton/catalog.md";

/** The catalog is regenerated on every local audit, so committing it only adds diff churn. */
function ignoreCatalog(cwd: string): "added" | "skipped" {
	const path = join(cwd, ".gitignore");
	const current = existsSync(path) ? readFileSync(path, "utf8") : "";
	if (current.split(/\r?\n/).some((line) => line.trim() === CATALOG_IGNORE)) return "skipped";
	const separator = current === "" || current.endsWith("\n") ? "" : "\n";
	writeFileSync(path, `${current}${separator}${CATALOG_IGNORE}\n`);
	return "added";
}

function writeScaffold(cwd: string): "created" | "skipped" {
	const skeletonDir = join(cwd, ".skeleton");
	mkdirSync(skeletonDir, { recursive: true });

	let created = false;
	const tomlPath = join(cwd, "skeleton.toml");
	const legacyYaml = join(skeletonDir, "config.yaml");
	if (!(existsSync(tomlPath) || existsSync(legacyYaml))) {
		copyFileSync(join(TEMPLATES_DIR, "skeleton.toml"), tomlPath);
		created = true;
	}

	return created ? "created" : "skipped";
}

function assertPackageResolvable(cwd: string): void {
	const pkgPath = join(cwd, "package.json");
	if (!existsSync(pkgPath)) return;
	const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as {
		devDependencies?: Record<string, string>;
		dependencies?: Record<string, string>;
	};
	const hasDep =
		pkg.devDependencies?.["@csark0812/skeleton"] || pkg.dependencies?.["@csark0812/skeleton"];
	if (!hasDep) {
		try {
			resolvePackageRoot();
		} catch {
			console.error(
				"warning: @csark0812/skeleton not found in package.json — install with npm install -D @csark0812/skeleton",
			);
		}
	}
}

function mergeAgentGuide(cwd: string): InitResult["agentGuide"] {
	const path = join(cwd, "AGENTS.md");
	const existing = existsSync(path) ? readFileSync(path, "utf8") : "# Agent entry\n";
	if (existing.includes("<!-- skeleton: context-guide -->")) return "skipped";
	writeFileSync(path, withSkeletonAgentGuide(existing), "utf8");
	return "added";
}

export { skillsAddArgs } from "./skills-args.ts";

function runSkillsAdd(args: string[], cwd: string): number {
	const result = spawnSync("npx", args, {
		cwd,
		stdio: "inherit",
		shell: false,
	});
	return result.status ?? 1;
}

function installSkillsIfRequested(options: InitOptions, cwd: string): InitResult["skills"] {
	if (!(options.skills && !options.noSkills)) return "skipped";
	const args = skillsAddArgs({
		skillsFlags: options.skillsFlags,
		source: resolvePackageRoot(),
	});
	const run = options.runSkillsCommand ?? runSkillsAdd;
	const exitCode = run(args, cwd);
	if (exitCode !== 0) throw new Error(`skills install failed: npx ${args.join(" ")}`);
	console.log("init: installed /skeleton skill");
	return "installed";
}

export function runInit(options: InitOptions = {}): InitResult {
	const cwd = options.cwd ?? process.cwd();
	assertPackageResolvable(cwd);

	const scaffold = writeScaffold(cwd);
	const scripts = mergePackageJsonScripts(cwd);
	const precommit = mergePrecommitConfig(cwd);
	const agentGuide = mergeAgentGuide(cwd);
	const gitignore = ignoreCatalog(cwd);

	if (scaffold === "created") {
		console.log("init: wrote skeleton.toml");
	} else {
		console.log("init: skeleton.toml or .skeleton/ already present — skipped scaffold write");
	}

	if (scripts === "updated") {
		console.log("init: merged validate/audit scripts into package.json");
	}

	if (precommit === "added") {
		console.log("init: wrote .pre-commit-config.yaml (run pre-commit install once per machine)");
	} else if (precommit === "updated") {
		console.log("init: added skeleton validate hook to .pre-commit-config.yaml");
	}
	if (agentGuide === "added") console.log("init: added Skeleton context guidance to AGENTS.md");
	if (gitignore === "added") console.log(`init: added ${CATALOG_IGNORE} to .gitignore`);

	const skills = installSkillsIfRequested(options, cwd);
	return { scaffold, scripts, skills, precommit, agentGuide, gitignore };
}
