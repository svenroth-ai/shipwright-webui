import { lstatSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";

export function deployedLeadwright(serverDirectory: string): { root: string; checker: string } | undefined {
  try {
    const marker = path.join(serverDirectory, "leadwright-install.json");
    const info = lstatSync(marker);
    if (!info.isFile() || info.nlink !== 1 || info.size > 2048) return undefined;
    const data = JSON.parse(readFileSync(marker, "utf8"));
    if (data.version !== 1 || data.available !== true || typeof data.runtime !== "string" || !/^[a-f0-9]{40}-[a-f0-9]{40}$/.test(data.runtime)) return undefined;
    const directory = path.resolve(realpathSync(serverDirectory), "..", ".leadwright-runtime", data.runtime);
    const root = path.join(directory, "leadwright");
    const checker = path.join(directory, "shipwright-skill-check");
    if (path.relative(root, realpathSync(root)) !== "" || path.relative(checker, realpathSync(checker)) !== "" ||
        !lstatSync(path.join(root, "dist", "daemon", "index.js")).isFile()) return undefined;
    return { root, checker };
  } catch {
    return undefined;
  }
}
