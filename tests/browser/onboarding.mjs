import assert from "node:assert/strict";
import { withBoardPage } from "./board-page.mjs";

await withBoardPage(async (page, url) => {
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const click = (name) => button(name).click();
  const settings = () =>
    page.evaluate(() => localStorage.getItem("fixture-board"));
  await page.goto(url);
  await click("Try demo");
  await click("Grid");
  await click("By host");
  await click("Expand");
  await click("Restore");
  await click("Compare sample replies");
  assert.equal(await page.getByText("How does search work?").count(), 2);
  await click("Close");
  assert.equal(await settings(), null);
  await click("Try demo");
  await click("Choose my chats");
  await click("Select multiple");
  await click("Select Session 0");
  await click("Cancel");
  assert.equal(await settings(), null);
  await click("Add chat");
  await click("Select multiple");
  await click("By host");
  await click("Select Session 0");
  await click("Select Session 1");
  await click("Select Session 2");
  await click("× Studio · Session 1");
  await click("Select Session 1");
  await click("Lab · 0");
  const search = page.getByPlaceholder(
    "Search name, model, folder or session ID",
  );
  await search.fill("Session 0");
  await click("Select Session 0");
  await search.clear();
  // A reconnected daemon can expose a readable conversation as closed.
  // It must remain selectable just as it is in the single-chat picker.
  await page.evaluate(() =>
    window.fixture.setAgentStatus("lab", "chat-1", "closed"),
  );
  await click("Select Session 1");
  await click("Select Session 2");
  const add = button("Add chats (6)");
  await page.evaluate(() => window.fixture.setHostOnline("studio", false));
  await page.getByText("Remove unavailable chats or reconnect.").waitFor();
  assert.ok(await add.isDisabled());
  await page.evaluate(() => {
    window.fixture.setHostOnline("studio", true);
    window.fixture.failSave = true;
  });
  await add.click();
  await page
    .getByText(/layout changed or could not/)
    .first()
    .waitFor();
  assert.equal(await settings(), null);
  await page.evaluate(() => (window.fixture.failSave = false));
  await add.click();
  await page.waitForFunction(
    () => document.querySelectorAll("[data-chat]").length === 6,
  );
  const saved = await settings();
  const { panels, arrangement } = JSON.parse(saved).boards[0];
  assert.equal(arrangement, "hosts");
  assert.equal(new Set(panels.map((p) => p.hostId + "/" + p.agentId)).size, 6);
  assert.equal(panels.filter((p) => p.hostId === "studio").length, 3);
  assert.equal(await page.evaluate(() => window.fixture.calls.length), 0);
  await page.reload();
  await page.waitForFunction(
    () => document.querySelectorAll("[data-chat]").length === 6,
  );
  assert.equal(await settings(), saved);
  await click("Add chat");
  await click("Select multiple");
  await click("Select Session 3");
  await page.evaluate(() => window.fixture.resetPanels(2));
  await page.getByText("The board changed. Reopen the picker.").waitFor();
  assert.ok(await button("Add chats (1)").isDisabled());
  assert.deepEqual(errors, []);
  console.log(
    "Demo isolation, multi-host selection, cancel, failed writes and stale boards passed.",
  );
});
