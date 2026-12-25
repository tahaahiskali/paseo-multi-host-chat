// Optional POSIX integration check using the web app shipped with the Paseo CLI.
// Both daemons, the browser and all conversations belong to this test.
import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import { once } from "node:events";
import { readFile, writeFile, mkdir, rm, mkdtemp } from "node:fs/promises";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { createHostClient } from "@getpaseo/client/node";
import { createPaseoApi } from "@getpaseo/client";
import { chromium } from "playwright-core";

const exec = promisify(execFile);
const version = (await exec("paseo", ["--version"])).stdout.trim();
const { address } = await lookup("localhost", { family: 4 });
assert.ok(address.startsWith("127."), "A loopback address is required");
const temp = await mkdtemp(path.join(os.tmpdir(), "mhc-web-"));
const stops = [];
const filesPair = process.env.MHC_FILES_PAIR === "1";
const names = ["Interface", "Review", "Accessibility"];
const ids = names.map(() => randomUUID());
let stage = "startup";

async function host(label, origin) {
  const home = path.join(temp, label);
  const work = path.join(home, filesPair ? label + "-sample" : "sample");
  await mkdir(work, { recursive: true });
  await writeFile(path.join(work, "page.html"), `<h1>Sample page ${label}</h1>`);
  const socket = createServer();
  socket.listen(0, address);
  await once(socket, "listening");
  const port = String(socket.address().port);
  const listen = address + ":" + port;
  await new Promise((resolve) => socket.close(resolve));
  const url = "http://" + listen;
  await writeFile(
    path.join(home, "config.json"),
    JSON.stringify({
      version: 1,
      pluginsEnabled: true,
      daemon: {
        listen,
        ...(origin ? { cors: { allowedOrigins: [origin] } } : {}),
        relay: { enabled: false },
        usage: { enabled: false },
      },
    }),
  );
  const env = {
    HOME: home,
    PATH: process.env.PATH,
    npm_config_offline: "true",
    npm_config_update_notifier: "false",
    PASEO_HOME: home,
    PASEO_LISTEN: listen,
    PASEO_WEB_UI_ENABLED: "true",
    PASEO_RELAY_ENABLED: "false",
    PASEO_NODE_ENV: "development",
  };
  const cmd = async (...args) =>
    JSON.parse(
      (
        await exec("paseo", [...args, "--json"], {
          env,
          cwd: work,
          timeout: 30000,
        })
      ).stdout,
    );

  async function start() {
    const proc = spawn("paseo", ["daemon", "run", "--home", home], {
      env,
      cwd: work,
      detached: true,
      stdio: "ignore",
    });
    const closed = once(proc, "close");
    const stop = async () => {
      if (proc.exitCode !== null || proc.signalCode) return;
      process.kill(-proc.pid, "SIGTERM");
      await Promise.race([closed, delay(5000, undefined, { ref: false })]);
      if (proc.exitCode === null && !proc.signalCode)
        process.kill(-proc.pid, "SIGKILL");
      await closed;
    };
    stops.push(stop);
    for (let attempt = 0; attempt < 100; attempt++) {
      if (proc.exitCode !== null) break;
      const response = await fetch(url, {
        method: "HEAD",
        signal: AbortSignal.timeout(1000),
      }).catch(() => null);
      if (
        response?.ok &&
        (await cmd("status").catch(() => null))?.localDaemon === "running"
      )
        return stop;
      await delay(200);
    }
    throw Error("Daemon did not become ready");
  }
  const stop = await start();
  // Paseo 0.22 replaced this file with private IPC. Password-free loopback
  // connections no longer need it.
  const credential = await readFile(path.join(home, "local-credential"), "utf8")
    .then((value) => value.trim())
    .catch((error) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
  const connection = createHostClient(listen, {
    clientId: randomUUID(),
    clientType: "cli",
    appVersion: version,
    ...(credential ? { localCredential: () => credential } : {}),
    connectTimeoutMs: 10000,
    reconnect: { enabled: false },
  });
  stops.push(() => connection.close());
  await connection.connect();
  if (!origin || filesPair) {
    await cmd("plugin", "add", process.cwd());
    assert.ok(
      (await cmd("plugin", "ls")).some(
        (entry) => entry.id === "multi-host-chat" && entry.status === "running",
      ),
    );
  }
  const api = createPaseoApi(connection);
  const agents = [];
  for (const [i, title] of names.entries()) {
    const agent = await api.agents.create({
      agentId: ids[i],
      cwd: work,
      config: {
        provider: "mock/five-minute-stream",
        options: { mockAssistantResponse: label + " checked " + title + ". See [page.html](page.html)." },
      },
      title,
    });
    assert.equal(agent.id, ids[i]);
    agents.push(agent);
  }
  return { agents, port, url, stop, start, api, work };
}

async function messages(agent) {
  const history = await agent.timeline.refetch({
    direction: "tail",
    limit: 40,
  });
  assert.equal(history.error, null);
  return history.entries
    .map((e) => e.item)
    .filter((item) => item.type === "user_message");
}

async function exercise() {
  const left = await host("Studio");
  const right = await host("Lab", left.url);
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    headless: true,
  });
  stops.push(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 1500, height: 950 },
    locale: "en-US",
  });
  page.setDefaultTimeout(12000);
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const click = (name) => button(name).click();
  const text = (name) => page.getByText(name, { exact: true }).first();
  const field = (name) =>
    page.getByRole("textbox", { name, exact: true }).first();
  const inputs = page.locator("[data-compact-input]");
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.name));
  await page.route("**/*", (route) =>
    [left.url, right.url].includes(new URL(route.request().url()).origin)
      ? route.continue()
      : route.abort(),
  );
  stage = "loading the installed plugin";
  await page.goto(left.url);
  await text("Multi-Host Chat (multi-host-chat)").waitFor({ timeout: 30000 });
  await click("Allow");
  await click("Multi-Host Chat");
  await text("Try demo").waitFor();
  await page.waitForFunction(() => document.title === "Multi-Host Chat");

  stage = "connecting two local hosts";
  await click("Hosts");
  await text("Add host").click();
  await click("Direct connection");
  await field("Host").fill(address);
  await field("Port").fill(right.port);
  await click("Connect");
  if (filesPair) {
    await text("Multi-Host Chat (multi-host-chat)").waitFor({ timeout: 30000 });
    await click("Allow");
  }
  await page.getByRole("dialog").first().waitFor({ state: "hidden" });
  await click("Add chat");
  await click("By host");
  const dialog = page.getByRole("dialog");
  for (const title of names)
    await page
      .getByRole("checkbox", { name: "Select " + title, exact: true })
      .click();
  await dialog.getByRole("button", { name: / · 0$/ }).click();
  for (const title of names)
    await page
      .getByRole("checkbox", { name: "Select " + title, exact: true })
      .click();
  await page.keyboard.press("Escape");
  await click("Keep editing");
  assert.equal(
    await dialog.getByRole("checkbox", { checked: true }).count(),
    3,
  );
  await click("Add chats (6)");
  await inputs.nth(5).waitFor();
  assert.equal(await inputs.count(), 6);

  stage = "inspecting a workspace file without opening a workspace tab";
  await inputs.first().focus();
  await click("Files");
  const filesDock = page.getByTestId("mhc-files");
  await filesDock.waitFor();
  await filesDock.getByRole("button", { name: "Preview file page.html", exact: true }).click();
  const filePreview = page.getByTestId("mhc-files-text");
  await filePreview.filter({ hasText: "<h1>Sample page Studio</h1>" }).waitFor();
  assert.equal(await filePreview.getAttribute("data-language"), "markup");
  if (filesPair) {
    const gitEnv = {
      ...process.env,
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.invalid",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.invalid",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_TERMINAL_PROMPT: "0",
    };
    await writeFile(path.join(left.work, "main.cpp"), "int rate = 10;\n");
    await exec("git", ["init", "-b", "main"], { cwd: left.work, env: gitEnv });
    await exec("git", ["add", "."], { cwd: left.work, env: gitEnv });
    await exec("git", ["commit", "-m", "init"], { cwd: left.work, env: gitEnv });
    await writeFile(path.join(left.work, "main.cpp"), "int rate = 30;\n");
    try {
      await filesDock.getByRole("button", { name: "Changes", exact: true }).click();
      await filesDock.getByTestId("mhc-changes-branch").filter({ hasText: "main" }).waitFor();
      await filesDock.getByRole("button", { name: "Inspect diff main.cpp", exact: true }).click();
      const diffPreview = filesDock.getByTestId("mhc-changes-diff");
      await diffPreview.filter({ hasText: "+int rate = 30;" }).waitFor();
      assert.ok((await diffPreview.locator('[data-line-tone="add"]').count()) >= 1);
    } finally {
      await rm(path.join(left.work, ".git"), { recursive: true, force: true });
    }
  }
  await inputs.nth(4).focus();
  if (filesPair) {
    await filesDock.getByRole("button", { name: "Changes", exact: true }).click();
    await filesDock.getByTestId("mhc-changes-error").filter({ hasText: "Not a Git repository." }).waitFor();
    await filesDock.getByRole("button", { name: "Files", exact: true }).click();
    await filesDock.getByRole("button", { name: "Preview file page.html", exact: true }).click();
    await filePreview.filter({ hasText: "<h1>Sample page Lab</h1>" }).waitFor();
    await inputs.first().focus();
    await filesDock.getByRole("button", { name: "Preview file page.html", exact: true }).click();
    await filePreview.filter({ hasText: "<h1>Sample page Studio</h1>" }).waitFor();
    await click("Close files");
    stage = "returning through the sidebar after a chat on another host";
    const original = page.url();
    const visibleInputs = page.locator("[data-compact-input]:visible");
    await visibleInputs.first().fill("Keep the first draft");
    await visibleInputs.nth(3).fill("Keep the second draft");
    for (const workspace of ["Lab-sample", "Studio-sample", "Lab-sample"]) {
      await page.getByText(workspace, { exact: true }).nth(1).click();
      await visibleInputs.first().waitFor({ state: "hidden" });
      await page.waitForFunction(() => document.title !== "Multi-Host Chat");
      await click("Multi-Host Chat");
      await visibleInputs.nth(5).waitFor();
      await page.waitForFunction(() => document.title === "Multi-Host Chat");
      assert.deepEqual(
        await visibleInputs.evaluateAll((nodes) => nodes.map((node) => node.value)),
        ["Keep the first draft", "", "", "Keep the second draft", "", ""],
      );
      assert.equal(page.url() === original, true, "Return to the same installation");
    }
    // Both hosts use the same agent IDs. Compare whole panel keys, which name
    // the host, so a composer restored on the twin card fails here.
    const cards = page.locator("[data-panel-key]:visible");
    const keyOf = (locator) =>
      locator.evaluate(
        (node) => node.closest("[data-panel-key]").dataset.panelKey,
      );
    const remote = await keyOf(cards.nth(3));
    assert.notEqual(remote, await keyOf(cards.first()));
    // A chat on the other host covers the board. One on this host replaces it.
    const returnFrom = async (workspace) => {
      await page.getByText(workspace, { exact: true }).nth(1).click();
      await cards.first().waitFor({ state: "hidden" });
      await click("Multi-Host Chat");
      await cards.first().waitFor();
      assert.equal(page.url() === original, true, "Return to the same installation");
    };
    const inCard = (name) =>
      cards.nth(3).getByRole("button", { name, exact: true });
    const toggleAutoHide = async () => {
      await click("Board settings");
      await click("Auto-hide compact input");
      // Saving the preference closes the sheet.
      await button("Auto-hide compact input").waitFor({ state: "hidden" });
    };
    const awayAndBack = ["Lab-sample", "Studio-sample"];

    stage = "returning to an auto-hidden composer on the other host";
    await toggleAutoHide();
    // Select the twin on this host first, so the remote choice is a new one.
    await cards
      .first()
      .getByRole("button", { name: "Write", exact: true })
      .click();
    await inCard("Write").click();
    for (const workspace of awayAndBack) {
      await returnFrom(workspace);
      await visibleInputs.first().waitFor();
      assert.equal(await visibleInputs.count(), 1);
      assert.equal(await keyOf(visibleInputs), remote);
      assert.equal(await visibleInputs.inputValue(), "Keep the second draft");
    }
    await toggleAutoHide();
    await visibleInputs.nth(5).waitFor();

    stage = "returning to a native composer on the other host";
    await click("Focus");
    await inCard("Write").click();
    // Older apps use a textarea here, newer ones an editable element.
    const native = cards.getByRole("textbox");
    const nativeText = () =>
      native.evaluate((node) => (node.value ?? node.innerText).trim());
    await native.first().waitFor();
    assert.equal(await keyOf(native), remote);
    await native.fill("Keep the native draft");
    for (const workspace of awayAndBack) {
      await returnFrom(workspace);
      await native.first().waitFor();
      assert.equal(await native.count(), 1);
      assert.equal(await keyOf(native), remote);
      await inCard("Read").waitFor();
      assert.equal(await nativeText(), "Keep the native draft");
    }
    await native.fill("");
    await inCard("Read").click();
    await native.first().waitFor({ state: "hidden" });
    await click("Compact");
    await visibleInputs.nth(5).waitFor();

    stage = "returning to an expanded chat on the other host";
    await inCard("Expand").click();
    for (const workspace of [null, ...awayAndBack]) {
      if (workspace) await returnFrom(workspace);
      await cards
        .getByRole("button", { name: "Restore", exact: true })
        .waitFor();
      assert.equal(await cards.count(), 1);
      assert.equal(await keyOf(cards), remote);
    }
    await click("Restore");
    await visibleInputs.nth(5).waitFor();
    // Moving through the modes must not mix native and Compact drafts.
    assert.deepEqual(
      await visibleInputs.evaluateAll((nodes) => nodes.map((node) => node.value)),
      ["Keep the first draft", "", "", "Keep the second draft", "", ""],
    );
    assert.ok(
      (await Promise.all([...left.agents, ...right.agents].map(messages))).every(
        (items) => items.length === 0,
      ),
      "Returning must not send a message",
    );
    stage = "opening a terminal on the selected remote chat";
    if (process.env.MHC_TERMINAL === "1") {
      const list = async host => (await host.api.terminals.list({cwd:host.work})).entries;
      const initial = await list(left);
      const other = await list(right);
      await visibleInputs.nth(3).focus();
      await click("Terminal");
      assert.equal((await list(right)).length, other.length);
      await click("New terminal");
      await visibleInputs.first().waitFor({state:"hidden",timeout:24000});
      const created = (await list(right)).filter(t => !other.some(old=>old.id===t.id));
      assert.equal(created.length,1);
      assert.equal(created[0].cwd,right.work);
      assert.equal((await list(left)).length,initial.length);
      await click("Multi-Host Chat");
      await visibleInputs.nth(5).waitFor();
      assert.equal(await visibleInputs.nth(3).inputValue(),"Keep the second draft");
      await visibleInputs.nth(3).focus();
      await click("Terminal");
      await click(created[0].name);
      await visibleInputs.first().waitFor({state:"hidden"});
      assert.equal((await list(right)).length,other.length+1);
      await click("Multi-Host Chat");
      await visibleInputs.nth(5).waitFor();
    }
    stage = "browsing files in the compact sheet";
    await visibleInputs.first().focus();
    await page.setViewportSize({ width: 390, height: 844 });
    await button("Next").waitFor();
    await click("Files");
    await click("Preview file page.html");
    await filePreview.filter({ hasText: "Sample page Studio" }).waitFor();
    assert.ok(await filePreview.evaluate(el => el.clientWidth > 200 && el.getBoundingClientRect().right <= innerWidth));
    await click("Close files");
    await button("Next").waitFor();
    assert.equal(errors.length, 0);
    return;
  }
  // The other daemon has the same agent IDs but no file service.
  await page.getByTestId("mhc-files-error").waitFor();
  assert.equal(await filePreview.count(), 0);
  await click("Close files");
  assert.equal(await inputs.count(), 6);
  await inputs.first().focus();

  stage = "reviewing a sequential handoff";
  await click("Board tasks");
  for (const i of [0, 4, 2])
    await dialog
      .getByRole("button", { name: /^Select .* on / })
      .nth(i)
      .click();
  await click("Pipeline");
  await click("Visual");
  await field("Pipeline context").fill("Check focus behavior in this sample.");
  await click("Review pipeline");
  await page.getByTestId("reply-link-1-2").waitFor();
  await page.getByTestId("reply-link-2-3").waitFor();
  const agents = [...left.agents, ...right.agents];
  const history = () => Promise.all(agents.map(messages));
  assert.ok((await history()).every((items) => items.length === 0));
  await click("Start pipeline");
  await button("Compare stage replies").waitFor({ timeout: 60000 });
  const items = await history();
  assert.deepEqual(
    items.map((list) => list.length),
    [1, 0, 1, 0, 1, 0],
  );
  assert.ok(items[4][0].text.includes("> Studio checked Interface."));
  assert.ok(items[2][0].text.includes("> Lab checked Review."));
  await click("Compare stage replies");
  const replies = [
    "Studio checked Interface.",
    "Lab checked Review.",
    "Studio checked Accessibility.",
  ];
  for (const reply of replies)
    await dialog.getByText(reply).first().waitFor();

  stage = "rendering the print preview";
  // Let Chromium print normally. Capture the real iframe content before cleanup.
  await page.evaluate(() => {
    const append = document.body.appendChild.bind(document.body);
    document.body.appendChild = (node) => {
      const result = append(node);
      if (node.tagName === "IFRAME") {
        document.body.appendChild = append;
        node.contentWindow.addEventListener(
          "beforeprint",
          () => {
            window.preview = {
              text: node.contentDocument.body.innerText,
              html: node.contentDocument.documentElement.outerHTML,
            };
          },
          { once: true },
        );
      }
      return result;
    };
  });
  await click("Print / PDF");
  await page.waitForFunction(() => !!window.preview);
  const preview = await page.evaluate(() => window.preview);
  assert.ok(replies.every((reply) => preview.text.includes(reply)));
  const print = await browser.newPage();
  await print.setContent(preview.html);
  assert.equal(
    (await print.pdf({ format: "A4" })).subarray(0, 4).toString(),
    "%PDF",
  );
  await print.close();
  await click("Close");

  stage = "uploading a sample image";
  const chooser = page.waitForEvent("filechooser");
  await page
    .getByRole("button", { name: /^Attach image to / })
    .first()
    .click();
  await (
    await chooser
  ).setFiles({
    name: "sample.png",
    mimeType: "image/png",
    buffer: await readFile("assets/icon.png"),
  });
  await page.locator("img[alt='Pasted image']").waitFor();
  await inputs.first().fill("Inspect the sample image");
  await inputs.first().press("Enter");
  await page.waitForFunction(
    () => document.querySelector("[data-compact-input]")?.value === "",
  );
  await left.agents[0].waitForFinish(20000);
  const sent = await history();
  assert.deepEqual(
    sent.map((list) => list.length),
    [2, 0, 1, 0, 1, 0],
  );
  assert.equal(
    sent[0].find((item) => item.text === "Inspect the sample image")
      ?.images?.[0]?.mimeType,
    "image/png",
  );

  stage = "restoring the original host and drafts";
  await inputs.first().fill("First draft");
  await inputs.nth(3).fill("Second draft");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Page.setWebLifecycleState", { state: "frozen" });
  await right.stop();
  await cdp.send("Page.setWebLifecycleState", { state: "active" });
  await cdp.detach();
  await page.waitForFunction(
    () => document.querySelectorAll("[data-compact-input]").length === 3,
  );
  assert.equal(await inputs.first().inputValue(), "First draft");
  await right.start();
  await page.waitForFunction(
    () => document.querySelectorAll("[data-compact-input]").length === 6,
    null,
    { timeout: 60000 },
  );
  assert.deepEqual(
    await inputs.evaluateAll((nodes) => nodes.map((node) => node.value)),
    ["First draft", "", "", "Second draft", "", ""],
  );
  stage = "returning from a file opened in a chat";
  for (const [index, method] of [
    [0, "button"],
    [4, "shortcut"],
  ]) {
    const card = page.locator("[data-panel-key]").nth(index);
    // Forwarded prompts quote the link as plain text. The reply comes last.
    await card.getByText("page.html", { exact: true }).last().click();
    await inputs.first().waitFor({ state: "detached" });
    const back = button("Back to board");
    if (method === "button") await back.click();
    else {
      // Paseo limits header buttons to the plugin's own host.
      assert.equal(await back.count(), 0);
      await page.keyboard.press("Control+Shift+H");
    }
    await inputs.nth(5).waitFor();
    await page.waitForFunction(() => document.title === "Multi-Host Chat");
    assert.deepEqual(
      await inputs.evaluateAll((nodes) => nodes.map((node) => node.value)),
      ["First draft", "", "", "Second draft", "", ""],
    );
  }
  stage = "changing language inside a compact bottom sheet";
  await page.setViewportSize({ width: 390, height: 844 });
  await button("Next").waitFor();
  const draft = await inputs.first().inputValue();
  await click("Next");
  await click("Previous");
  assert.equal(await inputs.first().inputValue(), draft);
  await click("Board settings");
  await click("Türkçe");
  await text("Yerel kurtarma").waitFor();
  await click("简体中文");
  await text("本地恢复").waitFor();
  await click("关闭");
  await button("看板设置").waitFor();
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    true,
  );
  await page.reload();
  await button("看板设置").waitFor({ timeout: 30000 });

  stage = "returning from a chat outside the open board";
  await page.setViewportSize({ width: 1500, height: 950 });
  await click("看板设置");
  await click("English");
  await click("Close");
  await inputs.nth(5).waitFor();
  await click("New board");
  await field("New board name").fill("Empty");
  await click("Create board");
  await inputs.first().waitFor({ state: "detached" });
  await page.getByText("sample", { exact: true }).nth(1).click();
  await click("Back to board");
  await button("Edit layout").waitFor();
  await page.keyboard.press("Alt+Shift+Digit1");
  await inputs.nth(5).waitFor();
  assert.equal(errors.length, 0);
}

try {
  await exercise();
  console.log("Bundled Paseo web app passed on " + version + ".");
} catch (error) {
  if (process.env.MHC_DEBUG) console.error(error);
  // Browser errors can contain host labels, paths and generated session IDs.
  console.error("Paseo web app failed while " + stage + ".");
  process.exitCode = 1;
} finally {
  for (const stop of stops.reverse()) await stop().catch(() => {});
  // Optional provider probes can still be closing files under the isolated home.
  await rm(temp, {
    recursive: true,
    force: true,
    maxRetries: 8,
    retryDelay: 150,
  });
}
