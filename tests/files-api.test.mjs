import { test } from "node:test";
import assert from "node:assert/strict";
import {
  registerFiles,
  requestChanges,
  requestFiles,
} from "../client/files-api.ts";

const input = { agentId: "same", cwd: "/sample", path: "notes.md", action: "read", hidden: false };
const changesInput = { agentId: "same", cwd: "/sample", action: "list" };
const unavailable = { kind: "error", code: "unavailable" };
function endpoint(serverId, rpc) {
  return registerFiles({
    paseo: { hosts: { list: async () => ({ self: { serverId } }) } },
    rpc,
  });
}

test("only the matching installation receives a path, even with identical chat IDs", async () => {
  const calls = [];
  const cleanups = ["first", "second"].map(host => endpoint(host, async (contract, request) => {
    calls.push([host, contract.name, request]);
    if (contract.name === "files.changes") {
      return { kind: "changes", branch: host, entries: [], truncated: false };
    }
    return { kind: "text", text: host, truncated: false };
  }));
  try {
    assert.equal((await requestFiles("second", input)).text, "second");
    assert.deepEqual(await requestFiles("absent", input), unavailable);
    assert.equal((await requestChanges("first", changesInput)).branch, "first");
    assert.deepEqual(await requestChanges("absent", changesInput), unavailable);
    assert.deepEqual(calls, [
      ["second", "files.inspect", input],
      ["first", "files.changes", changesInput],
    ]);
  } finally {
    cleanups.forEach(dispose => dispose());
  }
});

test("discard a response when its installation has been replaced", async () => {
  const start = Promise.withResolvers();
  const reply = Promise.withResolvers();
  const stop = endpoint("studio", () => {
    start.resolve();
    return reply.promise;
  });
  const read = requestFiles("studio", input);
  await start.promise;
  stop();
  reply.resolve({ kind: "text", text: "stale", truncated: false });
  assert.deepEqual(await read, unavailable);
});

test("discard a changes response when its installation has been replaced", async () => {
  const start = Promise.withResolvers();
  const reply = Promise.withResolvers();
  const stop = endpoint("studio", () => {
    start.resolve();
    return reply.promise;
  });
  const read = requestChanges("studio", changesInput);
  await start.promise;
  stop();
  reply.resolve({ kind: "changes", branch: "main", entries: [], truncated: false });
  assert.deepEqual(await read, unavailable);
});
