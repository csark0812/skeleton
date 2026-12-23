/**
 * Whether a Bash command edits a file of the work. Agents often edit with Bash instead of the `Edit`
 * tool, but most Bash writes are logs, scratch files, or probes. This reads the command text only,
 * so it is an estimate; the shapes below are the ones seen in real sessions.
 */
const HEREDOC = /(<<-?\s*(['"]?)(\w+)\2[^\n]*)\n[\s\S]*?\n\s*\3(?=\s|$)/g;
const QUOTED = /"(?:\\.|[^"\\])*"|'[^']*'/g;
const ASSIGNED =
	/(?:^|[\s;&(])(?:for\s+)?([A-Za-z_]\w*)(?:\s*=\s*|\s+in\s+)("[^"\n]*"|'[^'\n]*'|[^\s;&|]+)/g;
const TEMP =
	/^(?:\/private)?\/(?:tmp|var\/folders)(?:\/|$)|^\$\{?TMPDIR|mktemp|mkdtemp|tempfile|tmpdir\(/;
const REDIRECT = /(?<![-=<\d])>{1,2}\s*([^\s;&|<>()]+)/g;
const IN_PLACE = /^(?:sed|perl)\b.*\s(?:-[nErszpelaw0]*i|--in-place)/;
const GIT_APPLY = /^git\s+apply\b(?!.*--(?:check|stat))/;
const GIT_REPO = /^git\s+(?:clone|worktree\s+add)\b/;
const RUNS_SCRIPT = /(?:^|[\s;&|(])(?:python3?|node|bun|deno|ruby)\s/;
/** Each captures what the script writes to. */
const SCRIPT_WRITES = [
	/\bopen\(\s*([^,\n]+),\s*(?:mode\s*=\s*)?['"][wa]/g,
	/((?:Path\([^)\n]*\)|\b\w+))\.write_(?:text|bytes)\(/g,
	/\b(?:writeFile(?:Sync)?|Bun\.write)\(\s*([^,\n]+)/g,
];

const unquote = (text) => text.replace(/^["']|["']$/g, "");
const plain = (path) => path.replace(/^\/private\//, "/").replace(/\/+$/, "");

function assignments(command) {
	const values = new Map();
	for (const [, name, value] of command.matchAll(ASSIGNED)) values.set(name, unquote(value));
	return values;
}

function expand(text, values) {
	return text.replace(/\$\{?(\w+)\}?/g, (whole, name) => values.get(name) ?? whole);
}

function locate(path, dir) {
	return /^[/$~]/.test(path) || !dir ? path : `${dir}/${path.replace(/^\.\//, "")}`;
}

/** The commands in order, without heredoc bodies or quoted text, each with the folder it runs in. */
function steps(command, cwd, values) {
	const shell = command
		.replace(HEREDOC, "$1")
		.replace(QUOTED, (text) => (/[\s;&|<>]/.test(text) ? '""' : text));
	let dir = cwd;
	return shell.split(/&&|\|\||[;|\n]/).map((part) => {
		const text = expand(part.trim().replace(/^(?:(?:do|then|else)\s+|[({]\s*)+/, ""), values);
		const target = text.match(/^cd\s+([^\s)]+)/)?.[1];
		if (target) dir = locate(unquote(target), dir);
		return { text, dir, words: text.split(/\s+/).map(unquote) };
	});
}

function repoFolders({ text, dir, words }) {
	if (!text.startsWith("git ")) return [];
	const named = GIT_REPO.test(text) || words[1] === "-C" ? words.slice(2) : [];
	return [dir, ...named];
}

/** Temp folders where git ran are clones or worktrees, so writes there are the work. */
function rememberRepos(list, repos) {
	for (const path of list.flatMap(repoFolders)) if (TEMP.test(path)) repos.add(plain(path));
}

function isWork(path, dir, repos) {
	const full = locate(path, dir);
	if (!TEMP.test(full)) return true;
	return [...repos].some((repo) => `${plain(full)}/`.startsWith(`${repo}/`));
}

/** A probe: a later command in the same call deletes the file or puts the old one back. */
function undone(path, later) {
	return later.some(({ text, words }) =>
		/^(?:rm|git\s+(?:checkout|restore))\s/.test(text)
			? words.includes(path)
			: /^(?:mv|cp)\s/.test(text) && words.at(-1) === path,
	);
}

function targets({ text, words }) {
	const files = [...text.matchAll(REDIRECT)].map(([, path]) => unquote(path));
	if (words[0] === "tee")
		files.push(words.find((word, i) => i > 0 && !word.startsWith("-")) ?? "$");
	const written = files.filter((path) => !/^(?:\$|\/dev\/)|\.log$/.test(path));
	if (IN_PLACE.test(text)) written.push(words.at(-1));
	if (GIT_APPLY.test(text)) written.push(".");
	return written;
}

/** The path a script writes to, as far as its text shows: a literal, or a variable set to one. */
function scriptTargets(command, values) {
	return SCRIPT_WRITES.flatMap((pattern) =>
		[...command.matchAll(pattern)].map(([, expression]) => {
			const name = expression.match(/^(?:Path\()?(\w+)\)*$/)?.[1];
			const source = values.get(name) ?? expression;
			return source.match(/["']([^"'\n]+)/)?.[1] ?? source;
		}),
	);
}

/** `repos` is remembered across a session's commands; `cwd` is the folder the command starts in. */
export function editsWithShell(command, cwd, repos) {
	const values = assignments(command);
	const list = steps(command, cwd, values);
	rememberRepos(list, repos);
	const edits = (path, dir, later) => isWork(path, dir, repos) && !undone(path, later);
	if (
		list.some((step, i) => targets(step).some((path) => edits(path, step.dir, list.slice(i + 1))))
	)
		return true;
	if (!RUNS_SCRIPT.test(command)) return false;
	const { dir } = list.find(({ text }) => RUNS_SCRIPT.test(text)) ?? list.at(-1);
	return scriptTargets(command, values).some((path) => edits(path, dir, list));
}
