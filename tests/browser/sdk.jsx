// The tests replace only Paseo's host boundary. AgentChat is a stand-in
// that counts renders; delivery and usage calls resolve against an in-process fixture.
import React, { useSyncExternalStore } from "react";
import { ScrollView as NativeScrollView } from "react-native-web";

export const ScrollView = NativeScrollView;
export const defineRpc = (contract) => contract;
export const defineSettings = (options) => options;
let hosts = [
  { serverId: "studio", label: "Studio", status: "online" },
  { serverId: "lab", label: "Lab", status: "online" },
];
const agents = Array.from({ length: 10 }, (_, i) => {
  const host = hosts[i % 2];
  const id =
    i < 2 && window.pairedSessionId
      ? window.pairedSessionId
      : "chat-" + Math.floor(i / 2);
  const ref = {
    kind: "agent",
    hostId: host.serverId,
    id,
    key: JSON.stringify([host.serverId, id]),
  };
  return {
    id,
    workspaceId: "workspace-" + ref.hostId,
    hostId: ref.hostId,
    ref,
    title: "Session " + Math.floor(i / 2),
    provider: i % 2 ? "antigravity" : "codex",
    cwd: "/sample",
    status: i % 3 === 0 ? "running" : "idle",
    background: false,
    parentAgentId: null,
    lastActivityAt: String(i),
  };
});

const darkTheme = {
  colors: {
    foreground: "#ebf1f7",
    foregroundMuted: "#97a8bc",
    accent: "#38bdf8",
    accentForeground: "#10151c",
    surface0: "#10151c",
    surface1: "#171e28",
    surface2: "#212b38",
    border: "#2d3b4d",
    statusSuccess: "#34d399",
    statusWarning: "#f59e0b",
    statusDanger: "#f87171",
  },
};
const lightTheme = {
  colors: {
    foreground: "#111827",
    foregroundMuted: "#4b5b70",
    accent: "#0369a1",
    accentForeground: "#ffffff",
    surface0: "#f4f6f9",
    surface1: "#ffffff",
    surface2: "#e9eef5",
    border: "#d0d9e4",
    statusSuccess: "#059669",
    statusWarning: "#d97706",
    statusDanger: "#dc2626",
  },
};
let activeTheme = darkTheme;
export const theme = darkTheme;

const streamChunks = new Map();
const streamListeners = new Map();
const queueItems = new Map();
const queueListeners = new Map();
const agentListeners = new Set();
const agentUpdateListeners = new Map();
const agentActiveTurns = new Map();
const timelinePrompts = new Map([
  ["studio/chat-0", ["Earlier daemon prompt 1", "Earlier daemon prompt 2"]],
]);
function notifyQueue(key) {
  const state = { held: false, items: [...(queueItems.get(key) ?? [])] };
  queueListeners.get(key)?.forEach((fn) => fn(state));
}
const EMPTY_CHUNKS = Object.freeze([]);
function subscribeStream(key, fn) {
  const set = streamListeners.get(key) ?? new Set();
  set.add(fn);
  streamListeners.set(key, set);
  return () => {
    set.delete(fn);
    if (set.size === 0) streamListeners.delete(key);
  };
}
function getStreamChunks(key) {
  return streamChunks.get(key) ?? EMPTY_CHUNKS;
}
function appendStreamChunk(key, text) {
  const prev = streamChunks.get(key) ?? [];
  const next =
    prev.length >= 250 ? [...prev.slice(-249), text] : [...prev, text];
  streamChunks.set(key, next);
  streamListeners.get(key)?.forEach((fn) => fn());
}

const listeners = new Set();
let revision = 1;
const storedRaw = localStorage.getItem("fixture-board");
let current = storedRaw
  ? JSON.parse(storedRaw)
  : {
      activeBoardId: "main",
      boards: [
        { id: "main", name: "Main", panels: null, columns: 2, mode: "compact" },
      ],
      showUsage: true,
    };
let storedVersion = storedRaw && !("boards" in current) ? 1 : 2;
let usageCalls = 0;
let studioCodexRemaining = 15;

function replace(next, nextVersion = 2) {
  revision += 1;
  current = next;
  storedVersion = nextVersion;
  localStorage.setItem("fixture-board", JSON.stringify(next));
  listeners.forEach((fn) => fn());
}

let dismissActiveModal = null;
window.fixture = {
  dismissModal() {
    dismissActiveModal?.(false);
  },
  calls: [],
  replies: {},
  queueActions: [],
  interrupts: [],
  renders: 0,
  usageCalls: 0,
  liveStreams: false,
  hold: false,
  failSave: false,
  throwSave: null,
  failSend: false,
  holdSave: false,
  activeTurnStartedAt: null,
  setTimelinePrompts(hostId, agentId, prompts) {
    timelinePrompts.set(hostId + "/" + agentId, [...prompts]);
  },
  setAgentActivity(hostId, agentId, lastActivityAt) {
    for (const a of agents) {
      if (a.hostId === hostId && a.id === agentId)
        a.lastActivityAt = lastActivityAt;
    }
    agentListeners.forEach((fn) => fn());
  },
  pushAgentUpdate(hostId, agentId, update) {
    const key = hostId + "/" + agentId;
    if (update.kind === "remove") {
      agentActiveTurns.delete(key);
      agentUpdateListeners.get(key)?.forEach((fn) => fn(update));
      return;
    }
    const a = agents.find((item) => item.hostId === hostId && item.id === agentId);
    if (a && "status" in update) a.status = update.status;
    if ("activeTurn" in update) agentActiveTurns.set(key, update.activeTurn);
    const snapshot = {
      ...a,
      activeTurn: agentActiveTurns.has(key)
        ? agentActiveTurns.get(key)
        : a?.status === "running"
          ? {
              turnId: window.fixture.activeTurn ?? "turn-1",
              ...(window.fixture.activeTurnStartedAt
                ? { startedAt: window.fixture.activeTurnStartedAt }
                : {}),
            }
          : null,
    };
    agentListeners.forEach((fn) => fn());
    agentUpdateListeners
      .get(key)
      ?.forEach((fn) => fn({ kind: "upsert", agent: snapshot }));
  },
  flag(hostId, id, reason) {
    const agent = agents.find((a) => a.hostId === hostId && a.id === id);
    agent.requiresAttention = !!reason;
    agent.attentionReason = reason;
    hosts = [...hosts];
    listeners.forEach((fn) => fn());
  },
  setAgentStatus(hostId, agentId, status) {
    for (const a of agents) {
      if (a.hostId === hostId && a.id === agentId) a.status = status;
    }
    agentListeners.forEach((fn) => fn());
  },
  setQueued(hostId, agentId, items) {
    const key = hostId + "/" + agentId;
    queueItems.set(key, items);
    notifyQueue(key);
  },
  setQueuedSilent(hostId, agentId, items) {
    const key = hostId + "/" + agentId;
    queueItems.set(key, items);
  },
  promoteResultOverride: null,
  pushStreamChunk(hostId, agentId, text) {
    appendStreamChunk(hostId + "/" + agentId, text);
  },
  setCustomAgents(list) {
    agents.length = 0;
    for (const item of list) {
      const ref = {
        kind: "agent",
        hostId: item.hostId,
        id: item.id,
        key: JSON.stringify([item.hostId, item.id]),
      };
      agents.push({
        id: item.id,
        hostId: item.hostId,
        ref,
        title: item.title,
        provider: item.provider,
        cwd: "/bench",
        status: item.status ?? "running",
        background: item.background ?? false,
        parentAgentId: item.parentAgentId ?? null,
        lastActivityAt: String(Date.now()),
      });
    }
    listeners.forEach((fn) => fn());
  },
  setThemeAppearance(kind) {
    activeTheme = kind === "light" ? lightTheme : darkTheme;
    listeners.forEach((fn) => fn());
  },
  setUsageRemaining(pct) {
    studioCodexRemaining = pct;
  },
  addHost(serverId, label) {
    hosts = [...hosts, { serverId, label, status: "online" }];
    listeners.forEach((fn) => fn());
  },
  setHostOnline(id, online) {
    hosts = hosts.map((host) =>
      host.serverId === id
        ? { ...host, status: online ? "online" : "offline" }
        : host,
    );
    listeners.forEach((fn) => fn());
  },
  corruptSettings() {
    replace({ panels: "invalid", columns: 2, mode: "compact" }, 1);
  },
  seedLegacyV1(n) {
    replace(
      {
        panels: agents
          .slice(0, n)
          .map(({ hostId, id }) => ({ hostId, agentId: id })),
        columns: 3,
        mode: "compact",
      },
      1,
    );
  },
  resetPanels(n) {
    const panels = agents
      .slice(0, n)
      .map(({ hostId, id }) => ({ hostId, agentId: id }));
    if ("boards" in current && Array.isArray(current.boards)) {
      replace({
        ...current,
        boards: current.boards.map((b) =>
          b.id === current.activeBoardId ? { ...b, panels } : b,
        ),
      });
    } else {
      replace({
        activeBoardId: "main",
        boards: [
          { id: "main", name: "Main", panels, columns: 2, mode: "compact" },
        ],
        showUsage: true,
      });
    }
  },
};

const watch = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const useThemeFixture = () =>
  useSyncExternalStore(watch, () => activeTheme);
export const useHosts = () => useSyncExternalStore(watch, () => hosts);
export const useAgents = (query = {}) => {
  const matched = agents.filter(
    (a) =>
      (!query.hosts || query.hosts.includes(a.hostId)) &&
      (!query.where || query.where(a)),
  );
  if (typeof query.groupBy === "function") {
    const groups = new Map();
    for (const a of matched) {
      const raw = query.groupBy(a);
      const keys = Array.isArray(raw) ? raw : [raw];
      for (const entry of keys) {
        const key = typeof entry === "string" ? entry : entry.key;
        const list = groups.get(key) ?? [];
        list.push(a.ref);
        groups.set(key, list);
      }
    }
    return [...groups.entries()].map(([key, items]) => ({
      key,
      title: null,
      color: null,
      items,
    }));
  }
  return matched.map((a) => a.ref);
};
const workspaces = hosts.map((host) => ({
  kind: "workspace",
  hostId: host.serverId,
  id: "workspace-" + host.serverId,
}));
export const useWorkspaces = () => workspaces;
export function useAgent(ref, select = (x) => x) {
  useSyncExternalStore(
    (fn) => {
      agentListeners.add(fn);
      return () => agentListeners.delete(fn);
    },
    () => {
      const a = agents.find((item) => item.ref.key === ref.key);
      return a ? a.status + "|" + a.lastActivityAt : null;
    },
  );
  const a = agents.find((a) => a.ref.key === ref.key);
  return a ? select(a) : null;
}
export function useSettings(definition) {
  if (definition.id === "language") return useLanguageSettings();
  const snapshot = useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => current,
  );
  const candidate =
    storedVersion < definition.version &&
    typeof definition.migrate === "function"
      ? definition.migrate(snapshot, storedVersion)
      : snapshot;
  const parsed = definition.schema.safeParse(candidate);
  return {
    status: window.fixture.loadingBoard ? "loading" : parsed.success ? "ready" : "invalid",
    error: "Invalid fixture settings",
    reset: async () => {
      replace(definition.schema.parse({}));
      return true;
    },
    values: parsed.success ? parsed.data : candidate,
    revision: String(revision),
    saving: false,
    reload: async () => {},
    save: async (next, rev) => {
      JSON.stringify(next, (_, value) => {
        if (value === undefined)
          throw Error("Settings cannot store undefined values");
        return value;
      });
      if (window.fixture.holdSave)
        await new Promise((resolve) => {
          window.fixture.releaseSave = resolve;
        });
      if (window.fixture.throwSave) throw new Error(window.fixture.throwSave);
      if (window.fixture.failSave || rev !== String(revision)) return false;
      replace(next);
      return true;
    },
  };
}
const terminalListeners = new Set();
let terminals = [];
window.terminalOps = [];
export function useTerminals(query) {
  const items = useSyncExternalStore(fn => {
    terminalListeners.add(fn);
    return () => terminalListeners.delete(fn);
  }, () => terminals);
  return items.filter(item => query.hosts.includes(item.hostId) && query.where(item)).map(t=>t.ref);
}
export function useTerminal(ref, selector) {
  const item = terminals.find(t => t.ref.key === ref.key);
  return item ? selector(item) : null;
}
export const usePaseo = () => ({
  terminals: { ref: ref => ({ focus: () => window.terminalOps.push(["focus", ref.hostId, ref.id]) }) },
});
export const getPaseoClient = (hostId) => ({
  terminals: {
    async create(input) {
      window.terminalOps.push(["create", hostId, input]);
      const ref = {kind: "terminal", id: "local-id", hostId, key: hostId + "/local-id"};
      terminals = [...terminals, {ref, hostId, workspace: {id: input.workspaceId}, title: "Shell"}];
      terminalListeners.forEach(fn => fn());
      return { id: ref.id };
    },
  },
  providers: {
    async listAvailable() {
      if (hostId === "studio") {
        return {
          providers: [
            { provider: "codex", available: true },
            { provider: "claude", available: true },
          ],
        };
      }
      return {
        providers: [{ provider: "antigravity", available: true }],
      };
    },
    async listUsage() {
      usageCalls += 1;
      window.fixture.usageCalls = usageCalls;
      if (window.listUsageViaTestHost)
        return window.listUsageViaTestHost(hostId);
      if (hostId === "studio") {
        return {
          fetchedAt: new Date().toISOString(),
          providers: [
            {
              providerId: "codex",
              displayName: "Codex (secret-owner@example.com)",
              status: "available",
              planLabel: "pro",
              windows: [
                {
                  id: "weekly",
                  label: "Weekly",
                  shortLabel: "wk",
                  summary: true,
                  remainingPct: studioCodexRemaining,
                  usedPct: 100 - studioCodexRemaining,
                  resetsAt: new Date(Date.now() + 86_400_000).toISOString(),
                  tone: studioCodexRemaining <= 15 ? "danger" : "warning",
                },
              ],
            },
            {
              providerId: "claude",
              displayName: "Claude (secret-owner@example.com)",
              status: "available",
              planLabel: "Max 20x",
              windows: [
                {
                  id: "weekly",
                  label: "Weekly",
                  shortLabel: "wk",
                  summary: true,
                  remainingPct: 62,
                  usedPct: 38,
                  resetsAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
                  tone: "ok",
                },
              ],
            },
            {
              providerId: "copilot",
              displayName: "GitHub Copilot",
              status: "available",
              planLabel: "individual",
              windows: [
                {
                  id: "premium_interactions",
                  label: "Premium requests",
                  remainingPct: 0,
                  usedPct: 100,
                },
              ],
            },
          ],
        };
      }
      return {
        fetchedAt: new Date().toISOString(),
        providers: [
          {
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
                remainingPct: 97,
                usedPct: 3,
                resetsAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
                tone: "ok",
              },
            ],
          },
          {
            providerId: "cursor",
            displayName: "Cursor",
            status: "available",
            planLabel: "pro",
            windows: [
              {
                id: "monthly",
                label: "Monthly",
                shortLabel: "mo",
                summary: true,
                remainingPct: 88,
                usedPct: 12,
                resetsAt: new Date(Date.now() + 5 * 86_400_000).toISOString(),
                tone: "ok",
              },
            ],
          },
        ],
      };
    },
  },
  agents: {
    ref: (agentId) => {
      const qKey = hostId + "/" + agentId;
      return {
        timeline: {
          async refetch() {
            const prompts = timelinePrompts.get(qKey) ?? [];
            return {
              entries: [
                ...prompts.map((text, idx) => ({
                  seq: idx + 1,
                  item: { type: "user_message", text },
                })),
                ...(window.fixture.receipts?.[qKey] ?? []),
                ...(window.fixture.replies[qKey] ?? []).map((text) => ({
                  item: { type: "assistant_message", text },
                })),
              ],
              error: null,
            };
          },
        },
        async refresh() {
          const a = agents.find((a) => a.hostId === hostId && a.id === agentId);
          return {
            agent: {
              ...a,
              activeTurn: agentActiveTurns.has(qKey)
                ? agentActiveTurns.get(qKey)
                : a?.status === "running"
                  ? {
                      turnId: window.fixture.activeTurn ?? "turn-1",
                      ...(window.fixture.activeTurnStartedAt
                        ? { startedAt: window.fixture.activeTurnStartedAt }
                        : {}),
                    }
                  : null,
            },
          };
        },
        subscribe(listener) {
          const set = agentUpdateListeners.get(qKey) ?? new Set();
          set.add(listener);
          agentUpdateListeners.set(qKey, set);
          return () => {
            set.delete(listener);
            if (set.size === 0) agentUpdateListeners.delete(qKey);
          };
        },
        async reload() {
          window.fixture.interrupts.push({ hostId, agentId, method: "reload" });
          return {
            agent:
              agents.find((a) => a.hostId === hostId && a.id === agentId) ??
              null,
          };
        },
        queue: {
          async list() {
            return { items: queueItems.get(qKey) ?? [], held: false };
          },
          subscribe(listener) {
            const set = queueListeners.get(qKey) ?? new Set();
            set.add(listener);
            queueListeners.set(qKey, set);
            listener({ held: false, items: [...(queueItems.get(qKey) ?? [])] });
            return () => {
              set.delete(listener);
              if (set.size === 0) queueListeners.delete(qKey);
            };
          },
          async withdraw(messageId) {
            window.fixture.queueActions.push({
              kind: "withdraw",
              hostId,
              agentId,
              messageId,
            });
            const list = queueItems.get(qKey) ?? [];
            const found = list.find((item) => item.id === messageId);
            if (!found) return { withdrawn: false, reason: "not_found" };
            queueItems.set(
              qKey,
              list.filter((item) => item.id !== messageId),
            );
            notifyQueue(qKey);
            return { withdrawn: true, item: found };
          },
          async promote(messageId, activeTurnBehavior) {
            window.fixture.queueActions.push({
              kind: "promote",
              hostId,
              agentId,
              messageId,
              activeTurnBehavior,
            });
            if (window.fixture.promoteResultOverride) {
              const override = window.fixture.promoteResultOverride;
              window.fixture.promoteResultOverride = null;
              return override;
            }
            const list = queueItems.get(qKey) ?? [];
            if (!list.some((item) => item.id === messageId))
              return { promoted: false, reason: "not_found" };
            queueItems.set(
              qKey,
              list.filter((item) => item.id !== messageId),
            );
            notifyQueue(qKey);
            return { promoted: true };
          },
        },
        async send(text, options) {
          window.fixture.calls.push({ hostId, agentId, text, options });
          if (window.sendViaTestHost)
            return window.sendViaTestHost({ hostId, agentId, text, options });
          if (window.fixture.failSend)
            throw new Error("Connection closed before receipt");
          if (window.fixture.hold)
            await new Promise((resolve) => {
              window.fixture.release = resolve;
            });
        },
      };
    },
  },
});
export function Button() {
  return null;
}
export function SidebarRow() {
  return null;
}
export function ProviderIcon({ provider }) {
  return <span data-provider-icon={provider} />;
}
function LiveTranscript({ streamKey }) {
  const chunks = useSyncExternalStore(
    (fn) => subscribeStream(streamKey, fn),
    () => getStreamChunks(streamKey),
  );
  return (
    <div
      data-stream-scroll={streamKey}
      style={{
        height: "100%",
        overflowY: "auto",
        padding: 8,
        fontSize: 12,
        lineHeight: "18px",
        color: "#cbd5e1",
        boxSizing: "border-box",
      }}
    >
      {chunks.length ? (
        chunks.map((line, i) => (
          <div key={i} style={{ marginBottom: 4 }}>
            {line}
          </div>
        ))
      ) : (
        <div>Conversation</div>
      )}
    </div>
  );
}

export function AgentChat({ agentId, hostId, composer }) {
  window.fixture.renders++;
  const streamKey = hostId + "/" + agentId;
  const mode = composer === false ? "off" : "on";
  const element = React.useRef(null);
  React.useLayoutEffect(() => {
    if (window.fixture.commits && element.current.getClientRects().length)
      window.fixture.commits.push([streamKey, mode]);
  }, []);
  return (
    <div ref={element} data-chat={streamKey} data-composer={mode} style={{ height: "100%", overflow: "hidden" }}>
      {window.fixture.liveStreams ? (
        <LiveTranscript streamKey={streamKey} />
      ) : (
        "Conversation"
      )}
    </div>
  );
}
export function Modal({ open, onOpenChange, children, title }) {
  React.useEffect(() => {
    if (!open) return;
    dismissActiveModal = onOpenChange ?? null;
    return () => {
      if (dismissActiveModal === (onOpenChange ?? null))
        dismissActiveModal = null;
    };
  }, [open, onOpenChange]);
  return open ? (
    <div role="dialog" aria-label={title}>
      {children}
    </div>
  ) : null;
}
Modal.Content = ({ children }) => <div>{children}</div>;

export function Icon({ name }) {
  return <span aria-hidden="true" data-icon={name} />;
}

export async function copyText(text) {
  window.copiedText = text;
}

export const defineTranslations = (definition) => definition;
export const useTranslation = () => ({ locale: window.fixtureLocale || "en" });
function useLanguageSettings() {
  const [language, set] = React.useState(
    () => localStorage.getItem("language") || "auto",
  );
  return {
    status: "ready",
    saving: false,
    revision: "1",
    values: { language },
    save: async (next) => {
      localStorage.setItem("language", next.language);
      set(next.language);
      return true;
    },
  };
}
