/// <reference types="node" />
import { constants, type Stats } from "node:fs";
import {
  lstat,
  open,
  opendir,
  readlink,
  realpath,
  type FileHandle,
} from "node:fs/promises";
import path from "node:path";
import type { FilesInput, FilesResult } from "../shared/files-rpc.ts";
import { imageFits, sniff } from "./preview.ts";
import { holdsPrivateKey, isPrivate, isPrivateRoot } from "./secrets.ts";

export const MAX_ENTRIES = 1_000;
export const MAX_SCANNED = 20_000;
export const MAX_TEXT_BYTES = 512 * 1024;
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_PDF_BYTES = 10 * 1024 * 1024;
const MAX_PATH = 4_096;
const HEAD_BYTES = 64;
const ROOT_TIMEOUT_MS = 5_000;

type ErrorCode = Extract<FilesResult, { kind: "error" }>["code"];

class Refused extends Error {
  code: ErrorCode;
  constructor(code: ErrorCode) {
    super(code);
    this.code = code;
  }
}

function codeOf(error: unknown): ErrorCode {
  if (error instanceof Refused) return error.code;
  const code = (error as NodeJS.ErrnoException | null)?.code;
  if (code === "ENOENT" || code === "ENOTDIR") return "missing";
  if (code === "ELOOP") return "blocked";
  return "unavailable";
}

// The client names a relative path with "/" separators and nothing to resolve.
export function segmentsOf(relative: string) {
  if (relative === "") return [];
  if (relative.length > MAX_PATH || relative.includes("\0"))
    throw new Refused("blocked");
  const segments = relative.split("/");
  for (const name of segments)
    if (
      !name ||
      name === "." ||
      name === ".." ||
      (path.sep === "\\" && /[\\:]/.test(name))
    )
      throw new Refused("blocked");
  return segments;
}

export async function rootOf(cwd: string) {
  if (!path.isAbsolute(cwd)) throw new Refused("unavailable");
  const root = await realpath(cwd).catch(() => {
    throw new Refused("unavailable");
  });
  if (
    root === path.parse(root).root ||
    /^\/(dev|proc|sys)(\/|$)/.test(root) ||
    isPrivateRoot(root.split(path.sep))
  )
    throw new Refused("blocked");
  return root;
}

// Check every component. A link anywhere on the way could leave the project.
async function locate(root: string, segments: string[], hidden: boolean) {
  let target = root;
  let stats = await lstat(root);
  for (const [i, name] of segments.entries()) {
    if (!hidden && name.startsWith(".")) throw new Refused("blocked");
    // Refuse before touching the disk, so an error never confirms a secret.
    if (isPrivate(name, true) || (i === segments.length - 1 && isPrivate(name, false)))
      throw new Refused("blocked");
    target = path.join(target, name);
    stats = await lstat(target);
    if (stats.isSymbolicLink()) throw new Refused("blocked");
    if (i < segments.length - 1 && !stats.isDirectory())
      throw new Refused("missing");
  }
  return { target, stats };
}

async function list(target: string, stats: Stats, hidden: boolean): Promise<FilesResult> {
  if (!stats.isDirectory()) throw new Refused("unsupported");
  const entries: { name: string; directory: boolean }[] = [];
  let scanned = 0;
  let truncated = false;
  const directory = await opendir(target);
  // Leaving the loop closes the handle, including after an error.
  for await (const entry of directory) {
    if (++scanned > MAX_SCANNED) {
      truncated = true;
      break;
    }
    if (!hidden && entry.name.startsWith(".")) continue;
    let folder = entry.isDirectory();
    let file = entry.isFile();
    if (!folder && !file) {
      if (
        entry.isSymbolicLink() ||
        entry.isFIFO() ||
        entry.isSocket() ||
        entry.isBlockDevice() ||
        entry.isCharacterDevice()
      )
        continue;
      // Some file systems do not report a type while listing.
      const info = await lstat(path.join(target, entry.name)).catch(() => null);
      folder = !!info?.isDirectory();
      file = !!info?.isFile();
      if (!folder && !file) continue;
    }
    // A linked worktree has a ".git" file, so test both lists for files.
    if (isPrivate(entry.name, true) || (file && isPrivate(entry.name, false)))
      continue;
    entries.push({ name: entry.name, directory: folder });
  }
  // The folder may have been swapped for a link while it was being read.
  const after = await lstat(target);
  if (
    after.dev !== stats.dev ||
    after.ino !== stats.ino ||
    (await realpath(target)) !== target
  )
    throw new Refused("blocked");
  entries.sort(
    (a, b) =>
      Number(b.directory) - Number(a.directory) ||
      a.name.localeCompare(b.name, "en", { numeric: true }),
  );
  if (entries.length > MAX_ENTRIES) truncated = true;
  return { kind: "directory", entries: entries.slice(0, MAX_ENTRIES), truncated };
}

export async function readUpTo(handle: FileHandle, limit: number) {
  const data = Buffer.alloc(limit);
  let filled = 0;
  while (filled < limit) {
    const { bytesRead } = await handle.read(data, filled, limit - filled, filled);
    if (!bytesRead) break;
    filled += bytesRead;
  }
  return data.subarray(0, filled);
}

export async function openChecked(target: string, stats: Stats) {
  // O_NONBLOCK keeps a pipe that replaced the file from holding the request.
  const handle = await open(
    target,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  );
  try {
    const opened = await handle.stat();
    const actual =
      process.platform === "linux"
        ? await readlink("/proc/self/fd/" + handle.fd)
        : await realpath(target);
    if (
      !opened.isFile() ||
      opened.nlink > 1 ||
      opened.dev !== stats.dev ||
      opened.ino !== stats.ino ||
      actual !== target
    )
      throw new Refused("blocked");
    return { handle, size: opened.size };
  } catch (error) {
    await handle.close();
    throw error;
  }
}

async function read(target: string, stats: Stats): Promise<FilesResult> {
  if (!stats.isFile()) throw new Refused("unsupported");
  const { handle, size } = await openChecked(target, stats);
  try {
    const media = sniff(await readUpTo(handle, Math.min(size, HEAD_BYTES)));
    if (media) {
      const pdf = media === "application/pdf";
      if (size > (pdf ? MAX_PDF_BYTES : MAX_IMAGE_BYTES))
        throw new Refused("large");
      const data = await readUpTo(handle, size);
      if (!pdf) {
        const fits = imageFits(media, data);
        if (fits === null) throw new Refused("unsupported");
        if (!fits) throw new Refused("large");
      }
      return {
        kind: pdf ? "pdf" : "image",
        uri: "data:" + media + ";base64," + data.toString("base64"),
      };
    }
    const data = await readUpTo(handle, Math.min(size, MAX_TEXT_BYTES));
    if (data.includes(0)) throw new Refused("unsupported");
    const truncated = size > data.length;
    let text: string;
    try {
      // "stream" tolerates a character cut in half at the limit.
      text = new TextDecoder("utf-8", { fatal: true }).decode(data, {
        stream: truncated,
      });
    } catch {
      throw new Refused("unsupported");
    }
    if (holdsPrivateKey(text)) throw new Refused("blocked");
    return { kind: "text", text, truncated };
  } finally {
    await handle.close();
  }
}

export async function resolveAgentRoot(
  agentId: string,
  expectedCwd: string,
  lookup: (agentId: string) => Promise<string | null>,
): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const cwd = await Promise.race([
      lookup(agentId),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), ROOT_TIMEOUT_MS);
      }),
    ]).catch(() => null);
    if (!cwd || cwd !== expectedCwd) throw new Refused("unavailable");
    return await rootOf(cwd);
  } finally {
    clearTimeout(timer);
  }
}

// `lookup` asks the daemon for the agent's folder. The client's copy only has
// to match it, and never decides what may be read.
export async function browse(
  input: FilesInput,
  lookup: (agentId: string) => Promise<string | null>,
): Promise<FilesResult> {
  try {
    const segments = segmentsOf(input.path);
    const root = await resolveAgentRoot(input.agentId, input.cwd, lookup);
    const { target, stats } = await locate(root, segments, input.hidden);
    return input.action === "list"
      ? await list(target, stats, input.hidden)
      : await read(target, stats);
  } catch (error) {
    // Raw errors carry absolute paths. Send only the code.
    return { kind: "error", code: codeOf(error) };
  }
}
