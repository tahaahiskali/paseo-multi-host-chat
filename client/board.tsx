import { LanguageProvider, useCopy } from "./locales/language";
import { Demo } from "./demo";
import { AttentionNotice } from "./preferences";
import { Recovery } from "./recovery";
import { useWorkspace, useHostStatus } from "./board-state";
import { LayoutEditor } from "./layout-editor";
import { CommandCenter, Profiles, type Profile } from "./command-center";
import { TerminalPicker } from "./terminal";
import { FileDock } from "./file-dock";
import { BoardBar } from "./toolbar";
import { openSession, runSession } from "./session";
import { rememberBoard, syncReturnButtons } from "./return";
import { observeBoardTitle } from "./window-title";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Platform, Text, View } from "react-native";
import {
  useAgents,
  useHosts,
  useWorkspaces,
  type PluginScreenProps,
} from "@getpaseo/plugin/client";
import { AgentChat, ScrollView } from "@getpaseo/plugin/client/ui";
import {
  activeBoard,
  updateActiveBoard,
  allPanelKeys,
  choosePanel,
  createBoard,
  deleteBoard,
  distinguishHosts,
  hostGroups,
  exclusivePanelKeys,
  MAX_PANELS,
  movePanel,
  panelKey,
  renameBoard,
  resetUsageProviderOverrides,
  setUsageProviderVisibility,
  swapPanels,
  switchBoard,
  type Board,
  type Panel,
  type PickTarget,
} from "./layout";
import { Button, surfaceColors } from "./controls";
import {
  LiveChat,
  CardHeaderIdentity,
  CardDiscardDraftButton,
  NewBoardModal,
} from "./chat-card";
import { PromptHistoryStore } from "./history";
import { Picker } from "./picker";
import { UsageModal } from "./usage-ui";

import { CardFrame, useCardMove } from "./card-frame";
import { Team } from "./team";
import { Panes } from "./panes";
import { BoardTools, type BoardTool } from "./tools";
const HOST_COLORS = ["#418bc7", "#d89744", "#9971d6", "#76869c", "#c85b8a"];

// Navigation can mount a fresh board over a covered one. Keep only the
// composer location, never copy native text into the Compact draft store.
type ComposerLocation = {
  board: string;
  active: string;
  expanded: string;
  writing: string;
};
const lastComposer = new WeakMap<object, ComposerLocation>();

function restoredLocation(store: object, board: string, keys: Set<string>) {
  const saved = lastComposer.get(store);
  const valid = (key?: string) =>
    saved?.board === board && key && keys.has(key) ? key : "";
  return {
    active: valid(saved?.active),
    expanded: valid(saved?.expanded),
    writing: valid(saved?.writing),
  };
}

export function MultiHostScreen(props: PluginScreenProps) {
  const screenRef = useRef<View>(null);
  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    return observeBoardTitle(
      screenRef.current as unknown as HTMLElement | null,
      document,
    );
  }, []);
  return (
    <View ref={screenRef} style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
      <LanguageProvider key={props.host?.id}>
        <BoardScreen {...props} />
      </LanguageProvider>
    </View>
  );
}
function BoardScreen({ theme, layout, host, openScreen }: PluginScreenProps) {
  const tr = useCopy();
  const colors = surfaceColors(theme);
  const hosts = distinguishHosts(useHosts());
  // Keep existing stripes when another server joins or leaves this screen.
  const assignedColors = useRef(new Map<string, string>());
  const hostColors = new Map(assignedColors.current);
  for (const id of hosts.map((h) => h.serverId).sort()) {
    if (!hostColors.has(id))
      hostColors.set(id, HOST_COLORS[hostColors.size % HOST_COLORS.length]);
  }
  useEffect(() => {
    assignedColors.current = hostColors;
  }, [hostColors]);
  const sessionKey = host?.id ?? "standalone";
  const [{ store, journal }] = useState(() => openSession(sessionKey));
  const {
    settings,
    workspace,
    issue,
    setIssue,
    busy,
    saveBoard,
    saveWorkspace,
  } = useWorkspace(store);
  const {
    lastOnline,
    usageStore,
    usageOpen,
    setUsageOpen,
    openUsageModal,
    refreshAllUsage,
  } = useHostStatus(hosts);
  const board = activeBoard(workspace);
  const panels = board.panels ?? [];
  const keys = new Set(panels.map(panelKey));
  const workspaceKeys = allPanelKeys(workspace);
  useEffect(
    () => runSession(sessionKey, store, journal),
    [sessionKey, store, journal],
  );
  useEffect(() => {
    rememberBoard(() => openScreen({ screenId: "board" }));
  }, [openScreen]);
  const workspaceIds = useWorkspaces()
    .map((ref) => ref.id)
    .sort()
    .join("\n");
  useEffect(() => syncReturnButtons(workspaceIds.split("\n")), [workspaceIds]);
  const { tasks: savedTasks, history: taskHistory } = useSyncExternalStore(
    journal.subscribe,
    journal.snapshot,
    journal.snapshot,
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
  const urgent = useAgents({
    where: (a) =>
      workspace.notify &&
      (a.status === "error" ||
        a.attentionReason === "permission" ||
        a.attentionReason === "error") &&
      workspaceKeys.has(panelKey({ hostId: a.hostId, agentId: a.id })),
  });
  const flagged = new Set(
    alerts.map((a) => panelKey({ hostId: a.hostId, agentId: a.id })),
  );
  const countAlerts = (items: readonly Panel[] | null) =>
    items?.filter((p) => flagged.has(panelKey(p))).length ?? 0;
  const [template, setTemplate] = useState(0);

  const [terminal, setTerminal] = useState("");
  const [files, setFiles] = useState<{ board: string; pinned?: string } | null>(null);
  const ready = settings.status === "ready";
  const [loadedBoard, setLoadedBoard] = useState(ready ? board.id : null);
  const [initial] = useState(() =>
    ready ? restoredLocation(store, board.id, keys) : null,
  );
  const [activeKey, setActiveKey] = useState(initial?.active ?? "");
  const [attention, setAttention] = useState(false);
  const [spot, setSpot] = useState("");
  const [historyStore] = useState(() => new PromptHistoryStore());
  const hiddenDraftCount = useSyncExternalStore(
    store.subscribeInventory,
    () => store.hiddenIdleKeys(workspaceKeys).length,
    () => 0,
  );
  const [writing, setWriting] = useState(initial?.writing ?? "");
  const [expanded, setExpanded] = useState(initial?.expanded ?? "");
  const [editing, setEditing] = useState(false);
  const move = useCardMove();
  const { selectedMoveKey, setSelectedMoveKey, clearDragState } = move;
  const [renameDraft, setRenameDraft] = useState(board.name);
  const [creatingBoard, setCreatingBoard] = useState(false);

  const [demo, setDemo] = useState(false);
  const [picker, setPicker] = useState<PickTarget | null>(null);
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
  const filesOpen = files?.board === board.id && panels.length > 0 &&
    (!files.pinned || keys.has(files.pinned));
  useEffect(() => {
    if (files && !filesOpen) setFiles(null);
  }, [files, filesOpen]);
  const pinned = filesOpen && files.pinned && keys.has(files.pinned) ? files.pinned : "";
  const current = visible.find(p => panelKey(p) === activeKey) ?? visible[0];
  const fileKey = pinned || (current ? panelKey(current) : "");
  const filePanel = panels.find(p => panelKey(p) === fileKey);
  const fileHost = hosts.find(h => h.serverId === filePanel?.hostId);
  const terminalRef = refs.get(terminal);
  const terminalHost = hosts.find(h => h.serverId === terminalRef?.hostId && h.status === "online");
  useEffect(() => {
    if (terminal && (!terminalRef || !terminalHost || !keys.has(terminal))) setTerminal("");
  }, [terminal, terminalRef, terminalHost, board.id]);
  function openTerminal() {
    if (!current || !hosts.some(h => h.serverId === current.hostId && h.status === "online") ||
        !refs.has(panelKey(current))) {
      setIssue("Select an online host.");
      return;
    }
    setTerminal(panelKey(current));
  }
  function toggleFiles() {
    setFiles(filesOpen ? null : { board: board.id });
  }
  const minRowHeight =
    (editing ? 135 : 108) + Math.round(workspace.fontScale * 0.72);
  const [center, setCenter] = useState<
    "Commands" | "Activity" | "Global search" | "Performance" | null
  >(null);
  const overlay = !!(
    terminal ||
    demo ||
    center ||
    team ||
    tool ||
    picker ||
    usageOpen ||
    creatingBoard
  );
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
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        e.code === "KeyK" &&
        !e.isComposing &&
        !e.repeat &&
        !document.querySelector('dialog[open], [role="dialog"]') &&
        (rootRef.current as unknown as HTMLElement | null)?.getClientRects()
          .length
      ) {
        e.preventDefault();
        e.stopPropagation();
        setCenter("Commands");
        return;
      }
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
  // Adjust before rendering children: a delayed settings load must not mount
  // every transcript or briefly switch a native composer off and on.
  if (ready && loadedBoard !== board.id) {
    const saved = loadedBoard === null ? restoredLocation(store, board.id, keys) : null;
    setLoadedBoard(board.id);
    setActiveKey(saved?.active ?? "");
    setWriting(saved?.writing ?? "");
    setExpanded(saved?.expanded ?? "");
  } else if (ready) {
    if (activeKey && !keys.has(activeKey)) setActiveKey("");
    if (writing && !keys.has(writing)) setWriting("");
    if (expanded && !keys.has(expanded)) setExpanded("");
  }
  useLayoutEffect(() => {
    setSpot("");
    setAttention(false);
    setFiles(null);
    clearDragState();
  }, [board.id]);
  useLayoutEffect(() => {
    if (ready)
      lastComposer.set(store, { board: board.id, active: activeKey, expanded, writing });
  }, [ready, store, board.id, activeKey, expanded, writing]);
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

  function editLayout(enabled: boolean) {
    setSpot("");
    setExpanded("");
    setAttention(false);
    setEditing(enabled);
  }

  async function handleSwapPanels(fromKey: string, toKey: string) {
    clearDragState();
    if (!fromKey || !toKey || fromKey === toKey) return;
    await saveBoard({ panels: swapPanels(panels, fromKey, toKey) });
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
        setPicker(null);
        setTemplate(0);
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
        setEditing(false);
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
        journal.removeBoard(board.id);
        setExpanded("");
        setWriting("");
        setPicker(null);
      }
    } catch (err) {
      setIssue(err instanceof Error ? err.message : "Could not delete board.");
    }
  }

  async function profile(p: Profile) {
    if (!(await saveBoard({ ...p.layout, sizes: {} }))) return;
    setTool(null);
    setEditing(false);
    setAttention(false);
    setSpot("");
    setExpanded("");
    if (panels.length < p.count) {
      setTemplate(p.count);
      setPicker({ kind: "add" });
    }
  }
  if (!journal.ready)
    return (
      <Text style={{ color: colors.foreground }}>{tr("Opening board…")}</Text>
    );
  if (journal.locked) return <Recovery theme={theme} journal={journal} />;
  if (typeof AgentChat !== "function")
    return (
      <Text style={{ color: colors.foreground }}>
        {tr("Update Paseo to use embedded chats.")}
      </Text>
    );
  const modes: Board["mode"][] =
    Platform.OS === "web" ? ["focus", "compact", "full"] : ["focus", "full"];
  const resolvedMode = modes.includes(board.mode) ? board.mode : "full";

  const hostColumns =
    board.arrangement === "hosts" && !narrow && !spot && !focus;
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
          {host?.label ?? tr("Unknown host")} ·{" "}
          {host?.status === "connecting"
            ? tr("Reconnecting")
            : host?.status === "online"
              ? tr("Chat unavailable")
              : tr("Offline")}
          {last && host?.status !== "online"
            ? " " +
              tr("· Last online") +
              " " +
              new Date(last).toLocaleTimeString()
            : ""}
        </Text>
      );

    const headerActions =
      editing && !focus ? (
        <>
          {isSelected && (
            <Button
              label={tr("Selected")}
              accessibilityLabel={tr("Cancel move selection")}
              theme={theme}
              selected
              disabled={busy}
              action={() => setSelectedMoveKey("")}
            />
          )}
          {isSwapTarget && (
            <Button
              label={tr("Place here")}
              accessibilityLabel={tr("Place selected chat here")}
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
                accessibilityLabel={tr("Move earlier")}
                theme={theme}
                disabled={busy || index === 0}
                action={() => {
                  clearDragState();
                  void saveBoard({ panels: movePanel(panels, key, -1) });
                }}
              />
              <Button
                label="→"
                accessibilityLabel={tr("Move later")}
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
            label={tr("Change")}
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
            label={tr("Hide")}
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
                label={spot === key ? tr("Unpin") : tr("Spotlight")}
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
                label={tr("Write")}
                theme={theme}
                action={() => activate(key)}
              />
            )}
          {resolvedMode === "focus" && !focus && ref && (
            <Button
              label={active ? tr("Read") : tr("Write")}
              theme={theme}
              action={() => setWriting(active ? "" : key)}
            />
          )}
          {ref && (
            <Button
              label={focus ? tr("Restore") : tr("Expand")}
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
        order={panels.map(panelKey)}
        key={key}
        panelId={key}
        theme={theme}
        selected={selected && !narrow}
        hostTint={hostTint}
        hostLabel={host?.label ?? tr("Unknown host")}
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
      <BoardBar
        theme={theme}
        workspace={workspace}
        hosts={hosts}
        usageStore={usageStore}
        openUsageModal={openUsageModal}
        filesOpen={filesOpen}
        canResume={savedTasks.has(board.id)}
        hasHistory={taskHistory.some((item) => item.board === board.id)}
        busy={busy}
        editing={editing}
        focus={focus}
        narrow={narrow}
        attention={attention}
        overlay={overlay}
        restore={() => setExpanded("")}
        countAlerts={countAlerts}
        handleSelectBoard={handleSelectBoard}
        saveBoard={saveBoard}
        saveWorkspace={saveWorkspace}
        modes={modes}
        resolvedMode={resolvedMode}
        open={(dest) => {
          switch (dest) {
            case "terminal":
              openTerminal();
              break;
            case "files":
              toggleFiles();
              break;
            case "attention":
              setAttention(!attention);
              setSpot("");
              setEditing(false);
              break;
            case "edit":
              editLayout(!editing);
              break;
            case "create":
              setIssue("");
              setCreatingBoard(true);
              break;
            case "add":
              setIssue("");
              setPicker({ kind: "add" });
              break;
            case "activity":
              setCenter("Activity");
              break;
            case "commands":
              setCenter("Commands");
              break;
            case "settings":
              setTool("Layout");
              break;
            case "drafts":
              setTool("Drafts");
              break;
            case "tasks":
              setTeam(true);
              break;
          }
        }}
      />
      {workspace.notify && (
        <AttentionNotice
          theme={theme}
          signature={JSON.stringify(urgent.map((a) => a.key).sort())}
          show={() => setCenter("Activity")}
        />
      )}
      {center && (
        <CommandCenter
          screen={center}
          usage={usageStore}
          panels={panels}
          theme={theme}
          hosts={hosts}
          close={() => setCenter(null)}
          jump={(ref) => {
            const panel = { hostId: ref.hostId, agentId: ref.id };
            const key = panelKey(panel);
            if (keys.has(key)) {
              setCenter(null);
              setAttention(false);
              setEditing(false);
              setExpanded(key);
              return;
            }
            if (panels.length >= MAX_PANELS) {
              setCenter(null);
              setIssue("Make space to add this chat.");
              return;
            }
            void saveBoard({ panels: [...panels, panel] }).then((ok) => {
              setCenter(null);
              if (ok) {
                setAttention(false);
                setEditing(false);
                setExpanded(key);
              }
            });
          }}
          actions={[
            ...(panels.length ? [{ label: "Terminal", run: openTerminal }] : []),
            ...(panels.length ? [{ label: "Files", run: toggleFiles }] : []),
            { label: "Global search", run: () => setCenter("Global search") },
            { label: "Performance", run: () => setCenter("Performance") },
            { label: "Activity center", run: () => setCenter("Activity") },
            { label: "Board tasks", run: () => setTeam(true) },
            ...(Platform.OS === "web"
              ? [{ label: "Drafts", run: () => setTool("Drafts") }]
              : []),
            { label: "Board settings", run: () => setTool("Layout") },
            {
              label: "Edit layout",
              run: () => editLayout(true),
            },
            ...(panels.length < MAX_PANELS
              ? [{ label: "Add chat", run: () => setPicker({ kind: "add" }) }]
              : []),
            { label: "Usage", run: openUsageModal },
            ...workspace.boards.map((b, i) => ({
              label: tr("Board") + " " + (i + 1) + " · " + b.name,
              run: () => void handleSelectBoard(b.id),
            })),
          ]}
        />
      )}
      {editing && !focus && (
        <LayoutEditor
          board={board}
          theme={theme}
          canDelete={workspace.boards.length > 1}
          busy={busy}
          renameDraft={renameDraft}
          setRenameDraft={setRenameDraft}
          handleRenameBoard={handleRenameBoard}
          handleDeleteBoard={handleDeleteBoard}
          clearDragState={clearDragState}
          saveBoard={saveBoard}
          hostColumns={hostColumns}
          selectedMoveKey={selectedMoveKey}
        />
      )}
      {!!journal.issue && (
        <Text style={{ color: colors.statusWarning }}>
          {tr(journal.issue || "")}
        </Text>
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
            {issue ? tr(issue) : settings.saveError}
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
          label={tr("Reset invalid layout")}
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
            {tr("Add the removed chat again to recover its draft.")}
          </Text>
          <Button
            label={`${tr("Discard hidden drafts")} (${hiddenDraftCount})`}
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
            label={tr("Previous")}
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
            label={tr("Next")}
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
          {tr("No conversations need attention.")}
        </Text>
      )}
      {visible.length > 0 && (
        <FileDock
          theme={theme}
          narrow={narrow}
          host={filesOpen ? fileHost?.label ?? tr("Unknown host") : ""}
          agent={filesOpen && fileHost?.status === "online" ? refs.get(fileKey) : undefined}
          pinned={!!pinned}
          togglePin={() => setFiles({ board: board.id, pinned: pinned ? undefined : fileKey })}
          close={() => setFiles(null)}
        >
          <Panes
            key={"panes-" + board.id}
            board={board}
            panels={visible}
            spotlight={editing || focus ? "" : spot}
            minimum={minRowHeight}
            card={card}
            editable={editing && !busy && !focus && !attention}
            narrow={narrow}
            accent={colors.accent}
            save={(sizes) => void saveBoard({ sizes })}
          />
        </FileDock>
      )}
      {terminalRef && terminalHost && keys.has(terminal) && (
        <TerminalPicker
          key={terminal}
          agent={terminalRef}
          host={terminalHost.label}
          theme={theme}
          close={() => setTerminal("")}
        />
      )}
      {team && (
        <Team
          store={store}
          panels={panels}
          refs={refs}
          hosts={hosts}
          theme={theme}
          narrow={narrow}
          key={"tasks-" + board.id}
          journal={journal}
          boardId={board.id}
          previous={savedTasks.get(board.id)}
          close={(snapshot) => {
            journal.save(board.id, snapshot);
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
          applyProfile={profile}
          journal={journal}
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
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 14, gap: 12 }}
        >
          <Text
            style={{
              color: colors.foreground,
              fontWeight: "700",
              fontSize: 19,
            }}
          >
            {tr("Build your first view")}
          </Text>
          <Text style={{ color: colors.foregroundMuted }}>
            {tr(
              "Choose Add chat to open an existing conversation. Or start with a sample layout and pick your own sessions.",
            )}
          </Text>
          <Button
            theme={theme}
            label={tr("Try demo")}
            action={() => setDemo(true)}
          />
          <Profiles theme={theme} apply={profile} busy={busy} />
          <Text style={{ color: colors.foregroundMuted }}>
            {tr(
              "Use Tasks to compare replies. Open the command palette for shortcuts and activity.",
            )}
          </Text>
        </ScrollView>
      )}
      {demo && (
        <Demo
          theme={theme}
          narrow={narrow}
          close={() => setDemo(false)}
          pick={() => {
            setDemo(false);
            setPicker({ kind: "add" });
          }}
        />
      )}
      {picker && (
        <Picker
          revision={settings.status === "ready" ? settings.revision : ""}
          addMany={
            picker.kind === "add"
              ? async (items, byHost) => {
                  try {
                    const next = items.reduce<Panel[]>(
                      (acc, item) => choosePanel(acc, { kind: "add" }, item),
                      panels,
                    );
                    if (
                      await saveBoard({
                        panels: next,
                        ...(byHost
                          ? { arrangement: "hosts" as const }
                          : board.arrangement === "hosts"
                            ? { arrangement: "grid" as const }
                            : {}),
                      })
                    ) {
                      setPicker(null);
                      setTemplate(0);
                    }
                  } catch (err) {
                    setIssue(
                      err instanceof Error
                        ? err.message
                        : "Selection unavailable.",
                    );
                  }
                }
              : undefined
          }
          grouped={board.arrangement === "hosts"}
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
