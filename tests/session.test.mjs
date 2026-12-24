import assert from "node:assert/strict";
import { test } from "node:test";
import { clearSessions, openSession, runSession } from "../client/session.ts";
import {
  forgetBoard,
  installReturnButtons,
  rememberBoard,
  returnToBoard,
  syncReturnButtons,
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
  await Promise.resolve();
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
  await Promise.resolve();
  release({ text: "Back from queue" });
  await work;
  assert.equal(openSession("studio").store.get(chat).text, "Back from queue");
  clearSessions();
});

test("a protected board leaves no readable drafts behind", async () => {
  const { store } = openSession("studio");
  store.setText(chat, "Secret");
  const journal = {
    start: () => () => {},
    subscribe: () => () => {},
    protected: true,
    issue: "",
    snapshot: () => ({ history: [], templates: [], tasks: new Map() }),
  };
  runSession("studio", store, journal)();
  await Promise.resolve();
  assert.equal(openSession("studio").store.get(chat).text, "");
  clearSessions();
});

const fakeHost = () => {
  const live = new Set();
  const add = (id) => {
    assert.ok(!live.has(id));
    live.add(id);
    return { remove: () => live.delete(id) };
  };
  return { live, add };
};

test("every installation leads back to the last opened board", () => {
  const seen = [];
  const studio = fakeHost();
  const lab = fakeHost();
  const stopStudio = installReturnButtons(studio.add);
  returnToBoard(() => seen.push("fallback"));
  rememberBoard(() => seen.push("studio"));
  syncReturnButtons(["a", "b", ""]);
  // A host that connects later still offers the way back.
  const stopLab = installReturnButtons(lab.add);
  assert.deepEqual([...studio.live].sort(), ["a", "b"]);
  assert.deepEqual([...lab.live].sort(), ["a", "b"]);
  syncReturnButtons(["b", "c"]);
  assert.deepEqual([...lab.live].sort(), ["b", "c"]);
  returnToBoard(() => seen.push("fallback"));
  // Stopping the board's own plugin leaves nothing to return to.
  stopStudio();
  forgetBoard();
  assert.equal(studio.live.size + lab.live.size, 0);
  returnToBoard(() => seen.push("fallback"));
  stopLab();
  assert.deepEqual(seen, ["fallback", "studio", "fallback"]);
});

test("late group receipts survive remounts without resending", async () => {
  const { sendBatch } = await import("../client/collaboration.ts");
  for (const encrypted of [false, true]) {
    clearSessions();
    const first = openSession("studio");
    const stop = runSession("studio", first.store, first.journal);
    const target = { hostId: "studio", agentId: "a", messageId: "original" };
    const batch = { text: "Private", behavior: "queue", targets: [target] };
    let release;
    const calls = [];
    const ref = {
      send: (_, options) => new Promise((resolve) => {
        calls.push(options.messageId);
        release = resolve;
      }),
      queue: { list: async () => ({ items: [{ id: target.messageId }] }) },
    };
    const connect = () => ({ agents: { ref: () => ref } });
    first.journal.save("main", { batch, statuses: { [chat]: "Sending" } });
    first.store.setText(chat, "Private");
    const work = sendBatch(
      connect, batch, new Set([chat]), () => {}, 1000, first.store.results,
    );
    if (encrypted) Object.defineProperty(first.journal, "protected", { value: true });
    stop();
    await Promise.resolve();
    const second = openSession("studio");
    if (encrypted) {
      assert.equal(second.store.get(chat).text, "");
      assert.equal(second.journal.snapshot().tasks.size, 0);
    }
    const { results } = second.store;
    const uncertain = { [chat]: "Unconfirmed" };
    assert.equal(results.resolve(batch, uncertain)[chat], "Sending");
    release();
    await work;
    assert.equal(results.resolve(batch, uncertain)[chat], "Queued");
    assert.equal(results.resolve(batch, { [chat]: "Delivered" })[chat], "Delivered");
    const other = { ...batch, targets: [{ ...target, messageId: "other" }] };
    assert.equal(results.resolve(other, uncertain)[chat], "Unconfirmed");
    assert.deepEqual(calls, ["original"]);
  }
  clearSessions();
});

test("only an ongoing withdrawal crosses a protected close and waits for unlock", async () => {
  for (const early of [true, false]) {
    clearSessions();
    const first = openSession("studio");
    const stop = runSession("studio", first.store, first.journal);
    Object.defineProperty(first.journal, "protected", { value: true });
    const response = Promise.withResolvers();
    const item = { text: "Recovered", attachments: [{ name: "note" }] };
    const work = first.store.restoreQueued(chat, () => response.promise);
    first.store.setText("other", "Do not retain");
    stop();
    await Promise.resolve();
    const second = openSession("studio");
    assert.equal(second.store.get("other").text, "");
    const close = runSession("studio", second.store, second.journal);
    if (early) {
      response.resolve(item);
      await work;
    }
    second.journal.skip();
    assert.equal(second.store.get(chat).text, "");
    assert.equal(second.store.get(chat).busy, "withdrawing");
    close();
    await Promise.resolve();
    const third = openSession("studio");
    const finish = runSession("studio", third.store, third.journal);
    Object.defineProperty(third.journal, "protected", { value: true });
    // Simulate Journal notifying subscribers after successful unlock.
    third.journal.template("Example", "Review");
    if (!early) {
      response.resolve(item);
      await work;
    }
    assert.equal(third.store.get(chat).text, item.text);
    assert.deepEqual(third.store.get(chat).attachments, item.attachments);
    finish();
    await Promise.resolve();
    assert.equal(openSession("studio").store.get(chat).text, "");
    clearSessions();
  }
});

test("a covered board and its copy share one journal until both close", async () => {
  const first = openSession("studio");
  const stopFirst = runSession("studio", first.store, first.journal);
  const copy = openSession("studio");
  assert.equal(copy.journal, first.journal);
  assert.equal(copy.store, first.store);
  const stopCopy = runSession("studio", copy.store, copy.journal);
  stopFirst();
  copy.journal.template("Review", "Check this");
  assert.equal(openSession("studio").journal, copy.journal);
  stopCopy();
  await Promise.resolve();
  const next = openSession("studio");
  assert.notEqual(next.journal, copy.journal);
  assert.equal(next.journal.snapshot().templates[0].name, "Review");
  clearSessions();
});
