import { useCopy } from "./locales/language";
import { useEffect, useRef, useState } from "react";
import { Text, TextInput, View } from "react-native";
import {
  getPaseoClient,
  useAgent,
  useAgents,
  type AgentRef,
  type PluginHostSummary,
} from "@getpaseo/plugin/client";
import { Button, surfaceColors, type Theme } from "./controls";
import { pooled, searchChat } from "./discovery";
import { panelKey } from "./layout";

type Props = {
  theme: Theme;
  hosts: readonly PluginHostSummary[];
  jump: (ref: AgentRef) => void;
};
function Result({
  theme,
  refId,
  host,
  hits,
  jump,
}: Props & { refId: AgentRef; host: string; hits: string[] }) {
  const a = useAgent(refId);
  const c = surfaceColors(theme);
  return (
    <View
      style={{
        padding: 10,
        gap: 5,
        backgroundColor: c.surface2,
        borderRadius: 8,
      }}
    >
      <Button
        theme={theme}
        label={
          (a?.title ?? refId.id) + " · " + host + " · " + refId.id.slice(0, 8)
        }
        action={() => jump(refId)}
      />
      {hits.map((s, i) => (
        <Text selectable key={i} style={{ fontSize: 13, color: c.foreground }}>
          {s}
        </Text>
      ))}
    </View>
  );
}

export function Search(props: Props) {
  const tr = useCopy();
  const { hosts, theme } = props;
  const [term, set] = useState("");
  const [deep, depth] = useState(false);
  const [running, busy] = useState(false);
  const [progress, update] = useState<{
    done: number;
    total: number;
    hits: number;
    errors: number;
  } | null>(null);
  const [results, show] = useState<{ ref: AgentRef; hits: string[] }[]>([]);
  const [limit, more] = useState(25);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  const online = new Map(
    hosts
      .filter((h) => h.status === "online")
      .map((h) => [h.serverId, h.label]),
  );
  const agents = useAgents({
    where: (a) => online.has(a.hostId) && !a.background && !a.parentAgentId,
  });
  const c = surfaceColors(theme);
  function stop() {
    generation.current++;
    busy(false);
  }
  async function run() {
    if (running || !term.trim()) return;
    const id = ++generation.current;
    const active = () => generation.current === id;
    show([]);
    busy(true);
    more(25);
    let done = 0,
      errors = 0,
      hits = 0;
    const status = () => update({ done, total: agents.length, hits, errors });
    status();
    await pooled(agents, active, async (ref) => {
      try {
        const items = await searchChat(
          getPaseoClient(ref.hostId).agents.ref(ref.id).timeline,
          term,
          active,
          deep ? 8 : 1,
        );
        if (active() && items.length) {
          hits++;
          show((list) => [...list, { ref, hits: items }]);
        }
      } catch {
        errors++;
      }
      if (active()) {
        done++;
        status();
      }
    });
    if (active()) busy(false);
  }
  return (
    <>
      <Text style={{ color: c.foregroundMuted }}>
        {tr(
          "Search user and assistant messages in {chats} chats on {hosts} online hosts. Up to three excerpts per chat. Results stay in this view.",
          { chats: agents.length, hosts: online.size },
        )}
      </Text>
      <TextInput
        accessibilityLabel={tr("Search messages")}
        autoFocus
        value={term}
        maxLength={160}
        placeholder={tr("Words or phrase")}
        placeholderTextColor={c.foregroundMuted}
        onChangeText={(v) => {
          stop();
          set(v);
          update(null);
          show([]);
        }}
        onSubmitEditing={() => void run()}
        style={{
          color: c.foreground,
          borderWidth: 1,
          borderColor: c.border,
          borderRadius: 7,
          padding: 9,
        }}
      />
      <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
        <Button
          theme={theme}
          label={
            deep ? tr("1,200 entries per chat") : tr("150 entries per chat")
          }
          selected={deep}
          disabled={running}
          action={() => {
            depth(!deep);
            show([]);
            update(null);
          }}
        />
        <Button
          theme={theme}
          variant="primary"
          label={running ? tr("Stop search") : tr("Search chats")}
          disabled={!term.trim()}
          action={() => (running ? stop() : void run())}
        />
      </View>
      <Text
        style={{ color: c.foregroundMuted }}
        accessibilityLiveRegion="polite"
      >
        {progress &&
          tr(
            "{done} / {total} chats · {hits} matches · {errors} unavailable",
            progress,
          )}
      </Text>
      {results.slice(0, limit).map(({ ref, hits }) => (
        <Result
          key={panelKey({ hostId: ref.hostId, agentId: ref.id })}
          {...props}
          refId={ref}
          hits={hits}
          host={online.get(ref.hostId) ?? "Offline"}
        />
      ))}
      {results.length > limit && (
        <Button
          theme={theme}
          label={tr("More results")}
          action={() => more(limit + 25)}
        />
      )}
    </>
  );
}
