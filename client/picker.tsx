import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import {
  useAgent,
  useAgents,
  type AgentRef,
  type PluginHostSummary as Host,
} from "@getpaseo/plugin/client";
import { Modal, ScrollView } from "@getpaseo/plugin/client/ui";
import { panelKey, type Panel } from "./layout";
import { Button, surfaceColors, type Theme } from "./controls";

const toPanel = (ref: AgentRef): Panel => ({
  hostId: ref.hostId,
  agentId: ref.id,
});

function AgentChoice({
  agent,
  theme,
  selected,
  choose,
  duplicate,
  disabled,
}: {
  agent: AgentRef;
  theme: Theme;
  duplicate: boolean;
  selected: boolean;
  disabled: boolean;
  choose(): void;
}) {
  const a = useAgent(agent);
  if (!a) return null;
  const colors = surfaceColors(theme);
  const title =
    (a.title ?? a.provider) + (duplicate ? " · " + agent.id.slice(0, 8) : "");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Select ${title}`}
      disabled={selected || disabled}
      onPress={choose}
      style={{
        padding: 9,
        opacity: selected ? 0.45 : 1,
        borderBottomWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface1,
      }}
    >
      <Text
        style={{
          color: colors.foreground,
          fontSize: 12,
          fontWeight: "600",
        }}
      >
        {title}
        {selected ? " · Added" : ""}
      </Text>
      <Text
        numberOfLines={1}
        style={{ color: colors.foregroundMuted, fontSize: 10 }}
      >
        {a.provider} · {a.status} · {a.cwd}
      </Text>
    </Pressable>
  );
}

export function Picker({
  goal,
  hosts,
  theme,
  existing,
  choose,
  close,
  disabled,
  error,
}: {
  goal?: number;
  hosts: readonly Host[];
  theme: Theme;
  existing: readonly Panel[];
  choose(p: Panel): void;
  close(): void;
  disabled: boolean;
  error: string;
}) {
  const online = hosts.filter((h) => h.status === "online");
  const [hostId, setHostId] = useState(online[0]?.serverId ?? "");
  const [limit, setLimit] = useState(30);
  const [query, setQuery] = useState("");
  const selected = online.find((h) => h.serverId === hostId);
  const q = query.trim().toLowerCase();
  const agents = useAgents({
    hosts: selected ? [selected.serverId] : [],
    where: (a) =>
      a.hostId === selected?.serverId &&
      !a.background &&
      a.parentAgentId === null &&
      (!q ||
        [a.title, a.model, a.provider, a.cwd, a.id].some((v) =>
          v?.toLowerCase().includes(q),
        )),
    orderBy: ["lastActivityAt", "desc"],
  });
  const colors = surfaceColors(theme);
  const byTitle = useAgents({
    hosts: selected ? [selected.serverId] : [],
    where: (a) =>
      a.hostId === selected?.serverId &&
      !a.background &&
      a.parentAgentId === null,
    groupBy: (a) => a.title ?? a.provider,
  });
  const duplicates = new Set(
    byTitle
      .filter((g) => g.items.length > 1)
      .flatMap((g) => g.items.map((a) => a.key)),
  );
  const added = new Set(existing.map(panelKey));
  return (
    <Modal
      title={
        goal
          ? `Choose chat ${existing.length + 1} of ${goal}`
          : "Select existing chat"
      }
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Modal.Content scrollable={false} style={{ flex: 1 }}>
        <View style={{ gap: 8, flex: 1, minHeight: 260 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 5 }}>
            {online.map((h) => (
              <Button
                key={h.serverId}
                label={h.label}
                theme={theme}
                selected={selected?.serverId === h.serverId}
                action={() => {
                  setHostId(h.serverId);
                  setLimit(30);
                }}
              />
            ))}
          </View>
          {!!error && (
            <Text style={{ color: colors.statusDanger }}>{error}</Text>
          )}
          <TextInput
            value={query}
            onChangeText={(text) => {
              setQuery(text);
              setLimit(30);
            }}
            placeholder="Search name, model, folder or session ID"
            placeholderTextColor={colors.foregroundMuted}
            style={{
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: 5,
              padding: 8,
              backgroundColor: colors.surface2,
              color: colors.foreground,
            }}
          />
          <ScrollView style={{ flex: 1, minHeight: 200 }}>
            {agents.slice(0, limit).map((agent) => (
              <AgentChoice
                key={agent.key}
                agent={agent}
                theme={theme}
                duplicate={duplicates.has(agent.key)}
                selected={added.has(panelKey(toPanel(agent)))}
                disabled={disabled}
                choose={() => choose(toPanel(agent))}
              />
            ))}
            {agents.length > limit && (
              <Button
                label="Show more"
                theme={theme}
                action={() => setLimit(limit + 30)}
              />
            )}
            {!agents.length && (
              <Text
                style={{ color: theme.colors.foregroundMuted, padding: 12 }}
              >
                {selected ? "No matching sessions." : "Select an online host."}
              </Text>
            )}
          </ScrollView>
        </View>
      </Modal.Content>
    </Modal>
  );
}
