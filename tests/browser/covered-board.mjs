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
  page.setDefaultTimeout(4000);
  const button = name => page.getByRole("button", { name, exact: true }).first();
  const input = page.getByRole("textbox", { name: "Compact message: Session 0 on Lab" });
  await page.goto(url);
  await page.getByText("Build your first view").waitFor();
  await page.evaluate(() => window.fixture.resetPanels(2));
  const reopen = async () => {
    const old = await page.getByTestId("mhc-actions").elementHandle();
    await page.evaluate(() => window.reopenBoard());
    await old.waitForElementState("hidden");
    await page.getByTestId("mhc-actions").waitFor();
  };
  await input.fill("Do not send");
  await reopen();
  assert.equal(await input.inputValue(), "Do not send");
  await button("Board settings").click();
  await button("Auto-hide compact input").click();
  await button("Write").click();
  const shown = page.locator("[data-compact-input]");
  await shown.fill("Keep me visible");
  await reopen();
  assert.equal(await shown.inputValue(), "Keep me visible");
  await button("Focus").click();
  await button("Write").click();
  await reopen();
  await button("Read").waitFor();
  await button("Compact").click();
  await button("Expand").click();
  await reopen();
  await button("Restore").waitFor();
  assert.equal(await page.evaluate(() => window.fixture.calls.length), 0);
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
