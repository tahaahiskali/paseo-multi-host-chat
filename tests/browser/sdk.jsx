// The tests replace only Paseo's host boundary. AgentChat is a stand-in
// that counts renders; delivery calls resolve against an in-process fixture.
import React, { useSyncExternalStore } from "react";
import { ScrollView as NativeScrollView } from "react-native-web";

export const ScrollView = NativeScrollView;
export const defineSettings = (options) => options;
const hosts = [
  { serverId: "studio", label: "Studio", status: "online" },
  { serverId: "lab", label: "Lab", status: "online" },
];
const agents = Array.from({ length: 10 }, (_, i) => {
  const host = hosts[i % 2];
  const id = "chat-" + Math.floor(i / 2);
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
  resetPanels(n) {
    replace({
      ...current,
      panels: agents
        .slice(0, n)
        .map(({ hostId, id }) => ({ hostId, agentId: id })),
    });
  },
};
export const useHosts = () => hosts;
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
export function useSettings() {
  const values = useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => current,
  );
  return {
    status: "ready",
    values,
    revision: String(revision),
    saving: false,
    reload: async () => {},
    save: async (next, rev) => {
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
