import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  access,
  chmod,
  link,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  unlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { inspectChanges } from "../server/changes.ts";

let temp;
const git = (cwd, ...args) =>
  execFileSync("git", args, {
    cwd,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.invalid",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.invalid",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_TERMINAL_PROMPT: "0",
    },
    stdio: "pipe",
  }).toString("utf8");

async function initRepo(name) {
  const dir = path.join(temp, name);
  await mkdir(dir, { recursive: true });
  git(dir, "init", "-b", "main");
  return dir;
}

const ask = (cwd, action, relPath, lookup) =>
  inspectChanges(
    { agentId: "a", cwd, action, ...(relPath !== undefined ? { path: relPath } : {}) },
    lookup ?? (async () => cwd),
  );

before(async () => {
  temp = await realpath(await mkdtemp(path.join(os.tmpdir(), "mhc-changes-")));
});
after(() => rm(temp, { recursive: true, force: true }));

test("reports not_repo outside Git and refuses mismatched daemon cwd", async () => {
  const plain = path.join(temp, "plain");
  await mkdir(plain, { recursive: true });
  assert.deepEqual(await ask(plain, "list"), { kind: "error", code: "not_repo" });
  assert.deepEqual(
    await ask(plain, "list", undefined, async () => path.join(temp, "other")),
    { kind: "error", code: "unavailable" },
  );
  assert.deepEqual(
    await ask(plain, "list", undefined, async () => null),
    { kind: "error", code: "unavailable" },
  );
});

test("lists modified, staged, deleted and untracked files with stats and diffs", async () => {
  const repo = await initRepo("basic");
  await writeFile(path.join(repo, "app.cpp"), "int a = 1;\nint b = 2;\n");
  await writeFile(path.join(repo, "old.ini"), "[core]\nrate = 10\n");
  git(repo, "add", ".");
  git(repo, "commit", "-m", "init");

  await writeFile(path.join(repo, "app.cpp"), "int a = 1;\nint b = 3;\nint c = 4;\n");
  await writeFile(path.join(repo, "added.ini"), "[net]\nport = 8080\n");
  git(repo, "add", "added.ini");
  await unlink(path.join(repo, "old.ini"));
  await writeFile(path.join(repo, "notes.yaml"), "mode: test\n");
  await writeFile(path.join(repo, "raw.bin"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]));

  const listed = await ask(repo, "list");
  assert.equal(listed.kind, "changes");
  assert.equal(listed.branch, "main");
  assert.equal(listed.truncated, false);
  const byPath = new Map(listed.entries.map((e) => [e.path, e]));
  assert.deepEqual(byPath.get("app.cpp"), {
    path: "app.cpp",
    status: "M",
    staged: false,
    unstaged: true,
    additions: 2,
    deletions: 1,
  });
  assert.deepEqual(byPath.get("added.ini"), {
    path: "added.ini",
    status: "A",
    staged: true,
    unstaged: false,
    additions: 2,
    deletions: 0,
  });
  assert.deepEqual(byPath.get("old.ini"), {
    path: "old.ini",
    status: "D",
    staged: false,
    unstaged: true,
    additions: 0,
    deletions: 2,
  });
  assert.deepEqual(byPath.get("notes.yaml"), {
    path: "notes.yaml",
    status: "?",
    staged: false,
    unstaged: true,
    additions: null,
    deletions: null,
  });

  const modDiff = await ask(repo, "diff", "app.cpp");
  assert.equal(modDiff.kind, "diff");
  assert.equal(modDiff.binary, false);
  assert.match(modDiff.patch, /-int b = 2;/);
  assert.match(modDiff.patch, /\+int b = 3;/);

  const delDiff = await ask(repo, "diff", "old.ini");
  assert.equal(delDiff.kind, "diff");
  assert.match(delDiff.patch, /-rate = 10/);

  const untrackedDiff = await ask(repo, "diff", "notes.yaml");
  assert.equal(untrackedDiff.kind, "diff");
  assert.match(untrackedDiff.patch, /\+mode: test/);

  const binDiff = await ask(repo, "diff", "raw.bin");
  assert.deepEqual(binDiff, {
    kind: "diff",
    path: "raw.bin",
    patch: "",
    truncated: false,
    binary: true,
  });

  assert.deepEqual(await ask(repo, "diff", "nonexistent.cpp"), {
    kind: "error",
    code: "missing",
  });
});

test("scopes changes strictly to agent cwd inside a larger repo", async () => {
  const repo = await initRepo("monorepo");
  const sub = path.join(repo, "packages", "sub");
  await mkdir(sub, { recursive: true });
  await writeFile(path.join(repo, "root-secret-note.txt"), "top\n");
  await writeFile(path.join(sub, "local.cpp"), "int x = 1;\n");
  git(repo, "add", ".");
  git(repo, "commit", "-m", "init");

  await writeFile(path.join(repo, "root-secret-note.txt"), "changed outside\n");
  await writeFile(path.join(sub, "local.cpp"), "int x = 2;\n");

  const listed = await ask(sub, "list");
  assert.equal(listed.kind, "changes");
  assert.deepEqual(
    listed.entries.map((e) => e.path),
    ["local.cpp"],
  );
  assert.deepEqual(await ask(sub, "diff", "../root-secret-note.txt"), {
    kind: "error",
    code: "blocked",
  });
  const subDiff = await ask(sub, "diff", "local.cpp");
  assert.equal(subDiff.kind, "diff");
  assert.match(subDiff.patch, /\+int x = 2;/);
});

test("filters secrets, private keys, symlinks, hardlinks and dash-prefixed flags", async () => {
  const repo = await initRepo("security");
  await writeFile(path.join(repo, "normal.txt"), "ok\n");
  await writeFile(path.join(repo, "-flag.txt"), "a\n");
  await writeFile(path.join(repo, "cert.txt"), "placeholder\n");
  git(repo, "add", "--", "normal.txt", "-flag.txt", "cert.txt");
  git(repo, "commit", "-m", "init");

  await writeFile(path.join(repo, ".env"), "SECRET=123\n");
  await writeFile(path.join(repo, "id_rsa"), "fake\n");
  await writeFile(
    path.join(repo, "cert.txt"),
    "-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----\n",
  );
  await writeFile(path.join(repo, "-flag.txt"), "b\n");
  await symlink(path.join(repo, "normal.txt"), path.join(repo, "link.txt"));
  await link(path.join(repo, "normal.txt"), path.join(repo, "hard.txt"));

  const listed = await ask(repo, "list");
  assert.equal(listed.kind, "changes");
  const paths = listed.entries.map((e) => e.path);
  assert.ok(!paths.includes(".env"));
  assert.ok(!paths.includes("id_rsa"));
  assert.ok(!paths.includes("link.txt"));
  assert.ok(!paths.includes("hard.txt"));
  assert.ok(paths.includes("-flag.txt"));

  assert.deepEqual(await ask(repo, "diff", ".env"), { kind: "error", code: "blocked" });
  assert.deepEqual(await ask(repo, "diff", "id_rsa"), { kind: "error", code: "blocked" });
  assert.deepEqual(await ask(repo, "diff", "link.txt"), { kind: "error", code: "blocked" });
  assert.deepEqual(await ask(repo, "diff", "hard.txt"), { kind: "error", code: "blocked" });
  assert.deepEqual(await ask(repo, "diff", "cert.txt"), { kind: "error", code: "blocked" });

  const dashDiff = await ask(repo, "diff", "-flag.txt");
  assert.equal(dashDiff.kind, "diff");
  assert.match(dashDiff.patch, /\+b/);
});

test("never executes diff.external or textconv from repository config", async () => {
  const repo = await initRepo("untrusted-config");
  const marker = path.join(temp, "pwned-marker");
  await writeFile(path.join(repo, "code.cpp"), "int v = 1;\n");
  await writeFile(path.join(repo, ".gitattributes"), "*.cpp diff=evil\n");
  git(repo, "add", ".");
  git(repo, "commit", "-m", "init");
  git(repo, "config", "diff.external", `sh -c 'touch "${marker}"'`);
  git(repo, "config", "diff.evil.textconv", `sh -c 'touch "${marker}"'`);

  await writeFile(path.join(repo, "code.cpp"), "int v = 2;\n");

  const listed = await ask(repo, "list");
  assert.equal(listed.kind, "changes");
  const diff = await ask(repo, "diff", "code.cpp");
  assert.equal(diff.kind, "diff");
  assert.match(diff.patch, /\+int v = 2;/);
  await assert.rejects(() => access(marker));
});

test("handles an unborn HEAD repository with staged and untracked files", async () => {
  const repo = await initRepo("unborn");
  await writeFile(path.join(repo, "first.cpp"), "int main() {}\n");
  git(repo, "add", "first.cpp");
  await writeFile(path.join(repo, "second.ini"), "[app]\nmode=dev\n");

  const listed = await ask(repo, "list");
  assert.equal(listed.kind, "changes");
  assert.equal(listed.branch, "main");
  assert.deepEqual(
    listed.entries.map((e) => [e.path, e.status]),
    [
      ["first.cpp", "A"],
      ["second.ini", "?"],
    ],
  );
  const firstDiff = await ask(repo, "diff", "first.cpp");
  assert.equal(firstDiff.kind, "diff");
  assert.match(firstDiff.patch, /\+int main\(\) \{\}/);
  const secondDiff = await ask(repo, "diff", "second.ini");
  assert.equal(secondDiff.kind, "diff");
  assert.match(secondDiff.patch, /\+\[app\]/);
});

test("lists and diffs deleted files when their parent folder was removed and overrides diff.relative", async () => {
  const repo = await initRepo("deleted-tree");
  const sub = path.join(repo, "pkg");
  const goneDir = path.join(sub, "legacy");
  await mkdir(goneDir, { recursive: true });
  await writeFile(path.join(goneDir, "old.cpp"), "int old_val = 1;\n");
  await writeFile(path.join(sub, "keep.cpp"), "int keep_val = 1;\n");
  git(repo, "add", ".");
  git(repo, "commit", "-m", "init");
  git(repo, "config", "diff.relative", "true");
  git(repo, "config", "diff.noprefix", "true");

  await rm(goneDir, { recursive: true, force: true });
  await writeFile(path.join(sub, "keep.cpp"), "int keep_val = 2;\n");

  const listed = await ask(sub, "list");
  assert.equal(listed.kind, "changes");
  const byPath = new Map(listed.entries.map((e) => [e.path, e]));
  assert.equal(byPath.get("legacy/old.cpp")?.status, "D");
  assert.equal(byPath.get("legacy/old.cpp")?.deletions, 1);
  assert.equal(byPath.get("keep.cpp")?.additions, 1);

  const delDiff = await ask(sub, "diff", "legacy/old.cpp");
  assert.equal(delDiff.kind, "diff");
  assert.match(delDiff.patch, /-int old_val = 1;/);
});

test("never refreshes .git/index or executes post-index-change hook during list or diff", async () => {
  const repo = await initRepo("no-index-write");
  const tracked = path.join(repo, "stable.cpp");
  const changed = path.join(repo, "changed.cpp");
  await writeFile(tracked, "int stable = 1;\n");
  await writeFile(changed, "int v = 1;\n");
  git(repo, "add", ".");
  git(repo, "commit", "-m", "init");

  const hookMarker = path.join(temp, "post-index-hook-ran");
  const hookPath = path.join(repo, ".git", "hooks", "post-index-change");
  await mkdir(path.dirname(hookPath), { recursive: true });
  await writeFile(hookPath, `#!/bin/sh\ntouch "${hookMarker}"\n`);
  await chmod(hookPath, 0o755);

  // Touch an unchanged tracked file so git diff would normally refresh .git/index.
  const indexPath = path.join(repo, ".git", "index");
  const beforeStat = await stat(indexPath);
  const beforeBytes = await readFile(indexPath);
  const future = new Date(Date.now() + 60_000);
  await utimes(tracked, future, future);
  await writeFile(changed, "int v = 2;\n");

  const listed = await ask(repo, "list");
  assert.equal(listed.kind, "changes");
  const diff = await ask(repo, "diff", "changed.cpp");
  assert.equal(diff.kind, "diff");
  assert.match(diff.patch, /\+int v = 2;/);

  await assert.rejects(() => access(hookMarker));
  const afterStat = await stat(indexPath);
  const afterBytes = await readFile(indexPath);
  assert.equal(afterStat.mtimeMs, beforeStat.mtimeMs);
  assert.deepEqual(afterBytes, beforeBytes);
});

test("treats pathspecs literally so wildcard filenames cannot leak secrets or peer files", async () => {
  const repo = await initRepo("literal-pathspec");
  await mkdir(path.join(repo, "app", "[id]"), { recursive: true });
  await mkdir(path.join(repo, "app", "i"), { recursive: true });
  await writeFile(path.join(repo, ".env"), "SECRET=initial\n");
  await writeFile(path.join(repo, "*"), "star-before\n");
  await writeFile(path.join(repo, "app", "[id]", "page.tsx"), "export const p = 'bracket-before';\n");
  await writeFile(path.join(repo, "app", "i", "page.tsx"), "export const p = 'plain-before';\n");
  git(repo, "add", "--", ".env", "*", "app/[id]/page.tsx", "app/i/page.tsx");
  git(repo, "commit", "-m", "init");

  await writeFile(path.join(repo, ".env"), "SECRET=TOP_SECRET_VALUE\n");
  await writeFile(path.join(repo, "*"), "star-after\n");
  await writeFile(path.join(repo, "app", "[id]", "page.tsx"), "export const p = 'bracket-after';\n");
  await writeFile(path.join(repo, "app", "i", "page.tsx"), "export const p = 'plain-after';\n");

  const listed = await ask(repo, "list");
  assert.equal(listed.kind, "changes");
  const paths = listed.entries.map((e) => e.path);
  assert.ok(!paths.includes(".env"));
  assert.ok(paths.includes("*"));
  assert.ok(paths.includes("app/[id]/page.tsx"));

  const starDiff = await ask(repo, "diff", "*");
  assert.equal(starDiff.kind, "diff");
  assert.match(starDiff.patch, /\+star-after/);
  assert.ok(!starDiff.patch.includes("TOP_SECRET_VALUE"));
  assert.ok(!starDiff.patch.includes("plain-after"));

  const bracketDiff = await ask(repo, "diff", "app/[id]/page.tsx");
  assert.equal(bracketDiff.kind, "diff");
  assert.match(bracketDiff.patch, /bracket-after/);
  assert.ok(!bracketDiff.patch.includes("plain-after"));
});

test("deduplicates git rm --cached entries and shows staged deletion diff", async () => {
  const repo = await initRepo("rm-cached");
  await writeFile(path.join(repo, "kept.txt"), "still on disk\n");
  git(repo, "add", "kept.txt");
  git(repo, "commit", "-m", "init");
  git(repo, "rm", "--cached", "kept.txt");

  const listed = await ask(repo, "list");
  assert.equal(listed.kind, "changes");
  const kept = listed.entries.filter((e) => e.path === "kept.txt");
  assert.equal(kept.length, 1);
  assert.equal(kept[0].status, "D");
  assert.equal(kept[0].staged, true);

  const diff = await ask(repo, "diff", "kept.txt");
  assert.equal(diff.kind, "diff");
  assert.match(diff.patch, /-still on disk/);
});

test("reports previousPath and rename diff for renamed non-private files without leaking private sources", async () => {
  const repo = await initRepo("renames");
  const body = Array.from({ length: 12 }, (_, i) => `line_${i} = ${i};`).join("\n") + "\n";
  await writeFile(path.join(repo, "before.cpp"), body);
  await writeFile(path.join(repo, ".env"), "KEY=1\nKEY2=2\nKEY3=3\nKEY4=4\n");
  git(repo, "add", ".");
  git(repo, "commit", "-m", "init");

  git(repo, "mv", "before.cpp", "after.cpp");
  await writeFile(path.join(repo, "after.cpp"), body.replace("line_5 = 5;", "line_5 = 50;"));
  git(repo, "mv", ".env", "renamed-env.txt");

  const listed = await ask(repo, "list");
  assert.equal(listed.kind, "changes");
  const after = listed.entries.find((e) => e.path === "after.cpp");
  assert.equal(after?.status, "R");
  assert.equal(after?.previousPath, "before.cpp");

  const renameDiff = await ask(repo, "diff", "after.cpp");
  assert.equal(renameDiff.kind, "diff");
  assert.match(renameDiff.patch, /rename from before\.cpp/);
  assert.match(renameDiff.patch, /-line_5 = 5;/);
  assert.match(renameDiff.patch, /\+line_5 = 50;/);

  const leaked = listed.entries.find((e) => e.path === "renamed-env.txt");
  assert.equal(leaked?.previousPath, undefined);
});
