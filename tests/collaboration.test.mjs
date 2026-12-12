import { test } from "node:test";
import assert from "node:assert/strict";
import {
  prepareBatch,
  sendBatch,
  replies,
  sharedText,
} from "../client/collaboration.ts";
import { panelKey } from "../client/layout.ts";
const targets = ["left", "right"].map((hostId) => ({
  hostId,
  agentId: "same",
  title: "Notes",
  host: hostId,
}));
test("forwarding exposes only visible assistant replies, newest first", () => {
  const samples = [
    "assistant_message",
    "tool_call",
    "reasoning",
    "user_message",
    "assistant_message",
  ];
  assert.deepEqual(
    replies(samples.map((type, i) => ({ item: { type, text: String(i) } }))),
    ["4", "0"],
  );
  assert.throws(() =>
    prepareBatch([targets[0], targets[0]], "message", "queue"),
  );
  assert.throws(() => prepareBatch(targets, " ", "queue"));
  assert.equal(
    sharedText("Prompt", { name: "note.txt", text: "Context" }),
    "Prompt\n\nShared file · note.txt\nContext",
  );
});
test("partial retry keeps the original host, message id and behavior", async () => {
  const batch = prepareBatch(targets, "Review", "queue");
  const calls = [];
  const results = new Map();
  const report = (k, v) => results.set(k, v);
  const connect = (host) => ({
    agents: {
      ref: (id) => ({
        send: async (text, options) => {
          calls.push([
            host,
            id,
            text,
            options.messageId,
            options.activeTurnBehavior,
          ]);
          if (host === "right" && calls.length === 2) throw Error("uncertain");
        },
        queue: { list: async () => ({ items: [] }) },
        timeline: {
          refetch: async () => ({
            entries: [
              {
                item: {
                  type: "user_message",
                  clientMessageId: batch.targets.find((t) => t.hostId === host)
                    .messageId,
                },
              },
            ],
          }),
        },
      }),
    },
  });
  const online = new Set(targets.map(panelKey));
  await sendBatch(connect, batch, online, report);
  assert.deepEqual([...results.values()], ["Delivered", "Unconfirmed"]);
  const failed = batch.targets.filter(
    (t) => results.get(panelKey(t)) === "Unconfirmed",
  );
  await sendBatch(connect, { ...batch, targets: failed }, online, report);
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[2], calls[1]);
  assert.notEqual(calls[0][3], calls[1][3]);
  await sendBatch(connect, batch, new Set(), report);
  assert.equal(calls.length, 3);
  assert.deepEqual([...results.values()], ["Offline", "Offline"]);
});

test("image sends use queued delivery and never expose other recipients", async () => {
  const image = { data: "sample-image", mimeType: "image/png" };
  const batch = prepareBatch(targets, "", "steer", image);
  const received = [];
  const connect = (host) => ({
    agents: {
      ref: (id) => ({
        send: async (text, options) =>
          received.push({ host, id, text, options }),
        queue: { list: async () => ({ items: [] }) },
        timeline: { refetch: async () => ({ entries: [] }) },
      }),
    },
  });
  await sendBatch(connect, batch, new Set(targets.map(panelKey)), () => {});
  assert.equal(received.length, 2);
  for (const { options } of received) {
    assert.deepEqual(options, {
      activeTurnBehavior: "queue",
      messageId: options.messageId,
      images: [image],
    });
  }
});

test("compare after sending never substitutes an older or unrelated answer", () => {
  const entries = [
    { item: { type: "assistant_message", text: "Old answer" } },
    {
      item: { type: "user_message", clientMessageId: "current", text: "Task" },
    },
    { item: { type: "reasoning", text: "internal" } },
    { item: { type: "assistant_message", text: "Visible answer" } },
    { item: { type: "user_message", messageId: "next", text: "Another task" } },
    { item: { type: "assistant_message", text: "Later answer" } },
  ];
  assert.deepEqual(replies(entries, "current"), ["Visible answer"]);
  assert.deepEqual(replies(entries, "next"), ["Later answer"]);
  assert.deepEqual(replies(entries, "absent"), []);
  assert.deepEqual(replies(entries.slice(0, 3), "current"), []);
});
