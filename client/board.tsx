import { useEffect, useRef, useState, useSyncExternalStore } from "react";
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
import { AgentChat } from "@getpaseo/plugin/client/ui";
import {
  activeBoard,
  allPanelKeys,
  ARRANGEMENT_CHOICES,
  choosePanel,
  COLUMN_CHOICES,
  createBoard,
  DEFAULT_FONT_SCALE,
  deleteBoard,
  distinguishHosts,
  hostGroups,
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
import { Button, surfaceColors, type Theme } from "./controls";
import {
  LiveChat,
  CardHeaderIdentity,
  CardDiscardDraftButton,
  NewBoardModal,
} from "./chat-card";
import { DraftStore } from "./drafts";
import { PromptHistoryStore } from "./history";
import { Picker } from "./picker";
import { UsageStore } from "./usage";
import { UsageModal, UsageToolbarButton } from "./usage-ui";

import { CardFrame, useCardMove } from "./card-frame";
import { Team, type TeamDraft } from "./team";
import { Panes } from "./panes";
import { BoardTools, type BoardTool } from "./tools";
const settingsDefinition = defineSettings({
  id: "board",
  scope: "device",
  version: 2,
  schema: workspaceSchema,
  migrate: migrateWorkspace,
});
const initial = workspaceSchema.parse({});
const HOST_COLORS = ["#418bc7", "#d89744", "#9971d6", "#309b87", "#c85b8a"];
const USAGE_POLL_MS = 180_000;

export function MultiHostScreen({ theme, layout }: PluginScreenProps) {
  const colors = surfaceColors(theme);
  const hosts = distinguishHosts(useHosts());
  const settings = useSettings(settingsDefinition);
  const workspace = settings.status === "ready" ? settings.values : initial;
  const board = activeBoard(workspace);
  const panels = board.panels ?? [];
  const keys = new Set(panels.map(panelKey));
  const workspaceKeys = allPanelKeys(workspace);
  const [savedTasks, setSavedTasks] = useState(
    () => new Map<string, TeamDraft>(),
  );
  const [team, setTeam] = useState(false);
  const [tool, setTool] = useState<BoardTool | null>(null);
  const grouped = useAgents({
    groupBy: (a) => JSON.stringify([a.hostId, a.title ?? a.provider]),
    where: (a) =>
      (tool === "Drafts" && !a.background && !a.parentAgentId) ||
      keys.has(panelKey({ hostId: a.hostId, agentId: a.id })),
  });
  const matches = grouped.flatMap((group) => group.items);
  const duplicateKeys = new Set(
    grouped
      .filter((group) => group.items.length > 1)
      .flatMap((group) => group.items.map((ref) => ref.key)),
  );
  const refs = new Map(
    matches.map((a) => [panelKey({ hostId: a.hostId, agentId: a.id }), a]),
  );
  const alerts = useAgents({
    where: (a) =>
      (a.requiresAttention || a.status === "error") &&
      workspaceKeys.has(panelKey({ hostId: a.hostId, agentId: a.id })),
  });
  const flagged = new Set(
    alerts.map((a) => panelKey({ hostId: a.hostId, agentId: a.id })),
  );
  const countAlerts = (items: readonly Panel[] | null) =>
    items?.filter((p) => flagged.has(panelKey(p))).length ?? 0;
  const [template, setTemplate] = useState(0);

  const [activeKey, setActiveKey] = useState("");
  const [attention, setAttention] = useState(false);
  const [spot, setSpot] = useState("");
  const [lastOnline, setLastOnline] = useState(() => new Map<string, number>());
  const connected = useRef<string[]>([]);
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
  const move = useCardMove();
  const { selectedMoveKey, setSelectedMoveKey, clearDragState } = move;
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

  useEffect(() => {
    const online = onlineHostKey ? onlineHostKey.split("\0") : [];
    const lost = connected.current.filter((id) => !online.includes(id));
    connected.current = online;
    if (lost.length) {
      const now = Date.now();
      setLastOnline((previous) => {
        const next = new Map(previous);
        for (const id of lost) next.set(id, now);
        return next;
      });
    }
  }, [onlineHostKey]);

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
  const narrow = layout.compact;
  const ordered =
    board.arrangement === "hosts" ? hostGroups(panels).flat() : panels;
  const candidates =
    attention && !editing
      ? ordered.filter((p) => flagged.has(panelKey(p)))
      : ordered;
  const chosen = panels.find((p) => panelKey(p) === activeKey);
  const visible = focus
    ? panels.filter((p) => panelKey(p) === focus)
    : narrow && !editing
      ? chosen && candidates.includes(chosen)
        ? [chosen]
        : candidates.slice(0, 1)
      : candidates;
  const minRowHeight =
    (editing ? 135 : 108) + Math.round(workspace.fontScale * 0.72);
  const overlay = !!(team || tool || picker || usageOpen || creatingBoard);
  const rootRef = useRef<View>(null);
  function activate(key: string) {
    setActiveKey(key);
    if (board.mode === "focus") setWriting(key);
    if (Platform.OS === "web")
      requestAnimationFrame(() => {
        const cards =
          (
            rootRef.current as unknown as HTMLElement | null
          )?.querySelectorAll<HTMLElement>("[data-panel-key]") ?? [];
        for (const el of Array.from(cards))
          if (el.dataset.panelKey === key) {
            el.scrollIntoView({ block: "nearest" });
            (el.querySelector("textarea") ?? el).focus();
          }
      });
  }
  useEffect(() => {
    if (Platform.OS !== "web" || overlay || busy) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.isComposing ||
        e.repeat ||
        e.ctrlKey ||
        e.metaKey ||
        !e.altKey ||
        !/^Digit[0-9]$/.test(e.code) ||
        document.querySelector('dialog[open], [role="dialog"]') ||
        !(rootRef.current as unknown as HTMLElement | null)?.getClientRects()
          .length
      )
        return;
      const idx = (Number(e.code.slice(-1)) || 10) - 1;
      if (e.shiftKey) {
        const target = workspace.boards[idx];
        if (!target) return;
        void handleSelectBoard(target.id);
      } else {
        const panel = candidates[idx];
        if (!panel) return;
        setExpanded("");
        activate(panelKey(panel));
      }
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });
  useEffect(() => {
    setSpot("");
    setAttention(false);
    setActiveKey("");
    setWriting("");
    setExpanded("");
    clearDragState();
  }, [board.id]);
  async function openDraft(panel: Panel) {
    const key = panelKey(panel);
    const target = keys.has(key)
      ? board
      : workspace.boards.find((b) =>
          b.panels?.some((p) => panelKey(p) === key),
        );
    if (
      !refs.has(key) ||
      !hosts.some((h) => h.serverId === panel.hostId && h.status === "online")
    )
      return false;
    if (!target && panels.length >= MAX_PANELS) return false;
    const next = target ? switchBoard(workspace, target.id) : workspace;
    if (
      !(await saveWorkspace(
        updateActiveBoard(next, {
          mode: "compact",
          ...(!target ? { panels: [...panels, panel] } : {}),
        }),
      ))
    )
      return false;
    setEditing(false);
    setExpanded("");
    setAttention(false);
    if (Platform.OS === "web") requestAnimationFrame(() => activate(key));
    else setActiveKey(key);
    return true;
  }

  useEffect(() => {
    if (!editing || focus) clearDragState();
  }, [editing, focus]);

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
      if (await saveBoard({ panels: next }, detaching)) {
        if (picker.kind === "add" && next.length < template)
          setPicker({ kind: "add" });
        else {
          setPicker(null);
          setTemplate(0);
        }
      }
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
    if (savedTasks.has(board.id)) {
      setIssue("Finish or discard the saved task before deleting this board.");
      return;
    }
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
  const modes: Board["mode"][] =
    Platform.OS === "web" ? ["focus", "compact", "full"] : ["focus", "full"];
  const resolvedMode = modes.includes(board.mode) ? board.mode : "full";

  const hostColumns =
    board.arrangement === "hosts" && !narrow && !spot && !focus;
  const hostColors = new Map(
    hosts
      .map((h) => h.serverId)
      .sort()
      .map((id, i) => [id, HOST_COLORS[i % HOST_COLORS.length]]),
  );
  function card(panel: Panel) {
    const key = panelKey(panel);
    const index = panels.findIndex((p) => panelKey(p) === key);
    const host = hosts.find((h) => h.serverId === panel.hostId);
    const ref = host?.status === "online" ? refs.get(key) : undefined;
    const active = writing === key;
    const selected = activeKey === key || narrow;
    const last = lastOnline.get(panel.hostId);
    const hostTint = hostColors.get(panel.hostId) ?? colors.border;
    const canReorder =
      editing && !focus && panels.length > 1 && !busy && !hostColumns;
    const isSelected = canReorder && selectedMoveKey === key;
    const isSwapTarget =
      canReorder && Boolean(selectedMoveKey) && selectedMoveKey !== key;
    const identityNode =
      ref && host ? (
        <CardHeaderIdentity
          agent={ref}
          duplicate={duplicateKeys.has(ref.key)}
          host={host.label}
          minimal={workspace.minimal}
          showUsage={workspace.showUsage && !editing && !workspace.minimal}
          fontScale={workspace.fontScale}
          usageStore={usageStore}
          theme={theme}
          onOpenUsage={openUsageModal}
        />
      ) : (
        <Text style={{ flex: 1, fontSize: 11, color: colors.foregroundMuted }}>
          {host?.label ?? "Unknown host"} ·{" "}
          {host?.status === "connecting"
            ? "Reconnecting"
            : host?.status === "online"
              ? "Chat unavailable"
              : "Offline"}
          {last && host?.status !== "online"
            ? " · Last online " + new Date(last).toLocaleTimeString()
            : ""}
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
          {!selectedMoveKey && !hostColumns && (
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
          {!focus &&
            !narrow &&
            !workspace.minimal &&
            panels.length > 1 &&
            ref && (
              <Button
                label={spot === key ? "Unpin" : "Spotlight"}
                icon={spot === key ? "PinOff" : "Pin"}
                iconOnly
                variant="plain"
                selected={spot === key}
                theme={theme}
                action={() => setSpot(spot === key ? "" : key)}
              />
            )}
          {workspace.autoHide &&
            !selected &&
            resolvedMode === "compact" &&
            !focus &&
            ref && (
              <Button
                label="Write"
                theme={theme}
                action={() => activate(key)}
              />
            )}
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
              icon={focus ? "Minimize2" : "Maximize2"}
              iconOnly
              variant="plain"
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
          collapseInput={workspace.autoHide && !selected && !focus}
          expanded={!!focus}
          fontScale={workspace.fontScale}
          store={store}
          historyStore={historyStore}
          theme={theme}
        />
      ) : null;

    return (
      <CardFrame
        key={key}
        panelId={key}
        theme={theme}
        selected={selected}
        hostTint={hostTint}
        editing={editing && !focus}
        canReorder={canReorder}
        move={move}
        activate={setActiveKey}
        swap={handleSwapPanels}
        identity={identityNode}
        actions={headerActions}
      >
        {chatBody}
      </CardFrame>
    );
  }

  return (
    <View
      ref={rootRef}
      style={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        padding: narrow ? 5 : 8,
        gap: 8,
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
            icon="ArrowLeft"
            variant="plain"
            theme={theme}
            action={() => setExpanded("")}
          />
        ) : (
          <>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                flexWrap: "wrap",
                backgroundColor: colors.surface2,
                padding: 2,
                borderRadius: 8,
                maxWidth: "100%",
              }}
            >
              {workspace.boards.map((item) => (
                <Button
                  key={item.id}
                  label={
                    item.name +
                    (countAlerts(item.panels)
                      ? " · " + countAlerts(item.panels)
                      : "")
                  }
                  accessibilityLabel={`Switch to board ${item.name}`}
                  theme={theme}
                  disabled={busy}
                  selected={item.id === board.id}
                  variant="segment"
                  action={() => void handleSelectBoard(item.id)}
                />
              ))}
              {workspace.boards.length < MAX_BOARDS && (
                <Button
                  label="+"
                  accessibilityLabel="New board"
                  icon="Plus"
                  iconOnly
                  variant="plain"
                  theme={theme}
                  disabled={busy}
                  action={() => {
                    setIssue("");
                    setCreatingBoard(true);
                  }}
                />
              )}
            </View>
            <View
              style={{
                width: 1,
                height: 16,
                backgroundColor: colors.border,
                marginHorizontal: 2,
              }}
            />
            <Button
              label={
                "Attention" +
                (countAlerts(panels) ? " · " + countAlerts(panels) : "")
              }
              accessibilityLabel="Attention"
              icon="Inbox"
              iconOnly={narrow && !countAlerts(panels)}
              variant="plain"
              theme={theme}
              selected={attention}
              action={() => {
                setAttention(!attention);
                setSpot("");
                setEditing(false);
              }}
            />
            <Button
              theme={theme}
              label={savedTasks.has(board.id) ? "Resume task" : "Tasks"}
              accessibilityLabel="Board tasks"
              icon="PanelsTopLeft"
              iconOnly={narrow}
              variant="plain"
              disabled={!panels.length && !savedTasks.has(board.id)}
              action={() => setTeam(true)}
            />
            <Button
              label="Drafts"
              icon="NotebookPen"
              variant="plain"
              iconOnly={narrow}
              theme={theme}
              action={() => setTool("Drafts")}
            />
            <Button
              label="Settings"
              accessibilityLabel="Board settings"
              icon="Settings2"
              iconOnly
              variant="plain"
              theme={theme}
              action={() => setTool("Layout")}
            />
            {(!workspace.minimal || editing) && (
              <View
                style={{
                  flexDirection: "row",
                  gap: 1,
                  padding: 2,
                  borderRadius: 8,
                  backgroundColor: colors.surface2,
                }}
              >
                {modes.map((mode) => (
                  <Button
                    key={mode}
                    variant="segment"
                    label={mode[0].toUpperCase() + mode.slice(1)}
                    theme={theme}
                    disabled={busy}
                    selected={resolvedMode === mode}
                    action={() => void saveBoard({ mode })}
                  />
                ))}
              </View>
            )}
            <View style={{ flex: 1 }} />
            {!workspace.minimal && (!narrow || editing) && (
              <>
                <Button
                  label="A−"
                  variant="plain"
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
                  variant="plain"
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
              </>
            )}
            <Button
              label="Add chat"
              icon="MessageSquarePlus"
              iconOnly={narrow}
              variant="primary"
              theme={theme}
              disabled={busy || panels.length >= MAX_PANELS}
              action={() => {
                setIssue("");
                setPicker({ kind: "add" });
              }}
            />
            <Button
              label={editing ? "Done" : "Edit layout"}
              icon={editing ? "Check" : "LayoutGrid"}
              variant="plain"
              iconOnly={!editing && narrow}
              theme={theme}
              disabled={busy}
              selected={editing}
              action={() => {
                setEditing(!editing);
                setSpot("");
                setAttention(false);
              }}
            />
            {!narrow && (
              <Text style={{ fontSize: 11, color: colors.foregroundMuted }}>
                {panels.length}/{MAX_PANELS}
              </Text>
            )}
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
          <Button
            label="Equal sizes"
            theme={theme}
            disabled={busy || !board.sizes}
            action={() => void saveBoard({ sizes: {} })}
          />
          {ARRANGEMENT_CHOICES.map((arrangement: BoardArrangement) => (
            <Button
              key={arrangement}
              label={
                arrangement === "hosts"
                  ? "By host"
                  : arrangement === "grid"
                    ? "Grid"
                    : arrangement === "tall-left"
                      ? "Tall left"
                      : "Tall right"
              }
              theme={theme}
              disabled={busy}
              selected={board.arrangement === arrangement}
              action={() => {
                clearDragState();
                void saveBoard({ arrangement });
              }}
            />
          ))}
          {!hostColumns && (
            <>
              {" "}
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
            </>
          )}
          {panels.length > 1 && !hostColumns && (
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
      {narrow && !focus && !editing && candidates.length > 1 && (
        <View style={{ flexDirection: "row", gap: 5, alignItems: "center" }}>
          <Button
            label="Previous"
            theme={theme}
            action={() =>
              activate(
                panelKey(
                  candidates[
                    (candidates.indexOf(visible[0]) + candidates.length - 1) %
                      candidates.length
                  ],
                ),
              )
            }
          />
          <Text style={{ color: colors.foreground }}>
            {candidates.indexOf(visible[0]) + 1} / {candidates.length}
          </Text>
          <Button
            label="Next"
            theme={theme}
            action={() =>
              activate(
                panelKey(
                  candidates[
                    (candidates.indexOf(visible[0]) + 1) % candidates.length
                  ],
                ),
              )
            }
          />
        </View>
      )}
      {attention && !visible.length && (
        <Text style={{ color: colors.foreground }}>
          No conversations need attention.
        </Text>
      )}
      {visible.length > 0 && (
        <Panes
          key={board.id}
          board={board}
          panels={visible}
          spotlight={editing || focus ? "" : spot}
          minimum={minRowHeight}
          card={card}
          editable={!busy && !focus && !attention}
          narrow={narrow}
          accent={colors.accent}
          save={(sizes) => void saveBoard({ sizes })}
        />
      )}
      {team && (
        <Team
          panels={panels}
          refs={refs}
          hosts={hosts}
          theme={theme}
          narrow={narrow}
          previous={savedTasks.get(board.id)}
          close={(snapshot) => {
            setSavedTasks((previous) => {
              const next = new Map(previous);
              if (snapshot) next.set(board.id, snapshot);
              else next.delete(board.id);
              return next;
            });
            setTeam(false);
          }}
          open={(key) => {
            setTeam(false);
            setAttention(false);
            setExpanded(key);
          }}
        />
      )}
      {tool && (
        <BoardTools
          onTemplate={async (count) => {
            const columns = count <= 4 ? 2 : count === 6 ? 3 : 4;
            if (await saveBoard({ arrangement: "grid", columns, sizes: {} })) {
              setTool(null);
              setEditing(false);
              setSpot("");
              setAttention(false);
              if (panels.length < count) {
                setTemplate(count);
                setPicker({ kind: "add" });
              }
            }
          }}
          tool={tool}
          store={store}
          workspace={workspace}
          hosts={hosts}
          refs={refs}
          theme={theme}
          save={saveWorkspace}
          hasSavedTasks={savedTasks.size > 0}
          restore={openDraft}
          close={() => setTool(null)}
          busy={busy}
        />
      )}
      {!panels.length && settings.status === "ready" && (
        <Text style={{ color: colors.foregroundMuted, padding: 12 }}>
          Choose Add chat to open an existing conversation.
        </Text>
      )}
      {picker && (
        <Picker
          goal={template}
          hosts={hosts}
          theme={theme}
          existing={panels.filter(
            (p) => picker.kind !== "replace" || panelKey(p) !== picker.key,
          )}
          choose={choose}
          close={() => {
            setPicker(null);
            setTemplate(0);
          }}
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
          onCreate={(name, duplicate) =>
            void handleCreateBoard(name, duplicate)
          }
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
