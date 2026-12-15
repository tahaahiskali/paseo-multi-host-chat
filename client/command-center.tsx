import { useCopy } from "./locales/language";
import { Search } from "./search";
import { Metrics } from "./metrics";
import type { Panel } from "./layout";
import type { UsageStore } from "./usage";
import { useState, useEffect } from "react";
import { Platform, Text, TextInput, View } from "react-native";
import {
  getPaseoClient,
  useAgent,
  useAgents,
  type AgentRef,
  type PluginHostSummary,
} from "@getpaseo/plugin/client";
import { TaskDialog } from "./task-dialog";
import { Button, surfaceColors, type Theme } from "./controls";
import { bounded } from "./deadline";
import { panelKey, type Board } from "./layout";

export const profiles = [
  {
    name: "Development",
    summary: "Two chats with room for code",
    count: 2,
    layout: { arrangement: "grid", columns: 2, mode: "full" },
  },
  {
    name: "Review",
    summary: "One lead chat and two reviewers",
    count: 3,
    layout: { arrangement: "tall-left", columns: 2, mode: "compact" },
  },
  {
    name: "Research",
    summary: "Compare six chats by machine",
    count: 6,
    layout: { arrangement: "hosts", columns: "auto", mode: "compact" },
  },
] as const satisfies readonly {
  name: string;
  summary: string;
  count: number;
  layout: Partial<Board>;
}[];
export type Profile = (typeof profiles)[number];
export function Profiles({
  theme,
  apply,
  busy,
}: {
  theme: Theme;
  apply: (p: Profile) => void;
  busy: boolean;
}) {
  const tr = useCopy();
  const c = surfaceColors(theme);
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: c.foreground, fontWeight: "600" }}>
        {tr("Workspace profiles")}
      </Text>
      <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>
        {tr(
          "Keep current chats and select any missing chats. This resets pane sizes.",
        )}
      </Text>
      {profiles.map((p) => (
        <View
          key={p.name}
          style={{
            flexDirection: "row",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 8,
          }}
        >
          <Button
            label={tr(p.name)}
            theme={theme}
            disabled={busy}
            action={() => apply(p)}
          />
          <Text style={{ fontSize: 12, color: c.foregroundMuted }}>
            {tr(p.summary)}
          </Text>
        </View>
      ))}
    </View>
  );
}

export function LastActivity({ at, theme }: { at?: string; theme: Theme }) {
  const tr = useCopy();
  const [now, tick] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => tick(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);
  if (!at || !at.includes("T") || !Number.isFinite(Date.parse(at))) return null;
  const seconds = Math.max(0, (now - Date.parse(at)) / 1000);
  const value =
    seconds < 60
      ? tr("now")
      : seconds < 3600
        ? Math.floor(seconds / 60) + "m"
        : seconds < 86400
          ? Math.floor(seconds / 3600) + "h"
          : Math.floor(seconds / 86400) + "d";
  return (
    <Text
      accessibilityLabel={
        tr("Last activity") + " " + new Date(at).toLocaleString()
      }
      style={{ fontSize: 11, color: surfaceColors(theme).foregroundMuted }}
    >
      {value}
    </Text>
  );
}

function Health({ host, theme }: { host: PluginHostSummary; theme: Theme }) {
  const tr = useCopy();
  const [state, set] = useState<number | string>("Measuring…");
  const { serverId, status } = host;
  useEffect(() => {
    if (status !== "online") return;
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const start = Date.now();
        await bounded(getPaseoClient(serverId).providers.listAvailable(), 5000);
        const ms = Math.max(0, Date.now() - start);
        if (!closed) set(ms);
      } catch {
        if (!closed) set("API unavailable");
      }
      if (!closed) timer = setTimeout(poll, 30000);
    }
    void poll();
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, [serverId, status]);
  return (
    <Text style={{ color: surfaceColors(theme).foreground, fontWeight: "700" }}>
      {host.label} · {tr(status)}
      {status === "online"
        ? " · " +
          (typeof state === "string"
            ? tr(state)
            : "API " + state + " ms" + (state > 1000 ? " " + tr("· Slow") : ""))
        : ""}
    </Text>
  );
}

function ActivityRow({
  agent,
  theme,
  jump,
}: {
  agent: AgentRef;
  theme: Theme;
  jump?: () => void;
}) {
  const tr = useCopy();
  const a = useAgent(agent);
  const c = surfaceColors(theme);
  if (!a) return null;
  const label =
    a.status === "error"
      ? "Error"
      : a.attentionReason === "permission"
        ? "Approval needed"
        : a.attentionReason === "finished"
          ? "Finished · unread"
          : a.requiresAttention
            ? "Needs attention"
            : a.status;
  const title = a.title || a.provider;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingVertical: 5,
      }}
    >
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={{ color: c.foreground }}>
          {title} · {agent.id.slice(0, 8)}
        </Text>
        <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>
          {a.provider} · {tr(label)}
        </Text>
      </View>
      <LastActivity theme={theme} at={a.lastActivityAt} />
      {jump && (
        <Button
          theme={theme}
          label={tr("Open here")}
          hint={tr("Add this session to the board if it is missing")}
          accessibilityLabel={
            tr("Open here") + " " + title + " " + agent.id.slice(0, 8)
          }
          action={jump}
        />
      )}
    </View>
  );
}

function Activity({
  hosts,
  theme,
  jump,
}: {
  hosts: readonly PluginHostSummary[];
  theme: Theme;
  jump: (ref: AgentRef) => void;
}) {
  const tr = useCopy();
  const [filter, set] = useState("All");
  const agents = useAgents({
    where: (a) =>
      !a.background &&
      !a.parentAgentId &&
      (filter === "All" ||
        (filter === "Running" && a.status === "running") ||
        (filter === "Attention" &&
          (a.requiresAttention || a.status === "error")) ||
        (filter === "Idle" && a.status === "idle")),
  });
  const [limit, more] = useState(30);
  return (
    <>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
        {["All", "Running", "Attention", "Idle"].map((f) => (
          <Button
            key={f}
            label={tr(f)}
            theme={theme}
            selected={filter === f}
            action={() => set(f)}
          />
        ))}
      </View>
      {hosts.map((h) => {
        const rows = agents.filter((a) => a.hostId === h.serverId);
        return (
          <View
            key={h.serverId}
            style={{
              gap: 5,
              padding: 10,
              borderRadius: 8,
              backgroundColor: surfaceColors(theme).surface2,
            }}
          >
            <Health host={h} theme={theme} />
            {h.status === "online" &&
              rows
                .slice(0, limit)
                .map((a) => (
                  <ActivityRow
                    key={panelKey({ hostId: a.hostId, agentId: a.id })}
                    agent={a}
                    theme={theme}
                    jump={() => jump(a)}
                  />
                ))}
            {rows.length > limit && (
              <Button
                label={tr("Show more")}
                action={() => more(limit + 30)}
                theme={theme}
              />
            )}
          </View>
        );
      })}
    </>
  );
}

type Action = { label: string; run: () => void; hint?: string };
export function CommandCenter({
  screen,
  panels,
  usage,
  theme,
  hosts,
  actions,
  jump,
  close,
}: {
  screen: "Activity" | "Commands" | "Global search" | "Performance";
  panels: Panel[];
  usage: UsageStore;
  theme: Theme;
  hosts: readonly PluginHostSummary[];
  actions: Action[];
  jump: (ref: AgentRef) => void;
  close: () => void;
}) {
  const tr = useCopy();
  const [query, set] = useState("");
  const [idx, select] = useState(0);
  const list = actions.filter((a) =>
    tr(a.label).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const c = surfaceColors(theme);
  const run = (a: Action) => {
    close();
    a.run();
  };
  return (
    <TaskDialog
      title={
        screen === "Commands"
          ? tr("Command palette")
          : screen === "Activity"
            ? tr("Activity center")
            : tr(screen)
      }
      close={close}
      theme={theme}
      comparing={false}
      busy={false}
    >
      <View style={{ padding: 10, gap: 8 }}>
        {screen === "Global search" ? (
          <Search theme={theme} hosts={hosts} jump={jump} />
        ) : screen === "Performance" ? (
          <Metrics theme={theme} usage={usage} hosts={hosts} panels={panels} />
        ) : screen === "Activity" ? (
          <Activity hosts={hosts} theme={theme} jump={jump} />
        ) : (
          <>
            <TextInput
              autoFocus
              placeholder={tr("Find a board command")}
              accessibilityLabel={tr("Find a board command")}
              value={query}
              onChangeText={(t) => {
                set(t);
                select(0);
              }}
              onSubmitEditing={() => {
                if (list[idx]) run(list[idx]);
              }}
              onKeyPress={(e) => {
                const k = e.nativeEvent.key;
                if (list.length && (k === "ArrowDown" || k === "ArrowUp")) {
                  e.preventDefault();
                  select(
                    (i) =>
                      (i + (k === "ArrowDown" ? 1 : -1) + list.length) %
                      list.length,
                  );
                }
              }}
              style={{
                color: c.foreground,
                padding: 10,
                borderRadius: 7,
                borderColor: c.border,
                borderWidth: 1,
              }}
              placeholderTextColor={c.foregroundMuted}
            />
            <Text
              accessibilityLiveRegion="polite"
              style={{ color: c.foregroundMuted, fontSize: 12 }}
            >
              {tr(list[idx]?.label ?? "No matching commands")}{" "}
              {Platform.OS === "web" &&
                tr("· ↑ ↓ select · Enter run · Esc close")}
            </Text>
            {list.map((a, i) => (
              <Button
                key={a.label}
                label={tr(a.label)}
                theme={theme}
                selected={idx === i}
                action={() => run(a)}
              />
            ))}
            {Platform.OS === "web" && (
              <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>
                {tr(
                  "Ctrl/⌘ Shift K · Commands Alt 1–9, 0 · Chats Alt Shift 1–8 · Boards",
                )}
              </Text>
            )}
          </>
        )}
      </View>
    </TaskDialog>
  );
}
