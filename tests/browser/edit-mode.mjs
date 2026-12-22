import assert from "node:assert/strict";
import { withBoardPage } from "./board-page.mjs";

await withBoardPage(async (page, url) => {
  await page.goto(url);
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("New board").click();
  await page
    .getByRole("textbox", { name: "New board name", exact: true })
    .fill("Second");
  await button("Create board").click();
  await button("Edit layout").click();
  await button("Done").waitFor();
  // Editing one board must not leave the next board's layout unlocked.
  await page.keyboard.press("Alt+Shift+Digit1");
  await button("Edit layout").waitFor({ timeout: 3000 });
  assert.equal(await button("Done").count(), 0);
  console.log("Switching boards ends layout editing.");
});
