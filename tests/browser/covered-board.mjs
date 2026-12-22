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
