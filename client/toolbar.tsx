import { ScrollView } from "@getpaseo/plugin/client/ui";
import { useCopy } from "./locales/language";
import {
  activeBoard,
  MAX_PANELS,
  MAX_BOARDS,
  DEFAULT_FONT_SCALE,
  MAX_FONT_SCALE,
  MIN_FONT_SCALE,
  stepFontScale,
  type Workspace,
  type Board,
  type Panel,
} from "./layout";
import type { PluginHostSummary } from "@getpaseo/plugin/client";
import { UsageToolbarButton } from "./usage-ui";
import type { UsageStore } from "./usage";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { View, Text, Platform, type ScrollView as NativeScrollView } from "react-native";
import { Button, surfaceColors, type Theme } from "./controls";

function Toolbar({
  theme,
  dockBelow,
  auto,
  children,
  commands,
}: {
  theme: Theme;
  dockBelow: boolean;
  auto: boolean;
  children: ReactNode;
  commands: () => void;
}) {
  const tr = useCopy();
  const [shown, set] = useState(true);
  const [hover, hold] = useState(false);
  const [focused, focus] = useState(false);
  useEffect(() => {
    if (!auto) {
      set(true);
      return;
    }
    if (hover || focused || !shown) return;
    const id = setTimeout(() => set(false), 2800);
    return () => clearTimeout(id);
  }, [auto, shown, hover, focused]);
  if (auto && !shown)
    return (
      <View style={{ flexDirection: "row", gap: 5 }}>
        <Button
          label={tr("Show toolbar")}
          theme={theme}
          action={() => set(true)}
          icon="ChevronDown"
          variant="plain"
        />
        <Button
          label={tr("Command palette")}
          theme={theme}
          action={commands}
          icon="Command"
          variant="plain"
          iconOnly
        />
      </View>
    );
  if (Platform.OS !== "web") return <>{children}</>;
  return (
    <div
      data-mhc-toolbar=""
      role="group"
      aria-label={tr("Board settings")}
      style={{ order: dockBelow ? 1 : 0, minWidth: 0, flexShrink: 0 }}
      onMouseEnter={() => hold(true)}
      onMouseLeave={() => hold(false)}
      onFocus={() => focus(true)}
      onBlur={() => focus(false)}
    >
      {children}
    </div>
  );
}

type Destination =
  | "edit"
  | "attention"
  | "create"
  | "settings"
  | "terminal"
  | "files"
  | "drafts"
  | "commands"
  | "activity"
  | "tasks"
  | "add";
export function BoardBar({
  theme,
  workspace,
  hosts,
  usageStore,
  openUsageModal,
  filesOpen,
  canResume,
  hasHistory,
  busy,
  editing,
  focus,
  narrow,
  attention,
  overlay,
  restore,
  countAlerts,
  handleSelectBoard,
  saveBoard,
  saveWorkspace,
  modes,
  resolvedMode,
  open,
}: {
  theme: Theme;
  workspace: Workspace;
  hosts: readonly PluginHostSummary[];
  usageStore: UsageStore;
  filesOpen: boolean;
  canResume: boolean;
  hasHistory: boolean;
  busy: boolean;
  editing: boolean;
  focus: string;
  narrow: boolean;
  attention: boolean;
  overlay: boolean;
  restore: () => void;
  openUsageModal: () => void;
  open: (d: Destination) => void;
  countAlerts: (p: readonly Panel[] | null) => number;
  handleSelectBoard: (id: string) => void;
  saveBoard: (change: Partial<Board>) => Promise<boolean>;
  saveWorkspace: (next: Workspace) => Promise<boolean>;
  modes: Board["mode"][];
  resolvedMode: Board["mode"];
}) {
  const tr = useCopy();
  const colors = surfaceColors(theme);
  const board = activeBoard(workspace);
  const panels = board.panels ?? [];
  const [width, setWidth] = useState(narrow ? 390 : 1280);
  const tight = width < 1200;
  const tabs = useRef<View>(null);
  const [strip, setStrip] = useState<NativeScrollView | null>(null);
  useEffect(() => {
    if (Platform.OS !== "web" || !strip) return;
    const node = strip.getScrollableNode?.() ?? strip;
    if (!(node instanceof HTMLElement)) return;
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.shiftKey || event.deltaX || !event.deltaY) return;
      const before = node.scrollLeft;
      node.scrollLeft += event.deltaY * (event.deltaMode === 1 ? 16 : 1);
      if (before !== node.scrollLeft) event.preventDefault();
    };
    node.addEventListener("wheel", wheel, { passive: false });
    return () => node.removeEventListener("wheel", wheel);
  }, [strip]);
  useEffect(() => {
    if (Platform.OS !== "web" || focus) return;
    const node = tabs.current as unknown as HTMLElement | null;
    node?.querySelector('button[aria-pressed="true"]')?.scrollIntoView({
      block: "nearest",
      inline: "nearest",
    });
  }, [board.id, focus]);
  const terminal = (
    <Button
      label={tr("Terminal")}
      icon="Terminal"
      iconOnly={tight || narrow}
      variant="plain"
      disabled={!panels.length}
      theme={theme}
      action={() => open("terminal")}
    />
  );
  const files = (
    <Button
      label={tr("Files")}
      icon="FolderOpen"
      iconOnly={tight || narrow}
      theme={theme}
      variant="plain"
      selected={filesOpen}
      disabled={!panels.length}
      action={() => open("files")}
    />
  );
  const addChat = (
    <Button
      label={tr("Add chat")}
      icon="MessageSquarePlus"
      iconOnly={narrow || tight}
      variant="plain"
      theme={theme}
      disabled={busy || panels.length >= MAX_PANELS}
      action={() => {
        open("add");
      }}
    />
  );
  return (
    <Toolbar
      dockBelow={width < 1024}
      theme={theme}
      auto={
        workspace.hideToolbar &&
        !editing &&
        !overlay &&
        !focus &&
        panels.length > 0
      }
      commands={() => open("commands")}
    >
      <View
        testID="mhc-actions"
        onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 5,
          flexShrink: 0,
          paddingHorizontal: 6,
          paddingVertical: 2,
          borderRadius: 7,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.surface1,
        }}
      >
        {focus ? (
          <Button
            label={tr("Back to board")}
            icon="ArrowLeft"
            variant="plain"
            theme={theme}
            action={() => restore()}
          />
        ) : (
          <>
            <ScrollView
              ref={setStrip}
              testID="mhc-toolbar-strip"
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ flex: 1, minWidth: 0 }}
              contentContainerStyle={{
                alignItems: "center",
                gap: 5,
                flexGrow: 1,
                paddingHorizontal: 4,
                paddingVertical: 4,
              }}
            >
              <View
                ref={tabs}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  flexWrap: "nowrap",
                  backgroundColor: colors.surface2,
                  padding: 2,
                  borderRadius: 8,
                  flexShrink: 0,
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
                    accessibilityLabel={`${tr("Switch to board")} ${item.name}`}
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
                    accessibilityLabel={tr("New board")}
                    icon="Plus"
                    iconOnly
                    variant="plain"
                    theme={theme}
                    disabled={busy}
                    action={() => {
                      open("create");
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
                  tr("Attention") +
                  (countAlerts(panels) ? " · " + countAlerts(panels) : "")
                }
                accessibilityLabel={tr("Attention")}
                icon="Inbox"
                iconOnly={narrow && !countAlerts(panels)}
                variant="plain"
                theme={theme}
                selected={attention}
                action={() => {
                  open("attention");
                }}
              />
              <Button
                theme={theme}
                label={canResume ? tr("Resume task") : tr("Tasks")}
                hint={canResume ? tr("Resume task") : tr("Board tasks")}
                accessibilityLabel={tr("Board tasks")}
                icon="PanelsTopLeft"
                iconOnly={narrow || tight}
                variant="plain"
                disabled={!panels.length && !canResume && !hasHistory}
                action={() => open("tasks")}
              />
              {Platform.OS === "web" && (
                <Button
                  label={tr("Drafts")}
                  icon="NotebookPen"
                  variant="plain"
                  iconOnly={narrow || tight}
                  theme={theme}
                  action={() => open("drafts")}
                />
              )}
              <Button
                label={tr("Command palette")}
                hint={tr("Command palette · Ctrl/⌘ Shift K")}
                theme={theme}
                variant="plain"
                iconOnly
                icon="Command"
                action={() => open("commands")}
              />
              <Button
                label={tr("Activity center")}
                theme={theme}
                variant="plain"
                iconOnly
                icon="Activity"
                action={() => open("activity")}
              />
              <Button
                label={tr("Settings")}
                accessibilityLabel={tr("Board settings")}
                icon="Settings2"
                iconOnly
                variant="plain"
                theme={theme}
                action={() => open("settings")}
              />
              <View style={{ flex: 1 }} />
              {!workspace.minimal && (!narrow || editing) && (
                <>
                  <Button
                    label="A−"
                    variant="plain"
                    accessibilityLabel={tr("Decrease text size")}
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
                      accessibilityLabel={tr("Reset text size")}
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
                    accessibilityLabel={tr("Increase text size")}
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
              {width < 900 && terminal}
              {width < 720 && files}
              {width < 500 && addChat}
            </ScrollView>
            {width >= 900 && terminal}
            {width >= 720 && files}
            {width >= 500 && addChat}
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
                    dense={width < 500}
                    variant="segment"
                    label={tr(mode[0].toUpperCase() + mode.slice(1))}
                    theme={theme}
                    disabled={busy}
                    selected={resolvedMode === mode}
                    action={() => void saveBoard({ mode })}
                  />
                ))}
              </View>
            )}
            <Button
              label={editing ? tr("Done") : tr("Edit layout")}
              icon={editing ? "Check" : "LayoutGrid"}
              variant="plain"
              iconOnly={narrow || tight}
              theme={theme}
              disabled={busy}
              selected={editing}
              action={() => {
                open("edit");
              }}
            />
            {!narrow && !tight && (
              <Text style={{ fontSize: 11, color: colors.foregroundMuted }}>
                {panels.length}/{MAX_PANELS}
              </Text>
            )}
          </>
        )}
      </View>
    </Toolbar>
  );
}
