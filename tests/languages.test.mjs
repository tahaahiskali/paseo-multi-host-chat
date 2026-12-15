import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile, readdir } from "node:fs/promises";
import { translator } from "../client/locales/copy.ts";
import { messages } from "../client/locales/messages.ts";
import { previewQueueItem } from "../client/queue.ts";

test("Turkish and Chinese messages retain every substitution and cover UI literals", async () => {
  const fields = (text) =>
    [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
  for (const [key, translations] of Object.entries(messages)) {
    assert.equal(translations.length, 2);
    for (const copy of translations) {
      assert.ok(copy.trim(), key);
      assert.deepEqual(fields(copy), fields(key), key);
    }
  }
  const root = new URL("../client/", import.meta.url);
  for (const file of await readdir(root)) {
    if (!file.endsWith(".tsx")) continue;
    const source = await readFile(new URL(file, root), "utf8");
    for (const [, key] of source.matchAll(/\btr\(\s*"([^"\n]+)"/g))
      assert.ok(Object.hasOwn(messages, key), file + " missing " + key);
  }
});

test("locale fallback never rewrites identifiers or queued content", () => {
  const tr = translator("tr-TR");
  const cn = translator("zh-Hans-CN");
  const key = "{provider} remaining quota {percent}%";
  const args = { provider: "{percent} · $& · Try demo", percent: 23 };
  assert.equal(tr(key, args), "{percent} · $& · Try demo kalan kota %23");
  assert.equal(cn(key, args), "{percent} · $& · Try demo 剩余额度 23%");
  assert.equal(
    translator("de-DE")(key, args),
    "{percent} · $& · Try demo remaining quota 23%",
  );
  assert.equal(translator("zh-Hant")("Add chat"), "Add chat");
  assert.equal(tr("constructor"), "constructor");
  assert.equal(cn("Unknown source"), "Unknown source");
  const item = {
    id: "sample",
    state: "queued",
    text: "Add chat",
    attachmentCount: 2,
  };
  assert.equal(previewQueueItem(item, tr), "Add chat (+2 dosya)");
  assert.equal(previewQueueItem(item, cn), "Add chat (+2 个文件)");
});
