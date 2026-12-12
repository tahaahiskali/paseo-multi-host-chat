import { Profiles, type Profile } from "./command-center";
import type { Journal } from "./journal";
import { useState, useSyncExternalStore } from "react";
import { View, Text, TextInput, Platform } from "react-native";
import { Modal, ScrollView } from "@getpaseo/plugin/client/ui";
import {
  useAgent,
  type AgentRef,
  type PluginHostSummary,
} from "@getpaseo/plugin/client";
import { Button, surfaceColors, type Theme } from "./controls";
import {
  exportLayout,
  importLayout,
  panelKey,
  type Panel,
  type Workspace,
} from "./layout";
import { type DraftStore } from "./drafts";

export type BoardTool = "Drafts" | "Layout";
function DraftName({ agent, theme }: { agent: AgentRef; theme: Theme }) {
  const title = useAgent(agent, (a) => a.title ?? a.provider);
  return (
    <Text style={{ color: theme.colors.foreground, fontWeight: "600" }}>
      {title}
    </Text>
  );
}
export function BoardTools({
  tool,
  store,
  workspace,
  hosts,
  refs,
  theme,
  save,
  restore,
  close,
  busy,
  hasSavedTasks,
  applyProfile,
  journal,
  onTemplate,
}: {
  applyProfile: (p: Profile) => void;
  journal: Journal;
  hasSavedTasks: boolean;
  onTemplate: (count: number) => void;
  tool: BoardTool;
  store: DraftStore;
  workspace: Workspace;
  hosts: readonly PluginHostSummary[];
  refs: Map<string, AgentRef>;
  theme: Theme;
  save: (next: Workspace) => Promise<boolean>;
  restore: (p: Panel) => Promise<boolean>;
  close: () => void;
  busy: boolean;
}) {
  const colors = surfaceColors(theme);
  const [issue, setIssue] = useState("");
  const [raw, setRaw] = useState("");
  const [incoming, setIncoming] = useState<Workspace | null>(null);
  const [confirm, setConfirm] = useState("");
  const [showExport, setShowExport] = useState(false);
  useSyncExternalStore(
    store.subscribeInventory,
    store.getRevision,
    store.getRevision,
  );
  const drafts = store.list();
  const text = { color: colors.foreground, fontSize: 13 };
  const row = {
    flexDirection: "row" as const,
    flexWrap: "wrap" as const,
    gap: 6,
    alignItems: "center" as const,
  };
  const saveChange = async (next: Workspace) => {
    if (hasSavedTasks && next === incoming) {
      setIssue("Finish or discard saved tasks before replacing your layouts.");
      return;
    }
    if (await save(next)) close();
    else setIssue("Settings changed. Check the board and retry.");
  };
  function validate(value: string) {
    setIssue("");
    setIncoming(null);
    try {
      setIncoming(importLayout(value));
    } catch {
      setIssue("Check the layout file and format. No settings were changed.");
    }
  }
  return (
    <Modal
      title={tool === "Drafts" ? "Draft manager" : "Board settings"}
      open
      onOpenChange={(v) => {
        if (!v && !busy) close();
      }}
    >
      <Modal.Content scrollable={false} style={{ flex: 1 }}>
        <ScrollView style={{ flex: 1, minHeight: 180 }}>
          <View style={{ gap: 12, padding: 10 }}>
            {tool === "Drafts" ? (
              <>
                {!drafts.length && (
                  <Text style={text}>No compact drafts on this device.</Text>
                )}
                {drafts.map(({ key, draft, panel }) => {
                  const boards = workspace.boards.filter((b) =>
                    b.panels?.some((p) => panelKey(p) === key),
                  );
                  const host = hosts.find((h) => h.serverId === panel.hostId);
                  const ref = refs.get(key);
                  const count =
                    draft.images.length + (draft.attachments?.length ?? 0);
                  return (
                    <View
                      key={key}
                      style={{
                        gap: 5,
                        padding: 10,
                        borderRadius: 8,
                        backgroundColor: colors.surface1,
                      }}
                    >
                      <View style={row}>
                        {ref ? (
                          <DraftName agent={ref} theme={theme} />
                        ) : (
                          <Text style={text}>{panel.agentId}</Text>
                        )}
                        <Text style={text}>
                          {host?.label ?? panel.hostId} ·{" "}
                          {boards.map((b) => b.name).join(", ") || "Hidden"}
                        </Text>
                      </View>
                      <Text selectable style={text}>
                        {draft.text}
                      </Text>
                      {!!count && (
                        <Text style={text}>Attachments · {count}</Text>
                      )}
                      {!!draft.error && (
                        <Text style={{ color: colors.statusDanger }}>
                          {draft.error}
                        </Text>
                      )}
                      <View style={row}>
                        <Button
                          theme={theme}
                          label="Open draft"
                          disabled={busy || !!draft.busy}
                          action={async () => {
                            if (await restore(panel)) close();
                            else
                              setIssue(
                                "Make space on a board or reconnect the host and retry.",
                              );
                          }}
                        />
                        <Button
                          theme={theme}
                          danger
                          label={
                            confirm === key ? "Confirm discard" : "Discard"
                          }
                          disabled={!!draft.busy || busy}
                          action={() => {
                            if (confirm === key) {
                              store.discard(key);
                              setConfirm("");
                            } else setConfirm(key);
                          }}
                        />
                      </View>
                    </View>
                  );
                })}
              </>
            ) : (
              <>
                <View style={row}>
                  <Button
                    theme={theme}
                    label="Auto-hide toolbar"
                    selected={workspace.hideToolbar}
                    disabled={busy}
                    action={() =>
                      saveChange({
                        ...workspace,
                        hideToolbar: !workspace.hideToolbar,
                      })
                    }
                  />
                  <Button
                    theme={theme}
                    label="Minimal view"
                    disabled={busy}
                    selected={workspace.minimal}
                    action={() =>
                      saveChange({ ...workspace, minimal: !workspace.minimal })
                    }
                  />
                  <Button
                    theme={theme}
                    label="Auto-hide compact input"
                    selected={workspace.autoHide}
                    disabled={busy}
                    action={() =>
                      saveChange({
                        ...workspace,
                        autoHide: !workspace.autoHide,
                      })
                    }
                  />
                </View>
                {Platform.OS === "web" && typeof indexedDB !== "undefined" && (
                  <>
                    <View style={row}>
                      <Button
                        theme={theme}
                        selected={journal.enabled}
                        label={
                          journal.enabled
                            ? "Erase local recovery"
                            : "Enable local recovery"
                        }
                        action={() => journal.toggle()}
                      />
                      <Text style={text}>
                        {journal.enabled ? "On this device" : "Memory only"}
                      </Text>
                    </View>
                    <Text style={text}>
                      Store draft text, attachments, templates and the last 50
                      task summaries in this browser profile. Local data is
                      unencrypted. Turning it off erases the saved copy.
                    </Text>
                    {!!journal.issue && (
                      <Text style={text}>{journal.issue}</Text>
                    )}
                  </>
                )}
                <Profiles apply={applyProfile} theme={theme} busy={busy} />
                <Text style={text}>
                  Grid templates · keep current chats and choose any empty slots
                </Text>
                <View style={row}>
                  {[2, 3, 4, 6, 8].map((n) => (
                    <Button
                      key={n}
                      theme={theme}
                      label={n + " chats"}
                      disabled={
                        busy ||
                        (workspace.boards.find(
                          (b) => b.id === workspace.activeBoardId,
                        )?.panels?.length ?? 0) > n
                      }
                      action={() => onTemplate(n)}
                    />
                  ))}
                </View>
                <Text style={text}>
                  On desktop, use Alt+1–9 or Alt+0 to select a chat.
                  Alt+Shift+1–8 switches boards. Drag dividers to resize, or
                  focus one and use arrow keys.
                </Text>
                <Text style={text}>
                  Layout files contain board names, host and session
                  identifiers, sizes and preferences. Import replaces this
                  device’s layouts. Local recovery is separate from layout transfer.
                </Text>
                <View style={row}>
                  <Button
                    theme={theme}
                    label="Export layout"
                    action={() => {
                      if (Platform.OS !== "web") {
                        setShowExport(true);
                        return;
                      }
                      const url = URL.createObjectURL(
                        new Blob([exportLayout(workspace)], {
                          type: "application/json",
                        }),
                      );
                      const link = document.createElement("a");
                      link.href = url;
                      link.download = "chat-boards.json";
                      link.click();
                      setTimeout(() => URL.revokeObjectURL(url), 1000);
                    }}
                  />
                  {Platform.OS === "web" && (
                    <label
                      style={{
                        fontSize: 13,
                        color: colors.foreground,
                        cursor: "pointer",
                      }}
                    >
                      Choose layout file
                      <input
                        style={{ display: "none" }}
                        type="file"
                        accept=".json,application/json"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (!file) return;
                          setIncoming(null);
                          try {
                            if (file.size > 524288) throw Error();
                            const s = await file.text();
                            setRaw(s);
                            validate(s);
                          } catch {
                            setIssue(
                              "Cannot load the layout file. Maximum size is 512 KiB.",
                            );
                          }
                        }}
                      />
                    </label>
                  )}
                </View>
                {showExport && (
                  <Text selectable style={text}>
                    {exportLayout(workspace)}
                  </Text>
                )}
                <TextInput
                  multiline
                  accessibilityLabel="Layout JSON"
                  placeholder="Paste a layout here"
                  placeholderTextColor={colors.foregroundMuted}
                  style={{
                    ...text,
                    padding: 8,
                    height: 70,
                    borderColor: colors.border,
                    borderWidth: 1,
                  }}
                  value={raw}
                  onChangeText={(value) => {
                    setRaw(value);
                    setIncoming(null);
                    setIssue("");
                  }}
                />
                {incoming ? (
                  <>
                    <Text style={text}>
                      {incoming.boards.map((b) => b.name).join(", ")} ·{" "}
                      {incoming.boards.length} boards
                    </Text>
                    <Button
                      label="Replace layouts"
                      theme={theme}
                      danger
                      disabled={busy}
                      action={() => saveChange(incoming)}
                    />
                  </>
                ) : (
                  <Button
                    theme={theme}
                    label="Preview import"
                    action={() => validate(raw)}
                    disabled={!raw.trim()}
                  />
                )}
              </>
            )}
            {!!issue && (
              <Text style={{ color: colors.statusDanger }}>{issue}</Text>
            )}
            <Button theme={theme} label="Close" action={close} />
          </View>
        </ScrollView>
      </Modal.Content>
    </Modal>
  );
}
