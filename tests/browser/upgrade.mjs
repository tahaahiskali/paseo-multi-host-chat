import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
// Load two isolated test apps on one browser origin so IndexedDB survives the upgrade.
assert.ok(
  process.argv[2],
  "Provide a trusted v0.9.0 source directory with its development dependencies",
);
const old = await import(
  pathToFileURL(resolve(process.argv[2], "tests/browser/board-page.mjs")).href
);
import * as next from "./board-page.mjs";
await next.withBoardPage(async (_, newUrl) =>
  old.withBoardPage(async (page, url) => {
    page.setDefaultTimeout(6000);
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).first().click();
    const pass = crypto.randomUUID();
    const secret = page.locator('[aria-label="Recovery passphrase"]');
    const field = page.getByRole("textbox", {
      name: "Compact message: Session 0 on Studio",
      exact: true,
    });
    await page.goto(url);
    await click("Research");
    await click("Studio");
    await click("Select Session 0");
    await field.waitFor();
    await page.evaluate(() => window.fixture.resetPanels(6));
    await click("Board settings");
    await secret.fill(pass);
    await click("Enable local recovery");
    await page.getByText("Encrypted local recovery").waitFor();
    await click("Close");
    await field.fill("A fictional draft");
    // Wait for the encrypted, debounced write before replacing the client bundle.
    await page.waitForTimeout(1600);
    const layout = await page.evaluate(() =>
      localStorage.getItem("fixture-board"),
    );
    await page.route("**/app.js", async (route) =>
      route.fulfill({
        body: await (await fetch(newUrl + "/app.js")).text(),
        contentType: "text/javascript",
      }),
    );
    await page.reload();
    await secret.fill(pass);
    await click("Unlock");
    await page.waitForFunction(
      () => document.querySelectorAll("[data-chat]").length === 6,
    );
    assert.equal(
      layout,
      await page.evaluate(() => localStorage.getItem("fixture-board")),
    );

    assert.equal(await field.inputValue(), "A fictional draft");
    await page.evaluate(() => window.fixture.setHostOnline("lab", false));
    await page.waitForFunction(
      () => document.querySelectorAll("[data-chat]").length === 3,
    );
    await page.evaluate(() => window.fixture.setHostOnline("lab", true));
    await page.waitForFunction(
      () => document.querySelectorAll("[data-chat]").length === 6,
    );
    assert.equal(await field.inputValue(), "A fictional draft");
    assert.equal(await page.evaluate(() => window.fixture.calls.length), 0);
    console.log("Upgrade OK");
  }),
);
