/**
 * Which files and folders a Bash command searches. This reads the command text only, so it is an
 * estimate. When it cannot tell where a search reads, it names nothing: a missed search only delays
 * the context reminder to the next one, and a wrong one spends it.
 */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { basename, resolve } from "node:path";
import process from "node:process";

const HEREDOC = /(<<-?\s*(['"]?)(\w+)\2[^\n]*)\n[\s\S]*?\n\s*\3(?=\s|$)/g;
/** An operator, or a word made of quoted and bare pieces. */
const TOKEN = /(&&|\|[|&]?|[;&\n()])|((?:"(?:\\.|[^"\\])*"|'[^']*'|\\.|[^\s;&|()"'\\])+)/g;
const PIECE = /"((?:\\.|[^"\\])*)"|'([^']*)'|\\(.)/g;
/** Words before the command itself: keywords, wrappers, a `timeout` length, and assignments. */
const LEADING =
	/^(?:do|then|else|elif|if|while|until|time|!|\{|env|command|exec|sudo|nohup|export|local|declare|readonly|timeout|\d+(?:\.\d+)?[smhd]?|\w+=.*)$/s;
const LOOP = new Set(["while", "until"]);
const SEARCHES = new Set(["rg", "grep", "ag", "find"]);
const RECURSIVE = /^(?:-[a-zA-Z]*[rR][a-zA-Z]*|--(?:dereference-)?recursive)$/;
/** Flags whose value is the next word, and flags that replace the pattern argument. */
const TAKES_VALUE =
	/^(?:-[a-zA-Z]*[ABCmefgt]|--(?:(?:after-|before-)?context|max-count|max-depth|regexp|file|i?glob|type|type-not|include|exclude|exclude-dir))$/;
const REPLACES_PATTERN = /^(?:-[a-zA-Z]*[ef]|-e.+|--(?:regexp|file)(?:=.*)?|--files)$/;
const PRINTS_INFO = /^--(?:version|help)$/;
const REDIRECT = /^\d*(?:>{1,2}|<)(.*)$/s;
const ELSEWHERE = /^(?:[/~$]|\.\.(?:\/|$))/;

const unquote = (word) =>
	word.replace(PIECE, (_, ...pieces) => pieces.slice(0, 3).find((piece) => piece !== undefined));

/** A pipe feeds the next command, also across a newline, into `( … )`, and through a whole loop. */
function isPiped(operator, last) {
	if (operator === "|" || operator === "|&") return true;
	return last.piped && (last.words.length === 0 || last.loop);
}

function addWord(command, word) {
	if (command.words.length > 0 || !LEADING.test(word)) command.words.push(unquote(word));
	else if (LOOP.has(word)) command.loop = command.piped;
	else if (word.includes("=")) command.assigns.push(word);
}

/** The commands of a shell line in order, each with the operator before it. */
function commands(line) {
	const start = { operator: "", words: [], assigns: [], piped: false, loop: false };
	const list = [start];
	const text = line.replace(/\\\r?\n/g, " ").replace(HEREDOC, "$1");
	for (const [, operator, word] of text.matchAll(TOKEN)) {
		const last = list.at(-1);
		if (word) addWord(last, word);
		else {
			const loop = last.loop && last.words[0] !== "done";
			const piped = isPiped(operator, { ...last, loop });
			list.push({ operator, words: [], assigns: [], piped, loop });
		}
	}
	return list;
}

const locate = (path, dir) => resolve(dir, path.replace(/^~(?=\/|$)/, homedir()));

/** The folder after `cd`, or null when the text does not say which one it is. */
function changeFolder(target, dir) {
	if (target === undefined) return homedir();
	if (target === "-" || /[$`]/.test(target) || (dir === null && !/^[/~]/.test(target))) return null;
	const next = locate(target, dir ?? "/");
	return existsSync(next) ? next : null;
}

function withoutRedirects(args) {
	const kept = [];
	for (let i = 0; i < args.length; i += 1) {
		const redirect = args[i].match(REDIRECT);
		if (!redirect) kept.push(args[i]);
		else if (!redirect[1]) i += 1;
	}
	return kept;
}

/** `git grep`, with or without flags before `grep`, as the plain search it is. */
function gitSearch(args, dir) {
	let from = dir;
	let at = 0;
	for (; args[at]?.startsWith("-"); at += 1) {
		if (args[at] === "-C") from = changeFolder(args[at + 1], from);
		if (/^-[Cc]$/.test(args[at])) at += 1;
	}
	return { name: args[at] === "grep" ? "git grep" : "", args: args.slice(at + 1), from };
}

function plainSearch(words, dir) {
	const [name = "", ...args] = withoutRedirects(words);
	if (name === "git") return gitSearch(args, dir);
	return { name: SEARCHES.has(basename(name)) ? basename(name) : "", args, from: dir };
}

function findPaths(args) {
	const rest = args.slice(args.findIndex((arg) => !/^-[LHP]$/.test(arg)));
	const tests = rest.findIndex((arg) => /^[-!(]/.test(arg));
	return tests < 0 ? rest : rest.slice(0, tests);
}

/** The paths a search names, as written: not its flags, their values, or its pattern. */
function writtenPaths({ name, args }) {
	if (name === "find") return findPaths(args);
	const paths = args.filter((arg, i) => !(arg.startsWith("-") || TAKES_VALUE.test(args[i - 1])));
	return args.some((arg) => REPLACES_PATTERN.test(arg)) ? paths : paths.slice(1);
}

/** Whether a search that names no existing path reads the folder it runs in. */
function readsFolder({ name, args }, written) {
	// `git grep foo origin/main` names a commit, not a missing path.
	if (name === "git grep") return !written.some((path) => ELSEWHERE.test(path));
	return written.length === 0 && (name !== "grep" || args.some((arg) => RECURSIVE.test(arg)));
}

function searched({ words, piped }, dir) {
	const search = plainSearch(words, dir);
	if (!search.name || search.args.some((arg) => PRINTS_INFO.test(arg))) return [];
	const written = writtenPaths(search);
	const known = written.filter((path) => search.from !== null || /^[/~]/.test(path));
	const existing = known
		.map((path) => locate(path.replace(/[^/]*[*?[{].*$/s, "") || ".", search.from ?? "/"))
		.filter((path) => existsSync(path));
	if (existing.length > 0) return existing;
	return !piped && search.from !== null && readsFolder(search, written) ? [search.from] : [];
}

/** Tracks the folder the next command runs in. A subshell's `cd` ends with it. */
function folders(cwd) {
	const outer = [];
	let dir = cwd;
	return {
		enter(operator) {
			if (operator === "(") outer.push(dir);
			if (operator === ")" && outer.length > 0) dir = outer.pop();
			return dir;
		},
		/** Applies `cd`, `pushd` or `popd`. False for any other command. */
		change([name, target]) {
			if (!["cd", "pushd", "popd"].includes(name)) return false;
			dir = name === "popd" ? null : changeFolder(target, dir);
			return true;
		},
	};
}

/** Reads assignments and fills in variables this command line or the environment sets. */
function variables() {
	const values = new Map();
	const expand = (text) =>
		text.replace(/\$\{?(\w+)\}?/g, (all, name) => values.get(name) ?? process.env[name] ?? all);
	const assign = (word) => {
		const at = word.indexOf("=");
		values.set(word.slice(0, at), expand(unquote(word.slice(at + 1))));
	};
	return { expand, assign };
}

/** The existing files and folders that the commands of `line`, started in `cwd`, search. */
export function searchedPaths(line, cwd) {
	const { expand, assign } = variables();
	const place = folders(cwd);
	return commands(line).flatMap(({ operator, assigns, words: written, piped }) => {
		const dir = place.enter(operator);
		assigns.forEach(assign);
		const words = written.map(expand);
		return place.change(words) ? [] : searched({ words, piped }, dir);
	});
}
