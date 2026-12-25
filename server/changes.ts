/// <reference types="node" />
import { execFile } from "node:child_process";
import { lstat, realpath } from "node:fs/promises";
import path from "node:path";
import type {
  ChangeEntry,
  ChangesInput,
  ChangesResult,
} from "../shared/files-rpc.ts";
import {
  openChecked,
  readUpTo,
  resolveAgentRoot,
  segmentsOf,
} from "./files.ts";
import { sniff } from "./preview.ts";
import { holdsPrivateKey, isPrivate } from "./secrets.ts";

export const MAX_CHANGES = 500;
export const MAX_DIFF_BYTES = 512 * 1024;
const GIT_TIMEOUT_MS = 5_000;
const GIT_MAX_BUFFER = 2 * 1024 * 1024;
const HEAD_BYTES = 64;

const NULL_DEVICE = process.platform === "win32" ? "NUL" : "/dev/null";

const GIT_SAFE_ARGS = [
  "--no-optional-locks",
  "--literal-pathspecs",
  "-c",
  "core.fsmonitor=false",
  "-c",
  `core.hooksPath=${NULL_DEVICE}`,
  "-c",
  "core.quotepath=false",
  "-c",
  "diff.autoRefreshIndex=false",
  "-c",
  "diff.external=",
  "-c",
  "diff.mnemonicPrefix=false",
  "-c",
  "diff.noprefix=false",
  "-c",
  "diff.relative=false",
  "-c",
  "core.pager=cat",
  "-c",
  "color.ui=false",
] as const;

type ErrorCode = Extract<ChangesResult, { kind: "error" }>["code"];

class ChangeRefused extends Error {
  code: ErrorCode;
  constructor(code: ErrorCode) {
    super(code);
    this.code = code;
  }
}

function errorCodeOf(error: unknown): ErrorCode {
  if (error instanceof ChangeRefused) return error.code;
  const code = (error as { code?: unknown } | null)?.code;
  if (
    code === "unavailable" ||
    code === "not_repo" ||
    code === "blocked" ||
    code === "large" ||
    code === "missing"
  ) {
    return code;
  }
  if (code === "ENOENT" || code === "ENOTDIR") return "missing";
  if (code === "ELOOP") return "blocked";
  return "unavailable";
}

function isPathPrivate(segments: readonly string[]): boolean {
  for (let i = 0; i < segments.length; i += 1) {
    const name = segments[i];
    if (isPrivate(name, true)) return true;
    if (i === segments.length - 1 && isPrivate(name, false)) return true;
  }
  return false;
}

async function checkSegmentsOnDisk(
  root: string,
  segments: readonly string[],
  allowMissing: boolean,
  requireRegularFile = false,
): Promise<{ target: string; exists: boolean }> {
  let cur = root;
  for (let i = 0; i < segments.length; i += 1) {
    cur = path.join(cur, segments[i]);
    let info;
    try {
      info = await lstat(cur);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | null)?.code;
      if (allowMissing && code === "ENOENT") {
        return { target: cur, exists: false };
      }
      throw new ChangeRefused(code === "ENOENT" || code === "ENOTDIR" ? "missing" : "blocked");
    }
    if (info.isSymbolicLink()) throw new ChangeRefused("blocked");
    if (i < segments.length - 1 && !info.isDirectory()) {
      throw new ChangeRefused("missing");
    }
    if (i === segments.length - 1) {
      if (requireRegularFile && !info.isFile()) {
        throw new ChangeRefused("blocked");
      }
      if (info.isFile() && info.nlink > 1) {
        throw new ChangeRefused("blocked");
      }
    }
  }
  return { target: cur, exists: true };
}

function gitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    GIT_TERMINAL_PROMPT: "0",
  };
  for (const key of ["PATH", "HOME", "USER", "LANG", "LC_ALL", "SystemRoot", "COMSPEC", "TMPDIR", "TEMP", "TMP"]) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  return env;
}

function runGit(
  cwd: string,
  args: readonly string[],
): Promise<{ stdout: Buffer; stderr: string; exitCode: number }> {
  return new Promise((resolve, reject) => {
    execFile(
      "git",
      [...GIT_SAFE_ARGS, ...args],
      {
        cwd,
        env: gitEnv(),
        timeout: GIT_TIMEOUT_MS,
        maxBuffer: GIT_MAX_BUFFER,
        encoding: "buffer",
      },
      (error, stdout, stderr) => {
        const outBuf = Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout ?? "");
        const errText = Buffer.isBuffer(stderr) ? stderr.toString("utf8") : String(stderr ?? "");
        if (!error) {
          resolve({ stdout: outBuf, stderr: errText, exitCode: 0 });
          return;
        }
        const errObj = error as NodeJS.ErrnoException & {
          code?: string | number;
          killed?: boolean;
        };
        if (errObj.code === "ENOENT") {
          reject(new ChangeRefused("unavailable"));
          return;
        }
        if (errObj.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
          reject(new ChangeRefused("large"));
          return;
        }
        if (errObj.killed) {
          reject(new ChangeRefused("unavailable"));
          return;
        }
        if (typeof errObj.code === "number") {
          resolve({ stdout: outBuf, stderr: errText, exitCode: errObj.code });
          return;
        }
        reject(new ChangeRefused("unavailable"));
      },
    );
  });
}

async function resolveRepoPrefix(root: string): Promise<{ prefix: string; hasHead: boolean }> {
  const top = await runGit(root, ["rev-parse", "--show-toplevel", "--show-prefix"]);
  if (top.exitCode !== 0) {
    throw new ChangeRefused(
      /not a git repository/i.test(top.stderr) ? "not_repo" : "unavailable",
    );
  }
  const lines = top.stdout.toString("utf8").split("\n");
  const topLevelRaw = (lines[0] ?? "").trim();
  const prefix = (lines[1] ?? "").replace(/\\/g, "/");
  if (!topLevelRaw) throw new ChangeRefused("not_repo");
  const repoRoot = await realpath(topLevelRaw).catch(() => {
    throw new ChangeRefused("unavailable");
  });
  // Confirm cwd actually lives inside the reported repository root.
  const rel = path.relative(repoRoot, root);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new ChangeRefused("blocked");
  }
  const head = await runGit(root, ["rev-parse", "--verify", "-q", "HEAD"]);
  return { prefix, hasHead: head.exitCode === 0 };
}

async function readBranch(root: string, hasHead: boolean): Promise<string | null> {
  const sym = await runGit(root, ["symbolic-ref", "--short", "-q", "HEAD"]);
  if (sym.exitCode === 0) {
    const name = sym.stdout.toString("utf8").trim();
    if (name) return name;
  }
  if (!hasHead) return null;
  const detached = await runGit(root, ["rev-parse", "--short", "HEAD"]);
  if (detached.exitCode === 0) {
    const sha = detached.stdout.toString("utf8").trim();
    if (sha) return sha;
  }
  return null;
}

function stripPrefix(rawRepoPath: string, prefix: string): string | null {
  const normalized = rawRepoPath.replace(/\\/g, "/");
  if (!prefix) return normalized;
  if (!normalized.startsWith(prefix)) return null;
  return normalized.slice(prefix.length);
}

function mapPorcelainStatus(x: string, y: string): ChangeEntry["status"] {
  if (x === "?" && y === "?") return "?";
  if (x === "U" || y === "U" || (x === "A" && y === "A") || (x === "D" && y === "D")) {
    return "U";
  }
  if (x === "R" || y === "R") return "R";
  if (x === "D" || y === "D") return "D";
  if (x === "A") return "A";
  return "M";
}

type ParsedPorcelain = {
  path: string;
  previousPath?: string;
  status: ChangeEntry["status"];
  staged: boolean;
  unstaged: boolean;
};

function safePreviousPath(rawPrev: string | undefined, prefix: string): string | undefined {
  if (!rawPrev) return undefined;
  const rel = stripPrefix(rawPrev, prefix);
  if (!rel) return undefined;
  try {
    const segs = segmentsOf(rel);
    if (!segs.length || isPathPrivate(segs)) return undefined;
    return segs.join("/");
  } catch {
    return undefined;
  }
}

function parsePorcelainZ(
  buf: Buffer,
  prefix: string,
): ParsedPorcelain[] {
  const parts = buf.toString("utf8").split("\0");
  const byPath = new Map<string, ParsedPorcelain>();
  for (let i = 0; i < parts.length; i += 1) {
    const entry = parts[i];
    if (!entry || entry.length < 4 || entry[2] !== " ") continue;
    const x = entry[0];
    const y = entry[1];
    if (x === "!" && y === "!") continue;
    const rawPath = entry.slice(3);
    let rawPrev: string | undefined;
    if (x === "R" || x === "C" || y === "R" || y === "C") {
      // Porcelain v1 -z puts the original path in the next NUL record.
      rawPrev = parts[i + 1];
      i += 1;
    }
    const rel = stripPrefix(rawPath, prefix);
    if (!rel) continue;
    const status = mapPorcelainStatus(x, y);
    const staged = x !== " " && x !== "?";
    const unstaged = y !== " ";
    const previousPath =
      status === "R" ? safePreviousPath(rawPrev, prefix) : undefined;
    const existing = byPath.get(rel);
    if (!existing) {
      byPath.set(rel, {
        path: rel,
        ...(previousPath ? { previousPath } : {}),
        status,
        staged,
        unstaged,
      });
    } else {
      // Merge duplicate records (e.g. git rm --cached emits both "D" and "?").
      const nextStatus = existing.status === "?" ? status : existing.status;
      byPath.set(rel, {
        path: rel,
        ...(existing.previousPath ?? previousPath
          ? { previousPath: existing.previousPath ?? previousPath }
          : {}),
        status: nextStatus,
        staged: existing.staged || staged,
        unstaged: existing.unstaged || unstaged,
      });
    }
  }
  return [...byPath.values()];
}

function parseNumstatZ(
  buf: Buffer,
  prefix: string,
  stats: Map<string, { additions: number | null; deletions: number | null }>,
) {
  const parts = buf.toString("utf8").split("\0");
  for (let i = 0; i < parts.length; i += 1) {
    const rec = parts[i];
    if (!rec) continue;
    const firstTab = rec.indexOf("\t");
    if (firstTab < 0) continue;
    const secondTab = rec.indexOf("\t", firstTab + 1);
    if (secondTab < 0) continue;
    const addRaw = rec.slice(0, firstTab);
    const delRaw = rec.slice(firstTab + 1, secondTab);
    let rawPath = rec.slice(secondTab + 1);
    if (rawPath === "") {
      // Under -z, renames encode as "add\tdel\t\0old\0new\0".
      const nextPath = parts[i + 2];
      i += 2;
      if (!nextPath) continue;
      rawPath = nextPath;
    }
    const rel = stripPrefix(rawPath, prefix);
    if (!rel) continue;
    const binary = addRaw === "-" || delRaw === "-";
    const add = binary ? null : Number.parseInt(addRaw, 10);
    const del = binary ? null : Number.parseInt(delRaw, 10);
    const prev = stats.get(rel);
    if (!prev) {
      stats.set(rel, {
        additions: Number.isFinite(add) ? add : null,
        deletions: Number.isFinite(del) ? del : null,
      });
    } else if (prev.additions !== null && prev.deletions !== null && add !== null && del !== null && Number.isFinite(add) && Number.isFinite(del)) {
      stats.set(rel, {
        additions: prev.additions + add,
        deletions: prev.deletions + del,
      });
    } else {
      stats.set(rel, { additions: null, deletions: null });
    }
  }
}

async function listChanges(root: string): Promise<ChangesResult> {
  const { prefix, hasHead } = await resolveRepoPrefix(root);
  const [statusRes, branch] = await Promise.all([
    runGit(root, ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--", "."]),
    readBranch(root, hasHead),
  ]);
  if (statusRes.exitCode !== 0) throw new ChangeRefused("unavailable");
  const rawEntries = parsePorcelainZ(statusRes.stdout, prefix);

  const stats = new Map<string, { additions: number | null; deletions: number | null }>();
  if (hasHead) {
    const num = await runGit(root, [
      "diff",
      "--numstat",
      "-z",
      "--no-ext-diff",
      "--no-textconv",
      "HEAD",
      "--",
      ".",
    ]).catch(() => null);
    if (num && num.exitCode === 0) parseNumstatZ(num.stdout, prefix, stats);
  } else {
    const [cached, work] = await Promise.all([
      runGit(root, ["diff", "--cached", "--numstat", "-z", "--no-ext-diff", "--no-textconv", "--", "."]).catch(() => null),
      runGit(root, ["diff", "--numstat", "-z", "--no-ext-diff", "--no-textconv", "--", "."]).catch(() => null),
    ]);
    if (cached && cached.exitCode === 0) parseNumstatZ(cached.stdout, prefix, stats);
    if (work && work.exitCode === 0) parseNumstatZ(work.stdout, prefix, stats);
  }

  const entries: ChangeEntry[] = [];
  let truncated = false;
  for (const item of rawEntries) {
    let segments: string[];
    try {
      segments = segmentsOf(item.path);
    } catch {
      continue;
    }
    if (!segments.length || isPathPrivate(segments)) continue;
    try {
      await checkSegmentsOnDisk(
        root,
        segments,
        item.status === "D",
        item.status === "?",
      );
    } catch {
      continue;
    }
    if (entries.length >= MAX_CHANGES) {
      truncated = true;
      break;
    }
    const counts = stats.get(item.path);
    entries.push({
      path: item.path,
      ...(item.previousPath ? { previousPath: item.previousPath } : {}),
      status: item.status,
      staged: item.staged,
      unstaged: item.unstaged,
      additions: counts?.additions ?? null,
      deletions: counts?.deletions ?? null,
    });
  }
  entries.sort((a, b) => a.path.localeCompare(b.path, "en", { numeric: true }));
  return { kind: "changes", branch, entries, truncated };
}

function truncateUtf8Diff(raw: Buffer): { patch: string; truncated: boolean } {
  const truncated = raw.length > MAX_DIFF_BYTES;
  const slice = truncated ? raw.subarray(0, MAX_DIFF_BYTES) : raw;
  let text = new TextDecoder("utf-8", { fatal: false }).decode(slice, {
    stream: truncated,
  });
  if (truncated) {
    const lastNewline = text.lastIndexOf("\n");
    if (lastNewline > 0) text = text.slice(0, lastNewline);
  }
  return { patch: text, truncated };
}

async function synthesizeUntrackedDiff(
  target: string,
  relPath: string,
): Promise<ChangesResult> {
  const stats = await lstat(target);
  if (stats.isSymbolicLink() || !stats.isFile()) throw new ChangeRefused("blocked");
  const { handle, size } = await openChecked(target, stats);
  try {
    const head = await readUpTo(handle, Math.min(size, HEAD_BYTES));
    if (sniff(head)) {
      return { kind: "diff", path: relPath, patch: "", truncated: false, binary: true };
    }
    const data = await readUpTo(handle, Math.min(size, MAX_DIFF_BYTES));
    if (data.includes(0)) {
      return { kind: "diff", path: relPath, patch: "", truncated: false, binary: true };
    }
    const truncated = size > data.length;
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(data, {
        stream: truncated,
      });
    } catch {
      return { kind: "diff", path: relPath, patch: "", truncated: false, binary: true };
    }
    if (holdsPrivateKey(text)) throw new ChangeRefused("blocked");
    const lines = text.length === 0 ? [] : text.replace(/\r\n/g, "\n").split("\n");
    if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
    const header = [
      `--- /dev/null`,
      `+++ b/${relPath}`,
      `@@ -0,0 +1,${lines.length} @@`,
    ];
    const body = lines.map((line) => `+${line}`);
    const patch = [...header, ...body].join("\n");
    const bounded = truncateUtf8Diff(Buffer.from(patch, "utf8"));
    return {
      kind: "diff",
      path: relPath,
      patch: bounded.patch,
      truncated: truncated || bounded.truncated,
      binary: false,
    };
  } finally {
    await handle.close();
  }
}

async function findStagedRenameSource(
  root: string,
  prefix: string,
  relPath: string,
): Promise<string | undefined> {
  const res = await runGit(root, [
    "diff",
    "--cached",
    "--name-status",
    "-z",
    "--find-renames",
    "--no-ext-diff",
    "--no-textconv",
    "HEAD",
    "--",
    ".",
  ]).catch(() => null);
  if (!res || res.exitCode !== 0) return undefined;
  const parts = res.stdout.toString("utf8").split("\0");
  for (let i = 0; i < parts.length; i += 1) {
    const code = parts[i];
    if (!code) continue;
    if (code.startsWith("R") || code.startsWith("C")) {
      const oldRaw = parts[i + 1];
      const newRaw = parts[i + 2];
      i += 2;
      if (code.startsWith("R") && newRaw && stripPrefix(newRaw, prefix) === relPath) {
        return safePreviousPath(oldRaw, prefix);
      }
    } else {
      i += 1;
    }
  }
  return undefined;
}

async function diffChange(root: string, rawPath: string): Promise<ChangesResult> {
  const segments = segmentsOf(rawPath);
  if (!segments.length) throw new ChangeRefused("missing");
  if (isPathPrivate(segments)) throw new ChangeRefused("blocked");
  const relPath = segments.join("/");
  const { prefix, hasHead } = await resolveRepoPrefix(root);

  const statusRes = await runGit(root, [
    "status",
    "--porcelain=v1",
    "-z",
    "--untracked-files=all",
    "--",
    relPath,
  ]);
  if (statusRes.exitCode !== 0) throw new ChangeRefused("unavailable");
  const matches = parsePorcelainZ(statusRes.stdout, prefix).filter(
    (entry) => entry.path === relPath,
  );
  if (!matches.length) throw new ChangeRefused("missing");
  const match = matches[0];

  const { target, exists } = await checkSegmentsOnDisk(
    root,
    segments,
    match.status === "D",
    match.status === "?",
  );
  if (match.status === "?") {
    if (!exists) throw new ChangeRefused("missing");
    return await synthesizeUntrackedDiff(target, relPath);
  }

  let renameSource = match.previousPath;
  if (!renameSource && hasHead && match.staged && match.status === "A") {
    renameSource = await findStagedRenameSource(root, prefix, relPath);
  }

  let diffRes;
  if (hasHead) {
    if (renameSource) {
      diffRes = await runGit(root, [
        "diff",
        "--find-renames",
        "--no-ext-diff",
        "--no-textconv",
        "--no-color",
        "--unified=3",
        "HEAD",
        "--",
        renameSource,
        relPath,
      ]);
    } else {
      diffRes = await runGit(root, [
        "diff",
        "--no-ext-diff",
        "--no-textconv",
        "--no-renames",
        "--no-color",
        "--unified=3",
        "HEAD",
        "--",
        relPath,
      ]);
      if (diffRes.exitCode === 0 && diffRes.stdout.length === 0 && match.staged) {
        diffRes = await runGit(root, [
          "diff",
          "--cached",
          "--no-ext-diff",
          "--no-textconv",
          "--no-renames",
          "--no-color",
          "--unified=3",
          "HEAD",
          "--",
          relPath,
        ]);
      }
    }
  } else if (match.staged && !match.unstaged) {
    diffRes = await runGit(root, [
      "diff",
      "--cached",
      "--no-ext-diff",
      "--no-textconv",
      "--no-renames",
      "--no-color",
      "--unified=3",
      "--",
      relPath,
    ]);
  } else if (exists) {
    return await synthesizeUntrackedDiff(target, relPath);
  } else {
    diffRes = await runGit(root, [
      "diff",
      "--cached",
      "--no-ext-diff",
      "--no-textconv",
      "--no-renames",
      "--no-color",
      "--unified=3",
      "--",
      relPath,
    ]);
  }

  if (diffRes.exitCode !== 0) throw new ChangeRefused("unavailable");
  if (diffRes.stdout.includes(0)) {
    return { kind: "diff", path: relPath, patch: "", truncated: false, binary: true };
  }
  const { patch, truncated } = truncateUtf8Diff(diffRes.stdout);
  if (holdsPrivateKey(patch)) throw new ChangeRefused("blocked");
  const isBinary =
    /^Binary files .* differ$/m.test(patch) || /^GIT binary patch$/m.test(patch);
  if (isBinary) {
    return { kind: "diff", path: relPath, patch: "", truncated: false, binary: true };
  }
  return { kind: "diff", path: relPath, patch, truncated, binary: false };
}

export async function inspectChanges(
  input: ChangesInput,
  lookup: (agentId: string) => Promise<string | null>,
): Promise<ChangesResult> {
  try {
    const root = await resolveAgentRoot(input.agentId, input.cwd, lookup);
    if (input.action === "list") return await listChanges(root);
    return await diffChange(root, input.path ?? "");
  } catch (error) {
    return { kind: "error", code: errorCodeOf(error) };
  }
}
