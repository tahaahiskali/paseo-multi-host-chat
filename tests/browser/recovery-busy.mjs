import assert from "node:assert/strict";
import { withBoardPage } from "./board-page.mjs";
await withBoardPage(async (page, url) => {
  page.setDefaultTimeout(8000);
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const click = (name) => button(name).click();
  await page.goto(url);
  await page.evaluate(() => window.fixture.resetPanels(2));
  await click("Board settings");
  await page
    .locator('[aria-label="Recovery passphrase"]')
    .fill(crypto.randomUUID());
  await click("Enable local recovery");
  await page.getByText("Encrypted local recovery").waitFor();
  await click("Close");
  const draft = page.getByRole("textbox", {
    name: "Compact message: Session 0 on Studio",
  });
  // Hold one real encryption operation until we have opened the erase prompt.
  await page.evaluate(() => {
    const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
    crypto.subtle.encrypt = async (...args) => {
      crypto.subtle.encrypt = encrypt;
      await new Promise((resolve) => {
        window.releaseEncryption = resolve;
      });
      return encrypt(...args);
    };
  });
  await draft.fill("A draft pending encryption");
  await page.waitForFunction(() => !!window.releaseEncryption);
  await click("Board settings");
  await button("Erase local recovery").waitFor();
  assert.ok(await button("Erase local recovery").isDisabled());
  await page.evaluate(() => window.releaseEncryption());
  await click("Erase local recovery");
  await click("Confirm erase");
  await button("Enable local recovery").waitFor();
  await page.reload();
  assert.equal(await draft.inputValue(), "");
  assert.equal(
    await page.locator('[aria-label="Recovery passphrase"]').count(),
    0,
  );
  console.log("Recovery controls follow the pending write and verified erase.");
});
