import assert from "node:assert/strict";
import { withBoardPage } from "./board-page.mjs";
await withBoardPage(async (page, url) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(7000);
  await page.goto(url);
  await page.getByText("Build your first view").waitFor();
  await page.evaluate(() => window.fixture.resetPanels(4));
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  const box = (name) =>
    page.getByRole("textbox", { name, exact: true }).first();
  const palette = async (name) => {
    await click("Command palette");
    await box("Find a board command").fill(name);
    await page.keyboard.press("Enter");
  };
  await click("Board settings");
  await box("Layout name").fill("Writing");
  await click("Save layout");
  await click("Edit layout");
  await click("By host");
  await click("Done");
  await click("Board settings");
  await click("Apply Writing");
  await page.locator("[data-testid=mhc-grid]").waitFor();
  assert.equal(await page.locator("[data-chat]").count(), 4);
  await click("Board settings");
  await click("Notify on errors and approvals");
  await page.evaluate(() =>
    window.fixture.flag("studio", "chat-0", "finished"),
  );
  assert.equal(await page.getByText(/approval or error review/).count(), 0);
  await page.evaluate(() => window.fixture.flag("lab", "chat-0", "permission"));
  await page.getByText(/approval or error review/).waitFor();
  await click("Dismiss");
  await page.evaluate(() => {
    window.fixture.replies["lab/chat-4"] = ["hidden session needle"];
    window.fixture.replies["studio/chat-0"] = ["Active session Needle"];
  });
  await palette("Global search");
  await box("Search messages").fill("needle");
  await click("Search chats");
  await page.getByText("hidden session needle").waitFor();
  await page.getByText("Active session Needle").waitFor();
  await page.keyboard.press("Escape");
  await palette("Performance");
  await page
    .getByText(/First response/)
    .first()
    .waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => window.fixture.calls.length), 0);
  await click("Board tasks");
  await click("Select Session 0 on Studio");
  await click("Select Session 0 on Lab");
  await click("Group controls");
  await click("Stop turns");
  await page.evaluate(() => (window.fixture.activeTurn = "turn-2"));
  await click("Confirm · Stop turns");
  await page.getByText(/Unconfirmed or changed/).waitFor();
  assert.equal(await page.evaluate(() => window.fixture.interrupts.length), 0);
  await click("Stop turns");
  await click("Confirm · Stop turns");
  await page.waitForFunction(() => window.fixture.interrupts.length === 1);
  await page.evaluate(() => {
    for (const host of ["studio", "lab"])
      window.fixture.setQueued(host, "chat-0", [
        { id: "one", state: "queued", text: "Next" },
      ]);
  });
  await click("Restore next");
  await click("Confirm · Restore next");
  await page.waitForFunction(() => window.fixture.queueActions.length === 2);
  await click("Back to tasks");
  await click("Close");
  assert.equal(
    await box("Compact message: Session 0 on Studio").inputValue(),
    "Next",
  );
  assert.deepEqual(errors, []);
  console.log(
    "Cross-host search, activity metrics, layouts and notices passed.",
  );
});
