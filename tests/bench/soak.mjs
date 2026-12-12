import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { withBoardPage } from "../browser/board-page.mjs";

const seconds = Number(process.argv[2] ?? 28800);
assert.ok(
  seconds >= 1 && seconds <= 43200,
  "Use a duration between 1 second and 12 hours",
);
await withBoardPage(async (page, url) => {
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  page.setDefaultTimeout(7000);
  await page.goto(url);
  await page.evaluate(() => {
    window.fixture.liveStreams = true;
    window.fixture.resetPanels(6);
  });
  const field = page.getByRole("textbox", {
    name: "Compact message: Session 0 on Studio",
  });
  const until = Date.now() + seconds * 1000;
  const series = [];
  for (let i = 0; ; i++) {
    await field.fill("Local draft " + i);
    await page.evaluate((i) => {
      for (const card of document.querySelectorAll("[data-chat]")) {
        const [host, id] = card.dataset.chat.split("/");
        for (let j = 0; j < 10; j++)
          window.fixture.pushStreamChunk(
            host,
            id,
            "Frame " + i + " " + j + " sample ".repeat(40),
          );
      }
      window.fixture.setHostOnline("lab", false);
    }, i);
    await page.waitForFunction(
      () => document.querySelectorAll("[data-chat]").length === 3,
    );
    if (i % 20 === 0) {
      await cdp.send("Page.setWebLifecycleState", { state: "frozen" });
      await wait(400);
      await cdp.send("Page.setWebLifecycleState", { state: "active" });
    }
    await page.evaluate(() => window.fixture.setHostOnline("lab", true));
    await page.waitForFunction(
      () => document.querySelectorAll("[data-chat]").length === 6,
    );
    assert.equal(await field.inputValue(), "Local draft " + i);
    await page.getByRole("button", { name: "Activity center" }).click();
    await page.keyboard.press("Escape");
    await page.locator("dialog").waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Board tasks" }).click();
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await page.getByRole("button", { name: "Board settings" }).click();
    await page.getByRole("button", { name: "Close", exact: true }).click();
    assert.equal(await page.locator("[data-chat]").count(), 6);
    assert.deepEqual(errors, []);
    assert.equal(await page.evaluate(() => window.fixture.calls.length), 0);
    await cdp.send("HeapProfiler.collectGarbage");
    const data = await cdp.send("Performance.getMetrics");
    const metrics = Object.fromEntries(
      data.metrics.map((m) => [m.name, m.value]),
    );
    const sample = {
      at: new Date().toISOString(),
      cycle: i,
      heapMiB: +(metrics.JSHeapUsedSize / 1048576).toFixed(2),
      nodes: metrics.Nodes,
      listeners: metrics.JSEventListeners,
    };
    series.push(sample);
    if (i % 10 === 0 || Date.now() >= until)
      console.log(JSON.stringify(sample));
    if (Date.now() >= until) break;
    await wait(Math.min(30000, Math.max(0, until - Date.now())));
  }
  if (series.length > 100) {
    const avg = (window) =>
      window.reduce((sum, n) => sum + n.heapMiB, 0) / window.length;
    const growth = avg(series.slice(-30)) - avg(series.slice(40, 70));
    console.log("Post-warmup retained heap change (MiB)", growth);
    assert.ok(
      growth < 16,
      "Retained heap grew by 16 MiB or more. Inspect the series.",
    );
  }
  console.log("Soak completed", series.length, "cycles");
});
