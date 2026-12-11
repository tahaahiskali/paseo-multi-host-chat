import {
  memo,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
} from "react";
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
  ARRANGEMENT_CHOICES,
  choosePanel,
  COLUMN_CHOICES,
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
  partitionBoardRows,
  partitionTallLayout,
  renameBoard,
  resetUsageProviderOverrides,
  setUsageProviderVisibility,
  stepFontScale,
  swapPanels,
  switchBoard,
  updateActiveBoard,
  workspaceSchema,
  type Board,
  type BoardArrangement,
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
import { DraftStore, hasAttachments } from "./drafts";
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
      return Boolean(d.text.trim()) || hasAttachments(d);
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
  const [selectedMoveKey, setSelectedMoveKey] = useState("");
  const [draggingKey, setDraggingKey] = useState("");
  const [dragOverKey, setDragOverKey] = useState("");
  const draggingKeyRef = useRef("");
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
  const tallSplit =
    !focus && board.arrangement !== "grid"
      ? partitionTallLayout(visible, board.arrangement, board.columns)
      : null;
  const minRowHeight =
    (editing ? 128 : 94) + Math.round(workspace.fontScale * 0.72);
  const rows = tallSplit ? [] : partitionBoardRows(visible, board.columns);

  useEffect(() => {
    if (!editing || focus) {
      setSelectedMoveKey("");
      setDraggingKey("");
      setDragOverKey("");
      draggingKeyRef.current = "";
    }
  }, [editing, focus, board.id]);

  function clearDragState() {
    setSelectedMoveKey("");
    setDraggingKey("");
    setDragOverKey("");
    draggingKeyRef.current = "";
  }

  async function handleSwapPanels(fromKey: string, toKey: string) {
    clearDragState();
    if (!fromKey || !toKey || fromKey === toKey) return;
    await saveBoard({ panels: swapPanels(panels, fromKey, toKey) });
  }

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
    const canReorder = editing && !focus && panels.length > 1 && !busy;
    const isSelected = editing && !focus && selectedMoveKey === key;
    const isSwapTarget =
      editing && !focus && Boolean(selectedMoveKey) && selectedMoveKey !== key;
    const isDragging = editing && !focus && draggingKey === key;
    const isDragOver =
      editing && !focus && dragOverKey === key && draggingKey !== key;
    const highlighted = isSelected || isDragOver;

    const identityNode =
      ref && host ? (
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
      );

    const headerActions =
      editing && !focus ? (
        <>
          {isSelected && (
            <Button
              label="Selected"
              accessibilityLabel="Cancel move selection"
              theme={theme}
              selected
              disabled={busy}
              action={() => setSelectedMoveKey("")}
            />
          )}
          {isSwapTarget && (
            <Button
              label="Place here"
              accessibilityLabel="Place selected chat here"
              theme={theme}
              selected
              disabled={busy}
              action={() => void handleSwapPanels(selectedMoveKey, key)}
            />
          )}
          {!selectedMoveKey && (
            <>
              <Button
                label="←"
                accessibilityLabel="Move earlier"
                theme={theme}
                disabled={busy || index === 0}
                action={() => {
                  clearDragState();
                  void saveBoard({ panels: movePanel(panels, key, -1) });
                }}
              />
              <Button
                label="→"
                accessibilityLabel="Move later"
                theme={theme}
                disabled={busy || index === panels.length - 1}
                action={() => {
                  clearDragState();
                  void saveBoard({ panels: movePanel(panels, key, 1) });
                }}
              />
            </>
          )}
          <Button
            label="Change"
            theme={theme}
            disabled={busy}
            action={() => {
              clearDragState();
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
              clearDragState();
              void handleHidePanel(key);
            }}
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
      );

    const chatBody =
      ref && host ? (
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
      ) : null;

    if (Platform.OS === "web") {
      return (
        <div
          key={key}
          data-testid="mhc-card"
          data-panel-key={key}
          onDragOver={(event: DragEvent<HTMLDivElement>) => {
            if (!editing || focus) return;
            const activeDrag = draggingKeyRef.current;
            if (!activeDrag || activeDrag === key) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            if (dragOverKey !== key) setDragOverKey(key);
          }}
          onDragLeave={(event: DragEvent<HTMLDivElement>) => {
            if (
              event.relatedTarget instanceof Node &&
              event.currentTarget.contains(event.relatedTarget)
            )
              return;
            if (dragOverKey === key) setDragOverKey("");
          }}
          onDrop={(event: DragEvent<HTMLDivElement>) => {
            if (!editing || focus) return;
            const activeDrag =
              draggingKeyRef.current ||
              event.dataTransfer?.getData("application/x-mhc-panel") ||
              "";
            if (!activeDrag || activeDrag === key) return;
            event.preventDefault();
            event.stopPropagation();
            void handleSwapPanels(activeDrag, key);
          }}
          style={{
            display: "flex",
            flexDirection: "column",
            flex: 1,
            minWidth: 0,
            minHeight: 0,
            boxSizing: "border-box",
            border: `1px solid ${highlighted ? colors.accent : colors.border}`,
            outline: highlighted
              ? `2px solid ${colors.accent}`
              : isSwapTarget
                ? `1px dashed ${colors.accent}`
                : "none",
            outlineOffset: -2,
            borderRadius: 7,
            overflow: "hidden",
            containerType: "size",
            backgroundColor: colors.surface0,
            opacity: isDragging ? 0.6 : 1,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              flexWrap: editing ? "wrap" : "nowrap",
              gap: 5,
              paddingHorizontal: 8,
              paddingVertical: 4,
              borderBottomWidth: 1,
              borderColor: highlighted ? colors.accent : colors.border,
              backgroundColor: colors.surface1,
            }}
          >
            <div
              data-testid="mhc-drag-handle"
              draggable={canReorder}
              role={canReorder ? "button" : undefined}
              tabIndex={canReorder ? 0 : undefined}
              aria-label={
                canReorder
                  ? isSelected
                    ? "Selected card to move"
                    : isSwapTarget
                      ? "Swap selected card into this position"
                      : "Drag or click to reorder card"
                  : undefined
              }
              title={
                canReorder
                  ? "Drag onto another card or click two cards to swap"
                  : undefined
              }
              onDragStart={(event: DragEvent<HTMLDivElement>) => {
                if (!canReorder) return;
                draggingKeyRef.current = key;
                setDraggingKey(key);
                setSelectedMoveKey("");
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("application/x-mhc-panel", key);
              }}
              onDragEnd={() => {
                draggingKeyRef.current = "";
                setDraggingKey("");
                setDragOverKey("");
              }}
              onClick={() => {
                if (!canReorder) return;
                if (!selectedMoveKey) setSelectedMoveKey(key);
                else if (selectedMoveKey === key) setSelectedMoveKey("");
                else void handleSwapPanels(selectedMoveKey, key);
              }}
              onKeyDown={(event) => {
                if (!canReorder) return;
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  if (!selectedMoveKey) setSelectedMoveKey(key);
                  else if (selectedMoveKey === key) setSelectedMoveKey("");
                  else void handleSwapPanels(selectedMoveKey, key);
                }
              }}
              style={{
                display: "flex",
                flex: editing ? "1 1 130px" : 1,
                minWidth: 0,
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                cursor: canReorder
                  ? isDragging
                    ? "grabbing"
                    : isSwapTarget
                      ? "pointer"
                      : "grab"
                  : "default",
                userSelect: canReorder ? "none" : "auto",
              }}
            >
              {canReorder && (
                <Text
                  style={{
                    fontSize: 12,
                    color: highlighted ? colors.accent : colors.foregroundMuted,
                    fontWeight: "700",
                    lineHeight: 14,
                  }}
                >
                  ⋮⋮
                </Text>
              )}
              {identityNode}
            </div>
            {editing ? (
              <div
                style={{
                  display: "flex",
                  gap: 4,
                  minWidth: 0,
                  maxWidth: "100%",
                  flexWrap: "wrap",
                }}
              >
                {headerActions}
              </div>
            ) : (
              headerActions
            )}
          </View>
          {chatBody}
        </div>
      );
    }

    return (
      <View
        key={key}
        testID="mhc-card"
        style={{
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          borderWidth: 1,
          borderColor: highlighted ? colors.accent : colors.border,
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
            borderColor: highlighted ? colors.accent : colors.border,
            backgroundColor: colors.surface1,
          }}
        >
          {identityNode}
          {headerActions}
        </View>
        {chatBody}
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
            Layout
          </Text>
          {ARRANGEMENT_CHOICES.map((arrangement: BoardArrangement) => (
            <Button
              key={arrangement}
              label={
                arrangement === "grid"
                  ? "Grid"
                  : arrangement === "tall-left"
                    ? "Tall left"
                    : "Tall right"
              }
              theme={theme}
              disabled={busy}
              selected={board.arrangement === arrangement}
              action={() => void saveBoard({ arrangement })}
            />
          ))}
          <Text style={{ fontSize: 11, color: colors.foregroundMuted }}>
            Columns
          </Text>
          {COLUMN_CHOICES.map((choice) => (
            <Button
              key={String(choice)}
              label={choice === "auto" ? "Auto" : String(choice)}
              theme={theme}
              disabled={busy}
              selected={board.columns === choice}
              action={() => void saveBoard({ columns: choice })}
            />
          ))}
          {panels.length > 1 && (
            <Text style={{ fontSize: 11, color: colors.foregroundMuted }}>
              {selectedMoveKey
                ? "Click another card or Place here to swap."
                : "Drag a card header or click two cards to swap."}
            </Text>
          )}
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
      {panels.length > 0 && (
        <View style={{ flex: 1, gap: 6, minHeight: 0, overflow: "scroll" }}>
          {tallSplit ? (
            <View
              testID="mhc-tall-layout"
              style={{
                flex: 1,
                flexDirection: "row",
                minHeight:
                  tallSplit.secondaryRows.length * (minRowHeight + 6) - 6,
                gap: 6,
              }}
            >
              {tallSplit.side === "left" && (
                <View
                  testID="mhc-tall-pane"
                  style={{
                    flex: tallSplit.primaryFlex,
                    minWidth: 0,
                    minHeight: 0,
                  }}
                >
                  {card(tallSplit.primary)}
                </View>
              )}
              <View
                testID="mhc-stack-pane"
                style={{
                  flex: tallSplit.secondaryFlex,
                  minWidth: 0,
                  minHeight: 0,
                  gap: 6,
                }}
              >
                {tallSplit.secondaryRows.map((row, i) => (
                  <View
                    key={i}
                    testID="mhc-row"
                    style={{
                      flex: 1,
                      flexDirection: "row",
                      minHeight: 0,
                      gap: 6,
                    }}
                  >
                    {row.map(card)}
                  </View>
                ))}
              </View>
              {tallSplit.side === "right" && (
                <View
                  testID="mhc-tall-pane"
                  style={{
                    flex: tallSplit.primaryFlex,
                    minWidth: 0,
                    minHeight: 0,
                  }}
                >
                  {card(tallSplit.primary)}
                </View>
              )}
            </View>
          ) : (
            rows.map((row, i) => (
              <View
                key={i}
                testID="mhc-row"
                style={{
                  flex: 1,
                  flexDirection: "row",
                  minHeight: minRowHeight,
                  gap: 6,
                }}
              >
                {row.map(card)}
              </View>
            ))
          )}
        </View>
      )}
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
