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
import { Button, surfaceColors, type Theme } from "./controls";
import { useCopy } from "./locales/language";
import { requestFiles, type FilesResult } from "./files-api";

type ErrorCode = Extract<FilesResult, { kind: "error" }>["code"];
type DirEntry = Extract<FilesResult, { kind: "directory" }>["entries"][number];
type PreviewPayload = Exclude<FilesResult, { kind: "directory" | "error" }>;

type DirState =
  | { status: "loading" }
  | { status: "ready"; entries: DirEntry[]; truncated: boolean }
  | { status: "error"; code: ErrorCode };

type PreviewState =
  | { status: "loading" }
  | { status: "ready"; payload: PreviewPayload }
  | { status: "error"; code: ErrorCode };

type NavState = {
  scope: string;
  dirPath: string;
  filePath: string | null;
  query: string;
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
  const expected = kind === "image"
    ? /^data:image\/(png|jpeg|gif|webp);base64,/
    : /^data:application\/pdf;base64,/;
  return expected.test(uri) ? uri : null;
}

function errorKey(code: ErrorCode): string {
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
}: {
  agent: AgentRef;
  host: string;
  theme: Theme;
  close: () => void;
  extra?: ReactNode;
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

  const [nav, setNav] = useState<NavState>({
    scope,
    dirPath: "",
    filePath: null,
    query: "",
  });
  const dirPath = nav.scope === scope ? nav.dirPath : "";
  const filePath = nav.scope === scope ? nav.filePath : null;
  const query = nav.scope === scope ? nav.query : "";

  const [hidden, setHidden] = useState(false);
  const [listTick, setListTick] = useState(0);
  const [readTick, setReadTick] = useState(0);
  const [dirState, setDirState] = useState<DirState>({ status: "loading" });
  const [previewState, setPreviewState] = useState<PreviewState | null>(null);

  const listSeqRef = useRef(0);
  const readSeqRef = useRef(0);

  const updateNav = (patch: Partial<Omit<NavState, "scope">>) => {
    setNav((prev) =>
      prev.scope === scope
        ? { ...prev, ...patch }
        : {
            scope,
            dirPath: patch.dirPath ?? "",
            filePath: patch.filePath ?? null,
            query: patch.query ?? "",
          },
    );
  };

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

  const trimmedQuery = query.trim().toLowerCase();
  const visibleEntries =
    dirState.status === "ready"
      ? trimmedQuery
        ? dirState.entries.filter((entry) =>
            entry.name.toLowerCase().includes(trimmedQuery),
          )
        : dirState.entries
      : [];

  const fileName = filePath ? baseName(filePath) : "";

  function renderPreview() {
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
          {tr(errorKey(previewState.code))}
        </Text>
      );
    }
    const { payload } = previewState;
    if (payload.kind === "text") {
      return (
        <View style={{ flex: 1, minHeight: 0, gap: 6 }}>
          {payload.truncated && (
            <Text style={{ fontSize: 11, color: colors.statusWarning }}>
              {tr("Preview truncated.")}
            </Text>
          )}
          <ScrollView
            style={{
              flex: 1,
              minHeight: 0,
              borderRadius: 6,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.surface0,
            }}
            contentContainerStyle={{ padding: 8 }}
          >
            {/* Render all text and HTML files strictly as plain escaped source text. */}
            <Text
              testID="mhc-files-text"
              selectable
              style={{
                fontFamily: Platform.OS === "web" ? "monospace" : undefined,
                fontSize: 12,
                lineHeight: 17,
                color: colors.foreground,
              }}
            >
              {payload.text}
            </Text>
          </ScrollView>
        </View>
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
          gap: 6,
          minWidth: 0,
        }}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            numberOfLines={1}
            style={{
              fontSize: 13,
              fontWeight: "600",
              color: colors.foreground,
            }}
          >
            {tr("Files")} · {title}
          </Text>
          <Text
            testID="mhc-files-path"
            numberOfLines={1}
            style={{ fontSize: 11, color: colors.foregroundMuted }}
          >
            {host} · {displayPath(filePath ?? dirPath)}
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
          gap: 5,
          flexWrap: "wrap",
        }}
      >
        {filePath ? (
          <Button
            label={tr("Back to folder")}
            accessibilityLabel={tr("Back to folder")}
            icon="ArrowLeft"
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
        <Button
          label={tr("Refresh")}
          accessibilityLabel={tr("Refresh")}
          icon="RefreshCw"
          iconOnly
          variant="plain"
          theme={theme}
          action={() =>
            filePath ? setReadTick((n) => n + 1) : setListTick((n) => n + 1)
          }
        />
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
        renderPreview()
      ) : dirState.status === "loading" ? (
        <Text style={{ fontSize: 12, color: colors.foregroundMuted }}>
          {tr("Loading…")}
        </Text>
      ) : dirState.status === "error" ? (
        <Text
          testID="mhc-files-error"
          style={{ fontSize: 12, color: colors.statusDanger }}
        >
          {tr(errorKey(dirState.code))}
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
                {trimmedQuery ? tr("No matching files.") : tr("Empty folder.")}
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
    </View>
  );
}
