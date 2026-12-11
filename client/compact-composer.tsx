import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ClipboardEvent,
} from "react";
import { View, Text } from "react-native";
import { getPaseoClient, useAgent, type AgentRef } from "@getpaseo/plugin/client";
import { prepareAttachment } from "./images";
import {
  compactBehavior,
  DraftStore,
  isAntigravityProvider,
  MAX_TEXT_LENGTH,
} from "./drafts";
import { deliver } from "./delivery";
import {
  INITIAL_HISTORY_NAV,
  isCaretOnFirstLine,
  isCaretOnLastLine,
  PromptHistoryStore,
  stepHistoryDown,
  stepHistoryUp,
  type HistoryNavState,
} from "./history";
import { DEFAULT_FONT_SCALE, panelKey } from "./layout";
import { Button, surfaceColors, type Theme } from "./controls";
import {
  EMPTY_QUEUE_VIEW,
  interruptAgent,
  previewQueueItem,
  promoteQueuedMessage,
  subscribeAgentQueue,
  withdrawQueuedMessage,
  type AgentQueueView,
} from "./queue";

const NOTICE_MS = 2500;

export function CompactComposer({
  agent,
  provider,
  theme,
  label,
  store,
  historyStore,
  fontScale = DEFAULT_FONT_SCALE,
}: {
  agent: AgentRef;
  provider: string;
  theme: Theme;
  label: string;
  store: DraftStore;
  historyStore: PromptHistoryStore;
  fontScale?: number;
}) {
  const key = panelKey({ hostId: agent.hostId, agentId: agent.id });
  const subscribe = useCallback(
    (notify: () => void) => store.subscribe(key, notify),
    [store, key],
  );
  const snapshot = useCallback(() => store.get(key), [store, key]);
  const draft = useSyncExternalStore(subscribe, snapshot, snapshot);
  const status = useAgent(agent, (a) => a.status);
  const isRunning = status === "running";
  const [issue, setIssue] = useState("");
  const [notice, setNotice] = useState("");
  const [stopping, setStopping] = useState(false);
  const [queue, setQueue] = useState<AgentQueueView>(EMPTY_QUEUE_VIEW);
  const [queueBusyId, setQueueBusyId] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const historyNavRef = useRef<HistoryNavState>(INITIAL_HISTORY_NAV);
  const stoppingRef = useRef(false);
  const isRunningRef = useRef(isRunning);
  isRunningRef.current = isRunning;
  const antigravity = isAntigravityProvider(provider);
  const scale = fontScale / 100;
  const fieldFontSize = Math.round(13 * scale);
  const fieldLineHeight = Math.round(18 * scale);
  const minFieldHeight = Math.round(32 * scale);
  const maxFieldHeight = Math.round(88 * scale);

  const flashNotice = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => {
      setNotice("");
      noticeTimer.current = null;
    }, NOTICE_MS);
  }, []);

  useEffect(
    () => () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    },
    [],
  );

  useEffect(() => {
    setQueue(EMPTY_QUEUE_VIEW);
    historyNavRef.current = INITIAL_HISTORY_NAV;
    return subscribeAgentQueue(
      getPaseoClient,
      agent.hostId,
      agent.id,
      setQueue,
    );
  }, [agent.hostId, agent.id]);

  useLayoutEffect(() => {
    const field = input.current;
    if (field) {
      field.style.height = `${minFieldHeight}px`;
      field.style.height =
        Math.min(maxFieldHeight, Math.max(minFieldHeight, field.scrollHeight)) +
        "px";
    }
  }, [draft.text, minFieldHeight, maxFieldHeight]);

  async function paste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const files = Array.from(event.clipboardData.items)
      .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
      .map((item) => item.getAsFile())
      .filter((file): file is File => file !== null);
    if (!files.length) return;
    event.preventDefault();
    event.stopPropagation();
    setIssue("");
    try {
      const field = event.currentTarget;
      const text = event.clipboardData.getData("text/plain");
      if (text && !store.get(key).busy) {
        historyNavRef.current = INITIAL_HISTORY_NAV;
        const start = field.selectionStart;
        store.setText(
          key,
          field.value.slice(0, start) +
            text +
            field.value.slice(field.selectionEnd),
        );
        const caret = start + text.length;
        requestAnimationFrame(() => {
          if (field === document.activeElement)
            field.setSelectionRange(caret, caret);
        });
      }
      await store.paste(key, files, prepareAttachment);
    } catch (error) {
      setIssue(error instanceof Error ? error.message : "Paste failed.");
    }
  }

  const send = useCallback(
    async (modifier: boolean) => {
      setIssue("");
      setNotice("");
      const behavior = compactBehavior(modifier, provider);
      const before = store.get(key);
      const hadContent =
        Boolean(before.text.trim()) || before.images.length > 0;
      if (!hadContent) return;
      const sentText = before.text;
      try {
        await store.send(key, behavior, (submitted, attempt) =>
          deliver(getPaseoClient, agent, submitted, attempt),
        );
        const after = store.get(key);
        if (!after.error && !after.busy && !after.text && !after.images.length) {
          if (sentText.trim()) historyStore.record(key, sentText);
          historyNavRef.current = INITIAL_HISTORY_NAV;
          flashNotice(behavior === "queue" ? "Queued" : "Sent");
        }
      } catch {
        setIssue(
          "Could not prepare the message. Check the connection and try again.",
        );
      }
    },
    [agent, flashNotice, historyStore, key, provider, store],
  );

  const handleInterrupt = useCallback(async () => {
    if (!isRunningRef.current || stoppingRef.current) return;
    stoppingRef.current = true;
    setStopping(true);
    setIssue("");
    try {
      await interruptAgent(getPaseoClient, agent.hostId, agent.id);
      flashNotice("Stopped");
    } catch {
      setIssue("Could not stop the active turn.");
    } finally {
      stoppingRef.current = false;
      setStopping(false);
    }
  }, [agent.hostId, agent.id, flashNotice]);

  const applyHistoryText = useCallback(
    (
      field: HTMLTextAreaElement,
      nextText: string,
      nextNav: HistoryNavState,
      caret: "start" | "end",
    ) => {
      try {
        historyNavRef.current = nextNav;
        store.setText(key, nextText);
        setIssue("");
        setNotice("");
        const pos = caret === "start" ? 0 : nextText.length;
        requestAnimationFrame(() => {
          if (field === document.activeElement) {
            field.setSelectionRange(pos, pos);
          }
        });
      } catch (e) {
        setIssue(
          e instanceof Error ? e.message : "Cannot update this draft.",
        );
      }
    },
    [key, store],
  );

  const sendRef = useRef(send);
  sendRef.current = send;
  const interruptRef = useRef(handleInterrupt);
  interruptRef.current = handleInterrupt;
  const applyHistoryRef = useRef(applyHistoryText);
  applyHistoryRef.current = applyHistoryText;
  const keyRef = useRef(key);
  keyRef.current = key;
  const agentRef = useRef(agent);
  agentRef.current = agent;

  // Capture-phase keydown on window ensures Enter, Cmd/Ctrl+Enter, ArrowUp/Down
  // history and Esc interrupt reach CompactComposer before desktop global
  // keybinding listeners can swallow them.
  useEffect(() => {
    const onNativeKeyDown = (event: globalThis.KeyboardEvent) => {
      const field = input.current;
      if (!field) return;

      if (
        event.key === "Escape" &&
        !event.shiftKey &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.isComposing
      ) {
        if (event.target === field) {
          if (isRunningRef.current) {
            event.preventDefault();
            event.stopImmediatePropagation();
            if (!event.repeat) void interruptRef.current();
            return;
          }
          if (historyNavRef.current.index !== -1) {
            event.preventDefault();
            event.stopImmediatePropagation();
            applyHistoryRef.current(
              field,
              historyNavRef.current.savedDraft,
              INITIAL_HISTORY_NAV,
              "end",
            );
          }
          return;
        }
        if (
          isRunningRef.current &&
          event.target instanceof Node &&
          !document.querySelector('[role="dialog"]')
        ) {
          const cardRoot = field.closest('[data-testid="mhc-card"]');
          if (cardRoot && cardRoot.contains(event.target)) {
            event.preventDefault();
            event.stopImmediatePropagation();
            if (!event.repeat) void interruptRef.current();
          }
        }
        return;
      }

      if (event.target !== field) return;
      if (event.isComposing) return;

      if (
        (event.key === "ArrowUp" || event.key === "ArrowDown") &&
        !event.shiftKey &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey
      ) {
        const currentKey = keyRef.current;
        if (store.get(currentKey).busy) return;
        if (event.key === "ArrowUp") {
          if (
            !isCaretOnFirstLine(
              field.value,
              field.selectionStart,
              field.selectionEnd,
            )
          )
            return;
          const items = historyStore.get(currentKey);
          const step = stepHistoryUp(items, historyNavRef.current, field.value);
          if (step) {
            event.preventDefault();
            event.stopImmediatePropagation();
            applyHistoryRef.current(
              field,
              step.nextText,
              step.nextNav,
              step.caret,
            );
            return;
          }
          if (!historyStore.isHydrated(currentKey)) {
            event.preventDefault();
            event.stopImmediatePropagation();
            const snapshotValue = field.value;
            const prevLen = items.length;
            const prevNav = historyNavRef.current;
            const activeAgent = agentRef.current;
            void historyStore
              .hydrate(
                currentKey,
                getPaseoClient,
                activeAgent.hostId,
                activeAgent.id,
              )
              .then((hydrated) => {
                if (
                  input.current !== field ||
                  document.activeElement !== field ||
                  keyRef.current !== currentKey ||
                  field.value !== snapshotValue ||
                  store.get(currentKey).busy ||
                  !hydrated.length
                )
                  return;
                const adjustedNav =
                  prevNav.index === -1
                    ? prevNav
                    : {
                        index: prevNav.index + (hydrated.length - prevLen),
                        savedDraft: prevNav.savedDraft,
                      };
                const hydratedStep = stepHistoryUp(
                  hydrated,
                  adjustedNav,
                  snapshotValue,
                );
                if (hydratedStep) {
                  applyHistoryRef.current(
                    field,
                    hydratedStep.nextText,
                    hydratedStep.nextNav,
                    hydratedStep.caret,
                  );
                }
              });
          }
          return;
        }
        if (historyNavRef.current.index === -1) return;
        if (
          !isCaretOnLastLine(
            field.value,
            field.selectionStart,
            field.selectionEnd,
          )
        )
          return;
        const step = stepHistoryDown(
          historyStore.get(currentKey),
          historyNavRef.current,
        );
        if (step) {
          event.preventDefault();
          event.stopImmediatePropagation();
          applyHistoryRef.current(
            field,
            step.nextText,
            step.nextNav,
            step.caret,
          );
        }
        return;
      }

      if (
        event.key !== "Enter" &&
        event.code !== "Enter" &&
        event.code !== "NumpadEnter"
      )
        return;
      if (event.shiftKey || event.altKey) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) void sendRef.current(event.metaKey || event.ctrlKey);
    };
    window.addEventListener("keydown", onNativeKeyDown, { capture: true });
    return () =>
      window.removeEventListener("keydown", onNativeKeyDown, { capture: true });
  }, [historyStore, store]);

  async function handleWithdraw(messageId: string) {
    if (queueBusyId) return;
    setQueueBusyId(messageId);
    setIssue("");
    try {
      const result = await withdrawQueuedMessage(
        getPaseoClient,
        agent.hostId,
        agent.id,
        messageId,
      );
      if (result.withdrawn) {
        const current = store.get(key);
        if (result.text && !current.text.trim() && !current.busy) {
          historyNavRef.current = INITIAL_HISTORY_NAV;
          store.setText(key, result.text);
        }
        flashNotice("Removed from queue");
      } else if (result.reason) {
        setIssue(result.reason);
      }
    } catch {
      setIssue("Could not remove the queued message.");
    } finally {
      setQueueBusyId("");
    }
  }

  async function handlePromote(messageId: string) {
    if (queueBusyId) return;
    setQueueBusyId(messageId);
    setIssue("");
    try {
      const result = await promoteQueuedMessage(
        getPaseoClient,
        agent.hostId,
        agent.id,
        messageId,
      );
      if (result.promoted) flashNotice("Sending now");
      else if (result.reason) setIssue(result.reason);
    } catch {
      setIssue("Could not send the queued message now.");
    } finally {
      setQueueBusyId("");
    }
  }

  const colors = surfaceColors(theme);
  const canSend =
    !draft.busy && (Boolean(draft.text.trim()) || draft.images.length > 0);
  const metaFontSize = Math.max(10, Math.round(11 * scale));

  return (
    <View
      style={{
        gap: 4,
        padding: 5,
        borderTopWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface1,
      }}
    >
      {queue.items.length > 0 && (
        <View
          accessibilityLabel={`Queued messages for ${label}`}
          style={{
            gap: 3,
            padding: 5,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.surface2,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 5,
            }}
          >
            <View
              style={{
                width: 6,
                height: 6,
                borderRadius: 3,
                backgroundColor: colors.statusWarning,
              }}
            />
            <Text
              style={{
                fontSize: metaFontSize,
                fontWeight: "600",
                color: colors.foreground,
              }}
            >
              Queued ({queue.items.length}){queue.held ? " · held" : ""}
            </Text>
          </View>
          {queue.items.map((item) => {
            const dispatching = item.state === "dispatching";
            const busyItem = queueBusyId === item.id;
            return (
              <View
                key={item.id}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 5,
                }}
              >
                <Text
                  numberOfLines={1}
                  style={{
                    flex: 1,
                    fontSize: metaFontSize,
                    color: colors.foregroundMuted,
                  }}
                >
                  {previewQueueItem(item)}
                </Text>
                {dispatching ? (
                  <Text
                    style={{
                      fontSize: Math.max(9, metaFontSize - 1),
                      color: colors.accent,
                    }}
                  >
                    Sending…
                  </Text>
                ) : (
                  <>
                    {!antigravity && (
                      <Button
                        label="Now"
                        accessibilityLabel="Send queued message now"
                        theme={theme}
                        disabled={busyItem}
                        action={() => void handlePromote(item.id)}
                      />
                    )}
                    <Button
                      label="×"
                      accessibilityLabel="Remove queued message"
                      theme={theme}
                      disabled={busyItem}
                      action={() => void handleWithdraw(item.id)}
                    />
                  </>
                )}
              </View>
            );
          })}
        </View>
      )}
      {draft.images.length > 0 && (
        <View style={{ flexDirection: "row", gap: 5, flexWrap: "wrap" }}>
          {draft.images.map((image, index) => (
            <View
              key={index}
              style={{ flexDirection: "row", alignItems: "center" }}
            >
              <img
                alt="Pasted image"
                src={image.preview}
                width={34}
                height={34}
                style={{ objectFit: "contain" }}
              />
              <Button
                label="×"
                accessibilityLabel="Remove image"
                theme={theme}
                disabled={!!draft.busy}
                action={() => store.removeImage(key, index)}
              />
            </View>
          ))}
        </View>
      )}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <textarea
          ref={input}
          aria-label={`Compact message: ${label}`}
          placeholder={
            antigravity
              ? "Queue message… (Enter / ⌘↵)"
              : "Message… (Enter · ⌘↵ queue)"
          }
          rows={1}
          value={draft.text}
          maxLength={MAX_TEXT_LENGTH}
          disabled={draft.busy === "sending" || draft.busy === "layout"}
          onFocus={() => {
            if (!historyStore.isHydrated(key)) {
              void historyStore.hydrate(
                key,
                getPaseoClient,
                agent.hostId,
                agent.id,
              );
            }
          }}
          onPaste={paste}
          onChange={(event) => {
            try {
              historyNavRef.current = INITIAL_HISTORY_NAV;
              store.setText(key, event.target.value);
              setIssue("");
              if (notice) setNotice("");
            } catch (e) {
              setIssue(
                e instanceof Error ? e.message : "Cannot update this draft.",
              );
            }
          }}
          style={{
            flex: 1,
            minWidth: 0,
            boxSizing: "border-box",
            resize: "none",
            borderRadius: 6,
            border: `1px solid ${colors.border}`,
            padding: "6px 8px",
            lineHeight: `${fieldLineHeight}px`,
            height: minFieldHeight,
            fontFamily: "inherit",
            fontSize: fieldFontSize,
            background: colors.surface2,
            color: colors.foreground,
          }}
        />
        {isRunning && (
          <Button
            label={stopping ? "…" : "■"}
            accessibilityLabel={`Stop ${label}`}
            theme={theme}
            disabled={stopping}
            action={() => void handleInterrupt()}
          />
        )}
        {!antigravity && (
          <Button
            label="Q"
            accessibilityLabel={`Queue to ${label}`}
            theme={theme}
            disabled={!canSend}
            action={() => void send(true)}
          />
        )}
        <Button
          label={draft.busy ? "…" : antigravity ? "Queue" : "↑"}
          accessibilityLabel={
            antigravity ? `Queue to ${label}` : `Send to ${label}`
          }
          theme={theme}
          disabled={!canSend}
          action={() => void send(false)}
        />
      </View>
      {!!(issue || draft.error || queue.error) && (
        <Text style={{ color: colors.statusDanger, fontSize: metaFontSize }}>
          {issue || draft.error || queue.error}
        </Text>
      )}
      {!!notice && !(issue || draft.error) && (
        <Text style={{ color: colors.statusSuccess, fontSize: metaFontSize }}>
          {notice}
        </Text>
      )}
    </View>
  );
}
