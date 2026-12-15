import { useCopy } from "./locales/language";
import { LastActivity } from "./command-center";
import { memo, useEffect, useState, useSyncExternalStore } from "react";
import { Platform, Text, TextInput, View } from "react-native";
import {
  getPaseoClient,
  useAgent,
  type AgentRef,
} from "@getpaseo/plugin/client";
import { AgentChat, Modal, ProviderIcon } from "@getpaseo/plugin/client/ui";
import { DEFAULT_FONT_SCALE, MAX_BOARD_NAME, type Board } from "./layout";
import {
  agentStatusColor,
  Button,
  surfaceColors,
  type Theme,
} from "./controls";
import { CompactComposer } from "./compact-composer";
import { DraftStore, hasAttachments } from "./drafts";
import { PromptHistoryStore } from "./history";
import { UsageStore } from "./usage";
import { CardUsageBadge } from "./usage-ui";
const fullComposer = { controls: "all" } as const;

interface LiveProps {
  agent: AgentRef;
  host: string;
  mode: Board["mode"];
  writing: boolean;
  collapseInput: boolean;
  expanded: boolean;
  fontScale: number;
  store: DraftStore;
  historyStore: PromptHistoryStore;
  theme: Theme;
}

export const LiveChat = memo(
  function LiveChat({
    agent,
    host,
    mode,
    writing,
    collapseInput,
    expanded,
    fontScale,
    store,
    historyStore,
    theme,
  }: LiveProps) {
    const tr = useCopy();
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
        {compact && !collapseInput && (
          <CompactComposer
            agent={agent}
            theme={theme}
            store={store}
            historyStore={historyStore}
            fontScale={fontScale}
            label={`${title}${tr(" on ")}${host}`}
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
    prev.collapseInput === next.collapseInput &&
    prev.expanded === next.expanded &&
    prev.fontScale === next.fontScale &&
    prev.store === next.store &&
    prev.historyStore === next.historyStore &&
    prev.theme === next.theme,
);

export function CardDiscardDraftButton({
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
  const tr = useCopy();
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
      label={tr("Discard draft")}
      theme={theme}
      disabled={disabled}
      action={() => {
        store.discard(draftKey);
        onAfterDiscard();
      }}
    />
  );
}

export function Elapsed({ agent, theme }: { agent: AgentRef; theme: Theme }) {
  const [start, setStart] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let active = true;
    const load = async () => {
      const ref = getPaseoClient(agent.hostId).agents.ref(agent.id);
      const snapshot = (await ref.refresh())?.agent;
      const stamp = snapshot?.activeTurn?.startedAt;
      if (active && stamp && Number.isFinite(Date.parse(stamp)))
        setStart(Date.parse(stamp));
    };
    void load().catch(() => {});
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [agent.hostId, agent.id]);
  if (!start) return null;
  const secs = Math.max(0, Math.floor((now - start) / 1000));
  return (
    <Text style={{ fontSize: 11, color: theme.colors.foregroundMuted }}>
      {Math.floor(secs / 60)}m {secs % 60}s
    </Text>
  );
}

export function CardHeaderIdentity({
  agent,
  host,
  minimal,
  duplicate,
  showUsage,
  fontScale,
  usageStore,
  theme,
  onOpenUsage,
}: {
  agent: AgentRef;
  host: string;
  duplicate: boolean;
  minimal: boolean;
  showUsage: boolean;
  fontScale: number;
  usageStore: UsageStore;
  theme: Theme;
  onOpenUsage(): void;
}) {
  const tr = useCopy();
  const info = useAgent(agent, (a) => ({
    title: a.title ?? a.provider,
    status: a.status,
    provider: a.provider,
    model: a.model,
    thinking: a.thinkingOptionId,
    attention: a.requiresAttention,
    reason: a.attentionReason,
    activity: a.lastActivityAt,
  }));
  const colors = surfaceColors(theme);
  const dotColor = info?.attention
    ? colors.statusWarning
    : agentStatusColor(theme, info?.status);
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
          height: 27,
          width: 27,
          justifyContent: "center",
          alignItems: "center",
          borderRadius: 8,
          backgroundColor: colors.surface2,
        }}
      >
        {typeof ProviderIcon === "function" && !!info?.provider && (
          <ProviderIcon
            provider={info.provider}
            hostId={agent.hostId}
            size={16}
            color={colors.foreground}
          />
        )}
        <View
          style={{
            position: "absolute",
            right: -1,
            bottom: -1,
            width: 9,
            height: 9,
            borderRadius: 5,
            backgroundColor: dotColor,
            borderWidth: 1,
            borderColor: colors.surface1,
          }}
        />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          numberOfLines={1}
          style={{
            fontSize: Math.round(13 * scale),
            fontWeight: "600",
            color: colors.foreground,
          }}
        >
          {info?.title ?? tr("Chat")}
          {duplicate ? " · " + agent.id.slice(0, 8) : ""}
        </Text>
        <Text
          numberOfLines={1}
          style={{
            fontSize: Math.max(10, Math.round(11 * scale)),
            color: colors.foregroundMuted,
          }}
        >
          <Text style={{ fontWeight: "600", color: colors.foreground }}>
            {host}
          </Text>{" "}
          ·{" "}
          {info?.attention
            ? info.reason === "permission"
              ? tr("Approval needed")
              : info.reason === "error"
                ? tr("Error")
                : tr("Unread")
            : tr(info?.status ?? "Loading…")}
          {!minimal && info?.model
            ? " · " + [info.model, info.thinking].filter(Boolean).join(" · ")
            : ""}
        </Text>
      </View>
      {!minimal && info?.status !== "running" && (
        <LastActivity at={info?.activity} theme={theme} />
      )}
      {!minimal && info?.status === "running" && (
        <Elapsed agent={agent} theme={theme} />
      )}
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

export function NewBoardModal({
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
  const tr = useCopy();
  const [name, setName] = useState("");
  const [duplicate, setDuplicate] = useState(false);
  const colors = surfaceColors(theme);
  return (
    <Modal
      title={tr("New board")}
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
            placeholder={tr("Board name (e.g. Lab + Edge)")}
            placeholderTextColor={colors.foregroundMuted}
            accessibilityLabel={tr("New board name")}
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
              label={tr("Start empty")}
              theme={theme}
              selected={!duplicate}
              disabled={disabled}
              action={() => setDuplicate(false)}
            />
            <Button
              label={`${tr("Duplicate")} "${currentName}"`}
              theme={theme}
              selected={duplicate}
              disabled={disabled}
              action={() => setDuplicate(true)}
            />
          </View>
          {!!error && (
            <Text style={{ color: colors.statusDanger, fontSize: 11 }}>
              {tr(error || "")}
            </Text>
          )}
          <View
            style={{
              flexDirection: "row",
              justifyContent: "flex-end",
              gap: 6,
            }}
          >
            <Button label={tr("Cancel")} theme={theme} action={close} />
            <Button
              label={tr("Create board")}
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
