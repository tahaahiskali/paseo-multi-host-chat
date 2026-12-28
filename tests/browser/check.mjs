import assert from "node:assert/strict";
import { withBoardPage } from "./board-page.mjs";

await withBoardPage(async (page, url) => {
  page.setDefaultTimeout(5000);
  await page.goto(url);
  await page.getByText("Build your first view").waitFor();
  await page.evaluate(() => window.fixture.resetPanels(1));
  const input = page.locator("[data-compact-input]").first();
  await input.focus();
  for (const role of ["prevented", "menu", "dialog", "listbox"]) {
    await input.evaluate((field, role) => {
      const event = new KeyboardEvent("keydown", {
        key: "Escape", bubbles: true, cancelable: true,
      });
      const overlay = document.createElement("div");
      if (role === "prevented") event.preventDefault();
      else {
        overlay.setAttribute("role", role);
        overlay.textContent = "Options";
        document.body.append(overlay);
      }
      field.dispatchEvent(event);
      overlay.remove();
    }, role);
    assert.equal(await page.evaluate(() => window.fixture.interrupts.length), 0, role);
  }
  await input.press("Escape");
  assert.equal(await page.evaluate(() => window.fixture.interrupts.length), 1);
});

await withBoardPage(async (page, url) => {
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  await page.goto(url);
  const click = (name) =>
    page
      .getByRole("button", { name, exact: true })
      .first()
      .click({ timeout: 6000 });
  await click("Add chat");
  await click("Studio · 0");
  await page
    .getByRole("checkbox", { name: "Select Session 0", exact: true })
    .click();
  await click("Add chat (1)");
  await click("Add chat");
  await click("Lab · 0");
  await page.evaluate(() => {
    window.fixture.failSave = true;
  });
  await page
    .getByRole("checkbox", { name: "Select Session 0", exact: true })
    .click();
  await click("Add chat (1)");
  await page
    .getByRole("dialog")
    .getByText(
      "The layout changed or could not be saved. Check the board and retry.",
    )
    .waitFor();
  await page.evaluate(() => {
    window.fixture.failSave = false;
  });
  await click("Add chat (1)");
  const field = page.getByRole("textbox", {
    name: "Compact message: Session 0 on Lab",
    exact: true,
  });
  await field.fill("Field to replace");
  await field.evaluate((el) => el.setSelectionRange(6, el.value.length));
  await page.evaluate(() => {
    window.__pasteBubbleSwallowed = 0;
    document.addEventListener("paste", () => {
      window.__pasteBubbleSwallowed += 1;
    });
  });
  await field.evaluate((el) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 24;
    canvas.getContext("2d").fillRect(0, 0, 12, 12);
    const bytes = Uint8Array.from(
      atob(canvas.toDataURL("image/png").split(",")[1]),
      (c) => c.charCodeAt(0),
    );
    const transfer = new DataTransfer();
    transfer.items.add("observation", "text/plain");
    transfer.items.add(new File([bytes], "sample.png", { type: "image/png" }));
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: transfer,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await page
    .getByRole("img", { name: "Pasted image" })
    .waitFor({ timeout: 5000 });
  assert.equal(
    await page.evaluate(() => window.__pasteBubbleSwallowed),
    0,
    "Capture-phase paste must handle image attachments before document bubble listeners",
  );
  // Also verify empty-MIME file (Finder/macOS copy) attaches cleanly via magic-byte sniffing.
  await field.evaluate((el) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 16;
    canvas.getContext("2d").fillRect(0, 0, 8, 8);
    const bytes = Uint8Array.from(
      atob(canvas.toDataURL("image/png").split(",")[1]),
      (c) => c.charCodeAt(0),
    );
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], "finder-shot.png", { type: "" }));
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: transfer,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await page.waitForFunction(
    () => document.querySelectorAll('img[alt="Pasted image"]').length === 2,
  );
  await page.getByRole("button", { name: "Remove image" }).nth(1).click();
  await page.waitForFunction(
    () => document.querySelectorAll('img[alt="Pasted image"]').length === 1,
  );
  await page.evaluate(() => {
    window.fixture.hold = true;
  });
  await field.press("Control+Enter");
  await click("Full");
  await click("Compact");
  assert.equal(await field.isDisabled(), true);
  const calls = await page.evaluate(() => window.fixture.calls);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].text, "Field observation");
  assert.equal(calls[0].hostId, "lab");
  assert.equal(calls[0].agentId, "chat-0");
  assert.equal(calls[0].options.activeTurnBehavior, "queue");
  assert.equal(calls[0].options.images[0].mimeType, "image/png");
  await page.evaluate(() => window.fixture.release());
  await page.waitForFunction(
    () =>
      window.fixture.calls.length === 1 &&
      document.querySelector('textarea[aria-label$="on Lab"]').value === "",
  );
  await page.reload();
  await field.waitFor();
  assert.equal(await page.locator("[data-chat]").count(), 2);
  for (const count of [1, 6, 10]) {
    await page.evaluate((n) => window.fixture.resetPanels(n), count);
    await page.waitForFunction(
      (n) => document.querySelectorAll("[data-chat]").length === n,
      count,
    );
    const before = await page.evaluate(() => window.fixture.renders);
    await page
      .getByRole("textbox")
      .first()
      .pressSequentially("abcdefghijklmnopqrst");
    const after = await page.evaluate(() => window.fixture.renders);
    assert.equal(after, before);
    console.log(
      count +
        " pane(s), 20 keystrokes, " +
        (after - before) +
        " transcript stand-in renders",
    );
  }
  await click("Expand");
  assert.equal(await page.locator("[data-chat]").count(), 1);
  await click("Back to board");
  assert.equal(await page.locator("[data-chat]").count(), 10);
  // Disconnect a host that shares a session ID with an online host.
  await page.evaluate(() => window.fixture.resetPanels(2));
  await field.fill("Keep this draft on Lab");
  await page.evaluate(() => window.fixture.setHostOnline("lab", false));
  await field.waitFor({ state: "detached" });
  assert.equal(await page.locator('[data-chat="studio/chat-0"]').count(), 1);
  await page.evaluate(() => window.fixture.setHostOnline("lab", true));
  assert.equal(await field.inputValue(), "Keep this draft on Lab");
  await click("Edit layout");
  // Change still guards an unsent draft; Hide removes the card immediately and retains
  // the draft in memory with the recovery banner until re-added or discarded.
  await page
    .getByRole("button", { name: "Change", exact: true })
    .nth(1)
    .click();
  await page.getByText(/Finish or discard/).waitFor();
  assert.equal(await field.inputValue(), "Keep this draft on Lab");
  await page.getByRole("button", { name: "Hide", exact: true }).nth(1).click();
  await page.waitForFunction(
    () => document.querySelectorAll("[data-chat]").length === 1,
  );
  await page
    .getByRole("button", { name: /Discard hidden drafts \(1\)/ })
    .waitFor();
  // Re-adding Lab recovers the draft cleanly.
  await click("Add chat");
  await click("Lab · 0");
  await page
    .getByRole("checkbox", { name: "Select Session 0", exact: true })
    .click();
  await click("Add chat (1)");
  await field.waitFor();
  assert.equal(await field.inputValue(), "Keep this draft on Lab");
  await field.fill("");
  // A pending Hide on an empty panel must reserve the empty draft until the revisioned write settles.
  await page.evaluate(() => {
    window.fixture.holdSave = true;
    window.fixture.failSave = true;
  });
  await page.getByRole("button", { name: "Hide", exact: true }).nth(1).click();
  await page.waitForFunction(
    () => typeof window.fixture.releaseSave === "function",
  );
  assert.equal(
    await field.isDisabled(),
    true,
    "the composer must be locked during a pending Hide",
  );
  await page.evaluate(() => {
    window.fixture.holdSave = false;
    window.fixture.releaseSave();
  });
  await page.waitForFunction(
    () => !document.querySelector('textarea[aria-label$="on Lab"]').disabled,
  );
  // Once save succeeds, Hide actually removes the empty panel too.
  await page.evaluate(() => {
    window.fixture.failSave = false;
  });
  await page.getByRole("button", { name: "Hide", exact: true }).nth(1).click();
  await page.waitForFunction(
    () => document.querySelectorAll("[data-chat]").length === 1,
  );
  await click("Add chat");
  await click("Lab · 0");
  await page
    .getByRole("checkbox", { name: "Select Session 0", exact: true })
    .click();
  await click("Add chat (1)");
  await field.waitFor();
  await page.evaluate(() => {
    window.fixture.failSave = false;
    window.fixture.hold = false;
    window.fixture.failSend = true;
  });
  await field.fill("Retry on Lab");
  await field.press("Shift+Enter");
  assert.match(await field.inputValue(), /\n$/);
  const countBefore = await page.evaluate(() => window.fixture.calls.length);
  await field.evaluate((el) =>
    el.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        key: "Enter",
        isComposing: true,
      }),
    ),
  );
  assert.equal(
    await page.evaluate(() => window.fixture.calls.length),
    countBefore,
  );
  await field.press("Enter");
  await page.getByText(/Delivery unconfirmed/).waitFor();
  assert.match(await field.inputValue(), /Retry on Lab/);
  await page.evaluate(() => {
    window.fixture.failSend = false;
  });
  await field.press("Enter");
  await page.waitForFunction(
    () => document.querySelector('textarea[aria-label$="on Lab"]').value === "",
  );
  const attempts = await page.evaluate(() => window.fixture.calls.slice(-2));
  assert.equal(attempts[0].options.messageId, attempts[1].options.messageId);
  assert.ok(
    attempts.every(
      (a) =>
        a.hostId === "lab" &&
        a.agentId === "chat-0" &&
        a.options.activeTurnBehavior === "steer",
    ),
  );
  // Cmd/Ctrl+Enter queues uniformly on Antigravity cards as well.
  await field.fill("Queue on Lab");
  await field.press("Meta+Enter");
  await page.waitForFunction(
    () => document.querySelector('textarea[aria-label$="on Lab"]').value === "",
  );
  const labQueued = await page.evaluate(() => window.fixture.calls.at(-1));
  assert.equal(labQueued.hostId, "lab");
  assert.equal(labQueued.text, "Queue on Lab");
  assert.equal(labQueued.options.activeTurnBehavior, "queue");
  await field.fill("Retained after a layout reset");
  await page.evaluate(() => window.fixture.corruptSettings());
  await click("Reset invalid layout");
  await page
    .getByText("Choose Add chat to open an existing conversation.")
    .waitFor();
  await click("Add chat");
  await click("Lab · 0");
  await page
    .getByRole("checkbox", { name: "Select Session 0", exact: true })
    .click();
  await click("Add chat (1)");
  await field.waitFor();
  assert.equal(await field.inputValue(), "Retained after a layout reset");
  await page.evaluate(() => window.fixture.resetPanels(0));
  await page.getByRole("button", { name: /Discard hidden drafts/ }).click();
  await page.evaluate(() => window.fixture.resetPanels(2));
  assert.equal(await field.inputValue(), "");
  await page.evaluate(() =>
    Object.defineProperty(crypto, "randomUUID", {
      value: undefined,
      configurable: true,
    }),
  );
  await field.fill("Retain this draft");
  const callsBefore = await page.evaluate(() => window.fixture.calls.length);
  await field.press("Enter");
  await page.getByText(/Compact sending requires HTTPS or localhost/).waitFor();
  assert.equal(await field.inputValue(), "Retain this draft");
  assert.equal(
    await page.evaluate(() => window.fixture.calls.length),
    callsBefore,
  );
  // Clear draft and verify named multi-board switching, renaming, deletion, and usage.
  await field.fill("");
  // Verify card usage badges appear, non-summary 0% copilot does not pollute the toolbar,
  // and raw account emails never render anywhere.
  await page
    .getByRole("button", { name: /Codex remaining quota 15%/ })
    .waitFor();
  await page
    .getByRole("button", { name: /Antigravity remaining quota 97%/ })
    .waitFor();
  const usageToolbarText = await page
    .getByRole("button", { name: "Provider usage across hosts" })
    .textContent();
  assert.match(usageToolbarText ?? "", /15%/);
  assert.match(usageToolbarText ?? "", /62%/);
  assert.match(usageToolbarText ?? "", /97%/);
  assert.equal(
    (usageToolbarText ?? "").includes("0%"),
    false,
    "Non-summary 0% provider must not hijack the toolbar usage strip",
  );
  assert.equal(
    (usageToolbarText ?? "").includes("88%"),
    false,
    "Unenabled provider (Cursor) must be automatically hidden from the toolbar strip",
  );
  assert.equal(
    /Studio|Lab/.test(usageToolbarText ?? ""),
    false,
    "Host names must never clutter compact toolbar usage chips",
  );
  assert.equal(
    await page
      .locator("body")
      .textContent()
      .then((t) => t.includes("@example.com")),
    false,
    "Account email addresses must never be rendered in the UI",
  );
  // Usage refresh must NOT trigger extra AgentChat renders.
  const rendersBeforeUsage = await page.evaluate(() => window.fixture.renders);
  await page
    .getByRole("button", { name: "Provider usage across hosts" })
    .click();
  await page
    .getByRole("dialog", { name: "Provider usage across hosts" })
    .waitFor();
  await page.evaluate(() => window.fixture.setUsageRemaining(44));
  await click("Refresh all");
  await page.getByText("44% left").waitFor();
  assert.equal(
    await page.evaluate(() => window.fixture.renders),
    rendersBeforeUsage,
    "Refreshing multi-host usage must not re-render AgentChat transcripts",
  );
  // Toggle card badges, pin/reset unenabled Cursor, and switch Enabled <-> Board only scope.
  await click("Card badges: On");
  await page.getByRole("button", { name: "Card badges: Off" }).waitFor();
  await click("Card badges: Off");
  await page.getByRole("button", { name: "Card badges: On" }).waitFor();
  await page.getByText("Not enabled", { exact: true }).first().waitFor();
  await page.getByRole("button", { name: "Toggle Cursor in toolbar" }).click();
  await page.waitForFunction(() =>
    (
      document.querySelector('[aria-label="Provider usage across hosts"]')
        ?.textContent ?? ""
    ).includes("88%"),
  );
  await page
    .getByRole("button", { name: "Reset toolbar providers to automatic" })
    .click();
  await page.waitForFunction(
    () =>
      !(
        document.querySelector('[aria-label="Provider usage across hosts"]')
          ?.textContent ?? ""
      ).includes("88%"),
  );
  await page
    .getByRole("button", { name: "Toggle toolbar usage scope" })
    .click();
  await page.waitForFunction(
    () =>
      !(
        document.querySelector('[aria-label="Provider usage across hosts"]')
          ?.textContent ?? ""
      ).includes("62%"),
  );
  await page
    .getByRole("button", { name: "Toggle toolbar usage scope" })
    .click();
  await page.waitForFunction(() =>
    (
      document.querySelector('[aria-label="Provider usage across hosts"]')
        ?.textContent ?? ""
    ).includes("62%"),
  );
  assert.equal(
    await page.evaluate(() => window.fixture.renders),
    rendersBeforeUsage,
    "Toggling usage scope and toolbar providers must not re-render AgentChat transcripts",
  );
  await click("Close");
  await page
    .getByRole("dialog", { name: "Provider usage across hosts" })
    .waitFor({ state: "detached" });
  await field.waitFor();

  // Named multi-board flow: create, duplicate, switch (keeping draft alive!), rename, delete protection.
  await field.fill("Draft stays on Main");
  await page.getByRole("button", { name: "New board", exact: true }).click();
  await page
    .getByRole("textbox", { name: "New board name", exact: true })
    .fill("Edge + Lab");
  await click("Create board");
  await page
    .getByText("Choose Add chat to open an existing conversation.")
    .waitFor();
  // Switching back to Main restores the panel and its draft without losing it!
  await page
    .getByRole("button", { name: "Switch to board Main", exact: true })
    .click();
  await field.waitFor();
  assert.equal(await field.inputValue(), "Draft stays on Main");
  // Switch back to Edge + Lab, rename it, then delete it.
  await page
    .getByRole("button", { name: "Switch to board Edge + Lab", exact: true })
    .click();
  await click("Edit layout");
  const renameInput = page.getByRole("textbox", {
    name: "Rename active board",
    exact: true,
  });
  await renameInput.fill("Field Ops");
  await click("Rename");
  await page
    .getByRole("button", { name: "Switch to board Field Ops", exact: true })
    .waitFor();
  await click("Delete board");
  await field.waitFor();
  assert.equal(await field.inputValue(), "Draft stays on Main");
  // Deleting Main is disabled when it's the only board; switch to light theme to verify render with zero errors.
  await page.evaluate(() => window.fixture.setThemeAppearance("light"));
  await page.waitForTimeout(50);

  // Verify Meta+Enter (Cmd+Enter) queuing on Codex even with a competing bubble listener,
  // plus live daemon queue tray visibility, withdraw-to-draft, promote, and 0 extra AgentChat renders.
  const studioField = page.getByRole("textbox", {
    name: "Compact message: Session 0 on Studio",
    exact: true,
  });
  await page.evaluate(() => {
    // Restore crypto.randomUUID after the earlier non-HTTPS test.
    Object.defineProperty(crypto, "randomUUID", {
      value: () => "uuid-" + Math.random().toString(16).slice(2),
      configurable: true,
    });
    window.__bubbleSwallowed = 0;
    document.addEventListener("keydown", (e) => {
      if (e.metaKey && e.key === "Enter") window.__bubbleSwallowed += 1;
    });
  });
  const rendersBeforeQueue = await page.evaluate(() => window.fixture.renders);
  await studioField.fill("Queue via Cmd+Enter");
  await studioField.press("Meta+Enter");
  await page.getByText("Queued", { exact: true }).waitFor();
  const cmdCall = await page.evaluate(() => window.fixture.calls.at(-1));
  assert.equal(cmdCall.hostId, "studio");
  assert.equal(cmdCall.text, "Queue via Cmd+Enter");
  assert.equal(cmdCall.options.activeTurnBehavior, "queue");
  assert.equal(await page.evaluate(() => window.__bubbleSwallowed), 0);

  // Simulate daemon queue items arriving and verify tray + promote + withdraw-to-draft.
  await page.evaluate(() =>
    window.fixture.setQueued("studio", "chat-0", [
      { id: "q1", text: "First queued task", state: "queued" },
      { id: "q2", text: "Second queued task", state: "queued" },
    ]),
  );
  await page.getByText("Queued (2)").waitFor();
  assert.equal(
    await page.evaluate(() => window.fixture.renders),
    rendersBeforeQueue,
    "Live queue tray updates must not re-render AgentChat transcripts",
  );
  await page
    .getByRole("button", { name: "Send queued message now" })
    .first()
    .click();
  await page.getByText("Queued (1)").waitFor();
  await page
    .getByRole("button", { name: "Remove queued message" })
    .first()
    .click();
  assert.equal(await studioField.inputValue(), "Second queued task");
  const qActions = await page.evaluate(() => window.fixture.queueActions);
  assert.equal(qActions[0].kind, "promote");
  assert.equal(qActions[0].messageId, "q1");
  assert.equal(qActions[1].kind, "withdraw");
  assert.equal(qActions[1].messageId, "q2");
  await studioField.fill("");

  // Stale queue resync on not_found, clearing old queue issues on queue updates,
  // and distinguishing promoted with empty dispatchedIds.
  await page.evaluate(() => {
    window.fixture.setQueued("studio", "chat-0", [
      { id: "stale-1", text: "Already dispatched item", state: "queued" },
      { id: "live-2", text: "Remaining queued item", state: "queued" },
    ]);
    // Daemon advances without pushing to the subscriber yet (e.g. brief reconnect).
    window.fixture.setQueuedSilent("studio", "chat-0", [
      { id: "live-2", text: "Remaining queued item", state: "queued" },
    ]);
  });
  await page.getByText("Queued (2)").waitFor();
  await page
    .getByRole("button", { name: "Send queued message now" })
    .first()
    .click();
  // Resync must remove the stale item immediately without leaving a sticky red error.
  await page.getByText("Queued (1)").waitFor();
  await page.getByText("Remaining queued item").waitFor();
  assert.equal(
    await page.getByText("Already dispatched item").count(),
    0,
    "not_found must resync queue.list() and drop the vanished row",
  );
  // Empty dispatchedIds from Paseo 0.22.5 must report that the message stayed queued
  // rather than claiming 'Sending now', and must clear as soon as the queue updates.
  await page.evaluate(() => {
    window.fixture.promoteResultOverride = { promoted: true, dispatchedIds: [] };
  });
  await page
    .getByRole("button", { name: "Send queued message now" })
    .first()
    .click();
  await page
    .getByText("Message stayed queued until the active turn settles.")
    .waitFor();
  assert.equal(await page.getByText("Sending now", { exact: true }).count(), 0);
  await page.evaluate(() => {
    window.fixture.setQueued("studio", "chat-0", []);
  });
  await page
    .getByText("Message stayed queued until the active turn settles.")
    .waitFor({ state: "hidden" });

  // Stale withdraw (×) on a vanished item must also resync queue.list() and clear
  // its transient issue when the queue updates.
  await page.evaluate(() => {
    window.fixture.setQueued("studio", "chat-0", [
      { id: "gone-w", text: "Vanished on withdraw", state: "queued" },
      { id: "keep-w", text: "Still waiting", state: "queued" },
    ]);
    window.fixture.setQueuedSilent("studio", "chat-0", [
      { id: "keep-w", text: "Still waiting", state: "queued" },
    ]);
  });
  await page.getByText("Queued (2)").waitFor();
  await page
    .getByRole("button", { name: "Remove queued message" })
    .first()
    .click();
  await page.getByText("Queued (1)").waitFor();
  await page.getByText("Queued message was already dispatched.").waitFor();
  await page.evaluate(() => {
    window.fixture.setQueued("studio", "chat-0", []);
  });
  await page
    .getByText("Queued message was already dispatched.")
    .waitFor({ state: "hidden" });

  // Verify ArrowUp/ArrowDown prompt history (daemon timeline hydration + local sends + draft restore)
  // and Esc / Stop interrupt without extra AgentChat renders.
  await page.evaluate(() => {
    window.fixture.setAgentStatus("studio", "chat-0", "running");
    window.fixture.setAgentStatus("lab", "chat-0", "idle");
  });
  const rendersBeforeHistory = await page.evaluate(
    () => window.fixture.renders,
  );
  await studioField.fill("WIP draft text");
  await studioField.focus();
  // First ArrowUp recalls "Queue via Cmd+Enter" sent above; next two step into daemon history.
  await studioField.press("ArrowUp");
  assert.equal(await studioField.inputValue(), "Queue via Cmd+Enter");
  await studioField.press("ArrowUp");
  assert.equal(await studioField.inputValue(), "Earlier daemon prompt 2");
  await studioField.press("ArrowUp");
  assert.equal(await studioField.inputValue(), "Earlier daemon prompt 1");
  // Stepping down restores through history and finally back to WIP draft.
  await studioField.press("ArrowDown");
  assert.equal(await studioField.inputValue(), "Earlier daemon prompt 2");
  await studioField.press("ArrowDown");
  assert.equal(await studioField.inputValue(), "Queue via Cmd+Enter");
  await studioField.press("ArrowDown");
  assert.equal(await studioField.inputValue(), "WIP draft text");
  // Multiline draft: ArrowUp on line 2 moves caret instead of hijacking history.
  await studioField.fill("line one\nline two");
  await studioField.evaluate((el) =>
    el.setSelectionRange(el.value.length, el.value.length),
  );
  await studioField.press("ArrowUp");
  assert.equal(await studioField.inputValue(), "line one\nline two");

  // Esc inside focused running Studio composer interrupts ONLY studio/chat-0.
  await studioField.press("Escape");
  await page.getByText("Stopped", { exact: true }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.fixture.interrupts), [
    { hostId: "studio", agentId: "chat-0", method: "reload" },
  ]);
  // Stop button (■) also interrupts running Studio agent cleanly.
  await page
    .getByRole("button", { name: "Stop Session 0 on Studio", exact: true })
    .click();
  assert.equal(await page.evaluate(() => window.fixture.interrupts.length), 2);
  // Pressing Esc on idle Lab composer never reloads Lab; instead restores draft if browsing history.
  await field.fill("Lab draft");
  await field.focus();
  await field.press("ArrowUp");
  assert.equal(await field.inputValue(), "Queue on Lab");
  await field.press("Escape");
  assert.equal(await field.inputValue(), "Lab draft");
  assert.equal(
    await page.evaluate(() => window.fixture.interrupts.length),
    2,
    "Esc on an idle card must not interrupt or reload it",
  );
  // Clicking inside running card's transcript and pressing Esc interrupts that card;
  // pressing Esc while a modal is open must NOT interrupt.
  await page.locator('[data-chat="studio/chat-0"]').evaluate((el) => {
    el.setAttribute("tabindex", "-1");
    el.focus();
  });
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => window.fixture.interrupts.length), 3);
  await page
    .getByRole("button", { name: "Provider usage across hosts" })
    .click();
  await page
    .getByRole("dialog", { name: "Provider usage across hosts" })
    .waitFor();
  await page.keyboard.press("Escape");
  assert.equal(
    await page.evaluate(() => window.fixture.interrupts.length),
    3,
    "Esc while a dialog is open must not trigger agent interrupt",
  );
  await click("Close");
  await page
    .getByRole("dialog", { name: "Provider usage across hosts" })
    .waitFor({ state: "detached" });
  assert.equal(
    await page.evaluate(() => window.fixture.renders),
    rendersBeforeHistory,
    "History navigation and interrupt controls must not re-render AgentChat transcripts",
  );

  // Plain Enter on Codex with an attached image routes via queue so Paseo persists
  // the inline image into user_message.images; plain text still uses steer.
  await page.evaluate(() =>
    window.fixture.setAgentStatus("studio", "chat-0", "idle"),
  );
  await studioField.fill("Plain text steer");
  await studioField.press("Enter");
  await page.waitForFunction(
    () =>
      document.querySelector('textarea[aria-label$="on Studio"]').value === "",
  );
  const textCall = await page.evaluate(() => window.fixture.calls.at(-1));
  assert.equal(textCall.text, "Plain text steer");
  assert.equal(textCall.options.activeTurnBehavior, "steer");

  await studioField.fill("Screenshot via plain Enter");
  await studioField.evaluate((el) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 16;
    canvas.getContext("2d").fillRect(0, 0, 8, 8);
    const bytes = Uint8Array.from(
      atob(canvas.toDataURL("image/png").split(",")[1]),
      (c) => c.charCodeAt(0),
    );
    const transfer = new DataTransfer();
    transfer.items.add(
      new File([bytes], "codex-shot.png", { type: "image/png" }),
    );
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: transfer,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await page
    .getByRole("img", { name: "Pasted image" })
    .waitFor({ timeout: 5000 });
  await studioField.press("Enter");
  await page.waitForFunction(
    () =>
      document.querySelector('textarea[aria-label$="on Studio"]').value === "",
  );
  const imageCall = await page.evaluate(() => window.fixture.calls.at(-1));
  assert.equal(imageCall.text, "Screenshot via plain Enter");
  assert.equal(imageCall.options.activeTurnBehavior, "queue");
  assert.equal(imageCall.options.images[0].mimeType, "image/png");

  // Verify text size controls (A+ / reset / A-) scale AgentChat wrapper and textarea.
  await click("Increase text size");
  await page.getByRole("button", { name: "Reset text size" }).waitFor();
  const zoomed = await page.evaluate(() => {
    const chat = document.querySelector("[data-chat]")?.parentElement;
    return chat ? getComputedStyle(chat).zoom : "";
  });
  assert.equal(Number(zoomed), 1.1);
  await click("Reset text size");
  await click("Decrease text size");
  await page.getByRole("button", { name: "Reset text size" }).waitFor();
  await click("Reset text size");

  // Verify dynamic Auto layout and full-width bottom rows (no blank grid holes).
  await page.evaluate(() => window.fixture.resetPanels(3));
  await page.waitForFunction(
    () => document.querySelectorAll("[data-chat]").length === 3,
  );
  const threeCardLayout = await page.evaluate(() => {
    const rows = Array.from(
      document.querySelectorAll('[data-testid="mhc-row"]'),
    );
    return rows.map((row) => ({
      width: row.getBoundingClientRect().width,
      cards: Array.from(row.querySelectorAll('[data-testid="mhc-card"]')).map(
        (c) => c.getBoundingClientRect().width,
      ),
    }));
  });
  assert.equal(threeCardLayout.length, 2);
  assert.equal(threeCardLayout[0].cards.length, 2);
  assert.equal(threeCardLayout[1].cards.length, 1);
  assert.ok(
    Math.abs(threeCardLayout[1].cards[0] - threeCardLayout[1].width) < 2,
    "The single bottom-row card must span the full row width with no blank hole",
  );
  // Switch to Auto and verify 5 panels balance cleanly into [3, 2] across full width.
  await page.evaluate(() => window.fixture.resetPanels(5));
  await page.waitForFunction(
    () => document.querySelectorAll("[data-chat]").length === 5,
  );
  await click("Auto");
  await page.waitForFunction(() => {
    const rows = Array.from(
      document.querySelectorAll('[data-testid="mhc-row"]'),
    );
    return (
      rows.length === 2 &&
      rows[0].querySelectorAll('[data-testid="mhc-card"]').length === 3 &&
      rows[1].querySelectorAll('[data-testid="mhc-card"]').length === 2
    );
  });

  // Verify Tall right / Tall left layouts, mouse drag-and-drop swap, and click-to-swap
  // without causing extra AgentChat renders when selecting/deselecting cards.
  await page.evaluate(() => window.fixture.resetPanels(3));
  await page.waitForFunction(
    () => document.querySelectorAll("[data-chat]").length === 3,
  );
  await click("Tall right");
  await page.locator('[data-testid="mhc-tall-pane"]').waitFor();
  const tallGeom = await page.evaluate(() => {
    const container = document
      .querySelector('[data-testid="mhc-tall-layout"]')
      .getBoundingClientRect();
    const tallCard = document
      .querySelector('[data-testid="mhc-tall-pane"] [data-testid="mhc-card"]')
      .getBoundingClientRect();
    const stackRows = Array.from(
      document.querySelectorAll(
        '[data-testid="mhc-stack-pane"] [data-testid="mhc-row"]',
      ),
    ).map((r) => r.getBoundingClientRect());
    return { container, tallCard, stackRows };
  });
  assert.equal(tallGeom.stackRows.length, 2);
  assert.ok(
    Math.abs(tallGeom.tallCard.height - tallGeom.container.height) < 2,
    "Tall pane card must span the full height of the board",
  );
  assert.ok(
    tallGeom.tallCard.left > tallGeom.stackRows[0].left,
    "Tall right pane must sit to the right of the stacked column",
  );

  // Drag the first stacked card onto the tall right card to swap them directly.
  const beforeDrag = await page.evaluate(() => ({
    stackFirst: document
      .querySelector('[data-testid="mhc-stack-pane"] [data-testid="mhc-card"]')
      .getAttribute("data-panel-key"),
    tallKey: document
      .querySelector('[data-testid="mhc-tall-pane"] [data-testid="mhc-card"]')
      .getAttribute("data-panel-key"),
  }));
  await page.evaluate(() => {
    const source = document.querySelector(
      '[data-testid="mhc-stack-pane"] [data-testid="mhc-drag-handle"]',
    );
    const target = document.querySelector(
      '[data-testid="mhc-tall-pane"] [data-testid="mhc-card"]',
    );
    const dt = new DataTransfer();
    source.dispatchEvent(
      new DragEvent("dragstart", {
        bubbles: true,
        cancelable: true,
        dataTransfer: dt,
      }),
    );
    target.dispatchEvent(
      new DragEvent("dragover", {
        bubbles: true,
        cancelable: true,
        dataTransfer: dt,
      }),
    );
    target.dispatchEvent(
      new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer: dt,
      }),
    );
    source.dispatchEvent(
      new DragEvent("dragend", {
        bubbles: true,
        cancelable: true,
        dataTransfer: dt,
      }),
    );
  });
  await page.waitForFunction(
    (expectedKey) =>
      document
        .querySelector('[data-testid="mhc-tall-pane"] [data-testid="mhc-card"]')
        ?.getAttribute("data-panel-key") === expectedKey,
    beforeDrag.stackFirst,
  );
  const afterDrag = await page.evaluate(() => ({
    stackFirst: document
      .querySelector('[data-testid="mhc-stack-pane"] [data-testid="mhc-card"]')
      .getAttribute("data-panel-key"),
    tallKey: document
      .querySelector('[data-testid="mhc-tall-pane"] [data-testid="mhc-card"]')
      .getAttribute("data-panel-key"),
  }));
  assert.equal(afterDrag.tallKey, beforeDrag.stackFirst);
  assert.equal(afterDrag.stackFirst, beforeDrag.tallKey);

  // Click-to-select & Place here swap without extra AgentChat renders during selection.
  const rendersBeforePick = await page.evaluate(() => window.fixture.renders);
  await page.locator('[data-testid="mhc-drag-handle"]').first().click();
  await page.getByRole("button", { name: "Cancel move selection" }).waitFor();
  assert.equal(
    await page.evaluate(() => window.fixture.renders),
    rendersBeforePick,
    "Selecting a card for swap must not re-render AgentChat transcripts",
  );
  await page
    .locator('[data-testid="mhc-tall-pane"]')
    .getByRole("button", { name: "Place selected chat here" })
    .click();
  await page.waitForFunction(
    (expectedKey) =>
      document
        .querySelector('[data-testid="mhc-tall-pane"] [data-testid="mhc-card"]')
        ?.getAttribute("data-panel-key") === expectedKey,
    afterDrag.stackFirst,
  );

  // Verify Tall left puts the tall pane on the left, and Grid restores standard rows.
  await click("Tall left");
  const tallLeftGeom = await page.evaluate(() => ({
    tallLeft: document
      .querySelector('[data-testid="mhc-tall-pane"]')
      .getBoundingClientRect().left,
    stackLeft: document
      .querySelector('[data-testid="mhc-stack-pane"]')
      .getBoundingClientRect().left,
  }));
  assert.ok(tallLeftGeom.tallLeft < tallLeftGeom.stackLeft);
  await click("Grid");
  await page.waitForFunction(
    () => !document.querySelector('[data-testid="mhc-tall-pane"]'),
  );

  // Verify v1 legacy migration loads cleanly in browser.
  await page.evaluate(() => window.fixture.seedLegacyV1(3));
  await page.waitForFunction(
    () => document.querySelectorAll("[data-chat]").length === 3,
  );
  await page.reload();
  await studioField.fill("Keep this text");
  await studioField.press("ArrowUp");
  await page.waitForFunction(
    () => document.querySelector("textarea").value !== "Keep this text",
  );
  await click("Full");
  await click("Compact");
  assert.equal(await studioField.inputValue(), "Keep this text");

  await page.evaluate(() =>
    window.fixture.setQueued("studio", "chat-0", [
      {
        id: "photo",
        text: "Queued image",
        state: "queued",
        attachments: [
          {
            type: "uploaded_file",
            id: "file-a",
            fileName: "capture.png",
            mimeType: "image/png",
            size: 50,
            role: "image",
          },
        ],
      },
    ]),
  );
  await click("Remove queued message");
  await page.getByText(/Finish or discard the current draft/).waitFor();
  assert.equal(await studioField.inputValue(), "Keep this text");
  assert.equal(
    await page.evaluate(() => window.fixture.queueActions.length),
    0,
  );
  await studioField.fill("");
  await click("Remove queued message");
  await page
    .getByRole("button", { name: "Remove restored attachment 1" })
    .waitFor();
  assert.equal(await studioField.inputValue(), "Queued image");
  await studioField.press("Enter");
  await page.waitForFunction(() => window.fixture.calls.length === 1);
  const restored = await page.evaluate(() => window.fixture.calls[0]);
  assert.equal(restored.options.attachments[0].id, "file-a");
  assert.equal(restored.options.activeTurnBehavior, "queue");

  await studioField.fill("Keep on invalid paste");
  await studioField.evaluate((field) => {
    const clipboardData = new DataTransfer();
    clipboardData.items.add("a".repeat(132000), "text/plain");
    clipboardData.items.add(
      new File(["image"], "sample.png", { type: "image/png" }),
    );
    field.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await page.getByText(/128 Ki characters/).waitFor();
  assert.equal(await studioField.inputValue(), "Keep on invalid paste");
  await studioField.fill("");

  await page.setViewportSize({ width: 1050, height: 720 });
  await page.evaluate(() => {
    window.fixture.resetPanels(10);
    window.fixture.setQueued(
      "studio",
      "chat-0",
      Array.from({ length: 7 }, (_, i) => ({
        id: String(i),
        state: "queued",
        text: "Task " + i,
      })),
    );
  });
  await page.getByText("Queued (7)", { exact: true }).waitFor();
  assert.ok(
    await studioField.evaluate((el) => {
      const card = el
        .closest('[data-testid="mhc-card"]')
        .getBoundingClientRect();
      const rect = el.getBoundingClientRect();
      return rect.bottom <= card.bottom && rect.top >= card.top;
    }),
  );
  await click("Edit layout");
  await page.locator('[data-testid="mhc-drag-handle"]').first().click();
  assert.ok(
    await page.locator('[data-testid="mhc-card"]').evaluateAll((cards) =>
      cards.every((card) => {
        const handle = card.querySelector('[data-testid="mhc-drag-handle"]');
        return (
          handle.getBoundingClientRect().width >= 120 &&
          card.scrollWidth <= card.clientWidth + 1
        );
      }),
    ),
  );
  await click("Done");
  await page.evaluate(() => {
    window.fixture.setQueued("studio", "chat-0", []);
    window.fixture.resetPanels(3);
  });
  await page.setViewportSize({ width: 1500, height: 940 });
  await click("Spotlight");
  assert.equal(await page.locator("[data-chat]").count(), 3);
  await click("Unpin");
  const bar = page.locator('[data-split="columns"]').first();
  const firstCard = page.locator('[data-testid="mhc-card"]').first();
  const secondCard = page.locator('[data-testid="mhc-card"]').nth(1);
  const readLeftBorder = (card) =>
    card.evaluate((el) => {
      const style = getComputedStyle(el);
      return { width: style.borderLeftWidth, color: style.borderLeftColor };
    });
  const frame = (card) =>
    card.evaluate((el) => {
      const style = getComputedStyle(el);
      return [
        style.borderTopColor,
        style.borderRightColor,
        style.boxShadow,
        style.outline,
      ];
    });
  const header = firstCard.locator('[data-testid="mhc-drag-handle"]');
  assert.match(
    await header.getAttribute("title"),
    /^Left stripe: (Studio|Lab) · Dot: chat status$/,
  );
  assert.equal(await header.getAttribute("draggable"), "false");
  const initialLeftBorder = await readLeftBorder(firstCard);
  assert.equal(initialLeftBorder.width, "3px");
  await firstCard.click();
  assert.deepEqual(await readLeftBorder(firstCard), initialLeftBorder);
  const activeFrame = await frame(firstCard);
  await secondCard.click();
  assert.deepEqual(await frame(firstCard), activeFrame);
  assert.deepEqual(await readLeftBorder(firstCard), initialLeftBorder);

  const beforeWidth = (await firstCard.boundingBox()).width;
  assert.equal(await bar.getAttribute("tabindex"), null);
  assert.equal(await bar.getAttribute("role"), null);
  assert.equal(await bar.getAttribute("title"), null);
  assert.equal(
    await bar.evaluate((el) => getComputedStyle(el).cursor),
    "default",
  );
  await bar.dispatchEvent("keydown", { key: "ArrowRight" });
  assert.ok(
    Math.abs((await firstCard.boundingBox()).width - beforeWidth) < 1,
    "Divider must stay inert outside Edit layout mode",
  );
  await click("Edit layout");
  assert.equal(await bar.getAttribute("tabindex"), "0");
  await bar.press("ArrowRight");
  await page.waitForFunction(
    (before) =>
      document.querySelector('[data-testid="mhc-card"]').getBoundingClientRect()
        .width > before,
    beforeWidth,
  );
  await click("Done");
  await page.keyboard.press("Alt+Digit2");
  await page.waitForFunction(() =>
    document.activeElement?.getAttribute("aria-label")?.endsWith("on Lab"),
  );
  await page.evaluate(() => window.fixture.flag("lab", "chat-0", "permission"));
  await click("Attention");
  await page.waitForFunction(
    () => document.querySelectorAll("[data-chat]").length === 1,
  );
  assert.equal(await page.locator('[data-chat="lab/chat-0"]').count(), 1);
  await click("Attention");
  await page.goto(url + "?narrow");
  await page.waitForFunction(
    () => document.querySelectorAll("[data-chat]").length === 1,
  );
  await click("Next");
  await field.waitFor();
  await page.goto(url);
  await studioField.fill("Keep draft in manager");
  await click("Drafts");
  await page
    .getByText("Keep draft in manager", { exact: true })
    .first()
    .waitFor();
  await click("Open draft");
  await page.getByRole("dialog").waitFor({ state: "detached", timeout: 3500 });
  assert.equal(await studioField.inputValue(), "Keep draft in manager");
  await page.evaluate(() => {
    window.fixture.replies["studio/chat-0"] = ["From Studio"];
    window.fixture.replies["lab/chat-0"] = ["From Lab"];
  });
  await click("Board tasks");
  await click("Select Session 0 on Studio");
  await click("Select Session 0 on Lab");
  await click("Compare");
  await page.getByText("From Studio", { exact: true }).waitFor();
  assert.ok((await page.getByRole("dialog").boundingBox()).width > 900);
  await page.getByText("From Lab", { exact: true }).waitFor();
  await click("Forward");
  assert.equal(
    await page.getByRole("textbox", { name: "Shared message" }).inputValue(),
    "From Studio",
  );
  await page.locator('input[aria-label="Shared file"]').setInputFiles({
    name: "note.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Shared sample"),
  });
  await page.getByRole("button", { name: "Remove note.txt" }).waitFor();
  await page.locator('input[aria-label="Shared file"]').setInputFiles({
    name: "binary.bin",
    mimeType: "application/octet-stream",
    buffer: Buffer.from([0, 1, 2]),
  });
  await page.getByText(/Choose an image up to 8 MiB/).waitFor();
  await page.getByRole("button", { name: "Remove note.txt" }).waitFor();
  await click("Review message");
  assert.equal(await page.evaluate(() => window.fixture.calls.length), 0);
  await click("Confirm send");
  await page.waitForFunction(() => window.fixture.calls.length === 1);
  const forwarded = await page.evaluate(() => window.fixture.calls[0]);
  assert.equal(forwarded.hostId, "lab");
  assert.equal(forwarded.agentId, "chat-0");
  assert.equal(forwarded.options.activeTurnBehavior, "queue");
  assert.equal(
    forwarded.text,
    "From Studio\n\nShared file · note.txt\nShared sample",
  );
  await click("Close");
  await click("Board tasks");
  await click("Select Session 0 on Studio");
  await click("Select Session 0 on Lab");
  await click("Send to selected (2)");
  await page.getByRole("textbox", { name: "Shared message" }).fill("same task");
  await click("Review message");
  await click("Confirm send");
  await page.waitForFunction(() => window.fixture.calls.length === 3);
  const last = await page.evaluate(() => window.fixture.calls.slice(1));
  assert.deepEqual(last.map((c) => c.hostId).sort(), ["lab", "studio"]);
  assert.notEqual(last[0].options.messageId, last[1].options.messageId);
  await click("Close");
  await click("Board settings");
  await page.getByRole("textbox", { name: "Layout JSON" }).fill("bad layout");
  await click("Preview import");
  await page.getByText(/Check the layout file/).waitFor();
  await click("Close");
  assert.equal(await studioField.inputValue(), "Keep draft in manager");
  await click("Edit layout");
  await click("By host");
  await click("Done");
  await page.locator('[data-testid="mhc-hosts"]').waitFor({ timeout: 3000 });
  await page.reload();
  await page.locator('[data-testid="mhc-hosts"]').waitFor({ timeout: 3000 });
  await page.evaluate(() => window.fixture.resetPanels(6));
  const positions = await page.locator("[data-chat]").evaluateAll((nodes) =>
    nodes.map((el) => ({
      host: el.dataset.chat.split("/")[0],
      x: el.getBoundingClientRect().x,
    })),
  );
  for (const host of ["studio", "lab"])
    assert.equal(
      new Set(positions.filter((p) => p.host === host).map((p) => p.x)).size,
      1,
    );
  await click("Board tasks");
  await click("Select Session 0 on Studio");
  await click("Select Session 0 on Lab");
  await click("Send to selected (2)");
  await page
    .getByRole("textbox", { name: "Shared message" })
    .fill("Saved group request");
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached", timeout: 2500 });
  await click("Board tasks");
  assert.equal(
    await page.getByRole("textbox", { name: "Shared message" }).inputValue(),
    "Saved group request",
  );
  await click("Review message");
  await page.evaluate(() => (window.fixture.failSend = true));
  await click("Confirm send");
  await page
    .getByText(/Check unconfirmed conversations/)
    .waitFor({ timeout: 3000 });
  await click("Close");
  await click("Board tasks");
  await page.evaluate(() => (window.fixture.failSend = false));
  await click("Retry unresolved");
  await page.waitForFunction(() => window.fixture.calls.length === 4);
  const ids = await page.evaluate(() =>
    window.fixture.calls.map((c) => c.options.messageId),
  );
  assert.deepEqual(ids.slice(0, 2), ids.slice(2));
  await click("Close");
  // Duplicate titles on the same host must be distinguishable before selection.
  await page.evaluate(() => {
    window.fixture.setCustomAgents(
      ["alpha-001", "beta-002"].map((id) => ({
        id,
        hostId: "studio",
        provider: "codex",
        title: "Duplicate",
        status: "idle",
      })),
    );
    window.fixture.resetPanels(1);
  });
  await click("Add chat");
  await click("Studio · 0");
  await page
    .getByRole("checkbox", { name: "Select Duplicate · beta-002", exact: true })
    .click();
  await click("Add chat (1)");
  await page
    .locator('[data-chat="studio/beta-002"]')
    .waitFor({ timeout: 4000 });
  await page
    .getByText("Duplicate · alpha-00", { exact: true })
    .waitFor({ timeout: 3500 });
  await page
    .getByText("Duplicate · beta-002", { exact: true })
    .waitFor({ timeout: 3500 });

  // Compact mode supports pasting/dropping UTF-8 .md/.txt files as removable chips and sending them inline.
  await page.evaluate(() => {
    window.fixture.calls.length = 0;
    window.fixture.resetPanels(1);
  });
  const mdField = page.locator("[data-compact-input]").first();
  await mdField.waitFor({ timeout: 4000 });
  await mdField.evaluate((el) => {
    const dt = new DataTransfer();
    dt.items.add("plan.md", "text/plain");
    dt.items.add(new File(["# Plan\n- Step 1"], "plan.md", { type: "" }));
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: dt,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await page.locator('[data-testid="mhc-text-file-chip"]').first().waitFor({
    timeout: 4000,
  });
  assert.equal(
    await mdField.inputValue(),
    "",
    "Finder filename text/plain should not pollute textarea when pasting a .md file",
  );
  // Also attach a .txt file via file picker, then remove it via the chip close button.
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: "extra.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("temporary note"),
    });
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="mhc-text-file-chip"]').length === 2,
  );
  await page
    .getByRole("button", { name: "Remove file extra.txt", exact: true })
    .click();
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="mhc-text-file-chip"]').length === 1,
  );
  // Reject unsupported binary paste without disturbing the existing .md chip.
  await mdField.evaluate((el) => {
    const dt = new DataTransfer();
    dt.items.add(new File(["%PDF-1.7"], "manual.pdf", { type: "application/pdf" }));
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: dt,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await page.getByText(/UTF-8 text file up to 128 KiB/).waitFor({ timeout: 3000 });
  assert.equal(
    await page.locator('[data-testid="mhc-text-file-chip"]').count(),
    1,
  );
  await mdField.fill("Summarize this");
  await mdField.press("Enter");
  await page.waitForFunction(() => window.fixture.calls.length === 1);
  const mdCall = await page.evaluate(() => window.fixture.calls[0]);
  assert.equal(
    mdCall.text,
    "Summarize this\n\nAttached file · plan.md\n# Plan\n- Step 1",
  );
  assert.equal(mdCall.options.activeTurnBehavior, "steer");
  assert.deepEqual(mdCall.options.images, []);
  assert.equal(await page.locator('[data-testid="mhc-text-file-chip"]').count(), 0);

  assert.deepEqual(errors, []);
  console.log("Browser interactions passed.");
});
