import assert from "node:assert/strict";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright-core";

const file = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const sdk = file("./sdk.jsx");
const built = await build({
  entryPoints: [file("./view.jsx")],
  bundle: true,
  write: false,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  alias: {
    "react-native": "react-native-web",
    "@getpaseo/plugin/client/ui": sdk,
    "@getpaseo/plugin/client": sdk,
    "@getpaseo/plugin": sdk,
  },
});
const server = createServer((req, res) => {
  if (req.url === "/app.js") {
    res.writeHead(200, { "Content-Type": "text/javascript" });
    res.end(built.outputFiles[0].contents);
  } else {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(
      '<!doctype html><meta charset="utf-8"><style>html,body,#root{display:flex;flex-direction:column;flex:1;height:100%;margin:0}</style><div id="root"></div><script src="/app.js"></script>',
    );
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    headless: true,
  });
  const page = await browser.newPage({
    viewport: { width: 1600, height: 1000 },
  });
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  await page.goto("http://127.0.0.1:" + server.address().port);
  const click = (name) =>
    page
      .getByRole("button", { name, exact: true })
      .first()
      .click({ timeout: 6000 });
  await click("Add chat");
  await click("Studio");
  await click("Select Session 0");
  await click("Add chat");
  await click("Lab");
  await page.evaluate(() => {
    window.fixture.failSave = true;
  });
  await click("Select Session 0");
  await page
    .getByRole("dialog")
    .getByText(
      "The layout changed or could not be saved. Check the board and retry.",
    )
    .waitFor();
  await page.evaluate(() => {
    window.fixture.failSave = false;
  });
  await click("Select Session 0");
  const field = page.getByRole("textbox", {
    name: "Compact message: Session 0 on Lab",
    exact: true,
  });
  await field.fill("Field observation");
  await field.evaluate((el) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 24;
    canvas.getContext("2d").fillRect(0, 0, 12, 12);
    const bytes = Uint8Array.from(
      atob(canvas.toDataURL("image/png").split(",")[1]),
      (c) => c.charCodeAt(0),
    );
    const transfer = new DataTransfer();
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
  await page.evaluate(() => {
    window.fixture.hold = true;
  });
  await field.press("Control+Enter");
  await click("Full");
  await click("Compact");
  assert.equal(await field.isDisabled(), true);
  const calls = await page.evaluate(() => window.fixture.calls);
  assert.equal(calls.length, 1);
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
  await page.getByRole("button", { name: "Hide", exact: true }).nth(1).click();
  await page.getByText(/Finish or discard/).waitFor();
  assert.equal(await field.inputValue(), "Keep this draft on Lab");
  await field.fill("");
  // A pending Hide must reserve the empty draft until the revisioned write settles.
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
        a.options.activeTurnBehavior === "queue",
    ),
  );
  await page.evaluate(() => window.fixture.corruptSettings());
  await click("Reset invalid layout");
  await page
    .getByText("Choose Add chat to open an existing conversation.")
    .waitFor();
  await click("Add chat");
  await click("Lab");
  await click("Select Session 0");
  await field.waitFor();
  assert.deepEqual(errors, []);
  console.log("Browser interactions passed.");
} finally {
  if (browser) await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
