// Six-stream multi-host benchmark across two isolated Paseo daemons and Chromium.
// Uses Paseo's built-in synthetic streaming provider (mock/five-minute-stream) to drive
// real WebSocket/Unix-socket timeline streams on 6 concurrent panes while measuring
// typing input-to-next-frame latency, scroll frame times, DOM/JS heap metrics, daemon RSS,
// and parent-driven AgentChat re-renders.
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
import { withBoardPage } from "../browser/board-page.mjs";

const live = process.argv.includes("--live");
const liveModels = live ? (process.env.MHC_LIVE_MODELS ?? "").split(",") : [];
if (live)
  assert.ok(
    liveModels.length === 3 &&
      liveModels.every((x) => /^[a-z0-9-]+\/[^\s,]+$/i.test(x)),
    "Specify three provider/model names",
  );
const exec = promisify(execFile);
const cliVersion = (await exec("paseo", ["--version"])).stdout.trim();

const root = await mkdtemp(path.join(os.tmpdir(), "mhc-bench-"));
const stops = [];
const clients = [];
const unsubs = [];

async function readRssMiB(pid) {
  try {
    const status = await readFile(`/proc/${pid}/status`, "utf8");
    const m = /^VmRSS:\s+(\d+)\s+kB/m.exec(status);
    return m ? Number(m[1]) / 1024 : null;
  } catch {
    return null;
  }
}

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.floor((p / 100) * sorted.length),
  );
  return Number(sorted[idx].toFixed(2));
}

async function startDaemon(name, sessionCount) {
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
      pluginsEnabled: false,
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
      throw Error(`Benchmark daemon ${name} exited during startup`);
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
  assert.ok(ready, `Benchmark daemon ${name} did not become ready`);

  const credential = (
    await readFile(path.join(home, "local-credential"), "utf8")
  ).trim();
  const connection = createHostClient("unix://" + socket, {
    clientId: randomUUID(),
    clientType: "cli",
    appVersion: "0.20.3",
    localCredential: () => credential,
    connectTimeoutMs: 8000,
    reconnect: { enabled: false },
  });
  clients.push(connection);
  await connection.connect();
  const api = createPaseoApi(connection);

  const sessions = [];
  const providers = ["codex", "claude", "antigravity"];
  for (let i = 0; i < sessionCount; i++) {
    const agent = await api.agents.create({
      cwd: path.join(root, "workspace"),
      config: live
        ? { provider: liveModels[i], thinkingOptionId: "low" }
        : {
            provider: "mock/five-minute-stream",
            options: {
              mockAssistantResponse:
                `Streaming output for ${name} pane ${i + 1}: `.repeat(18),
            },
          },
      title: `${name === "studio" ? "Host A" : "Host B"} · Chat ${i + 1}`,
    });
    sessions.push({
      hostId: name,
      id: agent.id,
      title: `${name === "studio" ? "Host A" : "Host B"} · Chat ${i + 1}`,
      provider: live
        ? liveModels[i].split("/")[0]
        : providers[i % providers.length],
      handle: agent,
    });
  }
  return { name, pid: proc.pid, api, sessions, connection };
}

try {
  await mkdir(path.join(root, "workspace"));
  const studio = await startDaemon("studio", 3);
  const lab = await startDaemon("lab", 3);
  const allSessions = [...studio.sessions, ...lab.sessions];
  const markers = allSessions.map(() => randomUUID().slice(0, 8));
  const receivedPerPane = new Map(
    allSessions.map((s) => [`${s.hostId}/${s.id}`, 0]),
  );

  await withBoardPage(async (page, url) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");

    await page.goto(url);
    await page.evaluate(
      (list) => {
        window.fixture.liveStreams = true;
        window.fixture.setCustomAgents(list);
        window.fixture.resetPanels(list.length);
      },
      allSessions.map(({ hostId, id, title, provider }) => ({
        hostId,
        id,
        title,
        provider,
      })),
    );

    await page.waitForFunction(
      (n) => document.querySelectorAll("[data-chat]").length === n,
      allSessions.length,
    );
    // Switch to 3 columns so 6 panes form a clean 3x2 grid.
    await page
      .getByRole("button", { name: "Edit layout", exact: true })
      .click();
    await page.getByRole("button", { name: "3", exact: true }).click();
    await page.getByRole("button", { name: "Done", exact: true }).click();

    // Subscribe to live timeline events from all 6 real daemon sessions.
    let closed = false;
    for (const s of allSessions) {
      const key = `${s.hostId}/${s.id}`;
      const unsub = s.handle.timeline.subscribe((event) => {
        if (closed) return;
        const text =
          event.type === "item" && event.item?.text
            ? event.item.text
            : `[${event.type}] seq=${event.seq ?? ""}`;
        receivedPerPane.set(key, (receivedPerPane.get(key) ?? 0) + 1);
        void page
          .evaluate(
            ({ hostId, id, line }) =>
              window.fixture.pushStreamChunk(hostId, id, line),
            { hostId: s.hostId, id: s.id, line: text },
          )
          .catch(() => {});
      });
      await unsub.ready;
      unsubs.push(unsub);
    }

    // Fire simultaneous streaming turns on all 6 real daemon sessions + seed scrollable lines.
    await Promise.all(
      allSessions.map((s, idx) =>
        s.handle.send(
          live
            ? `Output the marker ${markers[idx]} followed by ten short numbered names of imaginary colors. Plain text only. No tools, files or external actions.`
            : `Benchmark concurrent stream ${idx + 1}`,
          {
            messageId: randomUUID(),
            activeTurnBehavior: "queue",
          },
        ),
      ),
    );

    // Wait for live daemon events across all 6 panes, while also driving realistic streaming bursts
    // so every pane has real scrollable history during typing + scrolling measurements.
    for (let tick = 0; tick < 25; tick++) {
      await page.evaluate(
        ({ list, t }) => {
          for (const s of list) {
            window.fixture.pushStreamChunk(
              s.hostId,
              s.id,
              `[${t}] live stream token chunk for ${s.title} — verifying layout & scroll isolation`,
            );
          }
        },
        {
          list: allSessions.map(({ hostId, id, title }) => ({
            hostId,
            id,
            title,
          })),
          t: tick,
        },
      );
      await delay(40);
    }

    const rendersBefore = await page.evaluate(() => window.fixture.renders);

    // Measure 40 Compact keystrokes input-to-next-frame latency while streaming continues.
    const field = page.getByRole("textbox").first();
    await field.focus();
    const keyLatencies = [];
    const sampleChars = "Benchmark typing under six live streams!";
    for (let i = 0; i < sampleChars.length; i++) {
      const ch = sampleChars[i];
      // Interleave live stream chunk arrivals across all 6 panes while typing.
      if (i % 2 === 0) {
        await page.evaluate(
          ({ list, idx }) => {
            for (const s of list) {
              window.fixture.pushStreamChunk(
                s.hostId,
                s.id,
                `[typing-${idx}] streaming delta on ${s.title}`,
              );
            }
          },
          {
            list: allSessions.map(({ hostId, id, title }) => ({
              hostId,
              id,
              title,
            })),
            idx: i,
          },
        );
      }
      const latency = await page.evaluate(async (char) => {
        const el = document.activeElement;
        const start = performance.now();
        const proto = Object.getOwnPropertyDescriptor(
          HTMLTextAreaElement.prototype,
          "value",
        );
        proto.set.call(el, el.value + char);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        await new Promise((resolve) => requestAnimationFrame(resolve));
        return performance.now() - start;
      }, ch);
      keyLatencies.push(latency);
    }

    // Also trigger a Usage modal open + force refresh during active streaming.
    await page
      .getByRole("button", { name: "Provider usage across hosts" })
      .click();
    await page
      .getByRole("button", { name: "Refresh all", exact: true })
      .click();
    await delay(100);
    const rendersAfter = await page.evaluate(() => window.fixture.renders);
    assert.equal(
      rendersAfter,
      rendersBefore,
      "Typing and Usage refresh under 6 active streams must cause 0 extra AgentChat renders",
    );

    // Close modal via reload-free navigation? Just measure scroll directly on the 6 panes underneath!
    const scrollFrames = await page.evaluate(async () => {
      const scrollers = Array.from(
        document.querySelectorAll("[data-stream-scroll]"),
      );
      const deltas = [];
      let prev = performance.now();
      for (let step = 0; step < 30; step++) {
        for (const box of scrollers) {
          box.scrollTop = (step * 28) % Math.max(1, box.scrollHeight);
        }
        await new Promise((resolve) =>
          requestAnimationFrame((now) => {
            deltas.push(now - prev);
            prev = now;
            resolve();
          }),
        );
      }
      return deltas;
    });

    if (live) {
      const complete = await Promise.all(
        allSessions.map(async (s, i) => {
          const deadline = Date.now() + 90000;
          while (Date.now() < deadline) {
            const { entries } = await s.handle.timeline.refetch({
              direction: "tail",
              limit: 30,
            });
            const texts = entries
              .filter((e) => e.item.type === "assistant_message")
              .map((e) => e.item.text)
              .join(" ");
            assert.ok(
              !markers.some((m, n) => n !== i && texts.includes(m)),
              "Another chat's marker appeared",
            );
            if (texts.includes(markers[i])) return true;
            await delay(1000);
          }
          return false;
        }),
      );
      console.log("Verified reply markers", complete);
      assert.equal(complete.filter(Boolean).length, 6);
    }
    const { metrics } = await cdp.send("Performance.getMetrics");
    const metricMap = Object.fromEntries(metrics.map((m) => [m.name, m.value]));
    closed = true;

    const studioRss = await readRssMiB(studio.pid);
    const labRss = await readRssMiB(lab.pid);
    const daemonEventsTotal = [...receivedPerPane.values()].reduce(
      (sum, n) => sum + n,
      0,
    );
    const activeDaemonPanes = [...receivedPerPane.values()].filter(
      (n) => n > 0,
    ).length;

    const report = {
      scope: `2 isolated Paseo ${cliVersion} daemons, 6 concurrent ${live ? "live" : "mock/five-minute-stream"} sessions, Chromium headless 1600x1000`,
      daemonEvents: {
        activePanes: activeDaemonPanes,
        totalEvents: daemonEventsTotal,
      },
      extraAgentChatRendersDuringTypingAndUsage: rendersAfter - rendersBefore,
      typingInputToNextFrameMs: {
        samples: keyLatencies.length,
        p50: percentile(keyLatencies, 50),
        p95: percentile(keyLatencies, 95),
        max: percentile(keyLatencies, 100),
      },
      scrollFrameTimeMs: {
        samples: scrollFrames.length,
        p50: percentile(scrollFrames, 50),
        p95: percentile(scrollFrames, 95),
        max: percentile(scrollFrames, 100),
        over33ms: scrollFrames.filter((d) => d > 33).length,
        over50ms: scrollFrames.filter((d) => d > 50).length,
      },
      chromiumMetrics: {
        jsHeapUsedMiB: Number(
          ((metricMap.JSHeapUsedSize ?? 0) / (1024 * 1024)).toFixed(2),
        ),
        jsHeapTotalMiB: Number(
          ((metricMap.JSHeapTotalSize ?? 0) / (1024 * 1024)).toFixed(2),
        ),
        domNodes: metricMap.Nodes ?? 0,
        layoutCount: metricMap.LayoutCount ?? 0,
        recalcStyleCount: metricMap.RecalcStyleCount ?? 0,
        taskDurationMs: Number(
          ((metricMap.TaskDuration ?? 0) * 1000).toFixed(1),
        ),
      },
      daemonRssMiB: {
        left: studioRss !== null ? Number(studioRss.toFixed(1)) : null,
        right: labRss !== null ? Number(labRss.toFixed(1)) : null,
      },
    };
    assert.equal(
      activeDaemonPanes,
      6,
      "All 6 isolated daemon sessions must emit live timeline events",
    );
    console.log(JSON.stringify(report, null, 2));
  });
} finally {
  for (const unsub of unsubs) {
    try {
      await unsub();
    } catch {}
  }
  for (const client of clients) await client.close().catch(() => {});
  for (const stop of stops.reverse()) await stop();
  await rm(root, { recursive: true, force: true });
}
