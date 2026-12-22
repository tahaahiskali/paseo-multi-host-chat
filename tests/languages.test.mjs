import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile, readdir } from "node:fs/promises";
import { translator } from "../client/locales/copy.ts";
import {
  formatBoardIssue,
  formatElapsed,
  formatLastActivity,
} from "../client/locales/format.ts";
import { messages } from "../client/locales/messages.ts";
import { previewQueueItem } from "../client/queue.ts";
import { markdown } from "../client/comparison.ts";
import { formatResetCountdown } from "../client/usage.ts";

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
  for (const dir of [root, new URL("./locales/", root)]) {
    for (const file of await readdir(dir)) {
      if (!file.endsWith(".tsx") && !file.endsWith(".ts")) continue;
      if (file === "messages.ts") continue;
      const source = await readFile(new URL(file, dir), "utf8");
      for (const [, key] of source.matchAll(/\btr\(\s*"([^"\n]+)"/g))
        assert.ok(Object.hasOwn(messages, key), file + " missing " + key);
    }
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

test("Turkish and Chinese cover comparison export, reset countdown, attention notice and board errors", () => {
  const tr = translator("tr-TR");
  const cn = translator("zh-Hans-CN");
  const sample = [
    {
      target: {
        hostId: "studio",
        agentId: "chat-0",
        host: "Studio",
        title: "Session 0",
      },
      value: "Checked.",
    },
  ];
  assert.match(markdown(sample, tr), /^# Yanıt karşılaştırması\n/);
  assert.match(markdown(sample, cn), /^# 回复对比\n/);

  const now = Date.parse("2026-12-11T10:00:00Z");
  assert.equal(formatResetCountdown("2026-12-11T10:00:30Z", now, tr), "<1 dk");
  assert.equal(formatResetCountdown("2026-12-11T10:42:00Z", now, tr), "42 dk");
  assert.equal(
    formatResetCountdown("2026-12-11T13:15:00Z", now, tr),
    "3 sa 15 dk",
  );
  assert.equal(
    formatResetCountdown("2026-12-14T14:00:00Z", now, tr),
    "3 g 4 sa",
  );
  assert.equal(
    formatResetCountdown("2026-12-11T10:00:30Z", now, cn),
    "<1分钟",
  );
  assert.equal(
    formatResetCountdown("2026-12-11T13:15:00Z", now, cn),
    "3小时15分钟",
  );
  assert.equal(
    formatResetCountdown("2026-12-14T14:00:00Z", now, cn),
    "3天4小时",
  );

  assert.equal(
    tr("{count} chat needs approval or error review", { count: 1 }),
    "1 sohbet onay veya hata incelemesi bekliyor",
  );
  assert.equal(
    cn("{count} chats need approval or error review", { count: 2 }),
    "2 个对话需要批准或错误检查",
  );
  assert.equal(
    tr("Could not save the layout: {error}", { error: "disk full" }),
    "Düzen kaydedilemedi: disk full",
  );
  assert.equal(
    cn("Could not update the board: {error}", { error: "disk full" }),
    "无法更新看板：disk full",
  );
  assert.equal(
    formatBoardIssue(
      "Could not update the board: {error}",
      "The board already has ten chats.",
      tr,
    ),
    "Pano güncellenemedi: Bu panoda zaten on sohbet var.",
  );
  assert.equal(formatElapsed(125, tr), "2 dk 5 sn");
  assert.equal(formatElapsed(125, cn), "2分5秒");
  assert.equal(formatLastActivity(15, tr), "şimdi");
  assert.equal(formatLastActivity(300, tr), "5 dk");
  assert.equal(formatLastActivity(7200, tr), "2 sa");
  assert.equal(formatLastActivity(172800, tr), "2 g");
  assert.equal(formatLastActivity(300, cn), "5分钟");
  assert.equal(formatLastActivity(7200, cn), "2小时");
  assert.equal(formatLastActivity(172800, cn), "2天");
});
