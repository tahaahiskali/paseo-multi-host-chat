import { test } from "node:test";
import assert from "node:assert/strict";
import { readAnswers } from "../client/timeline.ts";
import { sendBatch, prepareBatch } from "../client/collaboration.ts";
import { Journal } from "../client/journal.ts";
import { DraftStore } from "../client/drafts.ts";
import { panelKey } from "../client/layout.ts";

const targets = ["east", "west"].map((hostId) => ({
  hostId,
  agentId: "shared",
  host: hostId,
  title: "Review",
}));
const keys = targets.map(panelKey);

test("one stalled host cannot delay acknowledgement or erase its peer's receipt", async () => {
  const batch = prepareBatch(targets, "check", "queue");
  const seen = [];
  const connect = (id) => ({
    agents: {
      ref: () => ({
        send: () => (id === "east" ? new Promise(() => {}) : Promise.resolve()),
        queue: {
          list: async () => ({ items: [{ id: batch.targets[1].messageId }] }),
        },
      }),
    },
  });
  await sendBatch(
    connect,
    batch,
    new Set(keys),
    (key, status) => seen.push([key, status]),
    30,
  );
  assert.deepEqual(seen.slice(-2), [
    [keys[1], "Queued"],
    [keys[0], "Unconfirmed"],
  ]);
});

test("a 5,000 entry timeline finds the request across pages without leaking another answer", async () => {
  const entries = Array.from({ length: 5000 }, () => ({
    item: { type: "tool_call" },
  }));
  entries[5] = { item: { type: "user_message", messageId: "prior" } };
  entries[6] = { item: { type: "assistant_message", text: "old" } };
  entries[7] = { item: { type: "user_message", messageId: "match" } };
  entries[3400] = { item: { type: "assistant_message", text: "answer" } };
  entries[4950] = { item: { type: "user_message", messageId: "later" } };
  entries[4999] = { item: { type: "assistant_message", text: "irrelevant" } };
  const timeline = {
    refetch: async ({ cursor, limit }) => {
      const end = cursor?.seq ?? entries.length;
      const seq = Math.max(0, end - limit);
      return {
        entries: entries.slice(seq, end),
        startCursor: { seq, epoch: "test" },
        hasOlder: seq > 0,
      };
    },
  };
  assert.deepEqual(await readAnswers(timeline, "match"), {
    answers: [],
    more: true,
    found: false,
  });
  assert.deepEqual(await readAnswers(timeline, "match", 40), {
    answers: ["answer"],
    more: false,
    found: true,
  });
  await assert.rejects(
    readAnswers(
      { refetch: async () => ({ staleCursor: true, entries: [] }) },
      "match",
    ),
  );
});

test("an interrupted send keeps its ID without replay when a composer is restored", async () => {
  const original = new DraftStore();
  original.setText(keys[0], "Keep this");
  let done;
  const send = original.send(
    keys[0],
    "queue",
    () => new Promise((resolve) => (done = resolve)),
  );
  const copy = new DraftStore();
  copy.restore(original.snapshot());
  assert.equal(copy.get(keys[1]).text, "");
  assert.equal(
    copy.get(keys[0]).attempt.messageId,
    original.get(keys[0]).attempt.messageId,
  );
  assert.equal(copy.get(keys[0]).busy, undefined);
  done();
  await send;
  assert.equal(original.list().length, 0);
  assert.equal(copy.list().length, 1);
});

test("history deduplicates retries and keeps a bounded summary without image content", () => {
  const journal = new Journal("example", new DraftStore());
  for (let i = 0; i < 55; i++) {
    const batch = prepareBatch(targets, "request" + i, "steer", {
      data: "image-content",
      mimeType: "image/png",
    });
    const draft = {
      batch,
      prompt: batch.text,
      statuses: { [keys[0]]: "Sending" },
    };
    journal.save("main", draft);
    journal.save("main", draft);
  }
  const history = journal.snapshot().history;
  assert.equal(history.length, 50);
  assert.equal(history[0].statuses[keys[0]], "Unconfirmed");
  assert.equal(history[0].title, "request54");
  assert.ok(!JSON.stringify(history).includes("image-content"));
  journal.removeBoard("main");
  assert.equal(journal.snapshot().history.length, 0);
});
