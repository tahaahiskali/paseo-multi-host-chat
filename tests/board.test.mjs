import { test } from "node:test";
import assert from "node:assert/strict";
import {
  boardSchema,
  choosePanel,
  movePanel,
  panelKey,
} from "../client/layout.ts";

const a = { hostId: "lab-a", agentId: "one" };
const b = { hostId: "lab-b", agentId: "one" };

test("first launch and legacy null layout both open an empty board", () => {
  assert.equal(boardSchema.parse({}).panels, null);
  const stored = { panels: [a, b], columns: 3, mode: "focus" };
  assert.deepEqual(boardSchema.parse(stored), stored);
});
test("tuple identity remains unambiguous across hosts and separators", () => {
  assert.notEqual(panelKey(a), panelKey(b));
  assert.notEqual(
    panelKey({ hostId: "a:b", agentId: "c" }),
    panelKey({ hostId: "a", agentId: "b:c" }),
  );
});
test("stored layout rejects duplicate, incomplete, and oversized selections", () => {
  for (const value of [
    [a, a],
    [{ hostId: "", agentId: "one" }],
    new Array(11).fill(a),
    "bad",
  ]) {
    assert.equal(boardSchema.safeParse({ panels: value }).success, false);
  }
});
test("picker replaces by identity after reordering or fails for a removed target", () => {
  const c = { hostId: "lab-b", agentId: "two" };
  const intent = { kind: "replace", key: panelKey(a) };
  assert.deepEqual(choosePanel([b, a], intent, c), [b, c]);
  assert.throws(() => choosePanel([b], intent, c), /changed/);
  assert.throws(() => choosePanel([b, a], intent, b), /already/);
});
test("adding never replaces a card, enforces ten, and leaves input untouched", () => {
  const items = [a];
  assert.deepEqual(choosePanel(items, { kind: "add" }, b), [a, b]);
  assert.deepEqual(items, [a]);
  assert.throws(
    () => choosePanel(Array(10).fill(a), { kind: "add" }, b),
    /ten/,
  );
});
test("move respects bounds and leaves previous state untouched", () => {
  assert.deepEqual(movePanel([a, b], panelKey(a), 1), [b, a]);
  assert.deepEqual(movePanel([a, b], panelKey(a), -1), [a, b]);
});

test("five thousand seeded layout operations preserve identity, bounds and previous state", () => {
  let seed = 11;
  const random = (n) =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % n;
  const pool = Array.from({ length: 36 }, (_, i) => ({
    hostId: "host-" + (i % 3),
    agentId: "chat-" + Math.floor(i / 3),
  }));
  let current = [];
  const hits = [0, 0, 0, 0];
  for (let i = 0; i < 5000; i++) {
    const snapshot = structuredClone(current);
    const before = current;
    const pick = pool[random(pool.length)];
    const ix = random(current.length || 1);
    const op = Math.floor(random(1000) / 250);
    hits[op]++;
    if (
      op === 0 &&
      current.length < 10 &&
      !current.some((x) => panelKey(x) === panelKey(pick))
    ) {
      current = choosePanel(current, { kind: "add" }, pick);
    } else if (
      op === 1 &&
      current.length &&
      !current.some((x) => panelKey(x) === panelKey(pick))
    ) {
      current = choosePanel(
        current,
        { kind: "replace", key: panelKey(current[ix]) },
        pick,
      );
    } else if (op === 2 && current.length) {
      current = movePanel(current, panelKey(current[ix]), random(2) ? 1 : -1);
    } else if (op === 3) current = current.filter((_, index) => index !== ix);
    assert.deepEqual(before, snapshot);
    assert.ok(boardSchema.safeParse({ panels: current }).success);
  }
  assert.ok(hits.every((n) => n > 500));
});
