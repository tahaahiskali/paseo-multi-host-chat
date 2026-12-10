// The tests replace only Paseo's host boundary. AgentChat is a stand-in
// that counts renders; delivery calls resolve against an in-process fixture.
import React, { useSyncExternalStore } from "react";
import { ScrollView as NativeScrollView } from "react-native-web";

export const ScrollView = NativeScrollView;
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
    hostId: ref.hostId,
    ref,
    title: "Session " + Math.floor(i / 2),
    provider: i % 2 ? "antigravity" : "codex",
    cwd: "/sample",
    status: "idle",
    background: false,
    parentAgentId: null,
    lastActivityAt: String(i),
  };
});
const theme = {
  colors: {
    foreground: "#f2f4f6",
    foregroundMuted: "#a1afb9",
    accent: "#57b7a4",
    surface0: "#182127",
    border: "#47575f",
  },
};
export { theme };
const listeners = new Set();
let revision = 1;
const stored = localStorage.getItem("fixture-board");
let current = stored
  ? JSON.parse(stored)
  : { panels: null, columns: 2, mode: "compact" };
function replace(next) {
  revision += 1;
  current = next;
  localStorage.setItem("fixture-board", JSON.stringify(next));
  listeners.forEach((fn) => fn());
}
window.fixture = {
  calls: [],
  renders: 0,
  hold: false,
  failSave: false,
  failSend: false,
  holdSave: false,
  setHostOnline(id, online) {
    hosts = hosts.map((host) =>
      host.serverId === id
        ? { ...host, status: online ? "online" : "offline" }
        : host,
    );
    listeners.forEach((fn) => fn());
  },
  corruptSettings() {
    replace({ panels: "invalid", columns: 2, mode: "compact" });
  },
  resetPanels(n) {
    replace({
      ...current,
      panels: agents
        .slice(0, n)
        .map(({ hostId, id }) => ({ hostId, agentId: id })),
    });
  },
};
const watch = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const useHosts = () => useSyncExternalStore(watch, () => hosts);
export const useAgents = (query) =>
  agents
    .filter(
      (a) =>
        (!query.hosts || query.hosts.includes(a.hostId)) &&
        (!query.where || query.where(a)),
    )
    .map((a) => a.ref);
export function useAgent(ref, select = (x) => x) {
  const a = agents.find((a) => a.ref.key === ref.key);
  return a ? select(a) : null;
}
export function useSettings(definition) {
  const values = useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => current,
  );
  return {
    status: definition.schema.safeParse(values).success ? "ready" : "invalid",
    error: "Invalid fixture settings",
    reset: async () => {
      replace(definition.schema.parse({}));
      return true;
    },
    values,
    revision: String(revision),
    saving: false,
    reload: async () => {},
    save: async (next, rev) => {
      if (window.fixture.holdSave)
        await new Promise((resolve) => {
          window.fixture.releaseSave = resolve;
        });
      if (window.fixture.failSave || rev !== String(revision)) return false;
      replace(next);
      return true;
    },
  };
}
export const getPaseoClient = (hostId) => ({
  agents: {
    ref: (agentId) => ({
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
    }),
  },
});
export function Button() {
  return null;
}
export function SidebarRow() {
  return null;
}
export function AgentChat({ agentId, hostId }) {
  window.fixture.renders++;
  return <div data-chat={hostId + "/" + agentId}>Conversation</div>;
}
export function Modal({ open, children, title }) {
  return open ? (
    <div role="dialog" aria-label={title}>
      {children}
    </div>
  ) : null;
}
Modal.Content = ({ children }) => <div>{children}</div>;
