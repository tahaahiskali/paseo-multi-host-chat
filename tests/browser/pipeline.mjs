import assert from "node:assert/strict";
import { withBoardPage } from "./board-page.mjs";

await withBoardPage(async (page, url) => {
  page.setDefaultTimeout(5500);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(url);
  await page.evaluate(() => window.fixture.resetPanels(4));
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const click = (name) => button(name).click();
  const box = (name) => page.getByRole("textbox", { name, exact: true });
  const link = (a, b) => page.getByTestId("reply-link-" + a + "-" + b);
  await click("Board tasks");
  for (const target of [
    "Session 0 on Studio",
    "Session 0 on Lab",
    "Session 1 on Studio",
  ])
    await click("Select " + target);
  await click("Pipeline");
  await box("Pipeline context").fill("Sample context");
  await box("Instruction 1").fill("Check the first component");
  await click("Visual");
  await link(1, 2).waitFor();
  await link(2, 3).waitFor();
  await click("Move earlier · 2");
  assert.ok(await button("Review pipeline").isDisabled());
  await page.getByText("Select a new source").waitFor();
  await click("Edit · 1");
  await click("Context only");
  await link(1, 3).waitFor();
  assert.equal(await link(2, 3).count(), 0);
  await click("List");
  assert.equal(
    await box("Instruction 2").inputValue(),
    "Check the first component",
  );
  await click("Visual");
  await click("Review pipeline");
  await link(1, 3).waitFor();
  assert.equal(await page.getByText("Reply from step 1").count(), 1);
  await click("Edit steps");
  assert.equal(await button("Start pipeline").count(), 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await click("List");
  await box("Instruction 2").fill("");
  assert.ok(await button("Review pipeline").isDisabled());
  assert.equal(await page.evaluate(() => window.fixture.calls.length), 0);
  await box("Instruction 2").fill("Review the sample result");
  await click("Review pipeline");
  await page.evaluate(() => {
    window.fixture.hold = true;
  });
  await click("Start pipeline");
  await page.waitForFunction(() => !!window.fixture.release);
  await click("Stop pipeline");
  await page.getByText(/Pipeline stopped/).waitFor();
  await click("Close");
  await page.evaluate(() => {
    const { hostId, agentId, options } = window.fixture.calls[0];
    const key = hostId + "/" + agentId;
    window.fixture.receipts = {
      [key]: [{ item: { type: "user_message", messageId: options.messageId } }],
    };
    window.fixture.replies[key] = ["Late reply"];
    window.fixture.release();
  });
  await click("Board tasks");
  await button("Pipeline").waitFor();
  await page.getByText(/Pipeline.*Last observed.*1.*3.*Unconfirmed/).waitFor();
  assert.equal(await button("Start pipeline").count(), 0);
  assert.equal(await page.evaluate(() => window.fixture.calls.length), 1);
  await page.reload();
  await button("Board tasks").waitFor();
  assert.equal(await page.evaluate(() => window.fixture.calls.length), 0);
  assert.deepEqual(errors, []);
  console.log("Visual handoffs, source identity and invalidation passed.");
});
