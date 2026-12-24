import assert from "node:assert/strict";
import { withBoardPage } from "./board-page.mjs";

for (const scenario of ["expanded", "writing", "removed", "delayed"]) {
  await withBoardPage(async (page, url) => {
    page.setDefaultTimeout(4500);
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.goto(url);
    await page.getByText("Build your first view").waitFor();
    const panels = n => page.evaluate(n => window.fixture.resetPanels(n), n);
    await panels(2);
    const card = page.locator('[data-testid="mhc-card"]:visible').nth(1);
    const writing = scenario === "writing";
    if (writing) await page.getByRole("button", { name: "Focus", exact: true }).click();
    await card.getByRole("button", { name: writing ? "Write" : "Expand", exact: true }).click();
    const lab = page.locator('[data-chat="lab/chat-0"]:visible');
    await lab.locator("xpath=self::*[@data-composer='on']").waitFor();
    if (scenario === "removed") {
      await panels(1);
      await lab.waitFor({ state: "hidden" });
      await panels(2);
      await lab.waitFor();
      assert.equal(await lab.getAttribute("data-composer"), "off", scenario);
    }
    await page.evaluate(delayed => {
      window.fixture.commits = [];
      window.fixture.loadingBoard = delayed;
      window.coverBoard();
    }, scenario === "delayed");
    await page.getByTestId("mhc-actions").nth(1).waitFor({state:"attached"});
    if (scenario === "delayed") {
      await page.evaluate(() => {
        window.fixture.loadingBoard = false;
        window.fixture.resetPanels(2);
      });
    }
    await lab.waitFor();
    const log = await page.evaluate(() => window.fixture.commits);
    assert.deepEqual(log.filter(([key]) => key === "lab/chat-0"),
      [["lab/chat-0", scenario === "removed" ? "off" : "on"]], scenario);
    if (!writing && scenario !== "removed") assert.equal(log.length, 1, scenario);
    assert.deepEqual(errors, []);
    assert.equal(await page.evaluate(() => window.fixture.calls.length), 0);
    console.log(scenario + " passed");
  });
}
