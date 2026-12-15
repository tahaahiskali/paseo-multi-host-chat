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
import { useEffect, useState, type ReactNode } from "react";
import { View, Text, Platform } from "react-native";
import { Button, surfaceColors, type Theme } from "./controls";

function Toolbar({
  theme,
  auto,
  children,
  commands,
}: {
  theme: Theme;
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
  return (
    <Toolbar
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
            label={tr("Back to board")}
            icon="ArrowLeft"
            variant="plain"
            theme={theme}
            action={() => restore()}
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
              accessibilityLabel={tr("Board tasks")}
              icon="PanelsTopLeft"
              iconOnly={narrow}
              variant="plain"
              disabled={!panels.length && !canResume && !hasHistory}
              action={() => open("tasks")}
            />
            {Platform.OS === "web" && (
              <Button
                label={tr("Drafts")}
                icon="NotebookPen"
                variant="plain"
                iconOnly={narrow}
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
                    label={tr(mode[0].toUpperCase() + mode.slice(1))}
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
            <Button
              label={tr("Add chat")}
              icon="MessageSquarePlus"
              iconOnly={narrow}
              variant="primary"
              theme={theme}
              disabled={busy || panels.length >= MAX_PANELS}
              action={() => {
                open("add");
              }}
            />
            <Button
              label={editing ? tr("Done") : tr("Edit layout")}
              icon={editing ? "Check" : "LayoutGrid"}
              variant="plain"
              iconOnly={!editing && narrow}
              theme={theme}
              disabled={busy}
              selected={editing}
              action={() => {
                open("edit");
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
    </Toolbar>
  );
}
