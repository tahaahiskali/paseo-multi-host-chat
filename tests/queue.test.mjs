import { test } from "node:test";
import assert from "node:assert/strict";
import {
  interruptAgent,
  normalizeQueueItems,
  previewQueueItem,
  promoteQueuedMessage,
  refreshAgentQueue,
  subscribeAgentQueue,
  withdrawQueuedMessage,
} from "../client/queue.ts";
import { compactBehavior } from "../client/drafts.ts";

test("compactBehavior applies the same keyboard and image delivery policy across providers", () => {
  assert.equal(compactBehavior(false, false), "steer");
  assert.equal(compactBehavior(true, false), "queue");
  assert.equal(compactBehavior(false, true), "queue");
  assert.equal(compactBehavior(true, true), "queue");
});

test("previewQueueItem collapses whitespace, clips long text and counts attachments", () => {
  const [a, b, c] = normalizeQueueItems([
    {
      id: "1",
      text: "  First\n  line   message ",
      state: "queued",
      attachments: [{}, {}],
    },
    { id: "2", text: "   ", state: "dispatching", attachments: [{}] },
    { id: "3", text: "x".repeat(120), state: "queued" },
  ]);
  assert.equal(previewQueueItem(a), "First line message (+2 files)");
  assert.equal(previewQueueItem(b), "[1 attachment]");
  assert.equal(b.state, "dispatching");
  assert.ok(previewQueueItem(c).endsWith("…"));
  assert.ok(previewQueueItem(c).length <= 90);
});

test("subscribeAgentQueue delivers live updates, isolates errors and unsubscribes cleanly", () => {
  let push;
  let pushError;
  let unsubscribed = false;
  const connect = (hostId) => {
    if (hostId === "legacy") return { agents: { ref: () => ({}) } };
    return {
      agents: {
        ref: () => ({
          queue: {
            subscribe(listener, options) {
              push = listener;
              pushError = options?.onError;
              return () => {
                unsubscribed = true;
              };
            },
          },
        }),
      },
    };
  };

  const legacySeen = [];
  const offLegacy = subscribeAgentQueue(connect, "legacy", "a1", (v) =>
    legacySeen.push(v),
  );
  assert.equal(legacySeen[0].supported, false);
  offLegacy();

  const seen = [];
  const off = subscribeAgentQueue(connect, "h1", "a1", (v) => seen.push(v));
  push({
    held: true,
    items: [{ id: "m1", text: "Check logs", state: "queued" }],
  });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].supported, true);
  assert.equal(seen[0].held, true);
  assert.equal(seen[0].items[0].text, "Check logs");

  pushError(new Error("Queue stream offline"));
  assert.match(seen[1].error ?? "", /offline/);

  off();
  assert.equal(unsubscribed, true);
  push({ held: false, items: [] });
  assert.equal(seen.length, 2);
});

test("withdrawQueuedMessage and promoteQueuedMessage report outcomes cleanly", async () => {
  const connect = () => ({
    agents: {
      ref: () => ({
        queue: {
          async withdraw(id) {
            if (id === "ok")
              return { withdrawn: true, item: { id, text: "Restore me" } };
            return { withdrawn: false, reason: "already_dispatching" };
          },
          async promote(id, behavior) {
            assert.equal(behavior, "steer");
            if (id === "ok") return { promoted: true };
            if (id === "dispatched") return { promoted: true, dispatchedIds: [id] };
            if (id === "stayed") return { promoted: true, dispatchedIds: [] };
            if (id === "busy") return { promoted: false, reason: "already_dispatching" };
            return { promoted: false, reason: "not_found" };
          },
          async list() {
            return {
              held: true,
              items: [{ id: "m2", text: "Fresh item", state: "queued" }],
            };
          },
        },
      }),
    },
  });
  const w1 = await withdrawQueuedMessage(connect, "h1", "a1", "ok");
  assert.deepEqual(w1, { withdrawn: true, text: "Restore me" });
  const w2 = await withdrawQueuedMessage(connect, "h1", "a1", "busy");
  assert.equal(w2.withdrawn, false);
  assert.equal(w2.code, "already_dispatching");
  assert.match(w2.reason ?? "", /already being sent/);

  const p1 = await promoteQueuedMessage(connect, "h1", "a1", "ok");
  assert.deepEqual(p1, { promoted: true });
  const pDispatched = await promoteQueuedMessage(connect, "h1", "a1", "dispatched");
  assert.deepEqual(pDispatched, { promoted: true });
  const pStayed = await promoteQueuedMessage(connect, "h1", "a1", "stayed");
  assert.equal(pStayed.promoted, true);
  assert.equal(pStayed.dispatched, false);
  assert.match(pStayed.reason ?? "", /stayed queued/i);
  const pBusy = await promoteQueuedMessage(connect, "h1", "a1", "busy");
  assert.equal(pBusy.promoted, false);
  assert.equal(pBusy.code, "already_dispatching");
  const p2 = await promoteQueuedMessage(connect, "h1", "a1", "gone");
  assert.equal(p2.promoted, false);
  assert.equal(p2.code, "not_found");
  assert.match(p2.reason ?? "", /already dispatched/);

  const refreshed = await refreshAgentQueue(connect, "h1", "a1");
  assert.deepEqual(refreshed, {
    supported: true,
    held: true,
    items: [{ id: "m2", text: "Fresh item", state: "queued", attachmentCount: 0 }],
    error: null,
  });
  const legacyRefreshed = await refreshAgentQueue(
    () => ({ agents: { ref: () => ({}) } }),
    "h1",
    "a1",
  );
  assert.equal(legacyRefreshed, null);
});

test("broadcast Promote next reports Still queued when daemon returns empty dispatchedIds", async () => {
  const { execute } = await import("../client/broadcast.ts");
  const { DraftStore } = await import("../client/drafts.ts");
  const store = new DraftStore();
  const target = { hostId: "studio", agentId: "a" };
  const queue = {
    list: async () => ({
      items: [{ id: "m1", text: "Hold on", state: "queued" }],
    }),
    promote: async () => ({ promoted: true, dispatchedIds: [] }),
  };
  const connect = () => ({ agents: { ref: () => ({ queue }) } });
  const outcome = await execute(
    connect,
    { target, id: "m1", action: "Promote next", preview: "Hold on" },
    store,
  );
  assert.equal(outcome, "Still queued");
});

test("interruptAgent prefers native cancel when present and falls back to reload", async () => {
  const seen = [];
  const withCancel = () => ({
    agents: {
      ref: (id) => ({
        async cancel() {
          seen.push(["cancel", id]);
        },
        async reload() {
          seen.push(["reload", id]);
        },
      }),
    },
  });
  const withReloadOnly = () => ({
    agents: {
      ref: (id) => ({
        async reload() {
          seen.push(["reload", id]);
        },
      }),
    },
  });
  const unsupported = () => ({
    agents: {
      ref: () => ({}),
    },
  });

  assert.deepEqual(await interruptAgent(withCancel, "h1", "a1"), {
    method: "cancel",
  });
  assert.deepEqual(await interruptAgent(withReloadOnly, "h1", "a2"), {
    method: "reload",
  });
  assert.deepEqual(seen, [
    ["cancel", "a1"],
    ["reload", "a2"],
  ]);
  await assert.rejects(
    () => interruptAgent(unsupported, "h1", "a3"),
    /unavailable/,
  );
});

test("a late group withdrawal restores text and attachments after the UI timeout", async (t) => {
  const { execute } = await import("../client/broadcast.ts");
  const { DraftStore } = await import("../client/drafts.ts");
  const { panelKey } = await import("../client/layout.ts");
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const store = new DraftStore();
  const target = { hostId: "studio", agentId: "a" };
  const key = panelKey(target);
  const item = { id: "original", text: "Keep me", state: "queued", attachments: [{ name: "note" }] };
  const started = Promise.withResolvers();
  const response = Promise.withResolvers();
  const queue = {
    list: async () => ({ items: [item] }),
    withdraw: (id) => {
      assert.equal(id, item.id);
      started.resolve();
      return response.promise;
    },
  };
  const connect = () => ({ agents: { ref: () => ({ queue }) } });
  const intent = { target, id: item.id, action: "Restore next" };
  const work = execute(connect, intent, store);
  await started.promise;
  t.mock.timers.tick(12001);
  await assert.rejects(work, /did not respond/);
  assert.equal(store.get(key).busy, "withdrawing");
  response.resolve({ withdrawn: true, item });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(store.get(key).busy, undefined);
  assert.equal(store.get(key).text, item.text);
  assert.deepEqual(store.get(key).attachments, item.attachments);
});
