import assert from "node:assert/strict";
import { test } from "node:test";
import { Journal } from "../client/journal.ts";
import { DraftStore } from "../client/drafts.ts";

test("native globals without a DOM event target keep local drafts in memory", async () => {
  const old = Object.getOwnPropertyDescriptor(globalThis, "window");
  try {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: globalThis,
    });
    const drafts = new DraftStore();
    const journal = new Journal("sample", drafts);
    const stop = journal.start();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(journal.ready, true);
    assert.equal(journal.enabled, false);
    assert.equal(journal.available, false);
    assert.equal(journal.issue, "");
    stop();
  } finally {
    if (old) Object.defineProperty(globalThis, "window", old);
    else delete globalThis.window;
  }
});
