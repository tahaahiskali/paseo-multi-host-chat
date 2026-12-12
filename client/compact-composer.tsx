import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type DragEvent,
} from "react";
import { View, Text } from "react-native";
import {
  getPaseoClient,
  useAgent,
  type AgentRef,
} from "@getpaseo/plugin/client";
import {
  extractClipboardImages,
  prepareAttachment,
  readClipboardApiImages,
} from "./images";
import {
  compactBehavior,
  DraftStore,
  hasAttachments,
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
  theme,
  label,
  store,
  historyStore,
  fontScale = DEFAULT_FONT_SCALE,
}: {
  agent: AgentRef;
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
  const historyNavRef = useRef<HistoryNavState>(INITIAL_HISTORY_NAV);
  // Browsing history is a preview. Only an edit or an explicit send commits
  // the recalled text, so returning to the draft retains its receipt identity.
  const [preview, setPreview] = useState<{
    base: typeof draft;
    text: string;
  } | null>(null);
  const recalled = preview?.base === draft ? preview.text : undefined;
  const displayText = recalled ?? draft.text;
  useEffect(() => {
    if (preview && preview.base !== draft) {
      historyNavRef.current = INITIAL_HISTORY_NAV;
      setPreview(null);
    }
  }, [draft, preview]);
  const status = useAgent(agent, (a) => a.status);
  const isRunning = status === "running";
  const [issue, setIssue] = useState("");
  const [receipt, setReceipt] = useState("");
  const [notice, setNotice] = useState("");
  const [stopping, setStopping] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [queue, setQueue] = useState<AgentQueueView>(EMPTY_QUEUE_VIEW);
  const [queueBusyId, setQueueBusyId] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stoppingRef = useRef(false);
  const isRunningRef = useRef(isRunning);
  isRunningRef.current = isRunning;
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
    setPreview(null);
    return subscribeAgentQueue(
      getPaseoClient,
      agent.hostId,
      agent.id,
      setQueue,
    );
  }, [agent.hostId, agent.id]);

  useEffect(() => {
    if (!receipt || queue.items.some((item) => item.id === receipt)) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function check(remaining: number) {
      try {
        const timeline = await getPaseoClient(agent.hostId)
          .agents.ref(agent.id)
          .timeline.refetch({ direction: "tail", limit: 40 });
        if (!active) return;
        const found = timeline.entries.some(
          ({ item }) =>
            item.type === "user_message" &&
            (item.messageId === receipt || item.clientMessageId === receipt),
        );
        if (found) {
          setReceipt("");
          flashNotice("Delivered");
          return;
        }
      } catch {
        /* The accepted send must never be retried by the receipt check. */
      }
      if (active && remaining > 0)
        timer = setTimeout(() => void check(remaining - 1), 1200);
    }
    timer = setTimeout(() => void check(1), 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [receipt, agent.hostId, agent.id, queue.items, flashNotice]);

  useLayoutEffect(() => {
    const field = input.current;
    if (field) {
      field.style.height = `${minFieldHeight}px`;
      field.style.height =
        Math.min(maxFieldHeight, Math.max(minFieldHeight, field.scrollHeight)) +
        "px";
    }
  }, [displayText, minFieldHeight, maxFieldHeight]);

  const attachFiles = useCallback(
    async (files: readonly File[]) => {
      if (!files.length) return;
      setIssue("");
      try {
        if (
          recalled !== undefined &&
          historyNavRef.current.index !== -1 &&
          store.get(key) === preview?.base
        ) {
          store.setText(key, recalled);
          historyNavRef.current = INITIAL_HISTORY_NAV;
          setPreview(null);
        }
        await store.paste(key, files, prepareAttachment);
      } catch (error) {
        setIssue(error instanceof Error ? error.message : "Paste failed.");
      }
    },
    [key, store, recalled, preview],
  );

  const handleNativePaste = useCallback(
    async (
      field: HTMLTextAreaElement,
      files: readonly File[],
      text: string,
    ) => {
      if (!files.length) {
        // Some WebView / Electron environments strip image blobs from ClipboardEvent.clipboardData
        // while keeping them readable via navigator.clipboard.read().
        if (!text) {
          const beforeRead = store.get(key);
          const fromApi = await readClipboardApiImages();
          if (input.current !== field || store.get(key) !== beforeRead) return;
          if (fromApi.length) {
            await attachFiles(fromApi);
          }
        }
        return;
      }
      setIssue("");
      if (text && !store.get(key).busy) {
        historyNavRef.current = INITIAL_HISTORY_NAV;
        const start = field.selectionStart;
        store.setText(
          key,
          field.value.slice(0, start) +
            text +
            field.value.slice(field.selectionEnd),
        );
        setPreview(null);
        const caret = start + text.length;
        requestAnimationFrame(() => {
          if (field === document.activeElement)
            field.setSelectionRange(caret, caret);
        });
      }
      await attachFiles(files);
    },
    [attachFiles, key, store],
  );

  const pasteRef = useRef(handleNativePaste);
  pasteRef.current = handleNativePaste;

  // Capture-phase paste on window ensures image pastes reach CompactComposer
  // before desktop or embedded AgentChat global paste listeners can intercept them.
  // Extract files and text synchronously before the browser clears clipboardData.
  useEffect(() => {
    const onNativePaste = (event: globalThis.ClipboardEvent) => {
      const field = input.current;
      if (!field) return;
      if (event.target !== field && document.activeElement !== field) return;
      const files = extractClipboardImages(event.clipboardData);
      const text = event.clipboardData?.getData("text/plain") ?? "";
      if (files.length) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      void pasteRef
        .current(field, files, text)
        .catch((error) =>
          setIssue(error instanceof Error ? error.message : "Paste failed."),
        );
    };
    window.addEventListener("paste", onNativePaste, { capture: true });
    return () =>
      window.removeEventListener("paste", onNativePaste, { capture: true });
  }, []);

  function handleFilePick(event: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (picked.length) void attachFiles(picked);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer?.types?.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    if (!dragging) setDragging(true);
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    if (
      event.relatedTarget instanceof Node &&
      event.currentTarget.contains(event.relatedTarget)
    )
      return;
    if (dragging) setDragging(false);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    if (!dragging && !event.dataTransfer?.files?.length) return;
    event.preventDefault();
    event.stopPropagation();
    setDragging(false);
    const files = extractClipboardImages(event.dataTransfer);
    if (files.length) void attachFiles(files);
  }

  const send = useCallback(
    async (modifier: boolean) => {
      setIssue("");
      setNotice("");
      if (store.get(key).busy) return;
      try {
        if (recalled !== undefined) {
          store.setText(key, recalled);
          setPreview(null);
          historyNavRef.current = INITIAL_HISTORY_NAV;
        }
        const before = store.get(key);
        if (!before.text.trim() && !hasAttachments(before)) return;
        const behavior =
          before.attempt?.activeTurnBehavior ??
          compactBehavior(modifier, hasAttachments(before));
        const sentText = before.text;
        const queuedWhileRunning =
          behavior === "queue" && (isRunningRef.current || queue.held);
        setReceipt("");
        let messageId = "";
        await store.send(key, behavior, (submitted, attempt) => {
          messageId = attempt.messageId;
          return deliver(getPaseoClient, agent, submitted, attempt);
        });
        const after = store.get(key);
        if (
          !after.error &&
          !after.busy &&
          !after.text &&
          !hasAttachments(after)
        ) {
          if (sentText.trim()) historyStore.record(key, sentText);
          historyNavRef.current = INITIAL_HISTORY_NAV;
          setReceipt(messageId);
          flashNotice(queuedWhileRunning ? "Queued" : "Accepted");
        }
      } catch {
        setIssue(
          "Could not prepare the message. Check the connection and try again.",
        );
      }
    },
    [agent, flashNotice, historyStore, key, store, recalled, queue.held],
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
        if (nextText.length > MAX_TEXT_LENGTH) {
          setIssue("This message is too long for Compact.");
          return;
        }
        historyNavRef.current = nextNav;
        setPreview(
          nextNav.index === -1
            ? null
            : { base: store.get(key), text: nextText },
        );
        setIssue("");
        setNotice("");
        const pos = caret === "start" ? 0 : nextText.length;
        requestAnimationFrame(() => {
          if (field === document.activeElement) {
            field.setSelectionRange(pos, pos);
          }
        });
      } catch (e) {
        setIssue(e instanceof Error ? e.message : "Cannot update this draft.");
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
      if (recalled !== undefined) {
        setIssue("Return to your draft before withdrawing a message.");
        return;
      }
      await store.restoreQueued(key, async () => {
        const result = await withdrawQueuedMessage(
          getPaseoClient,
          agent.hostId,
          agent.id,
          messageId,
        );
        if (!result.withdrawn) throw new Error(result.reason);
        return { text: result.text, attachments: result.attachments };
      });
      historyNavRef.current = INITIAL_HISTORY_NAV;
      if (receipt === messageId) setReceipt("");
      flashNotice("Restored to draft");
    } catch (error) {
      setIssue(
        error instanceof Error
          ? error.message
          : "Could not restore the queued message.",
      );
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
    !draft.busy && (Boolean(displayText.trim()) || hasAttachments(draft));
  const metaFontSize = Math.max(10, Math.round(11 * scale));

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 4,
        padding: 5,
        minHeight: 0,
        maxHeight: "100%",
        overflowY: "auto",
        flexShrink: 0,
        borderTop: `1px solid ${dragging ? colors.accent : colors.border}`,
        background: colors.surface1,
        outline: dragging ? `1px dashed ${colors.accent}` : "none",
        outlineOffset: -2,
      }}
    >
      <input
        ref={fileInput}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        multiple
        onChange={handleFilePick}
        style={{ display: "none" }}
        aria-hidden="true"
        tabIndex={-1}
      />
      <div
        style={{
          maxHeight: "min(115px, 29cqh)",
          overflowY: "auto",
          overscrollBehavior: "contain",
          flexShrink: 1,
          minHeight: 0,
          display:
            queue.items.length ||
            draft.attachments?.length ||
            draft.images.length
              ? "block"
              : "none",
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
              const busyItem = !!queueBusyId || !!draft.busy;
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
                      <Button
                        label="Now"
                        accessibilityLabel="Send queued message now"
                        theme={theme}
                        disabled={busyItem}
                        action={() => void handlePromote(item.id)}
                      />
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
        {!!draft.attachments?.length && (
          <div
            style={{
              display: "flex",
              gap: 4,
              overflowX: "auto",
              flexShrink: 0,
            }}
          >
            {draft.attachments.map((attachment, index) => (
              <Button
                key={index}
                label={`${attachment.type === "uploaded_file" ? attachment.fileName : attachment.type || "Attachment"} ×`}
                accessibilityLabel={`Remove restored attachment ${index + 1}`}
                theme={theme}
                disabled={!!draft.busy}
                action={() => store.removeAttachment(key, index)}
              />
            ))}
          </div>
        )}
        {draft.images.length > 0 && (
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
            {draft.images.map((image, index) => (
              <View
                key={index}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 4,
                  padding: 3,
                  borderRadius: 6,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.surface2,
                }}
              >
                <img
                  alt="Pasted image"
                  src={image.preview}
                  width={38}
                  height={38}
                  style={{ objectFit: "contain", borderRadius: 3 }}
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
      </div>
      {draft.busy === "sending" && (
        <Text style={{ color: colors.foregroundMuted, fontSize: metaFontSize }}>
          Sending…
        </Text>
      )}
      {draft.busy === "reading" && (
        <Text style={{ color: colors.foregroundMuted, fontSize: metaFontSize }}>
          Attaching image…
        </Text>
      )}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <Button
          label="+"
          accessibilityLabel={`Attach image to ${label}`}
          theme={theme}
          disabled={!!draft.busy}
          action={() => fileInput.current?.click()}
        />
        <textarea
          ref={input}
          aria-label={`Compact message: ${label}`}
          placeholder="Message…"
          title="Enter to send, Cmd/Ctrl+Enter to queue"
          rows={1}
          value={displayText}
          maxLength={MAX_TEXT_LENGTH}
          disabled={!!draft.busy && draft.busy !== "reading"}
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
          onChange={(event) => {
            try {
              historyNavRef.current = INITIAL_HISTORY_NAV;
              setPreview(null);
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
        <Button
          label="Q"
          accessibilityLabel={`Queue to ${label}`}
          theme={theme}
          disabled={!canSend}
          action={() => void send(true)}
        />
        <Button
          label={draft.busy ? "…" : "↑"}
          accessibilityLabel={`Send to ${label}`}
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
    </div>
  );
}
