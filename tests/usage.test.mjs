import { test } from "node:test";
import assert from "node:assert/strict";
import {
  baseProviderId,
  findProviderUsage,
  formatBalance,
  formatResetCountdown,
  normalizeProviderUsage,
  sanitizeProviderName,
  selectPrimaryWindow,
  summarizeHostsUsage,
  UsageStore,
} from "../client/usage.ts";

test("sanitizeProviderName strips account email addresses without losing provider label", () => {
  assert.equal(
    sanitizeProviderName("claude", "Claude (alice@example.com)"),
    "Claude",
  );
  assert.equal(
    sanitizeProviderName("codex", "Codex bob.smith@corp.org"),
    "Codex",
  );
  assert.equal(
    sanitizeProviderName("antigravity", "Antigravity"),
    "Antigravity",
  );
  assert.equal(
    sanitizeProviderName("custom", "only@example.com"),
    "Custom",
  );
});

test("window normalization selects the tightest summary window and derives remainingPct", () => {
  const provider = normalizeProviderUsage({
    providerId: "antigravity",
    displayName: "Antigravity",
    status: "available",
    planLabel: null,
    windows: [
      {
        id: "gemini-weekly",
        label: "Gemini · Weekly",
        shortLabel: "Gemini wk",
        summary: true,
        usedPct: 2.7,
        remainingPct: 97.3,
        tone: "ok",
      },
      {
        id: "3p-weekly",
        label: "Claude and GPT · Weekly",
        shortLabel: "3P wk",
        summary: true,
        usedPct: 86,
        tone: "warning",
      },
      {
        id: "3p-5h",
        label: "5h",
        usedPct: 95,
        summary: false,
      },
    ],
  });
  assert.equal(provider.primary?.id, "3p-weekly");
  assert.equal(provider.primary?.remainingPct, 14);
  assert.equal(provider.primary?.tone, "warning");
  assert.equal(selectPrimaryWindow([]), null);
});

test("baseProviderId and findProviderUsage match qualified provider/model strings", () => {
  assert.equal(baseProviderId("antigravity/gemini-4-neon"), "antigravity");
  const entry = normalizeProviderUsage({
    providerId: "codex",
    displayName: "Codex (user@example.com)",
    status: "available",
    planLabel: "pro",
    windows: [{ id: "weekly", label: "Weekly", shortLabel: "wk", usedPct: 85 }],
  });
  const state = {
    status: "ready",
    loading: false,
    fetchedAt: "2026-12-11T00:00:00Z",
    lastAttemptMs: 1,
    nextRefreshMs: 2,
    providers: [entry],
    error: null,
  };
  const found = findProviderUsage(state, "codex/gpt-6.2-astra");
  assert.equal(found?.name, "Codex");
  assert.equal(found?.primary?.remainingPct, 15);
  assert.equal(found?.primary?.tone, "danger");
});

test("formatResetCountdown and formatBalance produce concise human labels", () => {
  const now = Date.parse("2026-12-11T10:00:00Z");
  assert.equal(formatResetCountdown("2026-12-11T09:59:00Z", now), null);
  assert.equal(formatResetCountdown("2026-12-11T10:00:30Z", now), "<1m");
  assert.equal(formatResetCountdown("2026-12-11T10:42:00Z", now), "42m");
  assert.equal(formatResetCountdown("2026-12-11T13:15:00Z", now), "3h 15m");
  assert.equal(formatResetCountdown("2026-12-14T14:00:00Z", now), "3d 4h");
  assert.equal(
    formatBalance({
      id: "cr",
      label: "Extra",
      shortLabel: "cr",
      remaining: 12.5,
      used: null,
      limit: 20,
      unit: "usd",
      tone: "ok",
    }),
    "$12.50 / $20.00",
  );
});

test("UsageStore isolates per-host notifications, deduplicates in-flight calls and preserves stale data on error", async () => {
  const store = new UsageStore(60_000);
  let hostANotifications = 0;
  let hostBNotifications = 0;
  store.subscribeHost("host-a", () => {
    hostANotifications += 1;
  });
  store.subscribeHost("host-b", () => {
    hostBNotifications += 1;
  });

  let callsA = 0;
  let releaseA;
  const connect = (hostId) => {
    if (hostId === "unsupported") return {};
    if (hostId === "host-a") {
      return {
        providers: {
          listUsage: () => {
            callsA += 1;
            return new Promise((resolve) => {
              releaseA = () =>
                resolve({
                  fetchedAt: "2026-12-11T10:00:00Z",
                  providers: [
                    {
                      providerId: "claude",
                      displayName: "Claude (private@example.com)",
                      status: "available",
                      planLabel: "Max 20x",
                      windows: [
                        {
                          id: "weekly",
                          label: "Weekly",
                          shortLabel: "wk",
                          summary: true,
                          remainingPct: 62,
                          tone: "ok",
                        },
                      ],
                    },
                  ],
                });
            });
          },
        },
      };
    }
    return {
      providers: {
        listUsage: async () => ({
          fetchedAt: "2026-12-11T10:00:00Z",
          providers: [
            {
              providerId: "codex",
              displayName: "Codex",
              status: "available",
              windows: [
                {
                  id: "weekly",
                  label: "Weekly",
                  shortLabel: "wk",
                  summary: true,
                  remainingPct: 12,
                  tone: "danger",
                },
              ],
            },
          ],
        }),
      },
    };
  };

  const p1 = store.refreshHost("host-a", connect, { now: 1000 });
  const p2 = store.refreshHost("host-a", connect, { now: 1005 });
  assert.equal(callsA, 1);
  releaseA();
  await Promise.all([p1, p2]);
  assert.equal(hostBNotifications, 0);
  assert.equal(store.getHost("host-a").providers[0].name, "Claude");

  // Cooldown prevents redundant fetch without force.
  await store.refreshHost("host-a", connect, { now: 2000 });
  assert.equal(callsA, 1);

  // Forced refresh failure preserves previously loaded providers.
  await store.refreshHost(
    "host-a",
    () => ({
      providers: {
        listUsage: async () => {
          throw new Error("Host temporarily unreachable");
        },
      },
    }),
    { force: true, now: 3000 },
  );
  assert.equal(store.getHost("host-a").status, "ready");
  assert.equal(store.getHost("host-a").providers.length, 1);
  assert.match(store.getHost("host-a").error ?? "", /unreachable/);

  // Unsupported host marks cleanly without throwing.
  await store.refreshHost("unsupported", connect, { now: 1000 });
  assert.equal(store.getHost("unsupported").status, "unsupported");

  // Aggregate summary across hosts picks worst tone and lowest remaining %.
  await store.refreshHost("host-b", connect, { now: 1000 });
  const summary = summarizeHostsUsage([
    store.getHost("host-a"),
    store.getHost("host-b"),
  ]);
  assert.equal(summary.remainingPct, 12);
  assert.equal(summary.tone, "danger");
  assert.equal(summary.availableCount, 2);

  // Disposed store ignores late updates.
  const before = hostANotifications;
  store.dispose();
  await store.refreshHost("host-a", connect, { force: true, now: 999_999 });
  assert.equal(hostANotifications, before);
});
