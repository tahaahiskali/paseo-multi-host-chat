import { test } from "node:test";
import assert from "node:assert/strict";
import {
  activeBoard,
  allPanelKeys,
  boardSchema,
  choosePanel,
  createBoard,
  DEFAULT_BOARD_ID,
  deleteBoard,
  distinguishHosts,
  hostGroups,
  exclusivePanelKeys,
  MAX_BOARDS,
  MAX_FONT_SCALE,
  MIN_FONT_SCALE,
  migrateWorkspace,
  importLayout,
  exportLayout,
  resizePair,
  movePanel,
  panelKey,
  partitionBoardRows,
  partitionTallLayout,
  renameBoard,
  resetUsageProviderOverrides,
  setUsageProviderVisibility,
  stepFontScale,
  swapPanels,
  switchBoard,
  updateActiveBoard,
  workspaceSchema,
} from "../client/layout.ts";

const a = { hostId: "lab-a", agentId: "one" };
const b = { hostId: "lab-b", agentId: "one" };

test("first launch and legacy null layout both open an empty board", () => {
  assert.equal(boardSchema.parse({}).panels, null);
  const stored = {
    panels: [a, b],
    columns: 3,
    arrangement: "tall-right",
    mode: "focus",
  };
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

test("v1 settings migrate losslessly to v2 while invalid v1 data stays rejected", () => {
  const legacy = { panels: [a, b], columns: 3, mode: "focus" };
  const migrated = workspaceSchema.parse(migrateWorkspace(legacy, 1));
  assert.equal(migrated.activeBoardId, DEFAULT_BOARD_ID);
  assert.equal(migrated.boards.length, 1);
  assert.equal(migrated.boards[0].name, "Main");
  assert.deepEqual(migrated.boards[0].panels, [a, b]);
  assert.equal(migrated.boards[0].columns, 3);
  assert.equal(migrated.boards[0].mode, "focus");
  assert.equal(migrated.showUsage, true);
  assert.equal(migrated.fontScale, 100);

  // Font scale clamps cleanly to supported bounds.
  assert.equal(stepFontScale(100, 1), 110);
  assert.equal(stepFontScale(100, -1), 90);
  assert.equal(stepFontScale(MAX_FONT_SCALE, 1), MAX_FONT_SCALE);
  assert.equal(stepFontScale(MIN_FONT_SCALE, -1), MIN_FONT_SCALE);
  assert.equal(workspaceSchema.safeParse({ fontScale: 50 }).success, false);
  assert.equal(workspaceSchema.safeParse({ fontScale: 200 }).success, false);

  const corrupt = { panels: "invalid", columns: 2, mode: "compact" };
  assert.equal(
    workspaceSchema.safeParse(migrateWorkspace(corrupt, 1)).success,
    false,
  );
});

test("named boards support create, duplicate, switch, rename, delete and bounds", () => {
  let ws = workspaceSchema.parse({});
  ws = updateActiveBoard(ws, { panels: [a], columns: 3, mode: "compact" });

  ws = createBoard(ws, "  Field   Ops ");
  assert.equal(ws.boards.length, 2);
  assert.equal(activeBoard(ws).name, "Field Ops");
  assert.equal(activeBoard(ws).panels, null);

  // Duplicate copies panels and settings independently.
  const dup = createBoard(ws, "Copy", { duplicateFromId: DEFAULT_BOARD_ID });
  assert.deepEqual(activeBoard(dup).panels, [a]);
  assert.equal(activeBoard(dup).columns, 3);
  assert.notEqual(activeBoard(dup).panels, ws.boards[0].panels);

  // Shared panel is not exclusive to either board; unique panel is exclusive.
  const withUnique = updateActiveBoard(dup, { panels: [a, b] });
  assert.deepEqual(exclusivePanelKeys(withUnique, activeBoard(withUnique).id), [
    panelKey(b),
  ]);
  assert.equal(allPanelKeys(withUnique).size, 2);

  // Reject duplicate names case-insensitively and blank names.
  assert.throws(() => createBoard(ws, "field ops"), /already exists/);
  assert.throws(() => createBoard(ws, "   "), /Enter a board name/);

  // Rename and switch.
  const renamed = renameBoard(ws, activeBoard(ws).id, "Ops Live");
  assert.equal(activeBoard(renamed).name, "Ops Live");
  const switched = switchBoard(renamed, DEFAULT_BOARD_ID);
  assert.equal(activeBoard(switched).id, DEFAULT_BOARD_ID);

  // Delete selects adjacent board and refuses deleting the final board.
  const deleted = deleteBoard(renamed, activeBoard(renamed).id);
  assert.equal(deleted.boards.length, 1);
  assert.equal(deleted.activeBoardId, DEFAULT_BOARD_ID);
  assert.throws(() => deleteBoard(deleted, DEFAULT_BOARD_ID), /at least one/);

  // Enforce MAX_BOARDS cap.
  let full = workspaceSchema.parse({});
  for (let i = 2; i <= MAX_BOARDS; i++) {
    full = createBoard(full, `Board ${i}`);
  }
  assert.equal(full.boards.length, MAX_BOARDS);
  assert.throws(() => createBoard(full, "Overflow"), /up to/);
  assert.ok(workspaceSchema.safeParse(full).success);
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

test("existing v2 settings parse with usage filter defaults and update provider overrides cleanly", () => {
  const existingV2 = workspaceSchema.parse({
    activeBoardId: "main",
    boards: [
      { id: "main", name: "Main", panels: null, columns: 2, mode: "compact" },
    ],
    showUsage: true,
    fontScale: 100,
  });
  assert.equal(existingV2.usageScope, "enabled");
  assert.deepEqual(existingV2.usageProviders, {});

  const hiddenCursor = setUsageProviderVisibility(
    existingV2,
    "Cursor/pro",
    false,
  );
  assert.deepEqual(hiddenCursor.usageProviders, { cursor: false });
  assert.equal(workspaceSchema.safeParse(hiddenCursor).success, true);

  const reset = resetUsageProviderOverrides(hiddenCursor);
  assert.deepEqual(reset.usageProviders, {});
});

test("partitionBoardRows balances dynamic auto grids across 1..10 panels and fills fixed rows cleanly", () => {
  const mk = (n) => Array.from({ length: n }, (_, i) => i);
  const shapes = (n, cols) =>
    partitionBoardRows(mk(n), cols).map((r) => r.length);
  assert.deepEqual(shapes(0, "auto"), []);
  assert.deepEqual(shapes(1, "auto"), [1]);
  assert.deepEqual(shapes(2, "auto"), [2]);
  assert.deepEqual(shapes(3, "auto"), [2, 1]);
  assert.deepEqual(shapes(4, "auto"), [2, 2]);
  assert.deepEqual(shapes(5, "auto"), [3, 2]);
  assert.deepEqual(shapes(6, "auto"), [3, 3]);
  assert.deepEqual(shapes(7, "auto"), [4, 3]);
  assert.deepEqual(shapes(8, "auto"), [4, 4]);
  assert.deepEqual(shapes(9, "auto"), [3, 3, 3]);
  assert.deepEqual(shapes(10, "auto"), [4, 3, 3]);
  // Explicit column caps keep at most that many cards per row (and no blank holes).
  assert.deepEqual(shapes(3, 2), [2, 1]);
  assert.deepEqual(shapes(5, 2), [2, 2, 1]);
  assert.deepEqual(shapes(5, 3), [3, 2]);
  assert.deepEqual(shapes(3, 3), [3]);
  // Schema accepts both "auto" (new default) and legacy fixed 1..5 while rejecting invalid values.
  assert.equal(boardSchema.parse({}).columns, "auto");
  assert.equal(boardSchema.parse({}).arrangement, "grid");
  assert.equal(boardSchema.parse({ columns: 2 }).columns, 2);
  assert.equal(boardSchema.safeParse({ columns: 0 }).success, false);
  assert.equal(boardSchema.safeParse({ columns: "wide" }).success, false);
  assert.equal(
    boardSchema.safeParse({ arrangement: "diagonal" }).success,
    false,
  );
});

test("swapPanels and partitionTallLayout support tall-left/tall-right splits and direct swaps", () => {
  const c = { hostId: "lab-c", agentId: "three" };
  const initial = [a, b, c];
  const swapped = swapPanels(initial, panelKey(a), panelKey(c));
  assert.deepEqual(swapped, [c, b, a]);
  assert.deepEqual(initial, [a, b, c]);
  assert.deepEqual(swapPanels(initial, panelKey(a), panelKey(a)), initial);
  assert.deepEqual(swapPanels(initial, panelKey(a), "missing"), initial);

  const mk = (n) => Array.from({ length: n }, (_, i) => i);
  assert.equal(partitionTallLayout([0], "tall-right", "auto"), null);

  // 3 cards with tall-right puts card 2 tall on the right and stacks [0], [1] vertically on the left
  // under both "auto" AND legacy saved columns: 2.
  for (const cols of ["auto", 2]) {
    const split = partitionTallLayout(mk(3), "tall-right", cols);
    assert.equal(split?.side, "right");
    assert.equal(split?.primary, 2);
    assert.deepEqual(split?.secondaryRows, [[0], [1]]);
    assert.equal(split?.primaryFlex, 1);
    assert.equal(split?.secondaryFlex, 1);
  }
  const tallLeft = partitionTallLayout(mk(3), "tall-left", "auto");
  assert.equal(tallLeft?.side, "left");
  assert.equal(tallLeft?.primary, 0);
  assert.deepEqual(tallLeft?.secondaryRows, [[1], [2]]);

  const tallFive = partitionTallLayout(mk(5), "tall-right", "auto");
  assert.equal(tallFive?.primary, 4);
  assert.deepEqual(
    tallFive?.secondaryRows.map((r) => r.length),
    [2, 2],
  );
  assert.equal(tallFive?.secondaryFlex, 3);
  assert.equal(tallFive?.primaryFlex, 2);

  // Duplicating a board preserves its arrangement.
  let ws = workspaceSchema.parse({});
  ws = updateActiveBoard(ws, { panels: [a, b, c], arrangement: "tall-right" });
  const dup = createBoard(ws, "Tall Copy", {
    duplicateFromId: DEFAULT_BOARD_ID,
  });
  assert.equal(activeBoard(dup).arrangement, "tall-right");
});

test("resize only changes adjacent cells and survives a layout round trip", () => {
  const weights = resizePair([1, 1, 1], 0, 0.1, 0.15);
  assert.deepEqual(weights, [1.3, 0.7, 1]);
  const saved = updateActiveBoard(workspaceSchema.parse({}), {
    sizes: { "row-0": weights },
  });
  assert.deepEqual(importLayout(exportLayout(saved)), saved);
  assert.throws(() => importLayout('{"format":"wrong"}'));
  assert.throws(() => importLayout("x".repeat(524289)));
  assert.equal(
    activeBoard(updateActiveBoard(saved, { columns: 2 })).sizes,
    undefined,
  );
});

test("host columns preserve each host order and keep duplicate labels distinct", () => {
  const third = { hostId: b.hostId, agentId: "two" };
  const original = [b, a, third];
  assert.deepEqual(hostGroups(original), [[b, third], [a]]);
  assert.deepEqual(original, [b, a, third]);
  const hosts = [
    { serverId: "aa000000", label: "Server" },
    { serverId: "bb000000", label: "Server" },
    { serverId: "cc", label: "Other" },
  ];
  const labels = distinguishHosts(hosts);
  assert.notEqual(labels[0].label, labels[1].label);
  assert.equal(labels[2].label, "Other");
  assert.equal(hosts[0].label, "Server");
});
