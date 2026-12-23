import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  chmod,
  link,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  truncate,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import {
  browse,
  MAX_ENTRIES,
  MAX_IMAGE_BYTES,
  MAX_PDF_BYTES,
  MAX_TEXT_BYTES,
} from "../server/files.ts";

let temp;
let root;
const put = async (name, data = "sample") => {
  const file = path.join(root, name);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, data);
  return file;
};
const ask = (action, name = "", options = {}) =>
  browse(
    { agentId: "a", cwd: root, path: name, action, hidden: false, ...options },
    options.lookup ?? (async () => root),
  );
const error = (code) => ({ kind: "error", code });
const names = (result) => result.entries.map((entry) => entry.name);

before(async () => {
  temp = await realpath(await mkdtemp(path.join(os.tmpdir(), "mhc-files-")));
  root = path.join(temp, "project");
  await mkdir(root);
});
after(() => rm(temp, { recursive: true, force: true }));

test("lists folders first and hides dotfiles until asked", async () => {
  await put("list/b.txt");
  await put("list/a10.txt");
  await put("list/a2.txt");
  await put("list/zoo/x.txt");
  await put("list/.config.json");
  assert.deepEqual(await ask("list", "list"), {
    kind: "directory",
    entries: [
      { name: "zoo", directory: true },
      { name: "a2.txt", directory: false },
      { name: "a10.txt", directory: false },
      { name: "b.txt", directory: false },
    ],
    truncated: false,
  });
  assert.ok(
    names(await ask("list", "list", { hidden: true })).includes(".config.json"),
  );
  assert.deepEqual(await ask("read", "list/.config.json"), error("blocked"));
  assert.equal(
    (await ask("read", "list/.config.json", { hidden: true })).text,
    "sample",
  );
});

test("uses the daemon's folder and never the client's claim", async () => {
  await put("own.txt");
  const refuse = (lookup, cwd = root) =>
    browse(
      { agentId: "a", cwd, path: "", action: "list", hidden: false },
      lookup,
    );
  const gone = error("unavailable");
  assert.deepEqual(await refuse(async () => null), gone);
  assert.deepEqual(await refuse(async () => root, temp), gone);
  assert.deepEqual(
    await refuse(async () => {
      throw Error("/private/detail");
    }),
    gone,
  );
  assert.deepEqual(await refuse(async () => "project", "project"), gone);
  const missing = path.join(temp, "missing");
  assert.deepEqual(await refuse(async () => missing, missing), gone);
});

test("refuses system and credential folders as a project", async () => {
  const keys = path.join(temp, ".ssh", "nested");
  await mkdir(keys, { recursive: true });
  for (const cwd of [path.parse(root).root, keys])
    assert.deepEqual(
      await browse(
        { agentId: "a", cwd, path: "", action: "list", hidden: true },
        async () => cwd,
      ),
      error("blocked"),
    );
});

test("refuses paths that leave the project", async () => {
  await writeFile(path.join(temp, "outside.txt"), "outside");
  for (const name of [
    "../outside.txt",
    "list/../../outside.txt",
    "./own.txt",
    "list//b.txt",
    "list/",
    "/etc/hostname",
    path.join(temp, "outside.txt"),
    "own.txt\0",
    "x".repeat(5000),
  ])
    for (const action of ["read", "list"])
      assert.deepEqual(await ask(action, name), error("blocked"), name);
});

test("never follows links", async () => {
  await put("links/real/inside.txt");
  await symlink(temp, path.join(root, "links/up"));
  await symlink(path.join(temp, "outside.txt"), path.join(root, "links/file"));
  await symlink("real", path.join(root, "links/local"));
  assert.deepEqual(names(await ask("list", "links")), ["real"]);
  for (const [action, name] of [
    ["list", "links/up"],
    ["read", "links/up/outside.txt"],
    ["read", "links/file"],
    ["read", "links/local/inside.txt"],
  ])
    assert.deepEqual(await ask(action, name), error("blocked"), name);
});

test("opens a project that is itself reached through a link", async () => {
  const alias = path.join(temp, "alias");
  await symlink(root, alias);
  await put("own.txt");
  const result = await browse(
    { agentId: "a", cwd: alias, path: "own.txt", action: "read", hidden: false },
    async () => alias,
  );
  assert.equal(result.text, "sample");
});

test("keeps credentials out of lists and previews", async () => {
  const secret = [
    ".env",
    ".env.local",
    "prod.env",
    ".npmrc",
    ".netrc",
    ".SSH/config",
    ".git/config",
    ".aws/credentials",
    "secrets/db.txt",
    "ID_RSA",
    "id_ed25519",
    "server.pem",
    "server.KEY",
    "vault.kdbx",
    "main.tfstate",
    "credentials.json",
    "service-account-prod.json",
    ".host_pass",
    "password.txt",
    "api-token.json",
    ".bash_history",
  ];
  for (const name of secret) await put("private/" + name, "SECRET");
  const open = [".env.example", "design-tokens.json", "token.ts", "monkey.txt"];
  for (const name of open) await put("private/" + name);
  assert.deepEqual(
    names(await ask("list", "private", { hidden: true })).sort(),
    [...open].sort(),
  );
  for (const name of secret)
    assert.deepEqual(
      await ask("read", "private/" + name, { hidden: true }),
      error("blocked"),
      name,
    );
  // The answer must not reveal whether a secret exists.
  assert.deepEqual(
    await ask("read", "absent/.ssh/id_rsa", { hidden: true }),
    error("missing"),
  );
  assert.deepEqual(
    await ask("read", "id_dsa", { hidden: true }),
    error("blocked"),
  );
});

test("hides the .git file of a linked worktree", async () => {
  await put("worktree/.git", "gitdir: elsewhere");
  assert.deepEqual(names(await ask("list", "worktree", { hidden: true })), []);
  assert.deepEqual(
    await ask("read", "worktree/.git", { hidden: true }),
    error("blocked"),
  );
});

test("blocks a private key under an ordinary name", async () => {
  const label = ["PRIVATE", "KEY"].join(" ");
  await put("notes.txt", `-----BEGIN OPENSSH ${label}-----\nsample\n`);
  assert.deepEqual(await ask("read", "notes.txt"), error("blocked"));
});

test("limits long text without breaking a character", async () => {
  await put("long.txt", "a" + "ş".repeat(MAX_TEXT_BYTES));
  const result = await ask("read", "long.txt");
  assert.equal(result.truncated, true);
  assert.ok(Buffer.byteLength(result.text) <= MAX_TEXT_BYTES);
  assert.ok(!result.text.includes("\ufffd"));
  await put("exact.txt", "a".repeat(MAX_TEXT_BYTES));
  assert.equal((await ask("read", "exact.txt")).truncated, false);
  await put("empty.txt", "");
  assert.deepEqual(await ask("read", "empty.txt"), {
    kind: "text",
    text: "",
    truncated: false,
  });
});

test("refuses binary and badly encoded text", async () => {
  await put("data.txt", Buffer.from([65, 0, 66]));
  await put("latin.txt", Buffer.from([0x66, 0xfc, 0x72]));
  for (const name of ["data.txt", "latin.txt"])
    assert.deepEqual(await ask("read", name), error("unsupported"));
});

const png = (width, height) => {
  const data = Buffer.alloc(64);
  Buffer.from("\x89PNG\r\n\x1a\n", "latin1").copy(data);
  data.write("IHDR", 12, "latin1");
  data.writeUInt32BE(width, 16);
  data.writeUInt32BE(height, 20);
  return data;
};
const gif = Buffer.concat([
  Buffer.from("GIF89a", "latin1"),
  Buffer.from([4, 0, 3, 0, 0, 0, 0]),
]);
const jpeg = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xc0, 0, 11, 8, 0, 3, 0, 4, 1, 1, 0,
  0, 0,
]);
const webp = Buffer.alloc(32);
webp.write("RIFF", 0, "latin1");
webp.write("WEBPVP8X", 8, "latin1");
webp.writeUIntLE(3, 24, 3);
webp.writeUIntLE(2, 27, 3);

test("previews media by content instead of extension", async () => {
  for (const [name, data, media] of [
    ["a.png", png(4, 3), "image/png"],
    ["b.gif", gif, "image/gif"],
    ["c.jpg", jpeg, "image/jpeg"],
    ["d.webp", webp, "image/webp"],
    ["renamed.txt", png(4, 3), "image/png"],
  ]) {
    await put("media/" + name, data);
    assert.deepEqual(await ask("read", "media/" + name), {
      kind: "image",
      uri: `data:${media};base64,${data.toString("base64")}`,
    });
  }
  const pdf = Buffer.from("%PDF-1.7\nsample");
  await put("media/e.pdf", pdf);
  assert.deepEqual(await ask("read", "media/e.pdf"), {
    kind: "pdf",
    uri: "data:application/pdf;base64," + pdf.toString("base64"),
  });
  // SVG and HTML can hold scripts, so they arrive as source text.
  await put("media/f.svg", "<svg onload='x()'/>");
  assert.equal((await ask("read", "media/f.svg")).kind, "text");
  await put("media/fake.png", Buffer.from([1, 0, 2]));
  assert.deepEqual(await ask("read", "media/fake.png"), error("unsupported"));
});

test("refuses oversized media and decompression bombs", async () => {
  await put("media/bomb.png", png(60_000, 60_000));
  assert.deepEqual(await ask("read", "media/bomb.png"), error("large"));
  await put("media/zero.png", png(0, 10));
  assert.deepEqual(await ask("read", "media/zero.png"), error("unsupported"));
  await truncate(await put("media/big.png", png(4, 3)), MAX_IMAGE_BYTES + 1);
  assert.deepEqual(await ask("read", "media/big.png"), error("large"));
  await truncate(await put("media/big.pdf", "%PDF-1.7"), MAX_PDF_BYTES + 1);
  assert.deepEqual(await ask("read", "media/big.pdf"), error("large"));
});

test("reports missing files and the wrong kind of target", async () => {
  await put("own.txt");
  assert.deepEqual(await ask("read", "absent.txt"), error("missing"));
  assert.deepEqual(await ask("read", "own.txt/child"), error("missing"));
  assert.deepEqual(await ask("list", "own.txt"), error("unsupported"));
  assert.deepEqual(await ask("read", "list"), error("unsupported"));
});

test("caps a crowded folder", async () => {
  await mkdir(path.join(root, "crowd"));
  await Promise.all(
    Array.from({ length: MAX_ENTRIES + 5 }, (_, i) => put(`crowd/${i}.txt`, "")),
  );
  const result = await ask("list", "crowd");
  assert.equal(result.truncated, true);
  assert.equal(result.entries.length, MAX_ENTRIES);
  assert.equal(result.entries[2].name, "2.txt");
});

const posix = { skip: process.platform === "win32" };
test("skips pipes without waiting on them", posix, async () => {
  await mkdir(path.join(root, "special"));
  execFileSync("mkfifo", [path.join(root, "special/pipe")]);
  assert.deepEqual(names(await ask("list", "special")), []);
  assert.deepEqual(await ask("read", "special/pipe"), error("unsupported"));
});

test(
  "reports files the daemon cannot open",
  { skip: process.platform === "win32" || process.getuid?.() === 0 },
  async () => {
    await chmod(await put("locked.txt"), 0);
    assert.deepEqual(await ask("read", "locked.txt"), error("unavailable"));
  },
);

test("blocks hard links that could alias private files", async () => {
  await link(await put("shared-a.txt"), path.join(root, "shared-b.txt"));
  assert.deepEqual(await ask("read", "shared-b.txt"), error("blocked"));
});
