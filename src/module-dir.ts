import { realpathSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The real folder of a module, from its `import.meta.url`. Under
 * `NODE_OPTIONS=--preserve-symlinks-main`, which sealed agent sandboxes set, a CLI started through
 * `node_modules/.bin/skeleton` reports the symlink's folder, so paths relative to it miss the
 * package. A sandbox that cannot resolve the real path keeps the reported folder.
 */
export function moduleDirectory(url: string): string {
	const path = fileURLToPath(url);
	try {
		return dirname(realpathSync(path));
	} catch {
		return dirname(path);
	}
}
