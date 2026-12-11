import { test } from "node:test";
import assert from "node:assert/strict";
import {
  extractUserPromptsFromTimeline,
  INITIAL_HISTORY_NAV,
  isCaretOnFirstLine,
  isCaretOnLastLine,
  MAX_HISTORY_CHATS,
  MAX_PROMPTS_PER_CHAT,
  mergePromptHistory,
  PromptHistoryStore,
  stepHistoryDown,
  stepHistoryUp,
} from "../client/history.ts";

test("extractUserPromptsFromTimeline keeps non-empty user messages and collapses adjacent duplicates", () => {
  const prompts = extractUserPromptsFromTimeline({
    entries: [
      { item: { type: "user_message", text: "First question" } },
      { item: { type: "assistant_message", text: "Answer" } },
      { item: { type: "user_message", text: "   " } },
      { item: { type: "user_message", text: "First question" } },
      { item: { type: "tool_call", text: "ignored" } },
      { item: { type: "user_message", text: "Second question" } },
    ],
  });
  assert.deepEqual(prompts, ["First question", "Second question"]);
});

test("mergePromptHistory avoids duplicating overlapping local sends and caps size", () => {
  const merged = mergePromptHistory(
    ["older", "shared-1", "shared-2"],
    ["shared-1", "shared-2", "newest"],
  );
  assert.deepEqual(merged, ["older", "shared-1", "shared-2", "newest"]);

  const many = Array.from({ length: MAX_PROMPTS_PER_CHAT + 15 }, (_, i) => `p${i}`);
  const capped = mergePromptHistory(many, []);
  assert.equal(capped.length, MAX_PROMPTS_PER_CHAT);
  assert.equal(capped[0], "p15");
  assert.equal(capped[capped.length - 1], `p${MAX_PROMPTS_PER_CHAT + 14}`);
});

test("caret line checks and up/down navigation preserve draft and multiline boundaries", () => {
  assert.equal(isCaretOnFirstLine("single line", 11, 11), true);
  assert.equal(isCaretOnFirstLine("line1\nline2", 5, 5), true);
  assert.equal(isCaretOnFirstLine("line1\nline2", 6, 6), false);
  assert.equal(isCaretOnFirstLine("line1\nline2", 0, 3), false);

  assert.equal(isCaretOnLastLine("single line", 0, 0), true);
  assert.equal(isCaretOnLastLine("line1\nline2", 6, 6), true);
  assert.equal(isCaretOnLastLine("line1\nline2", 5, 5), false);

  const items = ["oldest", "multi\nline", "latest"];
  const s1 = stepHistoryUp(items, INITIAL_HISTORY_NAV, "wip draft");
  assert.deepEqual(s1, {
    nextText: "latest",
    nextNav: { index: 2, savedDraft: "wip draft" },
    caret: "end",
  });
  const s2 = stepHistoryUp(items, s1.nextNav, s1.nextText);
  assert.deepEqual(s2, {
    nextText: "multi\nline",
    nextNav: { index: 1, savedDraft: "wip draft" },
    caret: "start",
  });
  const s3 = stepHistoryUp(items, s2.nextNav, s2.nextText);
  assert.deepEqual(s3, {
    nextText: "oldest",
    nextNav: { index: 0, savedDraft: "wip draft" },
    caret: "end",
  });
  assert.equal(stepHistoryUp(items, s3.nextNav, s3.nextText), null);

  const d1 = stepHistoryDown(items, s3.nextNav);
  assert.equal(d1?.nextText, "multi\nline");
  assert.equal(d1?.caret, "end");
  const d2 = stepHistoryDown(items, d1.nextNav);
  assert.equal(d2?.nextText, "latest");
  const d3 = stepHistoryDown(items, d2.nextNav);
  assert.deepEqual(d3, {
    nextText: "wip draft",
    nextNav: INITIAL_HISTORY_NAV,
    caret: "end",
  });
  assert.equal(stepHistoryDown(items, INITIAL_HISTORY_NAV), null);
});

test("PromptHistoryStore coalesces timeline hydration, merges local records and bounds chats", async () => {
  const store = new PromptHistoryStore();
  let calls = 0;
  let resolveFetch;
  const connect = () => ({
    agents: {
      ref: () => ({
        timeline: {
          refetch() {
            calls += 1;
            return new Promise((resolve) => {
              resolveFetch = resolve;
            });
          },
        },
      }),
    },
  });

  store.record("h1/a1", "sent locally");
  const p1 = store.hydrate("h1/a1", connect, "h1", "a1");
  const p2 = store.hydrate("h1/a1", connect, "h1", "a1");
  assert.equal(calls, 1);
  resolveFetch({
    entries: [
      { item: { type: "user_message", text: "from daemon 1" } },
      { item: { type: "user_message", text: "sent locally" } },
    ],
  });
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.deepEqual(r1, ["from daemon 1", "sent locally"]);
  assert.deepEqual(r2, ["from daemon 1", "sent locally"]);
  assert.equal(store.isHydrated("h1/a1"), true);

  // Subsequent hydrate is cached.
  await store.hydrate("h1/a1", connect, "h1", "a1");
  assert.equal(calls, 1);

  // Offline / failing hydrate leaves store usable and unhydrated for retry.
  const failing = () => ({
    agents: {
      ref: () => ({
        timeline: {
          async refetch() {
            throw new Error("offline");
          },
        },
      }),
    },
  });
  const fallback = await store.hydrate("h2/a2", failing, "h2", "a2");
  assert.deepEqual(fallback, []);
  assert.equal(store.isHydrated("h2/a2"), false);

  // Chat capacity stays bounded.
  for (let i = 0; i < MAX_HISTORY_CHATS + 5; i++) {
    store.record(`host/chat-${i}`, `msg-${i}`);
  }
  assert.deepEqual(store.get("host/chat-0"), []);
  assert.deepEqual(
    store.get(`host/chat-${MAX_HISTORY_CHATS + 4}`),
    [`msg-${MAX_HISTORY_CHATS + 4}`],
  );
});
