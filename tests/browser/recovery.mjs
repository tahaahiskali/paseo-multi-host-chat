import assert from "node:assert/strict";
import { withBoardPage } from "./board-page.mjs";
await withBoardPage(async (page, url) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(6000);
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const click = (name) => button(name).click();
  const box = (name) => page.getByRole("textbox", { name, exact: true });
  const message = box("Shared message");
  const field = box("Compact message: Session 0 on Studio");
  await page.goto(url);
  await click("Research");
  await click("Studio · 0");
  await page
    .getByRole("checkbox", { name: "Select Session 0", exact: true })
    .click();
  await click("Add chat (1)");
  await page.evaluate(() => window.fixture.resetPanels(6));
  await page.reload();
  await field.waitFor();
  await page.keyboard.press("Control+Shift+k");
  const query = box("Find a board command");
  await query.fill("activity");
  await query.press("Enter");
  await page.getByText(/Studio · online · API/).waitFor();
  await click("Running");
  const snapshot = await page.getByRole("dialog").ariaSnapshot();
  assert.match(snapshot, /Activity center/);
  assert.match(snapshot, /Running/);
  await page.keyboard.press("Escape");
  // Sibling keys must stay independent when a modal opens after the pane grid.
  for (let i = 0; i < 3; i++) {
    await click("Board tasks");
    await click("Close");
    await click("Board settings");
    await click("Close");
    assert.equal(await page.locator("[data-chat]").count(), 6);
  }
  await field.fill("Only in memory");
  await page.reload();
  assert.equal(await field.inputValue(), "");
  await click("Board settings");
  const passphrase = crypto.randomUUID();
  async function unlock(window) {
    await window.locator('[aria-label="Recovery passphrase"]').fill(passphrase);
    await window.getByRole("button", { name: "Unlock", exact: true }).click();
  }
  await page.locator('[aria-label="Recovery passphrase"]').fill(passphrase);
  await click("Enable local recovery");
  await page.getByText("Encrypted local recovery").waitFor();
  await click("Close");
  await field.fill("Saved in Studio");
  await field.evaluate((el) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 24;
    canvas.getContext("2d").fillRect(0, 0, 12, 12);
    const bytes = Uint8Array.from(
      atob(canvas.toDataURL("image/png").split(",")[1]),
      (c) => c.charCodeAt(0),
    );
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], "sample.png", { type: "image/png" }));
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: transfer,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await page
    .getByRole("img", { name: "Pasted image" })
    .waitFor({ timeout: 5000 });

  await click("Board tasks");
  await click("Select Session 0 on Lab");
  await click("Send to selected (1)");
  await message.fill("Review this change");
  await click("Prompt templates");
  await box("Template name").fill("Quality");
  await click("Save template");
  await button("Quality").waitFor();
  await page.waitForTimeout(400);
  await page.reload();
  await page
    .locator('[aria-label="Recovery passphrase"]')
    .fill("invalid passphrase");
  await click("Unlock");
  await page.getByText(/Could not unlock/).waitFor();
  assert.equal(await field.count(), 0);
  await unlock(page);
  assert.equal(await field.inputValue(), "Saved in Studio");
  await page.getByRole("img", { name: "Pasted image" }).waitFor();
  const opened = page.waitForEvent("popup");
  await page.evaluate(() => {
    window.open(location.href, "_blank");
  });
  const peer = await opened;
  await unlock(peer);
  const old = peer.getByRole("textbox", {
    name: "Compact message: Session 0 on Studio",
  });
  assert.equal(await old.inputValue(), "Saved in Studio");
  assert.equal(await box("Compact message: Session 0 on Lab").inputValue(), "");
  await click("Board tasks");
  assert.equal(await message.inputValue(), "Review this change");
  await click("Review message");
  await click("Confirm send");
  await button("Compare replies").waitFor();
  const id = await page.evaluate(
    () => window.fixture.calls[0].options.messageId,
  );
  await click("Close");
  await field.fill("New Studio value");
  await page.waitForTimeout(400);
  await page.reload();
  await unlock(page);
  await click("Board tasks");
  await old.fill("A stale edit");
  await peer
    .getByText(/Local recovery did not save/)
    .first()
    .waitFor({ timeout: 4000 });
  const peerClick = (name) =>
    peer.getByRole("button", { name, exact: true }).click();
  await peerClick("Board settings");
  await peerClick("Erase local recovery");
  await peerClick("Confirm erase");
  await peer
    .getByText(/Could not erase/)
    .first()
    .waitFor();
  await peer.getByText("Encrypted local recovery").waitFor();
  await peer.close();
  await click("Task history");
  await click("Reopen replies");
  await page.getByText(/No matching reply/).waitFor();
  await page.evaluate((id) => {
    window.fixture.receipts = {
      "lab/chat-0": [{ item: { type: "user_message", clientMessageId: id } }],
    };
    window.fixture.replies["lab/chat-0"] = ["A fresh review"];
  }, id);
  await page
    .getByText("A fresh review", { exact: true })
    .waitFor({ timeout: 8000 });
  await click("Request review");
  assert.match(
    await message.inputValue(),
    /Independently review[^]*> A fresh review/,
  );
  assert.equal(await page.evaluate(() => window.fixture.calls.length), 0);
  await click("Select Session 0 on Studio");
  await click("Prompt templates");
  await click("Quality");
  assert.match(await message.inputValue(), /Review this change$/);
  await click("Review message");
  await page
    .getByText(/Session 0 · Studio ·/)
    .first()
    .waitFor();
  await click("Close");
  await click("Board settings");
  await click("Erase local recovery");
  await click("Confirm erase");
  await button("Enable local recovery").waitFor();
  await click("Auto-hide toolbar");
  await page.mouse.move(900, 800);
  await click("Show toolbar");
  await page.reload();
  assert.equal(await field.inputValue(), "");
  assert.equal(await page.evaluate(() => window.fixture.calls.length), 0);
  await click("Board tasks");
  await click("Task history");
  await page.getByText(/No tasks sent/).waitFor();
  assert.equal(
    await page.getByRole("img", { name: "Pasted image" }).count(),
    0,
  );
  await page.keyboard.press("Escape");
  assert.deepEqual(errors, []);
  console.log(
    "Local recovery, live review, task history, profiles and keyboard navigation passed.",
  );
});
