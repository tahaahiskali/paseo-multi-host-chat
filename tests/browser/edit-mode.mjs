import assert from "node:assert/strict";
import { withBoardPage } from "./board-page.mjs";

await withBoardPage(async (page, url) => {
  await page.goto(url);
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("New board").click();
  await page
    .getByRole("textbox", { name: "New board name", exact: true })
    .fill("Second");
  await button("Create board").click();
  await button("Edit layout").click();
  await button("Done").waitFor();
  // Editing one board must not leave the next board's layout unlocked.
  await page.keyboard.press("Alt+Shift+Digit1");
  await button("Edit layout").waitFor({ timeout: 3000 });
  assert.equal(await button("Done").count(), 0);
  console.log("Switching boards ends layout editing.");
});

await withBoardPage(async (page, url) => {
  page.setDefaultTimeout(4000);
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.goto(url);
  for (let i = 1; i <= 7; i++) {
    await button("New board").click();
    await page
      .getByRole("textbox", { name: "New board name" })
      .fill("Workspace " + i);
    await button("Create board").click();
  }
  await page.evaluate(() => window.fixture.resetPanels(3));
  await page.locator("[data-chat]").first().waitFor();
  const controls = ["Focus", "Compact", "Full", "Edit layout"];
  for (const width of [1920, 1440, 1280, 1120, 1024, 960, 800, 640, 390, 320]) {
    await page.setViewportSize({ width, height: 720 });
    for (const sidebar of width >= 800 ? [0, 350] : [0]) {
      await page.evaluate((size) => {
        document.getElementById("root").style.marginLeft = size + "px";
      }, sidebar);
      // React Native Web reports width after ResizeObserver fires. Sample
      // every control together after the responsive layout has settled.
      const positions = await page.evaluate(async (labels) => {
        const sample = () => labels.map((name) => {
          const el = document.querySelector('button[aria-label="' + name + '"]');
          return el.getBoundingClientRect().toJSON();
        });
        let last = sample();
        let stable = 0;
        for (let frame = 0; frame < 30; frame++) {
          await new Promise(requestAnimationFrame);
          const next = sample();
          stable = JSON.stringify(next) === JSON.stringify(last) ? stable + 1 : 0;
          if (stable >= 3) return next;
          last = next;
        }
        throw Error("Toolbar did not settle");
      }, controls);
      assert.ok(
        positions.every(r => r && Math.abs(r.y - positions[0].y) < 5 &&
          r.x >= sidebar && r.x + r.width <= width),
        "Single row at " + width + " with sidebar " + sidebar,
      );
      await page.evaluate(() => {
        const toast = document.createElement("div");
        toast.id = "test-notice";
        toast.dataset.testid = "app-toast";
        toast.textContent = "Thinking level applies next turn";
        toast.style.cssText = "position:fixed;top:0;left:50%;transform:translateX(-50%);width:min(480px,92vw);height:58px;z-index:999";
        document.body.append(toast);
      });
      const after = await button("Focus").boundingBox();
      assert.equal(after.y, positions[0].y, "A notice must not move the toolbar");
      for (const mode of ["Focus", "Full", "Compact"]) {
        await button(mode).click();
        await page.waitForFunction(
          name => document.querySelector('button[aria-label="'+name+'"]')?.getAttribute("aria-pressed")==="true",
          mode,
        );
      }
      await button("Edit layout").click();
      await button("Focus").click();
      await button("Compact").click();
      const done = await button("Done").boundingBox();
      const focus = await button("Focus").boundingBox();
      assert.ok(done.x + done.width <= width && Math.abs(done.y - focus.y) < 5);
      await button("Done").click();
      await page.evaluate(() => document.getElementById("test-notice").remove());
    }
  }
  await page.setViewportSize({ width: 800, height: 720 });
  const strip = page.getByTestId("mhc-toolbar-strip");
  await strip.evaluate(el => { el.scrollLeft = 0; });
  await strip.hover();
  await page.mouse.wheel(0, 140);
  await page.waitForFunction(() => document.querySelector('[data-testid="mhc-toolbar-strip"]').scrollLeft > 0);
  for (const digit of [1, 8]) {
    await page.keyboard.press("Alt+Shift+Digit" + digit);
    const tab = button("Switch to board " + (digit === 1 ? "Main" : "Workspace 7"));
    await page.waitForFunction((name) => {
      const el = document.querySelector('button[aria-label="' + name + '"]');
      if (el?.getAttribute("aria-pressed") !== "true") return false;
      const rect = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    }, await tab.getAttribute("aria-label"));
  }
  console.log("Single-row controls and mode changes under a centered notice passed.");
});
