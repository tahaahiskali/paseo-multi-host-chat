// POSIX integration check for the actual Paseo SDK and two isolated daemons.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { createHostClient } from "@getpaseo/client/node";
import { createPaseoApi } from "@getpaseo/client";
import {
  prepareBatch,
  sendBatch,
  replies,
} from "../../client/collaboration.ts";
import { panelKey } from "../../client/layout.ts";
import { withBoardPage } from "../browser/board-page.mjs";
import { deliver } from "../../client/delivery.ts";
import { compactBehavior, DraftStore } from "../../client/drafts.ts";
import { PromptHistoryStore } from "../../client/history.ts";
import { interruptAgent, withdrawQueuedMessage } from "../../client/queue.ts";

const exec = promisify(execFile);
const cliVersion = (await exec("paseo", ["--version"])).stdout.trim();
if (process.env.EXPECTED_PASEO_VERSION)
  assert.equal(cliVersion, process.env.EXPECTED_PASEO_VERSION);
const root = await mkdtemp(path.join(os.tmpdir(), "mhc-"));
const stops = [];
const clients = [];
const duplicateAgentId = randomUUID();

async function start(name) {
  const home = path.join(root, name);
  await mkdir(home);
  const socket = path.join(home, "daemon.sock");
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    PASEO_HOME: home,
    PASEO_LISTEN: socket,
    PASEO_RELAY_ENABLED: "false",
    PASEO_NODE_ENV: "development",
  };
  await writeFile(
    path.join(home, "config.json"),
    JSON.stringify({
      version: 1,
      pluginsEnabled: true,
      daemon: { listen: socket, relay: { enabled: false } },
    }),
    { mode: 0o600 },
  );
  const proc = spawn("paseo", ["daemon", "run", "--home", home], {
    env,
    detached: true,
    stdio: "ignore",
  });
  const closed = once(proc, "close");
  stops.push(async () => {
    if (proc.exitCode !== null || proc.signalCode) return;
    process.kill(-proc.pid, "SIGTERM");
    for (let n = 0; n < 50 && proc.exitCode === null && !proc.signalCode; n++)
      await delay(100);
    if (proc.exitCode === null && !proc.signalCode)
      process.kill(-proc.pid, "SIGKILL");
    await closed;
  });
  let ready = false;
  for (let n = 0; n < 60; n++) {
    if (proc.exitCode !== null)
      throw Error("Isolated daemon exited during startup");
    if (
      await stat(socket).then(
        (s) => s.isSocket(),
        () => false,
      )
    ) {
      const status = await exec("paseo", ["status", "--json"], {
        env,
        timeout: 3000,
      }).catch(() => null);
      ready = status && JSON.parse(status.stdout).localDaemon === "running";
      if (ready) break;
    }
    await delay(250);
  }
  assert.ok(ready, "Test daemon did not become ready");
  // Paseo 0.22 uses its private socket instead of a credential file.
  const credential = await readFile(path.join(home, "local-credential"), "utf8")
    .then((value) => value.trim())
    .catch((error) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
  const connection = createHostClient("unix://" + socket, {
    clientId: randomUUID(),
    clientType: "cli",
    appVersion: "0.20.3",
    ...(credential ? { localCredential: () => credential } : {}),
    connectTimeoutMs: 8000,
    reconnect: { enabled: false },
  });
  clients.push(connection);
  await connection.connect();
  const api = createPaseoApi(connection);
  const agent = await api.agents.create({
    agentId: duplicateAgentId,
    cwd: path.join(root, "workspace"),
    config: {
      provider: "mock/five-minute-stream",
      options: { mockAssistantResponse: "Acknowledged." },
    },
    title: "Board sample",
  });
  assert.equal(agent.id, duplicateAgentId);
  return { api, agent, env, connection };
}
try {
  await mkdir(path.join(root, "workspace"));
  const left = await start("left");
  const right = await start("right");
  const pack = JSON.parse(
    (
      await exec("npm", [
        "pack",
        "--ignore-scripts",
        "--json",
        "--pack-destination",
        root,
      ])
    ).stdout,
  )[0];
  const unpack = path.join(root, "install");
  await mkdir(unpack);
  await exec("tar", ["-xzf", path.join(root, pack.filename), "-C", unpack]);
  await exec(
    "paseo",
    ["plugin", "add", path.join(unpack, "package"), "--json"],
    { env: left.env, timeout: 40000 },
  );
  const list = JSON.parse(
    (await exec("paseo", ["plugin", "ls", "--json"], { env: left.env })).stdout,
  );
  assert.ok(
    list.some(
      (p) => p.id === "multi-host-chat" && p.status === "running" && p.enabled,
    ),
  );
  const plugin = (await left.connection.getPluginCatalog()).find(
    (entry) => entry.id === "multi-host-chat",
  );
  assert.ok(
    plugin?.clientBundle,
    "The installed daemon must serve the client bundle",
  );

  const cwd = path.join(root, "workspace");
  await writeFile(path.join(cwd, "readme.txt"), "Isolated preview");
  const inspect = (args) => left.connection.invokePluginRpc(
    "multi-host-chat", "files.inspect",
    { agentId: duplicateAgentId, cwd, path: "", action: "list", hidden: false, ...args },
  );
  const listing = await inspect({});
  assert.equal(listing.kind, "directory");
  assert.ok(listing.entries.some(e => e.name === "readme.txt"));
  assert.equal((await inspect({ action: "read", path: "readme.txt" })).text, "Isolated preview");
  assert.equal((await inspect({ cwd: root })).kind, "error");
  console.log("Installed read-only file service passed.");

  const marker = "Sample turn " + randomUUID();
  const hosts = new Map([
    ["studio", right],
    ["lab", left],
  ]);
  const receipts = [];
  await withBoardPage(async (page, url) => {
    await page.addInitScript((id) => {
      window.pairedSessionId = id;
    }, duplicateAgentId);
    await page.exposeFunction(
      "sendViaTestHost",
      async ({ hostId, agentId, text, options }) => {
        const host = hosts.get(hostId);
        assert.ok(host, "Unknown test host");
        assert.equal(agentId, duplicateAgentId);
        await host.api.agents.ref(agentId).send(text, options);
        receipts.push({
          id: options.messageId,
          mode: options.activeTurnBehavior,
        });
        if (receipts.length === 1)
          throw Error("Receipt lost after host accepted message");
      },
    );
    await page.goto(url);
    await page.evaluate((id) => {
      window.fixture.setTimelinePrompts("studio", id, ["Prior task"]);
      window.fixture.resetPanels(2);
    }, duplicateAgentId);
    const field = page.getByRole("textbox", {
      name: "Compact message: Session 0 on Studio",
    });
    await field.fill(marker);
    await field.press("Control+Enter");
    await page.getByText(/Delivery unconfirmed/).waitFor();
    assert.equal(await field.inputValue(), marker);
    await right.agent.waitForFinish(20000);
    await field.focus();
    await field.press("ArrowUp");
    assert.equal(await field.inputValue(), "Prior task");
    await field.press("ArrowDown");
    assert.equal(await field.inputValue(), marker);
    await page.getByText(/Delivery unconfirmed/).waitFor();
    await field.press("Enter");
    await page.waitForFunction(
      () =>
        document.querySelector('textarea[aria-label$="on Studio"]').value ===
        "",
    );
    assert.equal(receipts.length, 2);
    assert.deepEqual(receipts[0], receipts[1]);
    assert.equal(receipts[1].mode, "queue");
    await right.agent.waitForFinish(20000);
  });
  const count = async (agent) => {
    const history = await agent.timeline.refetch({
      direction: "tail",
      limit: 40,
    });
    assert.equal(history.error, null);
    return history.entries.filter(
      ({ item }) => item.type === "user_message" && item.text.includes(marker),
    ).length;
  };
  assert.equal(
    await count(right.agent),
    1,
    "An identical retry must have a single user message on the destination",
  );
  assert.equal(
    await count(left.agent),
    0,
    "Matching session on the other host must remain untouched",
  );
  // The same session UUID is valid on both hosts. An offline target must
  // remain untouched until the user explicitly retries that target alone.
  const batch = prepareBatch(
    ["studio", "lab"].map((hostId) => ({
      hostId,
      host: hostId,
      agentId: duplicateAgentId,
      title: "Same chat",
    })),
    "Two destinations " + randomUUID(),
    "queue",
  );
  const connectHost = (id) => hosts.get(id).api;
  const outcomes = new Map();
  const observe = (key, status) => outcomes.set(key, status);
  const online = new Set([panelKey(batch.targets[0])]);
  await sendBatch(connectHost, batch, online, observe);
  await right.agent.waitForFinish(20000);
  const countBatch = async (agent) =>
    (
      await agent.timeline.refetch({ direction: "tail", limit: 60 })
    ).entries.filter(
      (e) => e.item.type === "user_message" && e.item.text.includes(batch.text),
    ).length;
  assert.equal(await countBatch(right.agent), 1);
  assert.equal(await countBatch(left.agent), 0);
  const remaining = batch.targets.filter(
    (t) => outcomes.get(panelKey(t)) === "Offline",
  );
  assert.equal(remaining.length, 1);
  online.add(panelKey(remaining[0]));
  await sendBatch(
    connectHost,
    { ...batch, targets: remaining },
    online,
    observe,
  );
  await left.agent.waitForFinish(20000);
  assert.equal(await countBatch(right.agent), 1);
  assert.equal(await countBatch(left.agent), 1);
  for (const target of batch.targets) {
    const history = await connectHost(target.hostId)
      .agents.ref(target.agentId)
      .timeline.refetch({ direction: "tail", limit: 60 });
    assert.equal(
      replies(history.entries, target.messageId).length,
      1,
      "Expected one reply for the matching send on each host",
    );
  }
  const { preparePlan, runPlan } = await import("../../client/pipeline.ts");
  const plan = preparePlan(
    batch.targets,
    "Opaque test context",
    ["First step", "Check response"],
    [-1, 0],
  );
  const chain = await runPlan(
    plan,
    connectHost,
    AbortSignal.timeout(35000),
    () => {},
    200,
  );
  assert.deepEqual(chain, ["Acknowledged.", "Acknowledged."]);
  const finalPage = await left.agent.timeline.refetch({
    direction: "tail",
    limit: 50,
  });
  const handed = finalPage.entries.find(
    ({ item }) =>
      item.type === "user_message" && item.text.includes("Check response"),
  );
  assert.ok(handed.item.text.includes("> Acknowledged."));
  console.log("Sequential handoff across matching IDs passed.");
  // Verify compact image sends persist user_message.images on the real daemon timeline
  // via queued delivery rather than direct steer.
  const imageMarker = "Image turn " + randomUUID();
  const samplePngB64 =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/WnkAAAAASUVORK5CYII=";
  await right.agent.send(imageMarker, {
    messageId: randomUUID(),
    activeTurnBehavior: compactBehavior(false, true),
    images: [{ data: samplePngB64, mimeType: "image/png" }],
  });
  await right.agent.waitForFinish(20000);
  const imageTimeline = await right.agent.timeline.refetch({
    direction: "tail",
    limit: 40,
  });
  assert.equal(imageTimeline.error, null);
  const imageMsg = imageTimeline.entries.find(
    ({ item }) =>
      item.type === "user_message" && item.text.includes(imageMarker),
  );
  assert.ok(
    imageMsg,
    "Image-bearing user message must appear in daemon timeline",
  );
  assert.equal(
    imageMsg.item.images?.length,
    1,
    "Inline compact image must be persisted in user_message.images so Paseo renders it in chat bubbles",
  );
  assert.equal(imageMsg.item.images[0].mimeType, "image/png");
  assert.match(imageMsg.item.images[0].id, /^upload_/);
  // Verify prompt history hydration and running-turn interrupt against the real daemon.
  const historyStore = new PromptHistoryStore();
  const hydrated = await historyStore.hydrate(
    `studio/${duplicateAgentId}`,
    () => right.api,
    "studio",
    duplicateAgentId,
  );
  assert.ok(
    hydrated.some((text) => text.includes(marker)),
    "PromptHistoryStore must hydrate real user messages from daemon timeline",
  );
  const streaming = await right.api.agents.create({
    cwd: path.join(root, "workspace"),
    config: { provider: "mock/five-minute-stream" },
    title: "Interrupt probe",
  });
  await streaming.send("Long running turn", { messageId: randomUUID() });
  let running = false;
  for (let i = 0; i < 30; i++) {
    const snap = (await streaming.refresh())?.agent;
    if (snap?.status === "running") {
      running = true;
      break;
    }
    await delay(100);
  }
  assert.equal(running, true, "Streaming probe must reach running state");
  const imageId = randomUUID();
  await streaming.send("Queued image", {
    messageId: imageId,
    activeTurnBehavior: "queue",
    images: [{ data: samplePngB64, mimeType: "image/png" }],
  });
  const queued = (await streaming.queue.list()).items.find(
    (item) => item.text === "Queued image",
  );
  assert.equal(queued?.attachments?.length, 1);
  const store = new DraftStore();
  const connect = () => right.api;
  await store.restoreQueued("chat", async () => {
    const result = await withdrawQueuedMessage(
      connect,
      "host",
      streaming.id,
      queued.id,
    );
    assert.equal(result.withdrawn, true);
    return { text: result.text, attachments: result.attachments };
  });
  assert.deepEqual(store.get("chat").attachments, queued.attachments);
  await store.send("chat", "queue", (draft, attempt) =>
    deliver(connect, { hostId: "host", id: streaming.id }, draft, attempt),
  );
  assert.equal(store.get("chat").error, undefined);
  const restored = (await streaming.queue.list()).items.find(
    (item) => item.text === "Queued image",
  );
  assert.equal(restored?.attachments?.[0]?.id, queued.attachments[0].id);
  const interrupted = await interruptAgent(
    () => right.api,
    "studio",
    streaming.id,
  );
  assert.ok(interrupted.method === "cancel" || interrupted.method === "reload");
  const afterInterrupt = (await streaming.refresh())?.agent;
  assert.equal(
    afterInterrupt?.status,
    "idle",
    "Interrupting a running turn must transition the daemon agent back to idle",
  );
  const queueAfter = await streaming.queue.list();
  assert.equal(queueAfter.held, true);
  assert.equal(queueAfter.items.length, 1);
  console.log(
    "Packed client bundle served. Lost-receipt retry through history, attachment restoration, and live turn interrupt passed across two isolated daemons.",
  );
} finally {
  for (const client of clients) await client.close().catch(() => {});
  for (const stop of stops.reverse()) await stop();
  await rm(root, { recursive: true, force: true });
}
