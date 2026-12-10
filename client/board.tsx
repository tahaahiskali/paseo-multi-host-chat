import { useRef, useState, useSyncExternalStore } from "react";
import { Platform, Text, View } from "react-native";
import { defineSettings } from "@getpaseo/plugin";
import {
  useAgent,
  useAgents,
  useHosts,
  useSettings,
  type AgentRef,
  type PluginScreenProps,
} from "@getpaseo/plugin/client";
import { AgentChat } from "@getpaseo/plugin/client/ui";
import {
  boardSchema,
  choosePanel,
  MAX_PANELS,
  movePanel,
  panelKey,
  type Board,
  type Panel,
  type PickTarget,
} from "./layout";
import { Button, type Theme } from "./controls";
import { CompactComposer } from "./compact-composer";
import { DraftStore } from "./drafts";
import { Picker } from "./picker";

const settingsDefinition = defineSettings({
  id: "board",
  scope: "device",
  version: 1,
  schema: boardSchema,
});
const initial = boardSchema.parse({});
const fullComposer = { controls: "all" } as const;

interface LiveProps {
  agent: AgentRef;
  host: string;
  mode: Board["mode"];
  writing: boolean;
  expanded: boolean;
  store: DraftStore;
  theme: Theme;
}

function LiveChat({
  agent,
  host,
  mode,
  writing,
  expanded,
  store,
  theme,
}: LiveProps) {
  const provider = useAgent(agent, (a) => a.provider) ?? "";
  const title = useAgent(agent, (a) => a.title) ?? "Chat";
  const compact = mode === "compact" && !expanded && Platform.OS === "web";
  const nativeInput =
    expanded ||
    mode === "full" ||
    (mode === "focus" && writing) ||
    (mode === "compact" && !compact);
  return (
    <>
      <View style={{ flex: 1, minHeight: 0, minWidth: 0 }}>
        <AgentChat
          hostId={agent.hostId}
          agentId={agent.id}
          composer={nativeInput ? fullComposer : false}
        />
      </View>
      {compact && (
        <CompactComposer
          agent={agent}
          provider={provider}
          theme={theme}
          store={store}
          label={`${title} on ${host}`}
        />
      )}
    </>
  );
}

function Name({
  agent,
  host,
  theme,
}: {
  agent: AgentRef;
  host: string;
  theme: Theme;
}) {
  const info = useAgent(agent, (a) => ({
    title: a.title ?? a.provider,
    status: a.status,
  }));
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text
        numberOfLines={1}
        style={{
          fontSize: 12,
          fontWeight: "600",
          color: theme.colors.foreground,
        }}
      >
        {info?.title ?? "Chat"}
      </Text>
      <Text
        numberOfLines={1}
        style={{ fontSize: 10, color: theme.colors.foregroundMuted }}
      >
        {host} · {info?.status ?? "loading"}
      </Text>
    </View>
  );
}

export function MultiHostScreen({ theme, layout }: PluginScreenProps) {
  const hosts = useHosts();
  const settings = useSettings(settingsDefinition);
  const board = settings.status === "ready" ? settings.values : initial;
  const panels = board.panels ?? [];
  const keys = new Set(panels.map(panelKey));
  const matches = useAgents({
    where: (a) => keys.has(panelKey({ hostId: a.hostId, agentId: a.id })),
  });
  const refs = new Map(
    matches.map((a) => [panelKey({ hostId: a.hostId, agentId: a.id }), a]),
  );
  const [store] = useState(() => new DraftStore());
  const hiddenDraftCount = useSyncExternalStore(
    store.subscribeInventory,
    () => store.hiddenIdleKeys(keys).length,
    () => 0,
  );
  const [writing, setWriting] = useState("");
  const [expanded, setExpanded] = useState("");
  const [editing, setEditing] = useState(false);
  const [picker, setPicker] = useState<PickTarget | null>(null);
  const [issue, setIssue] = useState("");
  const saving = useRef(false);
  const busy = settings.status !== "ready" || settings.saving;
  const focus = keys.has(expanded) ? expanded : "";
  const visible = focus ? panels.filter((p) => panelKey(p) === focus) : panels;
  const columns = Math.min(board.columns, Math.max(visible.length, 1));
  const rows = Array.from(
    { length: Math.ceil(visible.length / columns) },
    (_, i) => visible.slice(i * columns, (i + 1) * columns),
  );

  async function save(change: Partial<Board>, detachingKey?: string) {
    if (settings.status !== "ready" || settings.saving || saving.current) {
      setIssue("A layout change is pending. Try again in a moment.");
      return false;
    }
    saving.current = true;
    try {
      const persist = () =>
        settings.save({ ...board, ...change }, settings.revision);
      const accepted =
        detachingKey === undefined
          ? await persist()
          : await store.detach(detachingKey, persist);
      if (accepted) {
        setIssue("");
        return true;
      }
      await settings.reload();
      setIssue(
        "The layout changed or could not be saved. Check the board and retry.",
      );
    } catch {
      setIssue("Could not save the layout.");
    } finally {
      saving.current = false;
    }
    return false;
  }

  function detachable(key: string) {
    if (store.canDetach(key)) return true;
    setIssue(
      "Finish or discard this chat’s compact draft before changing the panel.",
    );
    return false;
  }

  async function choose(panel: Panel) {
    if (!picker || (picker.kind === "replace" && !detachable(picker.key)))
      return;
    try {
      const next = choosePanel(panels, picker, panel);
      if (
        await save(
          { panels: next },
          picker.kind === "replace" ? picker.key : undefined,
        )
      )
        setPicker(null);
    } catch (err) {
      setIssue(err instanceof Error ? err.message : "Selection unavailable.");
    }
  }

  if (typeof AgentChat !== "function")
    return (
      <Text style={{ color: theme.colors.foreground }}>
        Update Paseo to use embedded chats.
      </Text>
    );
  if (layout.compact)
    return (
      <Text style={{ color: theme.colors.foreground }}>
        Widen the window to open this board.
      </Text>
    );
  const modes: Board["mode"][] =
    Platform.OS === "web" ? ["focus", "compact", "full"] : ["focus", "full"];
  const resolvedMode = modes.includes(board.mode) ? board.mode : "full";

  function card(panel: Panel) {
    const key = panelKey(panel);
    const index = panels.findIndex((p) => panelKey(p) === key);
    const host = hosts.find((h) => h.serverId === panel.hostId);
    const ref = host?.status === "online" ? refs.get(key) : undefined;
    const active = writing === key;
    return (
      <View
        key={key}
        style={{
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          borderWidth: 1,
          borderColor: theme.colors.border,
          borderRadius: 7,
          overflow: "hidden",
          backgroundColor: theme.colors.surface0,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 5,
            paddingHorizontal: 7,
            paddingVertical: 3,
          }}
        >
          {ref && host ? (
            <Name agent={ref} host={host.label} theme={theme} />
          ) : (
            <Text style={{ flex: 1, color: theme.colors.foregroundMuted }}>
              Unavailable · {host?.label ?? "Unknown host"}
            </Text>
          )}
          {editing && !focus ? (
            <>
              <Button
                label="←"
                accessibilityLabel="Move earlier"
                theme={theme}
                disabled={busy || index === 0}
                action={() => void save({ panels: movePanel(panels, key, -1) })}
              />
              <Button
                label="→"
                accessibilityLabel="Move later"
                theme={theme}
                disabled={busy || index === panels.length - 1}
                action={() => void save({ panels: movePanel(panels, key, 1) })}
              />
              <Button
                label="Change"
                theme={theme}
                disabled={busy}
                action={() => {
                  if (detachable(key)) {
                    setIssue("");
                    setPicker({ kind: "replace", key });
                  }
                }}
              />
              <Button
                label="Hide"
                theme={theme}
                disabled={busy}
                action={() => {
                  if (detachable(key))
                    void save(
                      {
                        panels: panels.filter((p) => panelKey(p) !== key),
                      },
                      key,
                    );
                }}
              />
              <Button
                label="Discard draft"
                theme={theme}
                disabled={busy}
                action={() => {
                  store.discard(key);
                  setIssue(
                    store.canDetach(key)
                      ? ""
                      : "Wait for the pending operation to finish.",
                  );
                }}
              />
            </>
          ) : (
            <>
              {resolvedMode === "focus" && !focus && ref && (
                <Button
                  label={active ? "Read" : "Write"}
                  theme={theme}
                  action={() => setWriting(active ? "" : key)}
                />
              )}
              {ref && (
                <Button
                  label={focus ? "Restore" : "Expand"}
                  theme={theme}
                  action={() => setExpanded(focus ? "" : key)}
                />
              )}
            </>
          )}
        </View>
        {ref && host && (
          <LiveChat
            agent={ref}
            host={host.label}
            mode={resolvedMode}
            writing={active}
            expanded={!!focus}
            store={store}
            theme={theme}
          />
        )}
      </View>
    );
  }

  return (
    <View
      style={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        padding: 5,
        gap: 5,
        backgroundColor: theme.colors.surface0,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 5,
          flexWrap: "wrap",
        }}
      >
        {focus ? (
          <Button
            label="Back to board"
            theme={theme}
            action={() => setExpanded("")}
          />
        ) : (
          <>
            {modes.map((mode) => (
              <Button
                key={mode}
                label={mode[0].toUpperCase() + mode.slice(1)}
                theme={theme}
                disabled={busy}
                selected={resolvedMode === mode}
                action={() => void save({ mode })}
              />
            ))}
            <View style={{ flex: 1 }} />
            {editing && (
              <>
                <Text style={{ color: theme.colors.foregroundMuted }}>
                  Columns
                </Text>
                {[1, 2, 3, 4, 5].map((n) => (
                  <Button
                    key={n}
                    label={String(n)}
                    theme={theme}
                    disabled={busy}
                    selected={board.columns === n}
                    action={() => void save({ columns: n })}
                  />
                ))}
              </>
            )}
            <Button
              label="Add chat"
              theme={theme}
              disabled={busy || panels.length >= MAX_PANELS}
              action={() => {
                setIssue("");
                setPicker({ kind: "add" });
              }}
            />
            <Button
              label={editing ? "Done" : "Edit layout"}
              theme={theme}
              disabled={busy}
              action={() => setEditing(!editing)}
            />
            <Text style={{ color: theme.colors.foregroundMuted }}>
              {panels.length}/{MAX_PANELS}
            </Text>
          </>
        )}
      </View>
      {!!(issue || settings.saveError) && (
        <Text style={{ color: theme.colors.foreground }}>
          {issue || settings.saveError}
        </Text>
      )}
      {(settings.status === "invalid" || settings.status === "error") && (
        <Text style={{ color: theme.colors.foreground }}>{settings.error}</Text>
      )}
      {settings.status === "invalid" && (
        <Button
          label="Reset invalid layout"
          theme={theme}
          disabled={settings.saving}
          action={async () => {
            try {
              const accepted = await settings.reset();
              if (!accepted) throw new Error();
              setIssue("");
              setPicker(null);
              setEditing(false);
              setExpanded("");
              setWriting("");
            } catch {
              setIssue(
                "Could not reset the saved layout. Reopen the board and try again.",
              );
            }
          }}
        />
      )}
      {settings.status === "ready" && hiddenDraftCount > 0 && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
          <Text style={{ color: theme.colors.foregroundMuted }}>
            Add the removed chat again to recover its draft.
          </Text>
          <Button
            label={`Discard hidden drafts (${hiddenDraftCount})`}
            theme={theme}
            action={() => {
              for (const key of store.hiddenIdleKeys(keys)) store.discard(key);
            }}
          />
        </View>
      )}
      {rows.map((row, i) => (
        <View
          key={i}
          style={{ flex: 1, flexDirection: "row", minHeight: 0, gap: 5 }}
        >
          {row.map(card)}
          {Array.from({ length: columns - row.length }, (_, j) => (
            <View key={`blank-${j}`} style={{ flex: 1 }} />
          ))}
        </View>
      ))}
      {!panels.length && settings.status === "ready" && (
        <Text style={{ color: theme.colors.foregroundMuted, padding: 12 }}>
          Choose Add chat to open an existing conversation.
        </Text>
      )}
      {picker && (
        <Picker
          hosts={hosts}
          theme={theme}
          existing={panels.filter(
            (p) => picker.kind !== "replace" || panelKey(p) !== picker.key,
          )}
          choose={choose}
          close={() => setPicker(null)}
          disabled={busy}
          error={issue}
        />
      )}
    </View>
  );
}
