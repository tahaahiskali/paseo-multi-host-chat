import assert from "node:assert/strict";
import { withBoardPage } from "./board-page.mjs";

await withBoardPage(async (page, url) => {
  page.setDefaultTimeout(5500);
  await page.goto(url);
  await page.evaluate(() => window.fixture.resetPanels(4));
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const click = (name) => button(name).click();
  await click("Board tasks");
  for (const label of [
    "Session 0 on Studio",
    "Session 0 on Lab",
    "Session 1 on Studio",
  ])
    await click("Select " + label);
  await click("Pipeline");
  await page
    .getByRole("textbox", { name: "Pipeline context" })
    .fill("Sample context");
  await click("Move earlier · 2");
  assert.ok(await button("Review pipeline").isDisabled());
  await page.getByText("Select a new source").waitFor();
  await click("Context only");
  await click("Review pipeline");
  // The third chat still uses the former second chat, which is now first.
  assert.equal(await page.getByText("Reply from step 1").count(), 1);
  assert.equal(await page.getByText("Reply from step 2").count(), 0);
  assert.equal(await page.evaluate(() => window.fixture.calls.length), 0);
  console.log("Pipeline source after reordering passed.");
});
