import assert from "node:assert/strict";
import { test } from "node:test";
import { createTerminal } from "../client/terminal-session.ts";

const tick = () => new Promise((resolve) => setImmediate(resolve));
// Any member other than `create` throws, so sending input or killing a
// terminal would fail these tests.
function host(create) {
  const calls = [];
  const terminals = new Proxy(
    {},
    {
      get(_, name) {
        if (name !== "create") throw Error("Unexpected use of " + String(name));
        return (options) => {
          calls.push(options);
          return create(options, calls.length);
        };
      },
    },
  );
  const hosts = [];
  return {
    calls,
    hosts,
    connect: (id) => {
      hosts.push(id);
      return { terminals };
    },
  };
}
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

test("opens one terminal on the chat's host without a command", async () => {
  const lab = host(async () => ({ id: "t1" }));
  assert.equal(await createTerminal("lab", "w1", "/sample-1", lab.connect), "t1");
  assert.deepEqual(lab.hosts, ["lab"]);
  assert.deepEqual(lab.calls, [{ workspaceId: "w1", cwd: "/sample-1" }]);
});

test("a double click opens one terminal, a later click opens another", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const answer = deferred();
  const lab = host((_, n) => (n === 1 ? answer.promise : { id: "t2" }));
  const open = () => createTerminal("lab", "w1", "/sample-2", lab.connect);
  const clicks = [open(), open()];
  await tick();
  assert.equal(lab.calls.length, 1);
  answer.resolve({ id: "t1" });
  assert.deepEqual(await Promise.all(clicks), ["t1", "t1"]);
  // The host can be faster than the second click.
  assert.equal(await open(), "t1");
  assert.equal(lab.calls.length, 1);
  t.mock.timers.tick(600);
  assert.equal(await open(), "t2");
  assert.equal(lab.calls.length, 2);
});

test("the lock separates hosts, workspaces and folders", async () => {
  const lab = host(async (_, n) => ({ id: "t" + n }));
  const ids = await Promise.all(
    [
      ["studio", "w1", "/sample-3"],
      ["lab", "w1", "/sample-3"],
      ["lab", "w2", "/sample-3"],
      ["lab", "w1", "/sample-3/app"],
    ].map((place) => createTerminal(...place, lab.connect)),
  );
  assert.equal(new Set(ids).size, 4);
});

test("a failure reaches the user and allows another try", async () => {
  const lab = host(async (_, n) => {
    if (n === 1) throw Error("Workspace closed");
    return n === 2 ? null : { id: "t3" };
  });
  const open = () => createTerminal("lab", "w1", "/sample-4", lab.connect);
  await assert.rejects(open(), /Workspace closed/);
  await assert.rejects(open(), /did not open a terminal/);
  assert.equal(await open(), "t3");
});

test("an offline host fails without leaving a lock", async () => {
  const offline = () => {
    throw Error("Host is offline");
  };
  await assert.rejects(
    createTerminal("lab", "w1", "/sample-5", offline),
    /offline/,
  );
  const lab = host(async () => ({ id: "t1" }));
  assert.equal(await createTerminal("lab", "w1", "/sample-5", lab.connect), "t1");
});

test("a retry after a timeout joins the terminal still being opened", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const answer = deferred();
  const lab = host(() => answer.promise);
  const open = () => createTerminal("lab", "w1", "/sample-6", lab.connect);
  const first = assert.rejects(open(), /did not respond in time/);
  await tick();
  t.mock.timers.tick(12000);
  await first;
  const retry = open();
  await tick();
  assert.equal(lab.calls.length, 1);
  answer.resolve({ id: "t1" });
  assert.equal(await retry, "t1");
});

test("a failure after the timeout stays quiet and clears the lock", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const answer = deferred();
  const lab = host((_, n) => (n === 1 ? answer.promise : { id: "t2" }));
  const open = () => createTerminal("lab", "w1", "/sample-7", lab.connect);
  const first = assert.rejects(open(), /did not respond in time/);
  await tick();
  t.mock.timers.tick(12000);
  await first;
  // An unhandled rejection here would fail the test run.
  answer.reject(Error("Connection closed"));
  await tick();
  assert.equal(await open(), "t2");
});

test("asks no host when the chat has no workspace or folder", async () => {
  const lab = host(async () => ({ id: "t1" }));
  for (const place of [
    ["", "w1", "/sample-8"],
    ["lab", "", "/sample-8"],
    ["lab", "w1", ""],
  ])
    await assert.rejects(createTerminal(...place, lab.connect), /no folder/);
  assert.equal(lab.calls.length, 0);
});
