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
  await page
    .getByRole("checkbox", { name: "Select Session 0", exact: true })
    .click();
  await click("Cancel");
  await click("Keep editing");
  assert.ok(
    await page
      .getByRole("checkbox", { name: "Select Session 0", exact: true })
      .isChecked(),
  );
  await click("Cancel");
  await click("Discard selection");
  assert.equal(await settings(), null);
  await click("Add chat");
  await click("By host");
  await page
    .getByRole("checkbox", { name: "Select Session 0", exact: true })
    .click();
  await page
    .getByRole("checkbox", { name: "Select Session 1", exact: true })
    .click();
  await page
    .getByRole("checkbox", { name: "Select Session 2", exact: true })
    .click();
  await click("× Studio · Session 1");
  await page
    .getByRole("checkbox", { name: "Select Session 1", exact: true })
    .click();
  await click("Lab · 0");
  const search = page.getByPlaceholder(
    "Search name, model, folder or session ID",
  );
  await search.fill("Session 0");
  await page
    .getByRole("checkbox", { name: "Select Session 0", exact: true })
    .click();
  await search.clear();
  // A reconnected daemon can expose a readable conversation as closed.
  // It must remain selectable just as it is in the single-chat picker.
  await page.evaluate(() =>
    window.fixture.setAgentStatus("lab", "chat-1", "closed"),
  );
  await page
    .getByRole("checkbox", { name: "Select Session 1", exact: true })
    .click();
  await page
    .getByRole("checkbox", { name: "Select Session 2", exact: true })
    .click();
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
  const stripes = () =>
    page
      .locator('[data-testid="mhc-card"]')
      .evaluateAll((cards) =>
        cards.map((card) => getComputedStyle(card).borderLeftColor),
      );
  const beforeJoin = await stripes();
  assert.equal(new Set(beforeJoin).size, 2);
  await page.evaluate(() => window.fixture.addHost("archive", "Archive"));
  await click("Add chat");
  await button("Archive · 0").waitFor();
  assert.deepEqual(await stripes(), beforeJoin);
  assert.equal(await button("By host").getAttribute("aria-pressed"), "true");
  await page
    .getByRole("checkbox", { name: "Select Session 3", exact: true })
    .click();
  await page.evaluate(() => window.fixture.resetPanels(2));
  await page.getByText("The board changed. Reopen the picker.").waitFor();
  assert.ok(await button("Add chat (1)").isDisabled());
  assert.deepEqual(errors, []);
  console.log(
    "Demo isolation, multi-host selection, cancel, failed writes and stale boards passed.",
  );
});
