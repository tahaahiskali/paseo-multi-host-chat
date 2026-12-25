import assert from "node:assert/strict";
import { withBoardPage } from "./board-page.mjs";

await withBoardPage(async (page, url) => {
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  const click = name => page.getByRole("button", { name, exact: true }).first().click();
  await page.goto(url + "?files");
  await page.getByText("Build your first view").waitFor();
  await page.evaluate(() => window.fixture.resetPanels(2));
  const inputs = page.locator("[data-compact-input]");
  await inputs.first().fill("Still here");
  assert.equal(await page.evaluate(() => window.fileReads.length), 0);
  assert.equal(await page.evaluate(() => window.changeReads.length), 0);
  await click("Files");
  const dock = page.getByTestId("mhc-files");
  await dock.waitFor();
  const inDock = name => dock.getByRole("button", { name, exact: true }).first().click();
  assert.equal(await page.getByTestId("mhc-card").count(), 2);
  // Opening Files must not run git changes until the Changes tab is chosen.
  assert.equal(await page.evaluate(() => window.changeReads.length), 0);
  const before = await dock.boundingBox();
  await page.getByRole("separator", { name: "Resize files panel" }).press("ArrowLeft");
  assert.ok((await dock.boundingBox()).width > before.width);
  await inDock("Open folder src");
  await inDock("Preview file page.html");
  const text = page.getByTestId("mhc-files-text");
  await text.filter({ hasText: "studio src/page.html" }).waitFor();
  assert.equal(await text.locator("script").count(), 0);
  // Syntax highlighting colors C++ and INI source tokens with line numbers.
  await inDock("Back to folder");
  await inDock("Preview file main.cpp");
  await text.filter({ hasText: "static int rate = 30;" }).waitFor();
  assert.equal(await text.getAttribute("data-language"), "cpp");
  assert.ok(await text.locator('[data-token="keyword"]').count() > 0);
  assert.ok(await text.locator('[data-token="comment"]').count() > 0);
  await inDock("Copy");
  assert.equal(
    await page.evaluate(() => window.copiedText),
    "#include <vector>\n// sample\nstatic int rate = 30;\n",
  );
  await inDock("Back to folder");
  await inDock("Parent folder");
  await inDock("Preview file settings.ini");
  await text.filter({ hasText: "[camera]" }).waitFor();
  assert.equal(await text.getAttribute("data-language"), "ini");
  assert.ok(await text.locator('[data-token="section"]').count() > 0);
  assert.ok(await text.locator('[data-token="property"]').count() > 0);

  // Changes tab loads lazily, displays branch + colored diff, and jumps to the file.
  await inDock("Changes");
  await dock.getByTestId("mhc-changes-branch").filter({ hasText: "main" }).waitFor();
  assert.equal(await dock.getByTestId("mhc-changes-entry").count(), 3);
  await inDock("Inspect diff src/main.cpp");
  const diff = dock.getByTestId("mhc-changes-diff");
  await diff.filter({ hasText: "+int rate = 30;" }).waitFor();
  assert.ok(await diff.locator('[data-line-tone="add"]').count() >= 2);
  assert.ok(await diff.locator('[data-line-tone="del"]').count() >= 1);
  await inDock("Back to changes");
  await inDock("Inspect diff removed.txt");
  await diff.filter({ hasText: "-old line" }).waitFor();
  assert.equal(await dock.getByRole("button", { name: "Open file", exact: true }).count(), 0);
  await inDock("Back to changes");
  await inDock("Inspect diff src/main.cpp");
  await inDock("Open file");
  await text.filter({ hasText: "static int rate = 30;" }).waitFor();
  await inDock("Back to folder");
  await inDock("Preview file page.html");
  await text.filter({ hasText: "studio src/page.html" }).waitFor();

  await inDock("Pin project");
  await inputs.nth(1).focus();
  assert.ok((await text.innerText()).includes("studio src/page.html"));
  await inDock("Follow chat");
  await inDock("Changes");
  await dock.getByTestId("mhc-changes-error").filter({ hasText: "Not a Git repository." }).waitFor();
  // Switching chats in Follow mode preserves the active Changes tab.
  await inputs.first().focus();
  await dock.getByTestId("mhc-changes-branch").filter({ hasText: "main" }).waitFor();
  await inputs.nth(1).focus();
  await dock.getByTestId("mhc-changes-error").filter({ hasText: "Not a Git repository." }).waitFor();
  await inDock("Files");
  await inDock("Preview file notes.md");
  await text.filter({ hasText: "lab notes.md" }).waitFor();
  assert.equal(await text.getAttribute("data-language"), "markdown");
  assert.equal(await dock.getByRole("button", { name: "Preview", exact: true }).count(), 0);
  await inDock("Back to folder");
  await inDock("Show hidden files");
  await page.getByRole("textbox", {name:"Filter files"}).fill(".example");
  await inDock("Preview file .example");
  await text.filter({hasText:"lab .example"}).waitFor();
  await inDock("Close files");
  assert.equal(await inputs.first().inputValue(), "Still here");
  assert.equal(await page.evaluate(() => window.fixture.calls.length), 0);
  assert.deepEqual(errors, []);
  console.log("Two chats, syntax highlighting, changes diffs, pinning and draft preservation passed.");
});

await withBoardPage(async (page, url) => {
  page.setDefaultTimeout(5000);
  await page.setViewportSize({width:390, height:844});
  await page.goto(url+"?files&narrow");
  await page.getByText("Build your first view").waitFor();
  await page.evaluate(() => window.fixture.resetPanels(2));
  await page.getByRole("button",{name:"Files",exact:true}).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button",{name:"Preview file notes.md"}).click();
  await dialog.getByTestId("mhc-files-text").filter({hasText:"studio notes.md"}).waitFor();
  await dialog.getByRole("button",{name:"Changes",exact:true}).click();
  await dialog.getByRole("button",{name:"Inspect diff src/main.cpp",exact:true}).click();
  await dialog.getByTestId("mhc-changes-diff").filter({hasText:"+int rate = 30;"}).waitFor();
  await dialog.getByRole("button",{name:"Close files"}).click();
  assert.equal(await dialog.count(),0);
});
