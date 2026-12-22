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

await withBoardPage(async (page, url) => {
  page.setDefaultTimeout(4500);
  await page.goto(url);
  await page.getByText("Build your first view").waitFor();
  await page.evaluate(() => {
    const base = { hostId: "studio", provider: "codex", status: "idle" };
    window.fixture.setCustomAgents([
      { ...base, id: "root", title: "Planning" },
      { ...base, id: "child-a", title: "Draft", parentAgentId: "root" },
      { ...base, id: "child-b", title: "Review", parentAgentId: "root" },
      {
        ...base,
        id: "hidden",
        title: "Helper",
        parentAgentId: "root",
        background: true,
      },
    ]);
    window.fixture.resetPanels(1);
  });
  await page.getByRole("button", { name: "Add chat", exact: true }).click();
  const dialog = page.getByRole("dialog");
  assert.equal(
    await dialog.getByRole("checkbox", { name: "Select Helper" }).count(),
    0,
  );
  const query = dialog.getByPlaceholder(
    "Search name, model, folder or session ID",
  );
  for (const name of ["Draft", "Review"]) {
    await query.fill(name);
    await dialog
      .getByRole("checkbox", { name: "Select " + name, exact: true })
      .click();
  }
  await dialog.getByRole("button", { name: "Add chats (2)" }).click();
  for (const id of ["root", "child-a", "child-b"])
    await page.locator('[data-chat="studio/' + id + '"]').waitFor();
  assert.equal(await page.evaluate(() => window.fixture.calls.length), 0);
});

await withBoardPage(async (page, url) => {
  page.setDefaultTimeout(4500);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  // Desktop modal dismiss protects pending selections.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(url);
  await button("Add chat").click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("checkbox", { name: "Select Session 0", exact: true })
    .click();
  await page.evaluate(() => window.fixture.dismissModal());
  await dialog.getByRole("button", { name: "Keep editing", exact: true }).click();
  assert.ok(
    await dialog
      .getByRole("checkbox", { name: "Select Session 0", exact: true })
      .isChecked(),
  );
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await dialog
    .getByRole("button", { name: "Discard selection", exact: true })
    .click();
  await dialog.waitFor({ state: "detached" });

  // Compact/mobile bottom sheets physically dismiss on swipe/backdrop/Back,
  // so external dismiss must never be vetoed (otherwise the sheet deadlocks).
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url + "?narrow");
  await button("Add chat").click();
  await dialog
    .getByRole("checkbox", { name: "Select Session 0", exact: true })
    .click();
  // Explicit Cancel inside the sheet still asks before discarding.
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await dialog.getByRole("button", { name: "Keep editing", exact: true }).click();
  assert.ok(
    await dialog
      .getByRole("checkbox", { name: "Select Session 0", exact: true })
      .isChecked(),
  );
  // External sheet dismissal must close immediately and allow reopening.
  await page.evaluate(() => window.fixture.dismissModal());
  await dialog.waitFor({ state: "detached" });
  await button("Add chat").click();
  await dialog.waitFor({ state: "visible" });
  await page.evaluate(() => window.fixture.dismissModal());
  await dialog.waitFor({ state: "detached" });

  // Picker recovers automatically when hosts connect after opening or when
  // the currently selected host goes offline while another remains online.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(url);
  await page.evaluate(() => {
    window.fixture.setHostOnline("studio", false);
    window.fixture.setHostOnline("lab", false);
  });
  await button("Add chat").click();
  await dialog.getByText("No online hosts.", { exact: true }).waitFor();
  await page.evaluate(() => window.fixture.setHostOnline("lab", true));
  await dialog
    .getByRole("checkbox", { name: "Select Session 0", exact: true })
    .waitFor();
  await page.evaluate(() => window.fixture.setHostOnline("studio", true));
  await dialog.getByRole("button", { name: "Studio · 0", exact: true }).click();
  await page.evaluate(() => window.fixture.setHostOnline("studio", false));
  await dialog
    .getByRole("checkbox", { name: "Select Session 0", exact: true })
    .waitFor();
  assert.equal(
    await dialog.getByRole("button", { name: "Lab · 0", exact: true }).getAttribute("aria-pressed"),
    "true",
  );
  assert.deepEqual(errors, []);
});
