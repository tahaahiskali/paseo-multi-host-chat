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

test("steering inside one turn retains the final answer without borrowing a later turn", async () => {
  const { replies } = await import("../client/timeline.ts");
  const events = [
    { turnId: "first", item: { type: "user_message", messageId: "q" } },
    { turnId: "first", item: { type: "user_message", messageId: "steer" } },
    { turnId: "first", item: { type: "assistant_message", text: "result" } },
    { turnId: "second", item: { type: "user_message", messageId: "next" } },
    {
      turnId: "second",
      item: { type: "assistant_message", text: "unrelated" },
    },
  ];
  assert.deepEqual(replies(events, "q"), ["result"]);
  assert.deepEqual(
    replies(
      events.map(({ item }) => ({ item })),
      "q",
    ),
    [],
  );
});

test("receipt and comparison agree with 500 intermediate tools", async () => {
  const { readReceipt } = await import("../client/collaboration.ts");
  const data = [
    { item: { type: "user_message", clientMessageId: "task" } },
    ...Array.from({ length: 500 }, () => ({ item: { type: "tool_call" } })),
    { item: { type: "assistant_message", text: "result" } },
  ];
  const timeline = {
    refetch: async ({ cursor, limit }) => {
      const end = cursor?.seq ?? data.length,
        seq = Math.max(0, end - limit);
      return {
        entries: data.slice(seq, end),
        startCursor: { seq, epoch: "session" },
        hasOlder: seq > 0,
      };
    },
  };
  const connect = () => ({
    agents: {
      ref: () => ({ timeline, queue: { list: async () => ({ items: [] }) } }),
    },
  });
  assert.deepEqual((await readAnswers(timeline, "task")).answers, ["result"]);
  assert.equal(
    await readReceipt(connect, { ...targets[0], messageId: "task" }),
    "Delivered",
  );
});

test("encrypted recovery authenticates content and the host, including images", async () => {
  const { seal, derive, unseal } = await import("../client/vault.ts");
  const keys = await derive(crypto.randomUUID());
  const backup = {
    tasks: new Map(),
    history: [],
    templates: [],
    revision: "a",
    drafts: [
      [
        "chat",
        {
          text: "private",
          images: [
            {
              preview: "png",
              file: new Blob(["binary"], { type: "image/png" }),
            },
          ],
        },
      ],
    ],
  };
  const encrypted = await seal(backup, "host", keys);
  assert.equal(
    (await unseal(encrypted, "host", keys)).drafts[0][1].text,
    "private",
  );
  await assert.rejects(unseal(encrypted, "other", keys));
  new Uint8Array(encrypted.data)[0] ^= 1;
  await assert.rejects(unseal(encrypted, "host", keys));
});

test("different drafts merge but simultaneous changes of the same one conflict", async () => {
  const { reconcile } = await import("../client/reconcile.ts");
  const state = {
    tasks: new Map(),
    templates: [],
    history: [],
    drafts: [],
    revision: "a",
  };
  const a = { ...state, drafts: [["a", { text: "a" }]] };
  const b = { ...state, drafts: [["b", { text: "b" }]] };
  assert.equal((await reconcile(state, a, b)).drafts.length, 2);
  await assert.rejects(
    reconcile(state, a, { ...state, drafts: [["a", { text: "c" }]] }),
  );
});

test("search only includes visible conversation items and stops on cancellation", async () => {
  const { searchChat, excerpt, responseTimes, pooled } =
    await import("../client/discovery.ts");
  assert.equal(
    excerpt({ item: { type: "reasoning", text: "match" } }, "match"),
    undefined,
  );
  const data = [
    {
      timestamp: "2026-12-01T00:00:01Z",
      item: { type: "user_message", text: "Hi" },
    },
    {
      timestamp: "2026-12-01T00:00:03Z",
      item: { type: "assistant_message", text: "Hello" },
    },
  ];
  assert.deepEqual(responseTimes(data), [2000]);
  assert.deepEqual(
    await searchChat(
      { refetch: async () => ({ entries: data }) },
      "HELLO",
      () => true,
      1,
    ),
    ["Hello"],
  );
  let calls = 0;
  await pooled(
    data,
    () => false,
    async () => {
      calls++;
    },
  );
  assert.equal(calls, 0);
});

test("pipelines follow the reviewed dependency and never advance on cancellation or a lost receipt", async () => {
  const { preparePlan, runPlan, stageText } =
    await import("../client/pipeline.ts");
  const plan = preparePlan(
    [...targets, { ...targets[0], agentId: "third" }],
    "context",
    ["prepare", "review", "compare"],
    [-1, 0, 0],
  );
  const third = stageText(plan, 2, ["initial answer", "other answer"]);
  assert.match(third, /initial answer/);
  assert.doesNotMatch(third, /other answer/);
  assert.throws(() => preparePlan(targets, "context", ["a", "b"], [-1, 1]));
  for (const abort of [true, false]) {
    const ctl = new AbortController();
    const sent = [];
    const connect = (id) => ({
      agents: {
        ref: () => ({
          refresh: async () => ({ agent: { status: "idle" } }),
          send: async () => {
            sent.push(id);
            if (abort) ctl.abort();
            else throw Error("unconfirmed");
          },
        }),
      },
    });
    const run = runPlan(plan, connect, ctl.signal, () => {});
    if (abort) await run;
    else await assert.rejects(run, /uncertain/);
    assert.deepEqual(sent, ["east"]);
  }
});

test("matching wording counts distinct sources and quoted Markdown stays fenced", async () => {
  const { commonPoints, markdown } = await import("../client/comparison.ts");
  const items = targets.map((target, i) => ({
    target,
    value: i
      ? "Repeated. DIFFERENT."
      : "Repeated. Repeated.\n\x60\x60\x60\n<example>",
  }));
  const report = commonPoints(items);
  assert.equal(report.shared.length, 1);
  assert.deepEqual(report.shared[0].origins, [1, 2]);
  assert.match(markdown(items), /\x60{4}text/);
});

test("moving a stage keeps the source identity or requires a new choice", async () => {
  const { replySources, INVALID_SOURCE, preparePlan } =
    await import("../client/pipeline.ts");
  const first = { target: targets[0], source: null };
  const peer = { target: targets[1], source: null };
  const final = {
    target: { ...targets[1], agentId: "audit" },
    source: panelKey(first.target),
  };
  assert.deepEqual(replySources([peer, first, final]), [-1, -1, 1]);
  assert.deepEqual(replySources([final, first, peer]), [
    INVALID_SOURCE,
    -1,
    -1,
  ]);
  assert.deepEqual(replySources([peer, final]), [-1, INVALID_SOURCE]);
  assert.throws(() =>
    preparePlan(targets, "context", ["a", "b"], [-1, INVALID_SOURCE]),
  );
  assert.throws(() => preparePlan(targets, "context", ["a", " "], [-1, 0]));
});
