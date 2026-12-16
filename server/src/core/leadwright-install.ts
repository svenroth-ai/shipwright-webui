import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from "node:fs";
import path from "node:path";

function readReceipt(marker: string): string | undefined {
  const fd = openSync(marker, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const opened = fstatSync(fd, { bigint: true });
    if (!opened.isFile() || opened.nlink !== 1n || opened.size > 2048n) return undefined;
    // On Windows the open flags cannot reject symbolic links. The name must
    // still refer to the same regular file, and the read stays on the descriptor.
    const named = lstatSync(marker, { bigint: true });
    if (!named.isFile() || named.nlink !== 1n || named.dev !== opened.dev || named.ino !== opened.ino) return undefined;
    const expected = Number(opened.size);
    const bytes = Buffer.alloc(expected + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const count = readSync(fd, bytes, offset, bytes.length - offset, null);
      if (count === 0) break;
      offset += count;
    }
    return offset === expected ? bytes.toString("utf8", 0, offset) : undefined;
  } finally {
    closeSync(fd);
  }
}

export function deployedLeadwright(serverDirectory: string): { root: string; checker: string } | undefined {
  try {
    const resolvedServer = realpathSync(serverDirectory);
    const receipt = readReceipt(path.join(resolvedServer, "leadwright-install.json"));
    if (receipt === undefined) return undefined;
    const data = JSON.parse(receipt);
    if (data.version !== 1 || data.available !== true || typeof data.runtime !== "string" || !/^[a-f0-9]{40}-[a-f0-9]{40}$/.test(data.runtime)) return undefined;
    const directory = path.resolve(resolvedServer, "..", ".leadwright-runtime", data.runtime);
    const root = path.join(directory, "leadwright");
    const checker = path.join(directory, "shipwright-skill-check");
    if (path.relative(root, realpathSync(root)) !== "" || path.relative(checker, realpathSync(checker)) !== "" ||
        !lstatSync(path.join(root, "dist", "daemon", "index.js")).isFile()) return undefined;
    return { root, checker };
  } catch {
    return undefined;
  }
}
