import { createHash, randomUUID } from "node:crypto";
import { constants, type BigIntStats } from "node:fs";
import { link, lstat, open, realpath, rename, unlink } from "node:fs/promises";
import path from "node:path";
import { lock } from "proper-lockfile";

export const PRINCIPAL_LIMIT = 128 * 1024;
// Leadwright lib/learnings-lines.ts uses this exact heading and the next H2 as its boundary.
const LEARNINGS = "## Learnings approved by the operator";
const sameFile = (a: BigIntStats, b: BigIntStats) => a.dev === b.dev && a.ino === b.ino;
const errorCode = (error: unknown) => (error as NodeJS.ErrnoException)?.code;

export class PrincipalError extends Error {
  constructor(readonly code: "principal_conflict" | "principal_path_unsafe" | "principal_invalid" | "principal_too_large" | "principal_busy") {
    super(code);
  }
}

type FileSnapshot = { revision: string; text: string; stat: BigIntStats };
export type OrgDocument = "profile" | "conventions";

type PrincipalParts = { before: string; approved: string; after: string };
export type PrincipalView = PrincipalParts & { revision: string | null };
export type PrincipalEdit = Pick<PrincipalView, "revision" | "before" | "after">;

function parts(text: string, document: OrgDocument): PrincipalParts {
  if (document === "conventions") return { before: text, approved: "", after: "" };
  const rows = [...text.matchAll(/[^\n]*(?:\n|$)/g)];
  const headings = rows.filter((row) => row[0].trimEnd() === LEARNINGS);
  if (headings.length > 1) throw new PrincipalError("principal_invalid");
  const first = headings[0];
  if (!first) return { before: text, approved: "", after: "" };
  const start = first.index;
  const end = rows.find((row) => row.index > start && row[0].startsWith("## "))?.index ?? text.length;
  return { before: text.slice(0, start), approved: text.slice(start, end), after: text.slice(end) };
}

function view(snapshot: FileSnapshot | null, document: OrgDocument): PrincipalView {
  return { revision: snapshot?.revision ?? null, ...parts(snapshot?.text ?? "", document) };
}

async function targetOf(leadsRoot: string, document: OrgDocument) {
  // Resolve only the server-configured root. The document name is never client input.
  const root = await realpath(leadsRoot);
  const stat = await lstat(root, { bigint: true });
  const verifyRoot = async () => {
    const current = await lstat(root, { bigint: true });
    if (!current.isDirectory() || !sameFile(stat, current) || await realpath(leadsRoot) !== root) {
      throw new PrincipalError("principal_path_unsafe");
    }
  };
  const choose = async () => {
    if (document === "conventions") return path.join(root, "conventions.md");
    const names = ["sharedprofile.md", "principal.md"];
    const present = await Promise.all(names.map(async (name) => {
      const file = path.join(root, name);
      const info = await lstat(file).catch((error: unknown) => {
        if (errorCode(error) === "ENOENT") return null;
        throw error;
      });
      if (info && (!info.isFile() || info.nlink !== 1)) throw new PrincipalError("principal_path_unsafe");
      return info ? file : null;
    }));
    if (present[0] && present[1]) throw new PrincipalError("principal_conflict");
    return present[0] ?? present[1] ?? path.join(root, names[0]!);
  };
  const file = await choose();
  const verifyTarget = async () => {
    await verifyRoot();
    if (await choose() !== file) throw new PrincipalError("principal_conflict");
  };
  return { file, verifyRoot, verifyTarget };
}

async function read(file: string): Promise<FileSnapshot | null> {
  // Open first. Only the descriptor validated against its directory entry is ever read.
  const fd = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)).catch(async (error: unknown) => {
    const code = errorCode(error);
    if (code === "ELOOP" || code === "EISDIR") throw new PrincipalError("principal_path_unsafe");
    if (code !== "ENOENT" && code !== "EPERM" && code !== "EACCES") throw error;
    // Windows can report a dangling link as missing. It must never qualify for creation.
    const entry = await lstat(file).catch((failure: unknown) => {
      if (errorCode(failure) === "ENOENT") return null;
      throw failure;
    });
    if (code === "ENOENT" && !entry) return null;
    if (entry && !entry.isFile()) throw new PrincipalError("principal_path_unsafe");
    throw new PrincipalError("principal_conflict");
  });
  if (!fd) return null;
  try {
    const stat = await fd.stat({ bigint: true });
    // On Windows O_NOFOLLOW is unavailable. The opened file must still have the same name and identity.
    const verify = async () => {
      const current = await lstat(file, { bigint: true });
      if (!stat.isFile() || !current.isFile() || current.nlink !== 1n || stat.nlink !== 1n ||
          !sameFile(stat, current)) throw new PrincipalError("principal_path_unsafe");
      if (current.mtimeNs !== stat.mtimeNs || current.ctimeNs !== stat.ctimeNs || current.size !== stat.size) {
        throw new PrincipalError("principal_conflict");
      }
    };
    await verify();
    if (stat.size > PRINCIPAL_LIMIT) throw new PrincipalError("principal_too_large");
    const buffer = Buffer.alloc(Number(stat.size) + 1);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await fd.read(buffer, length, buffer.length - length, length);
      if (bytesRead === 0) break;
      length += bytesRead;
    }
    await verify();
    if (length !== Number(stat.size)) throw new PrincipalError("principal_conflict");
    const bytes = buffer.subarray(0, length);
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      throw new PrincipalError("principal_invalid");
    }
    return { revision: createHash("sha256").update(bytes).digest("hex"), text, stat };
  } finally {
    await fd.close();
  }
}

export async function readPrincipal(leadsRoot: string, document: OrgDocument = "profile"): Promise<PrincipalView> {
  const target = await targetOf(leadsRoot, document);
  await target.verifyTarget();
  const snapshot = await read(target.file);
  await target.verifyTarget();
  return view(snapshot, document);
}

function assemble(current: PrincipalView, edit: PrincipalEdit, document: OrgDocument): string {
  let before = edit.before;
  if (current.approved && before && !before.endsWith("\n")) {
    before += current.approved.includes("\r\n") ? "\r\n" : "\n";
  }
  const candidate = before + current.approved + edit.after;
  if ((!current.approved && edit.after) || parts(candidate, document).approved !== current.approved ||
      candidate.includes("\0") || (current.revision === null && !candidate.trim())) throw new PrincipalError("principal_invalid");
  if (Buffer.byteLength(candidate) > PRINCIPAL_LIMIT) throw new PrincipalError("principal_too_large");
  return candidate;
}

export async function writePrincipal(leadsRoot: string, edit: PrincipalEdit, document: OrgDocument = "profile"): Promise<PrincipalView> {
  const target = await targetOf(leadsRoot, document);
  const { file, verifyRoot, verifyTarget } = target;
  await verifyTarget();
  // The existing file is checked before taking the lock. Missing is a valid precondition.
  await read(file);
  const marker = await lstat(file + ".lock").catch((error: unknown) => {
    if (errorCode(error) === "ENOENT") return null;
    throw error;
  });
  if (marker && !marker.isDirectory()) throw new PrincipalError("principal_path_unsafe");
  let compromised = false;
  // Leadwright realpaths an existing target. The canonical root and fixed basename give us
  // the same <principal.md>.lock even when the file is absent, without an empty placeholder.
  const release = await lock(file, { realpath: false, stale: 300_000, update: 1000,
    onCompromised: () => { compromised = true; } }).catch((error: unknown) => {
      if (errorCode(error) === "ELOCKED") throw new PrincipalError("principal_busy");
      throw error;
    });
  const migration = document === "profile" && path.basename(file) === "principal.md" ? path.join(path.dirname(file), "sharedprofile.md") : null;
  let releaseMigration: (() => Promise<void>) | undefined;
  const temp = file + "." + randomUUID() + ".tmp";
  let staged = false;
  try {
    await verifyTarget();
    if (migration) {
      // Keep the legacy lock while reserving the destination. No existing file
      // is adopted or overwritten; an interrupted publish leaves both for review.
      const migrationMarker = await lstat(migration + ".lock").catch((error: unknown) => { if (errorCode(error) === "ENOENT") return null; throw error; });
      if (migrationMarker && !migrationMarker.isDirectory()) throw new PrincipalError("principal_path_unsafe");
      releaseMigration = await lock(migration, { realpath: false, stale: 300_000, update: 1000,
        onCompromised: () => { compromised = true; } }).catch(() => { throw new PrincipalError("principal_busy"); });
      await verifyTarget();
    }
    const old = await read(file);
    const current = view(old, document);
    if (current.revision !== edit.revision) throw new PrincipalError("principal_conflict");
    const next = assemble(current, edit, document);
    if (!migration && next === old?.text) return current;
    const output = await open(temp, "wx", old ? Number(old.stat.mode & 0o777n) : 0o600);
    staged = true;
    let identity: BigIntStats;
    try {
      await output.writeFile(next, "utf8");
      identity = await output.stat({ bigint: true });
    } finally {
      await output.close();
    }
    await verifyTarget();
    const latest = await read(file);
    await verifyTarget();
    if (compromised || (latest?.revision ?? null) !== current.revision ||
        (old && latest && !sameFile(old.stat, latest.stat))) throw new PrincipalError("principal_conflict");
    const stagedFile = await lstat(temp, { bigint: true });
    if (!stagedFile.isFile() || stagedFile.nlink !== 1n || !sameFile(stagedFile, identity)) {
      throw new PrincipalError("principal_path_unsafe");
    }
    if (migration && old) {
      if (compromised) throw new PrincipalError("principal_conflict");
      await link(temp, migration).catch((error: unknown) => {
        if (errorCode(error) === "EEXIST") throw new PrincipalError("principal_conflict");
        throw error;
      });
      // The new file is durable before the old one is removed. Preserve both
      // if anything changed; never overwrite/delete a competing version.
      await verifyRoot();
      const published = await lstat(migration, { bigint: true });
      if (!published.isFile() || !sameFile(published, identity)) throw new PrincipalError("principal_conflict");
      const legacy = await read(file);
      if (compromised || !legacy || legacy.revision !== old.revision || !sameFile(legacy.stat, old.stat)) {
        throw new PrincipalError("principal_conflict");
      }
      await unlink(file);
    } else if (old) await rename(temp, file);
    else {
      // Publish create-if-missing exclusively, even if Leadwright just bootstrapped the target.
      await link(temp, file).catch((error: unknown) => {
        if (errorCode(error) === "EEXIST") throw new PrincipalError("principal_conflict");
        throw error;
      });
    }
    return { revision: createHash("sha256").update(next).digest("hex"), ...parts(next, document) };
  } finally {
    try {
      if (staged) { await verifyRoot(); await unlink(temp); }
    } catch { /* A replaced root or an already renamed staging file is left alone. */ }
    await releaseMigration?.().catch(() => undefined);
    await release().catch(() => undefined);
  }
}
