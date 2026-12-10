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
