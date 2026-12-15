import { test } from "node:test";
import assert from "node:assert/strict";
import { preparePlan, runPlan } from "../client/pipeline.ts";

const targets = ["Studio", "Lab"].map((host) => ({
  host,
  hostId: host,
  agentId: "sample",
  title: "Review",
}));
function scenario({ before, read, after, receipt } = {}) {
  const plan = preparePlan(targets, "Sample", ["First", "Second"], [-1, 0]);
  const controller = new AbortController();
  const sent = [],
    events = [];
  const connect = (host) => ({
    agents: {
      ref: () => {
        let id,
          reads = 0;
        return {
          async refresh() {
            const agent = (id ? after : before)?.(host) ?? { status: "idle" };
            return { agent };
          },
          async send(_, opts) {
            id = opts.messageId;
            sent.push(host);
            receipt?.();
          },
          timeline: {
            async refetch() {
              read?.(host, ++reads, controller);
              return {
                entries: [
                  { item: { type: "user_message", messageId: id } },
                  {
                    item: { type: "assistant_message", text: "Sample reply." },
                  },
                ],
              };
            },
          },
        };
      },
    },
  });
  const run = () =>
    runPlan(
      plan,
      connect,
      controller.signal,
      (step, status) => events.push([step, status]),
      1,
    );
  return { run, events, sent };
}

for (const index of [1, 2]) {
  test(
    "a late reply cannot authorize the next send after read " + index,
    async (t) => {
      t.mock.timers.enable({ apis: ["Date"], now: 100 });
      const { run, sent, events } = scenario({
        read(host, n) {
          if (host === "Studio" && n === index)
            t.mock.timers.tick(30 * 60000 + 1);
        },
      });
      await assert.rejects(run(), /Reply timeout/);
      assert.deepEqual(sent, ["Studio"]);
      assert.ok(!events.some(([, status]) => status === "Complete"));
    },
  );
}
test("an active turn blocks a conflicting idle snapshot before dispatch", async () => {
  const { run, sent } = scenario({
    before: () => ({ status: "idle", activeTurn: { turnId: "sample" } }),
  });
  await assert.rejects(run(), /idle/);
  assert.deepEqual(sent, []);
});
test("a disconnected target stops the chain without retargeting", async () => {
  const { run, sent } = scenario({
    before(host) {
      if (host === "Lab") throw Error("Disconnected");
    },
  });
  await assert.rejects(run(), /Disconnected/);
  assert.deepEqual(sent, ["Studio"]);
});
test("closing during confirmation prevents a late handoff", async () => {
  const { run, sent, events } = scenario({
    read(_, n, controller) {
      if (n === 2) controller.abort();
    },
  });
  await run();
  assert.deepEqual(sent, ["Studio"]);
  assert.deepEqual(events, [
    [0, "Sending"],
    [0, "Waiting"],
  ]);
});
test("a delayed preflight cannot authorize the first send", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 100 });
  const { run, sent } = scenario({
    before() {
      t.mock.timers.tick(15_000);
    },
  });
  await assert.rejects(run(), /did not respond/);
  assert.deepEqual(sent, []);
});
test("a receipt returned after suspension remains unconfirmed", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 100 });
  const { run, sent, events } = scenario({
    receipt() {
      t.mock.timers.tick(15_001);
    },
  });
  await assert.rejects(run(), /Delivery uncertain/);
  assert.deepEqual(sent, ["Studio"]);
  assert.deepEqual(events.at(-1), [0, "Unconfirmed"]);
});
