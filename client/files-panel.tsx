import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Image,
  Platform,
  Pressable,
  Text,
  TextInput,
  View,
} from "react-native";
import { useAgent, type AgentRef } from "@getpaseo/plugin/client";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { CodeView } from "./code-view";
import { Button, surfaceColors, type Theme } from "./controls";
import { useCopy } from "./locales/language";
import {
  requestChanges,
  requestFiles,
  type ChangeEntry,
  type ChangesResult,
  type FilesResult,
} from "./files-api";

type FileErrorCode = Extract<FilesResult, { kind: "error" }>["code"];
type ChangeErrorCode = Extract<ChangesResult, { kind: "error" }>["code"];
type DirEntry = Extract<FilesResult, { kind: "directory" }>["entries"][number];
type PreviewPayload = Exclude<FilesResult, { kind: "directory" | "error" }>;
export type FilesPanelTab = "files" | "changes";
type PanelTab = FilesPanelTab;

type DirState =
  | { status: "loading" }
  | { status: "ready"; entries: DirEntry[]; truncated: boolean }
  | { status: "error"; code: FileErrorCode };

type PreviewState =
  | { status: "loading" }
  | { status: "ready"; payload: PreviewPayload }
  | { status: "error"; code: FileErrorCode };

type ChangesListState =
  | { status: "idle" }
  | { status: "loading" }
  | {
      status: "ready";
      branch: string | null;
      entries: ChangeEntry[];
      truncated: boolean;
    }
  | { status: "error"; code: ChangeErrorCode };

type DiffState =
  | { status: "loading" }
  | {
      status: "ready";
      path: string;
      patch: string;
      truncated: boolean;
      binary: boolean;
    }
  | { status: "error"; code: ChangeErrorCode };

type NavState = {
  scope: string;
  dirPath: string;
  filePath: string | null;
  diffPath: string | null;
  query: string;
  changeQuery: string;
};

function joinPath(dir: string, name: string): string {
  return dir ? `${dir}/${name}` : name;
}

function parentPath(relPath: string): string {
  const parts = relPath.split("/").filter(Boolean);
  parts.pop();
  return parts.join("/");
}

function baseName(relPath: string): string {
  const parts = relPath.split("/").filter(Boolean);
  return parts.at(-1) ?? relPath;
}

function displayPath(relPath: string): string {
  return relPath ? `/${relPath}` : "/";
}

function safeMediaUri(uri: string, kind: "image" | "pdf"): string | null {
  const expected =
    kind === "image"
      ? /^data:image\/(png|jpeg|gif|webp);base64,/
      : /^data:application\/pdf;base64,/;
  return expected.test(uri) ? uri : null;
}

function fileErrorKey(code: FileErrorCode): string {
  switch (code) {
    case "blocked":
      return "This path is restricted.";
    case "large":
      return "File is too large to preview.";
    case "unsupported":
      return "This file type cannot be previewed.";
    case "missing":
      return "File or folder not found.";
    default:
      return "Files unavailable on this host.";
  }
}

function changeErrorKey(code: ChangeErrorCode, context: "list" | "diff"): string {
  switch (code) {
    case "not_repo":
      return "Not a Git repository.";
    case "blocked":
      return "This path is restricted.";
    case "large":
      return context === "list"
        ? "Too many changes to list."
        : "Diff is too large to preview.";
    case "missing":
      return "No changes found for this file.";
    default:
      return "Changes unavailable on this host.";
  }
}

function statusBadgeColor(
  status: ChangeEntry["status"],
  colors: ReturnType<typeof surfaceColors>,
): string {
  if (status === "A" || status === "?") return colors.statusSuccess;
  if (status === "D" || status === "U") return colors.statusDanger;
  if (status === "R") return colors.accent;
  return colors.statusWarning;
}

function sortEntries(entries: readonly DirEntry[]): DirEntry[] {
  return [...entries].sort(
    (a, b) =>
      Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name),
  );
}

export function FilesPanel({
  agent,
  host,
  theme,
  close,
  extra,
  tab: controlledTab,
  onTabChange,
}: {
  agent: AgentRef;
  host: string;
  theme: Theme;
  close: () => void;
  extra?: ReactNode;
  tab?: PanelTab;
  onTabChange?: (next: PanelTab) => void;
}) {
  const tr = useCopy();
  const colors = surfaceColors(theme);
  const info = useAgent(agent, (a) => ({
    title: a.title ?? a.provider,
    cwd: a.cwd,
  }));
  const cwd = info?.cwd ?? "";
  const title = info?.title ?? tr("Chat");
  const scope = JSON.stringify([agent.hostId, agent.id, cwd]);

  const [localTab, setLocalTab] = useState<PanelTab>("files");
  const tab = controlledTab ?? localTab;
  const setTab = (next: PanelTab) => {
    setLocalTab(next);
    onTabChange?.(next);
  };
  const [nav, setNav] = useState<NavState>({
    scope,
    dirPath: "",
    filePath: null,
    diffPath: null,
    query: "",
    changeQuery: "",
  });
  const dirPath = nav.scope === scope ? nav.dirPath : "";
  const filePath = nav.scope === scope ? nav.filePath : null;
  const diffPath = nav.scope === scope ? nav.diffPath : null;
  const query = nav.scope === scope ? nav.query : "";
  const changeQuery = nav.scope === scope ? nav.changeQuery : "";

  const [hidden, setHidden] = useState(false);
  const [listTick, setListTick] = useState(0);
  const [readTick, setReadTick] = useState(0);
  const [changesTick, setChangesTick] = useState(0);
  const [diffTick, setDiffTick] = useState(0);

  const [dirState, setDirState] = useState<DirState>({ status: "loading" });
  const [previewState, setPreviewState] = useState<PreviewState | null>(null);
  const [changesState, setChangesState] = useState<ChangesListState>({
    status: "idle",
  });
  const [diffState, setDiffState] = useState<DiffState | null>(null);

  const listSeqRef = useRef(0);
  const readSeqRef = useRef(0);
  const changesSeqRef = useRef(0);
  const diffSeqRef = useRef(0);

  const updateNav = (patch: Partial<Omit<NavState, "scope">>) => {
    setNav((prev) =>
      prev.scope === scope
        ? { ...prev, ...patch }
        : {
            scope,
            dirPath: patch.dirPath ?? "",
            filePath: patch.filePath ?? null,
            diffPath: patch.diffPath ?? null,
            query: patch.query ?? "",
            changeQuery: patch.changeQuery ?? "",
          },
    );
  };

  useEffect(() => {
    setChangesState({ status: "idle" });
    setDiffState(null);
  }, [scope]);

  useEffect(() => {
    const seq = ++listSeqRef.current;
    let active = true;
    if (!cwd) {
      setDirState({ status: "error", code: "unavailable" });
      return () => {
        active = false;
        listSeqRef.current += 1;
      };
    }
    setDirState({ status: "loading" });
    void requestFiles(agent.hostId, {
      agentId: agent.id,
      cwd,
      path: dirPath,
      action: "list",
      hidden,
    })
      .then((result) => {
        if (!active || listSeqRef.current !== seq) return;
        if (result.kind === "directory") {
          setDirState({
            status: "ready",
            entries: sortEntries(result.entries),
            truncated: result.truncated,
          });
        } else if (result.kind === "error") {
          setDirState({ status: "error", code: result.code });
        } else {
          setDirState({ status: "error", code: "unavailable" });
        }
      })
      .catch(() => {
        if (!active || listSeqRef.current !== seq) return;
        setDirState({ status: "error", code: "unavailable" });
      });
    return () => {
      active = false;
      listSeqRef.current += 1;
    };
  }, [agent.hostId, agent.id, cwd, dirPath, hidden, listTick]);

  useEffect(() => {
    const seq = ++readSeqRef.current;
    let active = true;
    if (!filePath) {
      setPreviewState(null);
      return () => {
        active = false;
        readSeqRef.current += 1;
      };
    }
    if (!cwd) {
      setPreviewState({ status: "error", code: "unavailable" });
      return () => {
        active = false;
        readSeqRef.current += 1;
      };
    }
    setPreviewState({ status: "loading" });
    void requestFiles(agent.hostId, {
      agentId: agent.id,
      cwd,
      path: filePath,
      action: "read",
      hidden,
    })
      .then((result) => {
        if (!active || readSeqRef.current !== seq) return;
        if (
          result.kind === "text" ||
          result.kind === "image" ||
          result.kind === "pdf"
        ) {
          setPreviewState({ status: "ready", payload: result });
        } else if (result.kind === "error") {
          setPreviewState({ status: "error", code: result.code });
        } else {
          setPreviewState({ status: "error", code: "unsupported" });
        }
      })
      .catch(() => {
        if (!active || readSeqRef.current !== seq) return;
        setPreviewState({ status: "error", code: "unavailable" });
      });
    return () => {
      active = false;
      readSeqRef.current += 1;
    };
  }, [agent.hostId, agent.id, cwd, filePath, hidden, readTick]);

  useEffect(() => {
    if (tab !== "changes") return;
    const seq = ++changesSeqRef.current;
    let active = true;
    if (!cwd) {
      setChangesState({ status: "error", code: "unavailable" });
      return () => {
        active = false;
        changesSeqRef.current += 1;
      };
    }
    setChangesState({ status: "loading" });
    void requestChanges(agent.hostId, {
      agentId: agent.id,
      cwd,
      action: "list",
    })
      .then((result) => {
        if (!active || changesSeqRef.current !== seq) return;
        if (result.kind === "changes") {
          setChangesState({
            status: "ready",
            branch: result.branch,
            entries: result.entries,
            truncated: result.truncated,
          });
        } else if (result.kind === "error") {
          setChangesState({ status: "error", code: result.code });
        } else {
          setChangesState({ status: "error", code: "unavailable" });
        }
      })
      .catch(() => {
        if (!active || changesSeqRef.current !== seq) return;
        setChangesState({ status: "error", code: "unavailable" });
      });
    return () => {
      active = false;
      changesSeqRef.current += 1;
    };
  }, [tab, agent.hostId, agent.id, cwd, changesTick]);

  useEffect(() => {
    const seq = ++diffSeqRef.current;
    let active = true;
    if (tab !== "changes" || !diffPath) {
      setDiffState(null);
      return () => {
        active = false;
        diffSeqRef.current += 1;
      };
    }
    if (!cwd) {
      setDiffState({ status: "error", code: "unavailable" });
      return () => {
        active = false;
        diffSeqRef.current += 1;
      };
    }
    setDiffState({ status: "loading" });
    void requestChanges(agent.hostId, {
      agentId: agent.id,
      cwd,
      action: "diff",
      path: diffPath,
    })
      .then((result) => {
        if (!active || diffSeqRef.current !== seq) return;
        if (result.kind === "diff") {
          setDiffState({
            status: "ready",
            path: result.path,
            patch: result.patch,
            truncated: result.truncated,
            binary: result.binary,
          });
        } else if (result.kind === "error") {
          setDiffState({ status: "error", code: result.code });
        } else {
          setDiffState({ status: "error", code: "unavailable" });
        }
      })
      .catch(() => {
        if (!active || diffSeqRef.current !== seq) return;
        setDiffState({ status: "error", code: "unavailable" });
      });
    return () => {
      active = false;
      diffSeqRef.current += 1;
    };
  }, [tab, agent.hostId, agent.id, cwd, diffPath, diffTick]);

  const trimmedQuery = query.trim().toLowerCase();
  const visibleEntries =
    dirState.status === "ready"
      ? trimmedQuery
        ? dirState.entries.filter((entry) =>
            entry.name.toLowerCase().includes(trimmedQuery),
          )
        : dirState.entries
      : [];

  const trimmedChangeQuery = changeQuery.trim().toLowerCase();
  const visibleChanges =
    changesState.status === "ready"
      ? trimmedChangeQuery
        ? changesState.entries.filter((entry) =>
            entry.path.toLowerCase().includes(trimmedChangeQuery),
          )
        : changesState.entries
      : [];

  const fileName = filePath ? baseName(filePath) : "";
  const selectedChange =
    diffPath && changesState.status === "ready"
      ? changesState.entries.find((e) => e.path === diffPath) ?? null
      : null;

  function openChangedFile(relPath: string) {
    const startsHidden = relPath
      .split("/")
      .some((segment) => segment.startsWith("."));
    if (startsHidden && !hidden) setHidden(true);
    setTab("files");
    updateNav({
      dirPath: parentPath(relPath),
      filePath: relPath,
      diffPath: null,
      query: "",
    });
  }

  function handleRefresh() {
    if (tab === "changes") {
      setChangesTick((n) => n + 1);
      if (diffPath) setDiffTick((n) => n + 1);
      return;
    }
    if (filePath) setReadTick((n) => n + 1);
    else setListTick((n) => n + 1);
  }

  function renderFilePreview() {
    if (!previewState || previewState.status === "loading") {
      return (
        <Text style={{ fontSize: 12, color: colors.foregroundMuted }}>
          {tr("Loading…")}
        </Text>
      );
    }
    if (previewState.status === "error") {
      return (
        <Text
          testID="mhc-files-error"
          style={{ fontSize: 12, color: colors.statusDanger }}
        >
          {tr(fileErrorKey(previewState.code))}
        </Text>
      );
    }
    const { payload } = previewState;
    if (payload.kind === "text") {
      return (
        <CodeView
          text={payload.text}
          filePath={filePath ?? ""}
          theme={theme}
          testID="mhc-files-text"
          truncated={payload.truncated}
          truncatedLabel={tr("Preview truncated.")}
        />
      );
    }
    if (payload.kind === "image") {
      const safeUri = safeMediaUri(payload.uri, "image");
      if (!safeUri) {
        return (
          <Text
            testID="mhc-files-error"
            style={{ fontSize: 12, color: colors.statusDanger }}
          >
            {tr("This file type cannot be previewed.")}
          </Text>
        );
      }
      return (
        <ScrollView
          style={{
            flex: 1,
            minHeight: 0,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.surface0,
          }}
          contentContainerStyle={{ padding: 8, alignItems: "center" }}
        >
          {Platform.OS === "web" ? (
            <img
              data-testid="mhc-files-image"
              src={safeUri}
              alt={fileName}
              style={{
                maxWidth: "100%",
                height: "auto",
                borderRadius: 6,
                display: "block",
              }}
            />
          ) : (
            <Image
              testID="mhc-files-image"
              source={{ uri: safeUri }}
              accessibilityLabel={fileName}
              resizeMode="contain"
              style={{ width: "100%", height: 280, borderRadius: 6 }}
            />
          )}
        </ScrollView>
      );
    }
    const safePdfUri = safeMediaUri(payload.uri, "pdf");
    if (!safePdfUri) {
      return (
        <Text
          testID="mhc-files-error"
          style={{ fontSize: 12, color: colors.statusDanger }}
        >
          {tr("This file type cannot be previewed.")}
        </Text>
      );
    }
    if (Platform.OS !== "web") {
      return (
        <Text style={{ fontSize: 12, color: colors.foregroundMuted }}>
          {tr("PDF preview is available on desktop and web.")}
        </Text>
      );
    }
    return (
      <View
        style={{
          flex: 1,
          minHeight: 0,
          borderRadius: 6,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.surface0,
          overflow: "hidden",
        }}
      >
        <object
          data-testid="mhc-files-pdf"
          data={safePdfUri}
          type="application/pdf"
          aria-label={fileName}
          style={{ width: "100%", height: "100%", minHeight: 320, border: 0 }}
        >
          <div style={{ padding: 10, fontSize: 12 }}>
            <a
              href={safePdfUri}
              download={fileName}
              style={{ color: colors.accent }}
            >
              {tr("Download PDF")}
            </a>
          </div>
        </object>
      </View>
    );
  }

  function renderDiffPreview() {
    if (!diffState || diffState.status === "loading") {
      return (
        <Text style={{ fontSize: 12, color: colors.foregroundMuted }}>
          {tr("Loading…")}
        </Text>
      );
    }
    if (diffState.status === "error") {
      return (
        <Text
          testID="mhc-changes-error"
          style={{ fontSize: 12, color: colors.statusDanger }}
        >
          {tr(changeErrorKey(diffState.code, "diff"))}
        </Text>
      );
    }
    const openAction =
      diffPath && selectedChange?.status !== "D" ? (
        <Button
          label={tr("Open file")}
          variant="plain"
          dense
          theme={theme}
          action={() => openChangedFile(diffPath)}
        />
      ) : null;

    if (diffState.binary) {
      return (
        <View style={{ gap: 8, paddingVertical: 6 }}>
          <Text
            testID="mhc-changes-binary"
            style={{ fontSize: 12, color: colors.foregroundMuted }}
          >
            {tr("Binary file changed — diff preview unavailable.")}
          </Text>
          {openAction}
        </View>
      );
    }
    return (
      <CodeView
        text={diffState.patch}
        filePath={diffState.path}
        language="diff"
        theme={theme}
        testID="mhc-changes-diff"
        truncated={diffState.truncated}
        truncatedLabel={tr("Diff truncated.")}
        extraActions={openAction}
      />
    );
  }

  function renderChangesTab() {
    if (diffPath) return renderDiffPreview();
    if (changesState.status === "idle" || changesState.status === "loading") {
      return (
        <Text style={{ fontSize: 12, color: colors.foregroundMuted }}>
          {tr("Loading…")}
        </Text>
      );
    }
    if (changesState.status === "error") {
      return (
        <Text
          testID="mhc-changes-error"
          style={{ fontSize: 12, color: colors.statusDanger }}
        >
          {tr(changeErrorKey(changesState.code, "list"))}
        </Text>
      );
    }
    return (
      <View testID="mhc-changes-list" style={{ flex: 1, minHeight: 0, gap: 6 }}>
        {changesState.entries.length > 0 && (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <TextInput
              value={changeQuery}
              onChangeText={(text) => updateNav({ changeQuery: text })}
              placeholder={tr("Filter changes")}
              placeholderTextColor={colors.foregroundMuted}
              accessibilityLabel={tr("Filter changes")}
              style={{
                flex: 1,
                minWidth: 0,
                fontSize: 12,
                paddingHorizontal: 8,
                paddingVertical: 5,
                borderRadius: 6,
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: colors.surface2,
                color: colors.foreground,
              }}
            />
            {!!changeQuery && (
              <Button
                label={tr("Clear filter")}
                accessibilityLabel={tr("Clear filter")}
                icon="X"
                iconOnly
                variant="plain"
                theme={theme}
                action={() => updateNav({ changeQuery: "" })}
              />
            )}
          </View>
        )}
        {changesState.truncated && (
          <Text style={{ fontSize: 11, color: colors.foregroundMuted }}>
            {tr("Showing the first changes in this repository.")}
          </Text>
        )}
        <ScrollView style={{ flex: 1, minHeight: 0 }}>
          {visibleChanges.length === 0 ? (
            <Text
              style={{
                fontSize: 12,
                color: colors.foregroundMuted,
                paddingVertical: 8,
              }}
            >
              {trimmedChangeQuery
                ? tr("No matching changes.")
                : tr("No uncommitted changes.")}
            </Text>
          ) : (
            visibleChanges.map((entry) => {
              const badgeColor = statusBadgeColor(entry.status, colors);
              const folder = parentPath(entry.path);
              const name = baseName(entry.path);
              const subtitle = entry.previousPath
                ? `← ${entry.previousPath}`
                : folder;
              return (
                <Pressable
                  key={`${entry.status}:${entry.path}`}
                  testID="mhc-changes-entry"
                  accessibilityRole="button"
                  accessibilityLabel={`${tr("Inspect diff")} ${entry.path}`}
                  onPress={() => updateNav({ diffPath: entry.path })}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 7,
                    paddingHorizontal: 7,
                    paddingVertical: 6,
                    borderBottomWidth: 1,
                    borderColor: colors.border,
                  }}
                >
                  <Text
                    style={{
                      width: 16,
                      textAlign: "center",
                      fontSize: 11,
                      fontWeight: "700",
                      color: badgeColor,
                    }}
                  >
                    {entry.status}
                  </Text>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text
                      numberOfLines={1}
                      style={{
                        fontSize: 12,
                        fontWeight: "500",
                        color: colors.foreground,
                      }}
                    >
                      {name}
                    </Text>
                    {!!subtitle && (
                      <Text
                        numberOfLines={1}
                        style={{
                          fontSize: 10,
                          color: colors.foregroundMuted,
                        }}
                      >
                        {subtitle}
                      </Text>
                    )}
                  </View>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 4,
                      flexShrink: 0,
                    }}
                  >
                    {entry.staged && (
                      <Text
                        style={{
                          fontSize: 9,
                          fontWeight: "600",
                          color: colors.accent,
                          backgroundColor: colors.surface2,
                          paddingHorizontal: 4,
                          paddingVertical: 1,
                          borderRadius: 3,
                        }}
                      >
                        {tr("Staged")}
                      </Text>
                    )}
                    {entry.additions !== null && entry.additions > 0 && (
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: "600",
                          color: colors.statusSuccess,
                        }}
                      >
                        +{entry.additions}
                      </Text>
                    )}
                    {entry.deletions !== null && entry.deletions > 0 && (
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: "600",
                          color: colors.statusDanger,
                        }}
                      >
                        -{entry.deletions}
                      </Text>
                    )}
                  </View>
                </Pressable>
              );
            })
          )}
        </ScrollView>
      </View>
    );
  }

  const changeCount =
    changesState.status === "ready" ? changesState.entries.length : null;
  const changesTabLabel =
    changeCount !== null && changeCount > 0
      ? `${tr("Changes")} (${changeCount})`
      : tr("Changes");

  return (
    <View
      testID="mhc-files-panel"
      style={{
        flex: 1,
        minHeight: 0,
        minWidth: 0,
        gap: 6,
        padding: 8,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 6,
        }}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            numberOfLines={1}
            style={{
              fontSize: 12,
              fontWeight: "600",
              color: colors.foreground,
            }}
          >
            {title}
          </Text>
          <Text
            numberOfLines={1}
            style={{ fontSize: 10, color: colors.foregroundMuted }}
          >
            {host}
          </Text>
        </View>
        {extra}
        <Button
          label={tr("Close files")}
          accessibilityLabel={tr("Close files")}
          icon="X"
          iconOnly
          variant="plain"
          theme={theme}
          action={close}
        />
      </View>

      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 6,
          flexWrap: "wrap",
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 2,
            padding: 2,
            borderRadius: 7,
            backgroundColor: colors.surface2,
          }}
        >
          <Button
            label={tr("Files")}
            accessibilityLabel={tr("Files")}
            variant="segment"
            dense
            selected={tab === "files"}
            theme={theme}
            action={() => setTab("files")}
          />
          <Button
            label={changesTabLabel}
            accessibilityLabel={tr("Changes")}
            variant="segment"
            dense
            selected={tab === "changes"}
            theme={theme}
            action={() => setTab("changes")}
          />
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          {tab === "changes" &&
            !diffPath &&
            changesState.status === "ready" &&
            !!changesState.branch && (
              <View
                testID="mhc-changes-branch"
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 3,
                  paddingHorizontal: 6,
                  paddingVertical: 2,
                  borderRadius: 4,
                  backgroundColor: colors.surface2,
                  maxWidth: 120,
                }}
              >
                {typeof Icon === "function" && (
                  <Icon
                    name="GitBranch"
                    size={11}
                    color={colors.foregroundMuted}
                  />
                )}
                <Text
                  numberOfLines={1}
                  style={{ fontSize: 10, color: colors.foregroundMuted }}
                >
                  {changesState.branch}
                </Text>
              </View>
            )}
          <Button
            label={tr("Refresh")}
            accessibilityLabel={tr("Refresh")}
            icon="RefreshCw"
            iconOnly
            variant="plain"
            theme={theme}
            action={handleRefresh}
          />
        </View>
      </View>

      {tab === "files" ? (
        <>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 4,
              flexWrap: "wrap",
            }}
          >
            {filePath ? (
              <Button
                label={tr("Back to folder")}
                accessibilityLabel={tr("Back to folder")}
                icon="ArrowLeft"
                iconOnly
                variant="plain"
                theme={theme}
                action={() => updateNav({ filePath: null })}
              />
            ) : (
              <Button
                label={tr("Parent folder")}
                accessibilityLabel={tr("Parent folder")}
                icon="ArrowUp"
                iconOnly
                variant="plain"
                theme={theme}
                disabled={!dirPath}
                action={() =>
                  updateNav({
                    dirPath: parentPath(dirPath),
                    filePath: null,
                    query: "",
                  })
                }
              />
            )}
            <Text
              numberOfLines={1}
              style={{
                flex: 1,
                minWidth: 60,
                fontSize: 11,
                color: colors.foregroundMuted,
              }}
            >
              {displayPath(filePath ?? dirPath)}
            </Text>
            {!filePath && (
              <Button
                label={tr("Hidden files")}
                accessibilityLabel={tr("Show hidden files")}
                variant="plain"
                selected={hidden}
                theme={theme}
                action={() => setHidden((prev) => !prev)}
              />
            )}
          </View>

          {!filePath && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <TextInput
                value={query}
                onChangeText={(text) => updateNav({ query: text })}
                placeholder={tr("Filter files")}
                placeholderTextColor={colors.foregroundMuted}
                accessibilityLabel={tr("Filter files")}
                style={{
                  flex: 1,
                  minWidth: 0,
                  fontSize: 12,
                  paddingHorizontal: 8,
                  paddingVertical: 5,
                  borderRadius: 6,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.surface2,
                  color: colors.foreground,
                }}
              />
              {!!query && (
                <Button
                  label={tr("Clear filter")}
                  accessibilityLabel={tr("Clear filter")}
                  icon="X"
                  iconOnly
                  variant="plain"
                  theme={theme}
                  action={() => updateNav({ query: "" })}
                />
              )}
            </View>
          )}

          {filePath ? (
            renderFilePreview()
          ) : dirState.status === "loading" ? (
            <Text style={{ fontSize: 12, color: colors.foregroundMuted }}>
              {tr("Loading…")}
            </Text>
          ) : dirState.status === "error" ? (
            <Text
              testID="mhc-files-error"
              style={{ fontSize: 12, color: colors.statusDanger }}
            >
              {tr(fileErrorKey(dirState.code))}
            </Text>
          ) : (
            <View style={{ flex: 1, minHeight: 0, gap: 4 }}>
              {dirState.truncated && (
                <Text style={{ fontSize: 11, color: colors.foregroundMuted }}>
                  {tr("Showing the first entries in this folder.")}
                </Text>
              )}
              <ScrollView style={{ flex: 1, minHeight: 0 }}>
                {visibleEntries.length === 0 ? (
                  <Text
                    style={{
                      fontSize: 12,
                      color: colors.foregroundMuted,
                      paddingVertical: 8,
                    }}
                  >
                    {trimmedQuery
                      ? tr("No matching files.")
                      : tr("Empty folder.")}
                  </Text>
                ) : (
                  visibleEntries.map((entry) => {
                    const nextPath = joinPath(dirPath, entry.name);
                    return (
                      <Pressable
                        key={`${entry.directory ? "d" : "f"}:${entry.name}`}
                        testID="mhc-files-entry"
                        accessibilityRole="button"
                        accessibilityLabel={`${tr(entry.directory ? "Open folder" : "Preview file")} ${entry.name}`}
                        onPress={() =>
                          entry.directory
                            ? updateNav({
                                dirPath: nextPath,
                                filePath: null,
                                query: "",
                              })
                            : updateNav({ filePath: nextPath })
                        }
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 7,
                          paddingHorizontal: 7,
                          paddingVertical: 6,
                          borderBottomWidth: 1,
                          borderColor: colors.border,
                        }}
                      >
                        {typeof Icon === "function" && (
                          <Icon
                            name={entry.directory ? "Folder" : "FileText"}
                            size={14}
                            color={
                              entry.directory
                                ? colors.accent
                                : colors.foregroundMuted
                            }
                          />
                        )}
                        <Text
                          numberOfLines={1}
                          style={{
                            flex: 1,
                            minWidth: 0,
                            fontSize: 12,
                            fontWeight: entry.directory ? "600" : "400",
                            color: colors.foreground,
                          }}
                        >
                          {entry.name}
                        </Text>
                        {entry.directory && (
                          <Text
                            style={{
                              fontSize: 12,
                              color: colors.foregroundMuted,
                            }}
                          >
                            ›
                          </Text>
                        )}
                      </Pressable>
                    );
                  })
                )}
              </ScrollView>
            </View>
          )}
        </>
      ) : (
        <>
          {diffPath && (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
              }}
            >
              <Button
                label={tr("Back to changes")}
                accessibilityLabel={tr("Back to changes")}
                icon="ArrowLeft"
                iconOnly
                variant="plain"
                theme={theme}
                action={() => updateNav({ diffPath: null })}
              />
              <Text
                numberOfLines={1}
                style={{
                  flex: 1,
                  minWidth: 60,
                  fontSize: 11,
                  color: colors.foregroundMuted,
                }}
              >
                {displayPath(diffPath)}
              </Text>
            </View>
          )}
          {renderChangesTab()}
        </>
      )}
    </View>
  );
}
