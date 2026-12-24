import assert from "node:assert/strict";
import { withBoardPage } from "./board-page.mjs";

// Returning from another host's chat opens a board above the covered one.
await withBoardPage(async (page, url) => {
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const seen = (locator) => locator.filter({ visible: true }).first();
  const click = (name) =>
    seen(page.getByRole("button", { name, exact: true })).click();
  const field = () =>
    seen(page.locator('[aria-label="Compact message: Session 0 on Studio"]'));
  const passphrase = crypto.randomUUID();
  const unlock = async () => {
    await seen(page.locator('[aria-label="Recovery passphrase"]')).fill(
      passphrase,
    );
    await click("Unlock");
  };
  await page.goto(url);
  await page.evaluate(() => window.fixture.resetPanels(2));
  await field().fill("First");
  await click("Board settings");
  await seen(page.locator('[aria-label="Recovery passphrase"]')).fill(
    passphrase,
  );
  await click("Enable local recovery");
  await page.getByText("Encrypted local recovery").waitFor();
  await click("Close");

  await page.evaluate(() => window.coverBoard());
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="mhc-card"]').length > 2 ||
      [...document.querySelectorAll('[aria-label="Recovery passphrase"]')].length,
  );
  if (await page.locator('[aria-label="Recovery passphrase"]:visible').count())
    await unlock();
  assert.equal(await field().inputValue(), "First");
  for (const text of ["Second", "Second and", "Second and third"]) {
    await field().fill(text);
    await page.waitForTimeout(260);
  }
  await page.waitForTimeout(500);
  assert.equal(
    await page.getByText(/Local recovery did not save/).count(),
    0,
    "Two boards must not fight over one saved copy",
  );
  await page.reload();
  await unlock();
  assert.equal(await field().inputValue(), "Second and third");
  assert.deepEqual(errors, []);
  console.log("A covered board shares one recovery session.");
});

await withBoardPage(async (page, url) => {
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const visible = (locator) => locator.filter({ visible: true });
  const button = (name) =>
    visible(page.getByRole("button", { name, exact: true })).first();
  const card = (id) =>
    visible(page.locator(`[data-testid="mhc-card"]:has([data-chat="${id}"])`));
  const chat = (id) => visible(page.locator(`[data-chat="${id}"]`));
  const labInput = () =>
    visible(
      page.getByRole("textbox", {
        name: "Compact message: Session 0 on Lab",
        exact: true,
      }),
    );
  await page.goto(url);
  await page.getByText("Build your first view").waitFor();
  await page.evaluate(() => window.fixture.resetPanels(2));
  const reopen = async () => {
    const old = await visible(page.getByTestId("mhc-actions")).elementHandle();
    await page.evaluate(() => window.reopenBoard());
    await old.waitForElementState("hidden");
    await visible(page.getByTestId("mhc-actions")).waitFor();
  };
  const cover = async () => {
    const old = await visible(page.getByTestId("mhc-actions")).elementHandle();
    await page.evaluate(() => window.coverBoard());
    await old.waitForElementState("hidden");
    await visible(page.getByTestId("mhc-actions")).waitFor();
  };

  // Compact draft on Studio survives reopen; then auto-hide collapses Lab until Lab's Write is clicked.
  const studioInput = () =>
    visible(
      page.getByRole("textbox", {
        name: "Compact message: Session 0 on Studio",
        exact: true,
      }),
    );
  await studioInput().fill("Do not send");
  assert.equal(await chat("studio/chat-0").getAttribute("data-composer"), "off");
  assert.equal(await chat("lab/chat-0").getAttribute("data-composer"), "off");
  await reopen();
  assert.equal(await studioInput().inputValue(), "Do not send");

  // Auto-hide restores the second card (Lab) across both reopenBoard and coverBoard.
  await button("Board settings").click();
  await button("Auto-hide compact input").click();
  await card("lab/chat-0").getByRole("button", { name: "Write", exact: true }).click();
  await labInput().fill("Keep me visible");
  assert.equal(await visible(page.locator("[data-compact-input]")).count(), 1);
  await reopen();
  assert.equal(await visible(page.locator("[data-compact-input]")).count(), 1);
  assert.equal(await labInput().inputValue(), "Keep me visible");
  await cover();
  assert.equal(await visible(page.locator("[data-compact-input]")).count(), 1);
  assert.equal(await labInput().inputValue(), "Keep me visible");
  await reopen();

  // Focus mode restores native composer on the second card (Lab) only.
  await button("Focus").click();
  assert.equal(await chat("studio/chat-0").getAttribute("data-composer"), "off");
  assert.equal(await chat("lab/chat-0").getAttribute("data-composer"), "off");
  await card("lab/chat-0").getByRole("button", { name: "Write", exact: true }).click();
  assert.equal(await chat("studio/chat-0").getAttribute("data-composer"), "off");
  assert.equal(await chat("lab/chat-0").getAttribute("data-composer"), "on");
  await reopen();
  await card("lab/chat-0").getByRole("button", { name: "Read", exact: true }).waitFor();
  assert.equal(await chat("studio/chat-0").getAttribute("data-composer"), "off");
  assert.equal(await chat("lab/chat-0").getAttribute("data-composer"), "on");
  await cover();
  await card("lab/chat-0").getByRole("button", { name: "Read", exact: true }).waitFor();
  assert.equal(await chat("studio/chat-0").getAttribute("data-composer"), "off");
  assert.equal(await chat("lab/chat-0").getAttribute("data-composer"), "on");
  await reopen();

  // Expand mode restores only the second card (Lab) with its native composer active.
  await button("Compact").click();
  await card("lab/chat-0").getByRole("button", { name: "Expand", exact: true }).click();
  await button("Restore").waitFor();
  assert.equal(await visible(page.locator("[data-chat]")).count(), 1);
  assert.equal(await chat("lab/chat-0").getAttribute("data-composer"), "on");
  await reopen();
  await button("Restore").waitFor();
  assert.equal(await visible(page.locator("[data-chat]")).count(), 1);
  assert.equal(await chat("studio/chat-0").count(), 0);
  assert.equal(await chat("lab/chat-0").getAttribute("data-composer"), "on");
  await cover();
  await button("Restore").waitFor();
  assert.equal(await visible(page.locator("[data-chat]")).count(), 1);
  assert.equal(await chat("studio/chat-0").count(), 0);
  assert.equal(await chat("lab/chat-0").getAttribute("data-composer"), "on");
  await reopen();
  await button("Restore").click();
  assert.equal(await visible(page.locator("[data-chat]")).count(), 2);
  assert.equal(await labInput().inputValue(), "Keep me visible");

  // Switching boards clears active/writing composer state and does not leak back on reopen.
  await button("Focus").click();
  await card("lab/chat-0").getByRole("button", { name: "Read", exact: true }).waitFor();
  assert.equal(await chat("lab/chat-0").getAttribute("data-composer"), "on");
  await button("New board").click();
  await visible(page.getByRole("textbox", { name: "New board name", exact: true })).fill("Second");
  await button('Duplicate "Main"').click();
  await button("Create board").click();
  await card("lab/chat-0").getByRole("button", { name: "Write", exact: true }).waitFor();
  assert.equal(await chat("lab/chat-0").getAttribute("data-composer"), "off");
  await button("Switch to board Main").click();
  await card("lab/chat-0").getByRole("button", { name: "Write", exact: true }).waitFor();
  assert.equal(await chat("lab/chat-0").getAttribute("data-composer"), "off");
  await reopen();
  await card("lab/chat-0").getByRole("button", { name: "Write", exact: true }).waitFor();
  assert.equal(await chat("lab/chat-0").getAttribute("data-composer"), "off");
  await button("Compact").click();
  assert.equal(await visible(page.locator("[data-compact-input]")).count(), 0);
  await reopen();
  assert.equal(await visible(page.locator("[data-compact-input]")).count(), 0);

  assert.equal(await page.evaluate(() => window.fixture.calls.length), 0);
  assert.deepEqual(errors, []);
  console.log("Composer restore across reopen, coverBoard, second card and board switches passed.");
});

await withBoardPage(async (page, url) => {
  page.setDefaultTimeout(5000);
  const click = name => page.getByRole("button", { name, exact: true }).first().click();
  await page.goto(url);
  await page.getByText("Build your first view").waitFor();
  await page.evaluate(() => window.fixture.resetPanels(2));
  await click("Board settings");
  await page.locator('[aria-label="Recovery passphrase"]').fill(crypto.randomUUID());
  await click("Enable local recovery");
  await page.getByText("Encrypted local recovery").waitFor();
  await click("Close");
  const field = page.locator("[data-compact-input]").first();
  await field.fill("Protected draft");
  await page.waitForTimeout(450);
  const old = await field.elementHandle();
  await page.evaluate(() => window.reopenBoard());
  await old.waitForElementState("hidden");
  await field.waitFor({ timeout: 2000 });
  assert.equal(await field.inputValue(), "Protected draft");
  await page.reload();
  await click("Use memory only");
  assert.equal(await field.inputValue(), "");
});

// Window title reflects Multi-Host Chat when visible, yields when covered, and restores when uncovered.
await withBoardPage(async (page, url) => {
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(url);
  await page.getByText("Build your first view").waitFor();
  assert.equal(await page.title(), "Multi-Host Chat");

  // Leaving the board lets another screen own document.title without interference.
  await page.evaluate(() => window.hideBoard(true, "Sample workspace chat"));
  await page.getByTestId("mhc-actions").waitFor({ state: "hidden" });
  await page.waitForTimeout(150);
  assert.equal(await page.title(), "Sample workspace chat");

  // Returning to the same mounted board restores the board title.
  await page.evaluate(() => window.hideBoard(false));
  await page.getByTestId("mhc-actions").waitFor({ state: "visible" });
  await page.waitForFunction(() => document.title === "Multi-Host Chat");

  // Reopening from a stale title also sets the board title immediately.
  await page.evaluate(() => {
    document.title = "Previous chat";
    window.reopenBoard();
  });
  await page.waitForFunction(() => document.title === "Multi-Host Chat");
  assert.deepEqual(errors, []);
  console.log("Window title sync across mount, hide and return passed.");
});
