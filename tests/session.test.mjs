import assert from "node:assert/strict";
import { test } from "node:test";
import { clearSessions, openSession, runSession } from "../client/session.ts";
import {
  forgetBoard,
  rememberBoard,
  ReturnButtons,
  returnToBoard,
} from "../client/return.ts";

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
const chat = JSON.stringify(["studio", "a"]);

test("closing the board keeps unsent work for that host only", async () => {
  const first = openSession("studio");
  const stop = runSession("studio", first.store, first.journal);
  await tick();
  first.store.setText(chat, "Unsent");
  first.journal.template("Review", "Check this");
  first.journal.save("board", {
    prompt: "Compare",
    batch: {
      text: "Compare",
      targets: [{ hostId: "studio", agentId: "a", messageId: "m1" }],
    },
    statuses: { [chat]: "Sending" },
  });
  stop();
  const next = openSession("studio");
  assert.equal(next.store.get(chat).text, "Unsent");
  const state = next.journal.snapshot();
  assert.equal(state.templates[0].name, "Review");
  // The dialog stopped watching this delivery, so its result is unknown.
  assert.equal(state.tasks.get("board").statuses[chat], "Unconfirmed");
  assert.equal(state.tasks.get("board").batch.targets[0].messageId, "m1");
  assert.equal(openSession("lab").store.get(chat).text, "");
  clearSessions();
  assert.equal(openSession("studio").store.get(chat).text, "");
  clearSessions();
});

test("a withdrawal that finishes after the board closes is not lost", async () => {
  const first = openSession("studio");
  const stop = runSession("studio", first.store, first.journal);
  let release;
  const work = first.store.restoreQueued(
    chat,
    () => new Promise((resolve) => (release = resolve)),
  );
  stop();
  release({ text: "Back from queue" });
  await work;
  assert.equal(openSession("studio").store.get(chat).text, "Back from queue");
  clearSessions();
});

test("a protected board leaves no readable drafts behind", () => {
  const { store } = openSession("studio");
  store.setText(chat, "Secret");
  const journal = {
    start: () => () => {},
    protected: true,
    issue: "",
    snapshot: () => ({ history: [], templates: [], tasks: new Map() }),
  };
  runSession("studio", store, journal)();
  assert.equal(openSession("studio").store.get(chat).text, "");
  clearSessions();
});

test("returning opens the last board across plugin installations", () => {
  const seen = [];
  returnToBoard(() => seen.push("fallback"));
  rememberBoard(() => seen.push("studio"));
  returnToBoard(() => seen.push("fallback"));
  forgetBoard();
  returnToBoard(() => seen.push("fallback"));
  assert.deepEqual(seen, ["fallback", "studio", "fallback"]);
});

test("return buttons follow the workspaces on the board", () => {
  const live = new Set();
  const buttons = new ReturnButtons((id) => {
    assert.ok(!live.has(id));
    live.add(id);
    return { remove: () => live.delete(id) };
  });
  buttons.sync(["a", "b", ""]);
  buttons.sync(["b", "c"]);
  assert.deepEqual([...live].sort(), ["b", "c"]);
  buttons.sync([]);
  assert.equal(live.size, 0);
});
