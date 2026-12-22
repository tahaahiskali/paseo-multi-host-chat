import assert from "node:assert/strict";
import { test } from "node:test";
import { observeTurnStart, parseTurnStart } from "../client/turn-timer.ts";

test("parseTurnStart handles ISO strings, Date instances and missing or invalid timestamps", () => {
  const iso = "2026-12-22T10:00:00.000Z";
  assert.equal(parseTurnStart({ activeTurn: { startedAt: iso } }), Date.parse(iso));
  assert.equal(
    parseTurnStart({ activeTurn: { startedAt: new Date(iso) } }),
    Date.parse(iso),
  );
  assert.equal(parseTurnStart({ activeTurn: { startedAt: "not-a-date" } }), null);
  assert.equal(parseTurnStart({ activeTurn: { startedAt: null } }), null);
  assert.equal(parseTurnStart({ activeTurn: null }), null);
  assert.equal(parseTurnStart(null), null);
});

test("observeTurnStart resets on start, updates across consecutive turns and ignores stale refresh", async () => {
  const seen = [];
  let listener;
  let resolveRefresh;
  let unsubscribed = false;

  const stop = observeTurnStart(
    () => ({
      refresh: () =>
        new Promise((resolve) => {
          resolveRefresh = resolve;
        }),
      subscribe: (fn) => {
        listener = fn;
        return () => {
          unsubscribed = true;
        };
      },
    }),
    (value) => seen.push(value),
  );

  assert.deepEqual(seen, [null]);

  const turn1 = "2026-12-22T10:00:00.000Z";
  const turn2 = "2026-12-22T10:05:00.000Z";
  listener({ kind: "upsert", agent: { activeTurn: { startedAt: turn2 } } });
  // Late refresh from an earlier turn must not overwrite the newer live update.
  resolveRefresh({ agent: { activeTurn: { startedAt: turn1 } } });
  await Promise.resolve();

  listener({ kind: "upsert", agent: { activeTurn: null } });
  listener({ kind: "upsert", agent: { activeTurn: { startedAt: turn2 } } });
  listener({ kind: "remove" });
  stop();
  listener({ kind: "upsert", agent: { activeTurn: { startedAt: turn1 } } });

  assert.equal(unsubscribed, true);
  assert.deepEqual(seen, [null, Date.parse(turn2), null, Date.parse(turn2), null]);
});

test("observeTurnStart falls back cleanly when connect throws or subscribe is absent", async () => {
  const offline = [];
  const stopOffline = observeTurnStart(
    () => {
      throw new Error("Host offline");
    },
    (value) => offline.push(value),
  );
  stopOffline();
  assert.deepEqual(offline, [null]);

  const legacy = [];
  const stamp = "2026-12-22T10:12:00.000Z";
  const stopLegacy = observeTurnStart(
    () => ({
      refresh: async () => ({ agent: { activeTurn: { startedAt: stamp } } }),
    }),
    (value) => legacy.push(value),
  );
  await Promise.resolve();
  stopLegacy();
  assert.deepEqual(legacy, [null, Date.parse(stamp)]);
});
