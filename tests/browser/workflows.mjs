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
  // Both entry points must leave Attention before enabling the dividers.
  await click("Attention");
  await palette("Edit layout");
  await click("By host");
  const column = page.locator('[data-split="columns"]').first();
  const row = page.locator('[data-split="rows"]').first();
  const dragDivider = async (divider, dx, dy) => {
    const rect = await divider.boundingBox();
    assert.ok(rect);
    const x = rect.x + rect.width / 2,
      y = rect.y + rect.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 5 });
    await page.mouse.up();
  };
  for (const divider of [column, row]) {
    assert.equal(await divider.getAttribute("tabindex"), "0");
    assert.equal(await divider.getAttribute("role"), "separator");
    assert.equal(
      await divider.evaluate((el) => getComputedStyle(el).touchAction),
      "none",
    );
  }
  const activeCard = page.locator('[data-testid="mhc-card"]').first();
  const before = await activeCard.boundingBox();
  await dragDivider(column, 64, 0);
  await dragDivider(row, 0, 42);
  const after = await activeCard.boundingBox();
  assert.ok(
    after.width > before.width + 20 && after.height > before.height + 10,
  );
  await click("Done");
  for (const divider of [column, row]) {
    assert.equal(await divider.getAttribute("tabindex"), null);
    assert.equal(await divider.getAttribute("role"), null);
    assert.equal(
      await divider.evaluate((el) => getComputedStyle(el).touchAction),
      "auto",
    );
  }
  assert.equal(await page.locator("[data-chat]").count(), 4);
  const fixed = await activeCard.boundingBox();
  await dragDivider(column, -55, 0);
  await dragDivider(row, 0, -35);
  const still = await activeCard.boundingBox();
  assert.ok(
    Math.abs(still.width - fixed.width) < 1 &&
      Math.abs(still.height - fixed.height) < 1,
  );
  assert.deepEqual(
    await page
      .locator("[data-compact-input]")
      .evaluateAll((fields) => fields.map((field) => field.value)),
    ["", "", "", ""],
    "Dragging a disabled divider must not drop selected page text into a composer",
  );
  await click("Edit layout");
  await click("Grid");
  await click("Done");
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
  await page.evaluate(() => {
    window.fixture.setAgentStatus("studio", "chat-0", "idle");
    window.fixture.setAgentStatus("lab", "chat-0", "idle");
    window.fixture.replies["studio/chat-0"] = ["Common. Unique A."];
    window.fixture.replies["lab/chat-0"] = ["Common. Unique B."];
  });
  const selectPair = async () => {
    await click("Board tasks");
    await click("Select Session 0 on Studio");
    await click("Select Session 0 on Lab");
  };
  await selectPair();
  await click("Compare");
  await click("Consensus");
  await page.getByText("Shared wording · 1").waitFor();
  const download = page.waitForEvent("download");
  await click("Export Markdown");
  assert.equal((await download).suggestedFilename(), "reply-comparison.md");
  await page.evaluate(() => {
    const append = document.body.appendChild.bind(document.body);
    document.body.appendChild = (node) => {
      append(node);
      if (node.tagName === "IFRAME") {
        document.body.appendChild = append;
        node.contentWindow.print = () => {
          window.printPreview = node.contentDocument.body.innerText;
          node.contentWindow.dispatchEvent(new Event("afterprint"));
        };
      }
      return node;
    };
  });
  await click("Print / PDF");
  const preview = await page.evaluate(() => window.printPreview);
  assert.match(preview, /Unique A/);
  assert.match(preview, /Unique B/);
  await click("Draft synthesis request");
  assert.match(await box("Shared message").inputValue(), /Unique B/);
  assert.equal(await page.evaluate(() => window.fixture.calls.length), 0);
  await click("Discard");
  await click("Confirm discard");
  await selectPair();
  await click("Pipeline");
  await box("Pipeline context").fill("Shared test");
  await click("Review pipeline");
  assert.equal(await page.evaluate(() => window.fixture.calls.length), 0);
  await page.evaluate(() => {
    window.sendViaTestHost = ({ hostId, agentId, options }) => {
      window.fixture.receipts ??= {};
      window.fixture.receipts[hostId + "/" + agentId] = [
        { item: { type: "user_message", messageId: options.messageId } },
      ];
    };
  });
  await click("Start pipeline");
  await click("Compare stage replies");
  const submitted = await page.evaluate(() => window.fixture.calls);
  assert.equal(submitted.length, 2);
  assert.equal(submitted[0].hostId, "studio");
  assert.equal(submitted[1].hostId, "lab");
  assert.match(submitted[1].text, /> Common. Unique A/);
  await click("Close");
  await selectPair();
  await click("Send to selected (2)");
  await click("Include shared context");
  assert.equal(await box("Shared context").inputValue(), "Shared test");
  await box("Shared message").fill("New prompt");
  await click("Review message");
  await page
    .getByText(/Shared test[\s\S]*New prompt/)
    .first()
    .waitFor();
  assert.equal(await page.evaluate(() => window.fixture.calls.length), 2);
  await click("Discard");
  await click("Confirm discard");

  // Elapsed must not spin a 1s interval before a valid turn timestamp exists,
  // must refresh when a consecutive turn begins without unmounting, and must
  // stop its interval once the active turn clears.
  await page.evaluate(() => {
    window.__oneSecIntervals = new Set();
    const origSet = window.setInterval.bind(window);
    const origClear = window.clearInterval.bind(window);
    window.setInterval = (fn, ms, ...rest) => {
      const id = origSet(fn, ms, ...rest);
      if (ms === 1000) window.__oneSecIntervals.add(id);
      return id;
    };
    window.clearInterval = (id) => {
      window.__oneSecIntervals.delete(id);
      return origClear(id);
    };
    window.fixture.activeTurnStartedAt = null;
    window.fixture.resetPanels(2);
    window.fixture.setAgentStatus("studio", "chat-0", "idle");
    window.fixture.setAgentStatus("lab", "chat-0", "idle");
  });
  await page.waitForTimeout(40);
  await page.evaluate(() => {
    window.fixture.setAgentStatus("studio", "chat-0", "running");
  });
  await page.waitForTimeout(40);
  assert.equal(
    await page.evaluate(() => window.__oneSecIntervals.size),
    0,
    "Elapsed must not start a 1s interval while activeTurn.startedAt is missing",
  );
  await page.evaluate(() => {
    window.fixture.pushAgentUpdate("studio", "chat-0", {
      status: "running",
      activeTurn: {
        turnId: "turn-old",
        startedAt: new Date(Date.now() - 125_000).toISOString(),
      },
    });
  });
  await page.getByText(/^2m \d+s$/).waitFor();
  assert.equal(
    await page.evaluate(() => window.__oneSecIntervals.size),
    1,
    "Elapsed should run one 1s interval once a valid start timestamp is active",
  );
  await page.evaluate(() => {
    window.fixture.pushAgentUpdate("studio", "chat-0", {
      status: "running",
      activeTurn: {
        turnId: "turn-new",
        startedAt: new Date(Date.now() - 2_000).toISOString(),
      },
    });
  });
  await page.getByText(/^0m [0-9]s$/).waitFor();
  await page.evaluate(() => {
    window.fixture.pushAgentUpdate("studio", "chat-0", {
      status: "running",
      activeTurn: null,
    });
  });
  await page.waitForFunction(() => window.__oneSecIntervals.size === 0);

  // Web Button renders a themed keyboard focus ring on Tab (both dark & light themes)
  // and clears it on blur or pointer click.
  await page.evaluate(() => {
    document.body.setAttribute("tabindex", "-1");
    document.body.focus();
  });
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("Tab");
    const isBtn = await page.evaluate(
      () => document.activeElement?.tagName === "BUTTON",
    );
    if (isBtn) break;
  }
  const darkFocus = await page.evaluate(() => {
    const el = document.activeElement;
    const style = el ? getComputedStyle(el) : null;
    return {
      tag: el?.tagName,
      outlineStyle: style?.outlineStyle,
      outlineWidth: style?.outlineWidth,
      outlineColor: style?.outlineColor,
    };
  });
  assert.equal(darkFocus.tag, "BUTTON");
  assert.equal(darkFocus.outlineStyle, "solid");
  assert.equal(darkFocus.outlineWidth, "2px");
  assert.equal(darkFocus.outlineColor, "rgb(56, 189, 248)");
  await page.evaluate(() => window.fixture.setThemeAppearance("light"));
  await page.waitForFunction(() => {
    const el = document.activeElement;
    return el && getComputedStyle(el).outlineColor === "rgb(3, 105, 161)";
  });
  await page.evaluate(() => document.activeElement?.blur());
  const blurredStyle = await page
    .locator("button")
    .first()
    .evaluate((el) => getComputedStyle(el).outlineStyle);
  assert.equal(blurredStyle, "none");
  const compactBtn = page.getByRole("button", { name: "Compact", exact: true });
  await compactBtn.click();
  assert.equal(
    await compactBtn.evaluate((el) => getComputedStyle(el).outlineStyle),
    "none",
  );

  assert.deepEqual(errors, []);
  console.log(
    "Cross-host search, activity metrics, layouts and notices passed.",
  );
});
