import { memo, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Platform, Text, TextInput, View } from "react-native";
import { defineSettings } from "@getpaseo/plugin";
import {
  getPaseoClient,
  useAgent,
  useAgents,
  useHosts,
  useSettings,
  type AgentRef,
  type PluginScreenProps,
} from "@getpaseo/plugin/client";
import { AgentChat, Modal, ProviderIcon } from "@getpaseo/plugin/client/ui";
import {
  activeBoard,
  allPanelKeys,
  choosePanel,
  createBoard,
  DEFAULT_FONT_SCALE,
  deleteBoard,
  exclusivePanelKeys,
  MAX_BOARD_NAME,
  MAX_BOARDS,
  MAX_FONT_SCALE,
  MAX_PANELS,
  MIN_FONT_SCALE,
  migrateWorkspace,
  movePanel,
  panelKey,
  renameBoard,
  resetUsageProviderOverrides,
  setUsageProviderVisibility,
  stepFontScale,
  switchBoard,
  updateActiveBoard,
  workspaceSchema,
  type Board,
  type Panel,
  type PickTarget,
  type Workspace,
} from "./layout";
import {
  agentStatusColor,
  Button,
  surfaceColors,
  type Theme,
} from "./controls";
import { CompactComposer } from "./compact-composer";
import { DraftStore } from "./drafts";
import { PromptHistoryStore } from "./history";
import { Picker } from "./picker";
import { UsageStore } from "./usage";
import {
  CardUsageBadge,
  UsageModal,
  UsageToolbarButton,
} from "./usage-ui";

const settingsDefinition = defineSettings({
  id: "board",
  scope: "device",
  version: 2,
  schema: workspaceSchema,
  migrate: migrateWorkspace,
});
const initial = workspaceSchema.parse({});
const fullComposer = { controls: "all" } as const;
const USAGE_POLL_MS = 180_000;

interface LiveProps {
  agent: AgentRef;
  host: string;
  mode: Board["mode"];
  writing: boolean;
  expanded: boolean;
  fontScale: number;
  store: DraftStore;
  historyStore: PromptHistoryStore;
  theme: Theme;
}

const LiveChat = memo(
  function LiveChat({
    agent,
    host,
    mode,
    writing,
    expanded,
    fontScale,
    store,
    historyStore,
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
    const chatScaleStyle =
      Platform.OS === "web" && fontScale !== DEFAULT_FONT_SCALE
        ? ({ zoom: fontScale / 100 } as Record<string, unknown>)
        : undefined;
    return (
      <>
        <View style={[{ flex: 1, minHeight: 0, minWidth: 0 }, chatScaleStyle]}>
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
            historyStore={historyStore}
            fontScale={fontScale}
            label={`${title} on ${host}`}
          />
        )}
      </>
    );
  },
  (prev, next) =>
    prev.agent.hostId === next.agent.hostId &&
    prev.agent.id === next.agent.id &&
    prev.host === next.host &&
    prev.mode === next.mode &&
    prev.writing === next.writing &&
    prev.expanded === next.expanded &&
    prev.fontScale === next.fontScale &&
    prev.store === next.store &&
    prev.historyStore === next.historyStore &&
    prev.theme === next.theme,
);

function CardDiscardDraftButton({
  draftKey,
  store,
  theme,
  disabled,
  onAfterDiscard,
}: {
  draftKey: string;
  store: DraftStore;
  theme: Theme;
  disabled: boolean;
  onAfterDiscard(): void;
}) {
  const hasDraft = useSyncExternalStore(
    (notify) => store.subscribe(draftKey, notify),
    () => {
      const d = store.get(draftKey);
      return Boolean(d.text.trim()) || d.images.length > 0;
    },
    () => false,
  );
  if (!hasDraft) return null;
  return (
    <Button
      label="Discard draft"
      theme={theme}
      disabled={disabled}
      action={() => {
        store.discard(draftKey);
        onAfterDiscard();
      }}
    />
  );
}

function CardHeaderIdentity({
  agent,
  host,
  showUsage,
  fontScale,
  usageStore,
  theme,
  onOpenUsage,
}: {
  agent: AgentRef;
  host: string;
  showUsage: boolean;
  fontScale: number;
  usageStore: UsageStore;
  theme: Theme;
  onOpenUsage(): void;
}) {
  const info = useAgent(agent, (a) => ({
    title: a.title ?? a.provider,
    status: a.status,
    provider: a.provider,
  }));
  const colors = surfaceColors(theme);
  const dotColor = agentStatusColor(theme, info?.status);
  const scale = fontScale / 100;
  return (
    <View
      style={{
        flex: 1,
        minWidth: 0,
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
      }}
    >
      <View
        style={{
          width: 7,
          height: 7,
          borderRadius: 4,
          backgroundColor: dotColor,
        }}
      />
      {typeof ProviderIcon === "function" && !!info?.provider && (
        <ProviderIcon
          provider={info.provider}
          hostId={agent.hostId}
          size={Math.round(13 * scale)}
          color={colors.foregroundMuted}
        />
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          numberOfLines={1}
          style={{
            fontSize: Math.round(12 * scale),
            fontWeight: "600",
            color: colors.foreground,
          }}
        >
          {info?.title ?? "Chat"}
        </Text>
        <Text
          numberOfLines={1}
          style={{
            fontSize: Math.max(9, Math.round(10 * scale)),
            color: colors.foregroundMuted,
          }}
        >
          {host} · {info?.status ?? "loading"}
        </Text>
      </View>
      {showUsage && !!info?.provider && (
        <CardUsageBadge
          hostId={agent.hostId}
          provider={info.provider}
          store={usageStore}
          theme={theme}
          onPress={onOpenUsage}
        />
      )}
    </View>
  );
}

function NewBoardModal({
  theme,
  currentName,
  disabled,
  error,
  onCreate,
  close,
}: {
  theme: Theme;
  currentName: string;
  disabled: boolean;
  error: string;
  onCreate(name: string, duplicate: boolean): void;
  close(): void;
}) {
  const [name, setName] = useState("");
  const [duplicate, setDuplicate] = useState(false);
  const colors = surfaceColors(theme);
  return (
    <Modal
      title="New board"
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Modal.Content scrollable={false}>
        <View style={{ gap: 10 }}>
          <TextInput
            value={name}
            onChangeText={setName}
            onSubmitEditing={() => {
              if (!disabled && name.trim()) onCreate(name, duplicate);
            }}
            maxLength={MAX_BOARD_NAME}
            placeholder="Board name (e.g. Lab + Edge)"
            placeholderTextColor={colors.foregroundMuted}
            accessibilityLabel="New board name"
            style={{
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: 5,
              padding: 8,
              backgroundColor: colors.surface2,
              color: colors.foreground,
            }}
          />
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
            <Button
              label="Start empty"
              theme={theme}
              selected={!duplicate}
              disabled={disabled}
              action={() => setDuplicate(false)}
            />
            <Button
              label={`Duplicate "${currentName}"`}
              theme={theme}
              selected={duplicate}
              disabled={disabled}
              action={() => setDuplicate(true)}
            />
          </View>
          {!!error && (
            <Text style={{ color: colors.statusDanger, fontSize: 11 }}>
              {error}
            </Text>
          )}
          <View
            style={{
              flexDirection: "row",
              justifyContent: "flex-end",
              gap: 6,
            }}
          >
            <Button label="Cancel" theme={theme} action={close} />
            <Button
              label="Create board"
              theme={theme}
              selected
              disabled={disabled || !name.trim()}
              action={() => onCreate(name, duplicate)}
            />
          </View>
        </View>
      </Modal.Content>
    </Modal>
  );
}

export function MultiHostScreen({ theme, layout }: PluginScreenProps) {
  const colors = surfaceColors(theme);
  const hosts = useHosts();
  const settings = useSettings(settingsDefinition);
  const workspace = settings.status === "ready" ? settings.values : initial;
  const board = activeBoard(workspace);
  const panels = board.panels ?? [];
  const keys = new Set(panels.map(panelKey));
  const workspaceKeys = allPanelKeys(workspace);
  const matches = useAgents({
    where: (a) => keys.has(panelKey({ hostId: a.hostId, agentId: a.id })),
  });
  const refs = new Map(
    matches.map((a) => [panelKey({ hostId: a.hostId, agentId: a.id }), a]),
  );
  const [store] = useState(() => new DraftStore());
  const [historyStore] = useState(() => new PromptHistoryStore());
  const [usageStore] = useState(() => new UsageStore());
  const hiddenDraftCount = useSyncExternalStore(
    store.subscribeInventory,
    () => store.hiddenIdleKeys(workspaceKeys).length,
    () => 0,
  );
  const [writing, setWriting] = useState("");
  const [expanded, setExpanded] = useState("");
  const [editing, setEditing] = useState(false);
  const [renameDraft, setRenameDraft] = useState(board.name);
  const [creatingBoard, setCreatingBoard] = useState(false);
  const [usageOpen, setUsageOpen] = useState(false);
  const [picker, setPicker] = useState<PickTarget | null>(null);
  const [issue, setIssue] = useState("");
  const saving = useRef(false);
  const busy = settings.status !== "ready" || settings.saving;

  const onlineHostIds = hosts
    .filter((h) => h.status === "online")
    .map((h) => h.serverId);
  const onlineHostKey = onlineHostIds.join("\0");

  useEffect(() => () => usageStore.dispose(), [usageStore]);

  useEffect(() => {
    const ids = onlineHostKey ? onlineHostKey.split("\0") : [];
    if (!ids.length) return;
    const poll = () => {
      for (const id of ids) {
        void usageStore.refreshHost(id, getPaseoClient);
      }
    };
    poll();
    const timer = setInterval(poll, USAGE_POLL_MS);
    return () => clearInterval(timer);
  }, [onlineHostKey, usageStore]);

  useEffect(() => {
    setRenameDraft(board.name);
  }, [board.id, board.name]);

  const focus = keys.has(expanded) ? expanded : "";
  const visible = focus ? panels.filter((p) => panelKey(p) === focus) : panels;
  const columns = Math.min(board.columns, Math.max(visible.length, 1));
  const rows = Array.from(
    { length: Math.ceil(visible.length / columns) },
    (_, i) => visible.slice(i * columns, (i + 1) * columns),
  );

  async function saveWorkspace(next: Workspace, detachingKey?: string) {
    if (settings.status !== "ready" || settings.saving || saving.current) {
      setIssue("A layout change is pending. Try again in a moment.");
      return false;
    }
    saving.current = true;
    try {
      const persist = () => settings.save(next, settings.revision);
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
    } catch (err) {
      setIssue(
        err instanceof Error && err.message
          ? `Could not save the layout: ${err.message}`
          : "Could not save the layout.",
      );
    } finally {
      saving.current = false;
    }
    return false;
  }

  function saveBoard(change: Partial<Board>, detachingKey?: string) {
    try {
      return saveWorkspace(updateActiveBoard(workspace, change), detachingKey);
    } catch (err) {
      setIssue(
        err instanceof Error && err.message
          ? `Could not update the board: ${err.message}`
          : "Could not update the board.",
      );
      return Promise.resolve(false);
    }
  }

  function isExclusiveToActiveBoard(key: string) {
    for (const other of workspace.boards) {
      if (other.id === board.id) continue;
      if ((other.panels ?? []).some((p) => panelKey(p) === key)) return false;
    }
    return true;
  }

  async function handleHidePanel(key: string) {
    const draft = store.get(key);
    if (draft.busy) {
      setIssue("Wait for the pending send or paste to finish before hiding.");
      return;
    }
    const nextPanels = panels.filter((p) => panelKey(p) !== key);
    // Lock and release empty exclusive entries during the write; panels with an
    // idle draft hide immediately while keeping the draft recoverable in memory.
    const detachingKey =
      isExclusiveToActiveBoard(key) && store.canDetach(key) ? key : undefined;
    if (await saveBoard({ panels: nextPanels }, detachingKey)) {
      if (writing === key) setWriting("");
      if (expanded === key) setExpanded("");
    }
  }

  function detachable(key: string) {
    if (!isExclusiveToActiveBoard(key) || store.canDetach(key)) return true;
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
      const detaching =
        picker.kind === "replace" && isExclusiveToActiveBoard(picker.key)
          ? picker.key
          : undefined;
      if (await saveBoard({ panels: next }, detaching)) setPicker(null);
    } catch (err) {
      setIssue(err instanceof Error ? err.message : "Selection unavailable.");
    }
  }

  async function handleSelectBoard(boardId: string) {
    if (boardId === board.id) return;
    try {
      const next = switchBoard(workspace, boardId);
      if (await saveWorkspace(next)) {
        setExpanded("");
        setWriting("");
        setPicker(null);
      }
    } catch (err) {
      setIssue(err instanceof Error ? err.message : "Board unavailable.");
    }
  }

  async function handleCreateBoard(name: string, duplicate: boolean) {
    try {
      const next = createBoard(workspace, name, {
        duplicateFromId: duplicate ? board.id : undefined,
      });
      if (await saveWorkspace(next)) {
        setCreatingBoard(false);
        setExpanded("");
        setWriting("");
      }
    } catch (err) {
      setIssue(err instanceof Error ? err.message : "Could not create board.");
    }
  }

  async function handleRenameBoard() {
    try {
      const next = renameBoard(workspace, board.id, renameDraft);
      if (next !== workspace) await saveWorkspace(next);
    } catch (err) {
      setIssue(err instanceof Error ? err.message : "Could not rename board.");
    }
  }

  async function handleDeleteBoard() {
    const exclusive = exclusivePanelKeys(workspace, board.id);
    if (exclusive.some((key) => !store.canDetach(key))) {
      setIssue(
        "Finish or discard compact drafts unique to this board before deleting it.",
      );
      return;
    }
    try {
      const next = deleteBoard(workspace, board.id);
      if (await saveWorkspace(next)) {
        setExpanded("");
        setWriting("");
        setPicker(null);
      }
    } catch (err) {
      setIssue(err instanceof Error ? err.message : "Could not delete board.");
    }
  }

  function openUsageModal() {
    setUsageOpen(true);
    for (const id of onlineHostIds) {
      void usageStore.refreshHost(id, getPaseoClient);
    }
  }

  function refreshAllUsage() {
    for (const id of onlineHostIds) {
      void usageStore.refreshHost(id, getPaseoClient, { force: true });
    }
  }

  if (typeof AgentChat !== "function")
    return (
      <Text style={{ color: colors.foreground }}>
        Update Paseo to use embedded chats.
      </Text>
    );
  if (layout.compact)
    return (
      <Text style={{ color: colors.foreground }}>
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
        testID="mhc-card"
        style={{
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: 7,
          overflow: "hidden",
          backgroundColor: colors.surface0,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 5,
            paddingHorizontal: 8,
            paddingVertical: 4,
            borderBottomWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.surface1,
          }}
        >
          {ref && host ? (
            <CardHeaderIdentity
              agent={ref}
              host={host.label}
              showUsage={workspace.showUsage && !editing}
              fontScale={workspace.fontScale}
              usageStore={usageStore}
              theme={theme}
              onOpenUsage={openUsageModal}
            />
          ) : (
            <Text style={{ flex: 1, fontSize: 11, color: colors.foregroundMuted }}>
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
                action={() =>
                  void saveBoard({ panels: movePanel(panels, key, -1) })
                }
              />
              <Button
                label="→"
                accessibilityLabel="Move later"
                theme={theme}
                disabled={busy || index === panels.length - 1}
                action={() =>
                  void saveBoard({ panels: movePanel(panels, key, 1) })
                }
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
                action={() => void handleHidePanel(key)}
              />
              <CardDiscardDraftButton
                draftKey={key}
                store={store}
                theme={theme}
                disabled={busy}
                onAfterDiscard={() =>
                  setIssue(
                    store.canDetach(key)
                      ? ""
                      : "Wait for the pending operation to finish.",
                  )
                }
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
            fontScale={workspace.fontScale}
            store={store}
            historyStore={historyStore}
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
        padding: 6,
        gap: 6,
        backgroundColor: colors.surface0,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 5,
          flexWrap: "wrap",
          paddingHorizontal: 6,
          paddingVertical: 5,
          borderRadius: 7,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.surface1,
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
            {workspace.boards.map((item) => (
              <Button
                key={item.id}
                label={item.name}
                accessibilityLabel={`Switch to board ${item.name}`}
                theme={theme}
                disabled={busy}
                selected={item.id === board.id}
                action={() => void handleSelectBoard(item.id)}
              />
            ))}
            {workspace.boards.length < MAX_BOARDS && (
              <Button
                label="+"
                accessibilityLabel="New board"
                theme={theme}
                disabled={busy}
                action={() => {
                  setIssue("");
                  setCreatingBoard(true);
                }}
              />
            )}
            <View
              style={{
                width: 1,
                height: 16,
                backgroundColor: colors.border,
                marginHorizontal: 2,
              }}
            />
            {modes.map((mode) => (
              <Button
                key={mode}
                label={mode[0].toUpperCase() + mode.slice(1)}
                theme={theme}
                disabled={busy}
                selected={resolvedMode === mode}
                action={() => void saveBoard({ mode })}
              />
            ))}
            <View style={{ flex: 1 }} />
            <Button
              label="A−"
              accessibilityLabel="Decrease text size"
              theme={theme}
              disabled={busy || workspace.fontScale <= MIN_FONT_SCALE}
              action={() =>
                void saveWorkspace({
                  ...workspace,
                  fontScale: stepFontScale(workspace.fontScale, -1),
                })
              }
            />
            {workspace.fontScale !== DEFAULT_FONT_SCALE && (
              <Button
                label={`${workspace.fontScale}%`}
                accessibilityLabel="Reset text size"
                theme={theme}
                disabled={busy}
                action={() =>
                  void saveWorkspace({
                    ...workspace,
                    fontScale: DEFAULT_FONT_SCALE,
                  })
                }
              />
            )}
            <Button
              label="A+"
              accessibilityLabel="Increase text size"
              theme={theme}
              disabled={busy || workspace.fontScale >= MAX_FONT_SCALE}
              action={() =>
                void saveWorkspace({
                  ...workspace,
                  fontScale: stepFontScale(workspace.fontScale, 1),
                })
              }
            />
            <UsageToolbarButton
              hosts={hosts}
              panels={panels}
              usageScope={workspace.usageScope}
              usageOverrides={workspace.usageProviders}
              store={usageStore}
              theme={theme}
              onPress={openUsageModal}
            />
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
              selected={editing}
              action={() => setEditing(!editing)}
            />
            <Text style={{ fontSize: 11, color: colors.foregroundMuted }}>
              {panels.length}/{MAX_PANELS}
            </Text>
          </>
        )}
      </View>

      {editing && !focus && (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            flexWrap: "wrap",
            paddingHorizontal: 8,
            paddingVertical: 5,
            borderRadius: 7,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.surface1,
          }}
        >
          <Text style={{ fontSize: 11, color: colors.foregroundMuted }}>
            Board
          </Text>
          <TextInput
            value={renameDraft}
            onChangeText={setRenameDraft}
            onSubmitEditing={() => {
              if (
                !busy &&
                renameDraft.trim() &&
                renameDraft.trim() !== board.name
              )
                void handleRenameBoard();
            }}
            maxLength={MAX_BOARD_NAME}
            accessibilityLabel="Rename active board"
            style={{
              minWidth: 120,
              maxWidth: 180,
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: 5,
              paddingHorizontal: 7,
              paddingVertical: 3,
              fontSize: 11,
              backgroundColor: colors.surface2,
              color: colors.foreground,
            }}
          />
          <Button
            label="Rename"
            theme={theme}
            disabled={
              busy || !renameDraft.trim() || renameDraft.trim() === board.name
            }
            action={() => void handleRenameBoard()}
          />
          {workspace.boards.length > 1 && (
            <Button
              label="Delete board"
              theme={theme}
              danger
              disabled={busy}
              action={() => void handleDeleteBoard()}
            />
          )}
          <View style={{ flex: 1 }} />
          <Text style={{ fontSize: 11, color: colors.foregroundMuted }}>
            Columns
          </Text>
          {[1, 2, 3, 4, 5].map((n) => (
            <Button
              key={n}
              label={String(n)}
              theme={theme}
              disabled={busy}
              selected={board.columns === n}
              action={() => void saveBoard({ columns: n })}
            />
          ))}
        </View>
      )}

      {!!(issue || settings.saveError) && (
        <View
          style={{
            paddingHorizontal: 8,
            paddingVertical: 5,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: colors.statusDanger,
            backgroundColor: colors.surface1,
          }}
        >
          <Text style={{ fontSize: 11, color: colors.statusDanger }}>
            {issue || settings.saveError}
          </Text>
        </View>
      )}
      {(settings.status === "invalid" || settings.status === "error") && (
        <Text style={{ fontSize: 11, color: colors.statusDanger }}>
          {settings.error}
        </Text>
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
              setCreatingBoard(false);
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
          <Text style={{ fontSize: 11, color: colors.foregroundMuted }}>
            Add the removed chat again to recover its draft.
          </Text>
          <Button
            label={`Discard hidden drafts (${hiddenDraftCount})`}
            theme={theme}
            action={() => {
              for (const key of store.hiddenIdleKeys(workspaceKeys))
                store.discard(key);
            }}
          />
        </View>
      )}
      {rows.map((row, i) => (
        <View
          key={i}
          style={{ flex: 1, flexDirection: "row", minHeight: 0, gap: 6 }}
        >
          {row.map(card)}
          {Array.from({ length: columns - row.length }, (_, j) => (
            <View key={`blank-${j}`} style={{ flex: 1 }} />
          ))}
        </View>
      ))}
      {!panels.length && settings.status === "ready" && (
        <Text style={{ color: colors.foregroundMuted, padding: 12 }}>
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
      {creatingBoard && (
        <NewBoardModal
          theme={theme}
          currentName={board.name}
          disabled={busy}
          error={issue}
          onCreate={(name, duplicate) => void handleCreateBoard(name, duplicate)}
          close={() => setCreatingBoard(false)}
        />
      )}
      {usageOpen && (
        <UsageModal
          hosts={hosts}
          panels={panels}
          store={usageStore}
          theme={theme}
          showUsage={workspace.showUsage}
          usageScope={workspace.usageScope}
          usageOverrides={workspace.usageProviders}
          onToggleShowUsage={() =>
            void saveWorkspace({
              ...workspace,
              showUsage: !workspace.showUsage,
            })
          }
          onToggleUsageScope={() =>
            void saveWorkspace({
              ...workspace,
              usageScope:
                workspace.usageScope === "board" ? "enabled" : "board",
            })
          }
          onToggleProvider={(baseId, nextVisible) =>
            void saveWorkspace(
              setUsageProviderVisibility(workspace, baseId, nextVisible),
            )
          }
          onResetProviders={() =>
            void saveWorkspace(resetUsageProviderOverrides(workspace))
          }
          onRefresh={refreshAllUsage}
          close={() => setUsageOpen(false)}
        />
      )}
    </View>
  );
}
