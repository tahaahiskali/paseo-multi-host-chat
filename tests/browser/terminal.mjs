import assert from "node:assert/strict";
import { withBoardPage } from "./board-page.mjs";

await withBoardPage(async (page, url) => {
  page.setDefaultTimeout(5000);
  const click = (name) => page.getByRole("button", { name, exact: true }).first().click();
  const ops = () => page.evaluate(() => window.terminalOps);
  await page.goto(url);
  await page.getByText("Build your first view").waitFor();
  await page.evaluate(() => window.fixture.resetPanels(2));
  const inputs = page.locator("[data-compact-input]");
  await inputs.nth(1).fill("Unsent");
  await click("Terminal");
  await page.getByRole("dialog").getByText(/Lab · Session 0/).waitFor();
  await click("Close");
  assert.deepEqual(await ops(), []);
  await click("Terminal");
  await click("New terminal");
  await page.getByRole("dialog").waitFor({state:"hidden"});
  assert.deepEqual(await ops(), [
    ["create", "lab", { workspaceId: "workspace-lab", cwd: "/sample" }],
    ["focus", "lab", "local-id"],
  ]);
  await click("Terminal");
  await click("Shell");
  assert.deepEqual((await ops()).at(-1), ["focus", "lab", "local-id"]);
  assert.equal((await ops()).filter(([name]) => name === "create").length, 1);
  await inputs.first().focus();
  await click("Terminal");
  assert.equal(await page.getByRole("button", {name:"Shell",exact:true}).count(),0);
  await click("New terminal");
  await page.getByRole("dialog").waitFor({state:"hidden"});
  assert.deepEqual((await ops()).at(-1), ["focus", "studio", "local-id"]);
  assert.equal(await inputs.nth(1).inputValue(), "Unsent");
  assert.equal(await page.evaluate(() => window.fixture.calls.length),0);
  console.log("Explicit terminal creation, reuse and host isolation passed.");
});
